(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    /**
     * Minimal, crisp SVG line/area chart engine for financial-grade panels.
     */
    OFC.Charts = {
      renderAreaChart(points, { width = 320, height = 96, stroke = "#10B981", emptyLabel = "Awaiting telemetry..." } = {}) {
        if (!points || points.length < 2) {
          return `<div class="ofc-empty-chart" style="height:${height}px">${emptyLabel}</div>`;
        }
        const values = points.map((p) => p.value);
        const min = Math.min(...values);
        const max = Math.max(...values);
        const span = max - min || 1;
        const pad = 6;
  
        const coords = points.map((p, i) => {
          const x = pad + (i / (points.length - 1)) * (width - pad * 2);
          const y = height - pad - ((p.value - min) / span) * (height - pad * 2);
          return [x.toFixed(1), y.toFixed(1)];
        });
  
        const linePath = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join(" ");
        const areaPath = `${linePath} L${coords[coords.length - 1][0]},${height - pad} L${coords[0][0]},${height - pad} Z`;
  
        return `
          <svg class="ofc-chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
            <path d="${areaPath}" fill="${stroke}" fill-opacity="0.12"></path>
            <path d="${linePath}" fill="none" stroke="${stroke}" stroke-width="1.75" stroke-linejoin="round"></path>
          </svg>
        `;
      },
    };
  
    /**
     * Non-obstructive 2D Canvas overlay for Naval destination markers & ETAs.
     * Only renders map-projected markers when TransformHandler camera coordinates are verified.
     */
    class MapOverlay {
      constructor(store, navalEngine) {
        this.store = store;
        this.naval = navalEngine;
        this.canvas = document.createElement("canvas");
        this.canvas.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483640;";
        this.ctx = this.canvas.getContext("2d");
        this.mounted = false;
      }
  
      mount() {
        if (this.mounted) return;
        document.body.appendChild(this.canvas);
        this.mounted = true;
        this.resize();
        window.addEventListener("resize", () => this.resize(), { passive: true });
      }
  
      resize() {
        const dpr = window.devicePixelRatio || 1;
        this.canvas.width = Math.floor(window.innerWidth * dpr);
        this.canvas.height = Math.floor(window.innerHeight * dpr);
        this.canvas.style.width = `${window.innerWidth}px`;
        this.canvas.style.height = `${window.innerHeight}px`;
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
  
      render(settings) {
        if (!this.mounted) return;
        const ctx = this.ctx;
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  
        if (!settings.modules.naval || !settings.navalFilters.showMarkers) return;
        // Strict safety guard: never draw misaligned markers if cameraTransform isn't bound
        const cam = this.store.cameraTransform;
        if (!cam || typeof cam.worldToScreen !== "function") return;
  
        const ships = this.naval.getTrackedShips(settings.navalFilters);
        for (const s of ships) {
          if (s.x === null || s.y === null || s.destX === null || s.destY === null) continue;
          const start = cam.worldToScreen(s.x, s.y);
          const end = cam.worldToScreen(s.destX, s.destY);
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
          ctx.moveTo(start.x, start.y);
          ctx.lineTo(end.x, end.y);
          ctx.stroke();
  
          // Compact destination reticle
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(end.x, end.y, 4, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
  
          if (settings.navalFilters.showEta && s.etaSec !== null) {
            const label = `${Math.ceil(s.etaSec)}s${s.predictionMode.includes("Uncertain") ? "?" : ""}`;
            ctx.font = "600 10px Inter, system-ui, sans-serif";
            const tw = ctx.measureText(label).width + 8;
            ctx.fillStyle = "rgba(11, 15, 23, 0.85)";
            ctx.fillRect(end.x + 6, end.y - 8, tw, 15);
            ctx.fillStyle = "#E2E8F0";
            ctx.fillText(label, end.x + 10, end.y + 3);
          }
          ctx.restore();
        }
      }
    }
  
    OFC.MapOverlay = MapOverlay;
  })();