import React, { useEffect, useMemo, useRef, useState } from "react";
import { getEffectiveOs } from "@core/appleSilicon";
import { buildAtlasSubpageUrl } from "@core/archAtlas";
import { buildXraySubpageUrl, loadXrayIndex } from "@core/xray";
import {
  buildBenchmarkedModelSummaries,
  getBenchmarksForModel,
  loadCommunityBenchmarks,
  type CommunityBenchmarksV1,
} from "@core/communityBenchmarks";
import {
  buildQuantMatrix,
  findCompatiblePresetsForModel,
  getEngineOsStatus,
  getSqueezeTierMeta,
  hasExtendedCtx,
  resolveWorkbenchConfig,
  SQUEEZE_TIER_ORDER,
} from "@core/engine";
import { buildContextCurve, estimatePerformance } from "@core/perf";
import { buildWorkbenchCommands, engineSupportsSpecCli, resolveEngineSpec } from "@core/commands";
import { tPresetGroup } from "@core/i18n";
import { buildWorkbenchLlmMd } from "@core/llmExport";
import {
  HW_PRESETS,
  PRESET_GROUPS,
  PROMPT_LEN_OPTS,
  activePresetId,
  fmtCtx,
  fmtCtxK,
  fmtGB,
  fmtNum,
  fmtNvmeSpill,
  fmtRam,
  fmtSecMs,
  fmtSpillDecimal,
  fmtVramReq,
  getEffectivePerfAttnId,
  getHwBudget,
  getRepoId,
  hasDecodeKvCache,
  isBlackwellClass,
  isConstantStateRow,
  isGemma4Model,
  isGptOssModel,
  isLlama4Model,
  isLlmRole,
  isMediaRole,
  isMlaModel,
  kvMultiplier,
  resolveEngineAttn,
  resolveEngineKv,
} from "@core/presets";
import {
  bumpClipboardReq,
  claimClipboardReq,
  isLatestClipboardReq,
  subscribeClipboardReq,
} from "@core/urlHistory";
import type {
  CatalogRow,
  CompareOutputTokens,
  HwSource,
  HwSpec,
  OsId,
  ScenarioId,
  TaxonomyV3,
  WorkbenchOverrides,
  WorkbenchSubTab,
} from "@core/types";
import { ModBadge, PrecBadge } from "@components/Badges";
import { BlueprintSvg } from "@components/BlueprintSvg";
import { CommunityBenchmarksCard } from "@components/CommunityBenchmarksCard";
import { CompletionMeter } from "@components/CompletionMeter";
import { ContextCurveChart } from "@components/ContextCurveChart";
import { CopyLlmButton } from "@components/CopyLlmButton";
import { MemoryStackBar } from "@components/MemoryStackBar";
import { useLocale } from "../i18n";

const FAMILY_SUFFIX_RE = /\s*(?:계열|family|series)$/i;
const KOREAN_CHAR_RE = /[\uAC00-\uD7A3]/;

const fmtPromptLen = (n: number) => (n % 1024 === 0 ? fmtCtx(n) : n.toLocaleString());

const FEATURED_MODELS = [
  "Mistral 5 Flash (NemoChonk-Flash)",
  "Amazon Ergo (1.1T-A55B)",
  "Google DiffusionGemma 26B-A4B",
  "Qwen3.8-Flash-Next",
  "Qwen4-35B-A3B",
  "DeepSeek-V4.1-Flash-1214",
  "GLM-5.3",
  "Inkling-2-Mini",
  "DeepSeek-OCR-2",
  "XLang OpenCUA-32B",
  "Microsoft TRELLIS.2-4B",
  "NVIDIA Cosmos3-Super (64B)",
  "DeepSeek-Math-V2",
  "Wan 2.2 I2V 14B",
];

interface Props {
  allRows: CatalogRow[];
  row: CatalogRow;
  hw: HwSpec;
  hwSource?: HwSource;
  taxonomy: TaxonomyV3;
  subTab: WorkbenchSubTab;
  overrides: WorkbenchOverrides;
  selected: Set<string>;
  onSelectModel: (row: CatalogRow) => void;
  onChangeHw: (hw: HwSpec) => void;
  onChangeSubTab: (sub: WorkbenchSubTab) => void;
  onChangeOverrides: (next: WorkbenchOverrides) => void;
  onToggleSelect: (id: string) => void;
  onAddCompare: (row: CatalogRow) => void;
  onGoHwSetup: () => void;
  onCopyShareLink: () => void;
  onNotify: (msg: string) => void;
  previewHw?: HwSpec | null;
  previewLabel?: string | null;
  onSetPreviewHw?: (preview: { hw: HwSpec; label: string } | null) => void;
  onExitPreviewHw?: () => void;
  onApplyPreviewHw?: () => void;
  onOpenInCatalog?: (row: CatalogRow) => void;
  onExploreArchFamily?: (famId: string) => void;
  onOpenEngineGuide?: () => void;
  onAddCompareWithOptions?: (row: CatalogRow, promptLen: number, outTokens: CompareOutputTokens) => void;
}

export const WorkbenchView: React.FC<Props> = ({
  allRows,
  row,
  hw,
  hwSource = "default",
  taxonomy,
  subTab,
  overrides,
  selected,
  onSelectModel,
  onChangeHw,
  onChangeSubTab,
  onChangeOverrides,
  onToggleSelect,
  onAddCompare,
  onGoHwSetup,
  onCopyShareLink,
  onNotify,
  previewHw = null,
  previewLabel = null,
  onSetPreviewHw,
  onExitPreviewHw,
  onApplyPreviewHw,
  onOpenInCatalog,
  onExploreArchFamily,
  onOpenEngineGuide,
  onAddCompareWithOptions,
}) => {
  const { locale, t } = useLocale();
  const isEn = locale === "en";
  const [stageIdx, setStageIdx] = useState(0);
  const [cmdIdx, setCmdIdx] = useState(0);
  const [showFeatured, setShowFeatured] = useState(false);
  const [showBenchQuick, setShowBenchQuick] = useState(false);
  const [showAllQuickQuants, setShowAllQuickQuants] = useState(false);
  const [wrapCli, setWrapCli] = useState(false);
  const [localPreview, setLocalPreview] = useState<{ hw: HwSpec; label: string } | null>(null);
  const [showReversePc, setShowReversePc] = useState(false);
  const [reverseKeepCtx, setReverseKeepCtx] = useState(true);
  const [showAppliedDetail, setShowAppliedDetail] = useState(false);
  const [matrixMode, setMatrixMode] = useState<"preset" | "current">("preset");
  const [fallbackCopyText, setFallbackCopyText] = useState<string | null>(null);
  const [communityData, setCommunityData] = useState<CommunityBenchmarksV1 | null>(null);
  const [xrayOkSlugs, setXrayOkSlugs] = useState<Set<string> | null>(null);
  const pendingBenchScrollRef = useRef(false);
  const mountedRef = useRef(true);
  const copyReqIdRef = useRef(0);
  const activeCmdCodeRef = useRef("");

  // Invalidate active clipboard promise on unmount & dismiss stale fallback box when another surface claims clipboard
  useEffect(() => {
    mountedRef.current = true;
    const unsub = subscribeClipboardReq((seq) => {
      if (seq !== copyReqIdRef.current) setFallbackCopyText(null);
    });
    return () => {
      unsub();
      mountedRef.current = false;
      if (isLatestClipboardReq(copyReqIdRef.current)) bumpClipboardReq();
      copyReqIdRef.current = 0;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void loadCommunityBenchmarks().then((data) => {
      if (active && data) setCommunityData(data);
    });
    void loadXrayIndex()
      .then((idx) => {
        if (active) setXrayOkSlugs(new Set(idx.models.filter((m) => m.status === "ok").map((m) => m.slug)));
      })
      .catch(() => {
        /* ignore optional badge */
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!pendingBenchScrollRef.current) return;
    if (subTab !== "perf" && subTab !== "scenarios") return;
    pendingBenchScrollRef.current = false;
    requestAnimationFrame(() => {
      document.getElementById("wb-community-benchmarks")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [subTab]);

  useEffect(() => {
    setLocalPreview(null);
  }, [previewHw]);

  const activePreviewHw = localPreview?.hw ?? previewHw ?? null;
  const activePreviewLabel = localPreview?.label ?? previewLabel ?? null;
  const effectiveHw = activePreviewHw || hw;
  const activeOutTokens: CompareOutputTokens = overrides.wbOutputTokens || 128;

  const runnableRows = useMemo(() => allRows.filter((r) => r.inf?.runnable), [allRows]);
  const byName = useMemo(() => Object.fromEntries(runnableRows.map((r) => [r.model, r])), [runnableRows]);
  const groups = useMemo(() => {
    const g: Record<string, CatalogRow[]> = {};
    for (const r of runnableRows) {
      const k = `${r.sheetKey === "s2" ? "2. " : "1. "}${r.cat}`;
      (g[k] ||= []).push(r);
    }
    return Object.entries(g);
  }, [runnableRows]);

  const cfg = useMemo(
    () => resolveWorkbenchConfig(row, effectiveHw, overrides, taxonomy, locale),
    [row, effectiveHw, overrides, taxonomy, locale],
  );
  const perf = useMemo(
    () => (cfg ? estimatePerformance(row, cfg, taxonomy, locale) : null),
    [row, cfg, taxonomy, locale],
  );
  const matrix = useMemo(
    () =>
      subTab === "quants"
        ? buildQuantMatrix(row, effectiveHw, overrides, taxonomy, { mode: matrixMode, currentCfg: cfg, locale })
        : [],
    [subTab, row, effectiveHw, overrides, taxonomy, matrixMode, cfg, locale],
  );
  const cmds = useMemo(
    () => (cfg ? buildWorkbenchCommands(row, cfg, perf, taxonomy, locale) : []),
    [row, cfg, perf, taxonomy, locale],
  );
  // Reset active command tab to primary whenever the model or primary engine changes (including history navigation)
  const primaryEngineId = cfg?.engineId ?? "";
  useEffect(() => {
    setCmdIdx(0);
  }, [row.id, primaryEngineId]);
  const safeCmdIdx = Math.min(cmdIdx, Math.max(0, cmds.length - 1));
  // Invalidate stale clipboard promises & manual fallback box whenever active CLI code changes
  const activeCmdCode = cmds[safeCmdIdx]?.code ?? "";
  activeCmdCodeRef.current = activeCmdCode;
  useEffect(() => {
    if (isLatestClipboardReq(copyReqIdRef.current)) bumpClipboardReq();
    copyReqIdRef.current = 0;
    setFallbackCopyText(null);
    return () => {
      if (isLatestClipboardReq(copyReqIdRef.current)) bumpClipboardReq();
      copyReqIdRef.current = 0;
    };
  }, [row.id, safeCmdIdx, activeCmdCode]);
  const curve = useMemo(
    () => (subTab === "perf" && cfg ? buildContextCurve(row, cfg, taxonomy, locale) : []),
    [subTab, row, cfg, taxonomy, locale],
  );

  const { linkedLoras, linkedHelpers } = useMemo(() => {
    const loras: CatalogRow[] = [];
    const helpers: CatalogRow[] = [];
    for (const r of allRows) {
      if (r.id === row.id) continue;
      const bases = r.inf?.bases;
      const inBases = Array.isArray(bases) && bases.includes(row.model);
      if (r.sheetKey === "s3" && inBases) {
        loras.push(r);
      } else if (r.sheetKey === "s1" && !r.inf?.runnable) {
        let matchesHelper = inBases;
        if (!matchesHelper && (!bases || bases.length === 0) && r.inf?.base_hint) {
          const prefix = r.inf.base_hint.split("(")[0].trim();
          if (prefix === row.model) {
            matchesHelper = true;
          } else if (FAMILY_SUFFIX_RE.test(prefix)) {
            const stem = prefix.replace(FAMILY_SUFFIX_RE, "").trim();
            if (stem.length >= 4 && row.model.startsWith(stem)) matchesHelper = true;
          }
        }
        if (matchesHelper) helpers.push(r);
      }
    }
    return { linkedLoras: loras, linkedHelpers: helpers };
  }, [allRows, row.id, row.model]);

  const reversePc = useMemo(
    () => (showReversePc ? findCompatiblePresetsForModel(row, effectiveHw, taxonomy, reverseKeepCtx, locale) : null),
    [showReversePc, row, effectiveHw, taxonomy, reverseKeepCtx, locale],
  );

  const archPeerCount = useMemo(() => {
    const famId = cfg?.arch?.id;
    if (!famId) return 0;
    return allRows.filter((r) => r.arch?.family === famId).length;
  }, [allRows, cfg?.arch?.id]);

  const curPid = activePresetId(effectiveHw);
  const modelBenchmarks = useMemo(
    () =>
      getBenchmarksForModel(communityData, row.id, {
        hwPresetId: curPid,
        engineId: cfg?.engineId ?? null,
      }),
    [communityData, row.id, curPid, cfg?.engineId],
  );
  const benchmarkedQuickModels = useMemo(
    () => buildBenchmarkedModelSummaries(communityData, runnableRows, curPid),
    [communityData, runnableRows, curPid],
  );

  if (!cfg || !perf) {
    return (
      <div className="rounded-xl border border-[var(--border)] p-8 text-center text-sm text-[var(--muted)]">
        {isEn ? "Please select an analyzable model." : "분석 가능한 모델을 선택해 주세요."}
      </div>
    );
  }

  const budget = getHwBudget(effectiveHw, locale);
  const isLlm = isLlmRole(row.inf.role);
  const isEngineBlocked = Boolean(cfg.engineBlocked);
  const estimatedDecodeTps =
    cfg.scenario.id === "my_rig" && !isEngineBlocked && perf.kind === "llm" ? perf.decodeTps : null;
  const handleJumpBenchmarks = () => {
    if (subTab === "scenarios" || subTab === "perf") {
      document.getElementById("wb-community-benchmarks")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      pendingBenchScrollRef.current = true;
      onChangeSubTab("perf");
    }
  };
  const repoId = getRepoId(row);
  const activeCmd = cmds[safeCmdIdx];
  const isBlockedCmd = isEngineBlocked || activeCmd?.id === "blocked";
  const activeSpec = taxonomy.specDecoders[cfg.specId];
  const activeAttn = taxonomy.attentionKernels[cfg.attnId];
  // Evaluate target alt engine memory feasibility so unsupported alt tabs warn clearly before copy
  const altPerfByEngineId: Record<string, ReturnType<typeof estimatePerformance>> = {};
  if (!isEngineBlocked && isLlm) {
    for (const c of cmds) {
      if (!c.engineId || c.engineId === cfg.engineId || !taxonomy.engines[c.engineId]) continue;
      const altEng = taxonomy.engines[c.engineId];
      const altKv = hasDecodeKvCache(row, cfg.arch) ? resolveEngineKv(cfg.requestedKv ?? cfg.kv, altEng) : "-";
      const altSpec = resolveEngineSpec(cfg.requestedSpec ?? cfg.specId, c.engineId, cfg.arch, altEng);
      const altAttnRes = resolveEngineAttn(
        cfg.requestedAttn ?? (cfg.attnAutoAdjusted ? cfg.scenario.attnDefault || "auto" : cfg.attnId || "auto"),
        cfg.simHw.plat,
        altEng,
        cfg.arch,
        taxonomy,
        altKv,
        row,
      );
      altPerfByEngineId[c.engineId] = estimatePerformance(
        row,
        {
          scenario: cfg.scenario,
          engine: altEng,
          quant: cfg.quant,
          kv: altKv,
          ctx: cfg.ctx,
          nativeCtxTokens: cfg.nativeCtxTokens,
          specId: altSpec,
          attnId: altAttnRes.attnId,
          promptLen: cfg.promptLen,
          simHw: cfg.simHw,
          arch: cfg.arch,
        },
        taxonomy,
        locale,
      );
    }
  }
  const activeAltPerf =
    activeCmd?.engineId && activeCmd.engineId !== cfg.engineId ? altPerfByEngineId[activeCmd.engineId] : undefined;

  const handleSelectPreview = (next: { hw: HwSpec; label: string }) => {
    if (onSetPreviewHw) {
      setLocalPreview(null);
      onSetPreviewHw(next);
    } else {
      setLocalPreview(next);
    }
  };

  const handleApplyPreview = () => {
    if (localPreview) {
      const label = localPreview.label;
      onChangeHw({ ...localPreview.hw });
      setLocalPreview(null);
      if (previewHw) {
        if (onSetPreviewHw) onSetPreviewHw(null);
        else onExitPreviewHw?.();
      }
      onNotify(isEn ? `Applied '${label}' as My PC.` : `'${label}'을 내 PC로 적용했습니다.`);
      return;
    }
    if (previewHw) {
      if (onApplyPreviewHw) {
        onApplyPreviewHw();
      } else {
        const label = previewLabel || budget.effectiveGpuLabel;
        onChangeHw({ ...previewHw });
        onSetPreviewHw?.(null);
        onNotify(isEn ? `Applied '${label}' as My PC.` : `'${label}'을 내 PC로 적용했습니다.`);
      }
    }
  };

  const handleExitPreview = () => {
    if (localPreview) {
      setLocalPreview(null);
      if (onSetPreviewHw && previewHw) onSetPreviewHw(null);
      return;
    }
    if (onExitPreviewHw) onExitPreviewHw();
    else onSetPreviewHw?.(null);
  };

  const pickQuant = (quantId: string) => {
    // Re-selecting the already active quantization row preserves manual wbEngine and overrides
    if (quantId === cfg.quant.id) return;
    onChangeOverrides({
      ...overrides,
      wbQuantId: quantId,
      wbEngine: null, // auto-reconcile engine for chosen quant format
    });
    setCmdIdx(0);
  };

  const pickScenario = (sc: ScenarioId) => {
    onChangeOverrides({
      ...overrides,
      wbScenario: sc,
      wbEngine: null,
      wbQuantId: null,
      wbKv: null,
      wbSpec: null,
      wbAttn: null,
    });
    setCmdIdx(0);
  };

  const copyText = (text: string, msg: string) => {
    const reqId = claimClipboardReq();
    copyReqIdRef.current = reqId;
    if (!navigator.clipboard?.writeText) {
      if (text === activeCmdCodeRef.current) setFallbackCopyText(text);
      onNotify(
        isEn
          ? "Clipboard auto-copy unavailable — copy manually (Ctrl+C) from the box below."
          : "클립보드 자동 복사 불가 — 아래 상자에서 직접 복사(Ctrl+C)하세요.",
      );
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => {
        if (!mountedRef.current || reqId !== copyReqIdRef.current || !isLatestClipboardReq(reqId) || text !== activeCmdCodeRef.current) return;
        setFallbackCopyText(null);
        onNotify(msg);
      },
      () => {
        if (!mountedRef.current || reqId !== copyReqIdRef.current || !isLatestClipboardReq(reqId) || text !== activeCmdCodeRef.current) return;
        setFallbackCopyText(text);
        onNotify(
          isEn
            ? "Clipboard auto-copy failed — copy manually (Ctrl+C) from the box below."
            : "클립보드 자동 복사 실패 — 아래 상자에서 직접 복사(Ctrl+C)하세요.",
        );
      },
    );
  };

  const blockedBanner = isEngineBlocked ? (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-[var(--err)]/50 bg-[var(--b-err-bg)] px-3 py-2 text-2xs text-[var(--b-err-fg)]"
    >
      <div className="min-w-0 space-y-0.5">
        <div className="font-extrabold">{t("wbBlockedTitle")}</div>
        <div className="break-keep font-medium">{cfg.engineBlockedReason || t("wbBlockedDesc")}</div>
      </div>
    </div>
  ) : null;

  const subTabs: { id: WorkbenchSubTab; label: string }[] = [
    { id: "scenarios", label: t("wbTabScenarios") },
    { id: "quants", label: `${t("wbTabQuants")} (${cfg.allCands.length}${isEn ? "" : "종"})` },
    { id: "perf", label: t("wbTabPerf") },
    { id: "options", label: t("wbTabOptions") },
    { id: "blueprint", label: t("wbTabBlueprint") },
  ];

  return (
    <div className="space-y-4">
      {/* Virtual Preview PC Banner */}
      {activePreviewHw && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-4 py-2.5 text-xs">
          <span className="break-keep font-bold text-[var(--text)]">
            🔍 {isEn ? "Virtual Preview PC" : "가상 미리보기 PC"}: {activePreviewLabel || budget.effectiveGpuLabel}{" "}
            <span className="font-normal text-[var(--muted)]">
              ({isEn ? "your saved PC profile is unchanged" : "저장된 내 PC는 변경되지 않음"})
            </span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleApplyPreview}
              className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)] hover:opacity-90"
            >
              {t("wbApplyPreview")}
            </button>
            <button
              type="button"
              onClick={handleExitPreview}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-2xs font-semibold hover:border-[var(--accent)]"
            >
              {t("wbExitPreview")}
            </button>
          </div>
        </div>
      )}

      {/* Header & Live Performance Ribbon */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <label htmlFor="wb-model-select" className="text-xs font-extrabold">
              🔬 {t("wbSelectModel")}
            </label>
            <select
              id="wb-model-select"
              value={row.id}
              onChange={(e) => {
                const next = runnableRows.find((r) => r.id === e.target.value);
                if (next) {
                  setStageIdx(0);
                  setCmdIdx(0);
                  onSelectModel(next);
                }
              }}
              className="min-w-0 max-w-full w-full sm:w-auto [contain:paint] focus-visible:outline-2 focus-visible:outline-offset-[-2px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-semibold"
            >
              {groups.map(([g, list]) => (
                <optgroup key={g} label={g}>
                  {list.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.model} ({fmtGB(r.orig_gb)} GB{r.inf.is_moe ? ` · ${r.inf.params_b}B-A${r.inf.active_b}B` : ""})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <ModBadge mod={row.mod} />
            <PrecBadge prec={row.prec} grp={row.p_grp} wrap />
            {cfg.arch && <span className="badge badge-wrap b-custom">{cfg.arch.attentionBadge}</span>}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onToggleSelect(row.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                selected.has(row.id)
                  ? "border border-[var(--border)] bg-[var(--surface2)]"
                  : "bg-[var(--accent)] text-[var(--on-accent)]"
              }`}
            >
              {selected.has(row.id)
                ? isEn ? "✅ In Basket" : "✅ 보관함 담김"
                : isEn ? "+ Basket" : "+ 보관함"}
            </button>
            <button
              type="button"
              onClick={() =>
                onAddCompareWithOptions
                  ? onAddCompareWithOptions(row, cfg.promptLen, activeOutTokens)
                  : onAddCompare(row)
              }
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              {isEn ? "⚖️ Compare VS" : "⚖️ VS 비교"}
            </button>
            <button
              type="button"
              onClick={onCopyShareLink}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              {isEn ? "🔗 Deep Link" : "🔗 딥링크 복사"}
            </button>
            <CopyLlmButton
              size="xs"
              resetKey={`${row.id}|${cfg.scenario.id}|${cfg.engineId}|${cfg.quant.id}|${cfg.kv}|${cfg.specId}|${cfg.attnId}|${cfg.ctx}|${cfg.promptLen}|${activeCmdCode}|${cfg.simHw.plat}:${cfg.simHw.vram}:${cfg.simHw.gpus}:${cfg.simHw.ram}:${cfg.simHw.profile || ""}:${cfg.simHw.macChip || ""}|${locale}`}
              buildMarkdown={() =>
                buildWorkbenchLlmMd({
                  row,
                  hw: effectiveHw,
                  cfg,
                  perf,
                  cmd: activeCmd ?? null,
                  taxonomy,
                  locale,
                })
              }
              onNotify={onNotify}
            />
            <a
              href={row.link_url}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              {t("hfOriginal")}
            </a>
          </div>
        </div>

        {/* Concise Model Note */}
        {row.note?.trim() && (
          <p
            lang={isEn && KOREAN_CHAR_RE.test(row.note) ? "ko" : undefined}
            className="m-0 break-keep text-2xs leading-relaxed text-[var(--muted)]"
          >
            📝 {row.note}
            {isEn && KOREAN_CHAR_RE.test(row.note) && (
              <span lang="en" className="ml-1.5 opacity-75">
                (Korean curation note)
              </span>
            )}
          </p>
        )}

        {/* Linked LoRAs (s3) & Helper / Drafter Models (s1 non-runnable) */}
        {(linkedLoras.length > 0 || linkedHelpers.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)]/70 bg-[var(--surface2)]/60 px-2.5 py-2 text-2xs">
            {linkedLoras.length > 0 && (
              <>
                <span className="font-bold text-[var(--muted)]">
                  🧩 {t("wbLinkedLoras")} ({linkedLoras.length}):
                </span>
                {linkedLoras.map((lr) => {
                  const isSel = selected.has(lr.id);
                  return (
                    <span
                      key={lr.id}
                      className="inline-flex flex-wrap items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5"
                    >
                      <span className="font-semibold text-[var(--text)]">{lr.model}</span>
                      <span className="font-mono text-3xs text-[var(--muted)] tabular-nums">({fmtGB(lr.orig_gb)}G)</span>
                      <button
                        type="button"
                        onClick={() => onToggleSelect(lr.id)}
                        className={`rounded px-1.5 py-0.5 text-3xs font-bold ${
                          isSel
                            ? "bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]"
                            : "bg-[var(--accent)] text-[var(--on-accent)] hover:opacity-90"
                        }`}
                      >
                        {isSel ? (isEn ? "✓ Added" : "✓ 담김") : isEn ? "+ Add" : "+ 담기"}
                      </button>
                      {onOpenInCatalog && (
                        <button
                          type="button"
                          onClick={() => onOpenInCatalog(lr)}
                          className="rounded border border-[var(--border)] px-1.5 py-0.5 text-3xs font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
                        >
                          {isEn ? "Catalog" : "카탈로그"}
                        </button>
                      )}
                    </span>
                  );
                })}
              </>
            )}
            {linkedHelpers.length > 0 && (
              <>
                <span className="font-bold text-[var(--muted)]">
                  🛠️ {t("wbLinkedHelpers")} ({linkedHelpers.length}):
                </span>
                {linkedHelpers.map((hp) => {
                  const isSel = selected.has(hp.id);
                  return (
                    <span
                      key={hp.id}
                      className="inline-flex flex-wrap items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5"
                    >
                      <span className="font-semibold text-[var(--text)]">{hp.model}</span>
                      <span className="font-mono text-3xs text-[var(--muted)] tabular-nums">({fmtGB(hp.orig_gb)}G)</span>
                      <button
                        type="button"
                        onClick={() => onToggleSelect(hp.id)}
                        className={`rounded px-1.5 py-0.5 text-3xs font-bold ${
                          isSel
                            ? "bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]"
                            : "bg-[var(--accent)] text-[var(--on-accent)] hover:opacity-90"
                        }`}
                      >
                        {isSel ? (isEn ? "✓ Added" : "✓ 담김") : isEn ? "+ Add" : "+ 담기"}
                      </button>
                      {onOpenInCatalog && (
                        <button
                          type="button"
                          onClick={() => onOpenInCatalog(hp)}
                          className="rounded border border-[var(--border)] px-1.5 py-0.5 text-3xs font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
                        >
                          {isEn ? "Catalog" : "카탈로그"}
                        </button>
                      )}
                    </span>
                  );
                })}
              </>
            )}
          </div>
        )}

        {/* Compact Quick Model Switcher (hidden on mobile until expanded so hero stays above the fold) */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowFeatured((v) => !v)}
              aria-expanded={showFeatured}
              className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-bold hover:border-[var(--accent)]"
            >
              {showFeatured ? (isEn ? "Hide Featured ▴" : "주요 모델 접기 ▴") : `${t("wbFeaturedToggle")} ▾`}
            </button>
            {benchmarkedQuickModels.length > 0 && (
              <button
                type="button"
                onClick={() => setShowBenchQuick((v) => !v)}
                aria-expanded={showBenchQuick}
                className={`rounded-md border px-2 py-0.5 text-2xs font-bold transition ${
                  showBenchQuick
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)] hover:border-[var(--accent)]"
                }`}
              >
                📊{" "}
                {isEn
                  ? `Measured Models (${benchmarkedQuickModels.length}) ${showBenchQuick ? "▴" : "▾"}`
                  : `챈 실측 모델 (${benchmarkedQuickModels.length}종) ${showBenchQuick ? "▴" : "▾"}`}
              </button>
            )}
            <div className={`${showFeatured ? "flex" : "hidden sm:flex"} flex-wrap items-center gap-1.5`}>
              {(showFeatured ? FEATURED_MODELS : FEATURED_MODELS.slice(0, 4))
                .map((name) => byName[name])
                .filter(Boolean)
                .map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setStageIdx(0);
                      setCmdIdx(0);
                      onSelectModel(r);
                    }}
                    className={`rounded-full border px-2.5 py-0.5 text-2xs font-semibold ${
                      r.id === row.id
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                    }`}
                  >
                    {r.model.replace(" Instruct", "").replace(" (+M3.1-Flash)", "")}
                  </button>
                ))}
            </div>
          </div>

          {showBenchQuick && benchmarkedQuickModels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)]/35 px-2.5 py-1.5">
              <span className="text-3xs font-bold text-[var(--muted)]">
                {isEn ? "Quick-switch models with ArcaLive measurements:" : "실측 연동 모델 바로 전환:"}
              </span>
              {benchmarkedQuickModels.map((item) => (
                <button
                  key={item.row.id}
                  type="button"
                  onClick={() => {
                    setStageIdx(0);
                    setCmdIdx(0);
                    onSelectModel(item.row);
                  }}
                  className={`rounded-full border px-2.5 py-0.5 text-2xs font-semibold tabular-nums ${
                    item.row.id === row.id
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"
                  }`}
                >
                  {item.row.model.replace(" Instruct", "")}{" "}
                  <span className="opacity-80">({item.count})</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* PC Quick Selector Bar + Reverse PC Finder Toggle */}
        <div className="space-y-2 border-t border-[var(--border)] pt-2.5 text-xs">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <strong>
                {activePreviewHw
                  ? isEn ? "🔍 Preview PC:" : "🔍 미리보기 PC:"
                  : isEn ? "🖥️ My PC:" : "🖥️ 내 PC:"}
              </strong>
              <select
                aria-label={isEn ? "Select PC hardware preset" : "PC 하드웨어 프리셋 선택"}
                value={curPid || ""}
                onChange={(e) => {
                  const p = HW_PRESETS.find((x) => x.id === e.target.value);
                  if (p) {
                    setLocalPreview(null);
                    if (previewHw) {
                      if (onSetPreviewHw) onSetPreviewHw(null);
                      else onExitPreviewHw?.();
                    }
                    onChangeHw({ ...p.hw });
                  }
                }}
                className="min-w-0 max-w-full w-full sm:w-auto [contain:paint] focus-visible:outline-2 focus-visible:outline-offset-[-2px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs"
              >
                <option value="">
                  {isEn ? "Custom" : "커스텀"} ({budget.effectiveGpuLabel})
                </option>
                {PRESET_GROUPS.map((grp) => (
                  <optgroup key={grp.id} label={tPresetGroup(grp.id, locale)}>
                    {HW_PRESETS.filter((p) => p.grp === grp.id).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} ({p.sub})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowReversePc((v) => !v)}
                aria-expanded={showReversePc}
                className={`rounded-md border px-2 py-1 text-2xs font-bold transition ${
                  showReversePc
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                }`}
              >
                {t("wbReversePcBtn")} {showReversePc ? "▴" : "▾"}
              </button>
              <button type="button" onClick={onGoHwSetup} className="rounded-md border border-[var(--border)] px-2 py-1 text-2xs">
                {isEn ? "Edit Specs →" : "세부 스펙 수정 →"}
              </button>
              {effectiveHw.plat !== "apple" ? (
                <div className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-3xs font-bold">
                  {(["windows", "linux"] as OsId[]).map((o) => {
                    const active = getEffectiveOs(effectiveHw) === o;
                    return (
                      <button
                        key={o}
                        type="button"
                        onClick={() => onChangeHw({ ...effectiveHw, os: o })}
                        className={`rounded px-1.5 py-0.5 ${
                          active ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                        }`}
                      >
                        {o === "windows" ? "Win" : "Linux"}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-3xs font-bold text-[var(--muted)]">
                  macOS
                </span>
              )}
              {onOpenEngineGuide && (
                <button
                  type="button"
                  onClick={onOpenEngineGuide}
                  className="rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                >
                  {isEn ? "🔥 Engines & OS" : "🔥 엔진·OS 가이드"}
                </button>
              )}
            </div>
            <span className="text-[var(--muted)]">
              {t("originalSize")} <strong>{fmtGB(row.orig_gb)} GB</strong> ·{" "}
              {row.inf.is_moe ? (
                <>
                  <strong>
                    {row.inf.params_b}B ({isEn ? `active ${row.inf.active_b}B` : `활성 ${row.inf.active_b}B`})
                  </strong>
                </>
              ) : (
                <strong>{row.inf.params_b || "-"}B</strong>
              )}{" "}
              ·{" "}
              {hasExtendedCtx(row.inf) ? (
                <>
                  {isEn ? "Native Ctx" : "기본 문맥"}{" "}
                  <strong>{fmtCtxK(row.inf.native_ctx_k!)}</strong>{" "}
                  ({isEn ? "YaRN Ext" : "YaRN 확장"}{" "}
                  <strong>{fmtCtxK(row.inf.max_ctx_k!)}</strong>)
                </>
              ) : (
                <>
                  {isEn ? "Max Ctx" : "최대 문맥"}{" "}
                  <strong>{row.inf.max_ctx_k ? fmtCtxK(row.inf.max_ctx_k) : "-"}</strong>
                </>
              )}
            </span>
          </div>

          {showReversePc && reversePc && (
            <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3 text-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 font-bold">
                  <span>
                    💻 {row.model}{" "}
                    {isEn
                      ? `Compatible PC Presets (${reversePc.totalPresets}):`
                      : `호환 PC 프리셋 (${reversePc.totalPresets}종):`}
                  </span>
                  <span className="badge b-ok">
                    🟢 {isEn ? "Full" : "풀"} {reversePc.full.length}
                  </span>
                  <span className="badge b-warn">
                    🟡 {isEn ? "Hybrid" : "혼합"} {reversePc.hybrid.length}
                  </span>
                  <span className="badge b-err">
                    🔴 {isEn ? "Over" : "초과"} {reversePc.over.length}
                  </span>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--muted)]">
                  <input
                    type="checkbox"
                    checked={reverseKeepCtx}
                    onChange={(e) => setReverseKeepCtx(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>
                    {isEn
                      ? `Keep current ctx (${fmtCtx(effectiveHw.ctx)}) & mode`
                      : `현재 문맥(${fmtCtx(effectiveHw.ctx)})·모드 유지`}
                  </span>
                </label>
              </div>
              <p className="m-0 text-3xs text-[var(--muted)]">
                {isEn
                  ? "Click a preset chip to switch to virtual preview without changing your saved PC (apply from the top banner)."
                  : "프리셋 칩을 클릭하면 저장된 내 PC를 바꾸지 않고 가상 미리보기로 즉시 전환됩니다 (상단 배너에서 내 PC 적용 가능)."}
              </p>

              {(
                [
                  {
                    key: "full",
                    title: `🟢 ${t("fullVram")}`,
                    items: reversePc.full,
                    cls: "border-[var(--ok)]/40 bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]",
                  },
                  {
                    key: "hybrid",
                    title: `🟡 ${t("hybridOffload")}`,
                    items: reversePc.hybrid,
                    cls: "border-[var(--warn)]/40 bg-[var(--b-warn-bg)] text-[var(--b-warn-fg)]",
                  },
                  {
                    key: "over",
                    title: `🔴 ${t("overSpec")}`,
                    items: reversePc.over,
                    cls: "border-[var(--err)]/35 bg-[var(--surface)] text-[var(--muted)]",
                  },
                ] as const
              ).map((grp) =>
                grp.items.length > 0 ? (
                  <div key={grp.key} className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 font-bold text-[var(--muted)]">{grp.title} ({grp.items.length}):</span>
                    {grp.items.map((m) => {
                      const isCurrent = m.preset.id === curPid;
                      return (
                        <button
                          key={m.preset.id}
                          type="button"
                          onClick={() => handleSelectPreview({ hw: { ...m.effHw }, label: m.preset.label })}
                          title={`${m.preset.label} (${m.preset.sub}) — ${m.ev.quant} · ${m.ev.speedNote}`}
                          className={`rounded-md border px-2 py-0.5 font-semibold transition hover:border-[var(--accent)] ${
                            isCurrent ? "border-[var(--accent)] ring-1 ring-[var(--accent)]" : ""
                          } ${grp.cls}`}
                        >
                          {m.preset.label}
                          {isCurrent ? " ✓" : ""}
                        </button>
                      );
                    })}
                  </div>
                ) : null,
              )}
            </div>
          )}
        </div>

        {/* Verdict-First Summary & P2 "Why It Doesn't Fit" Interactive Check */}
        <div className="space-y-3 border-t border-[var(--border)] pt-3">
          {(() => {
            const pcOriginText = activePreviewHw
              ? t("wbPreviewBasis")
              : hwSource === "default"
                ? isEn
                  ? "Example PC (Estimated)"
                  : "예시 PC 기준 (이론 추정)"
                : hwSource === "shared"
                  ? isEn
                    ? "Shared PC (Estimated)"
                    : "공유 PC 기준 (이론 추정)"
                  : t("wbMyRigBasis");

            const isNonOffloadOver =
              perf.kind === "llm" &&
              !cfg.engine.supportsOffload &&
              (perf.ramOffloadGb > 1e-4 || perf.ssdSpillGb > 1e-4);
            const isTensorFoldUnverified =
              perf.kind === "llm" && perf.memoryUnsupportedReason === "tensorfold_unverified";
            const isNoNvmeSpill =
              perf.kind === "llm" &&
              !isNonOffloadOver &&
              !cfg.engine.supportsNvme &&
              perf.ssdSpillGb > 1e-4;
            const isNonLlmOverMem =
              !isEngineBlocked &&
              perf.kind !== "llm" &&
              perf.kind !== "unsupported" &&
              (perf.ssdSpillGb > 1e-4 || Boolean(perf.memoryUnsupported));
            const isMediaBelowMinSwap =
              !isEngineBlocked &&
              perf.kind === "media" &&
              perf.memoryUnsupportedReason === "below_min_swap_vram";
            const isNvmeSpill =
              perf.kind === "llm" && !isNonOffloadOver && !isNoNvmeSpill && perf.ssdSpillGb > 0.1;
            const isTightMemOver =
              perf.kind === "llm" && !isNonOffloadOver && !isNoNvmeSpill && !isNvmeSpill && perf.ssdSpillGb > 1e-4;
            const isCtxOver = perf.kind === "llm" && cfg.promptLen + activeOutTokens > cfg.ctx;
            const altPromptLen =
              cfg.scenario.id === "my_rig" && cfg.scenario.ctx > 0 && cfg.promptLen > cfg.scenario.ctx
                ? cfg.scenario.ctx
                : cfg.promptLen > 2048
                  ? 2048
                  : 8192;
            const altPerf =
              perf.kind === "llm" && (isNonOffloadOver || isNoNvmeSpill || isNvmeSpill || isTightMemOver || isCtxOver || perf.ttftSec > 20)
                ? (() => {
                    try {
                      const altCfg = resolveWorkbenchConfig(
                        row,
                        effectiveHw,
                        { ...overrides, wbPromptLen: altPromptLen },
                        taxonomy,
                        locale,
                      );
                      return altCfg ? estimatePerformance(row, altCfg, taxonomy, locale) : null;
                    } catch {
                      return null;
                    }
                  })()
                : null;

            const verdictHeadline = isEngineBlocked
              ? t("blockedPlatform")
              : isTensorFoldUnverified && perf.kind === "llm"
                ? isEn
                  ? `Exceeds full-VRAM limit by ${fmtSpillDecimal(perf.ramOffloadGb + perf.ssdSpillGb)} — ${cfg.engine.name} has no verified offload path modeled for this config`
                  : `가용 VRAM 한도 ${fmtSpillDecimal(perf.ramOffloadGb + perf.ssdSpillGb)} 초과 — ${cfg.engine.name}은 현재 구성에 검증된 오프로드 경로가 모델링되지 않음`
                : isNonOffloadOver && perf.kind === "llm"
                  ? isEn
                    ? `Exceeds full-VRAM limit by ${fmtSpillDecimal(perf.ramOffloadGb + perf.ssdSpillGb)} — ${cfg.engine.name} does not support RAM offload or NVMe streaming`
                    : `가용 VRAM 한도 ${fmtSpillDecimal(perf.ramOffloadGb + perf.ssdSpillGb)} 초과 — ${cfg.engine.name}은 RAM 오프로드·NVMe 스트리밍 미지원`
                  : isNoNvmeSpill && perf.kind === "llm"
                    ? isEn
                      ? `Exceeds usable memory by ${fmtSpillDecimal(perf.ssdSpillGb)} — ${cfg.engine.name} does not support NVMe streaming`
                      : `가용 메모리 ${fmtSpillDecimal(perf.ssdSpillGb)} 초과 — ${cfg.engine.name}은 NVMe 스트리밍 미지원`
                    : isNvmeSpill && perf.kind === "llm"
                      ? isEn
                        ? `Exceeds standard VRAM+RAM — est. ${perf.ssdSpillGb.toFixed(1)} GB NVMe streaming bottleneck`
                        : `표준 구동 조건 초과 — 극한 압축 시 SSD 약 ${perf.ssdSpillGb.toFixed(1)} GB 병목 예상`
                      : isTightMemOver && perf.kind === "llm"
                        ? isEn
                          ? `Exceeds full-resident limit by ${fmtNvmeSpill(perf.ssdSpillGb)} at ${fmtCtx(cfg.promptLen)} input — est. ~${fmtNum(perf.decodeTps)} tok/s (swap risk)`
                          : `${fmtCtx(cfg.promptLen)} 입력 기준 풀상주 한도 ${fmtNvmeSpill(perf.ssdSpillGb)} 초과 — 예상 ~${fmtNum(perf.decodeTps)} tok/s (스왑 주의)`
                        : perf.kind === "llm"
                          ? isEn
                            ? `Estimated ~${fmtNum(perf.decodeTps)} tok/s decode · TTFT ${fmtSecMs(perf.ttftSec, locale)}`
                            : `예상 생성 ~${fmtNum(perf.decodeTps)} tok/s · 첫 토큰 ${fmtSecMs(perf.ttftSec, locale)} (이론 추정)`
                          : isMediaBelowMinSwap
                            ? isEn
                              ? "Usable GPU VRAM is below BlockSwap minimum (cannot run)"
                              : "가용 GPU VRAM이 BlockSwap 최소 요구치 미달 (실행 불가)"
                            : isNonLlmOverMem
                              ? isEn
                                ? `Exceeds usable physical memory by ${fmtSpillDecimal(perf.ssdSpillGb)} (NVMe streaming unsupported)`
                                : `가용 물리 메모리 한도 ${fmtSpillDecimal(perf.ssdSpillGb)} 초과 (NVMe 스트리밍 미지원)`
                              : cfg.scenario.title;

            return (
              <div
                className={`rounded-xl border p-3.5 ${
                  isEngineBlocked || isNonOffloadOver || isNoNvmeSpill || isNonLlmOverMem || isNvmeSpill || isTightMemOver
                    ? "border-[var(--warn)]/60 bg-[var(--b-warn-bg)]/40"
                    : "border-[var(--border)] bg-[var(--surface2)]/60"
                }`}
              >
                <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-3xs font-bold">
                      <span className="text-[var(--accent)]">
                        {cfg.scenario.id === "my_rig" ? pcOriginText : `${t("wbVirtualScenario")}: ${cfg.simLabel}`}
                      </span>
                      <span aria-hidden="true" className="text-[var(--border)]">·</span>
                      <span className="text-[var(--muted)]">
                        {isEngineBlocked ? t("blockedPlatform") : `${cfg.engine.name} · ${cfg.quant.label}`}
                      </span>
                      {cfg.scenario.id !== "my_rig" && (
                        <button
                          type="button"
                          onClick={() => pickScenario("my_rig")}
                          className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[var(--text)] hover:border-[var(--accent)]"
                        >
                          {t("wbReturnMyRig")}
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-extrabold text-[var(--text)]">{verdictHeadline}</p>
                    <p className="mt-0.5 text-3xs text-[var(--muted)] tabular-nums">
                      {hasExtendedCtx(row.inf)
                        ? isEn
                          ? `Native ${fmtCtxK(row.inf.native_ctx_k!)} (YaRN ext ${fmtCtxK(row.inf.max_ctx_k!)}) · PC target ${fmtCtxK(Math.round(effectiveHw.ctx / 1024))} · Active config ${fmtCtx(cfg.ctx)}`
                          : `기본 ${fmtCtxK(row.inf.native_ctx_k!)} (YaRN 확장 ${fmtCtxK(row.inf.max_ctx_k!)}) · PC 목표 ${fmtCtxK(Math.round(effectiveHw.ctx / 1024))} · 현재 구성 ${fmtCtx(cfg.ctx)}`
                        : isEn
                          ? `Model max ${fmtCtxK(row.inf.max_ctx_k || 128)} · PC target ${fmtCtxK(Math.round(effectiveHw.ctx / 1024))} · Active config ${fmtCtx(cfg.ctx)}`
                          : `모델 최대 ${fmtCtxK(row.inf.max_ctx_k || 128)} · PC 목표 ${fmtCtxK(Math.round(effectiveHw.ctx / 1024))} · 현재 구성 ${fmtCtx(cfg.ctx)}`}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onChangeSubTab("options");
                        requestAnimationFrame(() => {
                          document.getElementById("wb-subtab-body")?.scrollIntoView({ behavior: "smooth", block: "start" });
                        });
                      }}
                      className="min-h-[36px] rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--on-accent)] hover:opacity-95"
                    >
                      {isEn ? "View CLI Command →" : "실행 명령(CLI) 보기 →"}
                    </button>
                    {row.arch?.family && (
                      <a
                        href={buildAtlasSubpageUrl(
                          import.meta.env.BASE_URL || "/",
                          { tab: "arch", familyId: row.arch.family, modelSlug: row.slug },
                          locale,
                          { explicitLang: true },
                        )}
                        className="inline-flex min-h-[36px] items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                      >
                        {isEn ? "2D Arch Atlas ↗" : "2D 아키텍처 도감 ↗"}
                      </a>
                    )}
                    {xrayOkSlugs?.has(row.slug) && (
                      <a
                        href={buildXraySubpageUrl(
                          import.meta.env.BASE_URL || "/",
                          { tab: "inspect", slug: row.slug },
                          locale,
                        )}
                        className="inline-flex min-h-[36px] items-center rounded-xl border border-[var(--b-custom-fg)]/40 bg-[var(--b-custom-bg)] px-3 py-1.5 text-xs font-bold text-[var(--b-custom-fg)] hover:border-[var(--b-custom-fg)]"
                      >
                        {isEn ? "Layer X-Ray ↗" : "실물 레이어 X-Ray ↗"}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowAppliedDetail((v) => !v)}
                      aria-expanded={showAppliedDetail}
                      className="min-h-[36px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-3xs font-semibold text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      {showAppliedDetail ? (isEn ? "Hide Spec ▲" : "적용 상세 ▲") : isEn ? "Spec Details ▼" : "적용 상세 ▼"}
                    </button>
                  </div>
                </div>

                {/* P2 Interactive "Change 1 Variable & See Why" Micro-Experiment */}
                {perf.kind === "llm" && altPerf && altPerf.kind === "llm" && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)]/70 pt-2.5 text-xs">
                    <div className="min-w-0 text-[var(--text)] tabular-nums">
                      <span className="font-bold text-[var(--accent)]">
                        {isEn
                          ? altPromptLen < cfg.promptLen
                            ? "What if you cut input?"
                            : "What if you change 1 setting?"
                          : "조건 1개 바꿔 보기:"}
                      </span>{" "}
                      {isNonOffloadOver || (!cfg.engine.supportsOffload && altPerf.memoryUnsupported)
                        ? isEn
                          ? `${fmtPromptLen(cfg.promptLen)} → ${fmtPromptLen(altPromptLen)}: VRAM Over ${fmtSpillDecimal(perf.ramOffloadGb + perf.ssdSpillGb)} → ${fmtSpillDecimal(altPerf.ramOffloadGb + altPerf.ssdSpillGb)}`
                          : `입력 ${fmtPromptLen(cfg.promptLen)} → ${fmtPromptLen(altPromptLen)} 변경 시 VRAM 초과 ${fmtSpillDecimal(perf.ramOffloadGb + perf.ssdSpillGb)} → ${fmtSpillDecimal(altPerf.ramOffloadGb + altPerf.ssdSpillGb)}`
                        : isNoNvmeSpill || (!cfg.engine.supportsNvme && (perf.ssdSpillGb > 1e-4 || altPerf.ssdSpillGb > 1e-4))
                          ? isEn
                            ? `${fmtPromptLen(cfg.promptLen)} → ${fmtPromptLen(altPromptLen)}: Over Limit ${fmtSpillDecimal(perf.ssdSpillGb)} → ${fmtSpillDecimal(altPerf.ssdSpillGb)}`
                            : `입력 ${fmtPromptLen(cfg.promptLen)} → ${fmtPromptLen(altPromptLen)} 변경 시 한도 초과 ${fmtSpillDecimal(perf.ssdSpillGb)} → ${fmtSpillDecimal(altPerf.ssdSpillGb)}`
                          : isEn
                            ? `${fmtPromptLen(cfg.promptLen)} → ${fmtPromptLen(altPromptLen)}: TTFT ${fmtSecMs(perf.ttftSec, locale)} → ${fmtSecMs(altPerf.ttftSec, locale)} · SSD ${fmtSpillDecimal(perf.ssdSpillGb)} → ${fmtSpillDecimal(altPerf.ssdSpillGb)}`
                            : `입력 ${fmtPromptLen(cfg.promptLen)} → ${fmtPromptLen(altPromptLen)} 변경 시 첫 토큰 ${fmtSecMs(perf.ttftSec, locale)} → ${fmtSecMs(altPerf.ttftSec, locale)} · SSD ${fmtSpillDecimal(perf.ssdSpillGb)} → ${fmtSpillDecimal(altPerf.ssdSpillGb)}`}
                      {isNvmeSpill && altPerf.ssdSpillGb > 0.1 && (
                        <span className="ml-1 text-[var(--muted)]">
                          ({isEn ? "weight bottleneck remains" : "문맥을 줄여도 가중치 병목 유지"})
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => onChangeOverrides({ ...overrides, wbPromptLen: altPromptLen })}
                        className="min-h-[30px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-3xs font-bold hover:border-[var(--accent)]"
                      >
                        {isEn ? `Apply ${fmtPromptLen(altPromptLen)}` : `입력 ${fmtPromptLen(altPromptLen)} 적용`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowReversePc(true)}
                        className="min-h-[30px] rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2.5 py-1 text-3xs font-bold text-[var(--accent)]"
                      >
                        {isEn ? "Find Compatible PCs" : "되는 PC 비교하기"}
                      </button>
                    </div>
                  </div>
                )}

                {modelBenchmarks.length > 0 && (
                  <div className="mt-2 flex items-center gap-2 text-3xs">
                    <button
                      type="button"
                      onClick={handleJumpBenchmarks}
                      className="font-bold text-[var(--accent)] hover:underline"
                    >
                      {isEn
                        ? `Compare with ${modelBenchmarks.length} community real-world benchmarks ↓`
                        : `이 모델의 커뮤니티 실측 벤치마크 ${modelBenchmarks.length}건과 비교 ↓`}
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {showAppliedDetail && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-2xs leading-relaxed text-[var(--muted)] tabular-nums">
              <strong className="text-[var(--text)]">{isEn ? "Active Details:" : "적용 상세:"}</strong>{" "}
              {isEn ? "Scenario" : "시나리오"}{" "}
              <strong className="text-[var(--text)]">{cfg.scenario.title}</strong> · {t("engine")}{" "}
              <strong className="text-[var(--text)]">
                {isEngineBlocked ? t("blockedPlatform") : cfg.engine.name}
              </strong>{" "}
              · {t("quantization")}{" "}
              <strong className="text-[var(--text)]">{cfg.quant.label}</strong> ({cfg.quant.wGb.toFixed(1)}G)
              {isEngineBlocked ? (
                <>
                  {isLlm && !isConstantStateRow(row, cfg.arch) && (
                    <>
                      {" "}
                      · KV <strong className="text-[var(--text)]">- ({isEn ? "Not Applied" : "미적용"})</strong>
                    </>
                  )}{" "}
                  · {isEn ? "Attention" : "어텐션"}{" "}
                  <strong className="text-[var(--text)]">{isEn ? "N/A" : "미적용"}</strong> ·{" "}
                  {isEn ? "Spec" : "투기"}{" "}
                  <strong className="text-[var(--text)]">{isEn ? "N/A" : "미적용"}</strong> ·{" "}
                  {isEn ? "Prompt" : "입력"}{" "}
                  <strong className="text-[var(--text)]">{fmtPromptLen(cfg.promptLen)}</strong> /{" "}
                  {isEn ? "Out" : "출력"} <strong className="text-[var(--text)]">{activeOutTokens}</strong>
                </>
              ) : (
                <>
                  {isConstantStateRow(row, cfg.arch) ? (
                    <>
                      {" "}
                      · <strong className="text-[var(--text)]">{isEn ? "O(1) State (KV 0)" : "고정 O(1) 상태 (KV 0)"}</strong>
                    </>
                  ) : isLlm ? (
                    <>
                      {" "}
                      · KV <strong className="text-[var(--text)]">{cfg.kv}</strong>
                    </>
                  ) : null}{" "}
                  · {isEn ? "Attention" : "어텐션"}{" "}
                  <strong className="text-[var(--text)]">{activeAttn?.short || cfg.attnId}</strong>
                  {cfg.attnAutoAdjusted && (
                    <span className="ml-1 font-semibold text-[var(--warn)]">
                      ({isEn ? "auto-adjusted to compatible kernel" : "호환 커널로 자동 조정"})
                    </span>
                  )}{" "}
                  · {isEn ? "Spec" : "투기"} <strong className="text-[var(--text)]">{activeSpec?.short || "OFF"}</strong> ·{" "}
                  {isEn ? "Prompt" : "입력"}{" "}
                  <strong className="text-[var(--text)]">{fmtPromptLen(cfg.promptLen)}</strong> / {isEn ? "Out" : "출력"}{" "}
                  <strong className="text-[var(--text)]">{activeOutTokens}</strong>
                </>
              )}
            </div>
          )}

          {blockedBanner}

          {cfg.ctxRequiresExt && cfg.nativeCtxTokens && (
            <div className="flex items-start gap-1.5 rounded-lg border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-2.5 py-1.5 text-2xs font-semibold text-[var(--b-warn-fg)]">
              <span className="shrink-0">📏</span>
              <span className="break-keep">
                {isEn
                  ? `Active simulation (${fmtCtx(cfg.ctx)}) exceeds config.json native limit (${fmtCtx(cfg.nativeCtxTokens)}). Generated CLI commands are clamped to ${fmtCtx(cfg.cliSafeCtx)} unless you add explicit YaRN/RoPE scaling flags.`
                  : `현재 시뮬레이션 문맥(${fmtCtx(cfg.ctx)})이 config.json 기본 상한(${fmtCtx(cfg.nativeCtxTokens)})을 초과합니다. 생성 CLI 명령은 안전을 위해 ${fmtCtx(cfg.cliSafeCtx)}로 클램프되며, 확장 문맥은 엔진별 YaRN/RoPE 옵션을 별도 지정해야 합니다.`}
              </span>
            </div>
          )}

          {cfg.quantWarn && (
            <div className="flex items-start gap-1.5 rounded-lg border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-2.5 py-1.5 text-2xs font-semibold text-[var(--b-warn-fg)]">
              <span className="shrink-0">⚠️</span>
              <span className="break-keep">{cfg.quantWarn}</span>
            </div>
          )}
        </div>

        {/* Killer UX #2 & #4: Unified TTFT+N Completion Meter + 5-Segment Memory Stack Bar */}
        <div className="grid gap-2.5 lg:grid-cols-2">
          {perf.kind === "llm" && (
            <CompletionMeter
              perf={perf}
              ctx={cfg.ctx}
              engineName={cfg.engine.name}
              outTokens={activeOutTokens}
              onChangeOutTokens={(out) => onChangeOverrides({ ...overrides, wbOutputTokens: out })}
              modelMaxK={row.inf.max_ctx_k || 128}
              onSelectSafePrompt={(p) => onChangeOverrides({ ...overrides, wbPromptLen: p })}
            />
          )}
          <div className={perf.kind === "llm" ? "" : "lg:col-span-2"}>
            {isEngineBlocked ? (
              <div className="flex h-full items-center rounded-xl border border-[var(--err)]/40 bg-[var(--b-err-bg)] px-3 py-2.5 text-xs font-semibold text-[var(--b-err-fg)]">
                {isEn
                  ? "⛔ Memory Stack N/A — No compatible engine for this quantization format on the selected platform."
                  : "⛔ 적재 구성 산출 불가 — 선택한 플랫폼에서 이 양자화 포맷을 지원하는 추론 엔진이 없습니다."}
              </div>
            ) : (
              <MemoryStackBar
                perf={perf}
                simHw={cfg.simHw}
                isMedia={isMediaRole(row.inf.role)}
                supportsOffload={cfg.engine.supportsOffload}
                supportsNvme={isLlm ? cfg.engine.supportsNvme : false}
              />
            )}
          </div>
        </div>

        {/* Mobile Quick Jump to Active Subtab Body */}
        <div className="sm:hidden">
          <button
            type="button"
            onClick={() => {
              document.getElementById("wb-subtab-body")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-center text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
          >
            {isEn ? "↓ Jump to Active Tab" : "↓ 현재 탭 본문으로"}
          </button>
        </div>
      </section>

      {/* Sub-navigation */}
      <nav className="flex flex-wrap gap-1.5" aria-label={isEn ? "Workbench tabs" : "워크벤치 하위 탭"}>
        {subTabs.map((tItem) => (
          <button
            key={tItem.id}
            type="button"
            onClick={() => onChangeSubTab(tItem.id)}
            aria-current={subTab === tItem.id ? "page" : undefined}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
              subTab === tItem.id
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface2)]"
            }`}
          >
            {tItem.label}
          </button>
        ))}
      </nav>

      {/* Quick Quant Switcher Bar on Perf & Options (compact by default when >5 candidates) */}
      {(subTab === "perf" || subTab === "options") && (() => {
        const hasMany = cfg.allCands.length > 5;
        const compactCands = hasMany && !showAllQuickQuants
          ? Array.from(new Map([cfg.quant, ...cfg.allCands.slice(0, 3)].map((c) => [c.id, c])).values())
          : cfg.allCands;
        return (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs">
            <span className="font-bold text-[var(--muted)]">
              {isEn ? "Quick Quant Switch:" : "양자화 빠른 전환:"}
            </span>
            {compactCands.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => pickQuant(c.id)}
                className={`rounded-full border px-2.5 py-0.5 text-2xs font-semibold ${
                  cfg.quant.id === c.id
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                }`}
              >
                {c.label} ({c.wGb.toFixed(1)}G)
              </button>
            ))}
            {hasMany && (
              <button
                type="button"
                onClick={() => setShowAllQuickQuants((v) => !v)}
                aria-expanded={showAllQuickQuants}
                className="rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-0.5 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
              >
                {showAllQuickQuants
                  ? isEn ? "Collapse ▴" : "접기 ▴"
                  : isEn ? `Show all ${cfg.allCands.length} ▾` : `전체 ${cfg.allCands.length}종 펼치기 ▾`}
              </button>
            )}
          </div>
        );
      })()}

      {/* Active Subtab Body Wrapper (mobile smooth-scroll target) */}
      <div id="wb-subtab-body" className="space-y-4">
      {/* SUBTAB 1: 4 Scenarios & Engine Picker */}
      {subTab === "scenarios" && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            {cfg.scenarios.map((sc) => {
              const active = sc.id === cfg.scenario.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pickScenario(sc.id)}
                  className={`flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]/30"
                      : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-extrabold">{sc.icon} {sc.title}</span>
                    </div>
                    <span className={`badge mt-1.5 ${sc.tagCls}`}>{sc.tag}</span>
                    <div className="mt-2.5 space-y-1 break-keep text-xs">
                      <div>
                        <strong>{isEn ? "Quant:" : "양자화:"}</strong> {sc.quantLabel} ({sc.wGb.toFixed(1)}G)
                      </div>
                      <div>
                        <strong>{isEn ? "Engine:" : "엔진:"}</strong>{" "}
                        {sc.platformBlocked
                          ? isEn ? "Unsupported (No Engine)" : "미지원 (호환 엔진 없음)"
                          : taxonomy.engines[sc.engineId]?.name || sc.engineId}
                      </div>
                      <div>
                        <strong>{isEn ? "Requires:" : "요구:"}</strong>{" "}
                        {sc.platformBlocked ? (
                          <>{isEn ? "N/A (Platform Unsupported)" : "산출 불가 (플랫폼 미지원)"}</>
                        ) : sc.virtualUnified && (sc.virtualNodes || 1) > 1 && sc.virtualPerNodeGb ? (
                          <>
                            {sc.virtualNodes}×{sc.virtualPerNodeGb}G {isEn ? "Unified" : "통합"} ({fmtRam(sc.ramReq)})
                          </>
                        ) : sc.virtualUnified ? (
                          <>
                            {isEn ? "Unified Memory" : "통합 메모리"} {fmtRam(sc.ramReq)}
                          </>
                        ) : !sc.virtualUnified && (sc.virtualNodes || 1) > 1 && sc.virtualPerNodeGb ? (
                          <>
                            {sc.virtualNodes}×{sc.virtualPerNodeGb}G VRAM ({fmtVramReq(sc.vramReq)}) · RAM{" "}
                            {fmtRam(sc.ramReq)}
                          </>
                        ) : (
                          <>
                            VRAM {fmtVramReq(sc.vramReq)} · RAM {fmtRam(sc.ramReq)}
                          </>
                        )}
                        {!sc.platformBlocked && sc.nvmeSpillGb > 0 ? ` + NVMe ${fmtNvmeSpill(sc.nvmeSpillGb)}` : ""}
                      </div>
                    </div>
                    <p className="mt-2 break-keep text-2xs leading-relaxed text-[var(--muted)]">{sc.desc}</p>
                  </div>
                  {sc.warn && <div className="mt-2 break-keep rounded-lg bg-amber-500/10 p-2 text-2xs text-[var(--warn)]">{sc.warn}</div>}
                </button>
              );
            })}
          </div>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold">
                  ⚙️ {isEn ? "Inference Engine — Squeeze Strategy & OS Support" : "추론 엔진 선택 — 하드웨어 쥐어짜기 전략 · OS 호환"}
                </h3>
                <p className="mt-0.5 text-2xs text-[var(--muted)]">
                  {isEn
                    ? `Current OS: ${getEffectiveOs(effectiveHw).toUpperCase()} · Engines are grouped by how aggressively they squeeze limited VRAM/RAM/NVMe.`
                    : `현재 OS: ${getEffectiveOs(effectiveHw) === "windows" ? "Windows" : getEffectiveOs(effectiveHw) === "linux" ? "Linux" : "macOS"} · VRAM이 모자랄수록 위쪽(극한 오프로드·초압축) 엔진을 선택하세요.`}
                </p>
              </div>
              {onOpenEngineGuide && (
                <button
                  type="button"
                  onClick={onOpenEngineGuide}
                  className="min-h-[32px] rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2.5 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                >
                  {isEn
                    ? `Compare All ${Object.keys(taxonomy.engines).length} Engines & OS ↗`
                    : `${Object.keys(taxonomy.engines).length}종 전체 엔진·OS 비교 가이드`}
                </button>
              )}
            </div>
            {blockedBanner}

            <div className="space-y-2.5">
              {SQUEEZE_TIER_ORDER.map((tier) => {
                const list = Object.values(taxonomy.engines).filter((e) => e.squeezeTier === tier);
                if (!list.length) return null;
                const tierMeta = getSqueezeTierMeta(tier, locale);
                const activeOs = getEffectiveOs(effectiveHw);
                return (
                  <div key={tier} className="space-y-1">
                    <div className="flex flex-wrap items-baseline gap-2 text-2xs">
                      <span className="font-extrabold text-[var(--text)]">{tierMeta.label}</span>
                      <span className="text-3xs text-[var(--muted)]">{tierMeta.desc}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {list.map((e) => {
                        const compat = cfg.quantCompatEngines.includes(e.id);
                        const isSel = !isEngineBlocked && cfg.engineId === e.id;
                        const osSt = getEngineOsStatus(e, activeOs, locale);
                        return (
                          <button
                            key={e.id}
                            type="button"
                            disabled={!compat}
                            onClick={() => {
                              if (!compat) return;
                              onChangeOverrides({ ...overrides, wbEngine: e.id });
                              setCmdIdx(0);
                            }}
                            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                              isSel
                                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                                : compat
                                  ? "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                                  : "cursor-not-allowed border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] opacity-60"
                            }`}
                            title={`${e.squeezeNote}${compat ? "" : isEn ? " (unsupported for current quant/platform)" : " (현재 양자화 또는 플랫폼 미지원)"}`}
                          >
                            <span>{e.name}</span>
                            <span
                              className={`rounded px-1 py-0.5 text-3xs font-bold ${
                                isSel
                                  ? "bg-black/20 text-white"
                                  : osSt.kind === "native"
                                    ? "bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]"
                                    : osSt.kind === "wsl2"
                                      ? "bg-[var(--b-warn-bg)] text-[var(--b-warn-fg)]"
                                      : "bg-[var(--surface)] text-[var(--muted)]"
                              }`}
                            >
                              {osSt.label}
                            </span>
                            {compat && !isSel && (
                              <span className="hidden text-3xs text-[var(--muted)] sm:inline">
                                · {e.squeezeWeapons[0]}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {!isEngineBlocked && (() => {
              const activeOs = getEffectiveOs(effectiveHw);
              const selOsSt = getEngineOsStatus(cfg.engine, activeOs, locale);
              return (
                <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface2)]/65 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-[var(--text)]">{cfg.engine.name}</strong>
                      <span
                        className={`rounded px-1.5 py-0.5 text-3xs font-bold ${
                          selOsSt.kind === "native"
                            ? "bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]"
                            : selOsSt.kind === "wsl2"
                              ? "bg-[var(--b-warn-bg)] text-[var(--b-warn-fg)]"
                              : "bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
                        }`}
                      >
                        {selOsSt.label}
                      </span>
                      {cfg.engine.license && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-3xs font-bold ${
                            /AGPL|EULA|Custom/i.test(cfg.engine.license)
                              ? "bg-[var(--b-warn-bg)] text-[var(--b-warn-fg)]"
                              : "border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                          }`}
                        >
                          {cfg.engine.license}
                        </span>
                      )}
                      {cfg.engine.guiWrappers && cfg.engine.guiWrappers.length > 0 && (
                        <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-3xs font-semibold text-[var(--muted)]">
                          GUI: {cfg.engine.guiWrappers.join(" · ")}
                        </span>
                      )}
                    </div>
                    <a
                      href={cfg.engine.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-2xs font-bold text-[var(--accent)] hover:underline"
                    >
                      {isEn ? "Official Repo ↗" : "공식 저장소 ↗"}
                    </a>
                  </div>

                  <p className="text-xs leading-relaxed text-[var(--text)]">
                    <span lang={isEn && KOREAN_CHAR_RE.test(cfg.engine.squeezeNote) ? "ko" : undefined}>
                      {cfg.engine.squeezeNote}
                    </span>
                  </p>

                  <div className="flex flex-wrap gap-1">
                    {cfg.engine.squeezeWeapons.map((w) => (
                      <span
                        key={w}
                        className="rounded-md border border-[var(--accent)]/35 bg-[var(--accent-soft)]/50 px-1.5 py-0.5 text-3xs font-bold text-[var(--accent)]"
                      >
                        {w}
                      </span>
                    ))}
                  </div>

                  {activeOs === "windows" && cfg.engine.winMode === "wsl2" && (
                    <p className="rounded-lg bg-amber-500/15 px-2.5 py-1.5 text-2xs font-semibold text-[var(--warn)]">
                      {isEn
                        ? "⚠️ Windows Notice: This engine runs via WSL2/Docker on Windows. For native Windows .exe without WSL2, try Strata, Basalt, Gufo, Caldera, ik_llama.cpp, llama.cpp, KoboldCpp, or ExLlamaV3."
                        : "⚠️ Windows 안내: 이 엔진은 Windows에서 WSL2/Docker 환경이 필요합니다. WSL2 없이 바로 돌리려면 Strata · Basalt · Gufo · Caldera · ik_llama.cpp · llama.cpp · KoboldCpp · ExLlamaV3를 선택하세요."}
                    </p>
                  )}

                  {activeOs === "windows" && cfg.engine.winMode === "none" && (
                    <p className="rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-2xs font-semibold text-[var(--err)]">
                      {isEn
                        ? "⛔ Linux-Only Engine: Not supported natively on Windows. Switch Active OS to Linux (or choose Windows-native AMD engines such as Gufo, Caldera, Strata, or llama.cpp)."
                        : "⛔ Linux 전용 엔진: Windows 네이티브 실행을 지원하지 않습니다. 상단 OS를 Linux로 전환하거나 Windows 네이티브 지원 엔진(Gufo · Caldera · Strata · llama.cpp)을 선택하세요."}
                    </p>
                  )}

                  {cfg.engine.statusNote && (
                    <p className="rounded-lg bg-amber-500/15 px-2.5 py-1.5 text-2xs font-semibold text-[var(--warn)]">
                      {cfg.engine.statusNote}
                    </p>
                  )}

                  {cfg.engine.caveat && (
                    <p className="text-2xs leading-relaxed text-[var(--muted)]">
                      <strong className="text-[var(--text)]">
                        ⚠️ {isEn ? "Caveat / Tips:" : "주의·실행 팁:"}
                      </strong>{" "}
                      <span lang={isEn && KOREAN_CHAR_RE.test(cfg.engine.caveat) ? "ko" : undefined}>
                        {cfg.engine.caveat}
                      </span>
                    </p>
                  )}
                </div>
              );
            })()}
          </section>

          {communityData && modelBenchmarks.length > 0 && (
            <CommunityBenchmarksCard
              entries={modelBenchmarks}
              source={communityData.source}
              currentHwPresetId={curPid}
              currentEngineId={cfg.engineId}
              estimatedDecodeTps={estimatedDecodeTps}
              taxonomy={taxonomy}
            />
          )}
        </div>
      )}

      {/* SUBTAB 2: Full Quantization Matrix */}
      {subTab === "quants" && (
        <section className="min-w-0 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-extrabold">
                {isEn
                  ? "② Full Quantization Comparison Matrix (Click a row to apply everywhere)"
                  : "② 양자화별 전체 비교 매트릭스 (클릭 시 전 기능 자동 연동)"}
              </h3>
              <p className="text-xs text-[var(--muted)]">
                {matrixMode === "preset" ? (
                  isEn ? (
                    <>
                      Each row estimates the best engine for that format on{" "}
                      <strong>
                        {activePreviewHw ? "Preview PC" : "My PC"} ({budget.effectiveGpuLabel})
                      </strong>
                      . Speeds may differ if your active engine/scenario (
                      <strong>{isEngineBlocked ? t("blockedPlatform") : cfg.engine.name}</strong> ·{" "}
                      {cfg.scenario.title}) differs; click any compatible row to switch quantization.
                    </>
                  ) : (
                    <>
                      각 행은 <strong>{activePreviewHw ? "미리보기 PC" : "내 PC"}({budget.effectiveGpuLabel})</strong> 기준 해당 포맷의 대표 추천 엔진 추정치입니다. 상단 현재 적용 설정(<strong>{isEngineBlocked ? t("blockedPlatform") : cfg.engine.name}</strong> · {cfg.scenario.title})과 엔진·시나리오가 다르면 속도가 달라질 수 있으며, 행을 클릭하면 해당 양자화로 전환됩니다.
                    </>
                  )
                ) : isEn ? (
                  <>
                    Recalculated under active conditions (<strong>{cfg.simLabel}</strong> ·{" "}
                    <strong>{isEngineBlocked ? t("blockedPlatform") : cfg.engine.name}</strong> when compatible
                    {isConstantStateRow(row, cfg.arch) ? (
                      <>
                        {" "}
                        · <strong>O(1) State (KV 0)</strong>
                      </>
                    ) : hasDecodeKvCache(row, cfg.arch) ? (
                      <>
                        {" "}
                        · KV <strong>{cfg.kv}</strong>
                      </>
                    ) : (
                      <>
                        {" "}
                        · <strong>No decode KV</strong>
                      </>
                    )}{" "}
                    · Prompt <strong>{fmtPromptLen(cfg.promptLen)}</strong> · Spec{" "}
                    <strong>{activeSpec?.short || "OFF"}</strong>).
                  </>
                ) : (
                  <>
                    현재 적용 조건(<strong>{cfg.simLabel}</strong> ·{" "}
                    <strong>{isEngineBlocked ? t("blockedPlatform") : cfg.engine.name}</strong> 호환 시 유지
                    {isConstantStateRow(row, cfg.arch) ? (
                      <>
                        {" "}
                        · <strong>고정 O(1) 상태 (KV 0)</strong>
                      </>
                    ) : hasDecodeKvCache(row, cfg.arch) ? (
                      <>
                        {" "}
                        · KV <strong>{cfg.kv}</strong>
                      </>
                    ) : (
                      <>
                        {" "}
                        · <strong>디코드 KV 없음</strong>
                      </>
                    )}{" "}
                    · 입력 <strong>{fmtPromptLen(cfg.promptLen)}</strong> · 투기{" "}
                    <strong>{activeSpec?.short || "OFF"}</strong>) 기준으로 재계산한 표입니다.
                  </>
                )}
              </p>
            </div>
            <div
              className="inline-flex shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-2xs"
              role="group"
              aria-label={isEn ? "Matrix calculation basis" : "매트릭스 계산 기준"}
            >
              <button
                type="button"
                onClick={() => setMatrixMode("preset")}
                aria-pressed={matrixMode === "preset"}
                className={`rounded-md px-2.5 py-1 font-bold transition ${
                  matrixMode === "preset"
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                {isEn ? "Preset Default" : "프리셋 대표값"}
              </button>
              <button
                type="button"
                onClick={() => setMatrixMode("current")}
                aria-pressed={matrixMode === "current"}
                className={`rounded-md px-2.5 py-1 font-bold transition ${
                  matrixMode === "current"
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                {isEn ? "Active Config" : "현재 적용 조건"}
              </button>
            </div>
          </div>
          <table className="ark-table w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                <th className="p-2.5">{isEn ? "Quant Format" : "양자화 포맷"}</th>
                <th className="whitespace-nowrap p-2.5">{isEn ? "Quality" : "품질 등급"}</th>
                <th className="whitespace-nowrap p-2.5 text-right">{isEn ? "Weights (GB)" : "가중치(GB)"}</th>
                <th className="whitespace-nowrap p-2.5">
                  {matrixMode === "current"
                    ? isEn ? "Active Fit" : "현재 조건 적합도"
                    : isEn ? "PC Fit" : "내 PC 적합도"}
                </th>
                <th className="whitespace-nowrap p-2.5">
                  {matrixMode === "current"
                    ? isEn ? "Active Engine" : "적용 엔진"
                    : isEn ? "Best Engine" : "추천 엔진"}
                </th>
                <th className="whitespace-nowrap p-2.5">
                  {matrixMode === "current"
                    ? isEn ? "Active Speed" : "현재 조건 속도"
                    : isEn ? "Est. Speed" : "추천 속도"}
                </th>
                <th className="whitespace-nowrap p-2.5">
                  {isConstantStateRow(row, cfg.arch)
                    ? isEn ? "Resident Ctx (O(1))" : "상주 한도 (O(1))"
                    : isEn ? "Resident Ctx (Q8/Q4)" : "상주 한도 (Q8/Q4)"}
                </th>
                <th className="whitespace-nowrap p-2.5">{isEn ? "Link" : "링크"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {matrix.map((m) => {
                const isAct = m.cand.id === cfg.quant.id;
                const isBlocked = m.fitStatus === "blocked";
                const speedDiffers =
                  isAct &&
                  m.perf?.kind === "llm" &&
                  perf.kind === "llm" &&
                  Math.abs(m.perf.decodeTps - perf.decodeTps) >= 0.5;
                const differsFromActive =
                  isAct &&
                  !isEngineBlocked &&
                  (m.bestEng.id !== cfg.engineId || (matrixMode === "preset" && cfg.scenario.id !== "my_rig") || speedDiffers);
                return (
                  <tr
                    key={m.cand.id}
                    onClick={() => {
                      if (!isBlocked) pickQuant(m.cand.id);
                    }}
                    onKeyDown={(e) => {
                      if (isBlocked) return;
                      if ((e.target as HTMLElement).closest("a, button")) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        pickQuant(m.cand.id);
                      }
                    }}
                    role={isBlocked ? undefined : "button"}
                    tabIndex={isBlocked ? undefined : 0}
                    aria-pressed={isBlocked ? undefined : isAct}
                    aria-disabled={isBlocked || undefined}
                    className={`transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)] ${
                      isBlocked
                        ? "cursor-not-allowed opacity-55"
                        : isAct
                          ? "cursor-pointer bg-[var(--accent-soft)]"
                          : "cursor-pointer hover:bg-[var(--surface2)]"
                    }`}
                  >
                    <td className="p-2.5 font-bold">
                      {isAct ? "▶ " : ""}
                      {m.cand.label}
                      <div className="text-2xs font-normal text-[var(--muted)]">
                        {m.cand.bpw} bpw
                        {m.cand.fmt === "gguf_fixed" || m.cand.fmt === "safetensors_fixed" || m.cand.fmt === "nvfp4_only"
                          ? isEn ? " (storage-eq)" : " (저장환산)"
                          : ""}
                      </div>
                      {m.hwWarn && <div className="break-keep text-3xs text-[var(--warn)]">⚠ {m.hwWarn}</div>}
                    </td>
                    <td className="whitespace-nowrap p-2.5"><span className={`badge ${m.quality.cls}`}>{m.quality.short}</span></td>
                    <td className="whitespace-nowrap p-2.5 text-right font-mono font-bold tabular-nums">{m.cand.wGb.toFixed(1)}</td>
                    <td className="whitespace-nowrap p-2.5 font-bold" title={m.mediaScopeNote?.tooltip}>
                      <div>{m.fitLabel}</div>
                      {m.mediaScopeNote && (
                        <div
                          className={`whitespace-normal break-keep text-3xs font-normal ${
                            m.mediaScopeNote.singleNodeExceeds ? "text-[var(--err)]" : "text-[var(--warn)]"
                          }`}
                        >
                          {m.mediaScopeNote.short}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-2.5">
                      <div>{isBlocked ? "-" : m.bestEng.name}</div>
                      {differsFromActive && (
                        <div className="text-3xs text-[var(--muted)]">
                          {isEn ? "Active:" : "현재 적용:"} {cfg.engine.name}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-2.5 font-mono tabular-nums">
                      {m.perf?.kind === "llm" ? (
                        m.perf.memoryUnsupported ? (
                          <span className="font-sans text-2xs text-[var(--err)]">{isEn ? "N/A" : "실행 불가"}</span>
                        ) : (
                          <div>{fmtNum(m.perf.decodeTps)} tok/s</div>
                        )
                      ) : m.perf?.kind === "media" ? (
                        m.perf.memoryUnsupported ? (
                          <span className="font-sans text-2xs text-[var(--err)]">{isEn ? "N/A" : "실행 불가"}</span>
                        ) : (
                          <>
                            <div>{fmtSecMs(m.perf.totalSec, locale)}</div>
                            {m.perf.virtualMultiNode && (
                              <div className="font-sans text-3xs text-[var(--warn)]" title={m.mediaScopeNote?.tooltip}>
                                {isEn ? "Virtual pooled" : "가상 합산"}
                              </div>
                            )}
                          </>
                        )
                      ) : m.perf?.kind === "rag" ? (
                        m.perf.memoryUnsupported ? (
                          <span className="font-sans text-2xs text-[var(--err)]">{isEn ? "N/A" : "실행 불가"}</span>
                        ) : (
                          <div>{fmtNum(m.perf.docsPerSec, 0)}/s</div>
                        )
                      ) : m.perf?.kind === "audio" ? (
                        m.perf.memoryUnsupported ? (
                          <span className="font-sans text-2xs text-[var(--err)]">{isEn ? "N/A" : "실행 불가"}</span>
                        ) : (
                          <div>RTF {m.perf.rtf.toFixed(2)}×</div>
                        )
                      ) : m.perf?.kind === "unsupported" ? (
                        <span className="font-sans text-2xs text-[var(--muted)]">{isEn ? "N/A" : "미지원"}</span>
                      ) : (
                        "-"
                      )}
                      {differsFromActive && perf.kind === "llm" && (
                        <div className="font-sans text-3xs text-[var(--accent)]">
                          {isEn ? "Active" : "상단 적용"}(
                          {isConstantStateRow(row, cfg.arch) ? "O(1)" : cfg.kv}·{fmtPromptLen(cfg.promptLen)}):{" "}
                          {perf.memoryUnsupported ? (isEn ? "N/A" : "실행 불가") : `${fmtNum(perf.decodeTps)} tok/s`}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-2.5 font-mono text-2xs tabular-nums">
                      {m.ctxCap
                        ? m.fitStatus === "nvme" && m.ctxCap.maxQ8K === 0 && m.ctxCap.maxQ4K === 0
                          ? (
                            <span className="font-sans text-[var(--warn)]">
                              {isEn ? "NVMe Spill (Non-Resident)" : "NVMe 경유 (상주 불가)"}
                            </span>
                          )
                          : m.fitStatus === "over" && m.ctxCap.maxQ8K === 0 && m.ctxCap.maxQ4K === 0
                            ? (
                              <span className="font-sans text-[var(--err)]">
                                {isEn ? "Over VRAM (0K)" : "VRAM 초과 (0K)"}
                              </span>
                            )
                            : isConstantStateRow(row, cfg.arch)
                              ? `${fmtCtxK(m.ctxCap.maxQ8K)} (O(1))`
                              : `${fmtCtxK(m.ctxCap.maxQ8K)} / ${m.bestEng.kvTypes.some((k) => kvMultiplier(k) < 0.45) ? fmtCtxK(m.ctxCap.maxQ4K) : "—"}`
                        : "-"}
                    </td>
                    <td className="whitespace-nowrap p-2.5" onClick={(e) => e.stopPropagation()}>
                      {m.hf.isVariantFallback && m.hf.directRepoUrl ? (
                        <div className="flex items-center gap-1.5">
                          <a
                            href={m.hf.directRepoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-[var(--accent)] hover:underline"
                          >
                            {isEn ? "Variant Repo ↗" : "파생 리포 ↗"}
                          </a>
                          <span className="text-[var(--border)]" aria-hidden="true">·</span>
                          <a
                            href={m.hf.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--muted)] hover:text-[var(--accent)] hover:underline"
                          >
                            {isEn ? "Family Search ↗" : "계열 검색 ↗"}
                          </a>
                        </div>
                      ) : (
                        <a href={m.hf.url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                          {m.hf.label}
                        </a>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {/* SUBTAB 3: Roofline Performance & Context-Cliff Curve */}
      {subTab === "perf" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold">
                {(() => {
                  const isSimUnified =
                    cfg.simHw.plat === "apple" || cfg.simHw.plat === "amd_apu" || cfg.simHw.plat === "nvidia_uma";
                  const mediaScopeTag =
                    perf.kind === "media" && (cfg.simHw.gpus || 1) > 1
                      ? perf.virtualMultiNode
                        ? isEn
                          ? isSimUnified
                            ? ` · Virtual ${cfg.simHw.gpus}-node pooled`
                            : ` · Virtual ${cfg.simHw.gpus}× GPU pooled`
                          : isSimUnified
                            ? ` · ${cfg.simHw.gpus}노드 가상 합산`
                            : ` · ${cfg.simHw.gpus}× GPU 가상 합산`
                        : perf.mediaMultiScopeKind === "local_single_device"
                          ? isEn
                            ? isSimUnified
                              ? ` · Local 1/${cfg.simHw.gpus} node`
                              : ` · Local 1/${cfg.simHw.gpus} GPU`
                            : isSimUnified
                              ? ` · 로컬 1/${cfg.simHw.gpus}노드 실행`
                              : ` · 로컬 1/${cfg.simHw.gpus} GPU 실행`
                          : ""
                      : "";
                  return isEn
                    ? `③ Analytical Roofline Performance (${cfg.simLabel}${
                        perf.kind === "llm" && perf.localSingleNode && (cfg.simHw.gpus || 1) > 1
                          ? ` · Local 1/${cfg.simHw.gpus} node`
                          : mediaScopeTag
                      })`
                    : `③ Roofline 물리 성능 추정 (${cfg.simLabel}${
                        perf.kind === "llm" && perf.localSingleNode && (cfg.simHw.gpus || 1) > 1
                          ? ` · 로컬 1/${cfg.simHw.gpus}노드 실행`
                          : mediaScopeTag
                      })`;
                })()}
              </h3>
              {isLlm && (
                <div className="flex flex-wrap items-center gap-1 text-xs">
                  <span className="font-bold text-[var(--muted)]">{t("promptLen")}:</span>
                  {PROMPT_LEN_OPTS.filter((opt) => opt.v <= Math.max(8192, (row.inf.max_ctx_k || 128) * 1024)).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      onClick={() => onChangeOverrides({ ...overrides, wbPromptLen: opt.v })}
                      className={`rounded-md border px-2 py-0.5 text-2xs font-semibold ${
                        cfg.promptLen === opt.v
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {perf.kind === "llm" && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Decode Speed" : "Decode 속도"}</div>
                  {perf.memoryUnsupported ? (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--err)]">N/A</div>
                      <div className="text-2xs text-[var(--muted)]">
                        {isEn ? "Exceeds engine memory limit" : "엔진 메모리 한도 초과 (실행 불가)"}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--ok)] tabular-nums">{fmtNum(perf.decodeTps)} tok/s</div>
                      <div className="text-2xs text-[var(--muted)] tabular-nums">
                        TPOT {perf.tpotMs.toFixed(1)} ms · {isEn ? "Range" : "범위"} {fmtNum(perf.decodeRange[0])}~{fmtNum(perf.decodeRange[1])}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Prefill Speed" : "Prefill 속도"}</div>
                  {perf.memoryUnsupported ? (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--err)]">N/A</div>
                      <div className="text-2xs text-[var(--muted)]">
                        {isEn ? `At ${fmtPromptLen(perf.promptLen)} prompt (blocked)` : `입력 ${fmtPromptLen(perf.promptLen)} 기준 (실행 불가)`}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--accent)] tabular-nums">{fmtNum(perf.prefillTps, 0)} tok/s</div>
                      <div className="text-2xs text-[var(--muted)] tabular-nums">
                        {isEn ? `At ${fmtPromptLen(perf.promptLen)} prompt` : `입력 ${fmtPromptLen(perf.promptLen)} 기준`}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">
                    {isEn ? "First-Token Latency (TTFT)" : "첫 토큰 지연 (TTFT)"}
                  </div>
                  {perf.memoryUnsupported ? (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--err)]">N/A</div>
                      <div className="text-2xs text-[var(--muted)]">
                        {isEn ? "No fallback streaming speed simulated" : "미지원 초과 경로 속도 미산출"}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--warn)] tabular-nums">
                        {fmtSecMs(perf.ttftSec, locale)}
                      </div>
                      <div className="text-2xs text-[var(--muted)] tabular-nums">
                        {isEn ? "Range" : "범위"} {fmtSecMs(perf.ttftRange[0], locale)} ~ {fmtSecMs(perf.ttftRange[1], locale)}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Memory Hierarchy" : "메모리 계층 분배"}</div>
                  <div className="mt-1 text-sm font-bold tabular-nums">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb + (perf.vramFixedGb || 0)).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {(() => {
                      const ramLoadedTotal = perf.ramOffloadGb + (perf.ramFixedGb || 0);
                      const ramTxt = ramLoadedTotal > 1e-4 ? fmtSpillDecimal(ramLoadedTotal) : "0.0G";
                      if (perf.memoryUnsupportedReason === "tensorfold_unverified") {
                        return isEn
                          ? `Over VRAM ${fmtSpillDecimal(perf.ramOffloadGb + perf.ssdSpillGb)} (No verified offload)`
                          : `VRAM 초과 ${fmtSpillDecimal(perf.ramOffloadGb + perf.ssdSpillGb)} (검증 경로 없음)`;
                      }
                      if (!cfg.engine.supportsOffload && (perf.ramOffloadGb > 1e-4 || perf.ssdSpillGb > 1e-4)) {
                        return isEn
                          ? `Over VRAM ${fmtSpillDecimal(perf.ramOffloadGb + perf.ssdSpillGb)} (Offload unsupported)`
                          : `VRAM 초과 ${fmtSpillDecimal(perf.ramOffloadGb + perf.ssdSpillGb)} (오프로드 미지원)`;
                      }
                      if (!cfg.engine.supportsNvme && perf.ssdSpillGb > 1e-4) {
                        return isEn
                          ? `RAM ${ramTxt} · Over Limit ${fmtSpillDecimal(perf.ssdSpillGb)} (No NVMe)`
                          : `RAM ${ramTxt} · 한도 초과 ${fmtSpillDecimal(perf.ssdSpillGb)} (NVMe 미지원)`;
                      }
                      return `RAM ${ramTxt} · NVMe ${fmtSpillDecimal(perf.ssdSpillGb)}`;
                    })()}
                  </div>
                </div>
              </div>
            )}

            {perf.kind === "media" && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Est. Generation Time" : "예상 생성 시간"}</div>
                  {perf.memoryUnsupported ? (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--err)]">
                        {isEn ? "N/A" : "실행 불가"}
                      </div>
                      <div className="text-2xs text-[var(--muted)]">
                        {perf.memoryUnsupportedReason === "below_min_swap_vram"
                          ? isEn
                            ? "Below BlockSwap min GPU VRAM"
                            : "BlockSwap 최소 GPU VRAM 미달"
                          : isEn
                            ? "Exceeds physical memory (No NVMe)"
                            : "물리 메모리 초과 (NVMe 미지원)"}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--ok)] tabular-nums">
                        {fmtSecMs(perf.totalSec, locale)}
                      </div>
                      <div className="text-2xs text-[var(--muted)] tabular-nums">
                        {isEn ? "Range" : "범위"} {fmtSecMs(perf.totalRange[0], locale)} ~ {fmtSecMs(perf.totalRange[1], locale)}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Per-Step Speed" : "스텝당 속도"}</div>
                  {perf.memoryUnsupported ? (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--err)]">
                        {isEn ? "N/A" : "산출 불가"}
                      </div>
                      <div className="text-2xs text-[var(--muted)]">
                        {perf.memoryUnsupportedReason === "below_min_swap_vram"
                          ? isEn
                            ? "Below BlockSwap min GPU VRAM"
                            : "BlockSwap 최소 GPU VRAM 미달"
                          : isEn
                            ? "NVMe streaming unsupported"
                            : "NVMe 스트리밍 미지원"}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--accent)] tabular-nums">
                        {perf.secPerStep.toFixed(2)} {isEn ? "s/step" : "초/스텝"}
                      </div>
                      <div className="text-2xs text-[var(--muted)] tabular-nums">
                        {isEn
                          ? `${perf.steps} steps (${perf.isVid ? "video clip" : "1 image"})`
                          : `${perf.steps}스텝 기준 (${perf.isVid ? "영상 클립" : "이미지 1장"})`}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Memory Hierarchy" : "메모리 계층 분배"}</div>
                  <div className="mt-1 text-sm font-bold tabular-nums">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {perf.ssdSpillGb > 1e-4
                      ? isEn
                        ? `RAM ${perf.ramOffloadGb > 1e-4 ? fmtSpillDecimal(perf.ramOffloadGb) : "0.0G"} · Over Limit ${fmtSpillDecimal(perf.ssdSpillGb)} (No NVMe)`
                        : `RAM ${perf.ramOffloadGb > 1e-4 ? fmtSpillDecimal(perf.ramOffloadGb) : "0.0G"} · 한도 초과 ${fmtSpillDecimal(perf.ssdSpillGb)} (NVMe 미지원)`
                      : `RAM ${perf.ramOffloadGb > 1e-4 ? fmtSpillDecimal(perf.ramOffloadGb) : "0.0G"}`}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Engine · Quant" : "적용 엔진·양자화"}</div>
                  <div className="mt-1 text-sm font-bold">{cfg.engine.name}</div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {cfg.quant.label} ({cfg.quant.wGb.toFixed(1)}G)
                  </div>
                </div>
              </div>
            )}

            {perf.kind === "rag" && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Throughput" : "초당 처리량"}</div>
                  {perf.memoryUnsupported ? (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--err)]">
                        {isEn ? "N/A" : "실행 불가"}
                      </div>
                      <div className="text-2xs text-[var(--muted)]">
                        {isEn ? "Exceeds physical memory" : "물리 메모리 초과"}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--ok)] tabular-nums">
                        {fmtNum(perf.docsPerSec, 0)} {isEn ? "chunks/s" : "청크/초"}
                      </div>
                      <div className="text-2xs text-[var(--muted)] tabular-nums">
                        {isEn ? "Range" : "범위"} {fmtNum(perf.docsRange[0], 0)} ~ {fmtNum(perf.docsRange[1], 0)}{" "}
                        {isEn ? "chunks/s" : "청크/초"}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Avg Latency" : "평균 지연"}</div>
                  {perf.memoryUnsupported ? (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--err)]">
                        {isEn ? "N/A" : "산출 불가"}
                      </div>
                      <div className="text-2xs text-[var(--muted)]">
                        {isEn ? "Exceeds physical memory" : "물리 메모리 초과"}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--accent)] tabular-nums">
                        {perf.latencyMs.toFixed(1)} ms
                      </div>
                      <div className="text-2xs text-[var(--muted)]">
                        {isEn ? "Per 512-token chunk" : "512토큰 청크 1건 기준"}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Memory Hierarchy" : "메모리 계층 분배"}</div>
                  <div className="mt-1 text-sm font-bold tabular-nums">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {perf.ssdSpillGb > 1e-4
                      ? isEn
                        ? `RAM ${perf.ramOffloadGb > 1e-4 ? fmtSpillDecimal(perf.ramOffloadGb) : "0.0G"} · Over Limit ${fmtSpillDecimal(perf.ssdSpillGb)}`
                        : `RAM ${perf.ramOffloadGb > 1e-4 ? fmtSpillDecimal(perf.ramOffloadGb) : "0.0G"} · 한도 초과 ${fmtSpillDecimal(perf.ssdSpillGb)}`
                      : `RAM ${perf.ramOffloadGb > 1e-4 ? fmtSpillDecimal(perf.ramOffloadGb) : "0.0G"}`}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Engine · Quant" : "적용 엔진·양자화"}</div>
                  <div className="mt-1 text-sm font-bold">{cfg.engine.name}</div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {cfg.quant.label} ({cfg.quant.wGb.toFixed(1)}G)
                  </div>
                </div>
              </div>
            )}

            {perf.kind === "audio" && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">
                    {isEn ? "Real-Time Factor (RTF)" : "실시간 계수 (RTF)"}
                  </div>
                  {perf.memoryUnsupported ? (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--err)]">
                        {isEn ? "N/A" : "실행 불가"}
                      </div>
                      <div className="text-2xs text-[var(--muted)]">
                        {isEn ? "Exceeds physical memory" : "물리 메모리 초과"}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className={`mt-1 text-xl font-extrabold tabular-nums ${perf.rtf < 1 ? "text-[var(--ok)]" : "text-[var(--warn)]"}`}>
                        {perf.rtf.toFixed(2)}× RTF
                      </div>
                      <div className="text-2xs text-[var(--muted)] tabular-nums">
                        {isEn ? "Range" : "범위"} {perf.rtfRange[0].toFixed(2)}~{perf.rtfRange[1].toFixed(2)}× ·{" "}
                        {perf.rtf < 1
                          ? isEn ? "< 1.0 faster than real-time" : "< 1.0 실시간 이상"
                          : isEn ? "≥ 1.0 slower than real-time" : "≥ 1.0 실시간 미만"}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">
                    {isEn ? "1-Min Audio Estimate" : "처리 해석 (1분 오디오)"}
                  </div>
                  {perf.memoryUnsupported ? (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--err)]">
                        {isEn ? "N/A" : "산출 불가"}
                      </div>
                      <div className="text-2xs text-[var(--muted)]">
                        {isEn ? "Exceeds physical memory" : "물리 메모리 초과"}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-xl font-extrabold text-[var(--accent)] tabular-nums">
                        {isEn ? `~${fmtSecMs(60 * perf.rtf, locale)}` : `약 ${fmtSecMs(60 * perf.rtf, locale)}`}
                      </div>
                      <div className="text-2xs text-[var(--muted)] tabular-nums">
                        {isEn
                          ? `~${(1 / Math.max(0.01, perf.rtf)).toFixed(perf.rtf < 0.2 ? 0 : 1)}× real-time speed (compute ÷ audio)`
                          : `실시간 대비 약 ${(1 / Math.max(0.01, perf.rtf)).toFixed(perf.rtf < 0.2 ? 0 : 1)}× 속도 (처리시간÷길이)`}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Memory Hierarchy" : "메모리 계층 분배"}</div>
                  <div className="mt-1 text-sm font-bold tabular-nums">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {perf.ssdSpillGb > 1e-4
                      ? isEn
                        ? `RAM ${perf.ramOffloadGb > 1e-4 ? fmtSpillDecimal(perf.ramOffloadGb) : "0.0G"} · Over Limit ${fmtSpillDecimal(perf.ssdSpillGb)}`
                        : `RAM ${perf.ramOffloadGb > 1e-4 ? fmtSpillDecimal(perf.ramOffloadGb) : "0.0G"} · 한도 초과 ${fmtSpillDecimal(perf.ssdSpillGb)}`
                      : `RAM ${perf.ramOffloadGb > 1e-4 ? fmtSpillDecimal(perf.ramOffloadGb) : "0.0G"}`}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Engine · Quant" : "적용 엔진·양자화"}</div>
                  <div className="mt-1 text-sm font-bold">{cfg.engine.name}</div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {cfg.quant.label} ({cfg.quant.wGb.toFixed(1)}G)
                  </div>
                </div>
              </div>
            )}

            {perf.kind === "unsupported" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">
                    {isEn ? "Speed Estimate Status" : "속도 추정 상태"}
                  </div>
                  {isEngineBlocked ? (
                    <>
                      <div className="mt-1 text-base font-extrabold text-[var(--err)]">{t("wbBlockedTitle")}</div>
                      <div className="mt-1 text-2xs text-[var(--muted)]">
                        {cfg.engineBlockedReason || t("wbBlockedDesc")}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-base font-extrabold">
                        ℹ️ {isEn ? "Speed Estimate N/A" : "속도 추정 미지원"} ({perf.roleLabel})
                      </div>
                      <div className="mt-1 text-2xs text-[var(--muted)]">
                        {isEn ? (
                          <>
                            Instead of misleading units (RTF / chunks/s), check VRAM fit and the{" "}
                            <a
                              href={row.link_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[var(--accent)] hover:underline"
                            >
                              official HF model card ↗
                            </a>
                            .
                          </>
                        ) : (
                          <>
                            잘못된 단위(RTF·청크/초) 대신 VRAM 적합도와{" "}
                            <a
                              href={row.link_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[var(--accent)] hover:underline"
                            >
                              공식 HF 모델 카드 ↗
                            </a>
                            를 기준으로 확인하세요.
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">
                    {isEn ? "Est. Memory Placement" : "예상 메모리 배치"}
                  </div>
                  {isEngineBlocked ? (
                    <>
                      <div className="mt-1 text-sm font-bold text-[var(--err)]">
                        {isEn ? "N/A (Platform Unsupported)" : "산출 불가 (플랫폼 미지원)"}
                      </div>
                      <div className="text-2xs text-[var(--muted)]">
                        {isEn ? "Engine: Unsupported (No Engine)" : "적용 엔진: 미지원 (호환 엔진 없음)"}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-sm font-bold">
                        VRAM {(perf.vramWeightGb + perf.vramKvGb).toFixed(1)}G
                      </div>
                      <div className="text-2xs text-[var(--muted)]">
                        {isEn ? "RAM Offload" : "RAM 오프로드"} {perf.ramOffloadGb > 1e-4 ? fmtSpillDecimal(perf.ramOffloadGb) : "0.0G"}
                        {perf.ssdSpillGb > 1e-4
                          ? isEn
                            ? ` · Over Limit ${fmtSpillDecimal(perf.ssdSpillGb)}`
                            : ` · 한도 초과 ${fmtSpillDecimal(perf.ssdSpillGb)}`
                          : ""}{" "}
                        · {isEn ? "Engine" : "적용 엔진"} {cfg.engine.name}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {!(isLlm && (curve.length >= 2 || isEngineBlocked)) && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3 text-xs">
                <div className="font-bold">{perf.bottleneck.label}</div>
                <p className="mt-1 text-[var(--muted)]">{perf.bottleneck.detail}</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-2xs text-[var(--muted)]">
                  {perf.formulaNotes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {communityData && modelBenchmarks.length > 0 && (
            <CommunityBenchmarksCard
              entries={modelBenchmarks}
              source={communityData.source}
              currentHwPresetId={curPid}
              currentEngineId={cfg.engineId}
              estimatedDecodeTps={estimatedDecodeTps}
              taxonomy={taxonomy}
            />
          )}

          {isLlm && isEngineBlocked && (
            <div className="rounded-xl border border-[var(--err)]/40 bg-[var(--surface)] p-4 text-xs">
              <div className="font-bold text-[var(--err)]">{perf.bottleneck.label}</div>
              <p className="mt-1.5 leading-relaxed text-[var(--muted)]">{perf.bottleneck.detail}</p>
              <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-2xs leading-relaxed text-[var(--muted)]">
                {perf.formulaNotes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          {isLlm && !isEngineBlocked && curve.length >= 2 && (
            <div className="grid gap-4 2xl:grid-cols-12">
              <div className="min-w-0 2xl:col-span-7">
                <ContextCurveChart
                  points={curve}
                  activePromptLen={cfg.promptLen}
                  onSelectPromptLen={(len) => onChangeOverrides({ ...overrides, wbPromptLen: len })}
                  supportsOffload={cfg.engine.supportsOffload}
                  supportsNvme={cfg.engine.supportsNvme}
                  memoryUnsupportedReason={perf.kind === "llm" ? perf.memoryUnsupportedReason : undefined}
                />
              </div>
              <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs 2xl:col-span-5">
                <div className="font-bold">{perf.bottleneck.label}</div>
                <p className="mt-1.5 leading-relaxed text-[var(--muted)]">{perf.bottleneck.detail}</p>
                <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-2xs leading-relaxed text-[var(--muted)]">
                  {perf.formulaNotes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: Speculative Decoding, Attention, KV & Live CLI */}
      {subTab === "options" && (
        <div className="space-y-4">
          <div className="grid gap-3 lg:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h4 className="mb-2 text-xs font-extrabold">
                🚀 {t("speculative")} ({Object.keys(taxonomy.specDecoders).length}
                {isEn ? "" : "종"})
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {Object.values(taxonomy.specDecoders).map((sp) => {
                  const modelAndEngineDecl =
                    sp.id === "none" ||
                    Boolean(cfg.arch?.specSupport.includes(sp.id) && cfg.engine.specMethods.includes(sp.id));
                  const cliMapped = engineSupportsSpecCli(cfg.engineId, sp.id);
                  const ok = !isEngineBlocked && (sp.id === "none" || (modelAndEngineDecl && cliMapped));
                  const disabledReason =
                    modelAndEngineDecl && !cliMapped
                      ? isEn
                        ? `no verified CLI flag template for ${cfg.engine.name} — switch engine or configure manually`
                        : `${cfg.engine.name} CLI 템플릿에 검증된 플래그 매핑 없음 — CLI 지원 엔진 전환 또는 별도 설정 필요`
                      : isEn
                        ? "unsupported for current model/engine"
                        : "현재 모델·엔진 미지원";
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      disabled={!ok}
                      onClick={() => onChangeOverrides({ ...overrides, wbSpec: sp.id })}
                      className={`rounded-lg border px-2 py-1 text-2xs font-semibold ${
                        !isEngineBlocked && cfg.specId === sp.id
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : ok
                            ? "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                            : "cursor-not-allowed border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                      }`}
                      title={ok ? sp.desc : `${sp.desc} (${disabledReason})`}
                    >
                      {sp.short}
                    </button>
                  );
                })}
              </div>
              {!isEngineBlocked && (() => {
                const unmapped = Object.values(taxonomy.specDecoders)
                  .filter(
                    (sp) =>
                      sp.id !== "none" &&
                      cfg.arch?.specSupport.includes(sp.id) &&
                      cfg.engine.specMethods.includes(sp.id) &&
                      !engineSupportsSpecCli(cfg.engineId, sp.id),
                  )
                  .map((sp) => sp.short);
                if (!unmapped.length) return null;
                return (
                  <p className="mt-2 text-3xs leading-relaxed text-[var(--muted)]">
                    {isEn
                      ? `ℹ️ ${cfg.engine.name} CLI template has no verified flag mapping for ${unmapped.join(" / ")} yet; speedup is disabled here to keep estimates aligned with generated commands.`
                      : `ℹ️ ${cfg.engine.name} CLI 템플릿에는 ${unmapped.join(" / ")} 검증 플래그 매핑이 아직 없어 생성 명령과 추정 속도가 어긋나지 않도록 비활성화했습니다.`}
                  </p>
                );
              })()}
              {!isEngineBlocked && activeSpec && (activeSpec.caveat || activeSpec.vramAddGb > 0 || activeSpec.paperUrl) && (
                <div className="mt-2.5 space-y-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-2 text-2xs leading-relaxed text-[var(--muted)]">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <strong className="text-[var(--text)]">{activeSpec.name}</strong>
                    {activeSpec.vramAddGb > 0 && (
                      <span className="font-mono font-semibold text-[var(--warn)] tabular-nums">
                        +VRAM {activeSpec.vramAddGb.toFixed(1)}G
                      </span>
                    )}
                    {activeSpec.paperUrl && (
                      <a
                        href={activeSpec.paperUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[var(--accent)] hover:underline"
                      >
                        {isEn ? "Paper / Official Docs ↗" : "논문/공식 문서 ↗"}
                      </a>
                    )}
                  </div>
                  {activeSpec.caveat && (
                    <p
                      lang={isEn && KOREAN_CHAR_RE.test(activeSpec.caveat) ? "ko" : undefined}
                      className="m-0 break-keep"
                    >
                      {activeSpec.caveat}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h4 className="mb-2 text-xs font-extrabold">
                ⚡ {t("attention")} ({Object.keys(taxonomy.attentionKernels).length}
                {isEn ? "" : "종"})
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {Object.values(taxonomy.attentionKernels).map((ak) => {
                  const ok = !isEngineBlocked && cfg.compatAttnKernels.includes(ak.id);
                  return (
                    <button
                      key={ak.id}
                      type="button"
                      disabled={!ok}
                      onClick={() => onChangeOverrides({ ...overrides, wbAttn: ak.id })}
                      className={`rounded-lg border px-2 py-1 text-2xs font-semibold ${
                        !isEngineBlocked && cfg.attnId === ak.id
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : ok
                            ? "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                            : "cursor-not-allowed border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                      }`}
                      title={
                        ok
                          ? ak.desc
                          : cfg.engineId === "comfyui" && ak.id === "radial_sparse"
                            ? isEn
                              ? "No verified ComfyUI CLI flag (requires a separate custom workflow node)"
                              : "검증된 ComfyUI CLI 플래그 없음 (별도 커스텀 워크플로우 노드 필요)"
                            : cfg.engineId === "vllm" && (ak.id === "fa4" || ak.id === "fa3")
                              ? cfg.compatAttnKernels.includes("flashinfer")
                                ? isEn
                                  ? "This vLLM 0.20.0 CLI template omits explicit FA3/FA4 version pinning (fa_utils selects FA4 on SM100 where supported or FA2 on SM8x/SM120; use Auto or FlashInfer)"
                                  : "이 vLLM 0.20.0 CLI 템플릿은 별도 FA3/FA4 버전 고정을 출력하지 않습니다(fa_utils는 SM100 지원 시 FA4, SM8x/SM120에서는 FA2 선택 · Auto 또는 FlashInfer 사용)"
                                : isEn
                                  ? "This vLLM 0.20.0 CLI template omits explicit FA3/FA4 version pinning; use Auto for this model and platform"
                                  : "이 vLLM 0.20.0 CLI 템플릿은 별도 FA3/FA4 버전 고정을 출력하지 않습니다(현재 모델·플랫폼에서는 Auto 사용)"
                              : cfg.engineId === "vllm" && (ak.id === "fa2" || ak.id === "flashinfer") && isGemma4Model(row, cfg.arch)
                                ? isEn
                                  ? "Gemma 4 global layers use head_dim=512 (>256), which FlashInfer and FA2 reject on SM8x/SM12x; leave on Auto so vLLM unifies on Triton"
                                  : "Gemma 4 전역 레이어는 head_dim=512(>256)로 FlashInfer 및 SM8x/SM12x FA2에서 거부됩니다(Auto로 두면 vLLM이 Triton으로 자동 통일합니다)"
                                : cfg.engineId === "vllm" && (ak.id === "fa2" || ak.id === "flashinfer") && isGptOssModel(row, cfg.arch)
                                  ? isEn
                                    ? "GPT-OSS uses attention sinks (self_attn.sinks), which FA2 and non-SM100 FlashInfer do not support; leave on Auto"
                                    : "GPT-OSS는 어텐션 싱크(self_attn.sinks)를 사용하여 FA2 및 비SM100 FlashInfer에서 지원되지 않습니다(Auto 사용)"
                                  : cfg.engineId === "vllm" && ak.id === "fa2"
                                    ? isMlaModel(row, cfg.arch)
                                      ? isEn
                                        ? "vLLM --attention-backend FLASH_ATTN is for non-MLA models only (use Auto so vLLM picks a compatible MLA backend)"
                                        : "vLLM --attention-backend FLASH_ATTN은 비MLA 전용입니다(MLA 모델은 Auto를 사용해 호환 백엔드를 자동 선택하세요)"
                                      : cfg.kv === "FP8"
                                        ? isEn
                                          ? "vLLM 0.20.0 FLASH_ATTN + FP8 KV requires FA3 on SM90 (raises ValueError on SM8x/SM120; use FlashInfer/Auto or switch KV to FP16)"
                                          : "vLLM 0.20.0에서 FLASH_ATTN과 FP8 KV 조합은 SM90 FA3가 필수입니다(SM8x/SM120에서는 ValueError 발생 · FlashInfer/Auto 사용 또는 FP16 KV 전환)"
                                        : cfg.simHw.plat === "amd_gpu"
                                          ? isEn
                                            ? "Use Auto on AMD ROCm so vLLM selects its native ROCm attention backend"
                                            : "AMD ROCm에서는 Auto를 사용해 vLLM 네이티브 ROCm 어텐션 백엔드를 자동 선택하세요"
                                          : `${ak.desc} (${isEn ? "unsupported for current model/engine/platform" : "현재 모델·엔진·플랫폼 미지원"})`
                                    : cfg.engineId === "vllm" && ak.id === "flashinfer" && isMlaModel(row, cfg.arch)
                                      ? isEn
                                        ? "Standard vLLM --attention-backend FLASHINFER is non-MLA only (distinct from FLASHINFER_MLA; use Auto for MLA models)"
                                        : "표준 vLLM --attention-backend FLASHINFER는 비MLA 전용입니다(FLASHINFER_MLA와 별개 · MLA 모델은 Auto 사용)"
                                      : cfg.engineId === "vllm" && ak.id === "flashmla"
                                        ? isEn
                                          ? "vLLM 0.20.0 FLASHMLA targets SM90–SM100 only (not SM8x/SM120/SM121); use Auto for safe MLA auto-selection"
                                          : "vLLM 0.20.0 FLASHMLA는 SM90–SM100 전용입니다(SM8x/SM120/SM121 미지원 · Auto로 안전 자동 선택)"
                                        : cfg.engineId === "sglang" && ak.id === "fa4"
                                          ? isEn
                                            ? "Upstream SGLang exposes --attention-backend fa4, but this app template omits unverified universal FA4 emission (use Auto or an enabled backend)"
                                            : "상류 SGLang CLI에는 --attention-backend fa4 인자가 있으나, 본 앱 템플릿은 전 모델 검증이 확인되지 않은 FA4를 일괄 출력하지 않습니다(Auto 또는 활성 백엔드 사용)"
                                          : cfg.engineId === "sglang" && ak.id === "flashinfer" && (isGptOssModel(row, cfg.arch) || isLlama4Model(row, cfg.arch))
                                            ? isEn
                                              ? "Upstream SGLang disallows --attention-backend flashinfer for GPT-OSS and Llama 4; use Auto or a supported backend"
                                              : "상류 SGLang은 GPT-OSS 및 Llama 4에서 --attention-backend flashinfer를 허용하지 않습니다(Auto 또는 지원 백엔드 사용)"
                                            : cfg.engineId === "sglang" && ak.id === "flashmla"
                                              ? isEn
                                                ? "SGLang FlashMLA kernels target SM90a/SM100a only (generic platform tiers include SM8x/SM12x); use Auto for safe MLA auto-selection"
                                                : "SGLang FlashMLA 커널은 SM90a/SM100a 전용입니다(범용 플랫폼 티어에 SM8x/SM12x 포함 · Auto로 안전 자동 선택)"
                                              : cfg.engineId === "sglang" && ak.id === "fa3"
                                                ? cfg.kv === "FP8"
                                                  ? isEn
                                                    ? "SGLang overrides --attention-backend fa3 to triton when --kv-cache-dtype fp8_e5m2 (FP8 KV) is active (use Auto/enabled backend or switch KV to FP16)"
                                                    : "SGLang은 --kv-cache-dtype fp8_e5m2(FP8 KV)와 --attention-backend fa3를 함께 지정하면 Triton으로 대체됩니다(Auto/지원 백엔드 사용 또는 FP16 KV 전환)"
                                                  : isBlackwellClass(cfg.simHw.plat)
                                                    ? isEn
                                                      ? "SGLang --attention-backend fa3 targets SM8x(non-MLA)/SM90 only and is not valid on Blackwell SM100/120/121 (use Auto or an enabled backend)"
                                                      : "SGLang --attention-backend fa3는 SM8x(비MLA)/SM90 전용이며 Blackwell(SM100/120/121)에서는 지원되지 않습니다(Auto 또는 지원 백엔드 사용)"
                                                    : (cfg.simHw.plat === "ada" || cfg.simHw.plat === "ampere") && isMlaModel(row, cfg.arch)
                                                      ? isEn
                                                        ? "SGLang --attention-backend fa3 does not support MLA models on SM8x (use FlashInfer or Auto)"
                                                        : "SGLang --attention-backend fa3는 SM8x 환경의 MLA 아키텍처를 지원하지 않습니다(FlashInfer 또는 Auto 사용)"
                                                      : `${ak.desc} (${isEn ? "unsupported for current model/engine/platform" : "현재 모델·엔진·플랫폼 미지원"})`
                                                : `${ak.desc} (${isEn ? "unsupported for current model/engine/platform" : "현재 모델·엔진·플랫폼 미지원"})`
                      }
                    >
                      {ak.short}
                    </button>
                  );
                })}
              </div>
              {!isEngineBlocked && activeAttn && (activeAttn.caveat || activeAttn.desc || cfg.engineId === "comfyui") && (() => {
                const simBForAttn = getHwBudget(cfg.simHw, locale);
                const effPerfAttn = getEffectivePerfAttnId(cfg.engineId, cfg.attnId, simBForAttn.isCpuOnly, {
                  plat: cfg.simHw.plat,
                  kv: cfg.kv,
                  arch: cfg.arch,
                  row,
                });
                const comfyAttnNote =
                  cfg.engineId === "comfyui"
                    ? simBForAttn.isCpuOnly
                      ? isEn
                        ? "CPU-only mode (--cpu): GPU attention flags are omitted; ComfyUI selects its default CPU attention automatically (1.00× baseline)."
                        : "CPU 전용 모드(--cpu): GPU 어텐션 플래그는 생략되며 ComfyUI 기본 CPU 어텐션이 자동 선택됩니다(추정 배수 1.00× 기준)."
                      : cfg.attnId === "sage_attn"
                        ? isEn
                          ? "ComfyUI --use-sage-attention (1.45×) requires separate `pip install sageattention` (not in ComfyUI requirements.txt; startup aborts if missing). Click Auto for ComfyUI default auto-selected attention (1.00× baseline, no extra package)."
                          : "ComfyUI --use-sage-attention(1.45×)은 별도 `pip install sageattention` 설치가 필요합니다(ComfyUI 기본 requirements.txt 미포함 · 미설치 시 기동 중단). 별도 패키지 없이 실행하려면 Auto(ComfyUI 기본 자동 선택 · 1.00× 기준)를 선택하세요."
                        : isEn
                          ? "ComfyUI default auto-selected attention (no --use-sage-attention or extra package; actual backend depends on device/runtime · 1.00× estimate baseline)."
                          : "ComfyUI 기본 자동 선택 어텐션(--use-sage-attention·별도 패키지 불필요 · 실제 백엔드는 장치/환경별 자동 결정 · 추정 배수 1.00× 기준)으로 실행됩니다."
                    : null;
                const llmAutoCliNote =
                  !comfyAttnNote && effPerfAttn !== cfg.attnId && cfg.attnId !== "auto"
                    ? isEn
                      ? ` Note: ${cfg.engine.name} CLI has no separate switch for ${activeAttn.short} (engine auto-selects natively; estimate uses 1.00× baseline to match the emitted CLI).`
                      : ` 참고: ${cfg.engine.name} CLI에는 ${activeAttn.short} 개별 전환 플래그가 없어 엔진이 내부 자동 선택하며, 추정치도 복사 CLI와 동일하게 1.00× 기준을 적용합니다.`
                    : "";
                const attnBody = comfyAttnNote || `${activeAttn.caveat || activeAttn.desc}${llmAutoCliNote}`;
                return (
                  <div className="mt-2.5 space-y-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-2 text-2xs leading-relaxed text-[var(--muted)]">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <strong className="text-[var(--text)]">{activeAttn.name}</strong>
                      {cfg.attnAutoAdjusted && (
                        <span className="font-semibold text-[var(--warn)]">
                          · {isEn ? "Auto-adjusted to compatible kernel" : "호환 커널 자동 조정"}
                        </span>
                      )}
                    </div>
                    <p
                      lang={isEn && KOREAN_CHAR_RE.test(attnBody) ? "ko" : undefined}
                      className="m-0 break-keep"
                    >
                      {attnBody}
                    </p>
                  </div>
                );
              })()}
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h4 className="mb-2 text-xs font-extrabold">
                🧊 {isEn ? "KV Cache Precision" : "KV 캐시 정밀도"}
              </h4>
              {hasDecodeKvCache(row, cfg.arch) ? (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {cfg.engine.kvTypes.map((kv) => (
                      <button
                        key={kv}
                        type="button"
                        disabled={isEngineBlocked}
                        onClick={() => onChangeOverrides({ ...overrides, wbKv: kv })}
                        className={`rounded-lg border px-2.5 py-1 text-2xs font-semibold ${
                          isEngineBlocked
                            ? "cursor-not-allowed border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                            : cfg.kv === kv
                              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                              : "border-[var(--border)] bg-[var(--surface2)]"
                        }`}
                      >
                        {kv}
                      </button>
                    ))}
                  </div>
                  {!isEngineBlocked && cfg.engineId === "strata" && cfg.kv === "Q8_0" && (
                    <p className="mt-2 text-3xs text-[var(--muted)]">
                      {isEn ? (
                        <>
                          ℹ️ In Strata CLI, <code className="font-mono text-[var(--text)]">Q8_0</code> maps to the{" "}
                          <code className="font-mono text-[var(--text)]">--kv int8</code> flag.
                        </>
                      ) : (
                        <>
                          ℹ️ Strata CLI에서는 <code className="font-mono text-[var(--text)]">Q8_0</code> 선택이{" "}
                          <code className="font-mono text-[var(--text)]">--kv int8</code> 플래그로 매핑됩니다.
                        </>
                      )}
                    </p>
                  )}
                </>
              ) : (
                <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface2)] px-2.5 py-2 text-2xs leading-relaxed text-[var(--muted)]">
                  {isConstantStateRow(row, cfg.arch)
                    ? isEn
                      ? "O(1) Fixed Matrix State (KV Cache = 0) — This linear RNN maintains constant recurrent state without growing KV cache; KV quantization flags are omitted."
                      : "고정 O(1) 행렬 상태 (KV 캐시 0) — 선형 RNN 구조로 문맥 증가에 따른 KV 캐시가 쌓이지 않으므로 KV 캐시 양자화 옵션이 적용되지 않습니다."
                    : isEn
                      ? "No Autoregressive Decode KV Cache — This model uses activation/working buffers rather than LLM decode KV cache."
                      : "자기회귀 디코드 KV 캐시 없음 — LLM KV 캐시 대신 활성/작업 버퍼만 사용하므로 KV 캐시 정밀도 설정이 적용되지 않습니다."}
                </div>
              )}
            </div>
          </div>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
            <div className="text-xs font-extrabold text-[var(--muted)]">{t("wbCliTitle")}</div>
            {blockedBanner}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {cmds.map((c, idx) => {
                  const tabAltPerf = c.engineId && c.engineId !== cfg.engineId ? altPerfByEngineId[c.engineId] : undefined;
                  const tabAltUnsupported = Boolean(tabAltPerf?.kind === "llm" && tabAltPerf.memoryUnsupported);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCmdIdx(idx)}
                      aria-pressed={idx === safeCmdIdx}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        idx === safeCmdIdx
                          ? isBlockedCmd || tabAltUnsupported
                            ? "border-[var(--err)] bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
                            : "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : tabAltUnsupported
                            ? "border-[var(--err)]/45 bg-[var(--surface2)] text-[var(--err)]"
                            : "border-[var(--border)] bg-[var(--surface2)]"
                      }`}
                    >
                      {tabAltUnsupported ? `⚠️ ${c.name}` : c.name}
                    </button>
                  );
                })}
              </div>
              {activeCmd && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWrapCli((v) => !v)}
                    aria-pressed={wrapCli}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      wrapCli
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                    }`}
                    title={
                      isEn
                        ? "Wrap long commands to fit viewport width (copied text is unchanged)."
                        : "긴 명령어를 화면 폭에 맞춰 줄바꿈 표시합니다(복사되는 원문은 동일합니다)."
                    }
                  >
                    {wrapCli ? (isEn ? "↩ Wrap On" : "↩ 줄바꿈 켜짐") : `↩ ${t("wbWrapCli")}`}
                  </button>
                  {!isBlockedCmd && (
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          activeCmd.code,
                          activeCmd.kind === "download"
                            ? isEn
                              ? "Copied download guide command!"
                              : "다운로드 안내 커맨드를 복사했습니다!"
                            : isEn
                              ? "Copied CLI command!"
                              : "실행 CLI 커맨드를 복사했습니다!",
                        )
                      }
                      className="rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]"
                    >
                      {activeCmd.kind === "download"
                        ? isEn ? "📋 Copy Download Guide" : "📋 다운로드 안내 복사"
                        : t("wbCopyCli")}
                    </button>
                  )}
                </div>
              )}
            </div>

            {!isBlockedCmd && activeCmd && activeCmd.engineId && activeCmd.engineId !== cfg.engineId && (() => {
              const altUnsup = activeAltPerf?.kind === "llm" && activeAltPerf.memoryUnsupported;
              const altEngName = taxonomy.engines[activeCmd.engineId]?.name || activeCmd.engineId;
              const altOverGb =
                activeAltPerf?.kind === "llm"
                  ? activeAltPerf.memoryUnsupportedReason === "no_nvme"
                    ? activeAltPerf.ssdSpillGb
                    : activeAltPerf.ramOffloadGb + activeAltPerf.ssdSpillGb
                  : 0;
              return (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-2xs ${
                    altUnsup
                      ? "border-[var(--err)]/50 bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
                      : "border-[var(--warn)]/40 bg-[var(--b-warn-bg)] text-[var(--b-warn-fg)]"
                  }`}
                >
                  <span className="font-semibold">
                    {altUnsup ? (
                      isEn ? (
                        <>
                          ⚠️ <strong>{altEngName}</strong> exceeds supported memory here (+{fmtSpillDecimal(altOverGb)} over limit —{" "}
                          {activeAltPerf.memoryUnsupportedReason === "tensorfold_unverified"
                            ? "no verified offload path"
                            : activeAltPerf.memoryUnsupportedReason === "no_nvme"
                              ? "NVMe streaming unsupported"
                              : "host RAM offload unsupported"}
                          )
                        </>
                      ) : (
                        <>
                          ⚠️ <strong>{altEngName}</strong>은 현재 조건에서 지원 메모리 한도 초과 (+{fmtSpillDecimal(altOverGb)} 초과 ·{" "}
                          {activeAltPerf.memoryUnsupportedReason === "tensorfold_unverified"
                            ? "검증 오프로드 경로 없음"
                            : activeAltPerf.memoryUnsupportedReason === "no_nvme"
                              ? "NVMe 미지원"
                              : "RAM 오프로드 미지원"}
                          )
                        </>
                      )
                    ) : isEn ? (
                      <>
                        Preview command (top speed reflects <strong>{cfg.engine.name}</strong>)
                      </>
                    ) : (
                      <>
                        미리보기 명령 (상단 속도는 <strong>{cfg.engine.name}</strong> 기준)
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeOverrides({ ...overrides, wbEngine: activeCmd.engineId! });
                      setCmdIdx(0);
                    }}
                    className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)] hover:opacity-90"
                  >
                    {isEn ? "⚡ Recalculate with This Engine" : "⚡ 이 엔진으로 재계산"}
                  </button>
                </div>
              );
            })()}

            {activeCmd && (
              <pre
                className={`overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 ${
                  wrapCli ? "whitespace-pre-wrap break-all" : "whitespace-pre"
                }`}
              >
                <code>{activeCmd.code}</code>
              </pre>
            )}

            {fallbackCopyText !== null && (
              <div className="rounded-xl border border-[var(--warn)]/40 bg-[var(--surface2)] p-2.5 text-2xs">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--warn)]">
                    📋 {isEn ? "Manual Copy Area (Select & Ctrl+C / Cmd+C)" : "수동 복사 영역 (선택 후 Ctrl+C / Cmd+C)"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFallbackCopyText(null)}
                    className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-2xs font-semibold hover:border-[var(--accent)]"
                  >
                    {t("close")}
                  </button>
                </div>
                <textarea
                  readOnly
                  value={fallbackCopyText}
                  rows={Math.min(10, Math.max(3, fallbackCopyText.split("\n").length))}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label={isEn ? "CLI command for manual copy" : "수동 복사용 CLI 커맨드"}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 font-mono text-xs text-[var(--text)]"
                />
              </div>
            )}
          </section>
        </div>
      )}

      {/* SUBTAB 5: SVG Architecture Blueprint & Verified Official Docs */}
      {subTab === "blueprint" && (() => {
        const bpArch = cfg.arch;
        return (
        <div className="space-y-4">
          {(row.arch?.layers || row.arch?.experts || bpArch?.hybridRatio || (bpArch?.specialModules && bpArch.specialModules.length > 0)) && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-xs">
              {row.arch?.layers && (
                <span className="badge b-nat">
                  {isEn ? "Layers" : "레이어"} {row.arch.layers}
                </span>
              )}
              {row.arch?.experts && (
                <span className="badge badge-wrap b-custom min-w-0">
                  {row.inf.is_moe
                    ? isEn ? "Experts" : "전문가"
                    : isEn ? "Backbone" : "구조"}{" "}
                  {row.arch.experts}
                </span>
              )}
              {bpArch?.hybridRatio && (
                <span className="badge badge-wrap b-ok min-w-0">
                  {isEn ? "Hybrid" : "하이브리드"} {bpArch.hybridRatio}
                </span>
              )}
              {bpArch?.specialModules && bpArch.specialModules.length > 0 && (
                <span className="badge badge-wrap b-data min-w-0">
                  {isEn ? "Special Modules" : "특수 모듈"} {bpArch.specialModules.join(" · ")}
                </span>
              )}
            </div>
          )}

          <BlueprintSvg
            row={row}
            arch={bpArch}
            activeIdx={stageIdx}
            onSelectStage={setStageIdx}
            onJumpSubTab={onChangeSubTab}
            onExploreFamily={onExploreArchFamily}
            peerCount={archPeerCount}
          />

          {bpArch && (
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs space-y-2">
              <h3 className="text-sm font-extrabold">📐 {bpArch.name}</h3>
              <p
                lang={isEn && KOREAN_CHAR_RE.test(bpArch.summary) ? "ko" : undefined}
                className="text-[var(--muted)]"
              >
                {bpArch.summary}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg bg-[var(--surface2)] p-2.5">
                  <strong>{isEn ? "KV / Memory:" : "KV/메모리:"}</strong>{" "}
                  <span lang={isEn && KOREAN_CHAR_RE.test(bpArch.kvNote) ? "ko" : undefined}>
                    {bpArch.kvNote}
                  </span>
                </div>
                <div className="rounded-lg bg-[var(--surface2)] p-2.5">
                  <strong>{isEn ? "Perf Key:" : "성능 핵심:"}</strong>{" "}
                  <span lang={isEn && KOREAN_CHAR_RE.test(bpArch.perfNote) ? "ko" : undefined}>
                    {bpArch.perfNote}
                  </span>
                </div>
              </div>
              {isEn && (
                <p className="m-0 text-3xs text-[var(--muted)]">{t("bpEnNoteNotice")}</p>
              )}
              <div className="flex flex-wrap gap-2 pt-2">
                <a
                  href={`https://huggingface.co/${repoId}/raw/main/config.json`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1 font-semibold text-[var(--accent)] hover:bg-[var(--surface2)]"
                >
                  {isEn ? "HF config.json Raw ↗" : "HF config.json 원문 ↗"}
                </a>
                {bpArch.docs.map((d, i) => (
                  <a
                    key={i}
                    href={d.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-[var(--border)] px-2.5 py-1 font-semibold hover:bg-[var(--surface2)]"
                  >
                    {d.label} ↗
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>
        );
      })()}
      </div>
    </div>
  );
};
