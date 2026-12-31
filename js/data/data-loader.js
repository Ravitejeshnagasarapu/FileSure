import { validateDataset } from './data-validator.js';

const DEFAULT_DATA_URL = './data/companies.json';

function getNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export async function loadCompaniesData(url = DEFAULT_DATA_URL, options = {}) {
  const start = getNow();
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: options.signal,
  });

  if (!response.ok) {
    throw new Error(`Failed to load dataset (${response.status} ${response.statusText}) from ${url}.`);
  }

  let parsed;
  try {
    parsed = await response.json();
  } catch (parseError) {
    throw new Error(`Dataset at ${url} is not valid JSON: ${parseError.message}`);
  }

  const validation = validateDataset(parsed);
  const loadTimeMs = Number((getNow() - start).toFixed(2));

  if (!validation.valid) {
    const error = new Error(`Dataset validation failed: ${validation.errors.join(' ')}`);
    error.validation = validation;
    throw error;
  }

  const frozenRecords = parsed.map((record) => Object.freeze({ ...record }));

  return {
    records: frozenRecords,
    validation,
    loadTimeMs,
  };
}
