import { damerauSimilarity } from './levenshtein.js';

// Lightweight generic Metaphone-inspired encoder tailored for English and Romanized Indian terms.
// Weighted conservatively (<= 5%) so phonetic collisions alone never trigger false positives.
export function phoneticCode(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let word = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (!word) return '';

  // Drop common silent leading clusters.
  if (/^(kn|gn|pn|ae|wr)/.test(word)) {
    word = word.slice(1);
  }

  // Collapse repeated adjacent letters (e.g. aarohan -> arohan, agroo -> agro).
  word = word.replace(/(.)\1+/g, '$1');

  let out = '';
  for (let i = 0; i < word.length; i += 1) {
    const ch = word[i];
    const next = word[i + 1] || '';
    const prev = i > 0 ? word[i - 1] : '';

    if (i === 0 && (ch === 'a' || ch === 'e' || ch === 'i' || ch === 'o' || ch === 'u')) {
      out += ch;
      continue;
    }

    switch (ch) {
      case 'a':
      case 'e':
      case 'i':
      case 'o':
      case 'u':
        break;
      case 'p':
        if (next === 'h') {
          out += 'f';
          i += 1;
        } else {
          out += 'p';
        }
        break;
      case 'c':
        if (next === 'h') {
          out += 'x';
          i += 1;
        } else if (next === 'k') {
          out += 'k';
          i += 1;
        } else if (next === 'e' || next === 'i' || next === 'y') {
          out += 's';
        } else {
          out += 'k';
        }
        break;
      case 's':
        if (next === 'h') {
          out += 'x';
          i += 1;
        } else {
          out += 's';
        }
        break;
      case 't':
        if (next === 'h') {
          out += '0';
          i += 1;
        } else {
          out += 't';
        }
        break;
      case 'q':
        out += 'k';
        break;
      case 'x':
        out += 'ks';
        break;
      case 'z':
        out += 's';
        break;
      case 'v':
      case 'w':
        out += 'v';
        break;
      case 'y':
        if ('aeiou'.includes(next)) out += 'y';
        break;
      case 'h':
        // Retain h only when not silent after a vowel at end of word.
        if ('aeiou'.includes(next) || (prev && !'aeiou'.includes(prev))) {
          out += 'h';
        }
        break;
      case 'g':
        if (next === 'h') {
          out += 'g';
          i += 1;
        } else if (next === 'e' || next === 'i' || next === 'y') {
          out += 'j';
        } else {
          out += 'g';
        }
        break;
      default:
        out += ch;
    }
  }

  return out.replace(/(.)\1+/g, '$1');
}

export function consonantSkeleton(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(.)\1+/g, '$1');
  if (!cleaned) return '';
  return cleaned[0] + cleaned.slice(1).replace(/[aeiou]/g, '');
}

export function phoneticSimilarity(codeA, skelA, codeB, skelB) {
  if (!codeA || !codeB) return 0;
  if (codeA === codeB) return 1;
  const codeSim = damerauSimilarity(codeA, codeB);
  const skelSim = skelA && skelB ? damerauSimilarity(skelA, skelB) : 0;
  return codeSim * 0.6 + skelSim * 0.4;
}
