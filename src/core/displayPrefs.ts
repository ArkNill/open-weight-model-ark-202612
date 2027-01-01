/* Pure Display & Typography Preferences Core (Zero DOM, Zero Browser API Probing)
 * Controls:
 *   - size:    "auto" (+1.5/+2/+3px by viewport) | "base" (+0px) | "lg" (+3px) | "xl" (+4px) — typography only
 *   - width:   "auto" (112rem/1792px) | "focused" (80rem/1280px) | "wide" (min(96vw, 138rem))
 *   - density: "standard" | "compact" — table cell vertical rhythm only (text & targets preserved)
 *   - font:    "system" (0B default) | "pretendard" (same-origin opt-in dynamic subset, 0 3rd-party reqs)
 */

export type DisplaySize = "auto" | "base" | "lg" | "xl";
export type DisplayWidth = "auto" | "focused" | "wide";
export type DisplayWidthChoice = "inherit" | DisplayWidth;
export type DisplayDensity = "standard" | "compact";
export type DisplayFont = "system" | "pretendard";
export type DisplayMonoFont = "system" | "jetbrains";

export interface DisplayPrefs {
  v: 1;
  size: DisplaySize;
  width: DisplayWidth;
  density: DisplayDensity;
  font: DisplayFont;
  monoFont: DisplayMonoFont;
}

/** Persisted shape where omitting `width` means "inherit each app's default body width". */
export interface StoredDisplayPrefs {
  v: 1;
  size: DisplaySize;
  width?: DisplayWidth;
  density: DisplayDensity;
  font: DisplayFont;
  monoFont: DisplayMonoFont;
}

export interface DisplayDatasetMap {
  fontScale: DisplaySize;
  layoutWidth: DisplayWidth;
  density: DisplayDensity;
  fontFace: DisplayFont;
  monoFont: DisplayMonoFont;
}

export const STORAGE_DISPLAY_PREFS = "open_weight_ark_display_v1";
export const PRETENDARD_LINK_ID = "ark-pretendard-css";
export const PRETENDARD_CSS_REL_PATH = "fonts/pretendard/1.3.9/pretendardvariable-dynamic-subset.css";
export const JETBRAINS_MONO_LINK_ID = "ark-jetbrains-mono-css";
export const JETBRAINS_MONO_CSS_REL_PATH = "fonts/jetbrains-mono/jetbrains-mono-variable.css";

export const DEFAULT_DISPLAY_PREFS: Readonly<DisplayPrefs> = Object.freeze({
  v: 1,
  size: "auto",
  width: "focused",
  density: "standard",
  font: "system",
  monoFont: "system",
});

export const DEFAULT_STORED_DISPLAY_PREFS: Readonly<StoredDisplayPrefs> = Object.freeze({
  v: 1,
  size: "auto",
  density: "standard",
  font: "system",
  monoFont: "system",
});

export const DISPLAY_FONT_ADD_PX: Readonly<Record<Exclude<DisplaySize, "auto">, number>> = Object.freeze({
  base: 0,
  lg: 3,
  xl: 4,
});

export const DISPLAY_SIZE_OPTIONS: ReadonlyArray<{ id: DisplaySize; label: string; pct: string; hint: string }> = [
  { id: "auto", label: "자동", pct: "+1.5~3px", hint: "모바일 +1.5 · 데스크톱 +2 · QHD/4K +3px" },
  { id: "base", label: "작게", pct: "+0px", hint: "기존 소형 고밀도 (12px)" },
  { id: "lg", label: "크게", pct: "+3px", hint: "고정 큰 글씨 (본문 15px)" },
  { id: "xl", label: "더 크게", pct: "+4px", hint: "시력 보호 (본문 16px)" },
];

export const DISPLAY_WIDTH_OPTIONS: ReadonlyArray<{ id: DisplayWidth; label: string; hint: string }> = [
  { id: "focused", label: "집중", hint: "기본 · 1280px" },
  { id: "auto", label: "와이드", hint: "최대 1792px" },
  { id: "wide", label: "꽉 차게", hint: "최대 2208px" },
];

export const DISPLAY_WIDTH_CHOICES: ReadonlyArray<{ id: DisplayWidthChoice; label: string; hint: string }> = [
  { id: "inherit", label: "앱별 기본", hint: "방주 1280 · 도감/해부도 1792" },
  { id: "focused", label: "집중", hint: "1280px" },
  { id: "auto", label: "와이드", hint: "1792px" },
  { id: "wide", label: "꽉 차게", hint: "2208px" },
];

export const DISPLAY_DENSITY_OPTIONS: ReadonlyArray<{ id: DisplayDensity; label: string; hint: string }> = [
  { id: "standard", label: "표준", hint: "기본 셀 여백" },
  { id: "compact", label: "조밀", hint: "더 많은 행 표시" },
];

export const DISPLAY_FONT_OPTIONS: ReadonlyArray<{ id: DisplayFont; label: string; hint: string }> = [
  { id: "system", label: "시스템 기본", hint: "추가 전송 0 KB · 즉시 표시" },
  { id: "pretendard", label: "Pretendard", hint: "동일 출처 한글·숫자 균형 (외부 요청 0)" },
];

export const DISPLAY_MONO_FONT_OPTIONS: ReadonlyArray<{ id: DisplayMonoFont; label: string; hint: string }> = [
  { id: "system", label: "시스템 고정폭", hint: "0 KB · OS 기본" },
  { id: "jetbrains", label: "JetBrains Mono", hint: "~35 KB · 숫자·CLI 선명" },
];

const VALID_SIZES = new Set<DisplaySize>(["auto", "base", "lg", "xl"]);
const VALID_WIDTHS = new Set<DisplayWidth>(["auto", "focused", "wide"]);
const VALID_DENSITIES = new Set<DisplayDensity>(["standard", "compact"]);
const VALID_FONTS = new Set<DisplayFont>(["system", "pretendard"]);
const VALID_MONO_FONTS = new Set<DisplayMonoFont>(["system", "jetbrains"]);

export function normalizeDisplayPrefs(raw: unknown): DisplayPrefs {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_DISPLAY_PREFS };
  const rec = raw as Record<string, unknown>;
  if (rec.v !== undefined && rec.v !== 1) return { ...DEFAULT_DISPLAY_PREFS };

  const size = typeof rec.size === "string" && VALID_SIZES.has(rec.size as DisplaySize)
    ? (rec.size as DisplaySize)
    : DEFAULT_DISPLAY_PREFS.size;
  const width = typeof rec.width === "string" && VALID_WIDTHS.has(rec.width as DisplayWidth)
    ? (rec.width as DisplayWidth)
    : DEFAULT_DISPLAY_PREFS.width;
  const density = typeof rec.density === "string" && VALID_DENSITIES.has(rec.density as DisplayDensity)
    ? (rec.density as DisplayDensity)
    : DEFAULT_DISPLAY_PREFS.density;
  const font = typeof rec.font === "string" && VALID_FONTS.has(rec.font as DisplayFont)
    ? (rec.font as DisplayFont)
    : DEFAULT_DISPLAY_PREFS.font;
  const monoFont = typeof rec.monoFont === "string" && VALID_MONO_FONTS.has(rec.monoFont as DisplayMonoFont)
    ? (rec.monoFont as DisplayMonoFont)
    : DEFAULT_DISPLAY_PREFS.monoFont;

  return { v: 1, size, width, density, font, monoFont };
}

export function parseDisplayPrefsJson(raw: string | null | undefined): DisplayPrefs {
  if (!raw) return { ...DEFAULT_DISPLAY_PREFS };
  try {
    return normalizeDisplayPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_DISPLAY_PREFS };
  }
}

export function serializeDisplayPrefs(prefs: DisplayPrefs): string {
  const safe = normalizeDisplayPrefs(prefs);
  return JSON.stringify(safe);
}

export function isDefaultDisplayPrefs(prefs: DisplayPrefs): boolean {
  return (
    prefs.size === DEFAULT_DISPLAY_PREFS.size &&
    prefs.width === DEFAULT_DISPLAY_PREFS.width &&
    prefs.density === DEFAULT_DISPLAY_PREFS.density &&
    prefs.font === DEFAULT_DISPLAY_PREFS.font &&
    prefs.monoFont === DEFAULT_DISPLAY_PREFS.monoFont
  );
}

export function normalizeStoredDisplayPrefs(raw: unknown): StoredDisplayPrefs {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_STORED_DISPLAY_PREFS };
  const rec = raw as Record<string, unknown>;
  if (rec.v !== undefined && rec.v !== 1) return { ...DEFAULT_STORED_DISPLAY_PREFS };

  const size = typeof rec.size === "string" && VALID_SIZES.has(rec.size as DisplaySize)
    ? (rec.size as DisplaySize)
    : DEFAULT_STORED_DISPLAY_PREFS.size;
  const density = typeof rec.density === "string" && VALID_DENSITIES.has(rec.density as DisplayDensity)
    ? (rec.density as DisplayDensity)
    : DEFAULT_STORED_DISPLAY_PREFS.density;
  const font = typeof rec.font === "string" && VALID_FONTS.has(rec.font as DisplayFont)
    ? (rec.font as DisplayFont)
    : DEFAULT_STORED_DISPLAY_PREFS.font;
  const monoFont = typeof rec.monoFont === "string" && VALID_MONO_FONTS.has(rec.monoFont as DisplayMonoFont)
    ? (rec.monoFont as DisplayMonoFont)
    : DEFAULT_STORED_DISPLAY_PREFS.monoFont;

  const out: StoredDisplayPrefs = { v: 1, size, density, font, monoFont };
  if (typeof rec.width === "string" && VALID_WIDTHS.has(rec.width as DisplayWidth)) {
    out.width = rec.width as DisplayWidth;
  }
  return out;
}

export function parseStoredDisplayPrefsJson(raw: string | null | undefined): StoredDisplayPrefs {
  if (!raw) return { ...DEFAULT_STORED_DISPLAY_PREFS };
  try {
    return normalizeStoredDisplayPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_STORED_DISPLAY_PREFS };
  }
}

export function serializeStoredDisplayPrefs(prefs: StoredDisplayPrefs): string {
  const safe = normalizeStoredDisplayPrefs(prefs);
  return JSON.stringify(safe);
}

export function isDefaultStoredDisplayPrefs(prefs: StoredDisplayPrefs): boolean {
  return (
    prefs.size === DEFAULT_STORED_DISPLAY_PREFS.size &&
    prefs.width === undefined &&
    prefs.density === DEFAULT_STORED_DISPLAY_PREFS.density &&
    prefs.font === DEFAULT_STORED_DISPLAY_PREFS.font &&
    prefs.monoFont === DEFAULT_STORED_DISPLAY_PREFS.monoFont
  );
}

export function resolveEffectiveDisplayPrefs(
  stored: StoredDisplayPrefs,
  appDefaultWidth: DisplayWidth = "focused",
): DisplayPrefs {
  const safe = normalizeStoredDisplayPrefs(stored);
  const fallback = VALID_WIDTHS.has(appDefaultWidth) ? appDefaultWidth : "focused";
  return {
    v: 1,
    size: safe.size,
    width: safe.width ?? fallback,
    density: safe.density,
    font: safe.font,
    monoFont: safe.monoFont,
  };
}

export function resolveDisplayDataset(prefs: DisplayPrefs): DisplayDatasetMap {
  const safe = normalizeDisplayPrefs(prefs);
  return {
    fontScale: safe.size,
    layoutWidth: safe.width,
    density: safe.density,
    fontFace: safe.font,
    monoFont: safe.monoFont,
  };
}

export function resolvePretendardStylesheetHref(baseUrl = "./"): string {
  const clean = (baseUrl || "./").trim();
  if (!clean) return `./${PRETENDARD_CSS_REL_PATH}`;
  return clean.endsWith("/") ? `${clean}${PRETENDARD_CSS_REL_PATH}` : `${clean}/${PRETENDARD_CSS_REL_PATH}`;
}

export function resolveJetBrainsMonoStylesheetHref(baseUrl = "./"): string {
  const clean = (baseUrl || "./").trim();
  if (!clean) return `./${JETBRAINS_MONO_CSS_REL_PATH}`;
  return clean.endsWith("/") ? `${clean}${JETBRAINS_MONO_CSS_REL_PATH}` : `${clean}/${JETBRAINS_MONO_CSS_REL_PATH}`;
}
