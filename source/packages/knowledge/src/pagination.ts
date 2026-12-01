/** Select a page boundary that does not cut through a line or an image/table row. */
export function choosePageEnd(start: number, capacity: number, total: number, intervals: [number, number][]): number {
  if (![start, capacity, total].every(Number.isFinite) || capacity <= 0) throw new Error('Invalid page dimensions');
  if (start + capacity >= total) return total;
  let end = start + capacity;
  for (let attempt = 0; attempt < intervals.length + 1; attempt++) {
    const crossing = intervals.filter(([top, bottom]) => top < end - 0.5 && bottom > end + 0.5 && top > start + 1 && bottom - top <= capacity);
    if (!crossing.length) break;
    const next = Math.min(...crossing.map(([top]) => top)); if (next >= end) break; end = next;
  }
  return Math.max(start + 1, end);
}

/**
 * Choose a page end from the rendered raster rather than DOM geometry: html2canvas draws
 * glyphs below their DOM line boxes, so a DOM-safe boundary can still cut through ink.
 * Prefer the lowest fully blank row at or above the capacity limit that is not inside a
 * protected interval (images, table rows); fall back to a hard cut when none exists.
 */
export function chooseInkPageEnd(
  start: number, capacity: number, contentEnd: number,
  blank: (row: number) => boolean, protectedIntervals: [number, number][] = [],
): number {
  if (![start, capacity, contentEnd].every(Number.isFinite) || capacity <= 0) throw new Error('Invalid page dimensions');
  const limit = Math.floor(start + capacity);
  if (limit >= contentEnd) return contentEnd;
  const floor = Math.ceil(start + capacity * 0.3);
  const inside = (row: number) => protectedIntervals.some(([top, bottom]) => top < row && bottom > row && bottom - top <= capacity && top > start);
  for (let row = limit; row >= floor; row--) if (blank(row) && !inside(row)) return row;
  return limit;
}

/** Last inked row (exclusive end) plus a small margin, bounded by the rendered height. */
export function contentBottom(height: number, blank: (row: number) => boolean, margin = 4): number {
  for (let row = height - 1; row >= 0; row--) if (!blank(row)) return Math.min(height, row + 1 + margin);
  return Math.min(height, 1);
}
