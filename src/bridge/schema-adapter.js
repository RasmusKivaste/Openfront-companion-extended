(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    class SchemaAdapter {
      constructor(schemaMap) {
        this.schemaMap = schemaMap;
        this.bridgeStatus = {
          attached: false,
          workerCount: 0,
          gameViewBound: false,
          transformBound: false,
          sourcePath: null,
          lastFrameTs: null,
          customTags: [],
          seenWorkerTypes: [],
          boundFields: {
            tick: false,
            players: false,
            gold: false,
            troops: false,
            units: false,
            cameraTransform: false,
          },
        };
      }
  
      updateBridgeStatus(status) {
        Object.assign(this.bridgeStatus, status);
      }
  
      normalizeSnapshot(snap, ts) {
        if (!snap || typeof snap !== "object") return null;
  
        this.bridgeStatus.attached = true;
        this.bridgeStatus.gameViewBound = true;
        this.bridgeStatus.lastFrameTs = ts;
        if (snap.sourcePath) this.bridgeStatus.sourcePath = snap.sourcePath;
  
        if (typeof snap.tick === "number") this.bridgeStatus.boundFields.tick = true;
        if (Array.isArray(snap.players) && snap.players.length > 0) {
          this.bridgeStatus.boundFields.players = true;
          if (snap.players.some((p) => typeof p.gold === "number")) this.bridgeStatus.boundFields.gold = true;
          if (snap.players.some((p) => typeof p.troops === "number")) this.bridgeStatus.boundFields.troops = true;
        }
        if (Array.isArray(snap.units) && snap.units.length > 0) {
          this.bridgeStatus.boundFields.units = true;
        }
        this.bridgeStatus.boundFields.cameraTransform = Boolean(snap.camera);
  
        return {
          ts,
          tick: snap.tick ?? null,
          selfId: snap.selfId ?? null,
          players: Array.isArray(snap.players) ? snap.players : null,
          units: Array.isArray(snap.units) ? snap.units : null,
          alliances: null,
          events: null,
          mapDims: snap.mapDims ?? null,
          camera: snap.camera ?? null,
        };
      }
  
      exportDiagnostics() {
        return {
          bridgeStatus: this.bridgeStatus,
        };
      }
    }
  
    OFC.SchemaAdapter = SchemaAdapter;
  })();