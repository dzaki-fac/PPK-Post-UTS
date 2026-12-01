type HeaderScrollListener = (visible: boolean) => void;

const listeners = new Set<HeaderScrollListener>();
let lastOffsetY = 0;
let isHeaderVisible = true;
let cooldownUntil = 0;

function emit(visible: boolean) {
  if (isHeaderVisible === visible) return;
  isHeaderVisible = visible;
  // Ignore synthetic scroll-clamp events while the header height animation settles.
  cooldownUntil = Date.now() + 340;
  listeners.forEach((listener) => listener(visible));
}

export function notifyHeaderScroll(offsetY: number) {
  const y = Math.max(0, offsetY);
  const now = Date.now();

  if (y <= 12) {
    lastOffsetY = y;
    emit(true);
    return;
  }

  if (now < cooldownUntil) {
    lastOffsetY = y;
    return;
  }

  const delta = y - lastOffsetY;
  if (delta > 14 && y > 48) {
    lastOffsetY = y;
    emit(false);
  } else if (delta < -14) {
    lastOffsetY = y;
    emit(true);
  }
}

export function resetHeaderScroll() {
  lastOffsetY = 0;
  cooldownUntil = 0;
  emit(true);
}

export function subscribeHeaderScroll(listener: HeaderScrollListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
