/* Roofline Physics Performance Simulator + Context-Cliff Curve Builder (Pure TS) */
import {
  getMacChipRoofline,
  getMacClusterTpEff,
  inferMacClusterLink,
  MAC_CHIP_BY_ID,
} from "./appleSilicon";
import { engineSupportsSpecCli, getEngineCliSpecMethods } from "./commands";
import {
  activePresetId,
  analyzeMediaMultiScope,
  calcLlmEvalActGb,
  calcNonLlmPlacement,
  DISCRETE_RAM_WORKBUF_GB,
  engineSupportsDistributedCli,
  fmtCtx,
  fmtNum,
  fmtNvmeSpill,
  fmtSecMs,
  fmtSpillDecimal,
  fmtVramShortfallInfo,
  getCliSafeCtx,
  getEffectivePerfAttnId,
  getHwBudget,
  getSingleNodeHwBudget,
  isAudioRole,
  isBlackwellClass,
  isConstantStateRow,
  isLlmRole,
  isMediaRole,
  isRagRole,
  isUmaLocalSingleNodeLlm,
  kvMultiplier,
} from "./presets";
import type {
  ArchFamily,
  CatalogRow,
  CompletionTimeEstimate,
  ContextCliffSummary,
  ContextCurvePoint,
  EngineSpec,
  HwRooflineProfile,
  HwSpec,
  Locale,
  NiceAxisScale,
  PerfLlmResult,
  PerfMediaResult,
  PerfResult,
  QuantCandidate,
  TaxonomyV3,
} from "./types";

export interface PerfQuickSummary {
  label: string;
  detail: string;
  badgeCls: string;
  badgeText: string;
  isUnsupported: boolean;
}

/** Quick performance summary for Recommender inline/wide detail (guards memoryUnsupported before formatting zero metrics) */
export function formatPerfQuickSummary(perf: PerfResult, locale: Locale): PerfQuickSummary {
  const isEn = locale === "en";
  if (perf.kind !== "unsupported" && perf.memoryUnsupported) {
    const label =
      perf.kind === "media" && perf.memoryUnsupportedReason === "below_min_swap_vram"
        ? isEn
          ? "N/A (Below BlockSwap min VRAM)"
          : "실행 불가 (BlockSwap 최소 VRAM 미달)"
        : perf.kind === "llm"
          ? isEn
            ? "N/A (Exceeds engine memory limit)"
            : "실행 불가 (엔진 메모리 한도 초과)"
          : isEn
            ? "N/A (Exceeds physical memory)"
            : "실행 불가 (물리 메모리 한도 초과)";
    return {
      label,
      detail: perf.bottleneck.detail,
      badgeCls: perf.bottleneck.cls,
      badgeText: perf.bottleneck.label,
      isUnsupported: true,
    };
  }
  if (perf.kind === "llm") {
    return {
      label: `Decode ~${fmtNum(perf.decodeTps)} tok/s`,
      detail: isEn
        ? `Range ${fmtNum(perf.decodeRange[0])}–${fmtNum(perf.decodeRange[1])} · Prefill ~${fmtNum(perf.prefillTps)} tok/s · TTFT ${fmtSecMs(perf.ttftSec, locale)}`
        : `범위 ${fmtNum(perf.decodeRange[0])}~${fmtNum(perf.decodeRange[1])} · Prefill ~${fmtNum(perf.prefillTps)} tok/s · TTFT ${fmtSecMs(perf.ttftSec, locale)}`,
      badgeCls: perf.bottleneck.cls,
      badgeText: perf.bottleneck.label,
      isUnsupported: false,
    };
  }
  if (perf.kind === "media") {
    const scopeSuffix = perf.virtualMultiNode ? (isEn ? " · Virtual Pooled" : " · 가상 합산") : "";
    return {
      label: `~${fmtSecMs(perf.totalSec, locale)} (${perf.steps} steps)${scopeSuffix}`,
      detail: isEn
        ? `Range ${fmtSecMs(perf.totalRange[0], locale)}–${fmtSecMs(perf.totalRange[1], locale)}`
        : `범위 ${fmtSecMs(perf.totalRange[0], locale)}~${fmtSecMs(perf.totalRange[1], locale)}`,
      badgeCls: perf.bottleneck.cls,
      badgeText: perf.bottleneck.label,
      isUnsupported: false,
    };
  }
  if (perf.kind === "rag") {
    return {
      label: `~${fmtNum(perf.docsPerSec)} chunks/s`,
      detail: isEn
        ? `Latency ~${fmtNum(perf.latencyMs, 0)} ms/chunk`
        : `지연 ~${fmtNum(perf.latencyMs, 0)} ms/chunk`,
      badgeCls: perf.bottleneck.cls,
      badgeText: perf.bottleneck.label,
      isUnsupported: false,
    };
  }
  if (perf.kind === "audio") {
    return {
      label: `RTF ${perf.rtf.toFixed(2)}`,
      detail:
        perf.rtf < 1
          ? isEn
            ? "Faster than real-time"
            : "실시간 이상 고속 처리"
          : isEn
            ? "Slower than real-time"
            : "실시간 미만 처리",
      badgeCls: perf.bottleneck.cls,
      badgeText: perf.bottleneck.label,
      isUnsupported: false,
    };
  }
  return {
    label: isEn ? "Speed estimate N/A" : "속도 추정 미지원",
    detail: perf.roleLabel,
    badgeCls: perf.bottleneck.cls,
    badgeText: perf.bottleneck.label,
    isUnsupported: true,
  };
}

export interface PerfConfigInput {
  scenario: { offloadMode: "full" | "hybrid" | "nvme" };
  engine: EngineSpec;
  engineBlocked?: boolean;
  engineBlockedReason?: string;
  quant: QuantCandidate;
  kv: string;
  ctx: number;
  nativeCtxTokens?: number;
  specId: string;
  attnId: string;
  promptLen: number;
  simHw: HwSpec;
  arch: ArchFamily | null;
}

export function resolveHwPhysics(
  hw: HwSpec,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): HwRooflineProfile & { gpus: number; ram: number } {
  if (hw.plat === "apple" && hw.macChip && MAC_CHIP_BY_ID[hw.macChip]) {
    return { ...getMacChipRoofline(hw.macChip), gpus: hw.gpus || 1, ram: hw.ram || 64 };
  }
  const pid = activePresetId(hw);
  const profiles = tax.hwRoofline || {};
  if (pid && profiles[pid]) {
    return { ...profiles[pid], gpus: hw.gpus || 1, ram: hw.ram || 64 };
  }

  const v = hw.vram || 24;
  const g = hw.gpus || 1;
  const r = hw.ram || 64;
  const ramBw = r >= 1024 ? 460 : r >= 512 ? 320 : r >= 256 ? 180 : r >= 128 ? 105 : 78;
  const nvmeBw = r >= 512 ? 12.0 : 7.0;

  if (hw.plat === "blackwell") {
    const isDc = v >= 141;
    const bw = isDc ? 4800 : v >= 96 ? 1792 : v >= 32 ? 1792 : v >= 16 ? 896 : 672;
    const tf = isDc ? 1200 : v >= 96 ? 480 : v >= 32 ? 419 : v >= 16 ? 240 : 160;
    return { vramBw: bw, fp16Tf: tf, fp8Tf: tf * 2, fp4Tf: tf * 4, ramBw, pcieBw: 50, nvmeBw, gpus: g, ram: r, chipLabel: `Blackwell ${g > 1 ? `${g}×` : ""}${v}G` };
  }
  if (hw.plat === "ada") {
    const isDc = v >= 80;
    const bw = isDc ? 3350 : v >= 24 ? 1008 : v >= 16 ? 448 : 384;
    const tf = isDc ? 989 : v >= 24 ? 330 : v >= 16 ? 140 : 116;
    return { vramBw: bw, fp16Tf: tf, fp8Tf: tf * 2, fp4Tf: tf * 2, ramBw, pcieBw: 25, nvmeBw, gpus: g, ram: r, chipLabel: `Ada/Hopper ${g > 1 ? `${g}×` : ""}${v}G` };
  }
  if (hw.plat === "ampere") {
    const isDc = v >= 80;
    const bw = isDc ? 2039 : v >= 24 ? 936 : 448;
    const tf = isDc ? 312 : v >= 24 ? 285 : 110;
    return { vramBw: bw, fp16Tf: tf, fp8Tf: tf, fp4Tf: tf, ramBw, pcieBw: 24, nvmeBw, gpus: g, ram: r, chipLabel: `Ampere ${g > 1 ? `${g}×` : ""}${v}G` };
  }
  if (hw.plat === "nvidia_uma") {
    return {
      vramBw: 273,
      fp16Tf: 125,
      fp8Tf: 250,
      fp4Tf: 500,
      ramBw: 273,
      pcieBw: 0,
      nvmeBw: 7.0,
      gpus: g,
      ram: r,
      chipLabel: `NVIDIA Blackwell UMA ${g > 1 ? `${g}×${v}G (${r}G)` : `${r}G`}`,
    };
  }
  if (hw.plat === "apple") {
    const perNodeRam = r / Math.max(1, g);
    const bw = perNodeRam >= 256 ? 819 : perNodeRam >= 192 ? 800 : perNodeRam >= 64 ? 546 : perNodeRam >= 36 ? 273 : 153;
    const tf = perNodeRam >= 256 ? 115 : perNodeRam >= 192 ? 108 : perNodeRam >= 64 ? 56 : perNodeRam >= 36 ? 32 : 20;
    return {
      vramBw: bw,
      fp16Tf: tf,
      fp8Tf: tf,
      fp4Tf: tf,
      ramBw: bw,
      pcieBw: 0,
      nvmeBw: 7.0,
      gpus: g,
      ram: r,
      chipLabel:
        g > 1
          ? `Apple Silicon TB5 ${g}×${v}G (${r}G)`
          : `Apple Silicon ${r}G`,
    };
  }
  if (hw.plat === "amd_apu") {
    return {
      vramBw: 256,
      fp16Tf: 59,
      fp8Tf: 59,
      fp4Tf: 59,
      ramBw: 256,
      pcieBw: 0,
      nvmeBw: 6.5,
      gpus: g,
      ram: r,
      chipLabel:
        g > 1
          ? locale === "en"
            ? `AMD Unified APU ${g}×${v}G (${r}G)`
            : `AMD 통합 APU ${g}×${v}G (${r}G)`
          : locale === "en"
            ? `AMD Unified APU ${r}G`
            : `AMD 통합 APU ${r}G`,
    };
  }
  if (hw.plat === "amd_gpu") {
    const isMi = v >= 80;
    return { vramBw: isMi ? 5300 : 864, fp16Tf: isMi ? 1307 : 180, fp8Tf: isMi ? 2614 : 180, fp4Tf: isMi ? 2614 : 180, ramBw, pcieBw: 25, nvmeBw, gpus: g, ram: r, chipLabel: `AMD GPU ${g > 1 ? `${g}×` : ""}${v}G` };
  }
  return { vramBw: 0, fp16Tf: r >= 512 ? 28 : 9, fp8Tf: r >= 512 ? 28 : 9, fp4Tf: r >= 512 ? 28 : 9, ramBw, pcieBw: 0, nvmeBw, gpus: 1, ram: r, chipLabel: `CPU+RAM ${r}G` };
}

export function estimatePerformance(
  row: CatalogRow,
  cfg: PerfConfigInput,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): PerfResult {
  const inf = row.inf;
  const hw = cfg.simHw;
  const budget = getHwBudget(hw, locale);
  const phys = resolveHwPhysics(hw, tax, locale);
  const arch = cfg.arch;
  const eng = cfg.engine;
  // Only multiply speculative speedup when the selected engine emits verified CLI flags for this method
  const effectiveSpecId =
    cfg.specId &&
    cfg.specId !== "none" &&
    engineSupportsSpecCli(eng.id, cfg.specId) &&
    (eng.specMethods || []).includes(cfg.specId)
      ? cfg.specId
      : "none";
  const spec = tax.specDecoders[effectiveSpecId] || tax.specDecoders.none;
  // Apply attention speedup multipliers strictly where the engine's emitted CLI actually selects a valid distinct backend
  const effectiveAttnId = getEffectivePerfAttnId(eng.id, cfg.attnId, budget.isCpuOnly, {
    plat: hw.plat,
    kv: cfg.kv,
    arch,
    row,
  });
  const attn = tax.attentionKernels[effectiveAttnId] || tax.attentionKernels.auto;
  const isEn = locale === "en";

  // 0. Platform-blocked quantization/engine: refuse to synthesize invalid numbers or virtual placement
  if (cfg.engineBlocked) {
    const reason =
      cfg.engineBlockedReason ||
      (isEn
        ? "No compatible inference engine supports this quantization format on the selected platform."
        : "선택한 플랫폼에서 이 양자화 포맷을 지원하는 추론 엔진이 없습니다.");
    return {
      kind: "unsupported",
      role: inf.role,
      roleLabel: isEn ? "Platform Unsupported" : "플랫폼 미지원",
      reason,
      vramWeightGb: 0,
      vramKvGb: 0,
      vramSpecGb: 0,
      ramOffloadGb: 0,
      ssdSpillGb: 0,
      bottleneck: {
        cls: "b-err",
        label: isEn ? "⛔ Platform Unsupported (No Engine)" : "⛔ 플랫폼 미지원 (호환 엔진 없음)",
        detail: reason,
      },
      formulaNotes: [
        isEn
          ? `Blocked on ${phys.chipLabel}: ${cfg.quant.label} (${cfg.quant.fmt}) has no compatible runtime engine.`
          : `${phys.chipLabel} 차단: ${cfg.quant.label} (${cfg.quant.fmt}) 포맷의 호환 엔진이 없습니다.`,
      ],
    };
  }

  // 1. Image / Video / World Model DiT estimator
  if (isMediaRole(inf.role)) {
    const isVid = inf.role === "vid_dit" || inf.role === "vid_avatar" || inf.role === "world_model";
    const bpw = cfg.quant.bpw || 8.3;
    const wGb = cfg.quant.wGb || (inf.bf16_eq_gb || 16) * 0.52;
    const steps = isVid
      ? row.model.includes("5s") || row.model.includes("Distill")
        ? 6
        : 20
      : row.model.includes("Turbo")
        ? 6
        : 24;

    // Single SSOT placement, local 1-device alignment, paired host-RAM limits & IEEE-754 swap floor
    const scope = analyzeMediaMultiScope(wGb, inf.te_gb || 0, inf.role, hw, eng.id, locale, inf.bf16_eq_gb, cfg.quant.label);
    const {
      kind: mediaMultiScopeKind,
      isVirtualPooled: virtualMultiNode,
      singleNodeExceeds,
      budget: pooledBudget,
      place: pooledPlace,
      singleBudget: singleMediaBudget,
      singlePlace: singleMediaPlace,
      limitKind: singleNodeLimitKind,
      demandGb: singleNodeDemandGb,
      limitGb: singleNodeCapGb,
      overGb: singleNodeOverGb,
      extraSwapGb: singleNodeExtraSwapGb,
      singleDeviceFallback,
      pooledLimitKind,
      pooledDemandGb,
      pooledLimitGb,
      pooledOverGb,
      pooledHasLowerCatalogQuant,
      pooledMinHostRamGb,
      pooledMinHostRamVirtualOnly,
      pooledLowerQuantVirtualOnly,
      gpus: mediaGpus,
    } = scope;
    // When running locally on 1 device (local_single_device), report exact 1-device placement (including UMA TE RAM split)
    const effBudget = mediaMultiScopeKind === "local_single_device" ? singleMediaBudget : pooledBudget;
    const place = mediaMultiScopeKind === "local_single_device" ? singleMediaPlace : pooledPlace;
    const {
      actGb,
      teEffGb,
      minSwapVramGb,
      swapVramDeficitGb,
      belowMinSwapVram,
      peakStage,
      vramWeightGb,
      vramKvGb,
      ramOffloadGb: ramOffload,
      ssdSpillGb,
      swapTrafficGb,
    } = place;
    const physicalOver = !eng.supportsNvme && ssdSpillGb > 1e-4;
    const memoryUnsupported = physicalOver || belowMinSwapVram;
    const memoryUnsupportedReason: PerfMediaResult["memoryUnsupportedReason"] = physicalOver
      ? "physical_over"
      : belowMinSwapVram
        ? "below_min_swap_vram"
        : undefined;
    const isMediaHybrid = !effBudget.isCpuOnly && swapTrafficGb > 1e-4;

    const usableSwapInfo = fmtVramShortfallInfo(effBudget.usableVram, minSwapVramGb, swapVramDeficitGb);
    const usableSwapGbInfo = fmtVramShortfallInfo(effBudget.usableVram, minSwapVramGb, swapVramDeficitGb, " GB");
    const singleSwapInfo = fmtVramShortfallInfo(
      singleMediaBudget.usableVram,
      singleMediaPlace.minSwapVramGb,
      singleNodeOverGb,
    );

    const tflops = bpw <= 5 && isBlackwellClass(hw.plat) ? phys.fp4Tf : bpw <= 9 ? phys.fp8Tf : phys.fp16Tf;
    const effTf = Math.max(
      effBudget.isCpuOnly ? 2 : 8,
      tflops * (effBudget.isCpuOnly ? 0.18 : isMediaHybrid ? 0.36 : 0.62) * (attn.decodeMult || 1.0),
    );
    const stepTflops = (inf.params_b || 12) * (isVid ? 12.5 : 1.65);
    const secPerStep = memoryUnsupported
      ? 0
      : stepTflops / effTf +
        (!effBudget.isCpuOnly && swapTrafficGb > 0 ? (swapTrafficGb / Math.max(20, phys.pcieBw || 24)) * 0.35 : 0) +
        (ssdSpillGb > 0 ? (ssdSpillGb / Math.max(2, phys.nvmeBw || 5)) * 0.5 : 0);
    const totalSec = memoryUnsupported ? 0 : secPerStep * steps + ((inf.te_gb || 0) > 0 ? 1.2 : 0.4);
    const seqTeNoteEn =
      teEffGb > 0
        ? `Sequential load profile: DiT+Act ${(wGb + actGb).toFixed(1)} GB · Text Encoder ~${teEffGb.toFixed(1)} GB (ComfyUI loads TE and DiT sequentially).`
        : null;
    const seqTeNoteKo =
      teEffGb > 0
        ? `순차 적재 프로필: 본체+활성 ${(wGb + actGb).toFixed(1)} GB · 텍스트 인코더 ~${teEffGb.toFixed(1)} GB (ComfyUI는 TE와 본체를 순차 로드합니다).`
        : null;

    const devEn = budget.isUnified ? "1 node" : "1 GPU";
    const devKo = budget.isUnified ? "1노드" : "단일 GPU";
    const extEn = budget.isUnified ? "an external distributed ComfyUI backend" : "an external multi-GPU extension";
    const extKo = budget.isUnified ? "별도 분산 백엔드" : "별도 다중 GPU 확장";
    const singleFallbackAltEn =
      singleDeviceFallback && !singleDeviceFallback.hasLowerCatalogQuant
        ? `No provided quant fits ${devEn} (${devEn} min: ${singleDeviceFallback.summaryEn}); larger hardware or ${extEn} is required.`
        : budget.isUnified
          ? `Run on 1 node with a lower FP8/GGUF quant or configure ${extEn}.`
          : `Pick a smaller quant for 1 GPU or configure ${extEn}.`;
    const singleFallbackAltKo =
      singleDeviceFallback && !singleDeviceFallback.hasLowerCatalogQuant
        ? `제공 후보 중 ${devKo} 실행 가능 양자화가 없으며(${devKo} 최소: ${singleDeviceFallback.summaryKo}), 상위 장비 또는 ${extKo}가 필요합니다.`
        : budget.isUnified
          ? `1노드 로컬 실행은 하위 FP8/GGUF 양자화가 필요하며, 다중 노드 실행은 ${extKo}가 전제됩니다.`
          : `단일 GPU 실행은 하위 양자화가 필요하며, 다중 GPU 분할은 ${extKo}가 전제됩니다.`;

    const singleOverResourceEn = budget.isUnified
      ? `peak load (${singleNodeDemandGb.toFixed(1)} GB) exceeds 1-node usable memory (~${singleNodeCapGb.toFixed(1)} GB) by +${fmtSpillDecimal(singleNodeOverGb, " GB")}`
      : singleNodeLimitKind === "host_ram"
        ? `TE host RAM load (${singleNodeDemandGb.toFixed(1)} GB) exceeds host usable RAM (~${singleNodeCapGb.toFixed(1)} GB) by +${fmtSpillDecimal(singleNodeOverGb, " GB")}`
        : `total demand (${singleNodeDemandGb.toFixed(1)} GB) exceeds 1-GPU + host RAM usable pool (~${singleNodeCapGb.toFixed(1)} GB) by +${fmtSpillDecimal(singleNodeOverGb, " GB")}`;
    const singleOverResourceKo = budget.isUnified
      ? `피크 요구량(${singleNodeDemandGb.toFixed(1)} GB)이 1노드 가용 메모리(~${singleNodeCapGb.toFixed(1)} GB)를 +${fmtSpillDecimal(singleNodeOverGb, " GB")} 초과`
      : singleNodeLimitKind === "host_ram"
        ? `TE 호스트 RAM 요구량(${singleNodeDemandGb.toFixed(1)} GB)이 호스트 가용 RAM(~${singleNodeCapGb.toFixed(1)} GB)을 +${fmtSpillDecimal(singleNodeOverGb, " GB")} 초과`
        : `총 요구량(${singleNodeDemandGb.toFixed(1)} GB)이 단일 GPU+RAM 가용 한도(~${singleNodeCapGb.toFixed(1)} GB)를 +${fmtSpillDecimal(singleNodeOverGb, " GB")} 초과`;
    const singleFloorCompareEn = singleSwapInfo.distinct
      ? `${budget.isUnified ? "1-node GPU allocation" : "1-GPU usable VRAM"} (${singleSwapInfo.actualTxt}) is ${singleSwapInfo.deficitTxt} below the ${singleSwapInfo.minTxt} BlockSwap minimum`
      : `${budget.isUnified ? "1-node GPU allocation" : "1-GPU usable VRAM"} is ${singleSwapInfo.deficitTxt} below the ${singleSwapInfo.minTxt} BlockSwap minimum`;
    const singleFloorCompareKo = singleSwapInfo.distinct
      ? `${budget.isUnified ? "1노드 GPU 할당량" : "단일 GPU 가용 VRAM"}(${singleSwapInfo.actualTxt})이 BlockSwap 최소 요구치(${singleSwapInfo.minTxt})보다 ${singleSwapInfo.deficitTxt} 부족`
      : `${budget.isUnified ? "1노드 GPU 할당량" : "단일 GPU 가용 VRAM"}이 BlockSwap 최소 요구치(${singleSwapInfo.minTxt})보다 ${singleSwapInfo.deficitTxt} 부족`;

    const virtualMediaNoteEn = !memoryUnsupported && virtualMultiNode
      ? mediaMultiScopeKind === "single_physical_over"
        ? `Virtual pooled ${budget.isUnified ? `multi-node estimate (${mediaGpus} nodes)` : `multi-GPU estimate (${mediaGpus}× GPUs)`}: ${eng.name} has no verified ${budget.isUnified ? "multi-node distributed" : "multi-GPU split"} CLI here; ${singleOverResourceEn}. ${singleFallbackAltEn}`
        : mediaMultiScopeKind === "single_below_swap_vram"
          ? `Virtual pooled ${budget.isUnified ? `multi-node estimate (${mediaGpus} nodes)` : `multi-GPU estimate (${mediaGpus}× GPUs)`}: ${eng.name} has no verified ${budget.isUnified ? "multi-node distributed" : "multi-GPU split"} CLI here; ${singleFloorCompareEn}. ${singleFallbackAltEn}`
          : budget.isUnified
            ? `Virtual pooled multi-node estimate (${mediaGpus} nodes): ${eng.name} has no verified multi-node distributed CLI here; on 1 node (GPU allocation ~${singleNodeCapGb.toFixed(1)} GB) per-step BlockSwap traffic increases by +${fmtSpillDecimal(singleNodeExtraSwapGb, " GB")} (to ${singleMediaPlace.swapTrafficGb.toFixed(1)} GB/step) unless an external distributed backend is configured.`
            : `Virtual pooled multi-GPU estimate (${mediaGpus}× GPUs): ${eng.name} has no verified multi-GPU split CLI here; on 1 GPU (usable VRAM ~${singleNodeCapGb.toFixed(1)} GB) per-step BlockSwap traffic increases by +${fmtSpillDecimal(singleNodeExtraSwapGb, " GB")} (to ${singleMediaPlace.swapTrafficGb.toFixed(1)} GB/step) unless an external multi-GPU extension is configured.`
      : null;
    const virtualMediaNoteKo = !memoryUnsupported && virtualMultiNode
      ? mediaMultiScopeKind === "single_physical_over"
        ? `※ ${budget.isUnified ? `다중 노드 가상 합산 추정치(${mediaGpus}노드)` : `다중 GPU 가상 합산 추정치(${mediaGpus}× GPU)`}: ${eng.name}은 검증된 ${budget.isUnified ? "다중 노드 분산" : "다중 GPU 분할"} CLI가 없으며 ${singleOverResourceKo}합니다. ${singleFallbackAltKo}`
        : mediaMultiScopeKind === "single_below_swap_vram"
          ? `※ ${budget.isUnified ? `다중 노드 가상 합산 추정치(${mediaGpus}노드)` : `다중 GPU 가상 합산 추정치(${mediaGpus}× GPU)`}: ${eng.name}은 검증된 ${budget.isUnified ? "다중 노드 분산" : "다중 GPU 분할"} CLI가 없으며 ${singleFloorCompareKo}합니다. ${singleFallbackAltKo}`
          : budget.isUnified
            ? `※ 다중 노드 가상 합산 추정치(${mediaGpus}노드): ${eng.name}은 검증된 다중 노드 분산 CLI가 없으며 1노드(GPU 할당량 ~${singleNodeCapGb.toFixed(1)} GB)에서는 스텝당 RAM 교체가 +${fmtSpillDecimal(singleNodeExtraSwapGb, " GB")} 증가(총 ${singleMediaPlace.swapTrafficGb.toFixed(1)} GB/스텝)합니다(다중 노드 합산은 별도 분산 백엔드 전제).`
            : `※ 다중 GPU 가상 합산 추정치(${mediaGpus}× GPU): ${eng.name}은 검증된 다중 GPU 분할 CLI가 없으며 단일 GPU(가용 VRAM ~${singleNodeCapGb.toFixed(1)} GB)에서는 스텝당 RAM 교체가 +${fmtSpillDecimal(singleNodeExtraSwapGb, " GB")} 증가(총 ${singleMediaPlace.swapTrafficGb.toFixed(1)} GB/스텝)합니다(다중 GPU 합산은 별도 확장 전제).`
      : null;

    const isComfySage = eng.id === "comfyui" && !effBudget.isCpuOnly && effectiveAttnId === "sage_attn";
    const attnPrereqNoteEn = isComfySage
      ? `Attention speedup (${attn.decodeMult.toFixed(2)}×) assumes --use-sage-attention (requires separate \`pip install sageattention\`; choose Auto for ComfyUI default auto-selected attention at 1.00× baseline) and optional TeaCache.`
      : !effBudget.isCpuOnly && eng.id === "comfyui"
        ? `Attention baseline: ComfyUI default auto-selected attention (no SageAttention flag or extra package · ${attn.decodeMult.toFixed(2)}× estimate baseline).`
        : null;
    const attnPrereqNoteKo = isComfySage
      ? `어텐션 배수(${attn.decodeMult.toFixed(2)}×)는 --use-sage-attention(별도 \`pip install sageattention\` 설치 필요 · 미설치 시 Auto 선택으로 ComfyUI 기본 자동 선택 1.00× 기준 전환)과 TeaCache 활용 기준입니다.`
      : !effBudget.isCpuOnly && eng.id === "comfyui"
        ? `어텐션 기준: ComfyUI 기본 자동 선택 어텐션(SageAttention 옵션·별도 패키지 없음 · 추정 배수 ${attn.decodeMult.toFixed(2)}× 기준).`
        : null;
    const pooledAltEn = pooledLowerQuantVirtualOnly && singleDeviceFallback
      ? `A lower GGUF quant fits only under virtual ${mediaGpus}${budget.isUnified ? "-node" : "× GPU"} pooling (${extEn} required); no provided quant fits ${devEn} (${devEn} min: ${singleDeviceFallback.summaryEn}).`
      : pooledHasLowerCatalogQuant
        ? "Use a lower GGUF quant or a larger-memory rig."
        : "No provided catalog quant fits this rig — a larger-memory / larger-VRAM rig is required.";
    const pooledAltKo = pooledLowerQuantVirtualOnly && singleDeviceFallback
      ? `하위 GGUF 양자화는 가상 ${mediaGpus}${budget.isUnified ? "노드" : "× GPU"} 합산(${extKo} 전제)에서만 가능하며, 제공 후보 중 ${devKo} 실행 가능 양자화는 없습니다(${devKo} 최소: ${singleDeviceFallback.summaryKo}).`
      : pooledHasLowerCatalogQuant
        ? "하위 GGUF 양자화 또는 상위 메모리 장비가 필요합니다."
        : "제공 후보 중 현재 장비에서 실행 가능한 양자화가 없어 상위 메모리·VRAM 장비가 필요합니다.";
    const singleSameRamOk = Boolean(
      pooledMinHostRamVirtualOnly &&
      pooledMinHostRamGb &&
      singleDeviceFallback?.minKind === "host_ram_only" &&
      singleDeviceFallback.minHostRamGb !== undefined &&
      singleDeviceFallback.minHostRamGb <= pooledMinHostRamGb,
    );
    const pooledHostRamAltEn =
      pooledMinHostRamVirtualOnly && pooledMinHostRamGb && singleDeviceFallback
        ? singleSameRamOk
          ? `Add host RAM (${pooledMinHostRamGb}G+ min — 1-GPU local also runs at ${pooledMinHostRamGb}G+ with BlockSwap; ${extEn} is needed only for virtual ${mediaGpus}× GPU pooled speed).`
          : `RAM ${pooledMinHostRamGb}G+ suffices only for virtual ${mediaGpus}× GPU pooling (${extEn} required); 1-GPU local min: ${singleDeviceFallback.summaryEn}.`
        : pooledMinHostRamGb
          ? mediaMultiScopeKind === "local_single_device"
            ? `Add host RAM (${pooledMinHostRamGb}G+ min · 1-GPU local OK; catalog TE load is fixed across provided quants).`
            : `Add host RAM (${pooledMinHostRamGb}G+ min; catalog TE load is fixed across provided quants).`
          : "Add host RAM (catalog TE load is fixed across provided quants).";
    const pooledHostRamAltKo =
      pooledMinHostRamVirtualOnly && pooledMinHostRamGb && singleDeviceFallback
        ? singleSameRamOk
          ? `시스템 RAM 증설(${pooledMinHostRamGb}G+ 이상 — 단일 GPU에서도 ${pooledMinHostRamGb}G+에서 BlockSwap으로 로컬 실행 가능하며, 별도 다중 GPU 확장은 가상 ${mediaGpus}× GPU 합산 속도 기준에 필요)이 필요합니다.`
          : `RAM ${pooledMinHostRamGb}G+는 별도 다중 GPU 확장을 전제한 가상 ${mediaGpus}× GPU 합산 기준이며, 단일 GPU 로컬 최소 사양은 ${singleDeviceFallback.summaryKo}입니다.`
        : pooledMinHostRamGb
          ? mediaMultiScopeKind === "local_single_device"
            ? `시스템 RAM 증설(${pooledMinHostRamGb}G+ 이상 · 단일 GPU 로컬 실행 가능)이 필요합니다(제공 후보 간 TE 호스트 요구량은 동일).`
            : `시스템 RAM 증설(${pooledMinHostRamGb}G+ 이상)이 필요합니다(제공 후보 간 TE 호스트 요구량은 동일).`
          : "시스템 RAM 증설이 필요합니다(제공 후보 간 TE 호스트 요구량은 동일).";

    return {
      kind: "media",
      isVid,
      steps,
      secPerStep,
      totalSec,
      totalRange: memoryUnsupported ? [0, 0] : [totalSec * 0.8, totalSec * 1.28],
      memoryUnsupported,
      memoryUnsupportedReason,
      pooledLimitKind,
      pooledDemandGb,
      pooledLimitGb,
      pooledOverGb,
      pooledMinSwapVramGb: pooledPlace.minSwapVramGb,
      pooledHasLowerCatalogQuant,
      pooledMinHostRamGb,
      pooledMinHostRamVirtualOnly,
      pooledLowerQuantVirtualOnly,
      peakStage,
      mediaMultiScopeKind,
      virtualMultiNode,
      singleNodeExceeds,
      singleNodeLimitKind,
      singleNodeCapGb,
      singleNodeOverGb,
      singleNodeMinSwapVramGb: singleMediaPlace.minSwapVramGb,
      singleNodeDemandGb,
      singleNodeSwapGb: singleMediaPlace.swapTrafficGb,
      singleNodeExtraSwapGb,
      singleDeviceFallback,
      vramWeightGb,
      vramKvGb,
      vramSpecGb: 0,
      ramOffloadGb: ramOffload,
      ssdSpillGb,
      bottleneck: physicalOver
        ? {
            cls: "b-err",
            label: isEn
              ? pooledLimitKind === "host_ram"
                ? "🔴 Exceeds Host RAM (Text Encoder Overflow · OOM Risk)"
                : "🔴 Exceeds Physical Memory (NVMe Streaming Unsupported · OOM Risk)"
              : pooledLimitKind === "host_ram"
                ? "🔴 호스트 RAM 한도 초과 (텍스트 인코더 초과 · OOM 위험)"
                : "🔴 물리 메모리 한도 초과 (NVMe 스트리밍 미지원 · OOM 위험)",
            detail:
              pooledLimitKind === "host_ram"
                ? isEn
                  ? pooledMinHostRamVirtualOnly
                    ? singleSameRamOk
                      ? `DiT+Act (${(wGb + actGb).toFixed(1)}G) fits without BlockSwap only across virtual pooled ${mediaGpus}× GPUs (${extEn} required), and Text Encoder (~${teEffGb.toFixed(1)}G) exceeds host usable RAM (~${pooledLimitGb.toFixed(1)}G) by +${fmtSpillDecimal(ssdSpillGb)}. ${eng.name} does not support NVMe disk streaming — ${pooledHostRamAltEn}`
                      : `DiT+Act (${(wGb + actGb).toFixed(1)}G) fits only across virtual pooled ${mediaGpus}× GPUs (${extEn} required), and Text Encoder (~${teEffGb.toFixed(1)}G) exceeds host usable RAM (~${pooledLimitGb.toFixed(1)}G) by +${fmtSpillDecimal(ssdSpillGb)}. ${eng.name} does not support NVMe disk streaming — ${pooledHostRamAltEn}`
                    : mediaMultiScopeKind === "local_single_device"
                      ? `DiT+Act (${(wGb + actGb).toFixed(1)}G) fits on 1 GPU, but Text Encoder (~${teEffGb.toFixed(1)}G) exceeds host usable RAM (~${pooledLimitGb.toFixed(1)}G) by +${fmtSpillDecimal(ssdSpillGb)}. ${eng.name} does not support NVMe disk streaming — ${pooledHostRamAltEn}`
                      : `DiT+Act (${(wGb + actGb).toFixed(1)}G) fits in GPU VRAM, but Text Encoder (~${teEffGb.toFixed(1)}G) exceeds host usable RAM (~${pooledLimitGb.toFixed(1)}G) by +${fmtSpillDecimal(ssdSpillGb)}. ${eng.name} does not support NVMe disk streaming — ${pooledHostRamAltEn}`
                  : pooledMinHostRamVirtualOnly
                    ? singleSameRamOk
                      ? `본체+활성(${(wGb + actGb).toFixed(1)}G)은 별도 다중 GPU 확장을 전제한 가상 ${mediaGpus}× GPU 합산 기준에서만 BlockSwap 없이 풀 상주하며, 텍스트 인코더(~${teEffGb.toFixed(1)}G)가 호스트 가용 RAM(~${pooledLimitGb.toFixed(1)}G)을 +${fmtSpillDecimal(ssdSpillGb)} 초과합니다. ${eng.name}은 NVMe 스트리밍 미지원이므로 ${pooledHostRamAltKo}`
                      : `본체+활성(${(wGb + actGb).toFixed(1)}G)은 별도 다중 GPU 확장을 전제한 가상 ${mediaGpus}× GPU 합산 기준에서만 VRAM에 들어가며, 텍스트 인코더(~${teEffGb.toFixed(1)}G)가 호스트 가용 RAM(~${pooledLimitGb.toFixed(1)}G)을 +${fmtSpillDecimal(ssdSpillGb)} 초과합니다. ${eng.name}은 NVMe 스트리밍 미지원이므로 ${pooledHostRamAltKo}`
                    : mediaMultiScopeKind === "local_single_device"
                      ? `본체+활성(${(wGb + actGb).toFixed(1)}G)은 단일 GPU VRAM에 들어가지만 텍스트 인코더(~${teEffGb.toFixed(1)}G)가 호스트 가용 RAM(~${pooledLimitGb.toFixed(1)}G)을 +${fmtSpillDecimal(ssdSpillGb)} 초과합니다. ${eng.name}은 NVMe 스트리밍 미지원이므로 ${pooledHostRamAltKo}`
                      : `본체+활성(${(wGb + actGb).toFixed(1)}G)은 GPU VRAM에 들어가지만 텍스트 인코더(~${teEffGb.toFixed(1)}G)가 호스트 가용 RAM(~${pooledLimitGb.toFixed(1)}G)을 +${fmtSpillDecimal(ssdSpillGb)} 초과합니다. ${eng.name}은 NVMe 스트리밍 미지원이므로 ${pooledHostRamAltKo}`
                : isEn
                  ? `Peak load exceeds usable memory by ${fmtSpillDecimal(ssdSpillGb)} (DiT+Act ${(wGb + actGb).toFixed(1)}G${teEffGb > 0 ? `, TE ~${teEffGb.toFixed(1)}G` : ""}); ${eng.name} does not support NVMe disk streaming (OS swap / OOM risk). ${pooledAltEn}`
                  : `피크 적재량이 가용 메모리를 ${fmtSpillDecimal(ssdSpillGb)} 초과합니다(본체+활성 ${(wGb + actGb).toFixed(1)}G${teEffGb > 0 ? `, TE ~${teEffGb.toFixed(1)}G` : ""}). ${eng.name}은 NVMe 디스크 스트리밍을 지원하지 않으므로(OS 스왑·OOM 위험) ${pooledAltKo}`,
          }
        : belowMinSwapVram
          ? {
              cls: "b-err",
              label: usableSwapInfo.distinct
                ? isEn
                  ? `🔴 Below BlockSwap Minimum GPU VRAM (${usableSwapInfo.actualTxt} < ${usableSwapInfo.minTxt})`
                  : `🔴 BlockSwap 최소 GPU VRAM 미달 (가용 ${usableSwapInfo.actualTxt} < 최소 ${usableSwapInfo.minTxt})`
                : isEn
                  ? `🔴 Below BlockSwap Minimum GPU VRAM (short of ${usableSwapInfo.minTxt} min by ${usableSwapInfo.deficitTxt})`
                  : `🔴 BlockSwap 최소 GPU VRAM 미달 (최소 ${usableSwapInfo.minTxt} 대비 ${usableSwapInfo.deficitTxt} 부족)`,
              detail: usableSwapInfo.distinct
                ? isEn
                  ? `Total VRAM+RAM covers the weights, but usable GPU VRAM (${usableSwapInfo.actualTxt}) is ${usableSwapInfo.deficitTxt} below the ${usableSwapInfo.minTxt} BlockSwap minimum. ${pooledAltEn}`
                  : `전체 VRAM+RAM 합계는 여유가 있으나 가용 GPU VRAM(${usableSwapInfo.actualTxt})이 BlockSwap 최소 요구치(${usableSwapInfo.minTxt})보다 ${usableSwapInfo.deficitTxt} 부족합니다. ${pooledAltKo}`
                : isEn
                  ? `Total VRAM+RAM covers the weights, but usable GPU VRAM is ${usableSwapInfo.deficitTxt} below the ${usableSwapInfo.minTxt} BlockSwap minimum. ${pooledAltEn}`
                  : `전체 VRAM+RAM 합계는 여유가 있으나 가용 GPU VRAM이 BlockSwap 최소 요구치(${usableSwapInfo.minTxt})보다 ${usableSwapInfo.deficitTxt} 부족합니다. ${pooledAltKo}`,
            }
          : effBudget.isCpuOnly
            ? {
                cls: "b-warn",
                label: isEn ? "🐢 CPU-Only Generation (GPU Strongly Recommended)" : "🐢 CPU 전용 생성 (GPU 강력 권장)",
                detail: isEn
                  ? `No discrete/integrated GPU VRAM (0G). DiT + activations (~${(wGb + actGb).toFixed(1)}G) run entirely in host RAM.`
                  : `사용 가능한 GPU VRAM이 없습니다(0G). 본체·활성(~${(wGb + actGb).toFixed(1)}G)이 전량 시스템 RAM/CPU에서 실행됩니다.`,
              }
            : ssdSpillGb > 1e-4
              ? {
                  cls: "b-err",
                  label: isEn ? "🔴 Exceeds Physical Memory (Disk Swap / OOM Risk)" : "🔴 물리 메모리 한도 초과 (스왑·OOM 위험)",
                  detail: isEn
                    ? `Peak stage exceeds usable memory by ${fmtSpillDecimal(ssdSpillGb)} (DiT+Act ${(wGb + actGb).toFixed(1)}G${teEffGb > 0 ? `, TE ~${teEffGb.toFixed(1)}G` : ""}). Use lower GGUF quant or a larger-memory rig.`
                    : `단일 단계 피크가 가용 메모리를 ${fmtSpillDecimal(ssdSpillGb)} 초과합니다(본체+활성 ${(wGb + actGb).toFixed(1)}G${teEffGb > 0 ? `, TE ~${teEffGb.toFixed(1)}G` : ""}). 하위 GGUF 양자화 또는 상위 메모리 장비가 필요합니다.`,
                }
              : virtualMultiNode
                ? {
                    cls: "b-warn",
                    label: budget.isUnified
                      ? isEn
                        ? "⚠️ Virtual Multi-Node Estimate (No Distributed CLI)"
                        : "⚠️ 다중 노드 가상 합산 추정 (분산 CLI 미지원)"
                      : isEn
                        ? "⚠️ Virtual Multi-GPU Estimate (No Split CLI)"
                        : "⚠️ 다중 GPU 가상 합산 추정 (분할 CLI 미지원)",
                    detail:
                      mediaMultiScopeKind === "single_physical_over"
                        ? isEn
                          ? `Pooled across ${mediaGpus}${budget.isUnified ? " nodes" : "× GPUs"}: ${singleOverResourceEn}. ${eng.name} has no verified ${budget.isUnified ? "distributed" : "multi-GPU split"} CLI here — ${singleFallbackAltEn}`
                          : `${mediaGpus}${budget.isUnified ? "노드" : "× GPU"} 합산 가상 추정치입니다. ${singleOverResourceKo}하며 ${eng.name}은 검증된 ${budget.isUnified ? "분산" : "다중 GPU 분할"} CLI가 없습니다. ${singleFallbackAltKo}`
                        : mediaMultiScopeKind === "single_below_swap_vram"
                          ? isEn
                            ? `Pooled across ${mediaGpus}${budget.isUnified ? " nodes" : "× GPUs"}: ${singleFloorCompareEn}. ${eng.name} has no verified ${budget.isUnified ? "distributed" : "multi-GPU split"} CLI here — ${singleFallbackAltEn}`
                            : `${mediaGpus}${budget.isUnified ? "노드" : "× GPU"} 합산 가상 추정치입니다. ${singleFloorCompareKo}하며 ${eng.name}은 검증된 ${budget.isUnified ? "분산" : "다중 GPU 분할"} CLI가 없습니다. ${singleFallbackAltKo}`
                          : budget.isUnified
                            ? isEn
                              ? `Pooled across ${mediaGpus} nodes: ${eng.name} has no verified distributed CLI here. On 1 node (GPU allocation ~${singleNodeCapGb.toFixed(1)}G), per-step RAM swap increases by +${fmtSpillDecimal(singleNodeExtraSwapGb)} (to ${singleMediaPlace.swapTrafficGb.toFixed(1)}G/step) without an external distributed backend.`
                              : `${mediaGpus}노드 합산 가상 추정치입니다(${eng.name}은 검증된 분산 CLI 미지원). 1노드(GPU 할당량 ~${singleNodeCapGb.toFixed(1)}G) 단독 실행 시 스텝당 RAM 교체가 +${fmtSpillDecimal(singleNodeExtraSwapGb)} 증가(총 ${singleMediaPlace.swapTrafficGb.toFixed(1)}G/스텝)합니다.`
                            : isEn
                              ? `Pooled across ${mediaGpus}× GPUs: ${eng.name} has no verified multi-GPU split CLI here. On 1 GPU (usable VRAM ~${singleNodeCapGb.toFixed(1)}G), per-step RAM swap increases by +${fmtSpillDecimal(singleNodeExtraSwapGb)} (to ${singleMediaPlace.swapTrafficGb.toFixed(1)}G/step) without an external multi-GPU extension.`
                              : `${mediaGpus}× GPU 합산 가상 추정치입니다(${eng.name}은 검증된 다중 GPU 분할 CLI 미지원). 단일 GPU(가용 VRAM ~${singleNodeCapGb.toFixed(1)}G) 단독 실행 시 스텝당 RAM 교체가 +${fmtSpillDecimal(singleNodeExtraSwapGb)} 증가(총 ${singleMediaPlace.swapTrafficGb.toFixed(1)}G/스텝)합니다.`,
                  }
                : swapTrafficGb > 1e-4
                  ? {
                      cls: "b-warn",
                      label: isEn ? "🔄 BlockSwap PCIe/RAM Transfer Bottleneck" : "🔄 BlockSwap PCIe/RAM 전송 병목",
                      detail: isEn
                        ? `Swapping part of DiT weights (${fmtSpillDecimal(swapTrafficGb)}) from system RAM per step. Pairing 4–8 step Distill/Turbo LoRA with SageAttention (extra pkg) helps significantly.`
                        : `스텝마다 본체 일부(${fmtSpillDecimal(swapTrafficGb)})를 RAM에서 스왑합니다. Distill/Turbo LoRA(4~8스텝)와 SageAttention(별도 패키지) 조합이 효과적입니다.`,
                    }
                  : ramOffload > 2
                    ? {
                        cls: "b-ok",
                        label: isEn
                          ? "⚡ GPU Tensor Compute Bound (Sequential TE in RAM)"
                          : "⚡ GPU Tensor 연산 병목 (TE 순차 RAM 적재)",
                        detail: isEn
                          ? `DiT backbone stays fully resident on ${phys.chipLabel} (no per-step BlockSwap); only the text encoder (~${fmtSpillDecimal(ramOffload)}) loads sequentially via system RAM.`
                          : `DiT 본체는 ${phys.chipLabel}에 풀 상주하며(스텝별 BlockSwap 없음), 텍스트 인코더(~${fmtSpillDecimal(ramOffload)})만 프롬프트 인코딩 시 RAM을 경유해 순차 적재됩니다.`,
                      }
                    : {
                        cls: "b-ok",
                        label: isEn ? "⚡ GPU Tensor Compute Bound (Ideal)" : "⚡ GPU Tensor 연산 병목 (이상적)",
                        detail: isComfySage
                          ? isEn
                            ? `Fully resident on ${phys.chipLabel}. ${attn.short} (${attn.decodeMult.toFixed(2)}×) assumes --use-sage-attention + pip install sageattention (select Auto for ComfyUI default auto-selected attention at 1.00×).`
                            : `${phys.chipLabel}에서 풀 상주 생성 중입니다. ${attn.short}(${attn.decodeMult.toFixed(2)}×)는 --use-sage-attention 및 별도 sageattention 설치 기준입니다(미설치 시 Auto로 ComfyUI 기본 자동 선택 1.00×).`
                          : isEn
                            ? `Fully resident on ${phys.chipLabel}. Uses ComfyUI default auto-selected attention (no SageAttention flag · 1.00× baseline).`
                            : `${phys.chipLabel}에서 풀 상주 생성 중입니다. ComfyUI 기본 자동 선택 어텐션(SageAttention 옵션 없음 · 1.00× 기준)을 사용합니다.`,
                      },
      formulaNotes: physicalOver
        ? isEn
          ? [
              pooledLimitKind === "host_ram"
                ? `Generation time omitted (N/A): Text Encoder host RAM load (${teEffGb.toFixed(1)} GB) exceeds host usable RAM (~${pooledLimitGb.toFixed(1)} GB) by +${fmtSpillDecimal(ssdSpillGb, " GB")}; ${eng.name} does not support NVMe disk streaming. ${pooledHostRamAltEn}`
                : `Generation time omitted (N/A): ${eng.name} does not support NVMe disk streaming; peak memory exceeds usable physical pool by ${fmtSpillDecimal(ssdSpillGb)}. ${pooledAltEn}`,
              ...(seqTeNoteEn ? [seqTeNoteEn] : []),
            ]
          : [
              pooledLimitKind === "host_ram"
                ? `예상 생성 시간 미산출(N/A): 텍스트 인코더 호스트 RAM 요구량(${teEffGb.toFixed(1)} GB)이 호스트 가용 RAM(~${pooledLimitGb.toFixed(1)} GB)을 +${fmtSpillDecimal(ssdSpillGb, " GB")} 초과하며 ${eng.name}은 NVMe 스트리밍을 지원하지 않습니다. ${pooledHostRamAltKo}`
                : `예상 생성 시간 미산출(N/A): ${eng.name}은 NVMe 디스크 스트리밍을 지원하지 않으므로 물리 메모리 초과(${fmtSpillDecimal(ssdSpillGb)}) 구성의 완료 시간을 추정하지 않습니다. ${pooledAltKo}`,
              ...(seqTeNoteKo ? [seqTeNoteKo] : []),
            ]
        : belowMinSwapVram
          ? isEn
            ? [
                usableSwapGbInfo.distinct
                  ? `Generation time omitted (N/A): usable GPU VRAM (${usableSwapGbInfo.actualTxt}) is ${usableSwapGbInfo.deficitTxt} below the ${usableSwapGbInfo.minTxt} BlockSwap minimum required for this DiT size.`
                  : `Generation time omitted (N/A): usable GPU VRAM is ${usableSwapGbInfo.deficitTxt} below the ${usableSwapGbInfo.minTxt} BlockSwap minimum required for this DiT size.`,
                ...(seqTeNoteEn ? [seqTeNoteEn] : []),
              ]
            : [
                usableSwapGbInfo.distinct
                  ? `예상 생성 시간 미산출(N/A): 가용 GPU VRAM(${usableSwapGbInfo.actualTxt})이 이 본체 크기의 BlockSwap 최소 요구치(${usableSwapGbInfo.minTxt})보다 ${usableSwapGbInfo.deficitTxt} 부족합니다.`
                  : `예상 생성 시간 미산출(N/A): 가용 GPU VRAM이 이 본체 크기의 BlockSwap 최소 요구치(${usableSwapGbInfo.minTxt})보다 ${usableSwapGbInfo.deficitTxt} 부족합니다.`,
                ...(seqTeNoteKo ? [seqTeNoteKo] : []),
              ]
          : isEn
            ? [
                `Hardware compute baseline: ${phys.chipLabel} (eff. ~${effTf.toFixed(0)} TFLOPS · attn mult ${attn.decodeMult.toFixed(2)}×)`,
                `Reference steps: ${steps} steps (${isVid ? "720p ~5s clip baseline" : "1024×1024 image baseline"}) · ~${(secPerStep * 1000).toFixed(0)} ms/step`,
                ...(attnPrereqNoteEn ? [attnPrereqNoteEn] : []),
                ...(seqTeNoteEn ? [seqTeNoteEn] : []),
                ...(virtualMediaNoteEn ? [virtualMediaNoteEn] : []),
                isComfySage
                  ? `Actual runtime varies ±25%+ by resolution, frame count, CFG, and TeaCache threshold.`
                  : `Actual runtime varies ±25%+ by resolution, frame count, and CFG.`,
              ]
            : [
                `하드웨어 연산 기준: ${phys.chipLabel} (유효 ~${effTf.toFixed(0)} TFLOPS · 어텐션 배수 ${attn.decodeMult.toFixed(2)}×)`,
                `기준 스텝: ${steps} steps (${isVid ? "720p 약 5초 클립 기준" : "1024×1024 이미지 기준"}) · 스텝당 ~${(secPerStep * 1000).toFixed(0)} ms`,
                ...(attnPrereqNoteKo ? [attnPrereqNoteKo] : []),
                ...(seqTeNoteKo ? [seqTeNoteKo] : []),
                ...(virtualMediaNoteKo ? [virtualMediaNoteKo] : []),
                isComfySage
                  ? `실측은 해상도·프레임 수·CFG·TeaCache 임계값에 따라 ±25% 이상 변동될 수 있습니다.`
                  : `실측은 해상도·프레임 수·CFG에 따라 ±25% 이상 변동될 수 있습니다.`,
              ],
    };
  }

  // 2. RAG / Audio / Unsupported Specialized Domains (3D, Vision Geo, Bio/Science)
  if (!isLlmRole(inf.role)) {
    // Enforce physical GPU/RAM pool caps & separate unplaceable overflow into ssdSpillGb
    const wGb = cfg.quant.wGb || inf.bf16_eq_gb || 3;
    const { gpuCanHost, workBufGb, vramWeightGb: vramW, ramOffloadGb: ramOff, ssdSpillGb: ssdSpill } = calcNonLlmPlacement(wGb, budget, inf.role);
    const nonLlmOver = ssdSpill > 1e-4;
    const effPhys = gpuCanHost
      ? phys
      : resolveHwPhysics({ ...hw, plat: "cpu", vram: 0, gpus: 1, profile: undefined, macChip: undefined }, tax, locale);
    const effTf = Math.max(5, effPhys.fp16Tf * (gpuCanHost ? 0.55 : 0.35));

    if (isRagRole(inf.role)) {
      const docsPerSec = nonLlmOver ? 0 : Math.max(4, (effTf * 12) / Math.max(0.4, inf.params_b || 1));
      return {
        kind: "rag",
        docsPerSec,
        docsRange: nonLlmOver ? [0, 0] : [docsPerSec * 0.78, docsPerSec * 1.25],
        latencyMs: nonLlmOver ? 0 : 1000 / Math.max(1, docsPerSec),
        memoryUnsupported: nonLlmOver,
        vramWeightGb: vramW,
        vramKvGb: workBufGb,
        vramSpecGb: 0,
        ramOffloadGb: ramOff,
        ssdSpillGb: ssdSpill,
        bottleneck: nonLlmOver
          ? {
              cls: "b-err",
              label: isEn ? "🔴 Exceeds Physical Memory (Cannot Fit)" : "🔴 물리 메모리 한도 초과 (적재 불가)",
              detail: isEn
                ? `Weights + work buffer (~${(wGb + workBufGb).toFixed(1)}G) exceed usable memory by ${fmtSpillDecimal(ssdSpill)}. Select a smaller quantization or larger-memory hardware.`
                : `가중치+작업 버퍼(~${(wGb + workBufGb).toFixed(1)}G)가 가용 메모리를 ${fmtSpillDecimal(ssdSpill)} 초과합니다. 하위 양자화 또는 상위 메모리 장비가 필요합니다.`,
            }
          : {
              cls: "b-ok",
              label: isEn ? "⚡ Batched Prefill Throughput Bound" : "⚡ 배치 프리필 처리량 중심",
              detail: isEn
                ? "Single-pass encoder without autoregressive decode; concurrent batching in TEI/vLLM maximizes throughput."
                : "디코드 없는 1-Pass 구조로 TEI/vLLM 동시 배치 시 처리량이 극대화됩니다.",
            },
        formulaNotes: nonLlmOver
          ? [
              isEn
                ? `Throughput omitted (N/A): required ~${(wGb + workBufGb).toFixed(1)} GB exceeds usable pool by ${fmtSpillDecimal(ssdSpill)}.`
                : `처리량 미산출(N/A): 필요량 ~${(wGb + workBufGb).toFixed(1)} GB가 가용 메모리를 ${fmtSpillDecimal(ssdSpill)} 초과합니다.`,
            ]
          : [
              isEn
                ? `512-token chunk baseline · ${effPhys.chipLabel} eff. ${effTf.toFixed(0)} TFLOPS`
                : `512토큰 청크 기준 · ${effPhys.chipLabel} 유효 ${effTf.toFixed(0)} TFLOPS`,
            ],
      };
    }

    if (isAudioRole(inf.role)) {
      const rtf = nonLlmOver ? 0 : Math.max(0.02, ((inf.params_b || 2) * 0.14) / Math.max(1, Math.sqrt(effTf)));
      return {
        kind: "audio",
        rtf,
        rtfRange: nonLlmOver ? [0, 0] : [rtf * 0.75, rtf * 1.3],
        memoryUnsupported: nonLlmOver,
        vramWeightGb: vramW,
        vramKvGb: workBufGb,
        vramSpecGb: 0,
        ramOffloadGb: ramOff,
        ssdSpillGb: ssdSpill,
        bottleneck: nonLlmOver
          ? {
              cls: "b-err",
              label: isEn ? "🔴 Exceeds Physical Memory (Cannot Fit)" : "🔴 물리 메모리 한도 초과 (적재 불가)",
              detail: isEn
                ? `Weights + work buffer (~${(wGb + workBufGb).toFixed(1)}G) exceed usable memory by ${fmtSpillDecimal(ssdSpill)}. Select a smaller quantization or larger-memory hardware.`
                : `가중치+작업 버퍼(~${(wGb + workBufGb).toFixed(1)}G)가 가용 메모리를 ${fmtSpillDecimal(ssdSpill)} 초과합니다. 하위 양자화 또는 상위 메모리 장비가 필요합니다.`,
            }
          : {
              cls: rtf < 0.5 ? "b-ok" : "b-warn",
              label:
                rtf < 1
                  ? isEn
                    ? "🟢 Faster than Real-Time (RTF < 1.0)"
                    : "🟢 실시간 이상 (RTF < 1.0)"
                  : isEn
                    ? "🟡 Slower than Real-Time"
                    : "🟡 실시간 미만",
              detail: isEn
                ? "RTF below 1.0 means 1 second of audio is processed in less than 1 second."
                : "RTF가 1.0 미만이면 오디오 1초를 1초보다 빠르게 처리합니다.",
            },
        formulaNotes: nonLlmOver
          ? [
              isEn
                ? `RTF omitted (N/A): required ~${(wGb + workBufGb).toFixed(1)} GB exceeds usable pool by ${fmtSpillDecimal(ssdSpill)}.`
                : `RTF 미산출(N/A): 필요량 ~${(wGb + workBufGb).toFixed(1)} GB가 가용 메모리를 ${fmtSpillDecimal(ssdSpill)} 초과합니다.`,
            ]
          : [
              isEn
                ? `RTF = processing time ÷ audio duration · ${effPhys.chipLabel}`
                : `RTF = 처리시간 ÷ 오디오길이 · ${effPhys.chipLabel}`,
            ],
      };
    }

    const unsupportedMeta: Record<string, { roleLabel: string; reason: string }> = isEn
      ? {
          gen_3d: {
            roleLabel: "3D Asset Generation",
            reason:
              "3D mesh/voxel/Gaussian splatting pipelines vary widely by resolution, texture baking, and post-processing; check VRAM fit and official benchmarks rather than tok/s or RTF.",
          },
          vision_geo: {
            roleLabel: "3D Vision / Geometry",
            reason:
              "Multi-view, point-cloud, and depth-estimation runtimes depend heavily on input view count and resolution, so single-unit throughput estimation is omitted.",
          },
          bio_science: {
            roleLabel: "Science / Bio Inference",
            reason:
              "Protein folding, molecular, and physics simulation runtimes depend on sequence length and MSA/sampling settings, so single-unit speed estimation is omitted.",
          },
        }
      : {
          gen_3d: {
            roleLabel: "3D 에셋 생성",
            reason:
              "3D 메시·복셀·가우시안 스플래팅 파이프라인은 해상도·텍스처 베이킹·후처리 조건에 따라 시간 편차가 매우 커 단순 tok/s·RTF 추정 대신 VRAM 적합도와 공식 출처를 기준으로 확인하세요.",
          },
          vision_geo: {
            roleLabel: "3D 비전·기하 추정",
            reason:
              "다중 뷰·포인트클라우드·깊이 추정 모델은 입력 뷰 수와 해상도에 따라 처리 시간이 달라 단순 청크/초·RTF 추정을 제공하지 않습니다.",
          },
          bio_science: {
            roleLabel: "과학·바이오 추론",
            reason:
              "단백질 구조·분자·물리 시뮬레이션 모델은 시퀀스 길이·MSA/샘플링 조건에 따라 소요 시간이 달라 단순 속도 추정을 제공하지 않습니다.",
          },
        };
    const meta = unsupportedMeta[inf.role] || {
      roleLabel: isEn ? "Specialized Domain" : "특수 도메인",
      reason: isEn
        ? "This model role cannot be reduced to a single Roofline speed metric, so speed estimation is omitted."
        : "해당 모델 역할은 단일 Roofline 속도 단위로 환산하기 어려워 속도 추정을 제공하지 않습니다.",
    };

    return {
      kind: "unsupported",
      role: inf.role,
      roleLabel: meta.roleLabel,
      reason: meta.reason,
      vramWeightGb: vramW,
      vramKvGb: workBufGb,
      vramSpecGb: 0,
      ramOffloadGb: ramOff,
      ssdSpillGb: ssdSpill,
      bottleneck: nonLlmOver
        ? {
            cls: "b-err",
            label: isEn ? `🔴 Exceeds Physical Memory (${meta.roleLabel})` : `🔴 물리 메모리 한도 초과 (${meta.roleLabel})`,
            detail: isEn
              ? `Weights + work buffer (~${(wGb + workBufGb).toFixed(1)}G) exceed usable memory by ${fmtSpillDecimal(ssdSpill)}. ${meta.reason}`
              : `가중치+작업 버퍼(~${(wGb + workBufGb).toFixed(1)}G)가 가용 메모리를 ${fmtSpillDecimal(ssdSpill)} 초과합니다. ${meta.reason}`,
          }
        : {
            cls: "b-data",
            label: isEn ? `ℹ️ Speed Estimate N/A (${meta.roleLabel})` : `ℹ️ 속도 추정 미지원 (${meta.roleLabel})`,
            detail: meta.reason,
          },
      formulaNotes: isEn
        ? [
            `Memory placement estimate (${effPhys.chipLabel}): VRAM weights ${vramW.toFixed(1)}G${ramOff > 1e-4 ? ` + RAM ${fmtSpillDecimal(ramOff)}` : ""}${nonLlmOver ? ` · Over Limit ${fmtSpillDecimal(ssdSpill)}` : ""}`,
            `Refer to the official Hugging Face model card benchmarks for exact generation/inference timings.`,
          ]
        : [
            `메모리 배치 추정: ${effPhys.chipLabel} 기준 가중치 VRAM ${vramW.toFixed(1)}G${ramOff > 1e-4 ? ` + RAM ${fmtSpillDecimal(ramOff)}` : ""}${nonLlmOver ? ` · 한도 초과 ${fmtSpillDecimal(ssdSpill)}` : ""}`,
            `정확한 생성·추론 소요 시간은 상단 HF 원문 모델 카드의 공식 벤치마크를 참고하세요.`,
          ],
    };
  }

  // 3. LLM (Dense & MoE) Roofline Physics Model
  const paramsB = inf.params_b || 14;
  const activeB = inf.active_b || paramsB;
  // Apply 1.8 bpw active-weight floor ONLY to fixed_quant formats (e.g. 2_31 1.18 bpw storage-eq); keep general IQ1_S at 1.75 bpw
  const rawBpw = cfg.quant.bpw || 4.7;
  const isFixedQuantFmt =
    cfg.quant.fmt === "gguf_fixed" || cfg.quant.fmt === "safetensors_fixed" || cfg.quant.fmt === "nvfp4_only";
  const bpw = isFixedQuantFmt ? Math.max(1.8, rawBpw) : rawBpw;
  const totalWeightGb = cfg.quant.wGb || (inf.bf16_eq_gb || 16) * (bpw / 16);
  // Constant-state linear RNNs (RWKV-7) keep fixed O(1) recurrent matrix state with zero KV cache growth
  const isConstState = isConstantStateRow(row, arch);
  const kvBasePer1k = isConstState ? 0 : (inf.kv_mb ?? 96) || 96;
  const kvMult = kvMultiplier(cfg.kv);
  const promptLen = cfg.promptLen || 8192;
  const maxCtxK = Math.max(4, Math.round((cfg.ctx || 32768) / 1024));

  const kvAtCtxGb = isConstState ? 0 : (maxCtxK * kvBasePer1k * kvMult) / 1024;
  const kvAtPromptGb = isConstState ? 0 : ((promptLen / 1024) * kvBasePer1k * kvMult) / 1024;
  const mmGb = inf.mmproj_gb || 0;
  const specVramGb = spec.vramAddGb || 0;
  // Match evaluateLlm/commands.ts activation overhead so full-resident vs spill boundaries never diverge
  const actOverheadGb = calcLlmEvalActGb(inf.active_b);
  // Single-node local runs on multi-node UMA clusters (llama.cpp without RPC or any non-distributed engine fitting 1 node) execute on 1 node only
  const cliCtx = getCliSafeCtx(inf, cfg.ctx || 32768, cfg.nativeCtxTokens);
  const localSingleNodeLlm = isUmaLocalSingleNodeLlm({
    row,
    arch,
    engineId: eng.id,
    wGb: totalWeightGb,
    ctx: cliCtx,
    kv: cfg.kv,
    specVramGb,
    hw,
    locale,
  });
  const effBudget = localSingleNodeLlm ? getSingleNodeHwBudget(hw, locale) : budget;
  // Resolve single-node physics when localSingleNodeLlm executes strictly on 1 node so 1-node vs N-node local runs match identically
  const singleNodePerRam = Math.max(8, Math.round((hw.ram || hw.vram || 64) / Math.max(1, hw.gpus || 1)));
  const effPhys = localSingleNodeLlm
    ? resolveHwPhysics(
        {
          ...hw,
          gpus: 1,
          vram: singleNodePerRam,
          ram: singleNodePerRam,
          clusterLink: undefined,
          profile: hw.profile ? hw.profile.replace(/_x[248]$/, "") : undefined,
        },
        tax,
        locale,
      )
    : phys;

  const fixedAuxGb = mmGb + actOverheadGb;
  const fixedInVram = effBudget.isCpuOnly ? 0 : kvAtPromptGb + fixedAuxGb + specVramGb;
  const totalNeedGb = totalWeightGb + kvAtPromptGb + fixedAuxGb + (effBudget.isCpuOnly ? 0 : specVramGb);

  // Cap actual VRAM/RAM resident buckets strictly within usable capacity and track per-tier KV residency for Roofline bandwidth
  let vramFixedGb = 0;
  let vramSpecResGb = 0;
  let vramKvResGb = 0;
  let vramWeightGb = 0;
  let ramFixedGb = 0;
  let ramKvResGb = 0;
  let ssdKvSpillGb = 0;
  let ramWeightGb = 0;
  let ramOffloadGb = 0;
  let weightSsdSpillGb = 0;
  let extraFixedOverflow = 0;
  let ssdSpillGb = 0;

  if (effBudget.isCpuOnly) {
    ramFixedGb = Math.min(fixedAuxGb, effBudget.usableRam);
    const ramAfterFixed = Math.max(0, effBudget.usableRam - ramFixedGb);
    ramKvResGb = Math.min(kvAtPromptGb, ramAfterFixed);
    ssdKvSpillGb = Math.max(0, kvAtPromptGb - ramKvResGb);
    const ramAfterKv = Math.max(0, ramAfterFixed - ramKvResGb);
    ramWeightGb = Math.min(totalWeightGb, ramAfterKv);
    ramOffloadGb = ramWeightGb + ramKvResGb;
    const fixedCpuNeed = kvAtPromptGb + fixedAuxGb;
    extraFixedOverflow = Math.max(0, fixedCpuNeed - effBudget.usableRam);
    weightSsdSpillGb = Math.max(0, totalWeightGb - ramWeightGb);
    ssdSpillGb = Math.max(0, totalNeedGb - effBudget.usableRam);
  } else {
    let remVram = effBudget.usableVram;
    vramFixedGb = Math.min(fixedAuxGb, remVram);
    remVram = Math.max(0, remVram - vramFixedGb);
    vramSpecResGb = Math.min(specVramGb, remVram);
    remVram = Math.max(0, remVram - vramSpecResGb);
    vramKvResGb = Math.min(kvAtPromptGb, remVram);
    remVram = Math.max(0, remVram - vramKvResGb);
    vramWeightGb = Math.min(totalWeightGb, remVram);

    const remainingAfterVram = Math.max(0, totalWeightGb - vramWeightGb);
    const fixedVramOverflow = Math.max(0, fixedInVram - effBudget.usableVram);
    const kvVramOverflow = Math.max(0, kvAtPromptGb - vramKvResGb);

    if (!eng.supportsOffload) {
      // Non-offload engines cannot spill into system RAM; full VRAM deficit is exact totalNeedGb - usableVram
      ramWeightGb = 0;
      ramOffloadGb = 0;
      ssdKvSpillGb = kvVramOverflow;
      weightSsdSpillGb = remainingAfterVram;
      extraFixedOverflow = fixedVramOverflow;
      ssdSpillGb = Math.max(0, totalNeedGb - effBudget.usableVram);
    } else if (effBudget.isUnified) {
      ramWeightGb = 0;
      ramOffloadGb = 0;
      ssdKvSpillGb = kvVramOverflow;
      weightSsdSpillGb = remainingAfterVram;
      extraFixedOverflow = fixedVramOverflow;
      ssdSpillGb = Math.max(0, totalNeedGb - effBudget.usableVram);
    } else {
      const ramBudgetForOffload = Math.max(0, effBudget.usableRam - DISCRETE_RAM_WORKBUF_GB);
      const nonKvFixedOverflow = Math.max(0, fixedAuxGb + specVramGb - (vramFixedGb + vramSpecResGb));
      const ramNonKvFixedGb = Math.min(nonKvFixedOverflow, ramBudgetForOffload);
      ramKvResGb = Math.min(kvVramOverflow, Math.max(0, ramBudgetForOffload - ramNonKvFixedGb));
      ssdKvSpillGb = Math.max(0, kvVramOverflow - ramKvResGb);
      const ramFixedOverflowGb = Math.min(fixedVramOverflow, ramBudgetForOffload);
      const ramLeftForWeights = Math.max(0, ramBudgetForOffload - ramFixedOverflowGb);
      ramWeightGb = Math.min(remainingAfterVram, ramLeftForWeights);
      ramOffloadGb = ramWeightGb + ramFixedOverflowGb;
      extraFixedOverflow = Math.max(0, fixedVramOverflow - ramFixedOverflowGb);
      weightSsdSpillGb = Math.max(0, remainingAfterVram - ramWeightGb);
      ssdSpillGb = weightSsdSpillGb + extraFixedOverflow;
    }
  }

  // Unified >1e-4 unsupported-path detection BEFORE speed/cliff calculation
  const unsupportedNoOffload =
    !effBudget.isCpuOnly && !eng.supportsOffload && (ramOffloadGb > 1e-4 || ssdSpillGb > 1e-4);
  const unsupportedNoNvme = !unsupportedNoOffload && !eng.supportsNvme && ssdSpillGb > 1e-4;
  const memoryUnsupported = unsupportedNoOffload || unsupportedNoNvme;
  const memoryUnsupportedReason: PerfLlmResult["memoryUnsupportedReason"] = unsupportedNoOffload
    ? eng.supportsNvme
      ? "tensorfold_unverified"
      : "no_offload"
    : unsupportedNoNvme
      ? "no_nvme"
      : undefined;

  const isOffloaded = !memoryUnsupported && (ramOffloadGb > OFFLOAD_THRESHOLD_GB || ssdSpillGb > NVME_SPILL_THRESHOLD_GB);
  const isNvme = !memoryUnsupported && ssdSpillGb > NVME_SPILL_THRESHOLD_GB;

  const activeWeightGb = Math.min(totalWeightGb, activeB * (bpw / 8) * 1.05);

  let vramActiveRatio = memoryUnsupported ? 0 : totalWeightGb > 0 ? vramWeightGb / totalWeightGb : 1.0;
  if (!memoryUnsupported && inf.is_moe && isOffloaded && vramWeightGb > 0) {
    const rawFrac = vramWeightGb / totalWeightGb;
    vramActiveRatio = eng.expertCache
      ? Math.min(0.92, 0.24 + 0.76 * Math.pow(rawFrac, 0.55))
      : Math.min(0.85, 0.18 + 0.68 * rawFrac);
  } else if (!memoryUnsupported && !inf.is_moe && isOffloaded) {
    vramActiveRatio = vramWeightGb / Math.max(0.1, totalWeightGb);
  }
  if (effBudget.isCpuOnly || memoryUnsupported) vramActiveRatio = 0;

  const remActiveRatio = memoryUnsupported ? 0 : Math.max(0, 1 - vramActiveRatio);
  const nonVramTot = ramWeightGb + ssdSpillGb;
  const ramActiveRatio = !memoryUnsupported && nonVramTot > 0 ? remActiveRatio * (ramWeightGb / nonVramTot) : 0;
  const ssdActiveRatio = !memoryUnsupported && nonVramTot > 0 ? remActiveRatio * (ssdSpillGb / nonVramTot) : 0;

  const tpCount = effBudget.isCpuOnly || localSingleNodeLlm ? 1 : hw.gpus || 1;
  const tpEff =
    tpCount === 1
      ? 1.0
      : hw.plat === "apple"
        ? getMacClusterTpEff(tpCount, inferMacClusterLink(hw))
        : budget.isUnified
          ? tpCount === 2
            ? 1.72
            : tpCount === 3
              ? 2.45
              : tpCount === 4
                ? 3.15
                : tpCount === 8
                  ? 5.6
                  : Math.pow(tpCount, 0.8)
          : tpCount === 2
            ? 1.8
            : tpCount === 4
              ? 3.35
              : tpCount === 8
                ? 6.1
                : Math.pow(tpCount, 0.84);
  const vramUtil =
    eng.id === "basalt" || eng.id === "infernix" || eng.id === "tensorfold" || eng.id === "halogen" || eng.id === "caldera" || eng.id === "radiance"
      ? 0.8
      : eng.id === "vllm" || eng.id === "sglang" || eng.id === "exl3" || eng.id === "mlx" || eng.id === "gufo" || eng.id === "crucible" || eng.id === "hipfire" || eng.id === "hipengine"
        ? 0.76
        : 0.7;
  const effVramBw = Math.max(1, effPhys.vramBw * vramUtil * tpEff);

  const ramUtil =
    eng.id === "strata" || eng.id === "maya" || eng.id === "basalt" || eng.id === "caldera" || eng.id === "crucible"
      ? 0.78
      : eng.id === "ktransformers" || eng.id === "radiance"
        ? 0.76
        : eng.id === "ik_llama" || eng.id === "hipengine" || eng.id === "hipfire"
          ? 0.74
          : 0.62;
  const cpuDequantPenalty = bpw < 2.3 ? 0.54 : bpw < 3.2 ? 0.72 : 1.0;
  const pcieAssist =
    !budget.isCpuOnly &&
    !budget.isUnified &&
    (eng.id === "strata" || eng.id === "maya" || eng.id === "basalt" || eng.id === "ktransformers" || eng.id === "caldera" || eng.id === "radiance")
      ? effPhys.pcieBw * (eng.id === "ktransformers" ? 0.25 : 0.35)
      : 0;
  const effRamBw = Math.max(15, (effPhys.ramBw * ramUtil + pcieAssist) * cpuDequantPenalty);
  const effNvmeBw = Math.max(1.8, effPhys.nvmeBw * 0.58);

  let kvReadFactor = 1.0;
  if (arch?.kvScaling === "swa_capped") kvReadFactor = 0.35;
  else if (arch?.kvScaling === "linear_low") kvReadFactor = 0.4;
  else if (arch?.kvScaling === "mla_compressed") kvReadFactor = 0.65;
  const kvReadGb = isConstState ? 0 : kvAtPromptGb * kvReadFactor;

  // Charge KV reads against the actual tier holding that KV (VRAM / host RAM / NVMe)
  const kvVramShare = kvAtPromptGb > 1e-6 ? vramKvResGb / kvAtPromptGb : 1;
  const kvRamShare = kvAtPromptGb > 1e-6 ? ramKvResGb / kvAtPromptGb : 0;
  const kvSsdShare = kvAtPromptGb > 1e-6 ? ssdKvSpillGb / kvAtPromptGb : 0;
  const kvReadVramGb = kvReadGb * kvVramShare;
  const kvReadRamGb = kvReadGb * kvRamShare;
  const kvReadSsdGb = kvReadGb * kvSsdShare;

  const tVram = effBudget.isCpuOnly ? 0 : (activeWeightGb * vramActiveRatio + kvReadVramGb) / effVramBw;
  const tRam = (activeWeightGb * ramActiveRatio + kvReadRamGb) / effRamBw;
  const tSsd = (activeWeightGb * ssdActiveRatio + kvReadSsdGb) / effNvmeBw;
  const kernelLaunchSec = 0.0018 + (tpCount > 1 ? 0.0007 * Math.log2(tpCount) : 0) + (isOffloaded ? 0.0065 : 0);

  let baseDecodeTps = memoryUnsupported ? 0 : 1.0 / Math.max(0.001, tVram + tRam + tSsd + kernelLaunchSec);
  if (!memoryUnsupported) baseDecodeTps *= attn.decodeMult || 1.0;

  let specLow = 1.0;
  let specHigh = 1.0;
  if (!memoryUnsupported && spec.id !== "none") {
    const specRange = isOffloaded ? spec.speedupHybrid : spec.speedupGpu;
    specLow = specRange[0];
    specHigh = specRange[1];
    if (spec.id === "dmtp" && promptLen >= 131072) {
      specLow = Math.max(1.0, specLow * 0.68);
      specHigh = Math.max(1.05, specHigh * 0.72);
    }
    if (isNvme) {
      specLow = Math.min(specLow, 1.0);
      specHigh = Math.min(specHigh, 1.08);
    }
  }
  const specMid = memoryUnsupported ? 1.0 : (specLow + specHigh) / 2;
  const decodeTps = memoryUnsupported ? 0 : baseDecodeTps * specMid;
  const decodeRange: [number, number] = memoryUnsupported
    ? [0, 0]
    : [baseDecodeTps * specLow * 0.82, baseDecodeTps * specHigh * 1.16];
  const tpotMs = memoryUnsupported ? 0 : 1000 / Math.max(0.05, decodeTps);

  const isM5Neural = Boolean(hw.plat === "apple" && hw.macChip && MAC_CHIP_BY_ID[hw.macChip]?.neuralAccel);
  const peakTf =
    bpw <= 5 && (isBlackwellClass(hw.plat) || isM5Neural)
      ? effPhys.fp4Tf
      : bpw <= 9 && (isBlackwellClass(hw.plat) || hw.plat === "ada" || isM5Neural)
        ? effPhys.fp8Tf
        : effPhys.fp16Tf;
  const prefillUtil = budget.isCpuOnly ? 0.42 : isOffloaded ? 0.32 : 0.54;
  const effTf = Math.max(2, peakTf * prefillUtil * (tpCount === 1 ? 1 : Math.pow(tpCount, 0.86)));

  const linearFlopsG = 2.0 * activeB;
  const hiddenFactor = Math.max(0.12, Math.sqrt(activeB) * 0.045);
  let attnFlopsG = 0;
  const kvScale = arch?.kvScaling || "quadratic";
  if (isConstState) {
    attnFlopsG = 0;
  } else if (kvScale === "linear_low") {
    attnFlopsG = hiddenFactor * (promptLen / 1024) * 0.22;
  } else if (kvScale === "swa_capped") {
    attnFlopsG = hiddenFactor * (promptLen / 1024) * 0.25;
  } else if (kvScale === "mla_compressed") {
    attnFlopsG = hiddenFactor * Math.min(promptLen / 1024, 32) * 0.35 + hiddenFactor * (promptLen / 1024) * 0.14;
  } else {
    attnFlopsG = hiddenFactor * (promptLen / 1024) * 0.95;
  }
  const totalGflopsPerTok = linearFlopsG + attnFlopsG;
  let prefillComputeTps = ((effTf * 1000) / Math.max(1, totalGflopsPerTok)) * (attn.prefillMult || 1.0);

  if (isOffloaded) {
    const chunkToks = 512;
    const streamSecPerChunk = ramWeightGb / effRamBw + ssdSpillGb / effNvmeBw;
    const streamPrefillCap = (chunkToks / Math.max(0.05, streamSecPerChunk)) * (inf.is_moe ? 1.35 : 1.0);
    prefillComputeTps = Math.min(prefillComputeTps, streamPrefillCap);
  }

  const prefillTps = memoryUnsupported ? 0 : Math.max(1.0, prefillComputeTps);
  const prefillRange: [number, number] = memoryUnsupported ? [0, 0] : [prefillTps * 0.78, prefillTps * 1.24];
  const ttftSec = memoryUnsupported ? 0 : promptLen / prefillTps + (isNvme ? 0.8 : isOffloaded ? 0.18 : 0.04);
  const ttftRange: [number, number] = memoryUnsupported ? [0, 0] : [ttftSec * 0.8, ttftSec * 1.28];

  let bottleneck;
  // Check engine offload/NVMe capability BEFORE attributing overflow to NVMe SSD streaming
  if (unsupportedNoOffload) {
    const overGb = ssdSpillGb;
    const isTensorFold = memoryUnsupportedReason === "tensorfold_unverified";
    bottleneck = {
      cls: overGb > NVME_SPILL_THRESHOLD_GB ? "b-err" : "b-warn",
      label: isTensorFold
        ? isEn
          ? "⚠️ Exceeds Full-VRAM Limit (No Verified Offload Path for This Config)"
          : "⚠️ 풀 VRAM 한도 초과 (현재 구성 검증 오프로드 경로 없음)"
        : isEn
          ? "⚠️ Exceeds Full-VRAM Limit (Engine Requires Full VRAM)"
          : "⚠️ 풀 VRAM 한도 초과 (선택 엔진 오프로드 미지원)",
      detail: isTensorFold
        ? isEn
          ? `Exceeds usable VRAM by ${fmtSpillDecimal(overGb)} at ${fmtCtx(promptLen)} input (total needed ${totalNeedGb.toFixed(1)}G vs usable ${effBudget.usableVram.toFixed(1)}G); ${eng.name} has no host RAM offload and no verified offload/streaming path modeled for this config${hw.plat === "apple" ? " (Apple SSD FSR is not modeled or auto-enabled here)" : ""}. Switch engine or lower quant/KV/prompt length.`
          : `${fmtCtx(promptLen)} 입력 기준 가용 VRAM을 ${fmtSpillDecimal(overGb)} 초과합니다(총 필요 ${totalNeedGb.toFixed(1)}G / 가용 ${effBudget.usableVram.toFixed(1)}G · ${eng.name}은 RAM 오프로드 미지원이며 현재 구성에 검증된 오프로드·스트리밍 경로가 모델링되지 않았습니다${hw.plat === "apple" ? " — Apple SSD FSR 경로는 자동 활성화·추정하지 않음" : ""}). 엔진을 변경하거나 하위 양자화·KV·입력 길이로 낮추세요.`
        : isEn
          ? `Exceeds usable VRAM by ${fmtSpillDecimal(overGb)} at ${fmtCtx(promptLen)} input (total needed ${totalNeedGb.toFixed(1)}G vs usable ${effBudget.usableVram.toFixed(1)}G); ${eng.name} does not support host RAM offload or NVMe streaming. Switch engine or lower quant/KV/prompt length.`
          : `${fmtCtx(promptLen)} 입력 기준 가용 VRAM을 ${fmtSpillDecimal(overGb)} 초과합니다(총 필요 ${totalNeedGb.toFixed(1)}G / 가용 ${effBudget.usableVram.toFixed(1)}G · ${eng.name}은 RAM 오프로드·NVMe 스트리밍 미지원). 엔진을 변경하거나 하위 양자화·KV·입력 길이로 낮추세요.`,
    };
  } else if (unsupportedNoNvme) {
    bottleneck = {
      cls: ssdSpillGb > NVME_SPILL_THRESHOLD_GB ? "b-err" : "b-warn",
      label: isEn
        ? "⚠️ Exceeds Usable Memory (Engine Does Not Support NVMe Streaming)"
        : "⚠️ 가용 메모리 초과 (선택 엔진 NVMe 스트리밍 미지원)",
      detail: isEn
        ? `Exceeds usable memory by ${fmtSpillDecimal(ssdSpillGb)} at ${fmtCtx(promptLen)} input; ${eng.name} does not support NVMe SSD streaming. Switch to llama.cpp/Strata/ik_llama or lower quant/KV/input.`
        : `${fmtCtx(promptLen)} 입력 기준 가용 메모리를 ${fmtSpillDecimal(ssdSpillGb)} 초과합니다(${eng.name}은 NVMe SSD 스트리밍 미지원). llama.cpp·Strata·ik_llama로 전환하거나 하위 양자화·KV·입력 길이로 낮추세요.`,
    };
  } else if (isNvme) {
    bottleneck = {
      cls: "b-err",
      label: isEn ? "💾 NVMe SSD Streaming Bottleneck (Extreme)" : "💾 NVMe SSD 스트리밍 병목 (극한 똥꼬쇼)",
      detail:
        extraFixedOverflow > 1e-4
          ? isEn
            ? `${ssdSpillGb.toFixed(1)}G total memory overflow (${weightSsdSpillGb.toFixed(1)}G weights + ${extraFixedOverflow.toFixed(1)}G fixed KV/act/projector buffers) streams from NVMe SSD (~${effNvmeBw.toFixed(1)} GB/s eff.). Estimated decode is ~${decodeRange[0].toFixed(1)}–${decodeRange[1].toFixed(1)} tok/s, disk-bandwidth bound.`
            : `총 ${ssdSpillGb.toFixed(1)}G 메모리 초과(가중치 ${weightSsdSpillGb.toFixed(1)}G + 고정 KV/활성/프로젝터 버퍼 ${extraFixedOverflow.toFixed(1)}G)가 NVMe SSD(${effNvmeBw.toFixed(1)} GB/s 유효)로 넘칩니다. 추정 Decode는 약 ${decodeRange[0].toFixed(1)}~${decodeRange[1].toFixed(1)} tok/s로 디스크 대역폭이 병목입니다.`
          : isEn
            ? `${ssdSpillGb.toFixed(1)}G of weights overflow RAM and stream from NVMe SSD (~${effNvmeBw.toFixed(1)} GB/s eff.). Estimated decode is ~${decodeRange[0].toFixed(1)}–${decodeRange[1].toFixed(1)} tok/s, disk-bandwidth bound.`
            : `가중치 중 ${ssdSpillGb.toFixed(1)}G가 RAM을 초과해 NVMe SSD(${effNvmeBw.toFixed(1)} GB/s 유효)에서 스트리밍됩니다. 추정 Decode는 약 ${decodeRange[0].toFixed(1)}~${decodeRange[1].toFixed(1)} tok/s로 디스크 대역폭이 병목입니다.`,
    };
  } else if (budget.isCpuOnly) {
    bottleneck = {
      cls: "b-warn",
      label: isEn ? "🧠 CPU + System RAM Bandwidth Bound" : "🧠 CPU + 시스템 RAM 대역폭 병목",
      detail: inf.is_moe
        ? isEn
          ? `Running without GPU over system RAM bandwidth (~${effRamBw.toFixed(0)} GB/s eff.). Smaller active-parameter (${activeB}B) MoE models scale best.`
          : `GPU 없이 RAM 대역폭(~${effRamBw.toFixed(0)} GB/s 유효)으로 추론합니다. 활성 파라미터(${activeB}B)가 작은 MoE일수록 유리합니다.`
        : isEn
          ? `Running without GPU over system RAM bandwidth (~${effRamBw.toFixed(0)} GB/s eff.). All ${paramsB}B weights read every token; lower quantization (Q4/IQ4) directly improves speed.`
          : `GPU 없이 RAM 대역폭(~${effRamBw.toFixed(0)} GB/s 유효)으로 추론합니다. 매 토큰 전체 가중치(${paramsB}B)를 읽으므로 하위 양자화(Q4/IQ4)가 속도에 직접 유리합니다.`,
    };
  } else if (isOffloaded) {
    bottleneck = {
      cls: "b-warn",
      label: inf.is_moe
        ? eng.expertCache
          ? isEn
            ? "🔄 RAM Offload + ExpertCache Bottleneck"
            : "🔄 RAM 오프로드 + ExpertCache 병목"
          : isEn
            ? "🔄 System RAM Bandwidth Bound (MoE Offload)"
            : "🔄 시스템 RAM 대역폭 병목 (MoE 오프로드)"
        : isEn
          ? "🔄 System RAM Bandwidth Bound (Weight Offload)"
          : "🔄 시스템 RAM 대역폭 병목 (가중치 오프로드)",
      detail: inf.is_moe
        ? isEn
          ? `~${Math.round(vramActiveRatio * 100)}% of active reads hit VRAM (${effVramBw.toFixed(0)} GB/s) and ~${Math.round(ramActiveRatio * 100)}% stream from RAM (${effRamBw.toFixed(0)} GB/s).`
          : `활성 연산의 ~${Math.round(vramActiveRatio * 100)}%는 VRAM(${effVramBw.toFixed(0)} GB/s), ~${Math.round(ramActiveRatio * 100)}%는 RAM(${effRamBw.toFixed(0)} GB/s)에서 처리합니다.`
        : isEn
          ? `~${Math.round(vramActiveRatio * 100)}% of weights hit VRAM (${effVramBw.toFixed(0)} GB/s) and ~${Math.round(ramActiveRatio * 100)}% stream from RAM (${effRamBw.toFixed(0)} GB/s).`
          : `전체 가중치의 ~${Math.round(vramActiveRatio * 100)}%는 VRAM(${effVramBw.toFixed(0)} GB/s), ~${Math.round(ramActiveRatio * 100)}%는 RAM(${effRamBw.toFixed(0)} GB/s)에서 처리합니다.`,
    };
  } else if (ssdSpillGb > 1e-4) {
    bottleneck = {
      cls: "b-warn",
      label: isEn
        ? "⚠️ Exceeds Full-Resident Memory Limit (Swap Risk)"
        : "⚠️ 풀상주 메모리 한도 초과 (스왑/OOM 주의)",
      detail: isEn
        ? `Exceeds usable memory by ${fmtNvmeSpill(ssdSpillGb)} at ${fmtCtx(promptLen)} input; lower prompt length/context or choose smaller quantization/KV to stay fully resident.`
        : `${fmtCtx(promptLen)} 입력 기준 가용 메모리를 ${fmtNvmeSpill(ssdSpillGb)} 초과합니다. 입력 길이·문맥을 줄이거나 하위 양자화/KV 압축으로 낮추면 풀상주를 유지합니다.`,
    };
  } else if (ramWeightGb > 1e-4) {
    bottleneck = {
      cls: "b-warn",
      label: isEn
        ? "🔄 Minor RAM Offload (Exceeds Full VRAM)"
        : "🔄 소량 RAM 오프로드 (풀 VRAM 소폭 초과)",
      detail: isEn
        ? `${fmtSpillDecimal(ramWeightGb)} of weights spill to system RAM at ${fmtCtx(promptLen)} input; lower prompt length, quantization, or KV cache to stay fully resident in VRAM.`
        : `${fmtCtx(promptLen)} 입력 기준 가중치 ${fmtSpillDecimal(ramWeightGb)}가 시스템 RAM으로 오프로드됩니다. 입력 길이·양자화·KV를 낮추면 VRAM 풀상주를 유지합니다.`,
    };
  } else if (attnFlopsG > linearFlopsG * 0.65 && promptLen >= 32768) {
    bottleneck = {
      cls: "b-nat",
      label: isEn ? "🧮 Long-Context Attention Compute Bound (Prefill)" : "🧮 장문맥 어텐션 연산 병목 (Prefill)",
      detail: isEn
        ? `At ${Math.round(promptLen / 1024)}K input, attention dominates compute. FA3/FA4/FlashMLA kernels and linear/sparse (GDN/MLA/SWA) architectures give major gains.`
        : `${Math.round(promptLen / 1024)}K 입력에서 어텐션 비중이 커집니다. FA3/FA4·FlashMLA 커널 및 선형/희소(GDN/MLA/SWA) 아키텍처의 이점이 극대화됩니다.`,
    };
  } else {
    const engCliSpecs = new Set(getEngineCliSpecMethods(eng));
    const availCliSpecs = (arch?.specSupport || []).filter((s) => s !== "none" && engCliSpecs.has(s));
    const specHint =
      specMid > 1.01
        ? isEn
          ? `Speculative decoding (${spec.short}) directly boosts decode throughput.`
          : `투기적 디코딩(${spec.short})이 디코드 속도를 직접 끌어올립니다.`
        : availCliSpecs.length > 0
          ? isEn
            ? "Enable speculative decoding in tab ④ for additional decode speedup."
            : "④ 탭에서 투기적 디코딩을 켜면 디코드 속도를 추가로 끌어올릴 수 있습니다."
          : "";
    const specSuffix = specHint ? ` ${specHint}` : "";
    const memObjEn = isConstState ? "weights and O(1) recurrent state" : "weights and KV cache";
    const memObjKo = isConstState ? "가중치와 O(1) 고정 상태가" : "가중치와 KV 캐시가";
    bottleneck = {
      cls: "b-ok",
      label: budget.isUnified
        ? isEn
          ? "⚡ Unified Memory (UMA) Bandwidth Bound (Full Resident)"
          : "⚡ 통합메모리(UMA) 대역폭 병목 (풀 상주)"
        : isEn
          ? "⚡ VRAM Bandwidth Bound (Ideal)"
          : "⚡ VRAM 대역폭 병목 (가장 이상적)",
      detail: budget.isUnified
        ? isEn
          ? `All ${memObjEn} stay fully resident in ${effPhys.chipLabel} unified memory (~${effVramBw.toFixed(0)} GB/s eff.).${specSuffix}`
          : `전체 ${memObjKo} ${effPhys.chipLabel} 통합메모리(${effVramBw.toFixed(0)} GB/s 유효)에 풀 상주합니다.${specSuffix}`
        : isEn
          ? `All ${memObjEn} stay fully resident in GPU VRAM (~${effVramBw.toFixed(0)} GB/s eff.).${specSuffix}`
          : `전체 ${memObjKo} GPU VRAM(${effVramBw.toFixed(0)} GB/s 유효)에 풀 상주합니다.${specSuffix}`,
    };
  }

  const ssdNoteTagEn = eng.supportsOffload && eng.supportsNvme ? "NVMe" : "Over";
  const ssdNoteTagKo = eng.supportsOffload && eng.supportsNvme ? "NVMe" : "초과";
  const virtualMultiNodeUnverified = tpCount > 1 && !engineSupportsDistributedCli(eng.id, budget.isUnified);
  // Distinguish discrete multi-GPU single-host setups from multi-node UMA clusters
  const virtualMultiNoteEn = virtualMultiNodeUnverified
    ? budget.isUnified
      ? `Virtual pooled multi-node estimate (${tpCount} nodes): ${eng.name} has no verified multi-node distributed CLI here; actual distributed execution requires a distributed engine (e.g. vLLM Ray/NCCL, llama.cpp --rpc, or MLX).`
      : `Virtual pooled multi-GPU estimate (${tpCount}× GPUs): ${eng.name} has no verified multi-GPU split CLI here; actual multi-GPU execution requires a multi-GPU engine (e.g. vLLM --tensor-parallel-size, llama.cpp, or ExLlamaV3).`
    : null;
  const virtualMultiNoteKo = virtualMultiNodeUnverified
    ? budget.isUnified
      ? `※ 다중 노드 가상 합산 추정치(${tpCount}노드): ${eng.name}은 검증된 다중 노드 분산 CLI가 없어 실제 분산 실행에는 vLLM(Ray/NCCL)·llama.cpp(--rpc)·MLX 등 분산 지원 엔진이 필요합니다.`
      : `※ 다중 GPU 가상 합산 추정치(${tpCount}× GPU): ${eng.name}은 검증된 다중 GPU 분할 CLI가 없어 실제 다중 GPU 실행에는 vLLM(TP)·llama.cpp·ExLlamaV3 등 다중 GPU 지원 엔진이 필요합니다.`
    : null;

  // Separate weight tier split from KV tier split so denominators are explicit
  const wSplitEn = `VRAM ${Math.round(vramActiveRatio * 100)}% / RAM ${Math.round(ramActiveRatio * 100)}%${ssdActiveRatio > 0.01 ? ` / ${ssdNoteTagEn} ${Math.round(ssdActiveRatio * 100)}%` : ""}`;
  const wSplitKo = `VRAM ${Math.round(vramActiveRatio * 100)}% / RAM ${Math.round(ramActiveRatio * 100)}%${ssdActiveRatio > 0.01 ? ` / ${ssdNoteTagKo} ${Math.round(ssdActiveRatio * 100)}%` : ""}`;
  const kvSplitPartsEn: string[] = [];
  const kvSplitPartsKo: string[] = [];
  if (kvReadGb > 1e-4) {
    if (kvVramShare > 0.005 || (kvRamShare <= 0.005 && kvSsdShare <= 0.005)) {
      kvSplitPartsEn.push(`VRAM ${Math.round(kvVramShare * 100)}%`);
      kvSplitPartsKo.push(`VRAM ${Math.round(kvVramShare * 100)}%`);
    }
    if (kvRamShare > 0.005) {
      kvSplitPartsEn.push(`RAM ${Math.round(kvRamShare * 100)}%`);
      kvSplitPartsKo.push(`RAM ${Math.round(kvRamShare * 100)}%`);
    }
    if (kvSsdShare > 0.005) {
      kvSplitPartsEn.push(`${ssdNoteTagEn} ${Math.round(kvSsdShare * 100)}%`);
      kvSplitPartsKo.push(`${ssdNoteTagKo} ${Math.round(kvSsdShare * 100)}%`);
    }
  }
  const kvSplitTailEn = kvSplitPartsEn.length ? ` (${kvSplitPartsEn.join(" / ")})` : "";
  const kvSplitTailKo = kvSplitPartsKo.length ? ` (${kvSplitPartsKo.join(" / ")})` : "";

  const formulaNotes = memoryUnsupported
    ? isEn
      ? [
          `Execution blocked at ${fmtCtx(promptLen)} input: total required ${totalNeedGb.toFixed(2)} GB (weights ${totalWeightGb.toFixed(2)} GB + KV ${kvAtPromptGb.toFixed(2)} GB + fixed act/proj ${fixedAuxGb.toFixed(2)} GB${specVramGb > 0 ? ` + spec ${specVramGb.toFixed(2)} GB` : ""}) exceeds ${eng.name} supported pool (usable VRAM ${effBudget.usableVram.toFixed(1)} GB${eng.supportsOffload && !effBudget.isUnified ? ` + usable RAM ${Math.max(0, effBudget.usableRam - DISCRETE_RAM_WORKBUF_GB).toFixed(1)} GB` : ""}).`,
          `Throughput / TTFT omitted (N/A): no fallback NVMe streaming speed is simulated when the selected engine does not support the required overflow path.`,
          ...(virtualMultiNoteEn ? [virtualMultiNoteEn] : []),
        ]
      : [
          `${fmtCtx(promptLen)} 입력 기준 실행 불가: 총 필요 ${totalNeedGb.toFixed(2)} GB(가중치 ${totalWeightGb.toFixed(2)} GB + KV ${kvAtPromptGb.toFixed(2)} GB + 고정 활성/프로젝터 ${fixedAuxGb.toFixed(2)} GB${specVramGb > 0 ? ` + 투기 ${specVramGb.toFixed(2)} GB` : ""})가 ${eng.name} 지원 풀(가용 VRAM ${effBudget.usableVram.toFixed(1)} GB${eng.supportsOffload && !effBudget.isUnified ? ` + 가용 RAM ${Math.max(0, effBudget.usableRam - DISCRETE_RAM_WORKBUF_GB).toFixed(1)} GB` : ""})을 초과합니다.`,
          `속도·TTFT 미산출(N/A): 선택 엔진이 해당 초과 경로를 지원하지 않으므로 가상의 NVMe 스트리밍 속도를 계산하지 않습니다.`,
          ...(virtualMultiNoteKo ? [virtualMultiNoteKo] : []),
        ]
    : isEn
      ? [
          `Roofline baseline: ${effPhys.chipLabel} · eff. VRAM ${effVramBw.toFixed(0)} GB/s · eff. RAM ${effRamBw.toFixed(0)} GB/s · eff. compute ${effTf.toFixed(0)} TFLOPS`,
          isConstState
            ? `Active reads/token: weights ${activeWeightGb.toFixed(2)} GB (${activeB}B active × ${bpw}bpw · ${wSplitEn}) + fixed O(1) RNN state (KV 0 GB)`
            : `Active reads/token: weights ${activeWeightGb.toFixed(2)} GB (${activeB}B active × ${bpw}bpw · ${wSplitEn}) + KV ${kvReadGb.toFixed(2)} GB${kvSplitTailEn}`,
          `Attention scaling: ${arch ? arch.attnComplexity : "O(L²)"} (${
            effectiveAttnId !== cfg.attnId && cfg.attnId !== "auto"
              ? `${tax.attentionKernels[cfg.attnId]?.short || cfg.attnId} — ${eng.name} CLI auto-selects natively, baseline ${attn.prefillMult.toFixed(2)}× / ${attn.decodeMult.toFixed(2)}×`
              : `${attn.short} prefill ${attn.prefillMult.toFixed(2)}× / decode ${attn.decodeMult.toFixed(2)}×`
          })`,
          `Speculative decoding (${spec.short}): base ${baseDecodeTps.toFixed(1)} tok/s × ${specMid.toFixed(2)}× → ${decodeTps.toFixed(1)} tok/s (analytical physics estimate; actual speed may vary ±20%+ by prompt, batch, and driver)`,
          ...(virtualMultiNoteEn ? [virtualMultiNoteEn] : []),
        ]
      : [
          `Roofline 기준 장비: ${effPhys.chipLabel} · VRAM 유효 ${effVramBw.toFixed(0)} GB/s · RAM 유효 ${effRamBw.toFixed(0)} GB/s · 연산 유효 ${effTf.toFixed(0)} TFLOPS`,
          isConstState
            ? `토큰당 활성 읽기: 가중치 ${activeWeightGb.toFixed(2)} GB (${activeB}B 활성 × ${bpw}bpw · ${wSplitKo}) + 고정 O(1) RNN 상태 (KV 캐시 0 GB)`
            : `토큰당 활성 읽기: 가중치 ${activeWeightGb.toFixed(2)} GB (${activeB}B 활성 × ${bpw}bpw · ${wSplitKo}) + KV ${kvReadGb.toFixed(2)} GB${kvSplitTailKo}`,
          `어텐션 스케일링: ${arch ? arch.attnComplexity : "O(L²)"} (${
            effectiveAttnId !== cfg.attnId && cfg.attnId !== "auto"
              ? `${tax.attentionKernels[cfg.attnId]?.short || cfg.attnId} — ${eng.name} CLI 자동 선택 기준 ${attn.prefillMult.toFixed(2)}× / ${attn.decodeMult.toFixed(2)}×`
              : `${attn.short} 프리필 ${attn.prefillMult.toFixed(2)}× / 디코드 ${attn.decodeMult.toFixed(2)}×`
          })`,
          `투기적 디코딩(${spec.short}): 기본 ${baseDecodeTps.toFixed(1)} tok/s × ${specMid.toFixed(2)}× → ${decodeTps.toFixed(1)} tok/s (※ 물리 모델 기반 추정치이며 실측은 프롬프트·온도·배치·드라이버에 따라 ±20% 이상 차이 날 수 있음)`,
          ...(virtualMultiNoteKo ? [virtualMultiNoteKo] : []),
        ];

  return {
    kind: "llm",
    decodeTps,
    decodeRange,
    baseDecodeTps,
    tpotMs,
    prefillTps,
    prefillRange,
    ttftSec,
    ttftRange,
    promptLen,
    specMid,
    vramWeightGb,
    vramKvGb: vramKvResGb,
    vramSpecGb: vramSpecResGb,
    vramFixedGb,
    ramFixedGb,
    totalNeedGb,
    localSingleNode: localSingleNodeLlm,
    memoryUnsupported,
    memoryUnsupportedReason,
    ramOffloadGb,
    ssdSpillGb,
    kvAtCtxGb,
    kvAtPromptGb,
    vramActiveRatio,
    ramActiveRatio,
    ssdActiveRatio,
    effVramBw,
    effRamBw,
    effTf,
    bottleneck,
    phys: effPhys,
    formulaNotes,
  };
}

/** Killer UX #2: Unified TTFT + (N-1)/decodeTps Completion Time Meter */
export function computeSafePromptForOutput(ctx: number, modelMaxK: number, outputTokens: number): number {
  const limit = Math.min(Math.max(1024, Math.round(ctx)), Math.max(1024, Math.round((modelMaxK || 128) * 1024)));
  const safe = limit - Math.max(1, Math.round(outputTokens));
  return safe >= 512 ? safe : 0;
}

export function estimateCompletionTime(
  perf: PerfLlmResult,
  outputTokens: number,
  ctx: number,
): CompletionTimeEstimate {
  const safeOut = Math.max(1, Math.round(outputTokens));
  const safeCtx = Math.max(1024, Math.round(ctx));
  const overflowTokens = Math.max(0, perf.promptLen + safeOut - safeCtx);
  const fitsContext = overflowTokens === 0;
  if (perf.memoryUnsupported) {
    return {
      fitsContext,
      outputTokens: safeOut,
      promptLen: perf.promptLen,
      ctx: safeCtx,
      overflowTokens,
      ttftSec: 0,
      decodeSec: 0,
      totalSec: 0,
      totalRange: [0, 0],
    };
  }
  const genTokens = Math.max(0, safeOut - 1);
  const decodeSec = genTokens / Math.max(0.05, perf.decodeTps);
  const totalSec = perf.ttftSec + decodeSec;
  const lowTotal = perf.ttftRange[0] + genTokens / Math.max(0.05, perf.decodeRange[1]);
  const highTotal = perf.ttftRange[1] + genTokens / Math.max(0.05, perf.decodeRange[0]);
  return {
    fitsContext,
    outputTokens: safeOut,
    promptLen: perf.promptLen,
    ctx: safeCtx,
    overflowTokens,
    ttftSec: perf.ttftSec,
    decodeSec,
    totalSec,
    totalRange: [Math.min(lowTotal, totalSec), Math.max(highTotal, totalSec)],
  };
}

/** v3 Killer Feature: Context-Length Cliff Curve (2K -> modelMax) */
export function buildContextCurve(
  row: CatalogRow,
  cfg: PerfConfigInput,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): ContextCurvePoint[] {
  if (!isLlmRole(row.inf.role) || cfg.engineBlocked) return [];
  const maxTok = Math.max(4096, (row.inf.max_ctx_k || 128) * 1024);
  // Include 4K (4096) sample so 4K-clamped models expose exact 4K last-full-VRAM point without jumping to spilling 8K
  const steps = [2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576].filter((v) => v <= maxTok);
  if (!steps.includes(maxTok) && maxTok <= 1048576) steps.push(maxTok);
  return steps.map((promptLen) => {
    const p = estimatePerformance(row, { ...cfg, promptLen, ctx: Math.max(cfg.ctx, promptLen) }, tax, locale);
    if (p.kind !== "llm") {
      return {
        promptLen,
        label: fmtCtx(promptLen),
        decodeTps: 0,
        prefillTps: 0,
        ttftSec: 0,
        vramUsedGb: 0,
        ramOffloadGb: 0,
        ssdSpillGb: 0,
        isOffloaded: false,
        fitsFullVram: false,
        memoryUnsupported: false,
      };
    }
    const vramUsedTotal = p.vramWeightGb + p.vramKvGb + p.vramSpecGb + (p.vramFixedGb || 0);
    const ramUsedTotal = p.ramOffloadGb + (p.ramFixedGb || 0);
    const unsup = Boolean(p.memoryUnsupported);
    return {
      promptLen,
      label: fmtCtx(promptLen),
      decodeTps: unsup ? 0 : Number(p.decodeTps.toFixed(2)),
      prefillTps: unsup ? 0 : Number(p.prefillTps.toFixed(1)),
      ttftSec: unsup ? 0 : Number(p.ttftSec.toFixed(2)),
      vramUsedGb: Number(vramUsedTotal.toFixed(2)),
      ramOffloadGb: ramUsedTotal > 1e-4 ? Math.max(0.01, Number(ramUsedTotal.toFixed(2))) : 0,
      ssdSpillGb: p.ssdSpillGb > 1e-4 ? Math.max(0.01, Number(p.ssdSpillGb.toFixed(2))) : 0,
      isOffloaded: !unsup && (p.ramOffloadGb > OFFLOAD_THRESHOLD_GB || p.ssdSpillGb > NVME_SPILL_THRESHOLD_GB),
      fitsFullVram: !unsup && p.ramOffloadGb <= 1e-4 && p.ssdSpillGb <= 1e-4,
      memoryUnsupported: unsup,
    };
  });
}

export const OFFLOAD_THRESHOLD_GB = 0.2;
export const NVME_SPILL_THRESHOLD_GB = 0.2;

/** v3.3: Pure context-cliff detector (last full VRAM, first RAM offload cliff, first NVMe spill cliff, first unsupported cliff) */
export function detectContextCliffs(points: ContextCurvePoint[]): ContextCliffSummary {
  if (!points.length) {
    return {
      lastFullVram: null,
      firstRamCliff: null,
      firstNvmeCliff: null,
      firstUnsupportedCliff: null,
      startsOffloaded: false,
      startsNvme: false,
      startsUnsupported: false,
      ramDropPct: null,
      nvmeDropPct: null,
    };
  }
  const isUnsupportedPt = (p: ContextCurvePoint) => Boolean(p.memoryUnsupported);
  const isNvmePt = (p: ContextCurvePoint) => !isUnsupportedPt(p) && p.ssdSpillGb > NVME_SPILL_THRESHOLD_GB;
  const isRamOnlyPt = (p: ContextCurvePoint) => !isUnsupportedPt(p) && p.ramOffloadGb > OFFLOAD_THRESHOLD_GB && !isNvmePt(p);
  const isFullVramPt = (p: ContextCurvePoint) =>
    !isUnsupportedPt(p) &&
    (p.fitsFullVram !== undefined
      ? p.fitsFullVram
      : !p.isOffloaded && !isNvmePt(p) && p.ramOffloadGb <= 1e-4 && p.ssdSpillGb <= 1e-4);

  let lastFullVram: ContextCurvePoint | null = null;
  for (const p of points) {
    if (isFullVramPt(p)) lastFullVram = p;
  }

  const firstRamIdx = points.findIndex(isRamOnlyPt);
  const firstNvmeIdx = points.findIndex(isNvmePt);
  const firstUnsupIdx = points.findIndex(isUnsupportedPt);
  const firstRamCliff = firstRamIdx >= 0 ? points[firstRamIdx] : null;
  const firstNvmeCliff = firstNvmeIdx >= 0 ? points[firstNvmeIdx] : null;
  const firstUnsupportedCliff = firstUnsupIdx >= 0 ? points[firstUnsupIdx] : null;

  const calcDrop = (idx: number): number | null => {
    if (idx <= 0) return null;
    const prev = points[idx - 1].decodeTps;
    const cur = points[idx].decodeTps;
    if (prev <= 0) return null;
    return Math.max(0, Math.round(((prev - cur) / prev) * 100));
  };

  return {
    lastFullVram,
    firstRamCliff,
    firstNvmeCliff,
    firstUnsupportedCliff,
    startsOffloaded: !isFullVramPt(points[0]) && !isUnsupportedPt(points[0]),
    startsNvme: isNvmePt(points[0]),
    startsUnsupported: isUnsupportedPt(points[0]),
    ramDropPct: firstRamIdx > 0 ? calcDrop(firstRamIdx) : null,
    nvmeDropPct: firstNvmeIdx > 0 ? calcDrop(firstNvmeIdx) : null,
  };
}

/** Pure nice Y-axis tick generator so equal-spaced ticks never skip integers (e.g. 1·2·3·5 bug) */
export function computeNiceAxis(maxVal: number, targetSteps = 4): NiceAxisScale {
  const safeMax = Math.max(0.5, maxVal);
  const rawStep = safeMax / Math.max(2, targetSteps);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceNorm = norm <= 1.25 ? 1 : norm <= 2.2 ? 2 : norm <= 2.8 ? 2.5 : norm <= 5.5 ? 5 : 10;
  const step = niceNorm * mag;
  const niceMax = Math.ceil((safeMax * 1.06) / step) * step;
  const ticks: number[] = [];
  for (let v = step; v <= niceMax + step * 1e-6; v += step) {
    ticks.push(Number(v.toFixed(4)));
  }
  return { max: Number(niceMax.toFixed(4)), step: Number(step.toFixed(4)), ticks };
}
