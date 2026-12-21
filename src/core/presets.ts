/* Hardware Presets (100% mouse-click, zero hardware probing) & Pure Formatters */
import { getModSearchAliases, tPlatform, tRole } from "./i18n";
import type {
  ArchFamily,
  CatalogRow,
  HwBudget,
  HwPreset,
  HwSpec,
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
export const RAM_OPTS = [16, 24, 32, 36, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048, 3072] as const;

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
  const pi = PLAT_BY_ID[hw.plat];
  if (!pi) return null;
  if (hw.profile) {
    const hinted = HW_PRESET_BY_ID[hw.profile];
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
  const p = PLAT_BY_ID[hw.plat] || PLAT_BY_ID.ada;
  const isUnified = p.unified;
  const isCpuOnly = p.cpuOnly;
  const ramTotal = hw.ram;
  const vramTotal = isCpuOnly
    ? 0
    : isUnified
      ? Math.round(ramTotal * (hw.plat === "apple" ? 0.78 : hw.plat === "nvidia_uma" ? 0.88 : 0.8))
      : hw.vram * hw.gpus;
  const osReserve = isUnified
    ? Math.max(4, ramTotal * (hw.plat === "nvidia_uma" ? 0.1 : 0.14))
    : Math.max(4, Math.min(24, ramTotal * 0.08));
  const vramReserve = isCpuOnly
    ? 0
    : isUnified
      ? Math.max(3, vramTotal * (hw.plat === "nvidia_uma" ? 0.05 : 0.06))
      : Math.max(1.2, hw.gpus * 1.1);
  const usableVram = Math.max(0, vramTotal - vramReserve);
  const usableRam = Math.max(0, ramTotal - osReserve);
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
    (hw.plat === "nvidia_uma" || (hw.plat === "apple" && hw.gpus > 1)) && matchedPid && HW_PRESET_BY_ID[matchedPid]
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
  return famId && tax.archFamilies[famId] ? tax.archFamilies[famId] : null;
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
  if (gb >= 1024) {
    const tb = gb / 1024;
    return `${Number.isInteger(tb) ? tb : tb.toFixed(1)} TB`;
  }
  return `${gb}G`;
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
  if (s.includes("nc") || s.includes("non-commercial") || s.includes("restrict") || s.includes("$")) return false;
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
  const planValidIds = Array.from(new Set(plan.ids.filter((id) => Boolean(rowsById[id]))));
  const planSet = new Set(planValidIds);
  const commonIds: string[] = [];
  const addedIds: string[] = [];
  const removedIds: string[] = [];
  for (const id of planValidIds) {
    if (currentSelected.has(id)) commonIds.push(id);
    else addedIds.push(id);
  }
  for (const id of currentSelected) {
    if (rowsById[id] && !planSet.has(id)) removedIds.push(id);
  }
  const sumGb = (ids: string[]) => ids.reduce((s, id) => s + (rowsById[id]?.orig_gb || 0), 0);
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
