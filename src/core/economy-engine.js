(() => {
    const OFC = (window.OFC = window.OFC || {});
  
    class EconomyEngine {
      constructor(store) {
        this.store = store;
        this.structureCountsCache = new Map();
      }
  
      /**
       * Computes verified and clearly-tagged estimated economy metrics for any player.
       */
      analyzePlayer(playerId, windowSec = 30) {
        const player = this.store.players.get(playerId);
        const history = this.store.playerHistory.get(playerId) || [];
        if (!player) return null;
  
        const now = history.length ? history[history.length - 1].ts : Date.now();
        const cutoff = now - windowSec * 1000;
        const samples = history.filter((h) => h.ts >= cutoff && h.gold !== null);
  
        let grossGain = 0;
        let grossSpend = 0;
        let netDelta = 0;
        let elapsedSec = 0;
  
        if (samples.length >= 2) {
          elapsedSec = Math.max(1, (samples[samples.length - 1].ts - samples[0].ts) / 1000);
          netDelta = samples[samples.length - 1].gold - samples[0].gold;
  
          for (let i = 1; i < samples.length; i++) {
            const diff = samples[i].gold - samples[i - 1].gold;
            if (diff > 0) grossGain += diff;
            else if (diff < 0) grossSpend += Math.abs(diff);
          }
        }
  
        const hasEnoughWindow = elapsedSec >= Math.min(5, windowSec * 0.25);
        const netPerSec = hasEnoughWindow ? netDelta / elapsedSec : null;
        const gainedPerSec = hasEnoughWindow ? grossGain / elapsedSec : null;
        const spentPerSec = hasEnoughWindow ? grossSpend / elapsedSec : null;
  
        // Income trend: compare second half of window vs first half
        const trendPct = this._computeTrendPct(samples);
  
        // Breakdown: prefer direct source fields if exposed; otherwise provide transparent structure counts
        const structures = this._countPlayerStructures(playerId);
        const breakdown = this._buildSourceBreakdown(player, structures, gainedPerSec);
  
        // Projection: linear continuation of measured gross/net rate over 1m and 5m
        const projected1m =
          player.gold !== null && netPerSec !== null ? Math.max(0, player.gold + netPerSec * 60) : null;
        const projected5m =
          player.gold !== null && netPerSec !== null ? Math.max(0, player.gold + netPerSec * 300) : null;
  
        const confidence =
          samples.length >= 12 && elapsedSec >= windowSec * 0.7
            ? "High"
            : samples.length >= 5
              ? "Medium"
              : "Low";
  
        return {
          playerId,
          currentGold: player.gold,
          gainedPerSec,
          gainedPerMin: gainedPerSec !== null ? gainedPerSec * 60 : null,
          spentPerSec,
          spentPerMin: spentPerSec !== null ? spentPerSec * 60 : null,
          netPerSec,
          netPerMin: netPerSec !== null ? netPerSec * 60 : null,
          trendPct,
          projected1m,
          projected5m,
          breakdown,
          structures,
          confidence,
          sampleCount: samples.length,
          historySeries: samples.map((s) => ({ ts: s.ts, value: s.gold })),
          incomeSeries: this._buildRateSeries(samples),
        };
      }
  
      getGlobalTradeSaturation() {
        let tradeShips = 0;
        let ports = 0;
        for (const u of this.store.units.values()) {
          if (u.type === OFC.UNIT_TYPES.TRADE) tradeShips++;
          else if (u.type === OFC.UNIT_TYPES.PORT) ports++;
        }
        return { tradeShips, ports };
      }
  
      _countPlayerStructures(playerId) {
        const counts = { ports: 0, factories: 0, cities: 0, tradeShips: 0, warships: 0 };
        for (const u of this.store.units.values()) {
          if (u.ownerId !== playerId) continue;
          if (u.type === OFC.UNIT_TYPES.PORT) counts.ports++;
          else if (u.type === OFC.UNIT_TYPES.FACTORY) counts.factories++;
          else if (u.type === OFC.UNIT_TYPES.CITY) counts.cities++;
          else if (u.type === OFC.UNIT_TYPES.TRADE) counts.tradeShips++;
          else if (u.type === OFC.UNIT_TYPES.WARSHIP) counts.warships++;
        }
        return counts;
      }
  
      _buildSourceBreakdown(player, structures, gainedPerSec) {
        // Case 1: Verified per-source fields exist directly in client state
        if (player.incomingGoldBySource) {
          return Object.entries(player.incomingGoldBySource).map(([source, value]) => ({
            source,
            perMin: typeof value === "number" ? value : null,
            mode: "Measured",
          }));
        }
  
        // Case 2: Only aggregate gold balance is available — never fabricate fake splits
        return [
          {
            source: "Aggregate Observed Income",
            perMin: gainedPerSec !== null ? gainedPerSec * 60 : null,
            mode: "Measured",
          },
          {
            source: `Ports (${structures.ports}) & Active Trade Ships (${structures.tradeShips})`,
            perMin: null,
            mode: "Requires Payout Event Hook",
          },
          {
            source: `Factories / Rail (${structures.factories})`,
            perMin: null,
            mode: "Requires Payout Event Hook",
          },
        ];
      }
  
      _computeTrendPct(samples) {
        if (samples.length < 6) return null;
        const mid = Math.floor(samples.length / 2);
        const firstSpan = Math.max(1, (samples[mid].ts - samples[0].ts) / 1000);
        const secondSpan = Math.max(1, (samples[samples.length - 1].ts - samples[mid].ts) / 1000);
        const r1 = (samples[mid].gold - samples[0].gold) / firstSpan;
        const r2 = (samples[samples.length - 1].gold - samples[mid].gold) / secondSpan;
        if (Math.abs(r1) < 0.01) return null;
        return ((r2 - r1) / Math.abs(r1)) * 100;
      }
  
      _buildRateSeries(samples) {
        const out = [];
        for (let i = 1; i < samples.length; i++) {
          const dt = (samples[i].ts - samples[i - 1].ts) / 1000;
          if (dt <= 0) continue;
          const delta = samples[i].gold - samples[i - 1].gold;
          out.push({
            ts: samples[i].ts,
            gainRate: delta > 0 ? (delta / dt) * 60 : 0,
            spendRate: delta < 0 ? (Math.abs(delta) / dt) * 60 : 0,
          });
        }
        return out;
      }
    }
  
    OFC.EconomyEngine = EconomyEngine;
  })();