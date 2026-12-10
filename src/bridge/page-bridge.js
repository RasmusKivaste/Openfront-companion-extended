(() => {
    // Runs in MAIN world at document_start.
    // Strictly read-only: passively observes Engine Worker frames without mutating game state or sending intents.
    const CHANNEL = "OFC_TELEMETRY_V1";
    const THROTTLE_MS = 200;
    let lastEmitTs = 0;
    let workerCount = 0;
    let seenMessageTypes = new Set();
  
    function safeSummarizeSchema(obj, depth = 0) {
      if (!obj || typeof obj !== "object" || depth > 2) return typeof obj;
      if (Array.isArray(obj)) {
        return obj.length > 0 ? [`Array(${obj.length})`, safeSummarizeSchema(obj[0], depth + 1)] : ["Array(0)"];
      }
      const keys = Object.keys(obj).slice(0, 20);
      const out = {};
      for (const k of keys) {
        const val = obj[k];
        if (val instanceof ArrayBuffer || ArrayBuffer.isView(val)) {
          out[k] = `${val.constructor.name}(${val.byteLength}B)`;
        } else if (typeof val === "object" && val !== null) {
          out[k] = safeSummarizeSchema(val, depth + 1);
        } else {
          out[k] = typeof val;
        }
      }
      return out;
    }
  
    function forwardToExtension(kind, payload) {
      try {
        window.postMessage({ channel: CHANNEL, kind, payload, ts: Date.now() }, window.location.origin);
      } catch {
        // Non-cloneable payloads are safely ignored
      }
    }
  
    function inspectWorkerMessage(data) {
      if (!data || typeof data !== "object") return;
      const msgType = data.type || data.kind || "unknown";
      if (!seenMessageTypes.has(msgType)) {
        seenMessageTypes.add(msgType);
        forwardToExtension("SCHEMA_DISCOVERY", {
          msgType,
          schema: safeSummarizeSchema(data),
        });
      }
  
      const now = performance.now();
      if (now - lastEmitTs < THROTTLE_MS) return;
      lastEmitTs = now;
  
      // Forward lightweight structured update frames to the isolated schema adapter.
      // Binary buffers (terrain textures) are stripped to prevent clone overhead.
      const clean = {};
      for (const [k, v] of Object.entries(data)) {
        if (v instanceof ArrayBuffer || ArrayBuffer.isView(v) || v instanceof ImageBitmap) continue;
        clean[k] = v;
      }
      forwardToExtension("WORKER_FRAME", clean);
    }
  
    const NativeWorker = window.Worker;
    if (typeof NativeWorker === "function") {
      window.Worker = function PatchedWorker(...args) {
        const instance = new NativeWorker(...args);
        workerCount += 1;
        forwardToExtension("BRIDGE_STATUS", {
          attached: true,
          workerCount,
          scriptUrl: typeof args[0] === "string" ? args[0] : String(args[0] || "blob"),
        });
  
        instance.addEventListener("message", (event) => {
          inspectWorkerMessage(event.data);
        });
  
        return instance;
      };
      window.Worker.prototype = NativeWorker.prototype;
    }
  
    // Passive canvas viewport tracker (no DOM polling; reacts only to resize/wheel/pointer)
    function emitCanvasRect() {
      const canvas = document.querySelector("canvas");
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      forwardToExtension("VIEWPORT_RECT", {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        dpr: window.devicePixelRatio || 1,
      });
    }
  
    window.addEventListener("resize", emitCanvasRect, { passive: true });
    document.addEventListener("DOMContentLoaded", () => setTimeout(emitCanvasRect, 500));
  })();