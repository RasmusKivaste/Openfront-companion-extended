(() => {
    const OFC = (window.OFC = window.OFC || {});
    const STORAGE_KEY = "ofc_settings_v1";
  
    function deepMerge(base, override) {
      if (!override || typeof override !== "object") return structuredClone(base);
      const out = structuredClone(base);
      for (const [k, v] of Object.entries(override)) {
        if (v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object") {
          out[k] = deepMerge(out[k], v);
        } else {
          out[k] = v;
        }
      }
      return out;
    }
  
    OFC.Storage = {
      async load() {
        try {
          const res = await chrome.storage.local.get(STORAGE_KEY);
          return deepMerge(OFC.DEFAULT_SETTINGS, res[STORAGE_KEY]);
        } catch {
          return structuredClone(OFC.DEFAULT_SETTINGS);
        }
      },
  
      async save(settings) {
        try {
          await chrome.storage.local.set({ [STORAGE_KEY]: settings });
        } catch (err) {
          console.warn("[OFC] Failed to persist settings:", err);
        }
      },
  
      async resetLayout(currentSettings) {
        const next = {
          ...currentSettings,
          layout: structuredClone(OFC.DEFAULT_SETTINGS.layout),
        };
        await this.save(next);
        return next;
      },
    };
  })();