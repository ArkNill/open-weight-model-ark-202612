import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  buildBenchmarkedModelSummaries,
  getBenchmarksForModel,
  loadCommunityBenchmarks,
  type CommunityBenchmarksV1,
} from "@core/communityBenchmarks";
import { buildQuantMatrix, findCompatiblePresetsForModel, resolveWorkbenchConfig } from "@core/engine";
import { buildContextCurve, estimatePerformance } from "@core/perf";
import { buildWorkbenchCommands } from "@core/commands";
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
  fmtRam,
  fmtSecMs,
  getHwBudget,
  getRepoId,
  isLlmRole,
  isMediaRole,
} from "@core/presets";
import type {
  CatalogRow,
  CompareOutputTokens,
  HwSpec,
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
  onAddCompareWithOptions?: (row: CatalogRow, promptLen: number, outTokens: CompareOutputTokens) => void;
}

export const WorkbenchView: React.FC<Props> = ({
  allRows,
  row,
  hw,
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
  const pendingBenchScrollRef = useRef(false);

  useEffect(() => {
    let active = true;
    void loadCommunityBenchmarks().then((data) => {
      if (active && data) setCommunityData(data);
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

  useEffect(() => {
    setFallbackCopyText(null);
  }, [row.id, cmdIdx, overrides.wbEngine, overrides.wbQuantId, overrides.wbScenario]);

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
  const activeCmd = cmds[Math.min(cmdIdx, Math.max(0, cmds.length - 1))];
  const isBlockedCmd = isEngineBlocked || activeCmd?.id === "blocked";
  const activeSpec = taxonomy.specDecoders[cfg.specId];
  const activeAttn = taxonomy.attentionKernels[cfg.attnId];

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
      wbAttn: "auto",
    });
    setCmdIdx(0);
  };

  const copyText = (text: string, msg: string) => {
    if (!navigator.clipboard?.writeText) {
      setFallbackCopyText(text);
      onNotify(
        isEn
          ? "Clipboard auto-copy unavailable — copy manually (Ctrl+C) from the box below."
          : "클립보드 자동 복사 불가 — 아래 상자에서 직접 복사(Ctrl+C)하세요.",
      );
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => {
        setFallbackCopyText(null);
        onNotify(msg);
      },
      () => {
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
              className="min-w-0 max-w-full w-full sm:w-auto rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-semibold"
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
            <PrecBadge prec={row.prec} grp={row.p_grp} />
            {cfg.arch && <span className="badge b-custom">{cfg.arch.attentionBadge}</span>}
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
                className="min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs"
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
              · {isEn ? "Max Ctx" : "최대 문맥"} <strong>{row.inf.max_ctx_k ? fmtCtxK(row.inf.max_ctx_k) : "-"}</strong>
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

        {/* Live Perf Ribbon (long dynamic badges use badge-wrap so 390px mobile never overflows horizontally) */}
        <div className="space-y-2 border-t border-[var(--border)] pt-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {cfg.scenario.id === "my_rig" ? (
              <span className={`badge ${activePreviewHw ? "b-warn" : "b-nat"}`}>
                {activePreviewHw ? t("wbPreviewBasis") : t("wbMyRigBasis")}
              </span>
            ) : (
              <>
                <span className="badge badge-wrap b-warn min-w-0">
                  {t("wbVirtualScenario")}: {cfg.simLabel}
                </span>
                <button
                  type="button"
                  onClick={() => pickScenario("my_rig")}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold hover:border-[var(--accent)]"
                >
                  {t("wbReturnMyRig")}
                </button>
              </>
            )}
            {isEngineBlocked ? (
              <span className="badge badge-wrap b-err min-w-0">⛔ {t("blockedPlatform")}</span>
            ) : perf.kind === "llm" ? (
              <>
                <span className="badge b-ok">⚡ Decode {fmtNum(perf.decodeTps)} tok/s</span>
                <span className="badge b-nat">🚀 Prefill {fmtNum(perf.prefillTps, 0)} tok/s</span>
                <span className="badge b-warn">
                  ⏱️ TTFT {fmtSecMs(perf.ttftSec, locale)} ({fmtPromptLen(perf.promptLen)})
                </span>
              </>
            ) : perf.kind === "media" ? (
              <span className="badge b-ok">
                ⏱️ {isEn ? "Est. Gen" : "예상 생성"} {fmtSecMs(perf.totalSec, locale)} ({perf.steps}
                {isEn ? " steps" : "스텝"})
              </span>
            ) : perf.kind === "rag" ? (
              <span className="badge b-ok">
                ⚡ {fmtNum(perf.docsPerSec, 0)} {isEn ? "chunks/s" : "청크/초"}
              </span>
            ) : perf.kind === "audio" ? (
              <span className="badge b-ok">🎙️ RTF {perf.rtf.toFixed(2)}×</span>
            ) : (
              <span className="badge badge-wrap b-data min-w-0">
                ℹ️ {isEn ? "Speed N/A" : "속도 추정 미지원"} ({perf.roleLabel})
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowAppliedDetail((v) => !v)}
              aria-expanded={showAppliedDetail}
              className="badge badge-wrap b-custom min-w-0 cursor-pointer hover:opacity-90"
              title={
                isEn
                  ? "Click to inspect active scenario, engine, quantization, KV, attention, speculative decoding, and I/O"
                  : "클릭하여 현재 적용된 시나리오·엔진·양자화·KV·어텐션·투기·입출력 상세 확인"
              }
            >
              ⚙️ {isEn ? "Active" : "현재 적용"}: {isEngineBlocked ? t("blockedPlatform") : cfg.engine.name} ·{" "}
              {cfg.quant.label} {showAppliedDetail ? "▴" : "▾"}
            </button>
            <span className={`badge ${cfg.quantQuality.cls}`}>{cfg.quantQuality.badge}</span>
            {perf.kind !== "unsupported" && (
              <span className={`badge badge-wrap min-w-0 ${perf.bottleneck.cls}`}>{perf.bottleneck.label}</span>
            )}
            {modelBenchmarks.length > 0 && (
              <button
                type="button"
                onClick={handleJumpBenchmarks}
                className="badge b-audio cursor-pointer hover:opacity-90"
                title={
                  isEn
                    ? "Jump to community measured benchmarks for this model"
                    : "이 모델의 커뮤니티 실측 벤치마크 참조 카드로 이동"
                }
              >
                📊 {isEn ? `${modelBenchmarks.length} Measured` : `실측 ${modelBenchmarks.length}건`} ▾
              </button>
            )}
          </div>

          {showAppliedDetail && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-2xs leading-relaxed text-[var(--muted)] tabular-nums">
              <strong className="text-[var(--text)]">{isEn ? "Active Details:" : "적용 상세:"}</strong>{" "}
              {isEn ? "Scenario" : "시나리오"}{" "}
              <strong className="text-[var(--text)]">{cfg.scenario.title}</strong> · {t("engine")}{" "}
              <strong className="text-[var(--text)]">
                {isEngineBlocked ? t("blockedPlatform") : cfg.engine.name}
              </strong>{" "}
              · {t("quantization")}{" "}
              <strong className="text-[var(--text)]">{cfg.quant.label}</strong> ({cfg.quant.wGb.toFixed(1)}G) · KV{" "}
              <strong className="text-[var(--text)]">{cfg.kv}</strong> · {isEn ? "Attention" : "어텐션"}{" "}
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
            </div>
          )}

          {blockedBanner}

          {cfg.quantWarn && (
            <div className="flex items-start gap-1.5 rounded-lg border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-2.5 py-1.5 text-2xs font-semibold text-[var(--b-warn-fg)]">
              <span className="shrink-0">⚠️</span>
              <span className="break-keep">{cfg.quantWarn}</span>
            </div>
          )}
        </div>

        {/* Wave 2 Killer UX #2 & #4: Unified TTFT+N Completion Meter + 5-Segment Memory Stack Bar */}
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
            <MemoryStackBar perf={perf} simHw={cfg.simHw} isMedia={isMediaRole(row.inf.role)} />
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
      <div id="wb-subtab-body" className="scroll-mt-20 space-y-4">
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
                        <strong>{isEn ? "Engine:" : "엔진:"}</strong> {taxonomy.engines[sc.engineId]?.name || sc.engineId}
                      </div>
                      <div>
                        <strong>{isEn ? "Requires:" : "요구:"}</strong> VRAM {sc.vramReq.toFixed(0)}G · RAM{" "}
                        {fmtRam(sc.ramReq)}
                        {sc.nvmeSpillGb > 0 ? ` + NVMe ${sc.nvmeSpillGb.toFixed(0)}G` : ""}
                      </div>
                    </div>
                    <p className="mt-2 break-keep text-2xs leading-relaxed text-[var(--muted)]">{sc.desc}</p>
                  </div>
                  {sc.warn && <div className="mt-2 break-keep rounded-lg bg-amber-500/10 p-2 text-2xs text-[var(--warn)]">{sc.warn}</div>}
                </button>
              );
            })}
          </div>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
            <h3 className="text-sm font-extrabold">
              ⚙️ {isEn ? "Inference Engine (Compatible Highlighted)" : "추론 엔진 선택 (호환 엔진 하이라이트)"}
            </h3>
            {blockedBanner}
            <div className="flex flex-wrap gap-1.5">
              {Object.values(taxonomy.engines).map((e) => {
                const compat = cfg.quantCompatEngines.includes(e.id);
                const isSel = !isEngineBlocked && cfg.engineId === e.id;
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
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                      isSel
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : compat
                          ? "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                          : "cursor-not-allowed border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                    }`}
                    title={
                      compat
                        ? e.tagline
                        : `${e.tagline} (${isEn ? "unsupported for current quant or platform" : "현재 양자화 또는 플랫폼 미지원"})`
                    }
                  >
                    {e.name} {compat ? "✓" : ""}
                  </button>
                );
              })}
            </div>
            {!isEngineBlocked && (
              <>
                <p className="text-xs text-[var(--muted)]">
                  {isEn ? "Selected Engine:" : "선택 엔진:"} <strong>{cfg.engine.name}</strong> —{" "}
                  <span lang={isEn && KOREAN_CHAR_RE.test(cfg.engine.tagline) ? "ko" : undefined}>
                    {cfg.engine.tagline}
                  </span>{" "}
                  <a
                    href={cfg.engine.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--accent)] hover:underline"
                  >
                    {isEn ? "Official Repo ↗" : "공식 저장소 ↗"}
                  </a>
                </p>
                {cfg.engine.caveat && (
                  <p className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-2xs leading-relaxed text-[var(--muted)]">
                    <strong className="text-[var(--text)]">
                      ⚠️ {isEn ? "Caveat / Tips:" : "주의·실행 팁:"}
                    </strong>{" "}
                    <span lang={isEn && KOREAN_CHAR_RE.test(cfg.engine.caveat) ? "ko" : undefined}>
                      {cfg.engine.caveat}
                    </span>
                  </p>
                )}
              </>
            )}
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
                    <strong>{isEngineBlocked ? t("blockedPlatform") : cfg.engine.name}</strong> when compatible · KV{" "}
                    <strong>{cfg.kv}</strong> · Prompt <strong>{fmtPromptLen(cfg.promptLen)}</strong> · Spec{" "}
                    <strong>{activeSpec?.short || "OFF"}</strong>).
                  </>
                ) : (
                  <>
                    현재 적용 조건(<strong>{cfg.simLabel}</strong> ·{" "}
                    <strong>{isEngineBlocked ? t("blockedPlatform") : cfg.engine.name}</strong> 호환 시 유지 · KV{" "}
                    <strong>{cfg.kv}</strong> · 입력 <strong>{fmtPromptLen(cfg.promptLen)}</strong> · 투기{" "}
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
                  {isEn ? "Resident Ctx (Q8/Q4)" : "상주 한도 (Q8/Q4)"}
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
                      <div className="text-2xs font-normal text-[var(--muted)]">{m.cand.bpw} bpw</div>
                      {m.hwWarn && <div className="break-keep text-3xs text-[var(--warn)]">⚠ {m.hwWarn}</div>}
                    </td>
                    <td className="whitespace-nowrap p-2.5"><span className={`badge ${m.quality.cls}`}>{m.quality.short}</span></td>
                    <td className="whitespace-nowrap p-2.5 text-right font-mono font-bold tabular-nums">{m.cand.wGb.toFixed(1)}</td>
                    <td className="whitespace-nowrap p-2.5 font-bold">{m.fitLabel}</td>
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
                        <div>{fmtNum(m.perf.decodeTps)} tok/s</div>
                      ) : m.perf?.kind === "media" ? (
                        <div>{fmtSecMs(m.perf.totalSec, locale)}</div>
                      ) : m.perf?.kind === "rag" ? (
                        <div>{fmtNum(m.perf.docsPerSec, 0)}/s</div>
                      ) : m.perf?.kind === "audio" ? (
                        <div>RTF {m.perf.rtf.toFixed(2)}×</div>
                      ) : m.perf?.kind === "unsupported" ? (
                        <span className="font-sans text-2xs text-[var(--muted)]">{isEn ? "N/A" : "미지원"}</span>
                      ) : (
                        "-"
                      )}
                      {differsFromActive && perf.kind === "llm" && (
                        <div className="font-sans text-3xs text-[var(--accent)]">
                          {isEn ? "Active" : "상단 적용"}({cfg.kv}·{fmtPromptLen(cfg.promptLen)}):{" "}
                          {fmtNum(perf.decodeTps)} tok/s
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
                          : `${fmtCtxK(m.ctxCap.maxQ8K)} / ${fmtCtxK(m.ctxCap.maxQ4K)}`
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
                {isEn
                  ? `③ Analytical Roofline Performance (${cfg.simLabel})`
                  : `③ Roofline 물리 성능 추정 (${cfg.simLabel})`}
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
                  <div className="mt-1 text-xl font-extrabold text-[var(--ok)] tabular-nums">{fmtNum(perf.decodeTps)} tok/s</div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    TPOT {perf.tpotMs.toFixed(1)} ms · {isEn ? "Range" : "범위"} {fmtNum(perf.decodeRange[0])}~{fmtNum(perf.decodeRange[1])}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Prefill Speed" : "Prefill 속도"}</div>
                  <div className="mt-1 text-xl font-extrabold text-[var(--accent)] tabular-nums">{fmtNum(perf.prefillTps, 0)} tok/s</div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {isEn ? `At ${fmtPromptLen(perf.promptLen)} prompt` : `입력 ${fmtPromptLen(perf.promptLen)} 기준`}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">
                    {isEn ? "First-Token Latency (TTFT)" : "첫 토큰 지연 (TTFT)"}
                  </div>
                  <div className="mt-1 text-xl font-extrabold text-[var(--warn)] tabular-nums">
                    {fmtSecMs(perf.ttftSec, locale)}
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {isEn ? "Range" : "범위"} {fmtSecMs(perf.ttftRange[0], locale)} ~ {fmtSecMs(perf.ttftRange[1], locale)}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Memory Hierarchy" : "메모리 계층 분배"}</div>
                  <div className="mt-1 text-sm font-bold tabular-nums">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    RAM {perf.ramOffloadGb.toFixed(1)}G · NVMe {perf.ssdSpillGb.toFixed(1)}G
                  </div>
                </div>
              </div>
            )}

            {perf.kind === "media" && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Est. Generation Time" : "예상 생성 시간"}</div>
                  <div className="mt-1 text-xl font-extrabold text-[var(--ok)] tabular-nums">
                    {fmtSecMs(perf.totalSec, locale)}
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {isEn ? "Range" : "범위"} {fmtSecMs(perf.totalRange[0], locale)} ~ {fmtSecMs(perf.totalRange[1], locale)}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Per-Step Speed" : "스텝당 속도"}</div>
                  <div className="mt-1 text-xl font-extrabold text-[var(--accent)] tabular-nums">
                    {perf.secPerStep.toFixed(2)} {isEn ? "s/step" : "초/스텝"}
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {isEn
                      ? `${perf.steps} steps (${perf.isVid ? "video clip" : "1 image"})`
                      : `${perf.steps}스텝 기준 (${perf.isVid ? "영상 클립" : "이미지 1장"})`}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Memory Hierarchy" : "메모리 계층 분배"}</div>
                  <div className="mt-1 text-sm font-bold tabular-nums">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    RAM {perf.ramOffloadGb.toFixed(1)}G · NVMe {perf.ssdSpillGb.toFixed(1)}G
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
                  <div className="mt-1 text-xl font-extrabold text-[var(--ok)] tabular-nums">
                    {fmtNum(perf.docsPerSec, 0)} {isEn ? "chunks/s" : "청크/초"}
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {isEn ? "Range" : "범위"} {fmtNum(perf.docsRange[0], 0)} ~ {fmtNum(perf.docsRange[1], 0)}{" "}
                    {isEn ? "chunks/s" : "청크/초"}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Avg Latency" : "평균 지연"}</div>
                  <div className="mt-1 text-xl font-extrabold text-[var(--accent)] tabular-nums">
                    {perf.latencyMs.toFixed(1)} ms
                  </div>
                  <div className="text-2xs text-[var(--muted)]">
                    {isEn ? "Per 512-token chunk" : "512토큰 청크 1건 기준"}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Memory Hierarchy" : "메모리 계층 분배"}</div>
                  <div className="mt-1 text-sm font-bold tabular-nums">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    RAM {perf.ramOffloadGb.toFixed(1)}G · NVMe {perf.ssdSpillGb.toFixed(1)}G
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
                  <div className={`mt-1 text-xl font-extrabold tabular-nums ${perf.rtf < 1 ? "text-[var(--ok)]" : "text-[var(--warn)]"}`}>
                    {perf.rtf.toFixed(2)}× RTF
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {isEn ? "Range" : "범위"} {perf.rtfRange[0].toFixed(2)}~{perf.rtfRange[1].toFixed(2)}× ·{" "}
                    {perf.rtf < 1
                      ? isEn ? "< 1.0 faster than real-time" : "< 1.0 실시간 이상"
                      : isEn ? "≥ 1.0 slower than real-time" : "≥ 1.0 실시간 미만"}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">
                    {isEn ? "1-Min Audio Estimate" : "처리 해석 (1분 오디오)"}
                  </div>
                  <div className="mt-1 text-xl font-extrabold text-[var(--accent)] tabular-nums">
                    {isEn ? `~${fmtSecMs(60 * perf.rtf, locale)}` : `약 ${fmtSecMs(60 * perf.rtf, locale)}`}
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    {isEn
                      ? `~${(1 / Math.max(0.01, perf.rtf)).toFixed(perf.rtf < 0.2 ? 0 : 1)}× real-time speed (compute ÷ audio)`
                      : `실시간 대비 약 ${(1 / Math.max(0.01, perf.rtf)).toFixed(perf.rtf < 0.2 ? 0 : 1)}× 속도 (처리시간÷길이)`}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">{isEn ? "Memory Hierarchy" : "메모리 계층 분배"}</div>
                  <div className="mt-1 text-sm font-bold tabular-nums">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)] tabular-nums">
                    RAM {perf.ramOffloadGb.toFixed(1)}G · NVMe {perf.ssdSpillGb.toFixed(1)}G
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
                  <div className="mt-1 text-sm font-bold">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)]">
                    {isEn ? "RAM Offload" : "RAM 오프로드"} {perf.ramOffloadGb.toFixed(1)}G ·{" "}
                    {isEn ? "Engine" : "적용 엔진"} {isEngineBlocked ? t("blockedPlatform") : cfg.engine.name}
                  </div>
                </div>
              </div>
            )}

            {!(isLlm && curve.length >= 2) && (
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

          {isLlm && curve.length >= 2 && (
            <div className="grid gap-4 2xl:grid-cols-12">
              <div className="min-w-0 2xl:col-span-7">
                <ContextCurveChart
                  points={curve}
                  activePromptLen={cfg.promptLen}
                  onSelectPromptLen={(len) => onChangeOverrides({ ...overrides, wbPromptLen: len })}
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
                  const ok =
                    !isEngineBlocked &&
                    (sp.id === "none" ||
                      (cfg.arch?.specSupport.includes(sp.id) && cfg.engine.specMethods.includes(sp.id)));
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
                      title={
                        ok
                          ? sp.desc
                          : `${sp.desc} (${isEn ? "unsupported for current model/engine" : "현재 모델·엔진 미지원"})`
                      }
                    >
                      {sp.short}
                    </button>
                  );
                })}
              </div>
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
                          : `${ak.desc} (${isEn ? "unsupported for current model/engine/platform" : "현재 모델·엔진·플랫폼 미지원"})`
                      }
                    >
                      {ak.short}
                    </button>
                  );
                })}
              </div>
              {!isEngineBlocked && activeAttn && (activeAttn.caveat || activeAttn.desc) && (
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
                    lang={
                      isEn && KOREAN_CHAR_RE.test(activeAttn.caveat || activeAttn.desc) ? "ko" : undefined
                    }
                    className="m-0 break-keep"
                  >
                    {activeAttn.caveat || activeAttn.desc}
                  </p>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h4 className="mb-2 text-xs font-extrabold">
                🧊 {isEn ? "KV Cache Precision" : "KV 캐시 정밀도"}
              </h4>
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
            </div>
          </div>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
            <div className="text-xs font-extrabold text-[var(--muted)]">{t("wbCliTitle")}</div>
            {blockedBanner}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {cmds.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCmdIdx(idx)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      idx === cmdIdx
                        ? isBlockedCmd
                          ? "border-[var(--err)] bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
                          : "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)]"
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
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

            {!isBlockedCmd && activeCmd && activeCmd.engineId && activeCmd.engineId !== cfg.engineId && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-3 py-1.5 text-2xs text-[var(--b-warn-fg)]">
                <span className="font-semibold">
                  {isEn ? (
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
            )}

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
      {subTab === "blueprint" && (
        <div className="space-y-4">
          {(row.arch?.layers || row.arch?.experts || cfg.arch?.hybridRatio || (cfg.arch?.specialModules && cfg.arch.specialModules.length > 0)) && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-xs">
              {row.arch?.layers && (
                <span className="badge b-nat">
                  {isEn ? "Layers" : "레이어"} {row.arch.layers}
                </span>
              )}
              {row.arch?.experts && (
                <span className="badge badge-wrap b-custom min-w-0">
                  {isEn ? "Experts" : "전문가"} {row.arch.experts}
                </span>
              )}
              {cfg.arch?.hybridRatio && (
                <span className="badge badge-wrap b-ok min-w-0">
                  {isEn ? "Hybrid" : "하이브리드"} {cfg.arch.hybridRatio}
                </span>
              )}
              {cfg.arch?.specialModules && cfg.arch.specialModules.length > 0 && (
                <span className="badge badge-wrap b-data min-w-0">
                  {isEn ? "Special Modules" : "특수 모듈"} {cfg.arch.specialModules.join(" · ")}
                </span>
              )}
            </div>
          )}

          <BlueprintSvg
            row={row}
            arch={cfg.arch}
            activeIdx={stageIdx}
            onSelectStage={setStageIdx}
            onJumpSubTab={onChangeSubTab}
            onExploreFamily={onExploreArchFamily}
            peerCount={archPeerCount}
          />

          {cfg.arch && (
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs space-y-2">
              <h3 className="text-sm font-extrabold">📐 {cfg.arch.name}</h3>
              <p
                lang={isEn && KOREAN_CHAR_RE.test(cfg.arch.summary) ? "ko" : undefined}
                className="text-[var(--muted)]"
              >
                {cfg.arch.summary}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg bg-[var(--surface2)] p-2.5">
                  <strong>{isEn ? "KV / Memory:" : "KV/메모리:"}</strong>{" "}
                  <span lang={isEn && KOREAN_CHAR_RE.test(cfg.arch.kvNote) ? "ko" : undefined}>
                    {cfg.arch.kvNote}
                  </span>
                </div>
                <div className="rounded-lg bg-[var(--surface2)] p-2.5">
                  <strong>{isEn ? "Perf Key:" : "성능 핵심:"}</strong>{" "}
                  <span lang={isEn && KOREAN_CHAR_RE.test(cfg.arch.perfNote) ? "ko" : undefined}>
                    {cfg.arch.perfNote}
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
                {cfg.arch.docs.map((d, i) => (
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
      )}
      </div>
    </div>
  );
};
