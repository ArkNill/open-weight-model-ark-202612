/* Pure Domain Types for Open-Weight Model Ark v3 (Zero UI/DOM coupling) */

export type Locale = "ko" | "en";
export type SheetKey = "s1" | "s2" | "s3" | "s4";
export type Modality = "3D/비전" | "과학/바이오" | "멀티모달" | "음성" | "이미지/영상" | "텍스트";
export type PrecisionGroup = "bf16" | "compound" | "dataset" | "native" | "unreleased";
export type PlatformId = "blackwell" | "ada" | "ampere" | "nvidia_uma" | "apple" | "amd_gpu" | "amd_apu" | "cpu";
export type ModeId = "balanced" | "speed" | "quality";
export type ScenarioId = "extreme" | "sweet" | "my_rig" | "optimal";
export type WorkbenchSubTab = "scenarios" | "quants" | "perf" | "options" | "blueprint";
export type CatalogScope = "all" | SheetKey;
export type TopView = "summary" | "rec" | "workbench" | "compare" | "roadmap" | "catalog" | SheetKey;
export type HwSource = "default" | "saved" | "shared";
export type RecFitFilter = "runnable" | "full" | "hybrid" | "over" | "all";
export type ComparePromptLen = 2048 | 8192 | 32768;
export type CompareOutputTokens = 128 | 512;

export interface SavedHwRig {
  id: string;
  name: string;
  hw: HwSpec;
  savedAt: string;
}

export interface StoragePlanExportV1 {
  format: "open-weight-ark-selection-v1";
  generatedAt: string;
  targetTb: number;
  items: { id: string; slug: string }[];
}

export interface ReversePcPresetMatch {
  preset: HwPreset;
  ev: EvalResult;
  effHw: HwSpec;
}

export interface ReversePcResult {
  full: ReversePcPresetMatch[];
  hybrid: ReversePcPresetMatch[];
  over: ReversePcPresetMatch[];
  totalPresets: number;
}

export interface SavedStoragePlan {
  id: string;
  name: string;
  ids: string[];
  targetTb: number;
  savedAt: string;
}

export interface RunnableCounts {
  full: number;
  hybrid: number;
  over: number;
  ok: number;
  total: number;
}

export interface HwDiffResult {
  baseCounts: RunnableCounts;
  candCounts: RunnableCounts;
  newlyRunnable: CatalogRow[];
  upgradedToFull: CatalogRow[];
  lostRunnable: CatalogRow[];
  downgradedToHybrid: CatalogRow[];
}

export interface CompletionTimeEstimate {
  fitsContext: boolean;
  outputTokens: number;
  promptLen: number;
  ctx: number;
  overflowTokens: number;
  ttftSec: number;
  decodeSec: number;
  totalSec: number;
  totalRange: [number, number];
}

export interface FixedQuant {
  arch: string;
  fmt: string;
  gb: number;
  label: string;
}

export interface InferenceMeta {
  runnable: boolean;
  role: string;
  domains?: string[];
  params_b?: number;
  active_b?: number;
  bf16_eq_gb?: number;
  native_gb?: number | null;
  te_gb?: number;
  mmproj_gb?: number;
  is_moe?: boolean;
  is_vlm?: boolean;
  max_native?: string;
  fixed_quant?: FixedQuant | null;
  kv_mb?: number;
  tier?: number;
  note_hint?: string;
  max_ctx_k?: number;
  bases?: string[];
  base_hint?: string;
}

export interface ArchRef {
  family: string | null;
  layers?: number | string;
  experts?: string;
  ctxK?: number;
}

export interface CatalogRow {
  id: string;
  slug: string;
  no: number;
  cat: string;
  model: string;
  mod: Modality;
  sub: string;
  link_txt: string;
  link_url: string;
  orig_gb: number;
  prec: string;
  p_grp: PrecisionGroup;
  lic: string;
  note: string;
  inf: InferenceMeta;
  arch: ArchRef;
  sheetKey?: SheetKey;
  sheetLabel?: string;
}

export interface CatalogSheet {
  key: SheetKey;
  name: string;
  label: string;
  icon: string;
  desc: string;
  rows: CatalogRow[];
}

export interface CatalogStats {
  totalItems: number;
  runnableItems: number;
  totalOrigGb: number;
  sheetCounts: Record<string, number>;
  modalityCounts: Record<string, number>;
}

export interface CatalogV3 {
  schemaVersion: "3.0.0";
  generatedAt: string;
  xlsxName: string;
  stats: CatalogStats;
  sheets: CatalogSheet[];
}

export interface EngineSpec {
  id: string;
  name: string;
  group: string;
  groupLabel: string;
  url: string;
  tagline: string;
  platforms: PlatformId[];
  formats: string[];
  minBpw: number;
  supportsOffload: boolean;
  supportsNvme: boolean;
  expertCache: boolean;
  specMethods: string[];
  attnKernels: string[];
  kvTypes: string[];
  caveat: string;
}

export interface SpecDecoder {
  id: string;
  name: string;
  short: string;
  malRange: string;
  speedupGpu: [number, number];
  speedupHybrid: [number, number];
  vramAddGb: number;
  paperUrl: string;
  desc: string;
  caveat: string;
}

export interface AttentionKernel {
  id: string;
  name: string;
  short: string;
  platforms: PlatformId[];
  prefillMult: number;
  decodeMult: number;
  desc: string;
  caveat: string;
}

export interface ArchStage {
  kind: "input" | "memory" | "mixer" | "attn" | "loop" | "moe" | "dense" | "head" | string;
  title: string;
  sub: string;
}

export interface ArchDoc {
  label: string;
  url: string;
}

export interface ArchFamily {
  id: string;
  name: string;
  shortTag: string;
  era: string;
  attentionType: string;
  attentionBadge: string;
  ffnType: string;
  kvScaling: string;
  attnComplexity: string;
  hybridRatio: string;
  specialModules: string[];
  summary: string;
  kvNote: string;
  perfNote: string;
  specSupport: string[];
  recommendedSpec: string;
  attnKernels: string[];
  recommendedAttn: string;
  customEngines: string[];
  stages: ArchStage[];
  docs: ArchDoc[];
}

export interface RoadmapNode {
  era: string;
  title: string;
  desc: string;
  families: string[];
  sampleModels: string[];
}

export interface RoadmapTrack {
  id: string;
  title: string;
  sub: string;
  nodes: RoadmapNode[];
}

export interface HwRooflineProfile {
  vramBw: number;
  fp16Tf: number;
  fp8Tf: number;
  fp4Tf: number;
  ramBw: number;
  pcieBw: number;
  nvmeBw: number;
  chipLabel: string;
}

export interface TaxonomyV3 {
  schemaVersion: "3.0.0";
  generatedAt: string;
  engines: Record<string, EngineSpec>;
  specDecoders: Record<string, SpecDecoder>;
  attentionKernels: Record<string, AttentionKernel>;
  archFamilies: Record<string, ArchFamily>;
  roadmap: RoadmapTrack[];
  hwRoofline: Record<string, HwRooflineProfile>;
}

export interface HwSpec {
  plat: PlatformId;
  vram: number;
  gpus: number;
  ram: number;
  ctx: number;
  mode: ModeId;
  profile?: string;
}

export interface HwPreset {
  id: string;
  grp: "desktop" | "server" | "unified" | "apple";
  label: string;
  sub: string;
  hw: HwSpec;
}

export interface PlatformInfo {
  id: PlatformId;
  label: string;
  short: string;
  unified: boolean;
  cpuOnly: boolean;
}

export interface HwBudget {
  plat: PlatformInfo;
  isUnified: boolean;
  isCpuOnly: boolean;
  vramTotal: number;
  ramTotal: number;
  usableVram: number;
  usableRam: number;
  usableTotal: number;
  effectiveGpuLabel: string;
}

export interface QuantCandidate {
  id: string;
  label: string;
  wGb: number;
  fmt: string;
  bpw: number;
  qRank: number;
  extreme?: boolean;
  archNote?: string;
  archPenalty?: boolean;
}

export interface CtxCap {
  maxFp16K: number;
  maxQ8K: number;
  maxQ4K: number;
}

export interface CtxInfo extends CtxCap {
  modelMaxK: number;
  reqCtxK: number;
  effCtxK: number;
  clamped: boolean;
  kvBasePer1k: number;
  memPoolLabel: string;
}

export interface CandTableRow {
  label: string;
  wGb: number;
  bpw: number;
  baseMem: number;
  vFp16K: number;
  vQ8K: number;
  vQ4K: number;
  tQ8K: number;
  tQ4K: number;
  fitsVram: boolean;
  fitsHybrid: boolean;
}

export interface EnginePick {
  primary: string;
  primaryId: string | null;
  secondary: string;
  gui: string;
}

export interface EvalResult {
  status: "full" | "hybrid" | "over" | "na";
  badge: string;
  quant: string;
  quantId: string;
  bpw: number;
  fmt: string;
  wGb: number;
  kvQuant: string;
  kvGb: number;
  vramNeed: number;
  ramNeed: number;
  eng: EnginePick;
  ctxInfo?: CtxInfo;
  candTable?: CandTableRow[];
  speedNote: string;
  speedCore?: string;
  speedCapText?: string;
  tip: string;
  rankScore: number;
}

export interface ScenarioSpec {
  id: ScenarioId;
  css: string;
  icon: string;
  title: string;
  tag: string;
  tagCls: string;
  engineId: string;
  quantId: string;
  quantLabel: string;
  bpw: number;
  wGb: number;
  kv: string;
  ctx: number;
  vramReq: number;
  ramReq: number;
  nvmeSpillGb: number;
  offloadMode: "full" | "hybrid" | "nvme";
  specDefault: string;
  attnDefault: string;
  desc: string;
  warn: string;
}

export interface QuantQualityInfo {
  badge: string;
  cls: string;
  short: string;
  note: string;
}

export interface QuantHfInfo {
  url: string;
  label: string;
  isDirect: boolean;
  fmtKw?: string;
  isVariantFallback?: boolean;
  directRepoUrl?: string;
}

export interface WorkbenchOverrides {
  wbScenario: ScenarioId;
  wbEngine: string | null;
  wbQuantId: string | null;
  wbKv: string | null;
  wbSpec: string | null;
  wbAttn: string;
  wbPromptLen: number;
  wbOutputTokens?: CompareOutputTokens;
}

export interface WorkbenchConfig {
  scenarios: ScenarioSpec[];
  scenario: ScenarioSpec;
  engineId: string;
  engine: EngineSpec;
  engineBlocked?: boolean;
  engineBlockedReason?: string;
  quant: QuantCandidate;
  quantQuality: QuantQualityInfo;
  quantCompatEngines: string[];
  compatAttnKernels: string[];
  attnAutoAdjusted?: boolean;
  quantHf: QuantHfInfo;
  quantWarn: string;
  allCands: QuantCandidate[];
  kv: string;
  ctx: number;
  specId: string;
  attnId: string;
  promptLen: number;
  simHw: HwSpec;
  simLabel: string;
  arch: ArchFamily | null;
}

export interface BottleneckInfo {
  cls: string;
  label: string;
  detail: string;
}

export interface PerfLlmResult {
  kind: "llm";
  decodeTps: number;
  decodeRange: [number, number];
  baseDecodeTps: number;
  tpotMs: number;
  prefillTps: number;
  prefillRange: [number, number];
  ttftSec: number;
  ttftRange: [number, number];
  promptLen: number;
  specMid: number;
  vramWeightGb: number;
  vramKvGb: number;
  vramSpecGb: number;
  ramOffloadGb: number;
  ssdSpillGb: number;
  kvAtCtxGb: number;
  kvAtPromptGb: number;
  vramActiveRatio: number;
  ramActiveRatio: number;
  ssdActiveRatio: number;
  effVramBw: number;
  effRamBw: number;
  effTf: number;
  bottleneck: BottleneckInfo;
  phys: HwRooflineProfile & { gpus: number; ram: number };
  formulaNotes: string[];
}

export interface PerfMediaResult {
  kind: "media";
  isVid: boolean;
  steps: number;
  secPerStep: number;
  totalSec: number;
  totalRange: [number, number];
  vramWeightGb: number;
  vramKvGb: number;
  vramSpecGb: number;
  ramOffloadGb: number;
  ssdSpillGb: number;
  bottleneck: BottleneckInfo;
  formulaNotes: string[];
}

export interface PerfRagResult {
  kind: "rag";
  docsPerSec: number;
  docsRange: [number, number];
  latencyMs: number;
  vramWeightGb: number;
  vramKvGb: number;
  vramSpecGb: number;
  ramOffloadGb: number;
  ssdSpillGb: number;
  bottleneck: BottleneckInfo;
  formulaNotes: string[];
}

export interface PerfAudioResult {
  kind: "audio";
  rtf: number;
  rtfRange: [number, number];
  vramWeightGb: number;
  vramKvGb: number;
  vramSpecGb: number;
  ramOffloadGb: number;
  ssdSpillGb: number;
  bottleneck: BottleneckInfo;
  formulaNotes: string[];
}

export interface PerfUnsupportedResult {
  kind: "unsupported";
  role: string;
  roleLabel: string;
  reason: string;
  vramWeightGb: number;
  vramKvGb: number;
  vramSpecGb: number;
  ramOffloadGb: number;
  ssdSpillGb: number;
  bottleneck: BottleneckInfo;
  formulaNotes: string[];
}

export type PerfResult =
  | PerfLlmResult
  | PerfMediaResult
  | PerfRagResult
  | PerfAudioResult
  | PerfUnsupportedResult;

export interface QuantMatrixRow {
  cand: QuantCandidate;
  quality: QuantQualityInfo;
  compatEngines: string[];
  bestEngineId: string;
  bestEng: EngineSpec;
  fitStatus: "full" | "hybrid" | "nvme" | "over" | "blocked";
  fitLabel: string;
  ctxCap: CtxCap | null;
  compatSpecs: string[];
  compatAttns: string[];
  perf: PerfResult | null;
  hf: QuantHfInfo;
  hwWarn: string;
}

export interface CliCommand {
  id: string;
  name: string;
  code: string;
  kind?: "cli" | "download";
  engineId?: string;
}

export interface ContextCurvePoint {
  promptLen: number;
  label: string;
  decodeTps: number;
  prefillTps: number;
  ttftSec: number;
  vramUsedGb: number;
  ramOffloadGb: number;
  ssdSpillGb: number;
  isOffloaded: boolean;
}

export interface ContextCliffSummary {
  lastFullVram: ContextCurvePoint | null;
  firstRamCliff: ContextCurvePoint | null;
  firstNvmeCliff: ContextCurvePoint | null;
  startsOffloaded: boolean;
  startsNvme: boolean;
  ramDropPct: number | null;
  nvmeDropPct: number | null;
}

export interface NiceAxisScale {
  max: number;
  step: number;
  ticks: number[];
}

export interface RecommendedStack {
  title: string;
  desc: string;
  icon: string;
  items: { roleName: string; r: CatalogRow; ev: EvalResult }[];
  totOrigGb: number;
  totRunGb: number;
}
