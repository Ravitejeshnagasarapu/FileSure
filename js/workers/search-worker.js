import { loadCompaniesData } from "../data/data-loader.js";
import { extractFilterOptions } from "../features/filters.js";
import { SearchEngine } from "../search/search-engine.js";

let engine = null;

self.addEventListener("message", async (event) => {
  const { id, type, payload } = event.data || {};

  try {
    if (type === "init") {
      const dataUrl =
        payload && payload.url ? payload.url : "../../data/companies.json";
      const { records, validation, loadTimeMs } = await loadCompaniesData(
        dataUrl,
      );
      engine = new SearchEngine(records, { maxCacheSize: 100 });
      const { states, statuses } = extractFilterOptions(records);
      const stats = engine.getStats();
      const statusCounts = {};
      for (let i = 0; i < records.length; i += 1) {
        const st = records[i].status;
        statusCounts[st] = (statusCounts[st] || 0) + 1;
      }
      self.postMessage({
        id,
        ok: true,
        type: "init",
        payload: {
          recordCount: records.length,
          warnings: validation.warnings,
          loadTimeMs,
          states,
          statuses,
          stats,
          statusCounts,
        },
      });
      return;
    }

    if (!engine) {
      self.postMessage({
        id,
        ok: false,
        error: "Search engine is not initialized.",
      });
      return;
    }

    if (type === "search") {
      const outcome = engine.search(payload.query || "", payload.options || {});
      self.postMessage({ id, ok: true, type: "search", payload: outcome });
      return;
    }

    if (type === "suggest") {
      const items = engine.getSuggestions(
        payload.query || "",
        payload.limit || 6,
      );
      self.postMessage({ id, ok: true, type: "suggest", payload: items });
      return;
    }

    self.postMessage({ id, ok: false, error: `Unknown worker message: ${type}` });
  } catch (error) {
    self.postMessage({
      id,
      ok: false,
      error: error && error.message ? error.message : String(error),
    });
  }
});
