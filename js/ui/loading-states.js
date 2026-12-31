export function createRippleLoader({
  size = 20,
  className = '',
  color = '',
  duration = 1600,
  playState = 'running',
  direction = 'out',
  label = 'Loading',
} = {}) {
  const safeSize = Math.max(8, Number(size) || 20);
  const safeDuration = Math.max(200, Number(duration) || 1600);
  const safePlayState = playState === 'paused' ? 'paused' : 'running';
  const safeDirection = direction === 'in' ? 'in' : 'out';

  const root = document.createElement('span');
  root.className = className ? `ripple-loader ${className}` : 'ripple-loader';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-label', label);
  root.dataset.playState = safePlayState;
  root.dataset.direction = safeDirection;

  root.style.setProperty('--ripple-size', `${safeSize}px`);
  root.style.setProperty('--ripple-duration', `${safeDuration}ms`);
  root.style.setProperty('--ripple-play-state', safePlayState);
  root.style.setProperty('--ripple-direction', safeDirection === 'in' ? 'reverse' : 'normal');
  if (color) {
    root.style.setProperty('--ripple-color', color);
  }

  for (let i = 0; i < 3; i += 1) {
    const ring = document.createElement('span');
    ring.className = 'ripple-ring';
    ring.setAttribute('aria-hidden', 'true');
    root.appendChild(ring);
  }

  return root;
}

export function renderLoadingState(container) {
  container.textContent = '';

  const wrapper = document.createElement('div');
  wrapper.className = 'state-loading';
  wrapper.setAttribute('role', 'status');
  wrapper.setAttribute('aria-live', 'polite');

  const loader = createRippleLoader({
    size: 48,
    className: 'ripple-surface',
    duration: 1600,
    direction: 'out',
    label: 'Loading company records',
  });

  const label = document.createElement('p');
  label.className = 'state-loading-label';
  label.textContent = 'Loading company dataset and building search indexes...';

  wrapper.appendChild(loader);
  wrapper.appendChild(label);
  container.appendChild(wrapper);
}

export function renderErrorState(container, message, onRetry) {
  container.textContent = '';

  const panel = document.createElement('div');
  panel.className = 'state-panel state-error';
  panel.setAttribute('role', 'alert');

  const title = document.createElement('h2');
  title.className = 'state-title';
  title.textContent = 'Unable to load company records';

  const desc = document.createElement('p');
  desc.className = 'state-description';
  desc.textContent = message || 'An unexpected error occurred while reading the local dataset.';

  panel.appendChild(title);
  panel.appendChild(desc);

  if (typeof onRetry === 'function') {
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn btn-primary';
    retryBtn.textContent = 'Retry loading';
    retryBtn.addEventListener('click', onRetry);
    panel.appendChild(retryBtn);
  }

  container.appendChild(panel);
}

export function renderEmptyState(container, { queryType, query, cinCandidate, state, status, onlyWithOldName, onClearFilters, onTryExample }) {
  container.textContent = '';

  const panel = document.createElement('div');
  panel.className = 'state-panel';
  panel.setAttribute('role', 'status');

  const title = document.createElement('h2');
  title.className = 'state-title';

  const desc = document.createElement('p');
  desc.className = 'state-description';

  if (queryType === 'cin_not_found') {
    title.textContent = 'No company matches that CIN';
    desc.textContent = `No record was found for "${cinCandidate}". CIN lookups require an exact 21-character identifier and are never fuzzy-matched against company names.`;
  } else if (queryType === 'too_short') {
    title.textContent = 'Enter at least 2 characters';
    desc.textContent = 'Type two or more characters to search company names, or enter a full 21-character CIN for exact lookup.';
  } else if (query && (state || status || onlyWithOldName)) {
    title.textContent = 'No matching companies with these filters';
    const parts = [];
    if (onlyWithOldName) parts.push('previous names only');
    if (state) parts.push(`state "${state}"`);
    if (status) parts.push(`status "${status}"`);
    desc.textContent = `No records matched "${query}" with ${parts.join(' and ')}. Clear filters or switch back to All records.`;
  } else if (query) {
    title.textContent = 'No companies found';
    desc.textContent = `No current name, previous name, or CIN in the loaded dataset matched "${query}". Try a shorter phrase, check spelling, or use one of the example queries below.`;
  } else {
    title.textContent = 'No companies match the selected filters';
    desc.textContent = 'Adjust the state or company status filter to see matching records.';
  }

  panel.appendChild(title);
  panel.appendChild(desc);

  const actions = document.createElement('div');
  actions.className = 'state-actions';

  if ((query || state || status || onlyWithOldName) && typeof onClearFilters === 'function') {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn btn-primary';
    clearBtn.textContent = 'Clear search and filters';
    clearBtn.addEventListener('click', onClearFilters);
    actions.appendChild(clearBtn);
  }

  if (typeof onTryExample === 'function' && queryType !== 'too_short') {
    const exBtn = document.createElement('button');
    exBtn.type = 'button';
    exBtn.className = 'btn btn-secondary';
    exBtn.textContent = 'Try "Manthan Logistcs"';
    exBtn.addEventListener('click', () => onTryExample('Manthan Logistcs'));
    actions.appendChild(exBtn);
  }

  if (actions.childNodes.length > 0) {
    panel.appendChild(actions);
  }

  container.appendChild(panel);
}
