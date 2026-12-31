import { isCinLike } from '../search/normalizer.js';

export const DEFAULT_SEARCH_SUGGESTIONS = Object.freeze([
  'Aarohan Agroo',
  'Everline Foods Pvt Ltd',
  'U84883GJ2013PLC125071',
]);

export function renderTrySearchingBar(
  container,
  { label = 'Try searching:', suggestions = DEFAULT_SEARCH_SUGGESTIONS, onSelect } = {}
) {
  if (!container) return;

  const items = Array.isArray(suggestions)
    ? suggestions.filter((value) => typeof value === 'string' && value.trim().length > 0)
    : [];

  container.textContent = '';

  if (items.length === 0) {
    container.hidden = true;
    return;
  }

  container.hidden = false;

  const labelEl = document.createElement('span');
  labelEl.className = 'try-searching-label';
  labelEl.textContent = label;

  const listEl = document.createElement('div');
  listEl.className = 'try-searching-list';
  listEl.setAttribute('role', 'group');
  listEl.setAttribute('aria-label', 'Search suggestions');

  for (const suggestion of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isCinLike(suggestion)
      ? 'try-searching-pill is-cin'
      : 'try-searching-pill';
    btn.textContent = suggestion;
    btn.dataset.suggestion = suggestion;
    if (typeof onSelect === 'function') {
      btn.addEventListener('click', () => onSelect(suggestion));
    }
    listEl.appendChild(btn);
  }

  container.append(labelEl, listEl);
}
