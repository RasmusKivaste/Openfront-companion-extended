(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    class SchemaAdapter {
      constructor(schemaMap) {
        this.schemaMap = schemaMap;
        this.discoveredSchemas = new Map();
        this.bridgeStatus = {
          attached: false,
          workerCount: 0,
          lastFrameTs: null,
          boundFields: {
            tick: false,
            players: false,
            gold: false,
            troops: false,
            units: false,
            alliances: false,
            cameraTransform: false,
          },
        };
      }
  
      recordDiscovery({ msgType, schema }) {
        this.discoveredSchemas.set(msgType, schema);
      }
  
      updateBridgeStatus(status) {
        Object.assign(this.bridgeStatus, status);
      }
  
      /**
       * Normalizes an incoming worker payload ONLY where verified fields actually exist.
       * Never invents defaults for absent fields (returns null so UI displays "—").
       */
      normalizeFrame(rawFrame, ts) {
        if (!rawFrame || typeof rawFrame !== "object") return null;
        this.bridgeStatus.lastFrameTs = ts;
  
        // Support nested update containers commonly emitted by OpenFront's WorkerClient
        const update = rawFrame.gameUpdate || rawFrame.updates || rawFrame.data || rawFrame;
        if (!update || typeof update !== "object") return null;
  
        const tick = this._extractNumber(update, [this.schemaMap.tickKey, "tick", "currentTick"]);
        if (tick !== null) this.bridgeStatus.boundFields.tick = true;
  
        const rawPlayers = this._extractArray(update, [this.schemaMap.playersKey, "players", "playerUpdates"]);
        const players = rawPlayers ? rawPlayers.map((p) => this._normalizePlayer(p)).filter(Boolean) : null;
        if (players && players.length > 0) this.bridgeStatus.boundFields.players = true;
  
        const rawUnits = this._extractArray(update, [this.schemaMap.unitsKey, "units", "unitUpdates"]);
        const units = rawUnits ? rawUnits.map((u) => this._normalizeUnit(u)).filter(Boolean) : null;
        if (units && units.length > 0) this.bridgeStatus.boundFields.units = true;
  
        const rawAlliances = this._extractArray(update, [this.schemaMap.alliancesKey, "alliances"]);
        if (rawAlliances) this.bridgeStatus.boundFields.alliances = true;
  
        const selfId =
          update[this.schemaMap.selfIdKey] ??
          rawFrame[this.schemaMap.selfIdKey] ??
          update.clientID ??
          null;
  
        if (tick === null && !players && !units && !rawAlliances) {
          return null; // Unrelated worker control message
        }
  
        return {
          ts,
          tick,
          selfId,
          players,
          units,
          alliances: rawAlliances,
          events: Array.isArray(update.events) ? update.events : null,
          mapDims:
            update.mapWidth && update.mapHeight
              ? { width: update.mapWidth, height: update.mapHeight }
              : null,
        };
      }
  
      _normalizePlayer(p) {
        if (!p || typeof p !== "object") return null;
        const id = p.id ?? p.smallID ?? p.clientID ?? null;
        if (id === null) return null;
  
        const gold = this._extractNumber(p, ["gold"]);
        const troops = this._extractNumber(p, ["troops"]);
        if (gold !== null) this.bridgeStatus.boundFields.gold = true;
        if (troops !== null) this.bridgeStatus.boundFields.troops = true;
  
        return {
          id: String(id),
          name: typeof p.name === "string" ? p.name : typeof p.displayName === "string" ? p.displayName : `Player ${id}`,
          team: p.team ?? null,
          isAlive: typeof p.isAlive === "boolean" ? p.isAlive : null,
          isBot: typeof p.isBot === "boolean" ? p.isBot : p.playerType === "BOT" ? true : null,
          gold,
          troops,
          maxTroops: this._extractNumber(p, ["maxTroops", "troopCap"]),
          tiles: this._extractNumber(p, ["tilesOwned", "numTilesOwned", "tiles"]),
          allies: Array.isArray(p.allies) ? p.allies.map(String) : null,
          incomingGoldBySource: p.goldSources && typeof p.goldSources === "object" ? p.goldSources : null,
          inCombat: typeof p.isAttacking === "boolean" ? p.isAttacking : null,
        };
      }
  
      _normalizeUnit(u) {
        if (!u || typeof u !== "object") return null;
        const id = u.id ?? null;
        const type = u.unitType ?? u.type ?? null;
        if (id === null || !type) return null;
  
        return {
          id: String(id),
          type: String(type),
          ownerId: u.ownerID !== undefined ? String(u.ownerID) : u.owner !== undefined ? String(u.owner) : null,
          isActive: typeof u.isActive === "boolean" ? u.isActive : true,
          x: this._extractNumber(u, ["x", "posX"]),
          y: this._extractNumber(u, ["y", "posY"]),
          targetX: this._extractNumber(u, ["targetX", "destX"]),
          targetY: this._extractNumber(u, ["targetY", "destY"]),
          troops: this._extractNumber(u, ["troops"]),
          speed: this._extractNumber(u, ["speed"]),
        };
      }
  
      _extractNumber(obj, keys) {
        for (const k of keys) {
          if (k && typeof obj[k] === "number" && Number.isFinite(obj[k])) return obj[k];
        }
        return null;
      }
  
      _extractArray(obj, keys) {
        for (const k of keys) {
          if (k && Array.isArray(obj[k])) return obj[k];
        }
        return null;
      }
  
      exportDiagnostics() {
        return {
          bridgeStatus: this.bridgeStatus,
          discoveredSchemas: Object.fromEntries(this.discoveredSchemas),
        };
      }
    }
  
    OFC.SchemaAdapter = SchemaAdapter;
  })();