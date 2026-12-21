/* Roofline Physics Performance Simulator + Context-Cliff Curve Builder (Pure TS) */
import {
  activePresetId,
  fmtCtx,
  getHwBudget,
  isAudioRole,
  isBlackwellClass,
  isLlmRole,
  isMediaRole,
  isRagRole,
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
  PerfResult,
  QuantCandidate,
  TaxonomyV3,
} from "./types";

export interface PerfConfigInput {
  scenario: { offloadMode: "full" | "hybrid" | "nvme" };
  engine: EngineSpec;
  engineBlocked?: boolean;
  engineBlockedReason?: string;
  quant: QuantCandidate;
  kv: string;
  ctx: number;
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
      chipLabel: `NVIDIA Blackwell UMA ${g > 1 ? `${g}×` : ""}${r}G`,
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
          ? locale === "en"
            ? `Apple Silicon TB5 ${g}-node (${r}G)`
            : `Apple Silicon TB5 ${g}노드 (${r}G)`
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
      gpus: 1,
      ram: r,
      chipLabel: locale === "en" ? `AMD Unified APU ${r}G` : `AMD 통합 APU ${r}G`,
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
  const spec = tax.specDecoders[cfg.specId] || tax.specDecoders.none;
  const attn = tax.attentionKernels[cfg.attnId] || tax.attentionKernels.auto;
  const isEn = locale === "en";

  // 0. Platform-blocked quantization/engine: refuse to synthesize invalid numbers
  if (cfg.engineBlocked) {
    const wGb = cfg.quant.wGb || inf.bf16_eq_gb || 0;
    const vramW = budget.isCpuOnly ? 0 : Math.min(wGb, budget.usableVram);
    const ramOff = budget.isCpuOnly ? wGb : Math.max(0, wGb - budget.usableVram);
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
      vramWeightGb: vramW,
      vramKvGb: 0,
      vramSpecGb: 0,
      ramOffloadGb: ramOff,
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
    const ramOffload = Math.max(0, wGb + (inf.te_gb || 0) * 0.55 - (budget.usableVram || 12) * 0.65);
    const tflops = bpw <= 5 && isBlackwellClass(hw.plat) ? phys.fp4Tf : bpw <= 9 ? phys.fp8Tf : phys.fp16Tf;
    const effTf = Math.max(8, tflops * (cfg.scenario.offloadMode === "hybrid" ? 0.36 : 0.62) * (attn.decodeMult || 1.0));
    const stepTflops = (inf.params_b || 12) * (isVid ? 12.5 : 1.65);
    const secPerStep = stepTflops / effTf + (ramOffload > 0 ? (ramOffload / Math.max(20, phys.pcieBw || 24)) * 0.35 : 0);
    const totalSec = secPerStep * steps + ((inf.te_gb || 0) > 0 ? 1.2 : 0.4);
    return {
      kind: "media",
      isVid,
      steps,
      secPerStep,
      totalSec,
      totalRange: [totalSec * 0.8, totalSec * 1.28],
      vramWeightGb: Math.min(wGb, Math.max(0, budget.usableVram - (isVid ? 4.5 : 2.5))),
      vramKvGb: isVid ? 4.5 : 2.5,
      vramSpecGb: 0,
      ramOffloadGb: ramOffload,
      ssdSpillGb: 0,
      bottleneck:
        ramOffload > 2
          ? {
              cls: "b-warn",
              label: isEn ? "🔄 BlockSwap PCIe/RAM Transfer Bottleneck" : "🔄 BlockSwap PCIe/RAM 전송 병목",
              detail: isEn
                ? `Swapping part of weights/TE (${ramOffload.toFixed(1)}G) from system RAM. Pairing 4–8 step Distill/Turbo LoRA with SageAttention helps significantly.`
                : `본체/TE 일부(${ramOffload.toFixed(1)}G)를 RAM에서 스왑합니다. Distill/Turbo LoRA(4~8스텝)와 SageAttention이 효과적입니다.`,
            }
          : {
              cls: "b-ok",
              label: isEn ? "⚡ GPU Tensor Compute Bound (Ideal)" : "⚡ GPU Tensor 연산 병목 (이상적)",
              detail: isEn
                ? `Fully resident on ${phys.chipLabel}. ${attn.short} kernel reduces per-step latency.`
                : `${phys.chipLabel}에서 풀 상주 생성 중입니다. ${attn.short} 커널이 스텝당 시간을 단축합니다.`,
            },
      formulaNotes: isEn
        ? [
            `Hardware compute baseline: ${phys.chipLabel} (eff. ~${effTf.toFixed(0)} TFLOPS · attn mult ${attn.decodeMult.toFixed(2)}×)`,
            `Reference steps: ${steps} steps (${isVid ? "720p ~5s clip baseline" : "1024×1024 image baseline"}) · ~${(secPerStep * 1000).toFixed(0)} ms/step`,
            `Actual runtime varies ±25%+ by resolution, frame count, CFG, and TeaCache threshold.`,
          ]
        : [
            `하드웨어 연산 기준: ${phys.chipLabel} (유효 ~${effTf.toFixed(0)} TFLOPS · 어텐션 배수 ${attn.decodeMult.toFixed(2)}×)`,
            `기준 스텝: ${steps} steps (${isVid ? "720p 약 5초 클립 기준" : "1024×1024 이미지 기준"}) · 스텝당 ~${(secPerStep * 1000).toFixed(0)} ms`,
            `실측은 해상도·프레임 수·CFG·TeaCache 임계값에 따라 ±25% 이상 변동될 수 있습니다.`,
          ],
    };
  }

  // 2. RAG / Audio / Unsupported Specialized Domains (3D, Vision Geo, Bio/Science)
  if (!isLlmRole(inf.role)) {
    const effTf = Math.max(5, phys.fp16Tf * (budget.isCpuOnly ? 0.35 : 0.55));
    const wGb = cfg.quant.wGb || inf.bf16_eq_gb || 3;
    const vramW = budget.isCpuOnly ? 0 : Math.min(wGb, budget.usableVram);
    const ramOff = budget.isCpuOnly ? wGb : Math.max(0, wGb - budget.usableVram);

    if (isRagRole(inf.role)) {
      const docsPerSec = Math.max(4, (effTf * 12) / Math.max(0.4, inf.params_b || 1));
      return {
        kind: "rag",
        docsPerSec,
        docsRange: [docsPerSec * 0.78, docsPerSec * 1.25],
        latencyMs: 1000 / Math.max(1, docsPerSec),
        vramWeightGb: vramW,
        vramKvGb: 0.5,
        vramSpecGb: 0,
        ramOffloadGb: ramOff,
        ssdSpillGb: 0,
        bottleneck: {
          cls: "b-ok",
          label: isEn ? "⚡ Batched Prefill Throughput Bound" : "⚡ 배치 프리필 처리량 중심",
          detail: isEn
            ? "Single-pass encoder without autoregressive decode; concurrent batching in TEI/vLLM maximizes throughput."
            : "디코드 없는 1-Pass 구조로 TEI/vLLM 동시 배치 시 처리량이 극대화됩니다.",
        },
        formulaNotes: [
          isEn
            ? `512-token chunk baseline · ${phys.chipLabel} eff. ${effTf.toFixed(0)} TFLOPS`
            : `512토큰 청크 기준 · ${phys.chipLabel} 유효 ${effTf.toFixed(0)} TFLOPS`,
        ],
      };
    }

    if (isAudioRole(inf.role)) {
      const rtf = Math.max(0.02, ((inf.params_b || 2) * 0.14) / Math.max(1, Math.sqrt(effTf)));
      return {
        kind: "audio",
        rtf,
        rtfRange: [rtf * 0.75, rtf * 1.3],
        vramWeightGb: vramW,
        vramKvGb: 0.6,
        vramSpecGb: 0,
        ramOffloadGb: ramOff,
        ssdSpillGb: 0,
        bottleneck: {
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
        formulaNotes: [
          isEn
            ? `RTF = processing time ÷ audio duration · ${phys.chipLabel}`
            : `RTF = 처리시간 ÷ 오디오길이 · ${phys.chipLabel}`,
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
      vramKvGb: 0.8,
      vramSpecGb: 0,
      ramOffloadGb: ramOff,
      ssdSpillGb: 0,
      bottleneck: {
        cls: "b-data",
        label: isEn ? `ℹ️ Speed Estimate N/A (${meta.roleLabel})` : `ℹ️ 속도 추정 미지원 (${meta.roleLabel})`,
        detail: meta.reason,
      },
      formulaNotes: isEn
        ? [
            `Memory placement estimate (${phys.chipLabel}): VRAM weights ${vramW.toFixed(1)}G${ramOff > 0.1 ? ` + RAM ${ramOff.toFixed(1)}G` : ""}`,
            `Refer to the official Hugging Face model card benchmarks for exact generation/inference timings.`,
          ]
        : [
            `메모리 배치 추정: ${phys.chipLabel} 기준 가중치 VRAM ${vramW.toFixed(1)}G${ramOff > 0.1 ? ` + RAM ${ramOff.toFixed(1)}G` : ""}`,
            `정확한 생성·추론 소요 시간은 상단 HF 원문 모델 카드의 공식 벤치마크를 참고하세요.`,
          ],
    };
  }

  // 3. LLM (Dense & MoE) Roofline Physics Model
  const paramsB = inf.params_b || 14;
  const activeB = inf.active_b || paramsB;
  const bpw = cfg.quant.bpw || 4.7;
  const totalWeightGb = cfg.quant.wGb || (inf.bf16_eq_gb || 16) * (bpw / 16);
  const kvBasePer1k = inf.kv_mb || 96;
  const kvMult = kvMultiplier(cfg.kv);
  const promptLen = cfg.promptLen || 8192;
  const maxCtxK = Math.max(4, Math.round((cfg.ctx || 32768) / 1024));

  const kvAtCtxGb = (maxCtxK * kvBasePer1k * kvMult) / 1024;
  const kvAtPromptGb = ((promptLen / 1024) * kvBasePer1k * kvMult) / 1024;
  const mmGb = inf.mmproj_gb || 0;
  const specVramGb = spec.vramAddGb || 0;
  const actOverheadGb = 0.7 + Math.min(3.5, activeB * 0.045);

  const fixedInVram = budget.isCpuOnly ? 0 : kvAtPromptGb + mmGb + specVramGb + actOverheadGb;
  const vramLeftForWeights = budget.isCpuOnly ? 0 : Math.max(0, budget.usableVram - fixedInVram);
  const vramWeightGb = Math.min(totalWeightGb, vramLeftForWeights);
  const remainingAfterVram = Math.max(0, totalWeightGb - vramWeightGb);
  const ramLeft = budget.isUnified
    ? 0
    : Math.max(0, budget.usableRam - (budget.isCpuOnly ? kvAtPromptGb + actOverheadGb : 1.0));
  const ramWeightGb = Math.min(remainingAfterVram, ramLeft);
  const ssdSpillGb = Math.max(0, remainingAfterVram - ramWeightGb);

  const isOffloaded = ramWeightGb > OFFLOAD_THRESHOLD_GB || ssdSpillGb > NVME_SPILL_THRESHOLD_GB;
  const isNvme = ssdSpillGb > NVME_SPILL_THRESHOLD_GB;

  const activeWeightGb = Math.min(totalWeightGb, activeB * (bpw / 8) * 1.05);

  let vramActiveRatio = totalWeightGb > 0 ? vramWeightGb / totalWeightGb : 1.0;
  if (inf.is_moe && isOffloaded && vramWeightGb > 0) {
    const rawFrac = vramWeightGb / totalWeightGb;
    vramActiveRatio = eng.expertCache
      ? Math.min(0.92, 0.24 + 0.76 * Math.pow(rawFrac, 0.55))
      : Math.min(0.85, 0.18 + 0.68 * rawFrac);
  } else if (!inf.is_moe && isOffloaded) {
    vramActiveRatio = vramWeightGb / Math.max(0.1, totalWeightGb);
  }
  if (budget.isCpuOnly) vramActiveRatio = 0;

  const remActiveRatio = Math.max(0, 1 - vramActiveRatio);
  const nonVramTot = ramWeightGb + ssdSpillGb;
  const ramActiveRatio = nonVramTot > 0 ? remActiveRatio * (ramWeightGb / nonVramTot) : 0;
  const ssdActiveRatio = nonVramTot > 0 ? remActiveRatio * (ssdSpillGb / nonVramTot) : 0;

  const tpCount = budget.isCpuOnly ? 1 : hw.gpus || 1;
  const tpEff =
    tpCount === 1
      ? 1.0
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
    eng.id === "basalt" || eng.id === "infernix" || eng.id === "tensorfold"
      ? 0.8
      : eng.id === "vllm" || eng.id === "sglang" || eng.id === "exl3" || eng.id === "mlx"
        ? 0.76
        : 0.7;
  const effVramBw = Math.max(1, phys.vramBw * vramUtil * tpEff);

  const ramUtil =
    eng.id === "strata" || eng.id === "maya" || eng.id === "basalt"
      ? 0.78
      : eng.id === "ik_llama"
        ? 0.74
        : 0.62;
  const cpuDequantPenalty = bpw < 2.3 ? 0.54 : bpw < 3.2 ? 0.72 : 1.0;
  const pcieAssist =
    !budget.isCpuOnly && !budget.isUnified && (eng.id === "strata" || eng.id === "maya" || eng.id === "basalt")
      ? phys.pcieBw * 0.35
      : 0;
  const effRamBw = Math.max(15, (phys.ramBw * ramUtil + pcieAssist) * cpuDequantPenalty);
  const effNvmeBw = Math.max(1.8, phys.nvmeBw * 0.58);

  let kvReadFactor = 1.0;
  if (arch?.kvScaling === "swa_capped") kvReadFactor = 0.35;
  else if (arch?.kvScaling === "linear_low") kvReadFactor = 0.4;
  else if (arch?.kvScaling === "mla_compressed") kvReadFactor = 0.65;
  const kvReadGb = kvAtPromptGb * kvReadFactor;

  const tVram = budget.isCpuOnly ? 0 : (activeWeightGb * vramActiveRatio + kvReadGb) / effVramBw;
  const tRam = (activeWeightGb * ramActiveRatio + (budget.isCpuOnly ? kvReadGb : 0)) / effRamBw;
  const tSsd = (activeWeightGb * ssdActiveRatio) / effNvmeBw;
  const kernelLaunchSec = 0.0018 + (tpCount > 1 ? 0.0007 * Math.log2(tpCount) : 0) + (isOffloaded ? 0.0065 : 0);

  let baseDecodeTps = 1.0 / Math.max(0.001, tVram + tRam + tSsd + kernelLaunchSec);
  baseDecodeTps *= attn.decodeMult || 1.0;

  const specRange = isOffloaded ? spec.speedupHybrid : spec.speedupGpu;
  let specLow = specRange[0];
  let specHigh = specRange[1];
  if (spec.id === "dmtp" && promptLen >= 131072) {
    specLow = Math.max(1.0, specLow * 0.68);
    specHigh = Math.max(1.05, specHigh * 0.72);
  }
  if (isNvme) {
    specLow = 1.0;
    specHigh = 1.08;
  }
  const specMid = (specLow + specHigh) / 2;
  const decodeTps = baseDecodeTps * specMid;
  const decodeRange: [number, number] = [baseDecodeTps * specLow * 0.82, baseDecodeTps * specHigh * 1.16];
  const tpotMs = 1000 / Math.max(0.05, decodeTps);

  const peakTf =
    bpw <= 5 && isBlackwellClass(hw.plat)
      ? phys.fp4Tf
      : bpw <= 9 && (isBlackwellClass(hw.plat) || hw.plat === "ada")
        ? phys.fp8Tf
        : phys.fp16Tf;
  const prefillUtil = budget.isCpuOnly ? 0.42 : isOffloaded ? 0.32 : 0.54;
  const effTf = Math.max(2, peakTf * prefillUtil * (tpCount === 1 ? 1 : Math.pow(tpCount, 0.86)));

  const linearFlopsG = 2.0 * activeB;
  const hiddenFactor = Math.max(0.12, Math.sqrt(activeB) * 0.045);
  let attnFlopsG = 0;
  const kvScale = arch?.kvScaling || "quadratic";
  if (kvScale === "linear_low") {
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

  const prefillTps = Math.max(1.0, prefillComputeTps);
  const prefillRange: [number, number] = [prefillTps * 0.78, prefillTps * 1.24];
  const ttftSec = promptLen / prefillTps + (isNvme ? 0.8 : isOffloaded ? 0.18 : 0.04);
  const ttftRange: [number, number] = [ttftSec * 0.8, ttftSec * 1.28];

  let bottleneck;
  if (isNvme) {
    bottleneck = {
      cls: "b-err",
      label: isEn ? "💾 NVMe SSD Streaming Bottleneck (Extreme)" : "💾 NVMe SSD 스트리밍 병목 (극한 똥꼬쇼)",
      detail: isEn
        ? `${ssdSpillGb.toFixed(1)}G of weights overflow RAM and stream from NVMe SSD (~${effNvmeBw.toFixed(1)} GB/s eff.). Estimated decode is ~${decodeRange[0].toFixed(1)}–${decodeRange[1].toFixed(1)} tok/s, disk-bandwidth bound.`
        : `가중치 중 ${ssdSpillGb.toFixed(1)}G가 RAM을 초과해 NVMe SSD(${effNvmeBw.toFixed(1)} GB/s 유효)에서 스트리밍됩니다. 추정 Decode는 약 ${decodeRange[0].toFixed(1)}~${decodeRange[1].toFixed(1)} tok/s로 디스크 대역폭이 병목입니다.`,
    };
  } else if (budget.isCpuOnly) {
    bottleneck = {
      cls: "b-warn",
      label: isEn ? "🧠 CPU + System RAM Bandwidth Bound" : "🧠 CPU + 시스템 RAM 대역폭 병목",
      detail: isEn
        ? `Running without GPU over system RAM bandwidth (~${effRamBw.toFixed(0)} GB/s eff.). Smaller active-parameter (${activeB}B) MoE models scale best.`
        : `GPU 없이 RAM 대역폭(~${effRamBw.toFixed(0)} GB/s 유효)으로 추론합니다. 활성 파라미터(${activeB}B)가 작은 MoE일수록 유리합니다.`,
    };
  } else if (isOffloaded) {
    bottleneck = {
      cls: "b-warn",
      label: eng.expertCache
        ? isEn
          ? "🔄 RAM Offload + ExpertCache Bottleneck"
          : "🔄 RAM 오프로드 + ExpertCache 병목"
        : isEn
          ? "🔄 System RAM Bandwidth Bound (MoE Offload)"
          : "🔄 시스템 RAM 대역폭 병목 (MoE 오프로드)",
      detail: isEn
        ? `~${Math.round(vramActiveRatio * 100)}% of active reads hit VRAM (${effVramBw.toFixed(0)} GB/s) and ~${Math.round(ramActiveRatio * 100)}% stream from RAM (${effRamBw.toFixed(0)} GB/s).`
        : `활성 연산의 ~${Math.round(vramActiveRatio * 100)}%는 VRAM(${effVramBw.toFixed(0)} GB/s), ~${Math.round(ramActiveRatio * 100)}%는 RAM(${effRamBw.toFixed(0)} GB/s)에서 처리합니다.`,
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
    const specHint =
      specMid > 1.01
        ? isEn
          ? `Speculative decoding (${spec.short}) directly boosts decode throughput.`
          : `투기적 디코딩(${spec.short})이 디코드 속도를 직접 끌어올립니다.`
        : isEn
          ? "Enable speculative decoding in tab ④ for additional decode speedup."
          : "④ 탭에서 투기적 디코딩을 켜면 디코드 속도를 추가로 끌어올릴 수 있습니다.";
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
          ? `All weights and KV cache stay fully resident in ${phys.chipLabel} unified memory (~${effVramBw.toFixed(0)} GB/s eff.). ${specHint}`
          : `전체 가중치와 KV 캐시가 ${phys.chipLabel} 통합메모리(${effVramBw.toFixed(0)} GB/s 유효)에 풀 상주합니다. ${specHint}`
        : isEn
          ? `All weights and KV cache stay fully resident in GPU VRAM (~${effVramBw.toFixed(0)} GB/s eff.). ${specHint}`
          : `전체 가중치와 KV 캐시가 GPU VRAM(${effVramBw.toFixed(0)} GB/s 유효)에 풀 상주합니다. ${specHint}`,
    };
  }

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
    vramKvGb: budget.isCpuOnly ? 0 : kvAtPromptGb,
    vramSpecGb: budget.isCpuOnly ? 0 : specVramGb,
    ramOffloadGb: ramWeightGb + (budget.isCpuOnly ? kvAtPromptGb : 0),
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
    phys,
    formulaNotes: isEn
      ? [
          `Roofline baseline: ${phys.chipLabel} · eff. VRAM ${effVramBw.toFixed(0)} GB/s · eff. RAM ${effRamBw.toFixed(0)} GB/s · eff. compute ${effTf.toFixed(0)} TFLOPS`,
          `Active reads/token: weights ${activeWeightGb.toFixed(2)} GB (${activeB}B active × ${bpw}bpw) + KV ${kvReadGb.toFixed(2)} GB (VRAM ${Math.round(vramActiveRatio * 100)}% / RAM ${Math.round(ramActiveRatio * 100)}%${ssdActiveRatio > 0.01 ? ` / NVMe ${Math.round(ssdActiveRatio * 100)}%` : ""})`,
          `Attention scaling: ${arch ? arch.attnComplexity : "O(L²)"} (${attn.short} prefill ${attn.prefillMult.toFixed(2)}× / decode ${attn.decodeMult.toFixed(2)}×)`,
          `Speculative decoding (${spec.short}): base ${baseDecodeTps.toFixed(1)} tok/s × ${specMid.toFixed(2)}× → ${decodeTps.toFixed(1)} tok/s (analytical physics estimate; actual speed may vary ±20%+ by prompt, batch, and driver)`,
        ]
      : [
          `Roofline 기준 장비: ${phys.chipLabel} · VRAM 유효 ${effVramBw.toFixed(0)} GB/s · RAM 유효 ${effRamBw.toFixed(0)} GB/s · 연산 유효 ${effTf.toFixed(0)} TFLOPS`,
          `토큰당 활성 읽기: 가중치 ${activeWeightGb.toFixed(2)} GB (${activeB}B 활성 × ${bpw}bpw) + KV ${kvReadGb.toFixed(2)} GB (VRAM ${Math.round(vramActiveRatio * 100)}% / RAM ${Math.round(ramActiveRatio * 100)}%${ssdActiveRatio > 0.01 ? ` / NVMe ${Math.round(ssdActiveRatio * 100)}%` : ""})`,
          `어텐션 스케일링: ${arch ? arch.attnComplexity : "O(L²)"} (${attn.short} 프리필 ${attn.prefillMult.toFixed(2)}× / 디코드 ${attn.decodeMult.toFixed(2)}×)`,
          `투기적 디코딩(${spec.short}): 기본 ${baseDecodeTps.toFixed(1)} tok/s × ${specMid.toFixed(2)}× → ${decodeTps.toFixed(1)} tok/s (※ 물리 모델 기반 추정치이며 실측은 프롬프트·온도·배치·드라이버에 따라 ±20% 이상 차이 날 수 있음)`,
        ],
  };
}

/** Wave 2 Killer UX #2: Unified TTFT + (N-1)/decodeTps Completion Time Meter */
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
  if (!isLlmRole(row.inf.role)) return [];
  const maxTok = Math.max(4096, (row.inf.max_ctx_k || 128) * 1024);
  const steps = [2048, 8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576].filter((v) => v <= maxTok);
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
      };
    }
    return {
      promptLen,
      label: fmtCtx(promptLen),
      decodeTps: Number(p.decodeTps.toFixed(2)),
      prefillTps: Number(p.prefillTps.toFixed(1)),
      ttftSec: Number(p.ttftSec.toFixed(2)),
      vramUsedGb: Number((p.vramWeightGb + p.vramKvGb + p.vramSpecGb).toFixed(2)),
      ramOffloadGb: Number(p.ramOffloadGb.toFixed(2)),
      ssdSpillGb: Number(p.ssdSpillGb.toFixed(2)),
      isOffloaded: p.ramOffloadGb > OFFLOAD_THRESHOLD_GB || p.ssdSpillGb > NVME_SPILL_THRESHOLD_GB,
    };
  });
}

export const OFFLOAD_THRESHOLD_GB = 0.2;
export const NVME_SPILL_THRESHOLD_GB = 0.2;

/** v3.3: Pure context-cliff detector (last full VRAM, first RAM offload cliff, first NVMe spill cliff) */
export function detectContextCliffs(points: ContextCurvePoint[]): ContextCliffSummary {
  if (!points.length) {
    return {
      lastFullVram: null,
      firstRamCliff: null,
      firstNvmeCliff: null,
      startsOffloaded: false,
      startsNvme: false,
      ramDropPct: null,
      nvmeDropPct: null,
    };
  }
  const isNvmePt = (p: ContextCurvePoint) => p.ssdSpillGb > NVME_SPILL_THRESHOLD_GB;
  const isRamOnlyPt = (p: ContextCurvePoint) => p.ramOffloadGb > OFFLOAD_THRESHOLD_GB && !isNvmePt(p);
  const isFullVramPt = (p: ContextCurvePoint) => !p.isOffloaded && !isNvmePt(p);

  let lastFullVram: ContextCurvePoint | null = null;
  for (const p of points) {
    if (isFullVramPt(p)) lastFullVram = p;
  }

  const firstRamIdx = points.findIndex(isRamOnlyPt);
  const firstNvmeIdx = points.findIndex(isNvmePt);
  const firstRamCliff = firstRamIdx >= 0 ? points[firstRamIdx] : null;
  const firstNvmeCliff = firstNvmeIdx >= 0 ? points[firstNvmeIdx] : null;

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
    startsOffloaded: !isFullVramPt(points[0]),
    startsNvme: isNvmePt(points[0]),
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
