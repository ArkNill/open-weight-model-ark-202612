/* Safe Browser Storage & Same-Origin Opt-In Font Loader (Zero uncaught SecurityError) */
import {
  DEFAULT_DISPLAY_PREFS,
  JETBRAINS_MONO_LINK_ID,
  PRETENDARD_LINK_ID,
  STORAGE_DISPLAY_PREFS,
  normalizeDisplayPrefs,
  parseDisplayPrefsJson,
  resolveDisplayDataset,
  resolveJetBrainsMonoStylesheetHref,
  resolvePretendardStylesheetHref,
  serializeDisplayPrefs,
  type DisplayPrefs,
} from "@core/displayPrefs";

export function safeGetTheme(storageKey: string): "dark" | "light" {
  try {
    return localStorage.getItem(storageKey) === "light" ? "light" : "dark";
  } catch {
    return "dark";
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

export function loadDisplayPrefs(): { prefs: DisplayPrefs; storageAvailable: boolean } {
  try {
    const raw = localStorage.getItem(STORAGE_DISPLAY_PREFS);
    return { prefs: parseDisplayPrefsJson(raw), storageAvailable: true };
  } catch {
    return { prefs: { ...DEFAULT_DISPLAY_PREFS }, storageAvailable: false };
  }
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
