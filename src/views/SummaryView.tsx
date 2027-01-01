import React, { useEffect, useMemo, useState } from "react";
import { getEffectiveOs } from "@core/appleSilicon";
import { buildAtlasSubpageUrl } from "@core/archAtlas";
import {
  AA_ATTRIBUTION,
  compareByCapability,
  computeEffectiveCapability,
  formatCapabilityBadge,
  formatCapabilityTooltip,
  getTierBadgeStyle,
} from "@core/capability";
import {
  buildBenchmarkedModelSummaries,
  isSafeCommunityUrl,
  isSafeHttpsUrl,
  loadCommunityBenchmarks,
  type CommunityBenchmarksV1,
} from "@core/communityBenchmarks";
import { resolveWorkbenchConfig } from "@core/engine";
import { tMod, tRole, tSheet, tSheetDesc } from "@core/i18n";
import { estimatePerformance } from "@core/perf";
import {
  HW_PRESET_BY_ID,
  activePresetId,
  calcNetSelectionPreview,
  fmtCtxK,
  fmtGB,
  fmtNum,
  fmtTB,
  fmtTiB,
  getHwBudget,
} from "@core/presets";
import type {
  CatalogRow,
  CatalogV3,
  EvalResult,
  HwSource,
  HwSpec,
  Modality,
  OsId,
  RecFitFilter,
  RunnableCounts,
  SheetKey,
  TaxonomyV3,
  TopView,
  WorkbenchSubTab,
} from "@core/types";
import { ModBadge } from "@components/Badges";
import { useLocale } from "../i18n";

interface Props {
  catalog: CatalogV3;
  allRows: CatalogRow[];
  hw: HwSpec;
  hwSource: HwSource;
  evalMap: Map<string, EvalResult>;
  selected: Set<string>;
  selGb: number;
  targetTb: number;
  runnableCounts: RunnableCounts;
  taxonomy?: TaxonomyV3;
  onChangeHw?: (hw: HwSpec) => void;
  onOpenRecEditHw?: () => void;
  onOpenEngineGuide?: () => void;
  onNavigate: (
    view: TopView,
    opts?: { query?: string; mod?: string; arch?: string; arches?: string[]; fit?: RecFitFilter; focusId?: string },
  ) => void;
  onOpenInCatalog?: (row: CatalogRow) => void;
  onToggleSelect: (id: string) => void;
  onSelectBatch: (ids: string[]) => void;
  onOpenWorkbench: (row: CatalogRow, opts?: { subTab?: WorkbenchSubTab }) => void;
  onAddCompare: (row: CatalogRow) => void;
}

const HW_SOURCE_LABEL_KO: Record<HwSource, string> = {
  default: "예시 PC 기준 (자동 감지 없음)",
  saved: "저장한 내 PC (수동 선택)",
  shared: "공유 링크 PC 조건",
};

const HW_SOURCE_LABEL_EN: Record<HwSource, string> = {
  default: "Example PC (Default · Zero Auto-Detection)",
  saved: "Saved My PC (Click-Selected)",
  shared: "Shared Link PC Spec",
};

const QUICK_HW_IDS = ["rtx12", "rtx16", "rtx24", "rtx5090", "dgx_spark", "mac128"] as const;

type GoalId = "general" | "coding" | "vision" | "uncensored" | "all";

const GOALS: { id: GoalId; ko: string; en: string }[] = [
  { id: "general", ko: "범용 · 대화", en: "General Chat" },
  { id: "coding", ko: "코딩 · 에이전트", en: "Coding & Agent" },
  { id: "vision", ko: "비전 · OCR · 이미지", en: "Vision · OCR" },
  { id: "uncensored", ko: "무검열 · RP", en: "Uncensored · RP" },
  { id: "all", ko: "전체 (성능·구동 순)", en: "All (Perf & Fit)" },
];

function matchesGoal(r: CatalogRow, goal: GoalId): boolean {
  if (goal === "all") return true;
  const doms = r.inf?.domains || [];
  if (goal === "general") return doms.includes("general");
  if (goal === "coding") return doms.includes("coding");
  if (goal === "vision") return doms.includes("ocr") || doms.includes("image") || doms.includes("video") || Boolean(r.inf?.is_vlm);
  if (goal === "uncensored") return doms.includes("uncensored") || r.sheetKey === "s2";
  return true;
}

export const SummaryView: React.FC<Props> = ({
  catalog,
  allRows,
  hw,
  hwSource,
  evalMap,
  selected,
  selGb,
  targetTb,
  runnableCounts,
  taxonomy,
  onChangeHw,
  onOpenRecEditHw,
  onOpenEngineGuide,
  onNavigate,
  onOpenInCatalog,
  onToggleSelect,
  onSelectBatch,
  onOpenWorkbench,
  onAddCompare,
}) => {
  const { locale, t } = useLocale();
  const isEn = locale === "en";
  const { stats, sheets, xlsxName } = catalog;
  const base = import.meta.env.BASE_URL || "/";
  const budget = getHwBudget(hw, locale);
  const effOs = getEffectiveOs(hw);
  const hwSourceLabel = isEn ? HW_SOURCE_LABEL_EN[hwSource] : HW_SOURCE_LABEL_KO[hwSource];

  const [goal, setGoal] = useState<GoalId>("general");
  const [distUnit, setDistUnit] = useState<"gb" | "count">("gb");
  const [topMode, setTopMode] = useState<"recommended" | "largest">("recommended");
  const [showAllTop10, setShowAllTop10] = useState(false);
  const [showRationale, setShowRationale] = useState(false);
  const [showSheetTable, setShowSheetTable] = useState(false);
  const [benchData, setBenchData] = useState<CommunityBenchmarksV1 | null>(null);
  const [showAllBenchModels, setShowAllBenchModels] = useState(false);

  useEffect(() => {
    let alive = true;
    loadCommunityBenchmarks().then((d) => {
      if (alive && d) setBenchData(d);
    });
    return () => {
      alive = false;
    };
  }, []);

  const curHwPresetId = activePresetId(hw);
  const benchmarkedModels = useMemo(
    () => buildBenchmarkedModelSummaries(benchData, allRows, curHwPresetId),
    [benchData, allRows, curHwPresetId],
  );

  const openInCatalog = (r: CatalogRow) => {
    if (onOpenInCatalog) onOpenInCatalog(r);
    else onNavigate(r.sheetKey || "catalog", { query: r.model, focusId: r.id });
  };

  const okPct = runnableCounts.total > 0 ? (runnableCounts.ok / runnableCounts.total) * 100 : 0;
  const fullPct = runnableCounts.total > 0 ? (runnableCounts.full / runnableCounts.total) * 100 : 0;
  const hybridPct = runnableCounts.total > 0 ? (runnableCounts.hybrid / runnableCounts.total) * 100 : 0;

  const sheetMetrics = useMemo(
    () =>
      sheets.map((s) => {
        const gb = s.rows.reduce((acc, r) => acc + r.orig_gb, 0);
        return {
          sheet: s,
          count: s.rows.length,
          gb,
          gbPct: stats.totalOrigGb > 0 ? (gb / stats.totalOrigGb) * 100 : 0,
          countPct: stats.totalItems > 0 ? (s.rows.length / stats.totalItems) * 100 : 0,
        };
      }),
    [sheets, stats.totalItems, stats.totalOrigGb],
  );

  const modalityMetrics = useMemo(() => {
    const map: Partial<Record<Modality, { mod: Modality; count: number; gb: number }>> = {};
    for (const r of allRows) {
      let entry = map[r.mod];
      if (!entry) {
        entry = { mod: r.mod, count: 0, gb: 0 };
        map[r.mod] = entry;
      }
      entry.count++;
      entry.gb += r.orig_gb;
    }
    return Object.values(map)
      .filter((x): x is { mod: Modality; count: number; gb: number } => Boolean(x))
      .map((x) => ({
        ...x,
        gbPct: stats.totalOrigGb > 0 ? (x.gb / stats.totalOrigGb) * 100 : 0,
        countPct: stats.totalItems > 0 ? (x.count / stats.totalItems) * 100 : 0,
      }))
      .sort((a, b) => (distUnit === "gb" ? b.gb - a.gb : b.count - a.count));
  }, [allRows, stats.totalItems, stats.totalOrigGb, distUnit]);

  const top10Recommended = useMemo(() => {
    const evaluated = allRows
      .filter((r) => r.inf?.runnable && matchesGoal(r, goal))
      .map((r) => ({ r, ev: evalMap.get(r.id)! }))
      .filter((x) => Boolean(x.ev));
    const runnableOnly = evaluated.filter((x) => x.ev.status === "full" || x.ev.status === "hybrid");
    const pool = runnableOnly.length > 0 ? runnableOnly : evaluated;
    const prioritizeLlm = goal === "all" || goal === "general" || goal === "coding";
    return [...pool]
      .sort((a, b) => compareByCapability(a, b, { mode: "perf_eff", prioritizeLlm }))
      .slice(0, 10);
  }, [allRows, evalMap, goal]);

  const top10Largest = useMemo(
    () =>
      [...allRows]
        .sort((a, b) => b.orig_gb - a.orig_gb)
        .slice(0, 10)
        .map((r) => ({ r, ev: evalMap.get(r.id)! })),
    [allRows, evalMap],
  );

  const activeTop10 = topMode === "recommended" ? top10Recommended : top10Largest;
  const visibleTop = showAllTop10 ? activeTop10 : activeTop10.slice(0, 5);

  const perfById = useMemo(() => {
    const map = new Map<string, number>();
    if (!taxonomy) return map;
    for (const { r } of visibleTop) {
      if (!r.inf?.runnable) continue;
      try {
        const cfg = resolveWorkbenchConfig(
          r,
          hw,
          { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 2048 },
          taxonomy,
          locale,
        );
        if (!cfg) continue;
        const p = estimatePerformance(r, cfg, taxonomy, locale);
        if (p.kind === "llm" && p.decodeTps > 0) map.set(r.id, p.decodeTps);
      } catch {
        /* ignore */
      }
    }
    return map;
  }, [visibleTop, hw, taxonomy, locale]);

  const top10Preview = useMemo(
    () =>
      calcNetSelectionPreview(
        selected,
        activeTop10.map((x) => x.r),
        selGb,
        targetTb,
      ),
    [selected, activeTop10, selGb, targetTb],
  );

  return (
    <div className="space-y-5">
      {/* 0. ARK PURPOSE HERO — Always-Visible Total Capacity (TB & TiB) + Selection Status + Quick Sheet Breakdown */}
      <section className="ark-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="text-2xs font-extrabold uppercase tracking-wide text-[var(--accent)]">
              {isEn ? "Open-Weight AI Model Ark · Total Archive Capacity" : "오픈웨이트 모델 방주 · 전체 원본 가중치 규모"}
            </div>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
              <span className="text-3xl font-extrabold text-[var(--text)]">
                {fmtTB(stats.totalOrigGb)} <span className="text-lg text-[var(--accent)]">TB</span>
              </span>
              <span className="font-mono text-sm font-bold text-[var(--muted)]">
                OS ≈ {fmtTiB(stats.totalOrigGb)} TiB
              </span>
              <span className="text-xs font-semibold text-[var(--muted)]">
                ({fmtGB(stats.totalOrigGb)} GB · {stats.totalItems}
                {isEn ? ` items / ${stats.runnableItems} runnable` : `종 / 실행 모델 ${stats.runnableItems}종`})
              </span>
            </div>
            <p className="mt-1 text-2xs text-[var(--muted)]">
              {isEn
                ? `Decimal 1 TB = 1,000 GB (disk label) vs Binary 1 TiB = 1,024 GiB (Windows/Linux OS). Currently selected: ${selected.size} items (${fmtTB(selGb)} TB · ≈ ${fmtTiB(selGb)} TiB / Target ${targetTb} TB).`
                : `디스크 표기 1 TB = 1,000 GB · Windows/OS 실제 표기 1 TiB = 1,024 GiB 기준입니다. 현재 내 보관함 선택: ${selected.size}종 (${fmtTB(selGb)} TB · OS ≈ ${fmtTiB(selGb)} TiB / 목표 ${targetTb} TB).`}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigate("orgs")}
              className="min-h-[36px] rounded-xl border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
            >
              {isEn ? "🏢 Browse by Company" : "🏢 모델 회사별 리스트"}
            </button>
            {onOpenEngineGuide && (
              <button
                type="button"
                onClick={onOpenEngineGuide}
                className="min-h-[36px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
              >
                {isEn ? "🔥 22 Engines & OS Guide" : "🔥 22종 엔진·OS 가이드"}
              </button>
            )}
            <a
              href={buildAtlasSubpageUrl(base, { tab: "roadmap" }, locale, { explicitLang: true })}
              className="inline-flex min-h-[36px] items-center rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              {isEn ? "🗺️ Arch Roadmap ↗" : "🗺️ 도감 로드맵 ↗"}
            </a>
            <a
              href={`${base}${xlsxName}`}
              download
              className="inline-flex min-h-[36px] items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-bold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
            >
              Excel ↓
            </a>
          </div>
        </div>

        {/* 4-Sheet Capacity Mini Cards (Always Visible TB + TiB) */}
        <div className="mt-3.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {sheetMetrics.map(({ sheet, count, gb }) => (
            <button
              key={sheet.key}
              type="button"
              onClick={() => onNavigate(sheet.key as SheetKey)}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface2)]/65 px-3 py-2 text-left transition hover:border-[var(--accent)]"
            >
              <div className="flex items-center justify-between gap-1 text-2xs font-bold text-[var(--muted)]">
                <span className="truncate">{tSheet(sheet.key, locale, "short")}</span>
                <span className="font-mono">{count}{isEn ? "" : "종"}</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                <strong className="text-sm font-extrabold text-[var(--text)]">
                  {gb >= 1000 ? `${fmtTB(gb)} TB` : `${fmtGB(gb)} GB`}
                </strong>
                <span className="text-3xs text-[var(--muted)]">
                  {gb >= 100 ? `≈ ${fmtTiB(gb)} TiB` : `${(gb / 1.07374).toFixed(1)} GiB`}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 1. GOAL-FIRST 3-SECOND ENTRY CARD (Answer First: PC & OS -> Goal -> Instant Fit Summary) */}
      <section className="ark-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-[var(--accent)]">{hwSourceLabel}</span>
              <span aria-hidden="true" className="text-[var(--border)]">·</span>
              <span className="rounded bg-[var(--surface2)] px-1.5 py-0.5 font-mono text-2xs font-bold text-[var(--text)]">
                {effOs === "windows" ? "Windows" : effOs === "linux" ? "Linux" : "macOS"}
              </span>
              <span className="text-[var(--muted)]">
                {budget.effectiveGpuLabel} · {isEn ? "Target Ctx" : "목표 문맥"}{" "}
                <strong className="text-[var(--text)]">{fmtCtxK(Math.round(hw.ctx / 1024))}</strong>
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-baseline gap-2.5 tabular-nums">
              <span className="text-3xl font-extrabold text-[var(--accent)]">{runnableCounts.ok}</span>
              <span className="text-base font-bold text-[var(--text)]">
                {isEn
                  ? `/ ${runnableCounts.total} models runnable`
                  : `/ ${runnableCounts.total}종 표준 구동 후보`}
              </span>
              <span className="text-xs font-bold text-[var(--ok)]">({okPct.toFixed(1)}%)</span>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => (onOpenRecEditHw ? onOpenRecEditHw() : onNavigate("rec"))}
              className="min-h-[38px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              {isEn ? "Change PC / Mac M1–M5 / OS" : "내 PC · Mac M1~M5 · OS 변경"}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("rec", { fit: "runnable" })}
              className="min-h-[38px] rounded-xl bg-[var(--accent)] px-4 py-1.5 text-xs font-bold text-[var(--on-accent)] hover:opacity-95"
            >
              {isEn ? "Open Full Matcher →" : "전체 맞춤 추천 보기 →"}
            </button>
          </div>
        </div>

        {/* 3-Second Quick PC & OS Switch Strip */}
        {onChangeHw && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-3xs">
            <span className="mr-1 font-bold text-[var(--muted)]">{isEn ? "Quick PC:" : "빠른 PC:"}</span>
            {QUICK_HW_IDS.map((pid) => {
              const preset = HW_PRESET_BY_ID[pid];
              if (!preset) return null;
              const active = curHwPresetId === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => onChangeHw({ ...preset.hw })}
                  className={`min-h-[30px] rounded-lg border px-2.5 py-1 font-semibold transition ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
            {hw.plat !== "apple" && (
              <div className="ml-auto flex items-center gap-1">
                <span className="font-bold text-[var(--muted)]">OS:</span>
                {(["windows", "linux"] as OsId[]).map((o) => (
                  <button
                    key={o}
                    type="button"
                    onClick={() => onChangeHw({ ...hw, os: o })}
                    className={`min-h-[28px] rounded-lg border px-2 py-0.5 font-bold ${
                      effOs === o
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)] hover:border-[var(--accent)]"
                    }`}
                  >
                    {o === "windows" ? "Windows" : "Linux"}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Fit Proportion Bar + Clickable Status Breakdown */}
        <div className="mt-3.5 flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
          <div style={{ width: `${fullPct.toFixed(1)}%`, background: "var(--ok)" }} />
          <div style={{ width: `${hybridPct.toFixed(1)}%`, background: "var(--warn)" }} />
          {runnableCounts.over > 0 && (
            <div
              style={{ width: `${Math.max(0, 100 - fullPct - hybridPct).toFixed(1)}%`, background: "var(--err)", opacity: 0.45 }}
            />
          )}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <button
            type="button"
            onClick={() => onNavigate("rec", { fit: "full" })}
            className="font-bold text-[var(--ok)] hover:underline"
          >
            {isEn ? `Full VRAM ${runnableCounts.full}` : `풀 VRAM ${runnableCounts.full}종`}
          </button>
          <span aria-hidden="true" className="text-[var(--border)]">·</span>
          <button
            type="button"
            onClick={() => onNavigate("rec", { fit: "hybrid" })}
            className="font-bold text-[var(--warn)] hover:underline"
          >
            {isEn ? `Hybrid ${runnableCounts.hybrid}` : `하이브리드 ${runnableCounts.hybrid}종`}
          </button>
          <span aria-hidden="true" className="text-[var(--border)]">·</span>
          <button
            type="button"
            onClick={() => onNavigate("rec", { fit: "over" })}
            className="font-semibold text-[var(--muted)] hover:underline"
          >
            {isEn ? `Over Spec ${runnableCounts.over}` : `초과 ${runnableCounts.over}종`}
          </button>
        </div>
      </section>

      {/* 2. CANDIDATES FIRST (Moved ABOVE Distribution & Benchmarks!) */}
      <section className="ark-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--text)]">
              {topMode === "recommended"
                ? isEn
                  ? "Recommended Models for Current PC"
                  : "현재 PC 추천 후보"
                : isEn
                  ? "Top 10 Largest Original Weights"
                  : "대용량 원본 상위 10종"}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {topMode === "recommended"
                ? isEn
                  ? "Pick your use case below to see top runnable models with estimated decode speed."
                  : "용도를 고르면 현재 PC에서 바로 돌릴 대표 후보와 예상 속도(이론 추정)를 보여 줍니다."
                : isEn
                  ? "Sorted by raw original weight size (GB)."
                  : "원본 가중치 파일 용량(GB) 기준 상위 10종입니다."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-3xs font-bold">
              <button
                type="button"
                onClick={() => setTopMode("recommended")}
                aria-pressed={topMode === "recommended"}
                className={`rounded-md px-2.5 py-1 ${
                  topMode === "recommended" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                }`}
              >
                {isEn ? "PC Candidates" : "PC 추천"}
              </button>
              <button
                type="button"
                onClick={() => setTopMode("largest")}
                aria-pressed={topMode === "largest"}
                className={`rounded-md px-2.5 py-1 ${
                  topMode === "largest" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                }`}
              >
                {isEn ? "Largest 10" : "대용량 10종"}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowRationale((v) => !v)}
              className="min-h-[30px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-3xs font-semibold text-[var(--muted)] hover:text-[var(--text)]"
            >
              {isEn ? "Ranking Basis" : "추천 기준"}
            </button>
          </div>
        </div>

        {/* Purpose Selector Tabs */}
        {topMode === "recommended" && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {GOALS.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGoal(g.id)}
                aria-pressed={goal === g.id}
                className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-bold transition ${
                  goal === g.id
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                }`}
              >
                {isEn ? g.en : g.ko}
              </button>
            ))}
          </div>
        )}

        {showRationale && (
          <div className="ark-reading mt-3 space-y-1 rounded-xl bg-[var(--surface2)] px-3.5 py-2.5 text-xs text-[var(--muted)]">
            <p>
              {isEn
                ? `Applies ${AA_ATTRIBUTION.shortLabel} (${AA_ATTRIBUTION.snapshotDate}) open-weight standings first, then ranks runnable models by PC-effective score (quant retention & offload). Decode tok/s is a Roofline estimate at 2K prompt.`
                : `${AA_ATTRIBUTION.shortLabel}(${AA_ATTRIBUTION.snapshotDate}) 오픈웨이트 서열을 먼저 기준으로 삼아 내 PC 구동 가능 모델의 양자화·오프로드 반영 실효 성능순으로 정렬합니다. 속도(tok/s)는 2K 입력 기준 이론 추정치입니다.`}
            </p>
            <p className="text-3xs opacity-85">
              {isEn ? AA_ATTRIBUTION.termsNoticeEn : AA_ATTRIBUTION.termsNoticeKo}{" "}
              <a
                href={AA_ATTRIBUTION.leaderboardUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--accent)] hover:underline"
              >
                {isEn ? `${AA_ATTRIBUTION.sourceCreditEn} ↗` : `${AA_ATTRIBUTION.sourceCreditKo} ↗`}
              </a>
            </p>
          </div>
        )}

        {/* Mobile 3-Line Card List (Zero Horizontal Scroll!) */}
        <div className="mt-3 space-y-2.5 md:hidden">
          {visibleTop.map(({ r, ev }, idx) => {
            const estTps = perfById.get(r.id);
            const cap = topMode === "recommended" && r.inf?.runnable ? computeEffectiveCapability(r, ev) : null;
            return (
              <div key={r.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface2)]/40 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="font-mono text-3xs font-bold text-[var(--muted)]">#{idx + 1}</span>
                    {cap && (
                      <span
                        title={formatCapabilityTooltip(cap, locale)}
                        className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-3xs font-extrabold tabular-nums ${getTierBadgeStyle(cap.effectiveTier)}`}
                      >
                        {formatCapabilityBadge(cap, "eff")}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => (r.inf?.runnable ? onOpenWorkbench(r) : openInCatalog(r))}
                      className="min-w-0 text-left text-sm font-extrabold text-[var(--text)] hover:text-[var(--accent)]"
                    >
                      {r.model}
                    </button>
                  </div>
                  <span className="shrink-0 text-3xs font-bold">
                    {r.inf?.runnable ? ev.badge : isEn ? "Aux" : "보조"}
                  </span>
                </div>
                <div className="mt-1 text-xs text-[var(--muted)]">
                  {r.inf?.runnable ? (
                    <>
                      <strong className="text-[var(--text)]">{ev.quant}</strong> · {ev.eng.primary}
                      {estTps ? ` · ~${fmtNum(estTps, 1)} tok/s` : ""}
                    </>
                  ) : (
                    `${fmtGB(r.orig_gb, r.sheetKey === "s4")} GB`
                  )}
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="text-3xs text-[var(--muted)]">
                    {isEn && r.inf?.role ? tRole(r.inf.role, "en") : r.sub}
                  </span>
                  {r.inf?.runnable && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(r)}
                        className="min-h-[34px] rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]"
                      >
                        {isEn ? "Setup" : "실행 설정"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddCompare(r)}
                        className="min-h-[34px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold"
                      >
                        {isEn ? "Compare" : "비교"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Scannable Table */}
        <div className="mt-3 hidden overflow-x-auto md:block">
          <table className="ark-table w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                <th scope="col" className="w-8 p-2.5">{isEn ? "Add" : "담기"}</th>
                <th scope="col" className="p-2.5">{t("modelName")}</th>
                <th scope="col" className="p-2.5">{isEn ? "PC Fit" : "구동 판정"}</th>
                <th scope="col" className="p-2.5">{isEn ? "Recommended Setup" : "권장 양자화 · 엔진"}</th>
                <th scope="col" className="p-2.5 text-right">{isEn ? "Est. Speed" : "예상 속도"}</th>
                <th scope="col" className="p-2.5 text-right">{isEn ? "Actions" : "작업"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]/70">
              {visibleTop.map(({ r, ev }) => {
                const estTps = perfById.get(r.id);
                const roleEn = isEn && r.inf?.role ? tRole(r.inf.role, "en") : "";
                const cap = topMode === "recommended" && r.inf?.runnable ? computeEffectiveCapability(r, ev) : null;
                return (
                  <tr key={r.id} className="hover:bg-[var(--surface2)]/60">
                    <td className="p-2.5">
                      <input
                        type="checkbox"
                        aria-label={isEn ? `Select ${r.model}` : `${r.model} 선택`}
                        checked={selected.has(r.id)}
                        onChange={() => onToggleSelect(r.id)}
                      />
                    </td>
                    <td className="p-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {cap && (
                          <span
                            title={formatCapabilityTooltip(cap, locale)}
                            className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-3xs font-extrabold tabular-nums ${getTierBadgeStyle(cap.effectiveTier)}`}
                          >
                            {formatCapabilityBadge(cap, "eff")}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => (r.inf?.runnable ? onOpenWorkbench(r) : openInCatalog(r))}
                          className="text-left text-sm font-extrabold text-[var(--text)] hover:text-[var(--accent)] hover:underline"
                        >
                          {r.model}
                        </button>
                        <ModBadge mod={r.mod} />
                      </div>
                      <div className="mt-0.5 text-3xs text-[var(--muted)]">
                        {roleEn ? `${roleEn} · ` : ""}
                        {r.sub} · {fmtGB(r.orig_gb, r.sheetKey === "s4")} GB
                      </div>
                    </td>
                    <td className="p-2.5 font-bold whitespace-nowrap">
                      {r.inf?.runnable ? ev.badge : isEn ? "Aux / Data" : "보조/자료"}
                    </td>
                    <td className="p-2.5">
                      {r.inf?.runnable ? (
                        <>
                          <div className="font-bold text-[var(--text)]">{ev.quant}</div>
                          <div className="text-3xs text-[var(--muted)]">{ev.eng.primary}</div>
                        </>
                      ) : (
                        <span className="text-[var(--muted)]">-</span>
                      )}
                    </td>
                    <td className="p-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                      {estTps ? (
                        <span className="text-[var(--text)]">~{fmtNum(estTps, 1)} tok/s</span>
                      ) : (
                        <span className="text-[var(--muted)]">-</span>
                      )}
                    </td>
                    <td className="p-2.5 text-right whitespace-nowrap">
                      {r.inf?.runnable ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenWorkbench(r)}
                            className="min-h-[32px] rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)] hover:opacity-95"
                          >
                            {isEn ? "Run Setup" : "실행 설정"}
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddCompare(r)}
                            className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--accent)]"
                          >
                            {isEn ? "Compare" : "비교"}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openInCatalog(r)}
                          className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold"
                        >
                          {isEn ? "View" : "보기"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-3 text-xs">
          {activeTop10.length > 5 ? (
            <button
              type="button"
              onClick={() => setShowAllTop10((v) => !v)}
              className="font-bold text-[var(--accent)] hover:underline"
            >
              {showAllTop10
                ? isEn
                  ? "Show Top 5 only ▲"
                  : "상위 5종만 보기 ▲"
                : isEn
                  ? `Show all ${activeTop10.length} candidates ▼`
                  : `후보 ${activeTop10.length}종 모두 보기 ▼`}
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            disabled={top10Preview.newCount === 0}
            onClick={() => onSelectBatch(top10Preview.newIds)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-3xs font-semibold text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-40 tabular-nums"
          >
            {top10Preview.newCount === 0
              ? isEn
                ? `All ${activeTop10.length} in basket`
                : `${activeTop10.length}종 보관함 담김`
              : isEn
                ? `Add ${top10Preview.newCount} to Basket (+${fmtTB(top10Preview.addedGb)} TB)`
                : `상위 ${top10Preview.newCount}종 보관함 담기 (+${fmtTB(top10Preview.addedGb)} TB)`}
          </button>
        </div>
        {topMode === "recommended" && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-3xs text-[var(--muted)]">
            <span>
              {isEn
                ? `Ranked by ${AA_ATTRIBUTION.shortLabel} (${AA_ATTRIBUTION.snapshotDate}) open-weight standings + PC quant/offload fit (* = unranked estimate).`
                : `${AA_ATTRIBUTION.shortLabel}(${AA_ATTRIBUTION.snapshotDate}) 오픈웨이트 서열 + 내 PC 양자화·오프로드 실효 기준 (* = 미등재 추정).`}
            </span>
            <a
              href={AA_ATTRIBUTION.leaderboardUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 shrink break-words [overflow-wrap:anywhere] font-semibold text-[var(--accent)] hover:underline"
            >
              {isEn ? `${AA_ATTRIBUTION.sourceCreditEn} ↗` : `${AA_ATTRIBUTION.sourceCreditKo} ↗`}
            </a>
          </div>
        )}
      </section>

      {/* 3. COMMUNITY MEASURED BENCHMARKS (2-Zone Separation: Measured Rig vs Active PC Fit) */}
      {benchData && benchmarkedModels.length > 0 && (
        <section className="ark-card rounded-2xl p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-[var(--text)]">
                {isEn
                  ? `Community-Measured Speed Spotlight (${benchmarkedModels.length} Models · ${benchData.entries.length} Runs)`
                  : `커뮤니티 실측 벤치마크 검증 모델 (${benchmarkedModels.length}종 · ${benchData.entries.length}건)`}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                {isEn
                  ? "Real single-stream (c=1) measurements. Contributor hardware is shown separately from your active PC verdict."
                  : "단일 스트림(c=1) 실측 기록입니다. 제보자 실측 장비와 현재 선택 PC의 판정을 구분해 표시합니다."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-3xs">
              {benchmarkedModels.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllBenchModels((v) => !v)}
                  className="min-h-[30px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 font-bold hover:border-[var(--accent)]"
                >
                  {showAllBenchModels
                    ? isEn
                      ? "Show Top 6 ▲"
                      : "대표 6종만 ▲"
                    : isEn
                      ? `Show All ${benchmarkedModels.length} ▼`
                      : `전체 ${benchmarkedModels.length}종 ▼`}
                </button>
              )}
              {isSafeHttpsUrl(benchData.source.optOutUrl) && (
                <a
                  href={benchData.source.optOutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--muted)] hover:text-[var(--accent)] hover:underline"
                >
                  {isEn ? "Submit / Opt-out ↗" : "실측 제보·옵트아웃 ↗"}
                </a>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(showAllBenchModels ? benchmarkedModels : benchmarkedModels.slice(0, 6)).map((item) => {
              const ev = evalMap.get(item.row.id);
              const top = item.topEntry;
              const engName = taxonomy?.engines[top.engineId]?.name || top.engineId;
              const safeUrl = isSafeCommunityUrl(top.sourceUrl);
              const samePcLabel =
                hwSource === "default"
                  ? isEn
                    ? "Matches Example PC"
                    : "예시 PC와 동일 구성"
                  : isEn
                    ? "Matches Your PC"
                    : "선택 PC와 동일 구성";

              return (
                <div
                  key={item.row.id}
                  className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(item.row, { subTab: "perf" })}
                        className="text-left text-sm font-extrabold text-[var(--text)] hover:text-[var(--accent)]"
                      >
                        {item.row.model}
                      </button>
                      <span className="shrink-0 font-mono text-3xs font-bold text-[var(--muted)]">
                        {isEn ? `${item.count} runs` : `실측 ${item.count}건`}
                      </span>
                    </div>

                    {/* Zone A: Measured Contributor Rig */}
                    <div className="rounded-lg bg-[var(--surface2)] px-3 py-2 text-xs tabular-nums">
                      <div className="text-3xs font-semibold text-[var(--muted)]">
                        {isEn ? "Measured Hardware" : "실측 환경"}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold text-[var(--text)]">{top.hwLabel}</span>
                        {top.decodeTps !== null && (
                          <span className="font-mono font-extrabold text-[var(--accent)]">
                            {fmtNum(top.decodeTps, 1)} tok/s
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-3xs text-[var(--muted)]">
                        {engName} · {top.quant}
                        {top.contextK ? ` · ${top.contextK}K` : ""}
                      </div>
                    </div>

                    {/* Zone B: Active PC Verdict (Clearly Separated!) */}
                    {ev && (
                      <div className="flex flex-wrap items-center justify-between gap-1 text-3xs">
                        <span className="text-[var(--muted)]">
                          {hwSource === "default"
                            ? isEn
                              ? "On Example PC:"
                              : "예시 PC 판정:"
                            : isEn
                              ? "On Active PC:"
                              : "현재 PC 판정:"}{" "}
                          <strong className="text-[var(--text)]">{ev.badge}</strong>
                        </span>
                        {item.matchesCurrentHw && (
                          <span className="font-bold text-[var(--ok)]">{samePcLabel}</span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-2.5 text-xs">
                    <button
                      type="button"
                      onClick={() => onOpenWorkbench(item.row, { subTab: "perf" })}
                      className="font-bold text-[var(--accent)] hover:underline"
                    >
                      {isEn ? "Compare vs Estimate →" : "이론 추정과 비교 →"}
                    </button>
                    <div className="flex items-center gap-2 text-3xs">
                      <button
                        type="button"
                        onClick={() => onAddCompare(item.row)}
                        className="font-semibold text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        {isEn ? "Compare" : "비교"}
                      </button>
                      {safeUrl && (
                        <a
                          href={top.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[var(--muted)] hover:text-[var(--accent)]"
                        >
                          {isEn ? "Post ↗" : "원글 ↗"}
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. UNIFIED ARCHIVE & STORAGE DISTRIBUTION (Bottom, Neutral Colors, Merged Sheet Details) */}
      <section className="ark-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-[var(--text)]">
              {isEn
                ? `Full Archive Overview (${stats.totalItems} Items · ${fmtTB(stats.totalOrigGb)} TB)`
                : `전체 아카이브 용량 · 분포 (${stats.totalItems}종 · ${fmtTB(stats.totalOrigGb)} TB)`}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {isEn
                ? `OS ≈ ${fmtTiB(stats.totalOrigGb)} TiB · Click any bar to filter the catalog.`
                : `OS 표기 ≈ ${fmtTiB(stats.totalOrigGb)} TiB (10진법 1 TB = 1,000 GB 실측) · 막대를 누르면 해당 카탈로그로 이동합니다.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-3xs font-bold">
              <button
                type="button"
                onClick={() => setDistUnit("gb")}
                className={`rounded-md px-2.5 py-1 ${
                  distUnit === "gb" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                }`}
              >
                {isEn ? "Storage (TB)" : "원본 용량"}
              </button>
              <button
                type="button"
                onClick={() => setDistUnit("count")}
                className={`rounded-md px-2.5 py-1 ${
                  distUnit === "count" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                }`}
              >
                {isEn ? "Count" : "항목 수"}
              </button>
            </div>
            <a
              href={`${base}${xlsxName}`}
              download
              className="min-h-[30px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-3xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              {isEn ? "Master Excel ↓" : "정본 Excel ↓"}
            </a>
          </div>
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-2">
          <div className="space-y-2">
            <div className="text-xs font-extrabold text-[var(--muted)]">
              {isEn ? `By Sheet (${sheets.length})` : `시트별 분포 (${sheets.length}개)`}
            </div>
            {sheetMetrics.map(({ sheet, count, gb, gbPct, countPct }) => {
              const pct = distUnit === "gb" ? gbPct : countPct;
              const pctTxt = pct > 0 && pct < 0.1 ? "<0.1%" : `${pct.toFixed(1)}%`;
              return (
                <button
                  key={sheet.key}
                  type="button"
                  onClick={() => onNavigate(sheet.key as SheetKey)}
                  className="block w-full rounded-lg p-1.5 text-left transition hover:bg-[var(--surface2)]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                    <span className="font-bold text-[var(--text)]">{tSheet(sheet.key, locale, "full")}</span>
                    <span className="font-mono text-3xs text-[var(--muted)]">
                      {distUnit === "gb"
                        ? gb < 1000
                          ? `${fmtGB(gb)} GB`
                          : `${fmtTB(gb)} TB`
                        : t("headerItemsCount", { n: count })}{" "}
                      · <strong className="text-[var(--text)]">{pctTxt}</strong>
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct.toFixed(2)}%`, minWidth: pct > 0 ? "4px" : "0", background: "var(--accent)" }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-extrabold text-[var(--muted)]">
              {isEn ? `By Modality (${modalityMetrics.length})` : `모달리티별 분포 (${modalityMetrics.length}개)`}
            </div>
            {modalityMetrics.map(({ mod, count, gb, gbPct, countPct }) => {
              const pct = distUnit === "gb" ? gbPct : countPct;
              const pctTxt = pct > 0 && pct < 0.1 ? "<0.1%" : `${pct.toFixed(1)}%`;
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => onNavigate("catalog", { mod })}
                  className="block w-full rounded-lg p-1.5 text-left transition hover:bg-[var(--surface2)]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                    <span className="font-bold text-[var(--text)]">{tMod(mod, locale)}</span>
                    <span className="font-mono text-3xs text-[var(--muted)]">
                      {distUnit === "gb"
                        ? gb < 1000
                          ? `${fmtGB(gb)} GB`
                          : `${fmtTB(gb)} TB`
                        : t("headerItemsCount", { n: count })}{" "}
                      · <strong className="text-[var(--text)]">{pctTxt}</strong>
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct.toFixed(2)}%`, minWidth: pct > 0 ? "4px" : "0", background: "var(--muted)" }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Sheet Storage Table (Eliminates Redundant Always-Open Table) */}
        <div className="mt-4 border-t border-[var(--border)]/70 pt-3">
          <button
            type="button"
            onClick={() => setShowSheetTable((v) => !v)}
            className="text-xs font-bold text-[var(--muted)] hover:text-[var(--accent)]"
          >
            {showSheetTable
              ? isEn
                ? "Hide Sheet TB/TiB Detail Table ▲"
                : "시트별 상세 용량표(TB·TiB) 접기 ▲"
              : isEn
                ? "Show Sheet TB/TiB Detail Table ▼"
                : "시트별 상세 용량표(TB·TiB) 보기 ▼"}
          </button>

          {showSheetTable && (
            <div className="mt-3 overflow-x-auto">
              <table className="ark-table w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                    <th scope="col" className="p-2.5">{isEn ? "Sheet" : "시트"}</th>
                    <th scope="col" className="p-2.5">{isEn ? "Domains" : "포함 도메인"}</th>
                    <th scope="col" className="p-2.5 text-right">{isEn ? "Items" : "종수"}</th>
                    <th scope="col" className="p-2.5 text-right">TB (10진법)</th>
                    <th scope="col" className="p-2.5 text-right">TiB (OS)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/70">
                  {sheets.map((s) => {
                    const gb = s.rows.reduce((acc, r) => acc + r.orig_gb, 0);
                    return (
                      <tr key={s.key} className="hover:bg-[var(--surface2)]/60">
                        <td className="p-2.5 font-bold">
                          <button
                            type="button"
                            onClick={() => onNavigate(s.key as SheetKey)}
                            className="text-left text-[var(--accent)] hover:underline"
                          >
                            {tSheet(s.key, locale, "full")}
                          </button>
                        </td>
                        <td className="p-2.5 text-[var(--muted)]">{tSheetDesc(s.key, s.desc, locale)}</td>
                        <td className="p-2.5 text-right font-semibold">{s.rows.length}</td>
                        <td className="p-2.5 text-right font-mono">{fmtTB(gb)} TB</td>
                        <td className="p-2.5 text-right font-mono text-[var(--muted)]">{fmtTiB(gb)} TiB</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
