(() => {
    // Runs in MAIN world at document_start.
    // Strictly read-only: locates the live decoded GameView on client UI components
    // and emits lightweight primitive snapshots without cloning Worker binary buffers.
    const CHANNEL = "OFC_TELEMETRY_V1";
  
    let cachedGameView = null;
    let cachedTransform = null;
    let workerCount = 0;
    let seenWorkerTypes = new Set();
    let lastFoundTag = null;
  
    function toNum(v) {
      if (typeof v === "number" && Number.isFinite(v)) return v;
      if (typeof v === "bigint") return Number(v);
      return null;
    }
  
    function safeCall(obj, fnName, ...args) {
      try {
        if (obj && typeof obj[fnName] === "function") return obj[fnName](...args);
      } catch {
        return undefined;
      }
      return undefined;
    }
  
    function post(kind, payload) {
      try {
        window.postMessage({ channel: CHANNEL, kind, payload, ts: Date.now() }, window.location.origin);
      } catch {
        // Ignore transient frame errors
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
        typeof obj.screenToWorldCoordinates === "function" ||
        (typeof obj.scale === "number" && typeof obj.offsetX === "number")
      );
    }
  
    function scanForClientObjects() {
      // Only inspect custom elements (tag contains "-"), typically 10-35 nodes total (<0.5ms)
      const nodes = document.querySelectorAll("*");
      let foundGame = null;
      let foundTransform = null;
      const customTags = [];
  
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        if (!el.tagName || !el.tagName.includes("-")) continue;
        if (el.id === "ofc-companion-host") continue;
  
        customTags.push(el.tagName.toLowerCase());
        const keys = Object.keys(el);
        for (let k = 0; k < keys.length; k++) {
          const val = el[keys[k]];
          if (!val || typeof val !== "object") continue;
  
          if (!foundGame && isGameViewLike(val)) {
            foundGame = val;
            lastFoundTag = `${el.tagName.toLowerCase()}.${keys[k]}`;
          }
          if (!foundTransform && isTransformLike(val)) {
            foundTransform = val;
          }
  
          // Check one level deeper (e.g. el.gameRenderer.transformHandler or el.client.game)
          if (!foundGame || !foundTransform) {
            const subKeys = Object.keys(val);
            for (let s = 0; s < subKeys.length && s < 25; s++) {
              const sub = val[subKeys[s]];
              if (!sub || typeof sub !== "object") continue;
              if (!foundGame && isGameViewLike(sub)) {
                foundGame = sub;
                lastFoundTag = `${el.tagName.toLowerCase()}.${keys[k]}.${subKeys[s]}`;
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
      cachedTransform = foundTransform;
  
      return { foundGame: Boolean(foundGame), foundTransform: Boolean(foundTransform), customTags: customTags.slice(0, 30) };
    }
  
    function readTileXY(gv, tileRef) {
      if (tileRef === null || tileRef === undefined) return { x: null, y: null };
      if (typeof tileRef === "object" && typeof tileRef.x === "number" && typeof tileRef.y === "number") {
        return { x: tileRef.x, y: tileRef.y };
      }
      const x = toNum(safeCall(gv, "x", tileRef));
      const y = toNum(safeCall(gv, "y", tileRef));
      return { x, y };
    }
  
    function sampleGameView() {
      // Re-validate cached GameView (handles match end / lobby return)
      if (cachedGameView) {
        const tickCheck = toNum(safeCall(cachedGameView, "ticks"));
        const playersCheck = safeCall(cachedGameView, "players");
        if (tickCheck === null && !Array.isArray(playersCheck)) {
          cachedGameView = null;
          cachedTransform = null;
        }
      }
  
      if (!cachedGameView) {
        const scan = scanForClientObjects();
        post("BRIDGE_STATUS", {
          attached: true,
          workerCount,
          gameViewBound: scan.foundGame,
          transformBound: scan.foundTransform,
          sourcePath: lastFoundTag,
          customTags: scan.customTags,
          seenWorkerTypes: Array.from(seenWorkerTypes),
        });
        if (!cachedGameView) return;
      }
  
      const gv = cachedGameView;
      const tick = toNum(safeCall(gv, "ticks"));
      const myPlayer = safeCall(gv, "myPlayer");
      const selfId = myPlayer
        ? String(safeCall(myPlayer, "id") ?? safeCall(myPlayer, "smallID") ?? myPlayer.id ?? "")
        : null;
  
      const rawPlayers = safeCall(gv, "players") || [];
      const players = [];
      for (let i = 0; i < rawPlayers.length; i++) {
        const p = rawPlayers[i];
        if (!p) continue;
        const id = safeCall(p, "id") ?? safeCall(p, "smallID") ?? p.id;
        if (id === undefined || id === null) continue;
  
        const alliesRaw = safeCall(p, "allies");
        const allies = Array.isArray(alliesRaw)
          ? alliesRaw.map((a) => String(safeCall(a, "id") ?? a?.id ?? a))
          : null;
  
        players.push({
          id: String(id),
          name: String(safeCall(p, "displayName") ?? safeCall(p, "name") ?? p.name ?? `Player ${id}`),
          team: safeCall(p, "team") ?? p.team ?? null,
          isAlive: typeof safeCall(p, "isAlive") === "boolean" ? safeCall(p, "isAlive") : null,
          isBot:
            safeCall(p, "type") === "BOT" ||
            safeCall(p, "isBot") === true ||
            p.playerType === "BOT"
              ? true
              : false,
          gold: toNum(safeCall(p, "gold") ?? p.gold),
          troops: toNum(safeCall(p, "troops") ?? p.troops),
          maxTroops: toNum(safeCall(p, "maxTroops") ?? safeCall(gv, "maxTroops", p)),
          tiles: toNum(safeCall(p, "numTilesOwned") ?? safeCall(p, "tilesOwned") ?? p.numTilesOwned),
          allies,
          inCombat: Array.isArray(safeCall(p, "outgoingAttacks"))
            ? safeCall(p, "outgoingAttacks").length > 0
            : null,
        });
      }
  
      const rawUnits = safeCall(gv, "units") || [];
      const units = [];
      for (let i = 0; i < rawUnits.length; i++) {
        const u = rawUnits[i];
        if (!u) continue;
        const isActive = typeof safeCall(u, "isActive") === "boolean" ? safeCall(u, "isActive") : true;
        if (!isActive) continue;
  
        const uType = String(safeCall(u, "type") ?? u.type ?? "");
        if (!uType) continue;
  
        const ownerObj = safeCall(u, "owner");
        const ownerId = ownerObj
          ? String(safeCall(ownerObj, "id") ?? safeCall(ownerObj, "smallID") ?? ownerObj.id ?? "")
          : u.ownerID !== undefined
            ? String(u.ownerID)
            : null;
  
        const pos = readTileXY(gv, safeCall(u, "tile"));
        const target = readTileXY(gv, safeCall(u, "targetTile"));
  
        units.push({
          id: String(safeCall(u, "id") ?? u.id ?? i),
          type: uType,
          ownerId,
          isActive: true,
          x: pos.x,
          y: pos.y,
          targetX: target.x,
          targetY: target.y,
          troops: toNum(safeCall(u, "troops") ?? u.troops),
          speed: null,
        });
      }
  
      const mapWidth = toNum(safeCall(gv, "width"));
      const mapHeight = toNum(safeCall(gv, "height"));
  
      // Extract lightweight camera transform params if available (never passes functions across postMessage)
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
        selfId: selfId || null,
        players,
        units,
        mapDims: mapWidth && mapHeight ? { width: mapWidth, height: mapHeight } : null,
        camera,
        sourcePath: lastFoundTag,
      });
    }
  
    // Lightweight Worker detector ONLY (zero message cloning — never impacts FPS)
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
  
        // Trigger fast scan shortly after match worker spawns
        setTimeout(sampleGameView, 400);
        setTimeout(sampleGameView, 1500);
        return instance;
      };
      window.Worker.prototype = NativeWorker.prototype;
    }
  
    // Adaptive sampler: 500ms in active match, 1500ms while waiting in lobby
    function scheduleLoop() {
      sampleGameView();
      setTimeout(scheduleLoop, cachedGameView ? 500 : 1500);
    }
  
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => setTimeout(scheduleLoop, 500));
    } else {
      setTimeout(scheduleLoop, 500);
    }
  })();