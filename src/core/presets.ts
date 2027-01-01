/* Hardware Presets (100% mouse-click, zero hardware probing) & Pure Formatters */
import { formatMacHwLabel, MAC_CHIP_BY_ID } from "./appleSilicon";
import { getModSearchAliases, tPlatform, tRole } from "./i18n";
import type {
  ArchFamily,
  CatalogRow,
  EngineSpec,
  HwBudget,
  HwPreset,
  HwSpec,
  InferenceMeta,
  Locale,
  ModeId,
  PlatformId,
  PlatformInfo,
  SavedStoragePlan,
  StoragePlanExportV1,
  TaxonomyV3,
} from "./types";

export const HW_PRESETS: HwPreset[] = [
  // Tier 1: 데스크톱 · 컨슈머
  { id: "rtx12", grp: "desktop", label: "RTX 3060/4070 12G", sub: "12G · RAM 32G", hw: { plat: "ada", vram: 12, gpus: 1, ram: 32, ctx: 16384, mode: "balanced" } },
  { id: "rtx16", grp: "desktop", label: "RTX 4060 Ti 16G", sub: "16G · RAM 32G", hw: { plat: "ada", vram: 16, gpus: 1, ram: 32, ctx: 32768, mode: "balanced" } },
  { id: "rtx24", grp: "desktop", label: "RTX 3090/4090 24G", sub: "24G · RAM 64G", hw: { plat: "ada", vram: 24, gpus: 1, ram: 64, ctx: 32768, mode: "balanced" } },
  { id: "rtx5090", grp: "desktop", label: "RTX 5090 32G", sub: "Blackwell · RAM 128G", hw: { plat: "blackwell", vram: 32, gpus: 1, ram: 128, ctx: 32768, mode: "balanced" } },
  { id: "dual48", grp: "desktop", label: "2×3090/4090 (48G)", sub: "24G×2 · RAM 128G", hw: { plat: "ampere", vram: 24, gpus: 2, ram: 128, ctx: 32768, mode: "balanced" } },
  { id: "dual64", grp: "desktop", label: "2×5090 (64G)", sub: "Blackwell×2 · RAM 256G", hw: { plat: "blackwell", vram: 32, gpus: 2, ram: 256, ctx: 65536, mode: "balanced" } },
  { id: "quad96", grp: "desktop", label: "4×3090/4090 (96G)", sub: "24G×4 · RAM 256G", hw: { plat: "ampere", vram: 24, gpus: 4, ram: 256, ctx: 65536, mode: "balanced" } },
  { id: "quad5090", grp: "desktop", label: "4×5090 (128G)", sub: "Blackwell×4 · RAM 512G", hw: { plat: "blackwell", vram: 32, gpus: 4, ram: 512, ctx: 65536, mode: "balanced" } },
  { id: "rx7900xtx", grp: "desktop", label: "RX 7900 XTX 24G", sub: "AMD GPU · ROCm/Vulkan", hw: { plat: "amd_gpu", vram: 24, gpus: 1, ram: 64, ctx: 32768, mode: "balanced" } },
  // Tier 2: 워크스테이션 · 4·8-way · 풀뱅 서버
  { id: "pro96", grp: "server", label: "RTX PRO 6000 96G", sub: "Blackwell 96G · RAM 256G", hw: { plat: "blackwell", vram: 96, gpus: 1, ram: 256, ctx: 65536, mode: "balanced" } },
  { id: "mi300x", grp: "server", label: "AMD MI300X 192G", sub: "AMD ROCm 192G · RAM 512G", hw: { plat: "amd_gpu", vram: 192, gpus: 1, ram: 512, ctx: 65536, mode: "balanced" } },
  { id: "a100x2", grp: "server", label: "2×A100 80G (160G)", sub: "80G×2 · RAM 512G", hw: { plat: "ampere", vram: 80, gpus: 2, ram: 512, ctx: 65536, mode: "balanced" } },
  { id: "pro96x2", grp: "server", label: "2×PRO 6000 (192G)", sub: "Blackwell×2 · RAM 512G", hw: { plat: "blackwell", vram: 96, gpus: 2, ram: 512, ctx: 65536, mode: "balanced" } },
  { id: "a100x4", grp: "server", label: "4×A100 80G (320G)", sub: "80G×4 · RAM 512G", hw: { plat: "ampere", vram: 80, gpus: 4, ram: 512, ctx: 65536, mode: "balanced" } },
  { id: "a100x4_1t", grp: "server", label: "4×A100 80G + 풀뱅 1TB", sub: "320G VRAM · RAM 1TB", hw: { plat: "ampere", vram: 80, gpus: 4, ram: 1024, ctx: 65536, mode: "balanced" } },
  { id: "pro96x4", grp: "server", label: "4×PRO 6000 (384G)", sub: "Blackwell×4 · 풀뱅 1TB", hw: { plat: "blackwell", vram: 96, gpus: 4, ram: 1024, ctx: 131072, mode: "balanced" } },
  { id: "h100x8", grp: "server", label: "8×A100/H100 (640G)", sub: "80G×8 · 풀뱅 1.5TB", hw: { plat: "ada", vram: 80, gpus: 8, ram: 1536, ctx: 131072, mode: "balanced" } },
  { id: "h200x8", grp: "server", label: "8×H200/B200 (1.1TB+)", sub: "141G×8 · 풀뱅 2TB", hw: { plat: "blackwell", vram: 141, gpus: 8, ram: 2048, ctx: 131072, mode: "balanced" } },
  { id: "epyc_5090", grp: "server", label: "5090 32G + 풀뱅 1TB", sub: "초대형 MoE 오프로드", hw: { plat: "blackwell", vram: 32, gpus: 1, ram: 1024, ctx: 65536, mode: "quality" } },
  { id: "epyc_cpu2t", grp: "server", label: "EPYC 풀뱅 2TB (CPU)", sub: "무GPU 초거대 MoE 서버", hw: { plat: "cpu", vram: 0, gpus: 1, ram: 2048, ctx: 32768, mode: "balanced" } },
  // Tier 3: NVIDIA · AMD 통합메모리(UMA) · CPU
  { id: "dgx_spark", grp: "unified", label: "DGX Spark 128G", sub: "GB10 UMA · 273 GB/s · Linux", hw: { plat: "nvidia_uma", vram: 128, gpus: 1, ram: 128, ctx: 65536, mode: "balanced", profile: "dgx_spark" } },
  { id: "dgx_spark_x2", grp: "unified", label: "2×DGX Spark (256G)", sub: "GB10×2 · ConnectX-7 RDMA", hw: { plat: "nvidia_uma", vram: 128, gpus: 2, ram: 256, ctx: 131072, mode: "balanced", profile: "dgx_spark_x2" } },
  { id: "dgx_spark_x4", grp: "unified", label: "4×DGX Spark (512G)", sub: "GB10×4 · ConnectX-7 스위치", hw: { plat: "nvidia_uma", vram: 128, gpus: 4, ram: 512, ctx: 131072, mode: "balanced", profile: "dgx_spark_x4" } },
  { id: "dgx_spark_x8", grp: "unified", label: "8×DGX Spark (1TB)", sub: "GB10×8 · 최대 클러스터", hw: { plat: "nvidia_uma", vram: 128, gpus: 8, ram: 1024, ctx: 131072, mode: "balanced", profile: "dgx_spark_x8" } },
  { id: "rtx_spark64", grp: "unified", label: "RTX Spark 64G", sub: "N1X UMA · 300 GB/s · Win ARM", hw: { plat: "nvidia_uma", vram: 64, gpus: 1, ram: 64, ctx: 32768, mode: "balanced", profile: "rtx_spark64" } },
  { id: "rtx_spark128", grp: "unified", label: "RTX Spark 128G", sub: "N1X UMA · 300 GB/s · Win ARM", hw: { plat: "nvidia_uma", vram: 128, gpus: 1, ram: 128, ctx: 65536, mode: "balanced", profile: "rtx_spark128" } },
  { id: "jetson_thor", grp: "unified", label: "Jetson Thor 128G", sub: "Blackwell T5000 · 273 GB/s", hw: { plat: "nvidia_uma", vram: 128, gpus: 1, ram: 128, ctx: 65536, mode: "balanced", profile: "jetson_thor" } },
  { id: "strix64", grp: "unified", label: "Strix Halo 64G", sub: "AMD 통합 · 256 GB/s", hw: { plat: "amd_apu", vram: 64, gpus: 1, ram: 64, ctx: 32768, mode: "balanced" } },
  { id: "strix128", grp: "unified", label: "Strix Halo 128G", sub: "AMD 통합 · 256 GB/s", hw: { plat: "amd_apu", vram: 128, gpus: 1, ram: 128, ctx: 32768, mode: "balanced" } },
  { id: "cpu128", grp: "unified", label: "CPU + RAM 128G", sub: "GPU 없음 · 오프로드", hw: { plat: "cpu", vram: 0, gpus: 1, ram: 128, ctx: 16384, mode: "balanced" } },
  // Tier 4: Apple Silicon 통합메모리 (Mac UMA · Thunderbolt 5 최대 4노드 클러스터)
  { id: "mac24", grp: "apple", label: "Mac 24G", sub: "M4/M5 기본 · MLX", hw: { plat: "apple", vram: 24, gpus: 1, ram: 24, ctx: 16384, mode: "balanced" } },
  { id: "mac36", grp: "apple", label: "Mac 36G", sub: "Pro/Max 통합 · MLX", hw: { plat: "apple", vram: 36, gpus: 1, ram: 36, ctx: 32768, mode: "balanced" } },
  { id: "mac48", grp: "apple", label: "Mac 48G", sub: "M4/M5 Pro · MLX", hw: { plat: "apple", vram: 48, gpus: 1, ram: 48, ctx: 32768, mode: "balanced" } },
  { id: "mac64", grp: "apple", label: "Mac 64G", sub: "Max 통합 · MLX", hw: { plat: "apple", vram: 64, gpus: 1, ram: 64, ctx: 32768, mode: "balanced" } },
  { id: "mac96", grp: "apple", label: "Mac 96G", sub: "Max 통합 · MLX", hw: { plat: "apple", vram: 96, gpus: 1, ram: 96, ctx: 65536, mode: "balanced" } },
  { id: "mac128", grp: "apple", label: "Mac 128G", sub: "M4/M5 Max · MLX", hw: { plat: "apple", vram: 128, gpus: 1, ram: 128, ctx: 65536, mode: "balanced" } },
  { id: "mac192", grp: "apple", label: "Mac 192G", sub: "Studio Ultra · MLX", hw: { plat: "apple", vram: 192, gpus: 1, ram: 192, ctx: 65536, mode: "balanced" } },
  { id: "mac256", grp: "apple", label: "Mac 256G", sub: "M3/M5 Ultra · MLX", hw: { plat: "apple", vram: 256, gpus: 1, ram: 256, ctx: 65536, mode: "balanced" } },
  { id: "mac512", grp: "apple", label: "Mac 512G", sub: "M3/M5 Ultra · 초대형MoE", hw: { plat: "apple", vram: 512, gpus: 1, ram: 512, ctx: 65536, mode: "balanced" } },
  { id: "mac_tb_256", grp: "apple", label: "2×Mac 128G (256G)", sub: "TB5 RDMA×2 · MLX JACCL", hw: { plat: "apple", vram: 128, gpus: 2, ram: 256, ctx: 131072, mode: "balanced", profile: "mac_tb_256" } },
  { id: "mac_tb_512", grp: "apple", label: "4×Mac 128G (512G)", sub: "TB5 풀메시×4 · MLX JACCL", hw: { plat: "apple", vram: 128, gpus: 4, ram: 512, ctx: 131072, mode: "balanced", profile: "mac_tb_512" } },
  { id: "mac_tb_1t", grp: "apple", label: "2×Mac 512G (1TB)", sub: "Ultra TB5×2 · MLX JACCL", hw: { plat: "apple", vram: 512, gpus: 2, ram: 1024, ctx: 131072, mode: "balanced", profile: "mac_tb_1t" } },
  { id: "mac_tb_2t", grp: "apple", label: "4×Mac 512G (2TB)", sub: "Ultra TB5×4 · 최대 클러스터", hw: { plat: "apple", vram: 512, gpus: 4, ram: 2048, ctx: 131072, mode: "balanced", profile: "mac_tb_2t" } },
];

export const HW_PRESET_BY_ID: Record<string, HwPreset> = Object.fromEntries(HW_PRESETS.map((p) => [p.id, p]));

export const PRESET_GROUPS = [
  { id: "desktop" as const, label: "🖥️ 데스크톱·컨슈머" },
  { id: "server" as const, label: "🏢 4·8-way · 풀뱅 서버" },
  { id: "unified" as const, label: "⚡ Spark · Strix · CPU" },
  { id: "apple" as const, label: "🍎 Apple Silicon (Mac·TB5)" },
];

export const PLATFORMS: PlatformInfo[] = [
  { id: "blackwell", label: "NVIDIA 50xx / PRO 6000 / B200 (Blackwell)", short: "NVIDIA Blackwell (FP4/FP8)", unified: false, cpuOnly: false },
  { id: "ada", label: "NVIDIA 40xx / H100·H200 (Ada·Hopper)", short: "NVIDIA Ada/Hopper (FP8)", unified: false, cpuOnly: false },
  { id: "ampere", label: "NVIDIA 30xx / A100 (Ampere)", short: "NVIDIA Ampere/A100 (BF16)", unified: false, cpuOnly: false },
  { id: "nvidia_uma", label: "NVIDIA Blackwell UMA (DGX·RTX Spark / Jetson Thor)", short: "NVIDIA UMA (Spark·Thor)", unified: true, cpuOnly: false },
  { id: "apple", label: "Apple Silicon (통합 · MLX)", short: "Apple Silicon (MLX)", unified: true, cpuOnly: false },
  { id: "amd_gpu", label: "AMD GPU / MI300X (ROCm·Vulkan)", short: "AMD GPU (ROCm/Vulkan)", unified: false, cpuOnly: false },
  { id: "amd_apu", label: "AMD APU 통합 (Strix Halo)", short: "AMD 통합 APU", unified: true, cpuOnly: false },
  { id: "cpu", label: "CPU + 풀뱅 RAM 전용 (EPYC/Xeon)", short: "CPU + RAM 전용", unified: false, cpuOnly: true },
];

export const PLAT_BY_ID: Record<PlatformId, PlatformInfo> = Object.fromEntries(
  PLATFORMS.map((p) => [p.id, p]),
) as Record<PlatformId, PlatformInfo>;

export function isBlackwellClass(plat: PlatformId): boolean {
  return plat === "blackwell" || plat === "nvidia_uma";
}

export function isCudaPlat(plat: PlatformId): boolean {
  return plat === "blackwell" || plat === "ada" || plat === "ampere" || plat === "nvidia_uma";
}

export const VRAM_OPTS = [8, 12, 16, 24, 32, 48, 80, 96, 141, 192] as const;
export const GPU_CNT_OPTS = [1, 2, 4, 8] as const;
export const RAM_OPTS = [8, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048, 3072] as const;

export const CTX_OPTS = [
  { v: 8192, label: "8K (가벼움)" },
  { v: 16384, label: "16K" },
  { v: 32768, label: "32K (표준)" },
  { v: 65536, label: "64K (코딩/장문)" },
  { v: 131072, label: "128K (에이전트)" },
  { v: 262144, label: "256K (대용량)" },
  { v: 524288, label: "512K (워크스테이션)" },
  { v: 1048576, label: "1M (초장문)" },
] as const;

export const PROMPT_LEN_OPTS = [
  { v: 512, label: "512" },
  { v: 2048, label: "2K" },
  { v: 8192, label: "8K" },
  { v: 16384, label: "16K" },
  { v: 32768, label: "32K" },
  { v: 65536, label: "64K" },
  { v: 131072, label: "128K" },
  { v: 262144, label: "256K" },
  { v: 524288, label: "512K" },
  { v: 1048576, label: "1M" },
] as const;

export const MODE_OPTS: { id: ModeId; label: string }[] = [
  { id: "balanced", label: "⚖️ 균형 (권장)" },
  { id: "speed", label: "⚡ 풀VRAM 고속" },
  { id: "quality", label: "🧠 최대 품질·오프로드" },
];

export const DOMAIN_OPTS = [
  { id: "all", label: "전체" },
  { id: "general", label: "🧠 범용·VLM·확산" },
  { id: "coding", label: "💻 코딩·에이전트" },
  { id: "uncensored", label: "🔓 무검열·RP" },
  { id: "cyber", label: "🛡️ 보안·Cyber" },
  { id: "rag", label: "🔎 RAG" },
  { id: "ocr", label: "📄 전용 OCR" },
  { id: "gui", label: "🖱️ GUI·CUA" },
  { id: "image", label: "🎨 이미지" },
  { id: "video", label: "🎬 영상" },
  { id: "3d", label: "🧊 3D·비전·월드" },
  { id: "audio", label: "🎙️ 음성·음악" },
  { id: "science", label: "🧬 수학·과학·VLA" },
] as const;

export const DEFAULT_HW: HwSpec = {
  plat: "ada",
  vram: 24,
  gpus: 1,
  ram: 64,
  ctx: 32768,
  mode: "balanced",
};

const LLM_ROLES = new Set(["llm_dense", "llm_moe", "llm_dllm", "vlm_ocr", "vlm_gui", "vla_robot", "math_prover"]);
const MEDIA_ROLES = new Set(["img_dit", "vid_dit", "vid_avatar", "vid_sr", "world_model"]);
const RAG_ROLES = new Set(["rag_embed", "rag_rerank"]);
const AUDIO_ROLES = new Set([
  "audio_asr",
  "audio_music",
  "audio_omni",
  "audio_s2s",
  "audio_sep",
  "audio_sfx",
  "audio_tts",
  "audio_vc",
]);

export function isLlmRole(role: string | undefined | null): boolean {
  return Boolean(role && LLM_ROLES.has(role));
}

export function isMediaRole(role: string | undefined | null): boolean {
  return Boolean(role && MEDIA_ROLES.has(role));
}

export function isRagRole(role: string | undefined | null): boolean {
  return Boolean(role && RAG_ROLES.has(role));
}

export function isAudioRole(role: string | undefined | null): boolean {
  return Boolean(role && AUDIO_ROLES.has(role));
}

/** Full-VRAM fit headroom (GB) shared by evaluateAudioOrRag, buildQuantMatrix, and needsRagMultiNodeSplit */
export const NON_LLM_FULL_HEADROOM_GB = 1.5;

/** Non-LLM/non-Media working buffer (GB) reserved inside usableVram when hosted on GPU */
export function getNonLlmWorkBufGb(role: string | undefined | null): number {
  if (isRagRole(role)) return 0.5;
  if (isAudioRole(role)) return 0.6;
  return 0.8;
}

/** Minimum weight headroom above workBufGb (0.1 MB) to avoid IEEE-754 boundary noise (e.g. 1.8 - 1.2 > 0.6) */
export const NON_LLM_GPU_MIN_WEIGHT_GB = 1e-4;

/** Non-LLM/non-Media GPU placement requires strictly more than workBufGb + 1e-4 GB (1e-9 rounded for decimal parity) */
export function canHostNonLlmOnGpu(budget: HwBudget, role: string | undefined | null): boolean {
  const cleanHeadroom = Math.round((budget.usableVram - getNonLlmWorkBufGb(role)) * 1e9) / 1e9;
  return !budget.isCpuOnly && cleanHeadroom > NON_LLM_GPU_MIN_WEIGHT_GB;
}

/** Effective total usable memory for non-LLM/non-Media fit checks (excludes unusable VRAM on CPU fallback) */
export function getNonLlmUsableTotalGb(budget: HwBudget, role: string | undefined | null): number {
  if (budget.isUnified) return budget.usableVram;
  return canHostNonLlmOnGpu(budget, role) ? budget.usableTotal : budget.usableRam;
}

/** Shared Media DiT/TE memory placement & fit thresholds */
export const MEDIA_TE_EFF_RATIO = 0.55;

export function getMediaActGb(role: string | undefined | null): number {
  return role === "vid_dit" || role === "vid_avatar" || role === "world_model" ? 4.5 : 2.5;
}

export function getMediaMinSwapVramGb(wGb: number, actGb: number): number {
  return Math.max(8, Math.min(12, wGb * 0.45 + actGb));
}

/** IEEE-754 float-noise guard (1e-9 GB), distinct from physical spill tolerance (1e-4 GB) */
export const MEDIA_SWAP_VRAM_EPS_GB = 1e-9;

export function getMediaSwapVramDeficitGb(usableVramGb: number, minSwapVramGb: number): number {
  const diff = minSwapVramGb - usableVramGb;
  return diff > MEDIA_SWAP_VRAM_EPS_GB ? diff : 0;
}

function getCeil6MinDisplay(minGb: number): { minCeil6: number; minDec: number } {
  const minCeil6 = Math.ceil(minGb * 1e6 - 1e-12) / 1e6;
  let minDec = 1;
  for (let d = 1; d <= 6; d++) {
    const scale = 10 ** d;
    if (Math.abs(Math.round(minCeil6 * scale) - minCeil6 * scale) < 1e-6) {
      minDec = d;
      break;
    }
  }
  return { minCeil6, minDec };
}

/** Format actual vs minimum VRAM pair starting at minGb's exact ceiling precision (1..6 decimals) so displayed minimum is never rounded down below minGb and sub-0.001G shortfalls never render as equal numbers */
export function fmtVramComparePair(actualGb: number, minGb: number, unit = "G"): [string, string] {
  const { minCeil6, minDec } = getCeil6MinDisplay(minGb);
  for (let dec = minDec; dec <= 6; dec++) {
    const a = actualGb.toFixed(dec);
    const b = minCeil6.toFixed(dec);
    if (a !== b) return [`${a}${unit}`, `${b}${unit}`];
  }
  return [`${actualGb.toFixed(6)}${unit}`, `${minCeil6.toFixed(6)}${unit}`];
}

/** Safe BlockSwap minimum VRAM shortfall formatter — applies identical exact-ceiling minimum rule whether inequality is shown or omitted */
export function fmtVramShortfallInfo(
  actualGb: number,
  minGb: number,
  deficitGb: number,
  unit = "G",
): { distinct: boolean; actualTxt: string; minTxt: string; deficitTxt: string } {
  const { minCeil6, minDec } = getCeil6MinDisplay(minGb);
  const [actualTxt, minTxt] = fmtVramComparePair(actualGb, minGb, unit);
  const distinct = actualTxt !== minTxt;
  const deficitTxt = fmtSpillDecimal(deficitGb, unit);
  return {
    distinct,
    actualTxt,
    minTxt: distinct ? minTxt : `${minCeil6.toFixed(minDec)}${unit}`,
    deficitTxt,
  };
}

/** Smallest catalog media quantization weight ratio (GGUF Q4_K_M / NVFP4 = 0.31 × BF16) */
export const MEDIA_MIN_QUANT_RATIO = 0.31;

/** Ceil-rounded 1-decimal floor formatter so minimum usable VRAM is never rounded down (e.g. 11.49 -> 11.5) */
export function fmtMinFloorGb(gb: number): string {
  const ceil1 = Math.ceil(gb * 10 - 1e-9) / 10;
  return Number.isInteger(ceil1) ? ceil1.toFixed(0) : ceil1.toFixed(1);
}

export interface MediaPlacement {
  actGb: number;
  teEffGb: number;
  ditPeakGb: number;
  totalDemandGb: number;
  minSwapVramGb: number;
  swapVramDeficitGb: number;
  belowMinSwapVram: boolean;
  peakStage: "dit" | "te";
  vramWeightGb: number;
  vramKvGb: number;
  ramOffloadGb: number;
  ssdSpillGb: number;
  swapTrafficGb: number;
}

export function calcMediaPlacement(
  wGb: number,
  teGb: number,
  role: string | undefined | null,
  budget: HwBudget,
): MediaPlacement {
  const actGb = getMediaActGb(role);
  const teEffGb = (teGb || 0) * MEDIA_TE_EFF_RATIO;
  const ditPeakGb = wGb + actGb;
  const minSwapVramGb = getMediaMinSwapVramGb(wGb, actGb);
  if (budget.isCpuOnly) {
    // CPU-only generation has no GPU<->RAM PCIe BlockSwap (swapTrafficGb = 0)
    const totalDemandGb = ditPeakGb + teEffGb;
    const ramOffloadGb = Math.min(totalDemandGb, budget.usableRam);
    const ssdSpillGb = Math.max(0, totalDemandGb - ramOffloadGb);
    return {
      actGb,
      teEffGb,
      ditPeakGb,
      totalDemandGb,
      minSwapVramGb,
      swapVramDeficitGb: 0,
      belowMinSwapVram: false,
      peakStage: teEffGb > ditPeakGb ? "te" : "dit",
      vramWeightGb: 0,
      vramKvGb: 0,
      ramOffloadGb,
      ssdSpillGb,
      swapTrafficGb: 0,
    };
  }
  const swapVramDeficitGb = getMediaSwapVramDeficitGb(budget.usableVram, minSwapVramGb);
  if (budget.isUnified) {
    // UMA shares one physical pool; compute exact sequential stage peak max(DiT+Act, TE) without attaching DiT activations to TE peak
    const teDominates = teEffGb > ditPeakGb;
    const umaPeak = Math.max(ditPeakGb, teEffGb);
    const peakInGpu = Math.min(umaPeak, budget.usableVram);
    const vramKvGb = teDominates ? 0 : Math.min(actGb, peakInGpu);
    const vramWeightGb = Math.max(0, peakInGpu - vramKvGb);
    const peakOverGpu = Math.max(0, umaPeak - budget.usableVram);
    const unifiedExtraCap = Math.max(0, budget.usableRam - budget.usableVram);
    const ramOffloadGb = Math.min(peakOverGpu, unifiedExtraCap);
    const ssdSpillGb = Math.max(0, umaPeak - budget.usableRam);
    const swapTrafficGb = Math.max(0, ditPeakGb - budget.usableVram);
    const belowMinSwapVram = ssdSpillGb <= 1e-4 && swapTrafficGb > 1e-4 && swapVramDeficitGb > 0;
    return {
      actGb,
      teEffGb,
      ditPeakGb,
      totalDemandGb: umaPeak,
      minSwapVramGb,
      swapVramDeficitGb,
      belowMinSwapVram,
      peakStage: teDominates ? "te" : "dit",
      vramWeightGb,
      vramKvGb,
      ramOffloadGb,
      ssdSpillGb,
      swapTrafficGb,
    };
  }
  const vramKvGb = Math.min(actGb, budget.usableVram);
  const vramWeightGb = Math.min(wGb, Math.max(0, budget.usableVram - vramKvGb));
  const ditOverVram = Math.max(0, ditPeakGb - (vramWeightGb + vramKvGb));
  const ramDemand = ditOverVram + teEffGb;
  const ramOffloadGb = Math.min(ramDemand, budget.usableRam);
  const ssdSpillGb = Math.max(0, ramDemand - ramOffloadGb);
  const belowMinSwapVram = ssdSpillGb <= 1e-4 && ditOverVram > 1e-4 && swapVramDeficitGb > 0;
  return {
    actGb,
    teEffGb,
    ditPeakGb,
    totalDemandGb: ditPeakGb + teEffGb,
    minSwapVramGb,
    swapVramDeficitGb,
    belowMinSwapVram,
    peakStage: "dit",
    vramWeightGb,
    vramKvGb,
    ramOffloadGb,
    ssdSpillGb,
    swapTrafficGb: ditOverVram,
  };
}

/** Exact minimum installed discrete single-GPU VRAM (GB) whose usableVram (V - 1.2) satisfies minSwapVramGb */
export function getMediaMinInstallVramGb(minSwapVramGb: number): number {
  return Math.max(8, Math.ceil(minSwapVramGb + 1.2 - 1e-9));
}

/** Exact minimum installed host RAM (GB, >= 8) whose discrete usableRam covers ramDemandGb within 1e-4G physical tolerance */
export function getMediaMinHostRamGb(ramDemandGb: number): number {
  const need = Math.max(0, ramDemandGb);
  let r = Math.max(8, Math.floor(need + 4) - 1);
  for (let guard = 0; guard < 4096; guard++, r += 1) {
    const osReserve = Math.max(4, Math.min(24, r * 0.08));
    const usableRam = Math.max(0, r - osReserve);
    if (need - usableRam <= 1e-4) return r;
  }
  return r;
}

/** Tight Pareto-minimal installed discrete single-GPU rig (VRAM >= 8, RAM >= 8) passing calcMediaPlacement */
export function getMediaMinDiscreteRig(
  wGb: number,
  teGb: number,
  role: string | undefined | null,
  locale: Locale = "ko",
): { minVram: number; minRam: number; fullResident: boolean } {
  let minVram = 8;
  for (let guard = 0; guard < 1024; guard++, minVram += 1) {
    const b = getHwBudget({ plat: "ada", vram: minVram, gpus: 1, ram: 4096, ctx: 0, mode: "balanced" }, locale);
    const p = calcMediaPlacement(wGb, teGb, role, b);
    if (!p.belowMinSwapVram && p.ssdSpillGb <= 1e-4) break;
  }
  const vBudget = getHwBudget({ plat: "ada", vram: minVram, gpus: 1, ram: 4096, ctx: 0, mode: "balanced" }, locale);
  const vPlace = calcMediaPlacement(wGb, teGb, role, vBudget);
  let minRam = getMediaMinHostRamGb(vPlace.swapTrafficGb + vPlace.teEffGb);
  for (let guard = 0; guard < 64; guard++) {
    const b = getHwBudget({ plat: "ada", vram: minVram, gpus: 1, ram: minRam, ctx: 0, mode: "balanced" }, locale);
    const p = calcMediaPlacement(wGb, teGb, role, b);
    if (!p.belowMinSwapVram && p.ssdSpillGb <= 1e-4) {
      return { minVram, minRam, fullResident: p.swapTrafficGb <= 1e-4 };
    }
    minRam += 1;
  }
  return { minVram, minRam, fullResident: vPlace.swapTrafficGb <= 1e-4 };
}

/** Exact minimum single-node installed Unified Memory (GB, >= 8) satisfying calcMediaPlacement without spill or belowMinSwapVram */
export function getMediaMinUmaRamGb(
  wGb: number,
  teGb: number,
  role: string | undefined | null,
  plat: PlatformId,
  locale: Locale = "ko",
): number {
  const actGb = getMediaActGb(role);
  const umaPeak = Math.max(wGb + actGb, (teGb || 0) * MEDIA_TE_EFF_RATIO);
  let r = Math.max(8, Math.floor(umaPeak));
  for (let guard = 0; guard < 1024; guard++, r += 1) {
    const b = getHwBudget({ plat, vram: r, gpus: 1, ram: r, ctx: 0, mode: "balanced" }, locale);
    const p = calcMediaPlacement(wGb, teGb, role, b);
    if (p.ssdSpillGb <= 1e-4 && !p.belowMinSwapVram) return r;
  }
  return r;
}

export interface MediaMultiScopeInfo {
  kind: "single_device" | "local_single_device" | "single_physical_over" | "single_below_swap_vram" | "pooled_reduces_swap";
  isVirtualPooled: boolean;
  singleNodeExceeds: boolean;
  isUnified: boolean;
  gpus: number;
  budget: HwBudget;
  place: MediaPlacement;
  singleBudget: HwBudget;
  singlePlace: MediaPlacement;
  limitKind: "none" | "physical_pool" | "host_ram" | "swap_vram_floor" | "single_vram";
  demandGb: number;
  limitGb: number;
  overGb: number;
  extraSwapGb: number;
  singleDeviceFallback?: import("./types").MediaSingleDeviceFallback;
  pooledLimitKind: "none" | "physical_pool" | "host_ram" | "swap_vram_floor";
  pooledDemandGb: number;
  pooledLimitGb: number;
  pooledOverGb: number;
  pooledHasLowerCatalogQuant: boolean;
  pooledMinHostRamGb?: number;
  pooledMinHostRamVirtualOnly: boolean;
  pooledLowerQuantVirtualOnly: boolean;
}

/** Compute verified Pareto-minimal 1-device hardware requirement for a specific media quant weight */
function computeMediaSingleDeviceMin(
  targetWGb: number,
  teGb: number,
  role: string | undefined | null,
  singleBudget: HwBudget,
  hw: HwSpec,
  locale: Locale = "ko",
): {
  minKind: "uma_ram" | "host_ram_only" | "gpu_and_ram";
  minUmaRamGb?: number;
  minHostRamGb?: number;
  minGpuVramGb?: number;
  minGpuUsableFloorGb?: number;
  minGpuRamGb?: number;
  summaryEn: string;
  summaryKo: string;
} {
  if (singleBudget.isUnified) {
    const minUmaRamGb = getMediaMinUmaRamGb(targetWGb, teGb, role, hw.plat, locale);
    return {
      minKind: "uma_ram",
      minUmaRamGb,
      summaryEn: `1-node Unified ${minUmaRamGb}G+`,
      summaryKo: `1노드 통합 메모리 ${minUmaRamGb}G+`,
    };
  }
  const targetPlace = calcMediaPlacement(targetWGb, teGb, role, singleBudget);
  // Test swapTrafficGb + swapVramDeficitGb directly (calcMediaPlacement masks belowMinSwapVram whenever ssdSpillGb > 1e-4)
  const needsLargerGpu = targetPlace.swapTrafficGb > 1e-4 && targetPlace.swapVramDeficitGb > 0;
  if (!needsLargerGpu) {
    const minHostRamGb = getMediaMinHostRamGb(targetPlace.swapTrafficGb + targetPlace.teEffGb);
    return {
      minKind: "host_ram_only",
      minHostRamGb,
      summaryEn: `RAM ${minHostRamGb}G+ (current 1 GPU OK)`,
      summaryKo: `RAM ${minHostRamGb}G+ (현재 단일 GPU 가능)`,
    };
  }
  const minRig = getMediaMinDiscreteRig(targetWGb, teGb, role, locale);
  const reqFloor = minRig.fullResident ? targetPlace.ditPeakGb : targetPlace.minSwapVramGb;
  const floorTxt = fmtMinFloorGb(reqFloor);
  return {
    minKind: "gpu_and_ram",
    minGpuVramGb: minRig.minVram,
    minGpuUsableFloorGb: reqFloor,
    minGpuRamGb: minRig.minRam,
    summaryEn: `${minRig.minVram}G+ GPU (usable ${floorTxt}G+) · RAM ${minRig.minRam}G+`,
    summaryKo: `GPU ${minRig.minVram}G+ (가용 ${floorTxt}G+) · RAM ${minRig.minRam}G+`,
  };
}

/** Check whether any lower catalog media quant fits on 1 device, or return exact verified 1-device minimum paired with quant label */
export function buildMediaSingleDeviceFallback(
  wGb: number,
  teGb: number,
  role: string | undefined | null,
  singleBudget: HwBudget,
  hw: HwSpec,
  bf16EqGb: number | undefined | null,
  locale: Locale = "ko",
  currentQuantLabel?: string | null,
): import("./types").MediaSingleDeviceFallback {
  const minCandWGb = bf16EqGb && bf16EqGb > 0 ? bf16EqGb * MEDIA_MIN_QUANT_RATIO : wGb;
  const minPlace = calcMediaPlacement(minCandWGb, teGb, role, singleBudget);
  if (minCandWGb < wGb - 1e-4 && minPlace.ssdSpillGb <= 1e-4 && !minPlace.belowMinSwapVram) {
    return {
      hasLowerCatalogQuant: true,
      minKind: "lower_quant",
      summaryEn: singleBudget.isUnified ? "a lower FP8/GGUF quant on 1 node" : "a lower quant on 1 GPU",
      summaryKo: singleBudget.isUnified ? "1노드용 하위 FP8/GGUF 양자화" : "단일 GPU용 하위 양자화",
    };
  }
  const curMin = computeMediaSingleDeviceMin(wGb, teGb, role, singleBudget, hw, locale);
  const curFloorNoteEn = curMin.minKind === "gpu_and_ram" ? " (RAM upgrade alone cannot run on 1 GPU)" : "";
  const curFloorNoteKo = curMin.minKind === "gpu_and_ram" ? " (RAM 증설만으로는 단일 GPU 실행 불가)" : "";
  if (wGb > minCandWGb + 1e-4) {
    const q4Min = computeMediaSingleDeviceMin(minCandWGb, teGb, role, singleBudget, hw, locale);
    if (curMin.summaryEn !== q4Min.summaryEn) {
      const qTagEn = currentQuantLabel || "this quant";
      const qTagKo = currentQuantLabel || "선택 양자화";
      const q4FloorNoteEn = q4Min.minKind === "gpu_and_ram" ? " (RAM upgrade alone cannot run on 1 GPU)" : "";
      const q4FloorNoteKo = q4Min.minKind === "gpu_and_ram" ? " (RAM 증설만으로는 단일 GPU 실행 불가)" : "";
      return {
        hasLowerCatalogQuant: false,
        ...curMin,
        summaryEn: `keep ${qTagEn}: ${curMin.summaryEn}${curFloorNoteEn}; or switch to GGUF Q4_K_M: ${q4Min.summaryEn}${q4FloorNoteEn}`,
        summaryKo: `${qTagKo} 유지 시 ${curMin.summaryKo}${curFloorNoteKo} · GGUF Q4_K_M 전환 시 ${q4Min.summaryKo}${q4FloorNoteKo}`,
      };
    }
  }
  return {
    hasLowerCatalogQuant: false,
    ...curMin,
    summaryEn: `${curMin.summaryEn}${curFloorNoteEn}`,
    summaryKo: `${curMin.summaryKo}${curFloorNoteKo}`,
  };
}

/** Classify multi-node / multi-GPU media execution scope with exact paired single-device & pooled limits */
export function analyzeMediaMultiScope(
  wGb: number,
  teGb: number,
  role: string | undefined | null,
  hw: HwSpec,
  engineId: string,
  locale: Locale = "ko",
  bf16EqGb?: number | null,
  currentQuantLabel?: string | null,
): MediaMultiScopeInfo {
  const budget = getHwBudget(hw, locale);
  const place = calcMediaPlacement(wGb, teGb, role, budget);
  const minCandWGb = bf16EqGb && bf16EqGb > 0 ? bf16EqGb * MEDIA_MIN_QUANT_RATIO : wGb;
  const pooledMinPlace =
    minCandWGb < wGb - 1e-4 ? calcMediaPlacement(minCandWGb, teGb, role, budget) : place;
  const pooledHasLowerCatalogQuant =
    minCandWGb < wGb - 1e-4 && pooledMinPlace.ssdSpillGb <= 1e-4 && !pooledMinPlace.belowMinSwapVram;
  // Unify host-RAM-only swap threshold to <= 1e-4 (same epsilon as extraSwapGb & isMediaHybrid) so precision URLs never flip scope on RAM upgrade
  const pooledHostRamOnly =
    !budget.isUnified && !budget.isCpuOnly && place.ssdSpillGb > 1e-4 && place.swapTrafficGb <= 1e-4;
  const pooledMinHostRamGb = pooledHostRamOnly ? getMediaMinHostRamGb(place.swapTrafficGb + place.teEffGb) : undefined;
  const pooledLimitKind: MediaMultiScopeInfo["pooledLimitKind"] =
    place.ssdSpillGb > 1e-4
      ? pooledHostRamOnly
        ? "host_ram"
        : "physical_pool"
      : place.belowMinSwapVram
        ? "swap_vram_floor"
        : "none";
  const pooledDemandGb = pooledLimitKind === "host_ram" ? place.teEffGb : place.totalDemandGb;
  const pooledLimitGb =
    pooledLimitKind === "host_ram"
      ? budget.usableRam
      : pooledLimitKind === "swap_vram_floor"
        ? budget.usableVram
        : budget.isUnified || budget.isCpuOnly
          ? budget.usableRam
          : budget.usableTotal;
  const pooledOverGb =
    place.ssdSpillGb > 1e-4 ? place.ssdSpillGb : place.belowMinSwapVram ? place.swapVramDeficitGb : 0;

  const gpus = Math.max(1, Math.round(hw.gpus || 1));
  if (gpus <= 1 || budget.isCpuOnly || engineSupportsDistributedCli(engineId, budget.isUnified)) {
    return {
      kind: "single_device",
      isVirtualPooled: false,
      singleNodeExceeds: false,
      isUnified: budget.isUnified,
      gpus,
      budget,
      place,
      singleBudget: budget,
      singlePlace: place,
      limitKind: "none",
      demandGb: place.totalDemandGb,
      limitGb: budget.isUnified ? budget.usableRam : budget.usableVram,
      overGb: 0,
      extraSwapGb: 0,
      pooledLimitKind,
      pooledDemandGb,
      pooledLimitGb,
      pooledOverGb,
      pooledHasLowerCatalogQuant,
      pooledMinHostRamGb,
      pooledMinHostRamVirtualOnly: false,
      pooledLowerQuantVirtualOnly: false,
    };
  }
  const singleBudget = getSingleNodeHwBudget(hw, locale);
  const singlePlace = calcMediaPlacement(wGb, teGb, role, singleBudget);
  const extraSwapGb = Math.max(0, singlePlace.swapTrafficGb - place.swapTrafficGb);

  if (singlePlace.ssdSpillGb > 1e-4) {
    const singleHostRamOnly = !budget.isUnified && singlePlace.swapTrafficGb <= 1e-4;
    const singleDeviceFallback = buildMediaSingleDeviceFallback(wGb, teGb, role, singleBudget, hw, bf16EqGb, locale, currentQuantLabel);
    // When both pooled and 1-GPU fit DiT locally (<= 1e-4 swap) and only host RAM overflows TE identically, execution stays 1-GPU local before & after RAM upgrade
    if (pooledHostRamOnly && singleHostRamOnly) {
      return {
        kind: "local_single_device",
        isVirtualPooled: false,
        singleNodeExceeds: true,
        isUnified: budget.isUnified,
        gpus,
        budget,
        place,
        singleBudget,
        singlePlace,
        limitKind: "host_ram",
        demandGb: singlePlace.teEffGb,
        limitGb: singleBudget.usableRam,
        overGb: singlePlace.ssdSpillGb,
        extraSwapGb: 0,
        singleDeviceFallback,
        pooledLimitKind,
        pooledDemandGb,
        pooledLimitGb,
        pooledOverGb,
        pooledHasLowerCatalogQuant,
        pooledMinHostRamGb,
        pooledMinHostRamVirtualOnly: false,
        pooledLowerQuantVirtualOnly: false,
      };
    }
    return {
      kind: "single_physical_over",
      isVirtualPooled: true,
      singleNodeExceeds: true,
      isUnified: budget.isUnified,
      gpus,
      budget,
      place,
      singleBudget,
      singlePlace,
      limitKind: singleHostRamOnly ? "host_ram" : "physical_pool",
      demandGb: singleHostRamOnly ? singlePlace.teEffGb : singlePlace.totalDemandGb,
      limitGb: budget.isUnified
        ? singleBudget.usableRam
        : singleHostRamOnly
          ? singleBudget.usableRam
          : singleBudget.usableTotal,
      overGb: singlePlace.ssdSpillGb,
      extraSwapGb,
      singleDeviceFallback,
      pooledLimitKind,
      pooledDemandGb,
      pooledLimitGb,
      pooledOverGb,
      pooledHasLowerCatalogQuant,
      pooledMinHostRamGb,
      pooledMinHostRamVirtualOnly: pooledHostRamOnly,
      pooledLowerQuantVirtualOnly: pooledHasLowerCatalogQuant && !singleDeviceFallback.hasLowerCatalogQuant,
    };
  }
  if (singlePlace.belowMinSwapVram) {
    const singleDeviceFallback = buildMediaSingleDeviceFallback(wGb, teGb, role, singleBudget, hw, bf16EqGb, locale, currentQuantLabel);
    return {
      kind: "single_below_swap_vram",
      isVirtualPooled: true,
      singleNodeExceeds: true,
      isUnified: budget.isUnified,
      gpus,
      budget,
      place,
      singleBudget,
      singlePlace,
      limitKind: "swap_vram_floor",
      demandGb: singlePlace.minSwapVramGb,
      limitGb: singleBudget.usableVram,
      overGb: singlePlace.swapVramDeficitGb,
      extraSwapGb,
      singleDeviceFallback,
      pooledLimitKind,
      pooledDemandGb,
      pooledLimitGb,
      pooledOverGb,
      pooledHasLowerCatalogQuant,
      pooledMinHostRamGb,
      pooledMinHostRamVirtualOnly: pooledHostRamOnly,
      pooledLowerQuantVirtualOnly: pooledHasLowerCatalogQuant && !singleDeviceFallback.hasLowerCatalogQuant,
    };
  }
  if (extraSwapGb > 1e-4) {
    return {
      kind: "pooled_reduces_swap",
      isVirtualPooled: true,
      singleNodeExceeds: false,
      isUnified: budget.isUnified,
      gpus,
      budget,
      place,
      singleBudget,
      singlePlace,
      limitKind: "single_vram",
      demandGb: singlePlace.totalDemandGb,
      limitGb: singleBudget.usableVram,
      overGb: extraSwapGb,
      extraSwapGb,
      pooledLimitKind,
      pooledDemandGb,
      pooledLimitGb,
      pooledOverGb,
      pooledHasLowerCatalogQuant,
      pooledMinHostRamGb,
      pooledMinHostRamVirtualOnly: false,
      pooledLowerQuantVirtualOnly: false,
    };
  }
  return {
    kind: "local_single_device",
    isVirtualPooled: false,
    singleNodeExceeds: false,
    isUnified: budget.isUnified,
    gpus,
    budget,
    place,
    singleBudget,
    singlePlace,
    limitKind: "none",
    demandGb: singlePlace.totalDemandGb,
    limitGb: budget.isUnified ? singleBudget.usableRam : singleBudget.usableVram,
    overGb: 0,
    extraSwapGb: 0,
    pooledLimitKind,
    pooledDemandGb,
    pooledLimitGb,
    pooledOverGb,
    pooledHasLowerCatalogQuant,
    pooledMinHostRamGb,
    pooledMinHostRamVirtualOnly: false,
    pooledLowerQuantVirtualOnly: false,
  };
}

/** Identical IEEE-754 placement order shared by perf.ts and commands.ts with physical memory caps */
export function calcNonLlmPlacement(
  wGb: number,
  budget: HwBudget,
  role: string | undefined | null,
): { gpuCanHost: boolean; workBufGb: number; vramWeightGb: number; ramOffloadGb: number; ssdSpillGb: number } {
  const gpuCanHost = canHostNonLlmOnGpu(budget, role);
  const workBufGb = gpuCanHost ? getNonLlmWorkBufGb(role) : 0;
  const vramForWeight = gpuCanHost ? Math.max(0, budget.usableVram - workBufGb) : 0;
  const vramWeightGb = Math.min(wGb, vramForWeight);
  const overVram = Math.max(0, wGb - vramWeightGb);
  if (budget.isUnified) {
    return { gpuCanHost, workBufGb, vramWeightGb, ramOffloadGb: 0, ssdSpillGb: overVram };
  }
  const ramOffloadGb = Math.min(overVram, budget.usableRam);
  const ssdSpillGb = Math.max(0, overVram - ramOffloadGb);
  return { gpuCanHost, workBufGb, vramWeightGb, ramOffloadGb, ssdSpillGb };
}

/** Single-node / single-GPU hardware budget (divides total cluster RAM evenly on unified multi-node rigs) */
export function getSingleNodeHwBudget(hw: HwSpec, locale: Locale = "ko"): HwBudget {
  const nodes = Math.max(1, Math.round(hw.gpus || 1));
  if (nodes <= 1) return getHwBudget(hw, locale);
  const p = Object.hasOwn(PLAT_BY_ID, hw.plat) ? PLAT_BY_ID[hw.plat] : PLAT_BY_ID.ada;
  if (p.unified) {
    const perNodeRam = Math.max(1, (hw.ram || 64) / nodes);
    return getHwBudget(
      { ...hw, gpus: 1, ram: perNodeRam, vram: Math.min(hw.vram || perNodeRam, perNodeRam), profile: undefined },
      locale,
    );
  }
  return getHwBudget({ ...hw, gpus: 1, profile: undefined }, locale);
}

/** True when RAG full-fit requirement (wGb + 1.5 GB) exceeds a single GPU/node usable budget on a multi-GPU/node rig */
export function needsRagMultiNodeSplit(
  wGb: number,
  hw: HwSpec,
  budget: HwBudget,
  role: string | undefined | null,
  locale: Locale = "ko",
): boolean {
  const nodes = Math.max(1, Math.round(hw.gpus || 1));
  if (nodes <= 1) return false;
  const place = calcNonLlmPlacement(wGb, budget, role);
  if (!place.gpuCanHost) return false;
  const singleBudget = getSingleNodeHwBudget(hw, locale);
  return wGb + Math.max(place.workBufGb, NON_LLM_FULL_HEADROOM_GB) > singleBudget.usableVram;
}

/** Activation overhead (GB) shared by evaluateLlm, commands.ts, and perf.ts */
export function calcLlmEvalActGb(activeB: number | undefined | null): number {
  return 0.7 + Math.min(4.0, (activeB || 8) * 0.05);
}

/** Host-pinned RAM staging reserve (GB) on discrete GPU systems shared by evaluateLlm, buildModelScenarios, buildQuantMatrix, and perf.ts */
export const DISCRETE_RAM_WORKBUF_GB = 1.0;

/** Effective system RAM usable for LLM weight offload */
export function getLlmUsableRamGb(budget: HwBudget): number {
  if (budget.isUnified) return 0;
  if (budget.isCpuOnly) return budget.usableRam;
  return Math.max(0, budget.usableRam - DISCRETE_RAM_WORKBUF_GB);
}

/** Effective total memory (VRAM + RAM) usable for LLM placement */
export function getLlmUsableTotalGb(budget: HwBudget): number {
  if (budget.isUnified) return budget.usableVram;
  if (budget.isCpuOnly) return budget.usableRam;
  return budget.usableVram + getLlmUsableRamGb(budget);
}

/** Normalize requested KV precision against the target engine's supported kvTypes */
export function resolveEngineKv(
  kv: string | null | undefined,
  engine: Pick<EngineSpec, "kvTypes"> | null | undefined,
  fallbackKv?: string,
): string {
  const engKvTypes = engine?.kvTypes?.length ? engine.kvTypes : ["FP16", "Q8_0"];
  const pref = kv || fallbackKv || engKvTypes[0];
  if (engKvTypes.includes(pref)) return pref;
  if (engKvTypes.includes("Q8_0")) return "Q8_0";
  if (engKvTypes.includes("INT8")) return "INT8";
  if (engKvTypes.includes("FP8")) return "FP8";
  return engKvTypes[0];
}

const MLA_COMMON_FAMILIES = new Set([
  "deepseek_v4_mla_dsa",
  "deepseek_v32_mla",
  "kimi_k31_kda_latent",
  "ling_ring_hybrid_moe",
]);

/** Row-level MLA check (356/356 exact parity with arch-atlas rowHasMechanism(..., "mla")) */
export function isMlaModel(
  row: Pick<CatalogRow, "arch"> | null | undefined,
  arch?: ArchFamily | null,
): boolean {
  if (row) {
    const fid = row.arch?.family || arch?.id || "";
    return MLA_COMMON_FAMILIES.has(fid) || Boolean(row.arch?.mechanisms?.includes("mla"));
  }
  return Boolean(arch && MLA_COMMON_FAMILIES.has(arch.id));
}

/** Legacy family-only alias (prefer isMlaModel with catalog row for exact variant-level MLA truth) */
export function isMlaArch(arch: ArchFamily | null | undefined): boolean {
  return Boolean(arch && MLA_COMMON_FAMILIES.has(arch.id));
}

const GEMMA4_FAMILIES = new Set(["gemma4_swa_dense", "gemma4_swa_moe"]);
const GPT_OSS_FAMILIES = new Set(["gpt_oss_swa_moe"]);
const LLAMA4_FAMILIES = new Set(["llama4_irope_moe"]);

function getModelFamilyId(
  row: Pick<CatalogRow, "arch"> | null | undefined,
  arch?: ArchFamily | null,
): string {
  return row?.arch?.family || arch?.id || "";
}

export function isGemma4Model(
  row: Pick<CatalogRow, "arch"> | null | undefined,
  arch?: ArchFamily | null,
): boolean {
  return GEMMA4_FAMILIES.has(getModelFamilyId(row, arch));
}

export function isGptOssModel(
  row: Pick<CatalogRow, "arch"> | null | undefined,
  arch?: ArchFamily | null,
): boolean {
  return GPT_OSS_FAMILIES.has(getModelFamilyId(row, arch));
}

export function isLlama4Model(
  row: Pick<CatalogRow, "arch"> | null | undefined,
  arch?: ArchFamily | null,
): boolean {
  return LLAMA4_FAMILIES.has(getModelFamilyId(row, arch));
}

/** True when vLLM 0.20.0 --attention-backend is valid for model properties, MLA status, KV dtype, and platform */
export function vllmSupportsAttn(
  plat: PlatformId,
  attnId: string,
  row: Pick<CatalogRow, "arch"> | null | undefined,
  arch?: ArchFamily | null,
  kv?: string | null,
): boolean {
  if (attnId === "auto") return true;
  if (isMlaModel(row, arch)) {
    // vLLM 0.20.0: standard FLASHINFER & FLASH_ATTN are non-MLA; FLASHMLA decode table targets SM90-SM100 only (generic platforms include SM8x/SM120/SM121) -> keep MLA on Auto
    return false;
  }
  if (isGemma4Model(row, arch)) {
    // Gemma 4 global layers use head_dim=512 (>256): FlashInfer supports {64,128,256} and FA >256 requires FA4 (unavailable on SM8x/SM12x); leave Auto so vLLM unifies on Triton
    return false;
  }
  if (isGptOssModel(row, arch)) {
    // GPT-OSS uses self_attn.sinks: FlashInfer sinks require SM100 TRTLLM and FA2 lacks sink support -> leave on Auto
    return false;
  }
  const isNvidiaCuda = plat === "blackwell" || plat === "nvidia_uma" || plat === "ada" || plat === "ampere";
  if (!isNvidiaCuda) return false;
  if (attnId === "flashinfer") return true;
  // vLLM 0.20.0 FLASH_ATTN + FP8 KV requires FA3 + SM90 (raises ValueError on SM8x/SM120)
  if (attnId === "fa2") return kv !== "FP8";
  return false;
}

/** True when SGLang --attention-backend fa3 is valid for platform, row-level MLA status, and KV cache dtype
 *  (SGLang attention_registry.py allows SM90 or non-MLA SM8x; server_args.py overrides fa3 + fp8_e5m2 -> triton) */
export function sglangSupportsFa3(
  plat: PlatformId,
  arch: ArchFamily | null | undefined,
  kv?: string | null,
  row?: Pick<CatalogRow, "arch"> | null,
): boolean {
  if (isBlackwellClass(plat)) return false;
  if (kv === "FP8") return false;
  if ((plat === "ada" || plat === "ampere") && isMlaModel(row, arch)) return false;
  return true;
}

/** True when SGLang explicit --attention-backend is valid for platform, model class allowlist, MLA status, and KV dtype */
export function sglangSupportsAttn(
  plat: PlatformId,
  attnId: string,
  row: Pick<CatalogRow, "arch"> | null | undefined,
  arch?: ArchFamily | null,
  kv?: string | null,
): boolean {
  if (attnId === "auto") return true;
  if (attnId === "fa4") return false;
  if (attnId === "fa3") return sglangSupportsFa3(plat, arch, kv, row);
  if (attnId === "flashinfer") {
    // Upstream SGLang server_args.py disallows flashinfer for GPT-OSS and Llama 4
    if (isGptOssModel(row, arch) || isLlama4Model(row, arch)) return false;
    return true;
  }
  if (attnId === "flashmla") {
    // SGLang FlashMLA kernel build targets SM90a/SM100a; generic platform tiers include SM8x/SM12x -> leave on Auto
    return false;
  }
  return false;
}

/** True intersection of compatible attention kernels (platform ∩ engine ∩ arch ∩ row MLA ∩ verified CLI & KV; always includes "auto") */
export function getCompatAttnKernels(
  plat: PlatformId,
  engine: (Pick<EngineSpec, "attnKernels"> & { id?: string }) | null | undefined,
  arch: ArchFamily | null | undefined,
  tax: TaxonomyV3,
  kv?: string | null,
  row?: Pick<CatalogRow, "arch"> | null,
): string[] {
  const engSet = new Set(engine?.attnKernels || []);
  const mla = isMlaModel(row, arch);
  // Non-MLA variants never expose FlashMLA
  if (!mla) engSet.delete("flashmla");
  // vLLM 0.20.0 enforces MLA, model head_dim/sinks, FP8 KV, and SM90-SM100 constraints on explicit --attention-backend flags
  if (engine?.id === "vllm") {
    for (const k of Array.from(engSet)) {
      if (!vllmSupportsAttn(plat, k, row, arch, kv)) engSet.delete(k);
    }
  }
  // SGLang enforces platform, KV dtype, model-class allowlists (GPT-OSS/Llama 4), and SM90a/SM100a FlashMLA build constraints
  if (engine?.id === "sglang") {
    for (const k of Array.from(engSet)) {
      if (!sglangSupportsAttn(plat, k, row, arch, kv)) engSet.delete(k);
    }
  }
  // ComfyUI v0.50.0 CLI has no Radial Sparse flag (--use-sage-attention selects SageAttention only)
  if (engine?.id === "comfyui") engSet.delete("radial_sparse");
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

/** Resolve attention kernel against target platform ∩ engine ∩ arch ∩ row MLA ∩ KV */
export function resolveEngineAttn(
  requestedAttn: string | null | undefined,
  plat: PlatformId,
  engine: (Pick<EngineSpec, "attnKernels"> & { id?: string }) | null | undefined,
  arch: ArchFamily | null | undefined,
  tax: TaxonomyV3,
  kv?: string | null,
  row?: Pick<CatalogRow, "arch"> | null,
): { compatAttnKernels: string[]; attnId: string; attnAutoAdjusted: boolean } {
  const compatAttnKernels = getCompatAttnKernels(plat, engine, arch, tax, kv, row);
  const req = requestedAttn || "auto";
  let attnId = req;
  let attnAutoAdjusted = false;
  if (attnId !== "auto" && !compatAttnKernels.includes(attnId)) {
    if (attnId === "fa4") {
      attnId = compatAttnKernels.includes("fa3")
        ? "fa3"
        : compatAttnKernels.includes("flashinfer")
          ? "flashinfer"
          : compatAttnKernels.includes("fa2")
            ? "fa2"
            : compatAttnKernels.find((a) => a !== "auto") || "auto";
    } else if (attnId === "fa3") {
      attnId = compatAttnKernels.includes("flashinfer")
        ? "flashinfer"
        : compatAttnKernels.includes("fa2")
          ? "fa2"
          : compatAttnKernels.find((a) => a !== "auto") || "auto";
    } else if (attnId === "radial_sparse" && compatAttnKernels.includes("sage_attn")) {
      attnId = "sage_attn";
    } else {
      attnId = compatAttnKernels.find((a) => a !== "auto") || "auto";
    }
    attnAutoAdjusted = true;
  }
  return { compatAttnKernels, attnId: attnId || "auto", attnAutoAdjusted };
}

/** Map attention kernel strictly to the multiplier selectable via verified effective CLI flags */
export function getEffectivePerfAttnId(
  engineId: string,
  attnId: string,
  isCpuOnly: boolean,
  opts?: { plat?: PlatformId; kv?: string | null; arch?: ArchFamily | null; row?: Pick<CatalogRow, "arch"> | null },
): string {
  if (isCpuOnly) return "auto";
  if (engineId === "comfyui") {
    return attnId === "sage_attn" ? "sage_attn" : "auto";
  }
  if (engineId === "sglang") {
    if (opts?.plat) {
      return sglangSupportsAttn(opts.plat, attnId, opts.row, opts.arch, opts.kv) ? attnId : "auto";
    }
    if (attnId === "flashinfer") {
      return isGptOssModel(opts?.row, opts?.arch) || isLlama4Model(opts?.row, opts?.arch) ? "auto" : "flashinfer";
    }
    if (attnId === "fa3") return "fa3";
    return "auto";
  }
  if (engineId === "vllm") {
    // vLLM 0.20.0 effective CLI flags: --attention-backend FLASHINFER (non-MLA) | FLASH_ATTN (fa2, 1.00x baseline, non-MLA FP16)
    if (opts?.plat) {
      return vllmSupportsAttn(opts.plat, attnId, opts.row, opts.arch, opts.kv) ? attnId : "auto";
    }
    if (isMlaModel(opts?.row, opts?.arch) || isGemma4Model(opts?.row, opts?.arch) || isGptOssModel(opts?.row, opts?.arch)) {
      return "auto";
    }
    if (attnId === "flashinfer" || attnId === "fa2") return attnId;
    return "auto";
  }
  // Engines without distinct CLI attention switches auto-select natively; keep multiplier invariant (1.00x baseline)
  return "auto";
}

/** True when the engine emits a verified multi-node (unified) or multi-GPU (discrete) distributed CLI */
export function engineSupportsDistributedCli(engineId: string, isUnified: boolean): boolean {
  if (engineId === "vllm" || engineId === "sglang" || engineId === "mlx" || engineId === "llamacpp") {
    return true;
  }
  if (!isUnified && (engineId === "maya" || engineId === "tensorfold" || engineId === "radiance" || engineId === "exl3")) {
    return true;
  }
  return false;
}

/** True when an LLM run on a multi-node UMA cluster executes locally on 1 node only */
export function isUmaLocalSingleNodeLlm(params: {
  row: CatalogRow;
  arch?: ArchFamily | null;
  engineId: string;
  wGb: number;
  ctx: number;
  kv: string;
  specVramGb?: number;
  hw: HwSpec;
  locale?: Locale;
}): boolean {
  const budget = getHwBudget(params.hw, params.locale);
  const gpus = Math.max(1, Math.round(params.hw.gpus || 1));
  if (!budget.isUnified || gpus <= 1) return false;
  if (params.engineId === "llamacpp") {
    return !needsLlmUmaRpc(params);
  }
  if (!engineSupportsDistributedCli(params.engineId, true)) {
    const singleBudget = getSingleNodeHwBudget(params.hw, params.locale);
    const isConst = isConstantStateRow(params.row, params.arch);
    const kvBase = isConst ? 0 : (params.row.inf.kv_mb ?? 96) || 96;
    const kvAtCtxGb = isConst ? 0 : ((params.ctx / 1024) * kvBase * kvMultiplier(params.kv)) / 1024;
    const needAtCliCtxGb =
      params.wGb +
      (params.row.inf.mmproj_gb || 0) +
      calcLlmEvalActGb(params.row.inf.active_b) +
      (params.specVramGb || 0) +
      kvAtCtxGb;
    return needAtCliCtxGb <= singleBudget.usableVram + 1e-4;
  }
  return false;
}

/** Effective CLI context tokens after native config.json safety clamp */
export function getCliSafeCtx(
  inf: InferenceMeta,
  rawCtx: number,
  nativeCtxTokens?: number,
): number {
  const effNative =
    nativeCtxTokens && nativeCtxTokens > 0
      ? nativeCtxTokens
      : inf.native_ctx_k && inf.native_ctx_k > 0
        ? inf.native_ctx_k * 1024
        : undefined;
  return effNative && rawCtx > effNative ? effNative : rawCtx;
}

/** True when a multi-node UMA llama.cpp run exceeds single-node usable budget (including KV & active spec decoder VRAM) and therefore requires --rpc peers */
export function needsLlmUmaRpc(params: {
  row: CatalogRow;
  arch?: ArchFamily | null;
  wGb: number;
  ctx: number;
  kv: string;
  specVramGb?: number;
  hw: HwSpec;
  locale?: Locale;
}): boolean {
  const { row, arch, wGb, ctx, kv, hw, locale = "ko" } = params;
  const inf = row.inf;
  const budget = getHwBudget(hw, locale);
  const nodes = Math.max(1, Math.round(hw.gpus || 1));
  if (!budget.isUnified || nodes <= 1) return false;
  const effCpuOnly =
    budget.isCpuOnly || (!isLlmRole(inf.role) && !isMediaRole(inf.role) && !canHostNonLlmOnGpu(budget, inf.role));
  if (effCpuOnly) return false;
  const singleNodeBudget = getSingleNodeHwBudget(hw, locale);
  const hasKv = hasDecodeKvCache(row, arch);
  const kvBasePer1k = hasKv ? (inf.kv_mb ?? 96) || 96 : 0;
  const actGb = calcLlmEvalActGb(inf.active_b);
  const kvGb = hasKv ? ((ctx / 1024) * kvBasePer1k * kvMultiplier(kv)) / 1024 : 0;
  const specGb = Math.max(0, params.specVramGb || 0);
  const singleNodeNeedGb = isLlmRole(inf.role)
    ? wGb + (inf.mmproj_gb || 0) + actGb + kvGb + specGb
    : isMediaRole(inf.role)
      ? wGb + (inf.role === "vid_dit" || inf.role === "vid_avatar" || inf.role === "world_model" ? 4.5 : 2.5)
      : wGb + NON_LLM_FULL_HEADROOM_GB;
  return singleNodeNeedGb > singleNodeBudget.usableVram;
}

export function isConstantStateArch(archId: string | undefined | null): boolean {
  return archId === "rwkv7_linear_rnn";
}

export function isConstantStateRow(row: CatalogRow, arch?: ArchFamily | null): boolean {
  const fam = arch?.id || row.arch?.family;
  return isConstantStateArch(fam);
}

export function hasDecodeKvCache(row: CatalogRow, arch?: ArchFamily | null): boolean {
  return isLlmRole(row.inf.role) && !isConstantStateRow(row, arch);
}

export function kvMultiplier(kv: string | undefined | null): number {
  const k = String(kv || "FP16").toUpperCase();
  if (k === "FP16" || k === "BF16") return 1.0;
  if (k === "FP8" || k === "INT8" || k === "Q8_0") return 0.55;
  if (k === "K8V5") return 0.44;
  if (k === "K8V4") return 0.39;
  if (k === "NVFP4" || k === "Q4_0") return 0.32;
  return 0.55;
}

export function activePresetId(hw: HwSpec): string | null {
  const pi = Object.hasOwn(PLAT_BY_ID, hw.plat) ? PLAT_BY_ID[hw.plat] : undefined;
  if (!pi) return null;
  if (hw.plat === "apple" && hw.macChip && Object.hasOwn(MAC_CHIP_BY_ID, hw.macChip)) {
    return null;
  }
  if (hw.plat === "apple" && hw.clusterLink && hw.clusterLink !== "single" && hw.clusterLink !== "tb5_rdma") {
    return null;
  }
  if (hw.profile) {
    const hinted = Object.hasOwn(HW_PRESET_BY_ID, hw.profile) ? HW_PRESET_BY_ID[hw.profile] : undefined;
    if (
      hinted &&
      hinted.hw.plat === hw.plat &&
      hinted.hw.gpus === hw.gpus &&
      hinted.hw.ram === hw.ram &&
      (pi.unified || pi.cpuOnly || hinted.hw.vram === hw.vram)
    ) {
      return hinted.id;
    }
  }
  const matches = HW_PRESETS.filter((p) => {
    const h = p.hw;
    return (
      h.plat === hw.plat &&
      h.gpus === hw.gpus &&
      h.ram === hw.ram &&
      (pi.unified || pi.cpuOnly || h.vram === hw.vram)
    );
  });
  return matches.length === 1 ? matches[0].id : null;
}

/** Scale total RAM and per-node VRAM cleanly when changing UMA cluster node count (e.g. 36G×2=72G) */
export function scaleUmaClusterRam(hw: HwSpec, nextNodes: number): { ram: number; vram: number } {
  const curNodes = Math.max(1, hw.gpus || 1);
  const safeNextNodes = Math.max(1, Math.round(nextNodes) || 1);
  const perNode = Math.max(8, Math.round(hw.ram / curNodes));
  return {
    ram: perNode * safeNextNodes,
    vram: Math.min(512, perNode),
  };
}

/** Ensure custom UMA cluster multiples (e.g. 72, 108, 144) appear in sorted RAM dropdown options */
export function getRamOptionsWithCurrent(currentRam: number): number[] {
  const set = new Set<number>(RAM_OPTS);
  if (Number.isFinite(currentRam) && currentRam > 0) {
    set.add(Math.round(currentRam));
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function getHwBudget(hw: HwSpec, locale: Locale = "ko"): HwBudget {
  const p = Object.hasOwn(PLAT_BY_ID, hw.plat) ? PLAT_BY_ID[hw.plat] : PLAT_BY_ID.ada;
  const isUnified = p.unified;
  const isCpuOnly = p.cpuOnly;
  const nodes = Math.max(1, Math.round(hw.gpus || 1));
  const ramTotal = hw.ram;
  const unifiedVramRatio = hw.plat === "apple" ? 0.78 : hw.plat === "nvidia_uma" ? 0.88 : 0.8;
  const unifiedOsRatio = hw.plat === "nvidia_uma" ? 0.1 : 0.14;
  const unifiedVramResRatio = hw.plat === "nvidia_uma" ? 0.05 : 0.06;
  // Compute per-node UMA GPU allocation and reserves before multiplying by node count so cluster usableVram === singleNode.usableVram * nodes
  const perNodeRam = isUnified && nodes > 1 ? Math.max(1, ramTotal / nodes) : ramTotal;
  const perNodeVramTotal = isCpuOnly
    ? 0
    : isUnified
      ? Math.round(perNodeRam * unifiedVramRatio)
      : hw.vram * hw.gpus;
  const vramTotal = isUnified && nodes > 1 ? perNodeVramTotal * nodes : perNodeVramTotal;
  const perNodeOsReserve = isUnified
    ? Math.max(4, perNodeRam * unifiedOsRatio)
    : Math.max(4, Math.min(24, ramTotal * 0.08));
  const osReserve = isUnified && nodes > 1 ? perNodeOsReserve * nodes : perNodeOsReserve;
  const perNodeVramReserve = isCpuOnly
    ? 0
    : isUnified
      ? Math.max(3, perNodeVramTotal * unifiedVramResRatio)
      : Math.max(1.2, hw.gpus * 1.1);
  const vramReserve = isUnified && nodes > 1 ? perNodeVramReserve * nodes : perNodeVramReserve;
  const usableVram =
    isUnified && nodes > 1
      ? Math.max(0, perNodeVramTotal - perNodeVramReserve) * nodes
      : Math.max(0, vramTotal - vramReserve);
  const usableRam =
    isUnified && nodes > 1
      ? Math.max(0, perNodeRam - perNodeOsReserve) * nodes
      : Math.max(0, ramTotal - osReserve);
  const usableTotal = isUnified ? usableVram : usableVram + usableRam;

  const platShort = tPlatform(hw.plat, locale, true);
  const matchedPid = isUnified ? activePresetId(hw) : null;
  const nodeSuffix =
    hw.gpus > 1
      ? locale === "en"
        ? ` (${hw.gpus}-node${hw.plat === "apple" ? " TB5" : ""})`
        : ` (${hw.gpus}노드${hw.plat === "apple" ? " TB5" : ""})`
      : "";
  const unifiedPrefix =
    hw.plat === "apple" && hw.macChip && Object.hasOwn(MAC_CHIP_BY_ID, hw.macChip)
      ? formatMacHwLabel(hw, locale)
      : (hw.plat === "nvidia_uma" || (hw.plat === "apple" && hw.gpus > 1)) && matchedPid && Object.hasOwn(HW_PRESET_BY_ID, matchedPid)
        ? HW_PRESET_BY_ID[matchedPid].label
        : `${platShort}${nodeSuffix}`;

  return {
    plat: p,
    isUnified,
    isCpuOnly,
    vramTotal,
    ramTotal,
    usableVram,
    usableRam,
    usableTotal,
    effectiveGpuLabel: isCpuOnly
      ? `CPU + RAM ${fmtRam(ramTotal)}`
      : isUnified
        ? locale === "en"
          ? `${unifiedPrefix} · Unified ${fmtRam(ramTotal)} (GPU alloc ~${usableVram.toFixed(0)}G)`
          : `${unifiedPrefix} · 통합 ${fmtRam(ramTotal)} (GPU 할당 ~${usableVram.toFixed(0)}G)`
        : `${platShort} · ${hw.gpus > 1 ? `${hw.gpus}×` : ""}${hw.vram}G (${vramTotal}G VRAM) + RAM ${fmtRam(ramTotal)}`,
  };
}

const SAFE_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SAFE_TOKEN_RE = /^[A-Za-z0-9_.-]+$/;

export function sanitizeShellComment(text: string | undefined | null): string {
  return String(text ?? "")
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizeShellToken(text: string | undefined | null, fallback = "model"): string {
  const cleaned = String(text ?? "")
    .replace(/[\r\n\x00-\x1f\x7f]+/g, "")
    .trim();
  if (SAFE_TOKEN_RE.test(cleaned)) return cleaned;
  const slug = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

export function getRepoId(row: CatalogRow): string {
  const t = String(row.link_txt || "").trim();
  if (SAFE_REPO_RE.test(t)) return t;
  const m = String(row.link_url || "").match(/^https:\/\/huggingface\.co\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)(?:[/?#]|$)/);
  return m && SAFE_REPO_RE.test(m[1]) ? m[1] : "<HF_ORG/MODEL_REPO>";
}

export function getArchFamily(row: CatalogRow | null | undefined, tax: TaxonomyV3): ArchFamily | null {
  const famId = row?.arch?.family;
  return famId && Object.hasOwn(tax.archFamilies, famId) ? tax.archFamilies[famId] : null;
}

export const DECIMAL_TB_TO_TIB = 1e12 / 1024 ** 4;
export const DECIMAL_GB_TO_TIB = 1e9 / 1024 ** 4;

export interface StorageBudget {
  selGb: number;
  selTb: number;
  selTiB: number;
  targetTb: number;
  targetTiB: number;
  rawPct: number;
  barPct: number;
  isOver: boolean;
  isWarn: boolean;
  remainingTb: number;
  remainingTiB: number;
}

export function gbToTb(gb: number): number {
  return gb / 1000;
}

export function gbToTiB(gb: number): number {
  return gb * DECIMAL_GB_TO_TIB;
}

export function tbToTiB(tb: number): number {
  return tb * DECIMAL_TB_TO_TIB;
}

export function fmtGB(v: number | null | undefined, isDs = false): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "-";
  if (v > 0 && v < 0.001) return v.toFixed(5).replace(/0+$/, "").replace(/\.$/, "");
  if (isDs && v < 1) return v.toFixed(3);
  if (v >= 1000) return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v.toFixed(2);
}

export function normalizeSearchKey(text: string | undefined | null): string {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[\s._\-/()+]+/g, "");
}

export function matchRowSearch(row: CatalogRow, rawQuery: string): number {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 1;
  const qNorm = normalizeSearchKey(q);
  const modelLow = row.model.toLowerCase();
  const repoLow = row.link_txt.toLowerCase();
  if (modelLow === q || repoLow === q) return 100;
  if (modelLow.includes(q) || repoLow.includes(q)) return 80;
  if (qNorm.length >= 2) {
    const modelNorm = normalizeSearchKey(row.model);
    const repoNorm = normalizeSearchKey(row.link_txt);
    if (modelNorm === qNorm || repoNorm === qNorm) return 90;
    if (modelNorm.includes(qNorm) || repoNorm.includes(qNorm)) return 65;
  }
  const metaLow = `${row.cat} ${row.sub} ${row.mod} ${getModSearchAliases(row.mod)} ${tRole(row.inf?.role, "en")} ${row.inf?.role || ""} ${row.prec} ${row.lic} ${row.arch?.family || ""} ${row.note}`.toLowerCase();
  if (metaLow.includes(q)) return 40;
  if (qNorm.length >= 2 && normalizeSearchKey(metaLow).includes(qNorm)) return 30;
  return 0;
}

export interface NetSelectionPreview {
  newIds: string[];
  newCount: number;
  alreadyCount: number;
  addedGb: number;
  afterGb: number;
  afterBudget: StorageBudget;
}

export function calcNetSelectionPreview(
  currentSelected: Set<string>,
  candidateRows: CatalogRow[],
  currentSelGb: number,
  targetTb: number,
): NetSelectionPreview {
  const seen = new Set<string>();
  const newRows: CatalogRow[] = [];
  let alreadyCount = 0;
  for (const r of candidateRows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    if (currentSelected.has(r.id)) alreadyCount++;
    else newRows.push(r);
  }
  const addedGb = newRows.reduce((s, r) => s + (Number.isFinite(r.orig_gb) ? r.orig_gb : 0), 0);
  const afterGb = (Number.isFinite(currentSelGb) ? currentSelGb : 0) + addedGb;
  return {
    newIds: newRows.map((r) => r.id),
    newCount: newRows.length,
    alreadyCount,
    addedGb,
    afterGb,
    afterBudget: calcStorageBudget(afterGb, targetTb),
  };
}

export function sanitizeCsvCell(val: unknown): string {
  let s = String(val ?? "").replace(/[\r\n]+/g, " ");
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
  if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildSelectedCsv(rows: CatalogRow[]): string {
  const header = [
    "시트",
    "카테고리",
    "모델명",
    "모달리티",
    "원본용량(GB)",
    "원본용량(TiB)",
    "원본정밀도",
    "라이선스",
    "HF링크",
    "비고",
  ];
  const lines = [header.map(sanitizeCsvCell).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.sheetLabel || r.sheetKey || "",
        r.cat,
        r.model,
        r.mod,
        r.orig_gb,
        fmtTiB(r.orig_gb),
        r.prec,
        r.lic,
        r.link_url,
        r.note,
      ]
        .map(sanitizeCsvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

export function fmtTB(gb: number): string {
  return gbToTb(gb).toFixed(2);
}

export function fmtTiB(gb: number): string {
  return gbToTiB(gb).toFixed(2);
}

export function fmtTbAsTiB(tb: number): string {
  return tbToTiB(tb).toFixed(2);
}

export function calcStorageBudget(selGb: number, targetTb: number): StorageBudget {
  const safeSelGb = Number.isFinite(selGb) && selGb > 0 ? selGb : 0;
  const safeTargetTb = Number.isFinite(targetTb) && targetTb > 0 ? Math.min(500, Math.max(1, targetTb)) : 30;
  const selTb = gbToTb(safeSelGb);
  const selTiB = gbToTiB(safeSelGb);
  const targetTiB = tbToTiB(safeTargetTb);
  const rawPct = (selTb / safeTargetTb) * 100;
  return {
    selGb: safeSelGb,
    selTb,
    selTiB,
    targetTb: safeTargetTb,
    targetTiB,
    rawPct,
    barPct: Math.min(100, Math.max(0, rawPct)),
    isOver: rawPct > 100,
    isWarn: rawPct > 85 && rawPct <= 100,
    remainingTb: safeTargetTb - selTb,
    remainingTiB: targetTiB - selTiB,
  };
}

export function fmtMem(gb: number): string {
  if (gb >= 1000) return `${(gb / 1024).toFixed(2)} TB`;
  return `${gb.toFixed(1)} GB`;
}

export function fmtRam(gb: number): string {
  const safe = Number.isFinite(gb) && gb > 0 ? gb : 0;
  if (safe >= 1024) {
    const tb = Number((safe / 1024).toFixed(1));
    return `${Number.isInteger(tb) ? tb.toFixed(0) : tb.toFixed(1)} TB`;
  }
  const rounded = Number(safe.toFixed(1));
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}G`;
}

/** Single-decimal precision VRAM formatter without double-rounding integer/fractional scenario requirements */
export function fmtVramReq(gb: number): string {
  const safe = Number.isFinite(gb) && gb > 0 ? gb : 0;
  const rounded = Number(safe.toFixed(1));
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}G`;
}

/** Positive NVMe spill formatter — preserves integer GB for >=10G, uses <0.1G for sub-0.05G positive spills so 0G is never shown for positive overflow */
export function fmtNvmeSpill(gb: number): string {
  if (!Number.isFinite(gb) || gb <= 0) return "0G";
  if (gb < 0.05) return "<0.1G";
  if (gb >= 10) return `${gb.toFixed(0)}G`;
  return fmtVramReq(gb);
}

/** 1-decimal spill formatter for performance cards & Markdown (never rounds positive sub-0.05G down to 0.0) */
export function fmtSpillDecimal(gb: number, unit = "G"): string {
  if (!Number.isFinite(gb) || gb <= 0) return `0.0${unit}`;
  if (gb < 0.05) return `<0.1${unit}`;
  return `${gb.toFixed(1)}${unit}`;
}

export function fmtCtxK(k: number): string {
  if (!k || k <= 0) return "0K";
  if (k >= 1024) return `${(k / 1024).toFixed(k % 1024 === 0 ? 0 : 1)}M`;
  return `${Math.round(k)}K`;
}

export function fmtCtx(c: number): string {
  if (!Number.isFinite(c) || c <= 0) return "0";
  if (c < 1024) return String(Math.round(c));
  return fmtCtxK(Math.round(c / 1024));
}

export function fmtNum(v: number | null | undefined, dec = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "-";
  if (v >= 1000) return Math.round(v).toLocaleString("en-US");
  if (v >= 100) return v.toFixed(0);
  return v.toFixed(dec);
}

export function fmtSecMs(sec: number, locale: Locale = "ko"): string {
  if (!Number.isFinite(sec) || sec <= 0) return "-";
  if (sec < 1) return `${Math.round(sec * 1000)} ms`;
  if (sec < 59.95) return locale === "en" ? `${sec.toFixed(2)} s` : `${sec.toFixed(2)} 초`;
  const totalSec = Math.round(sec);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (locale === "en") return s === 0 ? `${m}m` : `${m}m ${s}s`;
  return s === 0 ? `${m}분` : `${m}분 ${s}초`;
}

/** Human-friendly unit for small positive dataset totals (avoids displaying 0.00 TB for 20 KB) */
export function fmtCompactSize(gb: number): string {
  if (!Number.isFinite(gb) || gb <= 0) return "0 GB";
  if (gb < 0.001) return `${Math.max(1, Math.round(gb * 1_000_000))} KB`;
  if (gb < 1) return `${(gb * 1000).toFixed(gb < 0.01 ? 1 : 0)} MB`;
  if (gb >= 1000) return `${(gb / 1000).toFixed(2)} TB`;
  return `${gb.toFixed(2)} GB`;
}

export function isHfSearchUrl(url: string | undefined | null): boolean {
  const s = String(url || "");
  return s.includes("huggingface.co/models?search=") || s.includes("huggingface.co/datasets?search=");
}

export function getHfLinkLabel(row: CatalogRow, locale: Locale = "ko"): string {
  if (isHfSearchUrl(row.link_url)) return locale === "en" ? "HF Search ↗" : "HF 검색 ↗";
  if (row.sheetKey === "s4" || row.link_url.includes("/datasets/")) {
    return locale === "en" ? "Dataset Card ↗" : "데이터셋 카드 ↗";
  }
  return locale === "en" ? "Model Card ↗" : "모델 카드 ↗";
}

export function getGatedKind(lic: string | undefined | null): "manual" | "auto" | "gated" | null {
  const s = String(lic || "").toLowerCase();
  if (!s.includes("gated")) return null;
  if (s.includes("gated:manual")) return "manual";
  if (s.includes("gated:auto")) return "auto";
  return "gated";
}

export function isCommercialTagLic(lic: string | undefined | null): boolean {
  const s = String(lic || "").toLowerCase();
  if (!s) return false;
  if (
    s.includes("nc") ||
    s.includes("non-commercial") ||
    s.includes("restrict") ||
    s.includes("$") ||
    s.includes("미기재") ||
    s.includes("unspecified")
  )
    return false;
  return /\b(apache-2\.0|mit|bsd|cc-by-4\.0|cc0|isc|unlicense)\b/.test(s);
}

/** Read-only public HF CLI download script for selected items (zero private paths) */
export function buildHfDownloadScript(rows: CatalogRow[]): string {
  const lines: string[] = [
    "#!/usr/bin/env bash",
    "# Open-Weight Model Ark — 선택 항목 Hugging Face 다운로드 예시 (공개 리포 기준)",
    "# 사전 필요: pip install -U huggingface_hub (게이트 항목은 hf auth login 필요)",
    "",
  ];
  for (const r of rows) {
    const safeModel = sanitizeShellComment(r.model);
    if (isHfSearchUrl(r.link_url)) {
      lines.push(`# [검색 링크 · 직접 선택 필요] ${safeModel}: ${r.link_url}`);
      continue;
    }
    const repo = getRepoId(r);
    if (repo === "<HF_ORG/MODEL_REPO>") {
      lines.push(`# [URL 확인 필요] ${safeModel}: ${r.link_url}`);
      continue;
    }
    const slug = sanitizeShellToken(r.slug || r.model, "model");
    const isDs = r.sheetKey === "s4" || r.link_url.includes("/datasets/");
    const dsFlag = isDs ? " --repo-type dataset" : "";
    const gated = getGatedKind(r.lic);
    const gateNote = gated ? ` [gated:${gated}]` : "";
    lines.push(`# ${safeModel} (${fmtGB(r.orig_gb, isDs)} GB · ${sanitizeShellComment(r.lic)})${gateNote}`);
    lines.push(`huggingface-cli download${dsFlag} ${repo} --local-dir ./models/${slug}`);
  }
  return `${lines.join("\n")}\n`;
}

export interface StoragePlanDiff {
  commonIds: string[];
  addedIds: string[];
  removedIds: string[];
  addedGb: number;
  removedGb: number;
  replaceAfterGb: number;
  mergeAfterGb: number;
  replaceBudget: StorageBudget;
  mergeBudget: StorageBudget;
}

export function calcStoragePlanDiff(
  currentSelected: Set<string>,
  plan: SavedStoragePlan,
  rowsById: Record<string, CatalogRow>,
  currentSelGb: number,
  currentTargetTb: number,
): StoragePlanDiff {
  const planValidIds = Array.from(new Set(plan.ids.filter((id) => Object.hasOwn(rowsById, id))));
  const planSet = new Set(planValidIds);
  const commonIds: string[] = [];
  const addedIds: string[] = [];
  const removedIds: string[] = [];
  for (const id of planValidIds) {
    if (currentSelected.has(id)) commonIds.push(id);
    else addedIds.push(id);
  }
  for (const id of currentSelected) {
    if (Object.hasOwn(rowsById, id) && !planSet.has(id)) removedIds.push(id);
  }
  const sumGb = (ids: string[]) => ids.reduce((s, id) => s + (Object.hasOwn(rowsById, id) ? rowsById[id]?.orig_gb || 0 : 0), 0);
  const addedGb = sumGb(addedIds);
  const removedGb = sumGb(removedIds);
  const replaceAfterGb = sumGb(planValidIds);
  const mergeAfterGb = (Number.isFinite(currentSelGb) ? currentSelGb : 0) + addedGb;
  return {
    commonIds,
    addedIds,
    removedIds,
    addedGb,
    removedGb,
    replaceAfterGb,
    mergeAfterGb,
    replaceBudget: calcStorageBudget(replaceAfterGb, plan.targetTb),
    mergeBudget: calcStorageBudget(mergeAfterGb, currentTargetTb),
  };
}

/** Items whose single removal brings total storage within targetTb (smallest sacrifice first) */
export function findSingleRemovalFixes(selRows: CatalogRow[], selGb: number, targetTb: number): CatalogRow[] {
  const overGb = selGb - targetTb * 1000;
  if (overGb <= 0) return [];
  return selRows
    .filter((r) => r.orig_gb >= overGb)
    .sort((a, b) => a.orig_gb - b.orig_gb);
}

export function buildSelectionExportJson(
  rows: CatalogRow[],
  targetTb: number,
  catalogGeneratedAt: string,
): string {
  const payload: StoragePlanExportV1 = {
    format: "open-weight-ark-selection-v1",
    generatedAt: catalogGeneratedAt || "",
    targetTb: Math.min(500, Math.max(1, Math.round(targetTb) || 30)),
    items: rows.map((r) => ({ id: r.id, slug: r.slug })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export type SelectionImportResult =
  | {
      ok: true;
      validIds: string[];
      mismatchedSlugs: { id: string; expectedSlug: string; actualSlug: string }[];
      missingIds: string[];
      targetTb: number;
      generatedAt: string;
    }
  | { ok: false; error: string };

export function parseSelectionImportJson(
  raw: string,
  rowsById: Record<string, CatalogRow>,
): SelectionImportResult {
  try {
    const parsed = JSON.parse(raw) as Partial<StoragePlanExportV1>;
    if (!parsed || typeof parsed !== "object" || parsed.format !== "open-weight-ark-selection-v1") {
      return { ok: false, error: "지원하지 않는 보관안 파일 형식입니다 (open-weight-ark-selection-v1 필요)." };
    }
    if (!Array.isArray(parsed.items)) {
      return { ok: false, error: "보관안 파일에 items 목록이 없습니다." };
    }
    if (parsed.items.length > 2000) {
      return { ok: false, error: "항목 수가 허용 상한(2,000건)을 초과합니다." };
    }
    const rawTb = Number(parsed.targetTb);
    const targetTb = Number.isFinite(rawTb) ? Math.min(500, Math.max(1, Math.round(rawTb))) : 30;
    const seen = new Set<string>();
    const validIds: string[] = [];
    const mismatchedSlugs: { id: string; expectedSlug: string; actualSlug: string }[] = [];
    const missingIds: string[] = [];
    for (const item of parsed.items) {
      if (!item || typeof item.id !== "string") continue;
      const id = item.id.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const row = rowsById[id];
      if (!row) {
        missingIds.push(id);
        continue;
      }
      if (typeof item.slug === "string" && item.slug && item.slug !== row.slug) {
        mismatchedSlugs.push({ id, expectedSlug: item.slug, actualSlug: row.slug });
      }
      validIds.push(id);
    }
    return {
      ok: true,
      validIds,
      mismatchedSlugs,
      missingIds,
      targetTb,
      generatedAt: typeof parsed.generatedAt === "string" ? parsed.generatedAt : "",
    };
  } catch {
    return { ok: false, error: "JSON 구문을 해석할 수 없습니다." };
  }
}
