(async () => {
    const OFC = (window.OFC = window.OFC || {});
    let settings = await OFC.Storage.load();
  
    const adapter = new OFC.SchemaAdapter(settings.schemaMap);
    const store = new OFC.TelemetryStore();
    const economy = new OFC.EconomyEngine(store);
    const naval = new OFC.NavalEngine(store);
    const players = new OFC.PlayerEngine(store, economy, naval);
    const alerts = new OFC.AlertEngine(store, economy, naval);
    const overlay = new OFC.MapOverlay(store, naval);
  
    const dashboard = new OFC.Dashboard({
      store,
      adapter,
      economy,
      naval,
      players,
      alerts,
      settings,
      onSettingsChange: (next) => {
        settings = next;
        OFC.Storage.save(settings);
      },
    });
  
    await dashboard.mount();
    overlay.mount();
  
    // Receive passive telemetry from MAIN-world page-bridge
    window.addEventListener("message", (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || msg.channel !== OFC.CHANNEL) return;
  
      if (msg.kind === "BRIDGE_STATUS") {
        adapter.updateBridgeStatus(msg.payload);
      } else if (msg.kind === "SCHEMA_DISCOVERY") {
        adapter.recordDiscovery(msg.payload);
      } else if (msg.kind === "VIEWPORT_RECT") {
        store.viewportRect = msg.payload;
      } else if (msg.kind === "WORKER_FRAME") {
        const normalized = adapter.normalizeFrame(msg.payload, msg.ts);
        if (normalized) {
          store.ingestFrame(normalized);
          const fired = alerts.evaluate(settings);
          for (const a of fired) dashboard.pushToast(a);
        }
      }
    });
  
    // Wall-clock throttled UI refresh (independent of simulation tick rate)
    setInterval(() => {
      dashboard.refreshData();
      overlay.render(settings);
    }, 400);
  
    // Global keyboard toggle shortcut (Alt+O by default)
    window.addEventListener("keydown", (e) => {
      if (e.altKey && e.code === "KeyO") {
        settings.visible = !settings.visible;
        OFC.Storage.save(settings);
        dashboard.renderShell();
      }
    });
  })();