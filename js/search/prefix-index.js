export class PrefixIndex {
  constructor(minPrefixLength = 2, maxPrefixLength = 14) {
    this.minPrefixLength = minPrefixLength;
    this.maxPrefixLength = maxPrefixLength;
    this.tokenMap = new Map();
    this._postingCount = 0;
  }

  build(tokens) {
    this.tokenMap.clear();
    this._postingCount = 0;
    const temp = new Map();

    for (const token of tokens) {
      if (!token || token.length < this.minPrefixLength) continue;
      const maxLen = Math.min(token.length, this.maxPrefixLength);
      for (let len = this.minPrefixLength; len <= maxLen; len += 1) {
        const prefix = token.slice(0, len);
        let set = temp.get(prefix);
        if (!set) {
          set = new Set();
          temp.set(prefix, set);
        }
        if (!set.has(token)) {
          set.add(token);
          this._postingCount += 1;
        }
      }
    }

    // Store sorted compact arrays (releasing temporary Set overhead) for fast deterministic top-N lookup.
    for (const [prefix, set] of temp.entries()) {
      if (set.size === 1) {
        this.tokenMap.set(prefix, set.values().next().value);
      } else {
        const arr = [...set].sort((a, b) => a.length - b.length || a.localeCompare(b));
        this.tokenMap.set(prefix, arr);
      }
    }
    temp.clear();
  }

  lookup(prefix, maxTerms = 25) {
    if (!prefix || prefix.length < this.minPrefixLength) {
      return [];
    }
    const key = prefix.slice(0, this.maxPrefixLength);
    const bucket = this.tokenMap.get(key);
    if (bucket === undefined) {
      return [];
    }
    if (typeof bucket === 'string') {
      return bucket.startsWith(prefix) ? [bucket] : [];
    }
    if (prefix.length <= this.maxPrefixLength) {
      return bucket.length <= maxTerms ? bucket.slice() : bucket.slice(0, maxTerms);
    }
    const matches = [];
    for (let i = 0; i < bucket.length && matches.length < maxTerms; i += 1) {
      if (bucket[i].startsWith(prefix)) {
        matches.push(bucket[i]);
      }
    }
    return matches;
  }

  get size() {
    return this.tokenMap.size;
  }

  get postingCount() {
    return this._postingCount;
  }
}
