import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadArkData } from "@core/dataLoader";
import { countRunnableForHw, evaluateAllRunnable } from "@core/engine";
import {
  HW_PRESET_BY_ID,
  PLAT_BY_ID,
  activePresetId,
  buildSelectedCsv,
  calcStorageBudget,
  DEFAULT_HW,
  fmtGB,
  fmtRam,
  fmtTB,
  fmtTbAsTiB,
  fmtTiB,
  getHwBudget,
} from "@core/presets";
import { buildHashRoute, MAX_URL_SELECTED, parseHashRoute } from "@core/urlState";
import type {
  CatalogRow,
  CatalogScope,
  CatalogV3,
  HwSource,
  HwSpec,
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
import { SummaryView } from "@views/SummaryView";
import { RecommenderView } from "@views/RecommenderView";
import { WorkbenchView } from "@views/WorkbenchView";
import { CompareView } from "@views/CompareView";
import { RoadmapView } from "@views/RoadmapView";
import { CatalogSheetView } from "@views/CatalogSheetView";

const STORAGE_SEL = "open_weight_ark_sel_v1";
const STORAGE_HW = "open_weight_ark_hw_v1";
const STORAGE_THEME = "open_weight_ark_theme_v1";
const STORAGE_TARGET_TB = "open_weight_ark_target_tb_v1";
const STORAGE_PLANS = "open_weight_ark_plans_v1";

const DEFAULT_WB_OV: WorkbenchOverrides = {
  wbScenario: "my_rig",
  wbEngine: null,
  wbQuantId: null,
  wbKv: null,
  wbSpec: null,
  wbAttn: "auto",
  wbPromptLen: 8192,
};

const SHEET_KEYS = new Set<SheetKey>(["s1", "s2", "s3", "s4"]);

function loadSavedHw(): { hw: HwSpec; source: HwSource } {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_HW) || "null");
    if (saved?.plat) return { hw: { ...DEFAULT_HW, ...saved }, source: "saved" };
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
  const [compareSlugs, setCompareSlugs] = useState<string[]>([]);

  // Catalog & Recommender cross-view filter handoffs + return focus row
  const [catalogQuery, setCatalogQuery] = useState<string>("");
  const [catalogMod, setCatalogMod] = useState<string>("전체");
  const [catalogArch, setCatalogArch] = useState<string>("전체");
  const [focusRowId, setFocusRowId] = useState<string | null>(null);
  const [recInitialFit, setRecInitialFit] = useState<"runnable" | "full" | "hybrid" | "all">("runnable");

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
    loadArkData().then(setData).catch((e) => setError(String(e)));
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

  const applyHashRoute = useCallback(
    (hashStr: string, histState?: { focusRowId?: string } | null) => {
      const parsed = parseHashRoute(hashStr, rowsById);
      setView(parsed.view);
      if (parsed.view === "catalog") setLastCatalogScope("all");
      else if (SHEET_KEYS.has(parsed.view as SheetKey)) setLastCatalogScope(parsed.view as SheetKey);

      if (parsed.wbSlug && rowsBySlug[parsed.wbSlug]) setWbSlug(parsed.wbSlug);
      if (parsed.wbSubTab) setWbSubTab(parsed.wbSubTab);
      if (parsed.wbOverrides) setWbOverrides((prev) => ({ ...prev, ...parsed.wbOverrides }));
      if (parsed.hwPatch) {
        setHw((prev) => ({ ...prev, ...parsed.hwPatch }));
        setHwSource("shared");
      }
      if (parsed.compareSlugs?.length) setCompareSlugs(parsed.compareSlugs);
      if (parsed.selectedIds?.length) setSelected(new Set(parsed.selectedIds));
      if (parsed.view === "catalog" || SHEET_KEYS.has(parsed.view as SheetKey)) {
        setCatalogQuery(parsed.catalogQuery || "");
        setCatalogMod(parsed.catalogMod || "전체");
        setCatalogArch(parsed.catalogArch || "전체");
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
      hw,
      wbSlug: wbSlug || undefined,
      wbSubTab,
      wbOverrides,
      compareSlugs: view === "compare" ? compareSlugs : undefined,
      catalogQuery: isCatalogView && catalogQuery ? catalogQuery : undefined,
      catalogMod: isCatalogView && catalogMod !== "전체" ? catalogMod : undefined,
      catalogArch: isCatalogView && catalogArch !== "전체" ? catalogArch : undefined,
    });
    if (window.location.hash !== nextHash) {
      window.history.replaceState(window.history.state, "", nextHash);
    }
  }, [allRows.length, hashHydrated, view, hw, wbSlug, wbSubTab, wbOverrides, compareSlugs, isCatalogView, catalogQuery, catalogMod, catalogArch]);

  const pushHistoryRoute = useCallback(
    (nextView: TopView, extra?: { wbSlug?: string; q?: string; mod?: string; arch?: string; returnRowId?: string }) => {
      if (extra?.returnRowId) {
        // Stamp current history entry so browser Back restores focus to that exact row
        window.history.replaceState({ ...(window.history.state || {}), focusRowId: extra.returnRowId }, "", window.location.hash);
        lastViewedRowIdRef.current = extra.returnRowId;
      }
      const nextIsCat = nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey);
      const nextHash = buildHashRoute({
        view: nextView,
        hw,
        wbSlug: extra?.wbSlug ?? (wbSlug || undefined),
        wbSubTab,
        wbOverrides,
        compareSlugs: nextView === "compare" ? compareSlugs : undefined,
        catalogQuery: nextIsCat ? extra?.q : undefined,
        catalogMod: nextIsCat && extra?.mod && extra.mod !== "전체" ? extra.mod : undefined,
        catalogArch: nextIsCat && extra?.arch && extra.arch !== "전체" ? extra.arch : undefined,
      });
      skipNextReplaceRef.current = true;
      window.history.pushState({ focusRowId: extra?.returnRowId }, "", nextHash);
    },
    [hw, wbSlug, wbSubTab, wbOverrides, compareSlugs],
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
      const added = uniqueIds.filter((id) => !selected.has(id)).length;
      const dup = uniqueIds.length - added;
      if (added > 0) {
        const next = new Set(selected);
        uniqueIds.forEach((id) => next.add(id));
        setSelected(next);
        try {
          localStorage.setItem(STORAGE_SEL, JSON.stringify([...next]));
        } catch {
          /* ignore */
        }
      }
      if (added === 0) {
        notify("이미 모두 보관함에 담겨 있습니다.");
      } else if (dup > 0) {
        notify(`${added}종을 보관함에 추가했습니다 (중복 ${dup}종 제외).`);
      } else {
        notify(`${added}종을 보관함에 담았습니다.`);
      }
    },
    [selected, notify],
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
    notify(`보관함 ${snapshot.length}종을 비웠습니다.`, () => {
      const restored = new Set(snapshot);
      setSelected(restored);
      try {
        localStorage.setItem(STORAGE_SEL, JSON.stringify(snapshot));
      } catch {
        /* ignore */
      }
      setToast(null);
    });
  }, [selected, notify]);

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
      notify(`보관안 '${name}' (${ids.length}종 · ${targetTb}TB)을 로컬에 저장했습니다.`);
    },
    [selected, targetTb, notify],
  );

  const loadStoragePlan = useCallback(
    (plan: SavedStoragePlan) => {
      const validIds = plan.ids.filter((id) => Boolean(rowsById[id]));
      setSelected(new Set(validIds));
      persistTargetTb(plan.targetTb);
      try {
        localStorage.setItem(STORAGE_SEL, JSON.stringify(validIds));
      } catch {
        /* ignore */
      }
      notify(`보관안 '${plan.name}' (${validIds.length}종 · ${plan.targetTb}TB)을 불러왔습니다.`);
    },
    [rowsById, persistTargetTb, notify],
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
      opts?: { query?: string; mod?: string; arch?: string; fit?: "runnable" | "full" | "hybrid" | "all"; focusId?: string },
    ) => {
      if (nextView === "catalog") setLastCatalogScope("all");
      else if (SHEET_KEYS.has(nextView as SheetKey)) setLastCatalogScope(nextView as SheetKey);

      if (opts?.query !== undefined) setCatalogQuery(opts.query);
      else if (nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey)) setCatalogQuery("");

      if (opts?.mod !== undefined) setCatalogMod(opts.mod);
      else if (nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey)) setCatalogMod("전체");

      if (opts?.arch !== undefined) setCatalogArch(opts.arch);
      else if (nextView === "catalog" || SHEET_KEYS.has(nextView as SheetKey)) setCatalogArch("전체");

      if (opts?.fit) setRecInitialFit(opts.fit);
      if (opts?.focusId) setFocusRowId(opts.focusId);

      pushHistoryRoute(nextView, { q: opts?.query, mod: opts?.mod, arch: opts?.arch, returnRowId: opts?.focusId });
      setView(nextView);
      setMobileMenuOpen(false);
      setCatalogMenuOpen(false);
      setBasketOpen(false);
      setDisplayOpen(false);
    },
    [pushHistoryRoute],
  );

  const openWorkbench = useCallback(
    (r: CatalogRow) => {
      setWbSlug(r.slug);
      setWbOverrides({
        ...DEFAULT_WB_OV,
        wbPromptLen: Math.min(8192, (r.inf.max_ctx_k || 128) * 1024),
      });
      pushHistoryRoute("workbench", { wbSlug: r.slug, returnRowId: r.id });
      setView("workbench");
      setMobileMenuOpen(false);
      setCatalogMenuOpen(false);
      setBasketOpen(false);
      setDisplayOpen(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [pushHistoryRoute],
  );

  const addCompare = useCallback(
    (r: CatalogRow) => {
      setCompareSlugs((prev) => {
        if (prev.includes(r.slug)) {
          notify(`'${r.model}'은 이미 VS 비교에 있습니다.`);
          return prev;
        }
        if (prev.length >= 4) {
          notify("VS 비교는 최대 4종까지 가능합니다.");
          return prev;
        }
        notify(`'${r.model}'을 VS 비교에 추가했습니다 (${prev.length + 1}/4).`);
        return [...prev, r.slug];
      });
    },
    [notify],
  );

  const copyShareLink = useCallback(() => {
    const hash = buildHashRoute({
      view,
      hw,
      wbSlug: wbSlug || undefined,
      wbSubTab,
      wbOverrides,
      compareSlugs: view === "compare" ? compareSlugs : undefined,
      selectedIds: selected.size > 0 ? [...selected] : undefined,
      catalogQuery: isCatalogView && catalogQuery ? catalogQuery : undefined,
      catalogMod: isCatalogView && catalogMod !== "전체" ? catalogMod : undefined,
      catalogArch: isCatalogView && catalogArch !== "전체" ? catalogArch : undefined,
    });
    const fullUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    const truncNote =
      selected.size > MAX_URL_SELECTED
        ? ` (URL 길이 제한으로 선택 항목은 최대 ${MAX_URL_SELECTED}종까지만 포함됩니다)`
        : "";
    navigator.clipboard?.writeText(fullUrl).then(
      () => notify(`현재 상태 딥링크 URL을 복사했습니다!${truncNote}`),
      () => notify("URL 복사에 실패했습니다."),
    );
  }, [view, hw, wbSlug, wbSubTab, wbOverrides, compareSlugs, selected, isCatalogView, catalogQuery, catalogMod, catalogArch, notify]);

  // Single-pass shared evaluation Map reused by Summary, Recommender, and Catalog
  const evalMap = useMemo(
    () => (data ? evaluateAllRunnable(allRows, hw, data.taxonomy) : new Map()),
    [data, allRows, hw],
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
      notify("먼저 CSV로 내보낼 모델을 체크해 주세요.");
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
    notify(`선택 ${selRows.length}종을 CSV로 내보냈습니다.`);
  }, [selRows, notify]);

  if (error) {
    return <div className="p-8 text-center text-sm text-[var(--err)]">데이터 로드 오류: {error}</div>;
  }
  if (!data) {
    return <div className="p-12 text-center text-sm text-[var(--muted)]">⏳ 434종 아카이브 &amp; 워크벤치 데이터 로딩 중...</div>;
  }

  const sheetShort: Record<SheetKey, string> = {
    s1: "1. 일반·MoE",
    s2: "2. 무검열·보안",
    s3: "3. LoRA",
    s4: "4. 데이터셋",
  };

  // Wave 2: 6 Global Navigation Menus (with Catalog scope dropdown + 100% hash compat)
  const navItems: { key: TopView; label: string; count: string; active: boolean }[] = [
    { key: "summary", label: "📊 요약", count: `${allRows.length}`, active: view === "summary" },
    { key: "rec", label: "🛠️ 내 PC 추천", count: `${runnableCounts.ok}`, active: view === "rec" },
    { key: "workbench", label: "🔬 모델 분석", count: `${runnableCounts.total}`, active: view === "workbench" },
    { key: "compare", label: "⚖️ VS", count: `${compareSlugs.length}/4`, active: view === "compare" },
    {
      key: lastCatalogScope === "all" ? "catalog" : lastCatalogScope,
      label: isCatalogView && activeCatalogScope !== "all" ? `📚 ${sheetShort[activeCatalogScope]}` : "📚 카탈로그",
      count: `${allRows.length}`,
      active: isCatalogView,
    },
    { key: "roadmap", label: "🗺️ 로드맵", count: "5", active: view === "roadmap" },
  ];

  const curPid = activePresetId(hw);
  const hwBudget = getHwBudget(hw);
  const pcShortLabel = curPid
    ? HW_PRESET_BY_ID[curPid].label
    : hwBudget.isCpuOnly
      ? `CPU RAM ${fmtRam(hw.ram)}`
      : hwBudget.isUnified
        ? `${PLAT_BY_ID[hw.plat].short.split(" ")[0]} ${fmtRam(hw.ram)}`
        : `${PLAT_BY_ID[hw.plat].short.split(" ")[0]} ${hw.gpus > 1 ? `${hw.gpus}×` : ""}${hw.vram}G`;

  const remainingLabel = storageBudget.isOver
    ? `⛔ ${storageBudget.rawPct.toFixed(1)}% · ${Math.abs(storageBudget.remainingTb).toFixed(2)} TB 초과`
    : storageBudget.isWarn
      ? `⚠️ ${storageBudget.rawPct.toFixed(1)}% · ${storageBudget.remainingTb.toFixed(2)} TB 남음`
      : `${storageBudget.rawPct.toFixed(1)}% · ${storageBudget.remainingTb.toFixed(2)} TB 남음`;

  const pcCompactLabel = pcShortLabel.replace(/^RTX\s+/i, "");

  return (
    <div className="min-h-screen pb-10">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="ark-shell flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2 sm:px-4">
          <h1 className="order-1 basis-full text-sm font-extrabold sm:basis-auto sm:text-base">
            🗄️ 2026-12 오픈웨이트 AI 모델 방주 · 워크벤치 <span className="badge b-nat ml-1">v3.4</span>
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
            <button
              type="button"
              onClick={copyShareLink}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              🔗 공유
            </button>
            <button
              type="button"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              {theme === "dark" ? "☀️ 라이트" : "🌙 다크"}
            </button>
          </div>
          <p className="order-4 basis-full flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-2xs text-[var(--muted)] sm:text-xs tabular-nums">
            <span className="whitespace-nowrap">{data.catalog.stats.totalItems}종</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap sm:hidden">{fmtTB(data.catalog.stats.totalOrigGb)} TB</span>
            <span className="hidden whitespace-nowrap sm:inline">
              {fmtGB(data.catalog.stats.totalOrigGb)} GB ({fmtTB(data.catalog.stats.totalOrigGb)} TB · OS ≈ {fmtTiB(data.catalog.stats.totalOrigGb)} TiB)
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">100% 클릭식<span className="hidden sm:inline"> · 정적 SPA</span></span>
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
                    {storageBudget.isOver ? "⛔" : storageBudget.isWarn ? "⚠️" : "✅"} {selRows.length}종 · {Number(fmtTB(selGb)).toFixed(1)}T
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateView("rec")}
                  className="min-w-0 shrink truncate rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1.5 text-2xs font-semibold text-[var(--muted)]"
                  title={`PC 설정: ${hwBudget.effectiveGpuLabel}`}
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
                  aria-label="빠른 검색"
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
                  aria-label="메뉴 열기"
                >
                  {mobileMenuOpen ? "✕ 닫기" : "☰ 메뉴"}
                </button>
              </div>
            </div>

            {/* Compact Collapsible Drawer */}
            {mobileMenuOpen && (
              <div className="mt-2 space-y-2 border-t border-[var(--border)] pt-2">
                <nav className="grid grid-cols-2 gap-1.5">
                  {navItems.map((t) => (
                    <button
                      key={t.label}
                      type="button"
                      onClick={() => navigateView(t.key)}
                      aria-current={t.active ? "page" : undefined}
                      className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-xs font-bold ${
                        t.active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)]"
                      }`}
                    >
                      <span className="truncate">{t.label}</span>
                      <span className="rounded-full bg-black/15 px-1.5 text-3xs">{t.count}</span>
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
                      전체 ({allRows.length})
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
                    Aa 화면 최적화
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
                  title={`10진법 HDD 스펙 기준: ${fmtGB(selGb)} GB (${fmtTB(selGb)} TB · OS ≈ ${fmtTiB(selGb)} TiB). 클릭해 보관함 플래너 열기.`}
                >
                  <span>
                    ✅ {selRows.length}종 · {fmtTB(selGb)} TB
                  </span>
                  <span className="hidden font-normal text-[var(--muted)] xl:inline">(OS ≈ {fmtTiB(selGb)} TiB)</span>
                  <span className="text-3xs text-[var(--muted)]">{basketOpen ? "▴" : "▾"}</span>
                </button>

                <label
                  className="flex items-center gap-1 text-[var(--muted)] tabular-nums"
                  title="HDD 제품 스펙(10진법 TB, 1~500). 24TB 하드는 Windows에서 약 21.83 TiB로 표시되지만 모델 폴더도 동일 비율로 작게 표시됩니다."
                >
                  <span>목표</span>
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
                    aria-label="목표 HDD 용량 TB (10진법)"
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
                  title={`기준 PC: ${hwBudget.effectiveGpuLabel} · 구동 가능 ${runnableCounts.ok}/${runnableCounts.total}종 (클릭해 수정·비교)`}
                >
                  🖥️ {pcShortLabel} <span className="text-[var(--accent)]">· {runnableCounts.ok}종</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaletteOpen(true);
                    setDisplayOpen(false);
                  }}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)]"
                  title="통합 빠른 검색 (Ctrl+K)"
                >
                  🔍 검색 <kbd className="ml-0.5 hidden rounded border border-[var(--border)] px-1 text-3xs lg:inline">Ctrl+K</kbd>
                </button>
              </div>
            </div>

            {/* Row 2: 6 Global Navigation Menus + Direct Catalog Sheet Quick Picker */}
            <nav className="relative flex flex-wrap items-center justify-between gap-2" aria-label="주 탐색 메뉴">
              <div className="flex flex-wrap items-center gap-1">
                {navItems.map((t) => {
                  const isCatTab = t.label.startsWith("📚");
                  if (!isCatTab) {
                    return (
                      <button
                        key={t.label}
                        type="button"
                        onClick={() => navigateView(t.key)}
                        aria-current={t.active ? "page" : undefined}
                        className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition tabular-nums ${
                          t.active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                        }`}
                      >
                        <span>{t.label}</span>
                        <span className="rounded-full bg-black/15 px-1.5 text-3xs">{t.count}</span>
                      </button>
                    );
                  }
                  return (
                    <div key="catalog-split" className="relative inline-flex items-center">
                      <button
                        type="button"
                        onClick={() => navigateView(t.key)}
                        aria-current={t.active ? "page" : undefined}
                        className={`flex items-center gap-1 rounded-l-lg border border-r-0 px-2.5 py-1 text-xs font-bold transition tabular-nums ${
                          t.active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                        }`}
                      >
                        <span>{t.label}</span>
                        <span className="rounded-full bg-black/15 px-1.5 text-3xs">{t.count}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCatalogMenuOpen((v) => !v);
                          setBasketOpen(false);
                          setDisplayOpen(false);
                        }}
                        aria-expanded={catalogMenuOpen}
                        aria-label="카탈로그 시트 바로가기 열기"
                        className={`rounded-r-lg border px-1.5 py-1 text-xs font-bold transition ${
                          t.active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)] opacity-90"
                            : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                        }`}
                      >
                        ▾
                      </button>

                      {catalogMenuOpen && (
                        <div className="absolute left-0 top-full z-40 mt-1 w-56 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-xl">
                          <button
                            type="button"
                            onClick={() => navigateView("catalog")}
                            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-bold ${
                              view === "catalog"
                                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                                : "hover:bg-[var(--surface2)]"
                            }`}
                          >
                            <span>🌐 전체 통합 카탈로그</span>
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
                    비우기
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
            onTargetInputChange={handleTargetChange}
            onCommitTargetInput={commitTargetInput}
            onQuickTargetTb={persistTargetTb}
            onExportCsv={exportSelectedCsv}
            onClearSelected={clearSelected}
            onToggleSelect={toggleSelect}
            onOpenWorkbench={openWorkbench}
            onSavePlan={saveStoragePlan}
            onLoadPlan={loadStoragePlan}
            onDeletePlan={deleteStoragePlan}
            onClose={() => setBasketOpen(false)}
          />
        </div>
      </div>

      <main className="ark-shell px-4 py-4">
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
            onNavigate={(v, opts) => navigateView(v, opts)}
            onToggleSelect={toggleSelect}
            onSelectBatch={selectBatch}
            onOpenWorkbench={openWorkbench}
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
            initialFitFilter={recInitialFit}
            focusRowId={focusRowId}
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
            onSelectModel={openWorkbench}
            onChangeHw={updateHw}
            onChangeSubTab={setWbSubTab}
            onChangeOverrides={setWbOverrides}
            onToggleSelect={toggleSelect}
            onAddCompare={addCompare}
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
            onChangeCompareSlugs={setCompareSlugs}
            onOpenWorkbench={openWorkbench}
            onCopyShareLink={copyShareLink}
          />
        )}
        {view === "roadmap" && (
          <RoadmapView
            allRows={allRows}
            taxonomy={data.taxonomy}
            onOpenWorkbench={openWorkbench}
            onExploreArchFamily={(famId) => navigateView("catalog", { arch: famId })}
          />
        )}
        {isCatalogView && (
          <CatalogSheetView
            key={`${activeCatalogScope}-${catalogMod}-${catalogArch}`}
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
            initialArchFilter={catalogArch}
            focusRowId={focusRowId}
            onClearFocusRow={() => setFocusRowId(null)}
            onChangeScope={(nextScope) => navigateView(nextScope === "all" ? "catalog" : nextScope)}
            onToggleSelect={toggleSelect}
            onSelectBatch={selectBatch}
            onOpenWorkbench={openWorkbench}
            onAddCompare={addCompare}
            onNotify={(m) => notify(m)}
          />
        )}
      </main>

      <CommandPalette
        open={paletteOpen}
        rows={allRows}
        selected={selected}
        onClose={() => setPaletteOpen(false)}
        onOpenWorkbench={openWorkbench}
        onAddCompare={addCompare}
        onToggleSelect={toggleSelect}
        onOpenInCatalog={(row, q) =>
          navigateView(row.sheetKey || "catalog", { query: q || row.model, focusId: row.id })
        }
        onSearchAllInCatalog={(q) => navigateView("catalog", { query: q })}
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
              실행 취소
            </button>
          )}
        </div>
      )}
    </div>
  );
};
