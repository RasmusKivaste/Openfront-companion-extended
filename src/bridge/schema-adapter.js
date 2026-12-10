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
          currentTick: null,
          playerCount: 0,
          unitCount: 0,
          selfId: null,
          sampleUnitTypes: [],
          lastFrameTs: null,
          lastError: null,
          postErrors: 0,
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
        this.bridgeStatus.currentTick = snap.tick ?? null;
        this.bridgeStatus.selfId = snap.selfId ?? null;
        this.bridgeStatus.lastError = snap.lastError ?? null;
        this.bridgeStatus.postErrors = snap.postErrors ?? 0;
        if (snap.sourcePath) this.bridgeStatus.sourcePath = snap.sourcePath;
        if (Array.isArray(snap.sampleUnitTypes) && snap.sampleUnitTypes.length > 0) {
          this.bridgeStatus.sampleUnitTypes = snap.sampleUnitTypes;
        }
  
        if (typeof snap.tick === "number") this.bridgeStatus.boundFields.tick = true;
  
        const players = Array.isArray(snap.players) ? snap.players : [];
        this.bridgeStatus.playerCount = players.length;
        if (players.length > 0) {
          this.bridgeStatus.boundFields.players = true;
          if (players.some((p) => typeof p.gold === "number")) this.bridgeStatus.boundFields.gold = true;
          if (players.some((p) => typeof p.troops === "number")) this.bridgeStatus.boundFields.troops = true;
        }
  
        const units = Array.isArray(snap.units) ? snap.units : [];
        this.bridgeStatus.unitCount = units.length;
        if (units.length > 0) {
          this.bridgeStatus.boundFields.units = true;
        }
  
        this.bridgeStatus.transformBound = Boolean(snap.camera);
        this.bridgeStatus.boundFields.cameraTransform = Boolean(snap.camera);
  
        return {
          ts,
          tick: snap.tick ?? null,
          selfId: snap.selfId ?? null,
          players,
          units,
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