import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatMacHwLabel, formatOsLabel, getEffectiveOs, MAC_CHIP_BY_ID } from "@core/appleSilicon";
import { buildAtlasSubpageUrl } from "@core/archAtlas";
import { loadArkData } from "@core/dataLoader";
import { countRunnableForHw, evaluateAllRunnable } from "@core/engine";
import { normalizeModFilter, tSheet } from "@core/i18n";
import { buildXrayStatusMap, resolveArkCrossLinks, type XrayIndexLoadState } from "@core/navLinks";
import {
  HW_PRESET_BY_ID,
  PLAT_BY_ID,
  activePresetId,
  buildSelectedCsv,
  calcStorageBudget,
  DEFAULT_HW,
  fmtCompactSize,
  fmtGB,
  fmtRam,
  fmtTB,
  fmtTiB,
  getHwBudget,
} from "@core/presets";
import {
  bumpClipboardReq,
  claimClipboardReq,
  createThrottledHashReplacer,
  isLatestClipboardReq,
  safePushState,
  safeReplaceState,
  subscribeClipboardReq,
} from "@core/urlHistory";
import { buildFullShareUrl, buildHashRoute, MAX_URL_SELECTED, parseHashRoute, resolveRouteHw, sanitizeHwSpec } from "@core/urlState";
import type {
  CatalogRow,
  CatalogScope,
  CatalogV3,
  CompareOutputTokens,
  ComparePromptLen,
  HwSource,
  HwSpec,
  OsId,
  RecFitFilter,
  SavedHwRig,
  SavedStoragePlan,
  SheetKey,
  TaxonomyV3,
  TopView,
  WorkbenchOverrides,
  WorkbenchSubTab,
} from "@core/types";
import { ArkTopChrome, type ChromeSectionItem } from "@components/ArkTopChrome";
import { BasketDrawer } from "@components/BasketDrawer";
import { CommandPalette } from "@components/CommandPalette";
import { EngineSqueezeGuide } from "@components/EngineSqueezeGuide";
import { consumeThemeQueryParam, safeGetTheme, safeSetTheme } from "./display/storage";
import { useLocale } from "./i18n";
import { SummaryView } from "@views/SummaryView";

const RecommenderView = lazy(() => import("@views/RecommenderView").then((m) => ({ default: m.RecommenderView })));
const WorkbenchView = lazy(() => import("@views/WorkbenchView").then((m) => ({ default: m.WorkbenchView })));
const CompareView = lazy(() => import("@views/CompareView").then((m) => ({ default: m.CompareView })));
const OrgsView = lazy(() => import("@views/OrgsView").then((m) => ({ default: m.OrgsView })));
const CatalogSheetView = lazy(() => import("@views/CatalogSheetView").then((m) => ({ default: m.CatalogSheetView })));

const STORAGE_SEL = "open_weight_ark_sel_v1";
const STORAGE_HW = "open_weight_ark_hw_v1";
const STORAGE_THEME = "open_weight_ark_theme_v1";
const STORAGE_TARGET_TB = "open_weight_ark_target_tb_v1";
const STORAGE_PLANS = "open_weight_ark_plans_v1";
const STORAGE_COMPARE = "open_weight_ark_compare_v1";
const STORAGE_RIGS = "open_weight_ark_rigs_v1";
const STORAGE_RECENT = "open_weight_ark_recent_v1";

const DEFAULT_WB_OV: WorkbenchOverrides = {
  wbScenario: "my_rig",
  wbEngine: null,
  wbQuantId: null,
  wbKv: null,
  wbSpec: null,
  wbAttn: null,
  wbPromptLen: null,
  wbOutputTokens: 128,
};

const SHEET_KEYS = new Set<SheetKey>(["s1", "s2", "s3", "s4"]);

function loadSavedCompare(): string[] {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_COMPARE) || "[]");
    if (Array.isArray(arr)) return arr.filter((s): s is string => typeof s === "string").slice(0, 4);
  } catch {
    /* ignore */
  }
  return [];
}

function loadSavedRigs(): SavedHwRig[] {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_RIGS) || "[]");
    if (Array.isArray(arr)) {
      return arr
        .filter((r) => r?.id && r?.name && r?.hw?.plat && Object.hasOwn(PLAT_BY_ID, r.hw.plat))
        .slice(0, 3)
        .map((r) => ({ ...r, hw: sanitizeHwSpec({ ...DEFAULT_HW, ...r.hw }) }));
    }
  } catch {
    /* ignore */
  }
  return [];
}

function loadRecentIds(): string[] {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_RECENT) || "[]");
    if (Array.isArray(arr)) return arr.filter((s): s is string => typeof s === "string").slice(0, 8);
  } catch {
    /* ignore */
  }
  return [];
}

function loadSavedHw(): { hw: HwSpec; source: HwSource } {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_HW) || "null");
    if (saved?.plat && Object.hasOwn(PLAT_BY_ID, saved.plat)) {
      return { hw: sanitizeHwSpec({ ...DEFAULT_HW, ...saved }), source: "saved" };
    }
  } catch {
    /* ignore */
  }
  return { hw: DEFAULT_HW, source: "default" };
}

function loadSavedTargetTb(): number {
  try {
    const n = Number(localStorage.getItem(STORAGE_TARGET_TB));
    if (Number.isFinite(n) && n >= 1 && n <= 500) return Math.round(n);
  } catch {
    /* ignore */
  }
  return 30;
}

function loadSavedPlans(): SavedStoragePlan[] {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_PLANS) || "[]");
    if (Array.isArray(arr)) return arr.slice(0, 8);
  } catch {
    /* ignore */
  }
  return [];
}

export const App: React.FC = () => {
  const { locale, setLocale, t } = useLocale();
  const [data, setData] = useState<{ catalog: CatalogV3; taxonomy: TaxonomyV3 } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">(() => safeGetTheme(STORAGE_THEME));
  const [view, setView] = useState<TopView>("summary");
  const [lastCatalogScope, setLastCatalogScope] = useState<CatalogScope>("all");
  const initialHw = useMemo(() => loadSavedHw(), []);
  const [hw, setHw] = useState<HwSpec>(initialHw.hw);
  const [hwSource, setHwSource] = useState<HwSource>(initialHw.source);
  const [selected, setSelected] = useState<Set<string>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_SEL) || "[]");
      if (Array.isArray(saved)) return new Set(saved);
    } catch {
      /* ignore */
    }
    return new Set();
  });
  const [targetTb, setTargetTb] = useState<number>(() => loadSavedTargetTb());
  const [targetInput, setTargetInput] = useState<string>(() => String(loadSavedTargetTb()));
  const [savedPlans, setSavedPlans] = useState<SavedStoragePlan[]>(() => loadSavedPlans());

  const [wbSlug, setWbSlug] = useState<string>("");
  const [wbSubTab, setWbSubTab] = useState<WorkbenchSubTab>("scenarios");
  const [wbOverrides, setWbOverrides] = useState<WorkbenchOverrides>(DEFAULT_WB_OV);
  const [compareSlugs, setCompareSlugs] = useState<string[]>(() => loadSavedCompare());
  const [comparePrompt, setComparePrompt] = useState<ComparePromptLen>(2048);
  const [compareOut, setCompareOut] = useState<CompareOutputTokens>(128);
  const [savedRigs, setSavedRigs] = useState<SavedHwRig[]>(() => loadSavedRigs());
  const [recentRowIds, setRecentRowIds] = useState<string[]>(() => loadRecentIds());
  const [previewHw, setPreviewHw] = useState<HwSpec | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string | null>(null);

  // Catalog & Recommender cross-view filter handoffs + return focus row
  const [catalogQuery, setCatalogQuery] = useState<string>("");
  const [catalogMod, setCatalogMod] = useState<string>("all");
  const [catalogArches, setCatalogArches] = useState<string[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [focusRowId, setFocusRowId] = useState<string | null>(null);
  const [recFit, setRecFit] = useState<RecFitFilter>("runnable");
  const [recEditHwToken, setRecEditHwToken] = useState<number>(0);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [engineGuideOpen, setEngineGuideOpen] = useState(false);
  const [catalogMenuOpen, setCatalogMenuOpen] = useState(false);
  const [basketOpen, setBasketOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [closeChromeSignal, setCloseChromeSignal] = useState(0);
  const [shareFallbackUrl, setShareFallbackUrl] = useState<string | null>(null);
  const [xrayStatusMap, setXrayStatusMap] = useState<Map<string, "ok" | "skipped"> | null>(null);
  const [xrayLoadState, setXrayLoadState] = useState<XrayIndexLoadState>("loading");
  const [hashHydrated, setHashHydrated] = useState(false);
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const basketBtnRef = useRef<HTMLButtonElement | null>(null);
  const basketDialogRef = useRef<HTMLDivElement | null>(null);
  const wasBasketOpenRef = useRef(false);
  const skipNextReplaceRef = useRef(false);
  const lastViewedRowIdRef = useRef<string | null>(null);
  const shareReqIdRef = useRef(0);
  const hashReplacerRef = useRef<ReturnType<typeof createThrottledHashReplacer> | null>(null);
  if (!hashReplacerRef.current) {
    hashReplacerRef.current = createThrottledHashReplacer();
  }

  const notify = useCallback((msg: string, undo?: () => void) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast({ msg, undo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, undo ? 6000 : 2600);
  }, []);

  useEffect(() => {
    const unsub = subscribeClipboardReq((seq) => {
      if (seq !== shareReqIdRef.current) setShareFallbackUrl(null);
    });
    return () => {
      unsub();
      hashReplacerRef.current?.cancel();
      if (isLatestClipboardReq(shareReqIdRef.current)) bumpClipboardReq();
      shareReqIdRef.current = 0;
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Dismiss/invalidate in-flight clipboard requests across surfaces whenever BasketDrawer opens or closes
  const prevBasketClipRef = useRef(basketOpen);
  useEffect(() => {
    if (prevBasketClipRef.current !== basketOpen) {
      prevBasketClipRef.current = basketOpen;
      bumpClipboardReq();
      shareReqIdRef.current = 0;
      setShareFallbackUrl(null);
    }
  }, [basketOpen]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    safeSetTheme(STORAGE_THEME, theme);
    consumeThemeQueryParam();
  }, [theme]);

  useEffect(() => {
    loadArkData(locale).then(setData).catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lazy-load lightweight X-Ray index only when Workbench opens (0B overhead on Summary initial load)
  useEffect(() => {
    if (view !== "workbench" || xrayStatusMap || xrayLoadState === "error") return;
    let alive = true;
    void import("@core/xray")
      .then((m) => m.loadXrayIndex())
      .then((idx) => {
        if (alive) {
          setXrayStatusMap(buildXrayStatusMap(idx.models));
          setXrayLoadState("loaded");
        }
      })
      .catch(() => {
        if (alive) setXrayLoadState("error");
      });
    return () => {
      alive = false;
    };
  }, [view, xrayStatusMap, xrayLoadState]);

  // Focus management & Tab focus trap for modal BasketDrawer (keeps focus inside dialog while backdrop is active)
  useEffect(() => {
    if (!wasBasketOpenRef.current && basketOpen) {
      requestAnimationFrame(() => {
        const first = Array.from(
          basketDialogRef.current?.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ) ?? [],
        ).find((el) => el.offsetParent !== null);
        (first || basketDialogRef.current)?.focus();
      });
    } else if (wasBasketOpenRef.current && !basketOpen) {
      basketBtnRef.current?.focus();
    }
    wasBasketOpenRef.current = basketOpen;
  }, [basketOpen]);

  useEffect(() => {
    if (!basketOpen) return;
    const onTrap = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !basketDialogRef.current) return;
      const focusables = Array.from(
        basketDialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !basketDialogRef.current.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onTrap, true);
    return () => window.removeEventListener("keydown", onTrap, true);
  }, [basketOpen]);

  // Ctrl+K / Cmd+K global shortcut & Esc topmost-layer close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => {
          const next = !v;
          if (next) {
            setBasketOpen(false);
            setCatalogMenuOpen(false);
            setDisplayOpen(false);
            setCloseChromeSignal((n) => n + 1);
          }
          return next;
        });
      } else if (e.key === "Escape") {
        if (paletteOpen) setPaletteOpen(false);
        else if (engineGuideOpen) setEngineGuideOpen(false);
        else if (displayOpen) setDisplayOpen(false);
        else if (basketOpen) setBasketOpen(false);
        else if (catalogMenuOpen) setCatalogMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paletteOpen, engineGuideOpen, displayOpen, basketOpen, catalogMenuOpen]);

  const allRows = useMemo<CatalogRow[]>(() => {
    if (!data) return [];
    return data.catalog.sheets.flatMap((s) => s.rows.map((r) => ({ ...r, sheetKey: s.key, sheetLabel: s.label })));
  }, [data]);

  const rowsById = useMemo<Record<string, CatalogRow>>(() => {
    const map: Record<string, CatalogRow> = Object.create(null);
    for (const r of allRows) map[r.id] = r;
    return map;
  }, [allRows]);
  const rowsBySlug = useMemo<Record<string, CatalogRow>>(() => {
    const map: Record<string, CatalogRow> = Object.create(null);
    for (const r of allRows) map[r.slug] = r;
    return map;
  }, [allRows]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_COMPARE, JSON.stringify(compareSlugs.slice(0, 4)));
    } catch {
      /* ignore */
    }
  }, [compareSlugs]);

  const recordRecentRow = useCallback((id: string) => {
    setRecentRowIds((prev) => {
      const next = [id, ...prev.filter((x) => x !== id)].slice(0, 8);
      try {
        localStorage.setItem(STORAGE_RECENT, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const applyHashRoute = useCallback(
    (hashStr: string, histState?: { focusRowId?: string } | null) => {
      const parsed = parseHashRoute(hashStr, rowsById);
      setView(parsed.view);
      // Always clear virtual preview hardware on hash/history navigation so URL hardware takes precedence
      setPreviewHw(null);
      setPreviewLabel(null);
      if (parsed.view === "catalog") setLastCatalogScope("all");
      else if (SHEET_KEYS.has(parsed.view as SheetKey)) setLastCatalogScope(parsed.view as SheetKey);

      if (parsed.view === "workbench") {
        setWbSlug(parsed.wbSlug || "");
        setWbSubTab(parsed.wbSubTab || "scenarios");
        setWbOverrides({ ...DEFAULT_WB_OV, ...(parsed.wbOverrides || {}) });
      } else if (parsed.wbSlug && Object.hasOwn(rowsBySlug, parsed.wbSlug)) {
        setWbSlug(parsed.wbSlug);
      }
      if (parsed.hwPatch) {
        setHw((prev) => resolveRouteHw(prev, parsed));
        setHwSource("shared");
      }
      if (parsed.compareSlugs?.length) setCompareSlugs(parsed.compareSlugs);
      if (parsed.view === "compare") {
        setComparePrompt(parsed.comparePrompt || 2048);
        setCompareOut(parsed.compareOut || 128);
      }
      if (parsed.view === "rec") {
        setRecFit(parsed.recFit || "runnable");
      }
      if (parsed.view === "orgs") {
        setSelectedOrgId(parsed.selectedOrgId || null);
      }
      if (parsed.selectedIds?.length) setSelected(new Set(parsed.selectedIds));
      if (parsed.targetTb) {
        setTargetTb(parsed.targetTb);
        setTargetInput(String(parsed.targetTb));
      }
      if (parsed.view === "catalog" || SHEET_KEYS.has(parsed.view as SheetKey)) {
        setCatalogQuery(parsed.catalogQuery || "");
        setCatalogMod(normalizeModFilter(parsed.catalogMod));
        setCatalogArches(parsed.catalogArches || (parsed.catalogArch ? [parsed.catalogArch] : []));
      }
      if (histState?.focusRowId) {
        setFocusRowId(histState.focusRowId);
      } else if (lastViewedRowIdRef.current && (parsed.view === "catalog" || parsed.view === "rec" || SHEET_KEYS.has(parsed.view as SheetKey))) {
        setFocusRowId(lastViewedRowIdRef.current);
      }
    },
    [rowsById, rowsBySlug],
  );

  // Apply initial hash route once data loads
  useEffect(() => {
    if (!allRows.length || hashHydrated) return;
    applyHashRoute(window.location.hash, window.history.state);
    setHashHydrated(true);
  }, [allRows.length, hashHydrated, applyHashRoute]);

  // Respond to manual hash URL changes & browser back/forward navigation
  useEffect(() => {
    if (!allRows.length) return;
    const onNav = () => {
      hashReplacerRef.current?.cancel();
      skipNextReplaceRef.current = true;
      applyHashRoute(window.location.hash, window.history.state);
    };
    window.addEventListener("hashchange", onNav);
    window.addEventListener("popstate", onNav);
    return () => {
      window.removeEventListener("hashchange", onNav);
      window.removeEventListener("popstate", onNav);
    };
  }, [allRows.length, applyHashRoute]);

  const isCatalogView = view === "catalog" || SHEET_KEYS.has(view as SheetKey);
  const activeCatalogScope: CatalogScope = view === "catalog" ? "all" : SHEET_KEYS.has(view as SheetKey) ? (view as SheetKey) : lastCatalogScope;

  // Sync URL hash smoothly on continuous state edits (throttled replaceState)
  useEffect(() => {
    if (!allRows.length || !hashHydrated) return;
    if (skipNextReplaceRef.current) {
      skipNextReplaceRef.current = false;
      return;
    }
    const nextHash = buildHashRoute({
      view,
      hw: view === "workbench" && previewHw ? previewHw : hw,
      wbSlug: wbSlug || undefined,
      wbSubTab,
      wbOverrides,
      recFit: view === "rec" ? recFit : undefined,
      compareSlugs: view === "compare" ? compareSlugs : undefined,
      comparePrompt: view === "compare" ? comparePrompt : undefined,
      compareOut: view === "compare" ? compareOut : undefined,
      catalogQuery: isCatalogView && catalogQuery ? catalogQuery : undefined,
      catalogMod: isCatalogView && catalogMod !== "all" && catalogMod !== "전체" ? catalogMod : undefined,
      catalogArches: isCatalogView && catalogArches.length > 0 ? catalogArches : undefined,
      selectedOrgId: view === "orgs" && selectedOrgId ? selectedOrgId : undefined,
    });
    hashReplacerRef.current?.replace(nextHash);
  }, [
    allRows.length,
    hashHydrated,
    view,
    hw,
    previewHw,
    wbSlug,
    wbSubTab,
    wbOverrides,
    recFit,
    compareSlugs,
    comparePrompt,
    compareOut,
    isCatalogView,
    catalogQuery,
    catalogMod,
    catalogArches,
    selectedOrgId,
  ]);

  const pushHistoryRoute = useCallback(
    (
      nextView: TopView,
      extra?: {
        wbSlug?: string;
        wbSubTab?: WorkbenchSubTab;
        wbOverrides?: WorkbenchOverrides;
        hwOverride?: HwSpec;
        q?: string;
        mod?: string;
        arches?: string[];
        fit?: RecFitFilter;
        comparePrompt?: ComparePromptLen;
        compareOut?: CompareOutputTokens;
        returnRowId?: string;
      },
    ) => {
      hashReplacerRef.current?.cancel();
      if (extra?.returnRowId) {
        // Stamp current history entry so browser Back restores focus to that exact row
        safeReplaceState(
          { ...(window.history.state || {}), focusRowId: extra.returnRowId },
          "",
          `${window.location.pathname}${window.location.search}${window.location.hash}`,
        );
        lastViewedRowIdRef.current = extra.returnRowId;
      }
      const nextIsCat = nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey);
      const nextHash = buildHashRoute({
        view: nextView,
        hw: extra?.hwOverride || hw,
        wbSlug: extra?.wbSlug ?? (wbSlug || undefined),
        wbSubTab: extra?.wbSubTab ?? wbSubTab,
        wbOverrides: extra?.wbOverrides ?? wbOverrides,
        recFit: nextView === "rec" ? extra?.fit ?? recFit : undefined,
        compareSlugs: nextView === "compare" ? compareSlugs : undefined,
        comparePrompt: nextView === "compare" ? extra?.comparePrompt ?? comparePrompt : undefined,
        compareOut: nextView === "compare" ? extra?.compareOut ?? compareOut : undefined,
        catalogQuery: nextIsCat ? extra?.q : undefined,
        catalogMod: nextIsCat && extra?.mod && extra.mod !== "all" && extra.mod !== "전체" ? extra.mod : undefined,
        catalogArches: nextIsCat && extra?.arches?.length ? extra.arches : undefined,
      });
      skipNextReplaceRef.current = true;
      safePushState(
        { focusRowId: extra?.returnRowId },
        "",
        `${window.location.pathname}${window.location.search}${nextHash}`,
      );
    },
    [hw, wbSlug, wbSubTab, wbOverrides, recFit, compareSlugs, comparePrompt, compareOut],
  );

  const updateHw = useCallback((next: HwSpec) => {
    const clean = sanitizeHwSpec(next);
    setHw(clean);
    setHwSource("saved");
    try {
      localStorage.setItem(STORAGE_HW, JSON.stringify(clean));
    } catch {
      /* ignore */
    }
  }, []);

  const saveRig = useCallback(
    (name: string) => {
      const cleanName = name.trim() || `내 PC ${savedRigs.length + 1}`;
      const rig: SavedHwRig = {
        id: `rig_${Date.now()}`,
        name: cleanName.slice(0, 24),
        hw: { ...hw },
        savedAt: new Date().toISOString().slice(0, 10),
      };
      setSavedRigs((prev) => {
        const next = [rig, ...prev.filter((r) => r.name !== rig.name)].slice(0, 3);
        try {
          localStorage.setItem(STORAGE_RIGS, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
      notify(
        locale === "en"
          ? `Saved PC profile '${rig.name}' locally (max 3).`
          : `'${rig.name}' PC 프로필을 로컬에 저장했습니다 (최대 3대).`,
      );
    },
    [hw, savedRigs.length, locale, notify],
  );

  const loadRig = useCallback(
    (rig: SavedHwRig) => {
      updateHw({ ...rig.hw });
      notify(
        locale === "en"
          ? `Switched to PC profile '${rig.name}'.`
          : `'${rig.name}' PC 프로필로 전환했습니다.`,
      );
    },
    [updateHw, locale, notify],
  );

  const deleteRig = useCallback(
    (id: string) => {
      setSavedRigs((prev) => {
        const next = prev.filter((r) => r.id !== id);
        try {
          localStorage.setItem(STORAGE_RIGS, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
      notify(locale === "en" ? "Deleted saved PC profile." : "저장된 PC 프로필을 삭제했습니다.");
    },
    [locale, notify],
  );

  const persistTargetTb = useCallback((val: number) => {
    const clamped = Math.min(500, Math.max(1, Math.round(val)));
    setTargetTb(clamped);
    setTargetInput(String(clamped));
    try {
      localStorage.setItem(STORAGE_TARGET_TB, String(clamped));
    } catch {
      /* ignore */
    }
  }, []);

  const handleTargetChange = useCallback((raw: string) => {
    setTargetInput(raw);
    if (raw.trim() === "") return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 1) {
      const clamped = Math.min(500, Math.max(1, Math.round(parsed)));
      setTargetTb(clamped);
      try {
        localStorage.setItem(STORAGE_TARGET_TB, String(clamped));
      } catch {
        /* ignore */
      }
    }
  }, []);

  const commitTargetInput = useCallback(() => {
    const parsed = Number(targetInput);
    const clamped = Number.isFinite(parsed) && parsed >= 1 ? Math.min(500, Math.max(1, Math.round(parsed))) : targetTb;
    persistTargetTb(clamped);
  }, [targetInput, targetTb, persistTargetTb]);

  const toggleSelect = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(STORAGE_SEL, JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const selectBatch = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const uniqueIds = Array.from(new Set(ids));
      const addedIds = uniqueIds.filter((id) => !selected.has(id));
      const dup = uniqueIds.length - addedIds.length;
      if (addedIds.length > 0) {
        const next = new Set(selected);
        addedIds.forEach((id) => next.add(id));
        setSelected(next);
        try {
          localStorage.setItem(STORAGE_SEL, JSON.stringify([...next]));
        } catch {
          /* ignore */
        }
        const msg =
          locale === "en"
            ? dup > 0
              ? `Added ${addedIds.length} items to basket (${dup} already selected).`
              : `Added ${addedIds.length} items to basket.`
            : dup > 0
              ? `${addedIds.length}종을 보관함에 추가했습니다 (중복 ${dup}종 제외).`
              : `${addedIds.length}종을 보관함에 담았습니다.`;
        notify(msg, () => {
          setSelected((cur) => {
            const reverted = new Set(cur);
            addedIds.forEach((id) => reverted.delete(id));
            try {
              localStorage.setItem(STORAGE_SEL, JSON.stringify([...reverted]));
            } catch {
              /* ignore */
            }
            return reverted;
          });
          setToast(null);
        });
      } else {
        notify(locale === "en" ? "All items are already in the basket." : "이미 모두 보관함에 담겨 있습니다.");
      }
    },
    [selected, locale, notify],
  );

  const removeBatch = useCallback(
    (ids: string[]) => {
      const removedIds = Array.from(new Set(ids)).filter((id) => selected.has(id));
      if (removedIds.length === 0) return;
      const next = new Set(selected);
      removedIds.forEach((id) => next.delete(id));
      setSelected(next);
      try {
        localStorage.setItem(STORAGE_SEL, JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      notify(
        locale === "en"
          ? `Removed ${removedIds.length} items from basket.`
          : `${removedIds.length}종을 보관함에서 제외했습니다.`,
        () => {
          setSelected((cur) => {
            const restored = new Set(cur);
            removedIds.forEach((id) => restored.add(id));
            try {
              localStorage.setItem(STORAGE_SEL, JSON.stringify([...restored]));
            } catch {
              /* ignore */
            }
            return restored;
          });
          setToast(null);
        },
      );
    },
    [selected, locale, notify],
  );

  const clearSelected = useCallback(() => {
    const snapshot = [...selected];
    if (snapshot.length === 0) return;
    setSelected(new Set());
    try {
      localStorage.removeItem(STORAGE_SEL);
    } catch {
      /* ignore */
    }
    notify(
      locale === "en"
        ? `Cleared ${snapshot.length} items from basket.`
        : `보관함 ${snapshot.length}종을 비웠습니다.`,
      () => {
        const restored = new Set(snapshot);
        setSelected(restored);
        try {
          localStorage.setItem(STORAGE_SEL, JSON.stringify(snapshot));
        } catch {
          /* ignore */
        }
        setToast(null);
      },
    );
  }, [selected, locale, notify]);

  const saveStoragePlan = useCallback(
    (name: string) => {
      const ids = [...selected];
      if (ids.length === 0) return;
      const plan: SavedStoragePlan = {
        id: `plan_${Date.now()}`,
        name,
        ids,
        targetTb,
        savedAt: new Date().toISOString().slice(0, 10),
      };
      setSavedPlans((prev) => {
        const next = [plan, ...prev].slice(0, 8);
        try {
          localStorage.setItem(STORAGE_PLANS, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
      notify(
        locale === "en"
          ? `Saved plan '${name}' (${ids.length} items · ${targetTb} TB) locally.`
          : `보관안 '${name}' (${ids.length}종 · ${targetTb}TB)을 로컬에 저장했습니다.`,
      );
    },
    [selected, targetTb, locale, notify],
  );

  const loadStoragePlanMode = useCallback(
    (plan: SavedStoragePlan, mode: "replace" | "merge") => {
      const prevIds = [...selected];
      const prevTb = targetTb;
      const validIds = plan.ids.filter((id) => Object.hasOwn(rowsById, id));
      const nextIds = mode === "merge" ? Array.from(new Set([...prevIds, ...validIds])) : validIds;
      setSelected(new Set(nextIds));
      if (mode === "replace") persistTargetTb(plan.targetTb);
      try {
        localStorage.setItem(STORAGE_SEL, JSON.stringify(nextIds));
      } catch {
        /* ignore */
      }
      notify(
        locale === "en"
          ? mode === "merge"
            ? `Merged plan '${plan.name}' (${nextIds.length} items total).`
            : `Loaded plan '${plan.name}' (${validIds.length} items · ${plan.targetTb} TB).`
          : mode === "merge"
            ? `보관안 '${plan.name}'을 현재 선택과 합쳤습니다 (총 ${nextIds.length}종).`
            : `보관안 '${plan.name}' (${validIds.length}종 · ${plan.targetTb}TB)로 교체했습니다.`,
        () => {
          setSelected(new Set(prevIds));
          if (mode === "replace") persistTargetTb(prevTb);
          try {
            localStorage.setItem(STORAGE_SEL, JSON.stringify(prevIds));
          } catch {
            /* ignore */
          }
          setToast(null);
        },
      );
    },
    [selected, targetTb, rowsById, persistTargetTb, locale, notify],
  );

  const loadStoragePlan = useCallback(
    (plan: SavedStoragePlan) => loadStoragePlanMode(plan, "replace"),
    [loadStoragePlanMode],
  );

  const importSelectionJson = useCallback(
    (validIds: string[], nextTargetTb: number, mode: "replace" | "merge") => {
      const prevIds = [...selected];
      const prevTb = targetTb;
      const cleanValid = validIds.filter((id) => Object.hasOwn(rowsById, id));
      const nextIds = mode === "merge" ? Array.from(new Set([...prevIds, ...cleanValid])) : cleanValid;
      setSelected(new Set(nextIds));
      if (mode === "replace") persistTargetTb(nextTargetTb);
      try {
        localStorage.setItem(STORAGE_SEL, JSON.stringify(nextIds));
      } catch {
        /* ignore */
      }
      notify(
        locale === "en"
          ? mode === "merge"
            ? `Merged JSON plan (${nextIds.length} items total).`
            : `Restored JSON plan (${cleanValid.length} items · ${nextTargetTb} TB).`
          : mode === "merge"
            ? `JSON 보관안에서 합치기 완료 (총 ${nextIds.length}종).`
            : `JSON 보관안 ${cleanValid.length}종 · ${nextTargetTb}TB를 복원했습니다.`,
        () => {
          setSelected(new Set(prevIds));
          if (mode === "replace") persistTargetTb(prevTb);
          try {
            localStorage.setItem(STORAGE_SEL, JSON.stringify(prevIds));
          } catch {
            /* ignore */
          }
          setToast(null);
        },
      );
    },
    [selected, targetTb, rowsById, persistTargetTb, locale, notify],
  );

  const deleteStoragePlan = useCallback((planId: string) => {
    setSavedPlans((prev) => {
      const next = prev.filter((p) => p.id !== planId);
      try {
        localStorage.setItem(STORAGE_PLANS, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const navigateView = useCallback(
    (
      nextView: TopView,
      opts?: { query?: string; mod?: string; arch?: string; arches?: string[]; fit?: RecFitFilter; focusId?: string },
    ) => {
      if (nextView !== "workbench") {
        setPreviewHw(null);
        setPreviewLabel(null);
      }
      if (nextView === "catalog") setLastCatalogScope("all");
      else if (SHEET_KEYS.has(nextView as SheetKey)) setLastCatalogScope(nextView as SheetKey);

      const nextQuery = opts?.query !== undefined ? opts.query : nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey) ? "" : catalogQuery;
      const nextMod =
        opts?.mod !== undefined
          ? normalizeModFilter(opts.mod)
          : nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey)
            ? "all"
            : catalogMod;
      const nextArches =
        opts?.arches !== undefined
          ? opts.arches.filter((a) => Boolean(a) && a !== "전체" && a !== "all")
          : opts?.arch !== undefined
            ? opts.arch && opts.arch !== "전체" && opts.arch !== "all"
              ? [opts.arch]
              : []
            : nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey)
              ? []
              : catalogArches;

      if (opts?.query !== undefined || nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey)) {
        setCatalogQuery(nextQuery);
      }
      if (opts?.mod !== undefined || nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey)) {
        setCatalogMod(nextMod);
      }
      if (opts?.arches !== undefined || opts?.arch !== undefined || nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey)) {
        setCatalogArches(nextArches);
      }

      if (opts?.fit) setRecFit(opts.fit);
      if (opts?.focusId) setFocusRowId(opts.focusId);

      pushHistoryRoute(nextView, {
        q: nextQuery || undefined,
        mod: nextMod !== "all" ? nextMod : undefined,
        arches: nextArches.length > 0 ? nextArches : undefined,
        fit: opts?.fit,
        returnRowId: opts?.focusId,
      });
      setView(nextView);
      setCatalogMenuOpen(false);
      setBasketOpen(false);
      setDisplayOpen(false);
      setCloseChromeSignal((n) => n + 1);
    },
    [pushHistoryRoute, catalogQuery, catalogMod, catalogArches],
  );

  const openWorkbench = useCallback(
    (
      r: CatalogRow,
      opts?: {
        previewHw?: HwSpec;
        previewLabel?: string;
        promptLen?: number;
        outputTokens?: CompareOutputTokens;
        engineId?: string;
        subTab?: WorkbenchSubTab;
      },
    ) => {
      const nextPrompt = opts?.promptLen ? Math.min(opts.promptLen, (r.inf.max_ctx_k || 128) * 1024) : null;
      const nextOv: WorkbenchOverrides = {
        ...DEFAULT_WB_OV,
        wbEngine: opts?.engineId || null,
        wbPromptLen: nextPrompt,
        wbOutputTokens: opts?.outputTokens || 128,
      };
      const nextSub = opts?.subTab || "scenarios";
      setWbSlug(r.slug);
      setWbSubTab(nextSub);
      setWbOverrides(nextOv);
      setPreviewHw(opts?.previewHw || null);
      setPreviewLabel(opts?.previewLabel || null);
      recordRecentRow(r.id);
      pushHistoryRoute("workbench", {
        wbSlug: r.slug,
        wbSubTab: nextSub,
        wbOverrides: nextOv,
        hwOverride: opts?.previewHw,
        returnRowId: r.id,
      });
      setView("workbench");
      setCatalogMenuOpen(false);
      setBasketOpen(false);
      setDisplayOpen(false);
      setCloseChromeSignal((n) => n + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [pushHistoryRoute, recordRecentRow],
  );

  const addCompare = useCallback(
    (r: CatalogRow) => {
      setCompareSlugs((prev) => {
        if (prev.includes(r.slug)) {
          notify(locale === "en" ? `'${r.model}' is already in VS compare.` : `'${r.model}'은 이미 VS 비교에 있습니다.`);
          return prev;
        }
        if (prev.length >= 4) {
          notify(locale === "en" ? "VS compare supports up to 4 models." : "VS 비교는 최대 4종까지 가능합니다.");
          return prev;
        }
        notify(
          locale === "en"
            ? `Added '${r.model}' to VS compare (${prev.length + 1}/4).`
            : `'${r.model}'을 VS 비교에 추가했습니다 (${prev.length + 1}/4).`,
        );
        return [...prev, r.slug];
      });
    },
    [locale, notify],
  );

  const addCompareWithOptions = useCallback(
    (r: CatalogRow, promptLen: number, outTokens: CompareOutputTokens) => {
      const snapPrompt: ComparePromptLen = promptLen >= 32768 ? 32768 : promptLen >= 8192 ? 8192 : 2048;
      setComparePrompt(snapPrompt);
      setCompareOut(outTokens);
      addCompare(r);
    },
    [addCompare],
  );

  const addCompareBatch = useCallback(
    (rows: CatalogRow[]) => {
      const runnable = rows.filter((r) => r.inf?.runnable).slice(0, 4);
      if (runnable.length === 0) {
        notify(
          locale === "en"
            ? "No runnable models in basket for VS compare."
            : "보관함에 VS 비교 가능한 구동 모델이 없습니다.",
        );
        return;
      }
      setCompareSlugs(runnable.map((r) => r.slug));
      setBasketOpen(false);
      navigateView("compare");
      notify(
        locale === "en"
          ? `Loaded ${runnable.length} models from basket into VS compare.`
          : `보관함에서 ${runnable.length}종을 VS 비교로 불러왔습니다.`,
      );
    },
    [navigateView, locale, notify],
  );

  const copyShareLink = useCallback(() => {
    const hash = buildHashRoute({
      view,
      hw: view === "workbench" && previewHw ? previewHw : hw,
      wbSlug: wbSlug || undefined,
      wbSubTab,
      wbOverrides,
      recFit: view === "rec" ? recFit : undefined,
      compareSlugs: view === "compare" ? compareSlugs : undefined,
      comparePrompt: view === "compare" ? comparePrompt : undefined,
      compareOut: view === "compare" ? compareOut : undefined,
      catalogQuery: isCatalogView && catalogQuery ? catalogQuery : undefined,
      catalogMod: isCatalogView && catalogMod !== "all" && catalogMod !== "전체" ? catalogMod : undefined,
      catalogArches: isCatalogView && catalogArches.length > 0 ? catalogArches : undefined,
      selectedOrgId: view === "orgs" && selectedOrgId ? selectedOrgId : undefined,
    });
    const fullUrl = buildFullShareUrl(hash, locale, { explicitLang: true });
    const reqId = claimClipboardReq();
    shareReqIdRef.current = reqId;
    if (!navigator.clipboard?.writeText) {
      setShareFallbackUrl(fullUrl);
      return;
    }
    navigator.clipboard.writeText(fullUrl).then(
      () => {
        if (shareReqIdRef.current !== reqId || !isLatestClipboardReq(reqId)) return;
        setShareFallbackUrl(null);
        notify(
          locale === "en"
            ? "Copied deep-link URL for current view & settings! (Use Basket for storage selection links)"
            : "현재 화면·조건 딥링크 URL을 복사했습니다! (보관함 공유는 📦 보관함에서 별도 지원)",
        );
      },
      () => {
        if (shareReqIdRef.current !== reqId || !isLatestClipboardReq(reqId)) return;
        setShareFallbackUrl(fullUrl);
      },
    );
  }, [
    view,
    hw,
    previewHw,
    wbSlug,
    wbSubTab,
    wbOverrides,
    recFit,
    compareSlugs,
    comparePrompt,
    compareOut,
    isCatalogView,
    catalogQuery,
    catalogMod,
    catalogArches,
    selectedOrgId,
    locale,
    notify,
  ]);

  const copyBasketShareLink = useCallback(() => {
    if (selected.size === 0) {
      notify(locale === "en" ? "No items in basket to share." : "공유할 보관함 항목이 없습니다.");
      return;
    }
    if (selected.size > MAX_URL_SELECTED) {
      notify(
        locale === "en"
          ? `Over ${MAX_URL_SELECTED} items (${selected.size}) exceed URL length. Use 'Save JSON' in Basket.`
          : `80종 초과(${selected.size}종)는 링크가 잘리므로 보관함의 '💾 JSON 저장'을 이용해 주세요.`,
      );
      return;
    }
    const hash = buildHashRoute({
      view: "catalog",
      hw,
      selectedIds: [...selected],
      targetTb,
    });
    const fullUrl = buildFullShareUrl(hash, locale, { explicitLang: true });
    const reqId = claimClipboardReq();
    shareReqIdRef.current = reqId;
    if (!navigator.clipboard?.writeText) {
      notify(locale === "en" ? "Clipboard API unavailable. Use Save JSON instead." : "클립보드 API를 지원하지 않아 JSON 저장을 이용해 주세요.");
      return;
    }
    navigator.clipboard.writeText(fullUrl).then(
      () => {
        if (shareReqIdRef.current !== reqId || !isLatestClipboardReq(reqId)) return;
        notify(
          locale === "en"
            ? `Copied basket link for ${selected.size} items (Target ${targetTb} TB)!`
            : `보관함 ${selected.size}종 (목표 ${targetTb}TB) 공유 링크를 복사했습니다!`,
        );
      },
      () => {
        if (shareReqIdRef.current !== reqId || !isLatestClipboardReq(reqId)) return;
        notify(locale === "en" ? "Failed to copy basket link." : "보관함 링크 복사에 실패했습니다.");
      },
    );
  }, [selected, hw, targetTb, locale, notify]);

  const handleCatalogFiltersChange = useCallback(
    (state: { query: string; mod: string; arches: string[] }) => {
      setCatalogQuery((prev) => (prev === state.query ? prev : state.query));
      const normMod = normalizeModFilter(state.mod);
      setCatalogMod((prev) => (prev === normMod ? prev : normMod));
      setCatalogArches((prev) =>
        prev.length === state.arches.length && prev.every((v, i) => v === state.arches[i]) ? prev : state.arches,
      );
    },
    [],
  );

  // Single-pass shared evaluation Map reused by Summary, Recommender, and Catalog
  const evalMap = useMemo(
    () => (data ? evaluateAllRunnable(allRows, hw, data.taxonomy, locale) : new Map()),
    [data, allRows, hw, locale],
  );

  const runnableCounts = useMemo(
    () => (data ? countRunnableForHw(allRows, hw, data.taxonomy, evalMap) : { full: 0, hybrid: 0, over: 0, ok: 0, total: 0 }),
    [data, allRows, hw, evalMap],
  );

  const activeWbRow = useMemo(() => {
    if (wbSlug && Object.hasOwn(rowsBySlug, wbSlug) && rowsBySlug[wbSlug]?.inf?.runnable) return rowsBySlug[wbSlug];
    return allRows.find((r) => r.model === "Mistral 5 Flash (NemoChonk-Flash)") || allRows.find((r) => r.inf?.runnable) || allRows[0];
  }, [wbSlug, rowsBySlug, allRows]);

  const validFamilyIds = useMemo(() => new Set(Object.keys(data?.taxonomy.archFamilies || {})), [data]);

  const verifiedWbRow = useMemo(() => {
    if (view !== "workbench" || !data) return null;
    if (wbSlug) return Object.hasOwn(rowsBySlug, wbSlug) && rowsBySlug[wbSlug]?.inf?.runnable ? rowsBySlug[wbSlug] : null;
    return activeWbRow || null;
  }, [view, data, wbSlug, rowsBySlug, activeWbRow]);

  const currentArkHash = useMemo(
    () =>
      buildHashRoute({
        view,
        hw: view === "workbench" && previewHw ? previewHw : hw,
        wbSlug: wbSlug || undefined,
        wbSubTab,
        wbOverrides,
        recFit: view === "rec" ? recFit : undefined,
        compareSlugs: view === "compare" ? compareSlugs : undefined,
        comparePrompt: view === "compare" ? comparePrompt : undefined,
        compareOut: view === "compare" ? compareOut : undefined,
        catalogQuery: isCatalogView && catalogQuery ? catalogQuery : undefined,
        catalogMod: isCatalogView && catalogMod !== "all" && catalogMod !== "전체" ? catalogMod : undefined,
        catalogArches: isCatalogView && catalogArches.length > 0 ? catalogArches : undefined,
        selectedOrgId: view === "orgs" && selectedOrgId ? selectedOrgId : undefined,
      }),
    [
      view,
      hw,
      previewHw,
      wbSlug,
      wbSubTab,
      wbOverrides,
      recFit,
      compareSlugs,
      comparePrompt,
      compareOut,
      isCatalogView,
      catalogQuery,
      catalogMod,
      catalogArches,
      selectedOrgId,
    ],
  );

  const appHrefs = useMemo(
    () =>
      resolveArkCrossLinks({
        baseUrl: import.meta.env.BASE_URL || "/",
        locale,
        view,
        currentHash: currentArkHash,
        workbenchRow: verifiedWbRow,
        catalogArches,
        validFamilyIds,
        selectedOrgId,
        xrayStatusMap,
        xrayLoadState,
      }),
    [locale, view, currentArkHash, verifiedWbRow, catalogArches, validFamilyIds, selectedOrgId, xrayStatusMap, xrayLoadState],
  );

  // Dismiss stale manual share URL and invalidate pending clipboard promises on locale or route hash change
  useEffect(() => {
    if (isLatestClipboardReq(shareReqIdRef.current)) bumpClipboardReq();
    shareReqIdRef.current = 0;
    setShareFallbackUrl(null);
  }, [locale, currentArkHash]);

  const selRows = useMemo(() => allRows.filter((r) => selected.has(r.id)), [allRows, selected]);
  const selGb = useMemo(() => selRows.reduce((s, r) => s + r.orig_gb, 0), [selRows]);
  const storageBudget = useMemo(() => calcStorageBudget(selGb, targetTb), [selGb, targetTb]);

  const exportSelectedCsv = useCallback(() => {
    if (selRows.length === 0) {
      notify(locale === "en" ? "Select at least one model to export CSV." : "먼저 CSV로 내보낼 모델을 체크해 주세요.");
      return;
    }
    const csv = buildSelectedCsv(selRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `open-weight-model-ark-selected-${selRows.length}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify(
      locale === "en"
        ? `Exported ${selRows.length} selected items to CSV.`
        : `선택 ${selRows.length}종을 CSV로 내보냈습니다.`,
    );
  }, [selRows, locale, notify]);

  const closeArkOverlays = useCallback(() => {
    setBasketOpen(false);
    setCatalogMenuOpen(false);
  }, []);

  if (error) {
    return (
      <div className="min-h-screen pb-10">
        <ArkTopChrome
          appId="ark"
          title={t("appTitle")}
          locale={locale}
          onLocaleChange={setLocale}
          theme={theme}
          onToggleTheme={() => setTheme((tMode) => (tMode === "dark" ? "light" : "dark"))}
          appHrefs={appHrefs}
          defaultWidth="focused"
          displayOpen={displayOpen}
          onToggleDisplay={() => setDisplayOpen((v) => !v)}
          onCloseDisplay={() => setDisplayOpen(false)}
          onShare={copyShareLink}
          shareFallbackUrl={shareFallbackUrl}
          onDismissShareFallback={() => setShareFallbackUrl(null)}
          closeOverlaysSignal={closeChromeSignal}
        />
        <main id="ark-main-content" tabIndex={-1} className="ark-shell p-8 text-center text-sm text-[var(--err)] outline-none">
          {t("loadError", { msg: error })}
        </main>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="min-h-screen pb-10">
        <ArkTopChrome
          appId="ark"
          title={t("appTitle")}
          locale={locale}
          onLocaleChange={setLocale}
          theme={theme}
          onToggleTheme={() => setTheme((tMode) => (tMode === "dark" ? "light" : "dark"))}
          appHrefs={appHrefs}
          defaultWidth="focused"
          displayOpen={displayOpen}
          onToggleDisplay={() => setDisplayOpen((v) => !v)}
          onCloseDisplay={() => setDisplayOpen(false)}
          onShare={copyShareLink}
          shareFallbackUrl={shareFallbackUrl}
          onDismissShareFallback={() => setShareFallbackUrl(null)}
          closeOverlaysSignal={closeChromeSignal}
        />
        <main id="ark-main-content" tabIndex={-1} className="ark-shell p-12 text-center text-sm text-[var(--muted)] outline-none">
          {t("loadingData")}
        </main>
      </div>
    );
  }

  const sheetShort: Record<SheetKey, string> = {
    s1: tSheet("s1", locale, "short"),
    s2: tSheet("s2", locale, "short"),
    s3: tSheet("s3", locale, "short"),
    s4: tSheet("s4", locale, "short"),
  };

  const sheetTiny: Record<SheetKey, string> =
    locale === "en"
      ? { s1: "Core", s2: "Spec", s3: "LoRA", s4: "Data" }
      : { s1: "일반", s2: "특화", s3: "LoRA", s4: "데이터" };

  const curPid = activePresetId(hw);
  const hwBudget = getHwBudget(hw, locale);
  const effOs = getEffectiveOs(hw);
  const osBadgeShort = effOs === "windows" ? "Win" : effOs === "linux" ? "Linux" : "macOS";
  const platEntry = Object.hasOwn(PLAT_BY_ID, hw.plat) ? PLAT_BY_ID[hw.plat] : PLAT_BY_ID.ada;
  const pcShortLabel =
    hw.plat === "apple" && hw.macChip && Object.hasOwn(MAC_CHIP_BY_ID, hw.macChip)
      ? formatMacHwLabel(hw, locale)
      : curPid && Object.hasOwn(HW_PRESET_BY_ID, curPid)
        ? HW_PRESET_BY_ID[curPid].label
        : hwBudget.isCpuOnly
          ? `CPU RAM ${fmtRam(hw.ram)}`
          : hwBudget.isUnified
            ? `${platEntry.short.split(" ")[0]} ${fmtRam(hw.ram)}`
            : `${platEntry.short.split(" ")[0]} ${hw.gpus > 1 ? `${hw.gpus}×` : ""}${hw.vram}G`;

  const pcSourcePrefix =
    hwSource === "default"
      ? locale === "en"
        ? "Example"
        : "예시"
      : hwSource === "shared"
        ? locale === "en"
          ? "Shared"
          : "공유"
        : locale === "en"
          ? "My PC"
          : "내 PC";

  const pcCompactLabel = pcShortLabel.replace(/^RTX\s+(?=\d)/i, "");
  const openRecEditHw = () => {
    setRecEditHwToken((n) => n + 1);
    navigateView("rec");
  };

  // Compact basket capacity label (never rounds positive GB down to 0.0 TB or hides an over-budget state!)
  const usedTbRaw = selGb / 1000;
  const overDeltaTb = Math.max(0.01, Math.abs(storageBudget.remainingTb));
  const basketUsedWide =
    selGb === 0
      ? `0/${targetTb} TB`
      : selGb < 100
        ? `${fmtCompactSize(selGb)}/${targetTb} TB`
        : `${usedTbRaw.toFixed(usedTbRaw >= 100 ? 0 : 1)}/${targetTb} TB`;
  const basketUsedNarrow =
    selGb === 0
      ? `0/${targetTb}T`
      : selGb < 0.1
        ? `<0.1GB/${targetTb}T`
        : selGb < 100
          ? `${selGb >= 10 ? Math.round(selGb) : selGb.toFixed(1)}GB/${targetTb}T`
          : `${usedTbRaw.toFixed(usedTbRaw >= 100 ? 0 : 1)}/${targetTb}T`;
  const basketNarrowText = storageBudget.isOver
    ? locale === "en"
      ? `Over +${overDeltaTb.toFixed(1)}T`
      : `초과 +${overDeltaTb.toFixed(1)}T`
    : basketUsedNarrow;
  const basketMidText = storageBudget.isOver
    ? locale === "en"
      ? `Over +${overDeltaTb.toFixed(2)} TB`
      : `초과 +${overDeltaTb.toFixed(2)} TB`
    : basketUsedWide;
  const basketWideText = storageBudget.isOver
    ? locale === "en"
      ? `Over +${overDeltaTb.toFixed(2)} TB`
      : `초과 +${overDeltaTb.toFixed(2)} TB`
    : selRows.length > 0
      ? `${selRows.length}${locale === "en" ? "" : "종"} · ${basketUsedWide}`
      : basketUsedWide;
  const basketAriaUsed =
    selGb === 0
      ? "0 TB"
      : selGb < 100
        ? `${fmtGB(selGb, selGb < 1)} GB`
        : `${fmtTB(selGb)} TB`;
  const basketAriaLabel =
    locale === "en"
      ? `Storage basket: ${selRows.length} items, ${basketAriaUsed} of ${targetTb} TB target${storageBudget.isOver ? `, over by ${overDeltaTb.toFixed(2)} TB` : ""}`
      : `보관함: ${selRows.length}종, ${basketAriaUsed} / 목표 ${targetTb} TB${storageBudget.isOver ? `, ${overDeltaTb.toFixed(2)} TB 초과` : ""}`;

  const arkSections: ChromeSectionItem[] = [
    {
      id: "summary",
      label: t("navSummary"),
      shortLabel: t("navSummary"),
      compactLabel: locale === "en" ? "Home" : t("navSummary"),
      active: view === "summary",
      onSelect: () => navigateView("summary"),
    },
    {
      id: "rec",
      label: t("navRec"),
      shortLabel: locale === "en" ? "Match" : "추천",
      compactLabel: locale === "en" ? "Match" : "추천",
      active: view === "rec",
      onSelect: () => navigateView("rec"),
    },
    {
      id: "workbench",
      label: t("navWorkbench"),
      shortLabel: locale === "en" ? "Setup" : "실행",
      compactLabel: locale === "en" ? "Setup" : "실행",
      active: view === "workbench",
      onSelect: () => navigateView("workbench"),
    },
    {
      id: "compare",
      label: t("navCompare"),
      shortLabel: locale === "en" ? "VS" : t("navCompare"),
      compactLabel: locale === "en" ? "VS" : t("navCompare"),
      badge: compareSlugs.length > 0 ? `${compareSlugs.length}/4` : undefined,
      active: view === "compare",
      onSelect: () => navigateView("compare"),
    },
    {
      id: "orgs",
      label: t("navOrgs"),
      shortLabel: locale === "en" ? "Orgs" : t("navOrgs"),
      compactLabel: locale === "en" ? "Orgs" : t("navOrgs"),
      active: view === "orgs",
      onSelect: () => navigateView("orgs"),
    },
    {
      id: "catalog",
      label: isCatalogView && activeCatalogScope !== "all" ? sheetShort[activeCatalogScope] : t("navCatalog"),
      shortLabel: isCatalogView && activeCatalogScope !== "all" ? sheetTiny[activeCatalogScope] : t("navCatalog"),
      compactLabel: isCatalogView && activeCatalogScope !== "all" ? sheetTiny[activeCatalogScope] : t("navCatalog"),
      active: isCatalogView,
      onSelect: () => navigateView(lastCatalogScope === "all" ? "catalog" : lastCatalogScope),
      splitMenu: {
        ariaLabel: locale === "en" ? "Open catalog sheet picker" : "카탈로그 시트 바로가기 열기",
        open: catalogMenuOpen,
        onToggle: () => {
          setCatalogMenuOpen((v) => !v);
          setBasketOpen(false);
          setDisplayOpen(false);
        },
        onClose: () => setCatalogMenuOpen(false),
        renderPanel: () => (
          <div className="w-60 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-xl">
            <button
              type="button"
              onClick={() => navigateView("catalog")}
              className={`ark-chrome-focus flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-bold ${
                view === "catalog" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "hover:bg-[var(--surface2)]"
              }`}
            >
              <span>{t("navAllSheets")}</span>
              <span className="font-mono text-2xs">{allRows.length}</span>
            </button>
            <div className="my-1 border-t border-[var(--border)]" />
            {data.catalog.sheets.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => navigateView(s.key)}
                className={`ark-chrome-focus flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold ${
                  view === s.key ? "bg-[var(--accent)] text-[var(--on-accent)]" : "hover:bg-[var(--surface2)]"
                }`}
              >
                <span>{sheetShort[s.key]}</span>
                <span className="font-mono text-2xs">{s.rows.length}</span>
              </button>
            ))}
          </div>
        ),
      },
    },
  ];

  const arkMobileSectionExtra = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 text-2xs">
        <button
          type="button"
          onClick={() => navigateView("catalog")}
          className={`ark-chrome-focus min-h-[44px] rounded-lg border px-2.5 py-1 font-semibold ${
            view === "catalog"
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
              : "border-[var(--border)] bg-[var(--surface2)]"
          }`}
        >
          {t("all")} ({allRows.length})
        </button>
        {data.catalog.sheets.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => navigateView(s.key)}
            className={`ark-chrome-focus min-h-[44px] rounded-lg border px-2.5 py-1 font-semibold ${
              view === s.key
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface2)]"
            }`}
          >
            {sheetShort[s.key]} ({s.rows.length})
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-2">
        <button
          type="button"
          onClick={() => {
            setEngineGuideOpen(true);
            setCatalogMenuOpen(false);
            setBasketOpen(false);
            setDisplayOpen(false);
          }}
          className="ark-chrome-focus min-h-[44px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
        >
          {locale === "en" ? "22 Engines & OS Guide" : "22종 추론엔진 · OS 가이드"}
        </button>
      </div>
    </div>
  );

  const arkContextActions = (
    <>
      <button
        type="button"
        onClick={openRecEditHw}
        aria-label={`${pcSourcePrefix} (${formatOsLabel(effOs, locale)}): ${hwBudget.effectiveGpuLabel}`}
        title={`${pcSourcePrefix} (${formatOsLabel(effOs, locale)}): ${hwBudget.effectiveGpuLabel} · ${t("runnable")} ${runnableCounts.ok}/${runnableCounts.total}`}
        className="ark-chrome-focus ark-chrome-dock-btn inline-flex max-w-[13rem] items-center justify-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs font-semibold text-[var(--text)] hover:border-[var(--accent)] tabular-nums"
      >
        <span className="ark-chrome-narrow-only min-w-[28px] justify-center font-bold text-[var(--accent)]">PC</span>
        <span className="ark-chrome-mid-only max-w-[6.25rem] truncate">
          <span className="text-[var(--accent)]">PC</span> · {pcCompactLabel}
        </span>
        <span className="ark-chrome-wide-only max-w-[11.5rem] items-center gap-1 truncate">
          <span className="shrink-0 text-[var(--accent)]">{pcSourcePrefix}</span>
          <span className="truncate">· {pcShortLabel}</span>
          <span className="shrink-0 rounded bg-[var(--surface)] px-1 py-0.5 text-3xs text-[var(--muted)]">
            {osBadgeShort}
          </span>
        </span>
      </button>

      <button
        type="button"
        onClick={() => {
          setEngineGuideOpen(true);
          setCatalogMenuOpen(false);
          setBasketOpen(false);
          setDisplayOpen(false);
          setCloseChromeSignal((n) => n + 1);
        }}
        className="ark-chrome-focus ark-chrome-mid-up min-h-[34px] items-center whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs font-semibold text-[var(--text)] hover:border-[var(--accent)]"
        title={locale === "en" ? "22 Hardware-Squeeze Engines & OS Guide" : "22종 극한 쥐어짜기·AMD 추론엔진 · OS 가이드"}
      >
        <span className="ark-chrome-mid-only">{locale === "en" ? "Eng" : "엔진"}</span>
        <span className="ark-chrome-wide-only">{locale === "en" ? "Engines/OS" : "엔진·OS"}</span>
      </button>

      <button
        ref={basketBtnRef}
        type="button"
        onClick={() => {
          setBasketOpen((v) => {
            const next = !v;
            if (next) {
              setCatalogMenuOpen(false);
              setDisplayOpen(false);
              setCloseChromeSignal((n) => n + 1);
            }
            return next;
          });
        }}
        aria-expanded={basketOpen}
        aria-haspopup="dialog"
        aria-label={basketAriaLabel}
        title={`${t("basketTitle")} (${selRows.length}${locale === "en" ? " items" : "종"} · ${basketAriaUsed} / OS ≈ ${fmtTiB(selGb)} TiB / ${targetTb} TB)`}
        className={`ark-chrome-focus ark-chrome-dock-btn inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-1.5 py-1 text-2xs font-bold transition tabular-nums sm:px-2 ${
          basketOpen
            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
            : storageBudget.isOver
              ? "border-[var(--err)] bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
              : selRows.length > 0
                ? "border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
        }`}
      >
        <span aria-hidden="true" className="ark-chrome-wide-only">
          📦
        </span>
        <span className="ark-chrome-narrow-only">{basketNarrowText}</span>
        <span className="ark-chrome-mid-only">{basketMidText}</span>
        <span className="ark-chrome-wide-only">{basketWideText}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setPaletteOpen(true);
          setBasketOpen(false);
          setCatalogMenuOpen(false);
          setDisplayOpen(false);
          setCloseChromeSignal((n) => n + 1);
        }}
        aria-label={`${t("searchTrigger")} (Ctrl+K)`}
        title={`${t("searchTrigger")} (Ctrl+K)`}
        className="ark-chrome-focus ark-chrome-dock-btn ark-chrome-icon-btn inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] hover:border-[var(--accent)]"
      >
        <span aria-hidden="true" className="ark-chrome-narrow-only">
          🔍
        </span>
        <span aria-hidden="true" className="ark-chrome-mid-only">
          🔍
        </span>
        <span className="ark-chrome-wide-only items-center gap-1">
          <span>{t("searchTriggerShort")}</span>
          <kbd className="ark-chrome-kbd-only rounded border border-[var(--border)] px-1 text-3xs text-[var(--muted)]">
            Ctrl+K
          </kbd>
        </span>
      </button>
    </>
  );

  const invalidWbSlug = Boolean(
    view === "workbench" && wbSlug && !(Object.hasOwn(rowsBySlug, wbSlug) && rowsBySlug[wbSlug]?.inf?.runnable),
  );

  return (
    <div className="min-h-screen pb-10">
      <ArkTopChrome
        appId="ark"
        title={t("appTitle")}
        locale={locale}
        onLocaleChange={setLocale}
        theme={theme}
        onToggleTheme={() => setTheme((tMode) => (tMode === "dark" ? "light" : "dark"))}
        appHrefs={appHrefs}
        defaultWidth="focused"
        displayOpen={displayOpen}
        onToggleDisplay={() => {
          setDisplayOpen((v) => !v);
          setBasketOpen(false);
          setCatalogMenuOpen(false);
        }}
        onCloseDisplay={() => setDisplayOpen(false)}
        onShare={copyShareLink}
        shareFallbackUrl={shareFallbackUrl}
        onDismissShareFallback={() => setShareFallbackUrl(null)}
        sections={arkSections}
        sectionsAriaLabel={locale === "en" ? "Model Ark sections" : "방주 섹션"}
        mobileSectionMenuExtra={arkMobileSectionExtra}
        contextActions={arkContextActions}
        denseDock
        onBeforeOpenOverlay={closeArkOverlays}
        closeOverlaysSignal={closeChromeSignal}
      />

      {/* Basket Drawer rendered in an isolated portal outside sticky Row 2 so dock height stays 48px */}
      {basketOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-40" role="presentation">
            <div
              className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
              onClick={() => setBasketOpen(false)}
              aria-hidden="true"
            />
            <div
              ref={basketDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={t("basketHeading")}
              className="fixed inset-x-2 top-[calc(var(--content-top)+4px)] z-50 mx-auto max-w-[112rem] px-0 sm:inset-x-4"
            >
              <BasketDrawer
                open={basketOpen}
                selRows={selRows}
                selGb={selGb}
                targetTb={targetTb}
                targetInput={targetInput}
                storageBudget={storageBudget}
                savedPlans={savedPlans}
                evalMap={evalMap}
                rowsById={rowsById}
                catalogGeneratedAt={data.catalog.generatedAt}
                onTargetInputChange={handleTargetChange}
                onCommitTargetInput={commitTargetInput}
                onQuickTargetTb={persistTargetTb}
                onExportCsv={exportSelectedCsv}
                onClearSelected={clearSelected}
                onToggleSelect={toggleSelect}
                onOpenWorkbench={(r) => openWorkbench(r)}
                onSavePlan={saveStoragePlan}
                onLoadPlan={loadStoragePlan}
                onLoadPlanMode={loadStoragePlanMode}
                onDeletePlan={deleteStoragePlan}
                onAddCompareBatch={addCompareBatch}
                onCopyBasketShareLink={copyBasketShareLink}
                onImportSelectionJson={importSelectionJson}
                onRemoveBatch={removeBatch}
                onNotify={notify}
                onClose={() => setBasketOpen(false)}
              />
            </div>
          </div>,
          document.body,
        )}

      <main id="ark-main-content" tabIndex={-1} className="ark-shell px-4 py-4 outline-none">
        <Suspense fallback={<div className="p-10 text-center text-sm text-[var(--muted)]">{t("loadingData")}</div>}>
          {view === "summary" && (
            <SummaryView
              catalog={data.catalog}
              allRows={allRows}
              hw={hw}
              hwSource={hwSource}
              evalMap={evalMap}
              selected={selected}
              selGb={selGb}
              targetTb={targetTb}
              runnableCounts={runnableCounts}
              taxonomy={data.taxonomy}
              onChangeHw={updateHw}
              onOpenRecEditHw={openRecEditHw}
              onOpenEngineGuide={() => setEngineGuideOpen(true)}
              onNavigate={(v, opts) => navigateView(v, opts)}
              onOpenInCatalog={(row) => navigateView(row.sheetKey || "catalog", { query: row.model, focusId: row.id })}
              onToggleSelect={toggleSelect}
              onSelectBatch={selectBatch}
              onOpenWorkbench={(r, opts) => openWorkbench(r, opts)}
              onAddCompare={addCompare}
            />
          )}
          {view === "rec" && (
            <RecommenderView
              allRows={allRows}
              hw={hw}
              hwSource={hwSource}
              taxonomy={data.taxonomy}
              evalMap={evalMap}
              selected={selected}
              selGb={selGb}
              targetTb={targetTb}
              initialFitFilter={recFit}
              focusRowId={focusRowId}
              openPresetsToken={recEditHwToken}
              savedRigs={savedRigs}
              onSaveRig={saveRig}
              onLoadRig={loadRig}
              onDeleteRig={deleteRig}
              onFitFilterChange={setRecFit}
              onClearFocusRow={() => setFocusRowId(null)}
              onChangeHw={updateHw}
              onToggleSelect={toggleSelect}
              onSelectBatch={selectBatch}
              onOpenWorkbench={openWorkbench}
              onOpenEngineGuide={() => setEngineGuideOpen(true)}
              onAddCompare={addCompare}
              onNotify={(m) => notify(m)}
            />
          )}
          {view === "workbench" && invalidWbSlug && activeWbRow && (
            <div
              role="status"
              className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--warn)]/60 bg-[var(--b-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--b-warn-fg)]"
            >
              <span className="min-w-0 break-words">
                {locale === "en"
                  ? `Requested model "${wbSlug}" is not a runnable workbench entry — showing fallback model "${activeWbRow.model}".`
                  : `요청한 모델 "${wbSlug}"을(를) 실행 설정에서 찾을 수 없어 대표 모델 "${activeWbRow.model}"을(를) 표시합니다.`}
              </span>
              <button
                type="button"
                onClick={() => openWorkbench(activeWbRow)}
                className="shrink-0 rounded-lg border border-[var(--warn)] bg-[var(--surface)] px-2.5 py-1 text-2xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
              >
                {locale === "en" ? `Open ${activeWbRow.model}` : `${activeWbRow.model}로 확정`}
              </button>
            </div>
          )}
          {view === "workbench" && activeWbRow && (
            <WorkbenchView
              allRows={allRows}
              row={activeWbRow}
              hw={hw}
              hwSource={hwSource}
              taxonomy={data.taxonomy}
              subTab={wbSubTab}
              overrides={wbOverrides}
              selected={selected}
              previewHw={previewHw}
              previewLabel={previewLabel}
              onSetPreviewHw={(preview) => {
                setPreviewHw(preview?.hw ?? null);
                setPreviewLabel(preview?.label ?? null);
              }}
              onExitPreviewHw={() => {
                setPreviewHw(null);
                setPreviewLabel(null);
                notify(
                  locale === "en"
                    ? "Restored your saved PC spec."
                    : "저장된 원래 PC 조건으로 복귀했습니다.",
                );
              }}
              onApplyPreviewHw={() => {
                if (!previewHw) return;
                updateHw(previewHw);
                setPreviewHw(null);
                setPreviewLabel(null);
                notify(
                  locale === "en"
                    ? "Applied preview PC as your default PC."
                    : "미리보기 PC를 내 기본 PC로 적용했습니다.",
                );
              }}
              onSelectModel={(r) => openWorkbench(r, previewHw ? { previewHw, previewLabel: previewLabel || undefined } : undefined)}
              onChangeHw={(next) => {
                setPreviewHw(null);
                setPreviewLabel(null);
                updateHw(next);
              }}
              onChangeSubTab={setWbSubTab}
              onChangeOverrides={setWbOverrides}
              onToggleSelect={toggleSelect}
              onAddCompare={addCompare}
              onAddCompareWithOptions={addCompareWithOptions}
              onOpenInCatalog={(r) => navigateView(r.sheetKey || "catalog", { query: r.model, focusId: r.id })}
              onExploreArchFamily={(famId) => navigateView("catalog", { arches: [famId] })}
              onOpenEngineGuide={() => setEngineGuideOpen(true)}
              onGoHwSetup={() => navigateView("rec")}
              onCopyShareLink={copyShareLink}
              onNotify={(m) => notify(m)}
            />
          )}
          {view === "compare" && (
            <CompareView
              allRows={allRows}
              compareSlugs={compareSlugs}
              hw={hw}
              taxonomy={data.taxonomy}
              comparePrompt={comparePrompt}
              onChangeComparePrompt={setComparePrompt}
              compareOut={compareOut}
              onChangeCompareOut={setCompareOut}
              onChangeHw={updateHw}
              onChangeCompareSlugs={setCompareSlugs}
              onOpenWorkbench={openWorkbench}
              onCopyShareLink={copyShareLink}
              onNotify={(m) => notify(m)}
            />
          )}
          {view === "orgs" && (
            <OrgsView
              allRows={allRows}
              hw={hw}
              taxonomy={data.taxonomy}
              evalMap={evalMap}
              selected={selected}
              selGb={selGb}
              targetTb={targetTb}
              initialOrgId={selectedOrgId}
              onSelectOrgId={setSelectedOrgId}
              onToggleSelect={toggleSelect}
              onSelectBatch={selectBatch}
              onOpenWorkbench={(r) => openWorkbench(r)}
              onAddCompare={addCompare}
              onOpenInCatalogOrg={(_orgId, rawQ) => navigateView("catalog", { query: rawQ || "" })}
            />
          )}
          {view === "roadmap" && (
            <section className="ark-card mx-auto max-w-2xl space-y-4 rounded-2xl p-6 text-center">
              <div className="text-3xl">🗺️</div>
              <h2 className="text-lg font-extrabold text-[var(--text)]">
                {locale === "en"
                  ? "Architecture Evolution Roadmap Has Moved to the Atlas"
                  : "아키텍처 진화 로드맵이 도감(/atlas/)으로 이관되었습니다"}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--muted)]">
                {locale === "en"
                  ? "The 5 architecture evolution tracks now live alongside the 2D topology diagrams, 24-mechanism matrix, applied models list, and 102 papers in the Atlas. Inference engines & OS compatibility remain directly inside the Ark."
                  : "5개 아키텍처 진화 트랙은 2D 구조도·24기법 매트릭스·적용 모델 356종·회사별 아키텍처·논문 102편과 함께 아키텍처·논문 도감(/atlas/)에서 통합 제공됩니다. 추론 엔진·OS 쥐어짜기 가이드는 방주 안에서 바로 확인하실 수 있습니다."}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <a
                  href={buildAtlasSubpageUrl(import.meta.env.BASE_URL || "/", { tab: "roadmap" }, locale, {
                    explicitLang: true,
                  })}
                  className="inline-flex min-h-[38px] items-center rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--on-accent)] hover:opacity-95"
                >
                  {locale === "en" ? "Open Roadmap in Atlas ↗" : "도감에서 로드맵 열기 ↗"}
                </a>
                <button
                  type="button"
                  onClick={() => setEngineGuideOpen(true)}
                  className="min-h-[38px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-4 py-2 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
                >
                  {locale === "en" ? "Open 22 Engines & OS Guide" : "🔥 22종 추론엔진·OS 가이드 보기"}
                </button>
              </div>
            </section>
          )}
          {isCatalogView && (
            <CatalogSheetView
              key={activeCatalogScope}
              scope={activeCatalogScope}
              sheets={data.catalog.sheets}
              allRows={allRows}
              hw={hw}
              taxonomy={data.taxonomy}
              evalMap={evalMap}
              selected={selected}
              selGb={selGb}
              targetTb={targetTb}
              initialQuery={catalogQuery}
              initialModFilter={catalogMod}
              initialArchFilter={catalogArches.length === 1 ? catalogArches[0] : "all"}
              initialArchFilters={catalogArches}
              focusRowId={focusRowId}
              onFiltersChange={handleCatalogFiltersChange}
              onClearFocusRow={() => setFocusRowId(null)}
              onChangeScope={(nextScope) => navigateView(nextScope === "all" ? "catalog" : nextScope)}
              onToggleSelect={toggleSelect}
              onSelectBatch={selectBatch}
              onOpenWorkbench={(r) => openWorkbench(r)}
              onAddCompare={addCompare}
              onNotify={(m) => notify(m)}
            />
          )}
        </Suspense>
      </main>

      <CommandPalette
        open={paletteOpen}
        rows={allRows}
        selected={selected}
        evalMap={evalMap}
        recentRowIds={recentRowIds}
        onClose={() => setPaletteOpen(false)}
        onOpenWorkbench={(r) => openWorkbench(r)}
        onAddCompare={addCompare}
        onToggleSelect={toggleSelect}
        onOpenInCatalog={(row, q) =>
          navigateView(row.sheetKey || "catalog", { query: q || row.model, focusId: row.id })
        }
        onSearchAllInCatalog={(q) => navigateView("catalog", { query: q })}
        onNavigate={(v) => navigateView(v)}
        onQuickPreset={(pid) => {
          const p = Object.hasOwn(HW_PRESET_BY_ID, pid) ? HW_PRESET_BY_ID[pid] : undefined;
          if (p) {
            updateHw({ ...p.hw });
            notify(
              locale === "en"
                ? `Switched active PC to '${p.label}'.`
                : `기준 PC를 '${p.label}'로 전환했습니다.`,
            );
          }
        }}
        onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
      />

      {engineGuideOpen && data && (
        <EngineSqueezeGuide
          asModal
          taxonomy={data.taxonomy}
          hw={hw}
          activeRow={activeWbRow}
          onChangeOs={(os: OsId) => updateHw({ ...hw, os })}
          onSelectEngine={(engineId) => {
            if (activeWbRow) {
              openWorkbench(activeWbRow, { engineId, subTab: "scenarios" });
            }
          }}
          onClose={() => setEngineGuideOpen(false)}
        />
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-5 right-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xl"
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{toast.msg}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={toast.undo}
              className="pointer-events-auto shrink-0 rounded-md bg-[var(--accent)] px-2 py-0.5 text-2xs font-extrabold text-[var(--on-accent)] hover:opacity-90"
            >
              {locale === "en" ? "Undo" : "실행 취소"}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
