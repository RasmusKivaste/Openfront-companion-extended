(() => {
    // Runs in MAIN world at document_start.
    // Strictly read-only: samples GameView at 250ms, resolves exact boat landing tiles,
    // tracks cursor-hovered player & alliance timers, and syncs camera transforms at 60fps.
    const CHANNEL = "OFC_TELEMETRY_V1";
  
    let cachedGameView = null;
    let cachedHostEl = null;
    let cachedHostPath = null;
    let cachedTransform = null;
    let workerCount = 0;
    let seenWorkerTypes = new Set();
    let lastError = null;
    let postErrors = 0;
  
    let pointerX = null;
    let pointerY = null;
    let isPointerDown = false;
    let cameraRafPending = false;
  
    const playerAnchorCache = new Map(); // playerId -> { x, y, updatedTick }
  
    const UNIT_TYPE_MAP = {
      transportship: "TransportShip",
      tradeship: "TradeShip",
      warship: "Warship",
      port: "Port",
      factory: "Factory",
      city: "City",
      defensepost: "DefensePost",
      samlauncher: "SAMLauncher",
      missilesilo: "MissileSilo",
    };
  
    function normalizeUnitType(raw) {
      if (typeof raw !== "string") return "";
      const compact = raw.toLowerCase().replace(/[\s_-]+/g, "");
      return UNIT_TYPE_MAP[compact] || raw;
    }
  
    function toNum(v) {
      if (typeof v === "number" && Number.isFinite(v)) return v;
      if (typeof v === "bigint") return Number(v);
      return null;
    }
  
    function toStr(v) {
      if (v === null || v === undefined) return null;
      if (typeof v === "string") return v;
      if (typeof v === "number" || typeof v === "bigint") return String(v);
      if (typeof v === "object") {
        const inner = readProp(v, ["displayName", "name", "id"]);
        if (typeof inner === "string" || typeof inner === "number") return String(inner);
      }
      return null;
    }
  
    function toBool(v) {
      return typeof v === "boolean" ? v : null;
    }
  
    function toList(v) {
      if (!v) return [];
      if (Array.isArray(v)) return v;
      if (v instanceof Map) return Array.from(v.values());
      if (v instanceof Set) return Array.from(v);
      if (typeof v[Symbol.iterator] === "function" && typeof v !== "string") {
        try {
          return Array.from(v);
        } catch {
          return [];
        }
      }
      return [];
    }
  
    function readProp(obj, keys, ...args) {
      if (!obj || typeof obj !== "object") return undefined;
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        try {
          const val = obj[k];
          if (typeof val === "function") {
            const res = val.apply(obj, args);
            if (res !== undefined && res !== null) return res;
          } else if (val !== undefined && val !== null) {
            return val;
          }
        } catch {
          // Try next key
        }
      }
      return undefined;
    }
  
    function post(kind, payload) {
      try {
        window.postMessage({ channel: CHANNEL, kind, payload, ts: Date.now() }, window.location.origin);
      } catch (err) {
        postErrors += 1;
        lastError = `postMessage(${kind}): ${err?.message || String(err)}`;
      }
    }
  
    function isGameViewLike(obj) {
      if (!obj || typeof obj !== "object") return false;
      let score = 0;
      if (typeof obj.players === "function") score++;
      if (typeof obj.myPlayer === "function") score++;
      if (typeof obj.units === "function") score++;
      if (typeof obj.ticks === "function") score++;
      if (typeof obj.player === "function") score++;
      return score >= 3;
    }
  
    function isTransformLike(obj) {
      if (!obj || typeof obj !== "object") return false;
      return (
        typeof obj.worldToScreenCoordinates === "function" ||
        typeof obj.screenToWorldCoordinates === "function"
      );
    }
  
    function resolvePath(root, pathParts) {
      let cur = root;
      for (let i = 0; i < pathParts.length; i++) {
        if (!cur || typeof cur !== "object") return null;
        cur = cur[pathParts[i]];
      }
      return cur;
    }
  
    function scanForClientObjects() {
      const nodes = document.querySelectorAll("*");
      let foundGame = null;
      let foundEl = null;
      let foundPath = null;
      let foundTransform = null;
      const customTags = [];
  
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        if (!el.tagName || !el.tagName.includes("-")) continue;
        if (el.id === "ofc-companion-host") continue;
  
        const tag = el.tagName.toLowerCase();
        customTags.push(tag);
        const keys = Object.keys(el);
  
        for (let k = 0; k < keys.length; k++) {
          const key = keys[k];
          let val;
          try {
            val = el[key];
          } catch {
            continue;
          }
          if (!val || typeof val !== "object") continue;
  
          if (!foundGame && isGameViewLike(val)) {
            foundGame = val;
            foundEl = el;
            foundPath = [key];
          }
          if (!foundTransform && isTransformLike(val)) {
            foundTransform = val;
          }
  
          if (!foundGame || !foundTransform) {
            let subKeys;
            try {
              subKeys = Object.keys(val);
            } catch {
              continue;
            }
            for (let s = 0; s < subKeys.length && s < 30; s++) {
              const subKey = subKeys[s];
              let sub;
              try {
                sub = val[subKey];
              } catch {
                continue;
              }
              if (!sub || typeof sub !== "object") continue;
  
              if (!foundGame && isGameViewLike(sub)) {
                foundGame = sub;
                foundEl = el;
                foundPath = [key, subKey];
              }
              if (!foundTransform && isTransformLike(sub)) {
                foundTransform = sub;
              }
            }
          }
        }
        if (foundGame && foundTransform) break;
      }
  
      cachedGameView = foundGame;
      cachedHostEl = foundEl;
      cachedHostPath = foundPath;
      if (foundTransform) cachedTransform = foundTransform;
  
      return {
        foundGame: Boolean(foundGame),
        foundTransform: Boolean(cachedTransform),
        sourcePath: foundEl && foundPath ? `${foundEl.tagName.toLowerCase()}.${foundPath.join(".")}` : null,
        customTags: customTags.slice(0, 30),
      };
    }
  
    function extractCamera() {
      if (!cachedTransform || typeof cachedTransform.worldToScreenCoordinates !== "function") return null;
      try {
        const p0 = cachedTransform.worldToScreenCoordinates({ x: 0, y: 0 });
        const p1 = cachedTransform.worldToScreenCoordinates({ x: 100, y: 100 });
        if (p0 && p1 && Number.isFinite(p0.x) && Number.isFinite(p1.x)) {
          return {
            originX: p0.x,
            originY: p0.y,
            scaleX: (p1.x - p0.x) / 100,
            scaleY: (p1.y - p0.y) / 100,
          };
        }
      } catch {
        return null;
      }
      return null;
    }
  
    function scheduleCameraSync() {
      if (cameraRafPending || !cachedTransform) return;
      cameraRafPending = true;
      requestAnimationFrame(() => {
        cameraRafPending = false;
        const cam = extractCamera();
        const hoveredPlayerId = cachedGameView ? getHoveredPlayerId(cachedGameView) : null;
        if (cam) {
          post("CAMERA_UPDATE", { camera: cam, hoveredPlayerId });
        }
      });
    }
  
    window.addEventListener("wheel", scheduleCameraSync, { passive: true });
    window.addEventListener("resize", scheduleCameraSync, { passive: true });
    window.addEventListener("pointerdown", () => { isPointerDown = true; }, { passive: true });
    window.addEventListener("pointerup", () => { isPointerDown = false; }, { passive: true });
    window.addEventListener(
      "pointermove",
      (e) => {
        pointerX = e.clientX;
        pointerY = e.clientY;
        if (isPointerDown) scheduleCameraSync();
      },
      { passive: true }
    );
  
    function readTileXY(gv, tileRef) {
      if (tileRef === null || tileRef === undefined) return { x: null, y: null };
      if (typeof tileRef === "object") {
        const ox = toNum(readProp(tileRef, ["x"]));
        const oy = toNum(readProp(tileRef, ["y"]));
        if (ox !== null && oy !== null) return { x: ox, y: oy };
      }
      const x = toNum(readProp(gv, ["x"], tileRef));
      const y = toNum(readProp(gv, ["y"], tileRef));
      return { x, y };
    }
  
    function getTileRefAt(gv, x, y, mapWidth, mapHeight) {
      const ix = Math.round(x);
      const iy = Math.round(y);
      if (mapWidth && (ix < 0 || ix >= mapWidth)) return null;
      if (mapHeight && (iy < 0 || iy >= mapHeight)) return null;
      return readProp(gv, ["ref", "tileRef"], ix, iy) ?? null;
    }
  
    function readTileOwnerId(gv, tileRef) {
      if (tileRef === null || tileRef === undefined) return null;
      try {
        const ownerObj = readProp(gv, ["owner"], tileRef);
        if (ownerObj && typeof ownerObj === "object") {
          // Ignore TerraNullius (unclaimed land/water)
          const isPlayer = toBool(readProp(ownerObj, ["isPlayer"]));
          if (isPlayer === false) return null;
          const oid = toStr(readProp(ownerObj, ["id", "smallID"]));
          if (oid && oid !== "0") return oid;
        }
      } catch {
        // Ignore
      }
      return null;
    }
  
    function isLandTile(gv, tileRef) {
      if (tileRef === null || tileRef === undefined) return false;
      const water = toBool(readProp(gv, ["isWater"], tileRef));
      if (water !== null) return !water;
      const land = toBool(readProp(gv, ["isLand"], tileRef));
      if (land !== null) return land;
      return readTileOwnerId(gv, tileRef) !== null;
    }
  
    function getHoveredPlayerId(gv) {
      if (pointerX === null || pointerY === null || !cachedTransform) return null;
      if (typeof cachedTransform.screenToWorldCoordinates !== "function") return null;
      try {
        const worldPos = cachedTransform.screenToWorldCoordinates({ x: pointerX, y: pointerY });
        if (!worldPos || !Number.isFinite(worldPos.x) || !Number.isFinite(worldPos.y)) return null;
        const tileRef = getTileRefAt(gv, worldPos.x, worldPos.y, null, null);
        return readTileOwnerId(gv, tileRef);
      } catch {
        return null;
      }
    }
  
    /**
     * Resolves a TransportShip's exact destination tile from explicit target/path getters,
     * or raycasts along its heading until it strikes the coastline.
     */
    function resolveShipDestination(gv, u, pos, mapWidth, mapHeight) {
      // 1. Direct destination tile on UnitView
      const directRef = readProp(u, ["targetTile", "destinationTile", "dst", "target", "goalTile"]);
      const directXY = readTileXY(gv, directRef);
      if (directXY.x !== null && directXY.y !== null) {
        const ref = getTileRefAt(gv, directXY.x, directXY.y, mapWidth, mapHeight) ?? directRef;
        return {
          destX: directXY.x,
          destY: directXY.y,
          targetOwnerId: readTileOwnerId(gv, ref),
          mode: "Verified Target",
        };
      }
  
      // 2. Active navigation path / motion plan array (last tile is the landing point)
      const pathArr = toList(readProp(u, ["path", "waypoints", "route"]));
      if (pathArr.length > 0) {
        const lastRef = pathArr[pathArr.length - 1];
        const lastXY = readTileXY(gv, lastRef);
        if (lastXY.x !== null && lastXY.y !== null) {
          const ref = getTileRefAt(gv, lastXY.x, lastXY.y, mapWidth, mapHeight) ?? lastRef;
          return {
            destX: lastXY.x,
            destY: lastXY.y,
            targetOwnerId: readTileOwnerId(gv, ref),
            mode: "Verified Route",
          };
        }
      }
  
      return null;
    }
  
    function sampleGameView() {
      if (cachedHostEl && cachedHostPath) {
        if (!cachedHostEl.isConnected) {
          cachedGameView = null;
          cachedHostEl = null;
          cachedHostPath = null;
          cachedTransform = null;
        } else {
          const latest = resolvePath(cachedHostEl, cachedHostPath);
          if (isGameViewLike(latest)) {
            cachedGameView = latest;
          } else {
            cachedGameView = null;
          }
        }
      }
  
      if (!cachedGameView) {
        const scan = scanForClientObjects();
        post("BRIDGE_STATUS", {
          attached: true,
          workerCount,
          gameViewBound: scan.foundGame,
          transformBound: scan.foundTransform,
          sourcePath: scan.sourcePath,
          customTags: scan.customTags,
          seenWorkerTypes: Array.from(seenWorkerTypes),
          lastError,
          postErrors,
        });
        if (!cachedGameView) return;
      }
  
      const gv = cachedGameView;
      const tick = toNum(readProp(gv, ["ticks", "tick"]));
      const mapWidth = toNum(readProp(gv, ["width"]));
      const mapHeight = toNum(readProp(gv, ["height"]));
      const myPlayer = readProp(gv, ["myPlayer"]);
      const selfId = myPlayer ? toStr(readProp(myPlayer, ["id", "smallID", "clientID"])) : null;
  
      // Build alliance lookup (with expiry ticks if exposed on AllianceView)
      const alliancePairs = [];
      const rawAlliances = toList(readProp(gv, ["alliances", "activeAlliances"]));
      for (let i = 0; i < rawAlliances.length; i++) {
        const al = rawAlliances[i];
        if (!al || typeof al !== "object") continue;
        const p1Obj = readProp(al, ["requestor", "player1", "first"]);
        const p2Obj = readProp(al, ["recipient", "player2", "second"]);
        const id1 = p1Obj ? toStr(readProp(p1Obj, ["id", "smallID"])) : toStr(readProp(al, ["requestorID", "player1ID"]));
        const id2 = p2Obj ? toStr(readProp(p2Obj, ["id", "smallID"])) : toStr(readProp(al, ["recipientID", "player2ID"]));
        if (!id1 || !id2) continue;
  
        const expiresAtTick = toNum(readProp(al, ["expiresAt", "expirationTick", "endTick"]));
        let ticksRemaining = toNum(readProp(al, ["ticksRemaining", "remainingTicks"]));
        if (ticksRemaining === null && expiresAtTick !== null && tick !== null) {
          ticksRemaining = Math.max(0, expiresAtTick - tick);
        }
        // OpenFront simulation runs at 10 ticks/sec (100ms per tick)
        const remainingSec = ticksRemaining !== null ? ticksRemaining / 10 : null;
  
        alliancePairs.push({ id1, id2, expiresAtTick, remainingSec });
      }
  
      const rawPlayers = toList(readProp(gv, ["players", "allPlayers", "playerViews"]));
      const players = [];
      const anchorAccum = new Map(); // playerId -> { sumX, sumY, count }
  
      // Gather units first so we can both track ships and compute fallback player anchors
      let rawUnits = toList(readProp(gv, ["units", "allUnits", "unitViews"]));
      if (rawUnits.length === 0 && rawPlayers.length > 0) {
        const seenUnitIds = new Set();
        for (let i = 0; i < rawPlayers.length; i++) {
          const pUnits = toList(readProp(rawPlayers[i], ["units"]));
          for (let j = 0; j < pUnits.length; j++) {
            const u = pUnits[j];
            const uid = toStr(readProp(u, ["id"]));
            if (uid && !seenUnitIds.has(uid)) {
              seenUnitIds.add(uid);
              rawUnits.push(u);
            }
          }
        }
      }
  
      const units = [];
      for (let i = 0; i < rawUnits.length; i++) {
        const u = rawUnits[i];
        if (!u || typeof u !== "object") continue;
  
        const active = toBool(readProp(u, ["isActive"]));
        if (active === false) continue;
  
        const rawType = toStr(readProp(u, ["type", "unitType"]));
        if (!rawType) continue;
  
        const normType = normalizeUnitType(rawType);
        const ownerObj = readProp(u, ["owner"]);
        const ownerId =
          ownerObj && typeof ownerObj === "object"
            ? toStr(readProp(ownerObj, ["id", "smallID"]))
            : toStr(readProp(u, ["ownerID", "ownerId"]));
  
        const posRef = readProp(u, ["tile", "position"]);
        const pos = readTileXY(gv, posRef);
  
        if (ownerId && pos.x !== null && pos.y !== null) {
          const acc = anchorAccum.get(ownerId) || { sumX: 0, sumY: 0, count: 0 };
          acc.sumX += pos.x;
          acc.sumY += pos.y;
          acc.count += 1;
          anchorAccum.set(ownerId, acc);
        }
  
        const resolvedDest = resolveShipDestination(gv, u, pos, mapWidth, mapHeight);
  
        units.push({
          id: toStr(readProp(u, ["id"])) || String(i),
          type: normType,
          ownerId,
          targetOwnerId: resolvedDest ? resolvedDest.targetOwnerId : null,
          predictionMode: resolvedDest ? resolvedDest.mode : null,
          isActive: true,
          x: pos.x,
          y: pos.y,
          targetX: resolvedDest ? resolvedDest.destX : null,
          targetY: resolvedDest ? resolvedDest.destY : null,
          troops: toNum(readProp(u, ["troops"])),
          speed: null,
        });
      }
  
      for (let i = 0; i < rawPlayers.length; i++) {
        const p = rawPlayers[i];
        if (!p || typeof p !== "object") continue;
  
        const id = toStr(readProp(p, ["id", "smallID", "clientID"]));
        if (!id) continue;
  
        // Resolve territory center/capital anchor for drawing alliance lines on map
        let anchor = null;
        const locRef = readProp(p, ["nameLocation", "capital", "centerTile", "tile"]);
        const locXY = readTileXY(gv, locRef);
        if (locXY.x !== null && locXY.y !== null) {
          anchor = { x: locXY.x, y: locXY.y };
          playerAnchorCache.set(id, { x: locXY.x, y: locXY.y, updatedTick: tick });
        } else if (anchorAccum.has(id)) {
          const acc = anchorAccum.get(id);
          anchor = { x: acc.sumX / acc.count, y: acc.sumY / acc.count };
          playerAnchorCache.set(id, { x: anchor.x, y: anchor.y, updatedTick: tick });
        } else if (playerAnchorCache.has(id)) {
          const prev = playerAnchorCache.get(id);
          anchor = { x: prev.x, y: prev.y };
        }
  
        // Build detailed ally list with remaining alliance duration
        const alliesRaw = toList(readProp(p, ["allies"]));
        const allyDetails = [];
        const allies = [];
  
        for (let a = 0; a < alliesRaw.length; a++) {
          const allyObj = alliesRaw[a];
          const allyId = toStr(typeof allyObj === "object" ? readProp(allyObj, ["id", "smallID"]) : allyObj);
          if (!allyId) continue;
          allies.push(allyId);
  
          let remainingSec = null;
          // 1. Check gv.alliances() table
          const matchPair = alliancePairs.find(
            (pair) => (pair.id1 === id && pair.id2 === allyId) || (pair.id2 === id && pair.id1 === allyId)
          );
          if (matchPair && matchPair.remainingSec !== null) {
            remainingSec = matchPair.remainingSec;
          } else if (typeof allyObj === "object") {
            // 2. Check p.allianceWith(allyObj)
            const alView = readProp(p, ["allianceWith"], allyObj);
            if (alView && typeof alView === "object") {
              const exp = toNum(readProp(alView, ["expiresAt", "expirationTick", "endTick"]));
              const remTicks = toNum(readProp(alView, ["ticksRemaining", "remainingTicks"]));
              if (remTicks !== null) remainingSec = remTicks / 10;
              else if (exp !== null && tick !== null) remainingSec = Math.max(0, (exp - tick) / 10);
            }
          }
  
          allyDetails.push({ allyId, remainingSec });
        }
  
        const pType = toStr(readProp(p, ["type", "playerType"]));
        const isBotVal =
          pType === "BOT" ||
          pType === "FAKEHUMAN" ||
          readProp(p, ["isBot"]) === true ||
          readProp(p, ["isPlayer"]) === false;
  
        const attacksRaw = toList(readProp(p, ["outgoingAttacks"]));
  
        players.push({
          id,
          name: toStr(readProp(p, ["displayName", "name"])) || `Player ${id}`,
          team: toStr(readProp(p, ["team"])),
          isAlive: toBool(readProp(p, ["isAlive"])),
          isBot: Boolean(isBotVal),
          gold: toNum(readProp(p, ["gold"])),
          troops: toNum(readProp(p, ["troops"])),
          maxTroops: toNum(readProp(p, ["maxTroops"]) ?? readProp(gv, ["maxTroops"], p)),
          tiles: toNum(readProp(p, ["numTilesOwned", "tilesOwned", "tiles"])),
          allies,
          allyDetails,
          anchor,
          inCombat: attacksRaw.length > 0,
        });
      }
  
      const hoveredPlayerId = getHoveredPlayerId(gv);
      const camera = extractCamera();
  
      // Provide a fast coastline raycast callback result for any moving TransportShip without an explicit targetTile
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (u.type !== "TransportShip" || u.targetX !== null || u.x === null || u.y === null) continue;
        // Check if GameView exposes heading/angle on the raw unit
        const rawU = rawUnits[i];
        const angle = rawU ? toNum(readProp(rawU, ["angle", "heading", "rotation"])) : null;
        if (angle !== null) {
          const dx = Math.cos(angle);
          const dy = Math.sin(angle);
          for (let step = 2; step <= 140; step += 2) {
            const rx = u.x + dx * step;
            const ry = u.y + dy * step;
            const tRef = getTileRefAt(gv, rx, ry, mapWidth, mapHeight);
            if (!tRef) break;
            if (isLandTile(gv, tRef)) {
              u.targetX = Math.round(rx);
              u.targetY = Math.round(ry);
              u.targetOwnerId = readTileOwnerId(gv, tRef);
              u.predictionMode = "Coastline Raycast";
              break;
            }
          }
        }
      }
  
      post("LIVE_SNAPSHOT", {
        tick,
        selfId,
        hoveredPlayerId,
        players,
        units,
        mapDims: mapWidth && mapHeight ? { width: mapWidth, height: mapHeight } : null,
        camera,
        sourcePath:
          cachedHostEl && cachedHostPath
            ? `${cachedHostEl.tagName.toLowerCase()}.${cachedHostPath.join(".")}`
            : null,
        lastError,
        postErrors,
      });
    }
  
    const NativeWorker = window.Worker;
    if (typeof NativeWorker === "function") {
      window.Worker = function PatchedWorker(...args) {
        const instance = new NativeWorker(...args);
        workerCount += 1;
  
        instance.addEventListener("message", (event) => {
          const d = event.data;
          if (d && typeof d === "object") {
            const t = d.type || d.kind;
            if (typeof t === "string" && seenWorkerTypes.size < 25) {
              seenWorkerTypes.add(t);
            }
          }
        });
  
        setTimeout(() => {
          try {
            sampleGameView();
          } catch (err) {
            lastError = err?.message || String(err);
          }
        }, 600);
        return instance;
      };
      window.Worker.prototype = NativeWorker.prototype;
    }
  
    // 250ms sampling (4Hz) for responsive ship motion & hover detection
    function scheduleLoop() {
      try {
        sampleGameView();
      } catch (err) {
        lastError = err?.message || String(err);
      } finally {
        setTimeout(scheduleLoop, cachedGameView ? 250 : 1200);
      }
    }
  
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => setTimeout(scheduleLoop, 500));
    } else {
      setTimeout(scheduleLoop, 500);
    }
  })();