/* Safe Browser Storage & Same-Origin Opt-In Font Loader (Zero uncaught SecurityError) */
import {
  DEFAULT_DISPLAY_PREFS,
  DEFAULT_STORED_DISPLAY_PREFS,
  JETBRAINS_MONO_LINK_ID,
  PRETENDARD_LINK_ID,
  STORAGE_DISPLAY_PREFS,
  normalizeDisplayPrefs,
  parseStoredDisplayPrefsJson,
  resolveDisplayDataset,
  resolveEffectiveDisplayPrefs,
  resolveJetBrainsMonoStylesheetHref,
  resolvePretendardStylesheetHref,
  serializeDisplayPrefs,
  serializeStoredDisplayPrefs,
  type DisplayPrefs,
  type DisplayWidth,
  type StoredDisplayPrefs,
} from "@core/displayPrefs";

import { safeReplaceState } from "@core/urlHistory";

export function safeGetTheme(storageKey: string): "dark" | "light" {
  try {
    if (typeof window !== "undefined") {
      const qTheme = new URLSearchParams(window.location.search).get("theme")?.trim().toLowerCase();
      if (qTheme === "light" || qTheme === "dark") return qTheme;
    }
  } catch {
    /* ignore */
  }
  try {
    return localStorage.getItem(storageKey) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

/** Strip transient `?theme=` handoff query parameter safely inside a committed useEffect (StrictMode-safe). */
export function consumeThemeQueryParam(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("theme")) return;
    url.searchParams.delete("theme");
    safeReplaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  } catch {
    /* ignore */
  }
}

export function safeSetTheme(storageKey: string, theme: "dark" | "light"): boolean {
  try {
    localStorage.setItem(storageKey, theme);
    return true;
  } catch {
    return false;
  }
}

export function loadStoredDisplayPrefs(): {
  prefs: StoredDisplayPrefs;
  storageAvailable: boolean;
  hasSavedPrefs: boolean;
} {
  try {
    const raw = localStorage.getItem(STORAGE_DISPLAY_PREFS);
    if (!raw) {
      return {
        prefs: { ...DEFAULT_STORED_DISPLAY_PREFS },
        storageAvailable: true,
        hasSavedPrefs: false,
      };
    }
    return { prefs: parseStoredDisplayPrefsJson(raw), storageAvailable: true, hasSavedPrefs: true };
  } catch {
    return {
      prefs: { ...DEFAULT_STORED_DISPLAY_PREFS },
      storageAvailable: false,
      hasSavedPrefs: false,
    };
  }
}

export function saveStoredDisplayPrefs(prefs: StoredDisplayPrefs): boolean {
  try {
    localStorage.setItem(STORAGE_DISPLAY_PREFS, serializeStoredDisplayPrefs(prefs));
    return true;
  } catch {
    return false;
  }
}

export function loadDisplayPrefs(fallbackWidth?: DisplayPrefs["width"]): {
  prefs: DisplayPrefs;
  storageAvailable: boolean;
  hasSavedPrefs: boolean;
} {
  const loaded = loadStoredDisplayPrefs();
  if (!loaded.hasSavedPrefs) {
    return {
      prefs: { ...DEFAULT_DISPLAY_PREFS, ...(fallbackWidth ? { width: fallbackWidth } : {}) },
      storageAvailable: loaded.storageAvailable,
      hasSavedPrefs: false,
    };
  }
  return {
    prefs: resolveEffectiveDisplayPrefs(loaded.prefs, fallbackWidth ?? DEFAULT_DISPLAY_PREFS.width),
    storageAvailable: loaded.storageAvailable,
    hasSavedPrefs: true,
  };
}

export function saveDisplayPrefs(prefs: DisplayPrefs): boolean {
  try {
    localStorage.setItem(STORAGE_DISPLAY_PREFS, serializeDisplayPrefs(prefs));
    return true;
  } catch {
    return false;
  }
}

export function resetDisplayPrefsStorage(): boolean {
  try {
    localStorage.removeItem(STORAGE_DISPLAY_PREFS);
    return true;
  } catch {
    return false;
  }
}

export function ensurePretendardLoaded(baseUrl?: string): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(PRETENDARD_LINK_ID)) return;
  const href = resolvePretendardStylesheetHref(baseUrl ?? import.meta.env.BASE_URL ?? "./");
  const link = document.createElement("link");
  link.id = PRETENDARD_LINK_ID;
  link.rel = "stylesheet";
  link.href = href;
  document.head.appendChild(link);
}

export function ensureJetBrainsMonoLoaded(baseUrl?: string): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(JETBRAINS_MONO_LINK_ID)) return;
  const href = resolveJetBrainsMonoStylesheetHref(baseUrl ?? import.meta.env.BASE_URL ?? "./");
  const link = document.createElement("link");
  link.id = JETBRAINS_MONO_LINK_ID;
  link.rel = "stylesheet";
  link.href = href;
  document.head.appendChild(link);
}

export function applyDisplayPrefsToDocument(prefs: DisplayPrefs, baseUrl?: string): void {
  if (typeof document === "undefined") return;
  const safe = normalizeDisplayPrefs(prefs);
  const ds = resolveDisplayDataset(safe);
  const root = document.documentElement;
  root.dataset.fontScale = ds.fontScale;
  root.dataset.layoutWidth = ds.layoutWidth;
  root.dataset.density = ds.density;
  root.dataset.fontFace = ds.fontFace;
  root.dataset.monoFont = ds.monoFont;
  if (safe.font === "pretendard") {
    ensurePretendardLoaded(baseUrl);
  }
  if (safe.monoFont === "jetbrains") {
    ensureJetBrainsMonoLoaded(baseUrl);
  }
}

export function applyStoredDisplayPrefsToDocument(
  stored: StoredDisplayPrefs,
  appDefaultWidth: DisplayWidth = "focused",
  baseUrl?: string,
): void {
  applyDisplayPrefsToDocument(resolveEffectiveDisplayPrefs(stored, appDefaultWidth), baseUrl);
}
