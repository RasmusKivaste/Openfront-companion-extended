(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    /**
     * Zero-overhead naval map overlay.
     * Keeps the canvas hidden (display:none) whenever camera isn't bound or no ships need markers,
     * avoiding an extra full-screen compositor layer on top of OpenFront's WebGL2 canvas.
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
      }
  
      mount() {
        if (this.mounted) return;
        document.body.appendChild(this.canvas);
        this.mounted = true;
        this.resize();
        window.addEventListener("resize", () => this.resize(), { passive: true });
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
  
      render(settings) {
        if (!this.mounted) return;
  
        const cam = this.store.cameraTransform;
        if (!settings.modules.naval || !settings.navalFilters.showMarkers || !cam) {
          this._setVisible(false);
          return;
        }
  
        const ships = this.naval.getTrackedShips(settings.navalFilters);
        const drawable = ships.filter(
          (s) => s.x !== null && s.y !== null && s.destX !== null && s.destY !== null
        );
  
        if (drawable.length === 0) {
          this._setVisible(false);
          return;
        }
  
        this._setVisible(true);
        const ctx = this.ctx;
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  
        for (let i = 0; i < drawable.length; i++) {
          const s = drawable[i];
          const sx = cam.originX + s.x * cam.scaleX;
          const sy = cam.originY + s.y * cam.scaleY;
          const ex = cam.originX + s.destX * cam.scaleX;
          const ey = cam.originY + s.destY * cam.scaleY;
  
          const color =
            s.relation === "enemy"
              ? OFC.COLORS.negative
              : s.relation === "self"
                ? OFC.COLORS.neutral
                : OFC.COLORS.positive;
  
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = s.isHighThreat ? 2 : 1.25;
          ctx.setLineDash(s.predictionMode.includes("Uncertain") ? [4, 4] : []);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
  
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(ex, ey, 4, 0, Math.PI * 2);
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
          ctx.restore();
        }
      }
    }
  
    OFC.MapOverlay = MapOverlay;
  })();