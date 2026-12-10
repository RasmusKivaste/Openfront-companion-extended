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
        overlay.setSettings(settings);
      },
    });
  
    await dashboard.mount();
    overlay.mount();
    overlay.setSettings(settings);
  
    store.subscribe((changeType) => {
      if (changeType === "HOVER") overlay.wake();
    });
  
    let dirty = false;
    let wasLive = false;
    let lastRenderTs = 0;
  
    window.addEventListener("message", (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || msg.channel !== OFC.CHANNEL) return;
  
      if (msg.kind === "BRIDGE_STATUS") {
        adapter.updateBridgeStatus(msg.payload);
        dirty = true;
      } else if (msg.kind === "CAMERA_UPDATE") {
        store.cameraTransform = msg.payload.camera;
        if (msg.payload.hoveredPlayerId !== undefined) {
          store.hoveredPlayerId = msg.payload.hoveredPlayerId;
        }
        overlay.wake();
      } else if (msg.kind === "LIVE_SNAPSHOT") {
        const normalized = adapter.normalizeSnapshot(msg.payload, msg.ts);
        if (normalized) {
          store.cameraTransform = normalized.camera;
          store.ingestFrame(normalized);
          overlay.wake();
  
          const fired = alerts.evaluate(settings);
          if (fired.length > 0) {
            dashboard.notifyNewPersonalAlerts(fired.length);
          }
  
          if (!wasLive) {
            wasLive = true;
            dashboard.renderShell();
          }
          dirty = true;
        }
      }
    });
  
    setInterval(() => {
      const now = Date.now();
      const needsTimerTick = Boolean(store.matchStartTs) && now - lastRenderTs >= 1000;
      if (!dirty && !needsTimerTick) return;
  
      const activeTag = dashboard.shadow?.activeElement?.tagName;
      const isEditingInput = activeTag === "INPUT" || activeTag === "SELECT";
  
      dirty = false;
      lastRenderTs = now;
  
      if (settings.visible && !isEditingInput) {
        dashboard.refreshData();
      }
    }, 300);
  
    window.addEventListener("keydown", (e) => {
      if (e.altKey && e.code === "KeyO") {
        settings.visible = !settings.visible;
        OFC.Storage.save(settings);
        dashboard.renderShell();
      }
    });
  })();