import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadArkData } from "@core/dataLoader";
import { countRunnableForHw, evaluateAllRunnable } from "@core/engine";
import { APP_VERSION, normalizeModFilter, tSheet } from "@core/i18n";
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
  fmtTbAsTiB,
  fmtTiB,
  getHwBudget,
} from "@core/presets";
import { buildFullShareUrl, buildHashRoute, MAX_URL_SELECTED, parseHashRoute } from "@core/urlState";
import type {
  CatalogRow,
  CatalogScope,
  CatalogV3,
  CompareOutputTokens,
  ComparePromptLen,
  HwSource,
  HwSpec,
  RecFitFilter,
  SavedHwRig,
  SavedStoragePlan,
  SheetKey,
  TaxonomyV3,
  TopView,
  WorkbenchOverrides,
  WorkbenchSubTab,
} from "@core/types";
import { BasketDrawer } from "@components/BasketDrawer";
import { CommandPalette } from "@components/CommandPalette";
import { DisplaySettings } from "@components/DisplaySettings";
import { safeGetTheme, safeSetTheme } from "./display/storage";
import { useLocale } from "./i18n";
import { SummaryView } from "@views/SummaryView";

const RecommenderView = lazy(() => import("@views/RecommenderView").then((m) => ({ default: m.RecommenderView })));
const WorkbenchView = lazy(() => import("@views/WorkbenchView").then((m) => ({ default: m.WorkbenchView })));
const CompareView = lazy(() => import("@views/CompareView").then((m) => ({ default: m.CompareView })));
const RoadmapView = lazy(() => import("@views/RoadmapView").then((m) => ({ default: m.RoadmapView })));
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
  wbAttn: "auto",
  wbPromptLen: 8192,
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
    if (Array.isArray(arr)) return arr.filter((r) => r?.id && r?.name && r?.hw?.plat).slice(0, 3);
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
    if (saved?.plat && PLAT_BY_ID[saved.plat as keyof typeof PLAT_BY_ID]) {
      return { hw: { ...DEFAULT_HW, ...saved }, source: "saved" };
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
  const [focusRowId, setFocusRowId] = useState<string | null>(null);
  const [recFit, setRecFit] = useState<RecFitFilter>("runnable");

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [catalogMenuOpen, setCatalogMenuOpen] = useState(false);
  const [basketOpen, setBasketOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [hashHydrated, setHashHydrated] = useState(false);
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const skipNextReplaceRef = useRef(false);
  const lastViewedRowIdRef = useRef<string | null>(null);

  const notify = useCallback((msg: string, undo?: () => void) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast({ msg, undo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, undo ? 6000 : 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    safeSetTheme(STORAGE_THEME, theme);
  }, [theme]);

  useEffect(() => {
    loadArkData(locale).then(setData).catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ctrl+K / Cmd+K global shortcut & Esc close for drawers
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "Escape") {
        setMobileMenuOpen(false);
        setBasketOpen(false);
        setCatalogMenuOpen(false);
        setDisplayOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const allRows = useMemo<CatalogRow[]>(() => {
    if (!data) return [];
    return data.catalog.sheets.flatMap((s) => s.rows.map((r) => ({ ...r, sheetKey: s.key, sheetLabel: s.label })));
  }, [data]);

  const rowsById = useMemo(() => Object.fromEntries(allRows.map((r) => [r.id, r])), [allRows]);
  const rowsBySlug = useMemo(() => Object.fromEntries(allRows.map((r) => [r.slug, r])), [allRows]);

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
      if (parsed.view !== "workbench") {
        setPreviewHw(null);
        setPreviewLabel(null);
      }
      if (parsed.view === "catalog") setLastCatalogScope("all");
      else if (SHEET_KEYS.has(parsed.view as SheetKey)) setLastCatalogScope(parsed.view as SheetKey);

      if (parsed.wbSlug && rowsBySlug[parsed.wbSlug]) setWbSlug(parsed.wbSlug);
      if (parsed.view === "workbench") {
        setWbSubTab(parsed.wbSubTab || "scenarios");
        setWbOverrides({ ...DEFAULT_WB_OV, ...(parsed.wbOverrides || {}) });
      }
      if (parsed.hwPatch) {
        setHw((prev) => ({ ...prev, ...parsed.hwPatch }));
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

  // Sync URL hash smoothly on continuous state edits (replaceState)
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
    });
    if (window.location.hash !== nextHash) {
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${window.location.search}${nextHash}`,
      );
    }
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
      if (extra?.returnRowId) {
        // Stamp current history entry so browser Back restores focus to that exact row
        window.history.replaceState(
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
      window.history.pushState(
        { focusRowId: extra?.returnRowId },
        "",
        `${window.location.pathname}${window.location.search}${nextHash}`,
      );
    },
    [hw, wbSlug, wbSubTab, wbOverrides, recFit, compareSlugs, comparePrompt, compareOut],
  );

  const updateHw = useCallback((next: HwSpec) => {
    setHw(next);
    setHwSource("saved");
    try {
      localStorage.setItem(STORAGE_HW, JSON.stringify(next));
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
      const validIds = plan.ids.filter((id) => Boolean(rowsById[id]));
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
      const cleanValid = validIds.filter((id) => Boolean(rowsById[id]));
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
      setMobileMenuOpen(false);
      setCatalogMenuOpen(false);
      setBasketOpen(false);
      setDisplayOpen(false);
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
      const nextPrompt = Math.min(opts?.promptLen || 8192, (r.inf.max_ctx_k || 128) * 1024);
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
      setMobileMenuOpen(false);
      setCatalogMenuOpen(false);
      setBasketOpen(false);
      setDisplayOpen(false);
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
    });
    const fullUrl = buildFullShareUrl(hash, locale);
    if (!navigator.clipboard?.writeText) {
      notify(
        locale === "en"
          ? "Clipboard API unavailable. Copy the URL directly from the address bar."
          : "클립보드 API를 지원하지 않아 주소창 URL을 직접 복사해 주세요.",
      );
      return;
    }
    navigator.clipboard.writeText(fullUrl).then(
      () =>
        notify(
          locale === "en"
            ? "Copied deep-link URL for current view & settings! (Use Basket for storage selection links)"
            : "현재 화면·조건 딥링크 URL을 복사했습니다! (보관함 공유는 📦 보관함에서 별도 지원)",
        ),
      () => notify(locale === "en" ? "Failed to copy URL." : "URL 복사에 실패했습니다."),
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
    const fullUrl = buildFullShareUrl(hash, locale);
    if (!navigator.clipboard?.writeText) {
      notify(locale === "en" ? "Clipboard API unavailable. Use Save JSON instead." : "클립보드 API를 지원하지 않아 JSON 저장을 이용해 주세요.");
      return;
    }
    navigator.clipboard.writeText(fullUrl).then(
      () =>
        notify(
          locale === "en"
            ? `Copied basket link for ${selected.size} items (Target ${targetTb} TB)!`
            : `보관함 ${selected.size}종 (목표 ${targetTb}TB) 공유 링크를 복사했습니다!`,
        ),
      () => notify(locale === "en" ? "Failed to copy basket link." : "보관함 링크 복사에 실패했습니다."),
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
    if (wbSlug && rowsBySlug[wbSlug]?.inf?.runnable) return rowsBySlug[wbSlug];
    return allRows.find((r) => r.model === "Mistral 5 Flash (NemoChonk-Flash)") || allRows.find((r) => r.inf?.runnable) || allRows[0];
  }, [wbSlug, rowsBySlug, allRows]);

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

  if (error) {
    return <div className="p-8 text-center text-sm text-[var(--err)]">{t("loadError", { msg: error })}</div>;
  }
  if (!data) {
    return <div className="p-12 text-center text-sm text-[var(--muted)]">{t("loadingData")}</div>;
  }

  const sheetShort: Record<SheetKey, string> = {
    s1: tSheet("s1", locale, "short"),
    s2: tSheet("s2", locale, "short"),
    s3: tSheet("s3", locale, "short"),
    s4: tSheet("s4", locale, "short"),
  };

  // Wave 2: 6 Global Navigation Menus (with Catalog scope dropdown + 100% hash compat)
  const navItems: { id: string; key: TopView; label: string; count: string; active: boolean }[] = [
    { id: "summary", key: "summary", label: t("navSummary"), count: `${allRows.length}`, active: view === "summary" },
    { id: "rec", key: "rec", label: t("navRec"), count: `${runnableCounts.ok}`, active: view === "rec" },
    { id: "workbench", key: "workbench", label: t("navWorkbench"), count: `${runnableCounts.total}`, active: view === "workbench" },
    { id: "compare", key: "compare", label: t("navCompare"), count: `${compareSlugs.length}/4`, active: view === "compare" },
    {
      id: "catalog",
      key: lastCatalogScope === "all" ? "catalog" : lastCatalogScope,
      label: isCatalogView && activeCatalogScope !== "all" ? `📚 ${sheetShort[activeCatalogScope]}` : t("navCatalog"),
      count: `${allRows.length}`,
      active: isCatalogView,
    },
    { id: "roadmap", key: "roadmap", label: t("navRoadmap"), count: "5", active: view === "roadmap" },
  ];

  const curPid = activePresetId(hw);
  const hwBudget = getHwBudget(hw, locale);
  const pcShortLabel = curPid
    ? HW_PRESET_BY_ID[curPid].label
    : hwBudget.isCpuOnly
      ? `CPU RAM ${fmtRam(hw.ram)}`
      : hwBudget.isUnified
        ? `${PLAT_BY_ID[hw.plat].short.split(" ")[0]} ${fmtRam(hw.ram)}`
        : `${PLAT_BY_ID[hw.plat].short.split(" ")[0]} ${hw.gpus > 1 ? `${hw.gpus}×` : ""}${hw.vram}G`;

  const remainingLabel = storageBudget.isOver
    ? `⛔ ${storageBudget.rawPct.toFixed(1)}% · ${Math.abs(storageBudget.remainingTb).toFixed(2)} TB ${t("basketExceeded")}`
    : storageBudget.isWarn
      ? `⚠️ ${storageBudget.rawPct.toFixed(1)}% · ${storageBudget.remainingTb.toFixed(2)} TB ${t("basketRemaining")}`
      : `${storageBudget.rawPct.toFixed(1)}% · ${storageBudget.remainingTb.toFixed(2)} TB ${t("basketRemaining")}`;

  const pcCompactLabel = pcShortLabel.replace(/^RTX\s+(?=\d)/i, "");

  return (
    <div className="min-h-screen pb-10">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="ark-shell flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2 sm:px-4">
          <h1 className="order-1 basis-full text-sm font-extrabold sm:basis-auto sm:text-base">
            🗄️ {t("appTitle")} <span className="badge b-nat ml-1">{APP_VERSION}</span>
          </h1>
          <div className="order-2">
            <DisplaySettings
              open={displayOpen}
              onToggle={() => {
                setDisplayOpen((v) => !v);
                setBasketOpen(false);
                setCatalogMenuOpen(false);
                setMobileMenuOpen(false);
              }}
              onClose={() => setDisplayOpen(false)}
            />
          </div>
          <div className="order-3 ml-auto flex items-center gap-1.5">
            <div
              role="group"
              aria-label={t("langToggleAria")}
              className="inline-flex overflow-hidden rounded-lg border border-[var(--border)] text-xs font-bold"
            >
              <button
                type="button"
                onClick={() => setLocale("ko")}
                aria-pressed={locale === "ko"}
                className={`px-2 py-1 transition ${
                  locale === "ko" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "hover:bg-[var(--surface2)]"
                }`}
              >
                KO
              </button>
              <button
                type="button"
                onClick={() => setLocale("en")}
                aria-pressed={locale === "en"}
                className={`border-l border-[var(--border)] px-2 py-1 transition ${
                  locale === "en" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "hover:bg-[var(--surface2)]"
                }`}
              >
                EN
              </button>
            </div>
            <button
              type="button"
              onClick={copyShareLink}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              {t("shareBtn")}
            </button>
            <button
              type="button"
              onClick={() => setTheme((tMode) => (tMode === "dark" ? "light" : "dark"))}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              {theme === "dark" ? t("themeLight") : t("themeDark")}
            </button>
          </div>
          <p className="order-4 basis-full flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-2xs text-[var(--muted)] sm:text-xs tabular-nums">
            <span className="whitespace-nowrap">{t("headerItemsCount", { n: data.catalog.stats.totalItems })}</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap sm:hidden">{fmtTB(data.catalog.stats.totalOrigGb)} TB</span>
            <span className="hidden whitespace-nowrap sm:inline">
              {fmtGB(data.catalog.stats.totalOrigGb)} GB ({fmtTB(data.catalog.stats.totalOrigGb)} TB · OS ≈ {fmtTiB(data.catalog.stats.totalOrigGb)} TiB)
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              {t("headerClickOnly")}
              <span className="hidden sm:inline"> · {t("headerStaticSpa")}</span>
            </span>
          </p>
        </div>
      </header>

      {/* Top Sticky Control Dock: Container-Responsive (@container dock >= 58em full 2-row, < 58em compact 1-row) */}
      <div className="ark-dock sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xs">
        <div className="ark-shell px-3 py-1.5 sm:px-4">
          {/* Compact Single-Row Bar (<58em container width; prevents 768px@125% dock bloat) */}
          <div className="ark-dock-compact">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setBasketOpen((v) => !v);
                    setMobileMenuOpen(false);
                    setDisplayOpen(false);
                  }}
                  className="flex min-w-0 shrink items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1.5 text-xs font-bold tabular-nums"
                  aria-expanded={basketOpen}
                  title={`선택 보관함 열기/닫기 (${selRows.length}종 · ${fmtTB(selGb)}/${targetTb}TB)`}
                >
                  <span className="truncate">
                    {storageBudget.isOver ? "⛔" : storageBudget.isWarn ? "⚠️" : "✅"}{" "}
                    {t("headerItemsCount", { n: selRows.length })} ·{" "}
                    {selGb > 0 && selGb < 1 ? fmtCompactSize(selGb) : `${Number(fmtTB(selGb)).toFixed(1)}T`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateView("rec")}
                  className="min-w-0 shrink truncate rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1.5 text-2xs font-semibold text-[var(--muted)]"
                  title={`${t("myPcPrefix")}: ${hwBudget.effectiveGpuLabel}`}
                >
                  🖥️ {pcCompactLabel}
                </button>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setPaletteOpen(true);
                    setDisplayOpen(false);
                  }}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-bold"
                  aria-label={t("searchTriggerShort")}
                >
                  🔍
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen((v) => !v);
                    setBasketOpen(false);
                    setDisplayOpen(false);
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                    mobileMenuOpen
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)]"
                  }`}
                  aria-expanded={mobileMenuOpen}
                  aria-label={t("menuBtn")}
                >
                  {mobileMenuOpen ? `✕ ${t("close")}` : t("menuBtn")}
                </button>
              </div>
            </div>

            {/* Compact Collapsible Drawer */}
            {mobileMenuOpen && (
              <div className="mt-2 space-y-2 border-t border-[var(--border)] pt-2">
                <nav className="grid grid-cols-2 gap-1.5">
                  {navItems.map((nav) => (
                    <button
                      key={nav.id}
                      type="button"
                      onClick={() => navigateView(nav.key)}
                      aria-current={nav.active ? "page" : undefined}
                      className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-xs font-bold ${
                        nav.active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)]"
                      }`}
                    >
                      <span className="truncate">{nav.label}</span>
                      <span className="rounded-full bg-black/15 px-1.5 text-3xs">{nav.count}</span>
                    </button>
                  ))}
                </nav>
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border)] pt-2 text-2xs">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => navigateView("catalog")}
                      className={`rounded-md border px-2 py-1 font-semibold ${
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
                        className={`rounded-md border px-2 py-1 font-semibold ${
                          view === s.key
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border-[var(--border)] bg-[var(--surface2)]"
                        }`}
                      >
                        {s.icon} {sheetShort[s.key]} ({s.rows.length})
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setDisplayOpen(true);
                    }}
                    className="rounded-md border border-[var(--accent)]/60 bg-[var(--accent-soft)] px-2.5 py-1 font-bold text-[var(--accent)]"
                  >
                    Aa {t("displayBtn")}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Desktop Compact 2-Row Dock (>=58em container width) */}
          <div className="ark-dock-full space-y-1.5">
            {/* Row 1: Left-First Storage Calculator + Always-Visible PC Chip & Quick Search */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)]/70 px-2.5 py-1 text-xs">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setBasketOpen((v) => !v);
                    setCatalogMenuOpen(false);
                    setDisplayOpen(false);
                  }}
                  className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 font-extrabold transition hover:bg-[var(--surface)] tabular-nums ${
                    basketOpen ? "bg-[var(--surface)] ring-1 ring-[var(--accent)]" : ""
                  }`}
                  aria-expanded={basketOpen}
                  title={`Decimal HDD spec: ${fmtGB(selGb)} GB (${fmtTB(selGb)} TB · OS ≈ ${fmtTiB(selGb)} TiB)`}
                >
                  <span>
                    ✅ {t("headerItemsCount", { n: selRows.length })} ·{" "}
                    {selGb > 0 && selGb < 1 ? fmtCompactSize(selGb) : `${fmtTB(selGb)} TB`}
                  </span>
                  <span className="hidden font-normal text-[var(--muted)] xl:inline">(OS ≈ {fmtTiB(selGb)} TiB)</span>
                  <span className="text-3xs text-[var(--muted)]">{basketOpen ? "▴" : "▾"}</span>
                </button>

                <label
                  className="flex items-center gap-1 text-[var(--muted)] tabular-nums"
                  title={
                    locale === "en"
                      ? "Target HDD capacity in decimal TB (1–500). A 24 TB drive shows ~21.83 TiB in Windows/OS, and model folders scale identically."
                      : "HDD 제품 스펙(10진법 TB, 1~500). 24TB 하드는 Windows에서 약 21.83 TiB로 표시되지만 모델 폴더도 동일 비율로 작게 표시됩니다."
                  }
                >
                  <span>{locale === "en" ? "Target" : "목표"}</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={targetInput}
                    onChange={(e) => handleTargetChange(e.target.value)}
                    onBlur={commitTargetInput}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitTargetInput();
                    }}
                    className="w-[4.8em] min-w-[4.5em] rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 text-center font-mono text-[var(--text)]"
                    aria-label={t("basketTargetTb")}
                  />
                  <span>TB</span>
                  <span className="hidden text-2xs opacity-85 xl:inline">(≈ {fmtTbAsTiB(targetTb)} TiB)</span>
                </label>

                <div className="flex items-center gap-1.5">
                  <div className="h-2 w-20 overflow-hidden rounded-full bg-[var(--surface)] lg:w-24">
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${storageBudget.barPct.toFixed(1)}%`,
                        background: storageBudget.isOver
                          ? "var(--err)"
                          : storageBudget.isWarn
                            ? "var(--warn)"
                            : "var(--accent)",
                      }}
                    />
                  </div>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      storageBudget.isOver
                        ? "text-[var(--err)]"
                        : storageBudget.isWarn
                          ? "text-[var(--warn)]"
                          : "text-[var(--muted)]"
                    }`}
                  >
                    {remainingLabel}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => navigateView("rec")}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)] tabular-nums"
                  title={`${t("myPcPrefix")}: ${hwBudget.effectiveGpuLabel} · ${t("runnable")} ${runnableCounts.ok}/${runnableCounts.total}`}
                >
                  🖥️ {pcShortLabel}{" "}
                  <span className="text-[var(--accent)]">· {t("headerItemsCount", { n: runnableCounts.ok })}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaletteOpen(true);
                    setDisplayOpen(false);
                  }}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)]"
                  title={`${t("searchTrigger")} (Ctrl+K)`}
                >
                  {t("searchTriggerShort")}{" "}
                  <kbd className="ml-0.5 hidden rounded border border-[var(--border)] px-1 text-3xs lg:inline">Ctrl+K</kbd>
                </button>
              </div>
            </div>

            {/* Row 2: 6 Global Navigation Menus + Direct Catalog Sheet Quick Picker */}
            <nav className="relative flex flex-wrap items-center justify-between gap-2" aria-label={locale === "en" ? "Main navigation" : "주 탐색 메뉴"}>
              <div className="flex flex-wrap items-center gap-1">
                {navItems.map((nav) => {
                  const isCatTab = nav.id === "catalog";
                  if (!isCatTab) {
                    return (
                      <button
                        key={nav.id}
                        type="button"
                        onClick={() => navigateView(nav.key)}
                        aria-current={nav.active ? "page" : undefined}
                        className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition tabular-nums ${
                          nav.active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                        }`}
                      >
                        <span>{nav.label}</span>
                        <span className="rounded-full bg-black/15 px-1.5 text-3xs">{nav.count}</span>
                      </button>
                    );
                  }
                  return (
                    <div key="catalog-split" className="relative inline-flex items-center">
                      <button
                        type="button"
                        onClick={() => navigateView(nav.key)}
                        aria-current={nav.active ? "page" : undefined}
                        className={`flex items-center gap-1 rounded-l-lg border border-r-0 px-2.5 py-1 text-xs font-bold transition tabular-nums ${
                          nav.active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                        }`}
                      >
                        <span>{nav.label}</span>
                        <span className="rounded-full bg-black/15 px-1.5 text-3xs">{nav.count}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCatalogMenuOpen((v) => !v);
                          setBasketOpen(false);
                          setDisplayOpen(false);
                        }}
                        aria-expanded={catalogMenuOpen}
                        aria-label={locale === "en" ? "Open catalog sheet picker" : "카탈로그 시트 바로가기 열기"}
                        className={`rounded-r-lg border px-1.5 py-1 text-xs font-bold transition ${
                          nav.active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)] opacity-90"
                            : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                        }`}
                      >
                        ▾
                      </button>

                      {catalogMenuOpen && (
                        <div className="absolute left-0 top-full z-40 mt-1 w-60 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-xl">
                          <button
                            type="button"
                            onClick={() => navigateView("catalog")}
                            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-bold ${
                              view === "catalog"
                                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                                : "hover:bg-[var(--surface2)]"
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
                              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold ${
                                view === s.key
                                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                                  : "hover:bg-[var(--surface2)]"
                              }`}
                            >
                              <span>
                                {s.icon} {sheetShort[s.key]}
                              </span>
                              <span className="font-mono text-2xs">{s.rows.length}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden items-center gap-1.5 text-2xs text-[var(--muted)] lg:flex">
                <button
                  type="button"
                  onClick={exportSelectedCsv}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                >
                  📄 CSV
                </button>
                {!basketOpen && (
                  <button
                    type="button"
                    disabled={selRows.length === 0}
                    onClick={clearSelected}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 font-semibold text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-40"
                  >
                    {t("basketClearBtn")}
                  </button>
                )}
              </div>
            </nav>
          </div>

          {/* Extracted Basket & Storage Plan Drawer */}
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
      </div>

      <main className="ark-shell px-4 py-4">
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
              onAddCompare={addCompare}
              onNotify={(m) => notify(m)}
            />
          )}
          {view === "workbench" && activeWbRow && (
            <WorkbenchView
              allRows={allRows}
              row={activeWbRow}
              hw={hw}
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
          {view === "roadmap" && (
            <RoadmapView
              allRows={allRows}
              taxonomy={data.taxonomy}
              hw={hw}
              activeWbRow={activeWbRow}
              onOpenWorkbench={(r) => openWorkbench(r)}
              onExploreArchFamily={(famId) => navigateView("catalog", { arches: [famId] })}
              onExploreArchFamilies={(famIds) => navigateView("catalog", { arches: famIds })}
              onJumpWorkbenchEngine={(r, engineId) => openWorkbench(r, { engineId, subTab: "scenarios" })}
            />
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
          const p = HW_PRESET_BY_ID[pid];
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

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-4 z-50 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xl"
        >
          <span>{toast.msg}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={toast.undo}
              className="rounded-md bg-[var(--accent)] px-2 py-0.5 text-2xs font-extrabold text-[var(--on-accent)] hover:opacity-90"
            >
              {locale === "en" ? "Undo" : "실행 취소"}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
