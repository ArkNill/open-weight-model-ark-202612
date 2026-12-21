import React, { useEffect, useMemo, useState } from "react";
import { buildWorkbenchCommands } from "@core/commands";
import { buildRecommendedStacks, diffHwCandidates, meetsTargetContext, resolveWorkbenchConfig } from "@core/engine";
import { estimatePerformance } from "@core/perf";
import {
  CTX_OPTS,
  DOMAIN_OPTS,
  GPU_CNT_OPTS,
  HW_PRESET_BY_ID,
  HW_PRESETS,
  MODE_OPTS,
  PLATFORMS,
  PLAT_BY_ID,
  PRESET_GROUPS,
  RAM_OPTS,
  VRAM_OPTS,
  activePresetId,
  calcNetSelectionPreview,
  fmtCtxK,
  fmtGB,
  fmtRam,
  getHwBudget,
  matchRowSearch,
} from "@core/presets";
import type { CatalogRow, EvalResult, HwSource, HwSpec, TaxonomyV3 } from "@core/types";
import { ModBadge } from "@components/Badges";

interface Props {
  allRows: CatalogRow[];
  hw: HwSpec;
  hwSource: HwSource;
  taxonomy: TaxonomyV3;
  evalMap: Map<string, EvalResult>;
  selected: Set<string>;
  selGb: number;
  targetTb: number;
  initialFitFilter?: "runnable" | "full" | "hybrid" | "all";
  focusRowId?: string | null;
  onClearFocusRow?: () => void;
  onChangeHw: (hw: HwSpec) => void;
  onToggleSelect: (id: string) => void;
  onSelectBatch: (ids: string[]) => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onAddCompare: (row: CatalogRow) => void;
  onNotify?: (msg: string) => void;
}

const QUICK_PRESET_IDS = ["rtx24", "rtx5090", "mac128"] as const;

export const RecommenderView: React.FC<Props> = ({
  allRows,
  hw,
  hwSource,
  taxonomy,
  evalMap,
  selected,
  selGb,
  targetTb,
  initialFitFilter = "runnable",
  focusRowId,
  onClearFocusRow,
  onChangeHw,
  onToggleSelect,
  onSelectBatch,
  onOpenWorkbench,
  onAddCompare,
  onNotify,
}) => {
  const [domSet, setDomSet] = useState<Set<string>>(() => new Set(["all"]));
  const [fitFilter, setFitFilter] = useState<"runnable" | "full" | "hybrid" | "all">(initialFitFilter);
  const [ctxOnly, setCtxOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(120);
  const [showAllPresets, setShowAllPresets] = useState(false);
  const [showStacks, setShowStacks] = useState(true);
  const [showMobileDomains, setShowMobileDomains] = useState(false);
  const [showAllDiffLost, setShowAllDiffLost] = useState(false);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(focusRowId || null);

  // Wave 2 Killer UX #1: Non-destructive What-If PC Comparison Diff
  const [whatIfPresetId, setWhatIfPresetId] = useState<string>("");

  useEffect(() => {
    setFitFilter(initialFitFilter);
  }, [initialFitFilter]);

  useEffect(() => {
    setVisibleCount(120);
  }, [fitFilter, domSet, ctxOnly, search, hw]);

  // Restore focus/highlight when returning via browser Back
  useEffect(() => {
    if (!focusRowId) return;
    setSelectedRowId(focusRowId);
    const el = document.getElementById(`rec-row-${focusRowId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const timer = window.setTimeout(() => onClearFocusRow?.(), 2600);
      return () => window.clearTimeout(timer);
    }
  }, [focusRowId, onClearFocusRow]);

  const curPid = activePresetId(hw);
  const platInfo = PLAT_BY_ID[hw.plat];
  const budget = getHwBudget(hw);

  const toggleDom = (id: string) => {
    setDomSet((prev) => {
      if (id === "all") return new Set(["all"]);
      const next = new Set(prev);
      next.delete("all");
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next.size === 0 ? new Set(["all"]) : next;
    });
  };

  const whatIfPreset = whatIfPresetId ? HW_PRESET_BY_ID[whatIfPresetId] : null;
  const hwDiff = useMemo(() => {
    if (!whatIfPreset) return null;
    return diffHwCandidates(allRows, hw, whatIfPreset.hw, taxonomy, evalMap);
  }, [allRows, hw, whatIfPreset, taxonomy, evalMap]);

  const stacks = useMemo(() => buildRecommendedStacks(allRows, hw, domSet, taxonomy), [allRows, hw, domSet, taxonomy]);

  const scopedRows = useMemo(() => {
    const q = search.trim();
    return allRows
      .filter((r) => r.inf?.runnable)
      .filter((r) => {
        if (!domSet.has("all")) {
          const rDoms = r.inf.domains || [];
          if (!rDoms.some((d) => domSet.has(d))) return false;
        }
        if (q && matchRowSearch(r, q) === 0) return false;
        return true;
      })
      .map((r) => ({ r, ev: evalMap.get(r.id)! }))
      .filter(({ r, ev }) => {
        if (!ev) return false;
        if (ctxOnly && !meetsTargetContext(ev, hw.ctx, r.inf.role)) return false;
        return true;
      })
      .sort((a, b) => b.ev.rankScore - a.ev.rankScore || (b.r.inf.params_b || 0) - (a.r.inf.params_b || 0));
  }, [allRows, evalMap, domSet, search, ctxOnly, hw.ctx]);

  const counts = useMemo(() => {
    let full = 0;
    let hybrid = 0;
    for (const { ev } of scopedRows) {
      if (ev.status === "full") full++;
      else if (ev.status === "hybrid") hybrid++;
    }
    return { all: scopedRows.length, runnable: full + hybrid, full, hybrid };
  }, [scopedRows]);

  const evalRows = useMemo(() => {
    return scopedRows.filter(({ ev }) => {
      if (fitFilter === "runnable" && ev.status !== "full" && ev.status !== "hybrid") return false;
      if (fitFilter === "full" && ev.status !== "full") return false;
      if (fitFilter === "hybrid" && ev.status !== "hybrid") return false;
      return true;
    });
  }, [scopedRows, fitFilter]);

  const shownRows = useMemo(() => evalRows.slice(0, visibleCount), [evalRows, visibleCount]);

  return (
    <div className="space-y-4">
      {/* Compact Click-Based Hardware Selector + What-If Diff Preview */}
      <section className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="break-keep text-base font-extrabold">🛠️ 내 PC 맞춤 추천 (100% 클릭 선택식 · 자동 스캔 없음)</h2>
            <p className="text-xs text-[var(--muted)]">
              {hwSource === "default" ? "예시 PC" : hwSource === "shared" ? "공유 조건" : "저장한 PC"}:{" "}
              <strong className="text-[var(--text)]">{budget.effectiveGpuLabel}</strong> · 목표 문맥{" "}
              <strong>{fmtCtxK(Math.round(hw.ctx / 1024))}</strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="badge b-ok">🔒 프라이버시 로컬 연산</span>
            <button
              type="button"
              onClick={() => setShowAllPresets((v) => !v)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-bold hover:border-[var(--accent)]"
            >
              {showAllPresets ? "세부·25프리셋 접기 ▴" : "전체 25프리셋 · 세부 편집 ▾"}
            </button>
          </div>
        </div>

        {/* Top 3 Quick Presets + What-If PC Upgrade Diff Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-[var(--muted)]">빠른 선택:</span>
            {QUICK_PRESET_IDS.map((pid) => {
              const p = HW_PRESET_BY_ID[pid];
              if (!p) return null;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onChangeHw({ ...p.hw });
                    setWhatIfPresetId("");
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    curPid === p.id
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                  }`}
                >
                  {p.label} <span className="opacity-75">({fmtCtxK(Math.round(p.hw.ctx / 1024))})</span>
                </button>
              );
            })}
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-xs">
            <span className="font-bold text-[var(--muted)]">🔄 바꾸면 더 되는 모델:</span>
            <select
              value={whatIfPresetId}
              onChange={(e) => setWhatIfPresetId(e.target.value)}
              className="min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs"
              aria-label="가상 업그레이드 PC 비교 선택"
            >
              <option value="">비교할 PC 선택 (적용 전 미리보기)...</option>
              {HW_PRESETS.filter((p) => p.id !== curPid).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.sub})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Killer UX #1: Live Non-Destructive HW Diff Panel */}
        {whatIfPreset && hwDiff && (
          <div className="space-y-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/50 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 tabular-nums">
                <strong className="text-[var(--text)]">🔍 '{whatIfPreset.label}'로 바꾸면?</strong>
                <span className="badge b-nat">
                  구동 후보 {hwDiff.baseCounts.ok} → {hwDiff.candCounts.ok}종 ({hwDiff.candCounts.ok - hwDiff.baseCounts.ok >= 0 ? "+" : ""}
                  {hwDiff.candCounts.ok - hwDiff.baseCounts.ok})
                </span>
                {hwDiff.newlyRunnable.length > 0 && (
                  <span className="badge b-ok">✨ 새로 가능 +{hwDiff.newlyRunnable.length}종</span>
                )}
                {hwDiff.upgradedToFull.length > 0 && (
                  <span className="badge b-nat">⚡ 혼합→풀 승격 +{hwDiff.upgradedToFull.length}종</span>
                )}
                {hwDiff.lostRunnable.length > 0 && (
                  <span className="badge b-err">⛔ 제외 -{hwDiff.lostRunnable.length}종</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onChangeHw({ ...whatIfPreset.hw });
                    setWhatIfPresetId("");
                  }}
                  className="rounded-lg bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)] hover:opacity-90"
                >
                  이 PC로 적용
                </button>
                <button
                  type="button"
                  onClick={() => setWhatIfPresetId("")}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-semibold"
                >
                  닫기
                </button>
              </div>
            </div>

            {hwDiff.newlyRunnable.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-2xs font-bold text-[var(--ok)]">새로 구동 가능:</span>
                {hwDiff.newlyRunnable.slice(0, 12).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onOpenWorkbench(r)}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-2xs font-semibold hover:border-[var(--accent)]"
                  >
                    + {r.model}
                  </button>
                ))}
                {hwDiff.newlyRunnable.length > 12 && (
                  <span className="text-2xs text-[var(--muted)]">외 {hwDiff.newlyRunnable.length - 12}종</span>
                )}
              </div>
            )}

            {hwDiff.upgradedToFull.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-2xs font-bold text-[var(--accent)]">풀 VRAM 승격:</span>
                {hwDiff.upgradedToFull.slice(0, 8).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onOpenWorkbench(r)}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-2xs font-semibold hover:border-[var(--accent)]"
                  >
                    ↑ {r.model}
                  </button>
                ))}
                {hwDiff.upgradedToFull.length > 8 && (
                  <span className="text-2xs text-[var(--muted)]">외 {hwDiff.upgradedToFull.length - 8}종</span>
                )}
              </div>
            )}

            {hwDiff.lostRunnable.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-2xs font-bold text-[var(--err)]">제외되는 모델 ({hwDiff.lostRunnable.length}종):</span>
                {(showAllDiffLost ? hwDiff.lostRunnable : hwDiff.lostRunnable.slice(0, 8)).map((r) => (
                  <span
                    key={r.id}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-2xs text-[var(--muted)]"
                  >
                    - {r.model}
                  </span>
                ))}
                {hwDiff.lostRunnable.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllDiffLost((v) => !v)}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                  >
                    {showAllDiffLost ? "접기 ▴" : `외 ${hwDiff.lostRunnable.length - 8}종 모두 보기 ▾`}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Full 25 Presets & Custom Hardware Controls */}
        {showAllPresets && (
          <div className="space-y-3 border-t border-[var(--border)] pt-3">
            <div className="space-y-2">
              {PRESET_GROUPS.map((grp) => (
                <div key={grp.id} className="grid items-start gap-1.5 sm:grid-cols-[9.5rem_1fr]">
                  <span className="pt-1 text-xs font-bold text-[var(--muted)]">{grp.label}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {HW_PRESETS.filter((p) => p.grp === grp.id).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onChangeHw({ ...p.hw })}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                          curPid === p.id
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid gap-2 border-t border-[var(--border)] pt-3 text-xs sm:grid-cols-2 lg:grid-cols-6">
              <label className="flex flex-col gap-1">
                <span className="font-bold text-[var(--muted)]">플랫폼</span>
                <select
                  value={hw.plat}
                  onChange={(e) => onChangeHw({ ...hw, plat: e.target.value as HwSpec["plat"] })}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                >
                  {PLATFORMS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.short}
                    </option>
                  ))}
                </select>
              </label>

              {!platInfo.unified && !platInfo.cpuOnly && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="font-bold text-[var(--muted)]">GPU당 VRAM</span>
                    <select
                      value={hw.vram}
                      onChange={(e) => onChangeHw({ ...hw, vram: Number(e.target.value) })}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                    >
                      {VRAM_OPTS.map((v) => (
                        <option key={v} value={v}>
                          {v} GB
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-bold text-[var(--muted)]">GPU 개수</span>
                    <select
                      value={hw.gpus}
                      onChange={(e) => onChangeHw({ ...hw, gpus: Number(e.target.value) })}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                    >
                      {GPU_CNT_OPTS.map((g) => (
                        <option key={g} value={g}>
                          {g}× GPU
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}

              <label className="flex flex-col gap-1">
                <span className="font-bold text-[var(--muted)]">{platInfo.unified ? "통합 메모리" : "시스템 RAM"}</span>
                <select
                  value={hw.ram}
                  onChange={(e) => onChangeHw({ ...hw, ram: Number(e.target.value) })}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                >
                  {RAM_OPTS.map((r) => (
                    <option key={r} value={r}>
                      {fmtRam(r)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-bold text-[var(--muted)]">목표 컨텍스트</span>
                <select
                  value={hw.ctx}
                  onChange={(e) => onChangeHw({ ...hw, ctx: Number(e.target.value) })}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                >
                  {CTX_OPTS.map((c) => (
                    <option key={c.v} value={c.v}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-bold text-[var(--muted)]">추천 성향</span>
                <select
                  value={hw.mode}
                  onChange={(e) => onChangeHw({ ...hw, mode: e.target.value as HwSpec["mode"] })}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                >
                  {MODE_OPTS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        )}

        {/* Domain Filter Pills (collapsible on mobile so results appear above the fold) */}
        <div className="border-t border-[var(--border)] pt-2.5">
          <div className="mb-1.5 flex items-center justify-between sm:hidden">
            <span className="text-2xs font-bold text-[var(--muted)]">
              분야 필터: {domSet.has("all") ? "전체" : `${domSet.size}개 선택`}
            </span>
            <button
              type="button"
              onClick={() => setShowMobileDomains((v) => !v)}
              className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-bold"
              aria-expanded={showMobileDomains}
            >
              {showMobileDomains ? "분야 접기 ▴" : "분야 필터 (13종) ▾"}
            </button>
          </div>
          <div className={`${showMobileDomains ? "flex" : "hidden"} flex-wrap gap-1.5 sm:flex`}>
            {DOMAIN_OPTS.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => toggleDom(d.id)}
                aria-pressed={domSet.has(d.id)}
                className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                  domSet.has(d.id)
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)]"
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Filtered Match List FIRST (Result-First Hierarchy) */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                ["runnable", `구동 가능 (${counts.runnable})`],
                ["full", `🟢 풀 VRAM (${counts.full})`],
                ["hybrid", `🟡 하이브리드 (${counts.hybrid})`],
                ["all", `전체 (${counts.all})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFitFilter(k)}
                aria-pressed={fitFilter === k}
                className={`rounded-lg border px-2.5 py-1 font-semibold tabular-nums ${
                  fitFilter === k
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)]"
                }`}
              >
                {lbl}
              </button>
            ))}

            <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 font-semibold">
              <input
                type="checkbox"
                checked={ctxOnly}
                onChange={(e) => setCtxOnly(e.target.checked)}
              />
              <span>목표 문맥({fmtCtxK(Math.round(hw.ctx / 1024))}) 충족 LLM만</span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-2xs text-[var(--muted)] tabular-nums">
              {evalRows.length}건 중 {shownRows.length}건 표시
            </span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="결과 내 검색 (Wan2.2/MoE)"
              className="w-48 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs outline-none sm:w-52"
            />
          </div>
        </div>

        <div className="mb-2 text-2xs font-semibold text-[var(--accent)] sm:hidden">
          ← 좌우로 스크롤해 추천 양자화·분석·VS 버튼 보기 →
        </div>

        <div className="ark-rec-scope">
          {(() => {
            const sideTarget = (selectedRowId ? shownRows.find((x) => x.r.id === selectedRowId) : null) || shownRows[0] || null;
            return (
              <div className="ark-rec-split">
                <div className="min-w-0 overflow-x-auto">
                  <table className="ark-table w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                        <th className="whitespace-nowrap p-2">담기</th>
                        <th className="p-2">모델</th>
                        <th className="whitespace-nowrap p-2">적합도 · 유효 문맥</th>
                        <th className="whitespace-nowrap p-2">추천 양자화 · 엔진</th>
                        <th className="p-2">적재량 / 참고</th>
                        <th className="whitespace-nowrap p-2">분석</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {shownRows.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-8 text-center text-xs text-[var(--muted)]">
                            <p>현재 조건(적합도·도메인·목표 문맥·검색어)에 해당하는 모델이 없습니다.</p>
                            <button
                              type="button"
                              onClick={() => {
                                setFitFilter("runnable");
                                setDomSet(new Set(["all"]));
                                setCtxOnly(false);
                                setSearch("");
                              }}
                              className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                            >
                              필터 초기화
                            </button>
                          </td>
                        </tr>
                      ) : (
                        shownRows.map(({ r, ev }) => {
                          const isFocused = focusRowId === r.id;
                          const isSideActive = sideTarget?.r.id === r.id;
                          return (
                            <tr
                              key={r.id}
                              id={`rec-row-${r.id}`}
                              data-rec-row={r.id}
                              onClick={() => setSelectedRowId(r.id)}
                              className={`cursor-pointer transition ${
                                isFocused
                                  ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
                                  : isSideActive
                                    ? "bg-[var(--surface2)]/70"
                                    : "hover:bg-[var(--surface2)]"
                              }`}
                            >
                              <td className="p-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-flex items-center gap-1.5">
                                  <input
                                    type="checkbox"
                                    aria-label={`${r.model} 보관함 선택`}
                                    checked={selected.has(r.id)}
                                    onChange={() => onToggleSelect(r.id)}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setSelectedRowId(r.id)}
                                    aria-label={`${r.model} 우측 상세 패널에서 보기`}
                                    className={`ark-rec-side-cue items-center text-3xs font-bold ${
                                      isSideActive ? "text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--text)]"
                                    }`}
                                    title="우측 상세 패널에 표시"
                                  >
                                    {isSideActive ? "▾" : "▸"}
                                  </button>
                                </div>
                              </td>
                              <td className="p-2">
                                <div className="flex flex-wrap items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenWorkbench(r);
                                    }}
                                    className="text-left font-bold hover:text-[var(--accent)]"
                                  >
                                    {r.model}
                                  </button>
                                  <ModBadge mod={r.mod} />
                                </div>
                                <div className="text-2xs text-[var(--muted)]">
                                  {r.cat} · {r.sub} · 원본 {fmtGB(r.orig_gb)} GB
                                </div>
                              </td>
                              <td className="p-2 whitespace-nowrap">
                                <div className="font-bold">{ev.badge}</div>
                                {ev.ctxInfo && (
                                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                                    유효 {fmtCtxK(ev.ctxInfo.effCtxK)} / 모델 {fmtCtxK(ev.ctxInfo.modelMaxK)}
                                  </div>
                                )}
                              </td>
                              <td className="p-2">
                                <div className="font-semibold">{ev.quant}</div>
                                <div className="text-2xs text-[var(--muted)]">{ev.eng.primary}</div>
                              </td>
                              <td className="p-2 text-2xs text-[var(--muted)] tabular-nums">
                                <div className="font-mono font-bold text-[var(--text)]">
                                  VRAM {ev.vramNeed.toFixed(1)}G{ev.ramNeed > 0 ? ` + RAM ${ev.ramNeed.toFixed(1)}G` : ""}
                                </div>
                                <div className="break-keep">
                                  {ev.speedNote.includes(" · 최대 ") ? (
                                    <>
                                      {ev.speedNote.split(" · 최대 ")[0]} ·{" "}
                                      <span className="whitespace-nowrap">최대 {ev.speedNote.split(" · 최대 ")[1]}</span>
                                    </>
                                  ) : (
                                    ev.speedNote
                                  )}
                                </div>
                              </td>
                              <td className="p-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                <div className="flex gap-1">
                                  <button
                                    type="button"
                                    onClick={() => onOpenWorkbench(r)}
                                    className="rounded-md bg-[var(--accent)] px-2 py-1 font-semibold text-[var(--on-accent)]"
                                    aria-label={`${r.model} 워크벤치`}
                                  >
                                    🔬
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onAddCompare(r)}
                                    className="rounded-md border border-[var(--border)] px-2 py-1 font-semibold"
                                    aria-label={`${r.model} VS 비교 추가`}
                                  >
                                    ⚖️
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* v3.4 Ultrawide Sticky Detail Panel (strictly active in wide/auto >= 1500px; 0% effect on focused/<=1280px) */}
                {sideTarget && (
                  <RecommenderSidePanel
                    row={sideTarget.r}
                    ev={sideTarget.ev}
                    hw={hw}
                    taxonomy={taxonomy}
                    isSelected={selected.has(sideTarget.r.id)}
                    onToggleSelect={onToggleSelect}
                    onOpenWorkbench={onOpenWorkbench}
                    onAddCompare={onAddCompare}
                    onNotify={onNotify}
                  />
                )}
              </div>
            );
          })()}
        </div>

        {evalRows.length > shownRows.length && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 border-t border-[var(--border)] pt-3 text-xs">
            <span className="text-[var(--muted)] tabular-nums">
              {evalRows.length}건 중 {shownRows.length}건 표시
            </span>
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + 120)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 font-bold hover:border-[var(--accent)]"
            >
              다음 {Math.min(120, evalRows.length - shownRows.length)}건 더 보기
            </button>
            <button
              type="button"
              onClick={() => setVisibleCount(evalRows.length)}
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
            >
              전체 {evalRows.length}건 모두 보기
            </button>
          </div>
        )}
      </section>

      {/* Collapsible 3 Recommended Stacks with Net-Increment Preview */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold">📦 목적별 추천 조합 3종 (개별 구동 합계 · 동시 실행 기준 아님)</h3>
          <button
            type="button"
            onClick={() => setShowStacks((v) => !v)}
            className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)]"
          >
            {showStacks ? "접기 ▴" : "펼치기 ▾"}
          </button>
        </div>

        {showStacks && (
          <div className="grid gap-3 lg:grid-cols-3">
            {stacks.map((st) => {
              const preview = calcNetSelectionPreview(
                selected,
                st.items.map((i) => i.r),
                selGb,
                targetTb,
              );
              return (
                <div key={st.title} className="flex min-w-0 flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div>
                    <h4 className="text-sm font-extrabold">{st.title}</h4>
                    <p className="mb-3 text-xs text-[var(--muted)]">{st.desc}</p>
                    <div className="space-y-1.5 text-xs">
                      {st.items.length === 0 ? (
                        <div className="rounded-lg bg-[var(--surface2)] px-2.5 py-3 text-center text-2xs text-[var(--muted)]">
                          선택한 도메인 · PC 조건에 해당하는 추천 모델이 없습니다.
                        </div>
                      ) : (
                        st.items.map(({ roleName, r, ev }) => (
                          <div key={r.id} className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-[var(--surface2)] px-2.5 py-1.5">
                            <div className="min-w-0 flex-1">
                              <div className="text-3xs font-bold text-[var(--muted)]">{roleName}</div>
                              <button
                                type="button"
                                onClick={() => onOpenWorkbench(r)}
                                className="block max-w-full truncate text-left font-bold hover:text-[var(--accent)]"
                              >
                                {r.model}
                              </button>
                            </div>
                            <span className="shrink-0 font-mono text-2xs text-[var(--muted)]">{ev.quant.split(" ")[0]}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="mt-3 space-y-1.5 border-t border-[var(--border)] pt-2.5 text-xs">
                    <div className="flex items-center justify-between text-[var(--muted)] tabular-nums">
                      <span>개별 구동 ~{fmtGB(st.totRunGb)}G · 원본 {fmtGB(st.totOrigGb)}G</span>
                    </div>
                    <button
                      type="button"
                      disabled={preview.newCount === 0}
                      onClick={() => onSelectBatch(preview.newIds)}
                      className="w-full rounded-lg bg-[var(--accent)] px-2.5 py-1.5 font-bold text-[var(--on-accent)] disabled:cursor-not-allowed disabled:opacity-40 tabular-nums"
                    >
                      {st.items.length === 0
                        ? "담을 모델 없음"
                        : preview.newCount === 0
                          ? "✅ 조합 모두 담김"
                          : `+ ${preview.newCount}종 담기 (+${fmtGB(preview.addedGb)} GB · ${
                              preview.afterBudget.isOver
                                ? `⛔ ${Math.abs(preview.afterBudget.remainingTb).toFixed(2)}TB 초과`
                                : `${preview.afterBudget.remainingTb.toFixed(2)}TB 남음`
                            })`}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

interface SidePanelProps {
  row: CatalogRow;
  ev: EvalResult;
  hw: HwSpec;
  taxonomy: TaxonomyV3;
  isSelected: boolean;
  onToggleSelect: (id: string) => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onAddCompare: (row: CatalogRow) => void;
  onNotify?: (msg: string) => void;
}

const RecommenderSidePanel: React.FC<SidePanelProps> = ({
  row,
  ev,
  hw,
  taxonomy,
  isSelected,
  onToggleSelect,
  onOpenWorkbench,
  onAddCompare,
  onNotify,
}) => {
  const cliInfo = useMemo(() => {
    if (!row.inf?.runnable) return null;
    try {
      const cfg = resolveWorkbenchConfig(
        row,
        hw,
        {
          wbScenario: "my_rig",
          wbEngine: null,
          wbQuantId: null,
          wbKv: null,
          wbSpec: null,
          wbAttn: "auto",
          wbPromptLen: 8192,
        },
        taxonomy,
      );
      if (!cfg) return null;
      const perf = estimatePerformance(row, cfg, taxonomy);
      const cmds = buildWorkbenchCommands(row, cfg, perf, taxonomy);
      return { cfg, cmd: cmds[0] || null };
    } catch {
      return null;
    }
  }, [row, hw, taxonomy]);

  const copyCli = () => {
    if (!cliInfo?.cmd) return;
    navigator.clipboard?.writeText(cliInfo.cmd.code).then(
      () => onNotify?.(`'${row.model}' 실행 CLI를 복사했습니다!`),
      () => onNotify?.("CLI 복사에 실패했습니다."),
    );
  };

  return (
    <aside
      data-rec-side-panel
      className="ark-rec-side-panel rounded-xl border border-[var(--border)] bg-[var(--surface2)]/40 p-3.5 text-xs shadow-sm"
      aria-label="선택 추천 모델 상세 패널"
      aria-live="polite"
    >
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2 text-2xs text-[var(--muted)]">
        <span className="font-bold text-[var(--text)]">📌 초광폭 추천 상세</span>
        <span>행 클릭으로 전환</span>
      </div>

      <div className="space-y-2.5">
        {/* Header + Actions */}
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <strong className="text-sm leading-snug">{row.model}</strong>
            <ModBadge mod={row.mod} />
          </div>
          <div className="mt-0.5 text-2xs text-[var(--muted)]">
            {row.cat} · {row.sub} · <span className="whitespace-nowrap">원본 {fmtGB(row.orig_gb)} GB</span> · {row.lic}
          </div>
          <div className="mt-1 font-mono text-3xs break-all text-[var(--accent)]">
            <a href={row.link_url} target="_blank" rel="noopener noreferrer" className="hover:underline">
              {row.link_txt} ↗
            </a>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onOpenWorkbench(row)}
              className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)] hover:opacity-90"
            >
              🔬 워크벤치 심층 분석
            </button>
            <button
              type="button"
              onClick={() => onAddCompare(row)}
              className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-2xs font-semibold hover:border-[var(--accent)]"
            >
              ⚖️ + VS
            </button>
            <button
              type="button"
              onClick={() => onToggleSelect(row.id)}
              className={`rounded-md border px-2 py-1 text-2xs font-semibold ${
                isSelected
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"
              }`}
            >
              {isSelected ? "✅ 담김" : "+ 담기"}
            </button>
          </div>
        </div>

        {/* Fit Summary + Recommendation Tip */}
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
          <div className="font-bold">{ev.badge}</div>
          <div className="mt-0.5 text-2xs text-[var(--muted)] tabular-nums">
            {ev.quant} · {ev.eng.primary} · VRAM {ev.vramNeed.toFixed(1)}G
            {ev.ramNeed > 0 ? ` + RAM ${ev.ramNeed.toFixed(1)}G` : ""}
          </div>
          {ev.tip && (
            <p className="mt-1.5 border-t border-[var(--border)]/60 pt-1.5 break-keep leading-relaxed text-2xs text-[var(--text)]">
              💡 {ev.tip}
            </p>
          )}
        </div>

        {/* Quantization Context Headroom Matrix (ev.candTable) */}
        {ev.candTable && ev.candTable.length > 0 && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
            <div className="mb-1.5 font-bold text-2xs">📊 양자화별 문맥 한도 (현재 PC 기준)</div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-3xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                    <th className="py-1 pr-1.5">양자화</th>
                    <th className="py-1 pr-1.5 text-right whitespace-nowrap">가중치</th>
                    <th className="py-1 pr-1.5 whitespace-nowrap">VRAM(Q8/Q4)</th>
                    <th className="py-1 whitespace-nowrap">혼합(Q8/Q4)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/50">
                  {ev.candTable.slice(0, 7).map((c) => (
                    <tr key={c.label}>
                      <td className="py-1 pr-1.5 font-semibold">{c.label}</td>
                      <td className="py-1 pr-1.5 text-right font-mono whitespace-nowrap">{c.wGb.toFixed(1)}G</td>
                      <td className="py-1 pr-1.5 font-mono whitespace-nowrap">
                        {c.fitsVram ? (
                          <span className="text-[var(--ok)]">
                            {fmtCtxK(c.vQ8K)}/{fmtCtxK(c.vQ4K)}
                          </span>
                        ) : (
                          <span className="text-[var(--muted)]">-</span>
                        )}
                      </td>
                      <td className="py-1 font-mono whitespace-nowrap">
                        {c.fitsHybrid ? (
                          <span>
                            {fmtCtxK(c.tQ8K)}/{fmtCtxK(c.tQ4K)}
                          </span>
                        ) : (
                          <span className="text-[var(--err)]">초과</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Lazy Quick CLI Preview + Copy */}
        {cliInfo?.cmd && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="font-bold text-2xs">⌨️ 빠른 실행 CLI ({cliInfo.cfg.engine.name})</span>
              <button
                type="button"
                onClick={copyCli}
                className="rounded border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-3xs font-semibold hover:border-[var(--accent)]"
              >
                📋 복사
              </button>
            </div>
            <pre className="max-h-36 overflow-auto rounded-md bg-slate-950 p-2 font-mono text-3xs leading-relaxed text-slate-100 whitespace-pre-wrap break-words">
              <code>{cliInfo.cmd.code}</code>
            </pre>
          </div>
        )}
      </div>
    </aside>
  );
};
