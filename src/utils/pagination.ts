export const DEFAULT_PAGE_SIZE = 10;

export interface PaginationMetrics {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  startIndex: number;
  endIndex: number;
  sliceStart: number;
  sliceEnd: number;
  hasPrev: boolean;
  hasNext: boolean;
}

/**
 * Menghitung batas indeks dan halaman aktif secara aman untuk daftar dengan jumlah item berapapun.
 */
export function computePagination(
  totalItems: number,
  requestedPage: number,
  pageSize = DEFAULT_PAGE_SIZE
): PaginationMetrics {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const safeTotal = Math.max(0, Math.floor(totalItems));
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeSize));
  const page = Math.min(Math.max(1, Math.floor(requestedPage || 1)), totalPages);
  const sliceStart = (page - 1) * safeSize;
  const sliceEnd = Math.min(sliceStart + safeSize, safeTotal);

  return {
    page,
    totalPages,
    totalItems: safeTotal,
    pageSize: safeSize,
    startIndex: safeTotal === 0 ? 0 : sliceStart + 1,
    endIndex: sliceEnd,
    sliceStart,
    sliceEnd,
    hasPrev: page > 1,
    hasNext: page < totalPages,
  };
}

/**
 * Menghasilkan daftar tombol nomor halaman yang ringkas (maksimal 5 angka + elipsis) untuk layar mobile.
 */
export function getPaginationPageNumbers(
  currentPage: number,
  totalPages: number
): (number | 'ellipsis')[] {
  if (totalPages <= 1) return [1];
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const tokens: (number | 'ellipsis')[] = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 2) {
    tokens.push('ellipsis');
  }
  for (let p = windowStart; p <= windowEnd; p += 1) {
    tokens.push(p);
  }
  if (windowEnd < totalPages - 1) {
    tokens.push('ellipsis');
  }
  tokens.push(totalPages);
  return tokens;
}
