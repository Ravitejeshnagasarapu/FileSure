import { loadCompaniesData } from "../data/data-loader.js";
import { extractFilterOptions } from "../features/filters.js";
import { SearchEngine } from "./search-engine.js";

export async function createMainThreadBackend(dataUrl) {
  const { records, validation } = await loadCompaniesData(dataUrl);
  const engine = new SearchEngine(records, { maxCacheSize: 100 });
  const { states, statuses } = extractFilterOptions(records);
  const stats = engine.getStats();
  const statusCounts = {};
  for (let i = 0; i < records.length; i += 1) {
    const st = records[i].status;
    statusCounts[st] = (statusCounts[st] || 0) + 1;
  }
  return {
    backend: engine,
    meta: {
      recordCount: records.length,
      warnings: validation.warnings,
      states,
      statuses,
      stats,
      statusCounts,
    },
  };
}
