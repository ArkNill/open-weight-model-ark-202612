import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadArkData } from "@core/dataLoader";
import { countRunnableForHw } from "@core/engine";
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
  CatalogV3,
  HwSpec,
  SheetKey,
  TaxonomyV3,
  TopView,
  WorkbenchOverrides,
  WorkbenchSubTab,
} from "@core/types";
import { CommandPalette } from "@components/CommandPalette";
import { SummaryView } from "@views/SummaryView";
import { RecommenderView } from "@views/RecommenderView";
import { WorkbenchView } from "@views/WorkbenchView";
import { CompareView } from "@views/CompareView";
import { RoadmapView } from "@views/RoadmapView";
import { CatalogSheetView } from "@views/CatalogSheetView";

const STORAGE_SEL = "open_weight_ark_sel_v1";
const STORAGE_HW = "open_weight_ark_hw_v1";
const STORAGE_THEME = "open_weight_ark_theme_v1";

const DEFAULT_WB_OV: WorkbenchOverrides = {
  wbScenario: "my_rig",
  wbEngine: null,
  wbQuantId: null,
  wbKv: null,
  wbSpec: null,
  wbAttn: "auto",
  wbPromptLen: 8192,
};

export const App: React.FC = () => {
  const [data, setData] = useState<{ catalog: CatalogV3; taxonomy: TaxonomyV3 } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">(() =>
    localStorage.getItem(STORAGE_THEME) === "light" ? "light" : "dark",
  );
  const [view, setView] = useState<TopView>("summary");
  const [hw, setHw] = useState<HwSpec>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_HW) || "null");
      if (saved?.plat) return { ...DEFAULT_HW, ...saved };
    } catch {
      /* ignore */
    }
    return DEFAULT_HW;
  });
  const [selected, setSelected] = useState<Set<string>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_SEL) || "[]");
      if (Array.isArray(saved)) return new Set(saved);
    } catch {
      /* ignore */
    }
    return new Set();
  });
  const [targetTb, setTargetTb] = useState(30);
  const [targetInput, setTargetInput] = useState("30");
  const [wbSlug, setWbSlug] = useState<string>("");
  const [wbSubTab, setWbSubTab] = useState<WorkbenchSubTab>("scenarios");
  const [wbOverrides, setWbOverrides] = useState<WorkbenchOverrides>(DEFAULT_WB_OV);
  const [compareSlugs, setCompareSlugs] = useState<string[]>([]);
  const [sheetModHint, setSheetModHint] = useState<string | undefined>(undefined);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [basketOpen, setBasketOpen] = useState(false);
  const [hashHydrated, setHashHydrated] = useState(false);
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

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
    try {
      localStorage.setItem(STORAGE_THEME, theme);
    } catch {
      /* ignore */
    }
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
    (hashStr: string) => {
      const parsed = parseHashRoute(hashStr, rowsById);
      setView(parsed.view);
      if (parsed.wbSlug && rowsBySlug[parsed.wbSlug]) setWbSlug(parsed.wbSlug);
      if (parsed.wbSubTab) setWbSubTab(parsed.wbSubTab);
      if (parsed.wbOverrides) setWbOverrides((prev) => ({ ...prev, ...parsed.wbOverrides }));
      if (parsed.hwPatch) setHw((prev) => ({ ...prev, ...parsed.hwPatch }));
      if (parsed.compareSlugs?.length) setCompareSlugs(parsed.compareSlugs);
      if (parsed.selectedIds?.length) setSelected(new Set(parsed.selectedIds));
    },
    [rowsById, rowsBySlug],
  );

  // Apply initial hash route once data loads
  useEffect(() => {
    if (!allRows.length || hashHydrated) return;
    applyHashRoute(window.location.hash);
    setHashHydrated(true);
  }, [allRows.length, hashHydrated, applyHashRoute]);

  // Respond to manual hash URL changes & browser back/forward navigation
  useEffect(() => {
    if (!allRows.length) return;
    const onHashChange = () => applyHashRoute(window.location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [allRows.length, applyHashRoute]);

  // Sync URL hash smoothly on state changes (only after initial hash hydration)
  useEffect(() => {
    if (!allRows.length || !hashHydrated) return;
    const nextHash = buildHashRoute({
      view,
      hw,
      wbSlug: wbSlug || undefined,
      wbSubTab,
      wbOverrides,
      compareSlugs: view === "compare" ? compareSlugs : undefined,
    });
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, "", nextHash);
    }
  }, [allRows.length, hashHydrated, view, hw, wbSlug, wbSubTab, wbOverrides, compareSlugs]);

  const updateHw = useCallback((next: HwSpec) => {
    setHw(next);
    try {
      localStorage.setItem(STORAGE_HW, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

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

  const handleTargetChange = useCallback((raw: string) => {
    setTargetInput(raw);
    if (raw.trim() === "") return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 1) {
      setTargetTb(Math.min(500, Math.max(1, Math.round(parsed))));
    }
  }, []);

  const commitTargetInput = useCallback(() => {
    const parsed = Number(targetInput);
    const clamped = Number.isFinite(parsed) && parsed >= 1 ? Math.min(500, Math.max(1, Math.round(parsed))) : targetTb;
    setTargetTb(clamped);
    setTargetInput(String(clamped));
  }, [targetInput, targetTb]);

  const navigateView = useCallback((nextView: TopView, modHint?: string) => {
    setSheetModHint(modHint);
    setView(nextView);
    setMobileMenuOpen(false);
    setBasketOpen(false);
  }, []);

  const openWorkbench = useCallback((r: CatalogRow) => {
    setWbSlug(r.slug);
    setWbOverrides({
      ...DEFAULT_WB_OV,
      wbPromptLen: Math.min(8192, (r.inf.max_ctx_k || 128) * 1024),
    });
    setSheetModHint(undefined);
    setView("workbench");
    setMobileMenuOpen(false);
    setBasketOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const addCompare = useCallback(
    (r: CatalogRow) => {
      setCompareSlugs((prev) => {
        if (prev.includes(r.slug)) return prev;
        if (prev.length >= 4) {
          notify("VS 비교는 최대 4종까지 가능합니다.");
          return prev;
        }
        notify(`'${r.model}'을 VS 비교에 추가했습니다.`);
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
  }, [view, hw, wbSlug, wbSubTab, wbOverrides, compareSlugs, selected, notify]);

  const runnableCounts = useMemo(
    () => (data ? countRunnableForHw(allRows, hw, data.taxonomy) : { full: 0, hybrid: 0, over: 0, ok: 0, total: 0 }),
    [data, allRows, hw],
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

  const primaryTabs: { key: TopView; label: string; count: string }[] = [
    { key: "summary", label: "📊 요약", count: `${allRows.length}` },
    { key: "rec", label: "🛠️ 내 PC 추천", count: `${runnableCounts.ok}` },
    { key: "workbench", label: "🔬 워크벤치", count: `${runnableCounts.total}` },
    { key: "compare", label: "⚖️ VS", count: `${compareSlugs.length}/4` },
    { key: "roadmap", label: "🗺️ 로드맵", count: "5" },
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

  const activeSheet = data.catalog.sheets.find((s) => s.key === view);

  return (
    <div className="min-h-screen pb-10">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2">
          <div>
            <h1 className="text-sm font-extrabold sm:text-base">
              🗄️ 2026-12 오픈웨이트 AI 모델 방주 · 워크벤치 <span className="badge b-nat ml-1">v3</span>
            </h1>
            <p className="text-[11px] text-[var(--muted)] sm:text-xs">
              {data.catalog.stats.totalItems}종 · {fmtGB(data.catalog.stats.totalOrigGb)} GB ({fmtTB(data.catalog.stats.totalOrigGb)} TB · OS ≈ {fmtTiB(data.catalog.stats.totalOrigGb)} TiB) · 100% 클릭식 · 정적 SPA
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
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
        </div>
      </header>

      {/* Top Sticky Control Dock: Desktop 2-row (~86px), Mobile 1-row (~48px) + Drawer */}
      <div className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xs">
        <div className="mx-auto max-w-7xl px-3 py-1.5 sm:px-4">
          {/* Mobile Compact Single-Row Bar (<768px) */}
          <div className="flex items-center justify-between gap-1.5 md:hidden">
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setBasketOpen((v) => !v);
                  setMobileMenuOpen(false);
                }}
                className="flex min-w-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1.5 text-xs font-bold"
                aria-expanded={basketOpen}
                title="선택 보관함 열기/닫기"
              >
                <span className="truncate">
                  {storageBudget.isOver ? "⛔" : storageBudget.isWarn ? "⚠️" : "✅"} {selRows.length}종 · {fmtTB(selGb)}/{targetTb}TB
                </span>
              </button>
              <button
                type="button"
                onClick={() => navigateView("rec")}
                className="truncate rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1.5 text-[11px] font-semibold text-[var(--muted)]"
                title={`현재 PC: ${hwBudget.effectiveGpuLabel}`}
              >
                🖥️ {pcShortLabel}
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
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
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                  mobileMenuOpen
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)]"
                }`}
                aria-expanded={mobileMenuOpen}
                aria-label="메뉴 및 HDD 목표 열기"
              >
                {mobileMenuOpen ? "✕ 닫기" : "☰ 메뉴"}
              </button>
            </div>
          </div>

          {/* Mobile Collapsible Drawer (<768px) */}
          {mobileMenuOpen && (
            <div className="mt-2 space-y-2.5 border-t border-[var(--border)] pt-2 md:hidden">
              <div className="space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface2)]/70 p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">
                    선택 {selRows.length}종 · {fmtGB(selGb)} GB ({fmtTB(selGb)} TB · OS ≈ {fmtTiB(selGb)} TiB)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1 text-[var(--muted)]">
                    목표(HDD)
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
                      className="w-14 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 text-center font-mono text-[var(--text)]"
                      aria-label="목표 HDD 용량 TB (10진법)"
                    />
                    <span>TB (≈ {fmtTbAsTiB(targetTb)} TiB)</span>
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface)]">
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
                    className={`font-mono text-[11px] font-bold ${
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
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={exportSelectedCsv}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-semibold"
                  >
                    📄 선택 CSV
                  </button>
                  <button
                    type="button"
                    disabled={selRows.length === 0}
                    onClick={clearSelected}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-semibold disabled:opacity-40"
                  >
                    전체 비우기
                  </button>
                </div>
              </div>

              <nav className="grid grid-cols-2 gap-1.5">
                {primaryTabs.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => navigateView(t.key)}
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-xs font-bold ${
                      view === t.key
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)]"
                    }`}
                  >
                    <span>{t.label}</span>
                    <span className="rounded-full bg-black/15 px-1.5 text-[10px]">{t.count}</span>
                  </button>
                ))}
                {data.catalog.sheets.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => navigateView(s.key)}
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-xs font-bold ${
                      view === s.key
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)]"
                    }`}
                  >
                    <span className="truncate">
                      {s.icon} {sheetShort[s.key]}
                    </span>
                    <span className="rounded-full bg-black/15 px-1.5 text-[10px]">{s.rows.length}</span>
                  </button>
                ))}
              </nav>
            </div>
          )}

          {/* Desktop Compact 2-Row Dock (>=768px) */}
          <div className="hidden space-y-1.5 md:block">
            {/* Row 1: Left-First Storage Calculator + Always-Visible PC Chip & Quick Search */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)]/70 px-2.5 py-1 text-xs">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <button
                  type="button"
                  onClick={() => setBasketOpen((v) => !v)}
                  className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 font-extrabold transition hover:bg-[var(--surface)] ${
                    basketOpen ? "bg-[var(--surface)] ring-1 ring-[var(--accent)]" : ""
                  }`}
                  aria-expanded={basketOpen}
                  title={`방주는 HDD 제조사 스펙과 동일한 10진법(1 TB = 1,000 GB) 기준입니다. 선택 원본: ${fmtGB(selGb)} GB (${fmtTB(selGb)} TB · OS ≈ ${fmtTiB(selGb)} TiB). 클릭해 담은 항목 목록 보기.`}
                >
                  <span>
                    ✅ {selRows.length}종 · {fmtTB(selGb)} TB
                  </span>
                  <span className="hidden font-normal text-[var(--muted)] xl:inline">(OS ≈ {fmtTiB(selGb)} TiB)</span>
                  <span className="text-[10px] text-[var(--muted)]">{basketOpen ? "▴" : "▾"}</span>
                </button>

                <label
                  className="flex items-center gap-1 text-[var(--muted)]"
                  title="HDD 제품 스펙(10진법 TB, 1~500)을 입력하세요. 24TB 하드는 Windows에서 약 21.83 TiB로 표시되지만 모델 폴더도 동일 비율로 작게 표시되므로 10진법 그대로 비교하시면 됩니다."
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
                    className="w-13 rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 text-center font-mono text-[var(--text)]"
                    aria-label="목표 HDD 용량 TB (10진법)"
                  />
                  <span>TB</span>
                  <span className="hidden text-[11px] opacity-85 xl:inline">(≈ {fmtTbAsTiB(targetTb)} TiB)</span>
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
                    className={`font-mono font-bold ${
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

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={exportSelectedCsv}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)]"
                  >
                    📄 CSV
                  </button>
                  <button
                    type="button"
                    disabled={selRows.length === 0}
                    onClick={clearSelected}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    비우기
                  </button>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => navigateView("rec")}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)]"
                  title={`현재 PC 기준: ${hwBudget.effectiveGpuLabel} · 구동 가능 ${runnableCounts.ok}/${runnableCounts.total}종 (클릭해 변경)`}
                >
                  🖥️ {pcShortLabel} <span className="text-[var(--accent)]">· {runnableCounts.ok}종</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaletteOpen(true)}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)]"
                  title="빠른 모델 검색 (Ctrl+K)"
                >
                  🔍 검색 <kbd className="ml-0.5 hidden rounded border border-[var(--border)] px-1 text-[10px] lg:inline">Ctrl+K</kbd>
                </button>
              </div>
            </div>

            {/* Row 2: Compact 2-Group Navigation (CSS border divider, single line at >=1024px) */}
            <nav className="flex flex-wrap items-center gap-y-1">
              <div className="flex flex-wrap gap-1 pr-2">
                {primaryTabs.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => navigateView(t.key)}
                    className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold transition ${
                      view === t.key
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                    }`}
                  >
                    <span>{t.label}</span>
                    <span className="rounded-full bg-black/15 px-1.5 text-[10px]">{t.count}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1 border-l border-[var(--border)] pl-2">
                {data.catalog.sheets.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => navigateView(s.key)}
                    className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold transition ${
                      view === s.key
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                    }`}
                  >
                    <span>
                      {s.icon} {sheetShort[s.key]}
                    </span>
                    <span className="rounded-full bg-black/15 px-1.5 text-[10px]">{s.rows.length}</span>
                  </button>
                ))}
              </div>
            </nav>
          </div>

          {/* Collapsible Selected Basket Popover (Works on ALL tabs) */}
          {basketOpen && (
            <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                <div>
                  <strong>📦 선택한 보관함 항목 ({selRows.length}종)</strong>
                  <span className="ml-2 text-[var(--muted)]">
                    합계 {fmtGB(selGb)} GB ({fmtTB(selGb)} TB · OS ≈ {fmtTiB(selGb)} TiB) · 목표 {targetTb} TB 대비{" "}
                    {storageBudget.isOver
                      ? `${Math.abs(storageBudget.remainingTb).toFixed(2)} TB 초과`
                      : `${storageBudget.remainingTb.toFixed(2)} TB 남음`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={exportSelectedCsv}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)]"
                  >
                    📄 선택 CSV
                  </button>
                  <button
                    type="button"
                    disabled={selRows.length === 0}
                    onClick={clearSelected}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40"
                  >
                    전체 비우기
                  </button>
                  <button
                    type="button"
                    onClick={() => setBasketOpen(false)}
                    className="rounded-md border border-[var(--border)] px-2 py-1 font-semibold hover:bg-[var(--surface2)]"
                  >
                    닫기 ✕
                  </button>
                </div>
              </div>
              {selRows.length === 0 ? (
                <div className="py-4 text-center text-[var(--muted)]">
                  아직 보관함에 담긴 모델이 없습니다. 추천 목록이나 시트 표에서 체크박스를 선택해 용량을 계산해 보세요.
                </div>
              ) : (
                <div className="mt-2 max-h-56 divide-y divide-[var(--border)] overflow-y-auto">
                  {selRows.map((r) => (
                    <div key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                      <div className="min-w-0">
                        <span className="font-bold">{r.model}</span>
                        <span className="ml-2 text-[11px] text-[var(--muted)]">
                          {r.sheetLabel || r.sheetKey} · {fmtGB(r.orig_gb, r.sheetKey === "s4")} GB
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {r.inf?.runnable && (
                          <button
                            type="button"
                            onClick={() => openWorkbench(r)}
                            className="rounded-md bg-[var(--accent)] px-2 py-0.5 text-[11px] font-bold text-[var(--on-accent)]"
                          >
                            🔬
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleSelect(r.id)}
                          className="rounded-md border border-[var(--border)] px-1.5 py-0.5 text-[11px] text-[var(--muted)] hover:text-[var(--err)]"
                          title="보관함에서 제거"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-4 py-4">
        {view === "summary" && (
          <SummaryView
            catalog={data.catalog}
            allRows={allRows}
            hw={hw}
            taxonomy={data.taxonomy}
            selected={selected}
            runnableCounts={runnableCounts}
            onNavigate={navigateView}
            onNavigateSheetWithMod={(sheetKey, mod) => navigateView(sheetKey, mod)}
            onToggleSelect={toggleSelect}
            onOpenWorkbench={openWorkbench}
            onAddCompare={addCompare}
          />
        )}
        {view === "rec" && (
          <RecommenderView
            allRows={allRows}
            hw={hw}
            taxonomy={data.taxonomy}
            selected={selected}
            onChangeHw={updateHw}
            onToggleSelect={toggleSelect}
            onSelectBatch={selectBatch}
            onOpenWorkbench={openWorkbench}
            onAddCompare={addCompare}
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
          <RoadmapView allRows={allRows} taxonomy={data.taxonomy} onOpenWorkbench={openWorkbench} />
        )}
        {activeSheet && (
          <CatalogSheetView
            key={`${activeSheet.key}-${sheetModHint || "all"}`}
            sheet={activeSheet}
            hw={hw}
            taxonomy={data.taxonomy}
            selected={selected}
            initialModFilter={sheetModHint}
            onToggleSelect={toggleSelect}
            onSelectBatch={selectBatch}
            onOpenWorkbench={openWorkbench}
            onAddCompare={addCompare}
          />
        )}
      </main>

      <CommandPalette
        open={paletteOpen}
        rows={allRows}
        onClose={() => setPaletteOpen(false)}
        onOpenWorkbench={openWorkbench}
        onAddCompare={addCompare}
      />

      {toast && (
        <div className="fixed bottom-5 right-4 z-50 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xl">
          <span>{toast.msg}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={toast.undo}
              className="rounded-md bg-[var(--accent)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--on-accent)] hover:opacity-90"
            >
              실행 취소
            </button>
          )}
        </div>
      )}
    </div>
  );
};
