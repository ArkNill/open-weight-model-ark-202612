import React, { useEffect, useMemo, useState } from "react";
import {
  buildBenchmarkedModelSummaries,
  isSafeCommunityUrl,
  isSafeHttpsUrl,
  loadCommunityBenchmarks,
  type CommunityBenchmarksV1,
} from "@core/communityBenchmarks";
import { tDomain, tMod, tRole, tSheet, tSheetDesc } from "@core/i18n";
import { activePresetId, calcNetSelectionPreview, fmtCtxK, fmtGB, fmtNum, fmtTB, fmtTiB, getHwBudget } from "@core/presets";
import type {
  CatalogRow,
  CatalogV3,
  EvalResult,
  HwSource,
  HwSpec,
  Modality,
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
  default: "예시 PC (기본값 · 자동 감지 없음)",
  saved: "저장한 내 PC (수동 선택)",
  shared: "공유 링크 PC 조건",
};

const HW_SOURCE_LABEL_EN: Record<HwSource, string> = {
  default: "Sample PC (Default · Zero Auto-Detection)",
  saved: "Saved My PC (Click-Selected)",
  shared: "Shared Link PC Spec",
};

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
  const hwSourceLabel = isEn ? HW_SOURCE_LABEL_EN[hwSource] : HW_SOURCE_LABEL_KO[hwSource];
  const [distUnit, setDistUnit] = useState<"gb" | "count">("gb");
  const [topMode, setTopMode] = useState<"recommended" | "largest">("recommended");
  const [showAllTop10, setShowAllTop10] = useState(false);
  const [showRationale, setShowRationale] = useState(false);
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

  const archCount = taxonomy ? Object.keys(taxonomy.archFamilies).length : 41;
  const engineCount = taxonomy ? Object.keys(taxonomy.engines).length : 13;
  const specCount = taxonomy ? Object.keys(taxonomy.specDecoders).length : 9;
  const attnCount = taxonomy ? Object.keys(taxonomy.attentionKernels).length : 10;

  const okPct = runnableCounts.total > 0 ? (runnableCounts.ok / runnableCounts.total) * 100 : 0;
  const fullPct = runnableCounts.total > 0 ? (runnableCounts.full / runnableCounts.total) * 100 : 0;
  const hybridPct = runnableCounts.total > 0 ? (runnableCounts.hybrid / runnableCounts.total) * 100 : 0;
  const nonRunnableCount = stats.totalItems - runnableCounts.total;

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
      .filter((r) => r.inf?.runnable)
      .map((r) => ({ r, ev: evalMap.get(r.id)! }))
      .filter((x) => Boolean(x.ev));
    const runnableOnly = evaluated.filter((x) => x.ev.status === "full" || x.ev.status === "hybrid");
    const pool = runnableOnly.length > 0 ? runnableOnly : evaluated;
    return pool
      .sort((a, b) => b.ev.rankScore - a.ev.rankScore || (b.r.inf.params_b || 0) - (a.r.inf.params_b || 0))
      .slice(0, 10);
  }, [allRows, evalMap]);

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
    <div className="space-y-4">
      {/* Answer-First Dashboard Row: Left ~60% PC Runnability + Right ~40% Archive & Quick Entry */}
      <div className="grid gap-3 lg:grid-cols-12">
        <section className="rounded-xl border border-[var(--accent)]/40 bg-[var(--surface)] p-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-[var(--surface2)] px-2.5 py-0.5 text-2xs font-bold text-[var(--muted)]">
              🖥️ {hwSourceLabel}
            </span>
            <button
              type="button"
              onClick={() => onNavigate("rec")}
              className="text-xs font-bold text-[var(--accent)] hover:underline"
            >
              {isEn ? "Switch PC · Compare diff →" : "PC 바꿔 보기 · diff 비교 →"}
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-baseline gap-2 tabular-nums">
            <span className="text-3xl font-extrabold text-[var(--accent)]">{runnableCounts.ok}</span>
            <span className="text-lg font-bold text-[var(--muted)]">
              {isEn ? `/ ${runnableCounts.total} evaluable models` : `/ ${runnableCounts.total}종 표준 구동 후보`}
            </span>
            <span className="badge b-ok">{okPct.toFixed(1)}%</span>
          </div>

          <div className="mt-1 text-xs text-[var(--muted)]">
            {budget.effectiveGpuLabel} · {isEn ? "Target Ctx" : "목표 문맥"}{" "}
            <strong>{fmtCtxK(Math.round(hw.ctx / 1024))}</strong>{" "}
            <span>
              {isEn
                ? `(+ ${nonRunnableCount} aux · LoRA · datasets separate)`
                : `(+ 보조·LoRA·데이터셋 ${nonRunnableCount}종 별도)`}
            </span>
          </div>

          {/* 3-segment proportional bar */}
          <div
            className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-[var(--surface2)]"
            role="img"
            aria-label={isEn ? "Standard runnability distribution" : "표준 구동 가능 분포"}
          >
            <div
              style={{ width: `${fullPct.toFixed(1)}%`, background: "var(--ok)" }}
              title={isEn ? `${t("sumFullCount")}: ${runnableCounts.full}` : `풀 VRAM ${runnableCounts.full}종`}
            />
            <div
              style={{ width: `${hybridPct.toFixed(1)}%`, background: "var(--warn)" }}
              title={isEn ? `${t("sumHybridCount")}: ${runnableCounts.hybrid}` : `하이브리드 ${runnableCounts.hybrid}종`}
            />
            {runnableCounts.over > 0 && (
              <div
                style={{ width: `${Math.max(0, 100 - fullPct - hybridPct).toFixed(1)}%`, background: "var(--err)", opacity: 0.45 }}
                title={isEn ? `${t("sumOverCount")}: ${runnableCounts.over}` : `초과 ${runnableCounts.over}종`}
              />
            )}
          </div>

          {/* Clickable Status Pills -> jump straight into Recommender with that filter */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
            <button
              type="button"
              onClick={() => onNavigate("rec", { fit: "full" })}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 font-bold hover:border-[var(--accent)]"
            >
              🟢 {isEn ? `${t("sumFullCount")} ${runnableCounts.full}` : `풀 VRAM ${runnableCounts.full}종`}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("rec", { fit: "hybrid" })}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 font-bold hover:border-[var(--accent)]"
            >
              🟡 {isEn ? `${t("sumHybridCount")} ${runnableCounts.hybrid}` : `하이브리드 ${runnableCounts.hybrid}종`}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("rec", { fit: "over" })}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 font-semibold text-[var(--muted)] hover:border-[var(--accent)]"
            >
              🔴 {isEn ? `${t("sumOverCount")} ${runnableCounts.over}` : `초과 ${runnableCounts.over}종`}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("rec", { fit: "runnable" })}
              className="ml-auto rounded-lg bg-[var(--accent)] px-3 py-1 font-bold text-[var(--on-accent)] hover:opacity-90"
            >
              {isEn ? `${t("sumQuickRec")} →` : "🛠️ 맞춤 추천 열기 →"}
            </button>
          </div>
        </section>

        <section className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:col-span-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--muted)]">
              <span>{t("sumHeroTitle")}</span>
              <span className="whitespace-nowrap text-[var(--ok)]">
                {isEn ? "🔒 100% Click-Based · Zero Probing" : "🔒 100% 클릭식 · 자동 스캔 0"}
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-extrabold">{t("headerItemsCount", { n: stats.totalItems })}</span>
              <span className="font-mono text-sm font-bold text-[var(--muted)]">
                {fmtTB(stats.totalOrigGb)} TB (OS ≈ {fmtTiB(stats.totalOrigGb)} TiB)
              </span>
            </div>
            <p className="mt-1 break-keep text-2xs text-[var(--muted)]">
              {isEn ? (
                <>
                  {archCount} families · {engineCount} engines · {specCount} spec decoders · {attnCount} attention
                  kernels · <span className="whitespace-nowrap">Decimal (1 TB = 1,000 GB)</span>
                </>
              ) : (
                <>
                  {archCount}패밀리 · {engineCount}엔진 · 투기적 디코딩 {specCount}종 · 어텐션 커널 {attnCount}종 ·{" "}
                  <span className="whitespace-nowrap">10진법(1 TB = 1,000 GB) 실측</span>
                </>
              )}
            </p>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-1.5 border-t border-[var(--border)] pt-3 text-xs sm:flex sm:flex-wrap">
            <button
              type="button"
              onClick={() => onNavigate("catalog")}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 font-bold hover:border-[var(--accent)]"
            >
              {isEn ? `📚 Browse All ${stats.totalItems}` : `📚 통합 ${stats.totalItems}종 탐색`}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("workbench")}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 font-bold hover:border-[var(--accent)]"
            >
              {isEn ? "🔬 Workbench" : "🔬 워크벤치"}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("roadmap")}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 font-bold hover:border-[var(--accent)]"
            >
              {isEn ? "🗺️ Roadmap" : "🗺️ 로드맵"}
            </button>
            <a
              href={`${base}${xlsxName}`}
              download
              className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 font-semibold hover:bg-[var(--surface2)]"
            >
              {isEn ? "📥 Master Excel" : "📥 정본 Excel"}
            </a>
          </div>
        </section>
      </div>

      {/* Synchronized Distribution Bars: Single GB <-> Count Toggle */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold">
              {isEn ? "📊 Distribution by Sheet & Modality" : "📊 시트별 · 모달리티별 분포"}
            </h2>
            <p className="text-2xs text-[var(--muted)]">
              {isEn
                ? "Click any bar to jump to the unified catalog with that filter applied. Compare original storage share vs. item count."
                : "막대를 클릭하면 해당 필터의 통합 카탈로그로 이동합니다. 원본 용량·항목 수 비중을 한 번에 비교할 수 있습니다."}
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDistUnit("gb")}
              aria-pressed={distUnit === "gb"}
              className={`rounded-md px-2.5 py-1 font-bold ${
                distUnit === "gb" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
              }`}
            >
              {isEn ? "Original Size (TB/GB)" : "원본 용량 (TB/GB)"}
            </button>
            <button
              type="button"
              onClick={() => setDistUnit("count")}
              aria-pressed={distUnit === "count"}
              className={`rounded-md px-2.5 py-1 font-bold ${
                distUnit === "count" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
              }`}
            >
              {isEn ? "Item Count" : "항목 수 (종)"}
            </button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="flex flex-col justify-between space-y-1.5">
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-[var(--muted)]">
                {isEn ? `By Sheet (${sheets.length} sheets)` : `시트별 분포 (${sheets.length}개 시트)`}
              </div>
              {sheetMetrics.map(({ sheet, count, gb, gbPct, countPct }) => {
                const pct = distUnit === "gb" ? gbPct : countPct;
                const pctTxt = pct > 0 && pct < 0.1 ? "<0.1%" : `${pct.toFixed(1)}%`;
                return (
                  <button
                    key={sheet.key}
                    type="button"
                    onClick={() => onNavigate(sheet.key as SheetKey)}
                    className="block w-full rounded-lg border border-transparent p-1.5 text-left transition hover:border-[var(--border)] hover:bg-[var(--surface2)]"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                      <span className="font-bold">
                        {sheet.icon} {tSheet(sheet.key, locale, "full")}
                      </span>
                      <span className="whitespace-nowrap font-mono text-2xs text-[var(--muted)]">
                        {distUnit === "gb"
                          ? `${gb < 1000 ? `${fmtGB(gb)} GB` : `${fmtTB(gb)} TB`}`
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
            <div className="mt-2 rounded-lg border border-[var(--border)]/70 bg-[var(--surface2)]/60 px-3 py-2 text-2xs leading-relaxed text-[var(--muted)]">
              {isEn ? (
                <>
                  Click any sheet or modality bar to open the unified catalog pre-filtered to that group.{" "}
                  <span className="whitespace-nowrap font-semibold text-[var(--text)]">
                    Total {stats.totalItems} items · {fmtTB(stats.totalOrigGb)} TB
                  </span>
                </>
              ) : (
                <>
                  시트 또는 모달리티 막대를 클릭하면 해당 필터가 적용된 통합 카탈로그로 바로 이동합니다.{" "}
                  <span className="whitespace-nowrap font-semibold text-[var(--text)]">
                    총 {stats.totalItems}종 · {fmtTB(stats.totalOrigGb)} TB
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-bold text-[var(--muted)]">
              {isEn
                ? `${t("sumModBreakdown")} (${modalityMetrics.length} modalities)`
                : `${t("sumModBreakdown")} (${modalityMetrics.length}개 모달리티)`}
            </div>
            {modalityMetrics.map(({ mod, count, gb, gbPct, countPct }) => {
              const pct = distUnit === "gb" ? gbPct : countPct;
              const pctTxt = pct > 0 && pct < 0.1 ? "<0.1%" : `${pct.toFixed(1)}%`;
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => onNavigate("catalog", { mod })}
                  className="block w-full rounded-lg border border-transparent p-1.5 text-left transition hover:border-[var(--border)] hover:bg-[var(--surface2)]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                    <span className="font-bold">{tMod(mod, locale)}</span>
                    <span className="whitespace-nowrap font-mono text-2xs text-[var(--muted)]">
                      {distUnit === "gb"
                        ? `${gb < 1000 ? `${fmtGB(gb)} GB` : `${fmtTB(gb)} TB`}`
                        : t("headerItemsCount", { n: count })}{" "}
                      · <strong className="text-[var(--text)]">{pctTxt}</strong>
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct.toFixed(2)}%`, minWidth: pct > 0 ? "4px" : "0", background: "var(--ok)" }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Community Measured Benchmark Spotlight (ArcaLive AI Homelab) */}
      {benchData && benchmarkedModels.length > 0 && (
        <section className="rounded-xl border border-[var(--accent)]/40 bg-[var(--surface)] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold">
                <span>
                  {isEn
                    ? `📊 Community-Measured Spotlight (${benchmarkedModels.length} Models · ${benchData.entries.length} Runs)`
                    : `📊 챈 실측 벤치마크 검증 대표 모델 (${benchmarkedModels.length}종 · 실측 ${benchData.entries.length}건)`}
                </span>
                <span className="badge b-nat">
                  {isEn ? benchData.source.community : benchData.source.communityKo}
                </span>
              </h2>
              <p className="mt-0.5 text-2xs text-[var(--muted)]">
                {isEn
                  ? "Models with real single-stream (c=1) tok/s measurements linked to original posts. Click any card to compare Roofline vs. measured speed in Workbench."
                  : "단일 스트림(c=1) 실측 tok/s가 확인된 대표 모델입니다. 카드를 누르면 워크벤치에서 이론 추정치와 챈 실측 원글을 바로 비교할 수 있습니다."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-2xs">
              {benchmarkedModels.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllBenchModels((v) => !v)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 font-bold hover:border-[var(--accent)]"
                >
                  {showAllBenchModels
                    ? isEn
                      ? "Show Top 6 ▴"
                      : "대표 6종만 보기 ▴"
                    : isEn
                      ? `Show All ${benchmarkedModels.length} ▾`
                      : `전체 ${benchmarkedModels.length}종 보기 ▾`}
                </button>
              )}
              {isSafeHttpsUrl(benchData.source.optOutUrl) && (
                <a
                  href={benchData.source.optOutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1 font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
                >
                  {isEn ? "Submit / Opt-out ↗" : "실측 제보·옵트아웃 ↗"}
                </a>
              )}
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {(showAllBenchModels ? benchmarkedModels : benchmarkedModels.slice(0, 6)).map((item) => {
              const ev = evalMap.get(item.row.id);
              const top = item.topEntry;
              const engName = taxonomy?.engines[top.engineId]?.name || top.engineId;
              const safeUrl = isSafeCommunityUrl(top.sourceUrl);
              return (
                <div
                  key={item.row.id}
                  className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface2)]/55 p-3 transition hover:border-[var(--accent)]"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(item.row, { subTab: "perf" })}
                        className="text-left text-xs font-extrabold hover:text-[var(--accent)]"
                      >
                        {item.row.model}
                      </button>
                      <span className="badge b-custom shrink-0 tabular-nums">
                        {isEn ? `${item.count} run${item.count > 1 ? "s" : ""}` : `실측 ${item.count}건`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 text-3xs">
                      <ModBadge mod={item.row.mod} />
                      {ev && (
                        <span
                          className={`badge ${
                            ev.status === "full" ? "b-ok" : ev.status === "hybrid" ? "b-warn" : "b-err"
                          }`}
                        >
                          {ev.badge}
                        </span>
                      )}
                      {item.matchesCurrentHw && (
                        <span className="badge b-ok">
                          {isEn ? "🎯 Same PC" : "🎯 내 PC 일치"}
                        </span>
                      )}
                    </div>

                    <div className="rounded-lg border border-[var(--border)]/70 bg-[var(--surface)] px-2.5 py-1.5 text-2xs tabular-nums">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold text-[var(--text)]">{top.hwLabel}</span>
                        {top.decodeTps !== null && (
                          <span className="font-mono font-extrabold text-[var(--ok)]">
                            ⚡ {fmtNum(top.decodeTps, 1)} tok/s
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-3xs text-[var(--muted)]">
                        {engName} · {top.quant}
                        {top.contextK ? ` · ${top.contextK}K` : ""}
                        {(isEn ? top.summaryEn : top.summaryKo) ? ` · ${isEn ? top.summaryEn : top.summaryKo}` : ""}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-[var(--border)]/60 pt-2 text-2xs">
                    <button
                      type="button"
                      onClick={() => onOpenWorkbench(item.row, { subTab: "perf" })}
                      className="rounded-md bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)] hover:opacity-90"
                    >
                      {isEn ? "🔬 Compare in WB" : "🔬 실측 비교 열기"}
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onAddCompare(item.row)}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-semibold hover:border-[var(--accent)]"
                        title={isEn ? "Add to VS Compare" : "VS 비교 추가"}
                      >
                        ⚖️
                      </button>
                      {safeUrl && (
                        <a
                          href={top.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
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

      {/* Top 10 Quick Entry (Recommended / Largest) with Net-Increment HDD Preview */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-extrabold">
              {topMode === "recommended"
                ? isEn
                  ? "🏆 Top 10 Recommended for Active PC"
                  : "🏆 현재 PC 추천 Top 10"
                : isEn
                  ? "💾 Top 10 Largest Original Weights"
                  : "💾 대용량 원본 상위 10종"}
            </h2>
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-2xs">
              <button
                type="button"
                onClick={() => setTopMode("recommended")}
                aria-pressed={topMode === "recommended"}
                className={`rounded px-2 py-0.5 font-bold ${
                  topMode === "recommended" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                }`}
              >
                {isEn ? "PC Top 10" : "PC 추천 Top 10"}
              </button>
              <button
                type="button"
                onClick={() => setTopMode("largest")}
                aria-pressed={topMode === "largest"}
                className={`rounded px-2 py-0.5 font-bold ${
                  topMode === "largest" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                }`}
              >
                {isEn ? "Largest Top 10" : "대용량 Top 10"}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowRationale((v) => !v)}
              aria-pressed={showRationale}
              className={`rounded-lg border px-2 py-0.5 text-2xs font-bold transition ${
                showRationale
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
              }`}
            >
              {isEn ? "? Ranking Basis" : "? 추천 근거"}
            </button>
          </div>

          <button
            type="button"
            disabled={top10Preview.newCount === 0}
            onClick={() => onSelectBatch(top10Preview.newIds)}
            className="rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)] hover:opacity-90 disabled:opacity-40 tabular-nums"
          >
            {top10Preview.newCount === 0
              ? isEn
                ? `✅ All ${activeTop10.length} added`
                : `✅ ${activeTop10.length}종 모두 담김`
              : isEn
                ? `+ Add ${top10Preview.newCount} (+${fmtTB(top10Preview.addedGb)} TB → ${
                    top10Preview.afterBudget.isOver
                      ? `⛔ ${Math.abs(top10Preview.afterBudget.remainingTb).toFixed(2)} TB over`
                      : `${top10Preview.afterBudget.remainingTb.toFixed(2)} TB left`
                  })`
                : `+ ${top10Preview.newCount}종 담기 (+${fmtTB(top10Preview.addedGb)} TB → ${
                    top10Preview.afterBudget.isOver
                      ? `⛔ ${Math.abs(top10Preview.afterBudget.remainingTb).toFixed(2)} TB 초과`
                      : `${top10Preview.afterBudget.remainingTb.toFixed(2)} TB 남음`
                  })`}
          </button>
        </div>

        {showRationale && (
          <div className="mb-2.5 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)]/50 px-3 py-1.5 text-2xs leading-relaxed text-[var(--muted)]">
            <strong className="text-[var(--text)]">
              {topMode === "recommended"
                ? isEn
                  ? "Ranking criteria:"
                  : "추천 점수 기준:"
                : isEn
                  ? "Largest-size sort:"
                  : "대용량 정렬 기준:"}
            </strong>{" "}
            {topMode === "recommended"
              ? isEn
                ? "Prioritizes full-VRAM fit on your active PC, combined with quantization quality tier and flagship weight. Click a domain chip on any row to jump directly to PC Matcher."
                : "현재 PC 기준 풀 VRAM 상주 우선 + 양자화 품질 등급 + 주요 티어 가중치 합산 순입니다. 각 행의 도메인 칩을 누르면 맞춤 추천으로 바로 이동합니다."
              : isEn
                ? "Top 10 items sorted descending by original weight size (GB). Runnable models show ranking rationale and matcher links; aux/dataset rows link to the catalog."
                : "원본 파일 용량(GB) 내림차순 상위 10종입니다. 단독 구동 모델은 추천 근거·도메인 이동을, 보조·데이터셋 항목은 카탈로그 보기를 제공합니다."}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="ark-table w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                <th scope="col" className="p-2">{isEn ? "Add" : "담기"}</th>
                <th scope="col" className="p-2">#</th>
                <th scope="col" className="p-2">{t("modelName")}</th>
                <th scope="col" className="p-2">{isEn ? "PC Fit" : "내 PC 판정"}</th>
                <th scope="col" className="p-2">{isEn ? "Recommended Quant · Engine" : "추천 양자화 · 엔진"}</th>
                <th scope="col" className="p-2 text-right">{isEn ? "Orig GB" : "원본 GB"}</th>
                <th scope="col" className="p-2">{isEn ? "Analyze" : "분석"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {visibleTop.map(({ r, ev }, idx) => {
                const primaryDom = r.inf?.domains?.[0];
                const domainChipLabel =
                  (primaryDom && tDomain(primaryDom, locale)) || r.cat || (isEn ? "PC Matcher" : "맞춤 추천");
                const recFitTarget: RecFitFilter =
                  ev?.status === "full"
                    ? "full"
                    : ev?.status === "hybrid"
                      ? "hybrid"
                      : ev?.status === "over"
                        ? "over"
                        : "runnable";
                const roleEn = isEn && r.inf?.role ? tRole(r.inf.role, "en") : "";
                return (
                  <tr key={r.id} className="hover:bg-[var(--surface2)]">
                    <td className="p-2">
                      <input
                        type="checkbox"
                        aria-label={isEn ? `Select ${r.model} for basket` : `${r.model} 보관함 선택`}
                        checked={selected.has(r.id)}
                        onChange={() => onToggleSelect(r.id)}
                      />
                    </td>
                    <td className="p-2 font-mono text-[var(--muted)]">{idx + 1}</td>
                    <td className="p-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {r.inf?.runnable ? (
                          <button
                            type="button"
                            onClick={() => onOpenWorkbench(r)}
                            className="text-left font-bold hover:text-[var(--accent)]"
                          >
                            {r.model}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openInCatalog(r)}
                            className="text-left font-bold hover:text-[var(--accent)] hover:underline"
                          >
                            {r.model}
                          </button>
                        )}
                        <ModBadge mod={r.mod} />
                      </div>
                      <div className="text-2xs text-[var(--muted)]">
                        {roleEn ? `${roleEn} · ` : ""}
                        {r.cat} · {r.sub}
                      </div>
                      {showRationale && r.inf?.runnable && ev && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-2xs">
                          {ev.tip && <span className="break-keep text-[var(--text)]">💡 {ev.tip}</span>}
                          <button
                            type="button"
                            onClick={() => onNavigate("rec", { fit: recFitTarget, focusId: r.id })}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-3xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                          >
                            {domainChipLabel} →
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="p-2 font-bold whitespace-nowrap">
                      {r.inf?.runnable ? ev.badge : isEn ? "Aux / Data" : "보조/데이터"}
                    </td>
                    <td className="p-2">
                      {r.inf?.runnable ? (
                        <>
                          <div className="font-semibold">{ev.quant}</div>
                          <div className="text-2xs text-[var(--muted)]">{ev.eng.primary}</div>
                        </>
                      ) : (
                        <span className="text-[var(--muted)]">-</span>
                      )}
                    </td>
                    <td className="p-2 text-right font-mono font-bold tabular-nums">{fmtGB(r.orig_gb, r.sheetKey === "s4")}</td>
                    <td className="p-2 whitespace-nowrap">
                      {r.inf?.runnable ? (
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenWorkbench(r)}
                            className="rounded-md bg-[var(--accent)] px-2 py-1 font-semibold text-[var(--on-accent)]"
                            aria-label={isEn ? `Analyze ${r.model} in Workbench` : `${r.model} 워크벤치`}
                          >
                            🔬
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddCompare(r)}
                            className="rounded-md border border-[var(--border)] px-2 py-1 font-semibold"
                            aria-label={isEn ? `Add ${r.model} to VS Compare` : `${r.model} VS 비교 추가`}
                          >
                            ⚖️
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openInCatalog(r)}
                          className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)]"
                          aria-label={isEn ? `View ${r.model} in Catalog` : `${r.model} 카탈로그에서 보기`}
                        >
                          {isEn ? "📚 View" : "📚 보기"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {activeTop10.length > 5 && (
          <div className="mt-2.5 flex justify-center">
            <button
              type="button"
              onClick={() => setShowAllTop10((v) => !v)}
              aria-expanded={showAllTop10}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-semibold hover:border-[var(--accent)]"
            >
              {showAllTop10
                ? isEn
                  ? "Show Top 5 only ▴"
                  : "상위 5개만 접기 ▴"
                : isEn
                  ? "Show remaining 5 (Full Top 10) ▾"
                  : "나머지 5개 더 보기 (Top 10 전체) ▾"}
            </button>
          </div>
        )}
      </section>

      {/* Sheet Breakdown Table + Decimal vs TiB Guide */}
      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="border-b border-[var(--border)] px-3.5 py-2.5 text-xs font-extrabold">
          📦 {t("sumSheetBreakdown")}
        </div>
        <table className="ark-table w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-xs text-[var(--muted)]">
              <th scope="col" className="whitespace-nowrap p-3">{isEn ? "Sheet" : "시트"}</th>
              <th scope="col" className="p-3">{isEn ? "Included Domains" : "포함 도메인"}</th>
              <th scope="col" className="whitespace-nowrap p-3 text-right">{isEn ? "Items" : "종수"}</th>
              <th scope="col" className="whitespace-nowrap p-3 text-right">{isEn ? "Original (GB)" : "원본 용량 (GB)"}</th>
              <th scope="col" className="whitespace-nowrap p-3 text-right">{isEn ? "TB (Decimal)" : "TB (10진법)"}</th>
              <th scope="col" className="whitespace-nowrap p-3 text-right">{isEn ? "TiB (OS Binary)" : "TiB (OS 표기)"}</th>
              <th scope="col" className="whitespace-nowrap p-3 text-right">{isEn ? "Selected" : "선택됨"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] tabular-nums">
            {sheets.map((s) => {
              const gb = s.rows.reduce((acc, r) => acc + r.orig_gb, 0);
              const selCnt = s.rows.filter((r) => selected.has(r.id)).length;
              return (
                <tr key={s.key} className="hover:bg-[var(--surface2)]">
                  <td className="p-3 font-bold break-keep">
                    <button
                      type="button"
                      onClick={() => onNavigate(s.key as SheetKey)}
                      className="text-left hover:text-[var(--accent)] hover:underline"
                    >
                      {s.icon} {tSheet(s.key, locale, "full")}
                    </button>
                  </td>
                  <td className="p-3 text-xs text-[var(--muted)]">{tSheetDesc(s.key, s.desc, locale)}</td>
                  <td className="whitespace-nowrap p-3 text-right font-semibold">
                    {isEn ? s.rows.length : `${s.rows.length}종`}
                  </td>
                  <td className="whitespace-nowrap p-3 text-right font-mono">{fmtGB(gb)}</td>
                  <td className="whitespace-nowrap p-3 text-right font-mono">{fmtTB(gb)} TB</td>
                  <td className="whitespace-nowrap p-3 text-right font-mono text-[var(--muted)]">{fmtTiB(gb)} TiB</td>
                  <td className="whitespace-nowrap p-3 text-right text-xs">
                    {selCnt > 0 ? (isEn ? `✅ ${selCnt}` : `✅ ${selCnt}종`) : "-"}
                  </td>
                </tr>
              );
            })}
            <tr className="bg-[var(--surface2)]/60 font-bold">
              <td className="whitespace-nowrap p-3">{isEn ? "Grand Total" : "전체 합계"}</td>
              <td className="p-3 text-xs font-normal text-[var(--muted)]">
                {isEn
                  ? "Decimal HDD spec (1 TB = 1,000 GB) vs Binary OS/Windows display (TiB)"
                  : "10진법 HDD 스펙 기준 vs 2진법 OS/Windows 표기"}
              </td>
              <td className="whitespace-nowrap p-3 text-right">
                {isEn ? stats.totalItems : `${stats.totalItems}종`}
              </td>
              <td className="whitespace-nowrap p-3 text-right font-mono">{fmtGB(stats.totalOrigGb)}</td>
              <td className="whitespace-nowrap p-3 text-right font-mono">{fmtTB(stats.totalOrigGb)} TB</td>
              <td className="whitespace-nowrap p-3 text-right font-mono text-[var(--muted)]">{fmtTiB(stats.totalOrigGb)} TiB</td>
              <td className="whitespace-nowrap p-3 text-right text-xs">
                {selected.size > 0 ? (isEn ? `✅ ${selected.size}` : `✅ ${selected.size}종`) : "-"}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)]/60 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--muted)]">
        {isEn ? (
          <>
            <strong className="text-[var(--text)]">💡 Storage Unit Guide (Decimal TB vs OS/Windows TiB):</strong> All
            original weight totals in the Ark use <strong>decimal units (1 TB = 1,000 GB)</strong>, matching HDD
            manufacturer specs. For example, a <strong>24 TB HDD</strong> shows up in Windows Explorer as{" "}
            <strong>~21.8 TB (21.83 TiB)</strong> in binary units—and downloaded model folders scale down by the exact
            same ~9.1% ratio. Enter your <strong>rated HDD capacity directly</strong> (e.g. 24 TB, or 23–23.5 TB for
            filesystem overhead) in the top Basket calculator.
          </>
        ) : (
          <>
            <strong className="text-[var(--text)]">💡 용량 단위 안내 (10진법 TB vs Windows/OS 표기 TiB):</strong>{" "}
            방주의 모든 원본 보관 용량은 HDD 제조사 스펙과 동일한 <strong>10진법(1 TB = 1,000 GB)</strong>입니다.
            예를 들어 <strong>24 TB HDD</strong>는 Windows 탐색기에서 2진법 환산치인 <strong>약 21.8 TB(21.83 TiB)</strong>로 표시되지만,
            다운로드한 모델 폴더도 똑같이 ~9.1% 작게 표시되므로 상단 보관함 계산기에는 <strong>HDD 스펙 그대로(예: 24 TB, 파일시스템 여유 고려 23~23.5 TB)</strong> 입력해 비교하시면 됩니다.
          </>
        )}
      </div>
    </div>
  );
};
