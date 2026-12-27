import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_PAGE_SIZE, paginateItems } from '@/lib/pagination';

// Provides client-side 1-indexed pagination that auto-clamps and resets on filter changes.
export function usePagination<T>(
  items: T[],
  pageSize = DEFAULT_PAGE_SIZE,
  resetDeps: ReadonlyArray<unknown> = []
) {
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
    // Reset to page 1 whenever caller-specified filter dependencies change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, resetDeps);

  const slice = useMemo(
    () => paginateItems(items, page, pageSize),
    [items, page, pageSize]
  );

  useEffect(() => {
    if (page !== slice.page) {
      setPage(slice.page);
    }
  }, [page, slice.page]);

  return {
    ...slice,
    setPage,
    nextPage: () => setPage((p) => Math.min(slice.totalPages, p + 1)),
    prevPage: () => setPage((p) => Math.max(1, p - 1)),
  };
}
