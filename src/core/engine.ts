/* Core Evaluation Engine, 4-Tier Scenario Solver, Quant Matrix & Stack Recommender (Pure TS) */
import { tPlatform } from "./i18n";
import { estimatePerformance } from "./perf";
import {
  fmtCtxK,
  fmtRam,
  getArchFamily,
  getHwBudget,
  HW_PRESETS,
  isBlackwellClass,
  isCudaPlat,
  isHfSearchUrl,
  isLlmRole,
  isMediaRole,
  kvMultiplier,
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
  TaxonomyV3,
  WorkbenchConfig,
  WorkbenchOverrides,
} from "./types";

export function computeCtxCap(freeGb: number, kvMbPer1k: number, maxCtxK: number): CtxCap {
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
    const estBpw = Math.max(1.8, Math.min(16, (fq.gb / Math.max(0.5, bf16)) * 16));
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
    add("bf16", isEn ? "BF16 / FP16 (Lossless)" : "BF16 / FP16 (무손실)", 1.0, "safetensors", 16.0, 10);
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
    if (maxN !== "mxfp4" && maxN !== "nvfp4") add("mlx8", "MLX 8-bit", 0.54, "mlx", 8.5, 9.5);
    if (maxN !== "mxfp4" && maxN !== "nvfp4") add("mlx6", "MLX 6-bit", 0.42, "mlx", 6.5, 8.6);
    if (maxN !== "mxfp4" && maxN !== "nvfp4") add("mlx5", "MLX 5-bit", 0.35, "mlx", 5.4, 7.8);
    add("mlx4", "MLX 4-bit", 0.295, "mlx", 4.5, 7.3, natGb && maxN === "mxfp4" ? natGb : null);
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
  } else if (isBlackwellClass(plat) && (maxN === "bf16" || maxN === "fp8")) {
    add("nvfp4", isEn ? "NVFP4 (Blackwell Accel)" : "NVFP4 (Blackwell 가속)", 0.29, "nvfp4", 4.5, 7.8, null);
  }

  if (maxN !== "mxfp4" && maxN !== "nvfp4") {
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

export function pickLlmEngines(
  inf: InferenceMeta,
  hw: HwSpec,
  cand: QuantCandidate,
  isHybrid: boolean,
  row: CatalogRow | null,
  tax: TaxonomyV3,
  locale: Locale = "ko",
): EnginePick {
  const isEn = locale === "en";
  const plat = hw.plat;
  const gpus = hw.gpus;
  const fmt = cand.fmt;
  const arch = row ? getArchFamily(row, tax) : null;
  const customList = arch?.customEngines || [];
  const has = (id: string) => customList.includes(id);

  if (plat === "nvidia_uma") {
    const isWinSpark = Boolean(hw.profile && hw.profile.startsWith("rtx_spark"));
    if (fmt === "mxfp4") {
      return {
        primary: gpus > 1
          ? isEn ? "vLLM (Distributed MXFP4)" : "vLLM (분산 MXFP4)"
          : isWinSpark
            ? "vLLM (WSL2·MXFP4)"
            : "vLLM (CUDA·MXFP4)",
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
      primary: gpus > 1 ? "llama.cpp (CUDA·RPC)" : "llama.cpp (CUDA·UMA)",
      primaryId: "llamacpp",
      secondary: inf.is_moe ? "ik_llama.cpp / vLLM" : "vLLM / Ollama",
      gui: "LM Studio / Ollama",
    };
  }

  if (plat === "apple") {
    if (fmt === "mlx" || fmt === "mxfp4") {
      return {
        primary: gpus > 1
          ? `${inf.is_vlm ? "mlx-vlm" : "mlx-lm"} (TB5 ${gpus}${isEn ? "-node" : "노드"} JACCL)`
          : inf.is_vlm
            ? "mlx-vlm"
            : "mlx-lm",
        primaryId: "mlx",
        secondary: gpus > 1 ? "exo / llama.cpp (RPC)" : has("tensorfold") ? "TensorFold (Metal)" : "llama.cpp (Metal)",
        gui: gpus > 1 ? "exo / Open WebUI" : "LM Studio / Ollama",
      };
    }
    return {
      primary: gpus > 1 ? `llama.cpp (TB5 ${gpus}${isEn ? "-node" : "노드"} RPC)` : "llama.cpp (Metal)",
      primaryId: "llamacpp",
      secondary: gpus > 1 ? "mlx-lm (JACCL) / exo" : "LM Studio / Ollama",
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
    if (isHybrid && inf.is_moe && has("strata")) {
      return { primary: "Strata (hip-halo/Vulkan)", primaryId: "strata", secondary: "llama.cpp (Vulkan) / Colibri", gui: "Strata Local API" };
    }
    if (!isHybrid && plat === "amd_gpu" && (fmt === "safetensors" || fmt === "fp8" || fmt === "mxfp4")) {
      return {
        primary: fmt === "mxfp4" ? "vLLM (ROCm·MXFP4)" : "vLLM (ROCm)",
        primaryId: "vllm",
        secondary: "llama.cpp (Vulkan/ROCm)",
        gui: "Open WebUI + vLLM",
      };
    }
    return {
      primary: has("strata") && inf.is_moe ? "Strata / llama.cpp (Vulkan)" : "llama.cpp (Vulkan/ROCm)",
      primaryId: has("strata") && inf.is_moe ? "strata" : "llamacpp",
      secondary: isHybrid && inf.is_moe ? "ik_llama.cpp / Colibri" : "Ollama / LM Studio",
      gui: "LM Studio / Ollama",
    };
  }

  if (isHybrid) {
    if (inf.is_moe) {
      if (plat === "blackwell" && has("basalt") && (fmt === "nvfp4" || fmt === "nvfp4_only")) {
        return { primary: "Basalt (ExpertCache)", primaryId: "basalt", secondary: "Strata / ik_llama.cpp", gui: "Basalt OpenAI API" };
      }
      if (has("strata")) {
        return {
          primary: "Strata (ExpertCache+CPU)",
          primaryId: "strata",
          secondary: has("maya") ? "Project Maya / ik_llama.cpp" : "ik_llama.cpp / llama.cpp (-ot)",
          gui: "Strata / Open WebUI",
        };
      }
      if (has("maya")) {
        return { primary: "Project Maya (Dual-Lane)", primaryId: "maya", secondary: "ik_llama.cpp / llama.cpp (-ot)", gui: "Maya Dashboard / API" };
      }
      return { primary: "ik_llama.cpp (-ot MoE)", primaryId: "ik_llama", secondary: "llama.cpp (-ot MoE)", gui: "LM Studio (GPU+RAM)" };
    }
    return {
      primary: isEn ? "llama.cpp (Partial Offload)" : "llama.cpp (부분 오프로드)",
      primaryId: "llamacpp",
      secondary: "KoboldCpp / Ollama",
      gui: "LM Studio",
    };
  }

  if (fmt === "mxfp4") {
    return {
      primary: gpus > 1 ? (isEn ? "vLLM (TP MXFP4)" : "vLLM (TP 멀티GPU · MXFP4)") : "vLLM (MXFP4)",
      primaryId: "vllm",
      secondary: "SGLang / llama.cpp",
      gui: "vLLM OpenAI API",
    };
  }
  if (fmt === "nvfp4" || fmt === "nvfp4_only") {
    if (plat === "blackwell" && gpus === 1 && has("basalt")) {
      return { primary: "Basalt / vLLM (NVFP4)", primaryId: "basalt", secondary: has("infernix") ? "Infernix / TensorFold" : "vLLM / SGLang", gui: "Basalt / vLLM API" };
    }
    return { primary: "vLLM (NVFP4)", primaryId: "vllm", secondary: "SGLang / TensorFold", gui: "vLLM OpenAI API" };
  }
  if (fmt === "fp8" || fmt === "safetensors" || fmt === "awq" || fmt === "safetensors_fixed") {
    return {
      primary: gpus > 1 ? (isEn ? "vLLM (TP Multi-GPU)" : "vLLM (TP 멀티GPU)") : "vLLM",
      primaryId: "vllm",
      secondary: inf.is_moe ? "SGLang" : "llama.cpp (CUDA)",
      gui: "Open WebUI + vLLM",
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
  const cands = buildLlmCandidates(inf, hw, false, locale);
  const modelMaxK = inf.max_ctx_k || 128;
  const reqCtxK = Math.min(Math.round(hw.ctx / 1024), modelMaxK);
  const kvBasePer1k = inf.kv_mb || 96;
  const kvFp16Gb = (reqCtxK * kvBasePer1k) / 1024;
  const kvQ8Gb = kvFp16Gb * 0.55;
  const kvQ4Gb = kvFp16Gb * 0.32;
  const mm = inf.mmproj_gb || 0;
  const act = 0.7 + Math.min(4.0, (inf.active_b || 8) * 0.05);

  const pickKvForBudget = (avail: number) => {
    if (avail >= kvFp16Gb) return { kv: "FP16", gb: kvFp16Gb };
    if (avail >= kvQ8Gb) return { kv: "Q8_0", gb: kvQ8Gb };
    if (avail >= kvQ4Gb) return { kv: "Q4_0", gb: kvQ4Gb };
    return null;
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
      const kvPick = pickKvForBudget(freeVram);
      if (kvPick) {
        fullFits.push({
          c, kv: kvPick.kv, kvGb: kvPick.gb, totVram: baseMem + kvPick.gb,
          maxFp16K: cap.maxFp16K, maxQ8K: cap.maxQ8K, maxQ4K: cap.maxQ4K,
          effCtxK: reqCtxK, clamped: false,
        });
        continue;
      } else if (cap.maxQ4K >= 4) {
        const bestKv = cap.maxQ8K >= 8 ? "Q8_0" : "Q4_0";
        const bestMaxK = bestKv === "Q8_0" ? cap.maxQ8K : cap.maxQ4K;
        const effK = snapCtxK(bestMaxK);
        const kvGb = (effK * kvBasePer1k * (bestKv === "Q8_0" ? 0.55 : 0.32)) / 1024;
        fullClamped.push({
          c, kv: bestKv, kvGb, totVram: baseMem + kvGb,
          maxFp16K: cap.maxFp16K, maxQ8K: cap.maxQ8K, maxQ4K: cap.maxQ4K,
          effCtxK: effK, clamped: true,
        });
      }
    }

    if (!budget.isUnified && (c.fmt === "gguf" || c.fmt === "gguf_fixed" || c.fmt === "nvfp4" || c.fmt === "nvfp4_only")) {
      const freeTotal = budget.usableTotal - baseMem;
      const capTot = computeCtxCap(freeTotal, kvBasePer1k, modelMaxK);
      const kvPick = pickKvForBudget(freeTotal);
      if (kvPick) {
        const totalNeeded = baseMem + kvPick.gb;
        const vramMinNeed = budget.isCpuOnly
          ? 0
          : Math.min(budget.usableVram, Math.max(2.5, kvPick.gb + mm + act + (inf.is_moe ? c.wGb * 0.1 : c.wGb * 0.25)));
        const ramNeed = Math.max(0, totalNeeded - vramMinNeed);
        if (ramNeed <= budget.usableRam) {
          hybridFits.push({
            c, kv: kvPick.kv, kvGb: kvPick.gb, vramNeed: vramMinNeed, ramNeed,
            maxFp16K: capTot.maxFp16K, maxQ8K: capTot.maxQ8K, maxQ4K: capTot.maxQ4K,
            effCtxK: reqCtxK, clamped: false,
          });
        }
      } else if (capTot.maxQ4K >= 4) {
        const bestKv = capTot.maxQ8K >= 8 ? "Q8_0" : "Q4_0";
        const effK = snapCtxK(bestKv === "Q8_0" ? capTot.maxQ8K : capTot.maxQ4K);
        const kvGb = (effK * kvBasePer1k * (bestKv === "Q8_0" ? 0.55 : 0.32)) / 1024;
        const totalNeeded = baseMem + kvGb;
        const vramMinNeed = budget.isCpuOnly
          ? 0
          : Math.min(budget.usableVram, Math.max(2.5, kvGb + mm + act + (inf.is_moe ? c.wGb * 0.1 : c.wGb * 0.25)));
        const ramNeed = Math.max(0, totalNeeded - vramMinNeed);
        if (ramNeed <= budget.usableRam) {
          hybridFits.push({
            c, kv: bestKv, kvGb, vramNeed: vramMinNeed, ramNeed,
            maxFp16K: capTot.maxFp16K, maxQ8K: capTot.maxQ8K, maxQ4K: capTot.maxQ4K,
            effCtxK: effK, clamped: true,
          });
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

  const mkCtxInfo = (hit: FitHit, isHyb: boolean) => ({
    modelMaxK,
    reqCtxK,
    effCtxK: hit.effCtxK,
    clamped: hit.clamped,
    kvBasePer1k,
    maxFp16K: hit.maxFp16K,
    maxQ8K: hit.maxQ8K,
    maxQ4K: hit.maxQ4K,
    memPoolLabel: isHyb
      ? isEn ? "VRAM + RAM Combined" : "VRAM+RAM 합산"
      : budget.isUnified
        ? isEn ? "Unified Memory GPU Alloc" : "통합메모리 GPU 할당"
        : "VRAM",
  });

  const buildCandTable = (): CandTableRow[] =>
    cands.slice(0, 7).map((c) => {
      const baseMem = c.wGb + mm + act;
      const capV = computeCtxCap(budget.usableVram - baseMem, kvBasePer1k, modelMaxK);
      const capT = computeCtxCap(budget.usableTotal - baseMem, kvBasePer1k, modelMaxK);
      return {
        label: c.label, wGb: c.wGb, bpw: c.bpw, baseMem,
        vFp16K: capV.maxFp16K, vQ8K: capV.maxQ8K, vQ4K: capV.maxQ4K,
        tQ8K: capT.maxQ8K, tQ4K: capT.maxQ4K,
        fitsVram: !budget.isCpuOnly && capV.maxQ4K >= 4,
        fitsHybrid: !budget.isUnified && capT.maxQ4K >= 4,
      };
    });

  if (fullFits.length > 0 && !preferHybridQuality) {
    let chosen = fullFits[0];
    if (hw.mode === "speed" && fullFits.length > 1) {
      const fast = fullFits.find(
        (x) =>
          x.c.fmt === "nvfp4" ||
          x.c.fmt === "mxfp4" ||
          x.c.fmt === "fp8" ||
          x.c.fmt === "mlx" ||
          x.c.fmt === "exl",
      );
      if (fast && fast.c.qRank >= 6.8) chosen = fast;
    }
    const eng = pickLlmEngines(inf, hw, chosen.c, false, row, tax, locale);
    const speedCore = isEn
      ? `${budget.isUnified ? "Unified Full Resident" : "Full VRAM Resident"} · KV ${chosen.kv}`
      : `${budget.isUnified ? "통합메모리 풀상주" : "풀 VRAM 상주"} · KV ${chosen.kv}`;
    const speedCapText = isEn
      ? `Max ${fmtCtxK(chosen.maxFp16K)}(FP16) · ${fmtCtxK(chosen.maxQ8K)}(Q8) · ${fmtCtxK(chosen.maxQ4K)}(Q4)`
      : `최대 ${fmtCtxK(chosen.maxFp16K)}(FP16) · ${fmtCtxK(chosen.maxQ8K)}(Q8) · ${fmtCtxK(chosen.maxQ4K)}(Q4)`;
    return {
      status: "full",
      badge: budget.isUnified
        ? isEn ? "🟢 Unified Full" : "🟢 통합메모리 풀상주"
        : isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM 쾌적",
      quant: chosen.c.label, quantId: chosen.c.id, bpw: chosen.c.bpw, fmt: chosen.c.fmt, wGb: chosen.c.wGb,
      kvQuant: chosen.kv, kvGb: chosen.kvGb, vramNeed: chosen.totVram || 0, ramNeed: 0, eng,
      ctxInfo: mkCtxInfo(chosen, false), candTable: buildCandTable(),
      speedNote: `${speedCore} · ${speedCapText}`,
      speedCore,
      speedCapText,
      tip: isEn
        ? chosen.c.archNote || `Meets target ${fmtCtxK(reqCtxK)} (headroom: FP16 ${fmtCtxK(chosen.maxFp16K)} / Q8 ${fmtCtxK(chosen.maxQ8K)} / Q4 ${fmtCtxK(chosen.maxQ4K)})`
        : inf.note_hint || chosen.c.archNote || `요청 ${fmtCtxK(reqCtxK)} 충족 (여유 최대: FP16 ${fmtCtxK(chosen.maxFp16K)} / Q8 ${fmtCtxK(chosen.maxQ8K)} / Q4 ${fmtCtxK(chosen.maxQ4K)})`,
      rankScore: 100 + chosen.c.qRank * 5 + (inf.tier === 1 ? 14 : 0),
    };
  }

  if (fullClamped.length > 0 && (hw.mode === "speed" || hybridFits.length === 0 || !hybridFits.some((h) => !h.clamped))) {
    const chosen = fullClamped[0];
    const eng = pickLlmEngines(inf, hw, chosen.c, false, row, tax, locale);
    const speedCore = isEn
      ? `Req ${fmtCtxK(reqCtxK)} → Max ${fmtCtxK(chosen.effCtxK)} (${chosen.kv} KV)`
      : `요청 ${fmtCtxK(reqCtxK)} → 가용 최대 ${fmtCtxK(chosen.effCtxK)} (${chosen.kv} KV)`;
    const speedCapText = isEn
      ? `Max ${fmtCtxK(chosen.maxFp16K)}(FP16) · ${fmtCtxK(chosen.maxQ8K)}(Q8) · ${fmtCtxK(chosen.maxQ4K)}(Q4)`
      : `최대 ${fmtCtxK(chosen.maxFp16K)}(FP16) · ${fmtCtxK(chosen.maxQ8K)}(Q8) · ${fmtCtxK(chosen.maxQ4K)}(Q4)`;
    return {
      status: "full",
      badge: isEn
        ? `🟢 Full VRAM (Max ${fmtCtxK(chosen.effCtxK)})`
        : `🟢 풀VRAM (최대 ${fmtCtxK(chosen.effCtxK)})`,
      quant: chosen.c.label, quantId: chosen.c.id, bpw: chosen.c.bpw, fmt: chosen.c.fmt, wGb: chosen.c.wGb,
      kvQuant: chosen.kv, kvGb: chosen.kvGb, vramNeed: chosen.totVram || 0, ramNeed: 0, eng,
      ctxInfo: mkCtxInfo(chosen, false), candTable: buildCandTable(),
      speedNote: speedCore,
      speedCore,
      speedCapText,
      tip: isEn
        ? `After loading weights, target ${fmtCtxK(reqCtxK)} exceeds free memory and auto-clamps to ${fmtCtxK(chosen.effCtxK)} (KV ${chosen.kv}).`
        : `가중치 적재 후 잔여 메모리 기준 요청 ${fmtCtxK(reqCtxK)}는 초과하여 ${fmtCtxK(chosen.effCtxK)}(KV ${chosen.kv})로 자동 조정됩니다.`,
      rankScore: 92 + chosen.c.qRank * 4 + (inf.tier === 1 ? 12 : 0),
    };
  }

  if (hybridFits.length > 0 && hw.mode !== "speed") {
    const chosen = hybridFits.find((h) => !h.clamped) || hybridFits[0];
    const eng = pickLlmEngines(inf, hw, chosen.c, true, row, tax, locale);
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
    const speedCapText = isEn ? `Max ${fmtCtxK(chosen.maxQ8K)} Q8` : `최대 ${fmtCtxK(chosen.maxQ8K)} Q8`;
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
      kvQuant: chosen.kv, kvGb: chosen.kvGb, vramNeed: chosen.vramNeed || 0, ramNeed: chosen.ramNeed || 0, eng,
      ctxInfo: mkCtxInfo(chosen, true), candTable: buildCandTable(),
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
  const lightest: QuantCandidate = cands[cands.length - 1] || { id: "q4", label: "Q4", wGb: bf16 * 0.295, fmt: "gguf", bpw: 4.5, qRank: 5 };
  const minNeed = lightest.wGb + mm + act + Math.min(kvQ4Gb, (8 * kvBasePer1k * 0.32) / 1024);
  const speedCore = isEn ? `Min ~${minNeed.toFixed(0)} GB needed` : `표준 최소 ~${minNeed.toFixed(0)} GB 필요`;
  const speedCapText = isEn ? "Check Extreme/NVMe cut in Workbench" : "🔬 워크벤치에서 똥꼬쇼/NVMe 컷 확인";
  return {
    status: "over",
    badge: isEn ? "🔴 Over Spec (Check Workbench Extreme)" : "🔴 기본 스펙 초과 (워크벤치 극한 컷 확인)",
    quant: lightest.label, quantId: lightest.id, bpw: lightest.bpw, fmt: lightest.fmt, wGb: lightest.wGb,
    kvQuant: "Q4_0", kvGb: kvQ4Gb, vramNeed: minNeed, ramNeed: 0,
    eng: pickLlmEngines(inf, hw, lightest, true, row, tax, locale),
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

function evaluateMedia(_row: CatalogRow, inf: InferenceMeta, hw: HwSpec, budget: HwBudget, locale: Locale = "ko"): EvalResult {
  const isEn = locale === "en";
  const bf16 = inf.bf16_eq_gb || 16;
  const te = inf.te_gb || 0;
  const isVid = inf.role === "vid_dit" || inf.role === "vid_avatar" || inf.role === "world_model";
  const actOverhead = isVid ? 4.5 : 2.5;
  const cands: QuantCandidate[] = [
    { id: "bf16", label: isEn ? "BF16 Native" : "BF16 원본", wGb: bf16, bpw: 16, fmt: "bf16", qRank: 10 },
    { id: "fp8", label: "FP8 (E4M3)", wGb: bf16 * 0.52, bpw: 8.3, fmt: "fp8", qRank: 8.6 },
  ];
  if (isBlackwellClass(hw.plat)) cands.push({ id: "nvfp4", label: "NVFP4 (Blackwell)", wGb: bf16 * 0.31, bpw: 4.5, fmt: "nvfp4", qRank: 8.0 });
  cands.push({ id: "gguf_q8", label: "GGUF Q8_0", wGb: bf16 * 0.54, bpw: 8.5, fmt: "gguf", qRank: 8.2 });
  cands.push({ id: "gguf_q5", label: "GGUF Q5_K_M", wGb: bf16 * 0.37, bpw: 5.7, fmt: "gguf", qRank: 7.0 });
  cands.push({ id: "gguf_q4", label: "GGUF Q4_K_M", wGb: bf16 * 0.31, bpw: 4.7, fmt: "gguf", qRank: 6.2 });
  cands.sort((a, b) => b.qRank - a.qRank);

  const engBase: EnginePick = { primary: "ComfyUI", primaryId: "comfyui", secondary: "Diffusers (Python)", gui: "ComfyUI WebUI" };
  if (budget.isCpuOnly) {
    const speedNote = isEn ? "CPU-only generation is very slow" : "CPU 전용 생성은 매우 느림";
    return {
      status: "over", badge: isEn ? "🔴 GPU Recommended" : "🔴 GPU 권장", quant: "GGUF Q4_K_M", quantId: "gguf_q4", bpw: 4.7, fmt: "gguf",
      wGb: bf16 * 0.31, kvQuant: "-", kvGb: 0, vramNeed: bf16 * 0.31 + actOverhead, ramNeed: te * 0.5,
      eng: engBase, speedNote, speedCore: speedNote, speedCapText: "",
      tip: isEn
        ? "Image/Video DiT models strongly require a 12GB+ GPU (CUDA/ROCm/Metal)."
        : "이미지/영상 DiT 모델은 12GB 이상 GPU(CUDA/ROCm/Metal)를 강력 권장합니다.",
      rankScore: 5,
    };
  }

  for (const c of cands) {
    const peakVram = c.wGb + actOverhead;
    if (peakVram <= budget.usableVram && (te === 0 || te * 0.55 <= budget.usableRam + budget.usableVram)) {
      const speedNote = isVid
        ? isEn ? "SageAttn + TeaCache recommended" : "SageAttn + TeaCache 권장"
        : isEn ? "Single-GPU fast generation" : "단일 GPU 고속 생성";
      return {
        status: "full",
        badge: budget.isUnified
          ? isEn ? "🟢 Unified Memory Run" : "🟢 통합메모리 실행"
          : isEn ? "🟢 ComfyUI Smooth" : "🟢 ComfyUI 쾌적",
        quant: c.label, quantId: c.id, bpw: c.bpw, fmt: c.fmt, wGb: c.wGb, kvQuant: "-", kvGb: 0,
        vramNeed: peakVram, ramNeed: te > 0 ? Math.min(te * 0.55, budget.usableRam) : 0, eng: engBase,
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

  const q4 = cands.find((x) => x.id === "gguf_q4") || cands[cands.length - 1];
  const minSwapVram = Math.max(8, Math.min(12, q4.wGb * 0.45 + actOverhead));
  const ramOffload = q4.wGb + te * 0.55;
  if (budget.usableVram >= minSwapVram && budget.usableVram + budget.usableRam >= ramOffload + 4) {
    const speedNote = isVid
      ? "BlockSwap + Tiled VAE"
      : isEn ? "LowVRAM + CPU Offload" : "LowVRAM + CPU 오프로드";
    return {
      status: "hybrid",
      badge: isEn ? "🟡 BlockSwap Offload" : "🟡 BlockSwap 오프로드",
      quant: `${q4.label} + BlockSwap`, quantId: q4.id, bpw: q4.bpw,
      fmt: "gguf", wGb: q4.wGb, kvQuant: "-", kvGb: 0, vramNeed: Math.min(budget.usableVram, q4.wGb * 0.65 + actOverhead),
      ramNeed: Math.max(0, ramOffload - budget.usableVram * 0.5), eng: engBase,
      speedNote, speedCore: speedNote, speedCapText: "",
      tip: isEn
        ? "Runnable via ComfyUI --lowvram + BlockSwap (10–20 blocks) + Tiled VAE RAM swap."
        : inf.note_hint || "ComfyUI --lowvram + BlockSwap(10~20 blocks) + Tiled VAE로 RAM 스왑 구동 가능",
      rankScore: 60 + (inf.tier === 1 ? 10 : 0),
    };
  }

  const speedNote = isEn
    ? `Min VRAM ${minSwapVram.toFixed(0)}G+ / RAM ${(ramOffload + 4).toFixed(0)}G+`
    : `최소 VRAM ${minSwapVram.toFixed(0)}G+ / RAM ${(ramOffload + 4).toFixed(0)}G+`;
  return {
    status: "over", badge: isEn ? "🔴 Low VRAM/RAM" : "🔴 VRAM/RAM 부족", quant: q4.label, quantId: q4.id, bpw: q4.bpw, fmt: "gguf",
    wGb: q4.wGb, kvQuant: "-", kvGb: 0, vramNeed: q4.wGb + actOverhead, ramNeed: te * 0.55,
    eng: engBase, speedNote, speedCore: speedNote, speedCapText: "",
    tip: isEn
      ? "More VRAM/RAM is needed to load the large DiT backbone and text encoder."
      : inf.note_hint || "대형 DiT 본체+텍스트 인코더 적재를 위해 더 큰 VRAM/RAM이 필요합니다.",
    rankScore: 8,
  };
}

function evaluateAudioOrRag(
  row: CatalogRow,
  inf: InferenceMeta,
  hw: HwSpec,
  budget: HwBudget,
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

  const needFp16 = bf16 + 1.5;
  const needQ4 = bf16 * 0.35 + 1.2;
  if (!budget.isCpuOnly && needFp16 <= budget.usableVram) {
    const speedNote = isRag
      ? isEn ? "High-throughput batch embed/rerank" : "초고속 배치 임베딩/리랭킹"
      : isEn ? "Faster than real-time processing" : "실시간 이상 고속 처리";
    return {
      status: "full",
      badge: isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM 쾌적",
      quant: isEn ? "BF16 / FP16 (Native)" : "BF16 / FP16 (원본)", quantId: "bf16", bpw: 16, fmt: "safetensors",
      wGb: bf16, kvQuant: "-", kvGb: 0, vramNeed: needFp16, ramNeed: 0, eng,
      speedNote, speedCore: speedNote, speedCapText: "",
      tip: isEn ? "Runs losslessly in FP16/BF16 directly on GPU." : "원본 FP16/BF16 그대로 GPU에서 무손실 실시간 구동 가능",
      rankScore: 98 + (inf.tier === 1 ? 10 : 0),
    };
  }
  if (!budget.isCpuOnly && needQ4 <= budget.usableVram) {
    const speedNote = isEn ? "VRAM-saving fast execution" : "VRAM 절약 고속 구동";
    return {
      status: "full",
      badge: isEn ? "🟢 Quantized Full VRAM" : "🟢 양자화 풀VRAM",
      quant: isEn ? "INT8 / Q4 Quantized" : "INT8 / Q4 양자화", quantId: "q4", bpw: 4.7, fmt: "gguf",
      wGb: bf16 * 0.35, kvQuant: "-", kvGb: 0, vramNeed: needQ4, ramNeed: 0, eng,
      speedNote, speedCore: speedNote, speedCapText: "",
      tip: isEn ? "Runs smoothly on a single GPU with INT8/Q4 quantization." : "INT8/Q4 양자화로 단일 GPU에서 쾌적하게 실행",
      rankScore: 86,
    };
  }
  if (needFp16 <= budget.usableTotal) {
    const speedNote = bf16 <= 6
      ? isEn ? "Lightweight CPU/RAM usable" : "경량 모델 CPU/RAM 실용"
      : isEn ? "RAM Offload" : "RAM 오프로드";
    return {
      status: "hybrid",
      badge: budget.isCpuOnly
        ? isEn ? "🟡 CPU Runnable" : "🟡 CPU 실행 가능"
        : isEn ? "🟡 CPU/RAM Offload" : "🟡 CPU/RAM 오프로드",
      quant: bf16 <= 6
        ? "FP16 / INT8 (CPU)"
        : isEn ? "Q4 / INT8 Offload" : "Q4 / INT8 오프로드",
      quantId: "q4", bpw: 4.7, fmt: "gguf",
      wGb: bf16 <= 6 ? bf16 : bf16 * 0.35, kvQuant: "-", kvGb: 0,
      vramNeed: budget.isCpuOnly ? 0 : Math.min(budget.usableVram, needQ4), ramNeed: Math.min(budget.usableRam, needFp16),
      eng, speedNote, speedCore: speedNote, speedCapText: "",
      tip: isEn ? "Runnable on CPU or GPU+RAM hybrid." : "CPU 또는 GPU+RAM 혼합으로 실행 가능",
      rankScore: 55,
    };
  }
  const speedNote = isEn ? `Min ~${needQ4.toFixed(1)} GB needed` : `최소 ~${needQ4.toFixed(1)} GB 필요`;
  return {
    status: "over", badge: isEn ? "🔴 Over Memory" : "🔴 메모리 초과", quant: "Q4 / INT8", quantId: "q4", bpw: 4.7, fmt: "gguf",
    wGb: bf16 * 0.35, kvQuant: "-", kvGb: 0, vramNeed: needQ4, ramNeed: 0, eng,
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
  return evaluateAudioOrRag(row, inf, hw, budget, locale);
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
    for (const id of ["strata", "colibri", "ik_llama", "maya", "basalt", "llamacpp", "comfyui"]) {
      if (list.includes(id) && engOk(id)) return id;
    }
    return isMoe ? "ik_llama" : "llamacpp";
  }
  if (mode === "sweet") {
    for (const id of ["basalt", "strata", "maya", "infernix", "ik_llama", "exl3", "llamacpp", "mlx", "comfyui"]) {
      if (list.includes(id) && engOk(id)) return id;
    }
    return "llamacpp";
  }
  for (const id of ["vllm", "sglang", "tensorfold", "infernix", "basalt", "mlx", "comfyui", "llamacpp"]) {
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
  const arch = getArchFamily(row, tax);
  const budget = getHwBudget(hw, locale);
  const evNow = evaluateModel(row, hw, tax, locale);

  if (isMediaRole(inf.role)) {
    const bf16 = inf.bf16_eq_gb || 16;
    const te = inf.te_gb || 0;
    const isVid = inf.role === "vid_dit" || inf.role === "vid_avatar" || inf.role === "world_model";
    const q4Gb = bf16 * 0.31;
    const fp8Gb = bf16 * 0.52;
    const minVram = Math.max(8, Math.min(12, Math.ceil(q4Gb * 0.45 + (isVid ? 4 : 2.5))));
    const minRam = Math.max(16, Math.ceil((q4Gb + te * 0.45 + 6) / 8) * 8);
    const sweetVram = Math.max(12, Math.ceil((fp8Gb + (isVid ? 4.5 : 2.5)) / 4) * 4);
    const optVram = Math.max(16, Math.ceil((bf16 + (isVid ? 6 : 3.5)) / 8) * 8);
    return [
      {
        id: "extreme", css: "sc-extreme", icon: "🔥",
        title: isEn ? "Extreme Survival Cut" : "똥꼬쇼 최저 구동 컷",
        tag: isEn ? "Ultra-Low · BlockSwap" : "극한 절약 · BlockSwap",
        tagCls: "b-warn",
        engineId: "comfyui", quantId: "gguf_q4", quantLabel: "GGUF Q4_K_M + BlockSwap 20", bpw: 4.7, wGb: q4Gb, kv: "FP16", ctx: 0,
        vramReq: minVram, ramReq: minRam, nvmeSpillGb: 0, offloadMode: "hybrid", specDefault: "none", attnDefault: "sage_attn",
        desc: isEn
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
        engineId: "comfyui", quantId: isBlackwellClass(hw.plat) ? "nvfp4" : "fp8",
        quantLabel: isBlackwellClass(hw.plat) ? "NVFP4 / FP8 E4M3" : "FP8 E4M3",
        bpw: isBlackwellClass(hw.plat) ? 4.5 : 8.3, wGb: isBlackwellClass(hw.plat) ? bf16 * 0.31 : fp8Gb, kv: "FP16", ctx: 0,
        vramReq: sweetVram, ramReq: Math.max(32, Math.ceil((te * 0.6 + 16) / 16) * 16), nvmeSpillGb: 0, offloadMode: "full",
        specDefault: "none", attnDefault: isVid ? "radial_sparse" : "sage_attn",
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
        wGb: evNow.wGb || q4Gb, kv: "FP16", ctx: 0, vramReq: evNow.vramNeed, ramReq: evNow.ramNeed, nvmeSpillGb: 0,
        offloadMode: evNow.status === "full" ? "full" : "hybrid", specDefault: "none", attnDefault: "sage_attn",
        desc: isEn
          ? `Real-time auto-computed setup for ${budget.effectiveGpuLabel}.`
          : `${budget.effectiveGpuLabel} 기준 자동 계산된 실시간 세팅입니다.`,
        warn:
          evNow.status === "over"
            ? isEn
              ? "Current hardware is below requirement — switch to Extreme Cut or compare another VRAM/RAM preset."
              : "현재 선택 스펙이 부족합니다 — 똥꼬쇼 컷으로 전환하거나 VRAM/RAM 프리셋을 조정해 비교해 보세요."
            : "",
      },
      {
        id: "optimal", css: "sc-optimal", icon: "👑",
        title: isEn ? "Optimal (Lossless BF16)" : "최상 컨디션 (무손실 BF16)",
        tag: isEn ? "Native Full VRAM" : "원본 풀 VRAM",
        tagCls: "b-ok",
        engineId: "comfyui", quantId: "bf16",
        quantLabel: isEn ? "BF16 Native Lossless" : "BF16 원본 무손실",
        bpw: 16.0, wGb: bf16, kv: "FP16", ctx: 0,
        vramReq: optVram, ramReq: Math.max(64, Math.ceil((te + 24) / 32) * 32), nvmeSpillGb: 0, offloadMode: "full",
        specDefault: "none", attnDefault: isVid ? "radial_sparse" : "sage_attn",
        desc: isEn
          ? "Lossless BF16 weights with full-step high-resolution generation."
          : "양자화 손실 없는 BF16 원본 + 고해상도 풀 스텝 생성 환경입니다.",
        warn: "",
      },
    ];
  }

  if (!isLlmRole(inf.role)) {
    const bf16 = inf.bf16_eq_gb || 3.0;
    const q4Gb = bf16 * 0.35;
    const engId = evNow.eng.primaryId || "llamacpp";
    return [
      {
        id: "extreme", css: "sc-extreme", icon: "🔥",
        title: isEn ? "Extreme Survival Cut" : "똥꼬쇼 최저 구동 컷",
        tag: isEn ? "CPU / Ultra-Low VRAM" : "CPU / 초저VRAM",
        tagCls: "b-warn",
        engineId: "llamacpp", quantId: "q4", quantLabel: isEn ? "INT8 / Q4 Quantized" : "INT8 / Q4 양자화", bpw: 4.7, wGb: q4Gb, kv: "FP16", ctx: 4096,
        vramReq: Math.max(0, Math.ceil(q4Gb)), ramReq: Math.max(8, Math.ceil(q4Gb + 4)), nvmeSpillGb: 0, offloadMode: "hybrid",
        specDefault: "none", attnDefault: "auto",
        desc: isEn ? "Lightweight setup runnable on minimal GPU or CPU+RAM." : "최소 GPU 또는 CPU+RAM만으로 구동하는 경량 세팅입니다.",
        warn: "",
      },
      {
        id: "sweet", css: "sc-sweet", icon: "⚖️",
        title: isEn ? "Practical Fast Cut" : "실용 고속 컷",
        tag: "FP16/INT8 GPU", tagCls: "b-nat",
        engineId: engId, quantId: "q4", quantLabel: isEn ? "INT8 / FP16 Fast" : "INT8 / FP16 고속", bpw: 8.0, wGb: bf16 * 0.55, kv: "FP16", ctx: 8192,
        vramReq: Math.max(4, Math.ceil(bf16 * 0.55 + 1.5)), ramReq: 16, nvmeSpillGb: 0, offloadMode: "full",
        specDefault: "none", attnDefault: "auto",
        desc: isEn ? "Production setup targeting real-time RTF < 0.3 or fast batch throughput." : "실시간 처리(RTF < 0.3 / 고속 배치) 기준 실전 세팅입니다.",
        warn: "",
      },
      {
        id: "my_rig", css: "sc-rig", icon: "🖥️",
        title: isEn ? "My Current PC Spec" : "내 현재 PC 스펙 맞춤",
        tag: evNow.badge,
        tagCls: evNow.status === "full" ? "b-ok" : evNow.status === "hybrid" ? "b-warn" : "b-err",
        engineId: engId, quantId: evNow.quantId || "bf16", quantLabel: evNow.quant, bpw: evNow.bpw || 16, wGb: evNow.wGb || bf16,
        kv: "FP16", ctx: 8192, vramReq: evNow.vramNeed, ramReq: evNow.ramNeed, nvmeSpillGb: 0,
        offloadMode: evNow.status === "full" ? "full" : "hybrid", specDefault: "none", attnDefault: "auto",
        desc: isEn ? `Auto-matched setup for ${budget.effectiveGpuLabel}.` : `${budget.effectiveGpuLabel} 기준 자동 매칭 세팅입니다.`,
        warn: "",
      },
      {
        id: "optimal", css: "sc-optimal", icon: "👑",
        title: isEn ? "Optimal (Lossless BF16)" : "최상 컨디션 (BF16 무손실)",
        tag: isEn ? "Full VRAM Native" : "풀 VRAM 원본",
        tagCls: "b-ok",
        engineId: engId, quantId: "bf16", quantLabel: isEn ? "BF16 / FP16 Native" : "BF16 / FP16 원본", bpw: 16, wGb: bf16, kv: "FP16", ctx: 32768,
        vramReq: Math.max(4, Math.ceil(bf16 + 2)), ramReq: 32, nvmeSpillGb: 0, offloadMode: "full",
        specDefault: "none", attnDefault: "fa2",
        desc: isEn ? "Lossless native weights for peak batch throughput." : "무손실 원본 가중치로 최대 배치 처리량을 뽑는 환경입니다.",
        warn: "",
      },
    ];
  }

  const allCands = buildLlmCandidates(inf, hw, true, locale);
  const nonMlxCands = allCands.filter((c) => c.fmt !== "mlx");
  const kvBase = inf.kv_mb || 96;
  const mm = inf.mmproj_gb || 0;
  const modelMaxK = inf.max_ctx_k || 128;
  const paramsB = inf.params_b || 14;
  const isMoe = Boolean(inf.is_moe);

  const extCand = nonMlxCands[nonMlxCands.length - 1] || allCands[allCands.length - 1];
  const extCtxK = Math.min(8, modelMaxK);
  const extKvGb = (extCtxK * kvBase * 0.32) / 1024;
  const rawExtEngine = pickBestCustomEngineFor(arch, null, "extreme", isMoe, tax);
  const extPlat: PlatformId =
    rawExtEngine === "basalt" || rawExtEngine === "infernix" || extCand.fmt === "nvfp4_only" ? "blackwell" : "ada";
  const extCompat = getQuantCompatEngines(extCand, arch, inf.role);
  const extPlatCompat = extCompat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(extPlat)));
  const extPool = extPlatCompat.length > 0 ? extPlatCompat : extCompat;
  const extEngine = extPool.includes(rawExtEngine)
    ? rawExtEngine
    : pickBestEngineForQuant(extPool, extPlat, true, tax);
  let extVramReq: number;
  let extRamReq: number;
  let extNvmeSpill = 0;
  if (isMoe) {
    extVramReq = paramsB >= 400 ? 16 : paramsB >= 100 ? 12 : 8;
    const totalExtMem = extCand.wGb + mm + extKvGb + 2.0;
    if (totalExtMem > 240) {
      extRamReq = Math.min(256, Math.max(64, Math.ceil((totalExtMem * 0.45) / 32) * 32));
      extNvmeSpill = Math.max(0, totalExtMem - extVramReq - extRamReq * 0.88);
    } else {
      extRamReq = Math.max(16, Math.ceil((Math.max(0, totalExtMem - extVramReq * 0.7) + 8) / 16) * 16);
    }
  } else {
    extVramReq = Math.max(8, Math.min(12, Math.ceil((extCand.wGb * 0.45 + extKvGb + 1.5) / 2) * 2));
    extRamReq = Math.max(16, Math.ceil((extCand.wGb + extKvGb + 6) / 16) * 16);
  }

  let sweetCand =
    allCands.find((c) => c.id === "nvfp4" || c.id === "mxfp4" || c.id === "q4") ||
    allCands.find((c) => c.bpw >= 4.0) ||
    extCand;
  const sweetCtxK = Math.min(64, modelMaxK);
  const sweetKv = "Q8_0";
  const sweetKvGb = (sweetCtxK * kvBase * 0.55) / 1024;
  const sweetPlat: PlatformId = hw.plat === "cpu" || sweetCand.fmt === "nvfp4_only" ? "blackwell" : hw.plat;
  const rawSweetEngine = pickBestCustomEngineFor(arch, sweetPlat, "sweet", isMoe, tax);
  let sweetTotalMem = sweetCand.wGb + mm + sweetKvGb + 2.5;
  let sweetVramReq: number;
  let sweetRamReq: number;
  let sweetOffload: "full" | "hybrid" = "full";
  if (isMoe && sweetTotalMem > 44) {
    sweetOffload = "hybrid";
    if (sweetCand.fmt === "mxfp4") {
      const q4Alt = allCands.find((c) => c.id === "q4");
      if (q4Alt) {
        sweetCand = q4Alt;
        sweetTotalMem = sweetCand.wGb + mm + sweetKvGb + 2.5;
      }
    }
    sweetVramReq = sweetTotalMem > 220 ? 32 : 24;
    sweetRamReq = Math.max(64, Math.ceil((sweetTotalMem - sweetVramReq * 0.65 + 16) / 32) * 32);
  } else {
    sweetVramReq = Math.max(8, Math.ceil(sweetTotalMem / 4) * 4);
    sweetRamReq = Math.max(32, Math.ceil(sweetVramReq / 16) * 16);
  }
  const sweetCompat = getQuantCompatEngines(sweetCand, arch, inf.role);
  const sweetPlatCompat = sweetCompat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(sweetPlat)));
  const sweetPool = sweetPlatCompat.length > 0 ? sweetPlatCompat : sweetCompat;
  const sweetEngine = sweetPool.includes(rawSweetEngine)
    ? rawSweetEngine
    : pickBestEngineForQuant(sweetPool, sweetPlat, sweetOffload === "hybrid", tax);

  let rigCand = allCands.find((c) => c.id === evNow.quantId) || sweetCand;
  let rigEngine = evNow.eng.primaryId || pickBestCustomEngineFor(arch, hw.plat, "sweet", isMoe, tax);
  let rigOffload: "full" | "hybrid" | "nvme" = evNow.status === "full" ? "full" : "hybrid";
  let rigNvmeSpill = 0;
  let rigKv = evNow.kvQuant && evNow.kvQuant !== "-" ? evNow.kvQuant : "Q8_0";
  let rigCtxK = evNow.ctxInfo && evNow.ctxInfo.effCtxK > 0 ? evNow.ctxInfo.effCtxK : Math.min(Math.round(hw.ctx / 1024), modelMaxK);
  let rigWarn = "";

  if (evNow.status === "over") {
    rigCand = extCand;
    rigEngine = pickBestCustomEngineFor(arch, hw.plat, "extreme", isMoe, tax);
    rigOffload = "hybrid";
    rigKv = "Q4_0";
    rigCtxK = Math.min(8, modelMaxK);
    const rigKvGb = (rigCtxK * kvBase * 0.32) / 1024;
    const needTot = rigCand.wGb + mm + rigKvGb + 1.5;
    if (needTot <= budget.usableTotal) {
      rigWarn = isEn
        ? `Exceeds standard 4-bit, but runnable on your PC via extreme compression (${rigCand.label}) + ${tax.engines[rigEngine]?.name || rigEngine} offload.`
        : `표준 4-bit는 초과하지만, 극한 압축(${rigCand.label}) + ${tax.engines[rigEngine]?.name || rigEngine} 오프로드로 현재 PC에서 구동 가능합니다!`;
    } else {
      rigNvmeSpill = Math.max(0, needTot - budget.usableTotal);
      rigOffload = "nvme";
      rigWarn = isEn
        ? `Exceeds VRAM+RAM (${budget.usableTotal.toFixed(0)}G) by ${rigNvmeSpill.toFixed(0)}G → ultra-slow NVMe SSD streaming only (Strata/Colibri/mmap).`
        : `VRAM+RAM(${budget.usableTotal.toFixed(0)}G)을 ${rigNvmeSpill.toFixed(0)}G 초과 → NVMe SSD 스트리밍(Strata/Colibri/mmap) 시 초저속 체험만 가능.`;
    }
  }
  const rigCompat = getQuantCompatEngines(rigCand, arch, inf.role);
  const rigPlatCompat = rigCompat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(hw.plat)));
  const rigBlocked = rigPlatCompat.length === 0;
  if (!rigBlocked) {
    if (!rigPlatCompat.includes(rigEngine)) {
      rigEngine = pickBestEngineForQuant(rigPlatCompat, hw.plat, rigOffload !== "full", tax);
    }
  } else {
    rigEngine = rigCompat[0] || rigEngine;
    rigWarn = isEn
      ? `${rigCand.label} has no compatible inference engine on ${tPlatform(hw.plat, "en", true)}. Switch platform or try a virtual scenario.`
      : `현재 플랫폼(${tPlatform(hw.plat, "ko", true)})에서 ${rigCand.label} 포맷을 지원하는 엔진이 없습니다. 호환 장비나 가상 시나리오를 선택하세요.`;
  }

  const optCand = nonMlxCands[0] || allCands[0];
  const optCtxK = Math.min(128, modelMaxK);
  const optKv = optCand.fmt === "fp8" || optCand.fmt === "nvfp4" || optCand.fmt === "mxfp4" ? "FP8" : "FP16";
  const optKvGb = (optCtxK * kvBase * kvMultiplier(optKv)) / 1024;
  const rawOptEngine = pickBestCustomEngineFor(arch, "blackwell", "optimal", isMoe, tax);
  const optCompat = getQuantCompatEngines(optCand, arch, inf.role);
  const optPlatCompat = optCompat.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes("blackwell")));
  const optPool = optPlatCompat.length > 0 ? optPlatCompat : optCompat;
  const optEngine = optPool.includes(rawOptEngine)
    ? rawOptEngine
    : pickBestEngineForQuant(optPool, "blackwell", false, tax);
  const optVramReq = Math.max(16, Math.ceil((optCand.wGb + mm + optKvGb + 4) / 16) * 16);
  const optRamReq = Math.max(64, Math.ceil((optVramReq * 1.2) / 64) * 64);

  return [
    {
      id: "extreme", css: "sc-extreme", icon: "🔥",
      title: isEn ? "Extreme Survival Cut" : "똥꼬쇼 최저 구동 컷",
      tag: extNvmeSpill > 0
        ? isEn ? "Extreme Quant + NVMe Streaming" : "극한 압축 + NVMe 스트리밍"
        : isEn ? "Extreme Quant + RAM Offload" : "극한 압축 + RAM 오프로드",
      tagCls: "b-warn",
      engineId: extEngine, quantId: extCand.id, quantLabel: extCand.label, bpw: extCand.bpw, wGb: extCand.wGb,
      kv: "Q4_0", ctx: extCtxK * 1024, vramReq: extVramReq, ramReq: extRamReq, nvmeSpillGb: extNvmeSpill,
      offloadMode: extNvmeSpill > 0 ? "nvme" : "hybrid", specDefault: "none", attnDefault: "auto",
      desc: isEn
        ? `Survival setup using ${tax.engines[extEngine]?.name || extEngine} ultra-compression (${extCand.bpw}bpw) + ${extNvmeSpill > 0 ? "direct NVMe streaming" : "minimum VRAM/RAM offload"} + ${fmtCtxK(extCtxK)} context.`
        : `${tax.engines[extEngine]?.name || extEngine} 기반 초압축(${extCand.bpw}bpw) + ${extNvmeSpill > 0 ? "NVMe 직접 스트리밍" : "최소 VRAM/RAM 오프로드"} + ${fmtCtxK(extCtxK)} 문맥으로 최저 하드웨어에서 돌려보는 생존 컷입니다.`,
      warn:
        extCand.bpw < 3.0
          ? isEn
            ? "⚠️ Sub-3-bit extreme quant: expect degraded coding/reasoning accuracy and higher hallucinations (exploration only)."
            : "⚠️ 3-bit 미만 극한 양자화: 코딩/정밀 추론 정확도 저하 및 환각 증가 주의(체험·탐색 목적 권장)."
          : isEn
            ? "⚠️ Minimum-context (8K) · Q4 KV survival baseline."
            : "⚠️ 최소 문맥(8K)·Q4 KV 기준 생존 컷입니다.",
    },
    {
      id: "sweet", css: "sc-sweet", icon: "⚖️",
      title: isEn ? "Practical Hybrid · 4-bit Floor" : "실용 하이브리드 · 4비트 하한 컷",
      tag: sweetOffload === "hybrid"
        ? isEn ? "Quality-Preserving MoE Offload" : "품질 보존 MoE 오프로드"
        : isEn ? "Single-GPU 4-bit Full Resident" : "단일 GPU 4-bit 풀상주",
      tagCls: "b-nat",
      engineId: sweetEngine, quantId: sweetCand.id, quantLabel: sweetCand.label, bpw: sweetCand.bpw, wGb: sweetCand.wGb,
      kv: sweetKv, ctx: sweetCtxK * 1024, vramReq: sweetVramReq, ramReq: sweetRamReq, nvmeSpillGb: 0,
      offloadMode: sweetOffload, specDefault: arch?.recommendedSpec || "none", attnDefault: arch?.recommendedAttn || "auto",
      desc: isEn
        ? `Recommended sweet-spot keeping ≥4-bit floor quality with ${tax.engines[sweetEngine]?.name || sweetEngine} for best cost-efficiency.`
        : `실전 품질 하한(≥4-bit + 밀집 트렁크 고정밀 상주)을 지키면서 ${tax.engines[sweetEngine]?.name || sweetEngine}로 가격대비 최고 효율을 뽑는 권장 컷입니다.`,
      warn: "",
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
      kv: rigKv, ctx: rigCtxK * 1024, vramReq: budget.vramTotal, ramReq: budget.ramTotal, nvmeSpillGb: rigNvmeSpill,
      offloadMode: rigNvmeSpill > 0 ? "nvme" : rigOffload,
      specDefault: rigOffload === "full" ? arch?.recommendedSpec || "none" : arch?.specSupport?.includes("mtp") ? "mtp" : "none",
      attnDefault: arch?.recommendedAttn || "auto",
      desc: isEn
        ? `Computes quantization, offload, and Roofline estimates live for your selected PC (${budget.effectiveGpuLabel}).`
        : `현재 선택한 PC(${budget.effectiveGpuLabel})에 맞춰 실시간으로 양자화·오프로드·성능을 계산합니다.`,
      warn: rigWarn,
    },
    {
      id: "optimal", css: "sc-optimal", icon: "👑",
      title: isEn ? "Optimal (Lossless Full VRAM)" : "최상 컨디션 (원본 풀 VRAM)",
      tag: isEn ? "Lossless/Native · Zero Offload" : "무손실/네이티브 · 오프로드 0",
      tagCls: "b-ok",
      engineId: optEngine, quantId: optCand.id, quantLabel: optCand.label, bpw: optCand.bpw, wGb: optCand.wGb,
      kv: optKv, ctx: optCtxK * 1024, vramReq: optVramReq, ramReq: optRamReq, nvmeSpillGb: 0,
      offloadMode: "full", specDefault: arch?.recommendedSpec || "none", attnDefault: arch?.recommendedAttn || "fa4",
      desc: isEn
        ? `Top-tier setup running ${optCand.label} fully in VRAM on ${tax.engines[optEngine]?.name || optEngine} with ${fmtCtxK(optCtxK)} context and speculative decoding.`
        : `${tax.engines[optEngine]?.name || optEngine}에서 ${optCand.label} 원본을 전량 VRAM 상주 + ${fmtCtxK(optCtxK)} 장문맥 + 투기적 디코딩으로 최고 처리량을 뽑는 최상위 구성입니다.`,
      warn: "",
    },
  ];
}

export function getQuantQualityInfo(
  bpw: number,
  fmt: string,
  isMoe: boolean | undefined,
  locale: Locale = "ko",
): QuantQualityInfo {
  const isEn = locale === "en";
  if (fmt === "safetensors" || bpw >= 15) {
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
  if (fmt === "safetensors" || fmt === "bf16") byFmt = ["vllm", "sglang", "tensorfold", "llamacpp", "mlx"];
  else if (fmt === "fp8") byFmt = ["vllm", "sglang", "basalt", "infernix", "tensorfold", "strata"];
  else if (fmt === "mxfp4") byFmt = ["vllm", "sglang", "mlx"];
  else if (fmt === "nvfp4" || fmt === "nvfp4_only") byFmt = ["basalt", "infernix", "vllm", "sglang", "tensorfold", "strata", "maya"];
  else if (fmt === "exl") byFmt = ["exl3", "maya", "tensorfold"];
  else if (fmt === "awq") byFmt = ["vllm", "sglang"];
  else if (fmt === "mlx") byFmt = ["mlx"];
  else if (id === "iq1_s") byFmt = ["ik_llama", "strata", "colibri"];
  else if (id === "iq2_xxs" || id === "q2") byFmt = ["strata", "ik_llama", "llamacpp", "maya", "colibri"];
  else if (fmt === "gguf" || fmt === "gguf_fixed") byFmt = ["llamacpp", "ik_llama", "strata", "maya", "colibri"];
  else if (fmt === "safetensors_fixed") byFmt = ["vllm", "sglang", "ik_llama", "llamacpp"];
  else byFmt = ["llamacpp", "ik_llama", "vllm"];

  const archEngs = arch?.customEngines?.length ? arch.customEngines : null;
  if (!archEngs) return byFmt;
  const inter = byFmt.filter((e) => archEngs.includes(e));
  if (fmt === "exl" && !inter.includes("exl3")) inter.unshift("exl3");
  if (fmt === "mlx" && !inter.includes("mlx")) inter.unshift("mlx");
  if (fmt === "mxfp4" && !inter.includes("mlx")) inter.push("mlx");
  if (id === "iq1_s" && !inter.includes("ik_llama")) inter.unshift("ik_llama");
  return inter.length ? inter : byFmt;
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
    const cands = buildLlmCandidates(inf, hw, true, locale);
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
      if (!ids.has("nvfp4") && (maxN === "bf16" || maxN === "fp8")) {
        cands.push({ id: "nvfp4", label: "NVFP4 (Blackwell)", wGb: Math.max(0.3, bf16 * 0.29), fmt: "nvfp4", bpw: 4.5, qRank: 7.7, extreme: false, archNote: "", archPenalty: false });
        ids.add("nvfp4");
      }
      if (!ids.has("exl5") && maxN !== "mxfp4" && maxN !== "nvfp4" && (inf.params_b || 0) >= 9) {
        cands.push({ id: "exl5", label: "EXL3 5.0bpw", wGb: Math.max(0.3, bf16 * 0.34), fmt: "exl", bpw: 5.0, qRank: 7.5, extreme: false, archNote: "", archPenalty: false });
        ids.add("exl5");
      }
    }
    cands.sort((a, b) => b.bpw - a.bpw || b.qRank - a.qRank);
    return cands;
  }
  if (isMediaRole(inf.role)) {
    return [
      { id: "bf16", label: isEn ? "BF16 Native (Lossless)" : "BF16 원본 (무손실)", wGb: bf16, fmt: "bf16", bpw: 16.0, qRank: 10 },
      { id: "gguf_q8", label: "GGUF Q8_0", wGb: bf16 * 0.54, fmt: "gguf", bpw: 8.5, qRank: 8.4 },
      { id: "fp8", label: "FP8 (E4M3FN)", wGb: bf16 * 0.52, fmt: "fp8", bpw: 8.3, qRank: 8.6 },
      { id: "gguf_q5", label: "GGUF Q5_K_M", wGb: bf16 * 0.37, fmt: "gguf", bpw: 5.7, qRank: 7.0 },
      { id: "nvfp4", label: "NVFP4 (Blackwell)", wGb: bf16 * 0.31, fmt: "nvfp4", bpw: 4.5, qRank: 7.8 },
      { id: "gguf_q4", label: "GGUF Q4_K_M (BlockSwap)", wGb: bf16 * 0.31, fmt: "gguf", bpw: 4.7, qRank: 6.2 },
    ];
  }
  return [
    { id: "bf16", label: isEn ? "BF16 / FP16 Native" : "BF16 / FP16 원본", wGb: bf16, fmt: "safetensors", bpw: 16.0, qRank: 10 },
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

/** True intersection of compatible attention kernels (platform ∩ engine ∩ arch; always includes "auto") */
export function getCompatAttnKernels(
  plat: PlatformId,
  engine: EngineSpec,
  arch: ArchFamily | null,
  tax: TaxonomyV3,
): string[] {
  const engSet = new Set(engine.attnKernels || []);
  const archList = arch?.attnKernels || [];
  const archSet = archList.length > 0 ? new Set(archList) : null;
  const out: string[] = ["auto"];
  for (const ak of Object.values(tax.attentionKernels)) {
    if (ak.id === "auto") continue;
    if (!ak.platforms.includes(plat)) continue;
    if (!engSet.has(ak.id)) continue;
    if (archSet && !archSet.has(ak.id)) continue;
    out.push(ak.id);
  }
  return out;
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
  const arch = getArchFamily(row, tax);
  const useCurrent = opts?.mode === "current" && Boolean(opts.currentCfg);
  const evalHw = useCurrent && opts?.currentCfg ? opts.currentCfg.simHw : hw;
  const budget = getHwBudget(evalHw, effLocale);
  const quants = buildAllModelQuants(row, evalHw, effLocale);
  const isLlm = isLlmRole(inf.role);
  const kvBase = inf.kv_mb || 96;
  const mm = inf.mmproj_gb || 0;
  const act = 0.7 + Math.min(3.5, (inf.active_b || 8) * 0.045);
  const modelMaxK = inf.max_ctx_k || 128;

  return quants.map((cand) => {
    const compatEngines = getQuantCompatEngines(cand, arch, inf.role);
    const baseMem = cand.wGb + mm + act;
    const isOffloadOnRig = budget.isCpuOnly || baseMem > budget.usableVram * 0.96;
    const platCompat = compatEngines.filter((eid) => tax.engines[eid]?.platforms.includes(evalHw.plat));
    const anyPlatEngine = platCompat.length > 0;
    const effectivePool = anyPlatEngine ? platCompat : compatEngines;
    const bestEngineId =
      useCurrent && opts?.currentCfg && effectivePool.includes(opts.currentCfg.engineId)
        ? opts.currentCfg.engineId
        : pickBestEngineForQuant(compatEngines, evalHw.plat, isOffloadOnRig, tax);
    const bestEng = tax.engines[bestEngineId] || tax.engines.llamacpp;

    const hwWarn = getQuantHwWarning(cand, evalHw, effLocale);

    const ctxCapV = isLlm ? computeCtxCap(budget.usableVram - baseMem, kvBase, modelMaxK) : null;
    const ctxCapT = isLlm ? computeCtxCap(budget.usableTotal - baseMem, kvBase, modelMaxK) : null;

    const curKv = useCurrent && opts?.currentCfg && bestEng.kvTypes.includes(opts.currentCfg.kv) ? opts.currentCfg.kv : null;
    const kvPick =
      curKv ||
      (bestEng.kvTypes.includes("Q8_0")
        ? "Q8_0"
        : bestEng.kvTypes.includes("INT8")
          ? "INT8"
          : bestEng.kvTypes.includes("FP8")
            ? "FP8"
            : "FP16");
    const reqPromptLen = Math.min(wbState.wbPromptLen || opts?.currentCfg?.promptLen || 8192, Math.max(512, modelMaxK * 1024));
    const reqCtx = useCurrent && opts?.currentCfg
      ? Math.min(modelMaxK * 1024, Math.max(opts.currentCfg.ctx, reqPromptLen))
      : Math.min(modelMaxK * 1024, Math.max(evalHw.ctx || 32768, reqPromptLen));
    const promptKvGb = isLlm ? ((reqPromptLen / 1024) * kvBase * kvMultiplier(kvPick)) / 1024 : 0;

    let fitStatus: QuantMatrixRow["fitStatus"] = "over";
    let fitLabel = isEn ? "🔴 Over Memory" : "🔴 메모리 초과";
    if (!anyPlatEngine) {
      // Block ANY format with zero platform-compatible engines (not just mlx/exl)
      fitStatus = "blocked";
      fitLabel = isEn ? "⛔ Platform Unsupported" : "⛔ 플랫폼 미지원";
    } else if (isLlm && ctxCapV && ctxCapT) {
      const fitsPromptVram = !budget.isCpuOnly && baseMem + promptKvGb <= budget.usableVram;
      const fitsPromptTot = baseMem + promptKvGb <= budget.usableTotal;
      if (useCurrent ? fitsPromptVram : !budget.isCpuOnly && ctxCapV.maxQ4K >= 4) {
        fitStatus = "full";
        fitLabel = budget.isUnified
          ? isEn ? "🟢 Unified Full" : "🟢 통합 풀상주"
          : isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM";
      } else if (!budget.isUnified && bestEng.supportsOffload && (useCurrent ? fitsPromptTot : ctxCapT.maxQ4K >= 4)) {
        fitStatus = "hybrid";
        fitLabel = budget.isCpuOnly
          ? "🟡 CPU+RAM"
          : inf.is_moe
            ? isEn ? "🟡 MoE Offload" : "🟡 MoE 오프로드"
            : isEn ? "🟡 RAM Offload" : "🟡 RAM 오프로드";
      } else if (!budget.isUnified && bestEng.supportsNvme) {
        fitStatus = "nvme";
        fitLabel = isEn ? "🟠 NVMe Streaming" : "🟠 NVMe 스트리밍";
      } else {
        fitStatus = "over";
        fitLabel = isEn ? "🔴 Over Memory" : "🔴 메모리 초과";
      }
    } else if (isMediaRole(inf.role)) {
      const isVid = inf.role === "vid_dit" || inf.role === "vid_avatar" || inf.role === "world_model";
      const peak = cand.wGb + (isVid ? 4.5 : 2.5);
      if (!budget.isCpuOnly && peak <= budget.usableVram) {
        fitStatus = "full";
        fitLabel = budget.isUnified
          ? isEn ? "🟢 Unified Full" : "🟢 통합 풀상주"
          : isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM";
      } else if (!budget.isCpuOnly && budget.usableVram >= 8 && budget.usableVram + budget.usableRam >= cand.wGb + (inf.te_gb || 0) * 0.5 + 4) {
        fitStatus = "hybrid";
        fitLabel = "🟡 BlockSwap";
      } else {
        fitStatus = "over";
        fitLabel = isEn ? "🔴 Low VRAM" : "🔴 VRAM 부족";
      }
    } else {
      // Non-LLM & non-Media (RAG / Audio / 3D / Vision / Bio)
      const need = cand.wGb + 1.5;
      if (!budget.isCpuOnly && need <= budget.usableVram) {
        fitStatus = "full";
        fitLabel = budget.isUnified
          ? isEn ? "🟢 Unified Full" : "🟢 통합 풀상주"
          : isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM";
      } else if (!budget.isUnified && need <= budget.usableTotal) {
        fitStatus = "hybrid";
        fitLabel = budget.isCpuOnly
          ? "🟡 CPU+RAM"
          : isEn ? "🟡 RAM Offload" : "🟡 RAM 오프로드";
      } else {
        fitStatus = "over";
        fitLabel = isEn ? "🔴 Over Memory" : "🔴 메모리 초과";
      }
    }

    const archSpecs = new Set(arch?.specSupport || ["none"]);
    const engSpecs = new Set(bestEng.specMethods || ["none"]);
    const compatSpecs = [...archSpecs].filter((s) => s !== "none" && engSpecs.has(s));
    const prefSpec = useCurrent ? opts?.currentCfg?.specId : wbState.wbSpec;
    const specPick =
      prefSpec && (prefSpec === "none" || (archSpecs.has(prefSpec) && engSpecs.has(prefSpec)))
        ? prefSpec
        : fitStatus === "full" && arch?.recommendedSpec && engSpecs.has(arch.recommendedSpec)
          ? arch.recommendedSpec
          : "none";
    const compatAttns = getCompatAttnKernels(evalHw.plat, bestEng, arch, tax).filter((a) => a !== "auto");
    const prefAttn = useCurrent ? opts?.currentCfg?.attnId : undefined;
    const attnPick = prefAttn && compatAttns.includes(prefAttn) ? prefAttn : compatAttns[0] || "auto";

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
              specId: specPick,
              attnId: attnPick,
              promptLen: reqPromptLen,
              simHw: evalHw,
              arch,
            },
            tax,
            effLocale,
          );

    return {
      cand,
      quality: getQuantQualityInfo(cand.bpw, cand.fmt, inf.is_moe, effLocale),
      compatEngines,
      bestEngineId,
      bestEng,
      fitStatus,
      fitLabel,
      ctxCap: fitStatus === "full" ? ctxCapV : ctxCapT,
      compatSpecs,
      compatAttns,
      perf,
      hf: getQuantHfSearchInfo(row, cand, effLocale),
      hwWarn,
    };
  });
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
  const arch = getArchFamily(row, tax);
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
  const promptLen = Math.min(wbState.wbPromptLen || 8192, Math.max(512, modelMaxTokens));
  const ctx = Math.min(modelMaxTokens, Math.max(activeSc.ctx || hw.ctx || 32768, promptLen));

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
      const gpus = isSweetUnified ? 1 : activeSc.vramReq > 96 ? Math.ceil(activeSc.vramReq / 96) : 1;
      const perGpu = isSweetUnified ? Math.max(activeSc.ramReq, Math.ceil(activeSc.vramReq / 0.78 / 16) * 16) : gpus > 1 ? 96 : activeSc.vramReq;
      const sweetRam = isSweetUnified ? perGpu : activeSc.ramReq;
      simHw = { plat: sweetPlat, vram: perGpu, gpus, ram: sweetRam, ctx: ctx || 65536, mode: "balanced" };
      simLabel = isSweetUnified
        ? isEn
          ? `Practical Virtual Spec (Unified ${fmtRam(sweetRam)})`
          : `실용 컷 가상 스펙 (통합 메모리 ${fmtRam(sweetRam)})`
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
      simLabel = isEn
        ? `Optimal Virtual Spec (${gpus > 1 ? `${gpus}×` : ""}${perGpu}G Blackwell/B200 · ${gpus * perGpu}G VRAM)`
        : `최상 컷 가상 스펙 (${gpus > 1 ? `${gpus}×` : ""}${perGpu}G Blackwell/B200 · 총 ${gpus * perGpu}G VRAM)`;
    }
  }

  const simBudget = getHwBudget(simHw, locale);
  const needsOffload = simBudget.isCpuOnly || quantObj.wGb + (inf.mmproj_gb || 0) + 1.5 > simBudget.usableVram;
  const platCompatEngines = quantCompatEngines.filter((eid) => Boolean(tax.engines[eid]?.platforms.includes(simHw.plat)));
  const engineBlocked = platCompatEngines.length === 0;
  const effectiveCompatEngines = engineBlocked ? [] : platCompatEngines;
  let engineId = rawEngId;
  if (engineBlocked) {
    // Preserve placeholder reference for type compatibility while explicitly signaling engineBlocked=true
    engineId = quantCompatEngines[0] || rawEngId || "llamacpp";
  } else if (!effectiveCompatEngines.includes(engineId)) {
    engineId = pickBestEngineForQuant(effectiveCompatEngines, simHw.plat, needsOffload, tax);
  }
  const engine = tax.engines[engineId] || tax.engines.llamacpp;
  const engineBlockedReason = engineBlocked
    ? isEn
      ? `${quantObj.label} (${quantObj.fmt}) has no compatible inference engine on ${tPlatform(simHw.plat, "en", true)}. Switch quantization format or hardware platform.`
      : `${quantObj.label} (${quantObj.fmt}) 포맷은 현재 플랫폼(${tPlatform(simHw.plat, "ko", true)})에서 지원하는 추론 엔진이 없습니다. 양자화 포맷 또는 장비를 변경하세요.`
    : undefined;

  const engKvTypes = engine.kvTypes.length ? engine.kvTypes : ["FP16", "Q8_0"];
  let kv = wbState.wbKv || activeSc.kv || engKvTypes[0];
  if (!engKvTypes.includes(kv)) {
    kv = engKvTypes.includes("Q8_0") ? "Q8_0" : engKvTypes.includes("INT8") ? "INT8" : engKvTypes.includes("FP8") ? "FP8" : engKvTypes[0];
  }

  const archSpecs = new Set(arch?.specSupport || ["none"]);
  const engSpecs = new Set(engine.specMethods || ["none"]);
  let specId = wbState.wbSpec !== null ? wbState.wbSpec : activeSc.specDefault;
  if (specId && specId !== "none" && (!archSpecs.has(specId) || !engSpecs.has(specId))) {
    specId = "none";
  }

  const compatAttnKernels = getCompatAttnKernels(simHw.plat, engine, arch, tax);
  const requestedAttn = wbState.wbAttn && wbState.wbAttn !== "auto" ? wbState.wbAttn : activeSc.attnDefault || "auto";
  let attnId = requestedAttn;
  let attnAutoAdjusted = false;
  if (attnId !== "auto" && !compatAttnKernels.includes(attnId)) {
    attnId = compatAttnKernels.find((a) => a !== "auto") || "auto";
    attnAutoAdjusted = true;
  }

  return {
    scenarios,
    scenario: activeSc,
    engineId,
    engine,
    engineBlocked,
    engineBlockedReason,
    quant: quantObj,
    quantQuality: getQuantQualityInfo(quantObj.bpw, quantObj.fmt, inf.is_moe, locale),
    quantCompatEngines: effectiveCompatEngines,
    compatAttnKernels,
    attnAutoAdjusted,
    quantHf: getQuantHfSearchInfo(row, quantObj, locale),
    quantWarn: getQuantHwWarning(quantObj, simHw, locale),
    allCands,
    kv,
    ctx,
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
    b.ev.rankScore - a.ev.rankScore || (b.r.inf.params_b || 0) - (a.r.inf.params_b || 0);
  const byFastFull = (a: Entry, b: Entry) => {
    const af = a.ev.status === "full" ? 1 : 0;
    const bf = b.ev.status === "full" ? 1 : 0;
    if (af !== bf) return bf - af;
    return b.ev.rankScore - a.ev.rankScore || (a.r.inf.active_b || 0) - (b.r.inf.active_b || 0);
  };
  const byMaxSmart = (a: Entry, b: Entry) =>
    (b.r.inf.params_b || 0) - (a.r.inf.params_b || 0) || b.ev.rankScore - a.ev.rankScore;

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
