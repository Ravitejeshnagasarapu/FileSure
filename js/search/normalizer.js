const ABBREVIATION_MAP = Object.freeze({
  pvt: 'private',
  ltd: 'limited',
});

export const NON_FUZZY_SUFFIXES = new Set(['private', 'limited']);

const EXACT_CIN_PATTERN = /^[lu]\d{5}[a-z]{2}\d{4}[a-z]{3}\d{6}$/;
const PARTIAL_CIN_PATTERN = /^[lu]\d{4,}/;
const ALPHANUMERIC_ID_PATTERN = /^[a-z0-9]+$/;

export function normalizeUnicode(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.normalize('NFKC');
}

export function normalizeCin(value) {
  return normalizeUnicode(value).trim().replace(/\s+/g, '').toLowerCase();
}

export function isExactCinFormat(value) {
  return EXACT_CIN_PATTERN.test(normalizeCin(value));
}

export function isCinLike(value) {
  const trimmed = normalizeUnicode(value).trim().toLowerCase();
  if (!trimmed || /\s/.test(trimmed)) {
    return false;
  }
  if (EXACT_CIN_PATTERN.test(trimmed)) {
    return true;
  }
  if (PARTIAL_CIN_PATTERN.test(trimmed)) {
    return true;
  }
  if (trimmed.length >= 10 && ALPHANUMERIC_ID_PATTERN.test(trimmed)) {
    const digitMatches = trimmed.match(/\d/g);
    if (digitMatches && digitMatches.length >= 5) {
      return true;
    }
  }
  return false;
}

export function expandAbbreviations(tokens) {
  return tokens.map((token) => ABBREVIATION_MAP[token] || token);
}

export function normalizeCompanyName(value) {
  if (typeof value !== 'string') {
    return '';
  }
  const cleaned = normalizeUnicode(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return '';
  }

  return expandAbbreviations(cleaned.split(' ')).join(' ');
}

export function tokenize(normalizedValue) {
  if (!normalizedValue) {
    return [];
  }
  return normalizedValue.split(' ').filter(Boolean);
}

export function normalizeQuery(value) {
  if (typeof value !== 'string') {
    return {
      raw: '',
      trimmed: '',
      cinCandidate: '',
      isCin: false,
      normalizedText: '',
      tokens: [],
      coreTokens: [],
    };
  }

  const trimmed = normalizeUnicode(value).trim();
  const cinCandidate = normalizeCin(trimmed);
  const cinFlag = isCinLike(trimmed);
  const normalizedText = normalizeCompanyName(trimmed);
  const tokens = tokenize(normalizedText);
  const coreTokens = tokens.filter((token) => !NON_FUZZY_SUFFIXES.has(token));

  return {
    raw: value,
    trimmed,
    cinCandidate,
    isCin: cinFlag,
    normalizedText,
    tokens,
    coreTokens,
  };
}
