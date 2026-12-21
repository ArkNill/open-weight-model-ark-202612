import React, { Fragment, useEffect, useMemo, useState } from "react";
import { buildWorkbenchCommands } from "@core/commands";
import {
  buildRecommendedStacks,
  diffHwCandidates,
  evaluateModel,
  findCompatiblePresetsForModel,
  meetsTargetContext,
  resolveWorkbenchConfig,
} from "@core/engine";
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
  fmtNum,
  fmtRam,
  fmtSecMs,
  getHwBudget,
  matchRowSearch,
} from "@core/presets";
import type {
  CatalogRow,
  EvalResult,
  HwSource,
  HwSpec,
  PerfResult,
  RecFitFilter,
  ReversePcPresetMatch,
  SavedHwRig,
  TaxonomyV3,
} from "@core/types";
import { ModBadge } from "@components/Badges";

type RecSortMode = "rank" | "orig_asc" | "ctx_desc";

interface Props {
  allRows: CatalogRow[];
  hw: HwSpec;
  hwSource: HwSource;
  taxonomy: TaxonomyV3;
  evalMap: Map<string, EvalResult>;
  selected: Set<string>;
  selGb: number;
  targetTb: number;
  initialFitFilter?: RecFitFilter;
  focusRowId?: string | null;
  savedRigs?: SavedHwRig[];
  onSaveRig?: (name: string) => void;
  onLoadRig?: (rig: SavedHwRig) => void;
  onDeleteRig?: (id: string) => void;
  onFitFilterChange?: (fit: RecFitFilter) => void;
  onClearFocusRow?: () => void;
  onChangeHw: (hw: HwSpec) => void;
  onToggleSelect: (id: string) => void;
  onSelectBatch: (ids: string[]) => void;
  onOpenWorkbench: (row: CatalogRow, opts?: { previewHw?: HwSpec; previewLabel?: string }) => void;
  onAddCompare: (row: CatalogRow) => void;
  onNotify?: (msg: string) => void;
}

const QUICK_PRESET_IDS = ["rtx24", "rtx5090", "dgx_spark", "mac128"] as const;

function isSameHw(a: HwSpec, b: HwSpec): boolean {
  return (
    a.plat === b.plat &&
    a.vram === b.vram &&
    a.gpus === b.gpus &&
    a.ram === b.ram &&
    a.ctx === b.ctx &&
    a.mode === b.mode &&
    (a.profile || "") === (b.profile || "")
  );
}

function formatPerfQuickSummary(perf: PerfResult): { label: string; detail: string; badgeCls: string; badgeText: string } {
  if (perf.kind === "llm") {
    return {
      label: `Decode ~${fmtNum(perf.decodeTps)} tok/s`,
      detail: `범위 ${fmtNum(perf.decodeRange[0])}~${fmtNum(perf.decodeRange[1])} · Prefill ~${fmtNum(perf.prefillTps)} tok/s · TTFT ${fmtSecMs(perf.ttftSec)}`,
      badgeCls: perf.bottleneck.cls,
      badgeText: perf.bottleneck.label,
    };
  }
  if (perf.kind === "media") {
    return {
      label: `~${fmtSecMs(perf.totalSec)} (${perf.steps} steps)`,
      detail: `범위 ${fmtSecMs(perf.totalRange[0])}~${fmtSecMs(perf.totalRange[1])}`,
      badgeCls: perf.bottleneck.cls,
      badgeText: perf.bottleneck.label,
    };
  }
  if (perf.kind === "rag") {
    return {
      label: `~${fmtNum(perf.docsPerSec)} chunks/s`,
      detail: `지연 ~${fmtNum(perf.latencyMs, 0)} ms/chunk`,
      badgeCls: perf.bottleneck.cls,
      badgeText: perf.bottleneck.label,
    };
  }
  if (perf.kind === "audio") {
    return {
      label: `RTF ${perf.rtf.toFixed(2)}`,
      detail: perf.rtf < 1 ? "실시간 이상 고속 처리" : "실시간 미만 처리",
      badgeCls: perf.bottleneck.cls,
      badgeText: perf.bottleneck.label,
    };
  }
  return {
    label: "속도 추정 미지원",
    detail: perf.roleLabel,
    badgeCls: perf.bottleneck.cls,
    badgeText: perf.bottleneck.label,
  };
}

function buildQuickModelInfo(row: CatalogRow, hw: HwSpec, taxonomy: TaxonomyV3) {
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
    return { cfg, perf, cmd: cmds[0] || null };
  } catch {
    return null;
  }
}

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
  savedRigs = [],
  onSaveRig,
  onLoadRig,
  onDeleteRig,
  onFitFilterChange,
  onClearFocusRow,
  onChangeHw,
  onToggleSelect,
  onSelectBatch,
  onOpenWorkbench,
  onAddCompare,
  onNotify,
}) => {
  const [domSet, setDomSet] = useState<Set<string>>(() => new Set(["all"]));
  const [fitFilter, setFitFilter] = useState<RecFitFilter>(initialFitFilter);
  const [ctxOnly, setCtxOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<RecSortMode>("rank");
  const [showLimit, setShowLimit] = useState(120);
  const [showAllPresets, setShowAllPresets] = useState(true);
  const [showStacks, setShowStacks] = useState(true);
  const [stackFromResults, setStackFromResults] = useState(false);
  const [showMobileDomains, setShowMobileDomains] = useState(false);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(focusRowId || null);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [rigName, setRigName] = useState("");

  // Wave 2 / v3.5 Killer UX #1: Non-destructive What-If PC Comparison Diff
  const [whatIfPresetId, setWhatIfPresetId] = useState<string>("");
  const [whatIfKeepCtxMode, setWhatIfKeepCtxMode] = useState(true);
  const [whatIfCompareRowId, setWhatIfCompareRowId] = useState<string | null>(null);
  const [expandedDiffGroups, setExpandedDiffGroups] = useState<Record<string, boolean>>({});

  // v3.5 Killer UX: Reverse PC Finder ("💻 되는 PC 찾기")
  const [reverseTargetId, setReverseTargetId] = useState<string | null>(null);
  const [reverseKeepCtx, setReverseKeepCtx] = useState(true);
  const [reverseSelectedPresetId, setReverseSelectedPresetId] = useState<string | null>(null);
  const [showReverseOver, setShowReverseOver] = useState(false);

  const updateFitFilter = (nextFit: RecFitFilter) => {
    setFitFilter(nextFit);
    onFitFilterChange?.(nextFit);
  };

  useEffect(() => {
    setFitFilter(initialFitFilter);
  }, [initialFitFilter]);

  useEffect(() => {
    setShowLimit(120);
  }, [fitFilter, domSet, ctxOnly, search, sortBy, hw]);

  useEffect(() => {
    setWhatIfCompareRowId(null);
    setExpandedDiffGroups({});
  }, [whatIfPresetId]);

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

  const handleSaveRig = () => {
    if (!onSaveRig) return;
    if (savedRigs.length >= 3) {
      onNotify?.("내 PC는 최대 3대까지 저장할 수 있습니다. 기존 항목을 삭제 후 추가해 주세요.");
      return;
    }
    const fallbackName = curPid ? HW_PRESET_BY_ID[curPid].label : `내 PC ${savedRigs.length + 1}`;
    const trimmed = (rigName.trim() || fallbackName).slice(0, 24);
    onSaveRig(trimmed);
    setRigName("");
  };

  const toggleDiffGroup = (key: string) => {
    setExpandedDiffGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const whatIfPreset = whatIfPresetId ? HW_PRESET_BY_ID[whatIfPresetId] : null;
  const whatIfCandHw = useMemo<HwSpec | null>(() => {
    if (!whatIfPreset) return null;
    return whatIfKeepCtxMode ? { ...whatIfPreset.hw, ctx: hw.ctx, mode: hw.mode } : { ...whatIfPreset.hw };
  }, [whatIfPreset, whatIfKeepCtxMode, hw.ctx, hw.mode]);

  const hwDiff = useMemo(() => {
    if (!whatIfCandHw) return null;
    return diffHwCandidates(allRows, hw, whatIfCandHw, taxonomy, evalMap);
  }, [allRows, hw, whatIfCandHw, taxonomy, evalMap]);

  const whatIfCompareData = useMemo(() => {
    if (!whatIfCompareRowId || !whatIfCandHw) return null;
    const row = allRows.find((r) => r.id === whatIfCompareRowId);
    if (!row) return null;
    const baseEv = evalMap.get(row.id) || evaluateModel(row, hw, taxonomy);
    const candEv = evaluateModel(row, whatIfCandHw, taxonomy);
    return { row, baseEv, candEv };
  }, [whatIfCompareRowId, whatIfCandHw, allRows, evalMap, hw, taxonomy]);

  const reverseTargetRow = useMemo(
    () => (reverseTargetId ? allRows.find((r) => r.id === reverseTargetId) || null : null),
    [reverseTargetId, allRows],
  );
  const reverseResult = useMemo(() => {
    if (!reverseTargetRow) return null;
    return findCompatiblePresetsForModel(reverseTargetRow, hw, taxonomy, reverseKeepCtx);
  }, [reverseTargetRow, hw, taxonomy, reverseKeepCtx]);

  const reverseSelectedMatch = useMemo<ReversePcPresetMatch | null>(() => {
    if (!reverseResult || !reverseSelectedPresetId) return null;
    return (
      reverseResult.full.find((m) => m.preset.id === reverseSelectedPresetId) ||
      reverseResult.hybrid.find((m) => m.preset.id === reverseSelectedPresetId) ||
      reverseResult.over.find((m) => m.preset.id === reverseSelectedPresetId) ||
      null
    );
  }, [reverseResult, reverseSelectedPresetId]);

  const openReverseFinder = (row: CatalogRow) => {
    setReverseTargetId(row.id);
    setReverseSelectedPresetId(null);
    setShowReverseOver(false);
    window.setTimeout(() => {
      document.getElementById("rec-reverse-panel")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 30);
  };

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
      });
  }, [allRows, evalMap, domSet, search, ctxOnly, hw.ctx]);

  const fitCounts = useMemo(() => {
    let full = 0;
    let hybrid = 0;
    let over = 0;
    for (const { ev } of scopedRows) {
      if (ev.status === "full") full++;
      else if (ev.status === "hybrid") hybrid++;
      else if (ev.status === "over") over++;
    }
    return { all: scopedRows.length, runnable: full + hybrid, full, hybrid, over };
  }, [scopedRows]);

  const filteredRows = useMemo(() => {
    return scopedRows.filter(({ ev }) => {
      if (fitFilter === "runnable") return ev.status === "full" || ev.status === "hybrid";
      if (fitFilter === "full") return ev.status === "full";
      if (fitFilter === "hybrid") return ev.status === "hybrid";
      if (fitFilter === "over") return ev.status === "over";
      return true;
    });
  }, [scopedRows, fitFilter]);

  const sortedRows = useMemo(() => {
    const arr = [...filteredRows];
    if (sortBy === "orig_asc") {
      arr.sort((a, b) => a.r.orig_gb - b.r.orig_gb || b.ev.rankScore - a.ev.rankScore);
    } else if (sortBy === "ctx_desc") {
      arr.sort(
        (a, b) =>
          (b.ev.ctxInfo?.effCtxK || 0) - (a.ev.ctxInfo?.effCtxK || 0) ||
          (b.ev.ctxInfo?.modelMaxK || 0) - (a.ev.ctxInfo?.modelMaxK || 0) ||
          b.ev.rankScore - a.ev.rankScore,
      );
    } else {
      arr.sort((a, b) => b.ev.rankScore - a.ev.rankScore || (b.r.inf.params_b || 0) - (a.r.inf.params_b || 0));
    }
    return arr;
  }, [filteredRows, sortBy]);

  const shownRows = useMemo(() => sortedRows.slice(0, showLimit), [sortedRows, showLimit]);

  // 121st+ Row Return Restoration: auto-expand showLimit before scrolling to focused row
  useEffect(() => {
    if (!focusRowId) return;
    setSelectedRowId(focusRowId);
    const idx = sortedRows.findIndex((x) => x.r.id === focusRowId);
    if (idx >= 0) {
      const needed = Math.ceil((idx + 1) / 120) * 120;
      setShowLimit((cur) => (needed > cur ? needed : cur));
    }
  }, [focusRowId, sortedRows]);

  useEffect(() => {
    if (!focusRowId) return;
    const inShown = shownRows.some((x) => x.r.id === focusRowId);
    if (!inShown) return;
    const rafId = window.requestAnimationFrame(() => {
      const el = document.getElementById(`rec-row-${focusRowId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
    const timer = window.setTimeout(() => onClearFocusRow?.(), 2600);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
    };
  }, [focusRowId, shownRows, onClearFocusRow]);

  const resultNetPreview = useMemo(
    () =>
      calcNetSelectionPreview(
        selected,
        sortedRows.map((x) => x.r),
        selGb,
        targetTb,
      ),
    [selected, sortedRows, selGb, targetTb],
  );

  const stackSourceRows = useMemo(
    () => (stackFromResults ? sortedRows.map((x) => x.r) : allRows),
    [stackFromResults, sortedRows, allRows],
  );
  const stacks = useMemo(
    () => buildRecommendedStacks(stackSourceRows, hw, domSet, taxonomy),
    [stackSourceRows, hw, domSet, taxonomy],
  );

  // Lazy CLI + Perf info for <1500px inline expanded row only
  const inlineExpandedInfo = useMemo(() => {
    if (!expandedRowId) return null;
    const hit = shownRows.find((x) => x.r.id === expandedRowId);
    if (!hit) return null;
    return buildQuickModelInfo(hit.r, hw, taxonomy);
  }, [expandedRowId, shownRows, hw, taxonomy]);

  const copyCommand = (modelName: string, code: string, kind?: "cli" | "download") => {
    const label = kind === "download" ? "다운로드 명령" : "실행 CLI";
    navigator.clipboard?.writeText(code).then(
      () => onNotify?.(`'${modelName}' ${label}을 복사했습니다!`),
      () => onNotify?.(`${label} 복사에 실패했습니다.`),
    );
  };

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
              {showAllPresets ? `세부·${HW_PRESETS.length}프리셋 접기 ▴` : `전체 ${HW_PRESETS.length}프리셋 · 세부 편집 ▾`}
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
              {PRESET_GROUPS.map((grp) => {
                const items = HW_PRESETS.filter((p) => p.grp === grp.id && p.id !== curPid);
                if (!items.length) return null;
                return (
                  <optgroup key={grp.id} label={grp.label}>
                    {items.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} ({p.sub})
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </div>
        </div>

        {/* v3.5 Multi-PC Personal Rigs (up to 3 saved rigs, single lean wrap row) */}
        {(onSaveRig || savedRigs.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)]/60 pt-2 text-xs">
            <span className="font-bold text-[var(--muted)] tabular-nums">💾 내 PC ({savedRigs.length}/3):</span>
            {savedRigs.map((rig) => {
              const activeRig = isSameHw(hw, rig.hw);
              return (
                <div
                  key={rig.id}
                  className={`inline-flex items-center rounded-lg border text-2xs font-semibold transition ${
                    activeRig
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (onLoadRig) onLoadRig(rig);
                      else onChangeHw({ ...rig.hw });
                      setWhatIfPresetId("");
                    }}
                    className="px-2 py-0.5 hover:opacity-90"
                    title={`${getHwBudget(rig.hw).effectiveGpuLabel} · 목표 ${fmtCtxK(Math.round(rig.hw.ctx / 1024))}`}
                  >
                    {rig.name}
                  </button>
                  {onDeleteRig && (
                    <button
                      type="button"
                      onClick={() => onDeleteRig(rig.id)}
                      aria-label={`저장된 PC '${rig.name}' 삭제`}
                      className="border-l border-current/20 px-1.5 py-0.5 text-3xs opacity-75 hover:opacity-100"
                      title="삭제"
                    >
                      ✕
                    </button>
                  )}
                </div>
              );
            })}
            {onSaveRig && savedRigs.length < 3 ? (
              <div className="inline-flex min-w-0 items-center gap-1">
                <input
                  value={rigName}
                  onChange={(e) => setRigName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleSaveRig();
                    }
                  }}
                  maxLength={24}
                  placeholder="이름 (예: 집 5090)"
                  aria-label="현재 PC 저장 이름"
                  className="w-32 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={handleSaveRig}
                  className="whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-bold hover:border-[var(--accent)]"
                >
                  + 저장
                </button>
              </div>
            ) : (
              onSaveRig && <span className="text-3xs text-[var(--muted)]">(최대 3대 저장됨)</span>
            )}
          </div>
        )}

        {/* Killer UX #1: Live Non-Destructive HW Diff Panel (4 directions + 2-PC Strip) */}
        {whatIfPreset && whatIfCandHw && hwDiff && (
          <div className="space-y-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/50 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                <strong className="text-[var(--text)]">🔍 '{whatIfPreset.label}'로 바꾸면?</strong>
                <span className="badge b-nat">
                  구동 후보 {hwDiff.baseCounts.ok} → {hwDiff.candCounts.ok}종 (
                  {hwDiff.candCounts.ok - hwDiff.baseCounts.ok >= 0 ? "+" : ""}
                  {hwDiff.candCounts.ok - hwDiff.baseCounts.ok})
                </span>
                {hwDiff.newlyRunnable.length > 0 && (
                  <span className="badge b-ok">✨ 새로 가능 +{hwDiff.newlyRunnable.length}종</span>
                )}
                {hwDiff.upgradedToFull.length > 0 && (
                  <span className="badge b-nat">⚡ 혼합→풀 승격 +{hwDiff.upgradedToFull.length}종</span>
                )}
                {hwDiff.downgradedToHybrid.length > 0 && (
                  <span className="badge b-warn">⬇️ 풀→혼합 강등 (-{hwDiff.downgradedToHybrid.length}종)</span>
                )}
                {hwDiff.lostRunnable.length > 0 && (
                  <span className="badge b-err">⛔ 제외 -{hwDiff.lostRunnable.length}종</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5 text-3xs font-bold"
                  role="group"
                  aria-label="가상 PC 비교 기준"
                >
                  <button
                    type="button"
                    onClick={() => setWhatIfKeepCtxMode(true)}
                    aria-pressed={whatIfKeepCtxMode}
                    className={`rounded px-2 py-0.5 ${
                      whatIfKeepCtxMode ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                    }`}
                  >
                    목표 문맥·성향 유지
                  </button>
                  <button
                    type="button"
                    onClick={() => setWhatIfKeepCtxMode(false)}
                    aria-pressed={!whatIfKeepCtxMode}
                    className={`rounded px-2 py-0.5 ${
                      !whatIfKeepCtxMode ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                    }`}
                  >
                    프리셋 기본값
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onChangeHw({ ...whatIfCandHw });
                    setWhatIfPresetId("");
                    setWhatIfCompareRowId(null);
                  }}
                  className="rounded-lg bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)] hover:opacity-90"
                >
                  이 PC로 적용
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWhatIfPresetId("");
                    setWhatIfCompareRowId(null);
                  }}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-semibold"
                >
                  닫기
                </button>
              </div>
            </div>

            {(
              [
                {
                  key: "new",
                  rows: hwDiff.newlyRunnable,
                  limit: 12,
                  prefix: "+",
                  title: `새로 구동 가능 (${hwDiff.newlyRunnable.length}종):`,
                  titleCls: "text-[var(--ok)]",
                },
                {
                  key: "up",
                  rows: hwDiff.upgradedToFull,
                  limit: 8,
                  prefix: "↑",
                  title: `풀 VRAM 승격 (${hwDiff.upgradedToFull.length}종):`,
                  titleCls: "text-[var(--accent)]",
                },
                {
                  key: "down",
                  rows: hwDiff.downgradedToHybrid,
                  limit: 8,
                  prefix: "↓",
                  title: `풀→혼합 강등 (${hwDiff.downgradedToHybrid.length}종):`,
                  titleCls: "text-[var(--warn)]",
                },
                {
                  key: "lost",
                  rows: hwDiff.lostRunnable,
                  limit: 8,
                  prefix: "-",
                  title: `제외되는 모델 (${hwDiff.lostRunnable.length}종):`,
                  titleCls: "text-[var(--err)]",
                },
              ] as const
            ).map(({ key, rows, limit, prefix, title, titleCls }) => {
              if (rows.length === 0) return null;
              const isAll = Boolean(expandedDiffGroups[key]);
              const visible = isAll ? rows : rows.slice(0, limit);
              return (
                <div key={key} className="flex flex-wrap items-center gap-1">
                  <span className={`text-2xs font-bold ${titleCls}`}>{title}</span>
                  {visible.map((r) => {
                    const isPicked = whatIfCompareRowId === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setWhatIfCompareRowId((cur) => (cur === r.id ? null : r.id))}
                        aria-pressed={isPicked}
                        className={`rounded-md border px-2 py-0.5 text-2xs font-semibold transition ${
                          isPicked
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"
                        }`}
                      >
                        {prefix} {r.model}
                      </button>
                    );
                  })}
                  {rows.length > limit && (
                    <button
                      type="button"
                      onClick={() => toggleDiffGroup(key)}
                      className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                    >
                      {isAll ? "접기 ▴" : `외 ${rows.length - limit}종 모두 보기 ▾`}
                    </button>
                  )}
                </div>
              );
            })}

            {hwDiff.newlyRunnable.length === 0 &&
              hwDiff.upgradedToFull.length === 0 &&
              hwDiff.downgradedToHybrid.length === 0 &&
              hwDiff.lostRunnable.length === 0 && (
                <div className="text-2xs text-[var(--muted)]">
                  현재 조건({whatIfKeepCtxMode ? "목표 문맥·성향 유지" : "프리셋 기본값"})에서 모델 구동 적합도 등급 변화가 없습니다.
                </div>
              )}

            {/* Compact 2-PC Comparison Strip when clicking any model chip */}
            {whatIfCompareData && (
              <div className="space-y-2 rounded-lg border border-[var(--accent)]/50 bg-[var(--surface)] p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong>⚖️ 2-PC 판정 비교: {whatIfCompareData.row.model}</strong>
                    <span className="text-2xs text-[var(--muted)]">원본 {fmtGB(whatIfCompareData.row.orig_gb)} GB</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenWorkbench(whatIfCompareData.row, {
                          previewHw: whatIfCandHw,
                          previewLabel: whatIfPreset.label,
                        })
                      }
                      className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)] hover:opacity-90"
                    >
                      🔬 비교 PC로 분석
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChangeHw({ ...whatIfCandHw });
                        setWhatIfPresetId("");
                        setWhatIfCompareRowId(null);
                      }}
                      className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-2xs font-bold hover:border-[var(--accent)]"
                    >
                      이 PC로 적용
                    </button>
                    <button
                      type="button"
                      onClick={() => setWhatIfCompareRowId(null)}
                      className="rounded-md border border-[var(--border)] px-2 py-1 text-2xs font-semibold hover:bg-[var(--surface2)]"
                    >
                      닫기
                    </button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 tabular-nums">
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface2)]/60 p-2">
                    <div className="text-3xs font-bold text-[var(--muted)]">현재 PC 판정 · {budget.effectiveGpuLabel}</div>
                    <div className="mt-0.5 font-bold">{whatIfCompareData.baseEv.badge}</div>
                    <div className="text-2xs text-[var(--muted)]">
                      {whatIfCompareData.baseEv.quant} · {whatIfCompareData.baseEv.eng.primary}
                    </div>
                    <div className="font-mono text-2xs">
                      VRAM {whatIfCompareData.baseEv.vramNeed.toFixed(1)}G
                      {whatIfCompareData.baseEv.ramNeed > 0 ? ` + RAM ${whatIfCompareData.baseEv.ramNeed.toFixed(1)}G` : ""}
                      {whatIfCompareData.baseEv.ctxInfo
                        ? ` · 유효 ${fmtCtxK(whatIfCompareData.baseEv.ctxInfo.effCtxK)}`
                        : ""}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--accent)]/60 bg-[var(--accent-soft)]/35 p-2">
                    <div className="text-3xs font-bold text-[var(--accent)]">
                      가상 PC 판정 · {whatIfPreset.label} ({fmtCtxK(Math.round(whatIfCandHw.ctx / 1024))})
                    </div>
                    <div className="mt-0.5 font-bold">{whatIfCompareData.candEv.badge}</div>
                    <div className="text-2xs text-[var(--muted)]">
                      {whatIfCompareData.candEv.quant} · {whatIfCompareData.candEv.eng.primary}
                    </div>
                    <div className="font-mono text-2xs">
                      VRAM {whatIfCompareData.candEv.vramNeed.toFixed(1)}G
                      {whatIfCompareData.candEv.ramNeed > 0 ? ` + RAM ${whatIfCompareData.candEv.ramNeed.toFixed(1)}G` : ""}
                      {whatIfCompareData.candEv.ctxInfo
                        ? ` · 유효 ${fmtCtxK(whatIfCompareData.candEv.ctxInfo.effCtxK)}`
                        : ""}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Collapsible Full Presets & Custom Hardware Controls (Expanded by Default) */}
        {showAllPresets && (
          <div className="space-y-3 border-t border-[var(--border)] pt-3">
            <div className="space-y-2">
              {PRESET_GROUPS.map((grp) => (
                <div key={grp.id} className="grid items-start gap-1.5 sm:grid-cols-[10.5rem_1fr]">
                  <span className="pt-1 text-xs font-bold text-[var(--muted)]">{grp.label}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {HW_PRESETS.filter((p) => p.grp === grp.id).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onChangeHw({ ...p.hw })}
                        title={`${p.label} · ${p.sub}`}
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
                  onChange={(e) => {
                    const nextPlat = e.target.value as HwSpec["plat"];
                    const nextInfo = PLAT_BY_ID[nextPlat];
                    if (nextInfo.unified) {
                      onChangeHw({ ...hw, plat: nextPlat, gpus: 1, vram: hw.ram, profile: undefined });
                    } else if (nextInfo.cpuOnly) {
                      onChangeHw({ ...hw, plat: nextPlat, gpus: 1, vram: 0, profile: undefined });
                    } else {
                      const validVram = (VRAM_OPTS as readonly number[]).includes(hw.vram) ? hw.vram : 24;
                      onChangeHw({ ...hw, plat: nextPlat, vram: validVram, profile: undefined });
                    }
                  }}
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
                      onChange={(e) => onChangeHw({ ...hw, vram: Number(e.target.value), profile: undefined })}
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
                      onChange={(e) => onChangeHw({ ...hw, gpus: Number(e.target.value), profile: undefined })}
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

              {(hw.plat === "nvidia_uma" || hw.plat === "apple") && (
                <label className="flex flex-col gap-1">
                  <span className="font-bold text-[var(--muted)]">
                    {hw.plat === "apple" ? "클러스터 (TB5 최대 4대)" : "클러스터 (최대 8대)"}
                  </span>
                  <select
                    value={hw.gpus}
                    onChange={(e) => {
                      const nextNodes = Number(e.target.value);
                      const prevNodes = Math.max(1, hw.gpus || 1);
                      const perNodeRam = hw.ram / prevNodes;
                      const scaledRam = Math.round(perNodeRam * nextNodes);
                      const nextRam = (RAM_OPTS as readonly number[]).includes(scaledRam) ? scaledRam : hw.ram;
                      onChangeHw({ ...hw, gpus: nextNodes, ram: nextRam, vram: nextRam, profile: undefined });
                    }}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                  >
                    {hw.plat === "apple" ? (
                      <>
                        <option value={1}>1× 단일 Mac</option>
                        <option value={2}>2× TB5 클러스터</option>
                        <option value={3}>3× TB5 클러스터</option>
                        <option value={4}>4× TB5 풀메시 (최대)</option>
                      </>
                    ) : (
                      <>
                        <option value={1}>1× 단일 노드</option>
                        <option value={2}>2× 클러스터 (DAC)</option>
                        <option value={4}>4× 클러스터 (스위치)</option>
                        <option value={8}>8× 클러스터 (최대)</option>
                      </>
                    )}
                  </select>
                </label>
              )}

              <label className="flex flex-col gap-1">
                <span className="font-bold text-[var(--muted)]">{platInfo.unified ? "통합 메모리" : "시스템 RAM"}</span>
                <select
                  value={hw.ram}
                  onChange={(e) => {
                    const nextRam = Number(e.target.value);
                    onChangeHw({
                      ...hw,
                      ram: nextRam,
                      vram: platInfo.unified ? nextRam : hw.vram,
                      profile: undefined,
                    });
                  }}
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
      <section id="rec-results-section" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                ["runnable", `구동 가능 (${fitCounts.runnable})`],
                ["full", `🟢 풀 VRAM (${fitCounts.full})`],
                ["hybrid", `🟡 하이브리드 (${fitCounts.hybrid})`],
                ["over", `🔴 초과 (${fitCounts.over})`],
                ["all", `전체 (${fitCounts.all})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => updateFitFilter(k)}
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
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
            <span className="text-2xs text-[var(--muted)] tabular-nums">
              {sortedRows.length}건 중 {shownRows.length}건 표시
            </span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as RecSortMode)}
              aria-label="추천 결과 정렬 기준"
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-2xs font-semibold"
            >
              <option value="rank">추천순</option>
              <option value="orig_asc">원본 작은 순</option>
              <option value="ctx_desc">유효 문맥 긴 순</option>
            </select>
            <button
              type="button"
              disabled={resultNetPreview.newCount === 0}
              onClick={() => onSelectBatch(resultNetPreview.newIds)}
              title={
                resultNetPreview.newCount > 0
                  ? resultNetPreview.afterBudget.isOver
                    ? `담기 후 목표 대비 ${Math.abs(resultNetPreview.afterBudget.remainingTb).toFixed(2)} TB 초과`
                    : `담기 후 ${resultNetPreview.afterBudget.remainingTb.toFixed(2)} TB 남음`
                  : "현재 표시된 결과가 모두 보관함에 담겨 있습니다"
              }
              className={`rounded-lg px-2.5 py-1 text-2xs font-bold whitespace-nowrap tabular-nums hover:opacity-90 disabled:opacity-40 ${
                resultNetPreview.newCount > 0 && resultNetPreview.afterBudget.isOver
                  ? "border border-[var(--err)] bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
                  : "bg-[var(--accent)] text-[var(--on-accent)]"
              }`}
            >
              {sortedRows.length === 0
                ? "결과 없음"
                : resultNetPreview.newCount === 0
                  ? "✅ 모두 담김"
                  : `+ 결과 ${resultNetPreview.newCount}종 담기 (+${
                      resultNetPreview.addedGb >= 1000
                        ? `${(resultNetPreview.addedGb / 1000).toFixed(2)} TB`
                        : `${resultNetPreview.addedGb.toFixed(1)} GB`
                    })`}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowStacks(true);
                window.setTimeout(() => {
                  document.getElementById("rec-stacks-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }, 30);
              }}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-2xs font-bold whitespace-nowrap hover:border-[var(--accent)]"
            >
              🎯 조합 3종 ↓
            </button>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="결과 내 검색 (Wan2.2/MoE)"
              className="w-44 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs outline-none sm:w-48"
            />
          </div>
        </div>

        {/* v3.5 Reverse PC Finder Panel ("💻 되는 PC 찾기") */}
        {reverseTargetRow && reverseResult && (
          <div
            id="rec-reverse-panel"
            className="mb-3 space-y-2.5 rounded-xl border border-[var(--accent)]/50 bg-[var(--accent-soft)]/45 p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                <strong>💻 되는 PC 찾기: {reverseTargetRow.model}</strong>
                <span className="text-2xs text-[var(--muted)]">원본 {fmtGB(reverseTargetRow.orig_gb)} GB</span>
                <span className="badge b-ok">🟢 풀 VRAM ({reverseResult.full.length})</span>
                <span className="badge b-warn">🟡 하이브리드 ({reverseResult.hybrid.length})</span>
                <span className="badge b-err">🔴 초과 ({reverseResult.over.length})</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5 text-3xs font-bold"
                  role="group"
                  aria-label="되는 PC 찾기 평가 기준"
                >
                  <button
                    type="button"
                    onClick={() => setReverseKeepCtx(true)}
                    aria-pressed={reverseKeepCtx}
                    className={`rounded px-2 py-0.5 ${
                      reverseKeepCtx ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                    }`}
                  >
                    목표·성향 유지
                  </button>
                  <button
                    type="button"
                    onClick={() => setReverseKeepCtx(false)}
                    aria-pressed={!reverseKeepCtx}
                    className={`rounded px-2 py-0.5 ${
                      !reverseKeepCtx ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                    }`}
                  >
                    프리셋 기본값
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReverseTargetId(null);
                    setReverseSelectedPresetId(null);
                  }}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-2xs font-semibold hover:border-[var(--accent)]"
                >
                  닫기
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {reverseResult.full.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-2xs font-bold text-[var(--ok)]">🟢 풀 VRAM ({reverseResult.full.length}):</span>
                  {reverseResult.full.map((m) => {
                    const isPicked = reverseSelectedPresetId === m.preset.id;
                    return (
                      <button
                        key={m.preset.id}
                        type="button"
                        onClick={() => setReverseSelectedPresetId((cur) => (cur === m.preset.id ? null : m.preset.id))}
                        aria-pressed={isPicked}
                        className={`rounded-md border px-2 py-0.5 text-2xs font-semibold transition ${
                          isPicked
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"
                        }`}
                      >
                        {m.preset.label} <span className="opacity-75">({m.ev.quant.split(" ")[0]})</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {reverseResult.hybrid.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-2xs font-bold text-[var(--warn)]">
                    🟡 하이브리드 ({reverseResult.hybrid.length}):
                  </span>
                  {reverseResult.hybrid.map((m) => {
                    const isPicked = reverseSelectedPresetId === m.preset.id;
                    return (
                      <button
                        key={m.preset.id}
                        type="button"
                        onClick={() => setReverseSelectedPresetId((cur) => (cur === m.preset.id ? null : m.preset.id))}
                        aria-pressed={isPicked}
                        className={`rounded-md border px-2 py-0.5 text-2xs font-semibold transition ${
                          isPicked
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"
                        }`}
                      >
                        {m.preset.label} <span className="opacity-75">({m.ev.quant.split(" ")[0]})</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {reverseResult.over.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-2xs font-bold text-[var(--err)]">🔴 초과 ({reverseResult.over.length}):</span>
                  <button
                    type="button"
                    onClick={() => setShowReverseOver((v) => !v)}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-2xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
                  >
                    {showReverseOver ? "초과 프리셋 접기 ▴" : `${reverseResult.over.length}개 초과 프리셋 보기 ▾`}
                  </button>
                  {showReverseOver &&
                    reverseResult.over.map((m) => (
                      <span
                        key={m.preset.id}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-2xs text-[var(--muted)]"
                      >
                        {m.preset.label}
                      </span>
                    ))}
                </div>
              )}
            </div>

            {reverseSelectedMatch ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/60 bg-[var(--surface)] p-2.5 tabular-nums">
                <div>
                  <div className="font-bold">
                    {reverseSelectedMatch.preset.label} — {reverseSelectedMatch.ev.badge}
                  </div>
                  <div className="text-2xs text-[var(--muted)]">
                    {getHwBudget(reverseSelectedMatch.effHw).effectiveGpuLabel} · {reverseSelectedMatch.ev.quant} ·{" "}
                    {reverseSelectedMatch.ev.eng.primary} · VRAM {reverseSelectedMatch.ev.vramNeed.toFixed(1)}G
                    {reverseSelectedMatch.ev.ramNeed > 0 ? ` + RAM ${reverseSelectedMatch.ev.ramNeed.toFixed(1)}G` : ""}
                    {reverseSelectedMatch.ev.ctxInfo
                      ? ` · 유효 ${fmtCtxK(reverseSelectedMatch.ev.ctxInfo.effCtxK)}`
                      : ""}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenWorkbench(reverseTargetRow, {
                        previewHw: reverseSelectedMatch.effHw,
                        previewLabel: reverseSelectedMatch.preset.label,
                      })
                    }
                    className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)] hover:opacity-90"
                  >
                    🔬 이 PC로 미리보기 분석
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeHw({ ...reverseSelectedMatch.effHw });
                      setReverseTargetId(null);
                      setReverseSelectedPresetId(null);
                      onNotify?.(`'${reverseSelectedMatch.preset.label}' 조건을 내 PC에 적용했습니다.`);
                    }}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-2xs font-bold hover:border-[var(--accent)]"
                  >
                    이 PC로 적용
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-2xs text-[var(--muted)]">
                호환 프리셋 칩을 클릭하면 <strong>[🔬 이 PC로 미리보기 분석]</strong> 또는 <strong>[이 PC로 적용]</strong>을 실행할 수 있습니다.
              </div>
            )}
          </div>
        )}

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
                            {fitFilter === "over" && ctxOnly ? (
                              <div className="mx-auto max-w-md space-y-2 rounded-lg border border-[var(--warn)]/40 bg-[var(--surface2)]/70 p-3">
                                <p className="break-keep font-semibold text-[var(--text)]">
                                  🔴 초과 모델은 현재 PC에서 목표 문맥({fmtCtxK(Math.round(hw.ctx / 1024))})을 충족하지 못해
                                  &lsquo;목표 문맥 충족 LLM만&rsquo; 필터가 켜져 있으면 표시되지 않습니다.
                                </p>
                                <div className="flex flex-wrap justify-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setCtxOnly(false)}
                                    className="rounded-lg bg-[var(--accent)] px-3 py-1 font-bold text-[var(--on-accent)] hover:opacity-90"
                                  >
                                    목표 문맥 충족 LLM만 끄기
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateFitFilter("runnable");
                                      setDomSet(new Set(["all"]));
                                      setCtxOnly(false);
                                      setSearch("");
                                    }}
                                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                                  >
                                    필터 초기화
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <p>현재 조건(적합도·도메인·목표 문맥·검색어)에 해당하는 모델이 없습니다.</p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateFitFilter("runnable");
                                    setDomSet(new Set(["all"]));
                                    setCtxOnly(false);
                                    setSearch("");
                                  }}
                                  className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                                >
                                  필터 초기화
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ) : (
                        shownRows.map(({ r, ev }) => {
                          const isFocused = focusRowId === r.id;
                          const isSideActive = sideTarget?.r.id === r.id;
                          const isExpanded = expandedRowId === r.id;
                          const quickPerf =
                            isExpanded && inlineExpandedInfo?.perf
                              ? formatPerfQuickSummary(inlineExpandedInfo.perf)
                              : null;
                          return (
                            <Fragment key={r.id}>
                              <tr
                                id={`rec-row-${r.id}`}
                                data-rec-row={r.id}
                                onClick={() => {
                                  setSelectedRowId(r.id);
                                  setExpandedRowId((cur) => (cur === r.id ? null : r.id));
                                }}
                                className={`cursor-pointer transition ${
                                  isFocused
                                    ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
                                    : isSideActive || isExpanded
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
                                      onClick={() => {
                                        setSelectedRowId(r.id);
                                        setExpandedRowId((cur) => (cur === r.id ? null : r.id));
                                      }}
                                      aria-expanded={isExpanded}
                                      aria-label={`${r.model} 상세 펼치기`}
                                      className={`ark-rec-inline-exp @min-[1500px]/rec:hidden inline-flex items-center rounded px-1 text-2xs font-bold ${
                                        isExpanded ? "text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--text)]"
                                      }`}
                                      title="상세 정보 펼치기/접기"
                                    >
                                      {isExpanded ? "▾" : "▸"}
                                    </button>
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
                                  <div className="flex flex-wrap gap-1">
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
                                    {ev.status === "over" && (
                                      <button
                                        type="button"
                                        onClick={() => openReverseFinder(r)}
                                        className="rounded-md border border-[var(--accent)]/60 bg-[var(--accent-soft)] px-2 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                                        aria-label={`${r.model} 되는 PC 찾기`}
                                      >
                                        💻 되는 PC
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>

                              {/* <1500px Inline Row Expand (hidden on >=1500px where sticky side panel is shown) */}
                              {isExpanded && (
                                <tr className="ark-rec-inline-exp @min-[1500px]/rec:hidden bg-[var(--surface2)]/45">
                                  <td colSpan={6} className="p-3">
                                    <div className="sticky left-0 max-w-[calc(100cqi-1.5rem)] space-y-2.5 text-xs">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <strong>{r.model}</strong>
                                          <span className="text-2xs text-[var(--muted)]">
                                            {ev.quant} · {ev.eng.primary} · {r.lic}
                                          </span>
                                          {quickPerf && (
                                            <span className={`badge ${quickPerf.badgeCls}`} title={quickPerf.detail}>
                                              ⚡ {quickPerf.label}
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => onOpenWorkbench(r)}
                                            className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)] hover:opacity-90"
                                          >
                                            🔬 워크벤치 분석
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => openReverseFinder(r)}
                                            className="rounded-md border border-[var(--accent)]/60 bg-[var(--accent-soft)] px-2 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                                          >
                                            💻 되는 PC 찾기
                                          </button>
                                          {inlineExpandedInfo?.cmd && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                copyCommand(r.model, inlineExpandedInfo.cmd!.code, inlineExpandedInfo.cmd!.kind)
                                              }
                                              className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-2xs font-semibold hover:border-[var(--accent)]"
                                            >
                                              {inlineExpandedInfo.cmd.kind === "download"
                                                ? "📥 다운로드 명령 복사"
                                                : `📋 CLI 복사 (${inlineExpandedInfo.cfg.engine.name})`}
                                            </button>
                                          )}
                                        </div>
                                      </div>

                                      {ev.tip && (
                                        <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 break-keep leading-relaxed text-2xs">
                                          💡 {ev.tip}
                                        </p>
                                      )}

                                      {ev.candTable && ev.candTable.length > 0 && (
                                        <div className="min-w-0 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2">
                                          <div className="mb-1 text-2xs font-bold text-[var(--muted)]">
                                            📊 양자화별 문맥 한도 (현재 PC 기준)
                                          </div>
                                          <table className="w-full border-collapse text-left text-3xs tabular-nums">
                                            <thead>
                                              <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                                                <th className="py-1 pr-2">양자화</th>
                                                <th className="py-1 pr-2 text-right whitespace-nowrap">가중치</th>
                                                <th className="py-1 pr-2 whitespace-nowrap">VRAM(Q8/Q4)</th>
                                                <th className="py-1 whitespace-nowrap">혼합(Q8/Q4)</th>
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[var(--border)]/50">
                                              {ev.candTable.slice(0, 6).map((c) => (
                                                <tr key={c.label}>
                                                  <td className="py-1 pr-2 font-semibold">{c.label}</td>
                                                  <td className="py-1 pr-2 text-right font-mono whitespace-nowrap">
                                                    {c.wGb.toFixed(1)}G
                                                  </td>
                                                  <td className="py-1 pr-2 font-mono whitespace-nowrap">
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
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* v3.4/v3.5 Ultrawide Sticky Detail Panel (strictly active in wide/auto >= 1500px; 0% effect on focused/<=1280px) */}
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
                    onFindReversePc={openReverseFinder}
                    onNotify={onNotify}
                  />
                )}
              </div>
            );
          })()}
        </div>

        {sortedRows.length > shownRows.length && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 border-t border-[var(--border)] pt-3 text-xs">
            <span className="text-[var(--muted)] tabular-nums">
              {sortedRows.length}건 중 {shownRows.length}건 표시
            </span>
            <button
              type="button"
              onClick={() => setShowLimit((c) => c + 120)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 font-bold hover:border-[var(--accent)]"
            >
              다음 {Math.min(120, sortedRows.length - shownRows.length)}건 더 보기
            </button>
            <button
              type="button"
              onClick={() => setShowLimit(sortedRows.length)}
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
            >
              전체 {sortedRows.length}건 모두 보기
            </button>
          </div>
        )}
      </section>

      {/* Collapsible 3 Recommended Stacks with Net-Increment Preview */}
      <section id="rec-stacks-section" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold">📦 목적별 추천 조합 3종 (개별 구동 합계 · 동시 실행 기준 아님)</h3>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold">
              <input
                type="checkbox"
                checked={stackFromResults}
                onChange={(e) => setStackFromResults(e.target.checked)}
              />
              <span>현재 검색 결과로 구성 ({sortedRows.length}종)</span>
            </label>
            <button
              type="button"
              onClick={() =>
                document.getElementById("rec-results-section")?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold hover:border-[var(--accent)]"
            >
              ↑ 결과로 복귀
            </button>
            <button
              type="button"
              onClick={() => setShowStacks((v) => !v)}
              className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)]"
            >
              {showStacks ? "접기 ▴" : "펼치기 ▾"}
            </button>
          </div>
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
  onOpenWorkbench: (row: CatalogRow, opts?: { previewHw?: HwSpec; previewLabel?: string }) => void;
  onAddCompare: (row: CatalogRow) => void;
  onFindReversePc: (row: CatalogRow) => void;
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
  onFindReversePc,
  onNotify,
}) => {
  const cliInfo = useMemo(() => buildQuickModelInfo(row, hw, taxonomy), [row, hw, taxonomy]);
  const perfSummary = cliInfo?.perf ? formatPerfQuickSummary(cliInfo.perf) : null;
  const isDownloadCmd = cliInfo?.cmd?.kind === "download";

  const copyCli = () => {
    if (!cliInfo?.cmd) return;
    const label = isDownloadCmd ? "다운로드 명령" : "실행 CLI";
    navigator.clipboard?.writeText(cliInfo.cmd.code).then(
      () => onNotify?.(`'${row.model}' ${label}을 복사했습니다!`),
      () => onNotify?.(`${label} 복사에 실패했습니다.`),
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
              onClick={() => onFindReversePc(row)}
              className="rounded-md border border-[var(--accent)]/60 bg-[var(--accent-soft)] px-2 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
            >
              💻 되는 PC 찾기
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

        {/* Fit Summary + Quick Performance Estimate + Recommendation Tip */}
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
          <div className="font-bold">{ev.badge}</div>
          <div className="mt-0.5 text-2xs text-[var(--muted)] tabular-nums">
            {ev.quant} · {ev.eng.primary} · VRAM {ev.vramNeed.toFixed(1)}G
            {ev.ramNeed > 0 ? ` + RAM ${ev.ramNeed.toFixed(1)}G` : ""}
          </div>
          {perfSummary && (
            <div className="mt-1.5 space-y-1 border-t border-[var(--border)]/60 pt-1.5 tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="font-mono text-2xs font-bold text-[var(--accent)]">⚡ {perfSummary.label}</span>
                <span className={`badge ${perfSummary.badgeCls}`}>{perfSummary.badgeText}</span>
              </div>
              <div className="text-3xs text-[var(--muted)]">{perfSummary.detail}</div>
            </div>
          )}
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

        {/* Lazy Quick CLI / Download Preview + Copy */}
        {cliInfo?.cmd && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="font-bold text-2xs">
                {isDownloadCmd ? "📥 빠른 다운로드 명령" : `⌨️ 빠른 실행 CLI (${cliInfo.cfg.engine.name})`}
              </span>
              <button
                type="button"
                onClick={copyCli}
                className="rounded border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-3xs font-semibold hover:border-[var(--accent)]"
              >
                {isDownloadCmd ? "📥 다운로드 명령 복사" : "📋 CLI 복사"}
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
