/* Rate-limit-safe URL hash replacer (prevents WebKit 100 calls / 10s SecurityError while guaranteeing trailing sync) */

export interface ThrottledHashReplacer {
  replace(hash: string): void;
  cancel(): void;
}

export type TimerHandle = ReturnType<typeof setTimeout> | number;

export interface HashReplacerDeps {
  minIntervalMs?: number;
  retryDelayMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => TimerHandle;
  clearTimer?: (id: TimerHandle) => void;
  getHash?: () => string;
  applyReplace?: (hash: string) => void;
}

/** Exception-safe wrapper around window.history.replaceState (guards WebKit SecurityError / restricted contexts). */
export function safeReplaceState(state: unknown, unused: string, url?: string | URL | null): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.history.replaceState(state, unused, url);
    return true;
  } catch {
    return false;
  }
}

/** Exception-safe wrapper around window.history.pushState (guards WebKit SecurityError / restricted contexts). */
export function safePushState(state: unknown, unused: string, url?: string | URL | null): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.history.pushState(state, unused, url);
    return true;
  } catch {
    return false;
  }
}

/**
 * Throttles `history.replaceState` to <= 1 call per `minIntervalMs` (default 120ms => max ~83 calls/10s < WebKit's 100/10s cap).
 * Guarantees that the final hash from rapid keyboard navigation is always written after trailing delay, and safely retries on SecurityError.
 */
export function createThrottledHashReplacer(deps: HashReplacerDeps = {}): ThrottledHashReplacer {
  const minIntervalMs = deps.minIntervalMs ?? 120;
  const retryDelayMs = deps.retryDelayMs ?? 160;
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn, ms) => window.setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id) => window.clearTimeout(id as number));
  const getHash = deps.getHash ?? (() => window.location.hash);
  const applyReplace =
    deps.applyReplace ??
    ((hash: string) => {
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${window.location.search}${hash}`,
      );
    });

  let lastAppliedAt = -Infinity;
  let pendingHash: string | null = null;
  let expectedBaseHash: string | null = null;
  let timerId: TimerHandle | null = null;

  const clearPendingTimer = () => {
    if (timerId !== null) {
      clearTimer(timerId);
      timerId = null;
    }
  };

  const flush = () => {
    timerId = null;
    const target = pendingHash;
    const base = expectedBaseHash;
    if (target === null) return;
    const cur = getHash();
    // If browser navigation (back/forward/external hashchange) moved away from expectedBaseHash, discard stale pending replace!
    if (base !== null && cur !== base) {
      pendingHash = null;
      expectedBaseHash = null;
      return;
    }
    if (cur === target) {
      pendingHash = null;
      expectedBaseHash = null;
      return;
    }
    try {
      applyReplace(target);
      lastAppliedAt = now();
      pendingHash = null;
      expectedBaseHash = null;
    } catch {
      // WebKit/Safari rate limit SecurityError or transient history restriction: keep target pending and retry gently
      timerId = setTimer(flush, retryDelayMs);
    }
  };

  return {
    replace(hash: string) {
      const cur = getHash();
      if (cur === hash && pendingHash === null) return;
      pendingHash = hash;
      expectedBaseHash = cur;
      const elapsed = now() - lastAppliedAt;
      if (elapsed >= minIntervalMs && timerId === null) {
        flush();
        return;
      }
      if (timerId === null) {
        const wait = Math.max(16, minIntervalMs - elapsed);
        timerId = setTimer(flush, wait);
      }
    },
    cancel() {
      pendingHash = null;
      expectedBaseHash = null;
      clearPendingTimer();
    },
  };
}

/**
 * App-wide monotonic clipboard request coordinator.
 * Ensures cross-surface copy requests (Workbench Summary, Workbench CLI, Basket Summary, Basket Script, Share Links, Recommender, Catalog)
 * share a single ordering epoch so late rejects/resolves from an earlier surface can NEVER pop a stale manual modal over a newer surface or overwrite its toast.
 */
let globalClipboardSeq = 0;
const clipboardReqListeners = new Set<(seq: number) => void>();

export function claimClipboardReq(): number {
  const next = ++globalClipboardSeq;
  for (const fn of clipboardReqListeners) fn(next);
  return next;
}

export function bumpClipboardReq(): number {
  const next = ++globalClipboardSeq;
  for (const fn of clipboardReqListeners) fn(next);
  return next;
}

export function isLatestClipboardReq(seq: number): boolean {
  return seq > 0 && seq === globalClipboardSeq;
}

export function subscribeClipboardReq(fn: (seq: number) => void): () => void {
  clipboardReqListeners.add(fn);
  return () => {
    clipboardReqListeners.delete(fn);
  };
}
