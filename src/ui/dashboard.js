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
        this.unreadAlerts = 0;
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
  
      notifyNewPersonalAlerts(count) {
        if (!count) return;
        const alertsVisible =
          this.settings.visible &&
          ((this.settings.mode === "advanced" && this.settings.activeTab === "alerts") ||
            Boolean(this.settings.popouts?.alerts));
        if (!alertsVisible) {
          this.unreadAlerts += count;
          this._updateAlertBadge();
        }
      }
  
      _updateAlertBadge() {
        const badge = this.shadow?.getElementById("ofc-alert-badge");
        if (!badge) return;
        badge.textContent = this.unreadAlerts > 0 ? String(this.unreadAlerts) : "";
        badge.style.display = this.unreadAlerts > 0 ? "inline-block" : "none";
      }
  
      openPopout(tabId) {
        if (!this.settings.popouts) this.settings.popouts = {};
        if (!this.settings.popouts[tabId]) {
          const offset = Object.keys(this.settings.popouts).length * 28;
          this.settings.popouts[tabId] = {
            x: Math.min(window.innerWidth - 460, this.settings.layout.dashboard.x + 260 + offset),
            y: Math.min(window.innerHeight - 320, this.settings.layout.dashboard.y + 40 + offset),
            width: 440,
            height: 320,
          };
        }
        if (tabId === "alerts") this.unreadAlerts = 0;
        this.onSettingsChange(this.settings);
        this.renderShell();
      }
  
      closePopout(tabId) {
        if (this.settings.popouts && this.settings.popouts[tabId]) {
          delete this.settings.popouts[tabId];
          this.onSettingsChange(this.settings);
          this.renderShell();
        }
      }
  
      renderShell() {
        const s = this.settings;
        const isLive = Boolean(this.adapter.bridgeStatus.lastFrameTs);
        const popouts = s.popouts || {};
  
        if (s.visible && s.mode === "advanced" && s.activeTab === "alerts") {
          this.unreadAlerts = 0;
        }
  
        const popoutHtml = Object.entries(popouts)
          .map(([tabId, rect]) => {
            const tabMeta = TABS.find((t) => t.id === tabId);
            if (!tabMeta) return "";
            return `
              <section class="ofc-popout" data-popout="${tabId}" style="display:${s.visible ? "flex" : "none"};left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;height:${rect.height}px">
                <header class="ofc-header" data-pop-drag="${tabId}">
                  <div class="ofc-brand">
                    <span class="ofc-dot ${isLive ? "live" : ""}"></span>
                    <span>${tabMeta.label}</span>
                    <span class="ofc-badge">Split Window</span>
                  </div>
                  <button class="ofc-btn" data-pop-close="${tabId}" title="Close split window">Dock ×</button>
                </header>
                <main class="ofc-body" data-pop-body="${tabId}"></main>
                <div class="ofc-resize-handle" data-pop-resize="${tabId}"></div>
              </section>
            `;
          })
          .join("");
  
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
                <button class="ofc-btn" id="ofc-pop-active-btn" title="Open active tab in a second window">Pop Out ↗</button>
                <button class="ofc-btn" id="ofc-compact-btn">Compact</button>
                <button class="ofc-btn" id="ofc-hide-btn">Hide</button>
              </div>
            </header>
            <nav class="ofc-tabs" id="ofc-tabs">
              ${TABS.map((t) => {
                const badge =
                  t.id === "alerts"
                    ? `<span class="ofc-alert-count" id="ofc-alert-badge" style="display:${this.unreadAlerts > 0 ? "inline-block" : "none"}">${this.unreadAlerts || ""}</span>`
                    : "";
                return `
                  <div class="ofc-tab-wrap ${s.activeTab === t.id ? "active" : ""}" data-tab-wrap="${t.id}">
                    <button class="ofc-tab" data-tab="${t.id}">${t.label}${badge}</button>
                    <button class="ofc-pop-btn" data-popout-open="${t.id}" title="Open ${t.label} in separate window">↗</button>
                  </div>
                `;
              }).join("")}
            </nav>
            <main class="ofc-body" id="ofc-body"></main>
            <div class="ofc-resize-handle" id="ofc-resize-handle"></div>
          </section>
  
          ${popoutHtml}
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
  
        this.shadow.getElementById("ofc-pop-active-btn").addEventListener("click", () => {
          this.openPopout(this.settings.activeTab);
        });
  
        this.shadow.getElementById("ofc-tabs").addEventListener("click", (e) => {
          const popBtn = e.target.closest("[data-popout-open]");
          if (popBtn) {
            this.openPopout(popBtn.dataset.popoutOpen);
            return;
          }
          const btn = e.target.closest("[data-tab]");
          if (!btn) return;
          this.settings.activeTab = btn.dataset.tab;
          if (this.settings.activeTab === "alerts") {
            this.unreadAlerts = 0;
            this._updateAlertBadge();
          }
          this.onSettingsChange(this.settings);
          this.shadow
            .querySelectorAll(".ofc-tab-wrap")
            .forEach((el) => el.classList.toggle("active", el.dataset.tabWrap === btn.dataset.tab));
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
  
        // Bind drag, resize & dock for any popped-out tab windows
        this.shadow.querySelectorAll("[data-popout]").forEach((popEl) => {
          const tabId = popEl.dataset.popout;
          const dragHandle = popEl.querySelector(`[data-pop-drag="${tabId}"]`);
          const resizeHandle = popEl.querySelector(`[data-pop-resize="${tabId}"]`);
          const closeBtn = popEl.querySelector(`[data-pop-close="${tabId}"]`);
  
          closeBtn?.addEventListener("click", () => this.closePopout(tabId));
  
          if (dragHandle) {
            OFC.PanelManager.makeDraggable(popEl, dragHandle, (pos) => {
              Object.assign(this.settings.popouts[tabId], pos);
              this.onSettingsChange(this.settings);
            });
          }
          if (resizeHandle) {
            OFC.PanelManager.makeResizable(
              popEl,
              resizeHandle,
              (size) => {
                Object.assign(this.settings.popouts[tabId], size);
                this.onSettingsChange(this.settings);
              },
              { minWidth: 340, minHeight: 220 }
            );
          }
        });
      }
  
      refreshData() {
        if (!this.root) return;
        const selfEcon = this.store.selfId
          ? this.economy.analyzePlayer(this.store.selfId, this.settings.averagingWindowSec)
          : null;
        const ships = this.naval.getTrackedShips(this.settings.navalFilters);
        const threats = ships.filter((s) => s.isHighThreat).length;
  
        const compactEl = this.shadow.getElementById("ofc-compact-metrics");
        if (compactEl) {
          compactEl.innerHTML = `
            <span><strong>Gold:</strong> ${OFC.formatNumber(selfEcon?.currentGold)}</span>
            <span class="${(selfEcon?.netPerMin ?? 0) >= 0 ? "ofc-pos" : "ofc-neg"}"><strong>Net GPM:</strong> ${OFC.formatNumber(selfEcon?.netPerMin)}</span>
            <span><strong>Time:</strong> ${OFC.formatDuration(this.store.getMatchDurationSec())}</span>
            <span class="${threats > 0 ? "ofc-neg" : ""}"><strong>My Naval Threats:</strong> ${threats}</span>
          `;
        }
  
        if (!this.settings.visible) return;
  
        if (this.settings.mode === "advanced") {
          const mainBody = this.shadow.getElementById("ofc-body");
          if (mainBody) this._renderTabInto(this.settings.activeTab, mainBody, selfEcon, ships);
        }
  
        // Also live-update any popped-out tab windows
        const popouts = this.settings.popouts || {};
        for (const tabId of Object.keys(popouts)) {
          const popBody = this.shadow.querySelector(`[data-pop-body="${tabId}"]`);
          if (popBody) this._renderTabInto(tabId, popBody, selfEcon, ships);
        }
      }
  
      _renderTabInto(tabId, body, selfEcon, ships) {
        switch (tabId) {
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
            this._bindAlertEvents(body);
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
              <span class="ofc-badge ${this.store.cameraTransform ? "measured" : "estimated"}">${this.store.cameraTransform ? "Map Markers Synced" : "Table Mode"}</span>
            </div>
            <table class="ofc-table">
              <thead><tr><th>Type</th><th>Owner</th><th>Target</th><th>Distance</th><th>ETA</th><th>Basis</th></tr></thead>
              <tbody>
                ${ships.map((s) => `
                  <tr>
                    <td>${s.type}</td>
                    <td>${s.ownerName}</td>
                    <td class="${s.targetsMyLand ? "ofc-neg" : ""}">${s.targetsMyLand ? "Your Land" : s.relation}</td>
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
            <input class="ofc-btn ofc-player-search" style="flex:1;text-align:left" placeholder="Search player..." value="${this.playerSearch}" />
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
        const input = body.querySelector(".ofc-player-search");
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
        body.querySelectorAll("tbody tr[data-pid]").forEach((tr) => {
          tr.addEventListener("mouseenter", () => {
            this.store.tableHoveredPlayerId = tr.dataset.pid;
            this.store.emit("HOVER");
          });
          tr.addEventListener("mouseleave", () => {
            if (this.store.tableHoveredPlayerId === tr.dataset.pid) {
              this.store.tableHoveredPlayerId = null;
              this.store.emit("HOVER");
            }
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
            <div class="ofc-kpi-label" style="margin-bottom:6px">Your Match Event Timeline</div>
            ${this.store.events.slice(0, 12).map((e) => `<div style="padding:4px 0;border-bottom:1px solid var(--ofc-border)"><strong>[${OFC.formatDuration(e.matchSec)}]</strong> ${e.title} — <span style="color:var(--ofc-muted)">${e.detail}</span></div>`).join("") || `<div style="color:var(--ofc-muted)">No personal events logged yet.</div>`}
          </div>
          ${last ? `<div class="ofc-card"><div class="ofc-kpi-label">Previous Match Summary</div><div style="margin-top:4px">Duration: ${OFC.formatDuration(last.durationSec)} • Peak Gold: ${OFC.formatNumber(last.peakGold)} • Peak Tiles: ${OFC.formatNumber(last.peakTiles, 0)}</div></div>` : ""}
        `;
      }
  
      _renderAlerts() {
        return `
          <div class="ofc-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <span class="ofc-kpi-label">My Land & Action Alerts (${this.alerts.queue.length})</span>
              <button class="ofc-btn ofc-clear-alerts">Clear</button>
            </div>
            ${this.alerts.queue.map((a) => `
              <div class="ofc-alert-row ${a.severity}">
                <div style="display:flex;justify-content:space-between">
                  <strong>${a.title}</strong>
                  <span style="color:var(--ofc-muted);font-size:10px">${OFC.formatDuration(a.matchSec)}</span>
                </div>
                <div style="color:var(--ofc-muted);margin-top:2px">${a.detail}</div>
              </div>
            `).join("") || `<div style="color:var(--ofc-muted)">No alerts on your territory or actions yet.</div>`}
          </div>
        `;
      }
  
      _bindAlertEvents(body) {
        body.querySelector(".ofc-clear-alerts")?.addEventListener("click", () => {
          this.alerts.clear();
          this.unreadAlerts = 0;
          this._updateAlertBadge();
          this.refreshData();
        });
      }
  
      _renderSettings() {
        const diag = this.adapter.exportDiagnostics();
        return `
          <div class="ofc-grid">
            <div class="ofc-card">
              <div class="ofc-kpi-label">Panel Opacity (${Math.round(this.settings.panelOpacity * 100)}%)</div>
              <input class="ofc-set-opacity" type="range" min="0.55" max="1" step="0.02" value="${this.settings.panelOpacity}" style="width:100%;margin-top:6px" />
            </div>
            <div class="ofc-card">
              <div class="ofc-kpi-label">Averaging Window (${this.settings.averagingWindowSec}s)</div>
              <select class="ofc-btn ofc-set-window" style="width:100%;margin-top:6px">
                ${[15, 30, 60, 120].map((w) => `<option value="${w}" ${this.settings.averagingWindowSec === w ? "selected" : ""}>${w} seconds</option>`).join("")}
              </select>
            </div>
            <div class="ofc-card">
              <div class="ofc-kpi-label">Layout & Split Windows</div>
              <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
                <button class="ofc-btn ofc-reset-layout">Reset Layout & Dock All</button>
                <button class="ofc-btn ofc-copy-diag">Copy Diagnostics</button>
              </div>
            </div>
          </div>
          <div class="ofc-card">
            <div class="ofc-kpi-label" style="margin-bottom:6px">Live Bridge Schema Diagnostics</div>
            <pre style="margin:0;font-size:10px;max-height:170px;overflow:auto;color:var(--ofc-muted)">${JSON.stringify(diag, null, 2)}</pre>
          </div>
        `;
      }
  
      _bindSettingsEvents(body) {
        body.querySelector(".ofc-set-opacity")?.addEventListener("input", (e) => {
          this.settings.panelOpacity = parseFloat(e.target.value);
          this.applyThemeVars();
          this.onSettingsChange(this.settings);
        });
        body.querySelector(".ofc-set-window")?.addEventListener("change", (e) => {
          this.settings.averagingWindowSec = parseInt(e.target.value, 10);
          this.onSettingsChange(this.settings);
          this.refreshData();
        });
        body.querySelector(".ofc-reset-layout")?.addEventListener("click", async () => {
          this.settings = await OFC.Storage.resetLayout(this.settings);
          this.settings.popouts = {};
          await OFC.Storage.save(this.settings);
          this.renderShell();
        });
        body.querySelector(".ofc-copy-diag")?.addEventListener("click", () => {
          navigator.clipboard?.writeText(JSON.stringify(this.adapter.exportDiagnostics(), null, 2));
        });
      }
    }
  
    OFC.Dashboard = Dashboard;
  })();