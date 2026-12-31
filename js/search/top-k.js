// Bounded Top-K selection using a binary heap ordered by the WORST kept element at index 0.
// Comparator follows Array.prototype.sort convention: comparator(a, b) < 0 means `a` ranks BETTER than `b`.
// Complexity: O(C log K) time and O(K) extra space (instead of O(C log C) full sort).
export function selectTopK(items, k, comparator) {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }
  if (!Number.isFinite(k) || k <= 0) {
    return items.slice().sort(comparator);
  }
  const limit = Math.floor(k);
  if (limit <= 0 || limit >= items.length) {
    return items.slice().sort(comparator);
  }

  // Heap invariant: comparator(heap[parent], heap[child]) >= 0 (parent is worse or equal to child).
  const heap = new Array(limit);
  let size = 0;

  const siftUp = (idx) => {
    let i = idx;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (comparator(heap[i], heap[parent]) > 0) {
        const tmp = heap[i];
        heap[i] = heap[parent];
        heap[parent] = tmp;
        i = parent;
      } else {
        break;
      }
    }
  };

  const siftDown = (idx) => {
    let i = idx;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let worst = i;

      if (left < size && comparator(heap[left], heap[worst]) > 0) {
        worst = left;
      }
      if (right < size && comparator(heap[right], heap[worst]) > 0) {
        worst = right;
      }
      if (worst === i) break;

      const tmp = heap[i];
      heap[i] = heap[worst];
      heap[worst] = tmp;
      i = worst;
    }
  };

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (size < limit) {
      heap[size] = item;
      siftUp(size);
      size += 1;
    } else if (comparator(item, heap[0]) < 0) {
      heap[0] = item;
      siftDown(0);
    }
  }

  // Sort only the K winning items for exact deterministic order identical to full sort.
  heap.sort(comparator);
  return heap;
}
