(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    class PlayerEngine {
      constructor(store, economyEngine, navalEngine) {
        this.store = store;
        this.economy = economyEngine;
        this.naval = navalEngine;
      }
  
      getPlayerTable(windowSec = 30) {
        const ships = this.naval.getTrackedShips();
        const navalByOwner = new Map();
        for (const s of ships) {
          navalByOwner.set(s.ownerId, (navalByOwner.get(s.ownerId) || 0) + 1);
        }
  
        const rows = [];
        for (const p of this.store.players.values()) {
          const econ = this.economy.analyzePlayer(p.id, windowSec);
          const troopGrowthPerSec = this._estimateNaturalTroopGrowth(p.id, windowSec);
  
          rows.push({
            id: p.id,
            name: p.name,
            team: p.team ?? "FFA",
            isAlive: p.isAlive,
            isBot: p.isBot,
            tiles: p.tiles,
            gold: p.gold,
            gpm: econ?.netPerMin ?? null,
            econTrendPct: econ?.trendPct ?? null,
            econConfidence: econ?.confidence ?? "Low",
            troops: p.troops,
            maxTroops: p.maxTroops,
            troopGrowthPerSec,
            navalCount: navalByOwner.get(p.id) || 0,
          });
        }
        return rows;
      }
  
      _estimateNaturalTroopGrowth(playerId, windowSec) {
        const hist = this.store.playerHistory.get(playerId) || [];
        if (hist.length < 3) return null;
        const cutoff = hist[hist.length - 1].ts - windowSec * 1000;
        const peaceful = hist.filter((h) => h.ts >= cutoff && h.troops !== null && h.inCombat !== true);
        if (peaceful.length < 2) return null;
        const dt = (peaceful[peaceful.length - 1].ts - peaceful[0].ts) / 1000;
        if (dt < 2) return null;
        return (peaceful[peaceful.length - 1].troops - peaceful[0].troops) / dt;
      }
    }
  
    class AlertEngine {
      constructor(store, economyEngine, navalEngine) {
        this.store = store;
        this.economy = economyEngine;
        this.naval = navalEngine;
        this.cooldowns = new Map();
        this.prevAlive = new Map();
        this.prevAlliances = new Set();
        this.queue = [];
      }
  
      evaluate(settings) {
        const cfg = settings.alerts;
        const triggered = [];
  
        // 1. Naval Threats
        if (cfg.enemyBoatApproaching || cfg.enemyBoatNearLanding) {
          const ships = this.naval.getTrackedShips();
          for (const s of ships) {
            if (s.relation !== "enemy" || s.type !== OFC.UNIT_TYPES.TRANSPORT) continue;
            if (s.etaSec !== null && s.etaSec <= cfg.boatWarningEtaSec) {
              const key = `boat_eta_${s.id}`;
              if (this._canFire(key, 12000)) {
                triggered.push(
                  this._emit("NAVAL_THREAT", "critical", `Incoming Boat (${s.ownerName})`, `ETA ~${Math.ceil(s.etaSec)}s • ${s.predictionMode}`)
                );
              }
            }
          }
        }
  
        // 2. Player Eliminations & Economy Spikes
        for (const p of this.store.players.values()) {
          const wasAlive = this.prevAlive.get(p.id);
          if (cfg.playerEliminated && wasAlive === true && p.isAlive === false) {
            triggered.push(this._emit("ELIMINATION", "info", `${p.name} Eliminated`, "Territory collapsed"));
          }
          if (p.isAlive !== null) this.prevAlive.set(p.id, p.isAlive);
  
          if (cfg.opponentEconSpike && p.id !== this.store.selfId) {
            const econ = this.economy.analyzePlayer(p.id, settings.averagingWindowSec);
            if (econ?.trendPct !== null && Math.abs(econ.trendPct) >= cfg.econSpikeThresholdPct && econ.confidence !== "Low") {
              if (this._canFire(`econ_${p.id}`, 30000)) {
                const dir = econ.trendPct > 0 ? "Surge" : "Drop";
                triggered.push(
                  this._emit("ECON_SHIFT", "warning", `${p.name} Economy ${dir}`, `${econ.trendPct > 0 ? "+" : ""}${Math.round(econ.trendPct)}% trend`)
                );
              }
            }
          }
        }
  
        return triggered;
      }
  
      _canFire(key, cooldownMs) {
        const now = Date.now();
        const prev = this.cooldowns.get(key) || 0;
        if (now - prev < cooldownMs) return false;
        this.cooldowns.set(key, now);
        return true;
      }
  
      _emit(type, severity, title, detail) {
        const alert = { id: `${Date.now()}_${Math.random()}`, ts: Date.now(), type, severity, title, detail };
        this.queue.unshift(alert);
        if (this.queue.length > 50) this.queue.pop();
        this.store.recordEvent(type, severity, title, detail);
        return alert;
      }
    }
  
    OFC.PlayerEngine = PlayerEngine;
    OFC.AlertEngine = AlertEngine;
  })();