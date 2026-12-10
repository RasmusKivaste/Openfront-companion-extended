(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    class NavalEngine {
      constructor(store) {
        this.store = store;
      }
  
      /**
       * Produces structured naval intelligence for all visible ships.
       * Distinguishes Verified Path Destinations from Kinematic Vector Projections.
       */
      getTrackedShips(filters = OFC.DEFAULT_SETTINGS.navalFilters) {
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
  
          // Compute observed velocity vector (tiles/sec)
          let vx = null;
          let vy = null;
          let speedTilesPerSec = u.speed ?? null;
  
          if (u.x !== null && u.y !== null && u.prevX !== null && u.prevY !== null && u.prevTs) {
            const dt = (u.ts - u.prevTs) / 1000;
            if (dt > 0.05) {
              vx = (u.x - u.prevX) / dt;
              vy = (u.y - u.prevY) / dt;
              const measuredSpeed = Math.hypot(vx, vy);
              if (measuredSpeed > 0.01) speedTilesPerSec = measuredSpeed;
            }
          }
  
          // Destination & ETA computation
          let destX = null;
          let destY = null;
          let distanceTiles = null;
          let etaSec = null;
          let predictionMode = "Unknown";
  
          if (u.targetX !== null && u.targetY !== null && u.x !== null && u.y !== null) {
            destX = u.targetX;
            destY = u.targetY;
            distanceTiles = Math.hypot(destX - u.x, destY - u.y);
            predictionMode = "Verified Target";
            if (speedTilesPerSec && speedTilesPerSec > 0.01) {
              etaSec = distanceTiles / speedTilesPerSec;
            }
          } else if (vx !== null && vy !== null && speedTilesPerSec > 0.1) {
            // Uncertain linear projection 15 seconds forward when target tile isn't directly exposed
            destX = u.x + vx * 15;
            destY = u.y + vy * 15;
            distanceTiles = Math.hypot(destX - u.x, destY - u.y);
            etaSec = 15;
            predictionMode = "Projected Vector (Uncertain)";
          }
  
          const owner = u.ownerId ? this.store.players.get(u.ownerId) : null;
  
          results.push({
            id: u.id,
            type: u.type,
            ownerId: u.ownerId,
            ownerName: owner ? owner.name : "Unknown",
            relation,
            x: u.x,
            y: u.y,
            destX,
            destY,
            vx,
            vy,
            speedTilesPerSec,
            distanceTiles,
            etaSec,
            troops: u.troops,
            predictionMode,
            isHighThreat: relation === "enemy" && isTransport && etaSec !== null && etaSec <= 20,
          });
        }
  
        // Sort highest urgency first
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