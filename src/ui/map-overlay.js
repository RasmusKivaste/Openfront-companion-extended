(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    /**
     * 60 FPS hardware-accelerated 2D Canvas overlay for:
     * 1. Smoothly interpolated Warship, TradeShip & TransportShip trajectories
     * 2. Exact enemy Transport Boat landing crosshairs + troop/ETA callouts on your territory
     * 3. Green alliance lines + remaining duration pills when hovering any player or bot
     */
    class MapOverlay {
      constructor(store, navalEngine) {
        this.store = store;
        this.naval = navalEngine;
        this.canvas = document.createElement("canvas");
        this.canvas.style.cssText =
          "position:fixed;inset:0;pointer-events:none;z-index:2147483640;display:none;";
        this.ctx = this.canvas.getContext("2d");
        this.mounted = false;
        this.isVisible = false;
        this.rafId = null;
        this.settings = OFC.DEFAULT_SETTINGS;
      }
  
      mount() {
        if (this.mounted) return;
        document.body.appendChild(this.canvas);
        this.mounted = true;
        this.resize();
        window.addEventListener("resize", () => this.resize(), { passive: true });
      }
  
      setSettings(settings) {
        this.settings = settings;
        this.wake();
      }
  
      wake() {
        if (!this.mounted || this.rafId !== null) return;
        const loop = (now) => {
          this.rafId = null;
          const active = this._drawFrame(performance.timeOrigin + now);
          if (active) {
            this.rafId = requestAnimationFrame(loop);
          }
        };
        this.rafId = requestAnimationFrame(loop);
      }
  
      resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.width = Math.floor(window.innerWidth * dpr);
        this.canvas.height = Math.floor(window.innerHeight * dpr);
        this.canvas.style.width = `${window.innerWidth}px`;
        this.canvas.style.height = `${window.innerHeight}px`;
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
  
      _setVisible(show) {
        if (this.isVisible === show) return;
        this.isVisible = show;
        this.canvas.style.display = show ? "block" : "none";
      }
  
      _drawFrame(nowMs) {
        const cam = this.store.cameraTransform;
        if (!cam) {
          this._setVisible(false);
          return false;
        }
  
        const settings = this.settings;
        const focusPlayerId = this.store.tableHoveredPlayerId || this.store.hoveredPlayerId;
        const focusPlayer = focusPlayerId ? this.store.players.get(focusPlayerId) : null;
        const hasAlliancesToDraw = Boolean(
          focusPlayer && focusPlayer.anchor && Array.isArray(focusPlayer.allies) && focusPlayer.allies.length > 0
        );
  
        let drawableShips = [];
        if (settings.modules.naval && settings.navalFilters.showMarkers) {
          drawableShips = this.naval
            .getTrackedShips(settings.navalFilters, nowMs)
            .filter((s) => s.x !== null && s.y !== null && s.destX !== null && s.destY !== null);
        }
  
        if (drawableShips.length === 0 && !hasAlliancesToDraw) {
          this._setVisible(false);
          return false;
        }
  
        this._setVisible(true);
        const ctx = this.ctx;
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  
        // 1. Draw green alliance lines + remaining duration when hovering a player/bot
        if (hasAlliancesToDraw) {
          this._drawHoverAlliances(ctx, cam, focusPlayer);
        }
  
        // 2. Draw smooth 60fps naval trajectories & exact boat landing markers
        if (drawableShips.length > 0) {
          this._drawNavalTrajectories(ctx, cam, drawableShips, settings, nowMs);
        }
  
        // Keep 60fps animation running while ships are moving or a player is hovered
        return drawableShips.length > 0 || hasAlliancesToDraw;
      }
  
      _drawHoverAlliances(ctx, cam, player) {
        const sx = cam.originX + player.anchor.x * cam.scaleX;
        const sy = cam.originY + player.anchor.y * cam.scaleY;
  
        const detailMap = new Map();
        if (Array.isArray(player.allyDetails)) {
          for (const d of player.allyDetails) detailMap.set(d.allyId, d.remainingSec);
        }
  
        ctx.save();
        for (const allyId of player.allies) {
          const ally = this.store.players.get(allyId);
          if (!ally || !ally.anchor || ally.isAlive === false) continue;
  
          const ex = cam.originX + ally.anchor.x * cam.scaleX;
          const ey = cam.originY + ally.anchor.y * cam.scaleY;
  
          // Crisp emerald green alliance line
          ctx.strokeStyle = OFC.COLORS.positive;
          ctx.lineWidth = 2;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
  
          // Anchor nodes on both players
          ctx.fillStyle = OFC.COLORS.positive;
          ctx.beginPath();
          ctx.arc(sx, sy, 4, 0, Math.PI * 2);
          ctx.arc(ex, ey, 4, 0, Math.PI * 2);
          ctx.fill();
  
          // Duration pill at midpoint
          const durInfo = this.store.getAllianceDurationInfo(
            player.id,
            allyId,
            detailMap.get(allyId) ?? null
          );
          const pillText = `${ally.name} • ${durInfo.label}`;
          const mx = (sx + ex) * 0.5;
          const my = (sy + ey) * 0.5;
  
          ctx.font = "600 11px Inter, system-ui, sans-serif";
          const tw = ctx.measureText(pillText).width + 12;
          const th = 18;
  
          ctx.fillStyle = "rgba(11, 15, 23, 0.92)";
          ctx.strokeStyle = "rgba(16, 185, 129, 0.55)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(mx - tw * 0.5, my - th * 0.5, tw, th, 4);
          ctx.fill();
          ctx.stroke();
  
          ctx.fillStyle = "#10B981";
          ctx.fillText(pillText, mx - tw * 0.5 + 6, my + 4);
        }
        ctx.restore();
      }
  
      _drawNavalTrajectories(ctx, cam, ships, settings, nowMs) {
        const pulse = 0.5 + 0.5 * Math.sin(nowMs / 180);
  
        for (let i = 0; i < ships.length; i++) {
          const s = ships[i];
          const sx = cam.originX + s.x * cam.scaleX;
          const sy = cam.originY + s.y * cam.scaleY;
          const ex = cam.originX + s.destX * cam.scaleX;
          const ey = cam.originY + s.destY * cam.scaleY;
  
          const isEnemyLandingOnMe =
            s.relation === "enemy" && s.type === OFC.UNIT_TYPES.TRANSPORT && s.targetsMyLand;
  
          const color = isEnemyLandingOnMe
            ? OFC.COLORS.negative
            : s.relation === "enemy"
              ? "#F97316"
              : s.relation === "self"
                ? OFC.COLORS.neutral
                : OFC.COLORS.positive;
  
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = isEnemyLandingOnMe ? 2.25 : 1.35;
          ctx.setLineDash(s.predictionMode.includes("Uncertain") ? [5, 4] : []);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
  
          ctx.setLineDash([]);
  
          if (isEnemyLandingOnMe) {
            // Exact landing crosshair reticle on your territory
            const r = 6 + pulse * 3;
            ctx.strokeStyle = OFC.COLORS.negative;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(ex, ey, r, 0, Math.PI * 2);
            ctx.stroke();
  
            ctx.beginPath();
            ctx.moveTo(ex - r - 3, ey);
            ctx.lineTo(ex + r + 3, ey);
            ctx.moveTo(ex, ey - r - 3);
            ctx.lineTo(ex, ey + r + 3);
            ctx.stroke();
  
            const troopTag = s.troops ? `${OFC.formatNumber(s.troops)} ` : "";
            const etaTag = s.etaSec !== null ? `${Math.ceil(s.etaSec)}s` : "";
            const alertLabel = `LANDING ${troopTag}${etaTag}`.trim();
  
            ctx.font = "700 10px Inter, system-ui, sans-serif";
            const tw = ctx.measureText(alertLabel).width + 10;
            ctx.fillStyle = "rgba(127, 29, 29, 0.94)";
            ctx.strokeStyle = OFC.COLORS.negative;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(ex + 10, ey - 9, tw, 17, 4);
            ctx.fill();
            ctx.stroke();
  
            ctx.fillStyle = "#FEE2E2";
            ctx.fillText(alertLabel, ex + 15, ey + 3);
          } else {
            ctx.beginPath();
            ctx.arc(ex, ey, 3.5, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
  
            if (settings.navalFilters.showEta && s.etaSec !== null) {
              const label = `${Math.ceil(s.etaSec)}s${s.predictionMode.includes("Uncertain") ? "?" : ""}`;
              ctx.font = "600 10px Inter, system-ui, sans-serif";
              const tw = ctx.measureText(label).width + 8;
              ctx.fillStyle = "rgba(11, 15, 23, 0.88)";
              ctx.fillRect(ex + 6, ey - 8, tw, 15);
              ctx.fillStyle = "#E2E8F0";
              ctx.fillText(label, ex + 10, ey + 3);
            }
          }
          ctx.restore();
        }
      }
    }
  
    OFC.MapOverlay = MapOverlay;
  })();