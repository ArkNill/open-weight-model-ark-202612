/* Pure TypeScript LLM-Ready Markdown Exporters (Zero React/DOM, Zero Private State) */
import { AA_ATTRIBUTION, computeEffectiveCapability, formatCapabilityBadge } from "./capability";
import { resolveEngineSpec } from "./commands";
import { computeCompareDelta, type CompareItem } from "./compare";
import { APP_VERSION, tMod, tMode, tRole } from "./i18n";
import { getPublicSiteBaseUrl } from "./navLinks";
import { estimatePerformance } from "./perf";
import {
  engineSupportsDistributedCli,
  fmtCompactSize,
  fmtCtx,
  fmtGB,
  fmtNum,
  fmtSecMs,
  fmtSpillDecimal,
  fmtTB,
  fmtTiB,
  fmtVramShortfallInfo,
  getHwBudget,
  getRepoId,
  hasDecodeKvCache,
  isConstantStateRow,
  isLlmRole,
  resolveEngineAttn,
  resolveEngineKv,
  type StorageBudget,
} from "./presets";
import type {
  CatalogRow,
  CliCommand,
  CompareOutputTokens,
  ComparePromptLen,
  EvalResult,
  HwSpec,
  Locale,
  PerfResult,
  TaxonomyV3,
  WorkbenchConfig,
} from "./types";

const SITE_BASE_URL = getPublicSiteBaseUrl();
const LLM_EXPORT_FOOTER = `Source: ${SITE_BASE_URL} · License: MITNC-1.0 (${SITE_BASE_URL}LICENSE.txt)`;

function escMd(val: string | number | null | undefined): string {
  return String(val ?? "-")
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ")
    .replace(/\|/g, "\\|")
    .replace(/\s+/g, " ")
    .trim();
}

function fmtMemPair(vramNeed: number, ramNeed: number): string {
  if (ramNeed > 0.1) return `${vramNeed.toFixed(1)}G / ${ramNeed.toFixed(1)}G`;
  return `${vramNeed.toFixed(1)}G / 0G`;
}

function fmtPerfOneLine(perf: PerfResult | null, locale: Locale): string {
  if (!perf) return "-";
  const isEn = locale === "en";
  switch (perf.kind) {
    case "llm":
      if (perf.memoryUnsupported) {
        return isEn ? "N/A (Exceeds engine memory limit)" : "산출 불가 (엔진 메모리 한도 초과)";
      }
      return `${fmtNum(perf.decodeTps, 1)} tok/s (${fmtNum(perf.decodeRange[0], 1)}–${fmtNum(perf.decodeRange[1], 1)}) · TTFT ${fmtSecMs(perf.ttftSec, locale)} · Prefill ${fmtNum(perf.prefillTps, 0)} tok/s`;
    case "media":
      if (perf.memoryUnsupported) {
        return perf.memoryUnsupportedReason === "below_min_swap_vram"
          ? isEn
            ? "N/A (Below BlockSwap min GPU VRAM)"
            : "산출 불가 (BlockSwap 최소 GPU VRAM 미달)"
          : isEn
            ? "N/A (Exceeds physical memory — NVMe unsupported)"
            : "산출 불가 (물리 메모리 초과 · NVMe 미지원)";
      }
      const scopeTag = perf.virtualMultiNode ? (isEn ? " · Virtual Pooled" : " · 가상 합산") : "";
      return `${fmtSecMs(perf.totalSec, locale)} (${perf.steps} steps, ${perf.isVid ? (isEn ? "video" : "영상") : isEn ? "image" : "이미지"}${scopeTag})`;
    case "rag":
      if (perf.memoryUnsupported) {
        return isEn ? "N/A (Exceeds physical memory)" : "산출 불가 (물리 메모리 초과)";
      }
      return `${fmtNum(perf.docsPerSec, 0)} ${isEn ? "chunks/s" : "청크/초"} (${perf.latencyMs.toFixed(1)} ms)`;
    case "audio":
      if (perf.memoryUnsupported) {
        return isEn ? "N/A (Exceeds physical memory)" : "산출 불가 (물리 메모리 초과)";
      }
      return `RTF ${perf.rtf.toFixed(2)} (${perf.rtfRange[0].toFixed(2)}–${perf.rtfRange[1].toFixed(2)})`;
    case "unsupported":
      return `${isEn ? "N/A" : "추정 미지원"} (${perf.roleLabel})`;
  }
}

export function buildRecLlmMd(opts: {
  hw: HwSpec;
  fitFilter: string;
  sortBy: string;
  rows: CatalogRow[];
  evalMap: Map<string, EvalResult>;
  locale?: Locale;
  maxItems?: number;
}): string {
  const locale: Locale = opts.locale ?? "ko";
  const isEn = locale === "en";
  const limit = Math.max(1, Math.min(200, Math.round(opts.maxItems ?? 25)));
  const budget = getHwBudget(opts.hw, locale);

  let full = 0;
  let hybrid = 0;
  let over = 0;
  for (const r of opts.rows) {
    const ev = opts.evalMap.get(r.id);
    if (!ev) continue;
    if (ev.status === "full") full++;
    else if (ev.status === "hybrid") hybrid++;
    else if (ev.status === "over") over++;
  }

  const sliced = opts.rows.slice(0, limit);
  const lines: string[] = [];

  if (isEn) {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — PC Hardware Match Summary`);
    lines.push("");
    lines.push(`- **Hardware**: ${escMd(budget.effectiveGpuLabel)} · Target Ctx \`${fmtCtx(opts.hw.ctx)}\` · Mode: ${escMd(tMode(opts.hw.mode, "en"))}`);
    lines.push(`- **Filter / Sort**: fit=\`${escMd(opts.fitFilter)}\` · sort=\`${escMd(opts.sortBy)}\` · Total matched: **${opts.rows.length}** (Full ${full} / Hybrid ${hybrid} / Over ${over})`);
    if (opts.rows.length > sliced.length) {
      lines.push(`- **Display Cap**: Showing top **${sliced.length}** of ${opts.rows.length} rows`);
    }
    lines.push("");
    lines.push("| # | Model | Perf | Role | Fit | Quant | VRAM / RAM | Engine | Orig (GB) | License |");
    lines.push("|---:|---|---|---|---|---|---|---|---:|---|");
  } else {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — PC 스펙 매칭 요약`);
    lines.push("");
    lines.push(`- **장비 스펙**: ${escMd(budget.effectiveGpuLabel)} · 목표 문맥 \`${fmtCtx(opts.hw.ctx)}\` · 모드: ${escMd(tMode(opts.hw.mode, "ko"))}`);
    lines.push(`- **필터 / 정렬**: fit=\`${escMd(opts.fitFilter)}\` · sort=\`${escMd(opts.sortBy)}\` · 일치 항목 **${opts.rows.length}건** (풀상주 ${full} / 하이브리드 ${hybrid} / 초과 ${over})`);
    if (opts.rows.length > sliced.length) {
      lines.push(`- **표시 범위**: 전체 ${opts.rows.length}건 중 상위 **${sliced.length}건** 요약`);
    }
    lines.push("");
    lines.push("| # | 모델 | 성능 | 역할 | 적합도 | 양자화 | VRAM / RAM | 권장 엔진 | 원본(GB) | 라이선스 |");
    lines.push("|---:|---|---|---|---|---|---|---|---:|---|");
  }

  sliced.forEach((r, idx) => {
    const ev = opts.evalMap.get(r.id);
    const cap = ev ? computeEffectiveCapability(r, ev) : null;
    const badgeMode = opts.sortBy === "perf_base" ? "base" : "eff";
    const perfStr = cap ? formatCapabilityBadge(cap, badgeMode) : "-";
    const roleLabel = tRole(r.inf?.role, locale) || r.sub;
    const fit = ev ? ev.badge : "-";
    const quant = ev ? ev.quant : "-";
    const mem = !ev ? "-" : ev.platformBlocked ? "-" : fmtMemPair(ev.vramNeed, ev.ramNeed);
    const eng = !ev ? "-" : ev.platformBlocked ? (isEn ? "Unsupported" : "미지원") : ev.eng.primary;
    lines.push(
      `| ${idx + 1} | ${escMd(r.model)} | ${escMd(perfStr)} | ${escMd(roleLabel)} | ${escMd(fit)} | ${escMd(quant)} | ${mem} | ${escMd(eng)} | ${fmtGB(r.orig_gb)} | ${escMd(r.lic)} |`,
    );
  });

  lines.push("");
  if (isEn) {
    lines.push(
      `> Perf Index (${AA_ATTRIBUTION.shortLabel}, ${AA_ATTRIBUTION.snapshotDate}): ${AA_ATTRIBUTION.sourceCreditEn} (${AA_ATTRIBUTION.leaderboardUrl}). \`*\` denotes models unranked on ${AA_ATTRIBUTION.shortLabel} (estimated).`,
    );
  } else {
    lines.push(
      `> 성능 지수 (${AA_ATTRIBUTION.shortLabel}, ${AA_ATTRIBUTION.snapshotDate}): ${AA_ATTRIBUTION.sourceCreditKo} (${AA_ATTRIBUTION.leaderboardUrl}). \`*\` 표시는 ${AA_ATTRIBUTION.shortLabel} 미등재 추정치입니다.`,
    );
  }
  lines.push("");
  lines.push(LLM_EXPORT_FOOTER);
  return `${lines.join("\n")}\n`;
}

export function buildWorkbenchLlmMd(opts: {
  row: CatalogRow;
  hw: HwSpec;
  cfg: WorkbenchConfig;
  perf: PerfResult | null;
  cmd: CliCommand | null;
  taxonomy: TaxonomyV3;
  locale?: Locale;
}): string {
  const locale: Locale = opts.locale ?? "ko";
  const isEn = locale === "en";
  const { row, hw, cmd, taxonomy } = opts;
  // When exporting an alternative engine command, align engine, requested KV/spec/attn, and Roofline performance to that engine
  let cfg = opts.cfg;
  let perf = opts.perf;
  if (
    cmd?.engineId &&
    cmd.engineId !== cfg.engineId &&
    !cfg.engineBlocked &&
    taxonomy.engines[cmd.engineId]
  ) {
    const altEng = taxonomy.engines[cmd.engineId];
    const altKv = hasDecodeKvCache(row, cfg.arch) ? resolveEngineKv(cfg.requestedKv ?? cfg.kv, altEng) : "-";
    const altSpec = resolveEngineSpec(cfg.requestedSpec ?? cfg.specId, cmd.engineId, cfg.arch, altEng);
    const altAttnRes = resolveEngineAttn(
      cfg.requestedAttn ?? (cfg.attnAutoAdjusted ? cfg.scenario.attnDefault || "auto" : cfg.attnId || "auto"),
      cfg.simHw.plat,
      altEng,
      cfg.arch,
      taxonomy,
      altKv,
      row,
    );
    cfg = {
      ...cfg,
      engineId: cmd.engineId,
      engine: altEng,
      kv: altKv,
      specId: altSpec,
      compatAttnKernels: altAttnRes.compatAttnKernels,
      attnId: altAttnRes.attnId,
      attnAutoAdjusted: altAttnRes.attnAutoAdjusted,
    };
    perf = estimatePerformance(row, cfg, taxonomy, locale);
  }
  const budget = getHwBudget(hw, locale);
  const simBudgetForAttn = getHwBudget(cfg.simHw, locale);
  const repo = getRepoId(row);
  const specShort = taxonomy.specDecoders[cfg.specId]?.short || cfg.specId;
  const attnShortBase = taxonomy.attentionKernels[cfg.attnId]?.short || cfg.attnId;
  const isComfySageAttn =
    !cfg.engineBlocked && cfg.engineId === "comfyui" && !simBudgetForAttn.isCpuOnly && cfg.attnId === "sage_attn";
  const attnShort = isComfySageAttn
    ? isEn
      ? `${attnShortBase} (extra pkg: sageattention; Auto = ComfyUI default auto 1.00×)`
      : `${attnShortBase} (별도 패키지: sageattention · Auto = ComfyUI 기본 자동 1.00×)`
    : attnShortBase;
  const engLabel = cfg.engineBlocked
    ? isEn
      ? `Blocked (${cfg.engineBlockedReason || "Platform Unsupported"})`
      : `실행 불가 (${cfg.engineBlockedReason || "플랫폼 미지원"})`
    : cfg.engine.name;

  const isFixedFmt = cfg.quant.fmt === "gguf_fixed" || cfg.quant.fmt === "safetensors_fixed" || cfg.quant.fmt === "nvfp4_only";
  const bpwTxtEn = isFixedFmt ? `${cfg.quant.bpw} bpw (storage-eq)` : `${cfg.quant.bpw} bpw`;
  const bpwTxtKo = isFixedFmt ? `${cfg.quant.bpw} bpw (저장환산)` : `${cfg.quant.bpw} bpw`;
  const lines: string[] = [];
  if (isEn) {
    lines.push(`# ${escMd(row.model)} — Open-Weight Model Ark ${APP_VERSION} Workbench`);
    lines.push("");
    lines.push("## Model & Configuration");
    lines.push("");
    lines.push("| Field | Value |");
    lines.push("|---|---|");
    lines.push(`| Repository | \`${escMd(repo)}\` (${escMd(row.link_url)}) |`);
    lines.push(`| Role / Modality | ${escMd(tRole(row.inf.role, "en"))} · ${escMd(tMod(row.mod, "en"))} |`);
    lines.push(`| Catalog Listed Size / Precision | ${fmtGB(row.orig_gb)} GB · ${escMd(row.prec)} |`);
    lines.push(`| License | ${escMd(row.lic)} |`);
    lines.push(`| Selected PC | ${escMd(budget.effectiveGpuLabel)} |`);
    lines.push(`| Active Scenario / Sim Spec | ${escMd(cfg.scenario.title)} · ${escMd(cfg.simLabel)} |`);
    lines.push(`| Quantization | ${escMd(cfg.quant.label)} (${bpwTxtEn} · ~${cfg.quant.wGb.toFixed(1)} GB · ${escMd(cfg.quantQuality.short)}) |`);
    lines.push(`| Engine | ${escMd(engLabel)} |`);
    lines.push(
      `| Context / ${isConstantStateRow(row, cfg.arch) ? "State" : isLlmRole(row.inf.role) ? "KV" : "Mem"} / Prompt | Ctx ${fmtCtx(cfg.ctx)} · ${cfg.engineBlocked ? "KV - (Not Applied)" : isConstantStateRow(row, cfg.arch) ? "Fixed O(1) State (KV 0)" : isLlmRole(row.inf.role) ? `KV ${escMd(cfg.kv)}` : "No decode KV"} · Prompt ${fmtCtx(cfg.promptLen)} |`,
    );
    lines.push(
      `| Speculative / Attention | ${cfg.engineBlocked ? "N/A (Platform Unsupported)" : `${escMd(specShort)} · ${escMd(attnShort)}`} |`,
    );
    if (cfg.arch) {
      lines.push(`| Architecture Family | ${escMd(cfg.arch.name)} (${escMd(cfg.arch.attentionBadge)} · ${escMd(cfg.arch.attnComplexity)}) |`);
    }
  } else {
    lines.push(`# ${escMd(row.model)} — Open-Weight Model Ark ${APP_VERSION} 워크벤치`);
    lines.push("");
    lines.push("## 모델 및 실행 구성");
    lines.push("");
    lines.push("| 항목 | 값 |");
    lines.push("|---|---|");
    lines.push(`| 리포지토리 | \`${escMd(repo)}\` (${escMd(row.link_url)}) |`);
    lines.push(`| 역할 / 모달리티 | ${escMd(tRole(row.inf.role, "ko"))} · ${escMd(tMod(row.mod, "ko"))} |`);
    lines.push(`| 카탈로그 기재 용량 / 정밀도 | ${fmtGB(row.orig_gb)} GB · ${escMd(row.prec)} |`);
    lines.push(`| 라이선스 | ${escMd(row.lic)} |`);
    lines.push(`| 선택 장비 | ${escMd(budget.effectiveGpuLabel)} |`);
    lines.push(`| 활성 시나리오 / 시뮬레이션 스펙 | ${escMd(cfg.scenario.title)} · ${escMd(cfg.simLabel)} |`);
    lines.push(`| 양자화 | ${escMd(cfg.quant.label)} (${bpwTxtKo} · ~${cfg.quant.wGb.toFixed(1)} GB · ${escMd(cfg.quantQuality.short)}) |`);
    lines.push(`| 추론 엔진 | ${escMd(engLabel)} |`);
    lines.push(
      `| 문맥 / ${isConstantStateRow(row, cfg.arch) ? "상태" : isLlmRole(row.inf.role) ? "KV" : "작업"} / 입력 | 문맥 ${fmtCtx(cfg.ctx)} · ${cfg.engineBlocked ? "KV - (미적용)" : isConstantStateRow(row, cfg.arch) ? "고정 O(1) 상태 (KV 0)" : isLlmRole(row.inf.role) ? `KV ${escMd(cfg.kv)}` : "디코드 KV 없음"} · 입력 ${fmtCtx(cfg.promptLen)} |`,
    );
    lines.push(
      `| 투기적 디코딩 / 어텐션 | ${cfg.engineBlocked ? "미적용 (플랫폼 미지원)" : `${escMd(specShort)} · ${escMd(attnShort)}`} |`,
    );
    if (cfg.arch) {
      lines.push(`| 아키텍처 계열 | ${escMd(cfg.arch.name)} (${escMd(cfg.arch.attentionBadge)} · ${escMd(cfg.arch.attnComplexity)}) |`);
    }
  }

  if (perf) {
    lines.push("");
    lines.push(isEn ? "## Analytical Roofline Estimate" : "## Roofline 물리 추정 성능");
    lines.push("");
    lines.push(`- **${isEn ? "Headline" : "추정 속도"}**: ${escMd(fmtPerfOneLine(perf, locale))}`);
    const auxLabel =
      perf.kind === "media"
        ? isEn
          ? `Act/VAE ${perf.vramKvGb.toFixed(1)}G`
          : `활성/VAE ${perf.vramKvGb.toFixed(1)}G`
        : perf.kind !== "llm"
          ? isEn
            ? `WorkBuf ${perf.vramKvGb.toFixed(1)}G`
            : `작업버퍼 ${perf.vramKvGb.toFixed(1)}G`
          : isConstantStateRow(row, cfg?.arch)
            ? isEn
              ? "State O(1) (KV 0G)"
              : "고정 O(1) 상태 (KV 0G)"
            : `KV ${perf.vramKvGb.toFixed(1)}G`;
    const memOverNonOffload =
      perf.kind === "llm" &&
      !cfg.engine.supportsOffload &&
      (perf.ramOffloadGb > 1e-4 || perf.ssdSpillGb > 1e-4);
    const memOverTensorFold =
      perf.kind === "llm" && perf.memoryUnsupportedReason === "tensorfold_unverified";
    // Non-LLM (media / audio / RAG / 3D) never support NVMe streaming; report overflow as Over Memory (never NVMe)
    const effSupportsNvme = perf.kind === "llm" ? cfg.engine.supportsNvme : false;
    const memOverNoNvme =
      !memOverNonOffload &&
      !effSupportsNvme &&
      perf.ssdSpillGb > 1e-4;
    const ramUsedTotal = perf.ramOffloadGb + (perf.kind === "llm" ? perf.ramFixedGb || 0 : 0);
    const ramSpillTxt = ramUsedTotal > 1e-4 ? fmtSpillDecimal(ramUsedTotal, " GB") : "0.0 GB";
    const vramFixedGb = perf.kind === "llm" ? perf.vramFixedGb || 0 : 0;
    const vramSumGb = perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb + vramFixedGb;
    const overVramGb = perf.ramOffloadGb + perf.ssdSpillGb;
    const splitTail = memOverTensorFold
      ? isEn
        ? `Over VRAM ${fmtSpillDecimal(overVramGb, " GB")} (No verified offload path for this config)`
        : `VRAM 한도 초과 ${fmtSpillDecimal(overVramGb, " GB")} (현재 구성 검증 오프로드 경로 없음)`
      : memOverNonOffload
        ? isEn
          ? `Over VRAM ${fmtSpillDecimal(overVramGb, " GB")} (Offload/NVMe unsupported)`
          : `VRAM 한도 초과 ${fmtSpillDecimal(overVramGb, " GB")} (오프로드·NVMe 미지원)`
        : memOverNoNvme
          ? isEn
            ? `RAM ${ramSpillTxt} · Over Memory ${fmtSpillDecimal(perf.ssdSpillGb, " GB")} (NVMe unsupported)`
            : `RAM ${ramSpillTxt} · 메모리 초과 ${fmtSpillDecimal(perf.ssdSpillGb, " GB")} (NVMe 미지원)`
          : perf.kind === "llm"
            ? `RAM ${ramSpillTxt} · NVMe ${fmtSpillDecimal(perf.ssdSpillGb, " GB")}`
            : `RAM ${ramSpillTxt}`;
    const fixedTail =
      vramFixedGb > 0.01
        ? isEn
          ? ` + Act/Proj ${vramFixedGb.toFixed(1)}G`
          : ` + 활성/프로젝터 ${vramFixedGb.toFixed(1)}G`
        : "";
    const isMediaTePeak = perf.kind === "media" && perf.peakStage === "te";
    if (cfg.engineBlocked) {
      // Omit synthetic placement numbers when engine/platform is blocked
      lines.push(
        `- **${isEn ? "Memory Split" : "메모리 배치"}**: ${
          isEn
            ? "N/A (Platform Unsupported — no compatible engine on selected platform)"
            : "산출 불가 (플랫폼 미지원 — 선택한 플랫폼에 호환 엔진 없음)"
        }`,
      );
    } else if (isMediaTePeak) {
      // When TE dominates UMA sequential peak, do not split DiT Act/VAE onto the TE stage
      lines.push(
        `- **${isEn ? "Memory Split" : "메모리 배치"}**: VRAM ${vramSumGb.toFixed(1)} GB (${isEn ? "TE Peak" : "TE 피크"} ${perf.vramWeightGb.toFixed(1)}G) · ${splitTail}`,
      );
    } else {
      lines.push(
        `- **${isEn ? "Memory Split" : "메모리 배치"}**: VRAM ${vramSumGb.toFixed(1)} GB (W ${perf.vramWeightGb.toFixed(1)}G + ${auxLabel}${fixedTail}${perf.vramSpecGb > 0 ? ` + Spec ${perf.vramSpecGb.toFixed(1)}G` : ""}) · ${splitTail}`,
      );
    }
    if (perf.kind === "llm" && (cfg.simHw.gpus || 1) > 1) {
      const simB = getHwBudget(cfg.simHw, locale);
      if (perf.localSingleNode) {
        lines.push(
          isEn
            ? `- **Execution Scope**: Local 1/${cfg.simHw.gpus} node (fits single-node usable VRAM; 1-node bandwidth/speed)`
            : `- **실행 범위**: 로컬 1/${cfg.simHw.gpus}노드 단독 실행 (단일 노드 가용량 내 · 1노드 대역폭/속도 기준)`,
        );
      } else if (!simB.isCpuOnly && !engineSupportsDistributedCli(cfg.engineId, simB.isUnified)) {
        // Distinguish multi-node UMA clusters from single-host multi-GPU rigs
        lines.push(
          simB.isUnified
            ? isEn
              ? `- **Execution Scope**: Virtual pooled ${cfg.simHw.gpus}-node estimate (${escMd(cfg.engine.name)} lacks a verified distributed CLI here)`
              : `- **실행 범위**: ${cfg.simHw.gpus}노드 가상 합산 추정치 (${escMd(cfg.engine.name)}은 검증된 분산 CLI 미제공)`
            : isEn
              ? `- **Execution Scope**: Virtual pooled ${cfg.simHw.gpus}× GPU estimate (${escMd(cfg.engine.name)} lacks a verified multi-GPU split CLI here)`
              : `- **실행 범위**: ${cfg.simHw.gpus}× GPU 가상 합산 추정치 (${escMd(cfg.engine.name)}은 검증된 다중 GPU 분할 CLI 미제공)`,
        );
      }
    } else if (perf.kind === "media" && (cfg.simHw.gpus || 1) > 1) {
      // Prioritize pooled blocked reason when memoryUnsupported, pair exact host-RAM vs GPU+RAM limits, guard fallback & fix double tilde
      const simB = getHwBudget(cfg.simHw, locale);
      if (!simB.isCpuOnly && !engineSupportsDistributedCli(cfg.engineId, simB.isUnified)) {
        const capTxt = perf.singleNodeCapGb !== undefined ? `~${perf.singleNodeCapGb.toFixed(1)}G` : "-";
        const scopeKind = perf.mediaMultiScopeKind;
        if (perf.memoryUnsupported) {
          const devEn = simB.isUnified ? "1 node" : "1 GPU";
          const devKo = simB.isUnified ? "1노드" : "단일 GPU";
          const extEn = simB.isUnified ? "external distributed backend" : "external multi-GPU extension";
          const extKo = simB.isUnified ? "별도 분산 백엔드" : "별도 다중 GPU 확장";
          const lowerVirtualTailEn =
            perf.pooledLowerQuantVirtualOnly && perf.singleDeviceFallback
              ? `; lower GGUF fits only under virtual ${cfg.simHw.gpus}${simB.isUnified ? "-node" : "× GPU"} pooling (${extEn} req.); ${devEn} min: ${perf.singleDeviceFallback.summaryEn}`
              : "";
          const lowerVirtualTailKo =
            perf.pooledLowerQuantVirtualOnly && perf.singleDeviceFallback
              ? ` · 하위 GGUF는 가상 ${cfg.simHw.gpus}${simB.isUnified ? "노드" : "× GPU"} 합산(${extKo} 전제) 전용 · ${devKo} 최소: ${perf.singleDeviceFallback.summaryKo}`
              : "";
          if (perf.memoryUnsupportedReason === "physical_over") {
            const pDemTxt = perf.pooledDemandGb !== undefined ? `${perf.pooledDemandGb.toFixed(1)}G` : "-";
            const pLimTxt = perf.pooledLimitGb !== undefined ? `~${perf.pooledLimitGb.toFixed(1)}G` : "-";
            const pOverTxt = fmtSpillDecimal(perf.pooledOverGb || perf.ssdSpillGb || 0);
            if (perf.pooledLimitKind === "host_ram") {
              if (perf.pooledMinHostRamVirtualOnly && perf.singleDeviceFallback) {
                const singleSameRamOk = Boolean(
                  perf.pooledMinHostRamGb &&
                  perf.singleDeviceFallback.minKind === "host_ram_only" &&
                  perf.singleDeviceFallback.minHostRamGb !== undefined &&
                  perf.singleDeviceFallback.minHostRamGb <= perf.pooledMinHostRamGb,
                );
                lines.push(
                  singleSameRamOk
                    ? isEn
                      ? `- **Execution Scope**: Blocked — Virtual pooled ${cfg.simHw.gpus}× GPU estimate (${extEn} needed for pooled speed; TE host RAM ${pDemTxt} exceeds host usable RAM ${pLimTxt} by +${pOverTxt}; host RAM ${perf.pooledMinHostRamGb}G+ also runs locally on 1 GPU with BlockSwap)`
                      : `- **실행 범위**: 실행 불가 — ${cfg.simHw.gpus}× GPU 가상 합산 추정치 (합산 속도에는 ${extKo} 필요 · TE 호스트 RAM ${pDemTxt}이 호스트 가용 RAM ${pLimTxt}을 +${pOverTxt} 초과 · RAM ${perf.pooledMinHostRamGb}G+ 증설 시 단일 GPU에서도 BlockSwap으로 로컬 실행 가능)`
                    : isEn
                      ? `- **Execution Scope**: Blocked — Virtual pooled ${cfg.simHw.gpus}× GPU estimate (${extEn} required; TE host RAM ${pDemTxt} exceeds host usable RAM ${pLimTxt} by +${pOverTxt}; pooled RAM ${perf.pooledMinHostRamGb}G+ requires ${extEn}; 1-GPU min: ${perf.singleDeviceFallback.summaryEn})`
                      : `- **실행 범위**: 실행 불가 — ${cfg.simHw.gpus}× GPU 가상 합산 추정치 (${extKo} 전제 · TE 호스트 RAM ${pDemTxt}이 호스트 가용 RAM ${pLimTxt}을 +${pOverTxt} 초과 · 합산 RAM ${perf.pooledMinHostRamGb}G+는 ${extKo} 전제 · 단일 GPU 최소: ${perf.singleDeviceFallback.summaryKo})`,
                );
              } else {
                lines.push(
                  isEn
                    ? `- **Execution Scope**: Blocked — Local 1/${cfg.simHw.gpus} GPU (DiT fits on 1 GPU; TE host RAM ${pDemTxt} exceeds host usable RAM ${pLimTxt} by +${pOverTxt}${perf.pooledMinHostRamGb ? ` — host RAM ${perf.pooledMinHostRamGb}G+ suffices for 1-GPU local run` : ""})`
                    : `- **실행 범위**: 실행 불가 — 로컬 1/${cfg.simHw.gpus} GPU (본체는 단일 GPU 적재 가능 · TE 호스트 RAM ${pDemTxt}이 호스트 가용 RAM ${pLimTxt}을 +${pOverTxt} 초과${perf.pooledMinHostRamGb ? ` · 호스트 RAM ${perf.pooledMinHostRamGb}G+ 증설 시 단일 GPU 로컬 실행 가능` : ""})`,
                );
              }
            } else {
              lines.push(
                simB.isUnified
                  ? isEn
                    ? `- **Execution Scope**: Blocked — Virtual pooled ${cfg.simHw.gpus}-node estimate (peak load ${pDemTxt} exceeds pooled ${cfg.simHw.gpus}-node usable memory ${pLimTxt} by +${pOverTxt}${lowerVirtualTailEn})`
                    : `- **실행 범위**: 실행 불가 — ${cfg.simHw.gpus}노드 가상 합산 추정치 (피크 요구량 ${pDemTxt}이 ${cfg.simHw.gpus}노드 합산 가용 메모리 ${pLimTxt}을 +${pOverTxt} 초과${lowerVirtualTailKo})`
                  : isEn
                    ? `- **Execution Scope**: Blocked — Virtual pooled ${cfg.simHw.gpus}× GPU estimate (total demand ${pDemTxt} exceeds pooled ${cfg.simHw.gpus}× GPU + host RAM usable pool ${pLimTxt} by +${pOverTxt}${lowerVirtualTailEn})`
                    : `- **실행 범위**: 실행 불가 — ${cfg.simHw.gpus}× GPU 가상 합산 추정치 (총 요구량 ${pDemTxt}이 ${cfg.simHw.gpus}× GPU+RAM 합산 가용 한도 ${pLimTxt}을 +${pOverTxt} 초과${lowerVirtualTailKo})`,
              );
            }
          } else {
            const pSwap = fmtVramShortfallInfo(
              perf.pooledLimitGb || 0,
              perf.pooledMinSwapVramGb || 8,
              perf.pooledOverGb || 0,
            );
            const pCmpEn = pSwap.distinct
              ? `pooled GPU VRAM ${pSwap.actualTxt} is ${pSwap.deficitTxt} below ${pSwap.minTxt} BlockSwap minimum`
              : `pooled GPU VRAM is ${pSwap.deficitTxt} below ${pSwap.minTxt} BlockSwap minimum`;
            const pCmpKo = pSwap.distinct
              ? `합산 가용 GPU VRAM ${pSwap.actualTxt}이 BlockSwap 최소 요구치 ${pSwap.minTxt}보다 ${pSwap.deficitTxt} 부족`
              : `합산 가용 GPU VRAM이 BlockSwap 최소 요구치 ${pSwap.minTxt}보다 ${pSwap.deficitTxt} 부족`;
            lines.push(
              isEn
                ? `- **Execution Scope**: Blocked — Virtual pooled ${cfg.simHw.gpus}${simB.isUnified ? "-node" : "× GPU"} estimate (${pCmpEn}${lowerVirtualTailEn})`
                : `- **실행 범위**: 실행 불가 — ${cfg.simHw.gpus}${simB.isUnified ? "노드" : "× GPU"} 가상 합산 추정치 (${pCmpKo}${lowerVirtualTailKo})`,
            );
          }
        } else if (perf.virtualMultiNode) {
          const fb = perf.singleDeviceFallback;
          const devEn = simB.isUnified ? "1 node" : "1 GPU";
          const devKo = simB.isUnified ? "1노드" : "단일 GPU";
          const extEn = simB.isUnified ? "external distributed backend" : "external multi-GPU extension";
          const extKo = simB.isUnified ? "별도 분산 백엔드" : "별도 다중 GPU 확장";
          const tailEn = fb && !fb.hasLowerCatalogQuant
            ? `no provided quant fits ${devEn} (${devEn} min: ${fb.summaryEn}); larger hardware or ${extEn} required`
            : `lower quant or ${extEn} required`;
          const tailKo = fb && !fb.hasLowerCatalogQuant
            ? `제공 후보 중 ${devKo} 실행 가능 양자화 없음(${devKo} 최소: ${fb.summaryKo}) — 상위 장비 또는 ${extKo} 필요`
            : `하위 양자화 또는 ${extKo} 필요`;
          if (scopeKind === "single_physical_over") {
            const overTxt = fmtSpillDecimal(perf.singleNodeOverGb || 0);
            const demTxt = perf.singleNodeDemandGb !== undefined ? `${perf.singleNodeDemandGb.toFixed(1)}G` : "-";
            const resEn = simB.isUnified
              ? `peak ${demTxt} exceeds 1-node usable memory ${capTxt}`
              : perf.singleNodeLimitKind === "host_ram"
                ? `TE host RAM load ${demTxt} exceeds host usable RAM ${capTxt}`
                : `total demand ${demTxt} exceeds 1-GPU + host RAM usable pool ${capTxt}`;
            const resKo = simB.isUnified
              ? `피크 ${demTxt}가 1노드 가용 메모리 ${capTxt}`
              : perf.singleNodeLimitKind === "host_ram"
                ? `TE 호스트 RAM 요구량 ${demTxt}이 호스트 가용 RAM ${capTxt}`
                : `총 요구량 ${demTxt}가 단일 GPU+RAM 가용 한도 ${capTxt}`;
            lines.push(
              simB.isUnified
                ? isEn
                  ? `- **Execution Scope**: Virtual pooled ${cfg.simHw.gpus}-node estimate (${escMd(cfg.engine.name)} lacks a verified distributed CLI; ${resEn} by +${overTxt} — ${tailEn})`
                  : `- **실행 범위**: ${cfg.simHw.gpus}노드 가상 합산 추정치 (${escMd(cfg.engine.name)}은 검증된 분산 CLI 미제공 · ${resKo} 대비 +${overTxt} 초과 — ${tailKo})`
                : isEn
                  ? `- **Execution Scope**: Virtual pooled ${cfg.simHw.gpus}× GPU estimate (${escMd(cfg.engine.name)} lacks a verified multi-GPU split CLI; ${resEn} by +${overTxt} — ${tailEn})`
                  : `- **실행 범위**: ${cfg.simHw.gpus}× GPU 가상 합산 추정치 (${escMd(cfg.engine.name)}은 검증된 다중 GPU 분할 CLI 미제공 · ${resKo} 대비 +${overTxt} 초과 — ${tailKo})`,
            );
          } else if (scopeKind === "single_below_swap_vram") {
            const sSwap = fmtVramShortfallInfo(
              perf.singleNodeCapGb || 0,
              perf.singleNodeMinSwapVramGb || 8,
              perf.singleNodeOverGb || 0,
            );
            const sCmpEn = sSwap.distinct
              ? `${simB.isUnified ? "1-node GPU allocation" : "1-GPU usable VRAM"} ${sSwap.actualTxt} is ${sSwap.deficitTxt} below ${sSwap.minTxt} BlockSwap minimum`
              : `${simB.isUnified ? "1-node GPU allocation" : "1-GPU usable VRAM"} is ${sSwap.deficitTxt} below ${sSwap.minTxt} BlockSwap minimum`;
            const sCmpKo = sSwap.distinct
              ? `${simB.isUnified ? "1노드 GPU 할당량" : "단일 GPU 가용 VRAM"} ${sSwap.actualTxt}이 BlockSwap 최소 요구치 ${sSwap.minTxt}보다 ${sSwap.deficitTxt} 부족`
              : `${simB.isUnified ? "1노드 GPU 할당량" : "단일 GPU 가용 VRAM"}이 BlockSwap 최소 요구치 ${sSwap.minTxt}보다 ${sSwap.deficitTxt} 부족`;
            lines.push(
              simB.isUnified
                ? isEn
                  ? `- **Execution Scope**: Virtual pooled ${cfg.simHw.gpus}-node estimate (${escMd(cfg.engine.name)} lacks a verified distributed CLI; ${sCmpEn} — ${tailEn})`
                  : `- **실행 범위**: ${cfg.simHw.gpus}노드 가상 합산 추정치 (${escMd(cfg.engine.name)}은 검증된 분산 CLI 미제공 · ${sCmpKo} — ${tailKo})`
                : isEn
                  ? `- **Execution Scope**: Virtual pooled ${cfg.simHw.gpus}× GPU estimate (${escMd(cfg.engine.name)} lacks a verified multi-GPU split CLI; ${sCmpEn} — ${tailEn})`
                  : `- **실행 범위**: ${cfg.simHw.gpus}× GPU 가상 합산 추정치 (${escMd(cfg.engine.name)}은 검증된 다중 GPU 분할 CLI 미제공 · ${sCmpKo} — ${tailKo})`,
            );
          } else {
            const extraTxt = fmtSpillDecimal(perf.singleNodeExtraSwapGb || 0);
            const singleSwapTxt = perf.singleNodeSwapGb !== undefined ? `${perf.singleNodeSwapGb.toFixed(1)}G` : "-";
            lines.push(
              simB.isUnified
                ? isEn
                  ? `- **Execution Scope**: Virtual pooled ${cfg.simHw.gpus}-node estimate (${escMd(cfg.engine.name)} lacks a verified distributed CLI; 1-node GPU allocation ${capTxt} adds +${extraTxt}/step RAM swap to ${singleSwapTxt}/step without an external distributed backend)`
                  : `- **실행 범위**: ${cfg.simHw.gpus}노드 가상 합산 추정치 (${escMd(cfg.engine.name)}은 검증된 분산 CLI 미제공 · 1노드 GPU 할당량 ${capTxt} 기준 스텝당 RAM 교체 +${extraTxt} 증가하여 ${singleSwapTxt}/스텝 — 별도 분산 백엔드 전제)`
                : isEn
                  ? `- **Execution Scope**: Virtual pooled ${cfg.simHw.gpus}× GPU estimate (${escMd(cfg.engine.name)} lacks a verified multi-GPU split CLI; 1-GPU usable VRAM ${capTxt} adds +${extraTxt}/step RAM swap to ${singleSwapTxt}/step without an external multi-GPU extension)`
                  : `- **실행 범위**: ${cfg.simHw.gpus}× GPU 가상 합산 추정치 (${escMd(cfg.engine.name)}은 검증된 다중 GPU 분할 CLI 미제공 · 단일 GPU 가용 VRAM ${capTxt} 기준 스텝당 RAM 교체 +${extraTxt} 증가하여 ${singleSwapTxt}/스텝 — 별도 다중 GPU 확장 전제)`,
            );
          }
        } else {
          lines.push(
            simB.isUnified
              ? isEn
                ? `- **Execution Scope**: Local 1/${cfg.simHw.gpus} node (runs on 1 node within ${capTxt} usable memory · 1-node placement & VRAM mode)`
                : `- **실행 범위**: 로컬 1/${cfg.simHw.gpus}노드 단독 실행 (단일 노드 가용량 ${capTxt} 내 1노드 배치·VRAM 모드 기준)`
              : isEn
                ? `- **Execution Scope**: Local 1/${cfg.simHw.gpus} GPU (runs on 1 GPU within ${capTxt} usable VRAM · 1-GPU placement & VRAM mode)`
                : `- **실행 범위**: 로컬 1/${cfg.simHw.gpus} GPU 단독 실행 (단일 GPU 가용 VRAM ${capTxt} 내 단일 GPU 배치·VRAM 모드 기준)`,
          );
        }
      }
    }
    lines.push(`- **${isEn ? "Bottleneck" : "병목 진단"}**: ${escMd(perf.bottleneck.label)} — ${escMd(perf.bottleneck.detail)}`);
  }

  if (cmd) {
    lines.push("");
    lines.push(isEn ? `## CLI Command (${escMd(cmd.name)})` : `## 실행 명령 (${escMd(cmd.name)})`);
    lines.push("");
    lines.push("```bash");
    lines.push(cmd.code.trimEnd());
    lines.push("```");
  }

  lines.push("");
  lines.push(LLM_EXPORT_FOOTER);
  return `${lines.join("\n")}\n`;
}

export function buildCompareLlmMd(opts: {
  items: CompareItem[];
  hw: HwSpec;
  promptLen: ComparePromptLen;
  outputTokens: CompareOutputTokens;
  locale?: Locale;
}): string {
  const locale: Locale = opts.locale ?? "ko";
  const isEn = locale === "en";
  const { items, hw, promptLen, outputTokens } = opts;
  const budget = getHwBudget(hw, locale);
  const base = items[0];

  const lines: string[] = [];
  if (isEn) {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — Side-by-Side Comparison (${items.length})`);
    lines.push("");
    lines.push(`- **Hardware**: ${escMd(budget.effectiveGpuLabel)}`);
    lines.push(`- **Comparison Workload**: Prompt \`${fmtCtx(promptLen)}\` · Output \`${outputTokens} tok\`${base ? ` · Base: **${escMd(base.row.model)}**` : ""}`);
    lines.push("");
    lines.push("| Model | Role | Fit | Quant | VRAM / RAM | Est. Performance | Completion / Metric | Delta vs Base | Engine | License |");
    lines.push("|---|---|---|---|---|---|---|---|---|---|");
  } else {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — 모델 VS 비교 (${items.length}종)`);
    lines.push("");
    lines.push(`- **동일 장비**: ${escMd(budget.effectiveGpuLabel)}`);
    lines.push(`- **비교 조건**: 입력 \`${fmtCtx(promptLen)}\` · 출력 \`${outputTokens} tok\`${base ? ` · 기준 모델: **${escMd(base.row.model)}**` : ""}`);
    lines.push("");
    lines.push("| 모델 | 역할 | 적합도 | 양자화 | VRAM / RAM | 추정 성능 | 완료/핵심 지표 | 기준 대비 Δ | 엔진 | 라이선스 |");
    lines.push("|---|---|---|---|---|---|---|---|---|---|");
  }

  items.forEach((it, idx) => {
    const roleLabel = tRole(it.row.inf?.role, locale) || it.row.sub;
    const quantLabel = it.cfg ? it.cfg.quant.label : it.ev.quant;
    const engLabel = it.cfg?.engineBlocked
      ? isEn ? "Blocked" : "미지원"
      : it.cfg?.engine.name || it.ev.eng.primary;
    const perfStr = it.cfg?.engineBlocked
      ? isEn ? "Blocked" : "미지원"
      : fmtPerfOneLine(it.perf, locale);
    const anyMemUnsup =
      Boolean(it.perf && it.perf.kind !== "unsupported" && it.perf.memoryUnsupported);
    const compStr = it.cfg?.engineBlocked
      ? isEn ? "Blocked" : "미지원"
      : anyMemUnsup
        ? it.perf?.kind === "media" && it.perf.memoryUnsupportedReason === "below_min_swap_vram"
          ? isEn ? "N/A (Below BlockSwap min VRAM)" : "실행 불가 (BlockSwap 최소 VRAM 미달)"
          : isEn ? "N/A (Exceeds memory limit)" : "실행 불가 (메모리 한도 초과)"
        : it.completion && it.perf?.kind === "llm"
          ? it.completion.fitsContext
            ? `${fmtSecMs(it.completion.totalSec, locale)} (${outputTokens} tok)`
            : isEn
              ? `Ctx overflow (+${it.completion.overflowTokens} tok)`
              : `문맥 초과 (+${it.completion.overflowTokens} tok)`
          : perfStr;
    const memStr = (() => {
      if (it.cfg?.engineBlocked) return "-";
      if (!it.perf || !it.cfg) return fmtMemPair(it.ev.vramNeed, it.ev.ramNeed);
      const vSum =
        it.perf.vramWeightGb +
        it.perf.vramKvGb +
        it.perf.vramSpecGb +
        (it.perf.kind === "llm" ? it.perf.vramFixedGb || 0 : 0);
      const rSum = it.perf.ramOffloadGb + (it.perf.kind === "llm" ? it.perf.ramFixedGb || 0 : 0);
      const effSupportsNvme = it.perf.kind === "llm" ? it.cfg.engine.supportsNvme : false;
      if (it.perf.kind === "llm" && it.perf.memoryUnsupported) {
        if (!it.cfg.engine.supportsOffload) {
          return isEn
            ? `${vSum.toFixed(1)}G / Over VRAM ${fmtSpillDecimal(it.perf.ramOffloadGb + it.perf.ssdSpillGb)}`
            : `${vSum.toFixed(1)}G / VRAM 초과 ${fmtSpillDecimal(it.perf.ramOffloadGb + it.perf.ssdSpillGb)}`;
        }
        return isEn
          ? `${vSum.toFixed(1)}G / RAM ${rSum > 1e-4 ? fmtSpillDecimal(rSum) : "0G"} · Over ${fmtSpillDecimal(it.perf.ssdSpillGb)}`
          : `${vSum.toFixed(1)}G / RAM ${rSum > 1e-4 ? fmtSpillDecimal(rSum) : "0G"} · 초과 ${fmtSpillDecimal(it.perf.ssdSpillGb)}`;
      }
      if (it.perf.ssdSpillGb > 1e-4) {
        if (!effSupportsNvme) {
          return isEn
            ? `${vSum.toFixed(1)}G / RAM ${rSum > 1e-4 ? fmtSpillDecimal(rSum) : "0G"} · Over ${fmtSpillDecimal(it.perf.ssdSpillGb)}`
            : `${vSum.toFixed(1)}G / RAM ${rSum > 1e-4 ? fmtSpillDecimal(rSum) : "0G"} · 초과 ${fmtSpillDecimal(it.perf.ssdSpillGb)}`;
        }
        return `${vSum.toFixed(1)}G / RAM ${rSum > 1e-4 ? fmtSpillDecimal(rSum) : "0G"} · NVMe ${fmtSpillDecimal(it.perf.ssdSpillGb)}`;
      }
      if (rSum > 1e-4) return `${vSum.toFixed(1)}G / ${fmtSpillDecimal(rSum)}`;
      return `${vSum.toFixed(1)}G / 0G`;
    })();
    const delta = idx === 0 ? (isEn ? "Base" : "기준") : computeCompareDelta(base, it, locale)?.text || "-";
    lines.push(
      `| ${escMd(it.row.model)} | ${escMd(roleLabel)} | ${escMd(it.ev.badge)} | ${escMd(quantLabel)} | ${escMd(memStr)} | ${escMd(perfStr)} | ${escMd(compStr)} | ${escMd(delta)} | ${escMd(engLabel)} | ${escMd(it.row.lic)} |`,
    );
  });

  lines.push("");
  lines.push(LLM_EXPORT_FOOTER);
  return `${lines.join("\n")}\n`;
}

export function buildBasketLlmMd(opts: {
  rows: CatalogRow[];
  selGb: number;
  targetTb: number;
  budget: StorageBudget;
  locale?: Locale;
}): string {
  const locale: Locale = opts.locale ?? "ko";
  const isEn = locale === "en";
  const { rows, selGb, targetTb, budget } = opts;

  const lines: string[] = [];
  if (isEn) {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — Storage Selection (${rows.length} items)`);
    lines.push("");
    lines.push(`- **Selected Count**: **${rows.length}** items`);
    lines.push(`- **Total Size**: **${fmtCompactSize(selGb)}** (${fmtTB(selGb)} TB decimal · ${fmtTiB(selGb)} TiB OS binary)`);
    lines.push(`- **Target Capacity**: ${targetTb} TB (${budget.targetTiB.toFixed(2)} TiB) · Utilization: **${budget.rawPct.toFixed(1)}%** (${budget.isOver ? "OVER" : "OK"})`);
    lines.push("");
    lines.push("| # | Model | Modality | Orig (GB) | Precision | License | Repo |");
    lines.push("|---:|---|---|---:|---|---|---|");
  } else {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — 보관함 선택 목록 (${rows.length}건)`);
    lines.push("");
    lines.push(`- **선택 항목**: **${rows.length}건**`);
    lines.push(`- **합산 용량**: **${fmtCompactSize(selGb)}** (10진 ${fmtTB(selGb)} TB · OS 기준 ${fmtTiB(selGb)} TiB)`);
    lines.push(`- **목표 용량**: ${targetTb} TB (${budget.targetTiB.toFixed(2)} TiB) · 사용률 **${budget.rawPct.toFixed(1)}%** (${budget.isOver ? "초과" : "여유"})`);
    lines.push("");
    lines.push("| # | 모델 | 모달리티 | 원본(GB) | 정밀도 | 라이선스 | 리포지토리 |");
    lines.push("|---:|---|---|---:|---|---|---|");
  }

  rows.forEach((r, idx) => {
    const isDs = r.sheetKey === "s4";
    lines.push(
      `| ${idx + 1} | ${escMd(r.model)} | ${escMd(tMod(r.mod, locale))} | ${fmtGB(r.orig_gb, isDs)} | ${escMd(r.prec)} | ${escMd(r.lic)} | \`${escMd(getRepoId(r))}\` |`,
    );
  });

  lines.push("");
  lines.push(LLM_EXPORT_FOOTER);
  return `${lines.join("\n")}\n`;
}
