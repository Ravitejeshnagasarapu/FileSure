export class PrefixIndex {
  constructor(minPrefixLength = 2, maxPrefixLength = 14) {
    this.minPrefixLength = minPrefixLength;
    this.maxPrefixLength = maxPrefixLength;
    this.tokenMap = new Map();
  }

  addToken(token) {
    if (!token || token.length < this.minPrefixLength) {
      return;
    }
    const maxLen = Math.min(token.length, this.maxPrefixLength);
    for (let len = this.minPrefixLength; len <= maxLen; len += 1) {
      const prefix = token.slice(0, len);
      if (!this.tokenMap.has(prefix)) {
        this.tokenMap.set(prefix, new Set());
      }
      this.tokenMap.get(prefix).add(token);
    }
  }

  build(tokens) {
    this.tokenMap.clear();
    for (const token of tokens) {
      this.addToken(token);
    }
  }

  lookup(prefix, maxTerms = 25) {
    if (!prefix || prefix.length < this.minPrefixLength) {
      return [];
    }
    const key = prefix.slice(0, this.maxPrefixLength);
    const set = this.tokenMap.get(key);
    if (!set) {
      return [];
    }
    const matches = [];
    for (const token of set) {
      if (token.startsWith(prefix)) {
        matches.push(token);
      }
    }
    matches.sort((a, b) => a.length - b.length || a.localeCompare(b));
    return matches.slice(0, maxTerms);
  }

  get size() {
    return this.tokenMap.size;
  }
}
