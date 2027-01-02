/* Open-Weight Model Layer & Expert X-Ray — Pure TypeScript Core Engine (v1.1)
 * Zero React/DOM dependencies: Zod schemas, lossless layer-profile resolution,
 * per-profile/per-layer re-quantization & integer REAP simulator, exact observed
 * non-overlapping HF regex + placement-driven llama.cpp -ot + LoRA recipes,
 * 2-model structural diff, and true compact (~300-token) AI/Agent exporters.
 */
import { z } from "./zod";
import { normalizeReleaseKey } from "./recency";
import type { Locale } from "./types";

export const XRAY_ROLE_KEYS = [
  "embed",
  "lm_head",
  "norm",
  "attn",
  "linear_mixer",
  "router",
  "shared_expert",
  "routed_expert",
  "dense_ffn",
  "memory_table",
  "mtp",
  "vision",
  "audio",
  "other",
] as const;

export type XrayRoleKey = (typeof XRAY_ROLE_KEYS)[number];
export const CRITICAL_ROLES = new Set<XrayRoleKey>(["embed", "lm_head", "norm", "router"]);
export type ProtectionTier = "critical" | "high" | "offload_quant" | "memory_offload" | "prunable" | "neutral";

export interface RoleMeta {
  key: XrayRoleKey;
  labelKo: string;
  labelEn: string;
  shortKo: string;
  shortEn: string;
  tier: ProtectionTier;
  colorDark: string;
  colorLight: string;
  defaultPlacement: "gpu" | "cpu_ram";
  plainKo: string;
  plainEn: string;
  quantAdviceKo: string;
  quantAdviceEn: string;
}

export const ROLE_META: Record<XrayRoleKey, RoleMeta> = {
  embed: {
    key: "embed",
    labelKo: "토큰 임베딩 (Embed)",
    labelEn: "Token Embeddings",
    shortKo: "임베딩",
    shortEn: "Embed",
    tier: "critical",
    colorDark: "#f87171",
    colorLight: "#b91c1c",
    defaultPlacement: "gpu",
    plainKo: "글자(토큰)를 모델 내부 숫자 벡터로 바꾸는 첫 관문입니다.",
    plainEn: "First lookup table turning input tokens into dense hidden vectors.",
    quantAdviceKo: "BF16/Q8_0 유지 권장 (과도 압축 시 희귀어·한국어 품질 급락)",
    quantAdviceEn: "Keep BF16/Q8_0 (aggressive quant hurts rare & multilingual tokens)",
  },
  lm_head: {
    key: "lm_head",
    labelKo: "출력 헤드 (LM Head)",
    labelEn: "Output LM Head",
    shortKo: "출력헤드",
    shortEn: "LM Head",
    tier: "critical",
    colorDark: "#fb923c",
    colorLight: "#c2410c",
    defaultPlacement: "gpu",
    plainKo: "최종 벡터를 다음 토큰 확률 분포로 투영하는 마지막 층입니다.",
    plainEn: "Final vocabulary projection producing next-token logits.",
    quantAdviceKo: "BF16/Q6_K~Q8_0 보호 필수 (로짓 왜곡 방지)",
    quantAdviceEn: "Protect at BF16/Q6_K–Q8_0 to prevent logit distortion",
  },
  norm: {
    key: "norm",
    labelKo: "정규화 · 잔차연결 (Norm / mHC)",
    labelEn: "Norms & Residual (mHC / AttnRes)",
    shortKo: "정규화",
    shortEn: "Norm/mHC",
    tier: "critical",
    colorDark: "#fb7185",
    colorLight: "#be123c",
    defaultPlacement: "gpu",
    plainKo: "각 층 신호 크기를 안정화하고 잔차(mHC/AttnRes)를 섞는 초경량 핵심 가중치입니다.",
    plainEn: "Tiny RMSNorm/LayerNorm and Hyper-Connection residual weights stabilizing activations.",
    quantAdviceKo: "용량이 극소(<0.2%)이므로 무조건 원본 FP32/BF16 고정",
    quantAdviceEn: "Negligible bytes (<0.2%) — always keep original FP32/BF16",
  },
  router: {
    key: "router",
    labelKo: "MoE 라우터 · 게이트 (Router)",
    labelEn: "MoE Router / Gate",
    shortKo: "라우터",
    shortEn: "Router",
    tier: "critical",
    colorDark: "#f472b6",
    colorLight: "#9d174d",
    defaultPlacement: "gpu",
    plainKo: "매 토큰마다 어떤 전문가(Expert)를 호출할지 결정하는 교통정리 스위치입니다.",
    plainEn: "Per-token gating network choosing which top-K experts fire.",
    quantAdviceKo: "절대 저비트 양자화 금지 — BF16/FP32 유지 시 라우팅 붕괴 방지",
    quantAdviceEn: "Never low-bit quantize — keep BF16/FP32 to avoid routing collapse",
  },
  attn: {
    key: "attn",
    labelKo: "어텐션 (GQA / MLA / DSA)",
    labelEn: "Attention (GQA / MLA / DSA)",
    shortKo: "어텐션",
    shortEn: "Attention",
    tier: "high",
    colorDark: "#facc15",
    colorLight: "#854d0e",
    defaultPlacement: "gpu",
    plainKo: "문맥 속 단어들 사이의 관계를 계산하고 KV 캐시를 만드는 핵심 엔진입니다.",
    plainEn: "Contextual attention projections (GQA/MLA/DSA) and KV cache generators.",
    quantAdviceKo: "Q6_K~Q8_0 또는 FP8 권장 · MoE 하이브리드 시 GPU 상주 최우선",
    quantAdviceEn: "Prefer Q6_K–Q8_0/FP8; highest priority to keep GPU-resident",
  },
  linear_mixer: {
    key: "linear_mixer",
    labelKo: "선형 믹서 (GDN / Mamba / Conv)",
    labelEn: "Linear Mixer (GDN / Mamba / Conv)",
    shortKo: "선형믹서",
    shortEn: "Linear/SSM",
    tier: "high",
    colorDark: "#22d3ee",
    colorLight: "#0e7490",
    defaultPlacement: "gpu",
    plainKo: "긴 문맥을 O(1) 고정 상태로 빠르게 훑는 Gated DeltaNet·Mamba·ShortConv 블록입니다.",
    plainEn: "O(1)-state recurrent/linear-attention, Mamba, ShortConv, or Engram/PLE projection blocks.",
    quantAdviceKo: "상태 감쇠(A_log/dt_bias)는 원본 고정, 선형 투영층은 Q6~Q8 권장",
    quantAdviceEn: "Keep state scalars (A_log/dt_bias) original; projections at Q6–Q8",
  },
  shared_expert: {
    key: "shared_expert",
    labelKo: "공유 전문가 (Shared Expert)",
    labelEn: "Shared MoE Expert",
    shortKo: "공유전문가",
    shortEn: "Shared Exp",
    tier: "high",
    colorDark: "#fbbf24",
    colorLight: "#92400e",
    defaultPlacement: "gpu",
    plainKo: "라우팅 결과와 무관하게 모든 토큰에 매번 참여하는 상시 지식 전문가입니다.",
    plainEn: "Always-on MoE expert active for every token regardless of router choice.",
    quantAdviceKo: "매 토큰 호출되므로 GPU 상주 + Q6_K~Q8_0 고품질 유지 효과 극대",
    quantAdviceEn: "Fires on 100% of tokens — keep GPU-resident at Q6_K–Q8_0",
  },
  dense_ffn: {
    key: "dense_ffn",
    labelKo: "밀집 FFN (Dense / First-K)",
    labelEn: "Dense FFN (incl. First-K Dense)",
    shortKo: "밀집FFN",
    shortEn: "Dense FFN",
    tier: "high",
    colorDark: "#a3e635",
    colorLight: "#3f6212",
    defaultPlacement: "gpu",
    plainKo: "전체 Dense 층 또는 MoE 모델 초반 안정화 구간(first_k_dense_replace)의 밀집 신경망입니다.",
    plainEn: "Standard dense feed-forward blocks or MoE early stabilization layers.",
    quantAdviceKo: "MoE 모델의 First-K Dense층은 비중이 작고 민감하므로 Q6~Q8 + GPU 상주 권장",
    quantAdviceEn: "In MoE models, early Dense layers are small & sensitive — keep Q6–Q8 on GPU",
  },
  routed_expert: {
    key: "routed_expert",
    labelKo: "라우팅 전문가 (Routed Experts)",
    labelEn: "Routed MoE Experts",
    shortKo: "전문가군",
    shortEn: "Routed Exp",
    tier: "offload_quant",
    colorDark: "#4ade80",
    colorLight: "#166534",
    defaultPlacement: "cpu_ram",
    plainKo: "MoE 모델의 핵심 희소 지식 저장소로, 토큰마다 극소수(Top-K) 전문가만 활성화됩니다(모델별 실제 비중은 상단 해부 요약 참조).",
    plainEn: "Sparse MoE expert bank where only a small Top-K subset fires per token (see the model summary above for the exact byte share).",
    quantAdviceKo: "재양자화(Q4_K/MXFP4/IQ3) 및 CPU RAM 오프로드(-ot)의 1순위 대상",
    quantAdviceEn: "Primary target for aggressive quant (Q4/MXFP4/IQ3) & CPU RAM offload",
  },
  memory_table: {
    key: "memory_table",
    labelKo: "O(1) 메모리 테이블 (Engram / PLE)",
    labelEn: "O(1) Lookup Memory Table (Engram / PLE)",
    shortKo: "메모리표",
    shortEn: "Engram/PLE",
    tier: "memory_offload",
    colorDark: "#c084fc",
    colorLight: "#6d28d9",
    defaultPlacement: "cpu_ram",
    plainKo: "행렬곱 없이 토큰·N-gram 해시로 조회(O(1) gather)하는 거대 임베딩 테이블(Engram/PLE)입니다.",
    plainEn: "Pure O(1) lookup embedding tables (Engram, N-gram PLE, Gemma4 PLE; linear projections separated).",
    quantAdviceKo: "조회 전용 표는 RAM/NVMe 오프로드 후보(실제 전송 비용은 커널/PCIe에 따라 다름) · 필수 구성요소이므로 삭제 금지",
    quantAdviceEn: "Lookup tables are prime RAM/NVMe offload candidates (PCIe transfer cost depends on kernel); required weight, do not drop",
  },
  mtp: {
    key: "mtp",
    labelKo: "MTP / 추측 디코딩 헤드",
    labelEn: "MTP / Speculative Head",
    shortKo: "MTP헤드",
    shortEn: "MTP",
    tier: "prunable",
    colorDark: "#38bdf8",
    colorLight: "#0369a1",
    defaultPlacement: "gpu",
    plainKo: "다음 2~N번째 토큰을 미리 추측해 속도를 높이는 보조 헤드입니다(기본 추론에는 선택).",
    plainEn: "Multi-Token Prediction layers for speculative decoding (optional unless engine requires MTP).",
    quantAdviceKo: "추측 디코딩 미사용 시 절제(Drop) 검토 가능 (단독 드래프터 리포는 본체이므로 제외)",
    quantAdviceEn: "Optional drop if not using MTP speculation (except standalone drafter repos)",
  },
  vision: {
    key: "vision",
    labelKo: "비전 인코더 · 프로젝터 (Vision)",
    labelEn: "Vision Tower & Projector",
    shortKo: "비전",
    shortEn: "Vision",
    tier: "prunable",
    colorDark: "#60a5fa",
    colorLight: "#1d4ed8",
    defaultPlacement: "gpu",
    plainKo: "이미지·영상을 토큰으로 변환하는 시각 모듈(vision/visual/mm_projector)입니다.",
    plainEn: "Image/video vision encoder and multimodal projector weights.",
    quantAdviceKo: "순수 텍스트 전용 운용 시 분리(mmproj 별도화 또는 Drop) 가능",
    quantAdviceEn: "Can be stripped or split into separate mmproj for text-only serving",
  },
  audio: {
    key: "audio",
    labelKo: "오디오 · 음성 모듈 (Audio)",
    labelEn: "Audio / Speech Tower",
    shortKo: "오디오",
    shortEn: "Audio",
    tier: "prunable",
    colorDark: "#2dd4bf",
    colorLight: "#115e59",
    defaultPlacement: "gpu",
    plainKo: "음성 입력/출력을 처리하는 오디오 인코더·토크나이저(audio/asr/talker)입니다.",
    plainEn: "Speech/audio encoder, ASR perception, talker, or vocoder submodules.",
    quantAdviceKo: "텍스트 전용 사용 시 제거 가능 · 음성 사용 시 BF16/Q8 유지 권장",
    quantAdviceEn: "Optional for text-only serving; keep BF16/Q8 if using voice",
  },
  other: {
    key: "other",
    labelKo: "기타 특수 모듈",
    labelEn: "Other Specialized Modules",
    shortKo: "기타",
    shortEn: "Other",
    tier: "neutral",
    colorDark: "#94a3b8",
    colorLight: "#475569",
    defaultPlacement: "gpu",
    plainKo: "모델 고유 보조 모듈(드래프터 코드북, 구조 예측 등)입니다.",
    plainEn: "Model-specific auxiliary weights (drafter codebooks, domain modules).",
    quantAdviceKo: "원본 정밀도 유지 권장",
    quantAdviceEn: "Keep original precision unless explicitly verified",
  },
};

export interface MixerMeta {
  id: string;
  short: string;
  shortKo: string;
  labelKo: string;
  labelEn: string;
  colorDark: string;
  colorLight: string;
}

export const MIXER_META: Record<string, MixerMeta> = {
  mla_dsa: { id: "mla_dsa", short: "MLA+DSA", shortKo: "MLA + 희소 인덱서", labelKo: "MLA + 희소 인덱서(DSA)", labelEn: "MLA + Sparse Indexer (DSA)", colorDark: "#c084fc", colorLight: "#6d28d9" },
  sparse_attn: { id: "sparse_attn", short: "Sparse Attn", shortKo: "희소 어텐션(DSA)", labelKo: "희소 어텐션 + 인덱서(DSA)", labelEn: "Sparse Attention + Indexer (DSA)", colorDark: "#e879f9", colorLight: "#a21caf" },
  compressed_attn: { id: "compressed_attn", short: "Compressed", shortKo: "압축 어텐션", labelKo: "압축 어텐션 (KV/Block Compressor)", labelEn: "Compressed Attention (Compressor)", colorDark: "#60a5fa", colorLight: "#1d4ed8" },
  mla: { id: "mla", short: "MLA", shortKo: "저랭크 어텐션(MLA)", labelKo: "저랭크 어텐션(MLA)", labelEn: "Multi-Head Latent Attn (MLA)", colorDark: "#a78bfa", colorLight: "#5b21b6" },
  full_attn: { id: "full_attn", short: "Full Attn", shortKo: "풀 어텐션(GQA)", labelKo: "풀 어텐션(GQA/MHA)", labelEn: "Full Attention (GQA/MHA)", colorDark: "#facc15", colorLight: "#854d0e" },
  swa_attn: { id: "swa_attn", short: "SWA", shortKo: "슬라이딩 윈도우(SWA)", labelKo: "슬라이딩 윈도우(SWA)", labelEn: "Sliding Window Attn (SWA)", colorDark: "#fb923c", colorLight: "#c2410c" },
  linear_gdn: { id: "linear_gdn", short: "GDN", shortKo: "선형 어텐션(GDN)", labelKo: "선형 어텐션(GDN)", labelEn: "Gated DeltaNet (Linear)", colorDark: "#22d3ee", colorLight: "#0e7490" },
  linear_kda: { id: "linear_kda", short: "KDA", shortKo: "선형 어텐션(KDA)", labelKo: "선형 어텐션(KDA)", labelEn: "Kimi Delta Attn (Linear)", colorDark: "#38bdf8", colorLight: "#0369a1" },
  mamba: { id: "mamba", short: "Mamba", shortKo: "Mamba / SSM", labelKo: "Mamba / SSM", labelEn: "Mamba / State Space", colorDark: "#2dd4bf", colorLight: "#0f766e" },
  conv: { id: "conv", short: "Conv", shortKo: "숏 컨볼루션(Conv)", labelKo: "숏 컨볼루션(ShortConv)", labelEn: "Short Convolution", colorDark: "#34d399", colorLight: "#047857" },
  hybrid_attn_ssm: { id: "hybrid_attn_ssm", short: "Attn+SSM", shortKo: "어텐션+SSM 복합", labelKo: "어텐션+SSM 복합", labelEn: "Attention + SSM Hybrid", colorDark: "#818cf8", colorLight: "#4338ca" },
  none: { id: "none", short: "FFN Only", shortKo: "믹서 없음(순수 FFN)", labelKo: "믹서 없음(순수 FFN/MoE)", labelEn: "No Mixer (FFN/MoE Only)", colorDark: "#64748b", colorLight: "#475569" },
};

//
// Zod Schemas
//

const SAFETENSORS_DTYPE_BITS: Record<string, number> = {
  BOOL: 8,
  U8: 8,
  I8: 8,
  F8_E4M3: 8,
  F8_E5M2: 8,
  F8_E8M0: 8,
  F4: 4,
  U4: 4,
  I4: 4,
  U16: 16,
  I16: 16,
  F16: 16,
  BF16: 16,
  U32: 32,
  I32: 32,
  F32: 32,
  U64: 64,
  I64: 64,
  F64: 64,
  C64: 64,
};

const XRAY_LAYER_ROLE_KEYS = [
  "attn",
  "linear_mixer",
  "router",
  "shared_expert",
  "routed_expert",
  "dense_ffn",
  "memory_table",
  "norm",
  "other",
] as const;

function isValidStrictIsoDateTime(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(s);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return false;
  if (m[8] !== undefined && (Number(m[8]) > 23 || Number(m[9]) > 59)) return false;
  return !Number.isNaN(Date.parse(s));
}

const IsoDateTimeStringSchema = z.string().min(10).refine(isValidStrictIsoDateTime, {
  message: "Invalid ISO-8601 calendar timestamp",
});

function isValidReleaseDate(s: string): boolean {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(s);
  if (!m) return false;
  const year = Number(m[1]);
  if (year < 1900 || year > 2999) return false;
  if (m[2] === undefined) return true;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return false;
  if (m[3] === undefined) return true;
  const day = Number(m[3]);
  if (day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

const ReleaseDateStringSchema = z.string().refine(isValidReleaseDate, {
  message: "Invalid release date (expected YYYY, YYYY-MM, or valid YYYY-MM-DD)",
});

export const XrayQuantProfileSchema = z.object({
  primary: z.string(),
  method: z.string().nullable(),
  dtypes: z.array(z.string()),
  isMixedPrecision: z.boolean(),
  routerDtypes: z.array(z.string()),
  expertDtypes: z.array(z.string()),
  attnDtypes: z.array(z.string()),
});

const XrayIndexModelBaseSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  model: z.string().min(1),
  repoId: z.string(),
  repoUrl: z.string().regex(/^https:\/\/[^\s"'<>]+$/, "repoUrl must be a valid https:// URL"),
  cat: z.string(),
  archFamily: z.string().nullable(),
  modelType: z.string().nullable(),
  architectures: z.array(z.string()),
  isMoe: z.boolean(),
  isVlm: z.boolean(),
  hasAudio: z.boolean(),
  isHelper: z.boolean().default(false),
  isComplete: z.boolean().default(false),
  directTensors: z.number().int().nonnegative().default(0),
  propagatedTensors: z.number().int().nonnegative().default(0),
  unprobedTensors: z.number().int().nonnegative().default(0),
  unprobedByRole: z.record(z.string(), z.number().int().positive()).default({}),
  shardOverflowCount: z.number().int().nonnegative().default(0),
  configuredLayers: z.number().int().nullable().default(null),
  routerSlots: z.number().int().nullable().default(null),
  paramsB: z.number().nullable(),
  activeB: z.number().nullable(),
  origGb: z.number(),
  prec: z.string(),
  lic: z.string(),
  released: ReleaseDateStringSchema.nullable().optional(),
  status: z.enum(["ok", "gated", "gguf_only", "non_safetensors", "error"]),
  statusNote: z.string().nullable(),
  commitSha: z.string().nullable(),
  probedAt: IsoDateTimeStringSchema.nullable(),
  headerCoverage: z.enum(["all_shards", "representative_shards", "config_only", "none"]),
  totalShards: z.number().int().nonnegative(),
  probedShards: z.number().int().nonnegative(),
  totalTensors: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
  repoSafetensorsBytes: z.number().int().nonnegative(),
  byteBalancePct: z.number().nullable(),
  numLayers: z.number().int().nonnegative(),
  denseLayers: z.number().int().nonnegative(),
  moeLayers: z.number().int().nonnegative(),
  mtpLayers: z.number().int().nonnegative(),
  hiddenSize: z.number().int().nullable(),
  vocabSize: z.number().int().nullable(),
  tieWordEmbeddings: z.boolean().nullable(),
  numExperts: z.number().int().nullable(),
  numActiveExperts: z.number().int().nullable(),
  numSharedExperts: z.number().int().nullable(),
  firstKDense: z.number().int().nullable(),
  expertLayout: z.enum(["split", "fused_3d", "fused_4d", "fused_2d", "mixed", "none"]),
  mixerKinds: z.array(z.string()),
  quantProfile: XrayQuantProfileSchema,
  roleBytes: z.record(z.string(), z.number().int().nonnegative()),
  scaleBytes: z.number().int().nonnegative(),
  detailPath: z.string().nullable(),
});

function computeDominantQuant(qbytes: Record<string, number>): string {
  let tot = 0;
  let topQ = "UNKNOWN";
  let topB = -1;
  for (const [k, v] of Object.entries(qbytes)) {
    tot += v;
    if (v > topB) {
      topB = v;
      topQ = k;
    }
  }
  if (tot <= 0) return "UNKNOWN";
  return topB / tot >= 0.88 ? topQ : "MIXED";
}

function isValidRawDtypeQuantPair(rawDtype: string, quant: string, tensorKind: string): boolean {
  if (rawDtype === "UNPROBED") return quant === "UNPROBED";
  if (!(rawDtype in SAFETENSORS_DTYPE_BITS)) return false;
  if (tensorKind !== "weight") return quant === rawDtype;
  if (rawDtype === "F8_E4M3" || rawDtype === "F8_E5M2") return quant === "FP8" || quant === "MXFP8";
  if (rawDtype === "I8") return quant === "INT8" || quant === "FP4" || quant === "MXFP4";
  if (rawDtype === "U8") return quant === "U8" || quant === "TERNARY_1.58" || quant === "MXFP4" || quant === "FP4" || quant === "INT4";
  if (rawDtype === "I32") return quant === "I32" || quant === "INT4";
  return quant === rawDtype;
}

function isValidHeaderSource(hsrc: string, layerIdx: number, validLayerIndices: Set<number>): boolean {
  if (
    hsrc === "probed" ||
    hsrc === "unprobed" ||
    hsrc === "partial_direct" ||
    hsrc === "partial_probed" ||
    hsrc === "partial_propagated" ||
    hsrc === "propagated" ||
    hsrc === "propagated_multi"
  ) {
    return true;
  }
  const m = /^propagated_from_L(\d+)$/.exec(hsrc);
  if (!m) return false;
  const srcIdx = Number(m[1]);
  return validLayerIndices.has(srcIdx) && srcIdx !== layerIdx;
}

function sortedStringArrayEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function validateIndexModelInvariants(m: z.infer<typeof XrayIndexModelBaseSchema>, ctx: z.RefinementCtx): void {
  if (m.denseLayers + m.moeLayers > m.numLayers) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["numLayers"],
      message: `denseLayers(${m.denseLayers}) + moeLayers(${m.moeLayers}) exceeds numLayers(${m.numLayers})`,
    });
  }
  if (m.status === "ok" && m.isMoe !== (m.moeLayers > 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["isMoe"],
      message: `status=ok requires isMoe(${m.isMoe}) === (moeLayers(${m.moeLayers}) > 0)`,
    });
  }
  if (m.status === "ok" && !m.isMoe && m.expertLayout !== "none") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expertLayout"],
      message: `isMoe=false requires expertLayout="none", got ${m.expertLayout}`,
    });
  }
  if (m.status === "ok" && (!m.commitSha || !m.commitSha.trim())) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["commitSha"], message: "commitSha must be non-empty when status=ok" });
  }
  if (m.status === "ok" && m.headerCoverage !== "all_shards" && m.headerCoverage !== "representative_shards") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["headerCoverage"], message: "status=ok requires all_shards or representative_shards" });
  }
  if (m.status === "ok" && m.directTensors + m.propagatedTensors + m.unprobedTensors !== m.totalTensors) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["totalTensors"], message: "directTensors + propagatedTensors + unprobedTensors must equal totalTensors" });
  }
  const unprobedSum = Object.values(m.unprobedByRole).reduce((a, b) => a + b, 0);
  if (unprobedSum !== m.unprobedTensors) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["unprobedByRole"], message: "unprobedByRole sum must equal unprobedTensors" });
  }
  if (m.isComplete && (m.unprobedTensors > 0 || m.shardOverflowCount > 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["isComplete"], message: "isComplete=true cannot have unprobedTensors > 0 or shardOverflowCount > 0" });
  }
  if (m.status === "ok" && m.headerCoverage === "all_shards") {
    if (m.totalShards <= 0 || m.probedShards !== m.totalShards || m.propagatedTensors !== 0 || m.unprobedTensors !== 0 || m.directTensors !== m.totalTensors) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["headerCoverage"],
        message: "all_shards requires probedShards===totalShards>0, propagated===0, unprobed===0, direct===totalTensors",
      });
    }
  }
  if (m.status === "ok" && m.isComplete && m.headerCoverage === "representative_shards") {
    if (m.totalShards <= 0 || m.probedShards <= 0 || m.probedShards >= m.totalShards) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["probedShards"],
        message: "complete representative_shards requires 0 < probedShards < totalShards",
      });
    }
  }
  if (m.status === "ok" && m.repoSafetensorsBytes <= 0) {
    if (m.byteBalancePct !== null || m.isComplete) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["repoSafetensorsBytes"],
        message: "repoSafetensorsBytes<=0 cannot carry byteBalancePct or isComplete=true",
      });
    }
  }
  if (m.status === "ok" && m.isComplete) {
    const minHdrRoom = 8 * Math.max(1, m.totalShards || 1);
    if (m.repoSafetensorsBytes > 0 && m.totalBytes + minHdrRoom > m.repoSafetensorsBytes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["totalBytes"],
        message: "isComplete=true cannot exceed repoSafetensorsBytes physical cap (incl. 8B/shard header room)",
      });
    }
    if (m.byteBalancePct === null || m.byteBalancePct > 100.0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["byteBalancePct"],
        message: "isComplete=true requires byteBalancePct <= 100.0",
      });
    }
  }
  for (const issue of validateXrayFlagConsistency(m)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: issue.path,
      message: issue.message,
    });
  }
}

export const XrayIndexModelSchema = XrayIndexModelBaseSchema.superRefine(validateIndexModelInvariants);

export interface XrayFlagIssue {
  path: (string | number)[];
  message: string;
}

/** Strict real-weight consistency check for rebuilt X-Ray artifacts (isVlm vs vision tensors & !isMoe 5-field cleanup). */
export function validateXrayFlagConsistency(
  m: Pick<
    z.infer<typeof XrayIndexModelBaseSchema>,
    | "status"
    | "isVlm"
    | "isMoe"
    | "moeLayers"
    | "expertLayout"
    | "roleBytes"
    | "unprobedByRole"
    | "numExperts"
    | "numActiveExperts"
    | "numSharedExperts"
    | "firstKDense"
    | "routerSlots"
  >,
): XrayFlagIssue[] {
  const issues: XrayFlagIssue[] = [];
  if (m.status !== "ok") return issues;
  const hasRealVision = Number(m.roleBytes.vision || 0) > 0 || Number((m.unprobedByRole || {}).vision || 0) > 0;
  if (m.isVlm !== hasRealVision) {
    issues.push({
      path: ["isVlm"],
      message: `status=ok requires isVlm(${m.isVlm}) === real vision presence(${hasRealVision})`,
    });
  }
  if (m.isMoe !== (m.moeLayers > 0)) {
    issues.push({
      path: ["isMoe"],
      message: `status=ok requires isMoe(${m.isMoe}) === (moeLayers(${m.moeLayers}) > 0)`,
    });
  }
  if (!m.isMoe) {
    if (m.expertLayout !== "none") {
      issues.push({ path: ["expertLayout"], message: `isMoe=false requires expertLayout="none"` });
    }
    const moeFields = [
      ["numExperts", m.numExperts],
      ["numActiveExperts", m.numActiveExperts],
      ["numSharedExperts", m.numSharedExperts],
      ["firstKDense", m.firstKDense],
      ["routerSlots", m.routerSlots],
    ] as const;
    for (const [field, val] of moeFields) {
      if (val !== null) {
        issues.push({
          path: [field],
          message: `isMoe=false requires ${field}=null, got ${val}`,
        });
      }
    }
  }
  return issues;
}

export const XrayIndexModelStrictSchema = XrayIndexModelSchema.superRefine((m, ctx) => {
  for (const issue of validateXrayFlagConsistency(m)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: issue.path, message: issue.message });
  }
});

export const XrayIndexSchema = z.object({
  schemaVersion: z.literal("1.0.0"),
  generatedAt: IsoDateTimeStringSchema,
  stats: z.object({
    totalTargeted: z.number().int().nonnegative(),
    dissected: z.number().int().nonnegative(),
    moeCount: z.number().int().nonnegative(),
    denseCount: z.number().int().nonnegative(),
    skippedCount: z.number().int().nonnegative(),
    allShardsCount: z.number().int().nonnegative(),
    repShardsCount: z.number().int().nonnegative(),
    configOnlyCount: z.number().int().nonnegative(),
  }),
  models: z.array(XrayIndexModelSchema),
});

export const XrayIndexStrictSchema = XrayIndexSchema.extend({
  models: z.array(XrayIndexModelStrictSchema),
});

export const TensorGroupSchema = z.object({
  template: z.string(),
  role: z.string(),
  tensorKind: z.enum(["weight", "quant_aux", "buffer"]).default("weight"),
  isScale: z.boolean(),
  count: z.number().int().nonnegative(),
  shape: z.array(z.number().int()),
  rawDtype: z.string(),
  quant: z.string(),
  bytesPerTensor: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
  params: z.number().int().nonnegative(),
});

export const XrayLayerSchema = z.object({
  index: z.number().int().nonnegative(),
  mixerKind: z.string(),
  ffnKind: z.enum(["moe", "dense", "none"]),
  expertLayout: z.string(),
  numExperts: z.number().int().nonnegative(),
  numActiveExperts: z.number().int().nullable(),
  hasSharedExpert: z.boolean(),
  hasMemoryTable: z.boolean(),
  hasRouterBias: z.boolean(),
  totalBytes: z.number().int().nonnegative(),
  scaleBytes: z.number().int().nonnegative(),
  roleBytes: z.record(z.string(), z.number().int().nonnegative()),
  dominantQuant: z.string(),
  dtypes: z.array(z.string()),
  sensitivity: z.string(),
  headerSource: z.string(),
  tensorCount: z.number().int().nonnegative(),
  unprobedCount: z.number().int().nonnegative().default(0),
  shardCount: z.number().int().nonnegative(),
  sampleShard: z.string(),
  profileId: z.string(),
});

export const XrayAuxBlockSchema = z.object({
  block: z.string().optional(),
  totalBytes: z.number().int().nonnegative(),
  scaleBytes: z.number().int().nonnegative(),
  tensorCount: z.number().int().nonnegative(),
  unprobedCount: z.number().int().nonnegative().default(0),
  dominantQuant: z.string(),
  dtypes: z.array(z.string()),
  prunable: z.boolean().optional(),
  index: z.number().int().optional(),
  tensorGroups: z.array(TensorGroupSchema),
});

export const XrayDetailSchema = XrayIndexModelBaseSchema.extend({
  schemaVersion: z.literal("1.0.0"),
  generatedAt: IsoDateTimeStringSchema,
  configSummary: z.object({
    numAttnHeads: z.number().int().nullable(),
    numKvHeads: z.number().int().nullable(),
    headDim: z.number().int().nullable(),
    qkHeadDim: z.number().int().nullable().optional(),
    vHeadDim: z.number().int().nullable().optional(),
    globalHeadDim: z.number().int().nullable().optional(),
    kvLoraRank: z.number().int().nullable(),
    qLoraRank: z.number().int().nullable(),
    slidingWindow: z.number().int().nullable(),
    tieWordEmbeddings: z.boolean().nullable(),
    quantMethod: z.string().nullable(),
    zeroExperts: z.number().int().optional(),
    hybridAttnSummary: z.string().nullable().optional(),
    indexerSummary: z.string().nullable().optional(),
    indexerTypesByLayer: z.array(z.string()).optional(),
    indexerTypesBackboneCount: z.number().int().nullable().optional(),
    indexerTypesSchedule: z.string().nullable().optional(),
    compressRatios: z.array(z.number().int()).optional(),
    compressRatiosByLayer: z.array(z.number().int()).optional(),
    compressRatiosBackboneCount: z.number().int().nullable().optional(),
    compressRatiosSchedule: z.string().nullable().optional(),
  }),
  duplicateKeysSkipped: z.number().int().nonnegative().optional(),
  misplacedShardKeysCount: z.number().int().nonnegative().optional(),
  missingWeightMapKeysCount: z.number().int().nonnegative(),
  extraHeaderKeysCount: z.number().int().nonnegative(),
  totalParamsExtracted: z.number().int().nonnegative(),
  roleParams: z.record(z.string(), z.number().int().nonnegative()),
  quantBytes: z.record(z.string(), z.number().int().nonnegative()),
  layerPrefix: z.string(),
  loraTargets: z.object({
    attn: z.array(z.string()),
    mlp: z.array(z.string()),
  }),
  layerProfiles: z.record(z.string(), z.array(TensorGroupSchema)),
  layers: z.array(XrayLayerSchema),
  mtpBlocks: z.array(XrayAuxBlockSchema),
  auxBlocks: z.array(XrayAuxBlockSchema),
}).superRefine((d, ctx) => {
  validateIndexModelInvariants(d, ctx);
  if (Object.keys(d.roleParams).length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["roleParams"], message: "roleParams cannot be empty" });
  }
  if (d.layers.length !== d.numLayers) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["numLayers"], message: `numLayers=${d.numLayers} != layers.length=${d.layers.length}` });
  }
  const obsDenseLayers = d.layers.filter((l) => l.ffnKind === "dense").length;
  const obsMoeLayers = d.layers.filter((l) => l.ffnKind === "moe").length;
  if (obsDenseLayers !== d.denseLayers) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["denseLayers"], message: `denseLayers=${d.denseLayers} != observed dense layers=${obsDenseLayers}` });
  }
  if (obsMoeLayers !== d.moeLayers) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["moeLayers"], message: `moeLayers=${d.moeLayers} != observed moe layers=${obsMoeLayers}` });
  }
  if (d.mtpBlocks.length !== d.mtpLayers) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["mtpLayers"], message: `mtpLayers=${d.mtpLayers} != mtpBlocks.length=${d.mtpBlocks.length}` });
  }
  let groupTensors = 0;
  let groupUnprobed = 0;
  let groupTotalBytes = 0;
  let groupTotalParams = 0;
  let groupScaleBytes = 0;
  const reRoleBytes: Record<string, number> = {};
  const reRoleParams: Record<string, number> = {};
  const reUnprobedByRole: Record<string, number> = {};
  const reQuantBytes: Record<string, number> = {};
  const reAllDtypes = new Set<string>();
  const reRouterDtypes = new Set<string>();
  const reExpertDtypes = new Set<string>();
  const reAttnDtypes = new Set<string>();

  const checkGroupWidth = (g: z.infer<typeof TensorGroupSchema>, label: string) => {
    if (!isValidRawDtypeQuantPair(g.rawDtype, g.quant, g.tensorKind)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["layerProfiles"],
        message: `${label}: incompatible rawDtype=${g.rawDtype} / quant=${g.quant} (${g.template})`,
      });
    }
    if (g.rawDtype === "UNPROBED") {
      if (g.bytesPerTensor !== 0 || g.totalBytes !== 0 || g.params !== 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layerProfiles"], message: `${label}: UNPROBED group must have 0 bytes/params (${g.template})` });
      }
      return;
    }
    const bits = SAFETENSORS_DTYPE_BITS[g.rawDtype];
    if (!bits) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layerProfiles"], message: `${label}: unknown rawDtype ${g.rawDtype} (${g.template})` });
      return;
    }
    let numel = 1;
    for (const dim of g.shape) {
      if (dim < 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layerProfiles"], message: `${label}: negative shape dim (${g.template})` });
        return;
      }
      numel *= dim;
    }
    const expectedBpt = bits < 8 ? Math.floor((numel * bits + 7) / 8) : numel * (bits / 8);
    if (g.bytesPerTensor !== expectedBpt) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layerProfiles"], message: `${label}: shape*dtype width ${expectedBpt} != bytesPerTensor ${g.bytesPerTensor} (${g.template})` });
    }
    if ((g.tensorKind === "buffer" || g.tensorKind === "quant_aux" || g.isScale) && g.params !== 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layerProfiles"], message: `${label}: non-weight group must have params=0 (${g.template})` });
    }
  };

  const visitGroups = (
    groups: z.infer<typeof TensorGroupSchema>[],
    label: string,
  ): {
    tensors: number;
    bytes: number;
    scaleBytes: number;
    unprobed: number;
    roleBytes: Record<string, number>;
    quantBytes: Record<string, number>;
    dtypes: string[];
  } => {
    let tensors = 0;
    let bytes = 0;
    let scaleBytes = 0;
    let unprobed = 0;
    const localRoleBytes: Record<string, number> = {};
    const localQuantBytes: Record<string, number> = {};
    const localDtypes = new Set<string>();
    for (const g of groups) {
      checkGroupWidth(g, label);
      groupTensors += g.count;
      groupTotalBytes += g.totalBytes;
      groupTotalParams += g.params;
      tensors += g.count;
      bytes += g.totalBytes;
      reRoleBytes[g.role] = (reRoleBytes[g.role] || 0) + g.totalBytes;
      reRoleParams[g.role] = (reRoleParams[g.role] || 0) + g.params;
      localRoleBytes[g.role] = (localRoleBytes[g.role] || 0) + g.totalBytes;
      if (g.isScale) {
        groupScaleBytes += g.totalBytes;
        scaleBytes += g.totalBytes;
      }
      if (g.rawDtype === "UNPROBED") {
        groupUnprobed += g.count;
        unprobed += g.count;
        reUnprobedByRole[g.role] = (reUnprobedByRole[g.role] || 0) + g.count;
      } else if (!g.isScale && g.tensorKind === "weight") {
        reQuantBytes[g.quant] = (reQuantBytes[g.quant] || 0) + g.totalBytes;
        localQuantBytes[g.quant] = (localQuantBytes[g.quant] || 0) + g.totalBytes;
        reAllDtypes.add(g.quant);
        localDtypes.add(g.quant);
        if (g.role === "router") reRouterDtypes.add(g.quant);
        else if (g.role === "routed_expert") reExpertDtypes.add(g.quant);
        else if (g.role === "attn" || g.role === "linear_mixer") reAttnDtypes.add(g.quant);
      }
      if (g.totalBytes !== g.count * g.bytesPerTensor) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layerProfiles"], message: `${label}: totalBytes != count*bytesPerTensor for ${g.template}` });
      }
    }
    return {
      tensors,
      bytes,
      scaleBytes,
      unprobed,
      roleBytes: localRoleBytes,
      quantBytes: localQuantBytes,
      dtypes: Array.from(localDtypes).sort(),
    };
  };

  const validLayerIndices = new Set(d.layers.map((l) => l.index));
  let prevLayerIdx = -1;
  let probedLayerTensorsMin = 0;
  let propOnlyLayerTensorsMin = 0;
  for (const lay of d.layers) {
    if (lay.index <= prevLayerIdx) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `Layer indices must be strictly increasing (got ${lay.index} after ${prevLayerIdx})` });
    }
    prevLayerIdx = lay.index;
    const gs = d.layerProfiles[lay.profileId];
    if (!gs) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `Dangling profileId ${lay.profileId}` });
      continue;
    }
    const loc = visitGroups(gs, `L${lay.index}`);
    if (lay.tensorCount !== loc.tensors || lay.totalBytes !== loc.bytes || lay.scaleBytes !== loc.scaleBytes || lay.unprobedCount !== loc.unprobed) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} totals mismatch expanded profile ${lay.profileId}` });
    }
    if (lay.dominantQuant !== computeDominantQuant(loc.quantBytes)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} dominantQuant mismatch` });
    }
    if (!sortedStringArrayEqual(lay.dtypes, loc.dtypes)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} dtypes mismatch` });
    }
    if (!isValidHeaderSource(lay.headerSource, lay.index, validLayerIndices)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} invalid headerSource ${lay.headerSource}` });
    }
    if (d.headerCoverage === "all_shards" && lay.headerSource !== "probed") {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `all_shards cannot have L${lay.index} headerSource=${lay.headerSource}` });
    }
    if (lay.headerSource === "probed") {
      if (loc.unprobed > 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} headerSource=probed contradicts unprobed=${loc.unprobed}` });
      }
      probedLayerTensorsMin += loc.tensors;
    } else if (lay.headerSource === "unprobed") {
      if (loc.tensors <= 0 || loc.unprobed !== loc.tensors) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} headerSource=unprobed requires all tensors unprobed (got ${loc.unprobed}/${loc.tensors})` });
      }
    } else if (lay.headerSource === "partial_direct") {
      if (loc.unprobed <= 0 || loc.unprobed >= loc.tensors) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} partial_direct requires 0 < unprobed < tensors (got ${loc.unprobed}/${loc.tensors})` });
      }
      probedLayerTensorsMin += Math.max(0, loc.tensors - loc.unprobed);
    } else if (lay.headerSource === "partial_probed") {
      if (loc.tensors - loc.unprobed < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} partial_probed requires >= 2 non-unprobed tensors (direct + propagated)` });
      }
      probedLayerTensorsMin += 1;
      propOnlyLayerTensorsMin += 1;
    } else if (lay.headerSource === "partial_propagated") {
      if (loc.unprobed <= 0 || loc.unprobed >= loc.tensors) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} partial_propagated requires 0 < unprobed < tensors (got ${loc.unprobed}/${loc.tensors})` });
      }
      propOnlyLayerTensorsMin += Math.max(0, loc.tensors - loc.unprobed);
    } else if (lay.headerSource.startsWith("propagated")) {
      if (loc.unprobed > 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} headerSource=${lay.headerSource} contradicts unprobed=${loc.unprobed}` });
      }
      propOnlyLayerTensorsMin += loc.tensors;
    }
    const layRoleKeys = Object.keys(lay.roleBytes);
    if (layRoleKeys.length !== XRAY_LAYER_ROLE_KEYS.length || XRAY_LAYER_ROLE_KEYS.some((rk) => !(rk in lay.roleBytes))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} roleBytes must contain exact 9 layer role keys` });
    } else {
      for (const rk of XRAY_LAYER_ROLE_KEYS) {
        if ((loc.roleBytes[rk] || 0) !== lay.roleBytes[rk]) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["layers"], message: `L${lay.index} roleBytes[${rk}] mismatch (${loc.roleBytes[rk] || 0} != ${lay.roleBytes[rk]})` });
          break;
        }
      }
    }
  }
  for (const blk of d.auxBlocks) {
    const loc = visitGroups(blk.tensorGroups, `aux:${blk.block || "?"}`);
    if (blk.tensorCount !== loc.tensors || blk.totalBytes !== loc.bytes || blk.scaleBytes !== loc.scaleBytes || blk.unprobedCount !== loc.unprobed) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["auxBlocks"], message: `aux:${blk.block || "?"} totals mismatch tensorGroups` });
    }
    if (blk.dominantQuant !== computeDominantQuant(loc.quantBytes)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["auxBlocks"], message: `aux:${blk.block || "?"} dominantQuant mismatch` });
    }
    if (!sortedStringArrayEqual(blk.dtypes, loc.dtypes)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["auxBlocks"], message: `aux:${blk.block || "?"} dtypes mismatch` });
    }
  }
  for (const mb of d.mtpBlocks) {
    const loc = visitGroups(mb.tensorGroups, `mtp:${mb.index ?? "?"}`);
    if (mb.tensorCount !== loc.tensors || mb.totalBytes !== loc.bytes || mb.scaleBytes !== loc.scaleBytes || mb.unprobedCount !== loc.unprobed) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["mtpBlocks"], message: `mtp:${mb.index ?? "?"} totals mismatch tensorGroups` });
    }
    if (mb.dominantQuant !== computeDominantQuant(loc.quantBytes)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["mtpBlocks"], message: `mtp:${mb.index ?? "?"} dominantQuant mismatch` });
    }
    if (!sortedStringArrayEqual(mb.dtypes, loc.dtypes)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["mtpBlocks"], message: `mtp:${mb.index ?? "?"} dtypes mismatch` });
    }
  }

  if (probedLayerTensorsMin > d.directTensors) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["directTensors"], message: `probed layer sum ${probedLayerTensorsMin} > directTensors ${d.directTensors}` });
  }
  if (propOnlyLayerTensorsMin > d.propagatedTensors) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["propagatedTensors"], message: `propagated layer sum ${propOnlyLayerTensorsMin} > propagatedTensors ${d.propagatedTensors}` });
  }
  if (d.quantProfile.primary !== computeDominantQuant(reQuantBytes)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["quantProfile", "primary"], message: `quantProfile.primary ${d.quantProfile.primary} != recomputed ${computeDominantQuant(reQuantBytes)}` });
  }
  const expAllDtypes = Array.from(reAllDtypes).sort();
  if (!sortedStringArrayEqual(d.quantProfile.dtypes, expAllDtypes)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["quantProfile", "dtypes"], message: "quantProfile.dtypes mismatch" });
  }
  if (d.quantProfile.isMixedPrecision !== (expAllDtypes.length > 1)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["quantProfile", "isMixedPrecision"], message: "quantProfile.isMixedPrecision mismatch" });
  }
  if (!sortedStringArrayEqual(d.quantProfile.routerDtypes, Array.from(reRouterDtypes).sort())) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["quantProfile", "routerDtypes"], message: "quantProfile.routerDtypes mismatch" });
  }
  if (!sortedStringArrayEqual(d.quantProfile.expertDtypes, Array.from(reExpertDtypes).sort())) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["quantProfile", "expertDtypes"], message: "quantProfile.expertDtypes mismatch" });
  }
  if (!sortedStringArrayEqual(d.quantProfile.attnDtypes, Array.from(reAttnDtypes).sort())) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["quantProfile", "attnDtypes"], message: "quantProfile.attnDtypes mismatch" });
  }

  if (groupTensors !== d.totalTensors) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["totalTensors"], message: `Expanded group tensors ${groupTensors} != totalTensors ${d.totalTensors}` });
  }
  if (groupUnprobed !== d.unprobedTensors) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["unprobedTensors"], message: `Expanded UNPROBED count ${groupUnprobed} != unprobedTensors ${d.unprobedTensors}` });
  }
  if (groupTotalBytes !== d.totalBytes) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["totalBytes"], message: `Expanded totalBytes ${groupTotalBytes} != totalBytes ${d.totalBytes}` });
  }
  if (groupTotalParams !== d.totalParamsExtracted) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["totalParamsExtracted"], message: `Expanded params ${groupTotalParams} != totalParamsExtracted ${d.totalParamsExtracted}` });
  }
  if (groupScaleBytes !== d.scaleBytes) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["scaleBytes"], message: `Expanded scaleBytes ${groupScaleBytes} != scaleBytes ${d.scaleBytes}` });
  }
  const reUnprobedKeys = Object.keys(reUnprobedByRole).sort();
  const detUnprobedKeys = Object.keys(d.unprobedByRole).sort();
  if (
    reUnprobedKeys.length !== detUnprobedKeys.length ||
    reUnprobedKeys.some((k, i) => k !== detUnprobedKeys[i] || reUnprobedByRole[k] !== d.unprobedByRole[k])
  ) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["unprobedByRole"], message: "unprobedByRole mismatch with expanded UNPROBED groups" });
  }
  const reQuantKeys = Object.keys(reQuantBytes).sort();
  const detQuantKeys = Object.keys(d.quantBytes).sort();
  if (
    reQuantKeys.length !== detQuantKeys.length ||
    reQuantKeys.some((k, i) => k !== detQuantKeys[i] || reQuantBytes[k] !== d.quantBytes[k])
  ) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["quantBytes"], message: "quantBytes mismatch with expanded weight groups" });
  }
  if (d.missingWeightMapKeysCount !== undefined && d.missingWeightMapKeysCount !== d.propagatedTensors + d.unprobedTensors) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["missingWeightMapKeysCount"],
      message: `missingWeightMapKeysCount ${d.missingWeightMapKeysCount} != propagated+unprobed (${d.propagatedTensors + d.unprobedTensors})`,
    });
  }
  if (d.headerCoverage === "all_shards" && ((d.missingWeightMapKeysCount ?? 0) > 0 || (d.extraHeaderKeysCount ?? 0) > 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["headerCoverage"], message: "all_shards cannot have missing or extra weightMap keys" });
  }
  for (const [rk, v] of Object.entries(d.roleBytes)) {
    if ((reRoleBytes[rk] || 0) !== v) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["roleBytes", rk], message: `roleBytes[${rk}] mismatch (${reRoleBytes[rk] || 0} != ${v})` });
      break;
    }
  }
  for (const [rk, v] of Object.entries(d.roleParams)) {
    if ((reRoleParams[rk] || 0) !== v) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["roleParams", rk], message: `roleParams[${rk}] mismatch (${reRoleParams[rk] || 0} != ${v})` });
      break;
    }
  }
  if (d.repoSafetensorsBytes > 0 && d.totalBytes > 0) {
    const expectedBal = Math.round((d.totalBytes / d.repoSafetensorsBytes) * 10000) / 100;
    if (d.byteBalancePct === null || Math.abs(d.byteBalancePct - expectedBal) > 0.011) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["byteBalancePct"], message: `byteBalancePct ${d.byteBalancePct} != expected ${expectedBal}` });
    }
    const extraKeys = d.extraHeaderKeysCount;
    const minHdrRoom = 8 * Math.max(1, d.totalShards || 1);
    const withinPhysicalCap = d.totalBytes + minHdrRoom <= d.repoSafetensorsBytes && d.byteBalancePct !== null && d.byteBalancePct <= 100.0;
    const expectedComplete =
      groupUnprobed === 0 &&
      d.shardOverflowCount === 0 &&
      extraKeys === 0 &&
      withinPhysicalCap &&
      (d.headerCoverage === "all_shards" ||
        (d.headerCoverage === "representative_shards" &&
          expectedBal >= 98.5 &&
          expectedBal <= 100.0 &&
          (d.totalShards === 0 || d.probedShards < d.totalShards)));
    if (d.isComplete !== expectedComplete) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["isComplete"], message: `isComplete=${d.isComplete} contradicts independent recomputation (${expectedComplete})` });
    }
  } else if (d.isComplete && (groupUnprobed > 0 || d.shardOverflowCount > 0 || (d.extraHeaderKeysCount ?? 0) > 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["isComplete"], message: "isComplete=true contradicts unprobed/overflow/extra keys" });
  }
});

export const XrayDetailStrictSchema = XrayDetailSchema.superRefine((d, ctx) => {
  for (const issue of validateXrayFlagConsistency(d)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: issue.path, message: issue.message });
  }
});

export type XrayIndexModel = z.infer<typeof XrayIndexModelSchema>;
export type XrayIndexV1 = z.infer<typeof XrayIndexSchema>;
export type TensorGroup = z.infer<typeof TensorGroupSchema>;
export type XrayLayer = z.infer<typeof XrayLayerSchema>;
export type XrayAuxBlock = z.infer<typeof XrayAuxBlockSchema>;
export type XrayDetailV1 = z.infer<typeof XrayDetailSchema>;

//
// Data Loaders (Static JSON with AbortSignal & cached slug availability set)
//

function resolveDataBase(): string {
  const base =
    (typeof import.meta !== "undefined" && (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL) || "/";
  return base.endsWith("/") ? base : `${base}/`;
}

let _cachedIndexPromise: Promise<XrayIndexV1> | null = null;

export async function loadXrayIndex(forceFresh = false): Promise<XrayIndexV1> {
  if (!forceFresh && _cachedIndexPromise) return _cachedIndexPromise;
  const p = fetch(`${resolveDataBase()}data/xray-index.json`, { cache: "no-cache" }).then(async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status} loading xray-index.json`);
    return XrayIndexSchema.parse(await res.json());
  });
  _cachedIndexPromise = p;
  p.catch(() => {
    if (_cachedIndexPromise === p) _cachedIndexPromise = null;
  });
  return p;
}

export async function loadXrayDetail(slug: string, signal?: AbortSignal): Promise<XrayDetailV1> {
  const safeSlug = encodeURIComponent(slug);
  const res = await fetch(`${resolveDataBase()}data/xray/${safeSlug}.json`, { cache: "no-cache", signal });
  if (!res.ok) throw new Error(`HTTP ${res.status} loading xray/${slug}.json`);
  const parsed = XrayDetailSchema.parse(await res.json());
  if (parsed.slug !== slug) {
    throw new Error(`Slug mismatch: requested ${slug}, received ${parsed.slug}`);
  }
  return parsed;
}

//
// Formatting & Lossless Layer Profile Resolution
//

export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes >= 1e12) return `${(bytes / 1e12).toFixed(2)} TB`;
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  if (bytes >= 1e3) return `${(bytes / 1e3).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

export function fmtGb(bytes: number, digits = 2): string {
  return `${(Math.max(0, bytes) / 1e9).toFixed(digits)} GB`;
}

export function fmtParams(params: number): string {
  if (!Number.isFinite(params) || params <= 0) return "0";
  if (params >= 1e12) return `${(params / 1e12).toFixed(2)}T`;
  if (params >= 1e9) return `${(params / 1e9).toFixed(2)}B`;
  if (params >= 1e6) return `${(params / 1e6).toFixed(1)}M`;
  if (params >= 1e3) return `${(params / 1e3).toFixed(1)}K`;
  return String(Math.round(params));
}

export function getLayerTensorGroups(detail: XrayDetailV1, layer: XrayLayer): TensorGroup[] {
  const raw = detail.layerProfiles[layer.profileId] || [];
  const idxStr = String(layer.index);
  return raw.map((g) => ({
    ...g,
    template: g.template.replace(/\{L\}/g, idxStr),
  }));
}

export function getRoleBytes(map: Record<string, number>, role: XrayRoleKey): number {
  return Number(map[role] || 0);
}

/** Count backbone layers with ffnKind="none" (e.g. Mamba/SSM/Attention-only mixer layers in Nemotron & NemoChonk). */
export function computeNoFfnLayers(
  m: Pick<XrayIndexModel, "numLayers" | "denseLayers" | "moeLayers">,
): number {
  return Math.max(0, m.numLayers - m.denseLayers - m.moeLayers);
}

/** Normalize YYYY-MM-DD / YYYY-MM / YYYY release strings for X-Ray directory sorting (reuses recency.ts). */
export function normalizeXrayReleaseKey(released?: string | null): string {
  const base = normalizeReleaseKey(released);
  if (base) return base;
  const s = (released || "").trim();
  if (/^\d{4}$/.test(s)) return `${s}-00-00`;
  return "";
}

export type XrayDirSortCol =
  | "released"
  | "totalBytes"
  | "numLayers"
  | "numExperts"
  | "routedPct"
  | "coreGb"
  | "model";

/** Deterministic DirectorySection comparator (default: released desc, undated always last, stable tie-breakers). */
export function compareXrayDirectoryModels(
  a: XrayIndexModel,
  b: XrayIndexModel,
  sortCol: XrayDirSortCol,
  sortAsc: boolean,
): number {
  const dir = sortAsc ? 1 : -1;
  const tieBreakByModel = () => a.model.localeCompare(b.model) || a.slug.localeCompare(b.slug);

  if (sortCol === "released") {
    const ka = normalizeXrayReleaseKey(a.released);
    const kb = normalizeXrayReleaseKey(b.released);
    if (ka !== kb) {
      if (!ka) return 1;
      if (!kb) return -1;
      return sortAsc ? ka.localeCompare(kb) : kb.localeCompare(ka);
    }
    const aRank = a.status === "ok" ? (a.isComplete ? 2 : 1) : 0;
    const bRank = b.status === "ok" ? (b.isComplete ? 2 : 1) : 0;
    if (aRank !== bRank) return bRank - aRank;
    if (b.totalBytes !== a.totalBytes) return b.totalBytes - a.totalBytes;
    return tieBreakByModel();
  }
  if (sortCol === "model") {
    const cmp = a.model.localeCompare(b.model);
    return cmp !== 0 ? cmp * dir : a.slug.localeCompare(b.slug) * dir;
  }
  if (sortCol === "numLayers") {
    if (a.numLayers !== b.numLayers) return (a.numLayers - b.numLayers) * dir;
    return tieBreakByModel();
  }
  if (sortCol === "numExperts") {
    const diff = (a.numExperts || 0) - (b.numExperts || 0);
    return diff !== 0 ? diff * dir : tieBreakByModel();
  }
  if (sortCol === "routedPct") {
    // Whole-model routed % is withheld for partial/skipped models — keep them separate at bottom of ranking!
    const pa = a.status === "ok" ? computeRoleShareOfTotal(a, "routed_expert") : null;
    const pb = b.status === "ok" ? computeRoleShareOfTotal(b, "routed_expert") : null;
    if (pa === null && pb === null) {
      return a.totalBytes !== b.totalBytes ? (a.totalBytes - b.totalBytes) * dir : tieBreakByModel();
    }
    if (pa === null) return 1;
    if (pb === null) return -1;
    return pa !== pb ? (pa - pb) * dir : tieBreakByModel();
  }
  if (sortCol === "coreGb") {
    const diff = computeCoreNonExpertBytes(a) - computeCoreNonExpertBytes(b);
    return diff !== 0 ? diff * dir : tieBreakByModel();
  }
  // totalBytes: Separate complete whole-model ranking from partial sums & skipped repos!
  const aComplete = a.status === "ok" && a.isComplete;
  const bComplete = b.status === "ok" && b.isComplete;
  if (aComplete !== bComplete) return aComplete ? -1 : 1;
  return a.totalBytes !== b.totalBytes ? (a.totalBytes - b.totalBytes) * dir : tieBreakByModel();
}

/** Shared role-level unprobed key accessors & honest whole-model vs measured-only share calculators! */
export function getRoleUnprobedCount(
  m: Pick<XrayIndexModel, "unprobedByRole">,
  role: XrayRoleKey,
): number {
  return Number((m.unprobedByRole || {})[role] || 0);
}

export function getRolesUnprobedCount(
  m: Pick<XrayIndexModel, "unprobedByRole">,
  roles: readonly XrayRoleKey[],
): number {
  let sum = 0;
  for (const r of roles) sum += getRoleUnprobedCount(m, r);
  return sum;
}

export function formatUnprobedByRoleSummary(
  m: Pick<XrayIndexModel, "unprobedByRole" | "unprobedTensors">,
  locale: Locale,
  onlyRoles?: readonly XrayRoleKey[],
): string {
  const isEn = locale === "en";
  const map = m.unprobedByRole || {};
  const keys = (onlyRoles ? onlyRoles : XRAY_ROLE_KEYS).filter((k) => Number(map[k] || 0) > 0);
  if (keys.length === 0) {
    if (m.unprobedTensors > 0 && !onlyRoles) {
      return isEn ? `${m.unprobedTensors} unprobed` : `미측정 ${m.unprobedTensors}키`;
    }
    return "";
  }
  return keys
    .map((k) => {
      const cnt = Number(map[k] || 0);
      const label = isEn ? ROLE_META[k].shortEn : ROLE_META[k].shortKo;
      return isEn ? `${label} ${cnt}` : `${label} ${cnt}키`;
    })
    .join(" · ");
}

/** Unified accounting basis distinguishing direct all-shard measurement from representative-shard propagation */
export type XrayAccountingBasis =
  | "all_shards_direct"
  | "rep_shards_propagated_complete"
  | "rep_shards_propagated_partial"
  | "direct_partial";

export function getXrayAccountingBasis(
  m: Pick<XrayIndexModel, "isComplete" | "propagatedTensors" | "headerCoverage">,
): XrayAccountingBasis {
  const hasProp = (m.propagatedTensors ?? 0) > 0;
  if (m.isComplete) {
    return hasProp || m.headerCoverage !== "all_shards"
      ? "rep_shards_propagated_complete"
      : "all_shards_direct";
  }
  return hasProp ? "rep_shards_propagated_partial" : "direct_partial";
}

/** Returns whole-model percentage ONLY when isComplete=true; returns null (withheld) for partial models! */
export function computeRoleShareOfTotal(
  m: Pick<XrayIndexModel, "isComplete" | "totalBytes" | "roleBytes">,
  role: XrayRoleKey,
): number | null {
  if (!m.isComplete || m.totalBytes <= 0) return null;
  return (getRoleBytes(m.roleBytes, role) / m.totalBytes) * 100;
}

/** Accounted-bytes denominator share (includes propagated tensor estimates when propagatedTensors > 0; callers MUST check getXrayAccountingBasis!). */
export function computeRoleShareOfMeasured(
  m: Pick<XrayIndexModel, "totalBytes" | "roleBytes">,
  role: XrayRoleKey,
): number {
  if (m.totalBytes <= 0) return 0;
  return (getRoleBytes(m.roleBytes, role) / m.totalBytes) * 100;
}

export const computeRoleShareOfAccounted = computeRoleShareOfMeasured;

export function computeCoreShareOfTotal(
  m: Pick<XrayIndexModel, "isComplete" | "totalBytes" | "roleBytes" | "isHelper">,
): number | null {
  if (!m.isComplete || m.totalBytes <= 0) return null;
  return (computeCoreNonExpertBytes(m) / m.totalBytes) * 100;
}

export function computeCoreShareOfMeasured(
  m: Pick<XrayIndexModel, "totalBytes" | "roleBytes" | "isHelper">,
): number {
  if (m.totalBytes <= 0) return 0;
  return (computeCoreNonExpertBytes(m) / m.totalBytes) * 100;
}

/** Compress 0..N-1 layer schedule into concise run-length notation e.g. "L0-2:Dense/MLA, L3-60:MoE-256E/MLA". */
export function compressLayerSchedule(detail: XrayDetailV1): string[] {
  if (!detail.layers.length) return [];
  const runs: { start: number; end: number; sig: string }[] = [];
  for (const l of detail.layers) {
    const ffn = l.ffnKind === "moe" ? `MoE(${l.numExperts}E)` : l.ffnKind === "dense" ? "Dense" : "NoFFN";
    const mem = l.hasMemoryTable ? "+MemTbl" : "";
    const sig = `${ffn}/${MIXER_META[l.mixerKind]?.short || l.mixerKind}${mem}/${l.dominantQuant}[${l.profileId}]`;
    const last = runs[runs.length - 1];
    if (last && last.sig === sig && last.end === l.index - 1) {
      last.end = l.index;
    } else {
      runs.push({ start: l.index, end: l.index, sig });
    }
  }
  return runs.map((r) => (r.start === r.end ? `L${r.start}:${r.sig}` : `L${r.start}-${r.end}:${r.sig}`));
}

//
// Plain-Language Model Summary
//

export interface PlainSummary {
  headline: string;
  bullets: string[];
  expertLayoutNote: string;
  offloadHighlight: string;
}

export function buildPlainModelSummary(detail: XrayDetailV1, locale: Locale): PlainSummary {
  const isEn = locale === "en";
  const rb = detail.roleBytes;
  const routedBytes = getRoleBytes(rb, "routed_expert");
  const memBytes = getRoleBytes(rb, "memory_table");
  const visBytes = getRoleBytes(rb, "vision");
  const audBytes = getRoleBytes(rb, "audio");
  const mtpBytes = detail.isHelper ? 0 : getRoleBytes(rb, "mtp");
  const prunableBytes = visBytes + audBytes + mtpBytes;
  const coreGpuBytes = computeCoreNonExpertBytes(detail);

  const routedWholePct = computeRoleShareOfTotal(detail, "routed_expert");
  const memWholePct = computeRoleShareOfTotal(detail, "memory_table");
  const coreWholePct = computeCoreShareOfTotal(detail);
  const routedMeasPct = computeRoleShareOfMeasured(detail, "routed_expert").toFixed(1);
  const coreMeasPct = computeCoreShareOfMeasured(detail).toFixed(1);

  const unprobedAllDesc = formatUnprobedByRoleSummary(detail, locale);
  const memUnprobed = getRoleUnprobedCount(detail, "memory_table");
  const mtpUnprobed = detail.isHelper ? 0 : getRoleUnprobedCount(detail, "mtp");
  const visUnprobed = getRoleUnprobedCount(detail, "vision");
  const audUnprobed = getRoleUnprobedCount(detail, "audio");
  const auxUnprobed = visUnprobed + audUnprobed + mtpUnprobed;
  const offloadUnprobed = getRolesUnprobedCount(detail, ["routed_expert", "memory_table"]);
  const offloadUnprobedDesc = formatUnprobedByRoleSummary(detail, locale, ["routed_expert", "memory_table"]);
  const auxUnprobedDesc = formatUnprobedByRoleSummary(detail, locale, detail.isHelper ? ["vision", "audio"] : ["vision", "audio", "mtp"]);

  const mixerLabels = detail.mixerKinds.map((m) => MIXER_META[m]?.short || m);
  const mixerStr = mixerLabels.length ? mixerLabels.join(" + ") : isEn ? "Standard Transformer" : "표준 트랜스포머";

  const basis = getXrayAccountingBasis(detail);
  const hasProp = basis === "rep_shards_propagated_complete" || basis === "rep_shards_propagated_partial";
  const partialTagEn = hasProp
    ? ` · Partial est. (incl. prop. · ${unprobedAllDesc} unprobed)`
    : ` · Partial (${unprobedAllDesc} unprobed)`;
  const partialTagKo = hasProp
    ? ` · 부분 추정 (전파 포함 · 미측정 ${unprobedAllDesc})`
    : ` · 부분 실측 (미측정 ${unprobedAllDesc})`;

  const noFfn = computeNoFfnLayers(detail);
  let headline = "";
  if (detail.isHelper) {
    headline = isEn
      ? `Speculative Drafter / Helper (${detail.numLayers} observed backbone layers, ${detail.mtpLayers} MTP blocks) · ${detail.quantProfile.primary}`
      : `추측 디코딩 보조(드래프터) 모델 (관측 백본 ${detail.numLayers}층 · MTP ${detail.mtpLayers}블록) · 원본 ${detail.quantProfile.primary}`;
  } else if (detail.isMoe && detail.moeLayers > 0) {
    const expDesc = detail.numExperts
      ? `${detail.numExperts}E${detail.numActiveExperts ? ` (Top-${detail.numActiveExperts})` : ""}${detail.numSharedExperts ? ` + ${detail.numSharedExperts} Shared` : ""}${detail.routerSlots && detail.routerSlots > detail.numExperts ? ` · ${detail.routerSlots} router slots` : ""}`
      : "MoE";
    const partsEn = [
      `${detail.denseLayers} Dense`,
      `${detail.moeLayers} MoE`,
      ...(noFfn > 0 ? [`${noFfn} NoFFN`] : []),
    ];
    const partsKo = [
      ...(detail.denseLayers > 0 ? [`Dense ${detail.denseLayers}층`] : []),
      `MoE ${detail.moeLayers}층`,
      ...(noFfn > 0 ? [`FFN없음 ${noFfn}층`] : []),
    ];
    headline = isEn
      ? `${detail.numLayers} layers (${partsEn.join(" + ")}) · ${expDesc} · ${mixerStr} · ${detail.quantProfile.primary}${detail.quantProfile.isMixedPrecision ? " (Mixed)" : ""}${!detail.isComplete ? partialTagEn : ""}`
      : `총 ${detail.numLayers}층 (${partsKo.join(" + ")}) · ${expDesc} · ${mixerStr} · 원본 ${detail.quantProfile.primary}${detail.quantProfile.isMixedPrecision ? " 혼합정밀도" : ""}${!detail.isComplete ? partialTagKo : ""}`;
  } else {
    const densePartsEn = noFfn > 0 ? ` (${detail.denseLayers} Dense + ${noFfn} NoFFN)` : "";
    const densePartsKo = noFfn > 0 ? ` (Dense ${detail.denseLayers}층 + FFN없음 ${noFfn}층)` : "";
    headline = isEn
      ? `${detail.numLayers}-layer Dense model${densePartsEn} · ${mixerStr} · Original ${detail.quantProfile.primary}${detail.quantProfile.isMixedPrecision ? " (Mixed)" : ""}${!detail.isComplete ? partialTagEn : ""}`
      : `총 ${detail.numLayers}층 Dense 모델${densePartsKo} · ${mixerStr} · 원본 ${detail.quantProfile.primary}${detail.quantProfile.isMixedPrecision ? " 혼합정밀도" : ""}${!detail.isComplete ? partialTagKo : ""}`;
  }

  const bullets: string[] = [];
  if (routedBytes > 0) {
    if (routedWholePct !== null && coreWholePct !== null) {
      if (hasProp) {
        bullets.push(
          isEn
            ? `Estimated Routed Experts (rep. shards + propagated): ${fmtGb(routedBytes)} (${routedWholePct.toFixed(1)}% of accounted weights), while the estimated always-active GPU core (Attn/Mixer + Shared + Router + Dense + Embed/Head) is ${fmtGb(coreGpuBytes)} (${coreWholePct.toFixed(1)}%).`
            : `라우팅 전문가군(대표 헤더 전파 포함 추정)은 ${fmtGb(routedBytes)}(전파 포함 합계 기준 ${routedWholePct.toFixed(1)}%)이며, 매 토큰 상시 작동하는 핵심부(어텐션·공유전문가·라우터·Dense·임베딩 · 전파 포함)는 ${fmtGb(coreGpuBytes)}(${coreWholePct.toFixed(1)}%)입니다.`,
        );
      } else {
        bullets.push(
          isEn
            ? `Routed Experts occupy ${fmtGb(routedBytes)} (${routedWholePct.toFixed(1)}%) of total weights, while the always-active GPU core (Attn/Mixer + Shared + Router + Dense + Embed/Head) is ${fmtGb(coreGpuBytes)} (${coreWholePct.toFixed(1)}%).`
            : `라우팅 전문가군(Routed Experts)이 전체의 ${routedWholePct.toFixed(1)}%(${fmtGb(routedBytes)})를 차지하며, 매 토큰 상시 작동하는 핵심부(어텐션·공유전문가·라우터·Dense·임베딩)는 ${fmtGb(coreGpuBytes)}(${coreWholePct.toFixed(1)}%)입니다.`,
        );
      }
    } else if (hasProp) {
      bullets.push(
        isEn
          ? `Partial estimated Routed Experts (incl. propagated): ${fmtGb(routedBytes)} (${routedMeasPct}% of partial est. incl. propagated; whole-model share withheld because ${unprobedAllDesc} unprobed), while the partial estimated always-active GPU core (incl. propagated) is ${fmtGb(coreGpuBytes)} (${coreMeasPct}% of partial est.).`
          : `부분 추정 라우팅 전문가군(전파 포함)은 ${fmtGb(routedBytes)}(전파 포함 부분 합계 기준 ${routedMeasPct}% · 전체 대비 비중은 미측정 ${unprobedAllDesc} 제외로 보류)이며, 상시 핵심부(전파 포함)는 ${fmtGb(coreGpuBytes)}(부분 합계 기준 ${coreMeasPct}%)입니다.`,
      );
    } else {
      bullets.push(
        isEn
          ? `Measured Routed Experts: ${fmtGb(routedBytes)} (${routedMeasPct}% of measured weights; whole-model share withheld because ${unprobedAllDesc} unprobed), while the measured always-active GPU core is ${fmtGb(coreGpuBytes)} (${coreMeasPct}% of measured weights).`
          : `측정된 라우팅 전문가군(Routed Experts)은 ${fmtGb(routedBytes)}(측정분 기준 ${routedMeasPct}% · 전체 대비 비중은 미측정 ${unprobedAllDesc} 제외로 보류)이며, 측정된 상시 핵심부는 ${fmtGb(coreGpuBytes)}(측정분 기준 ${coreMeasPct}%)입니다.`,
      );
    }
  } else if (!detail.isHelper) {
    bullets.push(
      isEn
        ? `Dense architecture: Attention/Mixer takes ${fmtGb(getRoleBytes(rb, "attn") + getRoleBytes(rb, "linear_mixer"))} and Dense FFN takes ${fmtGb(getRoleBytes(rb, "dense_ffn"))}.`
        : `밀집(Dense) 구조: 어텐션·믹서 ${fmtGb(getRoleBytes(rb, "attn") + getRoleBytes(rb, "linear_mixer"))}, 밀집 FFN ${fmtGb(getRoleBytes(rb, "dense_ffn"))}로 구성됩니다.`,
    );
  }

  if (memBytes > 0 || memUnprobed > 0) {
    const memLayers = detail.layers.filter((l) => l.hasMemoryTable).map((l) => `L${l.index}`);
    if (memWholePct !== null && memUnprobed === 0) {
      bullets.push(
        isEn
          ? `O(1) Lookup Memory Tables (Engram / PLE): ${fmtGb(memBytes)} (${memWholePct.toFixed(1)}%${hasProp ? " of rep.+prop. sum" : ""})${memLayers.length ? ` at ${memLayers.join(", ")}` : " (global PLE)"} — lookup tables are prime RAM/NVMe offload candidates (linear projections separated; transfer cost depends on engine kernel).`
          : `O(1) 조회 메모리 테이블(Engram/PLE): ${fmtGb(memBytes)}(${hasProp ? "전파 포함 " : ""}${memWholePct.toFixed(1)}%)${memLayers.length ? ` [${memLayers.join(", ")} 배치]` : " [전역 PLE]"} — 순수 조회 표만 분리 계상했으며 RAM/NVMe 오프로드 유력 후보입니다(실제 전송 비용은 커널 구현에 좌우).`,
      );
    } else if (hasProp) {
      bullets.push(
        isEn
          ? `O(1) Lookup Memory Tables (Engram / PLE): ${fmtGb(memBytes)} partial est. (incl. propagated)${memUnprobed > 0 ? ` + ${memUnprobed} unprobed key(s)` : ""}${memLayers.length ? ` at ${memLayers.join(", ")}` : " (global PLE)"} — whole-model share and full offload size are withheld until unprobed shards are collected.`
          : `O(1) 조회 메모리 테이블(Engram/PLE): 부분 추정(전파 포함) ${fmtGb(memBytes)}${memUnprobed > 0 ? ` + 미측정 ${memUnprobed}키` : ""}${memLayers.length ? ` [${memLayers.join(", ")} 배치]` : " [전역 PLE]"} — 미측정 샤드 제외로 전체 비중과 총 오프로드 용량은 보류됩니다.`,
      );
    } else {
      bullets.push(
        isEn
          ? `O(1) Lookup Memory Tables (Engram / PLE): ${fmtGb(memBytes)} measured${memUnprobed > 0 ? ` + ${memUnprobed} unprobed key(s)` : ""}${memLayers.length ? ` at ${memLayers.join(", ")}` : " (global PLE)"} — whole-model share and full offload size are withheld until unprobed shards are collected.`
          : `O(1) 조회 메모리 테이블(Engram/PLE): 측정분 ${fmtGb(memBytes)}${memUnprobed > 0 ? ` + 미측정 ${memUnprobed}키` : ""}${memLayers.length ? ` [${memLayers.join(", ")} 배치]` : " [전역 PLE]"} — 미측정 샤드 제외로 전체 비중과 총 오프로드 용량은 보류됩니다.`,
      );
    }
  }

  if (detail.quantProfile.isMixedPrecision) {
    bullets.push(
      isEn
        ? `Native Mixed Precision detected: Router=[${detail.quantProfile.routerDtypes.join("/") || "-"}], Attn=[${detail.quantProfile.attnDtypes.join("/") || "-"}], Experts=[${detail.quantProfile.expertDtypes.join("/") || "-"}].`
        : `원본 혼합 정밀도 실측: 라우터[${detail.quantProfile.routerDtypes.join("/") || "-"}] · 어텐션[${detail.quantProfile.attnDtypes.join("/") || "-"}] · 전문가[${detail.quantProfile.expertDtypes.join("/") || "-"}].`,
    );
  }

  if (prunableBytes > 0 || auxUnprobed > 0) {
    const parts: string[] = [];
    if (visBytes > 0 || visUnprobed > 0) parts.push(`Vision ${fmtGb(visBytes)}${visUnprobed > 0 ? ` (+${visUnprobed} unprobed)` : ""}`);
    if (audBytes > 0 || audUnprobed > 0) parts.push(`Audio ${fmtGb(audBytes)}${audUnprobed > 0 ? ` (+${audUnprobed} unprobed)` : ""}`);
    if (!detail.isHelper && (mtpBytes > 0 || mtpUnprobed > 0)) {
      parts.push(
        isEn
          ? `MTP(${detail.mtpLayers}) ${fmtGb(mtpBytes)}${mtpUnprobed > 0 ? ` (+${mtpUnprobed} unprobed)` : ""}`
          : `MTP(${detail.mtpLayers}) ${fmtGb(mtpBytes)}${mtpUnprobed > 0 ? ` (+미측정 ${mtpUnprobed}키)` : ""}`,
      );
    }
    if (auxUnprobed > 0) {
      bullets.push(
        hasProp
          ? isEn
            ? `Optional auxiliary modules (partial est., incl. prop. — excludes ${auxUnprobedDesc} unprobed): ${parts.join(" + ")} = ${fmtGb(prunableBytes)} partial est. (full prunable total withheld; verify engine/modality dependency before dropping).`
            : `선택 절제 후보 모듈 (부분 추정·전파 포함 — 미측정 ${auxUnprobedDesc} 제외): ${parts.join(" + ")} = 부분 추정(전파 포함) ${fmtGb(prunableBytes)} (미측정분 제외로 총 절제량 미확정 · 텍스트 전용·MTP 미사용 시 엔진 종속성 확인 후 절제 가능).`
          : isEn
            ? `Optional auxiliary modules (partial — excludes ${auxUnprobedDesc} unprobed): ${parts.join(" + ")} = ${fmtGb(prunableBytes)} measured (full prunable total withheld; verify engine/modality dependency before dropping).`
            : `선택 절제 후보 모듈 (부분 — 미측정 ${auxUnprobedDesc} 제외): ${parts.join(" + ")} = 측정분 ${fmtGb(prunableBytes)} (미측정분 제외로 총 절제량 미확정 · 텍스트 전용·MTP 미사용 시 엔진 종속성 확인 후 절제 가능).`,
      );
    } else {
      bullets.push(
        isEn
          ? `Optional auxiliary modules: ${parts.join(" + ")} = ${fmtGb(prunableBytes)} (verify engine/modality dependency before dropping).`
          : `선택 절제 후보 모듈: ${parts.join(" + ")} = 총 ${fmtGb(prunableBytes)} (텍스트 전용·MTP 미사용 시 엔진 종속성 확인 후 절제 가능).`,
      );
    }
  }

  let expertLayoutNote = "";
  if (detail.expertLayout === "fused_4d") {
    expertLayoutNote = isEn
      ? "Fused 4D Packed Expert Blocks ([E, Out, Blocks, Group], e.g. MXFP4 uint8): experts are packed into 4D block tensors — fast batched kernels, requires block-aware unpacking for re-quant or per-expert slicing."
      : "Fused 4D 블록 패킹 전문가([E, Out, Blocks, Group], 예: MXFP4): 4차원 블록 텐서로 묶여 있어 재양자화·개별 전문가 슬라이싱 시 블록 언패킹 처리가 필요합니다.";
  } else if (detail.expertLayout === "fused_3d") {
    expertLayoutNote = isEn
      ? "Fused 3D Expert Tensors ([E, Out, In]): experts are packed into 3D weights per layer — fast for batched GPU/MoE kernels, requires axis-0 slicing for per-expert pruning."
      : "Fused 3D 전문가 패킹([E, Out, In]): 한 층의 모든 전문가가 단일 3D 텐서로 합쳐져 있어 커널 효율은 높지만, 개별 전문가 프루닝 시 0번 축 슬라이싱이 필요합니다.";
  } else if (detail.expertLayout === "fused_2d") {
    expertLayoutNote = isEn
      ? "Fused 2D Packed Expert Matrices: experts share flattened 2D tensors — inspect exact tensor shapes before slicing."
      : "Fused 2D 전문가 행렬: 전문가가 평탄화 2D 텐서로 패킹되어 있어 슬라이싱 전 정확한 shape 확인이 필요합니다.";
  } else if (detail.expertLayout === "split") {
    expertLayoutNote = isEn
      ? "Split Per-Expert Tensors (experts.{0..E-1}.*): each expert has individual weight matrices — straightforward for per-expert pruning (REAP), selective re-quant, and shard streaming."
      : "개별 분리 전문가(experts.{0..E-1}.*): 전문가마다 텐서가 분리되어 있어 REAP 전문가 프루닝, 개별 전문가 양자화 차등 적용, 샤드 스트리밍이 직관적입니다.";
  } else if (detail.expertLayout === "mixed") {
    expertLayoutNote = isEn
      ? "Mixed Expert Layout across layers — inspect individual layers before writing custom conversion scripts."
      : "층별로 Split/Fused 전문가 패킹이 혼재합니다. 변환 스크립트 작성 전 층별 상세를 확인하세요.";
  } else if (detail.isMoe) {
    expertLayoutNote = isEn
      ? "Catalog flags MoE, but no routed expert tensors were detected in observed backbone layers — verify tensor structure manually."
      : "카탈로그상 MoE이나 관측 백본에서 라우팅 전문가 텐서가 미검출되었습니다 — 텐서 표를 직접 확인하세요.";
  } else {
    expertLayoutNote = isEn
      ? "Dense FFN layout (no routed sparse expert bank)."
      : "희소 전문가 뱅크가 없는 Dense FFN 구조입니다.";
  }

  let offloadHighlight = "";
  if (routedBytes + memBytes > 0 || offloadUnprobed > 0) {
    if (detail.isComplete) {
      offloadHighlight = hasProp
        ? isEn
          ? `Hybrid VRAM floor (Core weights, rep.+prop., excl. KV): ~${fmtGb(coreGpuBytes)} · Offloadable (rep.+prop., Experts+MemTable): ${fmtGb(routedBytes + memBytes)}`
          : `하이브리드 GPU 최소 상주(핵심 가중치 · 전파 포함 · KV 제외): 약 ${fmtGb(coreGpuBytes)} · 오프로드 풀(전파 포함 · 전문가+메모리표): ${fmtGb(routedBytes + memBytes)}`
        : isEn
          ? `Hybrid VRAM floor (Core weights only, excl. KV): ~${fmtGb(coreGpuBytes)} · Offloadable (Experts+MemTable): ${fmtGb(routedBytes + memBytes)}`
          : `하이브리드 GPU 최소 상주(핵심 가중치 · KV 제외): 약 ${fmtGb(coreGpuBytes)} · 오프로드 풀(전문가+메모리표): ${fmtGb(routedBytes + memBytes)}`;
    } else if (hasProp) {
      offloadHighlight = isEn
        ? `Hybrid VRAM floor (partial est. core, incl. prop., excl. KV): ~${fmtGb(coreGpuBytes)} · Partial est. offload pool (incl. prop., Experts+MemTable): ${fmtGb(routedBytes + memBytes)}${offloadUnprobed > 0 ? ` (+${offloadUnprobedDesc} unprobed excluded — full pool withheld)` : ` (partial model: ${unprobedAllDesc} unprobed)`}`
        : `하이브리드 GPU 최소 상주(부분 추정 핵심부 · 전파 포함 · KV 제외): 약 ${fmtGb(coreGpuBytes)} · 부분 추정 오프로드 풀(전파 포함 · 전문가+메모리표): ${fmtGb(routedBytes + memBytes)}${offloadUnprobed > 0 ? ` (+미측정 ${offloadUnprobedDesc} 제외 · 전체 풀 미확정)` : ` (부분 모델 · 미측정 ${unprobedAllDesc})`}`;
    } else {
      offloadHighlight = isEn
        ? `Hybrid VRAM floor (measured core only, excl. KV): ~${fmtGb(coreGpuBytes)} · Measured offload pool (Experts+MemTable): ${fmtGb(routedBytes + memBytes)}${offloadUnprobed > 0 ? ` (+${offloadUnprobedDesc} unprobed excluded — full pool withheld)` : ` (partial model: ${unprobedAllDesc} unprobed)`}`
        : `하이브리드 GPU 최소 상주(측정분 핵심부 · KV 제외): 약 ${fmtGb(coreGpuBytes)} · 측정 오프로드 풀(전문가+메모리표): ${fmtGb(routedBytes + memBytes)}${offloadUnprobed > 0 ? ` (+미측정 ${offloadUnprobedDesc} 제외 · 전체 풀 미확정)` : ` (부분 모델 · 미측정 ${unprobedAllDesc})`}`;
    }
  } else {
    offloadHighlight = detail.isComplete
      ? isEn
        ? `Dense weights total${hasProp ? " (rep.+prop.)" : ""}: ${fmtGb(detail.totalBytes)} (excl. KV cache · layer split via -ngl)`
        : `전체 Dense 가중치${hasProp ? "(전파 포함)" : ""}: ${fmtGb(detail.totalBytes)} (KV 캐시 제외 · 층 단위 오프로드 -ngl 대상)`
      : hasProp
        ? isEn
          ? `Partial est. Dense weights (incl. prop., excludes ${unprobedAllDesc}): ~${fmtGb(detail.totalBytes)} (excl. KV cache)`
          : `부분 추정 Dense 가중치(전파 포함 · 미측정 ${unprobedAllDesc} 제외): 약 ${fmtGb(detail.totalBytes)} (KV 캐시 제외)`
        : isEn
          ? `Measured Dense weights (partial, excludes ${unprobedAllDesc}): ~${fmtGb(detail.totalBytes)} (excl. KV cache)`
          : `측정된 Dense 가중치(부분 · 미측정 ${unprobedAllDesc} 제외): 약 ${fmtGb(detail.totalBytes)} (KV 캐시 제외)`;
  }

  return { headline, bullets, expertLayoutNote, offloadHighlight };
}

//
// Re-Quantization, Offload & Exact Layer-by-Layer / Integer REAP Simulator
//

export type TargetQuantId =
  | "keep"
  | "bf16"
  | "q8_0"
  | "fp8"
  | "q6_k"
  | "q5_k"
  | "q4_k"
  | "iq4_xs"
  | "mxfp4"
  | "iq3_xxs"
  | "iq2_xxs"
  | "drop";

export interface QuantOptionMeta {
  id: TargetQuantId;
  label: string;
  bpw: number;
  shortKo: string;
  shortEn: string;
}

export const QUANT_OPTIONS: QuantOptionMeta[] = [
  { id: "keep", label: "원본 유지", bpw: 0, shortKo: "원본", shortEn: "Original" },
  { id: "bf16", label: "BF16 (16b)", bpw: 16.0, shortKo: "BF16", shortEn: "BF16" },
  { id: "q8_0", label: "Q8_0 (8.5b)", bpw: 8.5, shortKo: "Q8_0", shortEn: "Q8_0" },
  { id: "fp8", label: "FP8 (8.1b)", bpw: 8.1, shortKo: "FP8", shortEn: "FP8" },
  { id: "q6_k", label: "Q6_K (6.56b)", bpw: 6.56, shortKo: "Q6_K", shortEn: "Q6_K" },
  { id: "q5_k", label: "Q5_K_M (5.7b)", bpw: 5.7, shortKo: "Q5_K", shortEn: "Q5_K" },
  { id: "q4_k", label: "Q4_K_M (4.85b)", bpw: 4.85, shortKo: "Q4_K", shortEn: "Q4_K" },
  { id: "iq4_xs", label: "IQ4_XS (4.25b)", bpw: 4.25, shortKo: "IQ4_XS", shortEn: "IQ4_XS" },
  { id: "mxfp4", label: "MXFP4 (4.25b)", bpw: 4.25, shortKo: "MXFP4", shortEn: "MXFP4" },
  { id: "iq3_xxs", label: "IQ3_XXS (3.1b)", bpw: 3.1, shortKo: "IQ3_XXS", shortEn: "IQ3_XXS" },
  { id: "iq2_xxs", label: "IQ2_XXS (2.1b)", bpw: 2.1, shortKo: "IQ2_XXS", shortEn: "IQ2_XXS" },
  { id: "drop", label: "제거 (Drop)", bpw: 0, shortKo: "제거", shortEn: "Drop" },
];

export const QUANT_MAP: Record<TargetQuantId, QuantOptionMeta> = Object.fromEntries(
  QUANT_OPTIONS.map((q) => [q.id, q]),
) as Record<TargetQuantId, QuantOptionMeta>;

export type RolePlacement = "gpu" | "cpu_ram" | "drop";

export interface RolePlanItem {
  quant: TargetQuantId;
  placement: RolePlacement;
}

export interface SurgeryQuantPlan {
  roles: Record<XrayRoleKey, RolePlanItem>;
  prunedLayerCount: number; // Drops trailing K backbone layers using EXACT layer bytes!
  prunedExpertPct: number; // Integer-rounded REAP capacity pruning estimate (0..50%)
}

export type SurgeryPresetId =
  | "original"
  | "dynamic_balanced"
  | "moe_gpu_ram_hybrid"
  | "extreme_squeeze"
  | "text_only_lossless";

export function buildPresetPlan(preset: SurgeryPresetId, detail: XrayDetailV1): SurgeryQuantPlan {
  const roles = {} as Record<XrayRoleKey, RolePlanItem>;
  for (const k of XRAY_ROLE_KEYS) {
    roles[k] = { quant: "keep", placement: "gpu" };
  }
  if (preset === "original" || detail.isHelper) {
    return { roles, prunedLayerCount: 0, prunedExpertPct: 0 };
  }
  if (preset === "text_only_lossless") {
    roles.vision = { quant: "drop", placement: "drop" };
    roles.audio = { quant: "drop", placement: "drop" };
    roles.mtp = { quant: "drop", placement: "drop" };
    return { roles, prunedLayerCount: 0, prunedExpertPct: 0 };
  }
  if (preset === "dynamic_balanced") {
    roles.embed = { quant: "q8_0", placement: "gpu" };
    roles.lm_head = { quant: "q6_k", placement: "gpu" };
    roles.norm = { quant: "keep", placement: "gpu" };
    roles.router = { quant: "keep", placement: "gpu" };
    roles.attn = { quant: "q6_k", placement: "gpu" };
    roles.linear_mixer = { quant: "q6_k", placement: "gpu" };
    roles.shared_expert = { quant: "q6_k", placement: "gpu" };
    roles.dense_ffn = { quant: detail.isMoe ? "q6_k" : "q4_k", placement: "gpu" };
    roles.routed_expert = { quant: "q4_k", placement: "gpu" };
    roles.memory_table = { quant: "keep", placement: "cpu_ram" };
    roles.mtp = { quant: "keep", placement: "gpu" };
    roles.vision = { quant: "q8_0", placement: "gpu" };
    roles.audio = { quant: "q8_0", placement: "gpu" };
    return { roles, prunedLayerCount: 0, prunedExpertPct: 0 };
  }
  if (preset === "moe_gpu_ram_hybrid") {
    roles.embed = { quant: "q8_0", placement: "gpu" };
    roles.lm_head = { quant: "q6_k", placement: "gpu" };
    roles.norm = { quant: "keep", placement: "gpu" };
    roles.router = { quant: "keep", placement: "gpu" };
    roles.attn = { quant: "q8_0", placement: "gpu" };
    roles.linear_mixer = { quant: "q8_0", placement: "gpu" };
    roles.shared_expert = { quant: "q6_k", placement: "gpu" };
    roles.dense_ffn = { quant: "q6_k", placement: "gpu" };
    roles.routed_expert = { quant: "iq4_xs", placement: "cpu_ram" };
    roles.memory_table = { quant: "keep", placement: "cpu_ram" };
    roles.mtp = { quant: "drop", placement: "drop" };
    roles.vision = { quant: "q8_0", placement: "gpu" };
    roles.audio = { quant: "q8_0", placement: "gpu" };
    return { roles, prunedLayerCount: 0, prunedExpertPct: 0 };
  }
  // extreme_squeeze
  roles.embed = { quant: "q6_k", placement: "gpu" };
  roles.lm_head = { quant: "q6_k", placement: "gpu" };
  roles.norm = { quant: "keep", placement: "gpu" };
  roles.router = { quant: "keep", placement: "gpu" };
  roles.attn = { quant: "q5_k", placement: "gpu" };
  roles.linear_mixer = { quant: "q5_k", placement: "gpu" };
  roles.shared_expert = { quant: "q5_k", placement: "gpu" };
  roles.dense_ffn = { quant: "q4_k", placement: "gpu" };
  roles.routed_expert = { quant: "iq3_xxs", placement: "cpu_ram" };
  roles.memory_table = { quant: "q4_k", placement: "cpu_ram" };
  roles.mtp = { quant: "drop", placement: "drop" };
  roles.vision = { quant: "drop", placement: "drop" };
  roles.audio = { quant: "drop", placement: "drop" };
  return { roles, prunedLayerCount: 0, prunedExpertPct: 0 };
}

export interface RoleSimOutcome {
  role: XrayRoleKey;
  origBytes: number;
  newBytes: number;
  savedBytes: number;
  quant: TargetQuantId;
  placement: RolePlacement;
}

export interface SurgerySimResult {
  origBytes: number;
  resultBytes: number;
  savedBytes: number;
  savedPct: number;
  gpuBytes: number;
  cpuRamBytes: number;
  droppedBytes: number;
  layerPruneSavedBytes: number;
  prunedLayerIndices: number[];
  expertPruneSavedBytes: number;
  prunedExpertsInt: number;
  remainingExpertsInt: number;
  byRole: RoleSimOutcome[];
}

function quantMatchesOriginal(target: TargetQuantId, groupQuant: string): boolean {
  const q = groupQuant.toUpperCase();
  if (target === "bf16" && (q === "BF16" || q === "F16")) return true;
  if (target === "fp8" && (q === "FP8" || q === "MXFP8")) return true;
  // Match MXFP4 strictly to MXFP4 (never conflate NVFP4 / generic FP4 group formats!)
  if (target === "mxfp4" && q === "MXFP4") return true;
  return false;
}

function weightStemsOf(tmpl: string): string[] {
  const s = tmpl.replace(/(?:\.(?:weight|weight_packed)|_blocks)$/i, "");
  return s !== tmpl ? [tmpl, s] : [tmpl];
}

/** Return candidate parent weight stems for a quant_aux tensor (handles down_proj_scale->down_proj, down_proj_activation_scale->down_proj, w13_weight_scale->w13_weight, foo.weight_scale->foo!). */
function quantAuxStemCandidates(tmpl: string): string[] {
  const cands = new Set<string>();
  // 1. Strip ONLY trailing scale suffix (preserves down_proj from down_proj_scale / down_proj_activation_scale and w13_weight from w13_weight_scale!)
  const s1 = tmpl.replace(
    /(?:\.(?:scale|scales|scale_inv|qscale_weight|qscale_act|input_scale|output_scale|act_scale|activation_scale|weight_global_scale|input_global_scale|k_scale|v_scale|q_scale|kv_scale|qzeros|zeros|g_idx)|_(?:scales?|scale_inv|scale_2|global_scale|act_scale|activation_scale|qscale_weight|qscale_act|amax|outer_scale_denominator))$/i,
    "",
  );
  if (s1 !== tmpl) cands.add(s1);
  // 2. Also strip dot-separated.weight_scale(_inv|_2) to match sibling.weight stem!
  const s2 = tmpl.replace(/\.weight_scale(?:_inv|_2)?$/i, "");
  if (s2 !== tmpl) cands.add(s2);
  // 3. Also strip _weight_scale -> stem without _weight (fallback when weight is foo.weight)
  const s3 = tmpl.replace(/_weight_scale(?:_inv|_2)?$/i, "");
  if (s3 !== tmpl) cands.add(s3);
  return Array.from(cands);
}

/** Re-quantize a single TensorGroup accurately (: keep biases/buffers/already-same-quant exact!). */
function estimateGroupBytes(g: TensorGroup, target: TargetQuantId): number {
  if (target === "keep") return g.totalBytes;
  if (target === "drop") return 0;
  // Buffers & 1D biases stay in their original precision (never quantized to 4-bit!)
  if (g.tensorKind === "buffer") return g.totalBytes;
  if (g.tensorKind === "quant_aux" || g.isScale) {
    // Old quant scales are replaced by target quant's bpw overhead (already baked into targetBpw!)
    // EXCEPT when paired parent weight keeps exact original quant (handled in evalGroups).
    return 0;
  }
  const isBiasOr1D = g.shape.length <= 1 || g.template.toLowerCase().endsWith(".bias") || g.template.toLowerCase().endsWith("_bias");
  if (isBiasOr1D) return g.totalBytes;
  if (quantMatchesOriginal(target, g.quant)) return g.totalBytes;
  const targetBpw = QUANT_MAP[target].bpw;
  if (g.params > 0) return Math.round((g.params * targetBpw) / 8);
  return g.totalBytes;
}

export function simulateSurgeryAndQuant(detail: XrayDetailV1, plan: SurgeryQuantPlan): SurgerySimResult {
  const origTotal = detail.totalBytes;
  const nLayers = detail.layers.length;
  const clampedLayerPrune = Math.max(0, Math.min(Math.max(0, nLayers - 2), Math.round(plan.prunedLayerCount || 0)));
  // Exact trailing layers pruned (: uses actual layer tensors, NEVER global averages!)
  const prunedLayerSet = new Set<number>();
  if (clampedLayerPrune > 0) {
    for (let i = nLayers - clampedLayerPrune; i < nLayers; i++) {
      prunedLayerSet.add(detail.layers[i].index);
    }
  }
  const prunedLayerIndices = Array.from(prunedLayerSet).sort((a, b) => a - b);

  // Integer REAP expert pruning (: whole integer experts, bounded so remaining >= activeK)
  const totalE = detail.numExperts || 0;
  const minKeepE = Math.max(1, detail.numActiveExperts || 1);
  const maxRemovableE = Math.max(0, totalE - minKeepE);
  const clampedExpPct = Math.max(0, Math.min(50, Math.round(plan.prunedExpertPct || 0)));
  const prunedExpertsInt = totalE > 0 && clampedExpPct > 0 ? Math.min(maxRemovableE, Math.round((totalE * clampedExpPct) / 100)) : 0;
  const remainingExpertsInt = Math.max(0, totalE - prunedExpertsInt);
  const expertKeepRatio = totalE > 0 ? remainingExpertsInt / totalE : 1;

  // Accumulate exact post-quant bytes per role from actual layerProfiles + auxBlocks + mtpBlocks!
  const rolePostKeepLayers: Record<string, number> = {};
  const rolePrunedLayers: Record<string, number> = {};
  let routedExpertBankKeepBytes = 0; // ONLY bank-indexed ({E} or fused [E,...]) tensors scale with REAP
  for (const k of XRAY_ROLE_KEYS) {
    rolePostKeepLayers[k] = 0;
    rolePrunedLayers[k] = 0;
  }

  // Helper: evaluate a block's tensor groups while honoring parent-stem scale preservation & strict E-axis REAP bank eligibility !
  const evalGroups = (groups: TensorGroup[], intoPruned: boolean) => {
    const preservedWeightStems = new Set<string>();

    const isExpertBankWeight = (g: TensorGroup): boolean => {
      if (g.role !== "routed_expert") return false;
      if (g.template.includes("{E}")) return true;
      if (totalE > 0 && g.shape.length >= 3 && g.shape[0] === totalE) return true;
      if (totalE > 0 && g.shape.length === 2 && g.shape[0] === totalE && /_bias$|\.bias$/i.test(g.template)) return true;
      return false;
    };

    // Separate parent-stem matching (for quant preservation) from intrinsic E-axis sliceability (for REAP)!
    // Shared scalar / [1] layer-wide quant_aux (e.g. Inkling F32 [1] outer_scale_denominator) stay fixed;
    // Per-expert {E} or fused axis-0 [E,...] (including 1D [E] e.g. Mistral Small 4 BF16 [128] activation_scale) scale with REAP!
    const isExpertBankQuantAux = (g: TensorGroup): boolean => {
      if (g.role !== "routed_expert") return false;
      if (g.tensorKind !== "quant_aux" && !g.isScale) return false;
      if (g.template.includes("{E}")) return true;
      if (g.shape.length === 0 || (g.shape.length === 1 && g.shape[0] <= 1)) return false;
      if (totalE > 0 && g.shape.length >= 1 && g.shape[0] === totalE) return true;
      return false;
    };

    for (const g of groups) {
      if (g.tensorKind !== "weight" || g.isScale) continue;
      const rk = (XRAY_ROLE_KEYS.includes(g.role as XrayRoleKey) ? g.role : "other") as XrayRoleKey;
      // If parent weight itself is UNPROBED (unknown quant/shape), preserve sibling observed quant_aux bytes instead of fabricating savings!
      if (g.rawDtype === "UNPROBED") {
        for (const st of weightStemsOf(g.template)) {
          preservedWeightStems.add(`${rk}::${st}`);
        }
        continue;
      }
      const isBiasOr1D = g.shape.length <= 1 || g.template.toLowerCase().endsWith(".bias") || g.template.toLowerCase().endsWith("_bias");
      if (isBiasOr1D) continue;
      const item = plan.roles[rk] || { quant: "keep", placement: "gpu" };
      if (item.quant === "keep" || quantMatchesOriginal(item.quant, g.quant)) {
        for (const st of weightStemsOf(g.template)) {
          preservedWeightStems.add(`${rk}::${st}`);
        }
      }
    }
    for (const g of groups) {
      const rk = (XRAY_ROLE_KEYS.includes(g.role as XrayRoleKey) ? g.role : "other") as XrayRoleKey;
      const item = plan.roles[rk] || { quant: "keep", placement: "gpu" };
      const effectiveDrop = item.quant === "drop" || item.placement === "drop";
      if (effectiveDrop) continue;
      let b: number;
      if (g.tensorKind === "quant_aux" || g.isScale) {
        if (item.quant === "keep" || quantAuxStemCandidates(g.template).some((st) => preservedWeightStems.has(`${rk}::${st}`))) {
          b = g.totalBytes;
        } else {
          b = 0;
        }
      } else {
        b = estimateGroupBytes(g, item.quant);
      }
      if (intoPruned) {
        rolePrunedLayers[rk] += b;
      } else {
        rolePostKeepLayers[rk] += b;
        if (rk === "routed_expert") {
          const isBank = isExpertBankWeight(g) || isExpertBankQuantAux(g);
          if (isBank) routedExpertBankKeepBytes += b;
        }
      }
    }
  };

  for (const lay of detail.layers) {
    const groups = detail.layerProfiles[lay.profileId] || [];
    evalGroups(groups, prunedLayerSet.has(lay.index));
  }
  for (const blk of detail.auxBlocks) evalGroups(blk.tensorGroups, false);
  for (const mb of detail.mtpBlocks) evalGroups(mb.tensorGroups, false);

  let gpuBytes = 0;
  let cpuRamBytes = 0;
  let droppedBytes = 0;
  let layerPruneSavedBytes = 0;
  let expertPruneSavedBytes = 0;
  const byRole: RoleSimOutcome[] = [];

  for (const role of XRAY_ROLE_KEYS) {
    const origB = getRoleBytes(detail.roleBytes, role);
    const item = plan.roles[role] || { quant: "keep", placement: "gpu" };
    const effectiveDrop = item.quant === "drop" || item.placement === "drop";

    if (origB <= 0) {
      byRole.push({ role, origBytes: 0, newBytes: 0, savedBytes: 0, quant: item.quant, placement: effectiveDrop ? "drop" : item.placement });
      continue;
    }
    if (effectiveDrop) {
      droppedBytes += origB;
      byRole.push({ role, origBytes: origB, newBytes: 0, savedBytes: origB, quant: "drop", placement: "drop" });
      continue;
    }

    layerPruneSavedBytes += rolePrunedLayers[role];
    let finalB = rolePostKeepLayers[role];
    if (role === "routed_expert" && prunedExpertsInt > 0 && routedExpertBankKeepBytes > 0) {
      // FIX: Apply REAP ratio ONLY to expert-bank tensors, leaving fixed layer-wide latent projections untouched!
      const fixedProjB = Math.max(0, finalB - routedExpertBankKeepBytes);
      const prunedBankB = Math.round(routedExpertBankKeepBytes * expertKeepRatio);
      const savedExp = Math.max(0, routedExpertBankKeepBytes - prunedBankB);
      expertPruneSavedBytes += savedExp;
      finalB = fixedProjB + prunedBankB;
    }

    if (item.placement === "cpu_ram") cpuRamBytes += finalB;
    else gpuBytes += finalB;

    byRole.push({
      role,
      origBytes: origB,
      newBytes: finalB,
      savedBytes: origB - finalB,
      quant: item.quant,
      placement: item.placement,
    });
  }

  const resultBytes = gpuBytes + cpuRamBytes;
  const savedBytes = origTotal - resultBytes;
  const savedPct = origTotal > 0 ? (savedBytes / origTotal) * 100 : 0;

  return {
    origBytes: origTotal,
    resultBytes,
    savedBytes,
    savedPct: Math.abs(savedPct) < 0.005 ? 0 : savedPct,
    gpuBytes,
    cpuRamBytes,
    droppedBytes,
    layerPruneSavedBytes,
    prunedLayerIndices,
    expertPruneSavedBytes,
    prunedExpertsInt,
    remainingExpertsInt,
    byRole,
  };
}

//
// Exact Observed Non-Overlapping Recipes (Fixes !)
//

export interface PracticalRecipes {
  hfProtectRegex: string;
  hfExpertRegex: string;
  hfOffloadRegex: string;
  hfDropRegex: string;
  hfUnsupportedDropRoles: XrayRoleKey[];
  llamaCppCommand: string;
  llamaCppCopyDisabled: boolean;
  llamaCppUnsupportedRamRoles: XrayRoleKey[];
  llamaCppNoteKo: string;
  llamaCppNoteEn: string;
  loraAttnOnly: string;
  loraAllLinear: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Convert an observed template into an exact anchored regex replacing {L}/{E}/{S}/{B} placeholders with \\d+. */
function templateToExactRegex(tmpl: string): string {
  const sent = tmpl
    .replace(/\{L\}/g, "__D__")
    .replace(/\{E\}/g, "__D__")
    .replace(/\{S\}/g, "__D__")
    .replace(/\{B\}/g, "__D__");
  return `^${escapeRegExp(sent).replace(/__D__/g, "\\d+")}$`;
}

/** Generate exact regex parts matching every integer in [lo, hi] (non-negative, no leading zeros). */
function intRangeRegexParts(lo: number, hi: number): string[] {
  if (lo > hi) return [];
  if (lo === hi) return [String(lo)];
  const sLo = String(lo);
  const sHi = String(hi);
  if (sLo.length < sHi.length) {
    const boundary = Math.pow(10, sLo.length) - 1;
    return [...intRangeRegexParts(lo, boundary), ...intRangeRegexParts(boundary + 1, hi)];
  }
  const len = sLo.length;
  if (len === 1) return [`[${sLo}-${sHi}]`];
  // Check if entire suffix is 0..0 to 9..9
  const allZeros = sLo.slice(1) === "0".repeat(len - 1);
  const allNines = sHi.slice(1) === "9".repeat(len - 1);
  const dLo = Number(sLo[0]);
  const dHi = Number(sHi[0]);
  if (allZeros && allNines) {
    const first = dLo === dHi ? String(dLo) : `[${dLo}-${dHi}]`;
    const rest = len === 2 ? "[0-9]" : `[0-9]{${len - 1}}`;
    return [`${first}${rest}`];
  }
  if (dLo === dHi) {
    const sub = intRangeRegexParts(Number(sLo.slice(1)), Number(sHi.slice(1)));
    const padLen = len - 1;
    // Note: sub values may have fewer digits when leading suffix digit is 0; recurse digit-by-digit cleanly
    const loRem = Number(sLo.slice(1));
    const hiRem = Number(sHi.slice(1));
    if (String(loRem).length === padLen && String(hiRem).length === padLen) {
      return sub.map((p) => `${dLo}${p}`);
    }
    const out: string[] = [];
    let cur = lo;
    const base10 = Math.pow(10, padLen - 1);
    while (cur <= hi) {
      const nextStep = Math.min(hi, Math.floor(cur / base10) * base10 + base10 - 1);
      const cStr = String(cur);
      const nStr = String(nextStep);
      if (cStr.slice(2) === "0".repeat(Math.max(0, padLen - 1)) && nStr.slice(2) === "9".repeat(Math.max(0, padLen - 1))) {
        const tail = padLen === 1 ? "" : padLen === 2 ? "[0-9]" : `[0-9]{${padLen - 1}}`;
        out.push(`${cStr.slice(0, 2)}${tail}`);
      } else {
        for (let v = cur; v <= nextStep; v++) out.push(String(v));
      }
      cur = nextStep + 1;
    }
    return out;
  }
  const unit = Math.pow(10, len - 1);
  const out: string[] = [];
  if (!allZeros) {
    out.push(...intRangeRegexParts(lo, (dLo + 1) * unit - 1));
  }
  const midStart = allZeros ? dLo : dLo + 1;
  const midEnd = allNines ? dHi : dHi - 1;
  if (midStart <= midEnd) {
    out.push(...intRangeRegexParts(midStart * unit, (midEnd + 1) * unit - 1));
  }
  if (!allNines) {
    out.push(...intRangeRegexParts(dHi * unit, hi));
  }
  return out;
}

/** Build a compact, 100% exact regex fragment matching ONLY the provided integer set. */
function buildIntSetPattern(nums: Iterable<number>): string {
  const sorted = Array.from(new Set(Array.from(nums).filter((n) => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b);
  if (!sorted.length) return "\\d+";
  const parts: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      parts.push(...intRangeRegexParts(start, prev));
      start = sorted[i];
      prev = sorted[i];
    }
  }
  parts.push(...intRangeRegexParts(start, prev));
  return parts.length === 1 ? parts[0] : `(?:${parts.join("|")})`;
}

/** Collapse sibling templates differing only by numeric segments (e.g. blocks.0..23 or oe_embed_tokens0..15) losslessly! */
function collapseNumericSiblingTemplates(templates: string[]): string[] {
  // First pass: collapse dot-separated integer segments like `.0.`..`.23.`
  const byDotNum = new Map<string, { patPrefix: string; patSuffix: string; nums: Set<number> }>();
  const passthrough: string[] = [];
  for (const t of templates) {
    const m = t.match(/^(.*\.)(\d+)(\..*)$/);
    if (m && !t.includes("{L}")) {
      const key = `${m[1]}__N__${m[3]}`;
      if (!byDotNum.has(key)) byDotNum.set(key, { patPrefix: m[1], patSuffix: m[3], nums: new Set() });
      byDotNum.get(key)!.nums.add(Number(m[2]));
    } else {
      passthrough.push(t);
    }
  }
  const mid: string[] = [...passthrough];
  for (const { patPrefix, patSuffix, nums } of byDotNum.values()) {
    if (nums.size >= 2) {
      mid.push(`${patPrefix}__R:${buildIntSetPattern(nums)}__${patSuffix}`);
    } else {
      const only = Array.from(nums)[0];
      mid.push(`${patPrefix}${only}${patSuffix}`);
    }
  }
  // Second pass: collapse trailing numeric suffix in a segment (e.g. oe_embed_tokens0..15.weight)
  const byTailNum = new Map<string, { patPrefix: string; patSuffix: string; nums: Set<number> }>();
  const finalOut: string[] = [];
  for (const t of mid) {
    const m = t.match(/^(.*[a-zA-Z_])(\d+)(\.[^.]+)$/);
    if (m && !t.includes("{L}") && !t.includes("__R:")) {
      const key = `${m[1]}__T__${m[3]}`;
      if (!byTailNum.has(key)) byTailNum.set(key, { patPrefix: m[1], patSuffix: m[3], nums: new Set() });
      byTailNum.get(key)!.nums.add(Number(m[2]));
    } else {
      finalOut.push(t);
    }
  }
  for (const { patPrefix, patSuffix, nums } of byTailNum.values()) {
    if (nums.size >= 2) {
      finalOut.push(`${patPrefix}__R:${buildIntSetPattern(nums)}__${patSuffix}`);
    } else {
      const only = Array.from(nums)[0];
      finalOut.push(`${patPrefix}${only}${patSuffix}`);
    }
  }
  return finalOut;
}

/** Build a 100% lossless, anchored, non-overlapping alternation regex from observed templates (NO truncation!). */
function buildObservedUnionRegex(
  entries: { template: string; layerIndices?: Set<number> }[],
): string {
  if (!entries.length) return "";
  // Merge identical templates by unioning their exact layer index sets
  const merged = new Map<string, Set<number> | null>();
  for (const e of entries) {
    if (!e.template.includes("{L}")) {
      merged.set(e.template, null);
    } else {
      const cur = merged.get(e.template);
      const next = cur instanceof Set ? cur : new Set<number>();
      if (e.layerIndices) {
        for (const idx of e.layerIndices) next.add(idx);
      }
      merged.set(e.template, next);
    }
  }

  // Separate non-{L} templates for lossless numeric-run collapsing, then merge with {L}-pinned templates
  const staticTmpls: string[] = [];
  const layerTmpls: { tmpl: string; layerPat: string }[] = [];
  for (const [tmpl, idxSet] of merged.entries()) {
    if (idxSet === null) {
      staticTmpls.push(tmpl);
    } else {
      layerTmpls.push({ tmpl, layerPat: buildIntSetPattern(idxSet) });
    }
  }

  const collapsedStatic = collapseNumericSiblingTemplates(staticTmpls);
  const resolved: string[] = [
    ...collapsedStatic,
    ...layerTmpls.map(({ tmpl, layerPat }) => tmpl.replace(/\{L\}/g, `__R:${layerPat}__`)),
  ];

  // Collapse exact shared parent paths -> parent\.(?:leaf1|leaf2) while keeping 100% lossless!
  const byStem = new Map<string, Set<string>>();
  for (const t of Array.from(new Set(resolved)).sort()) {
    const dot = t.lastIndexOf(".");
    if (dot > 0) {
      const parent = t.slice(0, dot);
      const leaf = t.slice(dot + 1);
      if (!byStem.has(parent)) byStem.set(parent, new Set());
      byStem.get(parent)!.add(leaf);
    } else {
      if (!byStem.has("")) byStem.set("", new Set());
      byStem.get("")!.add(t);
    }
  }

  const compileToken = (raw: string): string => {
    const saved: string[] = [];
    const withSentinels = raw
      .replace(/__R:(.+?)__/g, (_, inner) => {
        const id = saved.length;
        saved.push(inner);
        return `__S${id}__`;
      })
      .replace(/\{[ESB]\}/g, "__D__");
    let esc = escapeRegExp(withSentinels).replace(/__D__/g, "\\d+");
    for (let i = 0; i < saved.length; i++) {
      esc = esc.replace(`__S${i}__`, saved[i]);
    }
    return esc;
  };

  const parts: string[] = [];
  for (const [parent, leaves] of byStem.entries()) {
    const leafList = Array.from(leaves).sort().map(compileToken);
    const leafPat = leafList.length === 1 ? leafList[0] : `(?:${leafList.join("|")})`;
    if (!parent) {
      parts.push(leafPat);
    } else {
      parts.push(`${compileToken(parent)}\\.${leafPat}`);
    }
  }
  if (!parts.length) return "";
  if (parts.length === 1) return `^${parts[0]}$`;
  return `^(?:${parts.join("|")})$`;
}

export function buildPracticalRecipes(detail: XrayDetailV1, plan: SurgeryQuantPlan): PracticalRecipes {
  const protectMap = new Map<string, Set<number>>();
  const expertMap = new Map<string, Set<number>>();
  const memMap = new Map<string, Set<number>>();
  const protectStatic: string[] = [];
  const memStatic: string[] = [];
  const dropStatic: string[] = [];

  const denseLayerIndices = detail.layers.filter((l) => l.ffnKind === "dense").map((l) => l.index);
  const denseLayerSet = new Set(denseLayerIndices);
  const hasDenseProtect = detail.isMoe && denseLayerIndices.length > 0 && denseLayerIndices.length <= 8;

  const addLayerEntry = (map: Map<string, Set<number>>, tmpl: string, lidx: number) => {
    let set = map.get(tmpl);
    if (!set) {
      set = new Set<number>();
      map.set(tmpl, set);
    }
    set.add(lidx);
  };

  // FIX: Pin EVERY backbone {L} template to its exact observed backbone layer index set (ZERO bleed into MTP layers!)
  for (const lay of detail.layers) {
    const isProtDense = hasDenseProtect && denseLayerSet.has(lay.index);
    const groups = detail.layerProfiles[lay.profileId] || [];
    for (const g of groups) {
      if (g.role === "router" || g.role === "norm" || g.role === "shared_expert") {
        addLayerEntry(protectMap, g.template, lay.index);
      } else if (g.role === "dense_ffn" && isProtDense) {
        addLayerEntry(protectMap, g.template, lay.index);
      } else if (g.role === "routed_expert") {
        addLayerEntry(expertMap, g.template, lay.index);
      } else if (g.role === "memory_table") {
        addLayerEntry(memMap, g.template, lay.index);
      }
    }
  }

  const dropVision = !detail.isHelper && (plan.roles.vision?.placement === "drop" || plan.roles.vision?.quant === "drop");
  const dropAudio = !detail.isHelper && (plan.roles.audio?.placement === "drop" || plan.roles.audio?.quant === "drop");
  const dropMtp = !detail.isHelper && (plan.roles.mtp?.placement === "drop" || plan.roles.mtp?.quant === "drop");

  for (const blk of detail.auxBlocks) {
    for (const g of blk.tensorGroups) {
      if (blk.block === "embedding" || blk.block === "head") {
        protectStatic.push(g.template);
      } else if (blk.block === "memory_table") {
        memStatic.push(g.template);
      } else if (blk.block === "vision" && dropVision) {
        dropStatic.push(g.template);
      } else if (blk.block === "audio" && dropAudio) {
        dropStatic.push(g.template);
      }
    }
  }
  if (dropMtp) {
    for (const mb of detail.mtpBlocks) {
      for (const g of mb.tensorGroups) dropStatic.push(g.template);
    }
  }

  const protectEntries = [
    ...Array.from(protectMap.entries()).map(([template, layerIndices]) => ({ template, layerIndices })),
    ...protectStatic.map((template) => ({ template })),
  ];
  const expertEntries = Array.from(expertMap.entries()).map(([template, layerIndices]) => ({ template, layerIndices }));
  const memEntries = [
    ...Array.from(memMap.entries()).map(([template, layerIndices]) => ({ template, layerIndices })),
    ...memStatic.map((template) => ({ template })),
  ];
  const dropEntries = dropStatic.map((template) => ({ template }));

  const hfProtectRegex = protectEntries.length
    ? buildObservedUnionRegex(protectEntries)
    : "(none observed)";
  const hfExpertRegex = expertEntries.length
    ? buildObservedUnionRegex(expertEntries)
    : "(Dense model — no routed MoE experts)";
  const hfOffloadRegex = memEntries.length
    ? buildObservedUnionRegex(memEntries)
    : "(No O(1) lookup memory table detected)";
  const hfDropRegex = dropEntries.length
    ? buildObservedUnionRegex(dropEntries)
    : "(No optional Vision/Audio/MTP blocks selected for Drop in current plan)";

  // Detect non-aux roles manually marked Drop in simulator (not emitted into optional Vision/Audio/MTP Drop regex!)
  const hfUnsupportedDropRoles: XrayRoleKey[] = XRAY_ROLE_KEYS.filter(
    (rk) =>
      rk !== "vision" &&
      rk !== "audio" &&
      rk !== "mtp" &&
      getRoleBytes(detail.roleBytes, rk) > 0 &&
      (plan.roles[rk]?.placement === "drop" || plan.roles[rk]?.quant === "drop"),
  );

  // Clean single-line llama.cpp command reflecting ACTUAL user placement + warn when unsupported roles are on RAM!
  const flags: string[] = [];
  const routedOnCpu = detail.isMoe && getRoleBytes(detail.roleBytes, "routed_expert") > 0 && plan.roles.routed_expert?.placement === "cpu_ram";
  const memOnCpu = getRoleBytes(detail.roleBytes, "memory_table") > 0 && plan.roles.memory_table?.placement === "cpu_ram";
  const unsupportedRamRoles: XrayRoleKey[] = detail.isHelper
    ? []
    : XRAY_ROLE_KEYS.filter(
        (rk) =>
          rk !== "routed_expert" &&
          rk !== "memory_table" &&
          getRoleBytes(detail.roleBytes, rk) > 0 &&
          plan.roles[rk]?.placement === "cpu_ram" &&
          plan.roles[rk]?.quant !== "drop",
      );

  let llamaCppCopyDisabled = false;
  if (detail.isHelper) {
    flags.push(`# Drafter/helper repo — use via --model-draft alongside target base model`);
    llamaCppCopyDisabled = true;
  } else if (unsupportedRamRoles.length > 0) {
    flags.push(`# Custom RAM placement (${unsupportedRamRoles.join(", ")}) cannot be expressed safely with generic -ot templates`);
    llamaCppCopyDisabled = true;
  } else {
    flags.push("-ngl 999");
    if (routedOnCpu) {
      flags.push(`-ot '\\.ffn_(gate|up|down|gate_up)_exps\\.=CPU'`);
    }
    if (memOnCpu) {
      flags.push(`-ot '\\.(engram.*embed|per_layer_token_embd|ple_embedding).*\\.weight=CPU'`);
    }
  }

  const llamaCppCommand = flags.join(" ");
  const llamaCppNoteKo = detail.isHelper
    ? "독립 실행 본체가 아닌 추측 디코딩 드래프터입니다."
    : unsupportedRamRoles.length > 0
      ? `현재 RAM 배치에 표준 -ot 템플릿 미지원 역할(${unsupportedRamRoles.join(", ")})이 포함되어 자동 복사를 제한했습니다. 전문가/메모리표 외 역할은 GPU로 두거나 GGUF 텐서명을 직접 지정하세요.`
      : routedOnCpu || memOnCpu
        ? "표준 GGUF 변환 텐서명 기준 템플릿입니다(실제 변환된 GGUF의 텐서명과 백엔드 버퍼 지원 여부를 확인하세요)."
        : "현재 배치 설정이 전체 GPU 상주이므로 -ot 오프로드 플래그를 생략했습니다(라우팅 전문가·메모리표 RAM 선택 시 -ot가 자동 추가됩니다).";
  const llamaCppNoteEn = detail.isHelper
    ? "Standalone speculative drafter helper (load via --model-draft)."
    : unsupportedRamRoles.length > 0
      ? `RAM offload is selected on roles not covered by standard -ot templates (${unsupportedRamRoles.join(", ")}) — automatic copy disabled to prevent wrong GPU-only commands.`
      : routedOnCpu || memOnCpu
        ? "Standard GGUF tensor override template — verify exact converted GGUF tensor names for your build."
        : "All active roles are placed on GPU in your current plan (select RAM on Routed Experts or MemTable to emit -ot flags).";

  const loraAttnOnly = detail.loraTargets.attn.length ? JSON.stringify(detail.loraTargets.attn) : "[]";
  const loraAllLinear = JSON.stringify(Array.from(new Set([...detail.loraTargets.attn, ...detail.loraTargets.mlp])));

  return {
    hfProtectRegex,
    hfExpertRegex,
    hfOffloadRegex,
    hfDropRegex,
    hfUnsupportedDropRoles,
    llamaCppCommand,
    llamaCppCopyDisabled,
    llamaCppUnsupportedRamRoles: unsupportedRamRoles,
    llamaCppNoteKo,
    llamaCppNoteEn,
    loraAttnOnly,
    loraAllLinear,
  };
}

//
// 2-Model Structural Diff Engine
//

export interface XrayCompareRow {
  labelKo: string;
  labelEn: string;
  left: string;
  right: string;
  diffNote?: string;
}

/** Shared core-floor and prunable-aux calculations (helpers keep 100% core, 0 prunable!). */
export function computeCoreNonExpertBytes(m: Pick<XrayIndexModel, "totalBytes" | "roleBytes" | "isHelper">): number {
  if (m.isHelper) return m.totalBytes;
  const off =
    getRoleBytes(m.roleBytes, "routed_expert") +
    getRoleBytes(m.roleBytes, "memory_table") +
    getRoleBytes(m.roleBytes, "vision") +
    getRoleBytes(m.roleBytes, "audio") +
    getRoleBytes(m.roleBytes, "mtp");
  return Math.max(0, m.totalBytes - off);
}

export function computePrunableAuxBytes(m: Pick<XrayIndexModel, "roleBytes" | "isHelper">): number {
  if (m.isHelper) return 0;
  return (
    getRoleBytes(m.roleBytes, "vision") +
    getRoleBytes(m.roleBytes, "audio") +
    getRoleBytes(m.roleBytes, "mtp")
  );
}

export function compareXrayModels(left: XrayIndexModel, right: XrayIndexModel, locale: Locale): XrayCompareRow[] {
  const isEn = locale === "en";
  const pct = (m: XrayIndexModel, k: XrayRoleKey) => {
    const whole = computeRoleShareOfTotal(m, k);
    if (whole === null) return isEn ? "withheld · partial" : "보류 · 부분";
    return `${whole.toFixed(1)}%`;
  };
  const fmtSizeHonest = (m: XrayIndexModel, b: number) => {
    const basis = getXrayAccountingBasis(m);
    if (!m.isComplete) {
      const desc = formatUnprobedByRoleSummary(m, locale);
      if (basis === "rep_shards_propagated_partial") {
        return `${fmtGb(b)} (${isEn ? `partial est. incl. prop. · ${desc} unprobed` : `부분 추정·전파 포함 · 미측정 ${desc}`})`;
      }
      return `${fmtGb(b)} (${isEn ? `partial · ${desc} unprobed` : `부분 · 미측정 ${desc}`})`;
    }
    if (basis === "rep_shards_propagated_complete") {
      return `${fmtGb(b)} (${isEn ? "rep.+prop." : "전파 포함"})`;
    }
    return fmtGb(b);
  };
  const fmtRoleHonest = (m: XrayIndexModel, k: XrayRoleKey) => {
    const b = getRoleBytes(m.roleBytes, k);
    const u = getRoleUnprobedCount(m, k);
    const share = pct(m, k);
    const basis = getXrayAccountingBasis(m);
    const propSuffix =
      basis === "rep_shards_propagated_complete"
        ? isEn
          ? " · rep.+prop."
          : " · 전파 포함"
        : basis === "rep_shards_propagated_partial"
          ? isEn
            ? " · incl. prop."
            : " · 전파 포함"
          : "";
    if (u > 0) {
      return isEn
        ? `${fmtGb(b)} (+${u} unprobed · ${share}${propSuffix})`
        : `${fmtGb(b)} (+미측정 ${u}키 · ${share}${propSuffix})`;
    }
    return `${fmtGb(b)} (${share}${propSuffix})`;
  };
  const fmtAuxHonest = (m: XrayIndexModel) => {
    const b = computePrunableAuxBytes(m);
    const auxRoles: XrayRoleKey[] = m.isHelper ? ["vision", "audio"] : ["vision", "audio", "mtp"];
    const u = getRolesUnprobedCount(m, auxRoles);
    const basis = getXrayAccountingBasis(m);
    if (u > 0) {
      const desc = formatUnprobedByRoleSummary(m, locale, auxRoles);
      if (basis === "rep_shards_propagated_partial") {
        return isEn
          ? `${fmtGb(b)} (partial est. incl. prop. · +${desc} unprobed)`
          : `${fmtGb(b)} (부분 추정·전파 포함 · +미측정 ${desc})`;
      }
      return isEn
        ? `${fmtGb(b)} (partial · +${desc} unprobed)`
        : `${fmtGb(b)} (부분 · +미측정 ${desc})`;
    }
    if (b > 0 && basis === "rep_shards_propagated_complete") {
      return `${fmtGb(b)} (${isEn ? "rep.+prop." : "전파 포함"})`;
    }
    if (b > 0 && basis === "rep_shards_propagated_partial") {
      return `${fmtGb(b)} (${isEn ? "partial est. incl. prop." : "부분 추정·전파 포함"})`;
    }
    return fmtGb(b);
  };
  const fmtCoreHonest = (m: XrayIndexModel) => {
    const b = computeCoreNonExpertBytes(m);
    const coreRoles: XrayRoleKey[] = ["embed", "lm_head", "norm", "attn", "linear_mixer", "router", "shared_expert", "dense_ffn", "other"];
    const u = getRolesUnprobedCount(m, coreRoles);
    const basis = getXrayAccountingBasis(m);
    if (u > 0) {
      const desc = formatUnprobedByRoleSummary(m, locale, coreRoles);
      if (basis === "rep_shards_propagated_partial") {
        return isEn
          ? `${fmtGb(b)} (partial est. incl. prop. · +${desc} unprobed)`
          : `${fmtGb(b)} (부분 추정·전파 포함 · +미측정 ${desc})`;
      }
      return isEn ? `${fmtGb(b)} (+${desc} unprobed)` : `${fmtGb(b)} (+미측정 ${desc})`;
    }
    if (basis === "rep_shards_propagated_partial") {
      return `${fmtGb(b)} (${isEn ? "partial est. incl. prop." : "부분 추정 · 전파 포함"})`;
    }
    if (basis === "rep_shards_propagated_complete") {
      return `${fmtGb(b)} (${isEn ? "rep.+prop." : "전파 포함"})`;
    }
    return m.isComplete ? fmtGb(b) : `${fmtGb(b)} (${isEn ? "measured" : "측정분"})`;
  };
  const fmtCoverage = (m: XrayIndexModel) => {
    const base = `${m.probedShards}/${m.totalShards} sh (${m.byteBalancePct ?? "-"}%`;
    if (m.isComplete) return `${base})`;
    const desc = formatUnprobedByRoleSummary(m, locale);
    return `${base}, ${isEn ? `unprobed=${m.unprobedTensors}: ${desc}` : `미측정 ${m.unprobedTensors}: ${desc}`})`;
  };
  const bothComplete = left.isComplete && right.isComplete;
  const leftNoFfn = computeNoFfnLayers(left);
  const rightNoFfn = computeNoFfnLayers(right);
  const hasAnyNoFfn = leftNoFfn > 0 || rightNoFfn > 0;
  const fmtLayersCell = (m: XrayIndexModel, noFfn: number) =>
    `${m.numLayers} (${m.denseLayers}D / ${m.moeLayers}M${hasAnyNoFfn ? ` / ${noFfn} NoFFN` : ""} / +${m.mtpLayers} MTP)${m.isHelper ? " [Helper]" : ""}`;

  return [
    {
      labelKo: "업스트림 라이선스",
      labelEn: "Upstream License",
      left: left.lic || "-",
      right: right.lic || "-",
    },
    {
      labelKo: hasAnyNoFfn ? "총 레이어 (Dense / MoE / NoFFN / MTP)" : "총 레이어 (Dense / MoE / MTP)",
      labelEn: hasAnyNoFfn ? "Total Layers (Dense / MoE / NoFFN / MTP)" : "Total Layers (Dense / MoE / MTP)",
      left: fmtLayersCell(left, leftNoFfn),
      right: fmtLayersCell(right, rightNoFfn),
      diffNote: `${right.numLayers - left.numLayers >= 0 ? "+" : ""}${right.numLayers - left.numLayers}L`,
    },
    {
      labelKo: "전문가 구성 (총 / 활성 / 공유)",
      labelEn: "Experts (Total / Active / Shared)",
      left: left.isHelper
        ? isEn
          ? "Helper / Drafter"
          : "보조 드래프터"
        : left.isMoe
          ? `${left.numExperts ?? "?"} / Top-${left.numActiveExperts ?? "?"} / +${left.numSharedExperts ?? 0}S`
          : "Dense",
      right: right.isHelper
        ? isEn
          ? "Helper / Drafter"
          : "보조 드래프터"
        : right.isMoe
          ? `${right.numExperts ?? "?"} / Top-${right.numActiveExperts ?? "?"} / +${right.numSharedExperts ?? 0}S`
          : "Dense",
    },
    {
      labelKo: "전문가 패킹 구조",
      labelEn: "Expert Tensor Layout",
      left: left.expertLayout,
      right: right.expertLayout,
    },
    {
      labelKo: "믹서 / 어텐션 유형",
      labelEn: "Mixer / Attention Kinds",
      left: left.mixerKinds.map((k) => MIXER_META[k]?.short || k).join(" + ") || "-",
      right: right.mixerKinds.map((k) => MIXER_META[k]?.short || k).join(" + ") || "-",
    },
    {
      labelKo: "원본 정밀도 (혼합 여부)",
      labelEn: "Original Precision (Mixed?)",
      left: `${left.quantProfile.primary} [${left.quantProfile.dtypes.join(", ")}]`,
      right: `${right.quantProfile.primary} [${right.quantProfile.dtypes.join(", ")}]`,
    },
    {
      labelKo: "총 가중치 용량",
      labelEn: "Total Weight Size",
      left: fmtSizeHonest(left, left.totalBytes),
      right: fmtSizeHonest(right, right.totalBytes),
      diffNote: bothComplete
        ? `${right.totalBytes >= left.totalBytes ? "+" : "-"}${fmtGb(Math.abs(right.totalBytes - left.totalBytes))}`
        : isEn
          ? "withheld (partial)"
          : "부분 모델 포함 (차이 보류)",
    },
    {
      labelKo: "GPU 상주 핵심부 (비전문가·비메모리)",
      labelEn: "GPU Core Floor (Non-Expert / Non-MemTable)",
      left: fmtCoreHonest(left),
      right: fmtCoreHonest(right),
    },
    {
      labelKo: "라우팅 전문가 비중",
      labelEn: "Routed Experts Share",
      left: fmtRoleHonest(left, "routed_expert"),
      right: fmtRoleHonest(right, "routed_expert"),
    },
    {
      labelKo: "O(1) 메모리 테이블 (Engram/PLE)",
      labelEn: "O(1) Memory Table (Engram/PLE)",
      left: fmtRoleHonest(left, "memory_table"),
      right: fmtRoleHonest(right, "memory_table"),
    },
    {
      labelKo: "보조 모듈 (Vision/Audio/MTP)",
      labelEn: "Auxiliary Modules (Vision/Audio/MTP)",
      left: fmtAuxHonest(left),
      right: fmtAuxHonest(right),
    },
    {
      labelKo: "Hidden / Vocab / Tied Emb",
      labelEn: "Hidden / Vocab / Tied Emb",
      left: `${left.hiddenSize ?? "?"} / ${left.vocabSize ?? "?"} / ${left.tieWordEmbeddings === null ? "?" : left.tieWordEmbeddings ? (isEn ? "Tied" : "공유") : isEn ? "Separate" : "분리"}`,
      right: `${right.hiddenSize ?? "?"} / ${right.vocabSize ?? "?"} / ${right.tieWordEmbeddings === null ? "?" : right.tieWordEmbeddings ? (isEn ? "Tied" : "공유") : isEn ? "Separate" : "분리"}`,
    },
    {
      labelKo: "헤더 실측 범위 (정합성)",
      labelEn: "Header Coverage (Byte Balance)",
      left: fmtCoverage(left),
      right: fmtCoverage(right),
    },
  ];
}

//
// True Compact AI/Agent Exporters (Fixed!)
//

export function buildXrayAgentMarkdown(detail: XrayDetailV1, locale: Locale): string {
  const isEn = locale === "en";
  const tot = Math.max(1, detail.totalBytes);
  const schedule = compressLayerSchedule(detail);
  const roleRows = XRAY_ROLE_KEYS.filter((k) => getRoleBytes(detail.roleBytes, k) > 0)
    .map((k) => {
      const b = getRoleBytes(detail.roleBytes, k);
      return detail.isComplete ? `${k}:${fmtGb(b)}(${((b / tot) * 100).toFixed(0)}%)` : `${k}:${fmtGb(b)}`;
    })
    .join(" · ");

  const baseHeadDim = detail.configSummary.qkHeadDim ?? detail.configSummary.headDim;
  const headDimText = [
    baseHeadDim ?? "?",
    detail.configSummary.vHeadDim && detail.configSummary.vHeadDim !== baseHeadDim ? `v${detail.configSummary.vHeadDim}` : null,
    detail.configSummary.globalHeadDim && detail.configSummary.globalHeadDim !== baseHeadDim ? `g${detail.configSummary.globalHeadDim}` : null,
  ]
    .filter(Boolean)
    .join("/");

  const extraAttn = [
    detail.configSummary.hybridAttnSummary ? `hybrid=${detail.configSummary.hybridAttnSummary}` : null,
    detail.configSummary.indexerSummary
      ? `indexer=${detail.configSummary.indexerSummary}${detail.configSummary.indexerTypesByLayer && detail.configSummary.indexerTypesByLayer.length > 0 ? " (per-layer order in Full JSON)" : ""}`
      : null,
    detail.configSummary.compressRatiosSchedule
      ? `compress=${detail.configSummary.compressRatiosSchedule.length > 72 ? `${detail.configSummary.compressRatiosSchedule.slice(0, 69)}... (full order in JSON)` : detail.configSummary.compressRatiosSchedule}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const expertDesc = detail.isHelper
    ? "Helper/Drafter (non-standalone)"
    : detail.isMoe
      ? `${detail.numExperts ?? "?"}E / Top-${detail.numActiveExperts ?? "?"} / +${detail.numSharedExperts ?? 0}S · layout=\`${detail.expertLayout}\``
      : "Dense";

  const noFfn = computeNoFfnLayers(detail);
  const layersMdSpec = `${detail.denseLayers}D/${detail.moeLayers}M${noFfn > 0 ? `/${noFfn}NoFFN` : ""}/+${detail.mtpLayers}MTP`;

  const hasProp = detail.propagatedTensors > 0;
  const isRepComplete = detail.isComplete && (hasProp || detail.headerCoverage === "representative_shards");
  const rolesHeading = isEn
    ? hasProp
      ? detail.isComplete
        ? "Estimated Roles (incl. propagated)"
        : "Partial Estimated Roles (incl. propagated)"
      : isRepComplete
        ? "Estimated Roles (representative shards)"
        : detail.isComplete
          ? "Roles (all shards direct)"
          : "Known Roles (partial, direct headers only)"
    : hasProp
      ? detail.isComplete
        ? "역할별 추정(전파 포함)"
        : "측정·추정 역할별(부분·전파 포함)"
      : isRepComplete
        ? "역할별 추정(대표 샤드)"
        : detail.isComplete
          ? "역할별(전 샤드 실측)"
          : "측정된 역할별(부분 · 직접 헤더)";

  const lines = [
    `# ${detail.model} — Real-Weight X-Ray Spec${!detail.isComplete ? " (Partial)" : isRepComplete ? " (Representative-Shard Estimate)" : ""}`,
    `- Repo: \`${detail.repoId}\` @ \`${(detail.commitSha || "main").slice(0, 10)}\` · Upstream License: \`${detail.lic || "see repo"}\``,
    `- Integrity: \`${detail.headerCoverage}\` (${detail.probedShards}/${detail.totalShards} sh, direct=${detail.directTensors}, propagated=${detail.propagatedTensors}, unprobed=${detail.unprobedTensors}, complete=${detail.isComplete}, balance=${detail.byteBalancePct ?? "-"}%)`,
    `- Arch: \`${detail.architectures[0] || detail.modelType || "-"}\` · Role: ${detail.isHelper ? "helper/drafter" : "base"} · Layers: ${detail.numLayers} (${layersMdSpec}) · Mixers: ${detail.mixerKinds.join("+") || "-"}`,
    `- Experts: ${expertDesc} · Prec: \`${detail.quantProfile.primary}\` [${detail.quantProfile.dtypes.join(",")}]`,
    `- Dims: H=${detail.hiddenSize ?? "?"}, V=${detail.vocabSize ?? "?"}, Q/KV=${detail.configSummary.numAttnHeads ?? "?"}/${detail.configSummary.numKvHeads ?? "?"}, headDim=${headDimText}, tie=${detail.tieWordEmbeddings ?? "?"}${extraAttn ? ` · ${extraAttn}` : ""}`,
    `- Schedule: ${schedule.slice(0, 8).join(" | ")}${schedule.length > 8 ? ` (+${schedule.length - 8} runs)` : ""}`,
    `- ${rolesHeading} (${fmtGb(detail.totalBytes)}, ${fmtParams(detail.totalParamsExtracted)}): ${roleRows}`,
    `- LoRA Linear: attn=${JSON.stringify(detail.loraTargets.attn)} · mlp=${JSON.stringify(detail.loraTargets.mlp)}`,
    `- Full JSON: ${getPublicSiteBaseUrl()}data/xray/${detail.slug}.json (Site metadata: MITNC-1.0)`,
  ];
  return lines.join("\n");
}

/** True compact JSON (<= 2.5 KB, capped layerSchedule preview; links full detail JSON!). */
export function buildXrayCompactJson(detail: XrayDetailV1): string {
  const fullSchedule = compressLayerSchedule(detail);
  const compact = {
    model: detail.model,
    slug: detail.slug,
    repoId: detail.repoId,
    commitSha: detail.commitSha ? detail.commitSha.slice(0, 12) : null,
    upstreamLicense: detail.lic,
    metadataLicense: "MITNC-1.0",
    headerCoverage: detail.headerCoverage,
    isHelper: detail.isHelper,
    isComplete: detail.isComplete,
    unprobedTensors: detail.unprobedTensors,
    unprobedByRole: detail.unprobedByRole,
    byteBalancePct: detail.byteBalancePct,
    layers: {
      total: detail.numLayers,
      dense: detail.denseLayers,
      moe: detail.moeLayers,
      noFfn: computeNoFfnLayers(detail),
      mtp: detail.mtpLayers,
    },
    experts: detail.isMoe
      ? {
          total: detail.numExperts,
          active: detail.numActiveExperts,
          shared: detail.numSharedExperts,
          routerSlots: detail.routerSlots,
          layout: detail.expertLayout,
        }
      : null,
    mixers: detail.mixerKinds,
    quant: {
      primary: detail.quantProfile.primary,
      method: detail.quantProfile.method,
      dtypes: detail.quantProfile.dtypes,
    },
    totalBytes: detail.totalBytes,
    scaleBytes: detail.scaleBytes,
    totalParamsExtracted: detail.totalParamsExtracted,
    roleBytes: Object.fromEntries(Object.entries(detail.roleBytes).filter(([, v]) => v > 0)),
    layerSchedulePreview: fullSchedule.slice(0, 8),
    layerScheduleOmittedRuns: Math.max(0, fullSchedule.length - 8),
    layerPrefix: detail.layerPrefix,
    loraTargets: detail.loraTargets,
    fullDetailUrl: `${getPublicSiteBaseUrl()}data/xray/${detail.slug}.json`,
  };
  return JSON.stringify(compact, null, 2);
}

//
// Hash Router & 3-Way Cross-Links (Safe decodeURIComponent + Atlas ?slug=)
//

export type XrayTab = "inspect" | "compare" | "directory";

export interface XrayRouteState {
  tab: XrayTab;
  slug?: string;
  layerIdx?: number;
  compareLeft?: string;
  compareRight?: string;
  invalidHash?: boolean;
}

function safeDecode(seg: string): string | null {
  try {
    return decodeURIComponent(seg);
  } catch {
    return null;
  }
}

export function parseXrayHash(rawHash: string): XrayRouteState {
  const clean = (rawHash || "").replace(/^#\/?/, "").trim();
  if (!clean) return { tab: "inspect" };
  const rawParts = clean.split("/");
  const parts: string[] = [];
  for (const p of rawParts) {
    const dec = safeDecode(p);
    if (dec === null) return { tab: "inspect", invalidHash: true };
    parts.push(dec);
  }
  if (parts[0] === "directory" || parts[0] === "all") {
    return { tab: "directory" };
  }
  if (parts[0] === "compare") {
    if (parts.length === 1 || (parts.length === 2 && parts[1] === "")) {
      // Fresh default compare entry (#/compare or #/compare/)
      return { tab: "compare" };
    }
    // Explicit pair or one-sided compare state (#/compare/A/B, #/compare/A/, #/compare//B, #/compare//)
    return { tab: "compare", compareLeft: parts[1] ?? "", compareRight: parts[2] ?? "" };
  }
  if (parts[0] === "model" && parts[1]) {
    const lidx = parts[2] === "layer" && parts[3] !== undefined && /^\d+$/.test(parts[3]) ? Number(parts[3]) : undefined;
    return { tab: "inspect", slug: parts[1], layerIdx: lidx };
  }
  return { tab: "inspect", slug: parts[0] || undefined };
}

export function buildXrayHash(route: XrayRouteState): string {
  if (route.tab === "directory") return "#/directory";
  if (route.tab === "compare") {
    if (route.compareLeft !== undefined || route.compareRight !== undefined) {
      return `#/compare/${encodeURIComponent(route.compareLeft || "")}/${encodeURIComponent(route.compareRight || "")}`;
    }
    return "#/compare";
  }
  if (route.slug) {
    if (route.layerIdx !== undefined && route.layerIdx >= 0) {
      return `#/model/${encodeURIComponent(route.slug)}/layer/${route.layerIdx}`;
    }
    return `#/model/${encodeURIComponent(route.slug)}`;
  }
  return "#/";
}

export interface ResolvedCompareSelection {
  left: XrayIndexModel | null;
  right: XrayIndexModel | null;
  missingSlugs: string[];
  hasValidPair: boolean;
  isFreshDefault: boolean;
}

/** Distinguish fresh default compare (#/compare) from explicit missing/one-sided recovery states! */
export function resolveCompareSelection(
  models: XrayIndexModel[],
  route: Pick<XrayRouteState, "compareLeft" | "compareRight">,
  defaultLeftSlug: string,
  defaultRightSlug: string,
): ResolvedCompareSelection {
  const okModels = models.filter((m) => m.status === "ok");
  const isFreshDefault = route.compareLeft === undefined && route.compareRight === undefined;
  if (isFreshDefault) {
    const left = okModels.find((m) => m.slug === defaultLeftSlug) || okModels[0] || null;
    const right =
      okModels.find((m) => m.slug === defaultRightSlug && m.slug !== left?.slug) ||
      okModels.find((m) => m.slug !== left?.slug) ||
      left;
    return {
      left,
      right,
      missingSlugs: [],
      hasValidPair: Boolean(left && right),
      isFreshDefault: true,
    };
  }
  const reqL = route.compareLeft || "";
  const reqR = route.compareRight || "";
  const left = reqL ? okModels.find((m) => m.slug === reqL) || null : null;
  const right = reqR ? okModels.find((m) => m.slug === reqR) || null : null;
  const missingSlugs: string[] = [];
  if (reqL && !left) missingSlugs.push(reqL);
  if (reqR && !right) missingSlugs.push(reqR);
  return {
    left,
    right,
    missingSlugs,
    hasValidPair: Boolean(left && right && missingSlugs.length === 0),
    isFreshDefault: false,
  };
}

import { getAtlasBasePath, getPublicSiteBaseUrl, getXrayBasePath } from "./navLinks";

export function buildXraySubpageUrl(baseUrl: string, route: XrayRouteState, locale?: Locale): string {
  const qs = locale ? `?lang=${locale}` : "";
  return `${getXrayBasePath(baseUrl)}${qs}${buildXrayHash(route)}`;
}

export function buildMainArkUrlFromXray(baseUrl: string, hash: string, locale?: Locale): string {
  const b = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const qs = locale ? `?lang=${locale}` : "";
  return `${b}${qs}${hash}`;
}

export function buildAtlasUrlFromXray(
  baseUrl: string,
  familyId: string | null | undefined,
  locale?: Locale,
  modelSlug?: string,
): string {
  const qs = locale ? `?lang=${locale}` : "";
  const slugSuffix = modelSlug ? `?slug=${encodeURIComponent(modelSlug)}` : "";
  const hash = familyId ? `#/arch/${encodeURIComponent(familyId)}${slugSuffix}` : "#/arch";
  return `${getAtlasBasePath(baseUrl)}${qs}${hash}`;
}

// Re-export helper for tests
export { templateToExactRegex };
