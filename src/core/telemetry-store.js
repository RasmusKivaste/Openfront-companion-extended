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
        this.mapDims = null;
        this.viewportRect = null;
        this.cameraTransform = null; // Bound only when verified TransformHandler values arrive
        this.players = new Map();
        this.playerHistory = new Map(); // id -> [{ ts, tick, gold, troops, tiles }]
        this.units = new Map();
        this.alliances = [];
        this.events = [];
        this.personalStats = { peakGold: 0, peakGpm: 0, peakTiles: 0 };
        this.maxHistoryPoints = 600; // ~2.5–5 min dense + downsampled match history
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
  
        // Detect new match via tick reset
        if (frame.tick !== null && this.lastTick !== null && frame.tick < this.lastTick - 5) {
          this.reset(true);
        }
  
        if (!this.matchStartTs) this.matchStartTs = frame.ts;
        if (frame.tick !== null) this.lastTick = frame.tick;
        if (frame.selfId) this.selfId = String(frame.selfId);
        if (frame.mapDims) this.mapDims = frame.mapDims;
  
        if (frame.players) {
          for (const p of frame.players) {
            const prev = this.players.get(p.id);
            const merged = prev ? { ...prev, ...this._nonNullEntries(p) } : p;
            this.players.set(p.id, merged);
  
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
        }
  
        if (frame.units) {
          for (const u of frame.units) {
            if (!u.isActive) {
              this.units.delete(u.id);
            } else {
              const prev = this.units.get(u.id);
              this.units.set(u.id, {
                ...prev,
                ...this._nonNullEntries(u),
                prevX: prev ? prev.x : null,
                prevY: prev ? prev.y : null,
                prevTs: prev ? prev.ts : null,
                ts: frame.ts,
              });
            }
          }
        }
  
        if (frame.alliances) {
          this.alliances = frame.alliances;
        }
  
        this.emit("FRAME");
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