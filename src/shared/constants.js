(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    OFC.CHANNEL = "OFC_TELEMETRY_V1";
  
    OFC.COLORS = Object.freeze({
      positive: "#10B981",
      negative: "#EF4444",
      warning: "#F59E0B",
      neutral: "#3B82F6",
      special: "#A855F7",
      muted: "#64748B",
      textPrimary: "#E2E8F0",
      textSecondary: "#94A3B8",
    });
  
    OFC.ACCENT_PRESETS = Object.freeze({
      slateBlue: "#3B82F6",
      emerald: "#10B981",
      indigo: "#6366F1",
      cyan: "#06B6D4",
      amber: "#F59E0B",
    });
  
    OFC.UNIT_TYPES = Object.freeze({
      TRANSPORT: "TransportShip",
      TRADE: "TradeShip",
      WARSHIP: "Warship",
      PORT: "Port",
      FACTORY: "Factory",
      CITY: "City",
      DEFENSE_POST: "DefensePost",
      SAM: "SAMLauncher",
      SILO: "MissileSilo",
    });
  
    OFC.DEFAULT_SETTINGS = Object.freeze({
      mode: "compact", // "compact" | "advanced"
      visible: true,
      activeTab: "overview",
      accentColor: "#3B82F6",
      panelOpacity: 0.92,
      fontSize: 12,
      averagingWindowSec: 30,
      toggleShortcut: "Alt+KeyO",
      modules: {
        overview: true,
        economy: true,
        naval: true,
        players: true,
        match: true,
        alerts: true,
      },
      navalFilters: {
        showTransport: true,
        showTrade: true,
        showWarship: true,
        showFriendly: true,
        showEnemy: true,
        showMarkers: true,
        showEta: true,
      },
      alerts: {
        enemyBoatTargetingMe: true,
        myTerritoryUnderAttack: true,
        myTerritoryExpanded: true,
        myMajorSpend: true,
        myEconShift: true,
        myTroopCapWarning: true,
        myAllianceChanged: true,
        boatWarningEtaSec: 20,
      },
      layout: {
        dashboard: { x: 20, y: 64, width: 760, height: 500, collapsed: false },
        compactBar: { x: 20, y: 16, width: 460, height: 42, collapsed: false },
        launcher: { x: 16, y: 16 },
      },
      // Persisted detached windows: { [tabId]: { x, y, width, height } }
      popouts: {},
      schemaMap: {
        tickKey: "tick",
        playersKey: "players",
        unitsKey: "units",
        alliancesKey: "alliances",
        selfIdKey: "myPlayerID",
      },
    });
  
    OFC.formatNumber = (n, decimals = 1) => {
      if (n === null || n === undefined || Number.isNaN(n)) return "—";
      const abs = Math.abs(n);
      const sign = n < 0 ? "-" : "";
      if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(decimals)}B`;
      if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(decimals)}M`;
      if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(decimals)}K`;
      return `${sign}${Math.round(abs)}`;
    };
  
    OFC.formatDuration = (sec) => {
      if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) return "—";
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    };
  })();