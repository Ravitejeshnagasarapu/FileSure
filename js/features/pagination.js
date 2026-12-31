export const DEFAULT_PAGE_SIZE = 20;

export function paginate(items, page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  const safeSize = Math.max(1, Number(pageSize) || DEFAULT_PAGE_SIZE);
  const totalItems = Array.isArray(items) ? items.length : 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const startIndex = totalItems === 0 ? 0 : (currentPage - 1) * safeSize;
  const endIndex = Math.min(startIndex + safeSize, totalItems);

  return {
    items: totalItems === 0 ? [] : items.slice(startIndex, endIndex),
    currentPage,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startItem: totalItems === 0 ? 0 : startIndex + 1,
    endItem: endIndex,
    hasPrevious: currentPage > 1,
    hasNext: currentPage < totalPages,
  };
}

export function buildPageList(currentPage, totalPages, maxVisible = 7) {
  if (totalPages <= maxVisible) {
    const all = [];
    for (let p = 1; p <= totalPages; p += 1) {
      all.push(p);
    }
    return all;
  }

  const pages = [1];
  const windowSize = 1;
  let start = Math.max(2, currentPage - windowSize);
  let end = Math.min(totalPages - 1, currentPage + windowSize);

  if (currentPage <= 3) {
    start = 2;
    end = 4;
  } else if (currentPage >= totalPages - 2) {
    start = totalPages - 3;
    end = totalPages - 1;
  }

  if (start > 2) {
    pages.push('ellipsis');
  }
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }
  if (end < totalPages - 1) {
    pages.push('ellipsis');
  }
  pages.push(totalPages);

  return pages;
}
