export const DEFAULT_PAGE_SIZE = 20;

export interface PaginationSlice<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

// Slices an array into a clamped 1-indexed page window with display range bounds.
export function paginateItems<T>(
  allItems: T[],
  requestedPage: number,
  pageSize = DEFAULT_PAGE_SIZE
): PaginationSlice<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalItems = allItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const page = Math.min(Math.max(1, Math.floor(requestedPage || 1)), totalPages);
  const startOffset = (page - 1) * safeSize;
  const items = allItems.slice(startOffset, startOffset + safeSize);
  const startIndex = totalItems === 0 ? 0 : startOffset + 1;
  const endIndex = totalItems === 0 ? 0 : startOffset + items.length;

  return {
    items,
    page,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
  };
}

// Builds a compact list of page numbers with null markers for ellipsis gaps.
export function getVisiblePageNumbers(
  currentPage: number,
  totalPages: number
): Array<number | null> {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages: Array<number | null> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  if (start > 2) pages.push(null);
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }
  if (end < totalPages - 1) pages.push(null);
  pages.push(totalPages);

  return pages;
}
