import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';

import { resetHeaderScroll } from '@/utils/header-scroll';
import {
  DEFAULT_PAGE_SIZE,
  PaginationMetrics,
  computePagination,
} from '@/utils/pagination';

export { DEFAULT_PAGE_SIZE };

export interface ScrollableListTarget {
  scrollToOffset: (params: { offset: number; animated?: boolean }) => void;
}

export interface UsePaginationResult<T> extends PaginationMetrics {
  paginatedItems: T[];
  setPage: (nextPage: number) => void;
  setPageAndScrollTop: (
    nextPage: number,
    listRef?: { current: ScrollableListTarget | null }
  ) => void;
  resetPage: () => void;
  transitionStyle: {
    opacity: Animated.Value;
    transform: { translateY: Animated.Value }[];
  };
}

/**
 * Hook pagination client-side dengan ukuran halaman default 10 item, reset otomatis saat filter berubah,
 * dan transisi native-driver halus tanpa stutter saat berpindah halaman.
 */
export function usePagination<T>(
  items: readonly T[],
  pageSize = DEFAULT_PAGE_SIZE,
  resetKey?: string | number
): UsePaginationResult<T> {
  const [page, setPageState] = useState(1);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  const [fadeAnim] = useState(() => new Animated.Value(1));
  const [translateAnim] = useState(() => new Animated.Value(0));
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const rafRef = useRef<number | null>(null);

  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey);
    if (page !== 1) {
      setPageState(1);
    }
  }

  useEffect(() => {
    return () => {
      activeAnimRef.current?.stop();
      if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const playTransition = useCallback(() => {
    activeAnimRef.current?.stop();
    fadeAnim.setValue(0.35);
    translateAnim.setValue(6);

    const anim = Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    activeAnimRef.current = anim;
    anim.start();
  }, [fadeAnim, translateAnim]);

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
      if (clamped === metrics.page) return;
      setPageState(clamped);
      playTransition();
    },
    [metrics.page, metrics.totalPages, playTransition]
  );

  const setPageAndScrollTop = useCallback(
    (nextPage: number, listRef?: { current: ScrollableListTarget | null }) => {
      const clamped = Math.min(Math.max(1, Math.floor(nextPage)), metrics.totalPages);
      if (clamped === metrics.page) return;

      resetHeaderScroll();
      setPageState(clamped);
      playTransition();

      if (listRef) {
        if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(rafRef.current);
        }
        const scrollTop = () => {
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
        };
        if (typeof requestAnimationFrame === 'function') {
          rafRef.current = requestAnimationFrame(scrollTop);
        } else {
          scrollTop();
        }
      }
    },
    [metrics.page, metrics.totalPages, playTransition]
  );

  const resetPage = useCallback(() => {
    setPageState(1);
  }, []);

  const transitionStyle = useMemo(
    () => ({
      opacity: fadeAnim,
      transform: [{ translateY: translateAnim }],
    }),
    [fadeAnim, translateAnim]
  );

  return {
    ...metrics,
    paginatedItems,
    setPage,
    setPageAndScrollTop,
    resetPage,
    transitionStyle,
  };
}
