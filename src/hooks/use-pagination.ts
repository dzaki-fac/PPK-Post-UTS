import { useCallback, useMemo, useState } from 'react';

import {
  DEFAULT_PAGE_SIZE,
  PaginationMetrics,
  computePagination,
} from '@/utils/pagination';

export { DEFAULT_PAGE_SIZE };

export interface UsePaginationResult<T> extends PaginationMetrics {
  paginatedItems: T[];
  setPage: (nextPage: number) => void;
  resetPage: () => void;
}

/**
 * Hook pagination client-side dengan ukuran halaman default 10 item dan reset otomatis saat filter berubah.
 */
export function usePagination<T>(
  items: readonly T[],
  pageSize = DEFAULT_PAGE_SIZE,
  resetKey?: string | number
): UsePaginationResult<T> {
  const [page, setPageState] = useState(1);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);

  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey);
    if (page !== 1) {
      setPageState(1);
    }
  }

  const metrics = useMemo(
    () => computePagination(items.length, page, pageSize),
    [items.length, page, pageSize]
  );

  const paginatedItems = useMemo(
    () => items.slice(metrics.sliceStart, metrics.sliceEnd),
    [items, metrics.sliceStart, metrics.sliceEnd]
  );

  const setPage = useCallback(
    (nextPage: number) => {
      const clamped = Math.min(Math.max(1, Math.floor(nextPage)), metrics.totalPages);
      setPageState(clamped);
    },
    [metrics.totalPages]
  );

  const resetPage = useCallback(() => {
    setPageState(1);
  }, []);

  return {
    ...metrics,
    paginatedItems,
    setPage,
    resetPage,
  };
}
