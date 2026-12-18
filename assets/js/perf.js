/* Roofline Physics Performance Simulator (Prefill tok/s, Decode tok/s, TTFT, TPOT, Memory Breakdown) */
(function () {
  const APP = window.ARK_APP;
  const { TAX, activePresetId, getHwBudget, kvMultiplier, isLlmRole, isMediaRole } = APP;

  function resolveHwPhysics(hw) {
    const pid = activePresetId(hw);
    const profiles = TAX.hwRoofline || {};
    if (pid && profiles[pid]) {
      const p = profiles[pid];
      return { ...p, gpus: hw.gpus || 1, ram: hw.ram || 64 };
    }
    // Derive physically plausible specs for custom combinations
    const v = hw.vram || 24;
    const g = hw.gpus || 1;
    const r = hw.ram || 64;
    const ramBw = r >= 1024 ? 460 : r >= 512 ? 320 : r >= 256 ? 180 : r >= 128 ? 105 : 78;
    const nvmeBw = r >= 512 ? 12.0 : 7.0;

    if (hw.plat === "blackwell") {
      const isDc = v >= 141;
      const bw = isDc ? 4800 : v >= 96 ? 1792 : v >= 32 ? 1792 : v >= 16 ? 896 : 672;
      const tf = isDc ? 1200 : v >= 96 ? 480 : v >= 32 ? 419 : v >= 16 ? 240 : 160;
      return { vramBw: bw, fp16Tf: tf, fp8Tf: tf * 2, fp4Tf: tf * 4, ramBw, pcieBw: 50, nvmeBw, gpus: g, ram: r, chipLabel: `Blackwell ${g > 1 ? g + "×" : ""}${v}G` };
    }
    if (hw.plat === "ada") {
      const isDc = v >= 80;
      const bw = isDc ? 3350 : v >= 24 ? 1008 : v >= 16 ? 448 : 384;
      const tf = isDc ? 989 : v >= 24 ? 330 : v >= 16 ? 140 : 116;
      return { vramBw: bw, fp16Tf: tf, fp8Tf: tf * 2, fp4Tf: tf * 2, ramBw, pcieBw: 25, nvmeBw, gpus: g, ram: r, chipLabel: `Ada/Hopper ${g > 1 ? g + "×" : ""}${v}G` };
    }
    if (hw.plat === "ampere") {
      const isDc = v >= 80;
      const bw = isDc ? 2039 : v >= 24 ? 936 : 448;
      const tf = isDc ? 312 : v >= 24 ? 285 : 110;
      return { vramBw: bw, fp16Tf: tf, fp8Tf: tf, fp4Tf: tf, ramBw, pcieBw: 24, nvmeBw, gpus: g, ram: r, chipLabel: `Ampere ${g > 1 ? g + "×" : ""}${v}G` };
    }
    if (hw.plat === "apple") {
      const bw = r >= 192 ? 800 : r >= 64 ? 546 : 273;
      const tf = r >= 192 ? 108 : r >= 64 ? 56 : 32;
      return { vramBw: bw, fp16Tf: tf, fp8Tf: tf, fp4Tf: tf, ramBw: bw, pcieBw: 0, nvmeBw: 7.0, gpus: 1, ram: r, chipLabel: `Apple Silicon ${r}G` };
    }
    if (hw.plat === "amd_apu") {
      return { vramBw: 256, fp16Tf: 59, fp8Tf: 59, fp4Tf: 59, ramBw: 256, pcieBw: 0, nvmeBw: 6.5, gpus: 1, ram: r, chipLabel: `AMD 통합 APU ${r}G` };
    }
    if (hw.plat === "amd_gpu") {
      const isMi = v >= 80;
      return { vramBw: isMi ? 5300 : 864, fp16Tf: isMi ? 1307 : 180, fp8Tf: isMi ? 2614 : 180, fp4Tf: isMi ? 2614 : 180, ramBw, pcieBw: 25, nvmeBw, gpus: g, ram: r, chipLabel: `AMD GPU ${g > 1 ? g + "×" : ""}${v}G` };
    }
    return { vramBw: 0, fp16Tf: r >= 512 ? 28 : 9, fp8Tf: r >= 512 ? 28 : 9, fp4Tf: r >= 512 ? 28 : 9, ramBw, pcieBw: 0, nvmeBw, gpus: 1, ram: r, chipLabel: `CPU+RAM ${r}G` };
  }

  function estimatePerformance(row, cfg) {
    const inf = row.inf || {};
    const hw = cfg.simHw;
    const budget = getHwBudget(hw);
    const phys = resolveHwPhysics(hw);
    const arch = cfg.arch;
    const eng = cfg.engine || {};
    const spec = (TAX.specDecoders && TAX.specDecoders[cfg.specId]) || TAX.specDecoders.none;
    const attn = (TAX.attentionKernels && TAX.attentionKernels[cfg.attnId]) || TAX.attentionKernels.auto;

    // 1. Image / Video / World Model DiT estimator
    if (isMediaRole(inf.role)) {
      const isVid = inf.role === "vid_dit" || inf.role === "vid_avatar" || inf.role === "world_model";
      const bpw = cfg.quant.bpw || 8.3;
      const wGb = cfg.quant.wGb || inf.bf16_eq_gb * 0.52;
      const steps = isVid ? (row.model.includes("5s") || row.model.includes("Distill") ? 6 : 20) : (row.model.includes("Turbo") ? 6 : 24);
      const peakVram = Math.min(budget.vramTotal || 24, wGb + (isVid ? 4.5 : 2.5));
      const ramOffload = Math.max(0, wGb + (inf.te_gb || 0) * 0.55 - (budget.usableVram || 12) * 0.65);
      const tflops = bpw <= 5 && hw.plat === "blackwell" ? phys.fp4Tf : (bpw <= 9 ? phys.fp8Tf : phys.fp16Tf);
      const effTf = Math.max(8, tflops * (cfg.scenario.offloadMode === "hybrid" ? 0.36 : 0.62) * (attn.decodeMult || 1.0));
      // Base GFLOPs per step: ~1.8 TFLOP per B param for 1024px image, ~14 TFLOP per B param for 5s 720p video
      const stepTflops = (inf.params_b || 12) * (isVid ? 12.5 : 1.65);
      const secPerStep = (stepTflops / effTf) + (ramOffload > 0 ? (ramOffload / Math.max(20, phys.pcieBw || 24)) * 0.35 : 0);
      const totalSec = secPerStep * steps + (inf.te_gb > 0 ? 1.2 : 0.4);
      return {
        kind: "media",
        isVid,
        steps,
        secPerStep,
        totalSec,
        totalRange: [totalSec * 0.80, totalSec * 1.28],
        vramWeightGb: Math.min(wGb, Math.max(0, budget.usableVram - (isVid ? 4.5 : 2.5))),
        vramKvGb: isVid ? 4.5 : 2.5,
        vramSpecGb: 0,
        ramOffloadGb: ramOffload,
        ssdSpillGb: 0,
        bottleneck: ramOffload > 2
          ? { cls: "b-warn", label: "🔄 BlockSwap PCIe/RAM 전송 병목", detail: `본체/TE 일부(${ramOffload.toFixed(1)}G)를 RAM에서 스왑합니다. Distill/Turbo LoRA(4~8스텝)와 SageAttention이 효과적입니다.` }
          : { cls: "b-ok", label: "⚡ GPU Tensor 연산 병목 (이상적)", detail: `${phys.chipLabel}에서 풀 상주 생성 중입니다. ${attn.short} 커널이 스텝당 시간을 단축합니다.` },
        formulaNotes: [
          `하드웨어 연산 기준: ${phys.chipLabel} (유효 ~${effTf.toFixed(0)} TFLOPS · 어텐션 배수 ${attn.decodeMult.toFixed(2)}×)`,
          `기준 스텝: ${steps} steps (${isVid ? "720p 약 5초 클립 기준" : "1024×1024 이미지 기준"}) · 스텝당 ~${(secPerStep * 1000).toFixed(0)} ms`,
          `실측은 해상도·프레임 수·CFG·TeaCache 임계값에 따라 ±25% 이상 변동될 수 있습니다.`,
        ],
      };
    }

    // 2. RAG / Audio / 3D / Vision Geo / Bio estimator
    if (!isLlmRole(inf.role)) {
      const isRag = inf.role === "rag_embed" || inf.role === "rag_rerank" || inf.role === "vision_geo" || inf.role === "bio_science";
      const effTf = Math.max(5, phys.fp16Tf * (budget.isCpuOnly ? 0.35 : 0.55));
      const wGb = cfg.quant.wGb || inf.bf16_eq_gb || 3;
      if (isRag) {
        const docsPerSec = Math.max(4, (effTf * 12) / Math.max(0.4, inf.params_b || 1));
        return {
          kind: "rag",
          docsPerSec,
          docsRange: [docsPerSec * 0.78, docsPerSec * 1.25],
          latencyMs: 1000 / Math.max(1, docsPerSec),
          vramWeightGb: budget.isCpuOnly ? 0 : Math.min(wGb, budget.usableVram),
          vramKvGb: 0.5,
          vramSpecGb: 0,
          ramOffloadGb: budget.isCpuOnly ? wGb : Math.max(0, wGb - budget.usableVram),
          ssdSpillGb: 0,
          bottleneck: { cls: "b-ok", label: "⚡ 배치 프리필 처리량 중심", detail: "디코드 없는 1-Pass 구조로 TEI/vLLM 동시 배치 시 처리량이 극대화됩니다." },
          formulaNotes: [`512토큰 청크 기준 · ${phys.chipLabel} 유효 ${effTf.toFixed(0)} TFLOPS`],
        };
      }
      const rtf = Math.max(0.02, ((inf.params_b || 2) * 0.14) / Math.max(1, Math.sqrt(effTf)));
      return {
        kind: "audio",
        rtf,
        rtfRange: [rtf * 0.75, rtf * 1.3],
        vramWeightGb: budget.isCpuOnly ? 0 : Math.min(wGb, budget.usableVram),
        vramKvGb: 0.6,
        vramSpecGb: 0,
        ramOffloadGb: budget.isCpuOnly ? wGb : Math.max(0, wGb - budget.usableVram),
        ssdSpillGb: 0,
        bottleneck: { cls: rtf < 0.5 ? "b-ok" : "b-warn", label: rtf < 1 ? "🟢 실시간 이상 (RTF < 1.0)" : "🟡 실시간 미만", detail: "RTF가 1.0 미만이면 오디오 1초를 1초보다 빠르게 처리합니다." },
        formulaNotes: [`RTF = 처리시간 ÷ 오디오길이 · ${phys.chipLabel}`],
      };
    }

    // 3. LLM (Dense & MoE) Roofline Physics Model
    const paramsB = inf.params_b || 14;
    const activeB = inf.active_b || paramsB;
    const bpw = cfg.quant.bpw || 4.7;
    const totalWeightGb = cfg.quant.wGb || (inf.bf16_eq_gb * (bpw / 16));
    const kvBasePer1k = inf.kv_mb || 96;
    const kvMult = kvMultiplier(cfg.kv);
    const promptLen = cfg.promptLen || 8192;
    const maxCtxK = Math.max(4, Math.round((cfg.ctx || 32768) / 1024));

    // KV Cache footprint at target context & active prompt length
    const kvAtCtxGb = (maxCtxK * kvBasePer1k * kvMult) / 1024;
    const kvAtPromptGb = ((promptLen / 1024) * kvBasePer1k * kvMult) / 1024;
    const mmGb = inf.mmproj_gb || 0;
    const specVramGb = (spec.vramAddGb || 0);
    const actOverheadGb = 0.7 + Math.min(3.5, activeB * 0.045);

    // Memory tier placement (VRAM vs RAM vs NVMe SSD)
    const fixedInVram = budget.isCpuOnly ? 0 : (kvAtPromptGb + mmGb + specVramGb + actOverheadGb);
    const vramLeftForWeights = budget.isCpuOnly ? 0 : Math.max(0, budget.usableVram - fixedInVram);
    const vramWeightGb = Math.min(totalWeightGb, vramLeftForWeights);
    const remainingAfterVram = Math.max(0, totalWeightGb - vramWeightGb);
    const ramLeft = budget.isUnified ? 0 : Math.max(0, budget.usableRam - (budget.isCpuOnly ? kvAtPromptGb + actOverheadGb : 1.0));
    const ramWeightGb = Math.min(remainingAfterVram, ramLeft);
    const ssdSpillGb = Math.max(0, remainingAfterVram - ramWeightGb);

    const isOffloaded = ramWeightGb > 0.2 || ssdSpillGb > 0.2;
    const isNvme = ssdSpillGb > 0.5;

    // Active weight bytes read per decode token
    // Note: Qwen4 / Flash-Next Engram/PLE O(1) lookup reads negligible bytes vs total table
    const activeWeightGb = Math.min(totalWeightGb, activeB * (bpw / 8) * 1.05);

    // Split activeWeightGb across VRAM / RAM / NVMe
    let vramActiveRatio = totalWeightGb > 0 ? (vramWeightGb / totalWeightGb) : 1.0;
    if (inf.is_moe && isOffloaded && vramWeightGb > 0) {
      // Dense trunk + shared experts live in VRAM (~15-25% of active compute)
      // Custom ExpertCache engines (Strata / Basalt / Maya) keep HOT experts in VRAM, boosting hit rate!
      const rawFrac = vramWeightGb / totalWeightGb;
      if (eng.expertCache) {
        // Zipfian expert locality: hot-set caching yields higher hit ratio than uniform fraction
        vramActiveRatio = Math.min(0.92, 0.24 + 0.76 * Math.pow(rawFrac, 0.55));
      } else {
        // Standard -ot offload: dense/shared in VRAM (~20%), routed experts from RAM
        vramActiveRatio = Math.min(0.85, 0.18 + 0.68 * rawFrac);
      }
    } else if (!inf.is_moe && isOffloaded) {
      vramActiveRatio = vramWeightGb / Math.max(0.1, totalWeightGb);
    }
    if (budget.isCpuOnly) vramActiveRatio = 0;

    const remActiveRatio = Math.max(0, 1 - vramActiveRatio);
    const nonVramTot = ramWeightGb + ssdSpillGb;
    const ramActiveRatio = nonVramTot > 0 ? remActiveRatio * (ramWeightGb / nonVramTot) : 0;
    const ssdActiveRatio = nonVramTot > 0 ? remActiveRatio * (ssdSpillGb / nonVramTot) : 0;

    // Effective Bandwidths (GB/s) with realistic utilization
    const tpCount = budget.isUnified || budget.isCpuOnly ? 1 : (hw.gpus || 1);
    const tpEff = tpCount === 1 ? 1.0 : tpCount === 2 ? 1.80 : tpCount === 4 ? 3.35 : tpCount === 8 ? 6.10 : Math.pow(tpCount, 0.84);
    const vramUtil = (eng.id === "basalt" || eng.id === "infernix" || eng.id === "tensorfold") ? 0.80 :
                     (eng.id === "vllm" || eng.id === "sglang" || eng.id === "exl3" || eng.id === "mlx") ? 0.76 : 0.70;
    const effVramBw = Math.max(1, phys.vramBw * vramUtil * tpEff);

    // Dual-lane (CPU pool + PCIe overlap) boost for Strata / Maya / Basalt vs CPU-only RAM BW
    // Plus realistic CPU dequantization overhead for sub-3bpw ultra-compressed formats (IQ1/IQ2/S_K)
    const ramUtil = (eng.id === "strata" || eng.id === "maya" || eng.id === "basalt") ? 0.78 :
                    (eng.id === "ik_llama") ? 0.74 : 0.62;
    const cpuDequantPenalty = bpw < 2.3 ? 0.54 : bpw < 3.2 ? 0.72 : 1.0;
    const pcieAssist = (!budget.isCpuOnly && !budget.isUnified && (eng.id === "strata" || eng.id === "maya" || eng.id === "basalt"))
      ? (phys.pcieBw * 0.35) : 0;
    const effRamBw = Math.max(15, (phys.ramBw * ramUtil + pcieAssist) * cpuDequantPenalty);
    const effNvmeBw = Math.max(1.8, phys.nvmeBw * 0.58);

    // Effective KV read per decode token (SWA caps effective KV read to window on SWA layers!)
    let kvReadFactor = 1.0;
    if (arch && arch.kvScaling === "swa_capped") kvReadFactor = 0.35;
    else if (arch && arch.kvScaling === "linear_low") kvReadFactor = 0.40;
    else if (arch && arch.kvScaling === "mla_compressed") kvReadFactor = 0.65;
    const kvReadGb = kvAtPromptGb * kvReadFactor;

    // Decode time per token (seconds)
    const tVram = budget.isCpuOnly ? 0 : ((activeWeightGb * vramActiveRatio + kvReadGb) / effVramBw);
    const tRam = (activeWeightGb * ramActiveRatio + (budget.isCpuOnly ? kvReadGb : 0)) / effRamBw;
    const tSsd = (activeWeightGb * ssdActiveRatio) / effNvmeBw;
    const kernelLaunchSec = 0.0018 + (tpCount > 1 ? 0.0007 * Math.log2(tpCount) : 0) + (isOffloaded ? 0.0065 : 0);

    let baseDecodeTps = 1.0 / Math.max(0.001, tVram + tRam + tSsd + kernelLaunchSec);
    baseDecodeTps *= (attn.decodeMult || 1.0);

    // Speculative Decoding multiplier (attenuated on offload & DMTP >=128K!)
    const specRange = isOffloaded ? spec.speedupHybrid : spec.speedupGpu;
    let specLow = specRange[0];
    let specHigh = specRange[1];
    if (spec.id === "dmtp" && promptLen >= 131072) {
      // Documented 5-layer full_attention bottleneck at 128K+
      specLow = Math.max(1.0, specLow * 0.68);
      specHigh = Math.max(1.05, specHigh * 0.72);
    }
    if (isNvme) {
      specLow = 1.0;
      specHigh = 1.08;
    }
    const specMid = (specLow + specHigh) / 2;
    const decodeTps = baseDecodeTps * specMid;
    const decodeRange = [baseDecodeTps * specLow * 0.82, baseDecodeTps * specHigh * 1.16];
    const tpotMs = 1000 / Math.max(0.05, decodeTps);

    // Prefill speed (compute-bound + attention scaling at promptLen)
    const peakTf = (bpw <= 5 && hw.plat === "blackwell") ? phys.fp4Tf :
                   (bpw <= 9 && (hw.plat === "blackwell" || hw.plat === "ada")) ? phys.fp8Tf : phys.fp16Tf;
    const prefillUtil = budget.isCpuOnly ? 0.42 : (isOffloaded ? 0.32 : 0.54);
    const effTf = Math.max(2, peakTf * prefillUtil * (tpCount === 1 ? 1 : Math.pow(tpCount, 0.86)));

    // FLOPs per prompt token: 2 * activeParams + attention term
    // Architecture scaling dramatically differentiates O(L) GDN/Mamba-2/KDA vs O(L^2) Dense GQA!
    const linearFlopsG = 2.0 * activeB; // GFLOPs/tok for linear projections
    const hiddenFactor = Math.max(0.12, Math.sqrt(activeB) * 0.045);
    let attnFlopsG = 0;
    const kvScale = arch ? arch.kvScaling : "quadratic";
    if (kvScale === "linear_low") {
      // 75% O(L) + 25% sparse/global
      attnFlopsG = hiddenFactor * (promptLen / 1024) * 0.22;
    } else if (kvScale === "swa_capped") {
      // SWA capped + 1/4~1/6 global
      attnFlopsG = hiddenFactor * (promptLen / 1024) * 0.25;
    } else if (kvScale === "mla_compressed") {
      // MLA + DSA dynamic sparse
      attnFlopsG = hiddenFactor * Math.min(promptLen / 1024, 32) * 0.35 + hiddenFactor * (promptLen / 1024) * 0.14;
    } else {
      // Full quadratic GQA
      attnFlopsG = hiddenFactor * (promptLen / 1024) * 0.95;
    }
    const totalGflopsPerTok = linearFlopsG + attnFlopsG;
    let prefillComputeTps = ((effTf * 1000) / Math.max(1, totalGflopsPerTok)) * (attn.prefillMult || 1.0);

    // If heavily offloaded or NVMe-streamed, prefill is also capped by streaming weights through RAM/SSD!
    if (isOffloaded) {
      const chunkToks = 512;
      const streamSecPerChunk = (ramWeightGb / effRamBw) + (ssdSpillGb / effNvmeBw);
      const streamPrefillCap = (chunkToks / Math.max(0.05, streamSecPerChunk)) * (inf.is_moe ? 1.35 : 1.0);
      prefillComputeTps = Math.min(prefillComputeTps, streamPrefillCap);
    }

    const prefillTps = Math.max(1.0, prefillComputeTps);
    const prefillRange = [prefillTps * 0.78, prefillTps * 1.24];
    const ttftSec = (promptLen / prefillTps) + (isNvme ? 0.8 : isOffloaded ? 0.18 : 0.04);
    const ttftRange = [ttftSec * 0.80, ttftSec * 1.28];

    // Bottleneck classification
    let bottleneck;
    if (isNvme) {
      bottleneck = {
        cls: "b-err",
        label: "💾 NVMe SSD 스트리밍 병목 (극한 똥꼬쇼)",
        detail: `가중치 중 ${ssdSpillGb.toFixed(1)}G가 RAM을 초과해 디스크에서 스트리밍됩니다. 체험은 가능하나 초당 0.2~2 tok/s 수준으로 매우 느립니다.`,
      };
    } else if (budget.isCpuOnly) {
      bottleneck = {
        cls: "b-warn",
        label: "🧠 CPU + 시스템 RAM 대역폭 병목",
        detail: `GPU 없이 RAM 대역폭(~${effRamBw.toFixed(0)} GB/s 유효)으로 추론합니다. 활성 파라미터(${activeB}B)가 작은 MoE일수록 유리합니다.`,
      };
    } else if (isOffloaded) {
      bottleneck = {
        cls: "b-warn",
        label: eng.expertCache ? "🔄 RAM 오프로드 + ExpertCache 병목" : "🔄 시스템 RAM 대역폭 병목 (MoE 오프로드)",
        detail: `활성 연산의 ~${Math.round(vramActiveRatio * 100)}%는 VRAM(${effVramBw.toFixed(0)} GB/s), ~${Math.round(ramActiveRatio * 100)}%는 RAM(${effRamBw.toFixed(0)} GB/s)에서 처리합니다.`,
      };
    } else if (attnFlopsG > linearFlopsG * 0.65 && promptLen >= 32768) {
      bottleneck = {
        cls: "b-nat",
        label: "🧮 장문맥 어텐션 연산 병목 (Prefill)",
        detail: `${Math.round(promptLen / 1024)}K 입력에서 어텐션 비중이 커집니다. FA3/FA4·FlashMLA 커널 및 선형/희소(GDN/MLA/SWA) 아키텍처의 이점이 극대화됩니다.`,
      };
    } else {
      bottleneck = {
        cls: "b-ok",
        label: "⚡ VRAM 대역폭 병목 (가장 이상적)",
        detail: `전체 가중치와 KV 캐시가 GPU VRAM(${effVramBw.toFixed(0)} GB/s 유효)에 풀 상주합니다. 투기적 디코딩(${spec.short})이 디코드 속도를 직접 끌어올립니다.`,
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
      formulaNotes: [
        `Roofline 기준 장비: ${phys.chipLabel} · VRAM 유효 ${effVramBw.toFixed(0)} GB/s · RAM 유효 ${effRamBw.toFixed(0)} GB/s · 연산 유효 ${effTf.toFixed(0)} TFLOPS`,
        `토큰당 활성 읽기: 가중치 ${activeWeightGb.toFixed(2)} GB (${activeB}B 활성 × ${bpw}bpw) + KV ${kvReadGb.toFixed(2)} GB (VRAM ${Math.round(vramActiveRatio * 100)}% / RAM ${Math.round(ramActiveRatio * 100)}%${ssdActiveRatio > 0.01 ? ` / NVMe ${Math.round(ssdActiveRatio * 100)}%` : ""})`,
        `어텐션 스케일링: ${arch ? arch.attnComplexity : "O(L²)"} (${attn.short} 프리필 ${attn.prefillMult.toFixed(2)}× / 디코드 ${attn.decodeMult.toFixed(2)}×)`,
        `투기적 디코딩(${spec.short}): 기본 ${baseDecodeTps.toFixed(1)} tok/s × ${specMid.toFixed(2)}× → ${decodeTps.toFixed(1)} tok/s (※ 물리 모델 기반 추정치이며 실측은 프롬프트·온도·배치·드라이버에 따라 ±20% 이상 차이 날 수 있음)`,
      ],
    };
  }

  Object.assign(APP, {
    resolveHwPhysics,
    estimatePerformance,
  });
})();
