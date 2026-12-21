import React, { useCallback, useEffect, useMemo, useState } from "react";
import { loadArkData } from "@core/dataLoader";
import { countRunnableForHw } from "@core/engine";
import { buildSelectedCsv, calcStorageBudget, DEFAULT_HW, fmtGB, fmtTB, fmtTbAsTiB, fmtTiB } from "@core/presets";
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
  const [onlySelected, setOnlySelected] = useState(false);
  const [targetTb, setTargetTb] = useState(30);
  const [wbSlug, setWbSlug] = useState<string>("");
  const [wbSubTab, setWbSubTab] = useState<WorkbenchSubTab>("scenarios");
  const [wbOverrides, setWbOverrides] = useState<WorkbenchOverrides>(DEFAULT_WB_OV);
  const [compareSlugs, setCompareSlugs] = useState<string[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2400);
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

  // Ctrl+K / Cmd+K global shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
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

  // Apply initial hash route once data loads
  useEffect(() => {
    if (!allRows.length) return;
    const parsed = parseHashRoute(window.location.hash, rowsById);
    setView(parsed.view);
    if (parsed.wbSlug && rowsBySlug[parsed.wbSlug]) setWbSlug(parsed.wbSlug);
    if (parsed.wbSubTab) setWbSubTab(parsed.wbSubTab);
    if (parsed.wbOverrides) setWbOverrides((prev) => ({ ...prev, ...parsed.wbOverrides }));
    if (parsed.hwPatch) setHw((prev) => ({ ...prev, ...parsed.hwPatch }));
    if (parsed.compareSlugs?.length) setCompareSlugs(parsed.compareSlugs);
    if (parsed.selectedIds?.length) setSelected(new Set(parsed.selectedIds));
  }, [allRows.length, rowsById, rowsBySlug]);

  // Sync URL hash smoothly on state changes
  useEffect(() => {
    if (!allRows.length) return;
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
  }, [allRows.length, view, hw, wbSlug, wbSubTab, wbOverrides, compareSlugs]);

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
      setSelected((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.add(id));
        try {
          localStorage.setItem(STORAGE_SEL, JSON.stringify([...next]));
        } catch {
          /* ignore */
        }
        return next;
      });
      notify(`${ids.length}종을 장바구니에 담았습니다.`);
    },
    [notify],
  );

  const openWorkbench = useCallback((r: CatalogRow) => {
    setWbSlug(r.slug);
    setWbOverrides({
      ...DEFAULT_WB_OV,
      wbPromptLen: Math.min(8192, (r.inf.max_ctx_k || 128) * 1024),
    });
    setView("workbench");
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
    s1: "1. 일반·MoE·미디어",
    s2: "2. 무검열·Cyber",
    s3: "3. 어댑터·LoRA",
    s4: "4. 데이터셋",
  };

  const primaryTabs: { key: TopView; label: string; count: string }[] = [
    { key: "summary", label: "📊 0. 요약", count: `${allRows.length}` },
    { key: "rec", label: "🛠️ 내 PC 맞춤 추천", count: `${runnableCounts.ok}종` },
    { key: "workbench", label: "🔬 모델 워크벤치", count: `${runnableCounts.total}종` },
    { key: "compare", label: "⚖️ 모델 VS 비교", count: `${Math.max(compareSlugs.length, 3)}종` },
    { key: "roadmap", label: "🗺️ 아키텍처 로드맵", count: "5트랙" },
  ];

  const activeSheet = data.catalog.sheets.find((s) => s.key === view);

  return (
    <div className="min-h-screen pb-24">
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xs">
        <div className="mx-auto max-w-7xl px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-base font-extrabold sm:text-lg">
                🗄️ 2026-12 오픈웨이트 AI 모델 방주 · 워크벤치 <span className="badge b-nat ml-1">v3</span>
              </h1>
              <p className="text-xs text-[var(--muted)]">
                {data.catalog.stats.totalItems}종 · {fmtGB(data.catalog.stats.totalOrigGb)} GB ({fmtTB(data.catalog.stats.totalOrigGb)} TB · OS ≈ {fmtTiB(data.catalog.stats.totalOrigGb)} TiB) · 100% 클릭식 · 정적 SPA
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-semibold hover:border-[var(--accent)]"
              >
                🔍 빠른 검색 <kbd className="ml-1 rounded border border-[var(--border)] px-1 text-[10px]">Ctrl+K</kbd>
              </button>
              <button
                type="button"
                onClick={copyShareLink}
                className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold hover:bg-[var(--surface2)]"
              >
                🔗 공유
              </button>
              <button
                type="button"
                onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
                className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold hover:bg-[var(--surface2)]"
              >
                {theme === "dark" ? "☀️ 라이트" : "🌙 다크"}
              </button>
            </div>
          </div>

          {/* 2-Group Wrap Button Navigation (Zero Horizontal Scrollbar) */}
          <nav className="mt-2.5 flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1">
              {primaryTabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setView(t.key)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                    view === t.key
                      ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                      : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                  }`}
                >
                  <span>{t.label}</span>
                  <span className="rounded-full bg-black/15 px-1.5 py-0.2 text-[10px]">{t.count}</span>
                </button>
              ))}
            </div>
            <span className="hidden h-5 w-px bg-[var(--border)] sm:inline-block" />
            <div className="flex flex-wrap gap-1">
              {data.catalog.sheets.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setView(s.key)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                    view === s.key
                      ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                      : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                  }`}
                >
                  <span>
                    {s.icon} {sheetShort[s.key]}
                  </span>
                  <span className="rounded-full bg-black/15 px-1.5 py-0.2 text-[10px]">{s.rows.length}</span>
                </button>
              ))}
            </div>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-4">
        {view === "summary" && (
          <SummaryView catalog={data.catalog} selected={selected} runnableCounts={runnableCounts} onNavigate={setView} />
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
            onGoHwSetup={() => setView("rec")}
            onCopyShareLink={copyShareLink}
            onNotify={notify}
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
            sheet={activeSheet}
            hw={hw}
            taxonomy={data.taxonomy}
            selected={selected}
            onlySelected={onlySelected}
            onToggleSelect={toggleSelect}
            onSelectBatch={selectBatch}
            onOpenWorkbench={openWorkbench}
            onAddCompare={addCompare}
          />
        )}
      </main>

      {/* Bottom Sticky Storage Capacity Calculator */}
      <footer className="fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className="font-extrabold"
              title="방주는 HDD 제조사 스펙과 동일한 10진법(1 TB = 1,000 GB) 기준입니다. OS 표기(TiB)는 Windows 탐색기 등이 2진법(1024⁴)으로 환산해 표시하는 값입니다."
            >
              ✅ 선택 {selRows.length}종 · {fmtGB(selGb)} GB ({fmtTB(selGb)} TB
              <span className="font-normal text-[var(--muted)]"> · OS ≈ {fmtTiB(selGb)} TiB</span>)
            </span>
            <label
              className="flex items-center gap-1 text-[var(--muted)]"
              title="HDD 제품 스펙(10진법 TB, 예: 24TB 하드는 그대로 24 입력)을 입력하세요. 24TB 하드는 Windows에서 약 21.83 TiB로 표시되지만 모델 폴더도 동일 비율로 작게 표시되므로 10진법 그대로 비교하시면 됩니다."
            >
              목표(HDD)
              <input
                type="number"
                min={1}
                max={500}
                value={targetTb}
                onChange={(e) => setTargetTb(Math.max(1, Number(e.target.value) || 30))}
                className="w-14 rounded border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-center font-mono text-[var(--text)]"
                aria-label="목표 HDD 용량 TB (10진법)"
              />
              <span>TB</span>
              <span className="text-[11px] opacity-85">(OS ≈ {fmtTbAsTiB(targetTb)} TiB)</span>
            </label>
            <div className="flex items-center gap-1.5">
              <div className="h-2 w-24 overflow-hidden rounded-full bg-[var(--surface2)] sm:w-28">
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
                {storageBudget.rawPct.toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={exportSelectedCsv}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 font-semibold hover:bg-[var(--surface2)]"
            >
              📄 선택 CSV
            </button>
            <button
              type="button"
              onClick={() => setOnlySelected((v) => !v)}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 font-semibold hover:bg-[var(--surface2)]"
            >
              {onlySelected ? "전체 항목 보기" : "체크 항목만 보기"}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelected(new Set());
                localStorage.removeItem(STORAGE_SEL);
                notify("장바구니를 비웠습니다.");
              }}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 font-semibold hover:bg-[var(--surface2)]"
            >
              초기화
            </button>
          </div>
        </div>
      </footer>

      <CommandPalette
        open={paletteOpen}
        rows={allRows}
        onClose={() => setPaletteOpen(false)}
        onOpenWorkbench={openWorkbench}
        onAddCompare={addCompare}
      />

      {toast && (
        <div className="fixed bottom-16 right-4 z-50 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xl border border-slate-700">
          {toast}
        </div>
      )}
    </div>
  );
};
