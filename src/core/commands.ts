/* Live CLI Command Builder for 22 Inference Engines with OS (Windows PowerShell / WSL2 / Linux / macOS) Support (Pure TS) */
import { getEffectiveOs, inferMacClusterLink } from "./appleSilicon";
import {
  activePresetId,
  analyzeMediaMultiScope,
  calcLlmEvalActGb,
  calcMediaPlacement,
  calcNonLlmPlacement,
  canHostNonLlmOnGpu,
  engineSupportsDistributedCli,
  fmtCtx,
  fmtCtxK,
  fmtRam,
  fmtSpillDecimal,
  fmtVramShortfallInfo,
  getCliSafeCtx,
  getHwBudget,
  getLlmUsableTotalGb,
  getRepoId,
  getSingleNodeHwBudget,
  hasDecodeKvCache,
  isAudioRole,
  isConstantStateRow,
  isLlmRole,
  isMediaRole,
  isUmaLocalSingleNodeLlm,
  kvMultiplier,
  needsLlmUmaRpc,
  needsRagMultiNodeSplit,
  resolveEngineAttn,
  resolveEngineKv,
  sanitizeShellComment,
  sanitizeShellToken,
  sglangSupportsAttn,
  vllmSupportsAttn,
} from "./presets";
import type { ArchFamily, CatalogRow, CliCommand, EngineSpec, Locale, PerfResult, TaxonomyV3, WorkbenchConfig } from "./types";

/** Verified speculative-decoding CLI flag mappings actually emitted by buildSingleEngineCmd */
export const ENGINE_CLI_SPEC_METHODS: Readonly<Record<string, readonly string[]>> = {
  strata: ["none", "mtp", "dflash2", "dspark"],
  basalt: ["none", "mtp", "dflash2", "dspark", "dmtp"],
  maya: ["none", "mtp", "dspark"],
  infernix: ["none", "dflash2", "dspine"],
  tensorfold: ["none", "dflash2", "dspine"],
  ik_llama: ["none", "mtp"],
  llamacpp: ["none", "mtp", "dflash2", "dspark", "lilicorr", "eagle3", "ngram"],
  vllm: ["none", "mtp", "dflash2", "dspine", "dspark", "eagle3", "ngram"],
  sglang: ["none", "mtp", "eagle3"],
};

export function engineSupportsSpecCli(engineId: string, specId: string): boolean {
  if (!specId || specId === "none") return true;
  const mapped = ENGINE_CLI_SPEC_METHODS[engineId];
  return Boolean(mapped && mapped.includes(specId));
}

export function getEngineCliSpecMethods(engine: EngineSpec | null | undefined): string[] {
  if (!engine) return ["none"];
  const raw = engine.specMethods && engine.specMethods.length ? engine.specMethods : ["none"];
  const filtered = raw.filter((s) => engineSupportsSpecCli(engine.id, s));
  return filtered.includes("none") ? filtered : ["none", ...filtered];
}

/** Resolve requested speculative decoder against arch ∩ engine ∩ verified CLI mapping */
export function resolveEngineSpec(
  requestedSpec: string | null | undefined,
  engineId: string,
  arch: ArchFamily | null | undefined,
  engine: EngineSpec | null | undefined,
): string {
  const req = requestedSpec || "none";
  if (req === "none") return "none";
  const archSpecs = new Set(arch?.specSupport || ["none"]);
  const engSpecs = new Set(getEngineCliSpecMethods(engine));
  return archSpecs.has(req) && engSpecs.has(req) && engineSupportsSpecCli(engineId, req) ? req : "none";
}

function ggufTagFromQuant(qId: string, qFmt: string, qLabel?: string, maxNative?: string): string {
  if (qFmt === "gguf" && qLabel) {
    const labelMatch = String(qLabel).match(/\b(UD-Q[0-9A-Z_]+|IQ[0-9A-Z_]+|Q[0-9]+_[0-9A-Z_-]+)\b/i);
    if (labelMatch) return sanitizeShellToken(labelMatch[1], "Q4_K_M").toUpperCase();
  }
  if (qId === "iq1_s") return "IQ1_S";
  if (qId === "iq2_xxs") return "IQ2_XXS";
  if (qId === "q2") return "UD-Q2_K_XL";
  if (qId === "q3") return "UD-Q3_K_XL";
  if (qId === "iq4") return "IQ4_XS";
  if (qId === "gguf_q4") return "Q4_K_M";
  if (qId === "q4") return "UD-Q4_K_XL";
  if (qId === "q5" || qId === "gguf_q5") return "Q5_K_M";
  if (qId === "q6") return "Q6_K";
  if (qId === "q8" || qId === "gguf_q8") return "Q8_0";
  if (qId === "bf16") return "BF16";
  if (qId === "fp16") return "FP16";
  if (qFmt === "gguf_fixed" || qFmt === "safetensors_fixed") {
    const lbl = String(qLabel || "");
    const tokMatch = lbl.match(
      /\b(UD-Q[0-9A-Z_]+|IQ[0-9A-Z_]+|Q[0-9]+_[0-9A-Z_-]+|JANGHT?[0-9.]*|TQ[0-9_]+|MXFP4|NVFP4|FP8|BF16|FP16|INT4)\b/i,
    );
    if (tokMatch) return sanitizeShellToken(tokMatch[1], "CUSTOM");
    if (/1\.58[- ]?bit|삼진|ternary/i.test(`${lbl} ${maxNative || ""}`)) return "1.58bit-ternary";
    if (maxNative === "gguf_q2") return "UD-Q2_K_XL";
    return sanitizeShellToken(maxNative || qId || "custom", "custom").toUpperCase();
  }
  if (qFmt === "bf16" || qFmt === "safetensors") return "BF16";
  if (qFmt === "fp16") return "FP16";
  if (qFmt === "mxfp4") return "MXFP4";
  if (qFmt === "int4") return "INT4";
  if (qFmt === "nvfp4" || qFmt === "nvfp4_only") return "NVFP4";
  if (qFmt === "fp8") return "FP8";
  if (qFmt === "awq") return "AWQ";
  if (qFmt === "exl") return "EXL3";
  if (qFmt === "mlx") return "MLX";
  return sanitizeShellToken(qId || qFmt || "custom", "custom").toUpperCase();
}

function buildBlockedNotice(
  safeModel: string,
  safeQuantLabel: string,
  reason: string | undefined,
  locale: Locale,
): string {
  const isEn = locale === "en";
  const safeReason = sanitizeShellComment(
    reason ||
      (isEn
        ? "No compatible inference engine supports this quantization format on the selected platform."
        : "선택한 플랫폼에서 이 양자화 포맷을 지원하는 추론 엔진이 없습니다."),
  );
  return isEn
    ? `# ⛔ Execution blocked — ${safeModel} (${safeQuantLabel})\n# Reason: ${safeReason}\n# Action: Switch to a platform-compatible quantization format (e.g., GGUF / MLX) or change target hardware.`
    : `# ⛔ 실행 불가 — ${safeModel} (${safeQuantLabel})\n# 사유: ${safeReason}\n# 조치: 현재 플랫폼에서 지원하는 양자화 포맷(예: GGUF / MLX) 또는 호환 장비로 변경하세요.`;
}

const ENGINES_WITH_EXPLICIT_CLI_CTX = new Set([
  "strata",
  "basalt",
  "maya",
  "ktransformers",
  "infernix",
  "tensorfold",
  "colibri",
  "ik_llama",
  "koboldcpp",
  "llamacpp",
  "vllm",
  "sglang",
  "exl3",
  "radiance",
]);

export function buildSingleEngineCmd(
  engineId: string,
  row: CatalogRow,
  cfg: WorkbenchConfig,
  perf: PerfResult | null,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): string {
  const raw = buildSingleEngineCmdCore(engineId, row, cfg, perf, tax, locale);
  if (cfg.engineBlocked) return raw;
  const isEn = locale === "en";
  const targetEng = tax.engines[engineId];
  const engName = sanitizeShellComment(targetEng?.name || engineId);
  const extraNotes: string[] = [];

  const isAltEngine = engineId !== cfg.engineId;
  const specInput = isAltEngine ? (cfg.requestedSpec ?? cfg.specId ?? "none") : cfg.specId || "none";
  const effSpecId = resolveEngineSpec(specInput, engineId, cfg.arch, targetEng);
  if (
    specInput !== "none" &&
    effSpecId === "none" &&
    Boolean(cfg.arch?.specSupport?.includes(specInput)) &&
    Boolean((targetEng?.specMethods || []).includes(specInput)) &&
    !engineSupportsSpecCli(engineId, specInput)
  ) {
    const specLabel = sanitizeShellComment(tax.specDecoders[specInput]?.short || specInput);
    extraNotes.push(
      isEn
        ? `# Note: ${specLabel} has no verified CLI flag mapping in this ${engName} template (configure separately or use a CLI-mapped engine)`
        : `# ※ ${specLabel} 옵션은 현재 ${engName} CLI 템플릿에 검증된 플래그 매핑이 없어 명령에 반영되지 않습니다(별도 설정 또는 CLI 지원 엔진 전환 필요)`,
    );
  }

  // Note KV normalization when target engine adjusts unsupported requested KV
  const hasKv = hasDecodeKvCache(row, cfg.arch);
  const kvInput = isAltEngine ? (cfg.requestedKv ?? cfg.kv) : cfg.kv;
  const effKv = hasKv ? resolveEngineKv(kvInput, targetEng) : "-";
  if (hasKv && kvInput && kvInput !== "-" && effKv !== kvInput) {
    extraNotes.push(
      isEn
        ? `# Note (KV): Adjusted ${sanitizeShellComment(kvInput)} → ${sanitizeShellComment(effKv)} to match ${engName} supported KV types`
        : `# ※ KV 호환 조정: ${engName} 지원 KV 목록에 맞춰 ${sanitizeShellComment(kvInput)} → ${sanitizeShellComment(effKv)}로 적용했습니다`,
    );
  }

  // residual +: Compute target-engine memory footprint & single-node scope
  const inf = row.inf;
  const hw = cfg.simHw;
  const gpus = Math.max(1, Math.round(hw.gpus || 1));
  const budget = getHwBudget(hw, locale);
  const rawCtx = cfg.ctx || 32768;
  const nativeCtxTokens =
    cfg.nativeCtxTokens ||
    (inf.native_ctx_k && inf.native_ctx_k > 0 ? inf.native_ctx_k * 1024 : undefined);
  const cliCtx = getCliSafeCtx(inf, rawCtx, nativeCtxTokens);
  const isConstState = isConstantStateRow(row, cfg.arch);
  const kvBase = isConstState ? 0 : (inf.kv_mb ?? 96) || 96;
  const effSpecVramGb = budget.isCpuOnly ? 0 : tax.specDecoders[effSpecId]?.vramAddGb || 0;
  const baseNoKvGb = cfg.quant.wGb + (inf.mmproj_gb || 0) + calcLlmEvalActGb(inf.active_b) + effSpecVramGb;
  const kvAtCliCtxGb = isConstState ? 0 : ((cliCtx / 1024) * kvBase * kvMultiplier(effKv)) / 1024;
  const needAtCliCtxGb = baseNoKvGb + kvAtCliCtxGb;
  const promptLen = cfg.promptLen || 8192;
  const kvAtPromptGb = isConstState ? 0 : ((promptLen / 1024) * kvBase * kvMultiplier(effKv)) / 1024;
  const needAtPromptGb = baseNoKvGb + kvAtPromptGb;

  const localSingleNode = isUmaLocalSingleNodeLlm({
    row,
    arch: cfg.arch,
    engineId,
    wGb: cfg.quant.wGb,
    ctx: cliCtx,
    kv: effKv,
    specVramGb: effSpecVramGb,
    hw,
    locale,
  });
  const effCapBudget = localSingleNode ? getSingleNodeHwBudget(hw, locale) : budget;
  const resCapGb = effCapBudget.isCpuOnly
    ? effCapBudget.usableRam
    : !targetEng?.supportsOffload
      ? effCapBudget.usableVram
      : getLlmUsableTotalGb(effCapBudget);

  // Explicitly warn inside CLI when active prompt already exceeds target engine's supported memory pool
  if (isLlmRole(inf.role) && targetEng) {
    const unsupNoOffload =
      !effCapBudget.isCpuOnly && !targetEng.supportsOffload && needAtPromptGb > effCapBudget.usableVram + 1e-4;
    const unsupNoNvme = !unsupNoOffload && !targetEng.supportsNvme && needAtPromptGb > resCapGb + 1e-4;
    if (unsupNoOffload || unsupNoNvme) {
      const overGb = unsupNoOffload ? needAtPromptGb - effCapBudget.usableVram : needAtPromptGb - resCapGb;
      if (unsupNoOffload && targetEng.supportsNvme) {
        extraNotes.push(
          isEn
            ? `# ⚠️ Memory Limit Exceeded (${engName} Unsupported Here · +${fmtSpillDecimal(overGb)} over ~${effCapBudget.usableVram.toFixed(1)}G usable VRAM): No verified offload path for this config (Apple SSD FSR unmodeled). Switch engine or pick a smaller quant.`
            : `# ⚠️ 메모리 한도 초과 (${engName} 현재 구성 실행 불가 · 가용 VRAM ~${effCapBudget.usableVram.toFixed(1)}G 대비 +${fmtSpillDecimal(overGb)} 초과): 현재 구성에 검증된 오프로드 경로가 없습니다(Apple SSD FSR 미모델링). 호환 엔진 또는 하위 양자화를 선택하세요.`,
        );
      } else if (unsupNoOffload) {
        extraNotes.push(
          isEn
            ? `# ⚠️ VRAM Limit Exceeded (${engName} Unsupported · +${fmtSpillDecimal(overGb)} over ~${effCapBudget.usableVram.toFixed(1)}G usable VRAM): ${engName} does not support host RAM offload or NVMe streaming. Use an offload-capable engine or pick a smaller quant.`
            : `# ⚠️ VRAM 한도 초과 (${engName} 실행 불가 · 가용 VRAM ~${effCapBudget.usableVram.toFixed(1)}G 대비 +${fmtSpillDecimal(overGb)} 초과): ${engName}은 호스트 RAM 오프로드·NVMe 스트리밍을 지원하지 않습니다. 오프로드 지원 엔진 또는 하위 양자화를 선택하세요.`,
        );
      } else {
        extraNotes.push(
          isEn
            ? `# ⚠️ Memory Limit Exceeded (${engName} Unsupported · +${fmtSpillDecimal(overGb)} over ~${resCapGb.toFixed(1)}G usable VRAM+RAM): ${engName} does not support NVMe disk streaming. Use an NVMe-capable engine or pick a smaller quant.`
            : `# ⚠️ 메모리 한도 초과 (${engName} 실행 불가 · 가용 VRAM+RAM ~${resCapGb.toFixed(1)}G 대비 +${fmtSpillDecimal(overGb)} 초과): ${engName}은 NVMe 디스크 스트리밍을 지원하지 않습니다. NVMe 지원 엔진 또는 하위 양자화를 선택하세요.`,
        );
      }
    }
  } else if (isMediaRole(inf.role) && targetEng) {
    // Warn inside ComfyUI CLI on physical overflow, BlockSwap floor shortfall, or multi-node/multi-GPU pooled estimate without verified distributed CLI
    const mediaPlace = calcMediaPlacement(cfg.quant.wGb, inf.te_gb || 0, inf.role, budget);
    if (!targetEng.supportsNvme && mediaPlace.ssdSpillGb > 1e-4) {
      const scope = analyzeMediaMultiScope(cfg.quant.wGb, inf.te_gb || 0, inf.role, hw, engineId, locale, inf.bf16_eq_gb, cfg.quant.label);
      const devEn = budget.isUnified ? "1 node" : "1 GPU";
      const devKo = budget.isUnified ? "1노드" : "단일 GPU";
      const extEn = budget.isUnified ? "an external distributed ComfyUI backend" : "an external multi-GPU extension";
      const extKo = budget.isUnified ? "별도 분산 백엔드" : "별도 다중 GPU 확장";
      const pooledAltEn =
        scope.pooledLowerQuantVirtualOnly && scope.singleDeviceFallback
          ? `A lower GGUF quant fits only under virtual ${scope.gpus}${budget.isUnified ? "-node" : "× GPU"} pooling (${extEn} required); no provided quant fits ${devEn} (${devEn} min: ${scope.singleDeviceFallback.summaryEn}).`
          : scope.pooledHasLowerCatalogQuant
            ? "Pick a smaller GGUF quant or a larger-memory rig."
            : "No provided catalog quant fits this rig — a larger-memory / larger-VRAM rig is required.";
      const pooledAltKo =
        scope.pooledLowerQuantVirtualOnly && scope.singleDeviceFallback
          ? `하위 GGUF 양자화는 가상 ${scope.gpus}${budget.isUnified ? "노드" : "× GPU"} 합산(${extKo} 전제)에서만 가능하며, 제공 후보 중 ${devKo} 실행 가능 양자화는 없습니다(${devKo} 최소: ${scope.singleDeviceFallback.summaryKo}).`
          : scope.pooledHasLowerCatalogQuant
            ? "하위 GGUF 양자화 또는 상위 메모리 장비를 선택하세요."
            : "제공 후보 중 현재 장비에서 실행 가능한 양자화가 없어 상위 메모리·VRAM 장비가 필요합니다.";
      const singleSameRamOk = Boolean(
        scope.pooledMinHostRamVirtualOnly &&
        scope.pooledMinHostRamGb &&
        scope.singleDeviceFallback?.minKind === "host_ram_only" &&
        scope.singleDeviceFallback.minHostRamGb !== undefined &&
        scope.singleDeviceFallback.minHostRamGb <= scope.pooledMinHostRamGb,
      );
      const pooledHostRamAltEn =
        scope.pooledMinHostRamVirtualOnly && scope.pooledMinHostRamGb && scope.singleDeviceFallback
          ? singleSameRamOk
            ? `Add host RAM (${scope.pooledMinHostRamGb}G+ min — 1-GPU local also runs at ${scope.pooledMinHostRamGb}G+ with BlockSwap; ${extEn} is needed only for virtual ${scope.gpus}× GPU pooled speed).`
            : `RAM ${scope.pooledMinHostRamGb}G+ suffices only for virtual ${scope.gpus}× GPU pooling (${extEn} required); 1-GPU local min: ${scope.singleDeviceFallback.summaryEn}.`
          : scope.pooledMinHostRamGb
            ? scope.kind === "local_single_device"
              ? `Add host RAM (${scope.pooledMinHostRamGb}G+ min · 1-GPU local OK; catalog TE load is fixed across provided quants).`
              : `Add host RAM (${scope.pooledMinHostRamGb}G+ min; catalog TE load is fixed across provided quants).`
            : "Add host RAM (catalog TE load is fixed across provided quants).";
      const pooledHostRamAltKo =
        scope.pooledMinHostRamVirtualOnly && scope.pooledMinHostRamGb && scope.singleDeviceFallback
          ? singleSameRamOk
            ? `시스템 RAM 증설(${scope.pooledMinHostRamGb}G+ 이상 — 단일 GPU에서도 ${scope.pooledMinHostRamGb}G+에서 BlockSwap으로 로컬 실행 가능하며, 별도 다중 GPU 확장은 가상 ${scope.gpus}× GPU 합산 속도 기준에 필요)이 필요합니다.`
            : `RAM ${scope.pooledMinHostRamGb}G+는 별도 다중 GPU 확장을 전제한 가상 ${scope.gpus}× GPU 합산 기준이며, 단일 GPU 로컬 최소 사양은 ${scope.singleDeviceFallback.summaryKo}입니다.`
          : scope.pooledMinHostRamGb
            ? scope.kind === "local_single_device"
              ? `시스템 RAM 증설(${scope.pooledMinHostRamGb}G+ 이상 · 단일 GPU 로컬 실행 가능)이 필요합니다(제공 후보 간 TE 호스트 요구량은 동일).`
              : `시스템 RAM 증설(${scope.pooledMinHostRamGb}G+ 이상)이 필요합니다(제공 후보 간 TE 호스트 요구량은 동일).`
            : "시스템 RAM 증설이 필요합니다(제공 후보 간 TE 호스트 요구량은 동일).";
      extraNotes.push(
        scope.pooledLimitKind === "host_ram"
          ? isEn
            ? scope.pooledMinHostRamVirtualOnly
              ? singleSameRamOk
                ? `# ⚠️ Host RAM Limit Exceeded (${engName} · Virtual ${scope.gpus}× GPU Pooled · TE ~${scope.pooledDemandGb.toFixed(1)}G vs host usable RAM ~${scope.pooledLimitGb.toFixed(1)}G, +${fmtSpillDecimal(mediaPlace.ssdSpillGb)} over): DiT fits without BlockSwap only across virtual pooled ${scope.gpus}× GPUs (${extEn} required), and Text Encoder exceeds host usable RAM while ${engName} does not support NVMe disk streaming. ${pooledHostRamAltEn}`
                : `# ⚠️ Host RAM Limit Exceeded (${engName} · Virtual ${scope.gpus}× GPU Pooled · TE ~${scope.pooledDemandGb.toFixed(1)}G vs host usable RAM ~${scope.pooledLimitGb.toFixed(1)}G, +${fmtSpillDecimal(mediaPlace.ssdSpillGb)} over): DiT fits only across virtual pooled ${scope.gpus}× GPUs (${extEn} required), and Text Encoder exceeds host usable RAM while ${engName} does not support NVMe disk streaming. ${pooledHostRamAltEn}`
              : scope.kind === "local_single_device"
                ? `# ⚠️ Host RAM Limit Exceeded (${engName} · Local 1/${scope.gpus} GPU · TE ~${scope.pooledDemandGb.toFixed(1)}G vs host usable RAM ~${scope.pooledLimitGb.toFixed(1)}G, +${fmtSpillDecimal(mediaPlace.ssdSpillGb)} over): DiT fits on 1 GPU, but Text Encoder exceeds host usable RAM and ${engName} does not support NVMe disk streaming. ${pooledHostRamAltEn}`
                : `# ⚠️ Host RAM Limit Exceeded (${engName} · TE ~${scope.pooledDemandGb.toFixed(1)}G vs host usable RAM ~${scope.pooledLimitGb.toFixed(1)}G, +${fmtSpillDecimal(mediaPlace.ssdSpillGb)} over): DiT fits in GPU VRAM, but Text Encoder exceeds host usable RAM and ${engName} does not support NVMe disk streaming. ${pooledHostRamAltEn}`
            : scope.pooledMinHostRamVirtualOnly
              ? singleSameRamOk
                ? `# ⚠️ 호스트 RAM 한도 초과 (${engName} · 가상 ${scope.gpus}× GPU 합산 · TE ~${scope.pooledDemandGb.toFixed(1)}G / 호스트 가용 RAM ~${scope.pooledLimitGb.toFixed(1)}G 대비 +${fmtSpillDecimal(mediaPlace.ssdSpillGb)} 초과): 본체는 별도 다중 GPU 확장을 전제한 가상 ${scope.gpus}× GPU 합산 기준에서만 BlockSwap 없이 풀 상주하며, 텍스트 인코더가 호스트 가용 RAM을 초과합니다(${engName} NVMe 미지원). ${pooledHostRamAltKo}`
                : `# ⚠️ 호스트 RAM 한도 초과 (${engName} · 가상 ${scope.gpus}× GPU 합산 · TE ~${scope.pooledDemandGb.toFixed(1)}G / 호스트 가용 RAM ~${scope.pooledLimitGb.toFixed(1)}G 대비 +${fmtSpillDecimal(mediaPlace.ssdSpillGb)} 초과): 본체는 별도 다중 GPU 확장을 전제한 가상 ${scope.gpus}× GPU 합산 기준에서만 VRAM에 들어가며, 텍스트 인코더가 호스트 가용 RAM을 초과합니다(${engName} NVMe 미지원). ${pooledHostRamAltKo}`
              : scope.kind === "local_single_device"
                ? `# ⚠️ 호스트 RAM 한도 초과 (${engName} · 로컬 1/${scope.gpus} GPU · TE ~${scope.pooledDemandGb.toFixed(1)}G / 호스트 가용 RAM ~${scope.pooledLimitGb.toFixed(1)}G 대비 +${fmtSpillDecimal(mediaPlace.ssdSpillGb)} 초과): 본체는 단일 GPU VRAM에 들어가지만 텍스트 인코더가 호스트 가용 RAM을 초과하며 ${engName}은 NVMe 스트리밍을 지원하지 않습니다. ${pooledHostRamAltKo}`
                : `# ⚠️ 호스트 RAM 한도 초과 (${engName} · TE ~${scope.pooledDemandGb.toFixed(1)}G / 호스트 가용 RAM ~${scope.pooledLimitGb.toFixed(1)}G 대비 +${fmtSpillDecimal(mediaPlace.ssdSpillGb)} 초과): 본체는 GPU VRAM에 들어가지만 텍스트 인코더가 호스트 가용 RAM을 초과하며 ${engName}은 NVMe 스트리밍을 지원하지 않습니다. ${pooledHostRamAltKo}`
          : isEn
            ? `# ⚠️ Memory Limit Exceeded (${engName} · +${fmtSpillDecimal(mediaPlace.ssdSpillGb)} over usable physical memory): Peak DiT/TE load exceeds usable memory and ${engName} does not support NVMe disk streaming (OS swap / OOM risk). ${pooledAltEn}`
            : `# ⚠️ 물리 메모리 한도 초과 (${engName} · 가용 메모리 대비 +${fmtSpillDecimal(mediaPlace.ssdSpillGb)} 초과): 본체/TE 피크 적재량이 가용 메모리를 초과하며 ${engName}은 NVMe 디스크 스트리밍을 지원하지 않습니다(OS 스왑·OOM 위험). ${pooledAltKo}`,
      );
    } else if (mediaPlace.belowMinSwapVram) {
      const scope = analyzeMediaMultiScope(cfg.quant.wGb, inf.te_gb || 0, inf.role, hw, engineId, locale, inf.bf16_eq_gb, cfg.quant.label);
      const devEn = budget.isUnified ? "1 node" : "1 GPU";
      const devKo = budget.isUnified ? "1노드" : "단일 GPU";
      const extEn = budget.isUnified ? "an external distributed ComfyUI backend" : "an external multi-GPU extension";
      const extKo = budget.isUnified ? "별도 분산 백엔드" : "별도 다중 GPU 확장";
      const pooledSwapAltEn =
        scope.pooledLowerQuantVirtualOnly && scope.singleDeviceFallback
          ? `A lower GGUF quant fits only under virtual ${scope.gpus}${budget.isUnified ? "-node" : "× GPU"} pooling (${extEn} required); no provided quant fits ${devEn} (${devEn} min: ${scope.singleDeviceFallback.summaryEn}).`
          : scope.pooledHasLowerCatalogQuant
            ? "Pick a smaller GGUF quant or a larger-VRAM GPU."
            : "No provided catalog quant fits this rig — a larger-VRAM GPU is required.";
      const pooledSwapAltKo =
        scope.pooledLowerQuantVirtualOnly && scope.singleDeviceFallback
          ? `하위 GGUF 양자화는 가상 ${scope.gpus}${budget.isUnified ? "노드" : "× GPU"} 합산(${extKo} 전제)에서만 가능하며, 제공 후보 중 ${devKo} 실행 가능 양자화는 없습니다(${devKo} 최소: ${scope.singleDeviceFallback.summaryKo}).`
          : scope.pooledHasLowerCatalogQuant
            ? "하위 GGUF 양자화 또는 상위 VRAM GPU를 선택하세요."
            : "제공 후보 중 현재 장비에서 실행 가능한 양자화가 없어 상위 VRAM GPU가 필요합니다.";
      const swapInfo = fmtVramShortfallInfo(budget.usableVram, mediaPlace.minSwapVramGb, mediaPlace.swapVramDeficitGb);
      extraNotes.push(
        swapInfo.distinct
          ? isEn
            ? `# ⚠️ Below BlockSwap Minimum VRAM (${engName} · usable ${swapInfo.actualTxt} < min ${swapInfo.minTxt}, short by ${swapInfo.deficitTxt}): Total RAM fits, but usable GPU VRAM is below the minimum BlockSwap floor. ${pooledSwapAltEn}`
            : `# ⚠️ BlockSwap 최소 GPU VRAM 미달 (${engName} · 가용 ${swapInfo.actualTxt} < 최소 ${swapInfo.minTxt}, ${swapInfo.deficitTxt} 부족): 전체 RAM 여유는 있으나 가용 GPU VRAM이 BlockSwap 최소 요구치에 못 미칩니다. ${pooledSwapAltKo}`
          : isEn
            ? `# ⚠️ Below BlockSwap Minimum VRAM (${engName} · short of ${swapInfo.minTxt} min by ${swapInfo.deficitTxt}): Total RAM fits, but usable GPU VRAM is below the minimum BlockSwap floor. ${pooledSwapAltEn}`
            : `# ⚠️ BlockSwap 최소 GPU VRAM 미달 (${engName} · 최소 ${swapInfo.minTxt} 대비 ${swapInfo.deficitTxt} 부족): 전체 RAM 여유는 있으나 가용 GPU VRAM이 BlockSwap 최소 요구치에 못 미칩니다. ${pooledSwapAltKo}`,
      );
    } else if (gpus > 1 && !budget.isCpuOnly && !engineSupportsDistributedCli(engineId, budget.isUnified)) {
      const scope = analyzeMediaMultiScope(cfg.quant.wGb, inf.te_gb || 0, inf.role, hw, engineId, locale, inf.bf16_eq_gb, cfg.quant.label);
      const fb = scope.singleDeviceFallback;
      const devEn = budget.isUnified ? "1-node" : "1-GPU";
      const devKo = budget.isUnified ? "1노드" : "단일 GPU";
      const altEn = fb && !fb.hasLowerCatalogQuant
        ? `no provided quant fits ${devEn} (${devEn} min: ${fb.summaryEn}); larger hardware is required for ${devEn} local execution.`
        : budget.isUnified
          ? "switch to a lower FP8/GGUF quant for 1-node local execution."
          : "pick a smaller quant for 1-GPU local execution.";
      const altKo = fb && !fb.hasLowerCatalogQuant
        ? `제공 후보 중 ${devKo} 실행 가능 양자화가 없어(${devKo} 최소: ${fb.summaryKo}) ${devKo} 로컬 실행에는 상위 장비가 필요합니다.`
        : budget.isUnified
          ? "1노드 단독 실행은 하위 FP8/GGUF 양자화로 전환해야 합니다."
          : "단일 GPU 로컬 실행은 하위 양자화로 전환해야 합니다.";
      if (scope.kind === "single_physical_over") {
        const resEn = budget.isUnified
          ? `peak load (~${scope.demandGb.toFixed(1)}G) exceeds 1-node usable memory (~${scope.limitGb.toFixed(1)}G)`
          : scope.limitKind === "host_ram"
            ? `TE host RAM load (~${scope.demandGb.toFixed(1)}G) exceeds host usable RAM (~${scope.limitGb.toFixed(1)}G)`
            : `total demand (~${scope.demandGb.toFixed(1)}G) exceeds 1-GPU + host RAM usable pool (~${scope.limitGb.toFixed(1)}G)`;
        const resKo = budget.isUnified
          ? `피크 요구량(~${scope.demandGb.toFixed(1)}G)이 1노드 가용 메모리(~${scope.limitGb.toFixed(1)}G)`
          : scope.limitKind === "host_ram"
            ? `TE 호스트 RAM 요구량(~${scope.demandGb.toFixed(1)}G)이 호스트 가용 RAM(~${scope.limitGb.toFixed(1)}G)`
            : `총 요구량(~${scope.demandGb.toFixed(1)}G)이 단일 GPU+RAM 가용 한도(~${scope.limitGb.toFixed(1)}G)`;
        extraNotes.push(
          budget.isUnified
            ? isEn
              ? `# ⚠️ Multi-Node Virtual Estimate (${gpus}×${hw.vram}G · ${fmtRam(hw.ram)} total): ${engName} has no verified multi-node distributed CLI here; ${resEn} by +${fmtSpillDecimal(scope.overGb)}. The command below is a virtual pooled reference requiring an external distributed backend — ${altEn}`
              : `# ⚠️ 다중 노드 가상 합산 추정 (${gpus}×${hw.vram}G · 총 ${fmtRam(hw.ram)}): ${engName}은 검증된 다중 노드 분산 CLI가 없으며 ${resKo}를 +${fmtSpillDecimal(scope.overGb)} 초과합니다. 아래 명령은 별도 분산 백엔드를 전제한 가상 합산 예시이며 ${altKo}`
            : isEn
              ? `# ⚠️ Multi-GPU Virtual Estimate (${gpus}×${hw.vram}G · ${fmtRam(hw.ram)} RAM): ${engName} has no verified multi-GPU split CLI here; ${resEn} by +${fmtSpillDecimal(scope.overGb)}. The command below is a virtual pooled reference requiring an external multi-GPU extension — ${altEn}`
              : `# ⚠️ 다중 GPU 가상 합산 추정 (${gpus}×${hw.vram}G · RAM ${fmtRam(hw.ram)}): ${engName}은 검증된 다중 GPU 분할 CLI가 없으며 ${resKo}를 +${fmtSpillDecimal(scope.overGb)} 초과합니다. 아래 명령은 별도 다중 GPU 확장을 전제한 가상 합산 예시이며 ${altKo}`,
        );
      } else if (scope.kind === "single_below_swap_vram") {
        const sSwap = fmtVramShortfallInfo(scope.singleBudget.usableVram, scope.singlePlace.minSwapVramGb, scope.overGb);
        const sCmpEn = sSwap.distinct
          ? `${budget.isUnified ? "1-node GPU allocation" : "1-GPU usable VRAM"} (${sSwap.actualTxt}) is ${sSwap.deficitTxt} below the ${sSwap.minTxt} BlockSwap minimum`
          : `${budget.isUnified ? "1-node GPU allocation" : "1-GPU usable VRAM"} is ${sSwap.deficitTxt} below the ${sSwap.minTxt} BlockSwap minimum`;
        const sCmpKo = sSwap.distinct
          ? `${budget.isUnified ? "1노드 GPU 할당량" : "단일 GPU 가용 VRAM"}(${sSwap.actualTxt})이 BlockSwap 최소 요구치(${sSwap.minTxt})보다 ${sSwap.deficitTxt} 부족합니다`
          : `${budget.isUnified ? "1노드 GPU 할당량" : "단일 GPU 가용 VRAM"}이 BlockSwap 최소 요구치(${sSwap.minTxt})보다 ${sSwap.deficitTxt} 부족합니다`;
        extraNotes.push(
          budget.isUnified
            ? isEn
              ? `# ⚠️ Multi-Node Virtual Estimate (${gpus}×${hw.vram}G · ${fmtRam(hw.ram)} total): ${engName} has no verified multi-node distributed CLI here; ${sCmpEn}. The command below is a virtual pooled reference requiring an external distributed backend — ${altEn}`
              : `# ⚠️ 다중 노드 가상 합산 추정 (${gpus}×${hw.vram}G · 총 ${fmtRam(hw.ram)}): ${engName}은 검증된 다중 노드 분산 CLI가 없으며 ${sCmpKo}. 아래 명령은 별도 분산 백엔드를 전제한 가상 합산 예시이며 ${altKo}`
            : isEn
              ? `# ⚠️ Multi-GPU Virtual Estimate (${gpus}×${hw.vram}G · ${fmtRam(hw.ram)} RAM): ${engName} has no verified multi-GPU split CLI here; ${sCmpEn}. The command below is a virtual pooled reference requiring an external multi-GPU extension — ${altEn}`
              : `# ⚠️ 다중 GPU 가상 합산 추정 (${gpus}×${hw.vram}G · RAM ${fmtRam(hw.ram)}): ${engName}은 검증된 다중 GPU 분할 CLI가 없으며 ${sCmpKo}. 아래 명령은 별도 다중 GPU 확장을 전제한 가상 합산 예시이며 ${altKo}`,
        );
      } else if (scope.kind === "pooled_reduces_swap") {
        const singleNeedsLowMode = mediaPlace.swapTrafficGb <= 1e-4 && scope.singlePlace.swapTrafficGb > 1e-4;
        extraNotes.push(
          budget.isUnified
            ? isEn
              ? `# ⚠️ Multi-Node Virtual Estimate (${gpus}×${hw.vram}G · ${fmtRam(hw.ram)} total): ${engName} has no verified multi-node distributed CLI here; the pooled command below assumes an external distributed backend. Running locally on 1 node (GPU allocation ~${scope.limitGb.toFixed(1)}G) adds +${fmtSpillDecimal(scope.extraSwapGb)}/step RAM swap (total ${scope.singlePlace.swapTrafficGb.toFixed(1)}G/step${singleNeedsLowMode ? "; switch to low-VRAM offload mode for 1-node launch" : ""}).`
              : `# ⚠️ 다중 노드 가상 합산 추정 (${gpus}×${hw.vram}G · 총 ${fmtRam(hw.ram)}): ${engName}은 검증된 다중 노드 분산 CLI가 없으므로 아래 명령은 별도 분산 백엔드를 전제한 가상 합산 예시입니다. 1노드(GPU 할당량 ~${scope.limitGb.toFixed(1)}G) 단독 로컬 실행 시 스텝당 RAM 교체가 +${fmtSpillDecimal(scope.extraSwapGb)} 증가(총 ${scope.singlePlace.swapTrafficGb.toFixed(1)}G/스텝${singleNeedsLowMode ? " · 저VRAM 오프로드 모드 전환 필요" : ""})합니다.`
            : isEn
              ? `# ⚠️ Multi-GPU Virtual Estimate (${gpus}×${hw.vram}G · ${fmtRam(hw.ram)} RAM): ${engName} has no verified multi-GPU split CLI here; the pooled command below assumes an external multi-GPU extension. Running locally on 1 GPU (usable VRAM ~${scope.limitGb.toFixed(1)}G) adds +${fmtSpillDecimal(scope.extraSwapGb)}/step RAM swap (total ${scope.singlePlace.swapTrafficGb.toFixed(1)}G/step${singleNeedsLowMode ? "; switch to low-VRAM offload mode for 1-GPU launch" : ""}).`
              : `# ⚠️ 다중 GPU 가상 합산 추정 (${gpus}×${hw.vram}G · RAM ${fmtRam(hw.ram)}): ${engName}은 검증된 다중 GPU 분할 CLI가 없으므로 아래 명령은 별도 다중 GPU 확장을 전제한 가상 합산 예시입니다. 단일 GPU(가용 VRAM ~${scope.limitGb.toFixed(1)}G) 단독 로컬 실행 시 스텝당 RAM 교체가 +${fmtSpillDecimal(scope.extraSwapGb)} 증가(총 ${scope.singlePlace.swapTrafficGb.toFixed(1)}G/스텝${singleNeedsLowMode ? " · 저VRAM 오프로드 모드 전환 필요" : ""})합니다.`,
        );
      } else {
        extraNotes.push(
          budget.isUnified
            ? isEn
              ? `# Note (${gpus}-node cluster): Fits within 1-node usable memory (~${scope.singleBudget.usableRam.toFixed(0)}G); command uses 1-node local placement & VRAM mode`
              : `# ※ ${gpus}노드 클러스터: 단일 노드 가용량(~${scope.singleBudget.usableRam.toFixed(0)}G) 내 1노드 로컬 배치·VRAM 모드로 실행됩니다`
            : isEn
              ? `# Note (${gpus}× GPU host): Fits within 1-GPU usable VRAM (~${scope.singleBudget.usableVram.toFixed(0)}G); command uses 1-GPU local placement & VRAM mode`
              : `# ※ ${gpus}× GPU 호스트: 단일 GPU 가용량(~${scope.singleBudget.usableVram.toFixed(0)}G VRAM) 내 단일 GPU 배치·VRAM 모드로 실행됩니다`,
        );
      }
    }
  } else if (!isLlmRole(inf.role) && !isMediaRole(inf.role)) {
    // Warn inside non-LLM CLI (e.g. audio_omni) when weights exceed usable physical memory
    const nonLlmSpill = calcNonLlmPlacement(cfg.quant.wGb, budget, inf.role).ssdSpillGb;
    if (nonLlmSpill > 1e-4) {
      extraNotes.push(
        isEn
          ? `# ⚠️ Memory Limit Exceeded (${engName} · +${fmtSpillDecimal(nonLlmSpill)} over usable memory): Model weights exceed usable physical memory — pick a smaller quant or larger-memory rig.`
          : `# ⚠️ 물리 메모리 한도 초과 (${engName} · 가용 메모리 대비 +${fmtSpillDecimal(nonLlmSpill)} 초과): 모델 가중치가 가용 물리 메모리를 초과합니다 — 하위 양자화 또는 상위 메모리 장비를 선택하세요.`,
      );
    }
  }

  if (gpus > 1 && !budget.isCpuOnly && isLlmRole(inf.role) && !engineSupportsDistributedCli(engineId, budget.isUnified)) {
    const singleBudget = getSingleNodeHwBudget(hw, locale);
    const singleCap = budget.isUnified
      ? singleBudget.usableVram
      : targetEng?.supportsOffload
        ? getLlmUsableTotalGb(singleBudget)
        : singleBudget.usableVram;
    const distAlts = (cfg.quantCompatEngines || [])
      .filter(
        (eid) =>
          eid !== engineId &&
          engineSupportsDistributedCli(eid, budget.isUnified) &&
          Boolean(tax.engines[eid]?.platforms.includes(hw.plat)),
      )
      .map((eid) => sanitizeShellComment(tax.engines[eid]?.name || eid));
    const altHintEn = distAlts.length
      ? distAlts.slice(0, 3).join(" / ")
      : budget.isUnified
        ? "vLLM (Ray/NCCL) / llama.cpp (--rpc) / MLX"
        : "vLLM (TP) / llama.cpp / ExLlamaV3";
    const altHintKo = distAlts.length
      ? distAlts.slice(0, 3).join(" · ")
      : budget.isUnified
        ? "vLLM(Ray/NCCL) · llama.cpp(--rpc) · MLX"
        : "vLLM(TP) · llama.cpp · ExLlamaV3";
    // Distinguish multi-node UMA clusters from single-host multi-GPU rigs
    if (needAtCliCtxGb > singleCap + 1e-4) {
      extraNotes.push(
        budget.isUnified
          ? isEn
            ? `# ⚠️ Multi-Node Virtual Estimate (${gpus}×${hw.vram}G · ${fmtRam(hw.ram)} total): ${engName} has no verified distributed CLI here; model (~${needAtCliCtxGb.toFixed(1)}G) exceeds a single node (~${singleCap.toFixed(0)}G usable), so this single-node command alone cannot reproduce the pooled cluster estimate. Use ${altHintEn} for distributed execution or pick a smaller quant.`
            : `# ⚠️ 다중 노드 가상 합산 추정 (${gpus}×${hw.vram}G · 총 ${fmtRam(hw.ram)}): ${engName}은 검증된 다중 노드 분산 CLI가 없으며 모델(~${needAtCliCtxGb.toFixed(1)}G)이 단일 노드 가용량(~${singleCap.toFixed(0)}G)을 초과해 아래 단일 노드 명령만으로는 재현할 수 없습니다. 실제 분산 실행은 ${altHintKo}로 전환하거나 하위 양자화를 선택하세요.`
          : isEn
            ? `# ⚠️ Multi-GPU Virtual Estimate (${gpus}×${hw.vram}G · ${fmtRam(hw.ram)} RAM): ${engName} has no verified multi-GPU split CLI here; model (~${needAtCliCtxGb.toFixed(1)}G) exceeds a single GPU's usable budget (~${singleCap.toFixed(0)}G), so this single-GPU command alone cannot reproduce the pooled multi-GPU estimate. Use ${altHintEn} for multi-GPU execution or pick a smaller quant.`
            : `# ⚠️ 다중 GPU 가상 합산 추정 (${gpus}×${hw.vram}G · RAM ${fmtRam(hw.ram)}): ${engName}은 검증된 다중 GPU 분할 CLI가 없으며 모델(~${needAtCliCtxGb.toFixed(1)}G)이 단일 GPU 가용량(~${singleCap.toFixed(0)}G)을 초과해 아래 단일 GPU 명령만으로는 재현할 수 없습니다. 실제 다중 GPU 실행은 ${altHintKo}로 전환하거나 하위 양자화를 선택하세요.`,
      );
    } else {
      extraNotes.push(
        budget.isUnified
          ? isEn
            ? `# Note (${gpus}-node cluster): Fits on 1 node (~${singleCap.toFixed(0)}G usable); command runs locally on a single node`
            : `# ※ ${gpus}노드 클러스터: 단일 노드 가용량(~${singleCap.toFixed(0)}G) 내에 들어가므로 1노드 로컬 실행됩니다`
          : isEn
            ? `# Note (${gpus}× GPU host): Fits within 1 GPU budget (~${singleCap.toFixed(0)}G usable); command runs on a single GPU`
            : `# ※ ${gpus}× GPU 호스트: 단일 GPU 가용량(~${singleCap.toFixed(0)}G) 내에 들어가므로 단일 GPU로 실행됩니다`,
      );
    }
  }

  // Warn when active prompt fits resident limit but explicit CLI context limit exceeds resident memory (exact sub-1K token floor)
  if (
    isLlmRole(inf.role) &&
    !isConstState &&
    kvBase > 0 &&
    cliCtx > promptLen &&
    ENGINES_WITH_EXPLICIT_CLI_CTX.has(engineId)
  ) {
    if (needAtPromptGb <= resCapGb + 1e-4 && needAtCliCtxGb > resCapGb + 1e-4) {
      const kvPerTokenGb = (kvBase * kvMultiplier(effKv)) / (1024 * 1024);
      const safeResTokens = Math.max(0, Math.floor(Math.max(0, resCapGb - baseNoKvGb) / Math.max(1e-9, kvPerTokenGb)));
      const safeResLabelEn = safeResTokens >= 1024 ? fmtCtxK(Math.floor(safeResTokens / 1024)) : `${safeResTokens} tokens`;
      const safeResLabelKo = safeResTokens >= 1024 ? fmtCtxK(Math.floor(safeResTokens / 1024)) : `${safeResTokens}토큰`;
      const overAtCliGb = needAtCliCtxGb - resCapGb;
      const riskEn = !targetEng?.supportsOffload
        ? "VRAM OOM"
        : !targetEng?.supportsNvme
          ? "memory OOM"
          : "NVMe spill";
      const riskKo = !targetEng?.supportsOffload
        ? "VRAM OOM"
        : !targetEng?.supportsNvme
          ? "메모리 OOM"
          : "NVMe 스필";
      extraNotes.push(
        isEn
          ? `# ⚠️ Resident Context Notice: CLI context (${fmtCtx(cliCtx)}) exceeds resident limit (~${safeResLabelEn} max resident; +${fmtSpillDecimal(overAtCliGb)} over at full ${fmtCtx(cliCtx)}). Keep prompts ≤ ${safeResLabelEn} or lower the context flag to avoid ${riskEn}.`
          : `# ⚠️ 상주 문맥 주의: CLI 문맥 상한(${fmtCtx(cliCtx)})이 현재 장비 상주 한도(최대 ~${safeResLabelKo} · ${fmtCtx(cliCtx)} 도달 시 ${fmtSpillDecimal(overAtCliGb)} 초과)보다 큽니다. ${riskKo}을 피하려면 입력을 ${safeResLabelKo} 이하로 유지하거나 문맥 인자를 낮추세요.`,
      );
    }
  }

  if (extraNotes.length === 0) return raw;
  const nl = raw.indexOf("\n");
  const joined = extraNotes.join("\n");
  return nl >= 0 ? `${raw.slice(0, nl)}\n${joined}${raw.slice(nl)}` : `${raw}\n${joined}`;
}

function buildSingleEngineCmdCore(
  engineId: string,
  row: CatalogRow,
  cfg: WorkbenchConfig,
  perf: PerfResult | null,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): string {
  const isEn = locale === "en";
  const inf = row.inf;
  const hw = cfg.simHw;
  const budget = getHwBudget(hw, locale);
  const repo = getRepoId(row);
  const slug = sanitizeShellToken(row.slug || row.model, "model");
  const safeModel = sanitizeShellComment(row.model);
  const safeQuantLabel = sanitizeShellComment(cfg.quant.label);

  if (cfg.engineBlocked) {
    return buildBlockedNotice(safeModel, safeQuantLabel, cfg.engineBlockedReason, locale);
  }

  const rawCtx = cfg.ctx || 32768;
  const nativeCtxTokens =
    cfg.nativeCtxTokens ||
    (inf.native_ctx_k && inf.native_ctx_k > 0 ? inf.native_ctx_k * 1024 : undefined);
  const ctx = getCliSafeCtx(inf, rawCtx, nativeCtxTokens);
  const ctxClampedToNative = Boolean(nativeCtxTokens && ctx < rawCtx);
  const ctxExtWarn =
    ctxClampedToNative && nativeCtxTokens
      ? isEn
        ? `\n# ⚠️ Context clamped to native config.json limit (${fmtCtx(nativeCtxTokens)}); requested ${fmtCtx(rawCtx)} (up to ${fmtCtxK(inf.max_ctx_k || Math.round(rawCtx / 1024))}) requires explicit YaRN/RoPE scaling flags`
        : `\n# ⚠️ config.json 기본 문맥 상한(${fmtCtx(nativeCtxTokens)})으로 안전 클램프됨 — 요청 ${fmtCtx(rawCtx)}(YaRN 확장 최대 ${fmtCtxK(inf.max_ctx_k || Math.round(rawCtx / 1024))}) 사용 시 엔진별 YaRN/RoPE 확장 옵션을 별도 지정하세요`
      : "";
  const gpus = hw.gpus || 1;
  const targetEng = tax.engines[engineId];
  const arch = cfg.arch;
  const hasKv = hasDecodeKvCache(row, arch);
  // Always resolve KV, spec & attn against original requested options for target engineId
  const isAltEngine = engineId !== cfg.engineId;
  const kv = hasKv ? resolveEngineKv(isAltEngine ? (cfg.requestedKv ?? cfg.kv) : cfg.kv, targetEng) : "-";
  const specId = resolveEngineSpec(isAltEngine ? (cfg.requestedSpec ?? cfg.specId) : cfg.specId, engineId, arch, targetEng);
  const attnInput = isAltEngine
    ? (cfg.requestedAttn ?? (cfg.attnAutoAdjusted ? cfg.scenario.attnDefault || "auto" : cfg.attnId || "auto"))
    : cfg.attnId || "auto";
  const attnId = resolveEngineAttn(attnInput, hw.plat, targetEng, arch, tax, kv, row).attnId;
  const ggufSpec = ggufTagFromQuant(cfg.quant.id, cfg.quant.fmt, cfg.quant.label, inf.max_native);
  const ggufConvNote =
    cfg.quant.fmt === "safetensors" || cfg.quant.fmt === "bf16" || cfg.quant.fmt === "safetensors_fixed"
      ? isEn
        ? `\n# Note: Convert HF checkpoint (${safeQuantLabel}) to matching GGUF or point to your local ${ggufSpec} GGUF file`
        : `\n# ※ HF 원본(${safeQuantLabel})을 동일 정밀도 GGUF로 변환하거나 로컬 ${ggufSpec} GGUF 파일 경로를 지정하세요`
      : cfg.quant.fmt === "gguf_fixed"
        ? isEn
          ? `\n# Note: Fixed checkpoint (${safeQuantLabel}) — point to a matching local ${ggufSpec} GGUF file (convert from HF safetensors first if the repo ships safetensors only)`
          : `\n# ※ 고정 배포 포맷(${safeQuantLabel}) — 로컬 ${ggufSpec} GGUF 파일 경로를 지정하세요(원본 레포가 safetensors만 제공하는 경우 사전 GGUF 변환 필요)`
        : "";
  const isOffload = (() => {
    if (!isAltEngine && perf) return perf.ramOffloadGb > 1e-4 || perf.ssdSpillGb > 1e-4;
    if (!isLlmRole(inf.role)) return Boolean(perf && (perf.ramOffloadGb > 1e-4 || perf.ssdSpillGb > 1e-4));
    const isConst = isConstantStateRow(row, arch);
    const kvB = isConst ? 0 : (inf.kv_mb ?? 96) || 96;
    const altSpecGb = budget.isCpuOnly ? 0 : tax.specDecoders[specId]?.vramAddGb || 0;
    const altLocalSingle = isUmaLocalSingleNodeLlm({
      row,
      arch,
      engineId,
      wGb: cfg.quant.wGb,
      ctx,
      kv,
      specVramGb: altSpecGb,
      hw,
      locale,
    });
    const altBudget = altLocalSingle ? getSingleNodeHwBudget(hw, locale) : budget;
    if (altBudget.isCpuOnly) return true;
    const altPrompt = cfg.promptLen || 8192;
    const altKvGb = isConst ? 0 : ((altPrompt / 1024) * kvB * kvMultiplier(kv)) / 1024;
    return cfg.quant.wGb + altKvGb + (inf.mmproj_gb || 0) + calcLlmEvalActGb(inf.active_b) + altSpecGb > altBudget.usableVram + 1e-4;
  })();
  const effOs = getEffectiveOs(hw);
  const isWin = effOs === "windows";
  const cont = isWin ? " `" : " \\";
  const wslWarn = isWin
    ? isEn
      ? "\n# ⚠️ Windows Notice: Run inside WSL2 (Ubuntu) with NVIDIA CUDA / Docker"
      : "\n# ⚠️ Windows 안내: WSL2 (Ubuntu) + NVIDIA CUDA / Docker 환경에서 실행하세요"
    : "";
  const mmNote = inf.is_vlm
    ? isEn
      ? "\n# Note (VLM): Add --mmproj <mmproj-BF16.gguf> for vision inputs"
      : "\n# ※ VLM 모델: 비전 입력 시 --mmproj <mmproj-BF16.gguf> 추가"
    : "";

  if (engineId === "strata") {
    const strataKvFlag = hasKv ? `${cont}\n  --kv ${kv === "FP16" ? "fp16" : "int8"}` : "";
    const specFlag =
      specId === "mtp" ? " --mtp" : specId === "dflash2" || specId === "dspark" ? ` --drafter ${specId}` : "";
    const backendNote =
      hw.plat === "amd_apu" || hw.plat === "amd_gpu"
        ? isEn
          ? "# AMD APU/GPU: Use Strata AppImage / Vulkan / hip-halo backend"
          : "# AMD 통합/GPU: Strata Vulkan / hip-halo 백엔드 사용"
        : isEn
          ? "# CUDA / Vulkan backend (ExpertCache + CPU Pool Doorbell)"
          : "# CUDA / Vulkan 백엔드 (ExpertCache + CPU Pool Doorbell)";
    const header = isEn
      ? `# Strata — Consumer PC Large-MoE Offload Engine (${safeQuantLabel} · ${fmtCtx(ctx)} · ${isWin ? "Windows PowerShell" : effOs})\n# Official repo: https://github.com/Niko1221/Strata\n${backendNote}${ctxExtWarn}\n# Note: Pack/convert HF or GGUF weights into a .strata SQ-pack file first; pin STRATA_PREFILL_CPU_SHARE=0 for deterministic benches`
      : `# Strata — 대형 MoE 소비자 PC 극한 오프로딩 엔진 (${safeQuantLabel} · ${fmtCtx(ctx)} · ${isWin ? "Windows PowerShell" : effOs})\n# 공식 레포: https://github.com/Niko1221/Strata\n${backendNote}${ctxExtWarn}\n# ※ .strata 파일은 HF/GGUF 원본을 SQ-pack 변환 후 사용 · 결정론적 비교 시 STRATA_PREFILL_CPU_SHARE=0 고정 권장`;
    const envPrefix = isWin ? '$env:STRATA_PREFILL_CPU_SHARE="0"\nstrata.exe serve' : "STRATA_PREFILL_CPU_SHARE=0 \\\nstrata serve";
    return `${header}
${envPrefix}${cont}
  --model ./${slug}-${ggufSpec}.strata${cont}
  --ctx-size ${ctx}${strataKvFlag}${isOffload ? `${cont}\n  --pcie-frac auto` : ""}${specFlag}${cont}
  --port 8080 --host 127.0.0.1`;
  }

  if (engineId === "basalt") {
    const basaltKv = kv === "Q4_0" ? "k8v4" : kv === "FP16" ? "fp16" : kv.toLowerCase();
    const basaltKvFlag = hasKv ? `${cont}\n  --kv ${basaltKv}` : "";
    const specFlag =
      specId === "dmtp"
        ? `${cont}\n  --drafter dmtp`
        : specId === "dflash2"
          ? `${cont}\n  --drafter dflash2`
          : specId === "dspark"
            ? `${cont}\n  --drafter dspark`
            : specId === "mtp"
              ? `${cont}\n  --mtp`
              : "";
    const pleFlag =
      arch && (arch.id === "qwen4_engram_moe" || arch.id === "qwen38_flash_next") ? `${cont}\n  --ple-io direct` : "";
    const resBudget = Math.max(6, Math.floor((budget.usableVram || 24) * 0.86));
    const isQwen4 = arch?.id === "qwen4_engram_moe" || row.model.toLowerCase().includes("qwen4");
    const qwen4KvNote = isQwen4
      ? isEn
        ? "\n# Note (Qwen4 family): --kv q4_0 is unsupported; use int8 / k8v4 / k8v5 / nvfp4"
        : "\n# ※ Qwen4 계열에서는 --kv q4_0 미허용 → int8 / k8v4 / k8v5 / nvfp4 사용"
      : "";
    const header = isEn
      ? `# Basalt — NVIDIA Blackwell (sm_120) Kernel + ExpertCache (${safeQuantLabel} · ${fmtCtx(ctx)} · ${isWin ? "Windows PowerShell" : "Linux"})\n# Official repo: https://github.com/jesdga95/basalt${qwen4KvNote}${ctxExtWarn}\n# Note: Set --ram-reserve-mib to protect host RAM under parallel batching`
      : `# Basalt — NVIDIA Blackwell(sm_120) 전용 커널 + ExpertCache (${safeQuantLabel} · ${fmtCtx(ctx)} · ${isWin ? "Windows PowerShell" : "Linux"})\n# 공식 레포: https://github.com/jesdga95/basalt${qwen4KvNote}${ctxExtWarn}\n# ※ 배치 병렬 시 RAM 보호를 위해 --ram-reserve-mib 지정 권장`;
    return `${header}
${isWin ? "basalt.exe" : "basalt"} serve${cont}
  --model ./${slug}.basalt${cont}
  --ctx-size ${ctx}${basaltKvFlag}${cont}
  --resident-budget-gib ${resBudget}${cont}
  --ram-reserve-mib 8192${pleFlag}${specFlag}${cont}
  --port 8080 --host 127.0.0.1`;
  }

  if (engineId === "maya") {
    const tpFlag = !budget.isUnified && gpus > 1 ? ` \\\n  --tp ${gpus}` : "";
    const specFlag = specId === "mtp" ? " \\\n  --mtp" : specId === "dspark" ? " \\\n  --drafter dspark" : "";
    const mayaKvFlag = hasKv ? ` \\\n  --kv ${kv === "FP16" ? "fp16" : "q8"}` : "";
    const modelSuffix = cfg.quant.fmt === "exl" ? "exl3" : ggufSpec;
    const header = isEn
      ? `# Project Maya — Multi-GPU · EXL3 split128 · CPU/PCIe Dual-Lane Offload\n# Official repo: https://github.com/mw00/project-maya${wslWarn}${ctxExtWarn}\n# Note: Set LANE_PARITY=1 if CPU<->GPU bitwise parity is required`
      : `# Project Maya — 다중 GPU · EXL3 split128 · CPU/PCIe 듀얼 레인 오프로딩\n# 공식 레포: https://github.com/mw00/project-maya${wslWarn}${ctxExtWarn}\n# ※ CPU↔GPU 비트 동일성이 필요하면 LANE_PARITY=1 설정`;
    return `${header}
maya serve \\
  --model ./${slug}-${modelSuffix} \\
  --ctx-size ${ctx}${tpFlag}${specFlag}${mayaKvFlag} \\
  --port 8080 --host 127.0.0.1`;
  }

  if (engineId === "ktransformers") {
    const header = isEn
      ? `# KTransformers — Single GPU + Large System RAM (AMX/AVX512) MoE Offload\n# Official repo: https://github.com/kvcache-ai/ktransformers${wslWarn}${ctxExtWarn}${ggufConvNote}\n# Note: Keeps attention & shared layers on GPU while running MoE experts on AVX512/AMX CPU`
      : `# KTransformers — 단일 GPU + 대용량 시스템 RAM (AMX/AVX512) MoE 오프로드 정석\n# 공식 레포: https://github.com/kvcache-ai/ktransformers${wslWarn}${ctxExtWarn}${ggufConvNote}\n# ※ 어텐션·공유층만 GPU에 고정하고 MoE 전문가는 CPU(AVX512/AMX)에서 고속 병렬 처리`;
    return `${header}
ktransformers \\
  --model_path ${repo} \\
  --gguf_path ./${slug}-${ggufSpec}.gguf \\
  --cpu_infer $(nproc) \\
  --max_new_tokens 2048 \\
  --cache_lens ${ctx} \\
  --port 8080 --host 127.0.0.1`;
  }

  if (engineId === "infernix") {
    const specFlag =
      specId === "dflash2"
        ? `${cont}\n  --draft-model ./drafter-dflash2 --draft-tree-nodes auto`
        : specId === "dspine"
          ? `${cont}\n  --draft-model ./drafter-dspine --draft-tree-nodes auto`
          : "";
    const infernixKvFlag = hasKv ? `${cont}\n  --kv ${kv === "FP16" ? "bf16" : "fp8"}` : "";
    const isQwen4 = arch?.id === "qwen4_engram_moe" || row.model.toLowerCase().includes("qwen4");
    const qwen4ReproNote = isQwen4
      ? isEn
        ? "\n# Note (Qwen4 family): Add --reproducible when strict prefix invariance is required"
        : "\n# ※ Qwen4 계열은 엄격한 prefix 불변성 필요 시 --reproducible 추가 권장"
      : "";
    const winLauncherNote = isWin
      ? isEn
        ? "\n# Windows 11 GUI: You can also double-click infernix-launcher.exe for automated setup"
        : "\n# Windows 11 GUI: CLI 대신 infernix-launcher.exe 실행으로 원클릭 설정 가능"
      : "";
    const header = isEn
      ? `# Infernix — Single-Blackwell High-Throughput Kernel (Int8 PV8 · Chunked GDN · ReplaySSM)\n# Official repo: https://github.com/Wallawalla47/Infernix${winLauncherNote}${qwen4ReproNote}${ctxExtWarn}`
      : `# Infernix — 단일 Blackwell 초고처리량 커널 (Int8 PV8 · Chunked GDN · ReplaySSM)\n# 공식 레포: https://github.com/Wallawalla47/Infernix${winLauncherNote}${qwen4ReproNote}${ctxExtWarn}`;
    return `${header}
${isWin ? "infernix-server.exe" : "infernix-server"}${cont}
  --model ./${slug}.ninfer${cont}
  --ctx-size ${ctx}${infernixKvFlag}${cont}
  --reproducible${specFlag}${cont}
  --port 8080 --host 127.0.0.1`;
  }

  if (engineId === "tensorfold") {
    const tpFlag = !budget.isUnified && gpus > 1 ? `${cont}\n  --tp ${gpus}` : "";
    const specFlag =
      specId === "dflash2"
        ? `${cont}\n  --draft ./drafter-dflash2`
        : specId === "dspine"
          ? `${cont}\n  --draft ./drafter-dspine`
          : "";
    const tfKvFlag = hasKv ? `${cont}\n  --kv ${kv === "FP16" ? "bf16" : "fp8"}` : "";
    const header = isEn
      ? `# TensorFold — Zig-Native Full-Resident / TP · Kernel Contracts · Lossless Tree Drafting (${isWin ? "Windows PowerShell" : effOs})\n# Official repo: https://github.com/ashhart/TensorFold${ctxExtWarn}`
      : `# TensorFold — Zig 네이티브 풀상주/TP · 커널 계약 · 무손실 트리 드래프팅 (${isWin ? "Windows PowerShell" : effOs})\n# 공식 레포: https://github.com/ashhart/TensorFold${ctxExtWarn}`;
    return `${header}
${isWin ? "tensorfold.exe" : "tensorfold"} serve${cont}
  --model ./${slug}${cont}
  --ctx-size ${ctx}${tfKvFlag}${tpFlag}${specFlag}${cont}
  --port 8080 --host 127.0.0.1`;
  }

  if (engineId === "colibri") {
    const vkHint =
      hw.plat === "amd_apu" || hw.plat === "amd_gpu"
        ? isWin
          ? isEn
            ? '# AMD Unified/GPU (Windows PowerShell): Vulkan GTT path\n$env:COLI_VK_TIER_SYNC="1"; $env:COLI_VK_TIER_BALANCE="0"\n'
            : '# AMD 통합/GPU (Windows PowerShell): Vulkan GTT 경로\n$env:COLI_VK_TIER_SYNC="1"; $env:COLI_VK_TIER_BALANCE="0"\n'
          : isEn
            ? "# AMD Unified/GPU (Linux): Vulkan GTT path recommended\nCOLI_VK_TIER_SYNC=1 COLI_VK_TIER_BALANCE=0 \\\n"
            : "# AMD 통합메모리(Linux)에서는 Vulkan GTT 경로 권장\nCOLI_VK_TIER_SYNC=1 COLI_VK_TIER_BALANCE=0 \\\n"
        : "";
    const header = isEn
      ? `# Colibri — Vulkan GTT / O_DIRECT NVMe Extreme MoE Streaming (${isWin ? "Windows PowerShell" : effOs})\n# Official repo: https://github.com/JustVugg/colibri${ctxExtWarn}`
      : `# Colibri — Vulkan GTT / O_DIRECT NVMe 극한 절약형 MoE 스트리밍 (${isWin ? "Windows PowerShell" : effOs})\n# 공식 레포: https://github.com/JustVugg/colibri${ctxExtWarn}`;
    return `${header}
${vkHint}${isWin ? "colibri-server.exe" : "colibri-server"}${cont}
  -m ./${slug}-${ggufSpec}.gguf${cont}
  --ctx-size ${ctx}${cont}
  --direct-io${cont}
  --port 8080 --host 127.0.0.1`;
  }

  if (engineId === "ik_llama") {
    const kvFlags = !hasKv || kv === "FP16" ? "" : `${cont}\n  -ctk ${kv.toLowerCase()} -ctv ${kv.toLowerCase()}`;
    const moeOffload = isOffload && inf.is_moe ? `${cont}\n  -ot ".ffn_.*_exps.=CPU" -rtr -fmoe` : "";
    const specFlag = specId === "mtp" ? `${cont}\n  --spec-type draft-mtp --spec-draft-n-max ${isOffload ? 1 : 2}` : "";
    const threadExpr = isWin ? "$env:NUMBER_OF_PROCESSORS" : "$(nproc)";
    const ikSqueezeTip = inf.is_moe
      ? isEn
        ? "\n# Squeeze tips: -rtr (runtime repacking) + -fmoe (fused MoE) accelerate CPU-offloaded experts"
        : "\n# 쥐어짜기 팁: -rtr(런타임 리패킹) + -fmoe(융합 MoE)로 CPU 오프로드 처리량 극대화"
      : isEn
        ? "\n# Squeeze tips: -rtr (runtime repacking) accelerates CPU-offloaded weights"
        : "\n# 쥐어짜기 팁: -rtr(런타임 리패킹)으로 CPU 오프로드 가중치 처리량 개선";
    const header = isEn
      ? `# ik_llama.cpp — Frontier MoE Hybrid & Ultra-Low-Bit (IQ1/IQ2/IQ3) Optimization (${isWin ? "Windows PowerShell" : effOs})\n# Official repo: https://github.com/ikawrakow/ik_llama.cpp${ctxExtWarn}${ggufConvNote}${ikSqueezeTip}`
      : `# ik_llama.cpp — 초대형 MoE 하이브리드 & 초저비트(IQ1/IQ2/IQ3) 최적화 (${isWin ? "Windows PowerShell" : effOs})\n# 공식 레포: https://github.com/ikawrakow/ik_llama.cpp${ctxExtWarn}${ggufConvNote}${ikSqueezeTip}`;
    return `${header}
${isWin ? "ik_llama-server.exe" : "ik_llama-server"}${cont}
  -m ./${slug}-${ggufSpec}.gguf${cont}
  -c ${ctx} -ngl ${budget.isCpuOnly ? 0 : 99} -fa${kvFlags}${moeOffload}${specFlag}${cont}
  --threads ${threadExpr} --port 8080 --host 127.0.0.1${mmNote}`;
  }

  if (engineId === "koboldcpp") {
    const gpuFlag =
      budget.isCpuOnly
        ? "--gpulayers 0"
        : hw.plat === "amd_gpu" || hw.plat === "amd_apu"
          ? `--usevulkan --gpulayers ${isOffload ? 28 : 99}`
          : hw.plat === "apple"
            ? `--gpulayers 99`
            : `--usecublas --gpulayers ${isOffload && !inf.is_moe ? 32 : 99}`;
    const qkvFlag = !hasKv ? "" : kv === "Q4_0" ? " --quantkv 2" : kv === "FP16" ? "" : " --quantkv 1";
    const moeFlag = isOffload && inf.is_moe ? `${cont}\n  --moecpu 99` : "";
    const header = isEn
      ? `# KoboldCpp — Single-File One-Click GUI + Low-VRAM Offload (${isWin ? "Windows .exe / PowerShell" : effOs})\n# Official repo: https://github.com/LostRuins/koboldcpp${ctxExtWarn}${ggufConvNote}\n# Tip: Double-click koboldcpp.exe to configure these exact flags in the GUI (ContextShift auto-enabled)`
      : `# KoboldCpp — Windows 단일 .exe 원클릭 GUI + 저VRAM 부분 오프로드 (${isWin ? "Windows PowerShell" : effOs})\n# 공식 레포: https://github.com/LostRuins/koboldcpp${ctxExtWarn}${ggufConvNote}\n# 팁: Windows에서는 koboldcpp.exe 더블클릭 후 GUI 창에서 동일 옵션을 클릭으로 설정 가능 (ContextShift 자동 적용)`;
    return `${header}
${isWin ? ".\\koboldcpp.exe" : "./koboldcpp"}${cont}
  --model ./${slug}-${ggufSpec}.gguf${cont}
  --contextsize ${ctx}${cont}
  ${gpuFlag} --flashattention${qkvFlag}${moeFlag}${cont}
  --port 5001 --host 127.0.0.1${mmNote}`;
  }

  if (engineId === "llamacpp") {
    const effCpuOnly =
      budget.isCpuOnly || (!isLlmRole(inf.role) && !isMediaRole(inf.role) && !canHostNonLlmOnGpu(budget, inf.role));
    const kvFlags = !hasKv || kv === "FP16" ? "" : `${cont}\n  --cache-type-k ${kv.toLowerCase()} --cache-type-v ${kv.toLowerCase()}`;
    const moeOffload = !effCpuOnly && isOffload && inf.is_moe ? `${cont}\n  -ot ".ffn_.*_exps.=CPU"` : "";
    const ngl = effCpuOnly ? "0" : isOffload && !inf.is_moe ? "32" : "99";
    const nodeCount = Math.max(1, Math.round(gpus));
    const splitFlag = !budget.isUnified && !effCpuOnly && nodeCount > 1 ? `${cont}\n  --split-mode layer` : "";
    const macLink = hw.plat === "apple" ? inferMacClusterLink(hw) : "single";
    // On multi-node UMA clusters (Apple / NVIDIA UMA / AMD APU), emit exact --rpc <peer1..N-1>:50052 & ggml-rpc-server setup whenever model (including active spec decoder VRAM) exceeds single-node usable budget
    const singleNodeBudget = getSingleNodeHwBudget(hw, locale);
    const effectiveLlmSpecId =
      specId &&
      specId !== "none" &&
      engineSupportsSpecCli("llamacpp", specId) &&
      (tax.engines.llamacpp?.specMethods || []).includes(specId)
        ? specId
        : "none";
    const llmSpecVramGb = tax.specDecoders[effectiveLlmSpecId]?.vramAddGb || 0;
    const needsLlmRpc = needsLlmUmaRpc({
      row,
      arch: cfg.arch,
      wGb: cfg.quant.wGb,
      ctx,
      kv,
      specVramGb: llmSpecVramGb,
      hw,
      locale,
    });
    const llmRpcBin = isWin ? "ggml-rpc-server.exe" : "ggml-rpc-server";
    const llmRpcPeers = needsLlmRpc
      ? Array.from({ length: nodeCount - 1 }, (_, i) => `<peer${i + 1}>:50052`).join(",")
      : "";
    const llmRpcFlag = needsLlmRpc ? `${cont}\n  --rpc ${llmRpcPeers}` : "";
    const clusterNetLabel =
      hw.plat === "nvidia_uma"
        ? "ConnectX-7 RDMA / LAN"
        : hw.plat === "apple"
          ? `${macLink.toUpperCase()} / LAN`
          : "LAN";
    const umaClusterNote =
      needsLlmRpc
        ? isEn
          ? `\n# Note (${nodeCount}-node cluster · exceeds single-node usable ~${singleNodeBudget.usableVram.toFixed(1)} GB): Requires llama.cpp built with -DGGML_RPC=ON on host and all peers. On an isolated trusted ${clusterNetLabel} network only (firewall-restricted; never expose publicly), start '${llmRpcBin} -H <peer-ip> -p 50052' on each of the other ${nodeCount - 1} node(s), then replace <peer1..${nodeCount - 1}> with those trusted peer IPs`
          : `\n# ※ ${nodeCount}노드 분산 실행 필수(단일 노드 가용 ~${singleNodeBudget.usableVram.toFixed(1)} GB 초과): 주 노드와 피어 모두 -DGGML_RPC=ON으로 빌드한 llama.cpp가 필요합니다. 격리된 신뢰망(${clusterNetLabel}·방화벽 제한·공개망 노출 금지)에서만 나머지 ${nodeCount - 1}대 노드에 '${llmRpcBin} -H <peer-ip> -p 50052'를 먼저 기동한 뒤 <peer1..${nodeCount - 1}>을 각 피어 전용 IP로 치환하세요`
        : budget.isUnified && !effCpuOnly && nodeCount > 1
          ? isEn
            ? `\n# Note (${nodeCount}-node cluster): Fits on a single node (usable ~${singleNodeBudget.usableVram.toFixed(1)} GB); running locally without --rpc`
            : `\n# ※ ${nodeCount}노드 클러스터: 단일 노드 가용량(~${singleNodeBudget.usableVram.toFixed(1)} GB) 내에 들어가므로 --rpc 없이 로컬 실행합니다`
          : "";
    const squeezeHint =
      !effCpuOnly && isOffload && inf.is_moe
        ? isEn
          ? "\n# Squeeze tip: Replace -ot with -ncmoe <N> to keep expert weights of the first N blocks (0..N-1, including leading dense blocks) on CPU; --load-mode none disables mmap when RAM >= model size (may slow cold load, can reduce page-outs without mlock)"
          : "\n# 쥐어짜기 팁: VRAM 여유가 있으면 -ot 대신 -ncmoe <N>으로 앞단 0~(N-1)번 블록(앞쪽 Dense 블록 포함)의 전문가 가중치만 CPU에 두고 나머지를 GPU에 유지 · RAM 여유 시 --load-mode none으로 mmap 비활성화 가능(초기 로딩이 느려질 수 있으며 mlock 미사용 시 페이지 아웃 완화에 도움)"
        : "";
    let specFlag = "";
    if (specId === "mtp") specFlag = `${cont}\n  --spec-type draft-mtp --spec-draft-n-max ${isOffload ? 1 : 2}`;
    else if (specId === "dflash2") specFlag = `${cont}\n  --spec-type draft-dflash2 -md ./drafter-dflash2.gguf`;
    else if (specId === "dspark") specFlag = `${cont}\n  --spec-type draft-dspark -md ./drafter-dspark.gguf`;
    else if (specId === "lilicorr") specFlag = `${cont}\n  --spec-type draft-lilicorr -md ./drafter-lilicorr.gguf`;
    else if (specId === "eagle3") specFlag = `${cont}\n  -md ./small-draft-Q4_K_M.gguf --spec-draft-n-max 6`;
    else if (specId === "ngram") specFlag = `${cont}\n  --spec-type ngram-simple --spec-ngram-simple-size-m 8`;
    const header = isEn
      ? `# llama.cpp OpenAI-Compatible Server (${safeQuantLabel} · ${fmtCtx(ctx)} · ${isWin ? "Windows PowerShell" : effOs} · Spec: ${tax.specDecoders[specId]?.short || "OFF"})\n# Official repo: https://github.com/ggml-org/llama.cpp | GUI: LM Studio / Ollama${umaClusterNote}${squeezeHint}${ctxExtWarn}${ggufConvNote}`
      : `# llama.cpp OpenAI 호환 서버 (${safeQuantLabel} · ${fmtCtx(ctx)} · ${isWin ? "Windows PowerShell" : effOs} · Spec: ${tax.specDecoders[specId]?.short || "OFF"})\n# 공식 레포: https://github.com/ggml-org/llama.cpp | 원클릭 GUI: LM Studio / Ollama${umaClusterNote}${squeezeHint}${ctxExtWarn}${ggufConvNote}`;
    return `${header}
${isWin ? "llama-server.exe" : "llama-server"}${cont}
  -m ./${slug}-${ggufSpec}.gguf${cont}
  --ctx-size ${ctx}${cont}
  -ngl ${ngl} -fa on${kvFlags}${moeOffload}${splitFlag}${llmRpcFlag}${specFlag}${cont}
  --port 8080 --host 127.0.0.1${mmNote}`;
  }

  if (engineId === "vllm") {
    const qFlag =
      cfg.quant.fmt === "nvfp4" || cfg.quant.fmt === "nvfp4_only"
        ? " \\\n  --quantization modelopt_fp4"
        : cfg.quant.fmt === "fp8"
          ? " \\\n  --quantization fp8"
          : cfg.quant.fmt === "awq"
            ? " \\\n  --quantization awq_marlin"
            : "";
    const mxfp4Note =
      cfg.quant.fmt === "mxfp4"
        ? isEn
          ? "\n# Note: Native MXFP4 checkpoint is auto-detected from config.json (no extra --quantization flag needed)"
          : "\n# ※ 네이티브 MXFP4 모델: config.json에서 자동 감지되므로 별도 --quantization 플래그 불필요"
        : cfg.quant.fmt === "int4"
          ? isEn
            ? "\n# Note: Native INT4 QAT checkpoint (compressed-tensors / pack-quantized) is auto-detected from config.json"
            : "\n# ※ 네이티브 INT4 QAT 모델: config.json의 정수 패킹(pack-quantized) 양자화 설정이 자동 감지됩니다"
          : "";
    const kvFlag = !hasKv ? "" : kv === "FP8" ? " \\\n  --kv-cache-dtype fp8" : "";
    const isNvUma = hw.plat === "nvidia_uma";
    const effProfile = hw.profile || activePresetId(hw) || "";
    const isWinSpark = Boolean(effProfile.startsWith("rtx_spark") && isWin);
    const gpuMemUtil = isNvUma ? "0.85" : "0.90";
    const tpFlag = (!budget.isUnified || isNvUma) && !budget.isCpuOnly && gpus > 1 ? ` \\\n  --tensor-parallel-size ${gpus}` : "";
    const epFlag =
      (!budget.isUnified || isNvUma) && !budget.isCpuOnly && gpus >= 4 && inf.is_moe ? " \\\n  --enable-expert-parallel" : "";
    const umaClusterName =
      effProfile.startsWith("dgx_spark") || hw.vram === 128
        ? `${gpus}× DGX Spark`
        : `${gpus}×${hw.vram}G Blackwell UMA (${hw.ram}G)`;
    const umaNote = isNvUma
      ? isWinSpark
        ? isEn
          ? "\n# Note (RTX Spark · Windows on ARM): Run vLLM inside WSL2 CUDA / NGC container (0.85 cap prevents UMA OOM)"
          : "\n# ※ RTX Spark (Windows on ARM): vLLM은 WSL2 CUDA / NGC 컨테이너 환경 권장 (UMA OOM 방지용 0.85 상한)"
        : gpus >= 4
          ? isEn
            ? `\n# Note (${umaClusterName} cluster, up to 8 nodes): ConnectX-7 200Gb/s switch + Ray/NCCL (0.85 cap per node)`
            : `\n# ※ ${umaClusterName} 클러스터(최대 8노드): ConnectX-7 200Gb/s 스위치 + Ray/NCCL 분산 실행 (노드별 0.85 상한)`
          : gpus > 1
            ? isEn
              ? `\n# Note (${umaClusterName} cluster): ConnectX-7 200Gb/s ${gpus === 2 ? "DAC (RoCEv2)" : "switch"} + Ray/NCCL recommended (0.85 cap per node)`
              : `\n# ※ ${umaClusterName} 클러스터: ConnectX-7 200Gb/s ${gpus === 2 ? "DAC(RoCEv2)" : "스위치"} + Ray/NCCL 분산 실행 권장 (노드별 0.85 상한)`
            : isEn
              ? "\n# Note (Blackwell UMA · GB10 sm_121 / Thor): Cap --gpu-memory-utilization 0.85 to protect OS memory"
              : "\n# ※ Blackwell UMA (GB10 sm_121 / Thor): 통합메모리 OS 보호를 위해 --gpu-memory-utilization 0.85 권장"
      : "";
    // vLLM 0.20.0 official --attention-backend CLI flag guarded by MLA, FP8 KV, and platform support
    const effVllmKv = hasKv ? kv : "-";
    const attnFlag =
      attnId === "flashinfer" && vllmSupportsAttn(hw.plat, "flashinfer", row, arch, effVllmKv)
        ? " \\\n  --attention-backend FLASHINFER"
        : attnId === "fa2" && vllmSupportsAttn(hw.plat, "fa2", row, arch, effVllmKv)
          ? " \\\n  --attention-backend FLASH_ATTN"
          : "";
    let specFlag = "";
    if (specId === "mtp") specFlag = ` \\\n  --speculative-config '{"method":"mtp","num_speculative_tokens":2}'`;
    else if (specId === "dflash2")
      specFlag = ` \\\n  --speculative-config '{"method":"dflash","model":"<DFLASH2_REPO>","num_speculative_tokens":15}'`;
    else if (specId === "dspine")
      specFlag = ` \\\n  --speculative-config '{"method":"dflash","model":"<DSPINE_REPO>","num_speculative_tokens":15}'`;
    else if (specId === "dspark")
      specFlag = ` \\\n  --speculative-config '{"method":"dspark","model":"<DSPARK_REPO>","num_speculative_tokens":8}'`;
    else if (specId === "eagle3")
      specFlag = ` \\\n  --speculative-config '{"method":"eagle3","model":"<EAGLE3_REPO>","num_speculative_tokens":5}'`;
    else if (specId === "ngram")
      specFlag = ` \\\n  --speculative-config '{"method":"ngram","prompt_lookup_max":4,"num_speculative_tokens":5}'`;
    const header = isEn
      ? `# vLLM Production OpenAI API Server (${safeQuantLabel} · ${fmtCtx(ctx)})\n# Official docs: https://docs.vllm.ai/${isWin && !isWinSpark ? wslWarn : ""}${umaNote}${mxfp4Note}${ctxExtWarn}`
      : `# vLLM 프로덕션 OpenAI API 서버 (${safeQuantLabel} · ${fmtCtx(ctx)})\n# 공식 문서: https://docs.vllm.ai/${isWin && !isWinSpark ? wslWarn : ""}${umaNote}${mxfp4Note}${ctxExtWarn}`;
    return `${header}
vllm serve ${repo} \\
  --max-model-len ${ctx}${qFlag}${kvFlag}${tpFlag}${epFlag}${attnFlag}${specFlag} \\
  --gpu-memory-utilization ${gpuMemUtil} \\
  --host 127.0.0.1 --port 8000`;
  }

  if (engineId === "sglang") {
    const qFlag =
      cfg.quant.fmt === "nvfp4" || cfg.quant.fmt === "nvfp4_only"
        ? " \\\n  --quantization modelopt_fp4"
        : cfg.quant.fmt === "fp8"
          ? " \\\n  --quantization fp8"
          : cfg.quant.fmt === "awq"
            ? " \\\n  --quantization awq_marlin"
            : "";
    const mxfp4Note =
      cfg.quant.fmt === "mxfp4"
        ? isEn
          ? "\n# Note: Native MXFP4 checkpoint is auto-detected from config.json (no extra --quantization flag needed)"
          : "\n# ※ 네이티브 MXFP4 모델: config.json에서 자동 감지되므로 별도 --quantization 플래그 불필요"
        : cfg.quant.fmt === "int4"
          ? isEn
            ? "\n# Note: Native INT4 QAT checkpoint (compressed-tensors / pack-quantized) is auto-detected from config.json"
            : "\n# ※ 네이티브 INT4 QAT 모델: config.json의 정수 패킹(pack-quantized) 양자화 설정이 자동 감지됩니다"
          : "";
    const kvFlag = !hasKv ? "" : kv === "FP8" ? " \\\n  --kv-cache-dtype fp8_e5m2" : "";
    const isNvUma = hw.plat === "nvidia_uma";
    const effProfile = hw.profile || activePresetId(hw) || "";
    const umaMemFlag = isNvUma ? " \\\n  --mem-fraction-static 0.82" : "";
    const tpFlag = gpus > 1 ? ` \\\n  --tp ${gpus}` : "";
    const epFlag = (!budget.isUnified || isNvUma) && gpus >= 4 && inf.is_moe ? ` \\\n  --ep-size ${gpus}` : "";
    const umaClusterName =
      effProfile.startsWith("dgx_spark") || hw.vram === 128
        ? `${gpus}× DGX Spark`
        : `${gpus}×${hw.vram}G Blackwell UMA (${hw.ram}G)`;
    const sglUmaNote =
      isNvUma && gpus > 1
        ? isEn
          ? `\n# Note (${umaClusterName} cluster): Run with --nnodes ${gpus} --node-rank <0..${gpus - 1}> --dist-init-addr <HEAD_IP>:29500 over ConnectX-7 200Gb/s ${gpus === 2 ? "DAC (RoCEv2)" : "switch"}`
          : `\n# ※ ${umaClusterName} 클러스터: ConnectX-7 200Gb/s ${gpus === 2 ? "DAC(RoCEv2)" : "스위치"} 환경에서 각 노드에 --nnodes ${gpus} --node-rank <0..${gpus - 1}> --dist-init-addr <HEAD_IP>:29500을 지정해 분산 실행하세요`
        : "";
    const effSglKv = hasKv ? kv : "-";
    const attnFlag =
      attnId === "flashmla" && sglangSupportsAttn(hw.plat, "flashmla", row, arch, effSglKv)
        ? " \\\n  --attention-backend flashmla"
        : attnId === "fa3" && sglangSupportsAttn(hw.plat, "fa3", row, arch, effSglKv)
          ? " \\\n  --attention-backend fa3"
          : attnId === "flashinfer" && sglangSupportsAttn(hw.plat, "flashinfer", row, arch, effSglKv)
            ? " \\\n  --attention-backend flashinfer"
            : "";
    const specFlag =
      specId === "mtp"
        ? " \\\n  --speculative-algorithm NEXTN --speculative-num-steps 2"
        : specId === "eagle3"
          ? " \\\n  --speculative-algorithm EAGLE3 --speculative-draft-model-path <EAGLE3_REPO>"
          : "";
    const header = isEn
      ? `# SGLang RadixAttention High-Throughput Server (${safeQuantLabel} · ${fmtCtx(ctx)})\n# Official docs: https://docs.sglang.ai/${wslWarn}${sglUmaNote}${mxfp4Note}${ctxExtWarn}`
      : `# SGLang RadixAttention 고처리량 서버 (${safeQuantLabel} · ${fmtCtx(ctx)})\n# 공식 문서: https://docs.sglang.ai/${wslWarn}${sglUmaNote}${mxfp4Note}${ctxExtWarn}`;
    return `${header}
python3 -m sglang.launch_server \\
  --model-path ${repo} \\
  --context-length ${ctx}${qFlag}${kvFlag}${umaMemFlag}${tpFlag}${epFlag}${attnFlag}${specFlag} \\
  --port 30000 --host 127.0.0.1`;
  }

  if (engineId === "exl3") {
    const bpwTxt = cfg.quant.bpw ? `${cfg.quant.bpw.toFixed(1)}bpw` : "4.5bpw";
    const cacheModeLine = hasKv ? `\n  cache_mode: ${kv === "FP16" ? "FP16" : kv === "Q4_0" ? "Q4" : "Q8"}` : "";
    const header = isEn
      ? `# TabbyAPI (ExLlamaV3 · 16×16 Trellis ${bpwTxt})\n# Official repo: https://github.com/turboderp-org/exllamav3${ctxExtWarn}\n# config.yml snippet:`
      : `# TabbyAPI (ExLlamaV3 · 16×16 트렐리스 ${bpwTxt})\n# 공식 레포: https://github.com/turboderp-org/exllamav3${ctxExtWarn}\n# config.yml 설정:`;
    return `${header}
model:
  model_name: ${slug}-exl3-${bpwTxt}
  max_seq_len: ${ctx}${cacheModeLine}
  autosplit: ${gpus > 1 ? "true" : "false"}`;
  }

  if (engineId === "mlx") {
    const qId = cfg.quant.id;
    const qFmt = cfg.quant.fmt;
    const isFp32Only = /^fp32\b/i.test((row.prec || "").trim()) && !/\b(?:bf16|fp16)\b/i.test(row.prec || "");
    let mlxModelRef: string;
    let mlxPrecNote = "";
    if (qId === "mlx8") {
      mlxModelRef = `mlx-community/${slug}-8bit`;
    } else if (qId === "mlx6") {
      mlxModelRef = `mlx-community/${slug}-6bit`;
    } else if (qId === "mlx5") {
      mlxModelRef = `mlx-community/${slug}-5bit`;
      mlxPrecNote = isEn
        ? `\n# Note (5-bit): If no prebuilt 5-bit repo exists, convert locally via \`mlx_lm.convert --hf-path ${repo} -q --q-bits 5 --mlx-path ./${slug}-mlx5\` and pass ./${slug}-mlx5`
        : `\n# ※ 5-bit 안내: 커뮤니티 5-bit 리포가 없으면 \`mlx_lm.convert --hf-path ${repo} -q --q-bits 5 --mlx-path ./${slug}-mlx5\` 변환 후 ./${slug}-mlx5 경로를 지정하세요`;
    } else if (qId === "mlx4") {
      mlxModelRef = `mlx-community/${slug}-4bit`;
    } else if (qId === "mlx3") {
      mlxModelRef = `mlx-community/${slug}-3bit`;
    } else if (qId === "bf16" || qId === "fp16" || qFmt === "safetensors" || qFmt === "bf16") {
      if (isFp32Only) {
        mlxModelRef = `./${slug}-bf16`;
        mlxPrecNote = isEn
          ? `\n# Note (FP32→BF16): Convert FP32 source first (\`mlx_lm.convert --hf-path ${repo} --dtype bfloat16 --mlx-path ./${slug}-bf16\`) or point to your local BF16 MLX directory`
          : `\n# ※ FP32→BF16 변환: 먼저 \`mlx_lm.convert --hf-path ${repo} --dtype bfloat16 --mlx-path ./${slug}-bf16\`로 변환하거나 로컬 BF16 MLX 디렉터리를 지정하세요`;
      } else if (cfg.quantHf.isDirect) {
        mlxModelRef = repo;
        mlxPrecNote = isEn
          ? `\n# Note (BF16/FP16): Loads official HF BF16/FP16 checkpoint directly (or pass a local BF16 MLX directory)`
          : `\n# ※ BF16/FP16 원본: 공식 HF BF16/FP16 체크포인트를 직접 로드합니다(로컬 BF16 MLX 경로 지정 가능)`;
      } else {
        mlxModelRef = `./${slug}-bf16`;
        mlxPrecNote = isEn
          ? `\n# Note (BF16/FP16): Point to a local BF16/FP16 MLX checkpoint converted from ${repo}`
          : `\n# ※ BF16/FP16 안내: ${repo} 원본에서 변환한 로컬 BF16/FP16 MLX 경로를 지정하세요`;
      }
    } else if (qFmt === "mxfp4" || qFmt === "int4") {
      mlxModelRef = cfg.quantHf.isDirect ? repo : `./${slug}-${sanitizeShellToken(qFmt, "4bit")}`;
    } else {
      mlxModelRef = `./${slug}-${sanitizeShellToken(qId || qFmt || "custom", "custom")}`;
      mlxPrecNote = isEn
        ? `\n# Note: Point --model to your local ${safeQuantLabel} MLX directory`
        : `\n# ※ --model 경로에 로컬 ${safeQuantLabel} MLX 디렉터리를 지정하세요`;
    }
    if (gpus > 1) {
      const macLink = inferMacClusterLink(hw);
      if (macLink === "tb5_rdma") {
        const header = isEn
          ? `# Apple Silicon MLX Distributed Cluster (${gpus}× Mac Thunderbolt 5 RDMA · ${safeQuantLabel})\n# Official repo: https://github.com/ml-explore/mlx-lm\n# Note: Up to 4-node TB5 full-mesh + rdma_ctl enable in macOS Recovery with JACCL backend${mlxPrecNote}`
          : `# Apple Silicon MLX 분산 클러스터 (${gpus}× Mac Thunderbolt 5 RDMA · ${safeQuantLabel})\n# 공식 레포: https://github.com/ml-explore/mlx-lm\n# ※ 최대 4노드 Thunderbolt 5 풀메시 + macOS Recovery에서 rdma_ctl enable 후 JACCL 백엔드 사용${mlxPrecNote}`;
        return `${header}
mlx.launch \\
  --backend jaccl \\
  --hostfile ./tb5-hosts-${gpus}nodes.json \\
  -- ${inf.is_vlm ? "mlx_vlm.server" : "mlx_lm.server"} \\
  --model ${mlxModelRef} \\
  --host 127.0.0.1 --port 8080`;
      }
      const header = isEn
        ? `# Apple Silicon Distributed Cluster (${gpus}× Mac ${macLink === "tb4" ? "Thunderbolt 4" : "10GbE LAN"} · ${safeQuantLabel})\n# Official repo: https://github.com/ml-explore/mlx-lm | Pipeline Alt: https://github.com/exo-explore/exo\n# Note: On TB4/10GbE (non-RDMA), use MLX ring backend or exo pipeline parallelism${mlxPrecNote}`
        : `# Apple Silicon 분산 클러스터 (${gpus}× Mac ${macLink === "tb4" ? "Thunderbolt 4" : "10GbE LAN"} · ${safeQuantLabel})\n# 공식 레포: https://github.com/ml-explore/mlx-lm | 파이프라인 대안: https://github.com/exo-explore/exo\n# ※ TB4/10GbE(비-RDMA) 환경에서는 MLX ring 백엔드 또는 exo 파이프라인 분산 권장${mlxPrecNote}`;
      return `${header}
mlx.launch \\
  --backend ring \\
  --hostfile ./hosts-${gpus}nodes.json \\
  -- ${inf.is_vlm ? "mlx_vlm.server" : "mlx_lm.server"} \\
  --model ${mlxModelRef} \\
  --host 127.0.0.1 --port 8080`;
    }
    const header = isEn
      ? `# Apple Silicon MLX Server (${safeQuantLabel})\n# Official repo: https://github.com/ml-explore/mlx-lm${mlxPrecNote}`
      : `# Apple Silicon MLX 서버 (${safeQuantLabel})\n# 공식 레포: https://github.com/ml-explore/mlx-lm${mlxPrecNote}`;
    return `${header}
${inf.is_vlm ? "mlx_vlm.server" : "mlx_lm.server"} \\
  --model ${mlxModelRef} \\
  --host 127.0.0.1 --port 8080`;
  }

  if (engineId === "gufo") {
    const servedName = sanitizeShellToken(slug.slice(0, 24), "model");
    const gufoBin = isWin ? "gufo.exe" : "gufo";
    const winNote = isWin
      ? isEn
        ? "\n# Windows Native: Native AMD Ryzen AI (RDNA 3.5 UMA) binary supported"
        : "\n# Windows 네이티브: AMD Ryzen AI (RDNA 3.5 통합메모리) 네이티브 실행 지원"
      : isEn
        ? "\n# Linux Container Alt: podman run --rm --network host --device /dev/kfd --device /dev/dri --device /dev/accel/accel0 --ulimit memlock=-1 ghcr.io/gufo-org/toolboxes/gufo-runtime:latest gufo ..."
        : "\n# Linux 컨테이너 대안: podman run --rm --network host --device /dev/kfd --device /dev/dri --device /dev/accel/accel0 --ulimit memlock=-1 ghcr.io/gufo-org/toolboxes/gufo-runtime:latest gufo ...";
    const header = isEn
      ? `# Gufo — All-in-One AMD Ryzen AI UMA Engine (${safeQuantLabel} · ${fmtCtx(ctx)} · MIT · ${isWin ? "Windows PowerShell" : "Linux"})\n# Official repo: https://github.com/gufo-org/gufo${winNote}`
      : `# Gufo — AMD Ryzen AI 통합메모리 올인원 엔진 (${safeQuantLabel} · ${fmtCtx(ctx)} · MIT · ${isWin ? "Windows PowerShell" : "Linux"})\n# 공식 레포: https://github.com/gufo-org/gufo${winNote}`;
    return `${header}
${gufoBin} serve llm${cont}
  --model ${slug}${cont}
  --served-model-name ${servedName}${cont}
  --host 127.0.0.1 --port 8080`;
  }

  if (engineId === "halogen") {
    const linuxOnlyWarn = isWin
      ? isEn
        ? "\n# ⚠️ Linux-Only Notice: Halogen requires Linux + AMD Strix Halo (gfx1151) /dev/kfd passthrough (no native Windows)"
        : "\n# ⚠️ Linux 전용 안내: Halogen은 Linux + AMD Strix Halo(gfx1151) /dev/kfd 직통 환경이 필요합니다"
      : "";
    const dlEnv =
      arch?.id === "qwen4_engram_moe"
        ? "peonist-ai/halogen-qwen4-35b-a3b-ht4"
        : "peonist-ai/halogen-qwen3.8-flash-next";
    const header = isEn
      ? `# Halogen — AMD Strix Halo (gfx1151) + NPU Agent Server (${safeQuantLabel} · Halogen EULA v0.1: Free Commercial, No Modified Image Redistribution)\n# Official repo: https://github.com/peonist-ai/halogen-flash-server | Web UI: Hal0 (Apache-2.0)${linuxOnlyWarn}\n# Note: Also opens llama.cpp GGUF checkpoints directly from /models; binds 127.0.0.1:8731`
      : `# Halogen — AMD Strix Halo(gfx1151) + NPU 이기종 에이전트 서버 (${safeQuantLabel} · Halogen EULA v0.1: 상업 무료 · 수정 이미지 재배포 금지)\n# 공식 레포: https://github.com/peonist-ai/halogen-flash-server | 웹 게이트웨이: Hal0 (Apache-2.0)${linuxOnlyWarn}\n# ※ .hgn 체크포인트 외 llama.cpp GGUF 직접 오픈 지원 · 로컬호스트(127.0.0.1:8731) 바인딩`;
    return `${header}
mkdir -p ~/halogen-models
podman run --rm -p 127.0.0.1:8731:8731 \\
  --device /dev/kfd --device /dev/dri --group-add keep-groups \\
  --ipc=host --ulimit memlock=-1:-1 \\
  -e HALOGEN_DOWNLOAD=${dlEnv} \\
  -v ~/halogen-models:/models \\
  ghcr.io/peonist-ai/halogen-flash-server:0.25.0`;
  }

  if (engineId === "hipfire") {
    const rocmWslWarn = isWin
      ? isEn
        ? "\n# ⚠️ Windows Notice: Run inside WSL2 (Ubuntu) with AMD ROCm HIP"
        : "\n# ⚠️ Windows 안내: WSL2 (Ubuntu) + AMD ROCm HIP 환경에서 실행하세요"
      : "";
    const header = isEn
      ? `# hipfire — Rust + Hand-Written HIP Single Binary for AMD RDNA/CDNA (${safeQuantLabel} · Apache-2.0 / some MIT)\n# Official repo: https://github.com/warpfront/hipfire${rocmWslWarn}${ctxExtWarn}\n# Tip: Check GPU & VRAM fit first via 'hipfire doctor' and 'hipfire fit <model> --ctx ${ctx}'`
      : `# hipfire — Rust+수제 HIP 무-Python 단일 바이너리 (RDNA 우선·CDNA · ${safeQuantLabel} · Apache-2.0 / 일부 MIT)\n# 공식 레포: https://github.com/warpfront/hipfire${rocmWslWarn}${ctxExtWarn}\n# 팁: 실행 전 'hipfire doctor' 및 'hipfire fit <model> --ctx ${ctx}'로 적합도 확인 가능`;
    return `${header}
hipfire pull ${slug}
hipfire serve ${slug} --host 127.0.0.1 --port 11435`;
  }

  if (engineId === "crucible") {
    const linuxOnlyWarn = isWin
      ? isEn
        ? "\n# ⚠️ Linux-Only Notice: Crucible targets Linux + AMD Strix Halo (gfx1151) natively"
        : "\n# ⚠️ Linux 전용 안내: Crucible은 Linux + AMD Strix Halo(gfx1151) 전용입니다"
      : "";
    const alias =
      arch?.id === "qwen4_engram_moe"
        ? "qwen4"
        : arch?.id === "mistral5_nemochonk_moe"
          ? "nemochonk"
          : arch?.id === "glm53_hybrid_mhc"
            ? "glm5"
            : arch?.id === "deepseek_v4_mla_dsa"
              ? "deepseek"
              : slug;
    const header = isEn
      ? `# Crucible — AMD Strix Halo (gfx1151) EXL3 / FP8 / NVMe Tiered Engine (${safeQuantLabel} · Apache-2.0)\n# Official repo: https://github.com/jaedync/crucible-strix-halo${linuxOnlyWarn}\n# Tip: Run './crucible models' to view curated EXL3/NVMe packs (1.55–5.05 bpw · MTP/DSpark)`
      : `# Crucible — AMD Strix Halo(gfx1151) EXL3 / FP8 / NVMe 계층 엔진 (${safeQuantLabel} · Apache-2.0)\n# 공식 레포: https://github.com/jaedync/crucible-strix-halo${linuxOnlyWarn}\n# 팁: './crucible models'로 지원 EXL3/NVMe 팩(1.55~5.05bpw · MTP/DSpark) 확인 후 서빙`;
    return `${header}
./crucible serve ${alias} \\
  --host 127.0.0.1 --port 8790`;
  }

  if (engineId === "caldera") {
    const bin = isWin ? ".\\build\\bin\\basalt.exe" : "./build/bin/basalt";
    const modelPath = isWin ? `models\\${slug}.caldera` : `models/${slug}.caldera`;
    const header = isEn
      ? `# Caldera — Native AMD ROCm/HIP Port of Basalt (RDNA 2/3/3.5/4 · ${safeQuantLabel} · MIT · ${isWin ? "Windows PowerShell" : "Linux"})\n# Official repo: https://github.com/yassinsolim/caldera | Packs: https://huggingface.co/collections/yassinsolim/caldera-models\n# Note: Download calibrated NVFP4/STQ .caldera pack first (native Windows & Linux single binary)`
      : `# Caldera — Basalt 네이티브 AMD HIP/ROCm 포트 (RDNA 2/3/3.5/4 · ${safeQuantLabel} · MIT · ${isWin ? "Windows PowerShell" : "Linux"})\n# 공식 레포: https://github.com/yassinsolim/caldera | 모델 팩: https://huggingface.co/collections/yassinsolim/caldera-models\n# ※ .caldera(NVFP4/STQ) 팩 다운로드 후 실행 · Windows/Linux 네이티브 단일 바이너리 및 내장 Web UI 제공`;
    return `${header}
${bin} serve${cont}
  ${modelPath}${cont}
  --host 127.0.0.1 --port 8080`;
  }

  if (engineId === "hipengine") {
    const linuxOnlyWarn = isWin
      ? isEn
        ? "\n# ⚠️ Linux-Only Notice: hipEngine requires Linux + AMD ROCm (RDNA 3 gfx1100 / Strix Halo gfx1151)"
        : "\n# ⚠️ Linux 전용 안내: hipEngine은 Linux + AMD ROCm(RDNA 3 gfx1100 / Strix Halo gfx1151) 전용입니다"
      : "";
    const modelArg = cfg.quant.fmt === "gguf" || cfg.quant.fmt === "gguf_fixed" ? `./${slug}-${ggufSpec}.gguf` : repo;
    const header = isEn
      ? `# hipEngine — Torch-Free Hand-Written HIP Server (${safeQuantLabel} · ⚠️ AGPL-3.0 License)\n# Official repo: https://github.com/shisa-ai/hipEngine${linuxOnlyWarn}\n# Notice (AGPL-3.0): Network-served modifications require source disclosure. Install: pip install hipengine`
      : `# hipEngine — 무-PyTorch 수제 HIP 서버 (${safeQuantLabel} · ⚠️ AGPL-3.0 라이선스)\n# 공식 레포: https://github.com/shisa-ai/hipEngine${linuxOnlyWarn}\n# ※ AGPL-3.0 주의: 수정 후 네트워크 서비스 제공 시 소스 공개 의무 · 설치: pip install hipengine`;
    return `${header}
hipengine serve \\
  --model ${modelArg} \\
  --served-model-name ${slug} \\
  --host 127.0.0.1 --port 8000`;
  }

  if (engineId === "radiance") {
    const tpFlag = !budget.isUnified && gpus > 1 ? ` \\\n  --tp ${gpus}` : "";
    const kvFlag = !hasKv ? "" : kv === "FP8" ? " \\\n  --kv-cache-dtype fp8" : "";
    const offloadFlags =
      isOffload && inf.is_moe ? " \\\n  --placement expert_tiered --weights-disk-tier" : "";
    const linuxOnlyWarn = isWin
      ? isEn
        ? "\n# ⚠️ Linux-Only Notice: Radiance targets Linux + AMD RDNA4 (gfx1200/1201) with libr4d plugins"
        : "\n# ⚠️ Linux 전용 안내: Radiance는 Linux + AMD RDNA4(gfx1200/1201) libr4d 플러그인 전용입니다"
      : "";
    const header = isEn
      ? `# Radiance — AMD RDNA4 (gfx1200/1201 · R9700) libr4d Plugin Server (${safeQuantLabel} · Apache-2.0)\n# Mirror repo: https://github.com/AndrzejukPawel/radiance (⚠️ Upstream Codeberg access restrictions & mirror stale since 2026-10)${linuxOnlyWarn}${ctxExtWarn}\n# Note: Convert HF checkpoint via rad-convert into .rad container first`
      : `# Radiance — AMD RDNA4(gfx1200/1201 · R9700) libr4d 플러그인 서버 (${safeQuantLabel} · Apache-2.0)\n# 미러 레포: https://github.com/AndrzejukPawel/radiance (⚠️ 원 Codeberg 접근 제한 이력 · 미러 2026-10 이후 정체 주의)${linuxOnlyWarn}${ctxExtWarn}\n# ※ rad-convert로 .rad 컨테이너 변환 후 실행`;
    return `${header}
export RADIANCE_HOME=$PWD/build/radiance_home
build/bin/radiance \\
  --model /srv/models/rad/${slug}.rad \\
  --max-model-len ${ctx}${tpFlag}${kvFlag}${offloadFlags} \\
  --host 127.0.0.1 --port 8000`;
  }

  if (engineId === "comfyui") {
    const isVid = inf.role === "vid_dit" || inf.role === "vid_avatar" || inf.role === "world_model";
    // ComfyUI v0.50+ compatible flags with local 1-device VRAM threshold, verified SageAttention CLI only & prereq/fallback disclosure
    const mediaScope = analyzeMediaMultiScope(cfg.quant.wGb, inf.te_gb || 0, inf.role, hw, engineId, locale, inf.bf16_eq_gb, cfg.quant.label);
    const effBudget = mediaScope.kind === "local_single_device" ? mediaScope.singleBudget : mediaScope.budget;
    const mediaPlace = mediaScope.kind === "local_single_device" ? mediaScope.singlePlace : mediaScope.place;
    const isCpuMedia = effBudget.isCpuOnly;
    const isMediaSwapOrOver = !isCpuMedia && (mediaPlace.swapTrafficGb > 1e-4 || mediaPlace.ssdSpillGb > 1e-4);
    const vFlag = isCpuMedia
      ? "--cpu"
      : isMediaSwapOrOver
        ? "--lowvram"
        : (effBudget.vramTotal || 24) >= 32
          ? "--highvram"
          : "";
    const vFlagPart = vFlag ? ` ${vFlag}` : "";
    const useSageAttn = !isCpuMedia && attnId === "sage_attn";
    const attnFlag = useSageAttn ? " --use-sage-attention" : "";
    const attnPrereqEn = useSageAttn
      ? "\n# Prerequisite: --use-sage-attention requires extra package `pip install sageattention` (not in ComfyUI requirements.txt; startup aborts if missing).\n# Fallback (no extra pkg): omit --use-sage-attention or pick Auto in Tab ④ for ComfyUI default auto-selected attention (1.00× baseline)."
      : !isCpuMedia
        ? "\n# Attention: ComfyUI default auto-selected attention (no SageAttention flag or extra package · 1.00× estimate baseline; backend depends on device/runtime)."
        : "";
    const attnPrereqKo = useSageAttn
      ? "\n# 사전 요구사항: --use-sage-attention은 별도 패키지(`pip install sageattention`)가 필요합니다(ComfyUI 기본 requirements.txt 미포함 · 미설치 시 기동 중단).\n# 대체 실행(별도 패키지 없음): --use-sage-attention을 빼거나 ④ 탭에서 Auto를 선택하면 ComfyUI 기본 자동 선택 어텐션(1.00× 기준)으로 실행됩니다."
      : !isCpuMedia
        ? "\n# 어텐션: ComfyUI 기본 자동 선택 어텐션(SageAttention 옵션·별도 패키지 불필요 · 추정 배수 1.00× 기준 · 실제 백엔드는 장치/환경별 자동 결정)."
        : "";
    const loaderTip =
      cfg.quant.fmt === "gguf" || cfg.quant.fmt === "gguf_fixed"
        ? "UnetLoaderGGUF (ComfyUI-GGUF)"
        : cfg.quant.fmt === "fp8"
          ? "UNETLoader (weight_dtype: fp8_e4m3fn)"
          : cfg.quant.fmt === "nvfp4" || cfg.quant.fmt === "nvfp4_only"
            ? "UNETLoader (nvfp4)"
            : "UNETLoader (bf16)";
    const launchTitleEn = mediaScope.isVirtualPooled
      ? `# ComfyUI Virtual Pooled Launch Reference (${safeModel} · ${safeQuantLabel} · External ${mediaScope.isUnified ? "Distributed Backend" : "Multi-GPU Extension"} Required)`
      : `# ComfyUI Recommended Launch (${safeModel} · ${safeQuantLabel})`;
    const launchTitleKo = mediaScope.isVirtualPooled
      ? `# ComfyUI 가상 합산 실행 예시 (${safeModel} · ${safeQuantLabel} · 별도 ${mediaScope.isUnified ? "분산 백엔드" : "다중 GPU 확장"} 전제)`
      : `# ComfyUI 권장 실행 설정 (${safeModel} · ${safeQuantLabel})`;
    const modeTipEn = isCpuMedia
      ? "# - CPU-only mode (--cpu): No GPU VRAM/BlockSwap — keep resolution & step count minimal (4–8 step Distill LoRA recommended)"
      : isMediaSwapOrOver && isVid
        ? "# - Extreme memory saving: BlockSwap (15–20 blocks) + Tiled 3D VAE + TeaCache + 4–8 step Distill LoRA"
        : isVid
          ? useSageAttn
            ? "# - Acceleration: SageAttention (extra pkg) + TeaCache + Distill LoRA (Sheet 3)"
            : "# - Acceleration: ComfyUI default auto-selected attention (1.00×) + Distill LoRA (Sheet 3; install sageattention for SageAttention)"
          : "# - Enable Tiled VAE to avoid high-res OOM";
    const modeTipKo = isCpuMedia
      ? "# - CPU 전용 모드(--cpu): GPU VRAM/BlockSwap 미사용 — 저해상도·최소 스텝(4~8스텝 Distill LoRA) 권장"
      : isMediaSwapOrOver && isVid
        ? "# - 극한 메모리 절약: BlockSwap(15~20 blocks) + Tiled 3D VAE + TeaCache + 4~8스텝 Distill LoRA"
        : isVid
          ? useSageAttn
            ? "# - 고속 가속: SageAttention(별도 패키지) + TeaCache + 가속 LoRA(3번 탭)"
            : "# - 고속 가속: ComfyUI 기본 자동 선택 어텐션(1.00×) + 가속 LoRA(3번 탭 · SageAttention 사용 시 별도 패키지 설치)"
          : "# - Tiled VAE 활성화로 고해상도 OOM 방지";
    if (isEn) {
      return `${launchTitleEn}
# Official repo: https://github.com/comfyanonymous/ComfyUI
# HF source repo: https://huggingface.co/${repo}${attnPrereqEn}
python main.py${vFlagPart}${attnFlag} --listen 127.0.0.1 --port 8188

# Key workflow node tips:
# - DiT Loader: ${loaderTip}
${(inf.te_gb || 0) > 0 ? "# - Text Encoder: Use sequential CPU/RAM offload or GGUF Q4–Q8 loader" : "# - Single unified pipeline load"}
${modeTipEn}`;
    }
    return `${launchTitleKo}
# 공식 레포: https://github.com/comfyanonymous/ComfyUI
# HF 원본 레포: https://huggingface.co/${repo}${attnPrereqKo}
python main.py${vFlagPart}${attnFlag} --listen 127.0.0.1 --port 8188

# 워크플로우 핵심 노드 팁:
# - DiT 로더: ${loaderTip}
${(inf.te_gb || 0) > 0 ? "# - 텍스트 인코더: CPU/RAM 순차 오프로드 또는 GGUF Q4~Q8 로더 사용" : "# - 단일 통합 파이프라인 로드"}
${modeTipKo}`;
  }

  return isEn
    ? `# ${safeModel} local download\nhuggingface-cli download ${repo} --local-dir ./models/${slug}`
    : `# ${safeModel} 로컬 실행\nhuggingface-cli download ${repo} --local-dir ./models/${slug}`;
}

export function buildWorkbenchCommands(
  row: CatalogRow,
  cfg: WorkbenchConfig,
  perf: PerfResult | null,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): CliCommand[] {
  const isEn = locale === "en";
  const inf = row.inf;
  const safeModel = sanitizeShellComment(row.model);
  const safeQuantLabel = sanitizeShellComment(cfg.quant.label);

  if (cfg.engineBlocked) {
    return [
      {
        id: "blocked",
        kind: "download",
        name: isEn ? "⛔ Platform Unsupported" : "⛔ 실행 불가 (플랫폼 미지원)",
        code: buildBlockedNotice(safeModel, safeQuantLabel, cfg.engineBlockedReason, locale),
      },
    ];
  }

  const cmds: CliCommand[] = [];
  const primaryEng = cfg.engineId;
  const engName = tax.engines[primaryEng]?.name || primaryEng;
  const hfHint =
    cfg.quantHf && !cfg.quantHf.isDirect
      ? isEn
        ? `# 🔎 Search HF for ${safeQuantLabel} derivative: ${cfg.quantHf.url}\n`
        : `# 🔎 ${safeQuantLabel} 파생본 HF 검색: ${cfg.quantHf.url}\n`
      : "";

  cmds.push({
    id: primaryEng,
    engineId: primaryEng,
    kind: "cli",
    name: isEn ? `Selected Engine: ${engName}` : `선택 엔진: ${engName}`,
    code: hfHint + buildSingleEngineCmd(primaryEng, row, cfg, perf, tax, locale),
  });

  if (isLlmRole(inf.role)) {
    const rawCompat =
      cfg.quantCompatEngines.length > 0
        ? cfg.quantCompatEngines
        : cfg.arch?.customEngines || ["llamacpp", "vllm"];
    const multiHw = cfg.simHw;
    const multiBudget = getHwBudget(multiHw, locale);
    const preferDistAlts =
      (multiHw.gpus || 1) > 1 &&
      !multiBudget.isCpuOnly &&
      !engineSupportsDistributedCli(primaryEng, multiBudget.isUnified);
    const compat = preferDistAlts
      ? [
          ...rawCompat.filter((eid) => engineSupportsDistributedCli(eid, multiBudget.isUnified)),
          ...rawCompat.filter((eid) => !engineSupportsDistributedCli(eid, multiBudget.isUnified)),
        ]
      : rawCompat;
    for (const eid of compat) {
      if (eid === primaryEng || cmds.length >= 4) continue;
      const e = tax.engines[eid];
      if (!e) continue;
      cmds.push({
        id: eid,
        engineId: eid,
        kind: "cli",
        name: isEn ? `Compatible Alt: ${e.name}` : `호환 대안: ${e.name}`,
        code: hfHint + buildSingleEngineCmd(eid, row, cfg, perf, tax, locale),
      });
    }
  } else if (inf.role === "rag_embed" || inf.role === "rag_rerank") {
    const repo = getRepoId(row);
    const slug = sanitizeShellToken(row.slug || row.model, "model");
    const isRr = inf.role === "rag_rerank";
    const ragHw = cfg.simHw || { plat: "ada" as const, vram: 24, gpus: 1, ram: 64, ctx: 8192, mode: "balanced" as const };
    const ragBudget = getHwBudget(ragHw, locale);
    // P2 +: Reuse exact calcNonLlmPlacement order so perf vs perf=null never diverge on IEEE-754 boundaries
    const ragPlace = calcNonLlmPlacement(cfg.quant.wGb, ragBudget, inf.role);
    const ragRamOffGb = perf ? perf.ramOffloadGb : ragPlace.ramOffloadGb;
    const isRagOffload = ragPlace.gpuCanHost && ragRamOffGb > 1e-4;
    const ragNodes = Math.max(1, Math.round(ragHw.gpus || 1));
    const singleNodeBudget = getSingleNodeHwBudget(ragHw, locale);
    const ragMultiNode = needsRagMultiNodeSplit(cfg.quant.wGb, ragHw, ragBudget, inf.role, locale);
    if (primaryEng === "llamacpp" || cfg.quant.fmt === "gguf") {
      const ggufSpec = ggufTagFromQuant(cfg.quant.id, cfg.quant.fmt, cfg.quant.label, inf.max_native);
      const effOs = getEffectiveOs(ragHw);
      const isWin = effOs === "windows";
      const ragBin = isWin ? "llama-server.exe" : "llama-server";
      const ragRpcBin = isWin ? "ggml-rpc-server.exe" : "ggml-rpc-server";
      const ragModeFlag = isRr ? "--reranking" : "--embedding";
      // Use default --load-mode auto; emit --rpc peers with official ggml-rpc-server (-DGGML_RPC=ON) & trusted-LAN <peer-ip> binding (never 0.0.0.0)
      const ragNglFlag = !ragPlace.gpuCanHost ? "-ngl 0" : isRagOffload ? "-ngl auto" : "-ngl 99";
      const needsRpcCluster = ragBudget.isUnified && ragMultiNode;
      const rpcPeers = needsRpcCluster
        ? Array.from({ length: ragNodes - 1 }, (_, i) => `<peer${i + 1}>:50052`).join(",")
        : "";
      const ragRpcFlag = needsRpcCluster ? ` --rpc ${rpcPeers}` : "";
      const ragRpcNote = needsRpcCluster
        ? isEn
          ? `\n# Note (${ragNodes}-node cluster · exceeds single-node usable ~${singleNodeBudget.usableVram.toFixed(1)} GB): Requires llama.cpp built with -DGGML_RPC=ON on host and all peers. On an isolated trusted LAN/TB5 network only (firewall-restricted; never expose publicly), start '${ragRpcBin} -H <peer-ip> -p 50052' on each of the other ${ragNodes - 1} node(s), then replace <peer1..${ragNodes - 1}> with those trusted peer IPs`
          : `\n# ※ ${ragNodes}노드 분산 실행 필수(단일 노드 가용 ~${singleNodeBudget.usableVram.toFixed(1)} GB 초과): 주 노드와 피어 모두 -DGGML_RPC=ON으로 빌드한 llama.cpp가 필요합니다. 격리된 신뢰망(LAN/TB5·방화벽 제한·공개망 노출 금지)에서만 나머지 ${ragNodes - 1}대 노드에 '${ragRpcBin} -H <peer-ip> -p 50052'를 먼저 기동한 뒤 <peer1..${ragNodes - 1}>을 각 피어 전용 IP로 치환하세요`
        : "";
      const ragOffloadNote =
        !ragPlace.gpuCanHost && !ragBudget.isCpuOnly
          ? isEn
            ? `\n# Note (CPU Fallback): Usable VRAM (~${ragBudget.usableVram.toFixed(1)} GB) is below GPU buffer floor (${ragPlace.workBufGb === 0 ? 0.5 : ragPlace.workBufGb.toFixed(1)} GB); running on CPU (-ngl 0)`
            : `\n# ※ CPU 전환 안내: 가용 VRAM(~${ragBudget.usableVram.toFixed(1)} GB)이 GPU 작업 버퍼(0.5 GB) 이하이므로 CPU(-ngl 0)로 실행합니다`
          : ragPlace.gpuCanHost && isRagOffload
            ? inf.is_moe
              ? isEn
                ? `\n# Note (Hybrid RAM Offload · MoE): Uses -ngl auto (llama.cpp auto-fit for ~${ragBudget.usableVram.toFixed(1)} GB usable VRAM); for manual expert offload use -ngl 99 -ot ".ffn_.*_exps.=CPU" (do not combine -ot with -ngl auto)`
                : `\n# ※ RAM 오프로드 안내(MoE): 가용 VRAM(~${ragBudget.usableVram.toFixed(1)} GB)에 맞춰 -ngl auto 자동 배치를 사용합니다(수동 MoE 전문가 고정 시 -ngl auto 대신 -ngl 99 -ot ".ffn_.*_exps.=CPU" 단독 사용)`
              : isEn
                ? `\n# Note (Hybrid RAM Offload): Uses -ngl auto (llama.cpp auto-fit for ~${ragBudget.usableVram.toFixed(1)} GB usable VRAM); adjust -ngl <layers> manually on older builds`
                : `\n# ※ RAM 오프로드 안내: 가용 VRAM(~${ragBudget.usableVram.toFixed(1)} GB)에 맞춰 -ngl auto 자동 레이어 배치를 사용합니다(구버전은 -ngl <층수> 수동 조정)`
            : "";
      const ragGgufConvNote =
        cfg.quant.fmt === "safetensors" || cfg.quant.fmt === "bf16"
          ? isEn
            ? `\n# Note: Convert HF checkpoint (${safeQuantLabel}) to matching GGUF or point to your local ${ggufSpec} GGUF file`
            : `\n# ※ HF 원본(${safeQuantLabel})을 동일 정밀도 GGUF로 변환하거나 로컬 ${ggufSpec} GGUF 파일 경로를 지정하세요`
          : "";
      cmds[0] = {
        id: "llamacpp",
        engineId: "llamacpp",
        kind: "cli",
        name: isEn
          ? `Primary: llama.cpp (GGUF ${isRr ? "Reranker" : "Embedding"}${needsRpcCluster ? " · RPC Cluster" : ""})`
          : `1순위: llama.cpp (GGUF ${isRr ? "리랭커" : "임베딩"}${needsRpcCluster ? " · RPC 분산" : ""})`,
        code: `${hfHint}${
          isEn
            ? `# llama.cpp ${isRr ? "Reranker" : "Embedding"} Server (${safeQuantLabel})\n# Official repo: https://github.com/ggml-org/llama.cpp${ragGgufConvNote}${ragRpcNote}${ragOffloadNote}\n${ragBin} -m ./${slug}-${ggufSpec}.gguf ${ragModeFlag} ${ragNglFlag}${ragRpcFlag} --host 127.0.0.1 --port 8081`
            : `# llama.cpp ${isRr ? "리랭커" : "임베딩"} 서버 (${safeQuantLabel})\n# 공식 레포: https://github.com/ggml-org/llama.cpp${ragGgufConvNote}${ragRpcNote}${ragOffloadNote}\n${ragBin} -m ./${slug}-${ggufSpec}.gguf ${ragModeFlag} ${ragNglFlag}${ragRpcFlag} --host 127.0.0.1 --port 8081`
        }`,
      };
    } else {
      // Official Qwen3/Qwen3-VL classification overrides + multi-GPU/multi-node parallelism & CPU offload flags when required
      const isOrigQwen3TextReranker = isRr && /^Qwen\/Qwen3-Reranker-/i.test(repo);
      const isOrigQwen3VlReranker = isRr && /^Qwen\/Qwen3-VL-Reranker-/i.test(repo);
      const qwen3OverrideFlag = isOrigQwen3TextReranker
        ? ` --hf-overrides '{"architectures":["Qwen3ForSequenceClassification"],"classifier_from_token":["no","yes"],"is_original_qwen3_reranker":true}'`
        : isOrigQwen3VlReranker
          ? ` --hf-overrides '{"architectures":["Qwen3VLForSequenceClassification"],"classifier_from_token":["no","yes"],"is_original_qwen3_reranker":true}'`
          : "";
      const isNvUma = ragHw.plat === "nvidia_uma";
      const needsMultiGpu = (!ragBudget.isUnified || isNvUma) && ragMultiNode;
      const isPow2Gpus = (ragNodes & (ragNodes - 1)) === 0;
      const ragParallelFlag = needsMultiGpu
        ? isPow2Gpus
          ? ` --tensor-parallel-size ${ragNodes}`
          : ` --pipeline-parallel-size ${ragNodes}`
        : "";
      const ragMultiNodeRayFlag = isNvUma && needsMultiGpu ? " --distributed-executor-backend ray --gpu-memory-utilization 0.85" : "";
      const activeGpus = needsMultiGpu ? ragNodes : 1;
      const ragCpuOffloadFlag = isRagOffload ? ` --cpu-offload-gb ${Math.max(1, Math.ceil(ragRamOffGb / activeGpus))}` : "";
      const ragDistNoteEn = needsMultiGpu
        ? isNvUma
          ? `\n# Multi-Node NVIDIA UMA (${ragNodes} nodes · exceeds single-node usable ~${singleNodeBudget.usableVram.toFixed(1)} GB): Pre-start a Ray cluster across all ${ragNodes} nodes (ConnectX-7 RDMA / NCCL) before running`
          : isPow2Gpus
            ? `\n# Multi-GPU (${ragNodes} GPUs): Uses --tensor-parallel-size ${ragNodes} (switch to --pipeline-parallel-size ${ragNodes} if attention head count is not divisible by ${ragNodes})`
            : `\n# Multi-GPU (${ragNodes} GPUs): Uses --pipeline-parallel-size ${ragNodes} (avoids non-power-of-two attention-head divisibility limits)`
        : "";
      const ragDistNoteKo = needsMultiGpu
        ? isNvUma
          ? `\n# 다중 노드 NVIDIA UMA (${ragNodes}노드 · 단일 노드 가용 ~${singleNodeBudget.usableVram.toFixed(1)} GB 초과): ${ragNodes}노드 간 Ray 클러스터(ConnectX-7 RDMA / NCCL)를 먼저 구성한 뒤 실행하세요`
          : isPow2Gpus
            ? `\n# 다중 GPU (${ragNodes}장): --tensor-parallel-size ${ragNodes} 분할 적용 (어텐션 헤드 수가 ${ragNodes}로 나누어떨어지지 않으면 --pipeline-parallel-size ${ragNodes} 사용)`
            : `\n# 다중 GPU (${ragNodes}장): 비-2의 거듭제곱 장수이므로 헤드 약수 제약을 피하기 위해 --pipeline-parallel-size ${ragNodes} 적용`
        : "";
      const ragOffloadVllmNoteEn = isRagOffload
        ? `\n# Note (CPU Offload): Adds --cpu-offload-gb ${Math.max(1, Math.ceil(ragRamOffGb / activeGpus))} per GPU (~${ragRamOffGb.toFixed(1)} GB total RAM offload; for consumer RAM offload, llama.cpp GGUF is recommended)`
        : "";
      const ragOffloadVllmNoteKo = isRagOffload
        ? `\n# ※ CPU 오프로드: GPU당 --cpu-offload-gb ${Math.max(1, Math.ceil(ragRamOffGb / activeGpus))} 적용 (총 RAM 오프로드 ~${ragRamOffGb.toFixed(1)} GB · 소비자 PC 오프로드는 llama.cpp GGUF 권장)`
        : "";
      const vllmNoteEn = isOrigQwen3TextReranker
        ? "# vLLM (v0.12+ / v0.35+, original Qwen3-Reranker sequence-classification override; optionally pass --chat-template <qwen3_reranker.jinja> per vLLM docs)"
        : isOrigQwen3VlReranker
          ? "# vLLM (v0.12+ / v0.35+, original Qwen3-VL-Reranker sequence-classification override; pass --chat-template <qwen3_vl_reranker.jinja> for multimodal /score & /v1/rerank)"
          : isRr
            ? "# vLLM (v0.12+ / v0.35+, pooling runner for reranking — check model card for --convert classify / --hf-overrides if required)"
            : "# vLLM (v0.12+ / v0.35+, pooling runner for embeddings)";
      const vllmNoteKo = isOrigQwen3TextReranker
        ? "# vLLM (v0.12+ / v0.35+ 원본 Qwen3-Reranker 분류 오버라이드 적용 · 필요 시 공식 --chat-template <qwen3_reranker.jinja> 병기)"
        : isOrigQwen3VlReranker
          ? "# vLLM (v0.12+ / v0.35+ 원본 Qwen3-VL-Reranker 분류 오버라이드 적용 · 멀티모달 /score·/v1/rerank 시 공식 --chat-template <qwen3_vl_reranker.jinja> 병기)"
          : isRr
            ? "# vLLM (v0.12+ / v0.35+ 리랭킹 풀링 실행기 · 판본별 필요 시 모델 카드의 --convert classify / --hf-overrides 확인)"
            : "# vLLM (v0.12+ / v0.35+ 임베딩 풀링 실행기)";
      const vllmLine = `vllm serve ${repo} --runner pooling${qwen3OverrideFlag}${ragParallelFlag}${ragMultiNodeRayFlag}${ragCpuOffloadFlag} --host 127.0.0.1 --port 8081`;
      if (needsMultiGpu || isRagOffload) {
        // Multi-GPU/node sharding or CPU offload requires vLLM (single-GPU TEI router cannot shard across GPUs/nodes or offload weights to host RAM)
        cmds[0] = {
          id: "vllm",
          engineId: "vllm",
          kind: "cli",
          name: isEn
            ? `Primary: vLLM (${needsMultiGpu ? (isNvUma ? "Multi-Node Ray" : "Multi-GPU") : "CPU Offload"})`
            : `1순위: vLLM (${needsMultiGpu ? (isNvUma ? "다중 노드 Ray" : "다중 GPU 분할") : "CPU 오프로드"})`,
          code: isEn
            ? `${vllmNoteEn} (${safeQuantLabel})${ragDistNoteEn}${ragOffloadVllmNoteEn}\n${vllmLine}`
            : `${vllmNoteKo} (${safeQuantLabel})${ragDistNoteKo}${ragOffloadVllmNoteKo}\n${vllmLine}`,
        };
      } else {
        cmds[0] = {
          id: "tei",
          engineId: "vllm",
          kind: "cli",
          name: isEn ? "Primary: TEI / vLLM" : "1순위: TEI / vLLM",
          code: isEn
            ? `# Hugging Face Text Embeddings Inference (TEI) or vLLM (${safeQuantLabel})\ntext-embeddings-router --model-id ${repo} --hostname 127.0.0.1 --port 8081 --dtype float16\n\n# Or ${vllmNoteEn.slice(2)}\n${vllmLine}`
            : `# Hugging Face Text Embeddings Inference (TEI) 또는 vLLM (${safeQuantLabel})\ntext-embeddings-router --model-id ${repo} --hostname 127.0.0.1 --port 8081 --dtype float16\n\n# 또는 ${vllmNoteKo.slice(2)}\n${vllmLine}`,
        };
      }
    }
  } else if (isAudioRole(inf.role) && inf.role !== "audio_omni") {
    const repo = getRepoId(row);
    const slug = sanitizeShellToken(row.slug || row.model, "model");
    const isAudioSep =
      inf.role === "audio_sep" ||
      /음원\s*분리|source\s*separation|sam-audio/i.test(`${row.model} ${row.sub || ""} ${row.note || ""}`);
    const isCompanionTalker = /\btalker\b/i.test(row.model || "") || /필수\s*동반/i.test(row.note || "");
    const isAbcScore = /\bABC\b|악보|심볼릭/i.test(`${row.model} ${row.sub || ""} ${row.note || ""}`);
    const roleHint = isEn
      ? isAudioSep
        ? "Universal Audio Source Separation (SAM-Audio · official Python pipeline)"
        : isCompanionTalker
          ? "Companion Speech Codec Talker module (pair with base S2S model · official Python pipeline)"
          : isAbcScore
            ? "Symbolic ABC Music Score Generation (official Python CLI)"
            : inf.role === "audio_asr"
              ? "Speech Recognition (ASR · faster-whisper / transformers pipeline)"
              : inf.role === "audio_tts" || inf.role === "audio_vc"
                ? "Speech Synthesis (TTS/VC · official Python inference script)"
                : inf.role === "audio_sfx"
                  ? "SFX / Video-to-Audio Foley Generation (Diffusers / official Audio CLI)"
                  : inf.role === "audio_music"
                    ? "Music Generation (Diffusers / official Audio CLI)"
                    : "Speech-to-Speech (S2S · official Python server)"
      : isAudioSep
        ? "범용 음원 분리(SAM-Audio · 공식 Python 추론 파이프라인)"
        : isCompanionTalker
          ? "필수 동반 음성 코덱 Talker 모듈(본체 S2S 모델과 병행 · 공식 Python 파이프라인)"
          : isAbcScore
            ? "ABC 심볼릭 악보 생성(공식 Python CLI)"
            : inf.role === "audio_asr"
              ? "음성 인식(ASR · faster-whisper / transformers pipeline)"
              : inf.role === "audio_tts" || inf.role === "audio_vc"
                ? "음성 합성(TTS/VC · 공식 Python 추론 스크립트)"
                : inf.role === "audio_sfx"
                  ? "효과음·V2A/Foley 생성(Diffusers / 공식 Audio CLI)"
                  : inf.role === "audio_music"
                    ? "음악 생성(Diffusers / 공식 Audio CLI)"
                    : "음성 대화(S2S · 공식 Python 서버)";
    const roleTag = isAudioSep ? "SEP" : isCompanionTalker ? "TALKER" : inf.role.replace("audio_", "").toUpperCase();
    const quantPipeNote =
      cfg.quant.fmt === "gguf"
        ? isEn
          ? `\n# Note: Selected target is ${safeQuantLabel}; apply INT8/GGUF quantization or runtime conversion supported by the official pipeline`
          : `\n# ※ 선택 정밀도(${safeQuantLabel}): 공식 파이프라인이 지원하는 INT8/GGUF 양자화 또는 변환본을 적용하세요`
        : "";
    const nonLlmBudget = getHwBudget(cfg.simHw, locale);
    const nonLlmSpill = calcNonLlmPlacement(cfg.quant.wGb, nonLlmBudget, inf.role).ssdSpillGb;
    const nonLlmOverNote =
      nonLlmSpill > 1e-4
        ? isEn
          ? `\n# ⚠️ Memory Limit Exceeded (+${fmtSpillDecimal(nonLlmSpill)} over usable memory): Model weights exceed this hardware's usable physical pool — pick a smaller quant or larger-memory rig`
          : `\n# ⚠️ 물리 메모리 한도 초과 (가용 메모리 대비 +${fmtSpillDecimal(nonLlmSpill)} 초과): 모델 가중치가 현재 장비의 가용 물리 메모리를 초과합니다 — 하위 양자화 또는 상위 메모리 장비를 선택하세요`
        : "";
    cmds[0] = {
      id: "audio_hf",
      kind: "download",
      name: `${isEn ? "Primary" : "1순위"}: Python / Audio (${roleTag})`,
      code: isEn
        ? `# ${safeModel} — ${roleHint} (${safeQuantLabel})${nonLlmOverNote}\nhuggingface-cli download ${repo} --local-dir ./models/${slug}\n# Refer to official inference pipeline: https://huggingface.co/${repo}${quantPipeNote}`
        : `# ${safeModel} — ${roleHint} (${safeQuantLabel})${nonLlmOverNote}\nhuggingface-cli download ${repo} --local-dir ./models/${slug}\n# 모델별 공식 실행 파이프라인 참조: https://huggingface.co/${repo}${quantPipeNote}`,
    };
  } else if (inf.role === "gen_3d" || inf.role === "vision_geo" || inf.role === "bio_science") {
    const repo = getRepoId(row);
    const slug = sanitizeShellToken(row.slug || row.model, "model");
    const nonLlmBudget = getHwBudget(cfg.simHw, locale);
    const nonLlmSpill = calcNonLlmPlacement(cfg.quant.wGb, nonLlmBudget, inf.role).ssdSpillGb;
    const nonLlmOverNote =
      nonLlmSpill > 1e-4
        ? isEn
          ? `\n# ⚠️ Memory Limit Exceeded (+${fmtSpillDecimal(nonLlmSpill)} over usable memory): Model weights exceed this hardware's usable physical pool — pick a smaller quant or larger-memory rig`
          : `\n# ⚠️ 물리 메모리 한도 초과 (가용 메모리 대비 +${fmtSpillDecimal(nonLlmSpill)} 초과): 모델 가중치가 현재 장비의 가용 물리 메모리를 초과합니다 — 하위 양자화 또는 상위 메모리 장비를 선택하세요`
        : "";
    const quantPipeNote =
      cfg.quant.fmt === "gguf"
        ? isEn
          ? `\n# Note: Selected target is ${safeQuantLabel}; apply INT8/GGUF quantization or runtime conversion supported by the official pipeline`
          : `\n# ※ 선택 정밀도(${safeQuantLabel}): 공식 파이프라인이 지원하는 INT8/GGUF 양자화 또는 변환본을 적용하세요`
        : "";
    cmds[0] = {
      id: "python_hf",
      kind: "download",
      name: isEn
        ? inf.role === "gen_3d"
          ? "Primary: Python / Diffusers 3D"
          : inf.role === "bio_science"
            ? "Primary: Python / Bio CLI"
            : "Primary: PyTorch / Transformers"
        : inf.role === "gen_3d"
          ? "1순위: Python / Diffusers 3D"
          : inf.role === "bio_science"
            ? "1순위: Python / Bio CLI"
            : "1순위: PyTorch / Transformers",
      code: isEn
        ? `# ${safeModel} official HF checkpoint download & run (${safeQuantLabel})${nonLlmOverNote}\nhuggingface-cli download ${repo} --local-dir ./models/${slug}\n# Refer to the model card for pipeline details: https://huggingface.co/${repo}${quantPipeNote}`
        : `# ${safeModel} 공식 HF 체크포인트 다운로드 & 실행 (${safeQuantLabel})${nonLlmOverNote}\nhuggingface-cli download ${repo} --local-dir ./models/${slug}\n# 상세 파이프라인은 모델 카드 참조: https://huggingface.co/${repo}${quantPipeNote}`,
    };
  }
  if (inf.role === "rag_embed" || inf.role === "rag_rerank") {
    const ragHw = cfg.simHw || { plat: "ada" as const, vram: 24, gpus: 1, ram: 64, ctx: 8192, mode: "balanced" as const };
    const ragBudget = getHwBudget(ragHw, locale);
    const ragSpill = calcNonLlmPlacement(cfg.quant.wGb, ragBudget, inf.role).ssdSpillGb;
    if (ragSpill > 1e-4 && cmds[0]) {
      const warnLine = isEn
        ? `# ⚠️ Memory Limit Exceeded (+${fmtSpillDecimal(ragSpill)} over usable memory): Model weights exceed usable physical memory — pick a smaller quant or larger-memory rig`
        : `# ⚠️ 물리 메모리 한도 초과 (가용 메모리 대비 +${fmtSpillDecimal(ragSpill)} 초과): 모델 가중치가 가용 물리 메모리를 초과합니다 — 하위 양자화 또는 상위 메모리 장비를 선택하세요`;
      const nl = cmds[0].code.indexOf("\n");
      cmds[0] = {
        ...cmds[0],
        code: nl >= 0 ? `${cmds[0].code.slice(0, nl)}\n${warnLine}${cmds[0].code.slice(nl)}` : `${cmds[0].code}\n${warnLine}`,
      };
    }
  }
  return cmds;
}
