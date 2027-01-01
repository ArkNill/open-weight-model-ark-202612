/* Core Evaluation Engine, 4-Tier Scenario Solver, Quant Matrix & Stack Recommender (Pure TS) */
import { getEffectiveOs, inferMacClusterLink, MAC_CLUSTER_LINK_BY_ID } from "./appleSilicon";
import { resolveRowBlueprintArch } from "./blueprint";
import { compareByCapability, computeEffectiveCapability } from "./capability";
import { getEngineCliSpecMethods, resolveEngineSpec } from "./commands";
import { tPlatform } from "./i18n";
import { estimatePerformance } from "./perf";
import {
  activePresetId,
  analyzeMediaMultiScope,
  calcLlmEvalActGb,
  calcMediaPlacement,
  calcNonLlmPlacement,
  canHostNonLlmOnGpu,
  engineSupportsDistributedCli,
  fmtCtxK,
  fmtMinFloorGb,
  fmtNvmeSpill,
  fmtRam,
  fmtSpillDecimal,
  fmtVramShortfallInfo,
  getArchFamily,
  getCliSafeCtx,
  getCompatAttnKernels,
  getHwBudget,
  getLlmUsableRamGb,
  getLlmUsableTotalGb,
  getMediaActGb,
  getMediaMinDiscreteRig,
  getMediaMinHostRamGb,
  getMediaMinSwapVramGb,
  getMediaMinUmaRamGb,
  getMediaSwapVramDeficitGb,
  getNonLlmUsableTotalGb,
  getSingleNodeHwBudget,
  hasDecodeKvCache,
  HW_PRESETS,
  isBlackwellClass,
  isConstantStateRow,
  isCudaPlat,
  isHfSearchUrl,
  isLlmRole,
  isMediaRole,
  kvMultiplier,
  MEDIA_TE_EFF_RATIO,
  needsLlmUmaRpc,
  needsRagMultiNodeSplit,
  NON_LLM_FULL_HEADROOM_GB,
  resolveEngineAttn,
  resolveEngineKv,
} from "./presets";
import type {
  ArchFamily,
  CandTableRow,
  CatalogRow,
  CtxCap,
  EnginePick,
  EngineSpec,
  EvalResult,
  HwBudget,
  HwDiffResult,
  HwSpec,
  InferenceMeta,
  Locale,
  OsId,
  PlatformId,
  QuantCandidate,
  QuantHfInfo,
  QuantMatrixRow,
  QuantQualityInfo,
  RecommendedStack,
  ReversePcPresetMatch,
  ReversePcResult,
  RunnableCounts,
  ScenarioSpec,
  SqueezeTier,
  TaxonomyV3,
  WorkbenchConfig,
  WorkbenchOverrides,
} from "./types";

export const SQUEEZE_TIER_ORDER: SqueezeTier[] = [
  "extreme_offload",
  "gpu_squeeze",
  "hybrid_standard",
  "full_vram",
  "apple_uma",
  "media_squeeze",
];

export function getSqueezeTierMeta(
  tier: SqueezeTier,
  locale: Locale = "ko",
): { label: string; short: string; desc: string } {
  const isEn = locale === "en";
  if (tier === "extreme_offload") {
    return isEn
      ? {
          label: "🔥 VRAM Limit Breakers (Extreme Offload)",
          short: "Extreme Offload",
          desc: "Squeeze giant MoE models across VRAM ExpertCache + System RAM + NVMe SSD",
        }
      : {
          label: "🔥 VRAM 한계 돌파 · 극한 오프로드",
          short: "극한 오프로드",
          desc: "VRAM이 턱없이 부족할 때 RAM·CPU·NVMe까지 끝까지 쥐어짜 대형 MoE를 돌리는 엔진",
        };
  }
  if (tier === "gpu_squeeze") {
    return isEn
      ? {
          label: "🎯 Ultra-Compressed GPU Squeeze",
          short: "GPU Squeeze",
          desc: "Pack maximum quality into limited VRAM via fractional EXL3 / NVFP4 / specialized kernels",
        }
      : {
          label: "🎯 GPU 초압축 · 전용 커널 쥐어짜기",
          short: "GPU 초압축",
          desc: "제한된 GPU VRAM 안에 0.05bpw 정밀 양자화·Blackwell NVFP4 전용 커널로 최대한 우겨넣는 엔진",
        };
  }
  if (tier === "hybrid_standard") {
    return isEn
      ? {
          label: "🛠️ Universal GGUF · Partial Offload & Easy GUI",
          short: "GGUF · GUI",
          desc: "Cross-OS standard with -ot/-ncmoe partial offload, KV compression & Windows 1-click GUI",
        }
      : {
          label: "🛠️ 범용 GGUF · 부분 오프로드 · 원클릭 GUI",
          short: "범용·GUI",
          desc: "Windows/Linux/macOS 전 OS 지원 · -ot/KV 압축 튜닝 및 LM Studio·Ollama·KoboldCpp 원클릭 실행",
        };
  }
  if (tier === "full_vram") {
    return isEn
      ? {
          label: "⚡ Full-VRAM · Multi-GPU Production",
          short: "Full-VRAM",
          desc: "Maximum throughput when the entire model fits in GPU VRAM (Linux / WSL2)",
        }
      : {
          label: "⚡ 풀VRAM · 멀티GPU 프로덕션",
          short: "풀VRAM",
          desc: "모델이 VRAM에 통째로 올라갈 때 최고 속도와 동시성을 내는 서빙 엔진 (Linux / Win WSL2)",
        };
  }
  if (tier === "apple_uma") {
    return isEn
      ? {
          label: "🍎 Apple Unified Memory (MLX)",
          short: "Apple UMA",
          desc: "Native Metal unified memory & multi-Mac TB5 RDMA JACCL clustering",
        }
      : {
          label: "🍎 Apple 통합메모리 전용 (MLX)",
          short: "Apple UMA",
          desc: "macOS M1~M5 통합메모리 네이티브 추론 및 다중 Mac TB5 RDMA(JACCL) 분산",
        };
  }
  return isEn
    ? {
        label: "🎨 Image & Video DiT (Low-VRAM Squeeze)",
        short: "Media DiT",
        desc: "BlockSwap, Tiled VAE & GGUF offloading for large Diffusion/Video models",
      }
    : {
        label: "🎨 이미지·영상 DiT 절약 구동",
        short: "미디어 DiT",
        desc: "BlockSwap·Tiled VAE·GGUF 로더로 12~16GB VRAM에서 대형 이미지/영상 모델 구동",
      };
}

export function getEngineOsStatus(
  eng: EngineSpec,
  os: OsId,
  locale: Locale = "ko",
): { ok: boolean; kind: "native" | "wsl2" | "unsupported"; label: string } {
  const isEn = locale === "en";
  if (os === "windows") {
    if (eng.winMode === "native") {
      return { ok: true, kind: "native", label: isEn ? "Win Native" : "Win 네이티브" };
    }
    if (eng.winMode === "wsl2") {
      return { ok: true, kind: "wsl2", label: "Win (WSL2)" };
    }
    return { ok: false, kind: "unsupported", label: isEn ? "No Windows" : "Win 미지원" };
  }
  if (os === "linux") {
    return eng.os.includes("linux")
      ? { ok: true, kind: "native", label: "Linux" }
      : { ok: false, kind: "unsupported", label: isEn ? "No Linux" : "Linux 미지원" };
  }
  return eng.os.includes("macos")
    ? { ok: true, kind: "native", label: "macOS" }
    : { ok: false, kind: "unsupported", label: isEn ? "No macOS" : "macOS 미지원" };
}

export function computeCtxCap(freeGb: number, kvMbPer1k: number, maxCtxK: number): CtxCap {
  if (kvMbPer1k === 0) {
    const k = freeGb >= 0 ? maxCtxK : 0;
    return { maxFp16K: k, maxQ8K: k, maxQ4K: k };
  }
  const safeFree = Math.max(0, freeGb);
  const per1k = Math.max(8, kvMbPer1k || 96);
  const cap = (mult: number) => {
    const rawK = Math.floor((safeFree * 1024) / (per1k * mult));
    return Math.min(maxCtxK, Math.max(0, rawK));
  };
  return { maxFp16K: cap(1.0), maxQ8K: cap(0.55), maxQ4K: cap(0.32) };
}

export function snapCtxK(k: number): number {
  const steps = [1024, 512, 384, 256, 192, 128, 96, 64, 48, 32, 24, 16, 12, 8, 4];
  for (const s of steps) {
    if (k >= s) return s;
  }
  return Math.max(0, Math.floor(k));
}

export function buildLlmCandidates(
  inf: InferenceMeta,
  hw: HwSpec,
  includeExtreme = false,
  locale: Locale = "ko",
  isFp32Only = false,
): QuantCandidate[] {
  const isEn = locale === "en";
  const bf16 = inf.bf16_eq_gb || 16;
  const maxN = inf.max_native || "bf16";
  const natGb = inf.native_gb ?? null;
  const plat = hw.plat;
  const paramsB = inf.params_b || 14;
  const isLargeMoe = Boolean(inf.is_moe && paramsB >= 90);
  const isMidOrLarge = paramsB >= 20;

  if (inf.fixed_quant) {
    const fq = inf.fixed_quant;
    const archBlocked = fq.arch === "blackwell" && !isBlackwellClass(plat);
    // Report un-clamped physical storage-equivalent bpw (performance model enforces its own lower bound separately)
    const estBpw = Math.max(0.5, Math.min(16, (fq.gb / Math.max(0.5, bf16)) * 16));
    return [
      {
        id: fq.fmt,
        label: fq.label,
        wGb: fq.gb,
        fmt: fq.fmt,
        bpw: Number(estBpw.toFixed(2)),
        qRank: 3,
        extreme: estBpw < 3.0,
        archNote: archBlocked
          ? isEn
            ? "Blackwell native NVFP4 only (emulation or official BF16 recommended on non-Blackwell)"
            : "Blackwell 네이티브 NVFP4 전용(비-Blackwell은 에뮬레이션/공식 BF16 권장)"
          : "",
        archPenalty: archBlocked && (plat === "apple" || plat === "amd_gpu" || plat === "amd_apu" || plat === "cpu"),
      },
    ];
  }

  const cands: QuantCandidate[] = [];
  const add = (
    id: string,
    label: string,
    mult: number,
    fmt: string,
    bpw: number,
    qRank: number,
    minGbCap: number | null = null,
    extreme = false,
  ) => {
    let wGb = bf16 * mult;
    if (minGbCap && wGb > minGbCap) wGb = minGbCap;
    cands.push({ id, label, wGb: Math.max(0.3, wGb), fmt, bpw, qRank, extreme, archNote: "", archPenalty: false });
  };

  if (maxN === "bf16" || maxN === "fp32") {
    add(
      "bf16",
      isFp32Only
        ? isEn ? "BF16 / FP16 (from FP32)" : "BF16 / FP16 (FP32 변환)"
        : isEn ? "BF16 / FP16 (Lossless)" : "BF16 / FP16 (무손실)",
      1.0,
      "safetensors",
      16.0,
      10,
    );
  }
  if ((isBlackwellClass(plat) || plat === "ada") && (maxN === "bf16" || maxN === "fp8")) {
    add(
      "fp8",
      isEn ? "FP8 (Native Accel)" : "FP8 (네이티브 가속)",
      0.52,
      "fp8",
      8.3,
      9,
      natGb && maxN === "fp8" ? natGb : null,
    );
  } else if (maxN === "fp8" && natGb) {
    add("fp8_nat", isEn ? "Official FP8/I8 Native" : "공식 FP8/I8 원본", natGb / bf16, "fp8", 8.3, 8.5, natGb);
  }

  if (plat === "apple") {
    if (maxN !== "mxfp4" && maxN !== "nvfp4" && maxN !== "int4") add("mlx8", "MLX 8-bit", 0.54, "mlx", 8.5, 9.5);
    if (maxN !== "mxfp4" && maxN !== "nvfp4" && maxN !== "int4") add("mlx6", "MLX 6-bit", 0.42, "mlx", 6.5, 8.6);
    if (maxN !== "mxfp4" && maxN !== "nvfp4" && maxN !== "int4") add("mlx5", "MLX 5-bit", 0.35, "mlx", 5.4, 7.8);
    add("mlx4", "MLX 4-bit", 0.295, "mlx", 4.5, 7.3, natGb && (maxN === "mxfp4" || maxN === "int4") ? natGb : null);
    if (includeExtreme && isMidOrLarge) {
      add("mlx3", isEn ? "MLX 3-bit / 2-bit (Extreme)" : "MLX 3-bit / 2-bit (극한)", 0.21, "mlx", 3.1, 4.2, null, true);
    }
  }

  if (maxN === "mxfp4") {
    // Official native MXFP4 checkpoint (distinct from NVFP4 modelopt_fp4 & GGUF derivatives)
    if (plat !== "cpu" && plat !== "amd_apu") {
      add(
        "mxfp4",
        isEn ? "MXFP4 (Official Native)" : "MXFP4 (공식 네이티브)",
        natGb ? natGb / bf16 : 0.29,
        "mxfp4",
        4.5,
        isBlackwellClass(plat) ? 7.9 : 7.5,
        natGb,
      );
    }
  } else if (maxN === "int4") {
    // Official native INT4 QAT checkpoint (compressed-tensors / pack-quantized I32, distinct from MXFP4)
    if (plat !== "cpu" && plat !== "amd_apu") {
      add(
        "int4",
        isEn ? "INT4 QAT (Official Native)" : "INT4 QAT (공식 네이티브)",
        natGb ? natGb / bf16 : 0.29,
        "int4",
        4.5,
        isBlackwellClass(plat) ? 7.9 : 7.5,
        natGb,
      );
    }
  } else if (isBlackwellClass(plat) && (maxN === "bf16" || maxN === "fp8")) {
    add("nvfp4", isEn ? "NVFP4 (Blackwell Accel)" : "NVFP4 (Blackwell 가속)", 0.29, "nvfp4", 4.5, 7.8, null);
  }

  if (maxN !== "mxfp4" && maxN !== "nvfp4" && maxN !== "int4") {
    add("q8", "GGUF Q8_0", 0.55, "gguf", 8.5, 8.8, natGb && maxN === "fp8" ? natGb * 1.04 : null);
    add("q6", "GGUF Q6_K", 0.43, "gguf", 6.6, 7.9, natGb && maxN === "fp8" ? natGb * 0.85 : null);
    if (isCudaPlat(plat)) {
      if ((!inf.is_moe && paramsB >= 12 && paramsB <= 72) || includeExtreme) {
        add("exl5", "EXL3 5.0bpw", 0.34, "exl", 5.0, 7.6);
      }
    }
    add("q5", "GGUF Q5_K_M", 0.37, "gguf", 5.7, 7.2, natGb && maxN === "fp8" ? natGb * 0.74 : null);
  }

  const q4Cap = natGb ? Math.min(natGb, bf16 * 0.295) : null;
  add("q4", "GGUF UD-Q4_K_XL", 0.295, "gguf", 4.7, 6.8, q4Cap);
  if (
    (plat === "ada" || plat === "ampere") &&
    ((!inf.is_moe && paramsB >= 12 && paramsB <= 72) || (hw.gpus >= 2 && hw.vram * hw.gpus >= 96))
  ) {
    add(
      "awq4",
      hw.gpus >= 2 && inf.is_moe ? "W4A16 / AWQ (Marlin TP)" : "AWQ / GPTQ 4-bit",
      0.295,
      "awq",
      4.5,
      hw.gpus >= 2 ? 7.1 : 6.4,
      q4Cap,
    );
  }
  add("iq4", "GGUF IQ4_XS", 0.275, "gguf", 4.25, 6.0, natGb ? Math.min(natGb, bf16 * 0.275) : null);

  if (isMidOrLarge || includeExtreme) {
    add("q3", "GGUF UD-Q3_K_XL", 0.23, "gguf", 3.55, 4.8, natGb ? Math.min(natGb * 0.88, bf16 * 0.23) : null);
    if (includeExtreme && isCudaPlat(plat)) {
      add("exl3_low", isEn ? "EXL3 2.75bpw (Ultra-Low)" : "EXL3 2.75bpw (초압축)", 0.19, "exl", 2.75, 4.0, null, true);
    }
  }
  if (isLargeMoe || includeExtreme) {
    add("q2", "GGUF UD-Q2_K_XL / Strata Q2_0", 0.175, "gguf", 2.65, 3.6, natGb ? Math.min(natGb * 0.72, bf16 * 0.175) : null, true);
  }
  if (includeExtreme && (inf.is_moe || paramsB >= 24)) {
    add(
      "iq2_xxs",
      isEn ? "Strata S_K / GGUF IQ2_XXS (Extreme)" : "Strata S_K / GGUF IQ2_XXS (극한)",
      0.145,
      "gguf",
      2.15,
      2.5,
      natGb ? Math.min(natGb * 0.58, bf16 * 0.145) : null,
      true,
    );
    if (inf.is_moe && paramsB >= 100) {
      add(
        "iq1_s",
        isEn ? "ik_llama IQ1_S / S_K 1.75bpw (Survival)" : "ik_llama IQ1_S / S_K 1.75bpw (생존 컷)",
        0.118,
        "gguf",
        1.75,
        1.8,
        natGb ? Math.min(natGb * 0.48, bf16 * 0.118) : null,
        true,
      );
    }
  }

  cands.sort((a, b) => b.qRank - a.qRank);
  return cands;
}

export /** Pick CLI-verified speculative decoder that fits optional full-residency VRAM headroom */
function pickSpecWithinHeadroom(
  arch: ArchFamily | null,
  engId: string,
  prefer: string | undefined,
  tax: TaxonomyV3,
  maxExtraVramGb?: number,
): string {
  if (!prefer || prefer === "none") return "none";
  const archSpecList = arch?.specSupport || ["none"];
  const cliSpecs = getEngineCliSpecMethods(tax.engines[engId]);
  if (!archSpecList.includes(prefer) || !cliSpecs.includes(prefer)) return "none";
  if (maxExtraVramGb !== undefined) {
    const addGb = tax.specDecoders[prefer]?.vramAddGb || 0;
    if (addGb > maxExtraVramGb) return "none";
  }
  return prefer;
}

function pickLlmEngines(
  inf: InferenceMeta,
  hw: HwSpec,
  cand: QuantCandidate,
  isHybrid: boolean,
  row: CatalogRow | null,
  tax: TaxonomyV3,
  locale: Locale = "ko",
  needsRpc?: boolean,
  preArch?: ArchFamily | null,
): EnginePick {
  const isEn = locale === "en";
  const plat = hw.plat;
  const gpus = hw.gpus;
  const useRpc = needsRpc ?? gpus > 1;
  const fmt = cand.fmt;
  const arch = preArch !== undefined ? preArch : row ? resolveEffectiveRowArch(row, tax) : null;
  const customList = arch?.customEngines || [];
  const has = (id: string) => customList.includes(id);

  if (plat === "nvidia_uma") {
    const effProfile = hw.profile || activePresetId(hw) || "";
    const isWinSpark = Boolean(effProfile.startsWith("rtx_spark") && getEffectiveOs(hw) === "windows");
    if (fmt === "mxfp4" || fmt === "int4") {
      const fTag = fmt === "int4" ? "INT4" : "MXFP4";
      return {
        primary: gpus > 1
          ? isEn ? `vLLM (Distributed ${fTag})` : `vLLM (분산 ${fTag})`
          : isWinSpark
            ? `vLLM (WSL2·${fTag})`
            : `vLLM (CUDA·${fTag})`,
        primaryId: "vllm",
        secondary: isWinSpark ? "SGLang (WSL2) / llama.cpp (CUDA)" : "SGLang / llama.cpp",
        gui: isWinSpark ? "LM Studio / Open WebUI" : "Open WebUI + vLLM",
      };
    }
    if (fmt === "nvfp4" || fmt === "nvfp4_only") {
      return {
        primary: gpus > 1
          ? isEn ? "vLLM (Distributed NVFP4)" : "vLLM (분산 NVFP4)"
          : isWinSpark
            ? "vLLM (WSL2·NVFP4)"
            : "vLLM (CUDA·NVFP4)",
        primaryId: "vllm",
        secondary: isWinSpark ? "llama.cpp (CUDA) / SGLang (WSL2)" : "SGLang / TensorRT-LLM / llama.cpp",
        gui: isWinSpark ? "LM Studio / Open WebUI" : "Open WebUI + vLLM",
      };
    }
    if (fmt === "fp8" || fmt === "safetensors" || fmt === "awq" || fmt === "safetensors_fixed") {
      return {
        primary: gpus > 1
          ? isEn ? "vLLM (Multi-Node)" : "vLLM (멀티노드 분산)"
          : isWinSpark
            ? "vLLM (WSL2·CUDA)"
            : "vLLM (CUDA·UMA)",
        primaryId: "vllm",
        secondary: inf.is_moe ? "SGLang / llama.cpp (CUDA)" : "llama.cpp (CUDA) / SGLang",
        gui: isWinSpark ? "LM Studio / Open WebUI" : "Open WebUI + vLLM",
      };
    }
    if (fmt === "exl") {
      return {
        primary: "ExLlamaV3 (CUDA·UMA)",
        primaryId: "exl3",
        secondary: "llama.cpp (CUDA) / TensorFold",
        gui: "TabbyAPI / Open WebUI",
      };
    }
    return {
      primary: useRpc ? "llama.cpp (CUDA·RPC)" : "llama.cpp (CUDA·UMA)",
      primaryId: "llamacpp",
      secondary: inf.is_moe ? "ik_llama.cpp / vLLM" : "vLLM / Ollama",
      gui: "LM Studio / Ollama",
    };
  }

  if (plat === "apple") {
    const macLink = inferMacClusterLink(hw);
    const linkShort = isEn
      ? MAC_CLUSTER_LINK_BY_ID[macLink].shortEn
      : MAC_CLUSTER_LINK_BY_ID[macLink].shortKo;
    if (fmt === "mlx" || fmt === "mxfp4" || fmt === "int4") {
      if (gpus > 1) {
        const backendTag = macLink === "tb5_rdma" ? "JACCL" : macLink === "tb4" ? "EXO/Ring" : "EXO Pipeline";
        return {
          primary: `${inf.is_vlm ? "mlx-vlm" : "mlx-lm"} (${linkShort} ${gpus}${isEn ? "-node" : "노드"} ${backendTag})`,
          primaryId: "mlx",
          secondary: "exo / llama.cpp (RPC)",
          gui: "exo / Open WebUI",
        };
      }
      return {
        primary: inf.is_vlm ? "mlx-vlm" : "mlx-lm",
        primaryId: "mlx",
        secondary: has("tensorfold") ? "TensorFold (Metal)" : "llama.cpp (Metal)",
        gui: "LM Studio / Ollama",
      };
    }
    return {
      primary: useRpc ? `llama.cpp (${linkShort} ${gpus}${isEn ? "-node" : "노드"} RPC)` : "llama.cpp (Metal)",
      primaryId: "llamacpp",
      secondary: useRpc ? "mlx-lm / exo" : "LM Studio / Ollama",
      gui: "LM Studio / Ollama",
    };
  }

  if (plat === "cpu") {
    return {
      primary: inf.is_moe ? "ik_llama.cpp" : "llama.cpp (CPU)",
      primaryId: inf.is_moe ? "ik_llama" : "llamacpp",
      secondary: inf.is_moe ? "llama.cpp" : "Ollama",
      gui: "LM Studio / Ollama",
    };
  }

  if (plat === "amd_gpu" || plat === "amd_apu") {
    const effOsAmd = getEffectiveOs(hw);
    if (plat === "amd_apu") {
      if (isHybrid && inf.is_moe) {
        if (has("crucible") && effOsAmd === "linux" && fmt === "exl") {
          return { primary: "Crucible (Strix Halo EXL3/NVMe)", primaryId: "crucible", secondary: "Strata / hipEngine / llama.cpp", gui: "Crucible OpenAI API" };
        }
        if (has("strata")) {
          return { primary: "Strata (hip-halo/Vulkan)", primaryId: "strata", secondary: "Crucible / Gufo / llama.cpp (Vulkan)", gui: "Strata Local API" };
        }
      }
      if (fmt === "exl" && has("crucible")) {
        return { primary: "Crucible (Strix Halo EXL3)", primaryId: "crucible", secondary: "Gufo / hipEngine / llama.cpp", gui: "Crucible OpenAI API" };
      }
      if (arch?.id === "qwen38_flash_next" && effOsAmd === "linux" && has("halogen")) {
        return { primary: "Halogen (Strix Halo+NPU)", primaryId: "halogen", secondary: "Gufo / Crucible / hipEngine", gui: "Hal0 Web Gateway" };
      }
      if (has("gufo") && (fmt === "gguf" || fmt === "gguf_fixed" || fmt === "fp8" || fmt === "safetensors")) {
        return { primary: "Gufo (Ryzen AI UMA)", primaryId: "gufo", secondary: "Halogen / hipfire / llama.cpp (Vulkan)", gui: "Gufo OpenAI API / LM Studio" };
      }
      return {
        primary:
          has("strata") && inf.is_moe
            ? "Strata / Gufo (Vulkan/HIP)"
            : useRpc
              ? "llama.cpp (Vulkan/ROCm·RPC)"
              : "llama.cpp (Vulkan/ROCm)",
        primaryId: has("strata") && inf.is_moe ? "strata" : "llamacpp",
        secondary: isHybrid && inf.is_moe ? "Crucible / ik_llama.cpp / Colibri" : "Gufo / hipfire / Ollama",
        gui: "Gufo / LM Studio / Ollama",
      };
    }
    // Discrete AMD GPU (RDNA 2/3/4 · CDNA MI300X)
    if (isHybrid && inf.is_moe && has("strata")) {
      return { primary: "Strata (ROCm/Vulkan)", primaryId: "strata", secondary: "Caldera / hipEngine / llama.cpp (Vulkan)", gui: "Strata Local API" };
    }
    if (!isHybrid && (fmt === "nvfp4" || fmt === "nvfp4_only") && has("caldera")) {
      return { primary: "Caldera (AMD HIP · NVFP4)", primaryId: "caldera", secondary: "hipfire / vLLM (ROCm)", gui: "Caldera Web UI" };
    }
    if (!isHybrid && (fmt === "safetensors" || fmt === "fp8" || fmt === "mxfp4" || fmt === "int4")) {
      return {
        primary: fmt === "mxfp4" ? "vLLM (ROCm·MXFP4)" : fmt === "int4" ? "vLLM (ROCm·INT4)" : "vLLM (ROCm)",
        primaryId: "vllm",
        secondary: "hipfire / Caldera / hipEngine / Radiance",
        gui: "Open WebUI + vLLM",
      };
    }
    if (!isHybrid && effOsAmd === "linux" && has("hipfire")) {
      return { primary: "hipfire (Rust+HIP)", primaryId: "hipfire", secondary: "hipEngine / Caldera / llama.cpp (ROCm)", gui: "hipfire TUI / LM Studio" };
    }
    return {
      primary: has("strata") && inf.is_moe ? "Strata / Caldera (Vulkan/HIP)" : "llama.cpp (Vulkan/ROCm)",
      primaryId: has("strata") && inf.is_moe ? "strata" : "llamacpp",
      secondary: isHybrid && inf.is_moe ? "ik_llama.cpp / Colibri / hipEngine" : "Caldera / hipfire / Ollama",
      gui: "Caldera / LM Studio / Ollama",
    };
  }

  const effOs = getEffectiveOs(hw);
  const wslTag = effOs === "windows" ? " · WSL2" : "";

  if (isHybrid) {
    if (inf.is_moe) {
      if (plat === "blackwell" && has("basalt") && (fmt === "nvfp4" || fmt === "nvfp4_only")) {
        return { primary: "Basalt (ExpertCache)", primaryId: "basalt", secondary: "Strata / ik_llama.cpp", gui: "Basalt OpenAI API" };
      }
      if (has("strata")) {
        return {
          primary: "Strata (ExpertCache+CPU)",
          primaryId: "strata",
          secondary: has("ktransformers")
            ? `ik_llama.cpp / KTransformers${wslTag}`
            : has("maya")
              ? `Project Maya${wslTag} / ik_llama.cpp`
              : "ik_llama.cpp / llama.cpp (-ot)",
          gui: "Strata / Open WebUI",
        };
      }
      if (has("ktransformers") && effOs === "linux") {
        return { primary: "KTransformers (CPU+GPU MoE)", primaryId: "ktransformers", secondary: "ik_llama.cpp / llama.cpp (-ot)", gui: "KTransformers API" };
      }
      if (has("maya")) {
        return { primary: `Project Maya (Dual-Lane${wslTag})`, primaryId: "maya", secondary: "ik_llama.cpp / llama.cpp (-ot)", gui: "Maya Dashboard / API" };
      }
      return { primary: "ik_llama.cpp (-ot MoE)", primaryId: "ik_llama", secondary: "llama.cpp (-ot MoE) / KoboldCpp", gui: "LM Studio / KoboldCpp" };
    }
    return {
      primary: isEn ? "llama.cpp (Partial Offload)" : "llama.cpp (부분 오프로드)",
      primaryId: "llamacpp",
      secondary: "KoboldCpp (Win GUI) / Ollama",
      gui: "LM Studio / KoboldCpp",
    };
  }

  if (fmt === "mxfp4" || fmt === "int4") {
    const fTag = fmt === "int4" ? "INT4" : "MXFP4";
    return {
      primary: gpus > 1 ? (isEn ? `vLLM (TP ${fTag}${wslTag})` : `vLLM (TP 멀티GPU · ${fTag}${wslTag})`) : `vLLM (${fTag}${wslTag})`,
      primaryId: "vllm",
      secondary: `SGLang${wslTag} / llama.cpp`,
      gui: "vLLM OpenAI API",
    };
  }
  if (fmt === "nvfp4" || fmt === "nvfp4_only") {
    if (plat === "blackwell" && gpus === 1 && has("basalt")) {
      return { primary: "Basalt / vLLM (NVFP4)", primaryId: "basalt", secondary: has("infernix") ? "Infernix (Win11) / TensorFold" : `vLLM${wslTag} / SGLang${wslTag}`, gui: "Basalt / infernix-launcher" };
    }
    return { primary: `vLLM (NVFP4${wslTag})`, primaryId: "vllm", secondary: `SGLang${wslTag} / TensorFold`, gui: "vLLM OpenAI API" };
  }
  if (fmt === "fp8" || fmt === "safetensors" || fmt === "awq" || fmt === "safetensors_fixed") {
    return {
      primary: gpus > 1 ? (isEn ? `vLLM (TP Multi-GPU${wslTag})` : `vLLM (TP 멀티GPU${wslTag})`) : `vLLM${wslTag ? " (WSL2)" : ""}`,
      primaryId: "vllm",
      secondary: inf.is_moe ? `SGLang${wslTag} / llama.cpp` : "llama.cpp (CUDA) / KoboldCpp",
      gui: effOs === "windows" ? "LM Studio / Open WebUI (WSL2)" : "Open WebUI + vLLM",
    };
  }
  if (fmt === "exl") {
    return {
      primary: has("maya") && inf.is_moe ? "Project Maya (EXL3)" : "ExLlamaV3 (TabbyAPI)",
      primaryId: has("maya") && inf.is_moe ? "maya" : "exl3",
      secondary: "TensorFold / llama.cpp",
      gui: "TabbyAPI / Open WebUI",
    };
  }
  return {
    primary: "llama.cpp (CUDA)",
    primaryId: "llamacpp",
    secondary: gpus > 1 ? "vLLM / ExLlamaV3" : "LM Studio / Ollama",
    gui: "LM Studio / Ollama",
  };
}

function evaluateLlm(
  row: CatalogRow,
  inf: InferenceMeta,
  hw: HwSpec,
  budget: HwBudget,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): EvalResult {
  const isEn = locale === "en";
  const cands = buildLlmCandidates(inf, hw, false, locale, isFp32OnlySource(row));
  const modelMaxK = inf.max_ctx_k || 128;
  const reqCtxK = Math.min(Math.round(hw.ctx / 1024), modelMaxK);
  const isConstState = isConstantStateRow(row);
  const kvBasePer1k = isConstState ? 0 : (inf.kv_mb ?? 96) || 96;
  const kvQ4Gb = (reqCtxK * kvBasePer1k * 0.32) / 1024;
  const mm = inf.mmproj_gb || 0;
  const act = calcLlmEvalActGb(inf.active_b);
  const evalArch = resolveEffectiveRowArch(row, tax);
  const effUsableRam = getLlmUsableRamGb(budget);
  const effUsableTotal = getLlmUsableTotalGb(budget);
  const evalNeedsRpc = (
    cand: QuantCandidate,
    kv: string,
    effCtxK: number,
    isFull: boolean,
    explicitSpecGb?: number,
  ): boolean => {
    const cliCtx = getCliSafeCtx(inf, Math.max(4, effCtxK) * 1024);
    let specVramGb = explicitSpecGb;
    if (specVramGb === undefined) {
      const kvGbAtCli = isConstState ? 0 : ((cliCtx / 1024) * kvBasePer1k * kvMultiplier(kv)) / 1024;
      const headroom = isFull && !budget.isCpuOnly ? Math.max(0, budget.usableVram - (cand.wGb + mm + act + kvGbAtCli)) : undefined;
      const preferSpec = isFull
        ? evalArch?.recommendedSpec
        : (evalArch?.specSupport || []).includes("mtp")
          ? "mtp"
          : "none";
      const specId = pickSpecWithinHeadroom(evalArch, "llamacpp", preferSpec, tax, headroom);
      specVramGb = budget.isCpuOnly ? 0 : tax.specDecoders[specId]?.vramAddGb || 0;
    }
    return needsLlmUmaRpc({ row, arch: evalArch, wGb: cand.wGb, ctx: cliCtx, kv, specVramGb, hw, locale });
  };

  // Resolve platform-compatible engine ID (returns null when zero engines support this platform)
  const resolveCandPlatEngine = (c: QuantCandidate, isHyb: boolean): string | null => {
    const compat = getQuantCompatEngines(c, evalArch, inf.role);
    const platCompat = compat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(hw.plat)));
    if (platCompat.length === 0) return null;
    const rawId = pickLlmEngines(inf, hw, c, isHyb, row, tax, locale, undefined, evalArch).primaryId || "llamacpp";
    return platCompat.includes(rawId) ? rawId : pickBestEngineForQuant(platCompat, hw.plat, isHyb, tax);
  };
  const resolveCandEngineId = (c: QuantCandidate, isHyb: boolean): string => {
    const platId = resolveCandPlatEngine(c, isHyb);
    if (platId) return platId;
    const compat = getQuantCompatEngines(c, evalArch, inf.role);
    return compat[0] || pickLlmEngines(inf, hw, c, isHyb, row, tax, locale, undefined, evalArch).primaryId || "llamacpp";
  };
  const formatCompatEngineLabel = (engId: string, isHyb: boolean, useRpc: boolean): string => {
    const effOs = getEffectiveOs(hw);
    const effProfile = hw.profile || activePresetId(hw) || "";
    const isWinSpark = Boolean(effProfile.startsWith("rtx_spark") && effOs === "windows");
    const wslTag = effOs === "windows" ? " · WSL2" : "";
    if (engId === "llamacpp") {
      if (hw.plat === "apple") {
        const macLink = inferMacClusterLink(hw);
        const linkShort = isEn ? MAC_CLUSTER_LINK_BY_ID[macLink].shortEn : MAC_CLUSTER_LINK_BY_ID[macLink].shortKo;
        return useRpc ? `llama.cpp (${linkShort} ${hw.gpus}${isEn ? "-node" : "노드"} RPC)` : "llama.cpp (Metal)";
      }
      if (hw.plat === "nvidia_uma") return useRpc ? "llama.cpp (CUDA·RPC)" : "llama.cpp (CUDA·UMA)";
      if (hw.plat === "amd_apu") return useRpc ? "llama.cpp (Vulkan/ROCm·RPC)" : "llama.cpp (Vulkan/ROCm)";
      if (hw.plat === "amd_gpu") return "llama.cpp (Vulkan/ROCm)";
      if (hw.plat === "cpu") return "llama.cpp (CPU)";
      if (isHyb) return isEn ? "llama.cpp (Partial Offload)" : "llama.cpp (부분 오프로드)";
      return "llama.cpp (CUDA)";
    }
    if (engId === "vllm") {
      if (hw.plat === "nvidia_uma") {
        return hw.gpus > 1 ? (isEn ? "vLLM (Multi-Node)" : "vLLM (멀티노드 분산)") : isWinSpark ? "vLLM (WSL2·CUDA)" : "vLLM (CUDA·UMA)";
      }
      if (hw.plat === "amd_gpu") return "vLLM (ROCm)";
      return hw.gpus > 1
        ? isEn ? `vLLM (TP Multi-GPU${wslTag})` : `vLLM (TP 멀티GPU${wslTag})`
        : `vLLM${wslTag ? " (WSL2)" : ""}`;
    }
    if (engId === "tensorfold") return hw.gpus > 1 ? "TensorFold (TP)" : "TensorFold";
    if (engId === "ik_llama") return isHyb && inf.is_moe ? "ik_llama.cpp (-ot MoE)" : "ik_llama.cpp";
    if (engId === "strata") {
      return hw.plat === "amd_apu" ? "Strata (hip-halo/Vulkan)" : isHyb ? "Strata (ExpertCache+CPU)" : "Strata";
    }
    return tax.engines[engId]?.name || engId;
  };
  const pickCompatibleLlmEngine = (
    c: QuantCandidate,
    isHyb: boolean,
    resolvedId: string,
    useRpc: boolean,
  ): EnginePick => {
    const rawEng = pickLlmEngines(inf, hw, c, isHyb, row, tax, locale, useRpc, evalArch);
    if (rawEng.primaryId === resolvedId) return rawEng;
    return {
      ...rawEng,
      primaryId: resolvedId,
      primary: formatCompatEngineLabel(resolvedId, isHyb, useRpc),
    };
  };
  const resolveDefaultSpecGb = (engId: string, isHyb: boolean, headroom: number): number => {
    if (budget.isCpuOnly) return 0;
    const archSpecs = evalArch?.specSupport || ["none"];
    const prefer = isHyb ? (archSpecs.includes("mtp") ? "mtp" : "none") : evalArch?.recommendedSpec;
    const specId = pickSpecWithinHeadroom(evalArch, engId, prefer, tax, headroom);
    return tax.specDecoders[specId]?.vramAddGb || 0;
  };
  const pickEngineKvTiers = (engId: string) => {
    const kvList = tax.engines[engId]?.kvTypes?.length ? tax.engines[engId].kvTypes : ["FP16", "Q8_0"];
    const fp16 = kvList.find((k) => kvMultiplier(k) >= 0.9) || null;
    const mid =
      kvList.find((k) => k === "Q8_0") ||
      kvList.find((k) => k === "INT8") ||
      kvList.find((k) => k === "FP8") ||
      kvList.find((k) => kvMultiplier(k) >= 0.45 && kvMultiplier(k) < 0.9) ||
      null;
    const low =
      kvList.find((k) => k === "Q4_0") ||
      kvList.find((k) => k === "NVFP4") ||
      kvList.find((k) => kvMultiplier(k) < 0.45) ||
      null;
    return { kvList, fp16, mid, low };
  };
  const pickKvForEngine = (avail: number, engId: string) => {
    if (isConstState) return { kv: "-", gb: 0 };
    const tiers = pickEngineKvTiers(engId);
    for (const k of [tiers.fp16, tiers.mid, tiers.low]) {
      if (!k) continue;
      const gb = (reqCtxK * kvBasePer1k * kvMultiplier(k)) / 1024;
      if (avail >= gb) return { kv: k, gb };
    }
    return null;
  };
  const clampKvForEngine = (avail: number, engId: string) => {
    if (isConstState) {
      return avail > 0 ? { kv: "-", effK: reqCtxK, gb: 0 } : null;
    }
    const tiers = pickEngineKvTiers(engId);
    const minKv = tiers.low || tiers.mid || tiers.fp16 || tiers.kvList[0];
    if (!minKv || avail <= 0) return null;
    const maxKFor = (k: string | null) =>
      !k
        ? 0
        : kvBasePer1k <= 0
          ? modelMaxK
          : Math.min(modelMaxK, Math.floor((avail * 1024) / (kvBasePer1k * kvMultiplier(k))));
    const maxMinK = maxKFor(minKv);
    if (maxMinK < 4) return null;
    const maxMidK = maxKFor(tiers.mid);
    const bestKv = tiers.mid && maxMidK >= 8 ? tiers.mid : minKv;
    const bestMaxK = bestKv === tiers.mid ? maxMidK : maxMinK;
    const effK = snapCtxK(bestMaxK);
    const gb = (effK * kvBasePer1k * kvMultiplier(bestKv)) / 1024;
    return { kv: bestKv, effK, gb };
  };

  interface FitHit {
    c: QuantCandidate;
    kv: string;
    kvGb: number;
    totVram?: number;
    vramNeed?: number;
    ramNeed?: number;
    maxFp16K: number;
    maxQ8K: number;
    maxQ4K: number;
    effCtxK: number;
    clamped: boolean;
  }

  const fullFits: FitHit[] = [];
  const fullClamped: FitHit[] = [];
  const hybridFits: FitHit[] = [];

  for (const c of cands) {
    if (c.archPenalty) continue;
    const baseMem = c.wGb + mm + act;
    const freeVram = budget.usableVram - baseMem;
    const cap = computeCtxCap(freeVram, kvBasePer1k, modelMaxK);

    if (!budget.isCpuOnly && freeVram > 0) {
      const fullEngId = resolveCandPlatEngine(c, false);
      if (fullEngId) {
        const kvPick = pickKvForEngine(freeVram, fullEngId);
        if (kvPick) {
          fullFits.push({
            c, kv: kvPick.kv, kvGb: kvPick.gb, totVram: baseMem + kvPick.gb,
            maxFp16K: cap.maxFp16K, maxQ8K: cap.maxQ8K, maxQ4K: cap.maxQ4K,
            effCtxK: reqCtxK, clamped: false,
          });
          continue;
        } else {
          const clamped = clampKvForEngine(freeVram, fullEngId);
          if (clamped) {
            fullClamped.push({
              c, kv: clamped.kv, kvGb: clamped.gb, totVram: baseMem + clamped.gb,
              maxFp16K: cap.maxFp16K, maxQ8K: cap.maxQ8K, maxQ4K: cap.maxQ4K,
              effCtxK: clamped.effK, clamped: true,
            });
          }
        }
      }
    }

    if (!budget.isUnified && (c.fmt === "gguf" || c.fmt === "gguf_fixed" || c.fmt === "nvfp4" || c.fmt === "nvfp4_only")) {
      const freeTotal = effUsableTotal - baseMem;
      const capTot = computeCtxCap(freeTotal, kvBasePer1k, modelMaxK);
      const hybEngId = resolveCandPlatEngine(c, true);
      if (hybEngId && tax.engines[hybEngId]?.supportsOffload) {
        const kvPick = pickKvForEngine(freeTotal, hybEngId);
        if (kvPick) {
          const totalNeeded = baseMem + kvPick.gb;
          const vramMinNeed = budget.isCpuOnly
            ? 0
            : Math.min(budget.usableVram, Math.max(2.5, kvPick.gb + mm + act + (inf.is_moe ? c.wGb * 0.1 : c.wGb * 0.25)));
          const ramNeed = Math.max(0, totalNeeded - vramMinNeed);
          if (ramNeed <= effUsableRam && totalNeeded <= effUsableTotal) {
            hybridFits.push({
              c, kv: kvPick.kv, kvGb: kvPick.gb, vramNeed: vramMinNeed, ramNeed,
              maxFp16K: capTot.maxFp16K, maxQ8K: capTot.maxQ8K, maxQ4K: capTot.maxQ4K,
              effCtxK: reqCtxK, clamped: false,
            });
          }
        } else {
          const clamped = clampKvForEngine(freeTotal, hybEngId);
          if (clamped) {
            const totalNeeded = baseMem + clamped.gb;
            const vramMinNeed = budget.isCpuOnly
              ? 0
              : Math.min(budget.usableVram, Math.max(2.5, clamped.gb + mm + act + (inf.is_moe ? c.wGb * 0.1 : c.wGb * 0.25)));
            const ramNeed = Math.max(0, totalNeeded - vramMinNeed);
            if (ramNeed <= effUsableRam && totalNeeded <= effUsableTotal) {
              hybridFits.push({
                c, kv: clamped.kv, kvGb: clamped.gb, vramNeed: vramMinNeed, ramNeed,
                maxFp16K: capTot.maxFp16K, maxQ8K: capTot.maxQ8K, maxQ4K: capTot.maxQ4K,
                effCtxK: clamped.effK, clamped: true,
              });
            }
          }
        }
      }
    }
  }

  const preferHybridQuality =
    hw.mode === "quality" &&
    hybridFits.length > 0 &&
    fullFits.length > 0 &&
    hybridFits[0].c.qRank - fullFits[0].c.qRank >= 2.2 &&
    Boolean(inf.is_moe);

  // Engine-scoped KV masking, spec VRAM deduction, and discrete 1G RAM reserve across ctxInfo, speedCapText, tip, and candTable
  const maskCtxCapForEngine = (cap: CtxCap, engId: string): CtxCap => {
    const tiers = pickEngineKvTiers(engId);
    return {
      maxFp16K: cap.maxFp16K,
      maxQ8K: tiers.mid ? cap.maxQ8K : cap.maxFp16K,
      maxQ4K: tiers.low ? cap.maxQ4K : 0,
    };
  };
  const maxEngKForPool = (avail: number, engId: string): number => {
    if (avail <= 0) return 0;
    if (isConstState || kvBasePer1k <= 0) return modelMaxK;
    const tiers = pickEngineKvTiers(engId);
    const minKv = tiers.low || tiers.mid || tiers.fp16 || tiers.kvList[0];
    return Math.min(modelMaxK, Math.floor((avail * 1024) / (kvBasePer1k * kvMultiplier(minKv))));
  };
  const formatCapSummary = (cap: CtxCap, engId: string): { speedCap: string; tipCap: string } => {
    if (isConstState) {
      return {
        speedCap: isEn ? `Max ${fmtCtxK(cap.maxFp16K)} (O(1))` : `최대 ${fmtCtxK(cap.maxFp16K)} (O(1))`,
        tipCap: `max ${fmtCtxK(cap.maxFp16K)}`,
      };
    }
    const tiers = pickEngineKvTiers(engId);
    const parts: string[] = [`${fmtCtxK(cap.maxFp16K)}(FP16)`];
    const tipParts: string[] = [`FP16 ${fmtCtxK(cap.maxFp16K)}`];
    if (tiers.mid) {
      parts.push(`${fmtCtxK(cap.maxQ8K)}(Q8)`);
      tipParts.push(`Q8 ${fmtCtxK(cap.maxQ8K)}`);
    }
    if (tiers.low) {
      parts.push(`${fmtCtxK(cap.maxQ4K)}(Q4)`);
      tipParts.push(`Q4 ${fmtCtxK(cap.maxQ4K)}`);
    }
    return {
      speedCap: isEn ? `Max ${parts.join(" · ")}` : `최대 ${parts.join(" · ")}`,
      tipCap: tipParts.join(" / "),
    };
  };

  const mkCtxInfo = (hit: FitHit, isHyb: boolean, engId: string, capOverride?: CtxCap) => {
    const capUse = capOverride || maskCtxCapForEngine(hit, engId);
    const tiers = pickEngineKvTiers(engId);
    return {
      modelMaxK,
      reqCtxK,
      effCtxK: hit.effCtxK,
      clamped: hit.clamped,
      kvBasePer1k,
      maxFp16K: capUse.maxFp16K,
      maxQ8K: capUse.maxQ8K,
      maxQ4K: capUse.maxQ4K,
      supportsQ4Kv: isConstState ? true : Boolean(tiers.low),
      memPoolLabel: isHyb
        ? isEn ? "VRAM + RAM Combined" : "VRAM+RAM 합산"
        : budget.isUnified
          ? isEn ? "Unified Memory GPU Alloc" : "통합메모리 GPU 할당"
          : "VRAM",
    };
  };

  const buildCandTable = (chosenOverride?: { quantId: string; isHyb: boolean; specGb: number }): CandTableRow[] =>
    cands.slice(0, 7).map((c) => {
      const baseMem = c.wGb + mm + act;
      const vEngId = resolveCandPlatEngine(c, false);
      const hEngId = resolveCandPlatEngine(c, true);
      // Formats with zero platform-compatible engines are blocked across both VRAM and hybrid columns
      if (!vEngId && !hEngId) {
        return {
          label: c.label, wGb: c.wGb, bpw: c.bpw, baseMem,
          vFp16K: 0, vQ8K: 0, vQ4K: 0,
          tQ8K: 0, tQ4K: 0,
          fitsVram: false,
          fitsHybrid: false,
          vSupportsQ4: false,
          tSupportsQ4: false,
          platformBlocked: true,
        };
      }
      const vTiers = vEngId ? pickEngineKvTiers(vEngId) : null;
      const vMinKv = vTiers ? vTiers.low || vTiers.mid || vTiers.fp16 || vTiers.kvList[0] : "FP16";
      const vMin4k = isConstState ? 0 : (4 * kvBasePer1k * kvMultiplier(vMinKv)) / 1024;
      const vSpecGb = !vEngId
        ? 0
        : chosenOverride && !chosenOverride.isHyb && chosenOverride.quantId === c.id
          ? chosenOverride.specGb
          : !budget.isCpuOnly && budget.usableVram - baseMem - vMin4k >= 0
            ? resolveDefaultSpecGb(vEngId, false, Math.max(0, budget.usableVram - baseMem - vMin4k))
            : 0;
      const vAvail = budget.usableVram - baseMem - vSpecGb;
      const capV = vEngId
        ? maskCtxCapForEngine(computeCtxCap(vAvail, kvBasePer1k, modelMaxK), vEngId)
        : { maxFp16K: 0, maxQ8K: 0, maxQ4K: 0 };

      const hTiers = hEngId ? pickEngineKvTiers(hEngId) : null;
      const hSupportsOffload = Boolean(hEngId && tax.engines[hEngId]?.supportsOffload);
      const hMinKv = hTiers ? hTiers.low || hTiers.mid || hTiers.fp16 || hTiers.kvList[0] : "FP16";
      const hMin4k = isConstState ? 0 : (4 * kvBasePer1k * kvMultiplier(hMinKv)) / 1024;
      const hSpecGb = !hEngId
        ? 0
        : chosenOverride && chosenOverride.isHyb && chosenOverride.quantId === c.id
          ? chosenOverride.specGb
          : !budget.isUnified && hSupportsOffload && effUsableTotal - baseMem - hMin4k >= 0
            ? resolveDefaultSpecGb(hEngId, true, Math.max(0, effUsableTotal - baseMem - hMin4k))
            : 0;
      const hAvail = effUsableTotal - baseMem - hSpecGb;
      const capT = hEngId && hSupportsOffload
        ? maskCtxCapForEngine(computeCtxCap(hAvail, kvBasePer1k, modelMaxK), hEngId)
        : { maxFp16K: 0, maxQ8K: 0, maxQ4K: 0 };

      return {
        label: c.label, wGb: c.wGb, bpw: c.bpw, baseMem,
        vFp16K: capV.maxFp16K, vQ8K: capV.maxQ8K, vQ4K: capV.maxQ4K,
        tQ8K: capT.maxQ8K, tQ4K: capT.maxQ4K,
        fitsVram: Boolean(vEngId) && !budget.isCpuOnly && maxEngKForPool(vAvail, vEngId!) >= 4,
        fitsHybrid: Boolean(hEngId) && !budget.isUnified && hSupportsOffload && maxEngKForPool(hAvail, hEngId!) >= 4,
        vSupportsQ4: isConstState ? true : Boolean(vTiers?.low),
        tSupportsQ4: isConstState ? true : Boolean(hTiers?.low),
      };
    });

  if (fullFits.length > 0 && !preferHybridQuality) {
    let chosen = fullFits[0];
    if (hw.mode === "speed" && fullFits.length > 1) {
      const fast = fullFits.find(
        (x) =>
          x.c.fmt === "nvfp4" ||
          x.c.fmt === "mxfp4" ||
          x.c.fmt === "int4" ||
          x.c.fmt === "fp8" ||
          x.c.fmt === "mlx" ||
          x.c.fmt === "exl",
      );
      if (fast && fast.c.qRank >= 6.8) chosen = fast;
    }
    const resolvedEngId = resolveCandEngineId(chosen.c, false);
    const fullSpecGb = resolveDefaultSpecGb(resolvedEngId, false, Math.max(0, budget.usableVram - (chosen.totVram || 0)));
    const chosenCap = maskCtxCapForEngine(
      computeCtxCap(budget.usableVram - (chosen.c.wGb + mm + act) - fullSpecGb, kvBasePer1k, modelMaxK),
      resolvedEngId,
    );
    const capTxt = formatCapSummary(chosenCap, resolvedEngId);
    const eng = pickCompatibleLlmEngine(
      chosen.c,
      false,
      resolvedEngId,
      evalNeedsRpc(chosen.c, chosen.kv, chosen.effCtxK, true, fullSpecGb),
    );
    const speedCore = isConstState
      ? isEn
        ? `${budget.isUnified ? "Unified Full Resident" : "Full VRAM Resident"} · O(1) State (KV 0)`
        : `${budget.isUnified ? "통합메모리 풀상주" : "풀 VRAM 상주"} · 고정 O(1) 상태 (KV 0)`
      : isEn
        ? `${budget.isUnified ? "Unified Full Resident" : "Full VRAM Resident"} · KV ${chosen.kv}`
        : `${budget.isUnified ? "통합메모리 풀상주" : "풀 VRAM 상주"} · KV ${chosen.kv}`;
    const speedCapText = capTxt.speedCap;
    return {
      status: "full",
      badge: budget.isUnified
        ? isEn ? "🟢 Unified Full" : "🟢 통합메모리 풀상주"
        : isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM 쾌적",
      quant: chosen.c.label, quantId: chosen.c.id, bpw: chosen.c.bpw, fmt: chosen.c.fmt, wGb: chosen.c.wGb,
      kvQuant: isConstState ? "-" : chosen.kv, kvGb: isConstState ? 0 : chosen.kvGb, vramNeed: (chosen.totVram || 0) + fullSpecGb, ramNeed: 0, eng,
      ctxInfo: mkCtxInfo(chosen, false, resolvedEngId, chosenCap),
      candTable: buildCandTable({ quantId: chosen.c.id, isHyb: false, specGb: fullSpecGb }),
      speedNote: `${speedCore} · ${speedCapText}`,
      speedCore,
      speedCapText,
      tip: isConstState
        ? isEn
          ? chosen.c.archNote || `Meets target ${fmtCtxK(reqCtxK)} (fixed O(1) state · max ${fmtCtxK(chosenCap.maxFp16K)})`
          : inf.note_hint || chosen.c.archNote || `요청 ${fmtCtxK(reqCtxK)} 충족 (고정 O(1) 상태 · 최대 ${fmtCtxK(chosenCap.maxFp16K)})`
        : isEn
          ? chosen.c.archNote || `Meets target ${fmtCtxK(reqCtxK)} (headroom: ${capTxt.tipCap})`
          : inf.note_hint || chosen.c.archNote || `요청 ${fmtCtxK(reqCtxK)} 충족 (여유 최대: ${capTxt.tipCap})`,
      rankScore: 100 + chosen.c.qRank * 5 + (inf.tier === 1 ? 14 : 0),
    };
  }

  if (fullClamped.length > 0 && (hw.mode === "speed" || hybridFits.length === 0 || !hybridFits.some((h) => !h.clamped))) {
    const chosen = fullClamped[0];
    const resolvedEngId = resolveCandEngineId(chosen.c, false);
    const clampedSpecGb = resolveDefaultSpecGb(resolvedEngId, false, Math.max(0, budget.usableVram - (chosen.totVram || 0)));
    const chosenCap = maskCtxCapForEngine(
      computeCtxCap(budget.usableVram - (chosen.c.wGb + mm + act) - clampedSpecGb, kvBasePer1k, modelMaxK),
      resolvedEngId,
    );
    const capTxt = formatCapSummary(chosenCap, resolvedEngId);
    const eng = pickCompatibleLlmEngine(
      chosen.c,
      false,
      resolvedEngId,
      evalNeedsRpc(chosen.c, chosen.kv, chosen.effCtxK, true, clampedSpecGb),
    );
    const speedCore = isConstState
      ? isEn
        ? `Req ${fmtCtxK(reqCtxK)} → Max ${fmtCtxK(chosen.effCtxK)} (O(1) State)`
        : `요청 ${fmtCtxK(reqCtxK)} → 가용 최대 ${fmtCtxK(chosen.effCtxK)} (고정 O(1) 상태)`
      : isEn
        ? `Req ${fmtCtxK(reqCtxK)} → Max ${fmtCtxK(chosen.effCtxK)} (${chosen.kv} KV)`
        : `요청 ${fmtCtxK(reqCtxK)} → 가용 최대 ${fmtCtxK(chosen.effCtxK)} (${chosen.kv} KV)`;
    const speedCapText = capTxt.speedCap;
    return {
      status: "full",
      badge: isEn
        ? `🟢 Full VRAM (Max ${fmtCtxK(chosen.effCtxK)})`
        : `🟢 풀VRAM (최대 ${fmtCtxK(chosen.effCtxK)})`,
      quant: chosen.c.label, quantId: chosen.c.id, bpw: chosen.c.bpw, fmt: chosen.c.fmt, wGb: chosen.c.wGb,
      kvQuant: isConstState ? "-" : chosen.kv, kvGb: isConstState ? 0 : chosen.kvGb, vramNeed: (chosen.totVram || 0) + clampedSpecGb, ramNeed: 0, eng,
      ctxInfo: mkCtxInfo(chosen, false, resolvedEngId, chosenCap),
      candTable: buildCandTable({ quantId: chosen.c.id, isHyb: false, specGb: clampedSpecGb }),
      speedNote: speedCore,
      speedCore,
      speedCapText,
      tip: isConstState
        ? isEn
          ? `After loading weights, target ${fmtCtxK(reqCtxK)} exceeds free memory and auto-clamps to ${fmtCtxK(chosen.effCtxK)} (O(1) State).`
          : `가중치 적재 후 잔여 메모리 기준 요청 ${fmtCtxK(reqCtxK)}는 초과하여 ${fmtCtxK(chosen.effCtxK)}(고정 O(1) 상태)로 자동 조정됩니다.`
        : isEn
          ? `After loading weights, target ${fmtCtxK(reqCtxK)} exceeds free memory and auto-clamps to ${fmtCtxK(chosen.effCtxK)} (KV ${chosen.kv}).`
          : `가중치 적재 후 잔여 메모리 기준 요청 ${fmtCtxK(reqCtxK)}는 초과하여 ${fmtCtxK(chosen.effCtxK)}(KV ${chosen.kv})로 자동 조정됩니다.`,
      rankScore: 92 + chosen.c.qRank * 4 + (inf.tier === 1 ? 12 : 0),
    };
  }

  if (hybridFits.length > 0 && hw.mode !== "speed") {
    const chosen = hybridFits.find((h) => !h.clamped) || hybridFits[0];
    const resolvedEngId = resolveCandEngineId(chosen.c, true);
    const hybBaseTot = chosen.c.wGb + mm + act + chosen.kvGb;
    const hybSpecGb = resolveDefaultSpecGb(resolvedEngId, true, Math.max(0, effUsableTotal - hybBaseTot));
    const chosenCap = maskCtxCapForEngine(
      computeCtxCap(effUsableTotal - (chosen.c.wGb + mm + act) - hybSpecGb, kvBasePer1k, modelMaxK),
      resolvedEngId,
    );
    const hybTiers = pickEngineKvTiers(resolvedEngId);
    const hybTotNeed = hybBaseTot + hybSpecGb;
    const hybVramNeed = budget.isCpuOnly
      ? 0
      : Math.min(budget.usableVram, Math.max(2.5, chosen.kvGb + mm + act + hybSpecGb + (inf.is_moe ? chosen.c.wGb * 0.1 : chosen.c.wGb * 0.25)));
    const hybRamNeed = Math.max(0, hybTotNeed - hybVramNeed);
    const eng = pickCompatibleLlmEngine(
      chosen.c,
      true,
      resolvedEngId,
      evalNeedsRpc(chosen.c, chosen.kv, chosen.effCtxK, false, hybSpecGb),
    );
    const speedCore = budget.isCpuOnly
      ? inf.is_moe
        ? isEn
          ? `CPU+RAM MoE (${inf.active_b}B active · usable)`
          : `CPU+RAM MoE (${inf.active_b}B 활성 · 실사용)`
        : isEn
          ? "CPU-only (slow)"
          : "CPU 전용 (느림)"
      : inf.is_moe
        ? isEn
          ? `MoE Offload (${inf.active_b}B active)`
          : `MoE 오프로드 (${inf.active_b}B 활성)`
        : isEn
          ? "Partial Offload"
          : "부분 오프로드";
    const speedCapText = isConstState
      ? isEn
        ? `Max ${fmtCtxK(chosenCap.maxQ8K)} (O(1))`
        : `최대 ${fmtCtxK(chosenCap.maxQ8K)} (O(1))`
      : hybTiers.mid
        ? isEn
          ? `Max ${fmtCtxK(chosenCap.maxQ8K)} Q8`
          : `최대 ${fmtCtxK(chosenCap.maxQ8K)} Q8`
        : isEn
          ? `Max ${fmtCtxK(chosenCap.maxFp16K)} FP16`
          : `최대 ${fmtCtxK(chosenCap.maxFp16K)} FP16`;
    const speedNote = budget.isCpuOnly
      ? speedCore
      : inf.is_moe
        ? isEn
          ? `MoE Offload (${inf.active_b}B active · ${speedCapText})`
          : `MoE 오프로드 (${inf.active_b}B 활성 · ${speedCapText})`
        : `${speedCore} · ${speedCapText}`;
    return {
      status: "hybrid",
      badge: budget.isCpuOnly
        ? isEn ? "🟡 CPU+RAM Run" : "🟡 CPU+RAM 구동"
        : chosen.clamped
          ? isEn ? `🟡 Hybrid (Max ${fmtCtxK(chosen.effCtxK)})` : `🟡 하이브리드 (최대 ${fmtCtxK(chosen.effCtxK)})`
          : inf.is_moe
            ? isEn ? "🟡 MoE Hybrid" : "🟡 MoE 하이브리드"
            : isEn ? "🟡 Partial Offload" : "🟡 부분 오프로드",
      quant: chosen.c.label, quantId: chosen.c.id, bpw: chosen.c.bpw, fmt: chosen.c.fmt, wGb: chosen.c.wGb,
      kvQuant: isConstState ? "-" : chosen.kv, kvGb: isConstState ? 0 : chosen.kvGb, vramNeed: hybVramNeed, ramNeed: hybRamNeed, eng,
      ctxInfo: mkCtxInfo(chosen, true, resolvedEngId, chosenCap),
      candTable: buildCandTable({ quantId: chosen.c.id, isHyb: true, specGb: hybSpecGb }),
      speedNote,
      speedCore,
      speedCapText,
      tip: inf.is_moe
        ? isEn
          ? `Keep active experts on GPU via Strata/Basalt/Maya ExpertCache or llama.cpp -ot, offloading cold experts to RAM${chosen.clamped ? ` (max ${fmtCtxK(chosen.effCtxK)})` : ""}`
          : `Strata/Basalt/Maya ExpertCache 또는 llama.cpp -ot로 활성 전문가만 GPU·나머지 RAM 오프로드${chosen.clamped ? ` (가용 최대 ${fmtCtxK(chosen.effCtxK)})` : ""}`
        : isEn
          ? "Partial layer offload to CPU RAM required (try lower quantization or check Extreme Cut in Workbench)."
          : "일부 레이어 CPU RAM 오프로드 필요 (더 빠른 구동을 위해 하위 양자화 또는 🔬 워크벤치 극한 컷 확인)",
      rankScore: (inf.is_moe ? 68 : 42) + chosen.c.qRank * 3 + (inf.tier === 1 ? 10 : 0),
    };
  }

  const bf16 = inf.bf16_eq_gb || 16;
  const platCompatCands = cands.filter((c) => resolveCandPlatEngine(c, true) !== null);
  const allCandsBlocked = cands.length > 0 && platCompatCands.length === 0;
  const lightest: QuantCandidate =
    (platCompatCands.length ? platCompatCands[platCompatCands.length - 1] : cands[cands.length - 1]) || {
      id: "q4",
      label: "Q4",
      wGb: bf16 * 0.295,
      fmt: "gguf",
      bpw: 4.5,
      qRank: 5,
    };
  if (allCandsBlocked) {
    const platName = tPlatform(hw.plat, locale, true);
    const speedCore = isEn ? `No engine on ${platName}` : `${platName} 호환 엔진 없음`;
    const speedCapText = isEn ? "Switch platform in Workbench" : "🔬 워크벤치에서 호환 플랫폼 선택";
    return {
      status: "over",
      platformBlocked: true,
      badge: isEn ? "⛔ Platform Unsupported" : "⛔ 플랫폼 미지원",
      quant: lightest.label,
      quantId: lightest.id,
      bpw: lightest.bpw,
      fmt: lightest.fmt,
      wGb: lightest.wGb,
      kvQuant: "-",
      kvGb: 0,
      vramNeed: 0,
      ramNeed: 0,
      eng: {
        primary: isEn ? "Unsupported" : "미지원",
        primaryId: null,
        secondary: "-",
        gui: "-",
      },
      ctxInfo: {
        modelMaxK,
        reqCtxK,
        effCtxK: 0,
        clamped: true,
        kvBasePer1k,
        maxFp16K: 0,
        maxQ8K: 0,
        maxQ4K: 0,
        memPoolLabel: isEn ? "Platform Unsupported" : "플랫폼 미지원",
      },
      candTable: buildCandTable(),
      speedNote: `${speedCore} (${speedCapText})`,
      speedCore,
      speedCapText,
      tip: isEn
        ? `${lightest.label} (${lightest.fmt}) has no compatible inference engine on ${platName}. Switch hardware platform instead of adding memory.`
        : `${lightest.label} (${lightest.fmt}) 포맷은 현재 플랫폼(${platName})에서 지원하는 추론 엔진이 없습니다. 메모리 증설이 아니라 호환 플랫폼으로 변경해야 합니다.`,
      rankScore: 2,
    };
  }
  const minNeed = lightest.wGb + mm + act + Math.min(kvQ4Gb, (8 * kvBasePer1k * 0.32) / 1024);
  const speedCore = isEn ? `Min ~${minNeed.toFixed(0)} GB needed` : `표준 최소 ~${minNeed.toFixed(0)} GB 필요`;
  const speedCapText = isEn ? "Check Extreme/NVMe cut in Workbench" : "🔬 워크벤치에서 똥꼬쇼/NVMe 컷 확인";
  return {
    status: "over",
    badge: isEn ? "🔴 Over Spec (Check Workbench Extreme)" : "🔴 기본 스펙 초과 (워크벤치 극한 컷 확인)",
    quant: lightest.label, quantId: lightest.id, bpw: lightest.bpw, fmt: lightest.fmt, wGb: lightest.wGb,
    kvQuant: isConstState ? "-" : "Q4_0", kvGb: isConstState ? 0 : kvQ4Gb, vramNeed: minNeed, ramNeed: 0,
    eng: pickCompatibleLlmEngine(
      lightest,
      true,
      resolveCandEngineId(lightest, true),
      evalNeedsRpc(lightest, "Q4_0", Math.min(8, modelMaxK), false),
    ),
    ctxInfo: {
      modelMaxK, reqCtxK, effCtxK: 0, clamped: true, kvBasePer1k, maxFp16K: 0, maxQ8K: 0, maxQ4K: 0,
      memPoolLabel: isEn ? "Insufficient Memory" : "메모리 부족",
    },
    candTable: buildCandTable(),
    speedNote: `${speedCore} (${speedCapText})`,
    speedCore,
    speedCapText,
    tip: isEn
      ? `Current PC (${budget.usableTotal.toFixed(0)}G) exceeds standard quants. Check 2-bit / NVMe streaming cuts in Workbench.`
      : `현재 PC(${budget.usableTotal.toFixed(0)}G)로는 표준 양자화가 초과합니다. 🔬 모델 워크벤치에서 극한 2-bit / NVMe 스트리밍 컷을 확인하세요.`,
    rankScore: 10,
  };
}

function evaluateMedia(row: CatalogRow, inf: InferenceMeta, hw: HwSpec, budget: HwBudget, locale: Locale = "ko"): EvalResult {
  const isEn = locale === "en";
  const isFp32Only = isFp32OnlySource(row);
  const bf16 = inf.bf16_eq_gb || 16;
  const te = inf.te_gb || 0;
  const isVid = inf.role === "vid_dit" || inf.role === "vid_avatar" || inf.role === "world_model";
  const actOverhead = getMediaActGb(inf.role);
  const cands: QuantCandidate[] = [
    {
      id: "bf16",
      label: isFp32Only ? (isEn ? "BF16 (from FP32)" : "BF16 (FP32 변환)") : isEn ? "BF16 Native" : "BF16 원본",
      wGb: bf16,
      bpw: 16,
      fmt: "bf16",
      qRank: 10,
    },
    { id: "fp8", label: "FP8 (E4M3)", wGb: bf16 * 0.52, bpw: 8.3, fmt: "fp8", qRank: 8.6 },
  ];
  if (isBlackwellClass(hw.plat)) cands.push({ id: "nvfp4", label: "NVFP4 (Blackwell)", wGb: bf16 * 0.31, bpw: 4.5, fmt: "nvfp4", qRank: 8.0 });
  cands.push({ id: "gguf_q8", label: "GGUF Q8_0", wGb: bf16 * 0.54, bpw: 8.5, fmt: "gguf", qRank: 8.2 });
  cands.push({ id: "gguf_q5", label: "GGUF Q5_K_M", wGb: bf16 * 0.37, bpw: 5.7, fmt: "gguf", qRank: 7.0 });
  cands.push({ id: "gguf_q4", label: "GGUF Q4_K_M", wGb: bf16 * 0.31, bpw: 4.7, fmt: "gguf", qRank: 6.2 });
  cands.sort((a, b) => b.qRank - a.qRank);

  const engBase: EnginePick = { primary: "ComfyUI", primaryId: "comfyui", secondary: "Diffusers (Python)", gui: "ComfyUI WebUI" };
  const q4 = cands.find((x) => x.id === "gguf_q4") || cands[cands.length - 1];
  if (budget.isCpuOnly) {
    // Unify CPU-only TE factor (0.55) and separate physically fitting CPU+RAM runs (hybrid) from true RAM overflow (over)
    const cpuPlace = calcMediaPlacement(q4.wGb, te, inf.role, budget);
    if (cpuPlace.ssdSpillGb > 1e-4) {
      const minRamCpu = getMediaMinHostRamGb(cpuPlace.totalDemandGb);
      const speedNote = isEn
        ? `Min RAM ${minRamCpu}G+ (Need ${cpuPlace.totalDemandGb.toFixed(1)}G · GPU rec.)`
        : `최소 RAM ${minRamCpu}G+ (필요 ${cpuPlace.totalDemandGb.toFixed(1)}G · GPU 권장)`;
      return {
        status: "over", badge: isEn ? "🔴 Low RAM (CPU)" : "🔴 RAM 부족 (CPU)", quant: q4.label, quantId: q4.id, bpw: q4.bpw, fmt: "gguf",
        wGb: q4.wGb, kvQuant: "-", kvGb: 0, vramNeed: 0, ramNeed: cpuPlace.totalDemandGb,
        eng: engBase, speedNote, speedCore: speedNote, speedCapText: "",
        tip: isEn
          ? "Exceeds available host RAM for CPU-only execution; add RAM or use a 12GB+ GPU (CUDA/ROCm/Metal)."
          : "CPU 전용 실행에도 가용 RAM이 부족합니다. RAM 증설 또는 12GB 이상 GPU(CUDA/ROCm/Metal)를 권장합니다.",
        rankScore: 5,
      };
    }
    const speedNote = isEn
      ? "CPU-only generation is very slow (GPU recommended)"
      : "CPU 전용 생성은 매우 느림 (GPU 강력 권장)";
    return {
      status: "hybrid", badge: isEn ? "🟡 CPU-Only (Very Slow · GPU Rec.)" : "🟡 CPU 전용 (매우 느림 · GPU 권장)", quant: q4.label, quantId: q4.id, bpw: q4.bpw, fmt: "gguf",
      wGb: q4.wGb, kvQuant: "-", kvGb: 0, vramNeed: 0, ramNeed: cpuPlace.ramOffloadGb,
      eng: engBase, speedNote, speedCore: speedNote, speedCapText: "",
      tip: isEn
        ? "Fits in host RAM for CPU-only generation, but runs very slowly; a 12GB+ GPU (CUDA/ROCm/Metal) is strongly recommended."
        : "시스템 RAM에 적재되어 CPU 전용 실행은 가능하지만 매우 느립니다. 12GB 이상 GPU(CUDA/ROCm/Metal)를 강력 권장합니다.",
      rankScore: 15,
    };
  }

  // Share exact calcMediaPlacement & analyzeMediaMultiScope SSOT with buildQuantMatrix, perf.ts & compare.ts
  const fmtVirtualMediaNote = (scope: ReturnType<typeof analyzeMediaMultiScope>): { note: string; tip: string } => {
    const unitEn = scope.isUnified ? `${scope.gpus}-node` : `${scope.gpus}× GPU`;
    const unitKo = scope.isUnified ? `${scope.gpus}노드` : `${scope.gpus}× GPU`;
    const extEn = scope.isUnified ? "ext. distributed backend req." : "ext. multi-GPU split req.";
    const extKo = scope.isUnified ? "분산 백엔드 전제" : "다중 GPU 확장 전제";
    const fb = scope.singleDeviceFallback;
    const altEn = fb && !fb.hasLowerCatalogQuant
      ? `No provided quant fits 1 ${scope.isUnified ? "node" : "GPU"} (1-${scope.isUnified ? "node" : "GPU"} min: ${fb.summaryEn}); larger hardware or an external ${scope.isUnified ? "distributed backend" : "multi-GPU extension"} is required.`
      : `Use a lower quant for 1-${scope.isUnified ? "node" : "GPU"} execution or an external ${scope.isUnified ? "distributed setup" : "multi-GPU setup"}.`;
    const altKo = fb && !fb.hasLowerCatalogQuant
      ? `제공 후보 중 ${scope.isUnified ? "1노드" : "단일 GPU"} 실행 가능 양자화가 없으며(${scope.isUnified ? "1노드" : "단일 GPU"} 최소: ${fb.summaryKo}), 상위 장비 또는 별도 ${extKo}가 필요합니다.`
      : `단일 장치 실행은 하위 양자화가 필요하며 다중 실행은 ${extKo}입니다.`;
    if (scope.kind === "single_physical_over") {
      const limLblEn = scope.isUnified
        ? "1 node"
        : scope.limitKind === "host_ram"
          ? "host RAM"
          : "1 GPU+RAM";
      const limLblKo = scope.isUnified
        ? "1노드"
        : scope.limitKind === "host_ram"
          ? "호스트 RAM"
          : "단일 GPU+RAM";
      return {
        note: isEn
          ? `Virtual ${unitEn} pooled (exceeds ${limLblEn} by +${fmtSpillDecimal(scope.overGb)} · ${extEn})`
          : `가상 ${unitKo} 합산 추정 (${limLblKo} +${fmtSpillDecimal(scope.overGb)} 초과 · ${extKo})`,
        tip: isEn
          ? `Virtual pooled ${unitEn} estimate: ComfyUI has no verified distributed CLI here and this quant exceeds ${limLblEn} by +${fmtSpillDecimal(scope.overGb)}. ${altEn}`
          : `가상 ${unitKo} 합산 추정치입니다. ComfyUI는 검증된 분산 CLI가 없으며 이 양자화는 ${limLblKo} 한도를 +${fmtSpillDecimal(scope.overGb)} 초과합니다. ${altKo}`,
      };
    }
    if (scope.kind === "single_below_swap_vram") {
      return {
        note: isEn
          ? `Virtual ${unitEn} pooled (1-${scope.isUnified ? "node GPU" : "GPU"} below swap floor · ${extEn})`
          : `가상 ${unitKo} 합산 추정 (${scope.isUnified ? "1노드 GPU 할당" : "단일 GPU"} 하한 미달 · ${extKo})`,
        tip: isEn
          ? `Virtual pooled ${unitEn} estimate: 1-${scope.isUnified ? "node GPU allocation" : "GPU usable VRAM"} is ${fmtSpillDecimal(scope.overGb)} below the BlockSwap floor. ${altEn}`
          : `가상 ${unitKo} 합산 추정치입니다. ${scope.isUnified ? "1노드 GPU 할당량" : "단일 GPU 가용 VRAM"}이 BlockSwap 최소 하한보다 ${fmtSpillDecimal(scope.overGb)} 부족합니다. ${altKo}`,
      };
    }
    return {
      note: isEn
        ? `Virtual ${unitEn} pooled (1 ${scope.isUnified ? "node" : "GPU"} adds +${fmtSpillDecimal(scope.extraSwapGb)}/step swap · ${extEn})`
        : `가상 ${unitKo} 합산 추정 (${scope.isUnified ? "1노드" : "단일 GPU"} 시 스텝당 +${fmtSpillDecimal(scope.extraSwapGb)} 스왑 추가 · ${extKo})`,
      tip: isEn
        ? `Virtual pooled ${unitEn} estimate: ComfyUI has no verified multi-${scope.isUnified ? "node" : "GPU"} CLI here; running locally on 1 ${scope.isUnified ? "node" : "GPU"} increases BlockSwap traffic by +${fmtSpillDecimal(scope.extraSwapGb)}/step unless an external ${scope.isUnified ? "distributed backend" : "multi-GPU extension"} is configured.`
        : `가상 ${unitKo} 합산 추정치입니다. ComfyUI는 검증된 ${scope.isUnified ? "다중 노드 분산" : "다중 GPU 분할"} CLI가 없으므로 ${scope.isUnified ? "1노드" : "단일 GPU"} 로컬 실행 시 스텝당 +${fmtSpillDecimal(scope.extraSwapGb)} RAM 교체가 추가됩니다(${extKo}).`,
    };
  };

  for (const c of cands) {
    const place = calcMediaPlacement(c.wGb, te, inf.role, budget);
    if (place.ssdSpillGb <= 1e-4 && place.swapTrafficGb <= 1e-4) {
      const scope = analyzeMediaMultiScope(c.wGb, te, inf.role, hw, "comfyui", locale, bf16, c.label);
      if (scope.isVirtualPooled) {
        const vm = fmtVirtualMediaNote(scope);
        const badge = budget.isUnified
          ? isEn ? `🟢 Unified (Virtual ${scope.gpus}-Node)` : `🟢 통합메모리 (가상 ${scope.gpus}노드)`
          : isEn ? `🟢 ComfyUI (Virtual ${scope.gpus}× GPU)` : `🟢 ComfyUI (가상 ${scope.gpus}× GPU)`;
        return {
          status: "full",
          badge,
          quant: c.label, quantId: c.id, bpw: c.bpw, fmt: c.fmt, wGb: c.wGb, kvQuant: "-", kvGb: 0,
          vramNeed: place.vramWeightGb + place.vramKvGb, ramNeed: place.ramOffloadGb, eng: engBase,
          speedNote: vm.note, speedCore: vm.note, speedCapText: "",
          tip: vm.tip,
          rankScore: 95 + c.qRank * 4 + (inf.tier === 1 ? 12 : 0),
        };
      }
      const effPlace = scope.kind === "local_single_device" ? scope.singlePlace : place;
      const speedNote = isVid
        ? isEn ? "SageAttn + TeaCache recommended" : "SageAttn + TeaCache 권장"
        : isEn ? "Single-GPU fast generation" : "단일 GPU 고속 생성";
      return {
        status: "full",
        badge: budget.isUnified
          ? isEn ? "🟢 Unified Memory Run" : "🟢 통합메모리 실행"
          : isEn ? "🟢 ComfyUI Smooth" : "🟢 ComfyUI 쾌적",
        quant: c.label, quantId: c.id, bpw: c.bpw, fmt: c.fmt, wGb: c.wGb, kvQuant: "-", kvGb: 0,
        vramNeed: effPlace.vramWeightGb + effPlace.vramKvGb, ramNeed: effPlace.ramOffloadGb, eng: engBase,
        speedNote, speedCore: speedNote, speedCapText: "",
        tip: isEn
          ? te > 0
            ? `DiT (${c.wGb.toFixed(1)}G) + TE (${te.toFixed(1)}G) sequential load in ComfyUI`
            : "Single-pipeline GPU execution"
          : inf.note_hint || (te > 0 ? `본체(${c.wGb.toFixed(1)}G) + TE(${te.toFixed(1)}G) ComfyUI 순차 로드` : "단일 파이프라인 GPU 실행"),
        rankScore: 95 + c.qRank * 4 + (inf.tier === 1 ? 12 : 0),
      };
    }
  }

  const minSwapVram = getMediaMinSwapVramGb(q4.wGb, actOverhead);
  const q4Place = calcMediaPlacement(q4.wGb, te, inf.role, budget);
  // Share exact IEEE-754 guarded belowMinSwapVram SSOT with calcMediaPlacement
  const hybridFits = !q4Place.belowMinSwapVram && q4Place.ssdSpillGb <= 1e-4;
  if (hybridFits) {
    const q4Scope = analyzeMediaMultiScope(q4.wGb, te, inf.role, hw, "comfyui", locale, bf16, q4.label);
    if (q4Scope.isVirtualPooled) {
      const vm = fmtVirtualMediaNote(q4Scope);
      const badge = budget.isUnified
        ? isEn ? `🟡 BlockSwap (Virtual ${q4Scope.gpus}-Node)` : `🟡 BlockSwap (가상 ${q4Scope.gpus}노드)`
        : isEn ? `🟡 BlockSwap (Virtual ${q4Scope.gpus}× GPU)` : `🟡 BlockSwap (가상 ${q4Scope.gpus}× GPU)`;
      return {
        status: "hybrid",
        badge,
        quant: `${q4.label} + BlockSwap`, quantId: q4.id, bpw: q4.bpw,
        fmt: "gguf", wGb: q4.wGb, kvQuant: "-", kvGb: 0,
        vramNeed: q4Place.vramWeightGb + q4Place.vramKvGb,
        ramNeed: q4Place.ramOffloadGb, eng: engBase,
        speedNote: vm.note, speedCore: vm.note, speedCapText: "",
        tip: vm.tip,
        rankScore: 60 + (inf.tier === 1 ? 10 : 0),
      };
    }
    const effQ4Place = q4Scope.kind === "local_single_device" ? q4Scope.singlePlace : q4Place;
    const speedNote = isVid
      ? "BlockSwap + Tiled VAE"
      : isEn ? "LowVRAM + CPU Offload" : "LowVRAM + CPU 오프로드";
    return {
      status: "hybrid",
      badge: isEn ? "🟡 BlockSwap Offload" : "🟡 BlockSwap 오프로드",
      quant: `${q4.label} + BlockSwap`, quantId: q4.id, bpw: q4.bpw,
      fmt: "gguf", wGb: q4.wGb, kvQuant: "-", kvGb: 0,
      vramNeed: effQ4Place.vramWeightGb + effQ4Place.vramKvGb,
      ramNeed: effQ4Place.ramOffloadGb, eng: engBase,
      speedNote, speedCore: speedNote, speedCapText: "",
      tip: isEn
        ? "Runnable via ComfyUI --lowvram + BlockSwap (10–20 blocks) + Tiled VAE RAM swap."
        : inf.note_hint || "ComfyUI --lowvram + BlockSwap(10~20 blocks) + Tiled VAE로 RAM 스왑 구동 가능",
      rankScore: 60 + (inf.tier === 1 ? 10 : 0),
    };
  }

  // Preserve full sequential UMA peak; on multi-GPU discrete rigs, re-verify Q4 on 1 GPU before advising RAM-only upgrades
  const multiGpus = Math.max(1, Math.round(hw.gpus || 1));
  const needsLargerGpu =
    !budget.isUnified &&
    q4Place.swapTrafficGb > 1e-4 &&
    getMediaSwapVramDeficitGb(budget.usableVram, minSwapVram) > 0;
  let speedNote: string;
  let tip: string;
  if (budget.isUnified) {
    const minUmaGb = getMediaMinUmaRamGb(q4.wGb, te, inf.role, hw.plat, locale);
    speedNote = multiGpus > 1
      ? isEn
        ? `1-Node Min Unified ${minUmaGb}G+ (Peak ${q4Place.totalDemandGb.toFixed(1)}G)`
        : `1노드 최소 통합 메모리 ${minUmaGb}G+ (피크 ${q4Place.totalDemandGb.toFixed(1)}G)`
      : isEn
        ? `Min Unified ${minUmaGb}G+ (Peak ${q4Place.totalDemandGb.toFixed(1)}G)`
        : `최소 통합 메모리 ${minUmaGb}G+ (피크 ${q4Place.totalDemandGb.toFixed(1)}G)`;
    tip = isEn
      ? "More VRAM/RAM is needed to load the large DiT backbone and text encoder."
      : inf.note_hint || "대형 DiT 본체+텍스트 인코더 적재를 위해 더 큰 VRAM/RAM이 필요합니다.";
  } else if (multiGpus > 1) {
    const singleBudget = getSingleNodeHwBudget(hw, locale);
    const singleQ4Place = calcMediaPlacement(q4.wGb, te, inf.role, singleBudget);
    const singleNeedsLargerGpu =
      singleQ4Place.swapTrafficGb > 1e-4 &&
      getMediaSwapVramDeficitGb(singleBudget.usableVram, minSwapVram) > 0;
    const minRig = getMediaMinDiscreteRig(q4.wGb, te, inf.role, locale);
    const reqUsableVram = minRig.fullResident ? q4Place.ditPeakGb : minSwapVram;
    const floorTxt = fmtMinFloorGb(reqUsableVram);
    if (!needsLargerGpu && singleNeedsLargerGpu) {
      const pooledHostNeed = q4Place.swapTrafficGb + q4Place.teEffGb;
      const pooledMinRam = getMediaMinHostRamGb(pooledHostNeed);
      const singleSwap = fmtVramShortfallInfo(
        singleBudget.usableVram,
        minSwapVram,
        getMediaSwapVramDeficitGb(singleBudget.usableVram, minSwapVram),
      );
      speedNote = isEn
        ? `1-GPU Min ${minRig.minVram}G+ GPU (usable ${floorTxt}G+) · RAM ${minRig.minRam}G+ (Virtual ${multiGpus}× GPU pooled: RAM ${pooledMinRam}G+, ext. split req.)`
        : `단일 GPU 최소 ${minRig.minVram}G+ (가용 ${floorTxt}G+) · RAM ${minRig.minRam}G+ (가상 ${multiGpus}× GPU 합산 시 RAM ${pooledMinRam}G+ · 외부 확장 전제)`;
      tip = isEn
        ? singleSwap.distinct
          ? `A single GPU here (usable ${singleSwap.actualTxt}) is ${singleSwap.deficitTxt} below the ${singleSwap.minTxt} BlockSwap minimum, so adding host RAM alone cannot run locally on 1 GPU (1-GPU min: ${minRig.minVram}G+ GPU · RAM ${minRig.minRam}G+). RAM ${pooledMinRam}G+ applies only to virtual ${multiGpus}× GPU pooling with an external multi-GPU extension.`
          : `A single GPU here is ${singleSwap.deficitTxt} below the ${singleSwap.minTxt} BlockSwap minimum, so adding host RAM alone cannot run locally on 1 GPU (1-GPU min: ${minRig.minVram}G+ GPU · RAM ${minRig.minRam}G+). RAM ${pooledMinRam}G+ applies only to virtual ${multiGpus}× GPU pooling with an external multi-GPU extension.`
        : singleSwap.distinct
          ? `현재 단일 GPU 가용 VRAM(${singleSwap.actualTxt})이 BlockSwap 최소 요구치(${singleSwap.minTxt})보다 ${singleSwap.deficitTxt} 미달하므로 RAM 증설만으로는 단일 GPU 로컬 실행이 불가합니다(단일 GPU 최소: GPU ${minRig.minVram}G+ · RAM ${minRig.minRam}G+). RAM ${pooledMinRam}G+는 별도 다중 GPU 확장을 전제한 가상 ${multiGpus}× GPU 합산 기준입니다.`
          : `현재 단일 GPU 가용 VRAM이 BlockSwap 최소 요구치(${singleSwap.minTxt})보다 ${singleSwap.deficitTxt} 미달하므로 RAM 증설만으로는 단일 GPU 로컬 실행이 불가합니다(단일 GPU 최소: GPU ${minRig.minVram}G+ · RAM ${minRig.minRam}G+). RAM ${pooledMinRam}G+는 별도 다중 GPU 확장을 전제한 가상 ${multiGpus}× GPU 합산 기준입니다.`;
    } else if (!needsLargerGpu && !singleNeedsLargerGpu) {
      const pooledHostNeed = q4Place.swapTrafficGb + q4Place.teEffGb;
      const pooledMinRam = getMediaMinHostRamGb(pooledHostNeed);
      const singleHostNeed = singleQ4Place.swapTrafficGb + singleQ4Place.teEffGb;
      const singleMinRam = getMediaMinHostRamGb(singleHostNeed);
      if (singleMinRam > pooledMinRam) {
        speedNote = isEn
          ? `1-GPU Min RAM ${singleMinRam}G+ (host need ${singleHostNeed.toFixed(1)}G · 1-GPU local OK; Virtual ${multiGpus}× GPU pooled: RAM ${pooledMinRam}G+, ext. split req.)`
          : `단일 GPU 최소 RAM ${singleMinRam}G+ (호스트 필요 ${singleHostNeed.toFixed(1)}G · 단일 GPU 가능 · 가상 ${multiGpus}× GPU 합산 시 RAM ${pooledMinRam}G+ · 외부 확장 전제)`;
        tip = isEn
          ? `Running locally on 1 GPU requires ${singleMinRam}G+ host RAM (host need ${singleHostNeed.toFixed(1)}G${singleQ4Place.swapTrafficGb > 1e-4 ? " for DiT BlockSwap + text encoder" : " for text encoder"}). RAM ${pooledMinRam}G+ is sufficient only for virtual ${multiGpus}× GPU pooling with an external multi-GPU extension.`
          : `단일 GPU 로컬 실행에는 최소 RAM ${singleMinRam}G+(호스트 필요 ${singleHostNeed.toFixed(1)}G${singleQ4Place.swapTrafficGb > 1e-4 ? ", 본체 BlockSwap + 텍스트 인코더" : ", 텍스트 인코더"})가 필요합니다. RAM ${pooledMinRam}G+는 별도 다중 GPU 확장을 전제한 가상 ${multiGpus}× GPU 합산 기준입니다.`;
      } else {
        speedNote = isEn
          ? `Min RAM ${singleMinRam}G+ (host need ${singleHostNeed.toFixed(1)}G · 1-GPU local OK)`
          : `최소 RAM ${singleMinRam}G+ (호스트 필요 ${singleHostNeed.toFixed(1)}G · 단일 GPU 가능)`;
        tip = singleQ4Place.swapTrafficGb > 1e-4
          ? isEn
            ? "A single GPU here meets the BlockSwap minimum, but more host RAM is required for DiT offload and the text encoder."
            : "현재 단일 GPU는 BlockSwap 최소 조건을 충족하지만 본체 일부 오프로드와 텍스트 인코더용 시스템 RAM이 부족합니다."
          : isEn
            ? "DiT fits on a single GPU here, but more host RAM is required for the text encoder."
            : "본체는 현재 단일 GPU에 풀 상주 가능하지만 텍스트 인코더용 시스템 RAM이 부족합니다.";
      }
    } else {
      speedNote = isEn
        ? `1-GPU Min ${minRig.minVram}G+ GPU (usable ${floorTxt}G+) · RAM ${minRig.minRam}G+ · Need ${q4Place.totalDemandGb.toFixed(1)}G total`
        : `단일 GPU 최소 ${minRig.minVram}G+ (가용 ${floorTxt}G+) · RAM ${minRig.minRam}G+ · 필요 총량 ${q4Place.totalDemandGb.toFixed(1)}G`;
      tip = isEn
        ? "More VRAM/RAM is needed to load the large DiT backbone and text encoder."
        : inf.note_hint || "대형 DiT 본체+텍스트 인코더 적재를 위해 더 큰 VRAM/RAM이 필요합니다.";
    }
  } else if (!needsLargerGpu) {
    const hostNeedGb = q4Place.swapTrafficGb + q4Place.teEffGb;
    const minHostRamGb = getMediaMinHostRamGb(hostNeedGb);
    speedNote = isEn
      ? `Min RAM ${minHostRamGb}G+ (host need ${hostNeedGb.toFixed(1)}G · current GPU OK)`
      : `최소 RAM ${minHostRamGb}G+ (호스트 필요 ${hostNeedGb.toFixed(1)}G · 현재 GPU 가능)`;
    tip = q4Place.swapTrafficGb > 1e-4
      ? isEn
        ? "Current GPU meets the BlockSwap minimum, but more host RAM is required for DiT offload and the text encoder."
        : "현재 GPU는 BlockSwap 최소 조건을 충족하지만 본체 일부 오프로드와 텍스트 인코더용 시스템 RAM이 부족합니다."
      : isEn
        ? "DiT fits on your current GPU, but more host RAM is required for the text encoder."
        : "본체는 현재 GPU에 풀 상주 가능하지만 텍스트 인코더용 시스템 RAM이 부족합니다.";
  } else {
    const minRig = getMediaMinDiscreteRig(q4.wGb, te, inf.role, locale);
    const reqUsableVram = minRig.fullResident ? q4Place.ditPeakGb : minSwapVram;
    const floorTxt = fmtMinFloorGb(reqUsableVram);
    speedNote = isEn
      ? `Min ${minRig.minVram}G+ GPU (usable ${floorTxt}G+) · RAM ${minRig.minRam}G+ · Need ${q4Place.totalDemandGb.toFixed(1)}G total`
      : `최소 GPU ${minRig.minVram}G+ (가용 ${floorTxt}G+) · RAM ${minRig.minRam}G+ · 필요 총량 ${q4Place.totalDemandGb.toFixed(1)}G`;
    tip = isEn
      ? "More VRAM/RAM is needed to load the large DiT backbone and text encoder."
      : inf.note_hint || "대형 DiT 본체+텍스트 인코더 적재를 위해 더 큰 VRAM/RAM이 필요합니다.";
  }
  return {
    status: "over", badge: isEn ? "🔴 Low VRAM/RAM" : "🔴 VRAM/RAM 부족", quant: q4.label, quantId: q4.id, bpw: q4.bpw, fmt: "gguf",
    wGb: q4.wGb, kvQuant: "-", kvGb: 0,
    vramNeed: budget.isUnified ? q4Place.totalDemandGb : q4.wGb + actOverhead,
    ramNeed: budget.isUnified ? 0 : te * MEDIA_TE_EFF_RATIO,
    eng: engBase, speedNote, speedCore: speedNote, speedCapText: "",
    tip,
    rankScore: 8,
  };
}

function isFp32OnlySource(row: CatalogRow): boolean {
  const p = (row.prec || "").trim();
  return /^fp32\b/i.test(p) && !/\b(?:bf16|fp16)\b/i.test(p);
}

function evaluateAudioOrRag(
  row: CatalogRow,
  inf: InferenceMeta,
  hw: HwSpec,
  budget: HwBudget,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): EvalResult {
  const isEn = locale === "en";
  const bf16 = inf.bf16_eq_gb || 3.0;
  const isRag = inf.role === "rag_embed" || inf.role === "rag_rerank";
  const isAsr = inf.role === "audio_asr";
  const isOmni = inf.role === "audio_omni";
  const is3d = inf.role === "gen_3d";
  const isGeo = inf.role === "vision_geo";
  const isBio = inf.role === "bio_science";
  const eng: EnginePick = isRag
    ? { primary: "TEI / vLLM", primaryId: "vllm", secondary: "llama.cpp / SentenceTransformers", gui: "HTTP API" }
    : is3d
      ? { primary: "Diffusers / ComfyUI 3D", primaryId: "comfyui", secondary: "PyTorch / Gradio 3D", gui: "ComfyUI / Gradio" }
      : isGeo
        ? { primary: "PyTorch / Transformers", primaryId: "llamacpp", secondary: "ONNX / ComfyUI", gui: "Python / Gradio" }
        : isBio
          ? { primary: "PyTorch / BioNeMo·Boltz", primaryId: "vllm", secondary: "Docker / CLI", gui: "CLI / Notebook" }
          : isAsr && row.model.includes("Whisper")
            ? { primary: "faster-whisper", primaryId: "llamacpp", secondary: "whisper.cpp", gui: "CLI / Gradio" }
            : isOmni
              ? { primary: hw.plat === "apple" ? "mlx-vlm" : "vLLM / llama.cpp", primaryId: hw.plat === "apple" ? "mlx" : "vllm", secondary: "Transformers", gui: "Gradio / API" }
              : { primary: isEn ? "Transformers / WebUI" : "Transformers / 전용 WebUI", primaryId: "llamacpp", secondary: "ComfyUI Audio / Gradio", gui: "Gradio WebUI" };

  const isFp32Only = isFp32OnlySource(row);
  const allCands = buildAllModelQuants(row, hw, locale);
  const bf16Cand = allCands.find((c) => c.id === "bf16") || allCands[0];
  const q8Cand = allCands.find((c) => c.id === "q8") || bf16Cand;
  const q4Cand = allCands.find((c) => c.id === "q4") || q8Cand;
  const arch = resolveEffectiveRowArch(row, tax);
  const gpuCanHost = canHostNonLlmOnGpu(budget, inf.role);
  const enginePlat: PlatformId = gpuCanHost ? hw.plat : "cpu";
  const pickEffEng = (cand: QuantCandidate, isOffload: boolean): EnginePick => {
    const compat = getQuantCompatEngines(cand, arch, inf.role);
    const platCompat = compat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(enginePlat)));
    const primaryCanHandle =
      Boolean(eng.primaryId && platCompat.includes(eng.primaryId)) &&
      (!isOffload || Boolean(tax.engines[eng.primaryId!]?.supportsOffload));
    const effId =
      platCompat.length === 0
        ? compat[0] || eng.primaryId || "llamacpp"
        : primaryCanHandle
          ? eng.primaryId!
          : pickBestEngineForQuant(platCompat, enginePlat, isOffload, tax);
    if (effId === eng.primaryId) {
      // Multi-GPU/node RAG vLLM omits single-GPU TEI router, so align summary label to vLLM
      if (isRag && effId === "vllm" && needsRagMultiNodeSplit(cand.wGb, hw, budget, inf.role, locale)) {
        return { ...eng, primary: "vLLM", primaryId: "vllm" };
      }
      return eng;
    }
    return { ...eng, primary: tax.engines[effId]?.name || effId, primaryId: effId };
  };

  const needFp16 = bf16Cand.wGb + NON_LLM_FULL_HEADROOM_GB;
  const needQ8 = q8Cand.wGb + NON_LLM_FULL_HEADROOM_GB;
  const needQ4 = q4Cand.wGb + NON_LLM_FULL_HEADROOM_GB;
  const ragNodes = Math.max(1, Math.round(hw.gpus || 1));
  const distUnitEn = budget.isUnified ? `${ragNodes}-node cluster` : `${ragNodes}-GPU split`;
  const distUnitKo = budget.isUnified ? `${ragNodes}노드 분산` : `${ragNodes}장 다중 GPU 분산`;
  const ragSplitFor = (cand: QuantCandidate): boolean =>
    isRag && needsRagMultiNodeSplit(cand.wGb, hw, budget, inf.role, locale);
  if (!budget.isCpuOnly && needFp16 <= budget.usableVram) {
    const speedNote = isRag
      ? isEn ? "High-throughput batch embed/rerank" : "초고속 배치 임베딩/리랭킹"
      : isEn ? "Faster than real-time processing" : "실시간 이상 고속 처리";
    const isDist = ragSplitFor(bf16Cand);
    return {
      status: "full",
      badge: isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM 쾌적",
      quant: bf16Cand.label,
      quantId: bf16Cand.id, bpw: bf16Cand.bpw, fmt: bf16Cand.fmt,
      wGb: bf16Cand.wGb, kvQuant: "-", kvGb: 0, vramNeed: Number(needFp16.toFixed(1)), ramNeed: 0, eng: pickEffEng(bf16Cand, false),
      speedNote, speedCore: speedNote, speedCapText: "",
      tip: isDist
        ? isFp32Only
          ? isEn ? `Downcasts FP32 weights to BF16/FP16 across ${distUnitEn} for fast execution.` : `FP32 원본을 ${distUnitKo}에서 BF16/FP16으로 변환해 실시간 구동 가능`
          : isEn ? `Runs losslessly in FP16/BF16 across ${distUnitEn} (exceeds single-node/GPU budget).` : `원본 FP16/BF16 그대로 ${distUnitKo}에서 무손실 실시간 구동 (단일 노드/GPU 가용량 초과)`
        : isFp32Only
          ? isEn ? "Downcasts FP32 weights to BF16/FP16 on GPU for fast execution." : "FP32 원본을 GPU에서 BF16/FP16 반정밀도로 변환해 실시간 구동 가능"
          : isEn ? "Runs losslessly in FP16/BF16 directly on GPU." : "원본 FP16/BF16 그대로 GPU에서 무손실 실시간 구동 가능",
      rankScore: 98 + (inf.tier === 1 ? 10 : 0),
    };
  }
  if (!budget.isCpuOnly && needQ8 <= budget.usableVram) {
    const speedNote = isEn ? "VRAM-saving fast execution" : "VRAM 절약 고속 구동";
    const isDist = ragSplitFor(q8Cand);
    return {
      status: "full",
      badge: isEn ? "🟢 Quantized Full VRAM" : "🟢 양자화 풀VRAM",
      quant: q8Cand.label, quantId: q8Cand.id, bpw: q8Cand.bpw, fmt: q8Cand.fmt,
      wGb: q8Cand.wGb, kvQuant: "-", kvGb: 0, vramNeed: Number(needQ8.toFixed(1)), ramNeed: 0, eng: pickEffEng(q8Cand, false),
      speedNote, speedCore: speedNote, speedCapText: "",
      tip: isDist
        ? isEn
          ? `Runs across ${distUnitEn} with INT8/Q8_0 quantization (exceeds single-node/GPU budget).`
          : `INT8/Q8_0 양자화로 ${distUnitKo} 실행 (단일 노드/GPU 가용량 초과)`
        : isEn
          ? "Runs smoothly on a single GPU with INT8/Q8_0 quantization."
          : "INT8/Q8_0 양자화로 단일 GPU에서 쾌적하게 실행",
      rankScore: 90,
    };
  }
  if (!budget.isCpuOnly && needQ4 <= budget.usableVram) {
    const speedNote = isEn ? "VRAM-saving fast execution" : "VRAM 절약 고속 구동";
    const isDist = ragSplitFor(q4Cand);
    return {
      status: "full",
      badge: isEn ? "🟢 Quantized Full VRAM" : "🟢 양자화 풀VRAM",
      quant: q4Cand.label, quantId: q4Cand.id, bpw: q4Cand.bpw, fmt: q4Cand.fmt,
      wGb: q4Cand.wGb, kvQuant: "-", kvGb: 0, vramNeed: Number(needQ4.toFixed(1)), ramNeed: 0, eng: pickEffEng(q4Cand, false),
      speedNote, speedCore: speedNote, speedCapText: "",
      tip: isDist
        ? isEn
          ? `Runs across ${distUnitEn} with GGUF Q4_K_M quantization (exceeds single-node/GPU budget).`
          : `GGUF Q4_K_M 양자화로 ${distUnitKo} 실행 (단일 노드/GPU 가용량 초과)`
        : isEn
          ? "Runs smoothly on a single GPU with GGUF Q4_K_M quantization."
          : "GGUF Q4_K_M 양자화로 단일 GPU에서 쾌적하게 실행",
      rankScore: 86,
    };
  }
  // Distinguish physically fitting tight-headroom (<1.5G) runs from true physical memory overflow (ssdSpillGb > 1e-4)
  const q4Place = calcNonLlmPlacement(q4Cand.wGb, budget, inf.role);
  if (!budget.isCpuOnly && q4Place.ssdSpillGb <= 1e-4 && q4Place.ramOffloadGb <= 1e-4) {
    const speedNote = isEn ? "Tight VRAM headroom (<1.5G)" : "VRAM 여유 <1.5G (타이트 상주)";
    const actualVramNeed = Number((q4Place.vramWeightGb + q4Place.workBufGb).toFixed(1));
    return {
      status: "hybrid",
      badge: isEn ? "🟡 Tight VRAM (<1.5G)" : "🟡 타이트 상주 (여유 <1.5G)",
      quant: q4Cand.label, quantId: q4Cand.id, bpw: q4Cand.bpw, fmt: q4Cand.fmt,
      wGb: q4Cand.wGb, kvQuant: "-", kvGb: 0,
      vramNeed: actualVramNeed, ramNeed: 0,
      eng: pickEffEng(q4Cand, false), speedNote, speedCore: speedNote, speedCapText: "",
      tip: isEn
        ? "Fits physically in GPU memory with less than 1.5 GB headroom remaining; keep batch size conservative."
        : "실제 GPU 메모리에 적재되나 권장 여유(1.5G) 미만입니다. 배치 크기를 보수적으로 설정하세요.",
      rankScore: 76,
    };
  }
  const effUsableTotal = getNonLlmUsableTotalGb(budget, inf.role);
  if (!budget.isUnified && q4Place.ssdSpillGb <= 1e-4) {
    const hasComfortHeadroom = needQ4 <= effUsableTotal;
    const useBf16OnCpu = hasComfortHeadroom && bf16 <= 6 && needFp16 <= effUsableTotal;
    const chosenCand = useBf16OnCpu ? bf16Cand : q4Cand;
    const chosenNeed = useBf16OnCpu ? needFp16 : needQ4;
    if (hasComfortHeadroom) {
      const speedNote = useBf16OnCpu
        ? isEn ? "Lightweight CPU/RAM usable" : "경량 모델 CPU/RAM 실용"
        : isEn ? "RAM Offload" : "RAM 오프로드";
      const vramShare = gpuCanHost ? Math.min(budget.usableVram, chosenNeed) : 0;
      const ramShare = Math.max(0, chosenNeed - vramShare);
      return {
        status: "hybrid",
        badge: !gpuCanHost
          ? isEn ? "🟡 CPU Runnable" : "🟡 CPU 실행 가능"
          : isEn ? "🟡 CPU/RAM Offload" : "🟡 CPU/RAM 오프로드",
        quant: chosenCand.label,
        quantId: chosenCand.id, bpw: chosenCand.bpw, fmt: chosenCand.fmt,
        wGb: chosenCand.wGb, kvQuant: "-", kvGb: 0,
        vramNeed: Number(vramShare.toFixed(1)),
        ramNeed: Number(ramShare.toFixed(1)),
        eng: pickEffEng(chosenCand, true), speedNote, speedCore: speedNote, speedCapText: "",
        tip: isEn ? "Runnable on CPU or GPU+RAM hybrid." : "CPU 또는 GPU+RAM 혼합으로 실행 가능",
        rankScore: 55,
      };
    }
    const speedNote = isEn ? "Tight memory headroom (<1.5G)" : "메모리 여유 <1.5G (타이트)";
    return {
      status: "hybrid",
      badge: !gpuCanHost
        ? isEn ? "🟡 Tight CPU+RAM (<1.5G)" : "🟡 타이트 CPU+RAM (여유 <1.5G)"
        : isEn ? "🟡 Tight Offload (<1.5G)" : "🟡 타이트 오프로드 (여유 <1.5G)",
      quant: q4Cand.label, quantId: q4Cand.id, bpw: q4Cand.bpw, fmt: q4Cand.fmt,
      wGb: q4Cand.wGb, kvQuant: "-", kvGb: 0,
      vramNeed: Number((q4Place.vramWeightGb + q4Place.workBufGb).toFixed(1)),
      ramNeed: Number(q4Place.ramOffloadGb.toFixed(1)),
      eng: pickEffEng(q4Cand, true), speedNote, speedCore: speedNote, speedCapText: "",
      tip: isEn
        ? "Fits physically in VRAM+RAM with less than 1.5 GB headroom remaining; keep batch size conservative."
        : "실제 VRAM+RAM에 적재되나 권장 여유(1.5G) 미만입니다. 배치 크기를 보수적으로 설정하세요.",
      rankScore: 48,
    };
  }
  const actualMinNeed = q4Cand.wGb + q4Place.workBufGb;
  const speedNote = isEn ? `Min ~${actualMinNeed.toFixed(1)} GB needed` : `최소 ~${actualMinNeed.toFixed(1)} GB 필요`;
  const isCpuOver = !gpuCanHost;
  return {
    status: "over", badge: isEn ? "🔴 Over Memory" : "🔴 메모리 초과",
    quant: q4Cand.label, quantId: q4Cand.id, bpw: q4Cand.bpw, fmt: q4Cand.fmt,
    wGb: q4Cand.wGb, kvQuant: "-", kvGb: 0,
    vramNeed: isCpuOver ? 0 : Number(actualMinNeed.toFixed(1)),
    ramNeed: isCpuOver ? Number(actualMinNeed.toFixed(1)) : 0,
    eng: pickEffEng(q4Cand, true),
    speedNote, speedCore: speedNote, speedCapText: "",
    tip: isEn ? "Requires more VRAM/RAM." : "더 큰 VRAM/RAM 필요",
    rankScore: 5,
  };
}

export function evaluateModel(row: CatalogRow, hw: HwSpec, tax: TaxonomyV3, locale: Locale = "ko"): EvalResult {
  const isEn = locale === "en";
  const inf = row.inf;
  if (!inf?.runnable) {
    const speedNote = isEn ? "Not standalone runnable" : inf?.base_hint || "단독 구동 대상 아님";
    return {
      status: "na",
      badge: isEn ? "📎 Helper / Dataset" : "📎 보조·데이터셋",
      quant: "-", quantId: "-", bpw: 0, fmt: "-",
      wGb: 0, kvQuant: "-", kvGb: 0, vramNeed: 0, ramNeed: 0,
      eng: { primary: "-", primaryId: null, secondary: "-", gui: "-" },
      speedNote, speedCore: speedNote, speedCapText: "",
      tip: inf?.base_hint || "", rankScore: 0,
    };
  }
  const budget = getHwBudget(hw, locale);
  if (isLlmRole(inf.role)) return evaluateLlm(row, inf, hw, budget, tax, locale);
  if (isMediaRole(inf.role)) return evaluateMedia(row, inf, hw, budget, locale);
  return evaluateAudioOrRag(row, inf, hw, budget, tax, locale);
}

function pickBestCustomEngineFor(
  arch: ArchFamily | null,
  plat: PlatformId | null,
  mode: "extreme" | "sweet" | "optimal",
  isMoe: boolean,
  tax: TaxonomyV3,
): string {
  const list = arch?.customEngines || ["llamacpp", "vllm"];
  const engOk = (id: string) => {
    const e = tax.engines[id];
    return Boolean(e && (!plat || e.platforms.includes(plat)));
  };
  if (mode === "extreme") {
    for (const id of ["strata", "crucible", "caldera", "colibri", "ik_llama", "ktransformers", "maya", "basalt", "hipengine", "llamacpp", "koboldcpp", "comfyui"]) {
      if (list.includes(id) && engOk(id)) return id;
    }
    return isMoe ? "ik_llama" : "llamacpp";
  }
  if (mode === "sweet") {
    for (const id of ["basalt", "strata", "gufo", "caldera", "crucible", "hipfire", "hipengine", "halogen", "maya", "ktransformers", "infernix", "ik_llama", "exl3", "llamacpp", "koboldcpp", "mlx", "comfyui"]) {
      if (list.includes(id) && engOk(id)) return id;
    }
    return "llamacpp";
  }
  for (const id of ["vllm", "sglang", "tensorfold", "infernix", "basalt", "gufo", "halogen", "hipfire", "radiance", "caldera", "mlx", "comfyui", "llamacpp"]) {
    if (list.includes(id) && engOk(id)) return id;
  }
  return "vllm";
}

export function buildModelScenarios(
  row: CatalogRow,
  hw: HwSpec,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): ScenarioSpec[] {
  const isEn = locale === "en";
  const inf = row.inf;
  if (!inf?.runnable) return [];
  const arch = resolveEffectiveRowArch(row, tax);
  const budget = getHwBudget(hw, locale);
  const evNow = evaluateModel(row, hw, tax, locale);

  if (isMediaRole(inf.role)) {
    const bf16 = inf.bf16_eq_gb || 16;
    const te = inf.te_gb || 0;
    const isVid = inf.role === "vid_dit" || inf.role === "vid_avatar" || inf.role === "world_model";
    const actGb = getMediaActGb(inf.role);
    const q4Gb = bf16 * 0.31;
    const fp8Gb = bf16 * 0.52;

    // Compute tight Pareto-minimal installed discrete GPU/RAM (>=8G) and align ComfyUI v0.50+ default VRAM mode (no removed --normalvram)
    const extRig = getMediaMinDiscreteRig(q4Gb, te, inf.role, locale);
    const minVram = extRig.minVram;
    const minRam = extRig.minRam;
    const extFullResident = extRig.fullResident;
    const extModeEn = minVram >= 32 ? "ComfyUI --highvram" : "ComfyUI default VRAM mode";
    const extModeKo = minVram >= 32 ? "ComfyUI --highvram" : "ComfyUI 기본 VRAM 모드";

    const useNvfp4Sweet = isBlackwellClass(hw.plat);
    const sweetW = useNvfp4Sweet ? bf16 * 0.31 : fp8Gb;
    const sweetPlat: PlatformId = hw.plat === "cpu" ? "blackwell" : hw.plat;
    const isSweetUnified = sweetPlat === "apple" || sweetPlat === "amd_apu" || sweetPlat === "nvidia_uma";
    let sweetNodes = 1;
    let sweetPerNodeGb = 16;
    let sweetVram = 16;
    let sweetRam = 32;
    if (isSweetUnified) {
      const umaSteps = [16, 24, 32, 36, 48, 64, 96, 128, 192, 256, 384, 512];
      let chosenUma = umaSteps.find((sz) => {
        const b = getHwBudget({ plat: sweetPlat, vram: sz, gpus: 1, ram: sz, ctx: 0, mode: "balanced" }, locale);
        const p = calcMediaPlacement(sweetW, te, inf.role, b);
        return p.swapTrafficGb <= 1e-4 && p.ssdSpillGb <= 1e-4;
      });
      if (chosenUma) {
        sweetNodes = 1;
        sweetPerNodeGb = chosenUma;
      } else {
        let totalUma = 576;
        for (let guard = 0; guard < 24; guard++, totalUma += 64) {
          const g = Math.max(1, Math.ceil(totalUma / 512));
          const per = Math.ceil(totalUma / g / 16) * 16;
          const b = getHwBudget({ plat: sweetPlat, vram: per, gpus: g, ram: per * g, ctx: 0, mode: "balanced" }, locale);
          const p = calcMediaPlacement(sweetW, te, inf.role, b);
          if (p.swapTrafficGb <= 1e-4 && p.ssdSpillGb <= 1e-4) {
            sweetNodes = g;
            sweetPerNodeGb = per;
            chosenUma = per * g;
            break;
          }
        }
        if (!chosenUma) {
          sweetNodes = Math.max(1, Math.ceil(totalUma / 512));
          sweetPerNodeGb = Math.ceil(totalUma / sweetNodes / 16) * 16;
          chosenUma = sweetPerNodeGb * sweetNodes;
        }
      }
      sweetVram = chosenUma;
      sweetRam = chosenUma;
    } else {
      const gpuSteps = [12, 16, 24, 32, 48, 64, 80, 96];
      const chosenGpu = gpuSteps.find((v) => {
        const b = getHwBudget({ plat: sweetPlat, vram: v, gpus: 1, ram: 128, ctx: 0, mode: "balanced" }, locale);
        return b.usableVram >= sweetW + actGb;
      });
      if (chosenGpu) {
        sweetNodes = 1;
        sweetPerNodeGb = chosenGpu;
      } else {
        sweetPerNodeGb = 96;
        sweetNodes = Math.max(2, Math.ceil((sweetW + actGb + 2.2) / 94.9));
        for (let guard = 0; guard < 16; guard++) {
          const b = getHwBudget({ plat: sweetPlat, vram: sweetPerNodeGb, gpus: sweetNodes, ram: 256, ctx: 0, mode: "balanced" }, locale);
          if (b.usableVram >= sweetW + actGb) break;
          sweetNodes += 1;
        }
      }
      sweetVram = sweetPerNodeGb * sweetNodes;
      sweetRam = Math.max(32, Math.ceil((te * MEDIA_TE_EFF_RATIO + 16) / 16) * 16);
      for (let guard = 0; guard < 32; guard++) {
        const b = getHwBudget({ plat: sweetPlat, vram: sweetPerNodeGb, gpus: sweetNodes, ram: sweetRam, ctx: 0, mode: "balanced" }, locale);
        const p = calcMediaPlacement(sweetW, te, inf.role, b);
        if (p.swapTrafficGb <= 1e-4 && p.ssdSpillGb <= 1e-4) break;
        if (p.ssdSpillGb > 1e-4) sweetRam += 16;
        else if (sweetNodes === 1 && sweetPerNodeGb < 96) {
          sweetPerNodeGb = Math.min(96, sweetPerNodeGb + 4);
          sweetVram = sweetPerNodeGb;
        } else {
          sweetNodes += 1;
          sweetPerNodeGb = 96;
          sweetVram = sweetPerNodeGb * sweetNodes;
        }
      }
    }

    let optVram = Math.max(16, Math.ceil((bf16 + actGb + 1.5) / 8) * 8);
    let optRam = Math.max(64, Math.ceil((te * MEDIA_TE_EFF_RATIO + 24) / 32) * 32);
    for (let guard = 0; guard < 32; guard++) {
      const optGpus = optVram > 96 ? Math.ceil(optVram / 96) : 1;
      const optPerGpu = optGpus > 1 ? 96 : optVram;
      const b = getHwBudget({ plat: "blackwell", vram: optPerGpu, gpus: optGpus, ram: Math.max(optRam, optGpus * optPerGpu), ctx: 0, mode: "speed" }, locale);
      const p = calcMediaPlacement(bf16, te, inf.role, b);
      if (p.swapTrafficGb <= 1e-4 && p.ssdSpillGb <= 1e-4) break;
      if (p.swapTrafficGb > 1e-4) optVram += 8;
      if (p.ssdSpillGb > 1e-4) optRam += 32;
    }

    return [
      {
        id: "extreme", css: "sc-extreme", icon: "🔥",
        title: isEn ? "Extreme Survival Cut" : "똥꼬쇼 최저 구동 컷",
        tag: extFullResident
          ? isEn ? "Ultra-Low · Q4 Full VRAM" : "극한 절약 · Q4 풀 VRAM"
          : isEn ? "Ultra-Low · BlockSwap" : "극한 절약 · BlockSwap",
        tagCls: "b-warn",
        engineId: "comfyui", quantId: "gguf_q4",
        quantLabel: extFullResident ? "GGUF Q4_K_M" : "GGUF Q4_K_M + BlockSwap 20",
        bpw: 4.7, wGb: q4Gb, kv: "-", ctx: 0,
        vramReq: minVram, ramReq: minRam, nvmeSpillGb: 0,
        offloadMode: extFullResident ? "full" : "hybrid", specDefault: "none", attnDefault: "sage_attn",
        desc: extFullResident
          ? te > 0
            ? isEn
              ? `Survival setup keeping GGUF Q4_K_M DiT resident on minimum VRAM (${minVram}G) with ${extModeEn} + Tiled VAE + sequential TE CPU offload.`
              : `${extModeKo} + Tiled VAE + TE CPU 순차 오프로드로 최소 VRAM(${minVram}G)에 Q4 본체를 상주시키는 생존 컷입니다.`
            : isEn
              ? `Survival setup keeping GGUF Q4_K_M fully resident on minimum VRAM (${minVram}G) with ${extModeEn} + Tiled VAE.`
              : `${extModeKo} + Tiled VAE로 최소 VRAM(${minVram}G)에 Q4 본체를 풀 상주시키는 생존 컷입니다.`
          : isEn
            ? `Survival setup using ComfyUI --lowvram + BlockSwap + Tiled VAE + sequential TE CPU offload to run on minimum VRAM (${minVram}G).`
            : `ComfyUI --lowvram + BlockSwap + Tiled VAE + TE CPU 순차 오프로드로 최소 VRAM(${minVram}G)에서 겨우 생성하는 생존 컷입니다.`,
        warn: isVid
          ? isEn ? "Recommend 480p short clips + 4–8 step Distill LoRA." : "480p·짧은 프레임 + 4~8스텝 Distill LoRA 조합을 권장합니다."
          : isEn ? "Tiled VAE is required for high-resolution outputs." : "고해상도 생성 시 Tiled VAE 필수.",
      },
      {
        id: "sweet", css: "sc-sweet", icon: "⚖️",
        title: isEn ? "Practical Cut (FP8/NVFP4)" : "실용 가성비 컷 (FP8/NVFP4)",
        tag: isEn ? "Quality · Speed Balance" : "품질·속도 밸런스",
        tagCls: "b-nat",
        engineId: "comfyui", quantId: useNvfp4Sweet ? "nvfp4" : "fp8",
        quantLabel: useNvfp4Sweet ? "NVFP4 / FP8 E4M3" : "FP8 E4M3",
        bpw: useNvfp4Sweet ? 4.5 : 8.3, wGb: sweetW, kv: "-", ctx: 0,
        vramReq: sweetVram, ramReq: sweetRam, nvmeSpillGb: 0, offloadMode: "full",
        virtualUnified: isSweetUnified, virtualNodes: sweetNodes, virtualPerNodeGb: sweetPerNodeGb,
        specDefault: "none", attnDefault: "sage_attn",
        desc: isEn
          ? "Mainstream daily setup keeping the DiT fully resident in VRAM (FP8/NVFP4) while loading text encoders sequentially."
          : "본체를 FP8/NVFP4로 VRAM 풀 상주하고 텍스트 인코더만 순차 로드하는 실전 주력 세팅입니다.",
        warn: "",
      },
      {
        id: "my_rig", css: "sc-rig", icon: "🖥️",
        title: isEn ? "My Current PC Spec" : "내 현재 PC 스펙 맞춤",
        tag: evNow.badge,
        tagCls: evNow.status === "full" ? "b-ok" : evNow.status === "hybrid" ? "b-warn" : "b-err",
        engineId: "comfyui", quantId: evNow.quantId || "gguf_q4", quantLabel: evNow.quant, bpw: evNow.bpw || 4.7,
        wGb: evNow.wGb || q4Gb, kv: "-", ctx: 0, vramReq: evNow.vramNeed, ramReq: evNow.ramNeed, nvmeSpillGb: 0,
        offloadMode: evNow.status === "full" ? "full" : "hybrid", specDefault: "none", attnDefault: "sage_attn",
        desc: isEn
          ? `Real-time auto-computed setup for ${budget.effectiveGpuLabel}.`
          : `${budget.effectiveGpuLabel} 기준 자동 계산된 실시간 세팅입니다.`,
        warn:
          evNow.status === "over"
            ? isEn
              ? "Current hardware is below requirement — switch to Extreme Cut or compare another VRAM/RAM preset."
              : "현재 선택 스펙이 부족합니다 — 똥꼬쇼 컷으로 전환하거나 VRAM/RAM 프리셋을 조정해 비교해 보세요."
            : budget.isCpuOnly
              ? isEn
                ? "CPU-only generation fits in host RAM but is very slow — a 12GB+ GPU (CUDA/ROCm/Metal) is strongly recommended."
                : "시스템 RAM에 적재되어 CPU 전용 실행은 가능하나 매우 느립니다 — 12GB 이상 GPU(CUDA/ROCm/Metal)를 강력 권장합니다."
              : "",
      },
      {
        id: "optimal", css: "sc-optimal", icon: "👑",
        title: isFp32OnlySource(row)
          ? isEn ? "Optimal (FP32→BF16)" : "최상 컨디션 (FP32→BF16)"
          : isEn ? "Optimal (Lossless BF16)" : "최상 컨디션 (무손실 BF16)",
        tag: isFp32OnlySource(row)
          ? isEn ? "Full VRAM 16-bit" : "풀 VRAM 반정밀도"
          : isEn ? "Native Full VRAM" : "원본 풀 VRAM",
        tagCls: "b-ok",
        engineId: "comfyui", quantId: "bf16",
        quantLabel: isFp32OnlySource(row)
          ? isEn ? "BF16 (from FP32)" : "BF16 (FP32 변환)"
          : isEn ? "BF16 Native Lossless" : "BF16 원본 무손실",
        bpw: 16.0, wGb: bf16, kv: "-", ctx: 0,
        vramReq: optVram, ramReq: optRam, nvmeSpillGb: 0, offloadMode: "full",
        specDefault: "none", attnDefault: "sage_attn",
        desc: isFp32OnlySource(row)
          ? isEn
            ? "Runs FP32 source weights downcast to BF16 with full-step high-resolution generation."
            : "FP32 원본을 BF16 반정밀도로 변환해 고해상도 풀 스텝 생성하는 환경입니다."
          : isEn
            ? "Lossless BF16 weights with full-step high-resolution generation."
            : "양자화 손실 없는 BF16 원본 + 고해상도 풀 스텝 생성 환경입니다.",
        warn: "",
      },
    ];
  }

  if (!isLlmRole(inf.role)) {
    const nonLlmCands = buildAllModelQuants(row, hw, locale);
    const bf16Cand = nonLlmCands.find((c) => c.id === "bf16") || nonLlmCands[0];
    const q8Cand = nonLlmCands.find((c) => c.id === "q8") || bf16Cand;
    const q4Cand = nonLlmCands.find((c) => c.id === "q4") || q8Cand;
    const rigCand = nonLlmCands.find((c) => c.id === evNow.quantId) || bf16Cand;
    const pickScEng = (
      cand: QuantCandidate,
      simPlat: PlatformId,
      preferredId: string | null | undefined,
      isOffload: boolean,
    ): string => {
      const compat = getQuantCompatEngines(cand, arch, inf.role);
      const platCompat = compat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(simPlat)));
      if (platCompat.length === 0) return compat[0] || preferredId || "llamacpp";
      if (preferredId && platCompat.includes(preferredId) && (!isOffload || Boolean(tax.engines[preferredId]?.supportsOffload))) {
        return preferredId;
      }
      return pickBestEngineForQuant(platCompat, simPlat, isOffload, tax);
    };
    const sweetPlat: PlatformId = hw.plat === "cpu" ? "blackwell" : hw.plat;
    const rigPlat: PlatformId = canHostNonLlmOnGpu(budget, inf.role) ? hw.plat : "cpu";
    const rigNonLlmPlace = calcNonLlmPlacement(rigCand.wGb, budget, inf.role);
    const rigNeedsOffload =
      budget.isCpuOnly ||
      !canHostNonLlmOnGpu(budget, inf.role) ||
      rigNonLlmPlace.ramOffloadGb > 1e-4 ||
      rigNonLlmPlace.ssdSpillGb > 1e-4;
    const extEng = pickScEng(q4Cand, "ada", "llamacpp", true);
    const sweetEng = pickScEng(q8Cand, sweetPlat, evNow.eng.primaryId, false);
    const rigEng = pickScEng(rigCand, rigPlat, evNow.eng.primaryId, rigNeedsOffload);
    const optEng = pickScEng(bf16Cand, "blackwell", evNow.eng.primaryId, false);
    const sweetNeed = q8Cand.wGb + 1.5;
    const sweetEstGpus = sweetNeed + 1.2 > 94.9 ? Math.ceil((sweetNeed + 2.2) / 94.9) : 1;
    const sweetVramReq = Math.max(8, Math.ceil((sweetNeed + Math.max(1.2, sweetEstGpus * 1.1)) / 4) * 4);
    const sweetRamReq = Math.max(16, Math.ceil((q8Cand.wGb + 8) / 8) * 8);
    return [
      {
        id: "extreme", css: "sc-extreme", icon: "🔥",
        title: isEn ? "Extreme Survival Cut" : "똥꼬쇼 최저 구동 컷",
        tag: isEn ? "CPU / Ultra-Low VRAM" : "CPU / 초저VRAM",
        tagCls: "b-warn",
        engineId: extEng, quantId: q4Cand.id, quantLabel: q4Cand.label, bpw: q4Cand.bpw, wGb: q4Cand.wGb, kv: "-", ctx: 4096,
        vramReq: Math.max(0, Math.ceil(q4Cand.wGb)), ramReq: Math.max(8, Math.ceil(q4Cand.wGb + 4)), nvmeSpillGb: 0, offloadMode: "hybrid",
        specDefault: "none", attnDefault: "auto",
        desc: isEn ? "Lightweight setup runnable on minimal GPU or CPU+RAM." : "최소 GPU 또는 CPU+RAM만으로 구동하는 경량 세팅입니다.",
        warn: "",
      },
      {
        id: "sweet", css: "sc-sweet", icon: "⚖️",
        title: isEn ? "Practical Fast Cut" : "실용 고속 컷",
        tag: "INT8 / Q8_0 GPU", tagCls: "b-nat",
        engineId: sweetEng, quantId: q8Cand.id, quantLabel: q8Cand.label, bpw: q8Cand.bpw, wGb: q8Cand.wGb, kv: "-", ctx: 8192,
        vramReq: sweetVramReq, ramReq: sweetRamReq, nvmeSpillGb: 0, offloadMode: "full",
        specDefault: "none", attnDefault: "auto",
        desc: isEn ? "Production setup targeting real-time RTF < 0.3 or fast batch throughput." : "실시간 처리(RTF < 0.3 / 고속 배치) 기준 실전 세팅입니다.",
        warn: "",
      },
      {
        id: "my_rig", css: "sc-rig", icon: "🖥️",
        title: isEn ? "My Current PC Spec" : "내 현재 PC 스펙 맞춤",
        tag: evNow.badge,
        tagCls: evNow.status === "full" ? "b-ok" : evNow.status === "hybrid" ? "b-warn" : "b-err",
        engineId: rigEng, quantId: rigCand.id, quantLabel: rigCand.label, bpw: rigCand.bpw, wGb: rigCand.wGb,
        kv: "-", ctx: 8192, vramReq: evNow.vramNeed, ramReq: evNow.ramNeed, nvmeSpillGb: 0,
        offloadMode: rigNeedsOffload ? "hybrid" : "full", specDefault: "none", attnDefault: "auto",
        desc: isEn ? `Auto-matched setup for ${budget.effectiveGpuLabel}.` : `${budget.effectiveGpuLabel} 기준 자동 매칭 세팅입니다.`,
        warn: "",
      },
      {
        id: "optimal", css: "sc-optimal", icon: "👑",
        title: isFp32OnlySource(row)
          ? isEn ? "Optimal (FP32→BF16)" : "최상 컨디션 (FP32→BF16)"
          : isEn ? "Optimal (Lossless BF16)" : "최상 컨디션 (BF16 무손실)",
        tag: isFp32OnlySource(row)
          ? isEn ? "Full VRAM 16-bit" : "풀 VRAM 반정밀도"
          : isEn ? "Full VRAM Native" : "풀 VRAM 원본",
        tagCls: "b-ok",
        engineId: optEng, quantId: bf16Cand.id,
        quantLabel: bf16Cand.label,
        bpw: bf16Cand.bpw, wGb: bf16Cand.wGb, kv: "-", ctx: 32768,
        vramReq: Math.max(4, Math.ceil(bf16Cand.wGb + 2)), ramReq: 32, nvmeSpillGb: 0, offloadMode: "full",
        specDefault: "none", attnDefault: "fa2",
        desc: isFp32OnlySource(row)
          ? isEn ? "FP32 weights downcast to BF16/FP16 on GPU for peak batch throughput." : "FP32 원본을 BF16/FP16 반정밀도로 변환해 최대 배치 처리량을 뽑는 환경입니다."
          : isEn ? "Lossless native weights for peak batch throughput." : "무손실 원본 가중치로 최대 배치 처리량을 뽑는 환경입니다.",
        warn: "",
      },
    ];
  }

  const allCands = buildLlmCandidates(inf, hw, true, locale, isFp32OnlySource(row));
  const nonMlxCands = allCands.filter((c) => c.fmt !== "mlx");
  const isConstState = isConstantStateRow(row, arch);
  const kvBase = isConstState ? 0 : (inf.kv_mb ?? 96) || 96;
  const mm = inf.mmproj_gb || 0;
  const modelMaxK = inf.max_ctx_k || 128;
  const paramsB = inf.params_b || 14;
  const isMoe = Boolean(inf.is_moe);

  const pickLowestSupportedKv = (kvList: string[]): string =>
    kvList.find((k) => k === "Q4_0") ||
    kvList.find((k) => k === "NVFP4") ||
    kvList.find((k) => kvMultiplier(k) < 0.45) ||
    kvList.find((k) => k === "Q8_0") ||
    kvList.find((k) => k === "INT8") ||
    kvList.find((k) => k === "FP8") ||
    kvList[0];

  const extCand = nonMlxCands[nonMlxCands.length - 1] || allCands[allCands.length - 1];
  const extCtxK = Math.min(8, modelMaxK);
  const rawExtEngine = pickBestCustomEngineFor(arch, null, "extreme", isMoe, tax);
  const extPlat: PlatformId =
    rawExtEngine === "basalt" || rawExtEngine === "infernix" || extCand.fmt === "nvfp4_only" ? "blackwell" : "ada";
  const extCompat = getQuantCompatEngines(extCand, arch, inf.role);
  const extPlatCompat = extCompat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(extPlat)));
  const extPool = extPlatCompat.length > 0 ? extPlatCompat : extCompat;
  const extEngine = extPool.includes(rawExtEngine)
    ? rawExtEngine
    : pickBestEngineForQuant(extPool, extPlat, true, tax);
  // Resolve extEngine supported KV & exact activation + getLlmUsableTotalGb so extreme card matches perf.ssdSpillGb
  const extEngKvTypes = tax.engines[extEngine]?.kvTypes?.length ? tax.engines[extEngine].kvTypes : ["FP16", "Q8_0"];
  const extKv = isConstState ? "-" : pickLowestSupportedKv(extEngKvTypes);
  const extKvGb = isConstState ? 0 : (extCtxK * kvBase * kvMultiplier(extKv)) / 1024;
  const extActGb = calcLlmEvalActGb(inf.active_b);
  const totalExtMem = extCand.wGb + mm + extActGb + extKvGb;
  let extVramReq: number;
  let extRamReq: number;
  let extNvmeSpill = 0;
  if (isMoe) {
    extVramReq = paramsB >= 400 ? 16 : paramsB >= 100 ? 12 : 8;
    if (totalExtMem > 240) {
      extRamReq = Math.min(256, Math.max(64, Math.ceil((totalExtMem * 0.45) / 32) * 32));
    } else {
      extRamReq = Math.max(16, Math.ceil((Math.max(0, totalExtMem - extVramReq * 0.7) + 8) / 16) * 16);
      for (let guard = 0; guard < 16; guard++) {
        const bExt = getHwBudget({ plat: extPlat, vram: Math.max(8, extVramReq), gpus: 1, ram: extRamReq, ctx: extCtxK * 1024, mode: "balanced" }, locale);
        if (getLlmUsableTotalGb(bExt) >= totalExtMem) break;
        extRamReq += 16;
      }
    }
  } else {
    extVramReq = Math.max(8, Math.min(12, Math.ceil((extCand.wGb * 0.45 + extKvGb + 1.5) / 2) * 2));
    extRamReq = Math.max(16, Math.ceil((extCand.wGb + extKvGb + 6) / 16) * 16);
    for (let guard = 0; guard < 16; guard++) {
      const bExt = getHwBudget({ plat: extPlat, vram: Math.max(8, extVramReq), gpus: 1, ram: extRamReq, ctx: extCtxK * 1024, mode: "balanced" }, locale);
      if (getLlmUsableTotalGb(bExt) >= totalExtMem) break;
      extRamReq += 16;
    }
  }
  const extSimBudget = getHwBudget({ plat: extPlat, vram: Math.max(8, extVramReq), gpus: 1, ram: extRamReq, ctx: extCtxK * 1024, mode: "balanced" }, locale);
  extNvmeSpill = Math.max(0, totalExtMem - getLlmUsableTotalGb(extSimBudget));
  // Distinguish full-VRAM extreme setups from actual RAM-offload setups
  const extFitsFullVram = extNvmeSpill <= 1e-4 && totalExtMem <= extSimBudget.usableVram + 1e-4;

  let sweetCand =
    allCands.find((c) => c.id === "nvfp4" || c.id === "mxfp4" || c.id === "int4" || c.id === "q4") ||
    allCands.find((c) => c.bpw >= 4.0) ||
    extCand;
  const sweetCtxK = Math.min(64, modelMaxK);
  const sweetActGb = calcLlmEvalActGb(inf.active_b);
  const sweetPlat: PlatformId = hw.plat === "cpu" || sweetCand.fmt === "nvfp4_only" ? "blackwell" : hw.plat;
  const isSweetUnified = sweetPlat === "apple" || sweetPlat === "amd_apu" || sweetPlat === "nvidia_uma";
  const rawSweetEngine = pickBestCustomEngineFor(arch, sweetPlat, "sweet", isMoe, tax);
  let sweetOffload: "full" | "hybrid" = "full";
  const estSweetKvGb = isConstState ? 0 : (sweetCtxK * kvBase * 0.55) / 1024;
  if (!isSweetUnified && isMoe && sweetCand.wGb + mm + sweetActGb + estSweetKvGb > 44) {
    sweetOffload = "hybrid";
    const initCompat = getQuantCompatEngines(sweetCand, arch, inf.role).filter(
      (eid) => Boolean(tax.engines[eid]?.platforms.includes(sweetPlat)) && Boolean(tax.engines[eid]?.supportsOffload),
    );
    if (initCompat.length === 0 || sweetCand.fmt === "mxfp4" || sweetCand.fmt === "int4") {
      const q4Alt = allCands.find((c) => c.id === "q4");
      if (q4Alt) sweetCand = q4Alt;
    }
  }
  const sweetCompat = getQuantCompatEngines(sweetCand, arch, inf.role);
  const sweetPlatCompat = sweetCompat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(sweetPlat)));
  const baseSweetPool = sweetPlatCompat.length > 0 ? sweetPlatCompat : sweetCompat;
  let sweetPool = baseSweetPool;
  if (sweetOffload === "hybrid") {
    const offloadPool = baseSweetPool.filter((eid) => Boolean(tax.engines[eid]?.supportsOffload));
    if (offloadPool.length > 0) {
      sweetPool = offloadPool;
    } else {
      sweetOffload = "full";
    }
  }
  const sweetEngine = sweetPool.includes(rawSweetEngine)
    ? rawSweetEngine
    : pickBestEngineForQuant(sweetPool, sweetPlat, sweetOffload === "hybrid", tax);
  const sweetEngKvTypes = tax.engines[sweetEngine]?.kvTypes?.length ? tax.engines[sweetEngine].kvTypes : ["FP16", "Q8_0"];
  const sweetKv = isConstState
    ? "-"
    : sweetEngKvTypes.includes("Q8_0")
      ? "Q8_0"
      : sweetEngKvTypes.includes("INT8")
        ? "INT8"
        : sweetEngKvTypes.includes("FP8")
          ? "FP8"
          : sweetEngKvTypes[0];
  const sweetKvGb = isConstState ? 0 : (sweetCtxK * kvBase * kvMultiplier(sweetKv)) / 1024;
  const sweetSpecDefault = pickSpecWithinHeadroom(arch, sweetEngine, arch?.recommendedSpec, tax);
  const sweetSpecVramGb = tax.specDecoders[sweetSpecDefault]?.vramAddGb || 0;
  // Size practical virtual rig against exact activation + engine KV + active spec VRAM + actual getHwBudget usable capacity and track exact node count/per-node size
  const sweetExactNeed = sweetCand.wGb + mm + sweetActGb + sweetKvGb + sweetSpecVramGb;
  let sweetVramReq: number;
  let sweetRamReq: number;
  let sweetNodes = 1;
  let sweetPerNodeGb = 0;
  if (isSweetUnified) {
    sweetOffload = "full";
    const umaSteps = [16, 24, 32, 48, 64, 96, 128, 192, 256, 512];
    let chosenUma = umaSteps.find(
      (sz) => getHwBudget({ plat: sweetPlat, vram: sz, gpus: 1, ram: sz, ctx: sweetCtxK * 1024, mode: "balanced" }, locale).usableVram >= sweetExactNeed,
    );
    if (chosenUma) {
      sweetNodes = 1;
      sweetPerNodeGb = chosenUma;
    } else {
      let totalUma = Math.max(512, Math.ceil((sweetExactNeed / 0.72) / 64) * 64);
      for (let guard = 0; guard < 24; guard++) {
        const g = Math.max(1, Math.ceil(totalUma / 512));
        const per = Math.ceil(totalUma / g / 16) * 16;
        if (getHwBudget({ plat: sweetPlat, vram: per, gpus: g, ram: per * g, ctx: sweetCtxK * 1024, mode: "balanced" }, locale).usableVram >= sweetExactNeed) {
          sweetNodes = g;
          sweetPerNodeGb = per;
          chosenUma = per * g;
          break;
        }
        totalUma += 64;
      }
      if (!chosenUma) {
        sweetNodes = Math.max(1, Math.ceil(totalUma / 512));
        sweetPerNodeGb = Math.ceil(totalUma / sweetNodes / 16) * 16;
        chosenUma = sweetPerNodeGb * sweetNodes;
      }
    }
    sweetVramReq = chosenUma;
    sweetRamReq = chosenUma;
  } else if (sweetOffload === "hybrid") {
    sweetVramReq = sweetExactNeed > 220 ? 32 : 24;
    sweetNodes = 1;
    sweetPerNodeGb = sweetVramReq;
    let ramTry = Math.max(64, Math.ceil((sweetExactNeed - sweetVramReq * 0.65 + 16) / 32) * 32);
    for (let guard = 0; guard < 32; guard++) {
      const bTry = getHwBudget({ plat: sweetPlat, vram: sweetVramReq, gpus: 1, ram: ramTry, ctx: sweetCtxK * 1024, mode: "balanced" }, locale);
      if (getLlmUsableTotalGb(bTry) >= sweetExactNeed) break;
      ramTry += 32;
    }
    sweetRamReq = ramTry;
  } else {
    let vTry = Math.max(8, Math.ceil((sweetExactNeed / 0.94) / 4) * 4);
    for (let guard = 0; guard < 32; guard++) {
      const g = vTry > 96 ? Math.ceil(vTry / 96) : 1;
      const per = g > 1 ? 96 : vTry;
      const r = Math.max(32, Math.ceil((per * g) / 16) * 16);
      if (getHwBudget({ plat: sweetPlat, vram: per, gpus: g, ram: r, ctx: sweetCtxK * 1024, mode: "balanced" }, locale).usableVram >= sweetExactNeed) {
        sweetNodes = g;
        sweetPerNodeGb = per;
        vTry = per * g;
        break;
      }
      vTry += vTry >= 96 ? 96 : 4;
    }
    if (sweetPerNodeGb === 0) {
      sweetNodes = vTry > 96 ? Math.ceil(vTry / 96) : 1;
      sweetPerNodeGb = sweetNodes > 1 ? 96 : vTry;
    }
    sweetVramReq = sweetPerNodeGb * sweetNodes;
    sweetRamReq = Math.max(32, Math.ceil(sweetVramReq / 16) * 16);
  }

  let rigCand = allCands.find((c) => c.id === evNow.quantId) || sweetCand;
  let rigEngine = evNow.eng.primaryId || pickBestCustomEngineFor(arch, hw.plat, "sweet", isMoe, tax);
  let rigOffload: "full" | "hybrid" | "nvme" = evNow.status === "full" ? "full" : "hybrid";
  let rigNvmeSpill = 0;
  let rigKv = isConstState ? "-" : evNow.kvQuant && evNow.kvQuant !== "-" ? evNow.kvQuant : "Q8_0";
  let rigCtxK = evNow.ctxInfo && evNow.ctxInfo.effCtxK > 0 ? evNow.ctxInfo.effCtxK : Math.min(Math.round(hw.ctx / 1024), modelMaxK);
  let rigWarn = "";
  // Display actual model VRAM/RAM requirement (aligned with evNow & extreme fallback), not total hardware capacity
  let rigVramReq = Number((evNow.vramNeed || 0).toFixed(1));
  let rigRamReq = Number((evNow.ramNeed || 0).toFixed(1));

  if (evNow.status === "over") {
    rigCand = extCand;
    rigEngine = pickBestCustomEngineFor(arch, hw.plat, "extreme", isMoe, tax);
    rigOffload = "hybrid";
    rigCtxK = Math.min(8, modelMaxK);
  }
  const rigCompat = getQuantCompatEngines(rigCand, arch, inf.role);
  const rigPlatCompat = rigCompat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(hw.plat)));
  const rigBlocked = rigPlatCompat.length === 0;
  if (!rigBlocked) {
    if (!rigPlatCompat.includes(rigEngine)) {
      rigEngine = pickBestEngineForQuant(rigPlatCompat, hw.plat, rigOffload !== "full", tax);
    }
  } else {
    // Never populate a foreign-platform engine on a platform-blocked my_rig scenario
    rigEngine = "";
  }

  // Snap rigKv to resolved rigEngine supported kvTypes BEFORE computing memory cost, NVMe spill, and spec headroom
  const rigEngKvTypes = !rigBlocked && tax.engines[rigEngine]?.kvTypes?.length ? tax.engines[rigEngine].kvTypes : ["FP16", "Q8_0"];
  if (rigBlocked || isConstState) {
    rigKv = "-";
  } else if (evNow.status === "over") {
    rigKv = pickLowestSupportedKv(rigEngKvTypes);
  } else if (!rigEngKvTypes.includes(rigKv)) {
    rigKv = rigEngKvTypes.includes("Q8_0")
      ? "Q8_0"
      : rigEngKvTypes.includes("INT8")
        ? "INT8"
        : rigEngKvTypes.includes("FP8")
          ? "FP8"
          : rigEngKvTypes[0];
  }

  const rigActGb = calcLlmEvalActGb(inf.active_b);
  const rigEffUsableRam = getLlmUsableRamGb(budget);
  const rigEffUsableTotal = getLlmUsableTotalGb(budget);
  const archSpecList = arch?.specSupport || ["none"];
  const archNonNoneSpecs = archSpecList.filter((s) => s !== "none");
  const pickScenarioSpec = (engId: string, prefer: string | undefined, maxExtraVramGb?: number): string =>
    pickSpecWithinHeadroom(arch, engId, prefer, tax, maxExtraVramGb);

  let rigKvGb = rigBlocked || isConstState ? 0 : (rigCtxK * kvBase * kvMultiplier(rigKv)) / 1024;
  // guard: If rigEngine KV snapping pushed full-fit above usableVram, clamp rigCtxK to match resolved KV
  if (!rigBlocked && !isConstState && rigOffload === "full" && !budget.isCpuOnly && rigCand.wGb + mm + rigActGb + rigKvGb > budget.usableVram) {
    const availKv = Math.max(0, budget.usableVram - (rigCand.wGb + mm + rigActGb));
    const maxK = kvBase > 0 ? Math.min(modelMaxK, Math.floor((availKv * 1024) / (kvBase * kvMultiplier(rigKv)))) : modelMaxK;
    if (maxK >= 4) {
      rigCtxK = snapCtxK(maxK);
      rigKvGb = (rigCtxK * kvBase * kvMultiplier(rigKv)) / 1024;
      rigVramReq = Number((rigCand.wGb + mm + rigActGb + rigKvGb).toFixed(1));
    }
  }

  const rigMemHeadroom =
    rigOffload === "full" && !budget.isCpuOnly
      ? Math.max(0, budget.usableVram - (rigCand.wGb + mm + rigActGb + rigKvGb))
      : Math.max(0, rigEffUsableTotal - (rigCand.wGb + mm + rigActGb + rigKvGb));
  const rigSpecDefault = rigBlocked
    ? "none"
    : pickScenarioSpec(
        rigEngine,
        rigOffload === "full" ? arch?.recommendedSpec : archSpecList.includes("mtp") ? "mtp" : "none",
        rigMemHeadroom,
      );
  const rigSpecVramGb = rigBlocked || budget.isCpuOnly ? 0 : tax.specDecoders[rigSpecDefault]?.vramAddGb || 0;

  if (rigBlocked) {
    // Zero out virtual memory requirements when my_rig itself is platform-blocked
    rigVramReq = 0;
    rigRamReq = 0;
    rigNvmeSpill = 0;
    rigOffload = "hybrid";
    rigWarn = isEn
      ? `${rigCand.label} has no compatible inference engine on ${tPlatform(hw.plat, "en", true)}. Switch platform or try a virtual scenario.`
      : `현재 플랫폼(${tPlatform(hw.plat, "ko", true)})에서 ${rigCand.label} 포맷을 지원하는 엔진이 없습니다. 호환 장비나 가상 시나리오를 선택하세요.`;
  } else if (evNow.status === "full") {
    rigVramReq = Number((rigCand.wGb + mm + rigActGb + rigKvGb + rigSpecVramGb).toFixed(1));
    rigRamReq = 0;
  } else if (evNow.status === "hybrid") {
    const hybTot = rigCand.wGb + mm + rigActGb + rigKvGb + rigSpecVramGb;
    const hybVram = budget.isCpuOnly
      ? 0
      : Math.min(budget.usableVram, Math.max(2.5, rigKvGb + mm + rigActGb + rigSpecVramGb + (isMoe ? rigCand.wGb * 0.1 : rigCand.wGb * 0.25)));
    rigVramReq = Number(hybVram.toFixed(1));
    rigRamReq = budget.isUnified ? 0 : Number(Math.max(0, hybTot - hybVram).toFixed(1));
  } else if (evNow.status === "over") {
    const needTot = rigCand.wGb + mm + rigActGb + rigKvGb + rigSpecVramGb;
    if (needTot <= rigEffUsableTotal) {
      rigWarn = isEn
        ? `Exceeds standard 4-bit, but runnable on your PC via extreme compression (${rigCand.label}) + ${tax.engines[rigEngine]?.name || rigEngine} offload.`
        : `표준 4-bit는 초과하지만, 극한 압축(${rigCand.label}) + ${tax.engines[rigEngine]?.name || rigEngine} 오프로드로 현재 PC에서 구동 가능합니다!`;
    } else {
      rigNvmeSpill = Math.max(0, needTot - rigEffUsableTotal);
      rigOffload = "nvme";
      const spillLabel = fmtNvmeSpill(rigNvmeSpill);
      rigWarn = isEn
        ? `Exceeds VRAM+RAM (${rigEffUsableTotal.toFixed(0)}G) by ${spillLabel} → ultra-slow NVMe SSD streaming only (Strata/Colibri/mmap).`
        : `VRAM+RAM(${rigEffUsableTotal.toFixed(0)}G)을 ${spillLabel} 초과 → NVMe SSD 스트리밍(Strata/Colibri/mmap) 시 초저속 체험만 가능.`;
    }
    const inMemNeed = Math.max(0, needTot - rigNvmeSpill);
    rigVramReq = budget.isCpuOnly ? 0 : Number(Math.min(budget.usableVram, inMemNeed).toFixed(1));
    rigRamReq = budget.isUnified ? 0 : Number(Math.min(rigEffUsableRam, Math.max(0, inMemNeed - rigVramReq)).toFixed(1));
  }

  const optCand = nonMlxCands[0] || allCands[0];
  const optCtxK = Math.min(128, modelMaxK);
  const optKv = isConstState
    ? "-"
    : optCand.fmt === "fp8" || optCand.fmt === "nvfp4" || optCand.fmt === "mxfp4" || optCand.fmt === "int4"
      ? "FP8"
      : "FP16";
  const optKvGb = (optCtxK * kvBase * kvMultiplier(optKv)) / 1024;
  const rawOptEngine = pickBestCustomEngineFor(arch, "blackwell", "optimal", isMoe, tax);
  const optCompat = getQuantCompatEngines(optCand, arch, inf.role);
  const optPlatCompat = optCompat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes("blackwell")));
  const optPool = optPlatCompat.length > 0 ? optPlatCompat : optCompat;
  const optEngine = optPool.includes(rawOptEngine)
    ? rawOptEngine
    : pickBestEngineForQuant(optPool, "blackwell", false, tax);
  const optSpecDefault = pickScenarioSpec(optEngine, arch?.recommendedSpec);
  const optSpecVramGb = tax.specDecoders[optSpecDefault]?.vramAddGb || 0;
  const optVramReq = Math.max(16, Math.ceil((optCand.wGb + mm + calcLlmEvalActGb(inf.active_b) + optKvGb + optSpecVramGb + 2.0) / 16) * 16);
  const optRamReq = Math.max(64, Math.ceil((optVramReq * 1.2) / 64) * 64);

  // Gate scenario specDefaults & optimal copy strictly on CLI-mapped specs reachable for this row + engine
  const optEngCliSpecs = new Set(getEngineCliSpecMethods(tax.engines[optEngine]));
  const optEngineHasAvailSpec = archNonNoneSpecs.some((s) => optEngCliSpecs.has(s));
  const optEngName = tax.engines[optEngine]?.name || optEngine;
  const optSpecLabel = tax.specDecoders[optSpecDefault]?.short || optSpecDefault;
  const optDescEn =
    optSpecDefault !== "none"
      ? `Top-tier setup running ${optCand.label} fully in VRAM on ${optEngName} with ${fmtCtxK(optCtxK)} context and ${optSpecLabel} speculative decoding.`
      : optEngineHasAvailSpec
        ? `Top-tier setup running ${optCand.label} fully in VRAM on ${optEngName} with ${fmtCtxK(optCtxK)} context (optional speculative decoding available in tab ④).`
        : archNonNoneSpecs.length > 0
          ? `Top-tier setup running ${optCand.label} fully in VRAM on ${optEngName} with ${fmtCtxK(optCtxK)} context (speculative decoding OFF on ${optEngName}; optional on compatible engines).`
          : `Top-tier setup running ${optCand.label} fully in VRAM on ${optEngName} with ${fmtCtxK(optCtxK)} context.`;
  const optDescKo =
    optSpecDefault !== "none"
      ? `${optEngName}에서 ${optCand.label} ${isFp32OnlySource(row) ? "가중치를" : "원본을"} 전량 VRAM 상주 + ${fmtCtxK(optCtxK)} 장문맥 + ${optSpecLabel} 투기적 디코딩으로 최고 처리량을 뽑는 최상위 구성입니다.`
      : optEngineHasAvailSpec
        ? `${optEngName}에서 ${optCand.label} ${isFp32OnlySource(row) ? "가중치를" : "원본을"} 전량 VRAM 상주 + ${fmtCtxK(optCtxK)} 장문맥으로 구동하는 최상위 구성입니다(④ 탭에서 선택적 투기적 디코딩 활성화 가능).`
        : archNonNoneSpecs.length > 0
          ? `${optEngName}에서 ${optCand.label} ${isFp32OnlySource(row) ? "가중치를" : "원본을"} 전량 VRAM 상주 + ${fmtCtxK(optCtxK)} 장문맥으로 구동하는 최상위 구성입니다(${optEngName} 기본 OFF · 호환 엔진에서 선택적 가속 가능).`
          : `${optEngName}에서 ${optCand.label} ${isFp32OnlySource(row) ? "가중치를" : "원본을"} 전량 VRAM 상주 + ${fmtCtxK(optCtxK)} 장문맥으로 구동하는 최상위 구성입니다.`;

  const isFixedQuant = Boolean(inf.fixed_quant);
  const sweetMultiUnverified = sweetNodes > 1 && !engineSupportsDistributedCli(sweetEngine, isSweetUnified);
  const sweetEngName = tax.engines[sweetEngine]?.name || sweetEngine;
  return [
    {
      id: "extreme", css: "sc-extreme", icon: "🔥",
      title: isEn ? "Extreme Survival Cut" : "똥꼬쇼 최저 구동 컷",
      tag: extNvmeSpill > 0
        ? isEn ? "Extreme Quant + NVMe Streaming" : "극한 압축 + NVMe 스트리밍"
        : extFitsFullVram
          ? isFixedQuant
            ? isEn ? "Fixed Checkpoint + Min VRAM Full" : "고정 포맷 + 최소 VRAM 풀상주"
            : isEn ? "Extreme Quant + Min VRAM Full" : "극한 압축 + 최소 VRAM 풀상주"
          : isFixedQuant
            ? isEn ? "Fixed Checkpoint + RAM Offload" : "고정 포맷 + RAM 오프로드"
            : isEn ? "Extreme Quant + RAM Offload" : "극한 압축 + RAM 오프로드",
      tagCls: extFitsFullVram ? "b-ok" : "b-warn",
      engineId: extEngine, quantId: extCand.id, quantLabel: extCand.label, bpw: extCand.bpw, wGb: extCand.wGb,
      kv: extKv, ctx: extCtxK * 1024, vramReq: extVramReq, ramReq: extRamReq, nvmeSpillGb: extNvmeSpill,
      offloadMode: extNvmeSpill > 0 ? "nvme" : extFitsFullVram ? "full" : "hybrid", specDefault: "none", attnDefault: "auto",
      desc: isEn
        ? isFixedQuant
          ? `Survival setup running fixed ${extCand.label} (${extCand.bpw}bpw storage-eq) on ${tax.engines[extEngine]?.name || extEngine} + ${extNvmeSpill > 0 ? "direct NVMe streaming" : extFitsFullVram ? "minimum VRAM full residency" : "minimum VRAM/RAM offload"} + ${fmtCtxK(extCtxK)} context.`
          : `Survival setup using ${tax.engines[extEngine]?.name || extEngine} ultra-compression (${extCand.bpw}bpw) + ${extNvmeSpill > 0 ? "direct NVMe streaming" : extFitsFullVram ? "minimum VRAM full residency" : "minimum VRAM/RAM offload"} + ${fmtCtxK(extCtxK)} context.`
        : isFixedQuant
          ? `${tax.engines[extEngine]?.name || extEngine}에서 고정 배포 포맷 ${extCand.label}(저장환산 ${extCand.bpw}bpw) + ${extNvmeSpill > 0 ? "NVMe 직접 스트리밍" : extFitsFullVram ? "최소 VRAM 풀상주" : "최소 VRAM/RAM 오프로드"} + ${fmtCtxK(extCtxK)} 문맥으로 최저 하드웨어에서 돌려보는 생존 컷입니다.`
          : `${tax.engines[extEngine]?.name || extEngine} 기반 초압축(${extCand.bpw}bpw) + ${extNvmeSpill > 0 ? "NVMe 직접 스트리밍" : extFitsFullVram ? "최소 VRAM 풀상주" : "최소 VRAM/RAM 오프로드"} + ${fmtCtxK(extCtxK)} 문맥으로 최저 하드웨어에서 돌려보는 생존 컷입니다.`,
      warn:
        extCand.bpw < 3.0
          ? isEn
            ? "⚠️ Sub-3-bit extreme quant: expect degraded coding/reasoning accuracy and higher hallucinations (exploration only)."
            : "⚠️ 3-bit 미만 극한 양자화: 코딩/정밀 추론 정확도 저하 및 환각 증가 주의(체험·탐색 목적 권장)."
          : isConstState
            ? isEn
              ? `⚠️ Minimum-context (${fmtCtxK(extCtxK)}) · Fixed O(1) State survival baseline.`
              : `⚠️ 최소 문맥(${fmtCtxK(extCtxK)})·고정 O(1) 상태 기준 생존 컷입니다.`
            : isEn
              ? `⚠️ Minimum-context (${fmtCtxK(extCtxK)}) · ${extKv} KV survival baseline.`
              : `⚠️ 최소 문맥(${fmtCtxK(extCtxK)})·${extKv} KV 기준 생존 컷입니다.`,
    },
    {
      id: "sweet", css: "sc-sweet", icon: "⚖️",
      title: isFixedQuant
        ? isEn ? "Practical Setup (Fixed Quant)" : "실용 주력 컷 (고정 포맷)"
        : isEn ? "Practical Hybrid · 4-bit Floor" : "실용 하이브리드 · 4비트 하한 컷",
      tag: sweetOffload === "hybrid"
        ? isMoe
          ? isEn ? "Quality-Preserving MoE Offload" : "품질 보존 MoE 오프로드"
          : isEn ? "Quality-Preserving RAM Offload" : "품질 보존 RAM 오프로드"
        : isSweetUnified
          ? sweetNodes > 1
            ? isEn
              ? `${sweetNodes}-Node Unified Full (${sweetNodes}×${sweetPerNodeGb}G)`
              : `${sweetNodes}노드 통합 풀상주 (${sweetNodes}×${sweetPerNodeGb}G)`
            : isFixedQuant
              ? isEn ? "Unified Fixed Full Resident" : "통합 메모리 고정 포맷 풀상주"
              : isEn ? "Unified 4-bit Full Resident" : "통합 메모리 4-bit 풀상주"
          : sweetNodes > 1
            ? isFixedQuant
              ? isEn ? `${sweetNodes}× GPU Fixed Full Resident` : `${sweetNodes}× GPU 고정 포맷 풀상주`
              : isEn ? `${sweetNodes}× GPU 4-bit Full Resident` : `${sweetNodes}× GPU 4-bit 풀상주`
            : isFixedQuant
              ? isEn ? "Single-GPU Fixed Full Resident" : "단일 GPU 고정 포맷 풀상주"
              : isEn ? "Single-GPU 4-bit Full Resident" : "단일 GPU 4-bit 풀상주",
      tagCls: "b-nat",
      engineId: sweetEngine, quantId: sweetCand.id, quantLabel: sweetCand.label, bpw: sweetCand.bpw, wGb: sweetCand.wGb,
      kv: sweetKv, ctx: sweetCtxK * 1024, vramReq: sweetVramReq, ramReq: sweetRamReq, nvmeSpillGb: 0,
      offloadMode: sweetOffload, specDefault: sweetSpecDefault, attnDefault: arch?.recommendedAttn || "auto",
      virtualNodes: sweetNodes,
      virtualPerNodeGb: sweetPerNodeGb,
      virtualUnified: isSweetUnified,
      desc: isFixedQuant
        ? isEn
          ? `Recommended practical setup running the single distributed ${sweetCand.label} checkpoint with ${sweetEngName} (fixed format; no separate 4-bit conversion).`
          : `단일 고정 배포 포맷(${sweetCand.label})을 ${sweetEngName}로 구동하는 실전 주력 컷입니다(별도 4-bit 변환 없음).`
        : isEn
          ? `Recommended sweet-spot keeping ≥4-bit floor quality with ${sweetEngName} for best cost-efficiency.`
          : isMoe
            ? `실전 품질 하한(≥4-bit + 밀집 트렁크 고정밀 상주)을 지키면서 ${sweetEngName}로 가격대비 최고 효율을 뽑는 권장 컷입니다.`
            : `실전 품질 하한(≥4-bit)을 지키면서 ${sweetEngName}로 가격대비 최고 효율을 뽑는 권장 컷입니다.`,
      warn: sweetMultiUnverified
        ? isSweetUnified
          ? isEn
            ? `ℹ️ Virtual pooled multi-node estimate (${sweetNodes}×${sweetPerNodeGb}G): ${sweetEngName} has no verified multi-node CLI here; switch to a distributed engine (vLLM Ray/NCCL, llama.cpp --rpc, or MLX) in tab ④ for real cluster execution.`
            : `ℹ️ 다중 노드 가상 합산 추정치(${sweetNodes}×${sweetPerNodeGb}G): ${sweetEngName}은 검증된 다중 노드 분산 CLI가 없으므로 실제 클러스터 실행은 ④ 탭에서 분산 지원 엔진(vLLM·llama.cpp --rpc·MLX)으로 전환하세요.`
          : isEn
            ? `ℹ️ Virtual pooled multi-GPU estimate (${sweetNodes}×${sweetPerNodeGb}G): ${sweetEngName} has no verified multi-GPU split CLI here; switch to a multi-GPU engine (vLLM TP, llama.cpp, or ExLlamaV3) in tab ④ for real multi-GPU execution.`
            : `ℹ️ 다중 GPU 가상 합산 추정치(${sweetNodes}×${sweetPerNodeGb}G): ${sweetEngName}은 검증된 다중 GPU 분할 CLI가 없으므로 실제 다중 GPU 실행은 ④ 탭에서 다중 GPU 지원 엔진(vLLM TP·llama.cpp·ExLlamaV3)으로 전환하세요.`
        : "",
    },
    {
      id: "my_rig", css: "sc-rig", icon: "🖥️",
      title: isEn ? "My Current PC Spec" : "내 현재 PC 스펙 맞춤",
      tag: rigBlocked
        ? isEn ? "⛔ Platform Unsupported" : "⛔ 플랫폼 미지원"
        : evNow.status === "over"
          ? rigNvmeSpill > 0
            ? isEn ? "🟡 Extreme NVMe Preview" : "🟡 극한 NVMe 체험"
            : isEn ? "🟡 Extreme Quant Possible" : "🟡 극한 압축 가능"
          : evNow.badge,
      tagCls: rigBlocked ? "b-err" : evNow.status === "full" ? "b-ok" : "b-warn",
      engineId: rigEngine, quantId: rigCand.id, quantLabel: rigCand.label, bpw: rigCand.bpw, wGb: rigCand.wGb,
      kv: rigKv, ctx: rigCtxK * 1024, vramReq: rigVramReq, ramReq: rigRamReq, nvmeSpillGb: rigNvmeSpill,
      offloadMode: rigNvmeSpill > 0 ? "nvme" : rigOffload,
      specDefault: rigSpecDefault,
      attnDefault: arch?.recommendedAttn || "auto",
      platformBlocked: rigBlocked || undefined,
      desc: isEn
        ? `Computes quantization, offload, and Roofline estimates live for your selected PC (${budget.effectiveGpuLabel}).`
        : `현재 선택한 PC(${budget.effectiveGpuLabel})에 맞춰 실시간으로 양자화·오프로드·성능을 계산합니다.`,
      warn: rigWarn,
    },
    {
      id: "optimal", css: "sc-optimal", icon: "👑",
      title: isFixedQuant
        ? isEn ? "Optimal (Fixed Full VRAM)" : "최상 컨디션 (고정 포맷 풀 VRAM)"
        : isFp32OnlySource(row)
          ? isEn ? "Optimal (FP32→BF16 Full VRAM)" : "최상 컨디션 (FP32→BF16 풀 VRAM)"
          : isEn ? "Optimal (Lossless Full VRAM)" : "최상 컨디션 (원본 풀 VRAM)",
      tag: isFixedQuant
        ? isEn ? "Fixed Checkpoint · Zero Offload" : "고정 포맷 · 오프로드 0"
        : isFp32OnlySource(row)
          ? isEn ? "FP32→16-bit · Zero Offload" : "FP32→16bit 변환 · 오프로드 0"
          : isEn ? "Lossless/Native · Zero Offload" : "무손실/네이티브 · 오프로드 0",
      tagCls: "b-ok",
      engineId: optEngine, quantId: optCand.id, quantLabel: optCand.label, bpw: optCand.bpw, wGb: optCand.wGb,
      kv: optKv, ctx: optCtxK * 1024, vramReq: optVramReq, ramReq: optRamReq, nvmeSpillGb: 0,
      offloadMode: "full", specDefault: optSpecDefault, attnDefault: arch?.recommendedAttn || "fa4",
      desc: isEn ? optDescEn : optDescKo,
      warn: "",
    },
  ];
}

export function getQuantQualityInfo(
  bpw: number,
  fmt: string,
  isMoe: boolean | undefined,
  locale: Locale = "ko",
  isFp32Only = false,
  maxNative?: string,
): QuantQualityInfo {
  const isEn = locale === "en";
  const isFixedFmt = fmt === "gguf_fixed" || fmt === "safetensors_fixed" || fmt === "nvfp4_only";
  if (isFixedFmt && maxNative === "ternary") {
    return isEn
      ? {
          badge: "🟣 Fixed Ternary (1.58-bit/Q2)",
          cls: "b-nat",
          short: "Ternary Fixed",
          note: "Official fixed ternary checkpoint (nominal 1.58-bit/ternary weights; displayed bpw reflects total storage size)",
        }
      : {
          badge: "🟣 고정 삼진 (1.58-bit/Q2)",
          cls: "b-nat",
          short: "삼진 고정",
          note: "공식 고정 삼진 배포 포맷(명목 1.58-bit/삼진 가중치 · 표시 bpw는 물리 저장 크기 환산치)",
        };
  }
  if (fmt === "nvfp4_only") {
    return isEn
      ? {
          badge: "🔵 Fixed NVFP4 (Blackwell)",
          cls: "b-nat",
          short: "NVFP4 Fixed",
          note: "Blackwell-only fixed NVFP4 checkpoint distributed without BF16 source (displayed bpw is storage-equivalent)",
        }
      : {
          badge: "🔵 고정 NVFP4 (Blackwell)",
          cls: "b-nat",
          short: "NVFP4 고정",
          note: "BF16 원본 없이 NVFP4로만 배포되는 고정 포맷(표시 bpw는 물리 저장 크기 환산치)",
        };
  }
  if (fmt === "safetensors" || bpw >= 15) {
    if (isFp32Only) {
      return isEn
        ? { badge: "🟢 16-bit Converted", cls: "b-bf16", short: "FP32→16b", note: "FP32 source weights downcast to BF16/FP16 on GPU" }
        : { badge: "🟢 FP32→16bit 변환", cls: "b-bf16", short: "FP32변환", note: "FP32 원본 가중치를 GPU에서 BF16/FP16으로 반정밀도 변환 구동" };
    }
    return isEn
      ? { badge: "🟢 Lossless Native", cls: "b-bf16", short: "Lossless", note: "Zero quantization loss · reference baseline precision" }
      : { badge: "🟢 무손실 원본", cls: "b-bf16", short: "무손실", note: "양자화 손실 0 · 기준선 정밀도" };
  }
  if (bpw >= 8.0) {
    return isEn
      ? { badge: "🟢 Near-Lossless", cls: "b-bf16", short: "Near-Lossless", note: "Virtually lossless vs original · top coding/reasoning quality" }
      : { badge: "🟢 준무손실", cls: "b-bf16", short: "준무손실", note: "원본 대비 사실상 무손실 · 코딩/추론 최상" };
  }
  if (bpw >= 5.5) {
    return isEn
      ? { badge: "🟢 High Precision", cls: "b-ok", short: "High-Prec", note: "Very stable for long-context, coding, and agent tool calls" }
      : { badge: "🟢 고정밀", cls: "b-ok", short: "고정밀", note: "장문·코딩·에이전트 도구 호출 매우 안정적" };
  }
  if (bpw >= 4.0) {
    return isEn
      ? {
          badge: "🔵 4-bit Practical Floor",
          cls: "b-nat",
          short: "4-bit Floor",
          note: isMoe
            ? "Practical quality/memory sweet spot (keep dense trunk at 8-bit/BF16 for large MoEs)"
            : "Best quality-per-VRAM sweet spot (recommended daily driver)",
        }
      : {
          badge: "🔵 4-bit 실전 하한",
          cls: "b-nat",
          short: "4-bit 실전",
          note: isMoe ? "실전 품질/메모리 최적점 (대형 MoE는 밀집 트렁크 8-bit/BF16 유지 권장)" : "품질 대비 VRAM 효율 최적점 (실전 주력 권장)",
        };
  }
  if (bpw >= 3.0) {
    return isEn
      ? { badge: "🟡 3-bit Borderline", cls: "b-warn", short: "3-bit Edge", note: "Usable for chat/summaries, with noticeable drop in strict coding/math" }
      : { badge: "🟡 3-bit 경계", cls: "b-warn", short: "3-bit 경계", note: "일반 대화·요약은 실용적이나 정밀 코딩·수학 정확도 일부 저하" };
  }
  return isEn
    ? { badge: "🟠 <3-bit Extreme", cls: "b-err", short: "Extreme", note: "Extreme survival cut — imatrix required; higher hallucination risk in coding/agents" }
    : { badge: "🟠 <3-bit 똥꼬쇼", cls: "b-err", short: "극한 압축", note: "극한 압축 체험 컷 — imatrix 필수 · 정밀 코딩/에이전트 환각 증가 주의" };
}

export function getQuantCompatEngines(cand: QuantCandidate, arch: ArchFamily | null, role?: string): string[] {
  if (role && (isMediaRole(role) || role === "gen_3d")) return ["comfyui"];
  if (role === "rag_embed" || role === "rag_rerank" || role === "bio_science") {
    return cand.fmt === "gguf" ? ["llamacpp"] : ["vllm", "llamacpp"];
  }
  if (role && ((role.startsWith("audio_") && role !== "audio_omni") || role === "vision_geo")) {
    return ["llamacpp"];
  }
  const fmt = cand.fmt || "gguf";
  const id = cand.id || "";
  let byFmt: string[];
  if (fmt === "safetensors" || fmt === "bf16") byFmt = ["vllm", "sglang", "tensorfold", "llamacpp", "mlx", "hipengine", "hipfire", "radiance"];
  else if (fmt === "fp8") byFmt = ["vllm", "sglang", "basalt", "infernix", "tensorfold", "strata", "ktransformers", "crucible", "caldera", "hipfire", "hipengine", "radiance"];
  else if (fmt === "mxfp4" || fmt === "int4") byFmt = ["vllm", "sglang", "mlx", "hipengine", "hipfire"];
  else if (fmt === "nvfp4" || fmt === "nvfp4_only") byFmt = ["basalt", "infernix", "vllm", "sglang", "tensorfold", "strata", "maya", "caldera", "hipfire"];
  else if (fmt === "exl") byFmt = ["exl3", "maya", "tensorfold", "crucible"];
  else if (fmt === "awq") byFmt = ["vllm", "sglang"];
  else if (fmt === "mlx") byFmt = ["mlx"];
  else if (id === "iq1_s") byFmt = ["ik_llama", "strata", "colibri", "crucible"];
  else if (id === "iq2_xxs" || id === "q2") byFmt = ["strata", "ik_llama", "ktransformers", "llamacpp", "koboldcpp", "maya", "colibri", "crucible", "hipengine"];
  else if (fmt === "gguf" || fmt === "gguf_fixed") byFmt = ["llamacpp", "ik_llama", "koboldcpp", "strata", "ktransformers", "maya", "colibri", "gufo", "halogen", "hipfire", "caldera", "hipengine"];
  else if (fmt === "safetensors_fixed") byFmt = ["vllm", "sglang", "ik_llama", "llamacpp", "hipengine", "hipfire"];
  else byFmt = ["llamacpp", "ik_llama", "koboldcpp", "vllm", "gufo", "hipfire", "caldera"];

  const archEngs = arch?.customEngines?.length ? arch.customEngines : null;
  if (!archEngs) return byFmt;
  const inter = byFmt.filter((e) => archEngs.includes(e));
  if (fmt === "exl" && !inter.includes("exl3")) inter.unshift("exl3");
  if (fmt === "mlx" && !inter.includes("mlx")) inter.unshift("mlx");
  if ((fmt === "mxfp4" || fmt === "int4") && !inter.includes("mlx")) inter.push("mlx");
  if (id === "iq1_s" && !inter.includes("ik_llama")) inter.unshift("ik_llama");
  if ((fmt === "gguf" || fmt === "gguf_fixed") && inter.includes("llamacpp") && !inter.includes("koboldcpp")) {
    inter.push("koboldcpp");
  }
  return inter.length ? inter : byFmt;
}

const ALL_REACH_PLATFORMS: HwSpec["plat"][] = [
  "blackwell",
  "nvidia_uma",
  "ada",
  "ampere",
  "amd_gpu",
  "amd_apu",
  "apple",
  "cpu",
];

/** Filter arch.specSupport & head/module labels to ONLY CLI-mapped speculative methods and engines reachable for this row */
export function filterArchSpecsByReachability(
  row: CatalogRow,
  arch: ArchFamily | null,
  tax: TaxonomyV3,
): ArchFamily | null {
  if (!arch) return arch;

  const reachable = new Set<string>(["none"]);
  const reachableEngines = new Set<string>();
  const reachableSpecEngines = new Map<string, Set<string>>();
  const role = row.inf?.role;
  for (const plat of ALL_REACH_PLATFORMS) {
    for (const gpus of [1, 2]) {
      const sampleHw: HwSpec = {
        plat,
        vram: plat === "cpu" ? 0 : 128,
        gpus,
        ram: 256,
        ctx: 32768,
        mode: "balanced",
      };
      const cands = buildAllModelQuants(row, sampleHw, "en");
      for (const cand of cands) {
        const compatEngIds = getQuantCompatEngines(cand, arch, role);
        for (const eid of compatEngIds) {
          const eng = tax.engines[eid];
          if (!eng || !eng.platforms.includes(plat)) continue;
          reachableEngines.add(eid);
          for (const sp of getEngineCliSpecMethods(eng)) {
            reachable.add(sp);
            let set = reachableSpecEngines.get(sp);
            if (!set) {
              set = new Set<string>();
              reachableSpecEngines.set(sp, set);
            }
            set.add(eid);
          }
        }
      }
    }
  }

  const nonTrivial = (arch.specSupport || []).filter((s) => s !== "none" && s !== "ngram");
  const removed = nonTrivial.filter((s) => !reachable.has(s));

  const nextSupport = (arch.specSupport || ["none"]).filter((s) => s === "none" || reachable.has(s));
  const finalSupport = nextSupport.length ? nextSupport : ["none"];
  const nextRecommended =
    arch.recommendedSpec && !finalSupport.includes(arch.recommendedSpec) ? "none" : arch.recommendedSpec;

  const cleanSeparators = (s: string): string =>
    s
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.)·])/g, "$1")
      .replace(/([+/·])\s*([+/·])/g, "$1")
      .replace(/\(\s*\)/g, "")
      .replace(/^[+/·\s]+|[+/·\s]+$/g, "")
      .trim();

  const stripToken = (text: string, tokenReSource: string): string => {
    // 2-pass removal so tight slash/dot suffix (e.g. "LiLiCorr/" in "LM Head + LiLiCorr/MTP", "Basalt/" in "Basalt/Maya")
    // is stripped BEFORE loose leading separators ("+ LiLiCorr"), avoiding regex leftmost-match corruption!
    const tightTrail = new RegExp(`\\b(?:${tokenReSource})\\s*[/·]\\s*`, "gi");
    const loose = new RegExp(`\\s*[+/·]\\s*(?:${tokenReSource})\\b|\\b(?:${tokenReSource})\\s*[+/·]\\s*|\\b(?:${tokenReSource})\\b`, "gi");
    return cleanSeparators(text.replace(tightTrail, "").replace(loose, " "));
  };

  const stripRemovedSpecs = (text: string): string => {
    let out = text;
    for (const sid of removed) {
      const src =
        sid === "dmtp"
          ? "DMTP"
          : sid === "lilicorr"
            ? "LiLiCorr"
            : sid === "dflash2"
              ? "DFlash-?2?"
              : sid === "dspine"
                ? "DSpine"
                : sid === "dspark"
                  ? "DSpark"
                  : sid === "eagle3"
                    ? "EAGLE-?3"
                    : null;
      if (src) out = stripToken(out, src);
    }
    return out;
  };

  const ENGINE_LABEL_SOURCES: ReadonlyArray<[string, string]> = [
    ["ik_llama", "ik_llama(?:\\.cpp)?"],
    ["llamacpp", "llama\\.cpp"],
    ["basalt", "Basalt"],
    ["maya", "Project\\s+Maya|Maya"],
    ["vllm", "vLLM"],
    ["sglang", "SGLang"],
    ["strata", "Strata"],
    ["infernix", "Infernix"],
    ["tensorfold", "TensorFold"],
  ];

  const stripUnreachableEngines = (text: string): string => {
    let out = text;
    for (const [eid, src] of ENGINE_LABEL_SOURCES) {
      if (reachableEngines.has(eid)) continue;
      if (new RegExp(`\\b(?:${src})\\b`, "i").test(out)) {
        out = stripToken(out, src);
      }
    }
    return out;
  };

  const isLoopedInklingMini =
    arch.id === "inkling2_looped_moe" && arch.stages.some((st) => st.kind === "loop");
  const dflash2EngSet = reachableSpecEngines.get("dflash2") || new Set<string>();
  const dsparkEngSet = reachableSpecEngines.get("dspark") || new Set<string>();
  const inklingDflash2Labels = (
    [
      ["strata", "Strata"],
      ["basalt", "Basalt"],
      ["llamacpp", "llama.cpp"],
      ["vllm", "vLLM"],
    ] as const
  )
    .filter(([eid]) => dflash2EngSet.has(eid))
    .map(([, lbl]) => lbl);
  const inklingMayaHasDspark = dsparkEngSet.has("maya");

  const nextStages = arch.stages.map((st) => {
    if (st.kind !== "head") return st;
    if (isLoopedInklingMini && /dflash/i.test(st.title)) {
      const nextSub =
        inklingDflash2Labels.length > 0
          ? `Strata SQ-10/15/20 · DFlash2(${inklingDflash2Labels.join("/")})${inklingMayaHasDspark ? " · Maya(DSpark)" : ""}`
          : stripUnreachableEngines(stripRemovedSpecs(st.sub || ""));
      if (nextSub === st.sub) return st;
      return { ...st, sub: nextSub };
    }
    const nextTitle = stripUnreachableEngines(stripRemovedSpecs(st.title)) || st.title;
    const nextSub = st.sub ? stripUnreachableEngines(stripRemovedSpecs(st.sub)) : st.sub;
    if (nextTitle === st.title && nextSub === st.sub) return st;
    return { ...st, title: nextTitle, sub: nextSub };
  });

  const origModules = arch.specialModules || [];
  const nextModules = origModules
    .map((m) => stripUnreachableEngines(stripRemovedSpecs(m)))
    .filter(Boolean);
  const modulesChanged =
    nextModules.length !== origModules.length || nextModules.some((m, i) => m !== origModules[i]);

  let nextPerfNote = arch.perfNote || "";
  if (isLoopedInklingMini && /dflash2/i.test(nextPerfNote)) {
    const dfPart =
      inklingDflash2Labels.length > 0 ? `${inklingDflash2Labels.join("/")}에서 DFlash2` : "";
    const dsPart = inklingMayaHasDspark ? "Maya에서 DSpark" : "";
    const combined = [dfPart, dsPart].filter(Boolean).join(", ");
    nextPerfNote = combined
      ? `3× 루프 코어를 VRAM에 최우선 고정하는 것이 핵심이며, 이 판본은 ${combined} 가속을 지원합니다.`
      : stripUnreachableEngines(stripRemovedSpecs(nextPerfNote));
  } else if (nextPerfNote) {
    nextPerfNote = stripUnreachableEngines(stripRemovedSpecs(nextPerfNote));
  }
  const perfNoteChanged = nextPerfNote !== (arch.perfNote || "");

  const origCustomEngines = arch.customEngines || [];
  const nextCustomEngines = origCustomEngines.filter((eid) => reachableEngines.has(eid));
  const customEnginesChanged = nextCustomEngines.length !== origCustomEngines.length;

  const stagesChanged = nextStages.some((st, i) => st !== arch.stages[i]);
  const supportChanged =
    removed.length > 0 ||
    finalSupport.length !== (arch.specSupport || []).length ||
    nextRecommended !== arch.recommendedSpec;

  if (!supportChanged && !stagesChanged && !modulesChanged && !perfNoteChanged && !customEnginesChanged) return arch;

  return {
    ...arch,
    reachableCustomEngines: nextCustomEngines,
    specSupport: finalSupport,
    recommendedSpec: nextRecommended,
    specialModules: nextModules,
    perfNote: nextPerfNote,
    stages: nextStages,
  };
}

export function resolveEffectiveRowArch(row: CatalogRow, tax: TaxonomyV3): ArchFamily | null {
  return filterArchSpecsByReachability(row, resolveRowBlueprintArch(row, getArchFamily(row, tax)), tax);
}

export function getQuantHfSearchInfo(row: CatalogRow, cand: QuantCandidate, locale: Locale = "ko"): QuantHfInfo {
  const isEn = locale === "en";
  const inf = row.inf;
  const maxN = inf.max_native || "bf16";
  const linkIsSearch = isHfSearchUrl(row.link_url);
  const isDirect =
    !linkIsSearch &&
    (Boolean(inf.fixed_quant) ||
      (cand.id === "bf16" && (maxN === "bf16" || maxN === "fp32")) ||
      ((cand.id === "fp8_nat" || cand.id === "fp8") && maxN === "fp8") ||
      (cand.id === "mxfp4" && maxN === "mxfp4") ||
      (cand.id === "int4" && maxN === "int4") ||
      (cand.id === "nvfp4" && maxN === "nvfp4"));
  if (isDirect && row.link_url) {
    return {
      url: row.link_url,
      label: isEn ? "Official Repo ↗" : "공식 원본 레포 ↗",
      isDirect: true,
      directRepoUrl: row.link_url,
    };
  }
  const hasVariantTag = /Uncensored|Abliterated|Obliterated|Heretic/i.test(String(row.model || ""));
  const cleanName = String(row.model || "")
    .replace(/\([^)]*\)/g, "")
    .replace(/Instruct|Preview|Uncensored|Abliterated|Obliterated|Heretic/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const fmtKw =
    cand.fmt === "exl"
      ? "EXL3"
      : cand.fmt === "mlx"
        ? "MLX"
        : cand.fmt === "mxfp4"
          ? "MXFP4"
          : cand.fmt === "int4"
            ? "INT4"
            : cand.fmt === "nvfp4" || cand.fmt === "nvfp4_only"
            ? "NVFP4"
            : cand.fmt === "fp8"
              ? "FP8"
              : cand.fmt === "awq"
                ? "AWQ"
                : cand.id === "iq1_s"
                  ? "GGUF IQ1_S"
                  : cand.id === "iq2_xxs"
                    ? "GGUF IQ2"
                    : "GGUF";
  const q = encodeURIComponent(`${cleanName} ${fmtKw}`);
  return {
    url: `https://huggingface.co/models?search=${q}`,
    label: hasVariantTag
      ? isEn ? `Family ${fmtKw} Search ↗` : `계열 ${fmtKw} 검색 ↗`
      : isEn ? `Find ${fmtKw} on HF ↗` : `HF ${fmtKw} 찾기 ↗`,
    isDirect: false,
    fmtKw,
    isVariantFallback: hasVariantTag,
    directRepoUrl: !linkIsSearch && row.link_url ? row.link_url : undefined,
  };
}

export function getQuantHwWarning(cand: QuantCandidate, hw: HwSpec, locale: Locale = "ko"): string {
  const isEn = locale === "en";
  const plat = hw.plat;
  const fmt = cand.fmt;
  if ((fmt === "nvfp4" || fmt === "nvfp4_only") && !isBlackwellClass(plat)) {
    return isEn
      ? "Non-Blackwell GPUs lack native FP4 Tensor Cores (emulation or GGUF Q4/FP8 recommended)."
      : "Blackwell(RTX 50xx/PRO 6000/B200/DGX·RTX Spark) 외 GPU에서는 네이티브 FP4 Tensor Core 미지원(에뮬레이션 또는 GGUF Q4/FP8 권장).";
  }
  if (fmt === "mxfp4" && (plat === "cpu" || plat === "amd_apu")) {
    return isEn
      ? "Native MXFP4 checkpoints require vLLM/SGLang (CUDA/ROCm) or MLX (Apple Silicon); use GGUF Q4 derivatives on CPU/AMD APU."
      : "네이티브 MXFP4는 vLLM/SGLang(CUDA·ROCm) 또는 MLX(Apple Silicon)용입니다. CPU/AMD APU에서는 GGUF Q4 파생본을 권장합니다.";
  }
  if (fmt === "int4" && (plat === "cpu" || plat === "amd_apu")) {
    return isEn
      ? "Native INT4 QAT checkpoints require vLLM/SGLang (CUDA/ROCm) or MLX (Apple Silicon); use GGUF Q4 derivatives on CPU/AMD APU."
      : "네이티브 INT4 QAT는 vLLM/SGLang(CUDA·ROCm) 또는 MLX(Apple Silicon)용입니다. CPU/AMD APU에서는 GGUF Q4 파생본을 권장합니다.";
  }
  if (fmt === "fp8" && (plat === "ampere" || plat === "apple" || plat === "amd_apu" || plat === "cpu")) {
    return isEn
      ? "Selected platform lacks native FP8 hardware acceleration; GGUF Q8_0 / MLX 8-bit / Q4 is recommended."
      : "선택한 플랫폼은 하드웨어 네이티브 FP8 가속이 없으므로 GGUF Q8_0 / MLX 8-bit / Q4 계열을 권장합니다.";
  }
  if (fmt === "exl" && !isCudaPlat(plat)) {
    return isEn
      ? "EXL3 is NVIDIA CUDA-only (use MLX on Apple Silicon, GGUF/Strata on AMD/CPU)."
      : "EXL3는 NVIDIA CUDA 전용 포맷입니다(Apple은 MLX, AMD/CPU는 GGUF·Strata 권장).";
  }
  if (fmt === "mlx" && plat !== "apple") {
    return isEn ? "MLX format is exclusive to Apple Silicon unified memory." : "MLX 포맷은 Apple Silicon 통합메모리 전용입니다.";
  }
  if (cand.bpw < 3.0) {
    return isEn
      ? "Sub-3-bit extreme quant: expect degraded coding/agent tool-calling accuracy (imatrix required)."
      : "3-bit 미만 초압축: 정밀 코딩·에이전트 도구 호출 정확도 저하 주의(imatrix 필수).";
  }
  return "";
}

export function buildAllModelQuants(row: CatalogRow, hw: HwSpec, locale: Locale = "ko"): QuantCandidate[] {
  const isEn = locale === "en";
  const inf = row.inf;
  const bf16 = inf.bf16_eq_gb || 16;
  if (isLlmRole(inf.role)) {
    const cands = buildLlmCandidates(inf, hw, true, locale, isFp32OnlySource(row));
    const ids = new Set(cands.map((c) => c.id));
    const maxN = inf.max_native || "bf16";
    const natGb = inf.native_gb ?? null;
    if (!inf.fixed_quant) {
      if (!ids.has("fp8") && !ids.has("fp8_nat") && (maxN === "bf16" || maxN === "fp8")) {
        cands.push({ id: "fp8", label: "FP8 (E4M3)", wGb: Math.max(0.3, natGb && maxN === "fp8" ? natGb : bf16 * 0.52), fmt: "fp8", bpw: 8.3, qRank: 8.9, extreme: false, archNote: "", archPenalty: false });
        ids.add("fp8");
      }
      if (!ids.has("mxfp4") && maxN === "mxfp4") {
        cands.push({
          id: "mxfp4",
          label: isEn ? "MXFP4 (Official Native)" : "MXFP4 (공식 네이티브)",
          wGb: Math.max(0.3, natGb ?? bf16 * 0.29),
          fmt: "mxfp4",
          bpw: 4.5,
          qRank: 7.7,
          extreme: false,
          archNote: "",
          archPenalty: false,
        });
        ids.add("mxfp4");
      }
      if (!ids.has("int4") && maxN === "int4") {
        cands.push({
          id: "int4",
          label: isEn ? "INT4 QAT (Official Native)" : "INT4 QAT (공식 네이티브)",
          wGb: Math.max(0.3, natGb ?? bf16 * 0.29),
          fmt: "int4",
          bpw: 4.5,
          qRank: 7.7,
          extreme: false,
          archNote: "",
          archPenalty: false,
        });
        ids.add("int4");
      }
      if (!ids.has("nvfp4") && (maxN === "bf16" || maxN === "fp8")) {
        cands.push({ id: "nvfp4", label: "NVFP4 (Blackwell)", wGb: Math.max(0.3, bf16 * 0.29), fmt: "nvfp4", bpw: 4.5, qRank: 7.7, extreme: false, archNote: "", archPenalty: false });
        ids.add("nvfp4");
      }
      if (!ids.has("exl5") && maxN !== "mxfp4" && maxN !== "nvfp4" && maxN !== "int4" && (inf.params_b || 0) >= 9) {
        cands.push({ id: "exl5", label: "EXL3 5.0bpw", wGb: Math.max(0.3, bf16 * 0.34), fmt: "exl", bpw: 5.0, qRank: 7.5, extreme: false, archNote: "", archPenalty: false });
        ids.add("exl5");
      }
    }
    cands.sort((a, b) => b.bpw - a.bpw || b.qRank - a.qRank);
    return cands;
  }
  const fp32Only = isFp32OnlySource(row);
  if (isMediaRole(inf.role)) {
    return [
      { id: "bf16", label: fp32Only ? (isEn ? "BF16 (from FP32)" : "BF16 (FP32 변환)") : (isEn ? "BF16 Native (Lossless)" : "BF16 원본 (무손실)"), wGb: bf16, fmt: "bf16", bpw: 16.0, qRank: 10 },
      { id: "gguf_q8", label: "GGUF Q8_0", wGb: bf16 * 0.54, fmt: "gguf", bpw: 8.5, qRank: 8.4 },
      { id: "fp8", label: "FP8 (E4M3FN)", wGb: bf16 * 0.52, fmt: "fp8", bpw: 8.3, qRank: 8.6 },
      { id: "gguf_q5", label: "GGUF Q5_K_M", wGb: bf16 * 0.37, fmt: "gguf", bpw: 5.7, qRank: 7.0 },
      { id: "nvfp4", label: "NVFP4 (Blackwell)", wGb: bf16 * 0.31, fmt: "nvfp4", bpw: 4.5, qRank: 7.8 },
      { id: "gguf_q4", label: "GGUF Q4_K_M", wGb: bf16 * 0.31, fmt: "gguf", bpw: 4.7, qRank: 6.2 },
    ];
  }
  return [
    { id: "bf16", label: fp32Only ? (isEn ? "BF16 / FP16 (from FP32)" : "BF16 / FP16 (FP32 변환)") : (isEn ? "BF16 / FP16 Native" : "BF16 / FP16 원본"), wGb: bf16, fmt: "safetensors", bpw: 16.0, qRank: 10 },
    { id: "q8", label: "INT8 / GGUF Q8_0", wGb: bf16 * 0.54, fmt: "gguf", bpw: 8.5, qRank: 8.5 },
    { id: "q4", label: "GGUF Q4_K_M", wGb: bf16 * 0.33, fmt: "gguf", bpw: 4.7, qRank: 6.8 },
  ];
}

function pickBestEngineForQuant(compatEngines: string[], plat: PlatformId, isOffload: boolean, tax: TaxonomyV3): string {
  const platEngines = compatEngines.filter((eid) => tax.engines[eid]?.platforms.includes(plat));
  const pool = platEngines.length ? platEngines : compatEngines;
  if (isOffload) {
    const offOk = pool.find((eid) => tax.engines[eid]?.supportsOffload);
    if (offOk) return offOk;
  }
  return pool[0] || "llamacpp";
}

/** Re-export attention kernel SSOT helpers for backwards-compatible engine imports */
export { getCompatAttnKernels, resolveEngineAttn };

/** Resolve auto-selected engine for a quant candidate using real prompt KV + spec VRAM headroom */
function pickAutoEngineForQuant(params: {
  row: CatalogRow;
  cand: QuantCandidate;
  platCompat: string[];
  effEngPlat: PlatformId;
  budget: HwBudget;
  arch: ArchFamily | null;
  preferredEngineId?: string | null;
  requestedKv?: string | null;
  requestedSpec?: string | null;
  promptLen: number;
  tax: TaxonomyV3;
}): string {
  const {
    row,
    cand,
    platCompat,
    effEngPlat,
    budget,
    arch,
    preferredEngineId,
    requestedKv,
    requestedSpec,
    promptLen,
    tax,
  } = params;
  if (platCompat.length === 0) return preferredEngineId || "llamacpp";
  const inf = row.inf;
  const isLlm = isLlmRole(inf.role);
  const nonLlmCpuFallback = !isLlm && !isMediaRole(inf.role) && !canHostNonLlmOnGpu(budget, inf.role);
  const basePref =
    preferredEngineId && platCompat.includes(preferredEngineId)
      ? preferredEngineId
      : pickBestEngineForQuant(platCompat, effEngPlat, false, tax);
  let needsOffload = budget.isCpuOnly || nonLlmCpuFallback;
  if (!needsOffload) {
    if (isLlm) {
      const probeEng = tax.engines[basePref] || tax.engines[platCompat[0]];
      const hasKv = hasDecodeKvCache(row, arch);
      const isConst = isConstantStateRow(row, arch);
      const kvBase = isConst ? 0 : (inf.kv_mb ?? 96) || 96;
      const probeKv = hasKv ? resolveEngineKv(requestedKv, probeEng) : "-";
      const probeKvGb = hasKv && !isConst ? ((promptLen / 1024) * kvBase * kvMultiplier(probeKv)) / 1024 : 0;
      const probeSpec = resolveEngineSpec(requestedSpec, basePref, arch, probeEng);
      const probeSpecGb = tax.specDecoders[probeSpec]?.vramAddGb || 0;
      const probeNeed = cand.wGb + (inf.mmproj_gb || 0) + calcLlmEvalActGb(inf.active_b) + probeKvGb + probeSpecGb;
      needsOffload = probeNeed > budget.usableVram + 1e-4;
    } else if (!isMediaRole(inf.role)) {
      const pNon = calcNonLlmPlacement(cand.wGb, budget, inf.role);
      needsOffload = pNon.ramOffloadGb > 1e-4 || pNon.ssdSpillGb > 1e-4;
    }
  }
  if (!needsOffload) return basePref;
  if (preferredEngineId && platCompat.includes(preferredEngineId) && tax.engines[preferredEngineId]?.supportsOffload) {
    return preferredEngineId;
  }
  return pickBestEngineForQuant(platCompat, effEngPlat, true, tax);
}

export function buildQuantMatrix(
  row: CatalogRow,
  hw: HwSpec,
  wbState: Partial<WorkbenchOverrides>,
  tax: TaxonomyV3,
  opts?: { mode?: "preset" | "current"; currentCfg?: WorkbenchConfig | null; locale?: Locale },
  locale: Locale = "ko",
): QuantMatrixRow[] {
  const effLocale: Locale = opts?.locale ?? locale;
  const isEn = effLocale === "en";
  const inf = row.inf;
  const arch = resolveEffectiveRowArch(row, tax);
  const useCurrent = opts?.mode === "current" && Boolean(opts.currentCfg);
  const evalHw = useCurrent && opts?.currentCfg ? opts.currentCfg.simHw : hw;
  const budget = getHwBudget(evalHw, effLocale);
  const quants = buildAllModelQuants(row, evalHw, effLocale);
  const isLlm = isLlmRole(inf.role);
  const nonLlmCpuFallback = !isLlm && !isMediaRole(inf.role) && !canHostNonLlmOnGpu(budget, inf.role);
  const enginePlat: PlatformId = nonLlmCpuFallback ? "cpu" : evalHw.plat;
  const kvBase = isConstantStateRow(row, arch) ? 0 : (inf.kv_mb ?? 96) || 96;
  const mm = inf.mmproj_gb || 0;
  // Match evaluateLlm/perf.ts activation overhead and discrete RAM reserve
  const act = calcLlmEvalActGb(inf.active_b);
  const effUsableTotal = getLlmUsableTotalGb(budget);
  const modelMaxK = inf.max_ctx_k || 128;

  return quants.map((cand) => {
    const compatEngines = getQuantCompatEngines(cand, arch, inf.role);
    const baseMem = cand.wGb + mm + act;
    const platCompat = compatEngines.filter((eid) => tax.engines[eid]?.platforms.includes(enginePlat));
    const anyPlatEngine = platCompat.length > 0;
    const reqPromptLen = Math.min(wbState.wbPromptLen || opts?.currentCfg?.promptLen || 8192, Math.max(512, modelMaxK * 1024));
    const reqCtx = useCurrent && opts?.currentCfg
      ? Math.min(modelMaxK * 1024, Math.max(opts.currentCfg.ctx, reqPromptLen))
      : Math.min(modelMaxK * 1024, Math.max(evalHw.ctx || 32768, reqPromptLen));
    const isActiveQuantRow = Boolean(useCurrent && opts?.currentCfg && cand.id === opts.currentCfg.quant.id);
    const reqKvInput = useCurrent && opts?.currentCfg
      ? (wbState.wbKv || opts.currentCfg.requestedKv || opts.currentCfg.scenario.kv)
      : wbState.wbKv || null;
    const reqSpecInput = useCurrent && opts?.currentCfg
      ? (wbState.wbSpec !== undefined && wbState.wbSpec !== null
          ? wbState.wbSpec
          : opts.currentCfg.requestedSpec ?? opts.currentCfg.scenario.specDefault)
      : wbState.wbSpec ?? null;

    // In Active Config mode, mirror exact resolveWorkbenchConfig(wbQuantId=cand.id, wbEngine=null) engine selection so clicking a row never flips engine unexpectedly
    const bestEngineId = !anyPlatEngine
      ? compatEngines[0] || "llamacpp"
      : isActiveQuantRow && opts?.currentCfg
        ? opts.currentCfg.engineId
        : useCurrent && opts?.currentCfg
          ? cand.id === opts.currentCfg.scenario.quantId &&
            platCompat.includes(opts.currentCfg.scenario.engineId) &&
            (isLlm ||
              isMediaRole(inf.role) ||
              (() => {
                const pNon = calcNonLlmPlacement(cand.wGb, budget, inf.role);
                return !(budget.isCpuOnly || nonLlmCpuFallback || pNon.ramOffloadGb > 1e-4 || pNon.ssdSpillGb > 1e-4);
              })() ||
              Boolean(tax.engines[opts.currentCfg.scenario.engineId]?.supportsOffload))
            ? opts.currentCfg.scenario.engineId
            : pickAutoEngineForQuant({
                row,
                cand,
                platCompat,
                effEngPlat: enginePlat,
                budget,
                arch,
                preferredEngineId: opts.currentCfg.scenario.engineId,
                requestedKv: reqKvInput,
                requestedSpec: reqSpecInput,
                promptLen: reqPromptLen,
                tax,
              })
          : pickAutoEngineForQuant({
              row,
              cand,
              platCompat,
              effEngPlat: enginePlat,
              budget,
              arch,
              preferredEngineId: null,
              requestedKv: reqKvInput,
              requestedSpec: reqSpecInput,
              promptLen: reqPromptLen,
              tax,
            });
    const bestEng = tax.engines[bestEngineId] || tax.engines.llamacpp;

    const hwWarn = getQuantHwWarning(cand, evalHw, effLocale);

    const hasKv = hasDecodeKvCache(row, arch);
    const engKvList = bestEng.kvTypes.length ? bestEng.kvTypes : ["FP16", "Q8_0"];
    const minKvMult = Math.min(...engKvList.map((k) => kvMultiplier(k)));
    const engSupportsQ4Kv = engKvList.some((k) => kvMultiplier(k) < 0.45);
    const engSupportsQ8Kv = engKvList.some((k) => kvMultiplier(k) < 0.9);
    const maxEngKFor = (avail: number): number => {
      if (avail <= 0) return 0;
      if (!hasKv || kvBase <= 0) return modelMaxK;
      return Math.min(modelMaxK, Math.floor((avail * 1024) / (kvBase * minKvMult)));
    };
    const kvPick = !hasKv
      ? "-"
      : isActiveQuantRow && opts?.currentCfg
        ? opts.currentCfg.kv
        : useCurrent && opts?.currentCfg
          ? resolveEngineKv(reqKvInput, bestEng)
          : bestEng.kvTypes.includes("Q8_0")
            ? "Q8_0"
            : bestEng.kvTypes.includes("INT8")
              ? "INT8"
              : bestEng.kvTypes.includes("FP8")
                ? "FP8"
                : "FP16";
    const promptKvGb = hasKv ? ((reqPromptLen / 1024) * kvBase * kvMultiplier(kvPick)) / 1024 : 0;
    const min4kKvGb = hasKv ? (4 * kvBase * minKvMult) / 1024 : 0;

    // Resolve specPick & attnPick BEFORE ctxCap and fitStatus so spec VRAM is reflected in resident ctx caps & fit badges
    const archSpecs = new Set(arch?.specSupport || ["none"]);
    const engSpecs = new Set(getEngineCliSpecMethods(bestEng));
    const compatSpecs = [...archSpecs].filter((s) => s !== "none" && engSpecs.has(s));
    const baseFitsVram = useCurrent
      ? !budget.isCpuOnly && baseMem + promptKvGb <= budget.usableVram
      : !budget.isCpuOnly && maxEngKFor(budget.usableVram - baseMem) >= 4;
    const specPick = isActiveQuantRow && opts?.currentCfg
      ? opts.currentCfg.specId
      : useCurrent && opts?.currentCfg
        ? resolveEngineSpec(reqSpecInput, bestEng.id, arch, bestEng)
        : wbState.wbSpec !== undefined && wbState.wbSpec !== null
          ? resolveEngineSpec(wbState.wbSpec, bestEng.id, arch, bestEng)
          : pickSpecWithinHeadroom(
              arch,
              bestEng.id,
              baseFitsVram ? arch?.recommendedSpec : "none",
              tax,
              baseFitsVram
                ? Math.max(0, budget.usableVram - (baseMem + min4kKvGb))
                : undefined,
            );
    const specVramGb = tax.specDecoders[specPick]?.vramAddGb || 0;
    const effSpecVramGb = budget.isCpuOnly ? 0 : specVramGb;
    const compatAttns = getCompatAttnKernels(enginePlat, bestEng, arch, tax, kvPick, row).filter((a) => a !== "auto");
    // In Active Config mode, null means scenario default while explicit "auto" preserves Auto (1.00x baseline)
    const reqAttnForRow =
      useCurrent && opts?.currentCfg
        ? wbState.wbAttn ?? opts.currentCfg.requestedAttn ?? opts.currentCfg.scenario.attnDefault ?? "auto"
        : undefined;
    const attnPick = isActiveQuantRow && opts?.currentCfg
      ? opts.currentCfg.attnId
      : useCurrent && opts?.currentCfg
        ? resolveEngineAttn(reqAttnForRow, evalHw.plat, bestEng, arch, tax, kvPick, row).attnId
        : compatAttns[0] || "auto";

    const maskCtxCap = (cap: CtxCap | null): CtxCap | null => {
      if (!cap) return null;
      return {
        maxFp16K: cap.maxFp16K,
        maxQ8K: engSupportsQ8Kv ? cap.maxQ8K : cap.maxFp16K,
        maxQ4K: engSupportsQ4Kv ? cap.maxQ4K : 0,
      };
    };
    const ctxCapV = isLlm ? maskCtxCap(computeCtxCap(budget.usableVram - baseMem - effSpecVramGb, kvBase, modelMaxK)) : null;
    const ctxCapT = isLlm ? maskCtxCap(computeCtxCap(effUsableTotal - baseMem - effSpecVramGb, kvBase, modelMaxK)) : null;

    let fitStatus: QuantMatrixRow["fitStatus"] = "over";
    let fitLabel = isEn ? "🔴 Over Memory" : "🔴 메모리 초과";
    let mediaScopeNote: QuantMatrixRow["mediaScopeNote"];
    if (!anyPlatEngine) {
      // Block ANY format with zero platform-compatible engines (not just mlx/exl)
      fitStatus = "blocked";
      fitLabel = isEn ? "⛔ Platform Unsupported" : "⛔ 플랫폼 미지원";
    } else if (isLlm && ctxCapV && ctxCapT) {
      const fitsPromptVram = !budget.isCpuOnly && baseMem + promptKvGb + effSpecVramGb <= budget.usableVram;
      const fitsPromptTot = budget.isCpuOnly
        ? cand.wGb + mm + promptKvGb + act <= budget.usableRam
        : baseMem + promptKvGb + effSpecVramGb <= effUsableTotal;
      if (useCurrent ? fitsPromptVram : !budget.isCpuOnly && maxEngKFor(budget.usableVram - baseMem - effSpecVramGb) >= 4) {
        fitStatus = "full";
        fitLabel = budget.isUnified
          ? isEn ? "🟢 Unified Full" : "🟢 통합 풀상주"
          : isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM";
      } else if (
        !budget.isUnified &&
        bestEng.supportsOffload &&
        (useCurrent ? fitsPromptTot : maxEngKFor(effUsableTotal - baseMem - effSpecVramGb) >= 4)
      ) {
        fitStatus = "hybrid";
        fitLabel = budget.isCpuOnly
          ? "🟡 CPU+RAM"
          : inf.is_moe
            ? isEn ? "🟡 MoE Offload" : "🟡 MoE 오프로드"
            : isEn ? "🟡 RAM Offload" : "🟡 RAM 오프로드";
      } else if (!budget.isUnified && bestEng.supportsOffload && bestEng.supportsNvme) {
        fitStatus = "nvme";
        fitLabel = isEn ? "🟠 NVMe Streaming" : "🟠 NVMe 스트리밍";
      } else {
        fitStatus = "over";
        fitLabel = isEn ? "🔴 Over Memory" : "🔴 메모리 초과";
      }
    } else if (isMediaRole(inf.role)) {
      // Share exact calcMediaPlacement & analyzeMediaMultiScope SSOT; disclose virtual pooled scope in both Tab ② modes
      const mediaPlace = calcMediaPlacement(cand.wGb, inf.te_gb || 0, inf.role, budget);
      if (budget.isCpuOnly) {
        if (mediaPlace.ssdSpillGb <= 1e-4) {
          fitStatus = "hybrid";
          fitLabel = isEn ? "🟡 CPU+RAM (Very Slow)" : "🟡 CPU+RAM (매우 느림)";
        } else {
          fitStatus = "over";
          fitLabel = isEn ? "🔴 Over RAM" : "🔴 RAM 초과";
        }
      } else if (mediaPlace.ssdSpillGb <= 1e-4 && mediaPlace.swapTrafficGb <= 1e-4) {
        fitStatus = "full";
        fitLabel = budget.isUnified
          ? isEn ? "🟢 Unified Full" : "🟢 통합 풀상주"
          : isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM";
      } else if (!mediaPlace.belowMinSwapVram && mediaPlace.ssdSpillGb <= 1e-4) {
        fitStatus = "hybrid";
        fitLabel = "🟡 BlockSwap";
      } else {
        fitStatus = "over";
        fitLabel = isEn ? "🔴 Low VRAM/RAM" : "🔴 VRAM/RAM 부족";
      }
      if (!budget.isCpuOnly && fitStatus !== "over") {
        const mScope = analyzeMediaMultiScope(cand.wGb, inf.te_gb || 0, inf.role, evalHw, bestEng.id, effLocale, inf.bf16_eq_gb, cand.label);
        if (mScope.isVirtualPooled) {
          const unitEn = mScope.isUnified ? `${mScope.gpus}-Node` : `${mScope.gpus}× GPU`;
          const unitKo = mScope.isUnified ? `${mScope.gpus}노드` : `${mScope.gpus}× GPU`;
          const devEn = mScope.isUnified ? "1 node" : "1 GPU";
          const devKo = mScope.isUnified ? "1노드" : "단일 GPU";
          const extEn = mScope.isUnified ? "external distributed backend" : "external multi-GPU extension";
          const extKo = mScope.isUnified ? "별도 분산 백엔드" : "별도 다중 GPU 확장";
          fitLabel = isEn ? `⚠️ Virtual ${unitEn}` : `⚠️ 가상 ${unitKo}`;
          const fb = mScope.singleDeviceFallback;
          const altEn = fb && !fb.hasLowerCatalogQuant
            ? `No provided quant fits ${devEn} (${devEn} min: ${fb.summaryEn}); larger hardware or ${extEn} required.`
            : `Switch to a lower quant for ${devEn} or configure an ${extEn}.`;
          const altKo = fb && !fb.hasLowerCatalogQuant
            ? `제공 후보 중 ${devKo} 실행 가능 양자화 없음(${devKo} 최소: ${fb.summaryKo}) — 상위 장비 또는 ${extKo} 필요.`
            : `${devKo} 로컬 실행은 하위 양자화 또는 ${extKo}가 필요합니다.`;
          if (mScope.kind === "single_physical_over") {
            const limLblEn = mScope.isUnified
              ? "1-node usable memory"
              : mScope.limitKind === "host_ram"
                ? "host usable RAM"
                : "1-GPU + host RAM usable pool";
            const limLblKo = mScope.isUnified
              ? "1노드 가용 메모리"
              : mScope.limitKind === "host_ram"
                ? "호스트 가용 RAM"
                : "단일 GPU+RAM 가용 한도";
            mediaScopeNote = {
              kind: mScope.kind,
              singleNodeExceeds: true,
              short: isEn
                ? `Not ${devEn} (+${fmtSpillDecimal(mScope.overGb)} over)`
                : `${devKo} 불가 (+${fmtSpillDecimal(mScope.overGb)} 초과)`,
              tooltip: isEn
                ? `Virtual ${unitEn} pooled estimate: exceeds ${limLblEn} (~${mScope.limitGb.toFixed(1)}G) by +${fmtSpillDecimal(mScope.overGb)}. ${altEn}`
                : `가상 ${unitKo} 합산 추정: ${limLblKo}(~${mScope.limitGb.toFixed(1)}G)를 +${fmtSpillDecimal(mScope.overGb)} 초과합니다. ${altKo}`,
            };
          } else if (mScope.kind === "single_below_swap_vram") {
            const mSwap = fmtVramShortfallInfo(
              mScope.singleBudget.usableVram,
              mScope.singlePlace.minSwapVramGb,
              mScope.overGb,
            );
            mediaScopeNote = {
              kind: mScope.kind,
              singleNodeExceeds: true,
              short: isEn
                ? `Not ${devEn} (below VRAM min)`
                : `${devKo} 불가 (VRAM 하한 미달)`,
              tooltip: isEn
                ? mSwap.distinct
                  ? `Virtual ${unitEn} pooled estimate: ${mScope.isUnified ? "1-node GPU allocation" : "1-GPU usable VRAM"} (${mSwap.actualTxt}) is ${mSwap.deficitTxt} below the ${mSwap.minTxt} BlockSwap minimum. ${altEn}`
                  : `Virtual ${unitEn} pooled estimate: ${mScope.isUnified ? "1-node GPU allocation" : "1-GPU usable VRAM"} is ${mSwap.deficitTxt} below the ${mSwap.minTxt} BlockSwap minimum. ${altEn}`
                : mSwap.distinct
                  ? `가상 ${unitKo} 합산 추정: ${mScope.isUnified ? "1노드 GPU 할당량" : "단일 GPU 가용 VRAM"}(${mSwap.actualTxt})이 BlockSwap 최소 요구치(${mSwap.minTxt})보다 ${mSwap.deficitTxt} 부족합니다. ${altKo}`
                  : `가상 ${unitKo} 합산 추정: ${mScope.isUnified ? "1노드 GPU 할당량" : "단일 GPU 가용 VRAM"}이 BlockSwap 최소 요구치(${mSwap.minTxt})보다 ${mSwap.deficitTxt} 부족합니다. ${altKo}`,
            };
          } else {
            mediaScopeNote = {
              kind: mScope.kind,
              singleNodeExceeds: false,
              short: isEn
                ? `${devEn} swap +${fmtSpillDecimal(mScope.extraSwapGb)}/step`
                : `${devKo} 스왑 +${fmtSpillDecimal(mScope.extraSwapGb)}/스텝`,
              tooltip: isEn
                ? `Virtual ${unitEn} pooled estimate: ComfyUI has no verified distributed CLI here; running locally on ${devEn} adds +${fmtSpillDecimal(mScope.extraSwapGb)}/step RAM swap (total ${mScope.singlePlace.swapTrafficGb.toFixed(1)}G/step) without an ${extEn}.`
                : `가상 ${unitKo} 합산 추정: ComfyUI는 검증된 분산 CLI가 없어 ${devKo} 로컬 실행 시 스텝당 RAM 교체가 +${fmtSpillDecimal(mScope.extraSwapGb)} 증가(총 ${mScope.singlePlace.swapTrafficGb.toFixed(1)}G/스텝)합니다(${extKo} 전제).`,
            };
          }
        }
      }
    } else {
      // Non-LLM & non-Media — separate physically fitting tight-headroom (<1.5G) from true physical overflow (ssdSpillGb > 1e-4)
      const nonLlmPlace = calcNonLlmPlacement(cand.wGb, budget, inf.role);
      const comfortNeed = cand.wGb + NON_LLM_FULL_HEADROOM_GB;
      const effNonLlmTotal = getNonLlmUsableTotalGb(budget, inf.role);
      if (!budget.isCpuOnly && comfortNeed <= budget.usableVram) {
        fitStatus = "full";
        fitLabel = budget.isUnified
          ? isEn ? "🟢 Unified Full" : "🟢 통합 풀상주"
          : isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM";
      } else if (!budget.isCpuOnly && nonLlmPlace.ssdSpillGb <= 1e-4 && nonLlmPlace.ramOffloadGb <= 1e-4) {
        fitStatus = "hybrid";
        fitLabel = isEn ? "🟡 Tight VRAM (<1.5G)" : "🟡 타이트 상주 (여유 <1.5G)";
      } else if (!budget.isUnified && nonLlmPlace.ssdSpillGb <= 1e-4) {
        fitStatus = "hybrid";
        const tightOffload = comfortNeed > effNonLlmTotal;
        fitLabel = budget.isCpuOnly || nonLlmCpuFallback
          ? tightOffload
            ? isEn ? "🟡 Tight CPU+RAM (<1.5G)" : "🟡 타이트 CPU+RAM (여유 <1.5G)"
            : "🟡 CPU+RAM"
          : tightOffload
            ? isEn ? "🟡 Tight Offload (<1.5G)" : "🟡 타이트 오프로드 (여유 <1.5G)"
            : isEn ? "🟡 RAM Offload" : "🟡 RAM 오프로드";
      } else {
        fitStatus = "over";
        fitLabel = isEn ? "🔴 Over Memory" : "🔴 메모리 초과";
      }
    }

    const perf =
      fitStatus === "blocked"
        ? null
        : estimatePerformance(
            row,
            {
              scenario: { offloadMode: fitStatus === "full" ? "full" : "hybrid" },
              engine: bestEng,
              quant: cand,
              kv: kvPick,
              ctx: reqCtx,
              nativeCtxTokens: opts?.currentCfg?.nativeCtxTokens,
              specId: specPick,
              attnId: attnPick,
              promptLen: reqPromptLen,
              simHw: evalHw,
              arch,
            },
            tax,
            effLocale,
          );

    // guarantee: In Active Config mode, align LLM badge strictly with computed perf placement (0 green rows with RAM/SSD spill > 1e-4)
    if (useCurrent && isLlm && perf?.kind === "llm") {
      if (!budget.isCpuOnly && perf.ramOffloadGb <= 1e-4 && perf.ssdSpillGb <= 1e-4) {
        fitStatus = "full";
        fitLabel = budget.isUnified
          ? isEn ? "🟢 Unified Full" : "🟢 통합 풀상주"
          : isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM";
      } else if (!budget.isUnified && bestEng.supportsOffload && perf.ssdSpillGb <= 1e-4) {
        fitStatus = "hybrid";
        fitLabel = budget.isCpuOnly
          ? "🟡 CPU+RAM"
          : inf.is_moe
            ? isEn ? "🟡 MoE Offload" : "🟡 MoE 오프로드"
            : isEn ? "🟡 RAM Offload" : "🟡 RAM 오프로드";
      } else if (!budget.isUnified && bestEng.supportsOffload && bestEng.supportsNvme && perf.ssdSpillGb > 1e-4) {
        fitStatus = "nvme";
        fitLabel = isEn ? "🟠 NVMe Streaming" : "🟠 NVMe 스트리밍";
      } else {
        fitStatus = "over";
        fitLabel = isEn ? "🔴 Over Memory" : "🔴 메모리 초과";
      }
    }

    return {
      cand,
      quality: getQuantQualityInfo(cand.bpw, cand.fmt, inf.is_moe, effLocale, isFp32OnlySource(row), inf.max_native),
      compatEngines,
      bestEngineId,
      bestEng,
      fitStatus,
      fitLabel,
      mediaScopeNote,
      // Blocked rows hide virtual ctxCap (null); non-offload engines retain VRAM-only ctxCapV
      ctxCap: fitStatus === "blocked" ? null : fitStatus === "full" || !bestEng.supportsOffload ? ctxCapV : ctxCapT,
      compatSpecs,
      compatAttns,
      perf,
      hf: getQuantHfSearchInfo(row, cand, effLocale),
      hwWarn,
    };
  });
}

export function getNativeCtxK(inf: InferenceMeta): number {
  const maxK = inf.max_ctx_k || 128;
  if (inf.native_ctx_k && inf.native_ctx_k > 0) {
    return Math.min(inf.native_ctx_k, maxK);
  }
  return maxK;
}

export function hasExtendedCtx(inf: InferenceMeta): boolean {
  return Boolean(inf.native_ctx_k && inf.max_ctx_k && inf.native_ctx_k > 0 && inf.max_ctx_k > inf.native_ctx_k);
}

export function resolveWorkbenchConfig(
  row: CatalogRow,
  hw: HwSpec,
  wbState: WorkbenchOverrides,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): WorkbenchConfig | null {
  const isEn = locale === "en";
  const inf = row.inf;
  const arch = resolveEffectiveRowArch(row, tax);
  const scenarios = buildModelScenarios(row, hw, tax, locale);
  const activeSc = scenarios.find((s) => s.id === wbState.wbScenario) || scenarios.find((s) => s.id === "my_rig") || scenarios[0];
  if (!activeSc) return null;

  const allCands = buildAllModelQuants(row, hw, locale);
  let quantObj = allCands.find((c) => c.id === (wbState.wbQuantId || activeSc.quantId));
  if (!quantObj) {
    quantObj = {
      id: activeSc.quantId,
      label: activeSc.quantLabel,
      wGb: activeSc.wGb,
      bpw: activeSc.bpw,
      fmt: activeSc.quantId,
      qRank: 5,
    };
  }

  const quantCompatEngines = getQuantCompatEngines(quantObj, arch, inf.role);
  const modelMaxTokens = (inf.max_ctx_k || 128) * 1024;
  const nativeCtxTokens =
    inf.native_ctx_k && inf.native_ctx_k > 0 ? inf.native_ctx_k * 1024 : undefined;
  const defaultPromptLen = activeSc.ctx > 0 ? Math.min(8192, activeSc.ctx) : 8192;
  const promptLen = Math.min(wbState.wbPromptLen || defaultPromptLen, Math.max(512, modelMaxTokens));
  const ctx = Math.min(modelMaxTokens, Math.max(activeSc.ctx || hw.ctx || 32768, promptLen));
  const ctxRequiresExt = Boolean(nativeCtxTokens && ctx > nativeCtxTokens);
  const cliSafeCtx = ctxRequiresExt && nativeCtxTokens ? nativeCtxTokens : ctx;

  const rawEngId = wbState.wbEngine || activeSc.engineId;
  let simHw: HwSpec = { ...hw };
  let simLabel = getHwBudget(hw, locale).effectiveGpuLabel;
  if (activeSc.id !== "my_rig") {
    if (activeSc.id === "extreme") {
      simHw = {
        plat:
          rawEngId === "basalt" || rawEngId === "infernix" || quantObj.fmt === "nvfp4_only"
            ? "blackwell"
            : "ada",
        vram: Math.max(8, activeSc.vramReq),
        gpus: 1,
        ram: activeSc.ramReq,
        ctx: ctx || 8192,
        mode: "balanced",
      };
      simLabel = isEn
        ? `Extreme Virtual Spec (${simHw.vram}G VRAM + RAM ${fmtRam(simHw.ram)}${activeSc.nvmeSpillGb > 0 ? " + NVMe" : ""})`
        : `최저 컷 가상 스펙 (${simHw.vram}G VRAM + RAM ${fmtRam(simHw.ram)}${activeSc.nvmeSpillGb > 0 ? " + NVMe" : ""})`;
    } else if (activeSc.id === "sweet") {
      const sweetPlat: PlatformId = hw.plat === "cpu" || quantObj.fmt === "nvfp4_only" ? "blackwell" : hw.plat;
      const isSweetUnified = sweetPlat === "apple" || sweetPlat === "amd_apu" || sweetPlat === "nvidia_uma";
      let gpus =
        activeSc.virtualNodes && activeSc.virtualNodes >= 1
          ? activeSc.virtualNodes
          : isSweetUnified
            ? activeSc.vramReq > 512 ? Math.ceil(activeSc.vramReq / 512) : 1
            : activeSc.vramReq > 96
              ? Math.ceil(activeSc.vramReq / 96)
              : 1;
      let perGpu =
        activeSc.virtualPerNodeGb && activeSc.virtualPerNodeGb > 0
          ? activeSc.virtualPerNodeGb
          : isSweetUnified
            ? gpus > 1
              ? Math.ceil(activeSc.vramReq / gpus / 16) * 16
              : Math.max(activeSc.ramReq, activeSc.vramReq)
            : gpus > 1
              ? 96
              : activeSc.vramReq;
      let sweetRam = isSweetUnified ? perGpu * gpus : activeSc.ramReq;
      simHw = { plat: sweetPlat, vram: perGpu, gpus, ram: sweetRam, ctx: ctx || 65536, mode: "balanced" };
      // Guarantee practical virtual rigs satisfy their own advertised activeSc placement (anchored on activeSc.*, never manual quantObj, preserving)
      if (isLlmRole(inf.role)) {
        const scIsConst = isConstantStateRow(row, arch);
        const scKvBase = scIsConst ? 0 : (inf.kv_mb ?? 96) || 96;
        const scCtxK = Math.max(4, Math.round((activeSc.ctx || 65536) / 1024));
        const scKvGb = scIsConst ? 0 : (scCtxK * scKvBase * kvMultiplier(activeSc.kv || "Q8_0")) / 1024;
        const scSpecGb = tax.specDecoders[activeSc.specDefault || "none"]?.vramAddGb || 0;
        const needSweet = activeSc.wGb + (inf.mmproj_gb || 0) + calcLlmEvalActGb(inf.active_b) + scKvGb + scSpecGb;
        if (isSweetUnified || activeSc.offloadMode === "full") {
          for (let guard = 0; guard < 24 && getHwBudget(simHw, locale).usableVram < needSweet; guard++) {
            if (isSweetUnified) {
              if (gpus === 1 && perGpu < 512) perGpu += 16;
              else { gpus += 1; perGpu = Math.min(512, perGpu); }
              sweetRam = perGpu * gpus;
            } else if (gpus === 1 && perGpu < 96) {
              perGpu = Math.min(96, perGpu + 4);
            } else {
              gpus += 1;
              perGpu = 96;
            }
            simHw = { plat: sweetPlat, vram: perGpu, gpus, ram: sweetRam, ctx: ctx || 65536, mode: "balanced" };
          }
        } else {
          for (let guard = 0; guard < 24 && getLlmUsableTotalGb(getHwBudget(simHw, locale)) < needSweet; guard++) {
            sweetRam += 32;
            simHw = { plat: sweetPlat, vram: perGpu, gpus, ram: sweetRam, ctx: ctx || 65536, mode: "balanced" };
          }
        }
      } else if (isMediaRole(inf.role) && activeSc.offloadMode === "full") {
        // Guarantee media practical virtual rig satisfies full DiT residency & zero physical spill on UMA & discrete rigs
        for (let guard = 0; guard < 24; guard++) {
          const mp = calcMediaPlacement(activeSc.wGb, inf.te_gb || 0, inf.role, getHwBudget(simHw, locale));
          if (mp.swapTrafficGb <= 1e-4 && mp.ssdSpillGb <= 1e-4) break;
          if (isSweetUnified) {
            if (gpus === 1 && perGpu < 512) perGpu += 16;
            else { gpus += 1; perGpu = Math.min(512, perGpu); }
            sweetRam = perGpu * gpus;
          } else if (mp.swapTrafficGb > 1e-4) {
            if (gpus === 1 && perGpu < 96) perGpu = Math.min(96, perGpu + 4);
            else { gpus += 1; perGpu = 96; }
          } else {
            sweetRam += 16;
          }
          simHw = { plat: sweetPlat, vram: perGpu, gpus, ram: sweetRam, ctx: ctx || 65536, mode: "balanced" };
        }
      } else if (!isMediaRole(inf.role) && activeSc.offloadMode === "full") {
        const needFull = activeSc.wGb + 1.5;
        for (let guard = 0; guard < 16 && getHwBudget(simHw, locale).usableVram < needFull; guard++) {
          if (isSweetUnified) {
            perGpu += 16;
            sweetRam = perGpu;
          } else if (gpus === 1 && perGpu < 96) {
            perGpu = Math.min(96, perGpu + 4);
          } else {
            gpus += 1;
            perGpu = 96;
          }
          simHw = { plat: sweetPlat, vram: perGpu, gpus, ram: sweetRam, ctx: ctx || 65536, mode: "balanced" };
        }
      }
      simLabel = isSweetUnified
        ? isEn
          ? `Practical Virtual Spec (${gpus > 1 ? `${gpus}×${perGpu}G ` : ""}Unified ${fmtRam(sweetRam)})`
          : `실용 컷 가상 스펙 (${gpus > 1 ? `${gpus}×${perGpu}G ` : ""}통합 메모리 ${fmtRam(sweetRam)})`
        : isEn
          ? `Practical Virtual Spec (${gpus > 1 ? `${gpus}×` : ""}${perGpu}G VRAM + RAM ${fmtRam(simHw.ram)})`
          : `실용 컷 가상 스펙 (${gpus > 1 ? `${gpus}×` : ""}${perGpu}G VRAM + RAM ${fmtRam(simHw.ram)})`;
    } else if (activeSc.id === "optimal") {
      const needV = Math.ceil(activeSc.vramReq * 1.12);
      let gpus = 1;
      let perGpu = 32;
      if (needV <= 24) { gpus = 1; perGpu = 24; }
      else if (needV <= 32) { gpus = 1; perGpu = 32; }
      else if (needV <= 96) { gpus = 1; perGpu = 96; }
      else if (needV <= 192) { gpus = 2; perGpu = 96; }
      else if (needV <= 384) { gpus = 4; perGpu = 96; }
      else if (needV <= 564) { gpus = 4; perGpu = 141; }
      else if (needV <= 1128) { gpus = 8; perGpu = 141; }
      else if (needV <= 1536) { gpus = 8; perGpu = 192; }
      else { perGpu = 192; gpus = Math.ceil(needV / 192); }
      simHw = { plat: "blackwell", vram: perGpu, gpus, ram: Math.max(activeSc.ramReq, gpus * perGpu), ctx: ctx || 131072, mode: "speed" };
      if (isMediaRole(inf.role)) {
        // Guarantee media optimal virtual rig satisfies BF16 full residency & zero physical spill
        for (let guard = 0; guard < 24; guard++) {
          const mp = calcMediaPlacement(activeSc.wGb, inf.te_gb || 0, inf.role, getHwBudget(simHw, locale));
          if (mp.swapTrafficGb <= 1e-4 && mp.ssdSpillGb <= 1e-4) break;
          if (mp.swapTrafficGb > 1e-4) {
            if (gpus === 1 && perGpu < 96) perGpu = perGpu < 32 ? 32 : 96;
            else gpus += 1;
          }
          const nextRam = Math.max(simHw.ram + (mp.ssdSpillGb > 1e-4 ? 32 : 0), gpus * perGpu);
          simHw = { plat: "blackwell", vram: perGpu, gpus, ram: nextRam, ctx: ctx || 131072, mode: "speed" };
        }
      } else if (!isLlmRole(inf.role) && !isMediaRole(inf.role)) {
        const needFull = activeSc.wGb + 1.5;
        for (let guard = 0; guard < 16 && getHwBudget(simHw, locale).usableVram < needFull; guard++) {
          if (gpus === 1 && perGpu < 96) {
            perGpu = perGpu < 32 ? 32 : 96;
          } else {
            gpus += 1;
          }
          simHw = { plat: "blackwell", vram: perGpu, gpus, ram: Math.max(activeSc.ramReq, gpus * perGpu), ctx: ctx || 131072, mode: "speed" };
        }
      }
      simLabel = isEn
        ? `Optimal Virtual Spec (${gpus > 1 ? `${gpus}×` : ""}${perGpu}G Blackwell/B200 · ${gpus * perGpu}G VRAM)`
        : `최상 컷 가상 스펙 (${gpus > 1 ? `${gpus}×` : ""}${perGpu}G Blackwell/B200 · 총 ${gpus * perGpu}G VRAM)`;
    }
  }

  const simBudget = getHwBudget(simHw, locale);
  const nonLlmCpuFallback = !isLlmRole(inf.role) && !isMediaRole(inf.role) && !canHostNonLlmOnGpu(simBudget, inf.role);
  const effEngPlat: PlatformId = nonLlmCpuFallback ? "cpu" : simHw.plat;
  const hasKv = hasDecodeKvCache(row, arch);
  const requestedKv = hasKv ? (wbState.wbKv || activeSc.kv) : "-";
  const requestedSpec = wbState.wbSpec !== null ? wbState.wbSpec : activeSc.specDefault || "none";
  const nonLlmPlaceForOffload =
    !isLlmRole(inf.role) && !isMediaRole(inf.role)
      ? calcNonLlmPlacement(quantObj.wGb, simBudget, inf.role)
      : null;
  const needsNonLlmOffload =
    simBudget.isCpuOnly ||
    nonLlmCpuFallback ||
    Boolean(nonLlmPlaceForOffload && (nonLlmPlaceForOffload.ramOffloadGb > 1e-4 || nonLlmPlaceForOffload.ssdSpillGb > 1e-4));
  const platCompatEngines = quantCompatEngines.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(effEngPlat)));
  const engineBlocked = platCompatEngines.length === 0;
  const effectiveCompatEngines = engineBlocked ? [] : platCompatEngines;
  let engineId = rawEngId;
  if (engineBlocked) {
    // Preserve placeholder reference for type compatibility while explicitly signaling engineBlocked=true
    engineId = quantCompatEngines[0] || rawEngId || "llamacpp";
  } else if (
    !effectiveCompatEngines.includes(engineId) ||
    (!wbState.wbEngine && wbState.wbQuantId !== null && wbState.wbQuantId !== activeSc.quantId) ||
    (!wbState.wbEngine &&
      !isLlmRole(inf.role) &&
      !isMediaRole(inf.role) &&
      needsNonLlmOffload &&
      !tax.engines[engineId]?.supportsOffload)
  ) {
    engineId = pickAutoEngineForQuant({
      row,
      cand: quantObj,
      platCompat: effectiveCompatEngines,
      effEngPlat,
      budget: simBudget,
      arch,
      preferredEngineId: wbState.wbEngine ? null : activeSc.engineId,
      requestedKv,
      requestedSpec,
      promptLen,
      tax,
    });
  }
  const engine = tax.engines[engineId] || tax.engines.llamacpp;
  const engineBlockedReason = engineBlocked
    ? isEn
      ? `${quantObj.label} (${quantObj.fmt}) has no compatible inference engine on ${tPlatform(simHw.plat, "en", true)}. Switch quantization format or hardware platform.`
      : `${quantObj.label} (${quantObj.fmt}) 포맷은 현재 플랫폼(${tPlatform(simHw.plat, "ko", true)})에서 지원하는 추론 엔진이 없습니다. 양자화 포맷 또는 장비를 변경하세요.`
    : undefined;

  // When platform/engine is blocked, omit synthetic placeholder KV/spec/attention settings
  const kv = engineBlocked ? "-" : hasKv ? resolveEngineKv(requestedKv, engine) : "-";
  const specId = engineBlocked ? "none" : resolveEngineSpec(requestedSpec, engineId, arch, engine);

  const requestedAttn = wbState.wbAttn || activeSc.attnDefault || "auto";
  const { compatAttnKernels, attnId, attnAutoAdjusted } = engineBlocked
    ? { compatAttnKernels: [] as string[], attnId: "auto", attnAutoAdjusted: false }
    : resolveEngineAttn(requestedAttn, simHw.plat, engine, arch, tax, kv, row);

  return {
    scenarios,
    scenario: activeSc,
    engineId,
    engine,
    engineBlocked,
    engineBlockedReason,
    quant: quantObj,
    quantQuality: getQuantQualityInfo(quantObj.bpw, quantObj.fmt, inf.is_moe, locale, isFp32OnlySource(row), inf.max_native),
    quantCompatEngines: effectiveCompatEngines,
    compatAttnKernels,
    attnAutoAdjusted,
    requestedAttn,
    requestedKv,
    requestedSpec,
    quantHf: getQuantHfSearchInfo(row, quantObj, locale),
    quantWarn: getQuantHwWarning(quantObj, simHw, locale),
    allCands,
    kv,
    ctx,
    nativeCtxTokens,
    cliSafeCtx,
    ctxRequiresExt,
    specId: specId || "none",
    attnId: attnId || "auto",
    promptLen,
    simHw,
    simLabel,
    arch,
  };
}

export function buildRecommendedStacks(
  allRows: CatalogRow[],
  hw: HwSpec,
  domSet: Set<string>,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): RecommendedStack[] {
  const isEn = locale === "en";
  const runnable = allRows.filter((r) => r.inf?.runnable);
  const evals = runnable.map((r) => ({ r, ev: evaluateModel(r, hw, tax, locale) }));
  const domActive = (id: string) => domSet.has("all") || domSet.has(id);
  const matchesDomain = (r: CatalogRow) => {
    if (domSet.has("all")) return true;
    const rDoms = r.inf.domains || [];
    return rDoms.some((d) => domSet.has(d));
  };

  type Entry = { r: CatalogRow; ev: EvalResult };
  const pickSlot = (
    filterFn: (r: CatalogRow, ev: EvalResult) => boolean,
    sortFn: (a: Entry, b: Entry) => number,
    usedIds: Set<string>,
  ) => {
    const pool = evals.filter(({ r, ev }) => !usedIds.has(r.id) && matchesDomain(r) && filterFn(r, ev));
    pool.sort(sortFn);
    return pool[0] || null;
  };

  const byBestQuality = (a: Entry, b: Entry) =>
    compareByCapability(a, b, { mode: "perf_eff", prioritizeLlm: false });
  const byFastFull = (a: Entry, b: Entry) => {
    const af = a.ev.status === "full" ? 1 : 0;
    const bf = b.ev.status === "full" ? 1 : 0;
    if (af !== bf) return bf - af;
    const ca = computeEffectiveCapability(a.r, a.ev);
    const cb = computeEffectiveCapability(b.r, b.ev);
    if (cb.effectiveScore !== ca.effectiveScore) return cb.effectiveScore - ca.effectiveScore;
    return b.ev.rankScore - a.ev.rankScore || (a.r.inf.active_b || 0) - (b.r.inf.active_b || 0);
  };
  const byMaxSmart = (a: Entry, b: Entry) =>
    compareByCapability(a, b, { mode: "perf_base", prioritizeLlm: false });

  const assemble = (
    title: string,
    desc: string,
    icon: string,
    opts: { onlyFull: boolean; preferMoe: boolean; sorter: (a: Entry, b: Entry) => number },
  ): RecommendedStack => {
    const used = new Set<string>();
    const items: RecommendedStack["items"] = [];
    const addSlot = (
      roleName: string,
      pred: (r: CatalogRow, ev: EvalResult) => boolean,
      sorter: (a: Entry, b: Entry) => number,
    ) => {
      const hit = pickSlot(pred, sorter, used);
      if (hit) {
        used.add(hit.r.id);
        items.push({ roleName, r: hit.r, ev: hit.ev });
      }
    };
    const statusOk = (ev: EvalResult) => (opts.onlyFull ? ev.status === "full" : ev.status === "full" || ev.status === "hybrid");

    if (domActive("general") || domActive("coding")) {
      addSlot(
        isEn ? "Main General / Coding LLM" : "메인 범용·코딩 LLM",
        (r, ev) => statusOk(ev) && (r.inf.role === "llm_dense" || r.inf.role === "llm_moe") && r.sheetKey === "s1" && (opts.preferMoe ? Boolean(r.inf.is_moe) : true),
        opts.sorter,
      );
    }
    if (domActive("uncensored") || domActive("cyber")) {
      addSlot(
        isEn ? "Uncensored / Cyber LLM" : "무검열·보안 LLM",
        (r, ev) => statusOk(ev) && (r.inf.role === "llm_dense" || r.inf.role === "llm_moe") && r.sheetKey === "s2",
        opts.sorter,
      );
    }
    if (domActive("rag")) {
      addSlot(isEn ? "RAG Embedding" : "RAG 임베딩", (r, ev) => statusOk(ev) && r.inf.role === "rag_embed", byFastFull);
      addSlot(isEn ? "RAG Reranker" : "RAG 리랭커", (r, ev) => statusOk(ev) && r.inf.role === "rag_rerank", byFastFull);
    }
    if (domActive("ocr")) addSlot(isEn ? "Dedicated OCR Parser" : "전용 OCR 파서", (r, ev) => statusOk(ev) && r.inf.role === "vlm_ocr", byFastFull);
    if (domActive("gui")) addSlot(isEn ? "GUI/CUA Agent" : "GUI/CUA 에이전트", (r, ev) => statusOk(ev) && r.inf.role === "vlm_gui", opts.sorter);
    if (domActive("image")) addSlot(isEn ? "Image Gen DiT" : "이미지 생성 DiT", (r, ev) => statusOk(ev) && r.inf.role === "img_dit", opts.sorter);
    if (domActive("video")) addSlot(isEn ? "Video Gen DiT" : "영상 생성 DiT", (r, ev) => statusOk(ev) && r.inf.role === "vid_dit", opts.sorter);
    if (domActive("3d")) addSlot(isEn ? "3D · Vision · World" : "3D · 비전 · 월드", (r, ev) => statusOk(ev) && (r.inf.role === "gen_3d" || r.inf.role === "vision_geo" || r.inf.role === "world_model"), byFastFull);
    if (domActive("audio")) {
      addSlot(isEn ? "Speech Recognition ASR" : "음성 인식 ASR", (r, ev) => statusOk(ev) && r.inf.role === "audio_asr", byFastFull);
      addSlot(isEn ? "Speech Synthesis TTS" : "음성 합성 TTS", (r, ev) => statusOk(ev) && r.inf.role === "audio_tts", byFastFull);
    }
    if (domActive("science")) addSlot(isEn ? "Math · Science · VLA" : "수학 · 과학 · VLA", (r, ev) => statusOk(ev) && (r.inf.role === "math_prover" || r.inf.role === "bio_science" || r.inf.role === "vla_robot"), opts.sorter);

    return {
      title,
      desc,
      icon,
      items,
      totOrigGb: items.reduce((s, x) => s + (x.r.orig_gb || 0), 0),
      totRunGb: items.reduce((s, x) => s + (x.ev.wGb || 0), 0),
    };
  };

  return [
    assemble(
      isEn ? "⚖️ Balanced Full Stack" : "⚖️ 균형 실전 풀스택",
      isEn ? "Most practical LLM, RAG, and media combo for your current PC" : "현재 PC에서 가장 실용적인 LLM·RAG·미디어 균형 조합",
      "⚖️",
      { onlyFull: false, preferMoe: false, sorter: byBestQuality },
    ),
    assemble(
      isEn ? "⚡ Full-VRAM High Speed" : "⚡ 풀VRAM 고속 전용",
      isEn ? "Zero RAM offload — peak speed resident in VRAM / Unified Memory" : "RAM 오프로드 없이 VRAM/통합메모리 안에서 최고 속도로 구동",
      "⚡",
      { onlyFull: true, preferMoe: false, sorter: byFastFull },
    ),
    assemble(
      isEn ? "🧠 Max Intelligence · MoE Hybrid" : "🧠 최대 지능 · MoE 하이브리드",
      isEn ? "Leverage RAM offload & Strata/Basalt to run the largest MoE models" : "RAM 오프로드·Strata/Basalt까지 동원해 가장 큰 모델 도전",
      "🧠",
      { onlyFull: false, preferMoe: true, sorter: byMaxSmart },
    ),
  ];
}

export function evaluateAllRunnable(
  allRows: CatalogRow[],
  hw: HwSpec,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): Map<string, EvalResult> {
  const map = new Map<string, EvalResult>();
  for (const r of allRows) {
    map.set(r.id, evaluateModel(r, hw, tax, locale));
  }
  return map;
}

export function countRunnableForHw(
  allRows: CatalogRow[],
  hw: HwSpec,
  tax: TaxonomyV3,
  evalMap?: Map<string, EvalResult>,
): RunnableCounts {
  let full = 0;
  let hybrid = 0;
  let over = 0;
  for (const r of allRows) {
    if (!r.inf?.runnable) continue;
    const ev = evalMap?.get(r.id) || evaluateModel(r, hw, tax);
    if (ev.status === "full") full++;
    else if (ev.status === "hybrid") hybrid++;
    else over++;
  }
  return { full, hybrid, over, ok: full + hybrid, total: full + hybrid + over };
}

export function meetsTargetContext(ev: EvalResult, targetCtx: number, role: string | undefined): boolean {
  if (!isLlmRole(role)) return false;
  if (!ev.ctxInfo) return false;
  return ev.ctxInfo.effCtxK >= Math.round(targetCtx / 1024);
}

/** v3.5 Reverse PC Matcher: evaluate one model across all hardware presets (grouped into full/hybrid/over) */
export function findCompatiblePresetsForModel(
  row: CatalogRow,
  baseHw: HwSpec,
  tax: TaxonomyV3,
  keepCtxAndMode = true,
  locale: Locale = "ko",
): ReversePcResult {
  const full: ReversePcPresetMatch[] = [];
  const hybrid: ReversePcPresetMatch[] = [];
  const over: ReversePcPresetMatch[] = [];
  for (const preset of HW_PRESETS) {
    const effHw: HwSpec = keepCtxAndMode
      ? { ...preset.hw, ctx: baseHw.ctx, mode: baseHw.mode }
      : { ...preset.hw };
    const ev = evaluateModel(row, effHw, tax, locale);
    const match: ReversePcPresetMatch = { preset, ev, effHw };
    if (ev.status === "full") full.push(match);
    else if (ev.status === "hybrid") hybrid.push(match);
    else over.push(match);
  }
  return { full, hybrid, over, totalPresets: HW_PRESETS.length };
}

export function diffHwCandidates(
  allRows: CatalogRow[],
  baseHw: HwSpec,
  candHw: HwSpec,
  tax: TaxonomyV3,
  baseEvalMap?: Map<string, EvalResult>,
  locale: Locale = "ko",
): HwDiffResult {
  const baseMap = baseEvalMap || evaluateAllRunnable(allRows, baseHw, tax, locale);
  const candMap = evaluateAllRunnable(allRows, candHw, tax, locale);

  const newlyRunnable: CatalogRow[] = [];
  const upgradedToFull: CatalogRow[] = [];
  const lostRunnable: CatalogRow[] = [];
  const downgradedToHybrid: CatalogRow[] = [];

  for (const r of allRows) {
    if (!r.inf?.runnable) continue;
    const b = baseMap.get(r.id);
    const c = candMap.get(r.id);
    if (!b || !c) continue;
    const bOk = b.status === "full" || b.status === "hybrid";
    const cOk = c.status === "full" || c.status === "hybrid";
    if (!bOk && cOk) newlyRunnable.push(r);
    else if (bOk && !cOk) lostRunnable.push(r);
    else if (b.status === "hybrid" && c.status === "full") upgradedToFull.push(r);
    else if (b.status === "full" && c.status === "hybrid") downgradedToHybrid.push(r);
  }

  const byImpact = (a: CatalogRow, b: CatalogRow) =>
    (b.inf.params_b || 0) - (a.inf.params_b || 0) || b.orig_gb - a.orig_gb;
  newlyRunnable.sort(byImpact);
  upgradedToFull.sort(byImpact);
  lostRunnable.sort(byImpact);
  downgradedToHybrid.sort(byImpact);

  return {
    baseCounts: countRunnableForHw(allRows, baseHw, tax, baseMap),
    candCounts: countRunnableForHw(allRows, candHw, tax, candMap),
    newlyRunnable,
    upgradedToFull,
    lostRunnable,
    downgradedToHybrid,
  };
}
