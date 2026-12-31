import { normalizeCin } from './normalizer.js';

export class CinIndex {
  constructor() {
    this.map = new Map();
  }

  add(recordId, record) {
    const key = normalizeCin(record.company_number);
    if (!key) return;
    this.map.set(key, { recordId, record });
  }

  lookup(query) {
    const key = normalizeCin(query);
    if (!key) return null;
    return this.map.get(key) || null;
  }

  has(query) {
    return this.map.has(normalizeCin(query));
  }

  entries() {
    return this.map.entries();
  }

  get size() {
    return this.map.size;
  }
}
