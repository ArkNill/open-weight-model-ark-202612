import React, { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { getEffectiveOs } from "@core/appleSilicon";
import {
  AA_ATTRIBUTION,
  AA_CALIBRATION_LABEL,
  AA_LEADERBOARD_URL,
  compareByCapability,
  computeEffectiveCapability,
  formatCapabilityBadge,
  formatCapabilityTooltip,
  getTierBadgeStyle,
  type RecSortMode,
} from "@core/capability";
import { buildWorkbenchCommands } from "@core/commands";
import { bumpClipboardReq, claimClipboardReq, isLatestClipboardReq } from "@core/urlHistory";
import { compareRowsByLatest } from "@core/recency";
import {
  getBenchmarkedModelCountMap,
  loadCommunityBenchmarks,
  type CommunityBenchmarksV1,
} from "@core/communityBenchmarks";
import {
  buildRecommendedStacks,
  diffHwCandidates,
  evaluateModel,
  findCompatiblePresetsForModel,
  meetsTargetContext,
  resolveWorkbenchConfig,
} from "@core/engine";
import {
  tCtxOptLabel,
  tDomain,
  tMode,
  tPlatform,
  tPresetGroup,
  tRole,
} from "@core/i18n";
import { buildRecLlmMd } from "@core/llmExport";
import { estimatePerformance, formatPerfQuickSummary } from "@core/perf";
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
  VRAM_OPTS,
  activePresetId,
  calcNetSelectionPreview,
  fmtCtxK,
  fmtGB,
  fmtNum,
  fmtRam,
  getHwBudget,
  getRamOptionsWithCurrent,
  isConstantStateRow,
  matchRowSearch,
  scaleUmaClusterRam,
} from "@core/presets";
import type {
  CatalogRow,
  EvalResult,
  HwSource,
  HwSpec,
  Locale,
  OsId,
  RecFitFilter,
  ReversePcPresetMatch,
  SavedHwRig,
  TaxonomyV3,
  WorkbenchSubTab,
} from "@core/types";
import { ModBadge } from "@components/Badges";
import { CopyLlmButton } from "@components/CopyLlmButton";
import { MacSpecBuilder } from "@components/MacSpecBuilder";
import { useLocale } from "../i18n";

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
  openPresetsToken?: number;
  savedRigs?: SavedHwRig[];
  onSaveRig?: (name: string) => void;
  onLoadRig?: (rig: SavedHwRig) => void;
  onDeleteRig?: (id: string) => void;
  onFitFilterChange?: (fit: RecFitFilter) => void;
  onClearFocusRow?: () => void;
  onChangeHw: (hw: HwSpec) => void;
  onToggleSelect: (id: string) => void;
  onSelectBatch: (ids: string[]) => void;
  onOpenWorkbench: (row: CatalogRow, opts?: { previewHw?: HwSpec; previewLabel?: string; subTab?: WorkbenchSubTab }) => void;
  onOpenEngineGuide?: () => void;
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
    (a.profile || "") === (b.profile || "") &&
    (a.os || "") === (b.os || "") &&
    (a.macChip || "") === (b.macChip || "") &&
    (a.clusterLink || "") === (b.clusterLink || "")
  );
}

function buildQuickModelInfo(row: CatalogRow, hw: HwSpec, taxonomy: TaxonomyV3, locale: Locale) {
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
        wbAttn: null,
        wbPromptLen: null,
      },
      taxonomy,
      locale,
    );
    if (!cfg) return null;
    const perf = estimatePerformance(row, cfg, taxonomy, locale);
    const cmds = buildWorkbenchCommands(row, cfg, perf, taxonomy, locale);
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
  openPresetsToken = 0,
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
  onOpenEngineGuide,
  onAddCompare,
  onNotify,
}) => {
  const { locale, t } = useLocale();
  const isEn = locale === "en";
  const [domSet, setDomSet] = useState<Set<string>>(() => new Set(["all"]));
  const [fitFilter, setFitFilter] = useState<RecFitFilter>(initialFitFilter);
  const [ctxOnly, setCtxOnly] = useState(false);
  const [officialOnly, setOfficialOnly] = useState(false);
  const [benchOnly, setBenchOnly] = useState(false);
  const [benchData, setBenchData] = useState<CommunityBenchmarksV1 | null>(null);

  useEffect(() => {
    let alive = true;
    loadCommunityBenchmarks().then((d) => {
      if (alive && d) setBenchData(d);
    });
    return () => {
      alive = false;
    };
  }, []);

  const REC_PAGE_SIZE = 20;
  const benchCountMap = useMemo(() => getBenchmarkedModelCountMap(benchData), [benchData]);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<RecSortMode>("perf_eff");
  const [showLimit, setShowLimit] = useState(REC_PAGE_SIZE);
  const [showAllPresets, setShowAllPresets] = useState(false);
  const [showRigTools, setShowRigTools] = useState(false);
  const [showMobileTable, setShowMobileTable] = useState(false);
  const [showStacks, setShowStacks] = useState(true);
  const [stackFromResults, setStackFromResults] = useState(false);
  const [showMobileDomains, setShowMobileDomains] = useState(false);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(focusRowId || null);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [rigName, setRigName] = useState("");
  const mountedRef = useRef(true);
  const copyReqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (isLatestClipboardReq(copyReqIdRef.current)) bumpClipboardReq();
      copyReqIdRef.current = 0;
    };
  }, []);

  useEffect(() => {
    if (openPresetsToken > 0) setShowAllPresets(true);
  }, [openPresetsToken]);

  // v3.5 Killer UX #1: Non-destructive What-If PC Comparison Diff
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
    setShowLimit(REC_PAGE_SIZE);
  }, [fitFilter, domSet, ctxOnly, officialOnly, search, sortBy, hw]);

  useEffect(() => {
    setWhatIfCompareRowId(null);
    setExpandedDiffGroups({});
  }, [whatIfPresetId]);

  const curPid = activePresetId(hw);
  const platInfo = PLAT_BY_ID[hw.plat];
  const budget = getHwBudget(hw, locale);
  const ramOptions = useMemo(() => getRamOptionsWithCurrent(hw.ram), [hw.ram]);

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
      onNotify?.(
        isEn
          ? "You can save up to 3 PC profiles. Delete an existing profile first."
          : "내 PC는 최대 3대까지 저장할 수 있습니다. 기존 항목을 삭제 후 추가해 주세요.",
      );
      return;
    }
    const fallbackName = curPid
      ? HW_PRESET_BY_ID[curPid].label
      : isEn
        ? `My PC ${savedRigs.length + 1}`
        : `내 PC ${savedRigs.length + 1}`;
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
    return diffHwCandidates(allRows, hw, whatIfCandHw, taxonomy, evalMap, locale);
  }, [allRows, hw, whatIfCandHw, taxonomy, evalMap, locale]);

  const whatIfCompareData = useMemo(() => {
    if (!whatIfCompareRowId || !whatIfCandHw) return null;
    const row = allRows.find((r) => r.id === whatIfCompareRowId);
    if (!row) return null;
    const baseEv = evalMap.get(row.id) || evaluateModel(row, hw, taxonomy, locale);
    const candEv = evaluateModel(row, whatIfCandHw, taxonomy, locale);
    return { row, baseEv, candEv };
  }, [whatIfCompareRowId, whatIfCandHw, allRows, evalMap, hw, taxonomy, locale]);

  const reverseTargetRow = useMemo(
    () => (reverseTargetId ? allRows.find((r) => r.id === reverseTargetId) || null : null),
    [reverseTargetId, allRows],
  );
  const reverseResult = useMemo(() => {
    if (!reverseTargetRow) return null;
    return findCompatiblePresetsForModel(reverseTargetRow, hw, taxonomy, reverseKeepCtx, locale);
  }, [reverseTargetRow, hw, taxonomy, reverseKeepCtx, locale]);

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
        if (officialOnly && (r.sheetKey === "s2" || r.id.startsWith("2_"))) return false;
        if (benchOnly && !benchCountMap.has(r.id)) return false;
        return true;
      })
      .map((r) => ({ r, ev: evalMap.get(r.id) ?? evaluateModel(r, hw, taxonomy, locale) }))
      .filter(({ r, ev }) => {
        if (!ev) return false;
        if (ctxOnly && !meetsTargetContext(ev, hw.ctx, r.inf.role)) return false;
        return true;
      });
  }, [allRows, evalMap, domSet, search, officialOnly, benchOnly, benchCountMap, ctxOnly, hw, taxonomy, locale]);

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
    const prioritizeLlm = domSet.has("all");
    if (sortBy === "perf_eff") {
      arr.sort((a, b) => compareByCapability(a, b, { mode: "perf_eff", prioritizeLlm }));
    } else if (sortBy === "perf_base") {
      arr.sort((a, b) => compareByCapability(a, b, { mode: "perf_base", prioritizeLlm }));
    } else if (sortBy === "latest") {
      arr.sort((a, b) => {
        if (fitFilter !== "all") {
          const aRun = a.ev.status === "full" || a.ev.status === "hybrid" ? 1 : 0;
          const bRun = b.ev.status === "full" || b.ev.status === "hybrid" ? 1 : 0;
          if (aRun !== bRun) return bRun - aRun;
        }
        return compareRowsByLatest(a.r, b.r) || compareByCapability(a, b, { mode: "perf_eff", prioritizeLlm });
      });
    } else if (sortBy === "orig_asc") {
      arr.sort((a, b) => a.r.orig_gb - b.r.orig_gb || b.ev.rankScore - a.ev.rankScore);
    } else if (sortBy === "ctx_desc") {
      arr.sort(
        (a, b) =>
          (b.ev.ctxInfo?.effCtxK || 0) - (a.ev.ctxInfo?.effCtxK || 0) ||
          (b.ev.ctxInfo?.modelMaxK || 0) - (a.ev.ctxInfo?.modelMaxK || 0) ||
          compareByCapability(a, b, { mode: "perf_eff", prioritizeLlm }),
      );
    } else {
      arr.sort((a, b) => b.ev.rankScore - a.ev.rankScore || compareByCapability(a, b, { mode: "perf_eff", prioritizeLlm }));
    }
    return arr;
  }, [filteredRows, sortBy, domSet]);

  const shownRows = useMemo(() => sortedRows.slice(0, showLimit), [sortedRows, showLimit]);

  // 121st+ Row Return Restoration: auto-expand showLimit before scrolling to focused row
  useEffect(() => {
    if (!focusRowId) return;
    setSelectedRowId(focusRowId);
    const idx = sortedRows.findIndex((x) => x.r.id === focusRowId);
    if (idx >= 0) {
      const needed = Math.ceil((idx + 1) / REC_PAGE_SIZE) * REC_PAGE_SIZE;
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

  const stackSourceRows = useMemo(() => {
    if (stackFromResults) {
      return sortedRows
        .filter(({ ev }) => ev.status === "full" || ev.status === "hybrid")
        .map((x) => x.r);
    }
    return allRows.filter((r) => {
      if (!r.inf?.runnable) return false;
      if (!domSet.has("all")) {
        const rDoms = r.inf.domains || [];
        if (!rDoms.some((d) => domSet.has(d))) return false;
      }
      const ev = evalMap.get(r.id);
      if (ev && ev.status !== "full" && ev.status !== "hybrid") return false;
      return true;
    });
  }, [stackFromResults, sortedRows, allRows, domSet, evalMap]);
  const stacks = useMemo(
    () => (showStacks ? buildRecommendedStacks(stackSourceRows, hw, domSet, taxonomy, locale) : []),
    [showStacks, stackSourceRows, hw, domSet, taxonomy, locale],
  );

  // Lazy CLI + Perf info for <1500px inline expanded row only
  const inlineExpandedInfo = useMemo(() => {
    if (!expandedRowId) return null;
    const hit = shownRows.find((x) => x.r.id === expandedRowId);
    if (!hit) return null;
    return buildQuickModelInfo(hit.r, hw, taxonomy, locale);
  }, [expandedRowId, shownRows, hw, taxonomy, locale]);

  const copyCommand = (modelName: string, code: string, kind?: "cli" | "download") => {
    const reqId = claimClipboardReq();
    copyReqIdRef.current = reqId;
    const label =
      kind === "download"
        ? isEn
          ? "download command"
          : "다운로드 명령"
        : isEn
          ? "CLI command"
          : "실행 CLI";
    navigator.clipboard?.writeText(code).then(
      () => {
        if (!mountedRef.current || reqId !== copyReqIdRef.current || !isLatestClipboardReq(reqId)) return;
        onNotify?.(isEn ? `Copied ${label} for '${modelName}'!` : `'${modelName}' ${label}을 복사했습니다!`);
      },
      () => {
        if (!mountedRef.current || reqId !== copyReqIdRef.current || !isLatestClipboardReq(reqId)) return;
        onNotify?.(isEn ? `Failed to copy ${label}.` : `${label} 복사에 실패했습니다.`);
      },
    );
  };

  const jumpToResults = () => {
    const target =
      document.getElementById("rec-results-anchor") ||
      document.getElementById("rec-results-section");
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="space-y-4">
      {/* Compact Click-Based Hardware Selector (43 Presets Collapsed by Default -> Results Visible Above the Fold!) */}
      <section className="ark-card space-y-2.5 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="break-keep text-base font-extrabold">{t("recPresetTitle")}</h2>
            <p className="text-xs text-[var(--muted)]">
              {hwSource === "default"
                ? isEn
                  ? "Example PC (Default)"
                  : "예시 PC (자동 감지 없음)"
                : hwSource === "shared"
                  ? isEn
                    ? "Shared Spec"
                    : "공유 조건"
                  : isEn
                    ? "Saved PC"
                    : "저장한 내 PC"}
              : <strong className="text-[var(--text)]">{budget.effectiveGpuLabel}</strong> · {t("recTargetCtx")}{" "}
              <strong>{fmtCtxK(Math.round(hw.ctx / 1024))}</strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowAllPresets((v) => !v)}
              aria-expanded={showAllPresets}
              className="min-h-[34px] rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3 py-1 text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
            >
              {showAllPresets
                ? isEn
                  ? `Hide 43 Presets & Custom ▲`
                  : `43종 프리셋 · 직접 설정 접기 ▲`
                : isEn
                  ? `Other PC (43) · Custom Spec ▼`
                  : `다른 PC (43종) · 직접 설정 ▼`}
            </button>
            <button
              type="button"
              onClick={() => setShowRigTools((v) => !v)}
              aria-expanded={showRigTools || Boolean(whatIfPresetId)}
              className="min-h-[34px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold text-[var(--text)] hover:border-[var(--accent)]"
            >
              {isEn ? "Upgrade Diff · Save PC" : "업그레이드 비교 · PC 저장"}
            </button>
            {onOpenEngineGuide && (
              <button
                type="button"
                onClick={onOpenEngineGuide}
                className="min-h-[34px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
              >
                {isEn ? "🔥 Engines & OS" : "🔥 엔진·OS 가이드"}
              </button>
            )}
          </div>
        </div>

        {/* Top Quick Presets & Click-Based OS Selector */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-[var(--muted)]">{t("recQuickPresets")}:</span>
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
                className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  curPid === p.id
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                }`}
              >
                {p.label} <span className="opacity-75">({fmtCtxK(Math.round(p.hw.ctx / 1024))})</span>
              </button>
            );
          })}

          <div className="flex items-center gap-1 pl-1 text-xs">
            <span className="font-bold text-[var(--muted)]">OS:</span>
            {hw.plat === "apple" ? (
              <span className="rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2 py-1 text-2xs font-bold text-[var(--accent)]">
                macOS (Apple Silicon)
              </span>
            ) : (
              (["windows", "linux"] as OsId[]).map((o) => {
                const on = getEffectiveOs(hw) === o;
                return (
                  <button
                    key={o}
                    type="button"
                    onClick={() => onChangeHw({ ...hw, os: o })}
                    aria-pressed={on}
                    className={`min-h-[30px] rounded-lg border px-2.5 py-0.5 text-2xs font-bold transition ${
                      on
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)] hover:border-[var(--accent)]"
                    }`}
                  >
                    {o === "windows" ? "Windows" : "Linux"}
                  </button>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={jumpToResults}
            className="ml-auto text-xs font-bold text-[var(--accent)] hover:underline sm:hidden"
          >
            {isEn ? `Jump to ${sortedRows.length} results ↓` : `추천 결과 ${sortedRows.length}종 ↓`}
          </button>
        </div>

        {/* Dedicated Apple Silicon M1–M5 Detailed Builder (auto-shown whenever Apple Silicon is selected) */}
        {hw.plat === "apple" && <MacSpecBuilder hw={hw} onChangeHw={onChangeHw} />}

        {/* Collapsible Upgrade Diff & Saved Personal Rigs */}
        {(showRigTools || Boolean(whatIfPresetId)) && (
          <div className="space-y-2 border-t border-[var(--border)]/70 pt-2.5">
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-xs">
              <span className="font-bold text-[var(--muted)]">{t("recCompareRig")}:</span>
              <select
                value={whatIfPresetId}
                onChange={(e) => setWhatIfPresetId(e.target.value)}
                className="min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs"
                aria-label={isEn ? "Select virtual upgrade PC to compare" : "가상 업그레이드 PC 비교 선택"}
              >
                <option value="">
                  {isEn ? "Select a PC to preview diff..." : "비교할 PC 선택 (적용 전 미리보기)..."}
                </option>
                {PRESET_GROUPS.map((grp) => {
                  const items = HW_PRESETS.filter((p) => p.grp === grp.id && p.id !== curPid);
                  if (!items.length) return null;
                  return (
                    <optgroup key={grp.id} label={tPresetGroup(grp.id, locale)}>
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

        {/* v3.5 Multi-PC Personal Rigs (up to 3 saved rigs, single lean wrap row) */}
        {(onSaveRig || savedRigs.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-bold text-[var(--muted)] tabular-nums">
              {t("recSavedRigs")} ({savedRigs.length}/3):
            </span>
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
                    title={`${getHwBudget(rig.hw, locale).effectiveGpuLabel} · ${t("recTargetCtx")} ${fmtCtxK(Math.round(rig.hw.ctx / 1024))}`}
                  >
                    {rig.name}
                  </button>
                  {onDeleteRig && (
                    <button
                      type="button"
                      onClick={() => onDeleteRig(rig.id)}
                      aria-label={isEn ? `Delete saved PC '${rig.name}'` : `저장된 PC '${rig.name}' 삭제`}
                      className="border-l border-current/20 px-1.5 py-0.5 text-3xs opacity-75 hover:opacity-100"
                      title={isEn ? "Delete" : "삭제"}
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
                  placeholder={isEn ? "Name (e.g. Home 5090)" : "이름 (예: 집 5090)"}
                  aria-label={isEn ? "Name for saved PC" : "현재 PC 저장 이름"}
                  className="w-32 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={handleSaveRig}
                  className="whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-bold hover:border-[var(--accent)]"
                >
                  + {isEn ? "Save" : "저장"}
                </button>
              </div>
            ) : (
              onSaveRig && (
                <span className="text-3xs text-[var(--muted)]">
                  {isEn ? "(Max 3 saved)" : "(최대 3대 저장됨)"}
                </span>
              )
            )}
          </div>
        )}
          </div>
        )}

        {/* Killer UX #1: Live Non-Destructive HW Diff Panel (4 directions + 2-PC Strip) */}
        {whatIfPreset && whatIfCandHw && hwDiff && (
          <div className="space-y-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/50 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                <strong className="text-[var(--text)]">
                  🔍 {isEn ? `What if switching to '${whatIfPreset.label}'?` : `'${whatIfPreset.label}'로 바꾸면?`}
                </strong>
                <span className="badge b-nat">
                  {isEn ? "Runnable" : "구동 후보"} {hwDiff.baseCounts.ok} → {hwDiff.candCounts.ok}
                  {isEn ? "" : "종"} ({hwDiff.candCounts.ok - hwDiff.baseCounts.ok >= 0 ? "+" : ""}
                  {hwDiff.candCounts.ok - hwDiff.baseCounts.ok})
                </span>
                {hwDiff.newlyRunnable.length > 0 && (
                  <span className="badge b-ok">
                    ✨ {isEn ? `Newly Runnable +${hwDiff.newlyRunnable.length}` : `새로 가능 +${hwDiff.newlyRunnable.length}종`}
                  </span>
                )}
                {hwDiff.upgradedToFull.length > 0 && (
                  <span className="badge b-nat">
                    ⚡ {isEn ? `Hybrid→Full +${hwDiff.upgradedToFull.length}` : `혼합→풀 승격 +${hwDiff.upgradedToFull.length}종`}
                  </span>
                )}
                {hwDiff.downgradedToHybrid.length > 0 && (
                  <span className="badge b-warn">
                    ⬇️ {isEn ? `Full→Hybrid (-${hwDiff.downgradedToHybrid.length})` : `풀→혼합 강등 (-${hwDiff.downgradedToHybrid.length}종)`}
                  </span>
                )}
                {hwDiff.lostRunnable.length > 0 && (
                  <span className="badge b-err">
                    ⛔ {isEn ? `Lost -${hwDiff.lostRunnable.length}` : `제외 -${hwDiff.lostRunnable.length}종`}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5 text-3xs font-bold"
                  role="group"
                  aria-label={isEn ? "Virtual PC comparison basis" : "가상 PC 비교 기준"}
                >
                  <button
                    type="button"
                    onClick={() => setWhatIfKeepCtxMode(true)}
                    aria-pressed={whatIfKeepCtxMode}
                    className={`rounded px-2 py-0.5 ${
                      whatIfKeepCtxMode ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                    }`}
                  >
                    {isEn ? "Keep target ctx & mode" : "목표 문맥·성향 유지"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWhatIfKeepCtxMode(false)}
                    aria-pressed={!whatIfKeepCtxMode}
                    className={`rounded px-2 py-0.5 ${
                      !whatIfKeepCtxMode ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                    }`}
                  >
                    {isEn ? "Preset defaults" : "프리셋 기본값"}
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
                  {isEn ? "Apply this PC" : "이 PC로 적용"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWhatIfPresetId("");
                    setWhatIfCompareRowId(null);
                  }}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-semibold"
                >
                  {t("close")}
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
                  title: isEn
                    ? `Newly Runnable (${hwDiff.newlyRunnable.length}):`
                    : `새로 구동 가능 (${hwDiff.newlyRunnable.length}종):`,
                  titleCls: "text-[var(--ok)]",
                },
                {
                  key: "up",
                  rows: hwDiff.upgradedToFull,
                  limit: 8,
                  prefix: "↑",
                  title: isEn
                    ? `Upgraded to Full VRAM (${hwDiff.upgradedToFull.length}):`
                    : `풀 VRAM 승격 (${hwDiff.upgradedToFull.length}종):`,
                  titleCls: "text-[var(--accent)]",
                },
                {
                  key: "down",
                  rows: hwDiff.downgradedToHybrid,
                  limit: 8,
                  prefix: "↓",
                  title: isEn
                    ? `Downgraded Full→Hybrid (${hwDiff.downgradedToHybrid.length}):`
                    : `풀→혼합 강등 (${hwDiff.downgradedToHybrid.length}종):`,
                  titleCls: "text-[var(--warn)]",
                },
                {
                  key: "lost",
                  rows: hwDiff.lostRunnable,
                  limit: 8,
                  prefix: "-",
                  title: isEn
                    ? `No Longer Runnable (${hwDiff.lostRunnable.length}):`
                    : `제외되는 모델 (${hwDiff.lostRunnable.length}종):`,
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
                      {isAll
                        ? isEn
                          ? "Collapse ▴"
                          : "접기 ▴"
                        : isEn
                          ? `Show all +${rows.length - limit} ▾`
                          : `외 ${rows.length - limit}종 모두 보기 ▾`}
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
                  {isEn
                    ? `No fit-tier changes under current basis (${whatIfKeepCtxMode ? "Keep target ctx & mode" : "Preset defaults"}).`
                    : `현재 조건(${whatIfKeepCtxMode ? "목표 문맥·성향 유지" : "프리셋 기본값"})에서 모델 구동 적합도 등급 변화가 없습니다.`}
                </div>
              )}

            {/* Compact 2-PC Comparison Strip when clicking any model chip */}
            {whatIfCompareData && (
              <div className="space-y-2 rounded-lg border border-[var(--accent)]/50 bg-[var(--surface)] p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong>
                      ⚖️ {isEn ? "2-PC Fit Compare:" : "2-PC 판정 비교:"} {whatIfCompareData.row.model}
                    </strong>
                    <span className="text-2xs text-[var(--muted)]">
                      {isEn ? "Orig" : "원본"} {fmtGB(whatIfCompareData.row.orig_gb)} GB
                    </span>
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
                      🔬 {isEn ? "Analyze on Candidate PC" : "비교 PC로 분석"}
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
                      {isEn ? "Apply this PC" : "이 PC로 적용"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setWhatIfCompareRowId(null)}
                      className="rounded-md border border-[var(--border)] px-2 py-1 text-2xs font-semibold hover:bg-[var(--surface2)]"
                    >
                      {t("close")}
                    </button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 tabular-nums">
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface2)]/60 p-2">
                    <div className="text-3xs font-bold text-[var(--muted)]">
                      {isEn ? "Current PC" : "현재 PC 판정"} · {budget.effectiveGpuLabel}
                    </div>
                    <div className="mt-0.5 font-bold">{whatIfCompareData.baseEv.badge}</div>
                    <div className="text-2xs text-[var(--muted)]">
                      {whatIfCompareData.baseEv.quant} · {whatIfCompareData.baseEv.eng.primary}
                    </div>
                    <div className="font-mono text-2xs">
                      VRAM {whatIfCompareData.baseEv.vramNeed.toFixed(1)}G
                      {whatIfCompareData.baseEv.ramNeed > 0 ? ` + RAM ${whatIfCompareData.baseEv.ramNeed.toFixed(1)}G` : ""}
                      {whatIfCompareData.baseEv.ctxInfo
                        ? ` · ${t("recEffCtx")} ${fmtCtxK(whatIfCompareData.baseEv.ctxInfo.effCtxK)}`
                        : ""}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--accent)]/60 bg-[var(--accent-soft)]/35 p-2">
                    <div className="text-3xs font-bold text-[var(--accent)]">
                      {isEn ? "Candidate PC" : "가상 PC 판정"} · {whatIfPreset.label} ({fmtCtxK(Math.round(whatIfCandHw.ctx / 1024))})
                    </div>
                    <div className="mt-0.5 font-bold">{whatIfCompareData.candEv.badge}</div>
                    <div className="text-2xs text-[var(--muted)]">
                      {whatIfCompareData.candEv.quant} · {whatIfCompareData.candEv.eng.primary}
                    </div>
                    <div className="font-mono text-2xs">
                      VRAM {whatIfCompareData.candEv.vramNeed.toFixed(1)}G
                      {whatIfCompareData.candEv.ramNeed > 0 ? ` + RAM ${whatIfCompareData.candEv.ramNeed.toFixed(1)}G` : ""}
                      {whatIfCompareData.candEv.ctxInfo
                        ? ` · ${t("recEffCtx")} ${fmtCtxK(whatIfCompareData.candEv.ctxInfo.effCtxK)}`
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
                  <span className="pt-1 text-xs font-bold text-[var(--muted)]">{tPresetGroup(grp.id, locale)}</span>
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
                <span className="font-bold text-[var(--muted)]">{t("recPlatform")}</span>
                <select
                  value={hw.plat}
                  onChange={(e) => {
                    const nextPlat = e.target.value as HwSpec["plat"];
                    const nextInfo = PLAT_BY_ID[nextPlat];
                    if (nextInfo.unified) {
                      onChangeHw({ ...hw, plat: nextPlat, gpus: 1, vram: Math.min(512, hw.ram), profile: undefined });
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
                      {tPlatform(p.id, locale, true)}
                    </option>
                  ))}
                </select>
              </label>

              {!platInfo.unified && !platInfo.cpuOnly && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="font-bold text-[var(--muted)]">{t("recVramPerGpu")}</span>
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
                    <span className="font-bold text-[var(--muted)]">{t("recGpuCount")}</span>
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
                    {hw.plat === "apple" ? t("recClusterApple") : t("recClusterNvidia")}
                  </span>
                  <select
                    value={hw.gpus}
                    onChange={(e) => {
                      const nextNodes = Number(e.target.value);
                      const { ram, vram } = scaleUmaClusterRam(hw, nextNodes);
                      onChangeHw({ ...hw, gpus: nextNodes, ram, vram, profile: undefined });
                    }}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                  >
                    {hw.plat === "apple" ? (
                      <>
                        <option value={1}>{isEn ? "1× Single Mac" : "1× 단일 Mac"}</option>
                        <option value={2}>{isEn ? "2× TB5 Cluster" : "2× TB5 클러스터"}</option>
                        <option value={3}>{isEn ? "3× TB5 Cluster" : "3× TB5 클러스터"}</option>
                        <option value={4}>{isEn ? "4× TB5 Full-Mesh (Max)" : "4× TB5 풀메시 (최대)"}</option>
                      </>
                    ) : (
                      <>
                        <option value={1}>{isEn ? "1× Single Node" : "1× 단일 노드"}</option>
                        <option value={2}>{isEn ? "2× Cluster (DAC)" : "2× 클러스터 (DAC)"}</option>
                        <option value={4}>{isEn ? "4× Cluster (Switch)" : "4× 클러스터 (스위치)"}</option>
                        <option value={8}>{isEn ? "8× Cluster (Max)" : "8× 클러스터 (최대)"}</option>
                      </>
                    )}
                  </select>
                </label>
              )}

              <label className="flex flex-col gap-1">
                <span className="font-bold text-[var(--muted)]">
                  {platInfo.unified ? t("recUnifiedMem") : t("recSystemRam")}
                </span>
                <select
                  value={hw.ram}
                  onChange={(e) => {
                    const nextRam = Number(e.target.value);
                    const nextVram = platInfo.unified
                      ? Math.min(512, Math.max(8, Math.round(nextRam / Math.max(1, hw.gpus || 1))))
                      : hw.vram;
                    onChangeHw({
                      ...hw,
                      ram: nextRam,
                      vram: nextVram,
                      profile: undefined,
                    });
                  }}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                >
                  {ramOptions.map((r) => (
                    <option key={r} value={r}>
                      {fmtRam(r)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-bold text-[var(--muted)]">{t("recTargetCtx")}</span>
                <select
                  value={hw.ctx}
                  onChange={(e) => onChangeHw({ ...hw, ctx: Number(e.target.value) })}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                >
                  {CTX_OPTS.map((c) => (
                    <option key={c.v} value={c.v}>
                      {tCtxOptLabel(c.v, c.label, locale)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-bold text-[var(--muted)]">{t("recPrefMode")}</span>
                <select
                  value={hw.mode}
                  onChange={(e) => onChangeHw({ ...hw, mode: e.target.value as HwSpec["mode"] })}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                >
                  {MODE_OPTS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {tMode(m.id, locale)}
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
              {isEn
                ? `Domain filter: ${domSet.has("all") ? "All" : `${domSet.size} selected`}`
                : `분야 필터: ${domSet.has("all") ? "전체" : `${domSet.size}개 선택`}`}
            </span>
            <button
              type="button"
              onClick={() => setShowMobileDomains((v) => !v)}
              className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-bold"
              aria-expanded={showMobileDomains}
            >
              {showMobileDomains
                ? isEn
                  ? "Hide domains ▴"
                  : "분야 접기 ▴"
                : isEn
                  ? `Domains (${DOMAIN_OPTS.length}) ▾`
                  : `분야 필터 (${DOMAIN_OPTS.length}종) ▾`}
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
                {tDomain(d.id, locale)}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Filtered Match List FIRST (Result-First Hierarchy) */}
      <div id="rec-results-anchor">
        <section id="rec-results-section" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  ["runnable", `${t("runnable")} (${fitCounts.runnable})`],
                  ["full", `🟢 ${t("fullVram")} (${fitCounts.full})`],
                  ["hybrid", `🟡 ${isEn ? "Hybrid" : "하이브리드"} (${fitCounts.hybrid})`],
                  ["over", `🔴 ${isEn ? "Over" : "초과"} (${fitCounts.over})`],
                  ["all", `${t("all")} (${fitCounts.all})`],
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
                <span>
                  {isEn
                    ? `LLMs meeting target ctx (${fmtCtxK(Math.round(hw.ctx / 1024))}) only`
                    : `목표 문맥(${fmtCtxK(Math.round(hw.ctx / 1024))}) 충족 LLM만`}
                </span>
              </label>

              <button
                type="button"
                onClick={() => setOfficialOnly((v) => !v)}
                aria-pressed={officialOnly}
                title={
                  isEn
                    ? "Hide Sheet 2 uncensored/abliterated/cyber derivatives to focus on official releases"
                    : "시트 2 무검열·파생 모델을 숨기고 공식 릴리스만 표시"
                }
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition ${
                  officialOnly
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                }`}
              >
                {isEn ? "Official Only" : "공식 모델만"}
              </button>

              {benchCountMap.size > 0 && (
                <button
                  type="button"
                  onClick={() => setBenchOnly((v) => !v)}
                  aria-pressed={benchOnly}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-bold tabular-nums transition ${
                    benchOnly
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                  }`}
                >
                  📊 {isEn ? `Measured Only (${benchCountMap.size})` : `실측 있음만 (${benchCountMap.size})`}
                </button>
              )}
            </div>
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
              <span className="text-2xs text-[var(--muted)] tabular-nums">
                {isEn
                  ? `Showing ${shownRows.length} of ${sortedRows.length}`
                  : `${sortedRows.length}건 중 ${shownRows.length}건 표시`}
              </span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as RecSortMode)}
                aria-label={isEn ? "Sort results" : "추천 결과 정렬 기준"}
                className="w-full min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-2xs font-semibold sm:w-auto"
              >
                <option value="perf_eff">{t("recSortPerfEff")}</option>
                <option value="perf_base">{t("recSortPerfBase")}</option>
                <option value="latest">{t("recSortLatest")}</option>
                <option value="rank">{t("recSortRank")}</option>
                <option value="ctx_desc">{isEn ? "Longest Eff. Ctx" : "유효 문맥 긴 순"}</option>
                <option value="orig_asc">{t("recSortOrigAsc")}</option>
              </select>
              <CopyLlmButton
                size="xs"
                disabled={sortedRows.length === 0}
                resetKey={`${fitFilter}|${sortBy}|${sortedRows.length}|${hw.plat}:${hw.vram}:${hw.gpus}:${hw.ram}:${hw.ctx}:${hw.mode}:${hw.profile || ""}:${hw.macChip || ""}|${locale}`}
                buildMarkdown={() =>
                  buildRecLlmMd({
                    hw,
                    fitFilter,
                    sortBy,
                    rows: sortedRows.map((x) => x.r),
                    evalMap,
                    locale,
                  })
                }
                onNotify={onNotify}
              />
              <button
                type="button"
                disabled={resultNetPreview.newCount === 0}
                onClick={() => onSelectBatch(resultNetPreview.newIds)}
                title={
                  resultNetPreview.newCount > 0
                    ? resultNetPreview.afterBudget.isOver
                      ? isEn
                        ? `Exceeds target by ${Math.abs(resultNetPreview.afterBudget.remainingTb).toFixed(2)} TB after adding`
                        : `담기 후 목표 대비 ${Math.abs(resultNetPreview.afterBudget.remainingTb).toFixed(2)} TB 초과`
                      : isEn
                        ? `${resultNetPreview.afterBudget.remainingTb.toFixed(2)} TB remaining after adding`
                        : `담기 후 ${resultNetPreview.afterBudget.remainingTb.toFixed(2)} TB 남음`
                    : isEn
                      ? "All matching results are already in your basket"
                      : "현재 표시된 결과가 모두 보관함에 담겨 있습니다"
                }
                className={`rounded-lg px-2.5 py-1 text-2xs font-bold whitespace-nowrap tabular-nums hover:opacity-90 disabled:opacity-40 ${
                  resultNetPreview.newCount > 0 && resultNetPreview.afterBudget.isOver
                    ? "border border-[var(--err)] bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
                    : "bg-[var(--accent)] text-[var(--on-accent)]"
                }`}
              >
                {sortedRows.length === 0
                  ? isEn
                    ? "No results"
                    : "결과 없음"
                  : resultNetPreview.newCount === 0
                    ? isEn
                      ? "✅ All in basket"
                      : "✅ 모두 담김"
                    : isEn
                      ? `+ Add ${resultNetPreview.newCount} (+${
                          resultNetPreview.addedGb >= 1000
                            ? `${(resultNetPreview.addedGb / 1000).toFixed(2)} TB`
                            : `${resultNetPreview.addedGb.toFixed(1)} GB`
                        })`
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
                🎯 {isEn ? "3 Stacks ↓" : "조합 3종 ↓"}
              </button>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("recSearchPlaceholder")}
                className="w-44 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs outline-none sm:w-48"
              />
            </div>
          </div>

          {/* AA II v5.1.1-First Attribution & Terms Notice Banner */}
          {(sortBy === "perf_eff" || sortBy === "perf_base") && (
            <div className="mb-3 space-y-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)]/65 px-3 py-2 text-2xs text-[var(--muted)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="break-keep">
                  {isEn ? (
                    <>
                      <strong className="text-[var(--text)]">
                        Ark Perf Index ({AA_CALIBRATION_LABEL} · {AA_ATTRIBUTION.snapshotDate})
                      </strong>
                      :{" "}
                      {sortBy === "perf_eff"
                        ? "Applies AA II v5.1.1 open-weight standings first, then ranks runnable models by PC-effective score (quant retention & offload). LLMs lead in All-Domains."
                        : "Applies AA II v5.1.1 open-weight standings first, ranking runnable models by unquantized base tier."}
                    </>
                  ) : (
                    <>
                      <strong className="text-[var(--text)]">
                        방주 성능 지수 ({AA_CALIBRATION_LABEL} · {AA_ATTRIBUTION.snapshotDate} 기준)
                      </strong>
                      :{" "}
                      {sortBy === "perf_eff"
                        ? "AA II v5.1.1 오픈웨이트 서열을 먼저 기준으로 삼아 내 PC 구동 가능 모델의 양자화·오프로드 반영 실효 성능순으로 정렬합니다 (전체 분야 시 LLM 우선)."
                        : "AA II v5.1.1 오픈웨이트 서열을 기준으로 내 PC 구동 가능 모델을 원본 지능 급수순으로 정렬합니다."}
                    </>
                  )}
                </span>
                <a
                  href={AA_LEADERBOARD_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 shrink break-words [overflow-wrap:anywhere] font-semibold text-[var(--accent)] hover:underline"
                >
                  {isEn ? `${AA_ATTRIBUTION.sourceCreditEn} ↗` : `${AA_ATTRIBUTION.sourceCreditKo} ↗`}
                </a>
              </div>
              <p className="break-keep text-3xs leading-relaxed opacity-85">
                {isEn ? AA_ATTRIBUTION.termsNoticeEn : AA_ATTRIBUTION.termsNoticeKo}
              </p>
            </div>
          )}

          {/* v3.5 Reverse PC Finder Panel ("💻 되는 PC 찾기") */}
          {reverseTargetRow && reverseResult && (
            <div
              id="rec-reverse-panel"
              className="mb-3 space-y-2.5 rounded-xl border border-[var(--accent)]/50 bg-[var(--accent-soft)]/45 p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                  <strong>
                    💻 {isEn ? "Find Compatible PCs:" : "되는 PC 찾기:"} {reverseTargetRow.model}
                  </strong>
                  <span className="text-2xs text-[var(--muted)]">
                    {isEn ? "Orig" : "원본"} {fmtGB(reverseTargetRow.orig_gb)} GB
                  </span>
                  <span className="badge b-ok">
                    🟢 {t("fullVram")} ({reverseResult.full.length})
                  </span>
                  <span className="badge b-warn">
                    🟡 {isEn ? "Hybrid" : "하이브리드"} ({reverseResult.hybrid.length})
                  </span>
                  <span className="badge b-err">
                    🔴 {isEn ? "Over" : "초과"} ({reverseResult.over.length})
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <div
                    className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5 text-3xs font-bold"
                    role="group"
                    aria-label={isEn ? "Reverse PC evaluation basis" : "되는 PC 찾기 평가 기준"}
                  >
                    <button
                      type="button"
                      onClick={() => setReverseKeepCtx(true)}
                      aria-pressed={reverseKeepCtx}
                      className={`rounded px-2 py-0.5 ${
                        reverseKeepCtx ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                      }`}
                    >
                      {isEn ? "Keep ctx & mode" : "목표·성향 유지"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setReverseKeepCtx(false)}
                      aria-pressed={!reverseKeepCtx}
                      className={`rounded px-2 py-0.5 ${
                        !reverseKeepCtx ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                      }`}
                    >
                      {isEn ? "Preset defaults" : "프리셋 기본값"}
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
                    {t("close")}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {reverseResult.full.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-2xs font-bold text-[var(--ok)]">
                      🟢 {t("fullVram")} ({reverseResult.full.length}):
                    </span>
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
                      🟡 {isEn ? "Hybrid" : "하이브리드"} ({reverseResult.hybrid.length}):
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
                    <span className="text-2xs font-bold text-[var(--err)]">
                      🔴 {isEn ? "Over" : "초과"} ({reverseResult.over.length}):
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowReverseOver((v) => !v)}
                      className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-2xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
                    >
                      {showReverseOver
                        ? isEn
                          ? "Hide over presets ▴"
                          : "초과 프리셋 접기 ▴"
                        : isEn
                          ? `Show ${reverseResult.over.length} over presets ▾`
                          : `${reverseResult.over.length}개 초과 프리셋 보기 ▾`}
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
                      {getHwBudget(reverseSelectedMatch.effHw, locale).effectiveGpuLabel} · {reverseSelectedMatch.ev.quant} ·{" "}
                      {reverseSelectedMatch.ev.eng.primary} · VRAM {reverseSelectedMatch.ev.vramNeed.toFixed(1)}G
                      {reverseSelectedMatch.ev.ramNeed > 0 ? ` + RAM ${reverseSelectedMatch.ev.ramNeed.toFixed(1)}G` : ""}
                      {reverseSelectedMatch.ev.ctxInfo
                        ? ` · ${t("recEffCtx")} ${fmtCtxK(reverseSelectedMatch.ev.ctxInfo.effCtxK)}`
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
                      🔬 {isEn ? "Preview in Workbench" : "이 PC로 미리보기 분석"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChangeHw({ ...reverseSelectedMatch.effHw });
                        setReverseTargetId(null);
                        setReverseSelectedPresetId(null);
                        onNotify?.(
                          isEn
                            ? `Applied '${reverseSelectedMatch.preset.label}' to My PC.`
                            : `'${reverseSelectedMatch.preset.label}' 조건을 내 PC에 적용했습니다.`,
                        );
                      }}
                      className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-2xs font-bold hover:border-[var(--accent)]"
                    >
                      {isEn ? "Apply this PC" : "이 PC로 적용"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-2xs text-[var(--muted)]">
                  {isEn ? (
                    <>
                      Click any compatible preset chip to <strong>[🔬 Preview in Workbench]</strong> or{" "}
                      <strong>[Apply this PC]</strong>.
                    </>
                  ) : (
                    <>
                      호환 프리셋 칩을 클릭하면 <strong>[🔬 이 PC로 미리보기 분석]</strong> 또는{" "}
                      <strong>[이 PC로 적용]</strong>을 실행할 수 있습니다.
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Mobile Zero-Scroll 3-Line Result Cards (with optional Table toggle) */}
          <div className="mb-2 flex items-center justify-between gap-2 sm:hidden">
            <span className="text-2xs font-semibold text-[var(--muted)]">
              {isEn ? `Showing ${shownRows.length} / ${sortedRows.length}` : `${sortedRows.length}건 중 ${shownRows.length}건`}
            </span>
            <button
              type="button"
              onClick={() => setShowMobileTable((v) => !v)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-2xs font-bold text-[var(--text)]"
            >
              {showMobileTable ? (isEn ? "Card View" : "카드 보기") : isEn ? "Full Table" : "전체 표 보기"}
            </button>
          </div>

          {!showMobileTable && (
            <div className="space-y-2.5 sm:hidden">
              {shownRows.map(({ r, ev }) => {
                const quick = buildQuickModelInfo(r, hw, taxonomy, locale);
                const estTps = quick?.perf?.kind === "llm" && quick.perf.decodeTps > 0 ? quick.perf.decodeTps : null;
                const cap = computeEffectiveCapability(r, ev);
                return (
                  <div key={r.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface2)]/40 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span
                          title={formatCapabilityTooltip(cap, locale)}
                          className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-3xs font-extrabold tabular-nums ${getTierBadgeStyle(sortBy === "perf_base" ? cap.tier : cap.effectiveTier)}`}
                        >
                          {formatCapabilityBadge(cap, sortBy === "perf_base" ? "base" : "eff")}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenWorkbench(r)}
                          className="min-w-0 text-left text-sm font-extrabold text-[var(--text)] hover:text-[var(--accent)]"
                        >
                          {r.model}
                        </button>
                      </div>
                      <span className="shrink-0 text-3xs font-bold">{ev.badge}</span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--muted)]">
                      <strong className="text-[var(--text)]">{ev.quant}</strong> · {ev.eng.primary} · VRAM{" "}
                      {ev.vramNeed.toFixed(1)}G{ev.ramNeed > 0 ? ` + RAM ${ev.ramNeed.toFixed(1)}G` : ""}
                      {estTps ? ` · ~${fmtNum(estTps, 1)} tok/s` : ""}
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 text-3xs text-[var(--muted)]">
                        <input type="checkbox" checked={selected.has(r.id)} onChange={() => onToggleSelect(r.id)} />
                        <span>{isEn ? "Basket" : "보관함"}</span>
                      </label>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenWorkbench(r)}
                          className="min-h-[34px] rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]"
                        >
                          {isEn ? "Run Setup" : "실행 설정"}
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddCompare(r)}
                          className="min-h-[34px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold"
                        >
                          {isEn ? "Compare" : "비교"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className={`ark-rec-scope ${showMobileTable ? "block" : "hidden sm:block"}`}>
            {(() => {
              const sideTarget = (selectedRowId ? shownRows.find((x) => x.r.id === selectedRowId) : null) || shownRows[0] || null;
              return (
                <div className="ark-rec-split">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="ark-table w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                          <th className="whitespace-nowrap p-2">{isEn ? "Add" : "담기"}</th>
                          <th className="p-2">{t("recColModel")}</th>
                          <th className="whitespace-nowrap p-2">{t("recColFit")}</th>
                          <th className="whitespace-nowrap p-2">{t("recColQuant")}</th>
                          <th className="p-2">{t("recColMem")}</th>
                          <th className="whitespace-nowrap p-2">{t("recColActions")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {shownRows.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="p-8 text-center text-xs text-[var(--muted)]">
                              {fitFilter === "over" && ctxOnly ? (
                                <div className="mx-auto max-w-md space-y-2 rounded-lg border border-[var(--warn)]/40 bg-[var(--surface2)]/70 p-3">
                                  <p className="break-keep font-semibold text-[var(--text)]">
                                    {isEn
                                      ? `🔴 Over-spec models cannot meet the target context (${fmtCtxK(Math.round(hw.ctx / 1024))}) on this PC, so they are hidden while 'LLMs meeting target ctx only' is enabled.`
                                      : `🔴 초과 모델은 현재 PC에서 목표 문맥(${fmtCtxK(Math.round(hw.ctx / 1024))})을 충족하지 못해 ‘목표 문맥 충족 LLM만’ 필터가 켜져 있으면 표시되지 않습니다.`}
                                  </p>
                                  <div className="flex flex-wrap justify-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setCtxOnly(false)}
                                      className="rounded-lg bg-[var(--accent)] px-3 py-1 font-bold text-[var(--on-accent)] hover:opacity-90"
                                    >
                                      {isEn ? "Disable target-ctx filter" : "목표 문맥 충족 LLM만 끄기"}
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
                                      {t("catClearFilters")}
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <p>{t("noResults")}</p>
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
                                    {t("catClearFilters")}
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
                                ? formatPerfQuickSummary(inlineExpandedInfo.perf, locale)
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
                                        aria-label={isEn ? `Toggle ${r.model} in basket` : `${r.model} 보관함 선택`}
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
                                        aria-label={isEn ? `Toggle details for ${r.model}` : `${r.model} 상세 펼치기`}
                                        className={`ark-rec-inline-exp @min-[1500px]/rec:hidden inline-flex items-center rounded px-1 text-2xs font-bold ${
                                          isExpanded ? "text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--text)]"
                                        }`}
                                        title={isEn ? "Expand / collapse details" : "상세 정보 펼치기/접기"}
                                      >
                                        {isExpanded ? "▾" : "▸"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setSelectedRowId(r.id)}
                                        aria-label={isEn ? `Show ${r.model} in side panel` : `${r.model} 우측 상세 패널에서 보기`}
                                        className={`ark-rec-side-cue items-center text-3xs font-bold ${
                                          isSideActive ? "text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--text)]"
                                        }`}
                                        title={isEn ? "Show in side panel" : "우측 상세 패널에 표시"}
                                      >
                                        {isSideActive ? "▾" : "▸"}
                                      </button>
                                    </div>
                                  </td>
                                  <td className="p-2">
                                    <div className="flex flex-wrap items-center gap-1">
                                      {(() => {
                                        const cap = computeEffectiveCapability(r, ev);
                                        const badgeMode = sortBy === "perf_base" ? "base" : "eff";
                                        const shownTier = badgeMode === "base" ? cap.tier : cap.effectiveTier;
                                        return (
                                          <span
                                            title={formatCapabilityTooltip(cap, locale)}
                                            className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-3xs font-extrabold tabular-nums ${getTierBadgeStyle(shownTier)}`}
                                          >
                                            {formatCapabilityBadge(cap, badgeMode)}
                                          </span>
                                        );
                                      })()}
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
                                      {(benchCountMap.get(r.id) ?? 0) > 0 && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onOpenWorkbench(r, { subTab: "perf" });
                                          }}
                                          title={
                                            isEn
                                              ? "Open community measured benchmarks in Workbench"
                                              : "워크벤치에서 커뮤니티 실측 벤치마크 비교 열기"
                                          }
                                          className="badge b-custom hover:opacity-85"
                                        >
                                          📊 {isEn ? `${benchCountMap.get(r.id)} bench` : `실측 ${benchCountMap.get(r.id)}`}
                                        </button>
                                      )}
                                    </div>
                                    <div className="text-2xs text-[var(--muted)]">
                                      {isEn
                                        ? `${tRole(r.inf?.role, locale) || r.sub} · Orig ${fmtGB(r.orig_gb)} GB`
                                        : `${r.cat} · ${r.sub} · 원본 ${fmtGB(r.orig_gb)} GB`}
                                    </div>
                                  </td>
                                  <td className="p-2 whitespace-nowrap">
                                    <div className="font-bold">{ev.badge}</div>
                                    {ev.ctxInfo && (
                                      <div className="text-2xs text-[var(--muted)] tabular-nums">
                                        {t("recEffCtx")} {fmtCtxK(ev.ctxInfo.effCtxK)} / {t("recModelCtx")}{" "}
                                        {fmtCtxK(ev.ctxInfo.modelMaxK)}
                                      </div>
                                    )}
                                  </td>
                                  <td className="p-2">
                                    <div className="font-semibold">{ev.quant}</div>
                                    <div className="text-2xs text-[var(--muted)]">{ev.eng.primary}</div>
                                  </td>
                                  <td className="p-2 text-2xs text-[var(--muted)] tabular-nums">
                                    {(() => {
                                      const quick = buildQuickModelInfo(r, hw, taxonomy, locale);
                                      const estTps =
                                        quick?.perf?.kind === "llm" && quick.perf.decodeTps > 0
                                          ? quick.perf.decodeTps
                                          : null;
                                      return (
                                        <>
                                          <div className="flex flex-wrap items-center gap-x-2 font-mono font-bold text-[var(--text)]">
                                            {ev.platformBlocked ? (
                                              <span className="font-sans text-[var(--err)]">
                                                {isEn ? "Platform Unsupported" : "플랫폼 미지원"}
                                              </span>
                                            ) : (
                                              <span>
                                                VRAM {ev.vramNeed.toFixed(1)}G
                                                {ev.ramNeed > 0 ? ` + RAM ${ev.ramNeed.toFixed(1)}G` : ""}
                                              </span>
                                            )}
                                            {estTps !== null && !ev.platformBlocked && (
                                              <span className="text-[var(--accent)]">~{fmtNum(estTps, 1)} tok/s</span>
                                            )}
                                          </div>
                                          <div className="break-keep">
                                            {ev.speedCore ? (
                                              ev.speedCapText ? (
                                                <>
                                                  {ev.speedCore} ·{" "}
                                                  <span className={ev.status === "over" ? "" : "whitespace-nowrap"}>
                                                    {ev.speedCapText}
                                                  </span>
                                                </>
                                              ) : (
                                                ev.speedCore
                                              )
                                            ) : (
                                              ev.speedNote
                                            )}
                                          </div>
                                        </>
                                      );
                                    })()}
                                  </td>
                                  <td className="p-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                    <div className="flex flex-wrap gap-1">
                                      <button
                                        type="button"
                                        onClick={() => onOpenWorkbench(r)}
                                        className="min-h-[30px] rounded-lg bg-[var(--accent)] px-2.5 py-1 text-3xs font-bold text-[var(--on-accent)] hover:opacity-95"
                                        aria-label={isEn ? `Open ${r.model} Run Setup` : `${r.model} 실행 설정`}
                                      >
                                        {isEn ? "Setup" : "실행 설정"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onAddCompare(r)}
                                        className="min-h-[30px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-3xs font-semibold hover:border-[var(--accent)]"
                                        aria-label={isEn ? `Add ${r.model} to Compare` : `${r.model} 비교 추가`}
                                      >
                                        {isEn ? "Compare" : "비교"}
                                      </button>
                                      {ev.status === "over" && (
                                        <button
                                          type="button"
                                          onClick={() => openReverseFinder(r)}
                                          className="rounded-md border border-[var(--accent)]/60 bg-[var(--accent-soft)] px-2 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                                          aria-label={isEn ? `Find compatible PCs for ${r.model}` : `${r.model} 되는 PC 찾기`}
                                        >
                                          {t("findPcAction")}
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
                                                {quickPerf.isUnsupported ? "⛔" : "⚡"} {quickPerf.label}
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => onOpenWorkbench(r)}
                                              className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)] hover:opacity-90"
                                            >
                                              🔬 {isEn ? "Analyze in Workbench" : "워크벤치 분석"}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => openReverseFinder(r)}
                                              className="rounded-md border border-[var(--accent)]/60 bg-[var(--accent-soft)] px-2 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                                            >
                                              {t("findPcAction")}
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
                                                  ? isEn
                                                    ? "📥 Copy Download Cmd"
                                                    : "📥 다운로드 명령 복사"
                                                  : isEn
                                                    ? `📋 Copy CLI (${inlineExpandedInfo.cfg.engine.name})`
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
                                              📊{" "}
                                              {isEn
                                                ? "Context Headroom by Quantization (Current PC)"
                                                : "양자화별 문맥 한도 (현재 PC 기준)"}
                                            </div>
                                            <table className="w-full border-collapse text-left text-3xs tabular-nums">
                                              <thead>
                                                <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                                                  <th className="py-1 pr-2">{t("quantization")}</th>
                                                  <th className="py-1 pr-2 text-right whitespace-nowrap">
                                                    {isEn ? "Weights" : "가중치"}
                                                  </th>
                                                  <th className="py-1 pr-2 whitespace-nowrap">
                                                    {isConstantStateRow(r) ? "VRAM(O(1))" : "VRAM(Q8/Q4)"}
                                                  </th>
                                                  <th className="py-1 whitespace-nowrap">
                                                    {isConstantStateRow(r)
                                                      ? isEn ? "Hybrid(O(1))" : "혼합(O(1))"
                                                      : isEn ? "Hybrid(Q8/Q4)" : "혼합(Q8/Q4)"}
                                                  </th>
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
                                                      {c.platformBlocked ? (
                                                        <span className="text-[var(--muted)]">-</span>
                                                      ) : c.fitsVram ? (
                                                        <span className="text-[var(--ok)]">
                                                          {isConstantStateRow(r)
                                                            ? fmtCtxK(c.vQ8K)
                                                            : `${fmtCtxK(c.vQ8K)}/${c.vSupportsQ4 === false ? "—" : fmtCtxK(c.vQ4K)}`}
                                                        </span>
                                                      ) : (
                                                        <span className="text-[var(--muted)]">-</span>
                                                      )}
                                                    </td>
                                                    <td className="py-1 font-mono whitespace-nowrap">
                                                      {c.platformBlocked ? (
                                                        <span className="font-sans text-[var(--muted)]">
                                                          {isEn ? "Unsupported" : "미지원"}
                                                        </span>
                                                      ) : c.fitsHybrid ? (
                                                        <span>
                                                          {isConstantStateRow(r)
                                                            ? fmtCtxK(c.tQ8K)
                                                            : `${fmtCtxK(c.tQ8K)}/${c.tSupportsQ4 === false ? "—" : fmtCtxK(c.tQ4K)}`}
                                                        </span>
                                                      ) : (
                                                        <span className="text-[var(--err)]">{isEn ? "Over" : "초과"}</span>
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
                {isEn
                  ? `Showing ${shownRows.length} of ${sortedRows.length}`
                  : `${sortedRows.length}건 중 ${shownRows.length}건 표시`}
              </span>
              <button
                type="button"
                onClick={() => setShowLimit((c) => c + REC_PAGE_SIZE)}
                className="min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-1.5 font-bold hover:border-[var(--accent)]"
              >
                {isEn
                  ? `Show next ${Math.min(REC_PAGE_SIZE, sortedRows.length - shownRows.length)}`
                  : `다음 ${Math.min(REC_PAGE_SIZE, sortedRows.length - shownRows.length)}건 더 보기`}
              </button>
              <button
                type="button"
                onClick={() => setShowLimit(sortedRows.length)}
                className="rounded-lg border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
              >
                {isEn ? `Show all ${sortedRows.length}` : `전체 ${sortedRows.length}건 모두 보기`}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Collapsible 3 Recommended Stacks with Net-Increment Preview */}
      <section id="rec-stacks-section" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold">
            {t("recStacksTitle")}{" "}
            <span className="font-semibold text-[var(--muted)]">
              {isEn ? "(standalone sum · not concurrent)" : "(개별 구동 합계 · 동시 실행 기준 아님)"}
            </span>
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold">
              <input
                type="checkbox"
                checked={stackFromResults}
                onChange={(e) => setStackFromResults(e.target.checked)}
              />
              <span>
                {isEn
                  ? `Build from filtered results (${sortedRows.length})`
                  : `현재 검색 결과로 구성 (${sortedRows.length}종)`}
              </span>
            </label>
            <button
              type="button"
              onClick={jumpToResults}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold hover:border-[var(--accent)]"
            >
              ↑ {isEn ? "Back to Results" : "결과로 복귀"}
            </button>
            <button
              type="button"
              onClick={() => setShowStacks((v) => !v)}
              className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)]"
            >
              {showStacks ? (isEn ? "Collapse ▴" : "접기 ▴") : isEn ? "Expand ▾" : "펼치기 ▾"}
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
                          {isEn
                            ? "No matching models for the selected domain and PC spec."
                            : "선택한 도메인 · PC 조건에 해당하는 추천 모델이 없습니다."}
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
                      <span>
                        {isEn
                          ? `Standalone ~${fmtGB(st.totRunGb)}G · Orig ${fmtGB(st.totOrigGb)}G`
                          : `개별 구동 ~${fmtGB(st.totRunGb)}G · 원본 ${fmtGB(st.totOrigGb)}G`}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={preview.newCount === 0}
                      onClick={() => onSelectBatch(preview.newIds)}
                      className="w-full rounded-lg bg-[var(--accent)] px-2.5 py-1.5 font-bold text-[var(--on-accent)] disabled:cursor-not-allowed disabled:opacity-40 tabular-nums"
                    >
                      {st.items.length === 0
                        ? isEn
                          ? "No models to add"
                          : "담을 모델 없음"
                        : preview.newCount === 0
                          ? isEn
                            ? "✅ Stack in basket"
                            : "✅ 조합 모두 담김"
                          : isEn
                            ? `+ Add ${preview.newCount} (+${fmtGB(preview.addedGb)} GB · ${
                                preview.afterBudget.isOver
                                  ? `⛔ ${Math.abs(preview.afterBudget.remainingTb).toFixed(2)}TB over`
                                  : `${preview.afterBudget.remainingTb.toFixed(2)}TB left`
                              })`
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
  const { locale, t } = useLocale();
  const isEn = locale === "en";
  const mountedRef = useRef(true);
  const copyReqIdRef = useRef(0);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (isLatestClipboardReq(copyReqIdRef.current)) bumpClipboardReq();
      copyReqIdRef.current = 0;
    };
  }, []);
  const cliInfo = useMemo(() => buildQuickModelInfo(row, hw, taxonomy, locale), [row, hw, taxonomy, locale]);
  const perfSummary = cliInfo?.perf ? formatPerfQuickSummary(cliInfo.perf, locale) : null;
  const isDownloadCmd = cliInfo?.cmd?.kind === "download";

  const copyCli = () => {
    if (!cliInfo?.cmd) return;
    const reqId = claimClipboardReq();
    copyReqIdRef.current = reqId;
    const label = isDownloadCmd
      ? isEn
        ? "download command"
        : "다운로드 명령"
      : isEn
        ? "CLI command"
        : "실행 CLI";
    navigator.clipboard?.writeText(cliInfo.cmd.code).then(
      () => {
        if (!mountedRef.current || reqId !== copyReqIdRef.current || !isLatestClipboardReq(reqId)) return;
        onNotify?.(isEn ? `Copied ${label} for '${row.model}'!` : `'${row.model}' ${label}을 복사했습니다!`);
      },
      () => {
        if (!mountedRef.current || reqId !== copyReqIdRef.current || !isLatestClipboardReq(reqId)) return;
        onNotify?.(isEn ? `Failed to copy ${label}.` : `${label} 복사에 실패했습니다.`);
      },
    );
  };

  return (
    <aside
      data-rec-side-panel
      className="ark-rec-side-panel rounded-xl border border-[var(--border)] bg-[var(--surface2)]/40 p-3.5 text-xs shadow-sm"
      aria-label={isEn ? "Selected model details panel" : "선택 추천 모델 상세 패널"}
      aria-live="polite"
    >
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2 text-2xs text-[var(--muted)]">
        <span className="font-bold text-[var(--text)]">
          📌 {isEn ? "Wide-View Model Detail" : "초광폭 추천 상세"}
        </span>
        <span>{isEn ? "Click row to switch" : "행 클릭으로 전환"}</span>
      </div>

      <div className="space-y-2.5">
        {/* Header + Actions */}
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(() => {
              const cap = computeEffectiveCapability(row, ev);
              return (
                <span
                  title={formatCapabilityTooltip(cap, locale)}
                  className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-3xs font-extrabold tabular-nums ${getTierBadgeStyle(cap.effectiveTier)}`}
                >
                  {formatCapabilityBadge(cap, "eff")}
                  {Math.round(cap.effectiveScore) < Math.round(cap.baseScore) ? ` (${isEn ? "base" : "원본"} ${Math.round(cap.baseScore)})` : ""}
                </span>
              );
            })()}
            <strong className="text-sm leading-snug">{row.model}</strong>
            <ModBadge mod={row.mod} />
          </div>
          <div className="mt-0.5 text-2xs text-[var(--muted)]">
            {isEn ? (
              <>
                {tRole(row.inf?.role, locale) || row.sub} ·{" "}
                <span className="whitespace-nowrap">Orig {fmtGB(row.orig_gb)} GB</span> · {row.lic}
              </>
            ) : (
              <>
                {row.cat} · {row.sub} · <span className="whitespace-nowrap">원본 {fmtGB(row.orig_gb)} GB</span> · {row.lic}
              </>
            )}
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
              🔬 {isEn ? "Open Workbench" : "워크벤치 심층 분석"}
            </button>
            <button
              type="button"
              onClick={() => onFindReversePc(row)}
              className="rounded-md border border-[var(--accent)]/60 bg-[var(--accent-soft)] px-2 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
            >
              {t("findPcAction")}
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
              {isSelected ? (isEn ? "✅ Added" : "✅ 담김") : isEn ? "+ Add" : "+ 담기"}
            </button>
          </div>
        </div>

        {/* Fit Summary + Quick Performance Estimate + Recommendation Tip */}
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
          <div className="font-bold">{ev.badge}</div>
          <div className="mt-0.5 text-2xs text-[var(--muted)] tabular-nums">
            {ev.platformBlocked ? (
              <>
                {ev.quant} · {ev.eng.primary}
              </>
            ) : (
              <>
                {ev.quant} · {ev.eng.primary} · VRAM {ev.vramNeed.toFixed(1)}G
                {ev.ramNeed > 0 ? ` + RAM ${ev.ramNeed.toFixed(1)}G` : ""}
              </>
            )}
          </div>
          {perfSummary && (
            <div className="mt-1.5 space-y-1 border-t border-[var(--border)]/60 pt-1.5 tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span
                  className={`font-mono text-2xs font-bold ${perfSummary.isUnsupported ? "text-[var(--err)]" : "text-[var(--accent)]"}`}
                >
                  {perfSummary.isUnsupported ? "⛔" : "⚡"} {perfSummary.label}
                </span>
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
            <div className="mb-1.5 font-bold text-2xs">
              📊 {isEn ? "Context Headroom by Quantization (Current PC)" : "양자화별 문맥 한도 (현재 PC 기준)"}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-3xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                    <th className="py-1 pr-1.5">{t("quantization")}</th>
                    <th className="py-1 pr-1.5 text-right whitespace-nowrap">{isEn ? "Weights" : "가중치"}</th>
                    <th className="py-1 pr-1.5 whitespace-nowrap">
                      {isConstantStateRow(row) ? "VRAM(O(1))" : "VRAM(Q8/Q4)"}
                    </th>
                    <th className="py-1 whitespace-nowrap">
                      {isConstantStateRow(row)
                        ? isEn ? "Hybrid(O(1))" : "혼합(O(1))"
                        : isEn ? "Hybrid(Q8/Q4)" : "혼합(Q8/Q4)"}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/50">
                  {ev.candTable.slice(0, 7).map((c) => (
                    <tr key={c.label}>
                      <td className="py-1 pr-1.5 font-semibold">{c.label}</td>
                      <td className="py-1 pr-1.5 text-right font-mono whitespace-nowrap">{c.wGb.toFixed(1)}G</td>
                      <td className="py-1 pr-1.5 font-mono whitespace-nowrap">
                        {c.platformBlocked ? (
                          <span className="text-[var(--muted)]">-</span>
                        ) : c.fitsVram ? (
                          <span className="text-[var(--ok)]">
                            {isConstantStateRow(row)
                              ? fmtCtxK(c.vQ8K)
                              : `${fmtCtxK(c.vQ8K)}/${c.vSupportsQ4 === false ? "—" : fmtCtxK(c.vQ4K)}`}
                          </span>
                        ) : (
                          <span className="text-[var(--muted)]">-</span>
                        )}
                      </td>
                      <td className="py-1 font-mono whitespace-nowrap">
                        {c.platformBlocked ? (
                          <span className="font-sans text-[var(--muted)]">
                            {isEn ? "Unsupported" : "미지원"}
                          </span>
                        ) : c.fitsHybrid ? (
                          <span>
                            {isConstantStateRow(row)
                              ? fmtCtxK(c.tQ8K)
                              : `${fmtCtxK(c.tQ8K)}/${c.tSupportsQ4 === false ? "—" : fmtCtxK(c.tQ4K)}`}
                          </span>
                        ) : (
                          <span className="text-[var(--err)]">{isEn ? "Over" : "초과"}</span>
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
                {isDownloadCmd
                  ? isEn
                    ? "📥 Quick Download Cmd"
                    : "📥 빠른 다운로드 명령"
                  : isEn
                    ? `⌨️ Quick Run CLI (${cliInfo.cfg.engine.name})`
                    : `⌨️ 빠른 실행 CLI (${cliInfo.cfg.engine.name})`}
              </span>
              <button
                type="button"
                onClick={copyCli}
                className="rounded border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-3xs font-semibold hover:border-[var(--accent)]"
              >
                {isDownloadCmd
                  ? isEn
                    ? "📥 Copy Download Cmd"
                    : "📥 다운로드 명령 복사"
                  : t("wbCopyCli")}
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
