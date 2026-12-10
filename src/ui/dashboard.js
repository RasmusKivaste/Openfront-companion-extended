(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    const TABS = [
      { id: "overview", label: "Overview" },
      { id: "economy", label: "Economy" },
      { id: "naval", label: "Naval" },
      { id: "players", label: "Players" },
      { id: "match", label: "Match" },
      { id: "alerts", label: "Alerts" },
      { id: "settings", label: "Settings" },
    ];
  
    class Dashboard {
      constructor({ store, adapter, economy, naval, players, alerts, settings, onSettingsChange }) {
        this.store = store;
        this.adapter = adapter;
        this.economy = economy;
        this.naval = naval;
        this.players = players;
        this.alerts = alerts;
        this.settings = settings;
        this.onSettingsChange = onSettingsChange;
  
        this.playerSearch = "";
        this.playerSort = { key: "tiles", dir: -1 };
        this.selectedPlayerId = null;
        this.toasts = [];
      }
  
      async mount() {
        this.host = document.createElement("div");
        this.host.id = "ofc-companion-host";
        this.shadow = this.host.attachShadow({ mode: "open" });
  
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = chrome.runtime.getURL("src/ui/design-tokens.css");
        this.shadow.appendChild(link);
  
        this.root = document.createElement("div");
        this.root.className = "ofc-root";
        this.shadow.appendChild(this.root);
  
        document.body.appendChild(this.host);
        this.applyThemeVars();
        this.renderShell();
      }
  
      applyThemeVars() {
        this.host.style.setProperty("--ofc-opacity", String(this.settings.panelOpacity));
        this.host.style.setProperty("--ofc-font-size", `${this.settings.fontSize}px`);
        this.host.style.setProperty("--ofc-accent", this.settings.accentColor);
      }
  
      pushToast(alert) {
        this.toasts.unshift(alert);
        if (this.toasts.length > 4) this.toasts.pop();
        this.renderToasts();
        setTimeout(() => {
          this.toasts = this.toasts.filter((t) => t.id !== alert.id);
          this.renderToasts();
        }, 6500);
      }
  
      renderShell() {
        const s = this.settings;
        const isLive = Boolean(this.adapter.bridgeStatus.lastFrameTs);
  
        this.root.innerHTML = `
          <button class="ofc-launcher" id="ofc-launcher" style="left:${s.layout.launcher.x}px;top:${s.layout.launcher.y}px">
            <span class="ofc-dot ${isLive ? "live" : ""}"></span>
            <span>Companion</span>
          </button>
  
          <div class="ofc-compact-bar" id="ofc-compact" style="display:${s.visible && s.mode === "compact" ? "flex" : "none"};left:${s.layout.compactBar.x}px;top:${s.layout.compactBar.y}px">
            <div id="ofc-compact-metrics" style="display:flex;gap:14px;align-items:center"></div>
            <button class="ofc-btn" id="ofc-expand-btn">Expand</button>
          </div>
  
          <section class="ofc-panel" id="ofc-panel" style="display:${s.visible && s.mode === "advanced" ? "flex" : "none"};left:${s.layout.dashboard.x}px;top:${s.layout.dashboard.y}px;width:${s.layout.dashboard.width}px;height:${s.layout.dashboard.height}px">
            <header class="ofc-header" id="ofc-drag-handle">
              <div class="ofc-brand">
                <span class="ofc-dot ${isLive ? "live" : ""}"></span>
                <span>OpenFront Companion</span>
                <span class="ofc-badge ${isLive ? "measured" : "estimated"}" id="ofc-bridge-pill">${isLive ? "Telemetry Live" : "Awaiting Match"}</span>
              </div>
              <div style="display:flex;gap:6px">
                <button class="ofc-btn" id="ofc-compact-btn">Compact</button>
                <button class="ofc-btn" id="ofc-hide-btn">Hide</button>
              </div>
            </header>
            <nav class="ofc-tabs" id="ofc-tabs">
              ${TABS.map((t) => `<button class="ofc-tab ${s.activeTab === t.id ? "active" : ""}" data-tab="${t.id}">${t.label}</button>`).join("")}
            </nav>
            <main class="ofc-body" id="ofc-body"></main>
            <div class="ofc-resize-handle" id="ofc-resize-handle"></div>
          </section>
  
          <div class="ofc-toasts" id="ofc-toasts"></div>
        `;
  
        this._bindShellEvents();
        this.refreshData();
      }
  
      _bindShellEvents() {
        const panel = this.shadow.getElementById("ofc-panel");
        const compact = this.shadow.getElementById("ofc-compact");
  
        this.shadow.getElementById("ofc-launcher").addEventListener("click", () => {
          this.settings.visible = !this.settings.visible;
          this.onSettingsChange(this.settings);
          this.renderShell();
        });
  
        this.shadow.getElementById("ofc-expand-btn").addEventListener("click", () => {
          this.settings.mode = "advanced";
          this.onSettingsChange(this.settings);
          this.renderShell();
        });
  
        this.shadow.getElementById("ofc-compact-btn").addEventListener("click", () => {
          this.settings.mode = "compact";
          this.onSettingsChange(this.settings);
          this.renderShell();
        });
  
        this.shadow.getElementById("ofc-hide-btn").addEventListener("click", () => {
          this.settings.visible = false;
          this.onSettingsChange(this.settings);
          this.renderShell();
        });
  
        this.shadow.getElementById("ofc-tabs").addEventListener("click", (e) => {
          const btn = e.target.closest("[data-tab]");
          if (!btn) return;
          this.settings.activeTab = btn.dataset.tab;
          this.onSettingsChange(this.settings);
          this.shadow.querySelectorAll(".ofc-tab").forEach((el) => el.classList.toggle("active", el === btn));
          this.refreshData();
        });
  
        OFC.PanelManager.makeDraggable(panel, this.shadow.getElementById("ofc-drag-handle"), (pos) => {
          Object.assign(this.settings.layout.dashboard, pos);
          this.onSettingsChange(this.settings);
        });
  
        OFC.PanelManager.makeResizable(panel, this.shadow.getElementById("ofc-resize-handle"), (size) => {
          Object.assign(this.settings.layout.dashboard, size);
          this.onSettingsChange(this.settings);
        });
  
        OFC.PanelManager.makeDraggable(compact, compact, (pos) => {
          Object.assign(this.settings.layout.compactBar, pos);
          this.onSettingsChange(this.settings);
        });
      }
  
      refreshData() {
        if (!this.root) return;
        const selfEcon = this.store.selfId
          ? this.economy.analyzePlayer(this.store.selfId, this.settings.averagingWindowSec)
          : null;
        const ships = this.naval.getTrackedShips(this.settings.navalFilters);
        const threats = ships.filter((s) => s.isHighThreat).length;
  
        // Update Compact Bar
        const compactEl = this.shadow.getElementById("ofc-compact-metrics");
        if (compactEl) {
          compactEl.innerHTML = `
            <span><strong>Gold:</strong> ${OFC.formatNumber(selfEcon?.currentGold)}</span>
            <span class="${(selfEcon?.netPerMin ?? 0) >= 0 ? "ofc-pos" : "ofc-neg"}"><strong>Net GPM:</strong> ${OFC.formatNumber(selfEcon?.netPerMin)}</span>
            <span><strong>Time:</strong> ${OFC.formatDuration(this.store.getMatchDurationSec())}</span>
            <span class="${threats > 0 ? "ofc-neg" : ""}"><strong>Naval Threats:</strong> ${threats}</span>
          `;
        }
  
        if (!this.settings.visible || this.settings.mode !== "advanced") return;
        const body = this.shadow.getElementById("ofc-body");
        if (!body) return;
  
        switch (this.settings.activeTab) {
          case "overview":
            body.innerHTML = this._renderOverview(selfEcon, ships);
            break;
          case "economy":
            body.innerHTML = this._renderEconomy(selfEcon);
            break;
          case "naval":
            body.innerHTML = this._renderNaval(ships);
            break;
          case "players":
            body.innerHTML = this._renderPlayers();
            this._bindPlayerEvents(body);
            break;
          case "match":
            body.innerHTML = this._renderMatch();
            break;
          case "alerts":
            body.innerHTML = this._renderAlerts();
            break;
          case "settings":
            body.innerHTML = this._renderSettings();
            this._bindSettingsEvents(body);
            break;
        }
      }
  
      _renderOverview(econ, ships) {
        const sat = this.economy.getGlobalTradeSaturation();
        return `
          <div class="ofc-grid">
            <div class="ofc-card"><div class="ofc-kpi-label">Current Gold</div><div class="ofc-kpi-val">${OFC.formatNumber(econ?.currentGold)}</div></div>
            <div class="ofc-card"><div class="ofc-kpi-label">Net Income / Min</div><div class="ofc-kpi-val ${(econ?.netPerMin ?? 0) >= 0 ? "ofc-pos" : "ofc-neg"}">${OFC.formatNumber(econ?.netPerMin)}</div></div>
            <div class="ofc-card"><div class="ofc-kpi-label">Active Ships Tracked</div><div class="ofc-kpi-val">${ships.length}</div></div>
            <div class="ofc-card"><div class="ofc-kpi-label">Global Trade Ships / Ports</div><div class="ofc-kpi-val">${sat.tradeShips} / ${sat.ports}</div></div>
          </div>
          <div class="ofc-card">
            <div style="display:flex;justify-content:space-between;margin-bottom:6px">
              <span class="ofc-kpi-label">Gold Balance History (${this.settings.averagingWindowSec}s window)</span>
              <span class="ofc-badge ${econ?.confidence === "High" ? "measured" : "estimated"}">Confidence: ${econ?.confidence || "Awaiting Data"}</span>
            </div>
            ${OFC.Charts.renderAreaChart(econ?.historySeries, { width: 680, height: 110 })}
          </div>
        `;
      }
  
      _renderEconomy(econ) {
        return `
          <div class="ofc-grid">
            <div class="ofc-card"><div class="ofc-kpi-label">Gross Gained / Min</div><div class="ofc-kpi-val ofc-pos">${OFC.formatNumber(econ?.gainedPerMin)}</div></div>
            <div class="ofc-card"><div class="ofc-kpi-label">Gold Spent / Min</div><div class="ofc-kpi-val ofc-neg">${OFC.formatNumber(econ?.spentPerMin)}</div></div>
            <div class="ofc-card"><div class="ofc-kpi-label">Est. +1m Balance</div><div class="ofc-kpi-val">${OFC.formatNumber(econ?.projected1m)}</div></div>
            <div class="ofc-card"><div class="ofc-kpi-label">Est. +5m Balance</div><div class="ofc-kpi-val">${OFC.formatNumber(econ?.projected5m)}</div></div>
          </div>
          <div class="ofc-card" style="margin-bottom:10px">
            <div class="ofc-kpi-label" style="margin-bottom:6px">Income Source Attribution (Measured vs. Estimated)</div>
            <table class="ofc-table">
              <thead><tr><th>Source</th><th>Rate / Min</th><th>Classification</th></tr></thead>
              <tbody>
                ${(econ?.breakdown || []).map((b) => `<tr><td>${b.source}</td><td>${OFC.formatNumber(b.perMin)}</td><td><span class="ofc-badge ${b.mode === "Measured" ? "measured" : "estimated"}">${b.mode}</span></td></tr>`).join("") || `<tr><td colspan="3">No active match telemetry yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        `;
      }
  
      _renderNaval(ships) {
        return `
          <div class="ofc-card">
            <div style="display:flex;justify-content:space-between;margin-bottom:8px">
              <span class="ofc-kpi-label">Visible Naval Vessels (${ships.length})</span>
              <span class="ofc-badge ${this.store.cameraTransform ? "measured" : "estimated"}">${this.store.cameraTransform ? "Map Markers Synced" : "Table Mode (Camera Unbound)"}</span>
            </div>
            <table class="ofc-table">
              <thead><tr><th>Type</th><th>Owner</th><th>Relation</th><th>Distance</th><th>ETA</th><th>Prediction Basis</th></tr></thead>
              <tbody>
                ${ships.map((s) => `
                  <tr>
                    <td>${s.type}</td>
                    <td>${s.ownerName}</td>
                    <td class="${s.relation === "enemy" ? "ofc-neg" : "ofc-pos"}">${s.relation}</td>
                    <td>${s.distanceTiles !== null ? `${Math.round(s.distanceTiles)}t` : "—"}</td>
                    <td>${s.etaSec !== null ? `${Math.ceil(s.etaSec)}s` : "—"}</td>
                    <td><span class="ofc-badge ${s.predictionMode === "Verified Target" ? "measured" : "estimated"}">${s.predictionMode}</span></td>
                  </tr>
                `).join("") || `<tr><td colspan="6">No visible ships matching active filters.</td></tr>`}
              </tbody>
            </table>
          </div>
        `;
      }
  
      _renderPlayers() {
        const rows = this.players
          .getPlayerTable(this.settings.averagingWindowSec)
          .filter((r) => !this.playerSearch || r.name.toLowerCase().includes(this.playerSearch.toLowerCase()))
          .sort((a, b) => {
            const av = a[this.playerSort.key] ?? -Infinity;
            const bv = b[this.playerSort.key] ?? -Infinity;
            return av > bv ? this.playerSort.dir : av < bv ? -this.playerSort.dir : 0;
          });
  
        return `
          <div style="display:flex;gap:8px;margin-bottom:8px">
            <input id="ofc-player-search" class="ofc-btn" style="flex:1;text-align:left" placeholder="Search player..." value="${this.playerSearch}" />
          </div>
          <div class="ofc-card">
            <table class="ofc-table">
              <thead>
                <tr>
                  <th data-sort="name">Player</th>
                  <th data-sort="team">Team</th>
                  <th data-sort="tiles">Tiles</th>
                  <th data-sort="gold">Gold</th>
                  <th data-sort="gpm">Est. GPM</th>
                  <th data-sort="troops">Troops</th>
                  <th data-sort="navalCount">Ships</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map((r) => `
                  <tr data-pid="${r.id}">
                    <td>${r.name}${r.isBot ? ' <span class="ofc-badge">AI</span>' : ""}</td>
                    <td>${r.team}</td>
                    <td>${OFC.formatNumber(r.tiles, 0)}</td>
                    <td>${OFC.formatNumber(r.gold)}</td>
                    <td class="${(r.gpm ?? 0) >= 0 ? "ofc-pos" : "ofc-neg"}">${OFC.formatNumber(r.gpm)}</td>
                    <td>${OFC.formatNumber(r.troops)}</td>
                    <td>${r.navalCount}</td>
                  </tr>
                `).join("") || `<tr><td colspan="7">Waiting for player telemetry...</td></tr>`}
              </tbody>
            </table>
          </div>
        `;
      }
  
      _bindPlayerEvents(body) {
        const input = body.querySelector("#ofc-player-search");
        if (input) {
          input.addEventListener("input", (e) => {
            this.playerSearch = e.target.value;
            this.refreshData();
          });
        }
        body.querySelectorAll("th[data-sort]").forEach((th) => {
          th.addEventListener("click", () => {
            const key = th.dataset.sort;
            this.playerSort.dir = this.playerSort.key === key ? -this.playerSort.dir : -1;
            this.playerSort.key = key;
            this.refreshData();
          });
        });
      }
  
      _renderMatch() {
        const last = this.store.lastMatchSummary;
        return `
          <div class="ofc-grid">
            <div class="ofc-card"><div class="ofc-kpi-label">Match Duration</div><div class="ofc-kpi-val">${OFC.formatDuration(this.store.getMatchDurationSec())}</div></div>
            <div class="ofc-card"><div class="ofc-kpi-label">Peak Gold</div><div class="ofc-kpi-val">${OFC.formatNumber(this.store.personalStats.peakGold)}</div></div>
            <div class="ofc-card"><div class="ofc-kpi-label">Peak Territory</div><div class="ofc-kpi-val">${OFC.formatNumber(this.store.personalStats.peakTiles, 0)}</div></div>
          </div>
          <div class="ofc-card" style="margin-bottom:10px">
            <div class="ofc-kpi-label" style="margin-bottom:6px">Match Event Timeline</div>
            ${this.store.events.slice(0, 12).map((e) => `<div style="padding:4px 0;border-bottom:1px solid var(--ofc-border)"><strong>[${OFC.formatDuration(e.matchSec)}]</strong> ${e.title} — <span style="color:var(--ofc-muted)">${e.detail}</span></div>`).join("") || `<div style="color:var(--ofc-muted)">No major events logged yet.</div>`}
          </div>
          ${last ? `<div class="ofc-card"><div class="ofc-kpi-label">Previous Match Summary</div><div style="margin-top:4px">Duration: ${OFC.formatDuration(last.durationSec)} • Peak Gold: ${OFC.formatNumber(last.peakGold)} • Peak Tiles: ${OFC.formatNumber(last.peakTiles, 0)}</div></div>` : ""}
        `;
      }
  
      _renderAlerts() {
        return `
          <div class="ofc-card">
            <div class="ofc-kpi-label" style="margin-bottom:6px">Recent Alerts (${this.alerts.queue.length})</div>
            ${this.alerts.queue.slice(0, 15).map((a) => `<div class="ofc-toast ${a.severity}" style="margin-bottom:6px"><strong>${a.title}</strong><div>${a.detail}</div></div>`).join("") || `<div style="color:var(--ofc-muted)">No alerts triggered in this session.</div>`}
          </div>
        `;
      }
  
      _renderSettings() {
        const diag = this.adapter.exportDiagnostics();
        return `
          <div class="ofc-grid">
            <div class="ofc-card">
              <div class="ofc-kpi-label">Panel Opacity (${Math.round(this.settings.panelOpacity * 100)}%)</div>
              <input id="ofc-set-opacity" type="range" min="0.55" max="1" step="0.02" value="${this.settings.panelOpacity}" style="width:100%;margin-top:6px" />
            </div>
            <div class="ofc-card">
              <div class="ofc-kpi-label">Averaging Window (${this.settings.averagingWindowSec}s)</div>
              <select id="ofc-set-window" class="ofc-btn" style="width:100%;margin-top:6px">
                ${[15, 30, 60, 120].map((w) => `<option value="${w}" ${this.settings.averagingWindowSec === w ? "selected" : ""}>${w} seconds</option>`).join("")}
              </select>
            </div>
            <div class="ofc-card">
              <div class="ofc-kpi-label">Layout & Theme</div>
              <div style="display:flex;gap:6px;margin-top:6px">
                <button class="ofc-btn" id="ofc-reset-layout">Reset Layout</button>
                <button class="ofc-btn" id="ofc-copy-diag">Copy Bridge Diagnostics</button>
              </div>
            </div>
          </div>
          <div class="ofc-card">
            <div class="ofc-kpi-label" style="margin-bottom:6px">Live Bridge Schema Diagnostics (No Invented APIs)</div>
            <pre style="margin:0;font-size:10px;max-height:170px;overflow:auto;color:var(--ofc-muted)">${JSON.stringify(diag, null, 2)}</pre>
          </div>
        `;
      }
  
      _bindSettingsEvents(body) {
        body.querySelector("#ofc-set-opacity")?.addEventListener("input", (e) => {
          this.settings.panelOpacity = parseFloat(e.target.value);
          this.applyThemeVars();
          this.onSettingsChange(this.settings);
        });
        body.querySelector("#ofc-set-window")?.addEventListener("change", (e) => {
          this.settings.averagingWindowSec = parseInt(e.target.value, 10);
          this.onSettingsChange(this.settings);
          this.refreshData();
        });
        body.querySelector("#ofc-reset-layout")?.addEventListener("click", async () => {
          this.settings = await OFC.Storage.resetLayout(this.settings);
          this.renderShell();
        });
        body.querySelector("#ofc-copy-diag")?.addEventListener("click", () => {
          navigator.clipboard?.writeText(JSON.stringify(this.adapter.exportDiagnostics(), null, 2));
        });
      }
  
      renderToasts() {
        const container = this.shadow?.getElementById("ofc-toasts");
        if (!container) return;
        container.innerHTML = this.toasts
          .map((t) => `<div class="ofc-toast ${t.severity}"><strong>${t.title}</strong><div style="color:var(--ofc-muted)">${t.detail}</div></div>`)
          .join("");
      }
    }
  
    OFC.Dashboard = Dashboard;
  })();