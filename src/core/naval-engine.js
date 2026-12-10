(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    class NavalEngine {
      constructor(store) {
        this.store = store;
      }
  
      /**
       * Returns tracked ships with 60fps interpolated coordinates (when nowMs is passed)
       * and exact landing locations for TransportShips.
       */
      getTrackedShips(filters = OFC.DEFAULT_SETTINGS.navalFilters, nowMs = Date.now()) {
        const results = [];
        const selfId = this.store.selfId;
        const selfPlayer = selfId ? this.store.players.get(selfId) : null;
  
        for (const u of this.store.units.values()) {
          const isTransport = u.type === OFC.UNIT_TYPES.TRANSPORT;
          const isTrade = u.type === OFC.UNIT_TYPES.TRADE;
          const isWarship = u.type === OFC.UNIT_TYPES.WARSHIP;
          if (!isTransport && !isTrade && !isWarship) continue;
  
          if (isTransport && !filters.showTransport) continue;
          if (isTrade && !filters.showTrade) continue;
          if (isWarship && !filters.showWarship) continue;
  
          const relation = this._classifyRelation(u.ownerId, selfId, selfPlayer);
          if (relation === "self" && !filters.showFriendly) continue;
          if (relation === "enemy" && !filters.showEnemy) continue;
  
          // Smooth 60fps dead-reckoning interpolation between 250ms snapshots (clamped to max 0.45s)
          let renderX = u.x;
          let renderY = u.y;
          if (renderX !== null && renderY !== null && u.vx !== null && u.vy !== null && u.ts) {
            const dtExtrapolate = Math.max(0, Math.min(0.45, (nowMs - u.ts) / 1000));
            renderX += u.vx * dtExtrapolate;
            renderY += u.vy * dtExtrapolate;
          }
  
          const speedTilesPerSec =
            u.vx !== null && u.vy !== null ? Math.hypot(u.vx, u.vy) : u.speed ?? null;
  
          let destX = null;
          let destY = null;
          let distanceTiles = null;
          let etaSec = null;
          let predictionMode = u.predictionMode || "Unknown";
  
          if (u.targetX !== null && u.targetY !== null && renderX !== null && renderY !== null) {
            destX = u.targetX;
            destY = u.targetY;
            distanceTiles = Math.hypot(destX - renderX, destY - renderY);
            if (!u.predictionMode) predictionMode = "Verified Target";
            if (speedTilesPerSec && speedTilesPerSec > 0.05) {
              etaSec = distanceTiles / speedTilesPerSec;
            }
          } else if (
            u.vx !== null &&
            u.vy !== null &&
            speedTilesPerSec > 0.15 &&
            renderX !== null &&
            renderY !== null
          ) {
            // Project further (35s) when no target tile is exposed so trajectory shows clear landing direction
            const lookaheadSec = isTransport ? 35 : 18;
            destX = renderX + u.vx * lookaheadSec;
            destY = renderY + u.vy * lookaheadSec;
            distanceTiles = Math.hypot(destX - renderX, destY - renderY);
            etaSec = lookaheadSec;
            predictionMode = "Projected Vector (Uncertain)";
          }
  
          const owner = u.ownerId ? this.store.players.get(u.ownerId) : null;
          const targetsMyLand = Boolean(selfId && u.targetOwnerId && u.targetOwnerId === selfId);
  
          results.push({
            id: u.id,
            type: u.type,
            ownerId: u.ownerId,
            ownerName: owner ? owner.name : "Unknown",
            targetOwnerId: u.targetOwnerId ?? null,
            targetsMyLand,
            relation,
            x: renderX,
            y: renderY,
            destX,
            destY,
            vx: u.vx,
            vy: u.vy,
            speedTilesPerSec,
            distanceTiles,
            etaSec,
            troops: u.troops,
            predictionMode,
            isHighThreat:
              relation === "enemy" &&
              isTransport &&
              (targetsMyLand || (etaSec !== null && etaSec <= 25)),
          });
        }
  
        return results.sort((a, b) => (a.etaSec ?? 9999) - (b.etaSec ?? 9999));
      }
  
      _classifyRelation(ownerId, selfId, selfPlayer) {
        if (!ownerId || !selfId) return "neutral";
        if (ownerId === selfId) return "self";
        const other = this.store.players.get(ownerId);
        if (selfPlayer?.team && other?.team && selfPlayer.team === other.team) return "team";
        if (selfPlayer?.allies?.includes(ownerId)) return "ally";
        return "enemy";
      }
    }
  
    OFC.NavalEngine = NavalEngine;
  })();