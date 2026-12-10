(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    class TelemetryStore {
      constructor() {
        this.listeners = new Set();
        this.reset();
      }
  
      reset(archivePrevious = false) {
        if (archivePrevious && this.matchStartTs) {
          this.lastMatchSummary = {
            durationSec: (Date.now() - this.matchStartTs) / 1000,
            peakGold: this.personalStats.peakGold,
            peakGpm: this.personalStats.peakGpm,
            peakTiles: this.personalStats.peakTiles,
            eventsCount: this.events.length,
            endedAt: Date.now(),
          };
        }
        this.matchStartTs = null;
        this.lastTick = null;
        this.selfId = null;
        this.hoveredPlayerId = null;
        this.tableHoveredPlayerId = null;
        this.mapDims = null;
        this.viewportRect = null;
        this.cameraTransform = null;
        this.players = new Map();
        this.playerHistory = new Map();
        this.units = new Map();
        this.alliances = [];
        this.allianceFirstSeen = new Map(); // "minId:maxId" -> timestamp
        this.events = [];
        this.personalStats = { peakGold: 0, peakGpm: 0, peakTiles: 0 };
        this.maxHistoryPoints = 600;
      }
  
      subscribe(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
      }
  
      emit(changeType = "FRAME") {
        for (const fn of this.listeners) {
          try {
            fn(changeType, this);
          } catch (err) {
            console.error("[OFC] Store listener error:", err);
          }
        }
      }
  
      ingestFrame(frame) {
        if (!frame) return;
  
        if (frame.tick !== null && this.lastTick !== null && frame.tick < this.lastTick - 5) {
          this.reset(true);
        }
  
        if (!this.matchStartTs) this.matchStartTs = frame.ts;
        if (frame.tick !== null) this.lastTick = frame.tick;
        if (frame.selfId) this.selfId = String(frame.selfId);
        if (frame.hoveredPlayerId !== undefined) this.hoveredPlayerId = frame.hoveredPlayerId;
        if (frame.mapDims) this.mapDims = frame.mapDims;
  
        if (frame.players) {
          const activePairs = new Set();
  
          for (const p of frame.players) {
            const prev = this.players.get(p.id);
            const merged = prev ? { ...prev, ...this._nonNullEntries(p) } : p;
            this.players.set(p.id, merged);
  
            if (Array.isArray(merged.allies)) {
              for (const allyId of merged.allies) {
                const pairKey = p.id < allyId ? `${p.id}:${allyId}` : `${allyId}:${p.id}`;
                activePairs.add(pairKey);
                if (!this.allianceFirstSeen.has(pairKey)) {
                  this.allianceFirstSeen.set(pairKey, frame.ts);
                }
              }
            }
  
            if (!this.playerHistory.has(p.id)) this.playerHistory.set(p.id, []);
            const hist = this.playerHistory.get(p.id);
            hist.push({
              ts: frame.ts,
              tick: frame.tick,
              gold: merged.gold,
              troops: merged.troops,
              tiles: merged.tiles,
              inCombat: merged.inCombat,
            });
            if (hist.length > this.maxHistoryPoints) hist.shift();
  
            if (p.id === this.selfId) {
              if (merged.gold !== null) this.personalStats.peakGold = Math.max(this.personalStats.peakGold, merged.gold);
              if (merged.tiles !== null) this.personalStats.peakTiles = Math.max(this.personalStats.peakTiles, merged.tiles);
            }
          }
  
          // Prune expired alliance timestamps
          for (const key of this.allianceFirstSeen.keys()) {
            if (!activePairs.has(key)) this.allianceFirstSeen.delete(key);
          }
        }
  
        if (frame.units) {
          const seenIds = new Set();
          for (const u of frame.units) {
            seenIds.add(u.id);
            if (!u.isActive) {
              this.units.delete(u.id);
            } else {
              const prev = this.units.get(u.id);
              let vx = prev?.vx ?? null;
              let vy = prev?.vy ?? null;
  
              if (prev && prev.x !== null && prev.y !== null && u.x !== null && u.y !== null && prev.ts) {
                const dt = (frame.ts - prev.ts) / 1000;
                if (dt > 0.04) {
                  const instVx = (u.x - prev.x) / dt;
                  const instVy = (u.y - prev.y) / dt;
                  // Exponential smoothing prevents velocity jitter while keeping movement responsive
                  vx = vx !== null ? vx * 0.35 + instVx * 0.65 : instVx;
                  vy = vy !== null ? vy * 0.35 + instVy * 0.65 : instVy;
                }
              }
  
              this.units.set(u.id, {
                ...prev,
                ...this._nonNullEntries(u),
                prevX: prev ? prev.x : null,
                prevY: prev ? prev.y : null,
                prevTs: prev ? prev.ts : null,
                vx,
                vy,
                ts: frame.ts,
              });
            }
          }
  
          // Clean up despawned/landed units that disappeared from the live snapshot
          for (const existingId of this.units.keys()) {
            if (!seenIds.has(existingId)) {
              this.units.delete(existingId);
            }
          }
        }
  
        if (frame.alliances) {
          this.alliances = frame.alliances;
        }
  
        this.emit("FRAME");
      }
  
      getAllianceDurationInfo(idA, idB, explicitRemainingSec = null) {
        if (typeof explicitRemainingSec === "number" && Number.isFinite(explicitRemainingSec)) {
          return {
            remainingSec: explicitRemainingSec,
            label: `${OFC.formatDuration(explicitRemainingSec)} left`,
            isExact: true,
          };
        }
        const pairKey = idA < idB ? `${idA}:${idB}` : `${idB}:${idA}`;
        const startTs = this.allianceFirstSeen.get(pairKey);
        if (startTs) {
          const elapsedSec = (Date.now() - startTs) / 1000;
          return {
            remainingSec: null,
            label: `Allied ${OFC.formatDuration(elapsedSec)}`,
            isExact: false,
          };
        }
        return { remainingSec: null, label: "Allied", isExact: false };
      }
  
      recordEvent(type, severity, title, detail) {
        this.events.unshift({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ts: Date.now(),
          matchSec: this.getMatchDurationSec(),
          type,
          severity,
          title,
          detail,
        });
        if (this.events.length > 200) this.events.pop();
        this.emit("EVENT");
      }
  
      getMatchDurationSec() {
        return this.matchStartTs ? (Date.now() - this.matchStartTs) / 1000 : 0;
      }
  
      _nonNullEntries(obj) {
        const clean = {};
        for (const [k, v] of Object.entries(obj)) {
          if (v !== null && v !== undefined) clean[k] = v;
        }
        return clean;
      }
    }
  
    OFC.TelemetryStore = TelemetryStore;
  })();