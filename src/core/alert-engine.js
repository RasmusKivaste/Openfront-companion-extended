(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    /**
     * Personal-only Alert Engine.
     * Only records events happening directly on the user's own land, units, alliances, or economy.
     */
    class AlertEngine {
      constructor(store, economyEngine, navalEngine) {
        this.store = store;
        this.economy = economyEngine;
        this.naval = navalEngine;
        this.cooldowns = new Map();
        this.queue = [];
  
        this.prevSelfTiles = null;
        this.prevSelfGold = null;
        this.prevSelfAllies = null;
        this.wasNearTroopCap = false;
      }
  
      clear() {
        this.queue = [];
      }
  
      evaluate(settings) {
        const selfId = this.store.selfId;
        if (!selfId) return [];
  
        const me = this.store.players.get(selfId);
        if (!me) return [];
  
        const cfg = settings.alerts;
        const triggered = [];
  
        // 1. Enemy transport boat targeting YOUR territory
        if (cfg.enemyBoatTargetingMe) {
          const ships = this.naval.getTrackedShips();
          for (const s of ships) {
            if (s.relation !== "enemy" || s.type !== OFC.UNIT_TYPES.TRANSPORT) continue;
            if (!s.targetsMyLand) continue;
  
            if (s.etaSec !== null && s.etaSec <= cfg.boatWarningEtaSec) {
              if (this._canFire(`my_land_boat_${s.id}`, 15000)) {
                const troopStr = s.troops ? ` (${OFC.formatNumber(s.troops)} troops)` : "";
                triggered.push(
                  this._emit(
                    "MY_LAND_BOAT",
                    "critical",
                    `Enemy Boat Landing on Your Land`,
                    `${s.ownerName}${troopStr} • ETA ~${Math.ceil(s.etaSec)}s`
                  )
                );
              }
            }
          }
        }
  
        // 2. Your territory under attack OR major land expansion
        if (typeof me.tiles === "number") {
          if (this.prevSelfTiles !== null) {
            const deltaTiles = me.tiles - this.prevSelfTiles;
            const dropThreshold = Math.max(12, this.prevSelfTiles * 0.035);
            const gainThreshold = Math.max(25, this.prevSelfTiles * 0.08);
  
            if (cfg.myTerritoryUnderAttack && deltaTiles <= -dropThreshold) {
              if (this._canFire("my_tiles_loss", 10000)) {
                triggered.push(
                  this._emit(
                    "MY_LAND_LOSS",
                    "critical",
                    "Your Territory Under Attack",
                    `Lost ${OFC.formatNumber(Math.abs(deltaTiles), 0)} tiles (now ${OFC.formatNumber(me.tiles, 0)})`
                  )
                );
              }
            } else if (cfg.myTerritoryExpanded && deltaTiles >= gainThreshold) {
              if (this._canFire("my_tiles_gain", 15000)) {
                triggered.push(
                  this._emit(
                    "MY_LAND_GAIN",
                    "positive",
                    "Territory Expanded",
                    `Captured +${OFC.formatNumber(deltaTiles, 0)} tiles (total ${OFC.formatNumber(me.tiles, 0)})`
                  )
                );
              }
            }
          }
          this.prevSelfTiles = me.tiles;
        }
  
        // 3. Actions you take: major gold expenditure (building Port/Factory/City/Silo/Warship)
        if (typeof me.gold === "number") {
          if (this.prevSelfGold !== null) {
            const deltaGold = me.gold - this.prevSelfGold;
            if (cfg.myMajorSpend && deltaGold <= -50000) {
              if (this._canFire("my_spend", 3000)) {
                triggered.push(
                  this._emit(
                    "MY_SPEND",
                    "info",
                    "Gold Spent",
                    `-${OFC.formatNumber(Math.abs(deltaGold))} gold (Balance: ${OFC.formatNumber(me.gold)})`
                  )
                );
              }
            }
          }
          this.prevSelfGold = me.gold;
        }
  
        // 4. Your own economy surge / drop
        if (cfg.myEconShift) {
          const myEcon = this.economy.analyzePlayer(selfId, settings.averagingWindowSec);
          if (myEcon?.trendPct !== null && myEcon.confidence !== "Low" && Math.abs(myEcon.trendPct) >= 40) {
            if (this._canFire("my_econ_shift", 30000)) {
              const dir = myEcon.trendPct > 0 ? "Surge" : "Drop";
              triggered.push(
                this._emit(
                  "MY_ECON_SHIFT",
                  myEcon.trendPct > 0 ? "positive" : "warning",
                  `Your Income ${dir}`,
                  `${myEcon.trendPct > 0 ? "+" : ""}${Math.round(myEcon.trendPct)}% (${OFC.formatNumber(myEcon.netPerMin)}/min)`
                )
              );
            }
          }
        }
  
        // 5. Your troop cap warning (>= 95% full)
        if (cfg.myTroopCapWarning && typeof me.troops === "number" && typeof me.maxTroops === "number" && me.maxTroops > 0) {
          const ratio = me.troops / me.maxTroops;
          if (ratio >= 0.95 && !this.wasNearTroopCap) {
            this.wasNearTroopCap = true;
            triggered.push(
              this._emit(
                "MY_TROOP_CAP",
                "warning",
                "Troops Near Max Cap (95%+)",
                `${OFC.formatNumber(me.troops)} / ${OFC.formatNumber(me.maxTroops)} — attack or expand to avoid capped growth`
              )
            );
          } else if (ratio < 0.85) {
            this.wasNearTroopCap = false;
          }
        }
  
        // 6. Your alliance changes
        if (cfg.myAllianceChanged && Array.isArray(me.allies)) {
          const currentAllies = new Set(me.allies);
          if (this.prevSelfAllies !== null) {
            for (const allyId of currentAllies) {
              if (!this.prevSelfAllies.has(allyId)) {
                const allyName = this.store.players.get(allyId)?.name || `Player ${allyId}`;
                triggered.push(this._emit("MY_ALLY_ADD", "positive", "Alliance Formed", `Allied with ${allyName}`));
              }
            }
            for (const oldId of this.prevSelfAllies) {
              if (!currentAllies.has(oldId)) {
                const oldName = this.store.players.get(oldId)?.name || `Player ${oldId}`;
                triggered.push(this._emit("MY_ALLY_END", "warning", "Alliance Ended", `No longer allied with ${oldName}`));
              }
            }
          }
          this.prevSelfAllies = currentAllies;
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
        const alert = {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ts: Date.now(),
          matchSec: this.store.getMatchDurationSec(),
          type,
          severity,
          title,
          detail,
        };
        this.queue.unshift(alert);
        if (this.queue.length > 60) this.queue.pop();
        this.store.recordEvent(type, severity, title, detail);
        return alert;
      }
    }
  
    OFC.AlertEngine = AlertEngine;
  })();