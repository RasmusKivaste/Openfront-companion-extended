(() => {
    // Runs in MAIN world at document_start.
    // Strictly read-only: reads decoded GameView state and resolves target tile ownership
    // so naval alerts only trigger for boats heading to the player's own land.
    const CHANNEL = "OFC_TELEMETRY_V1";
  
    let cachedGameView = null;
    let cachedHostEl = null;
    let cachedHostPath = null;
    let cachedTransform = null;
    let workerCount = 0;
    let seenWorkerTypes = new Set();
    let lastError = null;
    let postErrors = 0;
  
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
          // Try next candidate key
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
  
    function readTileOwnerId(gv, tileRef) {
      if (tileRef === null || tileRef === undefined) return null;
      try {
        const ownerObj = readProp(gv, ["owner"], tileRef);
        if (ownerObj && typeof ownerObj === "object") {
          const oid = toStr(readProp(ownerObj, ["id", "smallID"]));
          if (oid) return oid;
        }
      } catch {
        // Ignore if owner() isn't callable on this ref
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
      const myPlayer = readProp(gv, ["myPlayer"]);
      const selfId = myPlayer ? toStr(readProp(myPlayer, ["id", "smallID", "clientID"])) : null;
  
      let rawPlayers = toList(readProp(gv, ["players", "allPlayers", "playerViews"]));
      const players = [];
  
      for (let i = 0; i < rawPlayers.length; i++) {
        const p = rawPlayers[i];
        if (!p || typeof p !== "object") continue;
  
        const id = toStr(readProp(p, ["id", "smallID", "clientID"]));
        if (!id) continue;
  
        const alliesRaw = toList(readProp(p, ["allies"]));
        const allies = alliesRaw.length
          ? alliesRaw.map((a) => toStr(typeof a === "object" ? readProp(a, ["id", "smallID"]) : a)).filter(Boolean)
          : [];
  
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
          inCombat: attacksRaw.length > 0,
        });
      }
  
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
      const seenUnitTypes = new Set();
  
      for (let i = 0; i < rawUnits.length; i++) {
        const u = rawUnits[i];
        if (!u || typeof u !== "object") continue;
  
        const active = toBool(readProp(u, ["isActive"]));
        if (active === false) continue;
  
        const rawType = toStr(readProp(u, ["type", "unitType"]));
        if (!rawType) continue;
  
        const normType = normalizeUnitType(rawType);
        if (seenUnitTypes.size < 15) seenUnitTypes.add(rawType);
  
        const ownerObj = readProp(u, ["owner"]);
        const ownerId =
          ownerObj && typeof ownerObj === "object"
            ? toStr(readProp(ownerObj, ["id", "smallID"]))
            : toStr(readProp(u, ["ownerID", "ownerId"]));
  
        const posRef = readProp(u, ["tile", "position"]);
        const targetRef = readProp(u, ["targetTile", "target"]);
        const pos = readTileXY(gv, posRef);
        const target = readTileXY(gv, targetRef);
        const targetOwnerId = readTileOwnerId(gv, targetRef);
  
        units.push({
          id: toStr(readProp(u, ["id"])) || String(i),
          type: normType,
          ownerId,
          targetOwnerId,
          isActive: true,
          x: pos.x,
          y: pos.y,
          targetX: target.x,
          targetY: target.y,
          troops: toNum(readProp(u, ["troops"])),
          speed: null,
        });
      }
  
      const mapWidth = toNum(readProp(gv, ["width"]));
      const mapHeight = toNum(readProp(gv, ["height"]));
  
      let camera = null;
      if (cachedTransform && typeof cachedTransform.worldToScreenCoordinates === "function") {
        try {
          const p0 = cachedTransform.worldToScreenCoordinates({ x: 0, y: 0 });
          const p1 = cachedTransform.worldToScreenCoordinates({ x: 100, y: 100 });
          if (p0 && p1 && Number.isFinite(p0.x) && Number.isFinite(p1.x)) {
            camera = {
              originX: p0.x,
              originY: p0.y,
              scaleX: (p1.x - p0.x) / 100,
              scaleY: (p1.y - p0.y) / 100,
            };
          }
        } catch {
          camera = null;
        }
      }
  
      post("LIVE_SNAPSHOT", {
        tick,
        selfId,
        players,
        units,
        sampleUnitTypes: Array.from(seenUnitTypes),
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
  
    function scheduleLoop() {
      try {
        sampleGameView();
      } catch (err) {
        lastError = err?.message || String(err);
      } finally {
        setTimeout(scheduleLoop, cachedGameView ? 500 : 1200);
      }
    }
  
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => setTimeout(scheduleLoop, 500));
    } else {
      setTimeout(scheduleLoop, 500);
    }
  })();