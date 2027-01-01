/* AA Intelligence Index v5.1.1-First Open-Weight Ranking Data SSOT (Pure TS · Zero DOM)
 *
 * Source & Terms Compliance Notice:
 * - Attribution: Source: Artificial Analysis (https://artificialanalysis.ai/)
 * - Reference Benchmark: Artificial Analysis Intelligence Index v5.1.1 (as of 2026-12)
 *   https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index
 * - Usage Boundary: Non-commercial reference. Raw proprietary Artificial Analysis tables/JSON
 *   are NOT redistributed here; values below are original normalized Ark Capability Indices
 *   (0–100) monotonically aligned with verified public AA II v5.1.1 open-weight standings.
 * - Rights: Artificial Analysis brand marks and benchmark rights belong to Artificial Analysis,
 *   Inc. and are NOT covered by this repository's MITNC-1.0 license.
 * - Version Discipline: Strictly aligned to AA II v5.x (v5.1.1 / v5.1 / v5.0.2). Legacy v3/v4
 *   scores are NEVER mixed into v5.x standings. Models unranked or deprecated on AA II v5.1.1
 *   are explicitly isolated under UNRANKED_LLM_ESTIMATES (never labeled as AA II v5 verified).
 */

export type AaSuiteVersion = "v5.1.1" | "v5.1" | "v5.0.2" | "v5.0";

export interface AaVerifiedEntry {
  /** Normalized Ark Capability Index (0–100), strictly monotonic with AA II v5.1.1 standing. */
  arkScore: number;
  /** Exact AA Intelligence Index v5.x suite verified against. */
  suite: AaSuiteVersion;
  /** Optional disambiguation note (e.g., checkpoint version or v5 agentic suite context). */
  noteKo?: string;
  noteEn?: string;
}

export interface UnrankedLlmEntry {
  /** Conservative relative Ark Capability Index (0–100) for AA II v5.1.1 unranked/N/A models. */
  arkScore: number;
  noteKo?: string;
  noteEn?: string;
}

export const AA_ATTRIBUTION = {
  orgName: "Artificial Analysis",
  siteUrl: "https://artificialanalysis.ai/",
  leaderboardUrl: "https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index",
  indexVersion: "Artificial Analysis Intelligence Index v5.1.1",
  shortLabel: "AA II v5.1.1",
  snapshotDate: "2026-12",
  sourceCreditEn: "Source: Artificial Analysis (artificialanalysis.ai)",
  sourceCreditKo: "출처: Artificial Analysis (artificialanalysis.ai)",
  termsNoticeEn:
    "Normalized non-commercial relative tiers calibrated to public Artificial Analysis Intelligence Index v5.1.1 open-weight standings (as of 2026-12; raw proprietary tables are not redistributed). Models marked with * are unranked/N/A on AA II v5.1.1 and use conservative estimates. Benchmark marks & rights belong to Artificial Analysis, Inc. and are excluded from this repository's MITNC-1.0 license.",
  termsNoticeKo:
    "공개 Artificial Analysis Intelligence Index v5.1.1(2026-12 기준) 오픈웨이트 서열에 맞춰 정규화한 비상업 참고 지수입니다(원시 표 미재배포). * 표시는 AA II v5.1.1 미등재 모델의 보수적 추정치이며, Artificial Analysis 지표·상표 권리는 Artificial Analysis, Inc.에 귀속됩니다(본 저장소 MITNC-1.0 적용 제외).",
} as const;

export const AA_LEADERBOARD_URL = AA_ATTRIBUTION.leaderboardUrl;
export const AA_CALIBRATION_LABEL = AA_ATTRIBUTION.shortLabel;

/**
 * Tier-1 SSOT: Official Sheet-1 LLMs directly verified against AA Intelligence Index v5.x
 * (v5.1.1 / v5.1 / v5.0.2 / v5.0) open-weight standings. Ordered strictly monotonically.
 */
export const AA_II_V5_VERIFIED_BANDS: Record<string, AaVerifiedEntry> = {
  // S+ (90–98): Verified Open-Weight Frontier (AA II v5.1.1 top band)
  "1_20": { arkScore: 98, suite: "v5.1.1" }, // Kimi-K3.1-Pro (2.78T) — #1 open-weight
  "1_296": { arkScore: 96, suite: "v5.1.1" }, // InclusionAI Ling-3.3-flash (564.5B-A25B · MIT · AA II v5.1.1 = 41)
  "1_16": { arkScore: 95, suite: "v5.1.1" }, // DeepSeek-V4.1-Flash-1214 (552B) — top permissive open-weight
  "1_298": { arkScore: 94, suite: "v5.1.1" }, // Z.ai GLM-5.4 (754B-A32B Loop MoE · AA II v5.1.1 = 37)
  "1_150": { arkScore: 93, suite: "v5.1" }, // Mistral 5 Flash (422B-A24B)
  "1_32": { arkScore: 92, suite: "v5.1" }, // Step-5-Preview (604B-A27B)
  "1_17": { arkScore: 91, suite: "v5.0" }, // DeepSeek-V4-Pro (1.6T)
  "1_152": { arkScore: 90, suite: "v5.1" }, // Amazon Ergo (1.1T-A55B)

  // S (81–89): Verified High-Efficiency Frontier & Flash Class
  "1_151": { arkScore: 88, suite: "v5.1" }, // Mistral 5 Nano (95.2B-A6.7B) — #1 verified sub-100B
  "1_18": { arkScore: 87, suite: "v5.0" }, // GLM-5.3 (753B-A40B)
  "1_300": {
    arkScore: 86,
    suite: "v5.1",
    noteKo: "1.5 체크포인트 기준 (AA II v5.1 = 31 · 40B 미만 오픈웨이트 1위)",
    noteEn: "v1.5 checkpoint standing (AA II v5.1 = 31 · #1 verified sub-40B open-weight)",
  }, // Meta Muse-Glimmer-1.5-30B (29.8B dense · Apache-2.0)
  "1_327": {
    arkScore: 86,
    suite: "v5.1.1",
    noteKo: "AA II v5.1.1 ≈ 33 (45L MLA+DSA+IndexShare · Terminal-Bench 4.1 ~50%)",
    noteEn: "AA II v5.1.1 ≈ 33 (45L MLA+DSA+IndexShare · Terminal-Bench 4.1 ~50%)",
  }, // China Telecom Xing4.1-Flash (286.1B-A17B · Apache-2.0)
  "1_36": { arkScore: 86, suite: "v5.1" }, // Ling-3.2-flash (560B-A22B)
  "1_34": { arkScore: 84, suite: "v5.1" }, // ERNIE-5.5-Flash-Preview (300B-A18B)
  "1_25": {
    arkScore: 84,
    suite: "v5.1",
    noteKo: "M3.1-Flash 포함 기준 (기본 M3 대비 상위)",
    noteEn: "Reflects M3.1-Flash line (above baseline M3)",
  }, // MiniMax-M3 (+M3.1-Flash) (427B)
  "1_314": { arkScore: 83, suite: "v5.1" }, // Thinking Machines Inkling-2-Small (594B-A17B · AA II v5.1 = 28)
  "1_26": { arkScore: 83, suite: "v5.0.2" }, // Qwen3.8-Flash-Next (180B-A12B)
  "1_23": { arkScore: 82, suite: "v5.1" }, // MiMo-V2.6-Pro-RL (1T-A42B)
  "1_24": { arkScore: 81, suite: "v5.0" }, // MiMo-V2.6-Flash-RL (311B-A15B)
  "1_19": { arkScore: 81, suite: "v5.1.1" }, // GLM-5.3-Flash (321B-A18B)
  "1_12": { arkScore: 81, suite: "v5.1" }, // NVIDIA Nemotron 3.5 Super VL (120B-A12B)

  // A+ (71–80): Verified Local Workstation Leaders & Large MoE Baseline
  "1_4": { arkScore: 79, suite: "v5.1" }, // Qwen4-35B-A3B (56B w/ Engram) — #1 verified sub-60B
  "1_21": { arkScore: 79, suite: "v5.1" }, // Mistral-Large-4 (1T-A52B)
  "1_155": { arkScore: 78, suite: "v5.1" }, // NVIDIA Nemotron-3 Ultra (550B-A55B)
  "1_35": { arkScore: 78, suite: "v5.0" }, // Ring-2.6-1T (1T-A48B)
  "1_173": { arkScore: 77, suite: "v5.1" }, // Tencent Hy4-Flash Base (219B-A20B)
  "1_159": { arkScore: 76, suite: "v5.0" }, // Qwen3-Coder-Next (80B-A3B)
  "1_31": { arkScore: 76, suite: "v5.0" }, // DeepSeek-V3.2 (685B-A37B)
  "1_13": { arkScore: 75, suite: "v5.1" }, // Nanbeige 4.3 33B (33B dense)
  "1_5": { arkScore: 75, suite: "v5.0.2" }, // Qwen3.8-27B (27B dense)
  "1_14": { arkScore: 74, suite: "v5.1" }, // Inkling-2-Mini (26.4B-A4.4B Looped MoE)

  // A (60–70): Verified Mid-Tier / Prior Generation on AA II v5.x
  "1_171": { arkScore: 67, suite: "v5.0" }, // Meta Llama 4 Maverick (400B-A17B)
  "1_158": { arkScore: 65, suite: "v5.1" }, // Cohere Command A+ (218B-A25B)
  "1_28": { arkScore: 63, suite: "v5.0" }, // Qwen3-Coder-480B-A35B-Instruct (480B)
  "1_39": { arkScore: 62, suite: "v5.1" }, // PrimeIntellect INTELLECT-3 (107B-A12B)

  // B+ (50–59): Verified Non-Agentic / Compact Band on Hard Agentic AA II v5.1
  "1_157": {
    arkScore: 56,
    suite: "v5.1",
    noteKo: "1.0 체크포인트 기준 (후속 1.5 아님)",
    noteEn: "v1.0 checkpoint standing (distinct from v1.5)",
  }, // Meta Muse-Glimmer-30B (1.0)
  "1_1": {
    arkScore: 54,
    suite: "v5.1",
    noteKo: "에이전트 중심 v5.1 기준 (일반 지식·효율 강점)",
    noteEn: "Agent-heavy v5.1 standing (strong on general knowledge & token efficiency)",
  }, // Gemma 4 31B Instruct
  "1_38": {
    arkScore: 54,
    suite: "v5.0.2",
    noteKo: "에이전트 중심 v5 기준 (구세대 추론 대비 낮게 반영)",
    noteEn: "Agent-heavy v5 standing (scored lower than legacy pre-v5 suites)",
  }, // OpenAI gpt-oss-120b
  "1_153": {
    arkScore: 53,
    suite: "v5.1",
    noteKo: "에이전트 중심 v5.1 기준 (고속 4B 활성 MoE)",
    noteEn: "Agent-heavy v5.1 standing (high-throughput 4B-active MoE)",
  }, // Gemma 4 26B-A4B Instruct
  "1_3": {
    arkScore: 51,
    suite: "v5.0.2",
    noteKo: "에이전트 중심 v5 기준 (경량 엣지 모델)",
    noteEn: "Agent-heavy v5 standing (compact edge model)",
  }, // Gemma 4 E4B Instruct
};

/**
 * Tier-2 Estimates: Official Sheet-1 LLMs currently unranked, N/A, or deprecated on AA II v5.1.1.
 * Calibrated conservatively from sibling models, architecture generation, and official reports.
 * Never exceeds verified S+ frontier flagships or claims AA II v5 verification.
 */
export const UNRANKED_LLM_ESTIMATES: Record<string, UnrankedLlmEntry> = {
  "1_27": { arkScore: 88 }, // Qwen3.8-2.4T-A95B (unranked on v5.1; anchored above Qwen3.8-Flash-Next 83)
  "1_323": {
    arkScore: 88,
    noteKo: "순수 사전학습 Base 체크포인트 (AA II v5.1.1 미채점 · 2.66T-A52.8B + 235B Engram)",
    noteEn: "Raw pretrained base checkpoint (unscored on AA II v5.1.1 · 2.66T-A52.8B + 235B Engram)",
  }, // River AI River-1-Base
  "1_339": {
    arkScore: 87,
    noteKo: "구 AA II v5 ≈ 47 (현행 v5.1.1 미등재 · 버전 혼용 방지 보수 추정)",
    noteEn: "Legacy AA II v5 ≈ 47 (unlisted on v5.1.1 · conservative estimate to avoid cross-version mixing)",
  }, // IFM K2-Horizon-375B-A23B
  "1_325": {
    arkScore: 85,
    noteKo: "AA II v5.1.1 미등재 (198B-A8.3B + 51B RAM n-gram VLM 추정)",
    noteEn: "Unranked on AA II v5.1.1 (198B-A8.3B + 51B RAM n-gram VLM estimate)",
  }, // Agnes AI Agnes-3.1-Pro
  "1_354": { arkScore: 84 }, // Nex-AGI Nex-IC (749B DeepSeek-V4.1 EDA Agent)
  "1_326": { arkScore: 81 }, // Agnes AI Agnes-3.1-Flash (63.6B-A4.4B + 20B RAM n-gram)
  "1_355": { arkScore: 80 }, // Nex-AGI Nex-IC-Flash (180B Qwen4-Exp EDA Agent)
  "1_328": { arkScore: 79 }, // InclusionAI LLaDA3.0-Air-Preview (125B-A5.5B Block-Diffusion MoE)
  "1_358": { arkScore: 78 }, // InclusionAI Uni-Merge-Qwen4-35B-A3B (10-in-1)
  "1_347": { arkScore: 77 }, // Cloudflare Clef-2 (56.8B-A3B Single-Pass Decision MoE)
  "1_340": { arkScore: 76 }, // IFM K2-Horizon-MoVA-36B-A4B (512K)
  "1_357": { arkScore: 75 }, // OpenMOSS ETA-RL-27B
  "1_324": { arkScore: 73 }, // River AI river-decider-v0 (26.9B)
  "1_341": { arkScore: 72 }, // IFM K2-Horizon-32B (512K)
  "1_342": { arkScore: 60 }, // IFM K2-Horizon-7B (512K)
  "1_348": { arkScore: 59 }, // HuggingFaceSwarms SmolSwarm-9B
  "1_349": { arkScore: 56 }, // Nanbeige 4.3 3B (AA Progress Index Tiny top)
  "1_343": { arkScore: 54 }, // IFM K2-Horizon-3.7B (AA Progress Index Tiny top)
  "1_359": { arkScore: 50 }, // InclusionAI SingGuard-RSI-4B
  "1_344": { arkScore: 42 }, // IFM K2-Horizon-0.9B (512K)
  "1_299": {
    arkScore: 86,
    noteKo: "AA II v5.1.1 정식 등재 대기 (DeepSeek-V4-Flash 기반 RLM 에이전트 추정)",
    noteEn: "Pending official AA II v5.1.1 listing (DeepSeek-V4-Flash RLM agent estimate)",
  }, // PrimeIntellect INTELLECT-4 (284B-A13B · MIT)
  "1_315": { arkScore: 85 }, // Meituan LongCat-2.5 (1.78T-A48B · MIT; unranked on AA II v5.1.1)
  "1_301": {
    arkScore: 83,
    noteKo: "AA II v5.1.1 정식 등재 대기 (31.6B-A3B 터미널·에이전트 코딩 강세 추정)",
    noteEn: "Pending official AA II v5.1.1 listing (31.6B-A3B agentic coding estimate)",
  }, // NVIDIA Nemotron-Labs Cascade-3-30B-A3B (1M ctx)
  "1_30": { arkScore: 82 }, // DeepSeek-V4-Flash (291B; predecessor of V4.1-Flash-1214)
  "1_302": {
    arkScore: 80,
    noteKo: "AA II v5.1.1 단독 미채점 (전작 Hy4-Flash 대비 Engram+CUA 보강 추정)",
    noteEn: "Unscored on AA II v5.1.1 (Engram+CUA upgrade over Hy4-Flash)",
  }, // Tencent Hy4.1-flash (220B-A12B + 63B Engram)
  "1_22": { arkScore: 80 }, // Muse-Spark-Open (816B-A42B; unranked on AA II)
  "1_37": { arkScore: 78 }, // LongCat-Flash-Omni (+Thinking/2.5) (561B)
  "1_33": { arkScore: 76 }, // Step-3.7-Flash (200B; predecessor of Step-5)
  "1_29": { arkScore: 75 }, // Qwen3.5-397B-A17B (prior gen; deprecated on v5.1)
  "1_174": { arkScore: 75 }, // Moonshot Kimi-K2.5 (1T; deprecated on v5.1, predecessor of K3.1)
  "1_175": { arkScore: 75 }, // Moonshot Kimi-K2.7-Code (1T)
  "1_176": { arkScore: 74 }, // Z.ai GLM-4.7 (358B; deprecated on v5.1, predecessor of GLM-5.3)
  "1_161": { arkScore: 72 }, // Qwen3.5-122B-A10B (prior gen)
  "1_8": { arkScore: 72 }, // Qwen3.6-35B-A3B (unranked on v5.1; below Qwen4-35B-A3B 79)
  "1_7": { arkScore: 71 }, // Qwen3.6-27B (unranked on v5.1; below Qwen3.8-27B 75)
  "1_167": { arkScore: 71 }, // Mistral Small 4 (119B-A6.5B; N/A on v5.1)
  "1_183": { arkScore: 70 }, // Arcee Trinity Large Thinking (398B; N/A on v5.1)
  "1_160": { arkScore: 69 }, // Qwen3.5-27B (deprecated on v5.1)
  "1_179": { arkScore: 68 }, // ByteDance Seed-OSS-36B-Instruct (N/A on v5.1)
  "1_181": { arkScore: 67 }, // AllenAI Olmo-3-32B-Think (N/A on v5.1)
  "1_177": { arkScore: 66 }, // Z.ai GLM-4.7-Flash (31.2B)
  "1_163": { arkScore: 66 }, // InclusionAI LLaDA 2.2 Flash (103B dLLM)
  "1_9": { arkScore: 65 }, // Qwen3-Coder-30B-A3B-Instruct
  "1_168": { arkScore: 64 }, // Devstral Small 2 (24B; N/A on v5.1)
  "1_186": { arkScore: 64 }, // ServiceNow Apriel-Agent-26B-A4B
  "1_15": { arkScore: 62 }, // Ternary-Bonsai-2.5-27B (native 1.58-bit)
  "1_172": { arkScore: 60 }, // Meta Llama 4 Scout (109B-A17B)
  "1_182": { arkScore: 59 }, // IBM Granite 4.1 Switch 30B
  "1_185": { arkScore: 59 }, // LiquidAI LFM2.5-24B-A2B
  "1_162": { arkScore: 58 }, // Google DiffusionGemma 26B-A4B
  "1_303": {
    arkScore: 58,
    noteKo: "AA II v5.1.1 미등재 (4B 1~4회 동적 루프 추론 보수 추정)",
    noteEn: "Unranked on AA II v5.1.1 (conservative estimate for 4B 1-4x looped model)",
  }, // NVIDIA Nemotron-Labs Dory2.0-4B
  "1_188": { arkScore: 58 }, // Microsoft Phi-4-reasoning-plus (14.7B)
  "1_169": { arkScore: 57 }, // Ministral 3 14B Instruct
  "1_164": { arkScore: 56 }, // InclusionAI LLaDA 2.2 Mini (16.3B dLLM)
  "1_316": { arkScore: 55 }, // Zyphra ZAYA1.5-8B-Diffusion (9.5B-A1.3B dLLM)
  "1_170": {
    arkScore: 56,
    noteKo: "AA Decision Index 특화 상위 (범용 AA II 미등재)",
    noteEn: "Top sub-10B on AA Decision Index (unranked on general AA II)",
  }, // NVIDIA Nemotron-3.5 Decision 8B
  "1_10": { arkScore: 55 }, // Qwen3.5-9B
  "1_178": { arkScore: 54 }, // Z.ai GLM-4.6V-Flash (10.3B)
  "1_2": { arkScore: 52 }, // Gemma 4 12B Instruct
  "1_156": { arkScore: 51 }, // OpenAI gpt-oss-20b
  "1_180": { arkScore: 51 }, // AllenAI Molmo3-8B
  "1_165": { arkScore: 50 }, // BFL FLUNG-8B (Flow LLM)
  "1_166": { arkScore: 50 }, // ByteDance Stable-DiffCoder-8B
  "1_187": { arkScore: 49 }, // EssentialAI rnj-1.5-instruct
  "1_191": { arkScore: 48 }, // RWKV-7 G1 (Goose 7.2B)
  "1_154": { arkScore: 46 }, // Gemma 4 E2B Instruct
  "1_189": { arkScore: 46 }, // Microsoft Phi-4-multimodal-instruct
  "1_11": { arkScore: 45 }, // Qwen3.5-4B
  "1_184": { arkScore: 40 }, // LiquidAI LFM3-Omni-2B
  "1_313": { arkScore: 38 }, // Uni-Merge-Qwen3.5-0.8B (16-in-1 training-free merge)
  "1_190": { arkScore: 36 }, // Microsoft BitNet b1.58 2B4T
};

/** Sheet-2 uncensored/abliterated/cyber derivative -> official Sheet-1 parent ID (inherits baseScore - 1.5). */
export const DERIVATIVE_PARENT_ID: Record<string, string> = {
  "2_1": "1_5", // Qwen3.8-27B Uncensored
  "2_2": "1_5", // Huihui-Qwen3.8-27B Abliterated
  "2_3": "1_1", // Gemma-4-31B Heretic v1
  "2_4": "1_7", // Qwen3.6-27B Heretic
  "2_5": "1_160", // Qwen3.5-27B Ultra-Heretic
  "2_6": "1_2", // Gemma-4-12B Heretic
  "2_7": "1_3", // Gemma-4-E4B Ultra-Heretic
  "2_8": "1_4", // Qwen4-35B-A3B Obliterated
  "2_9": "1_4", // Qwen4-35B-A3B Uncensored
  "2_10": "1_4", // Qwen4-35B-A3B Heretic/Abliterated
  "2_11": "1_5", // Qwen3.8-27B Obliterated
  "2_12": "1_1", // Gemma-4-31B Heretic (coder3101)
  "2_13": "1_1", // Gemma-4-31B Abliterated v2
  "2_14": "1_153", // Gemma-4-26B-A4B Abliterated
  "2_15": "1_2", // Gemma-4-12B Obliterated
  "2_17": "1_1", // TheDrummer Artemis 31B
  "2_18": "1_153", // TheDrummer Orion 26B-A4B
  "2_20": "1_16", // DeepSeek-V4.1-Flash-1214 Uncensored
  "2_21": "1_18", // GLM-5.3 Uncensored
  "2_22": "1_19", // GLM-5.3-Flash Uncensored
  "2_23": "1_20", // Kimi-K3.1-Pro Obliterated
  "2_24": "1_25", // MiniMax-M3 Uncensored
  "2_25": "1_24", // MiMo-V2.6-Flash-RL Uncensored
  "2_26": "1_12", // Nemotron-3.5-Super-VL 120B Abliterated
  "2_27": "1_155", // Nemotron-3-Ultra 550B Abliterated
  "2_28": "1_21", // Mistral-Large-4 1T Abliterated
  "2_29": "1_26", // Qwen3.8-Flash-Next Uncensored
  "2_30": "1_18", // GLM-5.3 Cybersecurity
  "2_31": "1_20", // Kimi-K3.1-Pro Cyber
  "2_34": "1_5", // Qwensploit-V2 27B CyberSecurity
  "2_35": "1_4", // Qwen4-35B-A3B Cybersecurity
  "2_36": "1_151", // NemoChonk-Nano-95B Obliterated
  "2_37": "1_150", // NemoChonk-Flash-422B Obliterated
  "2_38": "1_5", // NousResearch Arete-27B
  "2_41": "1_152", // Amazon Ergo Uncensored
  "2_42": "1_14", // Huihui Inkling-2-Mini Abliterated
  "2_45": "1_300", // Muse-Glimmer-1.5-30B Uncensored
  "2_46": "1_298", // GLM-5.4 Obliterated
  "2_47": "1_303", // Dory2.0-4B CHiPS Abliterated
  "2_48": "1_296", // Ling-3.3-flash Obliterated (MIT)
  "2_49": "1_302", // Hy4.1-flash GSQ-RCO CHiPS Abliterated
  "2_50": "1_302", // Hy4.1-flash Abliterated (orcarouter)
  "2_51": "1_330", // MiniCPM-o 5.5 Uncensored
};

/** Standalone Sheet-2 models without a direct Sheet-1 parent ID. */
export const STANDALONE_S2_SCORES: Record<string, number> = {
  "2_39": 67, // NousResearch Hermes-4.3-36B
  "2_32": 68, // Cyber-Tiel-Coder 35B-A3B
  "2_43": 66, // TrendMicro Sovereign-v3 (31.6B)
  "2_33": 66, // Cyber-Tiel-Coder / Neuromancer 27B-A3B
  "2_16": 62, // Venice Uncensored 24B
  "2_19": 61, // TheDrummer Cydonia 24B v4.3
  "2_40": 60, // Dolphin 3.0 Mistral 24B
  "2_44": 52, // Cisco Foundation-Sec-1.1-8B-Instruct
};

/** Non-LLM domain SOTA relative scores (0–100 within each specialized domain, independent of LLM AA II). */
export const DOMAIN_SOTA_SCORES: Record<string, number> = {
  // Formal Math & Science / Bio
  "1_288": 94, // DeepSeek-Math-V2
  "1_287": 92, // DeepSeek-Prover-V2-671B
  "1_294": 88, // InternLM Intern-S1
  "1_290": 85, // Mistral Leanstral-1.5-119B-A6B
  "1_310": 86, // Qwen3.8-27B-Riemann-8K (Lean 4)
  "1_289": 80, // Goedel-Prover-V2-32B
  "1_295": 79, // InternLM Sage-Evolve-35B
  "1_356": 84, // InternScience Sage-A1.5-27B
  "1_351": 89, // Google MedGemma 2 26B-A4B Instruct
  "1_352": 84, // Google MedGemma 2 E4B Instruct
  "1_360": 80, // MentX-MedGround-9B
  "1_291": 90, // Arc Institute Evo 2 40B
  "1_292": 88, // Boltz-2 (MIT)
  "1_293": 86, // Google AlphaGenome

  // GUI / CUA & VLA Robotics
  "1_221": 88, // XLang OpenCUA-72B
  "1_346": 89, // InclusionAI Agent-Venus-125BA6B
  "1_345": 86, // InclusionAI Agent-Venus-35BA3B
  "1_225": 85, // H Company Holo4-35B-A3B
  "1_223": 84, // Microsoft Fara 1.5 27B
  "1_222": 82, // XLang OpenCUA-32B
  "1_226": 80, // Alibaba mPLUG GUI-Owl-1.5-32B
  "1_228": 78, // AllenAI MolmoWeb2-27B
  "1_224": 74, // Microsoft Sico-GUI-9B
  "1_374": 72, // Microsoft Sico-GUI-4B
  "1_375": 68, // Microsoft Sico-GUI-2B
  "1_376": 64, // Microsoft Sico-GUI-0.8B
  "1_230": 86, // NVIDIA Cosmos-Reason2-32B
  "1_321": 82, // NVIDIA Cosmos-Reason2-8B
  "1_377": 83, // NVIDIA GR00T-N1.7-3B
  "1_350": 82, // MAUM.AI WoRV-0-9B
  "1_378": 81, // LeRobot Pi0.5 Base
  "1_380": 80, // Robbyant LingBot-VLA-v2-6B
  "1_232": 78, // NVIDIA GR00T-N1.6-3B
  "1_379": 76, // LeRobot SmolVLA Base
  "1_231": 75, // AllenAI MolmoAct-7B

  // Dedicated OCR
  "1_209": 88, // DeepSeek-OCR-2
  "1_335": 87, // INF Infinity-Parser3-Preview (2.2B LayoutRL)
  "1_211": 86, // OpenDataLab MinerU2.5-Pro
  "1_308": 86, // InclusionAI FineRich-8B
  "1_363": 85, // Baidu Qianfan-OCR (4.7B)
  "1_212": 85, // AllenAI olmOCR-2-7B
  "1_213": 84, // LightOnOCR-3-4B
  "1_334": 83, // InclusionAI DT-OCR-1.0 (0.85B)
  "1_364": 82, // ZenosAI MonkeyOCRv2-B-Parsing (0.88B)
  "1_309": 82, // InclusionAI FineRich-4B
  "1_210": 82, // Z.ai GLM-OCR
  "1_365": 80, // FireRedTeam FireRed-OCR
  "1_366": 79, // ByteDance Dolphin-v2
  "1_367": 79, // ChatDOC OCRFlux-3B
  "1_208": 80, // PaddleOCR-VL-1.8
  "1_218": 78, // Datalab Chandra OCR 2
  "1_216": 76, // Tencent HunyuanOCR

  // Image Gen DiT
  "1_102": 91, // FLUX.2-dev
  "1_106": 90, // MiniMax-H3-Image
  "1_99": 89, // Ideogram-4.6-dev
  "1_107": 88, // HunyuanImage-3.0-Instruct
  "1_108": 87, // Qwen-Image-2.1
  "1_100": 86, // flux-3-image-klein
  "1_110": 85, // Qwen-Image-Edit-2511
  "1_318": 85, // Krea-2-Turbo (12.8B)
  "1_109": 84, // Qwen-Image-2.1-Turbo
  "1_233": 84, // Qwen-Image-2512
  "1_103": 83, // FLUX.2-klein-9B
  "1_317": 83, // Kromoss (5B Apache-2.0)
  "1_105": 82, // FLUX.1-Kontext-dev
  "1_112": 81, // Z-Image-Turbo
  "1_239": 80, // FLUX.1-Krea-dev
  "1_98": 78, // FLUX.1-dev
  "1_238": 77, // Chroma1-HD
  "1_104": 76, // FLUX.2-klein-4B

  // Video Gen DiT & World Models
  "1_331": 91, // Sand.ai MAGI-2 (482B-A27B AV)
  "1_123": 90, // MiniMax-H3
  "1_125": 88, // LTX-2.5 (22B)
  "1_121": 87, // Wan 2.2 I2V 14B
  "1_242": 86, // Wan2.2-T2V-A14B
  "1_247": 86, // Robbyant LingBot-Video-MoE-30B-A3B
  "1_137": 85, // HunyuanVideo-1.5
  "1_143": 84, // SANA-Video 2.5 (16B)
  "1_128": 82, // Kandinsky 6.0 Pro Distill 5s
  "1_248": 81, // Vidu-S3
  "1_126": 80, // MOVA-720p
  "1_243": 77, // Wan2.2-TI2V-5B
  "1_261": 90, // NVIDIA Cosmos3-Super (64B)
  "1_320": 86, // NVIDIA Cosmos3-Nano (15.8B)
  "1_262": 86, // Skywork Matrix-Game-4.0
  "1_311": 85, // WorldVerse (17B Multi-View World)
  "1_263": 84, // Robbyant LingBot-World-v2-14B
  "1_132": 84, // SeedVR2-7B
  "1_131": 80, // FlashVSR-v1.1

  // 3D & Vision Geometry
  "1_249": 88, // Microsoft TRELLIS.2-4B
  "1_250": 87, // Tencent Hunyuan3D-2.1
  "1_319": 87, // Apple FLiTo (1-Step Image-to-3D)
  "1_252": 84, // StepFun Step1X-3D
  "1_322": 84, // BLIP-3D (O-Voxel)
  "1_259": 90, // Meta SAM 3
  "1_260": 89, // Meta DINOv3 ViT-7B
  "1_256": 88, // ByteDance Depth-Anything-3 Large 1.1
  "1_257": 86, // Meta VGGT-1B
  "1_332": 89, // Microsoft MoGe-4D
  "1_258": 84, // Microsoft MoGe-3 ViT-G

  // Audio (TTS / ASR / Music / Omni / S2S / SFX)
  "1_55": 89, // Fish Audio drama-3
  "1_60": 85, // IndexTTS-2.5
  "1_90": 84, // VoxCPM2
  "1_56": 83, // s2-pro
  "1_92": 82, // Ming-3.0-tts
  "1_57": 81, // ZONOS3-Mini
  "1_305": 80, // Neuphonic NeuTTS-Mini-1 (CPU/ANE KO TTS)
  "1_58": 80, // Fun-CosyVoice3-0.5B-2512
  "1_62": 79, // chatterbox-turbo
  "1_67": 77, // Kokoro-82M
  "1_76": 89, // NVIDIA-Nemotron-3.5-Transcribe-30B-A4B
  "1_95": 86, // Cohere Transcribe 2.0
  "1_333": 85, // Telegram TinyASR (75 Languages · CPU/WASM)
  "1_49": 85, // Qwen3-ASR-1.7B
  "1_48": 83, // Whisper Large v3
  "1_79": 82, // Voxtral-Mini-4B-Realtime-2602
  "1_264": 81, // NVIDIA Canary-Qwen-2.5B
  "1_69": 89, // MiniMax-Music3
  "1_68": 88, // ACE-Music-V1-Flash
  "1_336": 84, // InclusionAI GroovaMusic
  "1_304": 90, // Zyphra ZONOS3-Small (61B Audio MoE)
  "1_330": 89, // OpenBMB MiniCPM-o 5.5 (35.9B-A3B Full-Duplex)
  "1_329": 86, // InclusionAI LLaDA3.0-Live (Full-Duplex S2S)
  "1_86": 86, // Qwen3-Omni-30B-A3B-Instruct
  "1_82": 83, // MiniCPM-o-4_5
  "1_362": 79, // LiquidAI LFM3-Audio-2B
  "1_312": 83, // Meta GSLM2-6.5B (Spoken LM)
  "1_280": 84, // NVIDIA Audio Flamingo 3
  "1_94": 82, // Sophon-Realtime-v2-29B
  "1_74": 84, // HunyuanVideo-Foley
  "1_283": 82, // MMAudio

  // RAG Embeddings & Rerankers
  "1_197": 89, // Tencent WeMM-Embedding-Omni-35B-A3B
  "1_306": 89, // Jina Embeddings v5.1 Omni Small
  "1_200": 88, // Microsoft Harrier-OSS-v1-27B
  "1_192": 86, // Qwen3-VL-Embedding-8B
  "1_40": 85, // Qwen3-Embedding-8B
  "1_307": 84, // Jina Embeddings v5.1 Omni Nano
  "1_201": 84, // BAAI BGE-Reasoner-Embed-Qwen3-8B
  "1_196": 83, // Tencent WeMM-Embedding-Omni-9B
  "1_194": 81, // Qwen3-Embedding-4B
  "1_199": 79, // BAAI BGE-M3
  "1_44": 78, // Snowflake Arctic Embed L v2.0
  "1_195": 77, // Google EmbeddingGemma 2
  "1_368": 85, // NVIDIA Nemotron-3.5-Embed-1B
  "1_370": 85, // UCSC-VLAA OpenEmbed-9B
  "1_371": 81, // UCSC-VLAA OpenEmbed-4B
  "1_353": 80, // Google EmbeddingGemma Biomedicine
  "1_372": 79, // Konan-Embedding-21
  "1_373": 78, // LightOn Agent-ModernColBERT
  "1_42": 74, // Qwen3-Embedding-0.6B
  "1_337": 90, // Kreflux-Reward-27B
  "1_369": 89, // NVIDIA Nemotron-3.5-Rerank-8B
  "1_193": 88, // Qwen3-VL-Reranker-8B
  "1_338": 86, // Kreflux-Reward-9B
  "1_41": 86, // Qwen3-Reranker-8B
  "1_45": 80, // BGE Reranker v2-m3
  "1_43": 76, // Qwen3-Reranker-0.6B
};
