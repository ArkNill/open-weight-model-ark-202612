/* Normalized Developer / Organization Taxonomy & Aggregator (Shared by Ark `/` and Atlas `/atlas/`) */
import type { CatalogRow, EvalResult, Locale, Modality } from "./types";
import { fmtTB, fmtTiB } from "./presets";
import { compareRowsByLatest, normalizeReleaseKey } from "./recency";

export type OrgKind = "lab" | "community_deriv" | "research_dataset";

export interface OrgDefinition {
  id: string;
  name: string;
  nameKo: string;
  kind: OrgKind;
  aliases: string[];
  descKo: string;
  descEn: string;
}

export interface ResolvedOrg {
  orgId: string;
  orgName: string;
  orgNameKo: string;
  kind: OrgKind;
  rawHfOrg: string;
}

export interface OrgSummary {
  id: string;
  name: string;
  nameKo: string;
  kind: OrgKind;
  descKo: string;
  descEn: string;
  rawHfOrgs: string[];
  totalCount: number;
  runnableCount: number;
  runnableOkCount: number;
  fullCount: number;
  hybridCount: number;
  totalOrigGb: number;
  tbText: string;
  tibText: string;
  modalities: Modality[];
  archFamilyIds: string[];
  latestReleased: string;
  rows: CatalogRow[];
}

export const ORG_DEFINITIONS: OrgDefinition[] = [
  {
    id: "alibaba",
    name: "Alibaba (Qwen · Wan · Tongyi)",
    nameKo: "알리바바 (Qwen · Wan · Tongyi)",
    kind: "lab",
    aliases: ["Qwen", "Wan-AI", "Tongyi-MAI", "mPLUG", "FunAudioLLM", "Quark-Vision"],
    descKo: "Qwen3.6/3.8/4 · Wan2.2 영상 · Tongyi Z-Image/GUI-Owl · CosyVoice",
    descEn: "Qwen3.6/3.8/4 · Wan2.2 Video · Tongyi Z-Image/GUI-Owl · CosyVoice",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    nameKo: "DeepSeek (딥시크)",
    kind: "lab",
    aliases: ["deepseek-ai"],
    descKo: "DeepSeek-V4/V4.1 · MLA + DSA 희소 어텐션 · Fine-Grained MoE 선도",
    descEn: "DeepSeek-V4/V4.1 · MLA + DSA Sparse Attention & Fine-Grained MoE",
  },
  {
    id: "zhipu",
    name: "Zhipu AI (Z.ai · GLM)",
    nameKo: "Zhipu AI (Z.ai · GLM)",
    kind: "lab",
    aliases: ["zai-org", "THUDM"],
    descKo: "GLM-5.4 (Loop MoE) · GLM-5.3 / Flash · GLM-Image",
    descEn: "GLM-5.4 (Loop MoE) · GLM-5.3 / Flash · GLM-Image",
  },
  {
    id: "moonshot",
    name: "Moonshot AI (Kimi)",
    nameKo: "Moonshot AI (Kimi)",
    kind: "lab",
    aliases: ["moonshotai"],
    descKo: "Kimi-K3.1-Pro (2.78T LatentMoE) · Kimi-K2.5 · Kimi-Audio",
    descEn: "Kimi-K3.1-Pro (2.78T LatentMoE) · Kimi-K2.5 · Kimi-Audio",
  },
  {
    id: "meta",
    name: "Meta (Llama · Muse · SAM)",
    nameKo: "Meta (Llama · Muse · SAM)",
    kind: "lab",
    aliases: ["meta-models", "meta-llama", "facebook"],
    descKo: "Muse-Spark-Open / Glimmer · Llama 4 Maverick/Scout · SAM 3 / VGGT",
    descEn: "Muse-Spark-Open / Glimmer · Llama 4 Maverick/Scout · SAM 3 / VGGT",
  },
  {
    id: "ant",
    name: "Ant Group (InclusionAI · Robbyant)",
    nameKo: "앤트그룹 (InclusionAI · Robbyant)",
    kind: "lab",
    aliases: ["inclusionAI", "robbyant"],
    descKo: "Ling-3.3-Flash · Ring-2.6-1T · FineRich OCR · Ming-3.0 · LingBot-Video/World",
    descEn: "Ling-3.3-Flash · Ring-2.6-1T · FineRich OCR · Ming-3.0 · LingBot-Video/World",
  },
  {
    id: "mistral",
    name: "Mistral AI",
    nameKo: "Mistral AI (미스트랄)",
    kind: "lab",
    aliases: ["mistralai"],
    descKo: "Mistral-Large-4 (1T) · Mistral 5 (NemoChonk) · Voxtral Realtime",
    descEn: "Mistral-Large-4 (1T) · Mistral 5 (NemoChonk) · Voxtral Realtime",
  },
  {
    id: "nvidia",
    name: "NVIDIA",
    nameKo: "NVIDIA (엔비디아)",
    kind: "lab",
    aliases: ["nvidia"],
    descKo: "Nemotron 3.5 Hybrid Mamba-2 MoE · Transcribe · PersonaPlex · 오픈 데이터셋",
    descEn: "Nemotron 3.5 Hybrid Mamba-2 MoE · Transcribe · PersonaPlex · Datasets",
  },
  {
    id: "stepfun",
    name: "StepFun",
    nameKo: "StepFun (스텝펀)",
    kind: "lab",
    aliases: ["stepfun-ai"],
    descKo: "Step-5 / Step-3.7-Flash (3:1 SWA+GQA MoE) · Step1X-Edit",
    descEn: "Step-5 / Step-3.7-Flash (3:1 SWA+GQA MoE) · Step1X-Edit",
  },
  {
    id: "meituan",
    name: "Meituan (LongCat)",
    nameKo: "메이퇀 (LongCat)",
    kind: "lab",
    aliases: ["meituan-longcat"],
    descKo: "LongCat-2.5 (1.78T MIT) · LongCat-Flash-Omni · LongCat-AudioDiT2",
    descEn: "LongCat-2.5 (1.78T MIT) · LongCat-Flash-Omni · LongCat-AudioDiT2",
  },
  {
    id: "minimax",
    name: "MiniMax",
    nameKo: "MiniMax (미니맥스)",
    kind: "lab",
    aliases: ["MiniMaxAI"],
    descKo: "MiniMax-M3 (MSA 희소 어텐션 MoE) · Music3 · H3-Image",
    descEn: "MiniMax-M3 (MSA Sparse Attention MoE) · Music3 · H3-Image",
  },
  {
    id: "tencent",
    name: "Tencent (Hunyuan)",
    nameKo: "텐센트 (Hunyuan)",
    kind: "lab",
    aliases: ["tencent"],
    descKo: "HunyuanVideo-1.5 / Foley · HunyuanImage-3.0 · Hunyuan3D",
    descEn: "HunyuanVideo-1.5 / Foley · HunyuanImage-3.0 · Hunyuan3D",
  },
  {
    id: "genspi",
    name: "Shengshu / GensPI (Vidu)",
    nameKo: "Shengshu / GensPI (Vidu)",
    kind: "lab",
    aliases: ["GensPI"],
    descKo: "Vidu-S3 대용량 멀티모달 영상 생성",
    descEn: "Vidu-S3 large-scale multimodal video generation",
  },
  {
    id: "arcee",
    name: "Arcee AI",
    nameKo: "Arcee AI",
    kind: "lab",
    aliases: ["arcee-ai"],
    descKo: "Arcee Trinity Large Thinking 초거대 오픈 추론 모델",
    descEn: "Arcee Trinity Large Thinking frontier open reasoning model",
  },
  {
    id: "xiaomi",
    name: "Xiaomi (MiMo)",
    nameKo: "샤오미 (MiMo)",
    kind: "lab",
    aliases: ["XiaomiMiMo"],
    descKo: "MiMo-V2.6-Pro/Flash-RL (SWA+Global 옴니모달 MoE) · MiMo-Audio",
    descEn: "MiMo-V2.6-Pro/Flash-RL (SWA+Global Omnimodal MoE) · MiMo-Audio",
  },
  {
    id: "amazon",
    name: "Amazon (FMR · Ergo)",
    nameKo: "Amazon (FMR · Ergo)",
    kind: "lab",
    aliases: ["Amazon-FMR"],
    descKo: "Amazon Ergo (1.1T-A55B) 1M SWE · 장거리 에이전트 플래그십",
    descEn: "Amazon Ergo (1.1T-A55B) 1M SWE & long-horizon agent flagship",
  },
  {
    id: "baidu",
    name: "Baidu (ERNIE · Paddle)",
    nameKo: "바이두 (ERNIE · Paddle)",
    kind: "lab",
    aliases: ["baidu", "PaddlePaddle"],
    descKo: "ERNIE-5.5-Flash-Preview · PaddleOCR-VL-1.8",
    descEn: "ERNIE-5.5-Flash-Preview · PaddleOCR-VL-1.8",
  },
  {
    id: "shanghai_ai",
    name: "Shanghai AI Lab (InternLM · MinerU)",
    nameKo: "상하이 AI 연구소 (InternLM · MinerU)",
    kind: "lab",
    aliases: ["internlm", "opendatalab", "InternScience"],
    descKo: "Intern-S1 · Sage-Evolve-35B · OpenDataLab MinerU2.5-Pro OCR",
    descEn: "Intern-S1 · Sage-Evolve-35B · OpenDataLab MinerU2.5-Pro OCR",
  },
  {
    id: "cohere",
    name: "Cohere",
    nameKo: "Cohere (코히어)",
    kind: "lab",
    aliases: ["CohereLabs"],
    descKo: "Command A+ (218B-A25B 엔터프라이즈 MoE) · Cohere Transcribe 2.0",
    descEn: "Command A+ (218B-A25B Enterprise MoE) · Cohere Transcribe 2.0",
  },
  {
    id: "bfl",
    name: "Black Forest Labs (FLUX)",
    nameKo: "Black Forest Labs (FLUX)",
    kind: "lab",
    aliases: ["black-forest-labs"],
    descKo: "FLUX.1-dev · FLUX.3 Klein · MMDiT 이미지 생성 표준",
    descEn: "FLUX.1-dev · FLUX.3 Klein · MMDiT image generation standard",
  },
  {
    id: "allenai",
    name: "AllenAI (Olmo · Molmo)",
    nameKo: "AllenAI (Olmo · Molmo)",
    kind: "lab",
    aliases: ["allenai"],
    descKo: "Olmo-3-32B-Think · Molmo3-8B · SPECTER3 · 완전 공개 데이터/레시피",
    descEn: "Olmo-3-32B-Think · Molmo3-8B · SPECTER3 · fully open weights & data",
  },
  {
    id: "google",
    name: "Google (Gemma)",
    nameKo: "Google (Gemma)",
    kind: "lab",
    aliases: ["google"],
    descKo: "Gemma 4 (31B / 26B-A4B MoE / 12B / E4B) · SWA + Shared KV",
    descEn: "Gemma 4 (31B / 26B-A4B MoE / 12B / E4B) · SWA + Shared KV",
  },
  {
    id: "microsoft",
    name: "Microsoft (Phi · VibeVoice)",
    nameKo: "Microsoft (Phi · VibeVoice)",
    kind: "lab",
    aliases: ["microsoft"],
    descKo: "Phi-4 Reasoning+/Multimodal · VibeVoice-ASR · 경량 고효율 라인업",
    descEn: "Phi-4 Reasoning+/Multimodal · VibeVoice-ASR · compact high-efficiency models",
  },
  {
    id: "bytedance",
    name: "ByteDance (Seed)",
    nameKo: "ByteDance (Seed)",
    kind: "lab",
    aliases: ["ByteDance-Seed", "ByteDance", "depth-anything"],
    descKo: "BAGEL-7B-MoT · SeedVR2 · Stable-DiffCoder · Depth-Anything-3",
    descEn: "BAGEL-7B-MoT · SeedVR2 · Stable-DiffCoder · Depth-Anything-3",
  },
  {
    id: "xlang",
    name: "XLang (OpenCUA)",
    nameKo: "XLang (OpenCUA)",
    kind: "lab",
    aliases: ["xlangai"],
    descKo: "OpenCUA-72B/32B 데스크톱 컴퓨터 제어 에이전트(CUA)",
    descEn: "OpenCUA-72B/32B desktop computer-use agents (CUA)",
  },
  {
    id: "primeintellect",
    name: "Prime Intellect",
    nameKo: "Prime Intellect",
    kind: "lab",
    aliases: ["PrimeIntellect"],
    descKo: "INTELLECT-4 (284B RLM) · INTELLECT-3 분산 RL 오픈 추론 모델",
    descEn: "INTELLECT-4 (284B RLM) · INTELLECT-3 decentralized RL open reasoning models",
  },
  {
    id: "kandinsky",
    name: "Kandinsky Lab",
    nameKo: "Kandinsky Lab",
    kind: "lab",
    aliases: ["kandinskylab"],
    descKo: "Kandinsky 6.0 Pro/Lite Distill 영상·이미지 초해상도",
    descEn: "Kandinsky 6.0 Pro/Lite Distill video & image SR",
  },
  {
    id: "sensetime",
    name: "SenseTime (SenseNova)",
    nameKo: "SenseTime (SenseNova)",
    kind: "lab",
    aliases: ["sensenova"],
    descKo: "SenseNova-U1 · SenseNova-Realita 멀티모달",
    descEn: "SenseNova-U1 · SenseNova-Realita multimodal",
  },
  {
    id: "kunlun",
    name: "Skywork (Kunlun)",
    nameKo: "Skywork (Kunlun)",
    kind: "lab",
    aliases: ["Skywork"],
    descKo: "SkyReels-V3 영상 · Matrix-Game-4.0 월드 모델",
    descEn: "SkyReels-V3 video · Matrix-Game-4.0 interactive world model",
  },
  {
    id: "openmoss",
    name: "OpenMOSS (Fudan)",
    nameKo: "OpenMOSS (푸단대)",
    kind: "lab",
    aliases: ["OpenMOSS-Team"],
    descKo: "MOSS-TTS · MOSS-SoundEffect · MOSS-Transcribe 통합 음성",
    descEn: "MOSS-TTS · MOSS-SoundEffect · MOSS-Transcribe speech suite",
  },
  {
    id: "nous",
    name: "Nous Research",
    nameKo: "Nous Research",
    kind: "lab",
    aliases: ["NousResearch"],
    descKo: "Hermes-4.3-36B · Arete-27B · Hermes 데이터셋",
    descEn: "Hermes-4.3-36B · Arete-27B · Hermes datasets",
  },
  {
    id: "blinkdl",
    name: "RWKV / BlinkDL",
    nameKo: "RWKV / BlinkDL",
    kind: "lab",
    aliases: ["BlinkDL"],
    descKo: "RWKV-7 G1 (Goose) — O(1) 상수 상태 순수 RNN 선형 아키텍처",
    descEn: "RWKV-7 G1 (Goose) — O(1) constant-state pure RNN architecture",
  },
  {
    id: "openai",
    name: "OpenAI",
    nameKo: "OpenAI",
    kind: "lab",
    aliases: ["openai"],
    descKo: "gpt-oss-120b (MXFP4 SWA+Sink MoE) · Whisper Large v3 · CLIP",
    descEn: "gpt-oss-120b (MXFP4 SWA+Sink MoE) · Whisper Large v3 · CLIP",
  },
  {
    id: "lightricks",
    name: "Lightricks (LTX)",
    nameKo: "Lightricks (LTX)",
    kind: "lab",
    aliases: ["Lightricks"],
    descKo: "LTX-2.5 (22B) 고속 영상 생성 및 업스케일러·컨트롤 LoRA",
    descEn: "LTX-2.5 (22B) fast video generation & control LoRAs",
  },
  {
    id: "arcinstitute",
    name: "Arc Institute (Evo 2)",
    nameKo: "Arc Institute (Evo 2)",
    kind: "lab",
    aliases: ["arcinstitute"],
    descKo: "Evo 2 40B — StripedHyena-2 1M 유전체 AI4Science 파운데이션",
    descEn: "Evo 2 40B — StripedHyena-2 1M genomic AI4Science foundation",
  },
  {
    id: "ibm",
    name: "IBM (Granite)",
    nameKo: "IBM (Granite)",
    kind: "lab",
    aliases: ["ibm-granite"],
    descKo: "Granite 4.1 Switch 30B (Mamba-2 하이브리드) · Granite Docling OCR",
    descEn: "Granite 4.1 Switch 30B (Mamba-2 Hybrid) · Granite Docling OCR",
  },
  {
    id: "liquid",
    name: "Liquid AI (LFM)",
    nameKo: "Liquid AI (LFM)",
    kind: "lab",
    aliases: ["LiquidAI"],
    descKo: "LFM3-Omni / LFM2.5-24B-A2B 엣지 Tri-Hybrid Conv+GQA/MoE",
    descEn: "LFM3-Omni / LFM2.5-24B-A2B edge Tri-Hybrid Conv+GQA/MoE",
  },
  {
    id: "baai",
    name: "BAAI (BGE)",
    nameKo: "BAAI (BGE)",
    kind: "lab",
    aliases: ["BAAI"],
    descKo: "BGE-M3 · BGE Reranker v2-m3 · BGE-Reasoner-Embed RAG 표준",
    descEn: "BGE-M3 · BGE Reranker v2-m3 · BGE-Reasoner-Embed RAG standard",
  },
  {
    id: "mit_efficient",
    name: "MIT / Han Lab (SANA)",
    nameKo: "MIT / Han Lab (SANA)",
    kind: "lab",
    aliases: ["Efficient-Large-Model", "mit-han-lab"],
    descKo: "SANA-Video 2.5 (Linear DiT) · 선형 어텐션 고속 생성",
    descEn: "SANA-Video 2.5 (Linear DiT) · linear-attention fast generation",
  },
  {
    id: "fishaudio",
    name: "Fish Audio",
    nameKo: "Fish Audio",
    kind: "lab",
    aliases: ["fishaudio"],
    descKo: "s2-pro · drama-3 고자연도 다국어 TTS",
    descEn: "s2-pro · drama-3 expressive multilingual TTS",
  },
  {
    id: "openbmb",
    name: "OpenBMB (MiniCPM)",
    nameKo: "OpenBMB (MiniCPM)",
    kind: "lab",
    aliases: ["openbmb"],
    descKo: "MiniCPM-o-4.5 옴니모달 · VoxCPM2 경량 엣지",
    descEn: "MiniCPM-o-4.5 omnimodal · VoxCPM2 compact edge",
  },
  {
    id: "thinkingmachines",
    name: "Thinking Machines (Inkling)",
    nameKo: "Thinking Machines (Inkling)",
    kind: "lab",
    aliases: ["thinkingmachines"],
    descKo: "Inkling-2-Small (594B) · Inkling-2-Mini — Looped Transformer MoE",
    descEn: "Inkling-2-Small (594B) · Inkling-2-Mini — Looped Transformer MoE",
  },
  {
    id: "apple",
    name: "Apple (ML Research · FLiTo)",
    nameKo: "Apple (ML 리서치 · FLiTo)",
    kind: "lab",
    aliases: ["apple"],
    descKo: "FLiTo 1-Step Image-to-3D · MLX 온디바이스 가속 모델",
    descEn: "FLiTo 1-Step Image-to-3D & MLX on-device models",
  },
  {
    id: "hcompany",
    name: "H Company (Holo)",
    nameKo: "H Company (Holo)",
    kind: "lab",
    aliases: ["Hcompany"],
    descKo: "Holo4-35B-A3B 컴퓨터 제어(CUA) 에이전트",
    descEn: "Holo4-35B-A3B computer-use agent (CUA)",
  },
  {
    id: "servicenow",
    name: "ServiceNow AI",
    nameKo: "ServiceNow AI",
    kind: "lab",
    aliases: ["ServiceNow-AI"],
    descKo: "Apriel-Agent-26B-A4B 에이전트 특화 MoE",
    descEn: "Apriel-Agent-26B-A4B agentic MoE",
  },
  {
    id: "prism",
    name: "PrismML (Ternary Bonsai)",
    nameKo: "PrismML (삼진 Bonsai)",
    kind: "lab",
    aliases: ["prism-ml"],
    descKo: "Ternary-Bonsai-2.5-27B — 1.58-bit/삼진 극한 압축 LLM",
    descEn: "Ternary-Bonsai-2.5-27B — 1.58-bit/ternary ultra-compressed LLM",
  },
  {
    id: "community_deriv",
    name: "Community Uncensored / Abliterated / Fine-tunes",
    nameKo: "커뮤니티 파생 · 무검열 · 특화 튜닝 (dealignai · OBLITERATUS · huihui 등)",
    kind: "community_deriv",
    aliases: [
      "dealignai",
      "OBLITERATUS",
      "huihui-ai",
      "OpenYourMind",
      "ressl",
      "orcarouter",
      "TheDrummer",
      "llmfan46",
      "catonooka",
      "armin1",
      "coder3101",
      "Youssofal",
      "AskVenice",
      "dphn",
      "culturerevolt",
      "ManniX-ITA",
      "peculiar-ragdoll",
      "xtools-at",
      "devsecllm",
      "signsur4739379373",
      "LPFchan",
      "incoai",
      "madebyollin",
      "OpenUncensored",
      "Kujirachan",
      "AtomicChat",
    ],
    descKo: "원본 플래그십 기반 Abliterated/Uncensored·RP·보안·DFlash2 드래프터·보조 LoRA 커뮤니티 파생본 모음",
    descEn: "Community abliterated/uncensored, RP, cybersecurity, DFlash2 drafter & LoRA derivatives",
  },
  {
    id: "huggingface",
    name: "Hugging Face (Open Datasets · LeRobot · Swarms)",
    nameKo: "Hugging Face (오픈 데이터셋 · LeRobot · Swarms)",
    kind: "research_dataset",
    aliases: ["HuggingFaceFW", "HuggingFaceH4", "HuggingFaceTB", "HuggingFaceSwarms", "lerobot"],
    descKo: "FineWeb-2 Korean · FineWeb-Edu · UltraFeedback · SmolTalk · MATH-500",
    descEn: "FineWeb-2 Korean · FineWeb-Edu · UltraFeedback · SmolTalk · MATH-500",
  },
  {
    id: "other_labs",
    name: "Independent Labs & Audio/OCR/3D/Bio Specialists",
    nameKo: "독립 연구소 · 특화 전문팀 (음성·OCR·3D·수학·보안)",
    kind: "lab",
    aliases: [
      "IFM",
      "Nanbeige",
      "trendmicro-ailab",
      "Goedel-LM",
      "adventists-ai",
      "hkchengrex",
      "lodestones",
      "HiDream-ai",
      "EssentialAI",
      "OmniGen2",
      "lllyasviel",
      "liuhuadai",
      "chetwinlow1",
      "MeiGen-AI",
      "kyutai",
      "showlab",
      "fdtn-ai",
      "HeartMuLa",
      "Zyphra",
      "canopylabs",
      "sesame",
      "datalab-to",
      "higurashi-ai",
      "bosonai",
      "infinith",
      "VAST-AI",
      "nari-labs",
      "JunhaoZhuang",
      "dots-studio",
      "HKUSTAudio",
      "RMSnow",
      "IndexTeam",
      "SWivid",
      "k2-fsa",
      "XingChen-AGI",
      "Snowflake",
      "Synthyra",
      "nomic-ai",
      "intfloat",
      "sentence-transformers",
      "hexgrad",
      "ideogram-ai",
      "ACE-Music",
      "AmphionLive",
      "FireRedTeam",
      "ATH-MaaS",
      "lightonai",
      "ResembleAI",
      "ASLP-lab",
      "jinaai",
      "moonshine-ai",
      "m-a-p",
      "pyannote",
      "neuphonic",
      "krea",
      "Yuppie1204",
      "weikaih",
      "WaltonFuture",
      "riverai-org",
      "Agnes-AI",
      "TelegramMessenger",
      "sand-ai",
      "Kreflux-AI",
      "infly",
      "zenosai",
      "ChatDOC",
      "Cloudflare",
      "worv-ai",
      "nex-agi",
      "UCSC-VLAA",
      "konantech",
      "MentX-MedAI",
    ],
    descKo: "음성(TTS/ASR/음악)·OCR·3D·단백질(Boltz-2)·임베딩·정형증명(Goedel) 등 분야별 전문 오픈소스 개발팀",
    descEn: "Specialist open-source labs across speech/music, OCR, 3D, protein folding, embeddings & formal proving",
  },
  {
    id: "benchmarks_datasets",
    name: "Open Benchmarks & Training Datasets",
    nameKo: "오픈 벤치마크 · 학습 데이터셋 기관 (HAERAE · SWE-bench · OpenR1 등)",
    kind: "research_dataset",
    aliases: [],
    descKo: "한국어·다국어·수학·코딩·안전성 평가 벤치마크 및 오픈 SFT/DPO 학습 데이터셋 출처",
    descEn: "Evaluation benchmarks and open SFT/DPO training dataset publishers",
  },
];

const ALIAS_TO_ORG: Map<string, OrgDefinition> = new Map();
for (const def of ORG_DEFINITIONS) {
  for (const a of def.aliases) {
    ALIAS_TO_ORG.set(a.toLowerCase(), def);
  }
}

export const ORG_DEF_BY_ID: Record<string, OrgDefinition> = Object.fromEntries(
  ORG_DEFINITIONS.map((d) => [d.id, d]),
);

export function extractRawHfOrg(row: CatalogRow): string {
  const txt = (row.link_txt || "").trim();
  if (txt.includes("/")) {
    const head = txt.split("/")[0].trim();
    if (head && !head.includes(" ")) return head;
  }
  const url = (row.link_url || "").trim();
  const m = url.match(/^https:\/\/huggingface\.co\/(?:datasets\/)?([^/?#]+)\/([^/?#]+)/i);
  if (m && m[1] && m[1] !== "models") return m[1];
  // Fallback for the 3 search-link LoRAs in s3
  const lower = (row.model || "").toLowerCase();
  if (lower.includes("wan 2.2") || lower.includes("wan2.2")) return "Wan-AI";
  if (lower.includes("qwen")) return "Qwen";
  if (lower.includes("ltx-")) return "Lightricks";
  return "(기타)";
}

export function resolveRowOrg(row: CatalogRow): ResolvedOrg {
  const rawHfOrg = extractRawHfOrg(row);
  const direct = ALIAS_TO_ORG.get(rawHfOrg.toLowerCase());
  if (direct) {
    return {
      orgId: direct.id,
      orgName: direct.name,
      orgNameKo: direct.nameKo,
      kind: direct.kind,
      rawHfOrg,
    };
  }
  // Fallback: runnable items -> other_labs, datasets/benchmarks -> benchmarks_datasets
  const fallback =
    row.inf?.runnable || row.sheetKey === "s1" || row.sheetKey === "s2"
      ? ORG_DEF_BY_ID.other_labs
      : ORG_DEF_BY_ID.benchmarks_datasets;
  return {
    orgId: fallback.id,
    orgName: fallback.name,
    orgNameKo: fallback.nameKo,
    kind: fallback.kind,
    rawHfOrg,
  };
}

export function buildOrgSummaries(
  rows: CatalogRow[],
  evalById?: Record<string, EvalResult>,
  _locale: Locale = "ko",
): OrgSummary[] {
  const buckets = new Map<string, { def: OrgDefinition; rows: CatalogRow[]; rawSet: Set<string> }>();

  for (const r of rows) {
    const res = resolveRowOrg(r);
    const def = ORG_DEF_BY_ID[res.orgId] || ORG_DEF_BY_ID.other_labs;
    let b = buckets.get(def.id);
    if (!b) {
      b = { def, rows: [], rawSet: new Set() };
      buckets.set(def.id, b);
    }
    b.rows.push(r);
    if (res.rawHfOrg && res.rawHfOrg !== "(기타)") b.rawSet.add(res.rawHfOrg);
  }

  const summaries: OrgSummary[] = [];
  for (const b of buckets.values()) {
    const totalOrigGb = b.rows.reduce((s, r) => s + (r.orig_gb || 0), 0);
    let runnableCount = 0;
    let runnableOkCount = 0;
    let fullCount = 0;
    let hybridCount = 0;
    const modSet = new Set<Modality>();
    const famSet = new Set<string>();

    for (const r of b.rows) {
      modSet.add(r.mod);
      if (r.arch?.family) famSet.add(r.arch.family);
      if (r.inf?.runnable) {
        runnableCount++;
        const ev = evalById?.[r.id];
        if (ev) {
          if (ev.status === "full") {
            fullCount++;
            runnableOkCount++;
          } else if (ev.status === "hybrid") {
            hybridCount++;
            runnableOkCount++;
          }
        }
      }
    }

    let latestReleased = "";
    for (const r of b.rows) {
      const k = normalizeReleaseKey(r.released);
      if (k && k > latestReleased) latestReleased = k;
    }
    const sortedRows = [...b.rows].sort(compareRowsByLatest);
    summaries.push({
      id: b.def.id,
      name: b.def.name,
      nameKo: b.def.nameKo,
      kind: b.def.kind,
      descKo: b.def.descKo,
      descEn: b.def.descEn,
      rawHfOrgs: Array.from(b.rawSet).sort((a, z) => a.localeCompare(z)),
      totalCount: b.rows.length,
      runnableCount,
      runnableOkCount,
      fullCount,
      hybridCount,
      totalOrigGb,
      tbText: fmtTB(totalOrigGb),
      tibText: fmtTiB(totalOrigGb),
      modalities: Array.from(modSet),
      archFamilyIds: Array.from(famSet),
      latestReleased,
      rows: sortedRows,
    });
  }

  // Default order: major labs first by totalOrigGb desc, then community_deriv, then research_dataset
  const kindWeight = (k: OrgKind) => (k === "lab" ? 0 : k === "community_deriv" ? 1 : 2);
  summaries.sort((a, b) => {
    if (a.id === "other_labs" && b.id !== "other_labs") return 1;
    if (b.id === "other_labs" && a.id !== "other_labs") return -1;
    const kw = kindWeight(a.kind) - kindWeight(b.kind);
    if (kw !== 0) return kw;
    return b.totalOrigGb - a.totalOrigGb || b.totalCount - a.totalCount;
  });
  return summaries;
}

export function matchesOrgQuery(org: OrgSummary, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (org.name.toLowerCase().includes(q) || org.nameKo.toLowerCase().includes(q)) return true;
  if (org.descKo.toLowerCase().includes(q) || org.descEn.toLowerCase().includes(q)) return true;
  if (org.rawHfOrgs.some((h) => h.toLowerCase().includes(q))) return true;
  if (org.rows.some((r) => r.model.toLowerCase().includes(q))) return true;
  return false;
}

export const AUTO_EXPAND_ORG = "__auto__" as const;

export function resolveExpandedOrgId(
  expandedOrgId: string | null,
  firstVisibleOrgId: string | null,
): string | null {
  return expandedOrgId === AUTO_EXPAND_ORG ? firstVisibleOrgId : expandedOrgId;
}

export function resolveNextExpandedOrgOnHashPropChange(
  prevPropOrgId: string | null,
  nextPropOrgId: string | null,
  pendingLocalOrgId: string | null | undefined,
): {
  shouldUpdate: boolean;
  nextExpandedOrgId: string | null;
  nextPendingLocal: string | null | undefined;
} {
  if (prevPropOrgId === nextPropOrgId) {
    return { shouldUpdate: false, nextExpandedOrgId: null, nextPendingLocal: pendingLocalOrgId };
  }
  if (pendingLocalOrgId !== undefined && pendingLocalOrgId === nextPropOrgId) {
    return { shouldUpdate: false, nextExpandedOrgId: null, nextPendingLocal: undefined };
  }
  return {
    shouldUpdate: true,
    nextExpandedOrgId: nextPropOrgId || AUTO_EXPAND_ORG,
    nextPendingLocal: undefined,
  };
}
