const RECOVERY_FLAG = 'aivis:chunk-reload';
const RECOVERY_QUERY = '__aivisChunkReload';

const CHUNK_ERROR_PATTERNS = [
  'Failed to fetch dynamically imported module',
  'Importing a module script failed',
  'error loading dynamically imported module',
  'Loading chunk',
  'Failed to load module script',
  'ChunkLoadError',
  "Cannot read properties of undefined (reading 'createContext')",
  'Cannot read properties of undefined (reading "createContext")',
];

function canSafelyReloadFromLocation(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  // Browser error documents (e.g., chrome-error://chromewebdata/) cannot safely cross-navigate.
  return window.location.protocol === 'http:' || window.location.protocol === 'https:';
}

export function isRecoverableChunkError(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : '';

  return CHUNK_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

export function recoverFromChunkError(): boolean {
  if (typeof window === 'undefined' || !canSafelyReloadFromLocation()) {
    return false;
  }

  let currentUrl: URL;
  try {
    currentUrl = new URL(window.location.href);
  } catch {
    return false;
  }

  const alreadyRetried = sessionStorage.getItem(RECOVERY_FLAG) === '1';
  const alreadyMarked = currentUrl.searchParams.get(RECOVERY_QUERY) === '1';

  if (alreadyRetried || alreadyMarked) {
    return false;
  }

  sessionStorage.setItem(RECOVERY_FLAG, '1');
  currentUrl.searchParams.set(RECOVERY_QUERY, '1');
  currentUrl.searchParams.set('_v', new Date().getTime().toString());

  const doReload = () => {
    try {
      window.location.replace(currentUrl.toString());
    } catch {
      // ignore
    }
  };

  // Purge ALL SW caches before reloading so the stale index.html that
  // references dead chunk hashes is evicted. Without this, the SW serves
  // the same broken index.html on the next load and the user loops forever.
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .catch(() => undefined)
      .finally(doReload);
  } else {
    doReload();
  }

  return true;
}

export function markChunkBootSuccess(): void {
  if (typeof window === 'undefined' || !canSafelyReloadFromLocation()) {
    return;
  }

  sessionStorage.removeItem(RECOVERY_FLAG);

  let currentUrl: URL;
  try {
    currentUrl = new URL(window.location.href);
  } catch {
    return;
  }

  if (!currentUrl.searchParams.has(RECOVERY_QUERY) && !currentUrl.searchParams.has('_v')) {
    return;
  }

  currentUrl.searchParams.delete(RECOVERY_QUERY);
  currentUrl.searchParams.delete('_v');
  window.history.replaceState({}, document.title, currentUrl.toString());
}
