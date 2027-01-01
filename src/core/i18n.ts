/* Pure TypeScript Tier 1 i18n Domain Vocabulary & Helpers (Zero React/DOM coupling) */
import type { Locale, Modality, ModeId, PlatformId, PrecisionGroup, ScenarioId, SheetKey } from "./types";

export const APP_VERSION = "v4.0";
export const DEFAULT_LOCALE: Locale = "ko";
export const STORAGE_LANG_KEY = "open_weight_ark_lang_v1";

export function normalizeLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (s === "ko" || s === "kr") return "ko";
  if (s === "en") return "en";
  return null;
}

export const MODALITY_KEYS: readonly Modality[] = [
  "텍스트",
  "멀티모달",
  "이미지/영상",
  "음성",
  "3D/비전",
  "과학/바이오",
] as const;

const MOD_MAP: Record<Modality, { ko: string; en: string; code: string; searchAliases: string }> = {
  "텍스트": { ko: "텍스트", en: "Text", code: "text", searchAliases: "text llm language chat coding" },
  "멀티모달": { ko: "멀티모달", en: "Multimodal", code: "multimodal", searchAliases: "multimodal vlm vision ocr gui agent" },
  "이미지/영상": { ko: "이미지/영상", en: "Image / Video", code: "image-video", searchAliases: "image video dit diffusion world model" },
  "음성": { ko: "음성", en: "Audio / Speech", code: "audio", searchAliases: "audio speech asr tts music sfx voice" },
  "3D/비전": { ko: "3D/비전", en: "3D / Vision", code: "3d-vision", searchAliases: "3d vision depth segmentation mesh geometry" },
  "과학/바이오": { ko: "과학/바이오", en: "Science / Bio", code: "science-bio", searchAliases: "science bio protein dna chemistry math" },
};

const MOD_CODE_TO_KEY: Record<string, Modality> = {
  text: "텍스트",
  multimodal: "멀티모달",
  "image-video": "이미지/영상",
  image: "이미지/영상",
  video: "이미지/영상",
  audio: "음성",
  speech: "음성",
  "3d-vision": "3D/비전",
  "3d": "3D/비전",
  vision: "3D/비전",
  "science-bio": "과학/바이오",
  science: "과학/바이오",
  bio: "과학/바이오",
};

/** Normalize catalog modality filter ("전체"/"all"/"" -> "all", EN alias or Korean Modality -> canonical Modality) */
export function normalizeModFilter(raw: string | null | undefined): "all" | Modality {
  if (!raw) return "all";
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "전체" || trimmed.toLowerCase() === "all") return "all";
  if ((MODALITY_KEYS as readonly string[]).includes(trimmed)) return trimmed as Modality;
  const byCode = MOD_CODE_TO_KEY[trimmed.toLowerCase()];
  if (byCode) return byCode;
  return "all";
}

export function modToUrlCode(mod: "all" | Modality): string | undefined {
  if (mod === "all") return undefined;
  return MOD_MAP[mod]?.code ?? mod;
}

export function tMod(mod: string, locale: Locale = "ko"): string {
  const entry = MOD_MAP[mod as Modality];
  if (!entry) return mod;
  return locale === "en" ? entry.en : entry.ko;
}

export function getModSearchAliases(mod: string): string {
  return MOD_MAP[mod as Modality]?.searchAliases || "";
}

const ROLE_MAP: Record<string, { ko: string; en: string }> = {
  llm_dense: { ko: "밀집 LLM", en: "Dense LLM" },
  llm_moe: { ko: "희소 MoE LLM", en: "Sparse MoE LLM" },
  llm_dllm: { ko: "확산/Flow LLM", en: "Diffusion / Flow LLM" },
  vlm_ocr: { ko: "전용 OCR VLM", en: "Dedicated OCR VLM" },
  vlm_gui: { ko: "GUI·CUA 에이전트", en: "GUI / CUA Agent" },
  vla_robot: { ko: "로보틱스 VLA", en: "Robotics VLA" },
  math_prover: { ko: "형식 수학 증명기", en: "Formal Math Prover" },
  img_dit: { ko: "이미지 생성 DiT", en: "Image Gen DiT" },
  vid_dit: { ko: "영상 생성 DiT", en: "Video Gen DiT" },
  vid_sr: { ko: "영상 업스케일·SR", en: "Video Upscale / SR" },
  vid_avatar: { ko: "아바타·립싱크 영상", en: "Avatar / Lip-Sync Video" },
  world_model: { ko: "인터랙티브 월드 모델", en: "Interactive World Model" },
  rag_embed: { ko: "임베딩 (RAG)", en: "Embedding (RAG)" },
  rag_rerank: { ko: "리랭커 (RAG)", en: "Reranker (RAG)" },
  audio_asr: { ko: "음성 인식 (ASR)", en: "Speech Recognition (ASR)" },
  audio_tts: { ko: "음성 합성 (TTS)", en: "Text-to-Speech (TTS)" },
  audio_music: { ko: "음악 생성", en: "Music Generation" },
  audio_sfx: { ko: "효과음·오디오 생성", en: "SFX / Audio Gen" },
  audio_sep: { ko: "음원 분리 (Audio Sep)", en: "Audio Source Separation" },
  audio_omni: { ko: "옴니 오디오 LLM", en: "Omni Audio LLM" },
  audio_s2s: { ko: "실시간 음성 대화 (S2S)", en: "Speech-to-Speech (S2S)" },
  audio_vc: { ko: "음성 변환 (VC)", en: "Voice Conversion (VC)" },
  gen_3d: { ko: "3D 에셋 생성", en: "3D Asset Generation" },
  vision_geo: { ko: "3D 비전·기하 추정", en: "3D Vision / Geometry" },
  bio_science: { ko: "과학·바이오 추론", en: "Science / Bio Inference" },
  helper: { ko: "보조 인코더·VAE·드래프터", en: "Helper / Encoder / VAE" },
  lora: { ko: "어댑터·LoRA", en: "Adapter / LoRA" },
  dataset: { ko: "데이터셋", en: "Dataset" },
};

export function tRole(role: string | undefined | null, locale: Locale = "ko"): string {
  if (!role) return "";
  const entry = ROLE_MAP[role];
  if (!entry) return role;
  return locale === "en" ? entry.en : entry.ko;
}

const DOMAIN_MAP: Record<string, { ko: string; en: string }> = {
  all: { ko: "전체", en: "All" },
  general: { ko: "🧠 범용·VLM·확산", en: "🧠 General · VLM · dLLM" },
  vlm: { ko: "👁️ 비전·멀티모달", en: "👁️ Vision · VLM" },
  coding: { ko: "💻 코딩·에이전트", en: "💻 Coding · Agent" },
  uncensored: { ko: "🔓 무검열·RP", en: "🔓 Uncensored · RP" },
  cyber: { ko: "🛡️ 보안·Cyber", en: "🛡️ Security · Cyber" },
  rag: { ko: "🔎 RAG", en: "🔎 RAG" },
  ocr: { ko: "📄 전용 OCR", en: "📄 OCR" },
  gui: { ko: "🖱️ GUI·CUA", en: "🖱️ GUI · CUA" },
  image: { ko: "🎨 이미지", en: "🎨 Image" },
  video: { ko: "🎬 영상", en: "🎬 Video" },
  "3d": { ko: "🧊 3D·비전·월드", en: "🧊 3D · Vision · World" },
  audio: { ko: "🎙️ 음성·음악", en: "🎙️ Audio · Music" },
  science: { ko: "🧬 수학·과학·VLA", en: "🧬 Math · Science · VLA" },
};

export function tDomain(domId: string, locale: Locale = "ko"): string {
  const entry = DOMAIN_MAP[domId];
  if (!entry) return domId;
  return locale === "en" ? entry.en : entry.ko;
}

const SHEET_MAP: Record<SheetKey, { shortKo: string; shortEn: string; fullKo: string; fullEn: string; descEn: string }> = {
  s1: {
    shortKo: "1. 일반·MoE",
    shortEn: "1. General · MoE",
    fullKo: "1. 일반·초대형 MoE·전 도메인",
    fullEn: "1. General · Frontier MoE · All Domains",
    descEn: "Frontier MoE/Dense LLMs, VLMs, Diffusion LLMs, OCR, GUI Agents, Image/Video/World, Audio, 3D/Vision, Math & Bio models.",
  },
  s2: {
    shortKo: "2. 무검열·보안",
    shortEn: "2. Uncensored · Cyber",
    fullKo: "2. 무검열·Cyber LLM",
    fullEn: "2. Uncensored · Cyber LLM",
    descEn: "Uncensored / abliterated community models and security/cyber-defense specialized LLMs.",
  },
  s3: {
    shortKo: "3. LoRA",
    shortEn: "3. LoRA",
    fullKo: "3. 어댑터·LoRA",
    fullEn: "3. Adapters · LoRA",
    descEn: "Distillation, acceleration, and specialty LoRA adapters linked to base models.",
  },
  s4: {
    shortKo: "4. 데이터셋",
    shortEn: "4. Datasets",
    fullKo: "4. 데이터셋",
    fullEn: "4. Datasets",
    descEn: "Open pretraining, post-training, coding, math, and multimodal benchmark/alignment datasets.",
  },
};

export function tSheet(key: SheetKey, locale: Locale = "ko", variant: "short" | "full" = "short"): string {
  const s = SHEET_MAP[key];
  if (!s) return key;
  if (variant === "full") return locale === "en" ? s.fullEn : s.fullKo;
  return locale === "en" ? s.shortEn : s.shortKo;
}

export function tSheetDesc(key: SheetKey, fallbackKo: string, locale: Locale = "ko"): string {
  if (locale === "en") return SHEET_MAP[key]?.descEn || fallbackKo;
  return fallbackKo;
}

const PGRP_MAP: Record<PrecisionGroup, { ko: string; en: string }> = {
  bf16: { ko: "BF16/FP16 원본", en: "BF16/FP16 Original" },
  native: { ko: "네이티브 FP8/FP4", en: "Native FP8/FP4" },
  compound: { ko: "복합 레포", en: "Compound Repo" },
  dataset: { ko: "데이터셋", en: "Dataset" },
  unreleased: { ko: "원본 미공개", en: "Weights Unreleased" },
};

export function tPgrp(pgrp: string, locale: Locale = "ko"): string {
  const entry = PGRP_MAP[pgrp as PrecisionGroup];
  if (!entry) return pgrp;
  return locale === "en" ? entry.en : entry.ko;
}

const PRESET_GRP_MAP: Record<"desktop" | "server" | "unified" | "apple", { ko: string; en: string }> = {
  desktop: { ko: "🖥️ 데스크톱·컨슈머", en: "🖥️ Desktop · Consumer" },
  server: { ko: "🏢 4·8-way · 풀뱅 서버", en: "🏢 4·8-way · Full-RAM Server" },
  unified: { ko: "⚡ Spark · Strix · CPU", en: "⚡ Spark · Strix · CPU" },
  apple: { ko: "🍎 Apple Silicon (Mac·TB5)", en: "🍎 Apple Silicon (Mac · TB5)" },
};

export function tPresetGroup(grp: "desktop" | "server" | "unified" | "apple", locale: Locale = "ko"): string {
  const entry = PRESET_GRP_MAP[grp];
  return locale === "en" ? entry.en : entry.ko;
}

const MODE_MAP: Record<ModeId, { ko: string; en: string }> = {
  balanced: { ko: "⚖️ 균형 (권장)", en: "⚖️ Balanced (Default)" },
  speed: { ko: "⚡ 풀VRAM 고속", en: "⚡ Full-VRAM Speed" },
  quality: { ko: "🧠 최대 품질·오프로드", en: "🧠 Max Quality · Offload" },
};

export function tMode(mode: ModeId, locale: Locale = "ko"): string {
  return locale === "en" ? MODE_MAP[mode].en : MODE_MAP[mode].ko;
}

const PLAT_MAP: Record<PlatformId, { labelKo: string; labelEn: string; shortKo: string; shortEn: string }> = {
  blackwell: {
    labelKo: "NVIDIA 50xx / PRO 6000 / B200 (Blackwell)",
    labelEn: "NVIDIA 50xx / PRO 6000 / B200 (Blackwell)",
    shortKo: "NVIDIA Blackwell (FP4/FP8)",
    shortEn: "NVIDIA Blackwell (FP4/FP8)",
  },
  ada: {
    labelKo: "NVIDIA 40xx / H100·H200 (Ada·Hopper)",
    labelEn: "NVIDIA 40xx / H100·H200 (Ada·Hopper)",
    shortKo: "NVIDIA Ada/Hopper (FP8)",
    shortEn: "NVIDIA Ada/Hopper (FP8)",
  },
  ampere: {
    labelKo: "NVIDIA 30xx / A100 (Ampere)",
    labelEn: "NVIDIA 30xx / A100 (Ampere)",
    shortKo: "NVIDIA Ampere/A100 (BF16)",
    shortEn: "NVIDIA Ampere/A100 (BF16)",
  },
  nvidia_uma: {
    labelKo: "NVIDIA Blackwell UMA (DGX·RTX Spark / Jetson Thor)",
    labelEn: "NVIDIA Blackwell UMA (DGX·RTX Spark / Jetson Thor)",
    shortKo: "NVIDIA UMA (Spark·Thor)",
    shortEn: "NVIDIA UMA (Spark·Thor)",
  },
  apple: {
    labelKo: "Apple Silicon (통합 · MLX)",
    labelEn: "Apple Silicon (Unified · MLX)",
    shortKo: "Apple Silicon (MLX)",
    shortEn: "Apple Silicon (MLX)",
  },
  amd_gpu: {
    labelKo: "AMD GPU / MI300X (ROCm·Vulkan)",
    labelEn: "AMD GPU / MI300X (ROCm·Vulkan)",
    shortKo: "AMD GPU (ROCm/Vulkan)",
    shortEn: "AMD GPU (ROCm/Vulkan)",
  },
  amd_apu: {
    labelKo: "AMD APU 통합 (Strix Halo)",
    labelEn: "AMD Unified APU (Strix Halo)",
    shortKo: "AMD 통합 APU",
    shortEn: "AMD Unified APU",
  },
  cpu: {
    labelKo: "CPU + 풀뱅 RAM 전용 (EPYC/Xeon)",
    labelEn: "CPU + Full-RAM Only (EPYC/Xeon)",
    shortKo: "CPU + RAM 전용",
    shortEn: "CPU + RAM Only",
  },
};

export function tPlatform(plat: PlatformId, locale: Locale = "ko", short = false): string {
  const p = PLAT_MAP[plat];
  if (!p) return plat;
  if (short) return locale === "en" ? p.shortEn : p.shortKo;
  return locale === "en" ? p.labelEn : p.labelKo;
}

const ENGINE_GROUP_MAP: Record<string, { ko: string; en: string }> = {
  custom_moe: { ko: "커스텀 MoE·극한 오프로드", en: "Custom MoE · Ultra Offload" },
  custom_gpu: { ko: "커스텀 Blackwell/GPU", en: "Custom Blackwell / GPU" },
  gguf: { ko: "범용 GGUF·하이브리드", en: "Universal GGUF · Hybrid" },
  prod: { ko: "프로덕션·풀VRAM", en: "Production · Full VRAM" },
  standard: { ko: "표준 LLM 런타임", en: "Standard LLM Runtime" },
  media: { ko: "이미지·영상 DiT", en: "Image · Video DiT" },
};

export function tEngineGroup(grp: string, fallback: string, locale: Locale = "ko"): string {
  if (locale === "ko") return fallback || ENGINE_GROUP_MAP[grp]?.ko || grp;
  if (grp === "prod" && /apple/i.test(fallback || "")) return "Apple Unified Memory";
  return ENGINE_GROUP_MAP[grp]?.en || fallback || grp;
}

const ROADMAP_TRACK_MAP: Record<string, { titleEn: string; subEn: string }> = {
  attn: {
    titleEn: "① Attention & KV Cache Evolution",
    subEn: "GQA → MLA → Hybrid Linear/GDN → Sparse/SWA & O(1) Conditional Memory",
  },
  moe: {
    titleEn: "② Parameter Efficiency · MoE · Conditional Memory",
    subEn: "Ultra-sparse MoE active ratios (3–5%), looped depth & Engram O(1) lookup",
  },
  spec: {
    titleEn: "③ Speculative Decoding Evolution",
    subEn: "N-gram & EAGLE-3 → Native MTP → Parallel Block/Tree Drafters (DFlash2 · DSpine · DSpark · DMTP)",
  },
  engine: {
    titleEn: "④ Custom Inference Engines & Ultra-Compressed Offloading",
    subEn: "Strata · Basalt · Project Maya · Infernix · TensorFold · Colibri · ik_llama · vLLM · SGLang · MLX",
  },
  frontier_domains: {
    titleEn: "⑤ 2026 Frontier Paradigms (Diffusion LLM · OCR · GUI/CUA · 3D/World · VLA · AI4Science)",
    subEn: "Non-autoregressive text generation, native document OCR, desktop agents, playable worlds & bio foundation models",
  },
};

export function tRoadmapTrack(
  trackId: string,
  fallbackTitle: string,
  fallbackSub: string,
  locale: Locale = "ko",
): { title: string; sub: string } {
  if (locale === "en" && ROADMAP_TRACK_MAP[trackId]) {
    return { title: ROADMAP_TRACK_MAP[trackId].titleEn, sub: ROADMAP_TRACK_MAP[trackId].subEn };
  }
  return { title: fallbackTitle, sub: fallbackSub };
}

export function tScenarioTitle(id: ScenarioId, locale: Locale = "ko"): string {
  if (locale === "en") {
    switch (id) {
      case "extreme":
        return "Extreme Survival Cut";
      case "sweet":
        return "Practical Hybrid · 4-bit Floor";
      case "my_rig":
        return "My Current PC Spec";
      case "optimal":
        return "Optimal (Lossless Full VRAM)";
    }
  }
  switch (id) {
    case "extreme":
      return "똥꼬쇼 최저 구동 컷";
    case "sweet":
      return "실용 하이브리드 · 4비트 하한 컷";
    case "my_rig":
      return "내 현재 PC 스펙 맞춤";
    case "optimal":
      return "최상 컨디션 (원본 풀 VRAM)";
  }
}

export function tCtxOptLabel(v: number, fallbackKo: string, locale: Locale = "ko"): string {
  if (locale === "ko") return fallbackKo;
  switch (v) {
    case 8192:
      return "8K (Light)";
    case 16384:
      return "16K";
    case 32768:
      return "32K (Standard)";
    case 65536:
      return "64K (Coding / Long)";
    case 131072:
      return "128K (Agent)";
    case 262144:
      return "256K (Heavy)";
    case 524288:
      return "512K (Workstation)";
    case 1048576:
      return "1M (Ultra-Long)";
    default:
      return fallbackKo;
  }
}

export function tGateTag(lic: string, locale: Locale = "ko"): { gate?: string; nc?: string; cap?: string } {
  const low = (lic || "").toLowerCase();
  const out: { gate?: string; nc?: string; cap?: string } = {};
  if (low.includes("gated:manual")) out.gate = locale === "en" ? "Manual Gate" : "수동 승인";
  else if (low.includes("gated:auto")) out.gate = locale === "en" ? "Auto Gate" : "자동 승인";
  else if (low.includes("gated")) out.gate = locale === "en" ? "Gated" : "게이트";
  if (/\bnc\b|non-?commercial|cc-by-nc/i.test(low)) out.nc = locale === "en" ? "Non-Commercial" : "비상업";
  if (/\$\d|mau|매출|상한/i.test(low)) out.cap = locale === "en" ? "Revenue/MAU Cap" : "매출/MAU 제한";
  return out;
}
