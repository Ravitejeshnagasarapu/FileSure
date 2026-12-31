export function bindAppEvents(elements, handlers) {
  const cleanups = [];

  const listen = (el, eventName, handler, options) => {
    if (!el) return;
    el.addEventListener(eventName, handler, options);
    cleanups.push(() => el.removeEventListener(eventName, handler, options));
  };

  listen(elements.searchForm, 'submit', (event) => {
    event.preventDefault();
    handlers.onSubmitSearch();
  });

  listen(elements.searchInput, 'input', (event) => {
    handlers.onQueryInput(event.target.value);
  });

  listen(elements.searchInput, 'keydown', (event) => {
    handlers.onSearchKeyDown(event);
  });

  listen(elements.searchInput, 'focus', () => {
    handlers.onSearchFocus();
  });

  listen(elements.searchInput, 'blur', () => {
    handlers.onSearchBlur();
  });

  listen(elements.clearInputBtn, 'click', () => {
    handlers.onClearInput();
  });

  listen(elements.stateFilter, 'change', (event) => {
    handlers.onStateChange(event.target.value);
  });

  listen(elements.statusFilter, 'change', (event) => {
    handlers.onStatusChange(event.target.value);
  });

  listen(elements.sortSelect, 'change', (event) => {
    handlers.onSortChange(event.target.value);
  });

  listen(elements.clearFiltersBtn, 'click', () => {
    handlers.onClearAllFilters();
  });

  for (const tab of elements.scopeTabs) {
    listen(tab, 'click', () => {
      const scope = tab.getAttribute('data-scope') || 'all';
      handlers.onScopeChange(scope);
    });
  }

  for (const btn of elements.footerActionBtns) {
    listen(btn, 'click', (event) => {
      const action = btn.getAttribute('data-footer-action') || '';
      if (btn.tagName === 'A') {
        event.preventDefault();
      }
      handlers.onFooterAction(action);
    });
  }

  for (const btn of elements.footerStatusBtns) {
    listen(btn, 'click', () => {
      const status = btn.getAttribute('data-footer-status') || '';
      handlers.onFooterStatus(status);
    });
  }

  for (const btn of elements.footerQueryBtns) {
    listen(btn, 'click', () => {
      const query = btn.getAttribute('data-footer-query') || '';
      handlers.onFooterQuery(query);
    });
  }

  for (const btn of elements.dockActionBtns) {
    listen(btn, 'click', (event) => {
      const action = btn.getAttribute('data-dock-action') || '';
      if (btn.tagName === 'A') {
        event.preventDefault();
      }
      handlers.onDockAction(action);
    });
  }

  listen(document, 'keydown', (event) => {
    handlers.onGlobalKeyDown(event);
  });

  listen(window, 'scroll', () => {
    handlers.onWindowScroll();
  }, { passive: true });

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
