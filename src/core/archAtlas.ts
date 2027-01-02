/* Open-Weight Architecture & Papers Atlas — Pure TypeScript Core Engine
 * Zero React/DOM dependencies: Zod validation, 2D SVG topology geometry,
 * mechanism-family cross-matrix, 2-family diff, paper search & hash router.
 */
import { z } from "./zod";
import { wrapSvgLines } from "./blueprint";
import { compareReleaseDesc, normalizeReleaseKey } from "./recency";
import type { CatalogRow, Locale } from "./types";

export const ATLAS_CATEGORIES = [
  "attention",
  "linear_ssm",
  "moe_memory",
  "depth_residual",
  "decoding",
  "multimodal",
] as const;

export type AtlasCategoryId = (typeof ATLAS_CATEGORIES)[number];

export const ATLAS_GROUPS = [
  "hybrid_linear",
  "mla_sparse",
  "swa_global",
  "frontier_alt",
  "media_audio",
  "frontier_science",
] as const;

export type AtlasFamilyGroup = (typeof ATLAS_GROUPS)[number];

export const PAPER_KINDS = ["foundational", "model_report", "kernel_system", "analysis"] as const;
export type AtlasPaperKind = (typeof PAPER_KINDS)[number];

export const DIAGRAM_NODE_KINDS = [
  "input",
  "memory",
  "mixer",
  "attn",
  "residual",
  "moe",
  "dense",
  "head",
] as const;
export type DiagramNodeKind = (typeof DIAGRAM_NODE_KINDS)[number];

export const AtlasPaperSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/),
  title: z.string().min(1),
  shortTitle: z.string().min(1),
  year: z.number().int().min(2015).max(2030),
  month: z.number().int().min(1).max(12).optional(),
  org: z.string().min(1),
  kind: z.enum(PAPER_KINDS),
  category: z.enum(ATLAS_CATEGORIES),
  arxivId: z.string().regex(/^[0-9]{4}\.[0-9]{4,5}$/).optional(),
  url: z.string().startsWith("https://"),
  codeUrl: z.string().startsWith("https://").optional(),
  summaryKo: z.string().min(1),
  summaryEn: z.string().min(1),
  keyInsightKo: z.string().min(1),
  keyInsightEn: z.string().min(1),
});

export const AtlasMechanismSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/),
  nameKo: z.string().min(1),
  nameEn: z.string().min(1),
  shortLabel: z.string().min(1),
  category: z.enum(ATLAS_CATEGORIES),
  complexity: z.string().min(1),
  summaryKo: z.string().min(1),
  summaryEn: z.string().min(1),
  whyAdoptedKo: z.string().min(1),
  whyAdoptedEn: z.string().min(1),
  paperIds: z.array(z.string().min(1)).min(1),
});

export const DiagramNodeSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/),
  kind: z.enum(DIAGRAM_NODE_KINDS),
  col: z.number().int().min(0).max(5),
  row: z.number().int().min(0).max(2),
  spanCols: z.number().int().min(1).max(3).optional(),
  spanRows: z.number().int().min(1).max(2).optional(),
  labelKo: z.string().min(1),
  labelEn: z.string().min(1),
  subKo: z.string(),
  subEn: z.string(),
  badge: z.string().min(1),
  mechanismId: z.string().min(1).optional(),
  paperIds: z.array(z.string().min(1)).optional(),
  loopBadge: z.string().optional(),
});

export const DiagramEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
  style: z.enum(["solid", "dashed", "accent", "loop"]).optional(),
});

export const AtlasFamilySchema = z.object({
  familyId: z.string().min(1),
  tier: z.enum(["flagship", "domain"]),
  group: z.enum(ATLAS_GROUPS),
  headlineKo: z.string().min(1),
  headlineEn: z.string().min(1),
  mechanismIds: z.array(z.string().min(1)).min(1),
  partialMechanismIds: z.array(z.string().min(1)).optional(),
  paperIds: z.array(z.string().min(1)).min(1),
  specs: z.object({
    attnPattern: z.string().min(1),
    ffnPattern: z.string().min(1),
    kvTrait: z.string().min(1),
    posEncoding: z.string().min(1),
  }),
  diagram: z.object({
    captionKo: z.string().min(1),
    captionEn: z.string().min(1),
    nodes: z.array(DiagramNodeSchema).min(3),
    edges: z.array(DiagramEdgeSchema).min(2),
  }),
  adoptionNotesKo: z.string().min(1),
  adoptionNotesEn: z.string().min(1),
  relatedFamilyIds: z.array(z.string().min(1)),
});

export const ArchAtlasSchema = z.object({
  schemaVersion: z.literal("1.0.0"),
  generatedAt: z.string().min(1),
  papers: z.array(AtlasPaperSchema).min(20),
  mechanisms: z.array(AtlasMechanismSchema).min(10),
  families: z.array(AtlasFamilySchema).min(41),
});

export type AtlasPaper = z.infer<typeof AtlasPaperSchema>;
export type AtlasMechanism = z.infer<typeof AtlasMechanismSchema>;
export type DiagramNode = z.infer<typeof DiagramNodeSchema>;
export type DiagramEdge = z.infer<typeof DiagramEdgeSchema>;
export type AtlasFamily = z.infer<typeof AtlasFamilySchema>;
export type ArchAtlasV1 = z.infer<typeof ArchAtlasSchema>;

export interface AtlasPalette {
  fill: string;
  fillDark: string;
  stroke: string;
  strokeDark: string;
  text: string;
  textDark: string;
  sub: string;
  subDark: string;
  badgeBg: string;
}

export const ATLAS_NODE_PALETTES: Record<DiagramNodeKind, AtlasPalette> = {
  input: {
    fill: "#eff6ff",
    fillDark: "#172554",
    stroke: "#1d4ed8",
    strokeDark: "#60a5fa",
    text: "#1e3a8a",
    textDark: "#dbeafe",
    sub: "#334155",
    subDark: "#bfdbfe",
    badgeBg: "#1d4ed8",
  },
  memory: {
    fill: "#f5f3ff",
    fillDark: "#2e1065",
    stroke: "#6d28d9",
    strokeDark: "#a78bfa",
    text: "#4c1d95",
    textDark: "#ede9fe",
    sub: "#334155",
    subDark: "#ddd6fe",
    badgeBg: "#6d28d9",
  },
  mixer: {
    fill: "#ecfeff",
    fillDark: "#083344",
    stroke: "#0e7490",
    strokeDark: "#22d3ee",
    text: "#155e75",
    textDark: "#cffafe",
    sub: "#334155",
    subDark: "#a5f3fc",
    badgeBg: "#0e7490",
  },
  attn: {
    fill: "#fefce8",
    fillDark: "#422006",
    stroke: "#a16207",
    strokeDark: "#facc15",
    text: "#713f12",
    textDark: "#fef9c3",
    sub: "#475569",
    subDark: "#fde68a",
    badgeBg: "#a16207",
  },
  residual: {
    fill: "#fff7ed",
    fillDark: "#431407",
    stroke: "#c2410c",
    strokeDark: "#fb923c",
    text: "#7c2d12",
    textDark: "#ffedd5",
    sub: "#475569",
    subDark: "#fed7aa",
    badgeBg: "#c2410c",
  },
  moe: {
    fill: "#fdf2f8",
    fillDark: "#500724",
    stroke: "#be185d",
    strokeDark: "#f472b6",
    text: "#831843",
    textDark: "#fce7f3",
    sub: "#475569",
    subDark: "#fbcfe8",
    badgeBg: "#be185d",
  },
  dense: {
    fill: "#f0fdf4",
    fillDark: "#052e16",
    stroke: "#15803d",
    strokeDark: "#4ade80",
    text: "#14532d",
    textDark: "#dcfce7",
    sub: "#334155",
    subDark: "#bbf7d0",
    badgeBg: "#15803d",
  },
  head: {
    fill: "#f1f5f9",
    fillDark: "#1e293b",
    stroke: "#475569",
    strokeDark: "#94a3b8",
    text: "#0f172a",
    textDark: "#f1f5f9",
    sub: "#334155",
    subDark: "#cbd5e1",
    badgeBg: "#475569",
  },
};

export interface TopologyNodeLayout {
  node: DiagramNode;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  palette: AtlasPalette;
  titleLines: string[];
  subLines: string[];
}

export interface TopologyEdgeLayout {
  edge: DiagramEdge;
  displayLabel?: string;
  pathD: string;
  labelX: number;
  labelY: number;
  style: "solid" | "dashed" | "accent" | "loop";
}

export interface TopologyLayout {
  totalW: number;
  totalH: number;
  nodes: TopologyNodeLayout[];
  edges: TopologyEdgeLayout[];
}

const EDGE_LABEL_EN: Record<string, string> = {
  "1-Pass": "1-Pass",
  "1:1 교차": "1:1 Interleave",
  "24L 코어": "24L core",
  "25%": "25%",
  "3:1": "3:1",
  "3:1 교차": "3:1 Interleave",
  "3D/친화도": "3D / Affinity",
  "4-Stream": "4-Stream",
  "4~28 스텝": "4-28 Steps",
  "4~30 스텝": "4-30 Steps",
  "5:1": "5:1",
  "75%": "75%",
  "75% 층": "75% Layers",
  "7:1 / 5:1 교차": "7:1 / 5:1 Mix",
  "<1s 피드포워드": "<1s Feed-Forward",
  "DNA 경로": "DNA Path",
  "E2B/E4B": "E2B / E4B",
  "KV 공유": "Shared KV",
  "KV 캐시 참조": "KV Cache Read",
  "N-gram 해시": "N-gram Hash",
  "O(1) 게이트 융합": "O(1) Gated Fusion",
  "O(1) 룩업": "O(1) Lookup",
  "Shortcut 병렬 분기": "Parallel Shortcut",
  "iRoPE 교차": "iRoPE Mix",
  "mHC 결합": "mHC Merge",
  "×3 가중치 재사용": "3x Weight Reuse",
  "각 순환 패스": "Each Loop Pass",
  "고속 관절 상태": "Fast Joint State",
  "공간 기억": "Spatial Memory",
  "공유": "Shared",
  "구조 경로": "Structure Path",
  "깊이 집계": "Depth Aggregate",
  "다수 선형 층": "Majority Linear",
  "다수:소수": "Majority : Anchor",
  "다중 스트림": "Multi-Stream",
  "반복 디노이징": "Iterative Denoise",
  "병렬 합류": "Parallel Merge",
  "보코더": "Vocoder",
  "블록 동시 확정": "Block Commit",
  "블록 스왑": "Block Swap",
  "상수 상태 S_t": "Const State S_t",
  "싱크 보정": "Sink Anchor",
  "압축 KV 조회": "Compressed KV",
  "오류 피드백": "Error Feedback",
  "은닉+텍스트 스트림": "Hidden + Text",
  "인과 피드백": "Causal Feedback",
  "인식": "Perceive",
  "읽기순서 토큰": "Reading-Order Tokens",
  "잔차 결합": "Residual Merge",
  "잠재 조건": "Latent Cond.",
  "재사용": "Reuse",
  "저랭크 투영": "Low-Rank Proj.",
  "전역 앵커": "Global Anchor",
  "정밀 앵커": "Precision Anchor",
  "조건 임베딩": "Cond. Embed",
  "증명 초안": "Proof Draft",
  "층별 주입": "Per-Layer Inject",
  "통과": "Pass",
  "풀링/분류": "Pool / Classify",
  "하이브리드": "Hybrid",
  "합성": "Synthesize",
  "환경 피드백": "Env Feedback",
  "희소 복셀": "Sparse Voxel",
  "희소 전역": "Sparse Global",
};

export function localizeEdgeLabel(label: string | undefined, locale: Locale): string | undefined {
  if (!label) return undefined;
  if (locale !== "en") return label;
  return Object.hasOwn(EDGE_LABEL_EN, label) ? EDGE_LABEL_EN[label] : label;
}

/** Build deterministic 2D SVG topology coordinates & smooth Bezier connector paths */
export function buildTopologyLayout(family: AtlasFamily, locale: Locale = "ko"): TopologyLayout {
  const cellW = 204;
  const cellH = 118;
  const gapX = 44;
  const gapY = 34;
  const padX = 22;
  const padY = 24;

  let maxColEnd = 0;
  let maxRowEnd = 0;
  let hasLoop = false;

  for (const n of family.diagram.nodes) {
    maxColEnd = Math.max(maxColEnd, n.col + (n.spanCols || 1));
    maxRowEnd = Math.max(maxRowEnd, n.row + (n.spanRows || 1));
    if (n.loopBadge) hasLoop = true;
  }

  const nodes: TopologyNodeLayout[] = family.diagram.nodes.map((n) => {
    const sc = n.spanCols || 1;
    const sr = n.spanRows || 1;
    const x = padX + n.col * (cellW + gapX);
    const y = padY + n.row * (cellH + gapY);
    const w = sc * cellW + (sc - 1) * gapX;
    const h = sr * cellH + (sr - 1) * gapY;
    const titleRaw = locale === "en" ? n.labelEn : n.labelKo;
    const subRaw = locale === "en" ? n.subEn : n.subKo;
    const maxTitleUnits = Math.round(21 * sc + (sc - 1) * 6);
    const maxSubUnits = Math.round(25 * sc + (sc - 1) * 7);
    return {
      node: n,
      x,
      y,
      w,
      h,
      cx: x + w / 2,
      cy: y + h / 2,
      palette: Object.hasOwn(ATLAS_NODE_PALETTES, n.kind) ? ATLAS_NODE_PALETTES[n.kind] : ATLAS_NODE_PALETTES.head,
      titleLines: wrapSvgLines(titleRaw, maxTitleUnits, 2),
      subLines: wrapSvgLines(subRaw, maxSubUnits, 2),
    };
  });

  const byId = new Map(nodes.map((n) => [n.node.id, n]));
  const edges: TopologyEdgeLayout[] = [];

  for (const e of family.diagram.edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b) continue;
    const style = e.style || "solid";
    const displayLabel = localizeEdgeLabel(e.label, locale);

    if (e.from === e.to || style === "loop") {
      // Self-loop or backward recurrence arc beneath node(s)
      const x1 = a.x + a.w - 26;
      const y1 = a.y + a.h;
      const x2 = b.x + 26;
      const y2 = b.y + b.h + 2;
      const drop = 32;
      const pathD = `M ${x1} ${y1} C ${x1} ${y1 + drop}, ${x2} ${y2 + drop}, ${x2} ${y2}`;
      edges.push({
        edge: e,
        displayLabel,
        pathD,
        labelX: (x1 + x2) / 2,
        labelY: Math.max(y1, y2) + drop - 2,
        style: "loop",
      });
      hasLoop = true;
      continue;
    }

    const sameCol = a.node.col === b.node.col;
    const forward = b.cx >= a.cx;
    if (sameCol) {
      // Vertical connection inside same column
      const goingDown = b.cy > a.cy;
      const x1 = a.cx;
      const y1 = goingDown ? a.y + a.h + 1 : a.y - 1;
      const x2 = b.cx;
      const y2 = goingDown ? b.y - 3 : b.y + b.h + 3;
      const pathD = `M ${x1} ${y1} L ${x2} ${y2}`;
      edges.push({
        edge: e,
        displayLabel,
        pathD,
        labelX: x1 + 8,
        labelY: (y1 + y2) / 2,
        style,
      });
    } else if (forward) {
      const x1 = a.x + a.w + 1;
      const y1 = a.cy;
      const x2 = b.x - 3;
      const y2 = b.cy;
      const dx = Math.max(18, (x2 - x1) * 0.48);
      const pathD =
        Math.abs(y1 - y2) < 4
          ? `M ${x1} ${y1} L ${x2} ${y2}`
          : `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      edges.push({
        edge: e,
        displayLabel,
        pathD,
        labelX: (x1 + x2) / 2,
        labelY: (y1 + y2) / 2 - 7,
        style,
      });
    } else {
      // Backward skip connection routed slightly above
      const x1 = a.cx;
      const y1 = a.y - 1;
      const x2 = b.cx;
      const y2 = b.y - 3;
      const lift = 22;
      const pathD = `M ${x1} ${y1} C ${x1} ${y1 - lift}, ${x2} ${y2 - lift}, ${x2} ${y2}`;
      edges.push({
        edge: e,
        displayLabel,
        pathD,
        labelX: (x1 + x2) / 2,
        labelY: Math.min(y1, y2) - lift + 4,
        style,
      });
    }
  }

  const totalW = padX * 2 + maxColEnd * cellW + Math.max(0, maxColEnd - 1) * gapX;
  const totalH = padY * 2 + maxRowEnd * cellH + Math.max(0, maxRowEnd - 1) * gapY + (hasLoop ? 36 : 8);

  return { totalW, totalH, nodes, edges };
}

const VARIANT_NAME_RE = /\b(obliterated|uncensored|abliterated|cyber)\b/i;

export interface FamilyGuideHint {
  preferredSlug?: string;
  releaseTagKo?: string;
  releaseTagEn?: string;
  prePaperNoteKo?: string;
  prePaperNoteEn?: string;
}

/** Curated release/pre-paper metadata for latest Dec 2026 showcase families */
export const FAMILY_GUIDE_HINTS: Record<string, FamilyGuideHint> = {
  deepseek_v4_mla_dsa: {
    preferredSlug: "deepseek-v4-1-flash-1214",
    releaseTagKo: "12/14 신작",
    releaseTagEn: "Dec 14 New",
  },
  qwen4_engram_moe: {
    preferredSlug: "qwen4-35b-a3b",
    releaseTagKo: "12월 신작",
    releaseTagEn: "Dec New",
  },
  mistral5_nemochonk_moe: {
    preferredSlug: "mistral-5-nano-nemochonk-nano",
    releaseTagKo: "12/17 신작",
    releaseTagEn: "Dec 17 New",
    prePaperNoteKo: "공식 arXiv 테크리포트 미발간(프리뷰) — 공식 HF 모델 카드와 DeltaProduct(2502.10297)·LatentMoE 원천 논문으로 안내합니다.",
    prePaperNoteEn: "No standalone arXiv report yet (preview) — guided via official HF model cards plus DeltaProduct (2502.10297) & LatentMoE papers.",
  },
  muse_glimmer_vlm: {
    preferredSlug: "meta-muse-glimmer-1-5-30b",
    releaseTagKo: "1.5 · 12/18",
    releaseTagEn: "v1.5 Dec 18",
    prePaperNoteKo: "Muse-Glimmer-1.5(1M·비디오·DFlash-2)는 별도 arXiv 미발간 — 1.0 공식 논문(2610.24628)과 1.5 공식 HF 모델 카드를 함께 안내합니다.",
    prePaperNoteEn: "No separate arXiv paper for v1.5 yet — combines the official v1.0 paper (2610.24628) with the Dec 2026 v1.5 HF card (1M ctx · video · DFlash-2).",
  },
  ling_ring_hybrid_moe: {
    preferredSlug: "inclusionai-ling-3-3-flash",
    releaseTagKo: "3.3 · 12/24",
    releaseTagEn: "v3.3 Dec 24",
    prePaperNoteKo: "Ling-3.2/3.3 전용 arXiv 테크리포트 미발간 — 공식 HF 모델 카드와 직계 Ling/Ring 2.6(2606.15079)·Ling-3.0(2612.34421) 논문으로 안내합니다.",
    prePaperNoteEn: "No standalone 3.2/3.3 arXiv paper yet — guided via official HF cards plus direct Ling/Ring 2.6 (2606.15079) & Ling-3.0 (2612.34421) reports.",
  },
  glm53_hybrid_mhc: {
    preferredSlug: "z-ai-glm-5-4",
    releaseTagKo: "5.4 · 12/23",
    releaseTagEn: "v5.4 Dec 23",
  },
};

/** Canonical representative-first ordering for models within an architecture family (latest official first) */
export function sortRepresentativeModels(
  rows: readonly CatalogRow[],
  preferredSlug?: string,
): CatalogRow[] {
  return [...rows].sort((a, b) => {
    if (preferredSlug) {
      const paSlug = a.slug === preferredSlug ? 1 : 0;
      const pbSlug = b.slug === preferredSlug ? 1 : 0;
      if (paSlug !== pbSlug) return pbSlug - paSlug;
    }
    const sa = a.sheetKey === "s1" ? 1 : 0;
    const sb = b.sheetKey === "s1" ? 1 : 0;
    if (sa !== sb) return sb - sa;
    const ra = a.inf?.runnable ? 1 : 0;
    const rb = b.inf?.runnable ? 1 : 0;
    if (ra !== rb) return rb - ra;
    const officialA = VARIANT_NAME_RE.test(a.model) ? 0 : 1;
    const officialB = VARIANT_NAME_RE.test(b.model) ? 0 : 1;
    if (officialA !== officialB) return officialB - officialA;
    const relCmp = compareReleaseDesc(a.released, b.released);
    if (relCmp !== 0) return relCmp;
    const pa = a.inf?.params_b || 0;
    const pb = b.inf?.params_b || 0;
    if (pa !== pb) return pb - pa;
    return (b.orig_gb || 0) - (a.orig_gb || 0);
  });
}

/** Compute the latest release key (YYYY-MM-DD) for an architecture family across its catalog models & core papers */
export function getFamilyLatestDate(familyId: string, idx: AtlasIndexes): string {
  let latest = "";
  const models = idx.modelsByFamilyId.get(familyId) || [];
  for (const m of models) {
    const k = normalizeReleaseKey(m.released);
    if (k && k > latest) latest = k;
  }
  const fam = idx.familyById.get(familyId);
  if (fam) {
    for (const pid of fam.paperIds) {
      const p = idx.paperById.get(pid);
      if (!p) continue;
      const pk = `${String(p.year).padStart(4, "0")}-${String(p.month || 0).padStart(2, "0")}-00`;
      if (pk > latest) latest = pk;
    }
  }
  return latest;
}

/** Curated 12 latest flagship/domain starter families (Dec 2026 release-first ordering) */
export const STARTER_FAMILY_IDS: readonly string[] = [
  "deepseek_v4_mla_dsa",
  "qwen4_engram_moe",
  "mistral5_nemochonk_moe",
  "muse_glimmer_vlm",
  "ling_ring_hybrid_moe",
  "qwen38_dense_gdn",
  "kimi_k31_kda_latent",
  "glm53_hybrid_mhc",
  "nemotron35_mamba2_moe",
  "gemma4_swa_dense",
  "diffusion_llm_block",
  "ocr_document_vlm",
] as const;

export type StarterModelScope = "starter" | "flagship" | "media" | "science" | "all";

export interface FoundationalPaperRef {
  paper: AtlasPaper;
  viaMechanisms: AtlasMechanism[];
}

export interface FamilyPaperGuide {
  family: AtlasFamily;
  models: CatalogRow[];
  primaryModel: CatalogRow | null;
  corePapers: AtlasPaper[];
  foundationalPapers: FoundationalPaperRef[];
  totalPaperCount: number;
  readingPaths: {
    fromBasics: AtlasPaper[];
    latestFirst: AtlasPaper[];
  };
  hint?: FamilyGuideHint;
}
export interface AtlasIndexes {
  paperById: Map<string, AtlasPaper>;
  mechById: Map<string, AtlasMechanism>;
  familyById: Map<string, AtlasFamily>;
  familiesByMechId: Map<string, AtlasFamily[]>;
  familiesByPaperId: Map<string, AtlasFamily[]>;
  directFamiliesByPaperId: Map<string, AtlasFamily[]>;
  mechsByPaperId: Map<string, AtlasMechanism[]>;
  modelsByFamilyId: Map<string, CatalogRow[]>;
  familySearchHaystackById: Map<string, string>;
}

export function buildAtlasIndexes(atlas: ArchAtlasV1, catalogRows: CatalogRow[]): AtlasIndexes {
  const paperById = new Map<string, AtlasPaper>(atlas.papers.map((p) => [p.id, p]));
  const mechById = new Map<string, AtlasMechanism>(atlas.mechanisms.map((m) => [m.id, m]));
  const familyById = new Map<string, AtlasFamily>(atlas.families.map((f) => [f.familyId, f]));

  const familiesByMechId = new Map<string, AtlasFamily[]>();
  const familiesByPaperId = new Map<string, AtlasFamily[]>();
  const directFamiliesByPaperId = new Map<string, AtlasFamily[]>();
  const mechsByPaperId = new Map<string, AtlasMechanism[]>();

  for (const m of atlas.mechanisms) {
    familiesByMechId.set(m.id, []);
    for (const pid of m.paperIds) {
      const list = mechsByPaperId.get(pid) || [];
      list.push(m);
      mechsByPaperId.set(pid, list);
    }
  }

  for (const f of atlas.families) {
    for (const mid of f.mechanismIds) {
      const list = familiesByMechId.get(mid) || [];
      list.push(f);
      familiesByMechId.set(mid, list);
    }
    const directPids = new Set<string>(f.paperIds);
    for (const n of f.diagram.nodes) {
      for (const pid of n.paperIds || []) directPids.add(pid);
    }
    for (const pid of directPids) {
      const list = directFamiliesByPaperId.get(pid) || [];
      list.push(f);
      directFamiliesByPaperId.set(pid, list);
    }

    const allPids = new Set<string>(directPids);
    for (const mid of f.mechanismIds) {
      const m = mechById.get(mid);
      if (m) for (const pid of m.paperIds) allPids.add(pid);
    }
    for (const pid of allPids) {
      const list = familiesByPaperId.get(pid) || [];
      list.push(f);
      familiesByPaperId.set(pid, list);
    }
  }

  const modelsByFamilyId = new Map<string, CatalogRow[]>();
  for (const r of catalogRows) {
    const fid = r.arch?.family;
    if (!fid) continue;
    const list = modelsByFamilyId.get(fid) || [];
    list.push(r);
    modelsByFamilyId.set(fid, list);
  }
  // Sort models within each family: curated preferred latest flagship first, then s1 official runnable
  for (const [fid, list] of modelsByFamilyId) {
    const preferredSlug = Object.hasOwn(FAMILY_GUIDE_HINTS, fid) ? FAMILY_GUIDE_HINTS[fid]?.preferredSlug : undefined;
    modelsByFamilyId.set(fid, sortRepresentativeModels(list, preferredSlug));
  }

  // Full-coverage search haystack covering ALL models & slugs in every family (zero truncation)
  const familySearchHaystackById = new Map<string, string>();
  for (const f of atlas.families) {
    const models = modelsByFamilyId.get(f.familyId) || [];
    const mechText = f.mechanismIds
      .map((m) => {
        const mech = mechById.get(m);
        return mech ? `${mech.id} ${mech.shortLabel} ${mech.nameKo} ${mech.nameEn}` : m;
      })
      .join(" ");
    const modelText = models.map((m) => `${m.model} ${m.slug}`).join(" ");
    const hay = `${f.familyId} ${f.headlineKo} ${f.headlineEn} ${mechText} ${modelText}`.toLowerCase();
    familySearchHaystackById.set(f.familyId, hay);
  }

  return {
    paperById,
    mechById,
    familyById,
    familiesByMechId,
    familiesByPaperId,
    directFamiliesByPaperId,
    mechsByPaperId,
    modelsByFamilyId,
    familySearchHaystackById,
  };
}

/** External speculative/block drafters (excluding built-in MTP/DMTP and generic none/ngram) synchronized with taxonomy.json specSupport */
export const EXTERNAL_DRAFT_SPEC_BY_FAMILY: Record<string, readonly string[]> = {
  deepseek_v4_mla_dsa: ["dspark"],
  dense_gqa_std: ["eagle3"],
  gemma4_swa_dense: ["eagle3"],
  gemma4_swa_moe: ["eagle3"],
  glm53_hybrid_mhc: ["dflash2", "dspark"],
  gpt_oss_swa_moe: ["eagle3"],
  inkling2_looped_moe: ["dflash2", "dspark"],
  llama4_irope_moe: ["eagle3"],
  mistral5_nemochonk_moe: ["eagle3"],
  muse_glimmer_vlm: ["dflash2", "eagle3"],
  nemotron35_mamba2_moe: ["lilicorr"],
  qwen36_moe_gdn: ["dflash2", "dspark"],
  qwen38_dense_gdn: ["dflash2", "dspine", "dspark", "eagle3"],
  qwen38_flash_next: ["dflash2", "dspark"],
  qwen3_moe_gqa: ["eagle3"],
  qwen4_engram_moe: ["dflash2", "dspark"],
};

const ATLAS_EXT_SPEC_LABELS: Record<string, string> = {
  dflash2: "DFlash2",
  dspine: "DSpine",
  dspark: "DSpark",
  lilicorr: "LiLiCorr",
  eagle3: "EAGLE-3",
};

const ATLAS_LLM_TEXT_ELIGIBLE_ROLES = new Set([
  "llm_dense",
  "llm_moe",
  "llm_dllm",
  "math_prover",
]);

function isAtlasTextOnlyLlmRow(row: CatalogRow): boolean {
  return row.inf?.is_vlm === false && ATLAS_LLM_TEXT_ELIGIBLE_ROLES.has(row.inf?.role || "");
}

const ATLAS_VIS_INPUT_RE = /vision|vit|\bvl\b|vlm|비전|멀티모달|multimodal|perception|mmproj|오디오|audio/i;
const ATLAS_MTP_TOKEN_RE = /(?<![A-Za-z])MTP(?![A-Za-z])/i;
const ATLAS_MTP_NEGATED_RE =
  /(?:내장\s*)?MTP(?:\s*헤드)?\s*(?:없음|미사용|사용하지)|(?:no|without)\s+(?:[^.;,()]{0,48}\s+)?(?:built-in\s+|native\s+)?mtp\b/i;

export function getFamilyExternalDrafters(familyId: string): readonly string[] {
  return Object.hasOwn(EXTERNAL_DRAFT_SPEC_BY_FAMILY, familyId) ? EXTERNAL_DRAFT_SPEC_BY_FAMILY[familyId] : [];
}

function stripAtlasMtpClaims(text: string, extLabelList: string, locale: Locale): string {
  if (!text || !ATLAS_MTP_TOKEN_RE.test(text) || ATLAS_MTP_NEGATED_RE.test(text)) return text;
  let cleaned = text;
  if (extLabelList) {
    cleaned = cleaned.replace(
      /(?:DFlash2?|DSpark|DSpine|LiLiCorr)\s*\/\s*(?:Native\s+|내장\s*)?MTP/gi,
      locale === "en" ? `external ${extLabelList} drafters (no built-in MTP)` : `외부 ${extLabelList} 드래프터(내장 MTP 없음)`,
    );
    cleaned = cleaned.replace(
      /(?:Native\s+|내장\s*)?MTP\s*\/\s*(?:DFlash2?|DSpark|DSpine|LiLiCorr)/gi,
      locale === "en" ? `external ${extLabelList} drafters (no built-in MTP)` : `외부 ${extLabelList} 드래프터(내장 MTP 없음)`,
    );
  }
  if (!ATLAS_MTP_NEGATED_RE.test(cleaned)) {
    cleaned = cleaned
      .replace(/\s*[+·/]\s*(?:Native\s+|내장\s*)?MTP(?:\s*헤드)?/gi, "")
      .replace(/(?:Native\s+|내장\s*)?MTP\s*[+·/]\s*/gi, "")
      .replace(/\s*(?:및|과|와|and)\s+(?:Native\s+|내장\s*)?MTP(?:\s*head)?(?:\s*헤드)?/gi, "")
      .replace(/(?<![A-Za-z])(?:Native\s+|내장\s*)?MTP(?:\s*head)?(?:\s*헤드)?(?![A-Za-z])/gi, "")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.)])/g, "$1")
      .trim();
    const note = extLabelList
      ? locale === "en"
        ? ` (no built-in MTP; optional external ${extLabelList} in compatible engines)`
        : ` (실측 기준 내장 MTP 없음 · 호환 엔진 시 외부 ${extLabelList} 선택 가능)`
      : locale === "en"
        ? " (no built-in MTP head observed)"
        : " (실측 기준 내장 MTP 헤드 없음)";
    cleaned = cleaned.endsWith(".") ? `${cleaned.slice(0, -1)}${note}.` : `${cleaned}${note}`;
  }
  return cleaned;
}

/** Whether a mechanism is only adopted by specific variants within a family (checks static partialMechanismIds AND row-level match count when familyModels is provided —) */
export function isPartialMechanismOnFamily(
  fam: AtlasFamily,
  mechId: string,
  familyModels?: CatalogRow[],
): boolean {
  if (Boolean(fam.partialMechanismIds && fam.partialMechanismIds.includes(mechId))) {
    return true;
  }
  if (familyModels && familyModels.length > 0 && fam.mechanismIds.includes(mechId)) {
    const matched = familyModels.filter((r) => rowHasMechanism(r, fam, mechId)).length;
    return matched > 0 && matched < familyModels.length;
  }
  return false;
}

/** Effective mechanism IDs for a specific catalog row (filters partial family mechanisms & has_mtp=false without external drafters) */
export function getRowMechanismIds(row: CatalogRow, fam: AtlasFamily): string[] {
  const rowMechs = new Set(row.arch?.mechanisms || []);
  const out: string[] = [];
  for (const mid of fam.mechanismIds) {
    if (rowHasMechanism(row, fam, mid)) {
      out.push(mid);
    }
  }
  for (const mid of rowMechs) {
    if (!out.includes(mid) && rowHasMechanism(row, fam, mid)) out.push(mid);
  }
  return out;
}

/** Classify audio_asr_tts checkpoints cleanly by confirmed functional scope */
export function classifyAudioAsrTtsRow(row: CatalogRow): "asr" | "synth" | "s2s" | "sep" {
  const txt = `${row.model || ""} ${row.sub || ""} ${row.note || ""}`;
  if (row.inf?.role === "audio_sep" || /음원\s*분리|source\s*separation|sam-audio/i.test(txt)) return "sep";
  if (
    row.inf?.role === "audio_asr" ||
    row.cat === "음성/ASR" ||
    /\b(?:asr|transcribe)\b/i.test(`${row.model || ""} ${row.sub || ""}`)
  ) {
    return "asr";
  }
  // Never promote companion Talker modules or explicit non-S2S roles solely because of a broad cat="음성/S2S" label
  if (row.inf?.role === "audio_s2s" && !/\btalker\b/i.test(row.model || "") && !/필수\s*동반/i.test(row.note || "")) {
    return "s2s";
  }
  return "synth";
}

/** True iff the specific catalog model adopts mechId (respecting partial family mechanisms, MTP & domain-branch Flow evidence) */
export function rowHasMechanism(row: CatalogRow, fam: AtlasFamily, mechId: string): boolean {
  if (mechId === "mmdit_flow") {
    if (fam.familyId === "robotics_vla") {
      const isCosmosOrMolmo =
        row.id === "1_230" ||
        row.id === "1_321" ||
        row.id === "1_231" ||
        /cosmos-reason|molmoact/i.test(row.model || "");
      if (isCosmosOrMolmo) return false;
    } else if (fam.familyId === "bio_genomics_struct") {
      const isBoltz2 = row.id === "1_292" || /boltz-2/i.test(row.model || "");
      if (!isBoltz2) return false;
    } else if (fam.familyId === "audio_asr_tts") {
      const cls = classifyAudioAsrTtsRow(row);
      if (cls === "asr" || cls === "sep") return false;
    }
  }
  if (mechId === "mtp_spec" && row.inf?.has_mtp === false) {
    if (isPartialMechanismOnFamily(fam, mechId)) {
      return Boolean(row.arch?.mechanisms?.includes(mechId)) && getFamilyExternalDrafters(fam.familyId).length > 0;
    }
    return getFamilyExternalDrafters(fam.familyId).length > 0;
  }
  if (isPartialMechanismOnFamily(fam, mechId)) {
    return Boolean(row.arch?.mechanisms?.includes(mechId));
  }
  return fam.mechanismIds.includes(mechId) || Boolean(row.arch?.mechanisms?.includes(mechId));
}

/** Match query against ALL models, slugs, mechanisms, and taxonomy labels in a family */
export function matchesFamilySearch(
  family: AtlasFamily,
  query: string,
  idx: AtlasIndexes,
  taxFamilies?: Record<string, { name?: string; shortTag?: string }>,
): boolean {
  const q = (query || "").trim().toLowerCase();
  if (!q) return true;
  const baseHay = idx.familySearchHaystackById.get(family.familyId) || "";
  if (baseHay.includes(q)) return true;
  const tf = taxFamilies && Object.hasOwn(taxFamilies, family.familyId) ? taxFamilies[family.familyId] : undefined;
  if (!tf) return false;
  return `${tf.name || ""} ${tf.shortTag || ""}`.toLowerCase().includes(q);
}

/** Find the specific catalog model that best matches the user's query within a family */
export function findMatchedModelInFamily(
  familyId: string,
  query: string,
  idx: AtlasIndexes,
): CatalogRow | null {
  const q = (query || "").trim().toLowerCase();
  if (!q) return null;
  const models = idx.modelsByFamilyId.get(familyId) || [];
  const exact = models.find((m) => m.model.toLowerCase() === q || m.slug.toLowerCase() === q);
  if (exact) return exact;
  return models.find((m) => m.model.toLowerCase().includes(q) || m.slug.toLowerCase().includes(q)) || null;
}

/** Collect direct node papers and mechanism background papers separately */
export function getNodePapersSplit(
  node: DiagramNode,
  idx: AtlasIndexes,
): { directPapers: AtlasPaper[]; backgroundPapers: AtlasPaper[] } {
  const directSet = new Set<string>();
  const directPapers: AtlasPaper[] = [];
  for (const pid of node.paperIds || []) {
    if (directSet.has(pid)) continue;
    const p = idx.paperById.get(pid);
    if (p) {
      directSet.add(pid);
      directPapers.push(p);
    }
  }
  const bgSet = new Set<string>();
  const backgroundPapers: AtlasPaper[] = [];
  if (node.mechanismId) {
    const m = idx.mechById.get(node.mechanismId);
    if (m) {
      for (const pid of m.paperIds) {
        if (directSet.has(pid) || bgSet.has(pid)) continue;
        const p = idx.paperById.get(pid);
        if (p) {
          bgSet.add(pid);
          backgroundPapers.push(p);
        }
      }
    }
  }
  return { directPapers, backgroundPapers };
}

/** Collect all papers relevant to a specific diagram node (node direct papers + mechanism papers) */
export function getNodePapers(node: DiagramNode, idx: AtlasIndexes): AtlasPaper[] {
  const { directPapers, backgroundPapers } = getNodePapersSplit(node, idx);
  return [...directPapers, ...backgroundPapers];
}

export interface FamilyComparison {
  left: AtlasFamily;
  right: AtlasFamily;
  sharedMechanisms: AtlasMechanism[];
  leftOnlyMechanisms: AtlasMechanism[];
  rightOnlyMechanisms: AtlasMechanism[];
  sharedCorePapers: AtlasPaper[];
  sharedFoundationalPapers: AtlasPaper[];
  sharedPapers: AtlasPaper[];
}

export function compareAtlasFamilies(
  leftId: string,
  rightId: string,
  idx: AtlasIndexes,
): FamilyComparison | null {
  const left = idx.familyById.get(leftId);
  const right = idx.familyById.get(rightId);
  if (!left || !right) return null;

  const leftM = new Set(left.mechanismIds);
  const rightM = new Set(right.mechanismIds);
  const sharedMechanisms: AtlasMechanism[] = [];
  const leftOnlyMechanisms: AtlasMechanism[] = [];
  const rightOnlyMechanisms: AtlasMechanism[] = [];

  for (const mid of left.mechanismIds) {
    const m = idx.mechById.get(mid);
    if (!m) continue;
    if (rightM.has(mid)) sharedMechanisms.push(m);
    else leftOnlyMechanisms.push(m);
  }
  for (const mid of right.mechanismIds) {
    if (leftM.has(mid)) continue;
    const m = idx.mechById.get(mid);
    if (m) rightOnlyMechanisms.push(m);
  }

  const leftDirect = new Set<string>(left.paperIds);
  const rightDirect = new Set<string>(right.paperIds);
  const sharedCorePapers: AtlasPaper[] = [];
  for (const pid of leftDirect) {
    if (rightDirect.has(pid)) {
      const p = idx.paperById.get(pid);
      if (p) sharedCorePapers.push(p);
    }
  }
  sharedCorePapers.sort(
    (a, b) => b.year - a.year || (b.month || 0) - (a.month || 0) || a.shortTitle.localeCompare(b.shortTitle),
  );

  const collectPids = (f: AtlasFamily): Set<string> => {
    const s = new Set<string>(f.paperIds);
    for (const mid of f.mechanismIds) {
      const m = idx.mechById.get(mid);
      if (m) for (const pid of m.paperIds) s.add(pid);
    }
    return s;
  };
  const lp = collectPids(left);
  const rp = collectPids(right);
  const sharedPapers: AtlasPaper[] = [];
  const sharedFoundationalPapers: AtlasPaper[] = [];
  for (const pid of lp) {
    if (rp.has(pid)) {
      const p = idx.paperById.get(pid);
      if (p) {
        sharedPapers.push(p);
        if (p.kind !== "model_report") sharedFoundationalPapers.push(p);
      }
    }
  }
  sharedPapers.sort(
    (a, b) => b.year - a.year || (b.month || 0) - (a.month || 0) || a.shortTitle.localeCompare(b.shortTitle),
  );
  sharedFoundationalPapers.sort(
    (a, b) => b.year - a.year || (b.month || 0) - (a.month || 0) || a.shortTitle.localeCompare(b.shortTitle),
  );

  return {
    left,
    right,
    sharedMechanisms,
    leftOnlyMechanisms,
    rightOnlyMechanisms,
    sharedCorePapers,
    sharedFoundationalPapers,
    sharedPapers,
  };
}

export interface PaperFilterOpts {
  query?: string;
  category?: AtlasCategoryId | "all";
  kind?: AtlasPaperKind | "all";
  yearBucket?: "all" | "2026" | "2025" | "2024" | "classic";
}

export function filterAtlasPapers(
  papers: AtlasPaper[],
  idx: AtlasIndexes,
  opts: PaperFilterOpts,
): AtlasPaper[] {
  const q = (opts.query || "").trim().toLowerCase();
  return papers
    .filter((p) => {
      if (opts.category && opts.category !== "all" && p.category !== opts.category) return false;
      if (opts.kind && opts.kind !== "all" && p.kind !== opts.kind) return false;
      if (opts.yearBucket && opts.yearBucket !== "all") {
        if (opts.yearBucket === "classic" && p.year >= 2024) return false;
        if (opts.yearBucket === "2024" && p.year !== 2024) return false;
        if (opts.yearBucket === "2025" && p.year !== 2025) return false;
        if (opts.yearBucket === "2026" && p.year !== 2026) return false;
      }
      if (!q) return true;
      const hay = `${p.id} ${p.title} ${p.shortTitle} ${p.org} ${p.arxivId || ""} ${p.summaryKo} ${p.summaryEn} ${p.keyInsightKo} ${p.keyInsightEn}`.toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => {
      const fa = (idx.familiesByPaperId.get(a.id) || []).length;
      const fb = (idx.familiesByPaperId.get(b.id) || []).length;
      if (b.year !== a.year) return b.year - a.year;
      if ((b.month || 0) !== (a.month || 0)) return (b.month || 0) - (a.month || 0);
      return fb - fa || a.shortTitle.localeCompare(b.shortTitle);
    });
}

/** Build a beginner-friendly 2-step reading roadmap (core model papers -> foundational building-block papers) */
export function getFamilyPaperGuide(familyId: string, idx: AtlasIndexes): FamilyPaperGuide | null {
  const family = idx.familyById.get(familyId);
  if (!family) return null;

  const models = idx.modelsByFamilyId.get(familyId) || [];
  const primaryModel = models.find((m) => m.inf?.runnable) || models[0] || null;

  const coreSet = new Set<string>();
  const corePapers: AtlasPaper[] = [];
  for (const pid of family.paperIds) {
    if (coreSet.has(pid)) continue;
    const p = idx.paperById.get(pid);
    if (p) {
      coreSet.add(pid);
      corePapers.push(p);
    }
  }

  corePapers.sort(
    (a, b) => b.year - a.year || (b.month || 0) - (a.month || 0) || a.shortTitle.localeCompare(b.shortTitle),
  );

  const foundVia = new Map<string, Map<string, AtlasMechanism>>();
  const addFoundational = (pid: string, mech?: AtlasMechanism, allowModelReport = false) => {
    if (coreSet.has(pid)) return;
    const p = idx.paperById.get(pid);
    if (!p) return;
    // Do not pull unrelated other models' model_report tech reports into foundational reading
    if (!allowModelReport && p.kind === "model_report") return;
    let map = foundVia.get(pid);
    if (!map) {
      map = new Map<string, AtlasMechanism>();
      foundVia.set(pid, map);
    }
    if (mech) map.set(mech.id, mech);
  };

  for (const mid of family.mechanismIds) {
    const m = idx.mechById.get(mid);
    if (!m) continue;
    for (const pid of m.paperIds) addFoundational(pid, m, false);
  }
  for (const node of family.diagram.nodes) {
    const nodeMech = node.mechanismId ? idx.mechById.get(node.mechanismId) : undefined;
    for (const pid of node.paperIds || []) addFoundational(pid, nodeMech, true);
  }

  const foundationalPapers: FoundationalPaperRef[] = [];
  for (const [pid, mechMap] of foundVia) {
    const paper = idx.paperById.get(pid);
    if (!paper) continue;
    foundationalPapers.push({ paper, viaMechanisms: Array.from(mechMap.values()) });
  }
  foundationalPapers.sort((a, b) => {
    if (b.paper.year !== a.paper.year) return b.paper.year - a.paper.year;
    if ((b.paper.month || 0) !== (a.paper.month || 0)) return (b.paper.month || 0) - (a.paper.month || 0);
    const fa = (idx.directFamiliesByPaperId.get(a.paper.id) || []).length;
    const fb = (idx.directFamiliesByPaperId.get(b.paper.id) || []).length;
    return fb - fa || a.paper.shortTitle.localeCompare(b.paper.shortTitle);
  });

  // Reading paths: (1) fromBasics: oldest foundational -> core evolution, (2) latestFirst: latest model report -> key mechanics
  const coreChrono = [...corePapers].sort((a, b) => a.year - b.year || (a.month || 0) - (b.month || 0));
  const coreNewest = [...coreChrono].reverse();
  const keyFoundational = foundationalPapers
    .filter((ref) => ref.paper.kind === "foundational")
    .sort((a, b) => a.paper.year - b.paper.year)
    .slice(0, 3)
    .map((r) => r.paper);
  const fromBasics = [...keyFoundational.slice(0, 2), ...coreChrono].slice(0, 5);
  const latestFirst = [...coreNewest.slice(0, 3), ...keyFoundational.slice(-2).reverse()]
    .slice(0, 5)
    .sort((a, b) => b.year - a.year || (b.month || 0) - (a.month || 0) || a.shortTitle.localeCompare(b.shortTitle));

  return {
    family,
    models,
    primaryModel,
    corePapers,
    foundationalPapers,
    totalPaperCount: corePapers.length + foundationalPapers.length,
    readingPaths: { fromBasics, latestFirst },
    hint: Object.hasOwn(FAMILY_GUIDE_HINTS, familyId) ? FAMILY_GUIDE_HINTS[familyId] : undefined,
  };
}

/** Plain-language 1-question / 1-line intro for human readability (newcomers + experts) */
export interface FamilyPlainIntro {
  question: string;
  answer: string;
}

const CURATED_PLAIN_INTROS: Record<string, { ko: FamilyPlainIntro; en: FamilyPlainIntro }> = {
  deepseek_v4_mla_dsa: {
    ko: {
      question: "긴 대화에서 이전 내용을 모두 다시 읽는 메모리 비용을 어떻게 줄일까요?",
      answer: "이전 토큰 기억(KV 캐시)을 압축해 저장하고, 필요할 때 중요한 조각만 빠르게 찾아 읽는 초거대 전문가(MoE) 구조입니다.",
    },
    en: {
      question: "How do you keep a 1M-token conversation fast without blowing up KV memory?",
      answer: "Compress past token memory into a tiny latent cache and fetch only the most relevant fragments on demand.",
    },
  },
  qwen4_engram_moe: {
    ko: {
      question: "매번 무거운 연산을 돌리지 않고 긴 문맥과 상식 기억을 동시에 챙기는 방법은?",
      answer: "대부분의 층은 가벼운 선형 메모리로 처리하고, 자주 쓰는 지식은 별도 기억 테이블(Engram)에서 바로 꺼내 쓰는 하이브리드 구조입니다.",
    },
    en: {
      question: "How can a model handle long context and static facts without heavy compute every step?",
      answer: "Process 3 out of 4 layers with cheap linear recurrence and look up common knowledge directly from an O(1) memory table.",
    },
  },
  mistral5_nemochonk_moe: {
    ko: {
      question: "선형 어텐션의 속도 장점과 대형 MoE의 표현력을 지연 없이 합치는 방법은?",
      answer: "강화된 선형 상태 업데이트(GDP)와 어텐션 옆 병렬 전문가(LatentMoE)를 동시에 계산해 추론 대기 시간을 줄였습니다.",
    },
    en: {
      question: "How do you merge fast linear layers with large MoE capacity at low latency?",
      answer: "Pair expressive Gated DeltaProduct linear recurrence with parallel Shortcut LatentMoE blocks.",
    },
  },
  muse_glimmer_vlm: {
    ko: {
      question: "30B급 단일 GPU 크기에서 텍스트·이미지·긴 영상을 모두 빠르게 처리하려면?",
      answer: "대형 모델의 에이전트 능력을 30B 밀집 멀티모달 모델로 압축하고, 블록 단위 추측 디코딩(DFlash)으로 생성 속도를 끌어올렸습니다.",
    },
    en: {
      question: "How do you run fast text, image, and long-video agents on a single 30B dense VLM?",
      answer: "Distill frontier agent skills into a compact 30B multimodal backbone accelerated by DFlash block drafting.",
    },
  },
  ling_ring_hybrid_moe: {
    ko: {
      question: "500B~1T 초거대 모델을 1M 문맥에서 추론 비용 폭증 없이 돌리는 방법은?",
      answer: "전체 층의 대부분을 가벼운 선형 어텐션으로 바꾸고 소수 층에만 압축 어텐션을 배치해 초장문 효율을 극대화했습니다.",
    },
    en: {
      question: "How do 500B–1T models stay efficient across 1M-token agent contexts?",
      answer: "Replace most layers with linear attention and anchor long-range recall with sparse gated MLA layers.",
    },
  },
  qwen38_dense_gdn: {
    ko: {
      question: "소비자 GPU 한 장에서 긴 문맥이 느려지지 않는 밀집(Dense) 모델 구조는?",
      answer: "3개 선형 층과 1개 전역 어텐션 층을 번갈아 쌓아, 문맥이 길어져도 메모리와 속도 저하를 최소화합니다.",
    },
    en: {
      question: "How does a single-GPU dense model stay fast as context grows?",
      answer: "Interleave 3 linear memory layers per 1 global attention anchor to keep KV memory flat.",
    },
  },
  kimi_k31_kda_latent: {
    ko: {
      question: "조 단위(2.7T) 초거대 모델에서 활성 파라미터를 100B대로 묶으면서 성능을 뽑으려면?",
      answer: "선형·압축 어텐션 혼합에 층 간 잔차 정보(Attention Residuals)와 저차원 전문가(LatentMoE)를 결합했습니다.",
    },
    en: {
      question: "How do you scale to trillions of parameters while activating only ~100B per token?",
      answer: "Combine hybrid KDA/MLA attention with cross-layer Attention Residuals and Stable LatentMoE.",
    },
  },
  glm53_hybrid_mhc: {
    ko: {
      question: "초거대 모델 학습과 긴 에이전트 추론을 안정적으로 동시에 잡는 방법은?",
      answer: "압축 어텐션과 다중 잔차 경로(mHC)를 결합해 깊은 층에서도 정보 손실 없이 안정적으로 추론합니다.",
    },
    en: {
      question: "How do you keep very large MoE models stable during long agentic reasoning?",
      answer: "Pair compressed attention with manifold-constrained multi-stream residuals (mHC).",
    },
  },
  nemotron35_mamba2_moe: {
    ko: {
      question: "트랜스포머 어텐션을 상태 공간 모델(Mamba-2)로 대체하면 무엇이 좋아질까요?",
      answer: "길이가 길어져도 메모리가 일정한 Mamba-2 층에 소수 어텐션 앵커와 MoE를 섞어 초고속 장문 처리를 달성합니다.",
    },
    en: {
      question: "What happens when you replace most attention layers with Mamba-2 state spaces?",
      answer: "Constant-memory Mamba-2 layers handle throughput while sparse attention anchors preserve precision.",
    },
  },
  gemma4_swa_dense: {
    ko: {
      question: "로컬 PC에서 메모리 부족 없이 멀티모달(글·사진·소리)을 깔끔하게 돌리려면?",
      answer: "대부분의 층은 가까운 문맥만 보게(SWA) 하고 상위 층끼리 KV 기억을 공유해 VRAM 사용량을 크게 낮췄습니다.",
    },
    en: {
      question: "How can a local PC run text, vision, and audio without running out of VRAM?",
      answer: "Use local sliding-window attention in most layers and share KV caches across upper layers.",
    },
  },
  diffusion_llm_block: {
    ko: {
      question: "한 글자씩 차례대로 쓰는 대신 여러 단어를 한꺼번에 생성할 수 있을까요?",
      answer: "이미지 확산(Diffusion)처럼 블록 단위 토큰을 동시에 다듬어 출력하는 차세대 비자기회귀 언어 모델입니다.",
    },
    en: {
      question: "Can a language model generate whole blocks of words in parallel instead of one token at a time?",
      answer: "Block diffusion refines multiple tokens simultaneously like image diffusion, unlocking parallel decoding.",
    },
  },
  ocr_document_vlm: {
    ko: {
      question: "복잡한 PDF 표·수식·다단 문서를 가벼운 7~8B GPU에서 정확히 읽으려면?",
      answer: "문서 해상도에 맞춰 이미지를 유연하게 자르고, 읽기 순서대로 마크다운·수식을 복원하는 전용 문서 VLM입니다.",
    },
    en: {
      question: "How do compact 7–8B models parse complex PDF tables, equations, and layouts accurately?",
      answer: "Adaptive high-resolution vision encoding paired with reading-order structured token decoding.",
    },
  },
};

export function getFamilyPlainIntro(family: AtlasFamily, locale: Locale): FamilyPlainIntro {
  const curated = Object.hasOwn(CURATED_PLAIN_INTROS, family.familyId) ? CURATED_PLAIN_INTROS[family.familyId] : undefined;
  if (curated) return locale === "en" ? curated.en : curated.ko;
  if (locale === "en") {
    return {
      question: "What problem does this model architecture solve?",
      answer: family.diagram.captionEn || family.headlineEn,
    };
  }
  return {
    question: "이 모델 구조는 어떤 병목을 어떻게 해결할까요?",
    answer: family.diagram.captionKo || family.headlineKo,
  };
}

export interface ResolvedAtlasRowView {
  family: AtlasFamily;
  shortTag: string;
  plainIntro: FamilyPlainIntro;
  isVariantOverride: boolean;
}

/** Resolve variant-specific 2D Atlas topology, specs, intro, and shortTag when a selected model
 *  differs structurally from the family default (e.g. Inkling-2-Small non-looped 48L 384E, Dory2.0-4B GDN Dense Loop). */
export function resolveAtlasFamilyForRow(
  family: AtlasFamily,
  row: CatalogRow | null,
  locale: Locale,
  defaultShortTag?: string,
): ResolvedAtlasRowView {
  const baseTag = defaultShortTag || family.familyId;
  const baseIntro = getFamilyPlainIntro(family, locale);
  if (!row) {
    return { family, shortTag: baseTag, plainIntro: baseIntro, isVariantOverride: false };
  }
  const mechs = row.arch?.mechanisms || [];

  // Variant 1: Inkling-2-Small (48 physical non-looped layers, 40 SWA + 8 Full GQA 48/8, AttnRes 6L/blk, 384E Top-8 +0S, 594B-A17B, BF16 head / MXFP4·FP8 body)
  if (family.familyId === "inkling2_looped_moe" && !mechs.includes("looped_depth")) {
    const smallGb = typeof row.orig_gb === "number" && row.orig_gb > 0 ? `${row.orig_gb.toFixed(1)} GB` : "393.5 GB";
    const variantFamily: AtlasFamily = {
      ...family,
      headlineKo: `Inkling-2-Small — 비루프 48물리층 (40 SWA + 8 Full GQA · AttnRes) · 384E Top-8 +0S MoE (594B-A17B · 카탈로그 ${smallGb})`,
      headlineEn: `Inkling-2-Small — Non-Looped 48 Physical Layers (40 SWA + 8 Full GQA · AttnRes) · 384E Top-8 +0S MoE (594B-A17B · Catalog ${smallGb})`,
      mechanismIds: family.mechanismIds.filter((m) => m !== "looped_depth"),
      specs: {
        attnPattern: "48 Physical Layers (40 SWA w=1024 + 8 Full GQA 48/8 · AttnRes 6L/blk · Non-Looped)",
        ffnPattern: `384E Top-8 Sparse MoE (+0 Shared · 594B Total · 17B Active · BF16 Head / Catalog ${smallGb} MXFP4·FP8)`,
        kvTrait: "40/48 Local SWA + 8 Full GQA Anchors · 1M Context",
        posEncoding: "RoPE + AttnRes + Native Vision (1M Context · Non-Looped)",
      },
      diagram: {
        captionKo:
          `Inkling-2-Mini(24물리층·L6–17 3×루프·128E)와 달리 48물리층 전체를 독립 가중치로 구성하고 384E Top-8 MoE(공유 0개 · 594B-A17B · unembed BF16 · HF 설정·전 샤드 헤더 구조 확인 / 카탈로그 보관 용량 ${smallGb})로 확장한 비루프 VLM입니다.`,
        captionEn:
          `Unlike Inkling-2-Mini (24L with 3× loop on L6–17 and 128E), Inkling-2-Small uses 48 distinct physical layers (40 SWA + 8 Full GQA, AttnRes) and 384E Top-8 MoE (0 shared, 594B-A17B, BF16 unembed; layer/head structure verified from HF config & shard headers; catalog-listed size ${smallGb}).`,
        nodes: [
          {
            id: "in",
            kind: "input",
            col: 0,
            row: 0,
            labelKo: "1M 멀티모달 입력",
            labelEn: "1M Multimodal Input",
            subKo: "텍스트 + 네이티브 비전 VLM",
            subEn: "Text + Native Vision VLM",
            badge: "INPUT",
            paperIds: [],
          },
          {
            id: "swa",
            kind: "attn",
            col: 1,
            row: 0,
            labelKo: "48물리층 SWA + GQA",
            labelEn: "48L Physical SWA + GQA",
            subKo: "40 SWA (창 1,024) + 8 Full (48/8) · AttnRes · 비루프",
            subEn: "40 SWA (w=1,024) + 8 Full (48/8) · AttnRes · non-looped",
            badge: "48L NON-LOOP",
            mechanismId: "swa_sinks",
            paperIds: [],
          },
          {
            id: "moe",
            kind: "moe",
            col: 2,
            row: 0,
            labelKo: "384E Top-8 Sparse MoE",
            labelEn: "384E Top-8 Sparse MoE",
            subKo: "594B 총량 · 17B 활성 · 공유 0개 (n_shared=0)",
            subEn: "594B total · 17B active · 0 shared (n_shared=0)",
            badge: "384E +0S",
            mechanismId: "fine_moe",
            paperIds: [],
          },
          {
            id: "head",
            kind: "head",
            col: 3,
            row: 0,
            labelKo: "BF16 출력 헤드 (본체 MXFP4/FP8)",
            labelEn: "BF16 Output Head (MXFP4/FP8 Body)",
            subKo: `실측 unembed BF16 · 카탈로그 ${smallGb} ModelOpt`,
            subEn: `Observed BF16 unembed · Catalog ${smallGb} ModelOpt`,
            badge: "BF16 HEAD",
            paperIds: [],
          },
        ],
        edges: [
          { from: "in", to: "swa" },
          { from: "swa", to: "moe", label: "48L" },
          { from: "moe", to: "head" },
        ],
      },
    };
    return {
      family: variantFamily,
      shortTag: "48L 384E Non-Looped MoE",
      plainIntro:
        locale === "en"
          ? {
              question: "What changes when you scale physical depth and experts without weight-tying loops?",
              answer:
                `Uses 48 distinct physical layers (40 SWA + 8 Full GQA, AttnRes) and 384E Top-8 Sparse MoE (+0 shared, 594B-A17B, BF16 unembed head / catalog ${smallGb} MXFP4·FP8 checkpoint) with zero looped layer reuse.`,
            }
          : {
              question: "루프 반복 없이 물리 층수와 전문가를 직접 키우면 어떤 장점이 있을까요?",
              answer:
                `물리 48층(40 SWA + 8 Full GQA · AttnRes) 전체를 독립 가중치로 두고 384E Top-8 MoE(공유 0개 · 594B-A17B · BF16 출력 헤드 / 카탈로그 ${smallGb} MXFP4·FP8)로 확장한 비루프 VLM입니다.`,
            },
      isVariantOverride: true,
    };
  }

  // Variant 2: Nemotron-Labs Dory2.0-4B & CHiPS Abliterated (52L GDN Linear + 1~4x Elastic Loop Dense 4.1B, 256K, dynamic row orig_gb/prec)
  if (family.familyId === "nemotron35_mamba2_moe" && !row.inf.is_moe && mechs.includes("looped_depth")) {
    const gbText = typeof row.orig_gb === "number" && row.orig_gb > 0 ? `${row.orig_gb.toFixed(2)} GB` : "8.25 GB";
    const precShort = (row.prec || "BF16").split("(")[0].trim();
    const modelTitle = row.model.replace(/^NVIDIA\s+/i, "");
    const variantFamily: AtlasFamily = {
      ...family,
      headlineKo: `${modelTitle} — 52L GDN 선형 + 1~4× 탄력 루프 Dense (4.1B · 256K · 카탈로그 ${precShort} ${gbText})`,
      headlineEn: `${modelTitle} — 52L GDN Linear + 1–4× Elastic Looped Dense (4.1B · 256K · Catalog ${precShort} ${gbText})`,
      mechanismIds: ["gdn", "gqa", "looped_depth"],
      specs: {
        attnPattern: "52 Physical Layers (23 GDN Linear + 6 Full Attn + 23 MLP · 1–4× Loop → 52/76/100/124 passes)",
        ffnPattern: "Dense 4.1B (23 Dense FFN + 29 NoFFN · 0 Routed Experts · No Mamba-2)",
        kvTrait: `O(1) GDN Linear State + 6 Full-Attn Anchors (256K Context · Catalog ${precShort} ${gbText})`,
        posEncoding: "RoPE (256K Context · 14 Prelude + 24×[1–4] Loop + 14 Coda = 52/76/100/124L)",
      },
      diagram: {
        captionKo:
          `대형 Nemotron 3.5(Mamba-2·LatentMoE 120B~550B)와 달리, 52물리층(입력 14 + 반복 코어 24 + 출력 14)의 GDN 선형·전역 어텐션과 1~4× 탄력 루프(통과 층수 52/76/100/124)를 결합한 4.1B Dense(카탈로그 ${precShort} ${gbText} · 256K) 모델입니다.`,
        captionEn:
          `Unlike flagship Nemotron 3.5 (Mamba-2/LatentMoE 120B–550B), ${modelTitle} is a 4.1B Dense model (catalog ${precShort} ${gbText}, 256K) combining 52 physical layers (14 prelude + 24 looped core + 14 coda; 52/76/100/124 passes) of GDN linear mixers and full attention with 1–4× Elastic Latent Recurrence.`,
        nodes: [
          {
            id: "in",
            kind: "input",
            col: 0,
            row: 0,
            labelKo: "256K 텍스트 입력",
            labelEn: "256K Text Input",
            subKo: "입력 14층 프렐류드 · Dense 4.1B",
            subEn: "14L prelude · Dense 4.1B",
            badge: "256K IN",
            paperIds: [],
          },
          {
            id: "gdn",
            kind: "mixer",
            col: 1,
            row: 0,
            labelKo: "GDN 선형 + 전역 어텐션",
            labelEn: "GDN Linear + Full Attn",
            subKo: "선형 23층 · 전역 6층 (Mamba-2 미사용)",
            subEn: "23 GDN linear + 6 full attn (no Mamba-2)",
            badge: "GDN + ATTN",
            mechanismId: "gdn",
            paperIds: [],
          },
          {
            id: "loop",
            kind: "residual",
            col: 2,
            row: 0,
            labelKo: "1~4× 탄력 루프 코어",
            labelEn: "1–4× Elastic Loop Core",
            subKo: "중간 24층 1~4회 반복 (14+24n+14 = 52/76/100/124층)",
            subEn: "Middle 24L × 1–4 passes (14+24n+14 = 52/76/100/124L)",
            badge: "1–4× (52–124L)",
            mechanismId: "looped_depth",
            loopBadge: "×1–4 Loop",
            paperIds: [],
          },
          {
            id: "dense",
            kind: "dense",
            col: 3,
            row: 0,
            labelKo: "Dense FFN (23L)",
            labelEn: "Dense FFN (23L)",
            subKo: "라우팅 MoE 0개 · 출력 14층 코다",
            subEn: "0 routed experts · 14L coda",
            badge: "DENSE 4.1B",
            paperIds: [],
          },
          {
            id: "head",
            kind: "head",
            col: 4,
            row: 0,
            labelKo: `로컬 ${precShort} 출력 헤드`,
            labelEn: `Local ${precShort} Output Head`,
            subKo: `카탈로그 ${gbText} 단일 GPU 상주 (MTP 없음)`,
            subEn: `Catalog ${gbText} single-GPU resident (no MTP)`,
            badge: gbText,
            paperIds: [],
          },
        ],
        edges: [
          { from: "in", to: "gdn" },
          { from: "gdn", to: "loop", label: "24L 코어" },
          { from: "loop", to: "loop", label: "1–4×", style: "loop" },
          { from: "loop", to: "dense" },
          { from: "dense", to: "head" },
        ],
      },
    };
    return {
      family: variantFamily,
      shortTag: "GDN + 1~4× Looped Dense",
      plainIntro:
        locale === "en"
          ? {
              question: "How can a compact 4.1B Dense model scale deep reasoning without MoE experts?",
              answer:
                `Pairs 52 physical layers (14 prelude + 24 looped core + 14 coda → 52/76/100/124 passes) of GDN linear mixers and full attention with 1–4× Elastic Latent Recurrence (256K, Dense 4.1B, catalog ${precShort} ${gbText}, no Mamba-2 or LatentMoE).`,
            }
          : {
              question: "4B 초경량 Dense 모델이 MoE 없이 깊은 추론 성능을 내려면 어떻게 해야 할까요?",
              answer:
                `52물리층(입력 14 + 반복 코어 24 + 출력 14 → 52/76/100/124 통과층)에 GDN 선형 믹서와 1~4× 탄력 루프(Elastic Latent Recurrence)를 결합한 4.1B Dense 모델입니다(카탈로그 ${precShort} ${gbText} · 256K · Mamba-2/LatentMoE 미사용).`,
            },
      isVariantOverride: true,
    };
  }

  // Only append 'L' to numeric or pure-digit layer values; preserve descriptive layer strings intact
  const formatRowLayers = (layers: number | string | null | undefined): string => {
    if (typeof layers === "number" && Number.isFinite(layers) && layers > 0) return `${layers}L`;
    if (typeof layers === "string") {
      const trimmed = layers.trim();
      if (!trimmed) return "";
      return /^\d+$/.test(trimmed) ? `${trimmed}L` : trimmed;
    }
    return "";
  };

  // Scope mechanisms, specs, captions, and diagram nodes strictly to the selected row (zero sibling-only leakage!)
  const effectiveMechanismIds = family.mechanismIds.filter((mid) => rowHasMechanism(row, family, mid));
  const isRiver1Base = row.id === "1_323";
  const isAgnes31 = row.id === "1_325" || row.id === "1_326";
  const isXing41 = row.id === "1_327";
  const isMagi2 = row.id === "1_331";
  const isFrontierPureMla =
    family.familyId === "frontier_moe_1m" &&
    effectiveMechanismIds.includes("mla") &&
    !effectiveMechanismIds.includes("gqa") &&
    !effectiveMechanismIds.includes("swa_sinks");
  const isFrontierMlaSwa =
    family.familyId === "frontier_moe_1m" &&
    effectiveMechanismIds.includes("mla") &&
    effectiveMechanismIds.includes("swa_sinks") &&
    !effectiveMechanismIds.includes("gqa");
  const isFrontierGqa =
    family.familyId === "frontier_moe_1m" &&
    effectiveMechanismIds.includes("gqa") &&
    !effectiveMechanismIds.includes("mla") &&
    !effectiveMechanismIds.includes("dsa_csa");
  const isGlmGqaOnly =
    family.familyId === "glm53_hybrid_mhc" &&
    effectiveMechanismIds.includes("gqa") &&
    !effectiveMechanismIds.includes("mla") &&
    !effectiveMechanismIds.includes("kda");
  const isGlmNonKdaMla =
    family.familyId === "glm53_hybrid_mhc" &&
    effectiveMechanismIds.includes("mla") &&
    !effectiveMechanismIds.includes("kda");
  const isGlmKdaNonLoop =
    family.familyId === "glm53_hybrid_mhc" &&
    effectiveMechanismIds.includes("kda") &&
    !effectiveMechanismIds.includes("looped_depth");
  const isNemotronStdMoe =
    family.familyId === "nemotron35_mamba2_moe" &&
    row.inf.is_moe &&
    !effectiveMechanismIds.includes("latent_moe");
  const isMathProverVariant = family.familyId === "math_formal_prover";
  const isDeepseekV32NoDsa =
    family.familyId === "deepseek_v32_mla" && !effectiveMechanismIds.includes("dsa_csa");
  const isCompactBitnet =
    family.familyId === "ternary_dense" && (row.inf.params_b || 0) > 0 && (row.inf.params_b || 0) < 10;
  const hasExplicitNoMtp = row.inf?.has_mtp === false;
  const hasNonVlmInputMismatch =
    isAtlasTextOnlyLlmRow(row) &&
    family.diagram.nodes.some(
      (n) => n.kind === "input" && ATLAS_VIS_INPUT_RE.test(`${n.labelKo} ${n.labelEn} ${n.subKo} ${n.subEn}`),
    );
  const isVisionGeoVariant = family.familyId === "vision_geo_foundation";
  const isRoboticsVlaVariant = family.familyId === "robotics_vla";
  const isBioGenomicsVariant = family.familyId === "bio_genomics_struct";
  const isAudioOmniVariant = family.familyId === "audio_omni";
  const isAudioAsrTtsVariant = family.familyId === "audio_asr_tts";
  const isInklingMiniMxfp4 = family.familyId === "inkling2_looped_moe" && row.inf?.max_native === "mxfp4";
  const isAmazonErgoFixedSt =
    family.familyId === "amazon_ergo_moe" && row.inf?.fixed_quant?.fmt === "safetensors_fixed";

  // Format-based drafter reachability check (lightweight, zero engine.ts import to preserve chunk split)
  const unreachableDrafters: string[] = [];
  if (family.familyId === "qwen4_engram_moe") {
    const fqFmt = row.inf?.fixed_quant?.fmt || "";
    const maxN = row.inf?.max_native || "";
    const hasFp8OrNvfp4 = fqFmt
      ? fqFmt === "fp8" || fqFmt === "nvfp4" || fqFmt === "nvfp4_only"
      : !["gguf_q8", "gguf_q6", "gguf_q5", "gguf_q4"].includes(maxN);
    if (!hasFp8OrNvfp4) unreachableDrafters.push("dmtp");
  } else if (family.familyId === "nemotron35_mamba2_moe") {
    if (row.inf?.fixed_quant?.fmt === "nvfp4_only") unreachableDrafters.push("lilicorr");
  }

  const hasNodeMismatch = family.diagram.nodes.some(
    (n) => Boolean(n.mechanismId && !effectiveMechanismIds.includes(n.mechanismId)),
  );

  if (
    effectiveMechanismIds.length !== family.mechanismIds.length ||
    isRiver1Base ||
    isAgnes31 ||
    isXing41 ||
    isMagi2 ||
    isFrontierPureMla ||
    isFrontierMlaSwa ||
    isFrontierGqa ||
    isGlmGqaOnly ||
    isGlmNonKdaMla ||
    isGlmKdaNonLoop ||
    isNemotronStdMoe ||
    isMathProverVariant ||
    isDeepseekV32NoDsa ||
    isCompactBitnet ||
    isVisionGeoVariant ||
    isRoboticsVlaVariant ||
    isBioGenomicsVariant ||
    isAudioOmniVariant ||
    isAudioAsrTtsVariant ||
    isInklingMiniMxfp4 ||
    isAmazonErgoFixedSt ||
    hasExplicitNoMtp ||
    hasNonVlmInputMismatch ||
    unreachableDrafters.length > 0 ||
    hasNodeMismatch
  ) {
    const precShort = (row.prec || "").split("(")[0].trim();
    const rowExpertSummary = row.arch?.experts || row.sub || "";
    const rowLayersText = formatRowLayers(row.arch?.layers);
    const rowCtxText = row.arch?.ctxK ? `${row.arch.ctxK}K ctx` : "";
    // Preserve catalog provenance on summary precision so it never conflicts with X-Ray observed headers
    const rowSpecPartsKo = [rowLayersText, rowExpertSummary, rowCtxText, precShort ? `카탈로그 ${precShort}` : ""]
      .filter(Boolean)
      .join(" · ");
    const rowSpecPartsEn = [rowLayersText, rowExpertSummary, rowCtxText, precShort ? `Catalog ${precShort}` : ""]
      .filter(Boolean)
      .join(" · ");

    let scopedFamily: AtlasFamily = {
      ...family,
      headlineKo: `${row.model} — ${rowSpecPartsKo || family.headlineKo}`,
      headlineEn: `${row.model} — ${rowSpecPartsEn || family.headlineEn}`,
      mechanismIds: effectiveMechanismIds,
      specs: { ...family.specs },
      diagram: {
        ...family.diagram,
        nodes: family.diagram.nodes.map((n) => ({ ...n })),
      },
    };
    let shortTagOut = baseTag;
    let isOverride = false;

    if (isRiver1Base) {
      shortTagOut = "SWA + Projected MLA + 235B Engram";
      isOverride = true;
      scopedFamily.specs.attnPattern =
        "62L Hybrid: 46 Local SWA (w=2048) + 16 Projected Global MLA (every 4th + final layer · No GQA)";
      scopedFamily.specs.ffnPattern =
        "1,536 Routed Experts (Top-16) + 2 Shared Experts + L1/L30 235B Engram Host-RAM Table + mHC";
      scopedFamily.specs.kvTrait = `Local SWA Window (46L) + Projected MLA Latent KV (16L · ${rowCtxText || "1024K ctx"})`;
      scopedFamily.specs.posEncoding = `Decoupled RoPE (${rowCtxText || "1024K ctx"})`;
      scopedFamily.diagram.captionKo =
        "River-1-Base(2.66T-A52.8B)는 46층 로컬 SWA(w=2048)와 16층 Projected Global MLA, 1,536E(Top-16)+2공유 MoE, L1·L30 235B Engram(CPU RAM 오프로드), mHC 잔차를 결합한 순수 Base 모델입니다.";
      scopedFamily.diagram.captionEn =
        "River-1-Base (2.66T-A52.8B) pairs 46 Local SWA (w=2048) layers with 16 Projected Global MLA layers, 1,536E Top-16 + 2 shared experts, 235B L1/L30 CPU-offloaded Engram tables, and mHC residuals.";
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
        n.id === "attn"
          ? {
              ...n,
              labelKo: "46 Local SWA + 16 Global MLA",
              labelEn: "46 Local SWA + 16 Global MLA",
              subKo: "로컬 창(w=2048) + 매 4층/최종층 Projected MLA",
              subEn: "Local window (w=2048) + every-4th/final Projected MLA",
              badge: "SWA + MLA",
              mechanismId: "swa_sinks",
              paperIds: ["river1_base_2026"],
            }
          : n.id === "moe"
            ? {
                ...n,
                labelKo: "1,536E MoE + 235B Engram",
                labelEn: "1,536E MoE + 235B Engram",
                subKo: "Top-16 + 2공유 · L1/L30 235B 호스트 RAM 테이블",
                subEn: "Top-16 + 2 shared · L1/L30 235B host-RAM table",
                badge: "1536E+ENGRAM",
                mechanismId: "fine_moe",
                paperIds: ["river1_base_2026", "engram_2026"],
              }
            : n,
      );
    } else if (isAgnes31) {
      const isPro = row.id === "1_325";
      shortTagOut = isPro ? "GDN+Sparse + 51B n-gram" : "GDN+Sparse + 20B n-gram";
      isOverride = true;
      scopedFamily.specs.attnPattern = isPro
        ? "56L Hybrid Gated DeltaNet (GDN) + Sparse Attention (1M Multimodal)"
        : "48L Hybrid Gated DeltaNet (GDN) + Sparse Attention (1M Multimodal)";
      scopedFamily.specs.ffnPattern = isPro
        ? "147B Backbone MoE (512E Top-10 + 1 Shared · 8.3B Active) + 51B Host-RAM n-gram Table"
        : "42B Backbone MoE (4.4B Active) + 20B Host-RAM n-gram Table + 0.9B MTP";
      scopedFamily.specs.kvTrait = `Linear GDN State + Sparse Attention KV + Host-RAM n-gram (${rowCtxText || "1024K ctx"})`;
      scopedFamily.diagram.captionKo = isPro
        ? "Agnes-3.1-Pro(198B-A8.3B)는 56층 GDN+Sparse 512E MoE 백본(147B)에 호스트 RAM 오프로드용 51B n-gram 룩업 테이블과 비전 인코더를 결합했습니다."
        : "Agnes-3.1-Flash(63.6B-A4.4B)는 48층 GDN+Sparse MoE 백본(42B)에 호스트 RAM 오프로드용 20B n-gram 룩업 테이블과 MTP·비전을 결합했습니다.";
      scopedFamily.diagram.captionEn = isPro
        ? "Agnes-3.1-Pro (198B-A8.3B) pairs a 56L GDN+Sparse 512E MoE backbone (147B) with a 51B host-RAM n-gram lookup table and vision encoder."
        : "Agnes-3.1-Flash (63.6B-A4.4B) pairs a 48L GDN+Sparse MoE backbone (42B) with a 20B host-RAM n-gram lookup table, MTP, and vision encoder.";
    } else if (isXing41) {
      shortTagOut = "MLA+DSA + IndexShare MoE";
      isOverride = true;
      scopedFamily.specs.attnPattern =
        "45L Wide-and-Shallow (d=4096) · MLA + DSA + 4-Layer IndexShare (1M Context)";
      scopedFamily.specs.ffnPattern = "286B-A17B Fine-Grained Sparse MoE (Apache-2.0)";
      scopedFamily.specs.kvTrait = `MLA Low-Rank KV + 4-Layer Shared DSA Indexer (${rowCtxText || "1024K ctx"})`;
      scopedFamily.diagram.captionKo =
        "Xing4.1-Flash(286B-A17B)는 45층 광폭 저심도(d=4096) 백본에 MLA와 DSA를 결합하고 4개 층마다 희소 인덱서를 공유(IndexShare)해 1M 장문맥 효율을 높였습니다.";
      scopedFamily.diagram.captionEn =
        "Xing4.1-Flash (286B-A17B) runs a 45L wide-and-shallow (d=4096) MLA+DSA backbone sharing sparse indexers across 4-layer groups (IndexShare) for 1M context.";
    } else if (isMagi2) {
      shortTagOut = "482B AV DiT MoE";
      isOverride = true;
      scopedFamily.specs.attnPattern = "40L Full-Attention Joint Stereo Audio-Video DiT";
      scopedFamily.specs.ffnPattern = "482B-A27B Sparse MoE DiT + MAGI-2-TurboVAED (540p/720p + 44.1 kHz Stereo)";
      scopedFamily.diagram.captionKo =
        "MAGI-2(482B-A27B)는 40층 풀 어텐션 Sparse MoE DiT 백본으로 540p/720p 영상과 44.1 kHz 스테레오 오디오를 단일 패스로 동시 생성합니다.";
      scopedFamily.diagram.captionEn =
        "MAGI-2 (482B-A27B) uses a 40L full-attention Sparse MoE DiT backbone to synthesize 540p/720p video and 44.1 kHz stereo audio jointly.";
    } else if (isFrontierPureMla) {
      const hasDsa = effectiveMechanismIds.includes("dsa_csa");
      shortTagOut = hasDsa ? "MLA + DSA MoE" : "100% MLA MoE";
      isOverride = true;
      scopedFamily.specs.attnPattern = hasDsa
        ? "MLA + Sparse Indexer (DSA) — Low-Rank KV (No GQA/SWA)"
        : "100% Multi-Head Latent Attention (MLA) — Low-Rank KV (No GQA/SWA)";
      scopedFamily.specs.ffnPattern = rowExpertSummary || scopedFamily.specs.ffnPattern;
      scopedFamily.specs.kvTrait = hasDsa
        ? `MLA Low-Rank + DSA Sparse KV (${rowCtxText || "128K–1M ctx"} · No GQA/SWA)`
        : `100% MLA Low-Rank Compressed KV (${rowCtxText || "128K–256K ctx"} · No GQA/SWA)`;
      if (rowCtxText) scopedFamily.specs.posEncoding = `Decoupled RoPE (${rowCtxText})`;
      scopedFamily.diagram.captionKo = hasDsa
        ? `${row.model}은(는) GQA/SWA 없이 전층 MLA 저랭크 KV 압축과 DSA 희소 인덱서를 사용하는 대형 Sparse MoE 판본입니다(${rowCtxText || "장문맥"}).`
        : `${row.model}은(는) GQA/SWA 없이 100% Multi-Head Latent Attention(MLA) 저랭크 KV 압축을 사용하는 대형 Sparse MoE 판본입니다(${rowCtxText || "장문맥"}).`;
      scopedFamily.diagram.captionEn = hasDsa
        ? `${row.model} pairs full-depth MLA low-rank KV compression with DSA sparse indexing on a large Sparse MoE backbone without GQA or SWA (${rowCtxText || "long context"}).`
        : `${row.model} uses 100% Multi-Head Latent Attention (MLA) low-rank KV compression on a large Sparse MoE backbone without GQA or SWA (${rowCtxText || "long context"}).`;
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
        n.id === "attn"
          ? {
              ...n,
              labelKo: hasDsa ? "MLA + 희소 인덱서 (DSA)" : "저랭크 어텐션 (100% MLA)",
              labelEn: hasDsa ? "MLA + Sparse Indexer (DSA)" : "100% Multi-Head Latent Attn (MLA)",
              subKo: hasDsa ? "저랭크 KV 압축 + 희소 인덱서" : "100% KV 저랭크 압축 (GQA/SWA 미사용)",
              subEn: hasDsa ? "Low-rank KV compression + sparse indexer" : "100% low-rank KV compression (no GQA/SWA)",
              badge: hasDsa ? "MLA + DSA" : "100% MLA",
              mechanismId: hasDsa ? "dsa_csa" : "mla",
              paperIds: [],
            }
          : n,
      );
    } else if (isFrontierMlaSwa) {
      const hasDsa = effectiveMechanismIds.includes("dsa_csa");
      const isErnieCompressed = row.id === "1_34" && effectiveMechanismIds.includes("latent_moe");
      shortTagOut = isErnieCompressed
        ? "MLA+DSA + Compressed MoE"
        : hasDsa
          ? "MLA+DSA + SWA MoE"
          : "MLA + SWA MoE";
      isOverride = true;
      scopedFamily.specs.attnPattern = isErnieCompressed
        ? `${rowLayersText || "43L"} Compressed Attn (37L) + MLA+DSA (6L) — No GQA`
        : hasDsa
          ? `${rowLayersText ? `${rowLayersText} ` : ""}MLA + Sparse Indexer (DSA) + Sliding Window (No GQA)`
          : `${rowLayersText ? `${rowLayersText} ` : ""}MLA + Sliding Window Hybrid (No GQA)`;
      scopedFamily.specs.ffnPattern = rowExpertSummary || scopedFamily.specs.ffnPattern;
      scopedFamily.specs.kvTrait = isErnieCompressed
        ? `Compressed-Attn KV + MLA/DSA Sparse KV (${rowCtxText || "1024K ctx"} · No GQA)`
        : hasDsa
          ? `MLA/DSA Latent Sparse KV + Local SWA Window (${rowCtxText || "1024K ctx"} · No GQA)`
          : `MLA Latent KV + Local SWA Window (${rowCtxText || "1024K ctx"} · No GQA/DSA)`;
      if (rowCtxText) scopedFamily.specs.posEncoding = `Decoupled RoPE (${rowCtxText})`;
      scopedFamily.diagram.captionKo = isErnieCompressed
        ? `${row.model}은(는) 37층 압축 어텐션(Compressed Attn)과 6층 MLA+DSA 및 LatentMoE를 결합한 판본입니다(GQA 미사용 · ${rowCtxText || "1024K"}).`
        : hasDsa
          ? `${row.model}은(는) MLA+DSA 저랭크 희소 어텐션과 로컬 SWA를 결합한 대형 Sparse MoE 판본입니다(GQA 미사용 · ${rowCtxText || "1024K"}).`
          : `${row.model}은(는) MLA 저랭크 어텐션과 로컬 SWA를 결합한 대형 Sparse MoE 판본입니다(GQA/DSA 미사용 · ${rowCtxText || "1024K"}).`;
      scopedFamily.diagram.captionEn = isErnieCompressed
        ? `${row.model} combines 37 compressed-attention layers with 6 MLA+DSA layers and LatentMoE without GQA (${rowCtxText || "1024K"}).`
        : hasDsa
          ? `${row.model} combines MLA+DSA low-rank sparse attention with local SWA on a large Sparse MoE backbone without GQA (${rowCtxText || "1024K"}).`
          : `${row.model} combines MLA low-rank attention with local SWA on a large Sparse MoE backbone without GQA or DSA (${rowCtxText || "1024K"}).`;
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
        n.id === "attn"
          ? {
              ...n,
              labelKo: isErnieCompressed
                ? "MLA+DSA + 압축 어텐션"
                : hasDsa
                  ? "MLA+DSA + 슬라이딩 창(SWA)"
                  : "MLA + 슬라이딩 창(SWA)",
              labelEn: isErnieCompressed
                ? "MLA+DSA + Compressed Attn"
                : hasDsa
                  ? "MLA+DSA + Sliding Window (SWA)"
                  : "MLA + Sliding Window (SWA)",
              subKo: isErnieCompressed
                ? "37층 압축 어텐션 + 6층 MLA+DSA (GQA 미사용)"
                : hasDsa
                  ? "저랭크 KV · 희소 인덱서 + 로컬 SWA (GQA 미사용)"
                  : "저랭크 KV(MLA) + 로컬 SWA (GQA/DSA 미사용)",
              subEn: isErnieCompressed
                ? "37 compressed-attn + 6 MLA+DSA layers (no GQA)"
                : hasDsa
                  ? "Low-rank MLA/DSA + local SWA (no GQA)"
                  : "Low-rank MLA + local SWA (no GQA/DSA)",
              badge: isErnieCompressed ? "MLA+DSA+CMP" : hasDsa ? "MLA+DSA+SWA" : "MLA + SWA",
              mechanismId: "swa_sinks",
              paperIds: [],
            }
          : n,
      );
    } else if (isFrontierGqa) {
      const hasSwa = effectiveMechanismIds.includes("swa_sinks");
      shortTagOut = hasSwa ? "GQA + SWA MoE" : "Full GQA MoE";
      isOverride = true;
      scopedFamily.specs.attnPattern = hasSwa
        ? `${rowLayersText ? `${rowLayersText} ` : ""}GQA + Sliding Window Attention (SWA · No MLA/DSA)`
        : `${rowLayersText ? `${rowLayersText} ` : ""}Full Grouped-Query Attention (GQA · No MLA/DSA/SWA)`;
      scopedFamily.specs.ffnPattern = rowExpertSummary || scopedFamily.specs.ffnPattern;
      scopedFamily.specs.kvTrait = hasSwa
        ? `GQA + Local SWA KV (${rowCtxText || "512K ctx"} · No MLA)`
        : `Standard Full GQA KV (${rowCtxText || "128K ctx"} · No MLA/SWA)`;
      if (rowCtxText) scopedFamily.specs.posEncoding = `RoPE (${rowCtxText})`;
      scopedFamily.diagram.captionKo = hasSwa
        ? `${row.model}은(는) 로컬 SWA와 전역 GQA를 결합한 Sparse MoE 판본입니다(MLA/DSA 미사용 · ${rowCtxText || "장문맥"}).`
        : `${row.model}은(는) 전층 표준 GQA를 사용하는 Sparse MoE 판본입니다(MLA/DSA/SWA 미사용 · ${rowCtxText || "장문맥"}).`;
      scopedFamily.diagram.captionEn = hasSwa
        ? `${row.model} pairs local SWA with global GQA on a Sparse MoE backbone without MLA or DSA (${rowCtxText || "long context"}).`
        : `${row.model} uses full-depth standard GQA on a Sparse MoE backbone without MLA, DSA, or SWA (${rowCtxText || "long context"}).`;
    } else if (isGlmGqaOnly) {
      shortTagOut = "Full GQA MoE";
      isOverride = true;
      scopedFamily.specs.attnPattern = `${rowLayersText || "92L"} Full GQA — No KDA Linear / No MLA·DSA`;
      scopedFamily.specs.ffnPattern = `${rowExpertSummary || "Sparse MoE"}${precShort ? ` (Catalog ${precShort})` : ""}`;
      scopedFamily.specs.kvTrait = `Standard Full GQA KV Cache (${rowCtxText || "198K ctx"} · No Linear State / No MLA)`;
      scopedFamily.specs.posEncoding = `RoPE (${rowCtxText || "198K ctx"} · Catalog listed)`;
      scopedFamily.diagram.captionKo = `${row.model}은(는) KDA 선형층이나 MLA/DSA 없이 ${rowLayersText || "92L"} 전층 Full GQA와 Sparse MoE로 구성된 판본입니다(${rowCtxText || "198K"}; 도식의 FAMILY REF 블록은 GLM-5.3/5.4 등 계열 타 판본 전용).`;
      scopedFamily.diagram.captionEn = `${row.model} uses ${rowLayersText || "92L"} full-depth GQA with Sparse MoE and no KDA linear or MLA/DSA layers (${rowCtxText || "198K"}; FAMILY REF nodes apply to GLM-5.3/5.4 siblings only).`;
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
        n.id === "dsa"
          ? {
              ...n,
              labelKo: "전층 Full GQA",
              labelEn: "Full-Depth GQA",
              subKo: `${rowLayersText || "92L"} 표준 GQA (KDA · MLA/DSA 미사용)`,
              subEn: `${rowLayersText || "92L"} standard GQA (no KDA / MLA / DSA)`,
              badge: "FULL GQA",
              mechanismId: "gqa",
              paperIds: [],
            }
          : n,
      );
    } else if (isGlmNonKdaMla) {
      const hasLoop = effectiveMechanismIds.includes("looped_depth");
      shortTagOut = hasLoop ? "MLA+DSA + Loop MoE" : "MLA + Selective DSA MoE";
      isOverride = true;
      scopedFamily.specs.attnPattern = hasLoop
        ? `${rowLayersText || "78L"} MLA + Sparse Indexer (DSA) · 2× Loop Core — No KDA Linear`
        : `${rowLayersText || "78L"} MLA Backbone + Selective DSA — No KDA Linear`;
      scopedFamily.specs.ffnPattern = `${rowExpertSummary || scopedFamily.specs.ffnPattern}${precShort ? ` (Catalog ${precShort})` : ""}`;
      scopedFamily.specs.kvTrait = `Latent Sparse KV (MLA + DSA · ${rowCtxText || "1024K ctx"} · No KDA Linear State)`;
      scopedFamily.specs.posEncoding = `Decoupled RoPE (${rowCtxText || "1024K ctx"})`;
      scopedFamily.diagram.captionKo = hasLoop
        ? `${row.model}은(는) KDA 선형층 없이 전층 MLA+DSA 백본 위에 mHC와 2× Loop Transformer 코어(26+28×2+24L)를 결합한 판본입니다.`
        : `${row.model}은(는) KDA 선형층 없이 MLA 저랭크 백본에 선택적 DSA 희소 인덱서와 mHC 안정화를 결합한 대형 Sparse MoE 판본입니다.`;
      scopedFamily.diagram.captionEn = hasLoop
        ? `${row.model} uses a full-depth MLA+DSA backbone (no KDA linear layers) paired with mHC and a 2× Loop Transformer core (26+28×2+24L).`
        : `${row.model} uses an MLA low-rank backbone with selective DSA sparse indexing (no KDA linear layers), paired with mHC and large Sparse MoE.`;
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
        n.mechanismId === "kda"
          ? {
              ...n,
              labelKo: hasLoop ? "MLA + 희소 인덱서 (KDA 미사용)" : "MLA + 선택적 DSA (KDA 미사용)",
              labelEn: hasLoop ? "MLA + Sparse Indexer (No KDA)" : "MLA + Selective DSA (No KDA)",
              subKo: hasLoop
                ? "KDA 선형층 미사용 · 전층 MLA+DSA 백본"
                : "KDA 선형층 미사용 · MLA 백본 + 선택적 DSA",
              subEn: hasLoop
                ? "No KDA linear layers · full-depth MLA+DSA backbone"
                : "No KDA linear layers · MLA backbone + selective DSA",
              badge: "MLA + DSA",
              mechanismId: effectiveMechanismIds.includes("dsa_csa") ? "dsa_csa" : "mla",
              paperIds: [],
            }
          : n,
      );
    } else if (isGlmKdaNonLoop) {
      shortTagOut = "Hybrid KDA + MLA/DSA";
      isOverride = true;
      scopedFamily.specs.attnPattern = `${rowLayersText || "45L"} Hybrid Linear (KDA) + MLA / DSA (No Loop Core)`;
      scopedFamily.specs.ffnPattern = `${rowExpertSummary || scopedFamily.specs.ffnPattern}${precShort ? ` (Catalog ${precShort})` : ""}`;
      scopedFamily.specs.kvTrait = `KDA Linear State + MLA/DSA Latent Sparse KV (${rowCtxText || "1024K ctx"})`;
      scopedFamily.specs.posEncoding = `Decoupled RoPE (${rowCtxText || "1024K ctx"})`;
      scopedFamily.diagram.captionKo = `${row.model}은(는) KDA 선형 믹서와 MLA+DSA 희소 어텐션, mHC 안정화를 결합한 하이브리드 MoE 판본입니다(루프 코어 미사용).`;
      scopedFamily.diagram.captionEn = `${row.model} combines KDA linear layers with MLA+DSA sparse attention and mHC stabilization on a Sparse MoE backbone (non-looped).`;
    } else if (isNemotronStdMoe) {
      shortTagOut = "Mamba-2 + Sparse MoE";
      isOverride = true;
      scopedFamily.specs.attnPattern = `${rowLayersText || "52L"} Mamba-2 SSM + Selective GQA`;
      scopedFamily.specs.ffnPattern = `${rowExpertSummary || "128E Top-6 Sparse MoE"} (Catalog ${precShort || "BF16"} · No LatentMoE / No MTP)`;
      scopedFamily.specs.kvTrait = `Constant SSM State + Minimal GQA KV (${rowCtxText || "1024K ctx"})`;
      scopedFamily.specs.posEncoding = `SSM Implicit + RoPE on GQA Anchors (${rowCtxText || "1024K ctx"})`;
      scopedFamily.diagram.captionKo = `${row.model}은(는) Mamba-2 SSM 주력과 소수 GQA 앵커 위에 표준 Sparse MoE(${rowExpertSummary || "128E Top-6"} · 카탈로그 ${precShort || "BF16"})를 결합한 판본입니다. 상위 Super/Ultra 판본의 LatentMoE·NVFP4·LiLiCorr/MTP는 사용하지 않습니다.`;
      scopedFamily.diagram.captionEn = `${row.model} pairs majority Mamba-2 SSM layers and sparse GQA anchors with standard Sparse MoE (${rowExpertSummary || "128E Top-6"}, catalog ${precShort || "BF16"}). Unlike flagship Super/Ultra variants, it does not use LatentMoE, native NVFP4, or built-in LiLiCorr/MTP.`;
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
        if (n.mechanismId === "latent_moe") {
          return {
            ...n,
            labelKo: "표준 Sparse MoE",
            labelEn: "Standard Sparse MoE",
            subKo: `LatentMoE 미사용 · ${rowExpertSummary || "128E Top-6 MoE"}`,
            subEn: `No LatentMoE · ${rowExpertSummary || "128E Top-6 MoE"}`,
            badge: "SPARSE MoE",
            mechanismId: effectiveMechanismIds.includes("fine_moe") ? "fine_moe" : undefined,
            paperIds: [],
          };
        }
        if (n.mechanismId === "mtp_spec") {
          return {
            ...n,
            labelKo: `${precShort || "BF16"} 출력 헤드`,
            labelEn: `${precShort || "BF16"} Output Head`,
            subKo: "내장 MTP 헤드 없음 (표준 자동회귀 디코딩)",
            subEn: "No built-in MTP head (standard autoregressive decode)",
            badge: precShort || "HEAD",
            mechanismId: undefined,
            paperIds: [],
          };
        }
        return n;
      });
    } else if (isMathProverVariant) {
      const hasMla = effectiveMechanismIds.includes("mla");
      const hasDsa = effectiveMechanismIds.includes("dsa_csa");
      const hasGqa = effectiveMechanismIds.includes("gqa");
      const hasGdn = effectiveMechanismIds.includes("gdn");
      const backboneKind = row.inf.is_moe ? "MoE" : "Dense";
      isOverride = true;
      scopedFamily.specs.ffnPattern = `${rowExpertSummary || (row.inf.is_moe ? "Sparse MoE" : "Dense FFN")}${precShort ? ` (Catalog ${precShort})` : ""}`;
      if (hasGdn && hasGqa && !hasMla) {
        shortTagOut = `GDN + GQA ${backboneKind} Prover`;
        scopedFamily.specs.attnPattern = `${rowLayersText ? `${rowLayersText} ` : ""}Hybrid GDN Linear + Full GQA (No MLA) + Lean 4 / Verifier Loop`;
        scopedFamily.specs.kvTrait = `O(1) GDN Linear State + Full GQA Anchors (${rowCtxText || "256K ctx"} · Proof Search)`;
        scopedFamily.specs.posEncoding = `RoPE (${rowCtxText || "256K ctx"})`;
        scopedFamily.diagram.captionKo = `${row.model}은(는) GDN 선형 믹서와 Full GQA ${backboneKind} 백본(MLA 미사용) 위에서 정리 분해와 Lean 4 · 검증기 루프를 수행하는 판본입니다.`;
        scopedFamily.diagram.captionEn = `${row.model} decomposes theorems atop a hybrid GDN linear + Full GQA ${backboneKind} backbone (no MLA), iterating with a Lean 4 kernel or verifier.`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
          n.id === "cot"
            ? {
                ...n,
                kind: row.inf.is_moe ? "moe" : "dense",
                labelKo: "GDN + GQA 추론 백본",
                labelEn: "GDN + GQA Reasoner",
                subKo: `GDN 선형 + Full GQA ${backboneKind} (MLA 미사용)`,
                subEn: `GDN linear + Full GQA ${backboneKind} (no MLA)`,
                badge: "GDN + GQA",
                mechanismId: "gdn",
                paperIds: [],
              }
            : n,
        );
      } else if (hasGqa && !hasMla && !hasGdn) {
        shortTagOut = `GQA ${backboneKind} Prover`;
        scopedFamily.specs.attnPattern = `${rowLayersText ? `${rowLayersText} ` : ""}Full GQA (No MLA) + Lean 4 / Verifier Reasoning Loop`;
        scopedFamily.specs.kvTrait = `Full GQA Long-CoT Proof Tree KV (${rowCtxText || "128K ctx"} · No MLA)`;
        scopedFamily.specs.posEncoding = `RoPE (${rowCtxText || "128K ctx"})`;
        scopedFamily.diagram.captionKo = `${row.model}은(는) Full GQA ${backboneKind} 백본(MLA 미사용) 위에서 형식 정리 증명과 검증기 루프를 수행하는 판본입니다.`;
        scopedFamily.diagram.captionEn = `${row.model} runs formal theorem proving and verifier-guided search atop a Full GQA ${backboneKind} backbone (no MLA).`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
          n.id === "cot"
            ? {
                ...n,
                kind: row.inf.is_moe ? "moe" : "dense",
                labelKo: "GQA 증명 추론 백본",
                labelEn: "GQA Proof Reasoner",
                subKo: `Full GQA ${backboneKind} (MLA 미사용)`,
                subEn: `Full GQA ${backboneKind} (no MLA)`,
                badge: "FULL GQA",
                mechanismId: "gqa",
                paperIds: [],
              }
            : n,
        );
      } else if (hasMla && !hasGqa) {
        shortTagOut = hasDsa ? "MLA + DSA Prover" : "MLA MoE Prover";
        scopedFamily.specs.attnPattern = `${rowLayersText ? `${rowLayersText} ` : ""}MLA${hasDsa ? " + DSA" : ""} (No GQA) + Lean 4 / Self-Verifier Loop`;
        scopedFamily.specs.kvTrait = `MLA${hasDsa ? "+DSA" : ""} Low-Rank Proof Tree KV (${rowCtxText || "128K ctx"} · No GQA)`;
        scopedFamily.specs.posEncoding = `Decoupled RoPE (${rowCtxText || "128K ctx"})`;
        scopedFamily.diagram.captionKo = `${row.model}은(는) MLA${hasDsa ? "+DSA" : ""} MoE 백본(GQA 미사용) 위에서 재귀 보조정리 분해와 Lean 4 · 자기검증 루프를 수행하는 판본입니다.`;
        scopedFamily.diagram.captionEn = `${row.model} decomposes theorems into recursive subgoals atop an MLA${hasDsa ? "+DSA" : ""} MoE backbone (no GQA), iterating against Lean 4 or a self-verifier.`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
          n.id === "cot"
            ? {
                ...n,
                subKo: `MLA${hasDsa ? "+DSA" : ""} MoE · 재귀적 분해 (GQA 미사용)`,
                subEn: `MLA${hasDsa ? "+DSA" : ""} MoE · recursive subgoals (no GQA)`,
                badge: hasDsa ? "MLA + DSA" : "MLA PROVER",
                mechanismId: hasDsa ? "dsa_csa" : "mla",
                paperIds: [],
              }
            : n,
        );
      }
    } else if (isDeepseekV32NoDsa) {
      const expMatch = rowExpertSummary.match(/(\d+\s*E(?:\s*Top-\d+)?)/i);
      const expShort = expMatch ? expMatch[1].replace(/\s+/g, " ") : "MoE";
      shortTagOut = `100% MLA · ${expShort}`;
      isOverride = true;
      scopedFamily.specs.attnPattern = `${rowLayersText ? `${rowLayersText} ` : ""}100% Multi-Head Latent Attention (MLA · No DSA)`;
      scopedFamily.specs.ffnPattern = `${rowExpertSummary || "Sparse MoE"}${precShort ? ` (Catalog ${precShort})` : ""}`;
      scopedFamily.specs.kvTrait = `~93% Low-Rank Compressed MLA KV (${rowCtxText || "128K–256K ctx"} · No DSA)`;
      scopedFamily.specs.posEncoding = `Decoupled RoPE (${rowCtxText || "128K–256K ctx"})`;
      scopedFamily.diagram.captionKo = `${row.model}은(는) DSA 희소 인덱서 없이 전층 100% MLA 저랭크 KV 압축과 ${rowExpertSummary || "Sparse MoE"}를 결합한 판본입니다(도식의 FAMILY REF 블록은 DeepSeek-V3.2 등 DSA 채택 판본 전용).`;
      scopedFamily.diagram.captionEn = `${row.model} uses 100% Multi-Head Latent Attention (MLA) low-rank KV compression with ${rowExpertSummary || "Sparse MoE"} and no DSA sparse indexer (FAMILY REF nodes apply to DSA siblings such as DeepSeek-V3.2 only).`;
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
        n.id === "moe"
          ? {
              ...n,
              labelKo: `${expShort} Sparse MoE`,
              labelEn: `${expShort} Sparse MoE`,
              subKo: rowExpertSummary || n.subKo,
              subEn: rowExpertSummary || n.subEn,
              paperIds: [],
            }
          : n,
      );
    } else if (isCompactBitnet) {
      const gbText = typeof row.orig_gb === "number" && row.orig_gb > 0 ? `${row.orig_gb.toFixed(2)} GB` : "1.18 GB";
      const ctxLabel = row.inf?.native_ctx_k ? `${row.inf.native_ctx_k}K ctx` : rowCtxText || "4K ctx";
      shortTagOut = `1.58-bit Ternary ${row.inf.params_b}B`;
      isOverride = true;
      scopedFamily.specs.attnPattern = `${rowLayersText || "30L"} Native 1.58-bit Ternary GQA (Text-Only · ${ctxLabel})`;
      scopedFamily.specs.ffnPattern = `Native {-1, 0, +1} Ternary ReLU² FFN (${row.inf.params_b}B Dense · relu2 · Catalog ${gbText} · No Built-in MTP)`;
      scopedFamily.specs.kvTrait = `Ultra-Compact ${ctxLabel} Text-Only GQA KV (CPU / Small GPU Resident)`;
      scopedFamily.specs.posEncoding = `RoPE (${ctxLabel} · Text-Only)`;
      scopedFamily.diagram.captionKo = `${row.model}은(는) 가중치를 {-1, 0, +1} 3진으로 네이티브 학습한 ${row.inf.params_b}B 경량 텍스트 전용 Dense 판본입니다(${rowLayersText || "30L"} · ReLU² FFN · ${ctxLabel} · 카탈로그 ${gbText} · 비전/내장 MTP 없음).`;
      scopedFamily.diagram.captionEn = `${row.model} is a compact ${row.inf.params_b}B text-only Dense checkpoint trained natively with {-1, 0, +1} ternary weights (${rowLayersText || "30L"}, ReLU² FFN, ${ctxLabel}, catalog ${gbText}, no vision encoder or built-in MTP).`;
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
        n.id === "ffn"
          ? {
              ...n,
              labelKo: "BitLinear ReLU² FFN",
              labelEn: "BitLinear ReLU² FFN",
              subKo: `${row.inf.params_b}B 3진 Dense (relu2) · 카탈로그 ${gbText}`,
              subEn: `${row.inf.params_b}B ternary Dense (relu2) · catalog ${gbText}`,
              paperIds: [],
            }
          : n,
      );
    } else if (isVisionGeoVariant) {
      const isDinov3 = row.id === "1_260" || /dinov3/i.test(row.model);
      const isSam3 = row.id === "1_259" || /\bsam\s*3\b/i.test(row.model);
      const pLabel = row.inf?.params_b ? `${row.inf.params_b}B` : "";
      isOverride = true;
      if (isDinov3) {
        shortTagOut = "SSL Dense ViT";
        scopedFamily.specs.attnPattern = "Gram-Anchored Self-Supervised ViT (Single-Image Dense Features)";
        scopedFamily.specs.ffnPattern = `Feed-Forward Vision Transformer (${pLabel || "6.7B"} SSL Feature Backbone · Catalog ${precShort || "BF16"})`;
        scopedFamily.specs.kvTrait = "Single Feed-Forward Pass · No Decode KV Cache · No Depth/Mask Head";
        scopedFamily.specs.posEncoding = "2D Patch + RoPE / Gram-Anchored Visual Tokens";
        scopedFamily.diagram.captionKo = `${row.model}은(는) 17억 장 자기지도 학습(Gram Anchoring)으로 다운스트림 작업용 밀집 패치·전역 시각 특징을 1-Pass로 추출하는 ${pLabel || "6.7B"} 비전 백본입니다(깊이·카메라 포즈·분할 마스크 헤드는 계열 타 판본 전용).`;
        scopedFamily.diagram.captionEn = `${row.model} is a ${pLabel || "6.7B"} Gram-anchored self-supervised ViT extracting dense patch and global visual features in a single pass (depth, pose, and segmentation heads belong to sibling checkpoints).`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
          if (n.id === "in") {
            return {
              ...n,
              labelKo: "단안 RGB 이미지",
              labelEn: "Single RGB Image",
              subKo: "고해상도 이미지 패치 토큰",
              subEn: "High-res image patch tokens",
              badge: "RGB IN",
              paperIds: ["dinov3_2025"],
            };
          }
          if (n.id === "vit") {
            return {
              ...n,
              labelKo: "Gram-Anchored ViT-7B",
              labelEn: "Gram-Anchored ViT-7B",
              subKo: "자기지도 전역·밀집 시각 표현",
              subEn: "Self-supervised dense visual repr",
              badge: "SSL ViT",
              paperIds: ["dinov3_2025"],
            };
          }
          if (n.id === "out") {
            return {
              ...n,
              labelKo: "밀집 시각 특징 출력",
              labelEn: "Dense Visual Features",
              subKo: "SSL 특징 백본 · 깊이·분할 별도",
              subEn: "SSL backbone · no depth/mask head",
              badge: "SSL FEAT",
              paperIds: ["dinov3_2025"],
            };
          }
          return n;
        });
      } else if (isSam3) {
        shortTagOut = "Open-Vocab Seg";
        scopedFamily.specs.attnPattern = "Vision-Concept Cross-Attention (Open-Vocab Image & Video Segmentation)";
        scopedFamily.specs.ffnPattern = `Feed-Forward Mask Decoder (${pLabel || "0.86B"} SAM 3 · Catalog ${precShort || "BF16"})`;
        scopedFamily.specs.kvTrait = "Single-Pass Prompted Masking & Video Tracking · No Depth/Pose Head";
        scopedFamily.specs.posEncoding = "2D Patch + Concept Prompt Cross-Attention Tokens";
        scopedFamily.diagram.captionKo = `${row.model}은(는) 텍스트·예시 개념 프롬프트로 이미지와 비디오에서 오픈 어휘 분할 마스크와 객체 추적을 1-Pass로 예측하는 판본입니다(3D 깊이·카메라 포즈는 계열 타 판본 전용).`;
        scopedFamily.diagram.captionEn = `${row.model} predicts open-vocabulary segmentation masks and video tracks from text or exemplar concept prompts in one pass (3D depth and camera pose belong to sibling checkpoints).`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
          if (n.id === "in") {
            return {
              ...n,
              labelKo: "이미지·비디오 + 개념",
              labelEn: "Image/Video + Concept",
              subKo: "프레임 · 텍스트/예시 프롬프트",
              subEn: "Frames & concept prompts",
              badge: "PROMPT IN",
              paperIds: [],
            };
          }
          if (n.id === "vit") {
            return {
              ...n,
              labelKo: "비전-개념 교차 ViT",
              labelEn: "Vision-Concept ViT",
              subKo: "오픈어휘 개념-시각 정렬",
              subEn: "Open-vocab concept-vision align",
              badge: "CONCEPT ViT",
              paperIds: [],
            };
          }
          if (n.id === "out") {
            return {
              ...n,
              labelKo: "오픈어휘 분할 마스크",
              labelEn: "Open-Vocab Mask Head",
              subKo: "개념 분할·추적 · 깊이·포즈 별도",
              subEn: "Concept masks · no depth/pose",
              badge: "SAM 3 MASK",
              paperIds: [],
            };
          }
          return n;
        });
      } else {
        shortTagOut = "3D Depth / Geo ViT";
        scopedFamily.specs.attnPattern = "Feed-Forward Frame + Global Multi-View 3D Geometry ViT";
        scopedFamily.specs.ffnPattern = `Feed-Forward Geometry & Depth Heads (${pLabel ? `${pLabel} · ` : ""}Catalog ${precShort || "BF16"})`;
        scopedFamily.specs.kvTrait = "Single Feed-Forward Pass (<1s) · Zero Iterative Bundle Adjustment";
        scopedFamily.specs.posEncoding = "2D Patch + Multi-View Camera Geometry Tokens";
        scopedFamily.diagram.captionKo = `${row.model}은(는) 단일 피드포워드 패스로 단안·다뷰 이미지에서 깊이, 카메라 포즈, 3D 포인트맵을 직접 예측하는 기하 비전 판본입니다(SAM 3 분할·DINOv3 SSL 백본은 계열 타 판본 전용).`;
        scopedFamily.diagram.captionEn = `${row.model} predicts depth, camera poses, and 3D pointmaps in a single feed-forward pass without iterative bundle adjustment (SAM 3 masks and DINOv3 SSL belong to sibling checkpoints).`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
          if (n.id === "in") {
            return {
              ...n,
              labelKo: "단일/다뷰 RGB 이미지",
              labelEn: "Mono / Multi-View RGB",
              subKo: "1~수백 장 시점 이미지 입력",
              subEn: "Single or multi-view frames",
              badge: "GEO IN",
            };
          }
          if (n.id === "vit") {
            return {
              ...n,
              labelKo: "교차 프레임+다뷰 ViT",
              labelEn: "Frame + Global ViT",
              subKo: "교차 프레임·전역 3D 기하 정렬",
              subEn: "Alternating frame & global 3D",
              badge: "3D GEO ViT",
              paperIds: ["vggt_2025"],
            };
          }
          if (n.id === "out") {
            return {
              ...n,
              labelKo: "3D 기하·깊이·포즈 헤드",
              labelEn: "Depth / Pose / 3D Head",
              subKo: "깊이·포즈·포인트맵 · SAM 3 별도",
              subEn: "Depth, pose & 3D · no SAM 3 mask",
              badge: "GEO HEAD",
              paperIds: ["vggt_2025"],
            };
          }
          return n;
        });
      }
    } else if (isRoboticsVlaVariant) {
      const isCosmosReason = row.id === "1_230" || row.id === "1_321" || /cosmos-reason/i.test(row.model);
      const isMolmoAct = row.id === "1_231" || /molmoact/i.test(row.model);
      const pLabel = row.inf?.params_b ? `${row.inf.params_b}B` : "";
      isOverride = true;
      if (isCosmosReason) {
        shortTagOut = "Physical VLM (Sys 2)";
        scopedFamily.specs.attnPattern = "Physical & Spatial Reasoning VLM (System 2 · No Flow Action DiT)";
        scopedFamily.specs.ffnPattern = `Dense Physical Reasoning VLM (${pLabel || "8B/32B"} · Catalog ${precShort || "BF16"} · System 2 Only)`;
        scopedFamily.specs.kvTrait = "Multi-View Visual + Physical CoT Reasoning Context";
        scopedFamily.specs.posEncoding = "2D/3D Spatial & Temporal Video Tokens";
        scopedFamily.diagram.captionKo = `${row.model}은(는) 물리 법칙·3D 공간 관계·고수준 작업 계획을 추론하는 System 2 물리 VLM 판본입니다(도식의 FAMILY REF 블록인 System 1 연속 관절 제어 Flow DiT는 GR00T 등 계열 타 판본 전용).`;
        scopedFamily.diagram.captionEn = `${row.model} is a System-2 physical and spatial reasoning VLM emitting physical CoT and high-level plans (the FAMILY REF System-1 continuous joint-control Flow DiT applies to GR00T sibling checkpoints only).`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
          if (n.id === "in") {
            return {
              ...n,
              labelKo: "다뷰 비디오 + 물리 질의",
              labelEn: "Multi-View Video + Query",
              subKo: "RGB 프레임 · 물리·공간 질의",
              subEn: "RGB frames & spatial query",
              badge: "VIDEO IN",
            };
          }
          if (n.id === "sys2") {
            return {
              ...n,
              labelKo: "System 2: 물리 CoT VLM",
              labelEn: "System 2: Physics VLM",
              subKo: "Cosmos-Reason2 물리·공간 추론",
              subEn: "Cosmos-Reason2 physics reasoning",
              badge: "SYSTEM 2",
            };
          }
          if (n.id === "sys1") {
            return {
              ...n,
              mechanismId: undefined,
              paperIds: [],
              badge: "FAMILY REF",
              subKo: "선택 모델 미채택 · GR00T 등 계열 타 판본 전용",
              subEn: "Not in this model · GR00T sibling variants only",
            };
          }
          if (n.id === "out") {
            return {
              ...n,
              labelKo: "물리·공간 추론 출력",
              labelEn: "Physical Reasoning Out",
              subKo: "물리 CoT · 계획 · 관절 제어 별도",
              subEn: "Physics CoT · no joint control",
              badge: "SYS 2 OUT",
            };
          }
          return n;
        });
      } else if (isMolmoAct) {
        shortTagOut = "Action Reasoner VLM";
        scopedFamily.specs.attnPattern = "Action Reasoning & 2D→3D Depth Trajectory VLM (No Flow Action DiT)";
        scopedFamily.specs.ffnPattern = `Dense Action Reasoning VLM (${pLabel || "7.7B"} · Catalog ${precShort || "BF16"})`;
        scopedFamily.specs.kvTrait = "Visual Grounding + Step-by-Step Action Plan Context";
        scopedFamily.specs.posEncoding = "2D→3D Depth-Aware Spatial Trajectory Tokens";
        scopedFamily.diagram.captionKo = `${row.model}은(는) 시각 관측과 언어 지시에서 2D→3D 깊이 기반 행동 궤적과 단계별 계획을 추론하는 행동 추론 VLM 판본입니다(도식의 FAMILY REF 블록인 System 1 연속 관절 제어 Flow DiT는 GR00T 등 계열 타 판본 전용).`;
        scopedFamily.diagram.captionEn = `${row.model} is an action-reasoning VLM predicting 2D-to-3D depth-aware action trajectories and plans from visual observations (the FAMILY REF System-1 continuous Flow DiT applies to GR00T sibling checkpoints only).`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
          if (n.id === "in") {
            return {
              ...n,
              labelKo: "시각 관측 + 언어 지시",
              labelEn: "Visual Obs + Language",
              subKo: "RGB 관측 · 목표 작업 프롬프트",
              subEn: "RGB observation & task goal",
              badge: "OBS IN",
            };
          }
          if (n.id === "sys2") {
            return {
              ...n,
              labelKo: "행동 추론 VLM (MolmoAct)",
              labelEn: "Action VLM (MolmoAct)",
              subKo: "2D→3D 공간 그라운딩·행동 계획",
              subEn: "2D-to-3D grounding & plan",
              badge: "ACTION VLM",
            };
          }
          if (n.id === "sys1") {
            return {
              ...n,
              mechanismId: undefined,
              paperIds: [],
              badge: "FAMILY REF",
              subKo: "선택 모델 미채택 · GR00T 등 계열 타 판본 전용",
              subEn: "Not in this model · GR00T sibling variants only",
            };
          }
          if (n.id === "out") {
            return {
              ...n,
              labelKo: "행동 추론 · 궤적 계획",
              labelEn: "Action Trajectory Plan",
              subKo: "행동 계획 토큰 · 관절 제어 별도",
              subEn: "Action plan · no joint control",
              badge: "PLAN OUT",
            };
          }
          return n;
        });
      } else {
        shortTagOut = "Dual-Sys Flow VLA";
        scopedFamily.specs.ffnPattern = `Embedded VLM + Flow-Matching Action Expert (${pLabel || "3.3B"} GR00T · Catalog ${precShort || "BF16"})`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
          n.id === "sys2"
            ? {
                ...n,
                subKo: "GR00T 내장 VLM 시각-언어 조건화",
                subEn: "GR00T embedded VLM conditioning",
              }
            : n,
        );
      }
    } else if (isBioGenomicsVariant) {
      const isBoltz2 = row.id === "1_292" || /boltz-2/i.test(row.model);
      const isAlphaGenome = row.id === "1_293" || /alphagenome/i.test(row.model);
      isOverride = true;
      if (isBoltz2) {
        shortTagOut = "Pairformer + 3D Fold";
        scopedFamily.specs.attnPattern = "Pairformer Residue/Atom Pair Attention + All-Atom 3D Diffusion";
        scopedFamily.specs.ffnPattern = `Biomolecular Folding + Affinity Model (Boltz-2 · Catalog ${precShort || "BF16"})`;
        scopedFamily.specs.kvTrait = "3D All-Atom Coordinate Denoising + Binding Affinity (ΔG)";
        scopedFamily.specs.posEncoding = "3D SE(3) Equivariant Pairwise Geometry";
        scopedFamily.diagram.captionKo = `${row.model}은(는) Pairformer와 전-원자 3D 확산으로 단백질-리간드 복합체 구조와 결합친화도(ΔG)를 동시 예측하는 판본입니다(도식의 FAMILY REF 블록인 DNA StripedHyena-2 경로는 Evo 2 등 유전체 판본 전용).`;
        scopedFamily.diagram.captionEn = `${row.model} pairs Pairformer with all-atom 3D diffusion to predict protein-ligand structures and binding affinity (the FAMILY REF StripedHyena-2 DNA branch applies to genomics siblings such as Evo 2 only).`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
          if (n.id === "in") {
            return {
              ...n,
              labelKo: "단백질·리간드 + MSA",
              labelEn: "Protein+Ligand + MSA",
              subKo: "서열 · MSA · 분자 그래프 입력",
              subEn: "Sequence, MSA & ligand graph",
            };
          }
          if (n.id === "hyena") {
            return {
              ...n,
              mechanismId: undefined,
              paperIds: [],
              badge: "FAMILY REF",
              subKo: "선택 모델 미채택 · Evo 2 등 DNA 유전체 판본 전용",
              subEn: "Not in this model · Evo 2 DNA variants only",
            };
          }
          if (n.id === "out") {
            return {
              ...n,
              labelKo: "3D 복합체 · 결합친화도",
              labelEn: "3D Complex & Affinity",
              subKo: "PDB/mmCIF 3D 좌표 · ΔG 친화도",
              subEn: "3D coordinates & ΔG affinity",
            };
          }
          return n;
        });
      } else {
        shortTagOut = isAlphaGenome ? "1M-bp Regulatory DNA" : "StripedHyena-2 DNA";
        scopedFamily.specs.attnPattern = isAlphaGenome
          ? "1M-bp Multimodal Regulatory Genomics Backbone (No 3D Folding Diffusion)"
          : "StripedHyena-2 Multi-Hybrid Long-Range Convolution (1M-bp DNA · No 3D Folding)";
        scopedFamily.specs.ffnPattern = `${rowExpertSummary || "1M-bp Genomics Foundation"} (Catalog ${precShort || "BF16"})`;
        scopedFamily.specs.kvTrait = "1M Single-Nucleotide Genomic Context · No 3D Coordinate Diffusion";
        scopedFamily.specs.posEncoding = "1M-bp Genomic Axis Positional Encoding";
        scopedFamily.diagram.captionKo = `${row.model}은(는) 최대 1M 염기(bp) DNA 서열을 단일 뉴클레오타이드 해상도로 모델링·변이 예측하는 유전체 판본입니다(도식의 FAMILY REF 블록인 Pairformer 3D 폴딩 경로는 Boltz-2 등 구조생물학 판본 전용).`;
        scopedFamily.diagram.captionEn = `${row.model} models up to 1M-bp DNA sequences at single-nucleotide resolution for genomics and variant prediction (the FAMILY REF Pairformer 3D folding branch applies to Boltz-2 sibling checkpoints only).`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
          if (n.id === "in") {
            return {
              ...n,
              labelKo: "DNA 1M bp 서열 입력",
              labelEn: "DNA 1M-bp Sequence",
              subKo: "단일 뉴클레오타이드 염기 서열",
              subEn: "Single-nucleotide DNA sequence",
            };
          }
          if (n.id === "hyena" && isAlphaGenome) {
            return {
              ...n,
              labelKo: "장거리 유전체 인코더",
              labelEn: "Long-Range DNA Encoder",
              subKo: "1M bp 멀티모달 조절 신호 인코딩",
              subEn: "1M-bp regulatory signal encoder",
            };
          }
          if (n.id === "pair") {
            return {
              ...n,
              mechanismId: undefined,
              paperIds: [],
              badge: "FAMILY REF",
              subKo: "선택 모델 미채택 · Boltz-2 등 구조 폴딩 판본 전용",
              subEn: "Not in this model · Boltz-2 folding variants only",
            };
          }
          if (n.id === "out") {
            return {
              ...n,
              labelKo: "유전체 조절 · 변이 예측",
              labelEn: "Genomics & Variant Out",
              subKo: "DNA 기능·변이 영향 · 3D 폴딩 별도",
              subEn: "Variant effects · no 3D folding",
            };
          }
          return n;
        });
      }
    } else if (isAudioOmniVariant) {
      isOverride = true;
      const isDenseOmni = !row.inf.is_moe;
      scopedFamily.specs.kvTrait =
        "Streaming Dual-Stage Audio/Codec Buffer (Workbench models fixed working buffer, not text-LLM decode KV)";
      if (isDenseOmni) {
        shortTagOut = "Dense Audio Omni";
        scopedFamily.specs.attnPattern =
          "Audio Encoder → Thinker (Dense LLM GQA) → Talker (Streaming Codec Decoder)";
        scopedFamily.specs.ffnPattern = `${rowExpertSummary || "Dense Thinker LLM"} + Streaming Talker (Catalog ${precShort || "BF16"} · 0 Routed Experts)`;
        scopedFamily.diagram.captionKo = `${row.model}은(는) Dense Thinker 백본(0 Routed Experts)과 스트리밍 오디오 인코더·Talker·보코더를 결합한 멀티모달 음성 판본입니다.`;
        scopedFamily.diagram.captionEn = `${row.model} pairs a Dense Thinker backbone (0 routed experts) with streaming audio encoding, codec Talker, and neural vocoder.`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
          n.id === "think"
            ? {
                ...n,
                kind: "dense",
                labelKo: "Thinker LLM (Dense)",
                labelEn: "Thinker LLM (Dense)",
                subKo: "Dense 백본 추론·대화 계획",
                subEn: "Dense reasoning & dialogue plan",
                badge: "DENSE THINKER",
              }
            : n,
        );
      } else {
        shortTagOut = "MoE Audio Omni";
        scopedFamily.specs.attnPattern =
          "Audio Encoder → Thinker (Sparse MoE LLM) → Talker (Streaming Codec Decoder)";
      }
    } else if (isAudioAsrTtsVariant) {
      const audioKind = classifyAudioAsrTtsRow(row);
      isOverride = true;
      if (audioKind === "asr") {
        shortTagOut = "Dedicated ASR";
        scopedFamily.specs.attnPattern = "Encoder-Decoder / Speech-LLM Recognition (ASR · No TTS/Music Flow DiT)";
        scopedFamily.specs.ffnPattern = `${rowExpertSummary || "Compact ASR Pipeline"} (Catalog ${precShort || "BF16"})`;
        scopedFamily.diagram.captionKo = `${row.model}은(는) 오디오 파형·Mel 스펙트로그램에서 실시간 음성 인식(ASR)·이해 전사 텍스트를 출력하는 인식 판본입니다(도식의 FAMILY REF 블록인 TTS/음악 합성 경로는 합성 계열 판본 전용).`;
        scopedFamily.diagram.captionEn = `${row.model} is a dedicated real-time speech recognition (ASR) checkpoint transcribing and understanding audio (the FAMILY REF TTS/music synthesis branch applies to synthesis sibling checkpoints only).`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
          if (n.id === "in") {
            return {
              ...n,
              labelKo: "오디오 파형 입력",
              labelEn: "Audio Waveform Input",
              subKo: "Mel 스펙트로그램 · 음성 프레임",
              subEn: "Mel spectrogram & audio frames",
            };
          }
          if (n.id === "tts") {
            return {
              ...n,
              mechanismId: undefined,
              paperIds: [],
              badge: "FAMILY REF",
              subKo: "선택 모델 미채택 · TTS·음악 합성 판본 전용",
              subEn: "Not in this model · TTS/music synthesis only",
            };
          }
          if (n.id === "out") {
            return {
              ...n,
              labelKo: "실시간 전사 텍스트",
              labelEn: "Real-Time Transcript",
              subKo: "음성 인식 텍스트 출력 (RTF<1)",
              subEn: "ASR text output (RTF<1)",
            };
          }
          return n;
        });
      } else if (audioKind === "sep") {
        shortTagOut = "Audio Separation";
        scopedFamily.specs.attnPattern = "Prompted Universal Audio Source Separation (Text / Visual / Time-Span Conditioned)";
        scopedFamily.specs.ffnPattern = `${rowExpertSummary || "Universal Audio Separation Backbone"} (Catalog ${precShort || "BF16"})`;
        scopedFamily.diagram.captionKo = `${row.model}은(는) 텍스트·영상·시간 구간 프롬프트로 혼합 오디오에서 대상 음원을 분리하는 범용 음원 분리 판본입니다(도식의 FAMILY REF 블록은 ASR 전사·TTS/음악 합성 계열 판본 전용).`;
        scopedFamily.diagram.captionEn = `${row.model} is a universal audio source-separation checkpoint isolating target stems from mixed audio using text, visual, or time-span prompts (FAMILY REF branches apply to ASR or synthesis sibling checkpoints only).`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
          if (n.id === "in") {
            return {
              ...n,
              labelKo: "혼합 오디오 + 프롬프트",
              labelEn: "Mixed Audio + Prompt",
              subKo: "텍스트·영상·시간 구간 분리 조건",
              subEn: "Text, visual or span prompt",
              badge: "SEP INPUT",
            };
          }
          if (n.id === "asr") {
            return {
              ...n,
              labelKo: "조건부 음원 분리 백본",
              labelEn: "Prompted Separation Net",
              subKo: "멀티모달 조건 정렬·타깃 마스크",
              subEn: "Condition-guided stem masking",
              badge: "SEPARATION",
              paperIds: [],
            };
          }
          if (n.id === "tts") {
            return {
              ...n,
              mechanismId: undefined,
              paperIds: [],
              badge: "FAMILY REF",
              subKo: "선택 모델 미채택 · TTS·음악 합성 판본 전용",
              subEn: "Not in this model · TTS/music synthesis only",
            };
          }
          if (n.id === "out") {
            return {
              ...n,
              labelKo: "분리된 타깃 음원 출력",
              labelEn: "Separated Target Stem",
              subKo: "타깃 음원·잔여 오디오 분리 파형",
              subEn: "Isolated stem & residual audio",
              badge: "STEM OUT",
              paperIds: [],
            };
          }
          return n;
        });
      } else if (audioKind === "s2s") {
        shortTagOut = "Speech-to-Speech";
        scopedFamily.specs.attnPattern = "End-to-End Speech-to-Speech / Audio Reasoning & Synthesis Pipeline";
        scopedFamily.specs.ffnPattern = `${rowExpertSummary || "Bidirectional S2S Audio Pipeline"} (Catalog ${precShort || "BF16"})`;
        scopedFamily.diagram.captionKo = `${row.model}은(는) 음성 입력 이해(인식·추론)와 실시간 음성 응답 생성을 함께 처리하는 양방향 Speech-to-Speech(S2S) · 오디오 추론 판본입니다.`;
        scopedFamily.diagram.captionEn = `${row.model} is a bidirectional speech-to-speech (S2S) and audio reasoning checkpoint combining spoken input understanding with audio response generation.`;
        scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
          if (n.id === "in") {
            return {
              ...n,
              labelKo: "음성 · 텍스트 입력",
              labelEn: "Speech / Text Input",
              subKo: "실시간 음성 스트림 · 대화 지시",
              subEn: "Live speech stream & prompt",
            };
          }
          if (n.id === "asr") {
            return {
              ...n,
              labelKo: "음성 이해 · 추론 경로",
              labelEn: "Speech Understanding",
              subKo: "음성 인코딩 · 대화/CoT 이해",
              subEn: "Audio encoding & understanding",
              badge: "UNDERSTAND",
            };
          }
          if (n.id === "tts") {
            return {
              ...n,
              labelKo: "음성 응답 · 코덱 생성",
              labelEn: "Speech Response Gen",
              subKo: "저지연 코덱 · 파형 디코딩",
              subEn: "Low-latency codec & synthesis",
              badge: "S2S GEN",
            };
          }
          if (n.id === "out") {
            return {
              ...n,
              labelKo: "실시간 S2S 음성·텍스트",
              labelEn: "Real-Time S2S Output",
              subKo: "양방향 대화 텍스트·음성 출력",
              subEn: "Interactive speech & text out",
              badge: "S2S OUT",
            };
          }
          return n;
        });
      } else {
        const isCompanionTalker = /\btalker\b/i.test(row.model || "") || /필수\s*동반/i.test(row.note || "");
        const isAbcScore = /\bABC\b|악보|심볼릭/i.test(`${row.model || ""} ${row.sub || ""} ${row.note || ""}`);
        const isSfxFoley = row.inf?.role === "audio_sfx";
        if (isCompanionTalker) {
          shortTagOut = "Companion Talker";
          scopedFamily.specs.attnPattern = "Companion Speech Codec Talker Decoder (Requires Base S2S Model · No ASR Branch)";
          scopedFamily.specs.ffnPattern = `${rowExpertSummary || "Companion Talker Codec Module"} (Catalog ${precShort || "BF16"})`;
          scopedFamily.diagram.captionKo = `${row.model}은(는) 본체 S2S 모델과 함께 동작해 음성 코덱·파형을 생성하는 필수 동반 Talker 합성 모듈입니다(단독 양방향 ASR/S2S 시스템이 아니며 도식의 FAMILY REF 블록은 ASR 인식 판본 전용).`;
          scopedFamily.diagram.captionEn = `${row.model} is a companion Talker speech-codec synthesis module paired with its base S2S model (not a standalone bidirectional ASR/S2S system; the FAMILY REF ASR branch applies to recognition sibling checkpoints only).`;
          scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
            if (n.id === "in") {
              return {
                ...n,
                labelKo: "본체 S2S 은닉·토큰 입력",
                labelEn: "Base S2S Token Input",
                subKo: "본체 모델 텍스트·음성 제어 조건",
                subEn: "Base S2S control & conditioning",
              };
            }
            if (n.id === "asr") {
              return {
                ...n,
                mechanismId: undefined,
                paperIds: [],
                badge: "FAMILY REF",
                subKo: "선택 모델 미채택 · ASR 음성 인식 판본 전용",
                subEn: "Not in this model · ASR transcription only",
              };
            }
            if (n.id === "out") {
              return {
                ...n,
                labelKo: "동반 Talker 음성 파형",
                labelEn: "Companion Talker Audio",
                subKo: "본체 연계 저지연 음성 코덱 출력",
                subEn: "Paired low-latency speech output",
                badge: "TALKER OUT",
              };
            }
            return n;
          });
        } else if (isAbcScore) {
          shortTagOut = "Symbolic Score Gen";
          scopedFamily.specs.attnPattern = "Symbolic ABC Music Score Generation (No ASR Branch)";
          scopedFamily.specs.ffnPattern = `${rowExpertSummary || "Symbolic ABC Score LM"} (Catalog ${precShort || "BF16"})`;
          scopedFamily.diagram.captionKo = `${row.model}은(는) 텍스트·스타일 조건에서 ABC 표기법 심볼릭 악보(풀송 구조)를 생성하는 음악 악보 생성 판본입니다(도식의 FAMILY REF 블록인 ASR 인식 경로는 음성 인식 판본 전용).`;
          scopedFamily.diagram.captionEn = `${row.model} is a symbolic music generation checkpoint producing full-song ABC notation scores from prompts (the FAMILY REF ASR branch applies to transcription sibling checkpoints only).`;
          scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
            if (n.id === "in") {
              return {
                ...n,
                labelKo: "가사 · 스타일 프롬프트",
                labelEn: "Lyrics / Style Prompt",
                subKo: "곡 구조 · 장르 · 악기 조건",
                subEn: "Song structure & style prompt",
              };
            }
            if (n.id === "asr") {
              return {
                ...n,
                mechanismId: undefined,
                paperIds: [],
                badge: "FAMILY REF",
                subKo: "선택 모델 미채택 · ASR 음성 인식 판본 전용",
                subEn: "Not in this model · ASR transcription only",
              };
            }
            if (n.id === "out") {
              return {
                ...n,
                labelKo: "ABC 심볼릭 악보 출력",
                labelEn: "ABC Symbolic Score",
                subKo: "풀송 심볼릭 악보 표기 생성",
                subEn: "Full-song ABC score generation",
                badge: "ABC SCORE",
              };
            }
            return n;
          });
        } else if (isSfxFoley) {
          shortTagOut = "SFX / V2A Foley";
          scopedFamily.specs.attnPattern = "Conditional Video/Text-to-Audio SFX & Foley Synthesis (No ASR/S2S Dialogue)";
          scopedFamily.specs.ffnPattern = `${rowExpertSummary || "Conditional SFX / V2A Synthesis Pipeline"} (Catalog ${precShort || "BF16"})`;
          scopedFamily.diagram.captionKo = `${row.model}은(는) 영상·텍스트 조건(CoT·동기화 특징 포함)에서 효과음·Foley 오디오를 생성하는 전용 V2A/SFX 합성 판본입니다(양방향 음성 대화 모델이 아니며 도식의 FAMILY REF 블록은 ASR 인식 판본 전용).`;
          scopedFamily.diagram.captionEn = `${row.model} is a dedicated video/text-to-audio SFX and Foley generation checkpoint (not a bidirectional dialogue S2S model; the FAMILY REF ASR branch applies to transcription sibling checkpoints only).`;
          scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
            if (n.id === "in") {
              return {
                ...n,
                labelKo: "영상 · 텍스트 조건 입력",
                labelEn: "Video / Text Prompt",
                subKo: "비디오 프레임·CoT·효과음 지시",
                subEn: "Video frames, CoT & SFX prompt",
              };
            }
            if (n.id === "asr") {
              return {
                ...n,
                mechanismId: undefined,
                paperIds: [],
                badge: "FAMILY REF",
                subKo: "선택 모델 미채택 · ASR 음성 인식 판본 전용",
                subEn: "Not in this model · ASR transcription only",
              };
            }
            if (n.id === "out") {
              return {
                ...n,
                labelKo: "효과음 · Foley 파형 출력",
                labelEn: "SFX / Foley Waveform",
                subKo: "영상 동기화 효과음·환경음 합성",
                subEn: "Synced SFX & Foley audio output",
                badge: "SFX OUT",
              };
            }
            return n;
          });
        } else {
          shortTagOut = "Dedicated Audio Synth";
          scopedFamily.specs.attnPattern = "AR Audio Codec / Flow-Matching Audio Synthesis (No ASR Branch)";
          scopedFamily.specs.ffnPattern = `${rowExpertSummary || "Compact Audio Synthesis Pipeline"} (Catalog ${precShort || "BF16"})`;
          scopedFamily.diagram.captionKo = `${row.model}은(는) 텍스트·조건 입력에서 음성·음악·효과음 파형을 생성하는 전용 오디오 합성 판본입니다(도식의 FAMILY REF 블록인 ASR 인식 경로는 음성 인식 판본 전용).`;
          scopedFamily.diagram.captionEn = `${row.model} is a dedicated audio synthesis checkpoint generating speech, music, or SFX waveforms from prompts (the FAMILY REF ASR branch applies to transcription sibling checkpoints only).`;
          scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
            if (n.id === "in") {
              return {
                ...n,
                labelKo: "텍스트 · 조건 프롬프트",
                labelEn: "Text / Condition Input",
                subKo: "발화 텍스트 · 스타일·참조 음성",
                subEn: "Text prompt & style condition",
              };
            }
            if (n.id === "asr") {
              return {
                ...n,
                mechanismId: undefined,
                paperIds: [],
                badge: "FAMILY REF",
                subKo: "선택 모델 미채택 · ASR 음성 인식 판본 전용",
                subEn: "Not in this model · ASR transcription only",
              };
            }
            if (n.id === "out") {
              return {
                ...n,
                labelKo: "신경 보코더 파형 출력",
                labelEn: "Neural Vocoder Audio",
                subKo: "실시간 음성·오디오 파형 합성",
                subEn: "Real-time waveform synthesis",
              };
            }
            return n;
          });
        }
      }
    } else {
      // Generic partial-variant spec & caption hygiene: strip sibling-only claims and explicitly scope family caption
      if (rowExpertSummary) {
        scopedFamily.specs.ffnPattern = `${rowExpertSummary}${precShort ? ` · Catalog ${precShort}` : ""}`;
      }
      if (!effectiveMechanismIds.includes("gqa")) {
        scopedFamily.specs.attnPattern = scopedFamily.specs.attnPattern.replace(/\bGQA\s*\/?\s*/gi, "").trim() || scopedFamily.specs.attnPattern;
        scopedFamily.specs.kvTrait = scopedFamily.specs.kvTrait.replace(/\bGQA\s*\/?\s*/gi, "").trim() || scopedFamily.specs.kvTrait;
      }
      if (!effectiveMechanismIds.includes("mla")) {
        scopedFamily.specs.attnPattern = scopedFamily.specs.attnPattern.replace(/\bMLA\s*\/?\s*/gi, "").trim() || scopedFamily.specs.attnPattern;
        scopedFamily.specs.kvTrait = scopedFamily.specs.kvTrait.replace(/\bMLA\s*\/?\s*/gi, "").trim() || scopedFamily.specs.kvTrait;
      }
      if (!effectiveMechanismIds.includes("dsa_csa")) {
        scopedFamily.specs.attnPattern =
          scopedFamily.specs.attnPattern
            .replace(/\s*\+\s*(?:DeepSeek\s+)?(?:Sparse Attention|DSA)(?:\s*\([^)]*\))?/gi, "")
            .replace(/\bDSA\s*\/?\s*/gi, "")
            .trim() || scopedFamily.specs.attnPattern;
      }
      if (!effectiveMechanismIds.includes("kda") && /KDA/i.test(scopedFamily.specs.attnPattern)) {
        scopedFamily.specs.attnPattern = `${rowLayersText ? `${rowLayersText} ` : ""}Variant Attention (No KDA)`;
      }
      if (!effectiveMechanismIds.includes("kda") && !effectiveMechanismIds.includes("gdn") && !effectiveMechanismIds.includes("mamba2")) {
        scopedFamily.specs.kvTrait = scopedFamily.specs.kvTrait.replace(/Linear\s+State\s*\+?\s*/gi, "").trim() || scopedFamily.specs.kvTrait;
      }
      if (rowCtxText && !scopedFamily.specs.posEncoding.includes(rowCtxText)) {
        scopedFamily.specs.posEncoding = `${scopedFamily.specs.posEncoding} · Selected: ${rowCtxText}`;
      }
      if (effectiveMechanismIds.length !== family.mechanismIds.length || hasNodeMismatch) {
        scopedFamily.diagram.captionKo = `[계열 공통 도식] ${scopedFamily.diagram.captionKo} (이 판본에 없는 계열 기법은 FAMILY REF 및 위 사양에서 제외되었습니다.)`;
        scopedFamily.diagram.captionEn = `[Family overview] ${scopedFamily.diagram.captionEn} (Sibling-only mechanisms absent from this checkpoint are marked FAMILY REF and excluded in the specs above.)`;
      }
    }

    // Text-only LLM checkpoints (role in LLM_TEXT_ELIGIBLE_ROLES & is_vlm=false) must never show Vision/ViT/VL/Multimodal input nodes
    if (isAtlasTextOnlyLlmRow(row)) {
      const ctxKo = rowCtxText ? `${rowCtxText.replace(" ctx", "")} 문맥 · ` : "";
      const ctxEn = rowCtxText ? `${rowCtxText} · ` : "";
      scopedFamily.specs.ffnPattern = scopedFamily.specs.ffnPattern
        .replace(/\s*\+\s*Native\s+(?:ViT|Vision|Multimodal)(?:\s*\([^)]*\))?/gi, "")
        .trim();
      scopedFamily.specs.posEncoding = scopedFamily.specs.posEncoding
        .replace(/\s*\+\s*Native\s+(?:ViT|Vision|Multimodal)(?:\s*\([^)]*\))?/gi, "")
        .trim();
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
        if (n.kind !== "input") return n;
        const nText = `${n.labelKo} ${n.labelEn} ${n.subKo} ${n.subEn}`;
        if (!ATLAS_VIS_INPUT_RE.test(nText)) return n;
        return {
          ...n,
          labelKo: ATLAS_VIS_INPUT_RE.test(n.labelKo) ? "텍스트 입력" : n.labelKo,
          labelEn: ATLAS_VIS_INPUT_RE.test(n.labelEn) ? "Text Input" : n.labelEn,
          subKo: `${ctxKo}텍스트 전용 (비전 인코더 없음)`,
          subEn: `${ctxEn}Text-only input (no vision encoder)`,
        };
      });
    }

    // When real weights confirm mtpLayers=0 (has_mtp=false), never claim built-in Native MTP on specs, captions, intros, or diagram nodes,
    // and name ONLY external drafters actually supported by this family!
    let noMtpCaptionChanged = false;
    if (hasExplicitNoMtp) {
      const extIds = getFamilyExternalDrafters(family.familyId);
      const extLabelList = extIds.map((id) => (Object.hasOwn(ATLAS_EXT_SPEC_LABELS, id) ? ATLAS_EXT_SPEC_LABELS[id] : id)).join("/");
      const hasExtSupport = extIds.length > 0 && effectiveMechanismIds.includes("mtp_spec");

      scopedFamily.specs.ffnPattern = scopedFamily.specs.ffnPattern
        .replace(/\s*\+\s*(?:Native\s+)?MTP\b/gi, "")
        .trim();
      const nextCapKo = stripAtlasMtpClaims(scopedFamily.diagram.captionKo, hasExtSupport ? extLabelList : "", "ko");
      const nextCapEn = stripAtlasMtpClaims(scopedFamily.diagram.captionEn, hasExtSupport ? extLabelList : "", "en");
      if (nextCapKo !== scopedFamily.diagram.captionKo || nextCapEn !== scopedFamily.diagram.captionEn) {
        scopedFamily.diagram.captionKo = nextCapKo;
        scopedFamily.diagram.captionEn = nextCapEn;
        noMtpCaptionChanged = true;
      }
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
        const nodeText = `${n.labelKo} ${n.labelEn} ${n.subKo} ${n.subEn} ${n.badge}`;
        if (ATLAS_MTP_NEGATED_RE.test(nodeText)) return n;
        if (!ATLAS_MTP_TOKEN_RE.test(nodeText) && n.mechanismId !== "mtp_spec") return n;
        if (hasExtSupport) {
          return {
            ...n,
            labelKo: "LM Head (외부 드래프터 호환)",
            labelEn: "LM Head (External Drafter Ready)",
            subKo: `내장 MTP 없음 · 호환 엔진 시 외부 ${extLabelList} 선택 가능`,
            subEn: `No built-in MTP · optional external ${extLabelList} in compatible engines`,
            badge: "EXT DRAFT",
            mechanismId: "mtp_spec",
            paperIds: [],
          };
        }
        return {
          ...n,
          labelKo: "LM Head (내장 MTP 없음)",
          labelEn: "LM Head (No Built-in MTP)",
          subKo: "실측 mtpLayers=0 · 표준 자동회귀 출력 헤드",
          subEn: "Observed mtpLayers=0 · standard autoregressive output head",
          badge: "LM HEAD",
          mechanismId: undefined,
          paperIds: [],
        };
      });
    }

    // Scrub unreachable format-gated drafters (e.g. DMTP on GGUF-only Qwen4, LiLiCorr on NVFP4-only Nemotron)
    // from variant head nodes, captions, and direct node paperIds while distinguishing family background (never inferring MTP absence!)
    let drafterScrubChanged = false;
    if (unreachableDrafters.length > 0) {
      const scrubDrafterText = (text: string): string => {
        let out = text;
        if (unreachableDrafters.includes("dmtp")) {
          out = out
            .replace(/\bDMTP\s*[/·]\s*/gi, "")
            .replace(/\s*[+/·]\s*DMTP\b|\bDMTP\s*[+/·]\s*|\bDMTP\b/gi, " ");
        }
        if (unreachableDrafters.includes("lilicorr")) {
          out = out
            .replace(/\bLiLiCorr\s*[/·]\s*/gi, "")
            .replace(/\s*[+/·]\s*LiLiCorr\b|\bLiLiCorr\s*[+/·]\s*|\bLiLiCorr\b/gi, " ");
        }
        return out
          .replace(/\s{2,}/g, " ")
          .replace(/\s+([,.)·])/g, "$1")
          .replace(/([+/·])\s*([+/·])/g, "$1")
          .replace(/^[+/·\s]+|[+/·\s]+$/g, "")
          .trim();
      };
      const droppedPaperIds = new Set<string>();
      if (unreachableDrafters.includes("dmtp")) droppedPaperIds.add("dmtp_2026");
      if (unreachableDrafters.includes("lilicorr")) droppedPaperIds.add("lilicorr_2026");
      const drafterNames = unreachableDrafters
        .map((d) => (Object.hasOwn(ATLAS_EXT_SPEC_LABELS, d) ? ATLAS_EXT_SPEC_LABELS[d] : d.toUpperCase()))
        .join("/");
      const cleanCapKo = scrubDrafterText(scopedFamily.diagram.captionKo);
      const cleanCapEn = scrubDrafterText(scopedFamily.diagram.captionEn);
      scopedFamily.diagram.captionKo = `${cleanCapKo} (이 판본 포맷 기준 워크벤치 미도달 드래프터 ${drafterNames}는 계열 배경으로 구분되며, 내장 MTP 유무와 별개입니다.)`;
      scopedFamily.diagram.captionEn = `${cleanCapEn} (Format-gated family drafter ${drafterNames} is separated as family background for this checkpoint and does not imply built-in MTP absence.)`;
      drafterScrubChanged = true;
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
        if (n.kind !== "head" && n.mechanismId !== "mtp_spec") return n;
        const nextPaperIds = (n.paperIds || []).filter((pid) => !droppedPaperIds.has(pid));
        return {
          ...n,
          labelKo: scrubDrafterText(n.labelKo) || n.labelKo,
          labelEn: scrubDrafterText(n.labelEn) || n.labelEn,
          subKo: scrubDrafterText(n.subKo) || n.subKo,
          subEn: scrubDrafterText(n.subEn) || n.subEn,
          badge: scrubDrafterText(n.badge) || "MTP HEAD",
          paperIds: nextPaperIds,
        };
      });
    }

    // Scrub unreachable engines on specific format-gated Atlas variant nodes (Inkling Mini MXFP4 drops Basalt; Amazon Ergo fixed safetensors drops Strata)
    if (isInklingMiniMxfp4) {
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
        n.id === "moe"
          ? {
              ...n,
              subKo: n.subKo.replace(/\/Basalt\b|\bBasalt\//gi, ""),
              subEn: n.subEn.replace(/\/Basalt\b|\bBasalt\//gi, ""),
            }
          : n,
      );
    }
    if (isAmazonErgoFixedSt) {
      scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) =>
        n.id === "head"
          ? {
              ...n,
              subKo: "vLLM · SGLang · ik_llama 오프로드",
              subEn: "vLLM / SGLang / ik_llama offload",
            }
          : n,
      );
    }

    // Universal invariant across ALL 356 rows: never expose a diagram node with a mechanismId outside effectiveMechanismIds!
    // Front-load applicability negation so 2-line SVG truncation never drops "미채택" / "Not in this model"
    scopedFamily.diagram.nodes = scopedFamily.diagram.nodes.map((n) => {
      if (n.mechanismId && !effectiveMechanismIds.includes(n.mechanismId)) {
        return {
          ...n,
          mechanismId: undefined,
          paperIds: [],
          badge: "FAMILY REF",
          subKo: `선택 모델 미채택 · 타 판본: ${n.subKo}`,
          subEn: `Not in this model · other variants: ${n.subEn}`,
        };
      }
      return n;
    });

    // Keep top plainIntro answer aligned with variant-overridden or has_mtp=false-scrubbed checkpoint architecture!
    const baseIntroHasMtp =
      hasExplicitNoMtp && ATLAS_MTP_TOKEN_RE.test(baseIntro.answer) && !ATLAS_MTP_NEGATED_RE.test(baseIntro.answer);
    const resolvedPlainIntro: FamilyPlainIntro =
      isOverride || noMtpCaptionChanged || drafterScrubChanged || baseIntroHasMtp
        ? {
            question: baseIntro.question,
            answer: locale === "en" ? scopedFamily.diagram.captionEn : scopedFamily.diagram.captionKo,
          }
        : baseIntro;

    return {
      family: scopedFamily,
      shortTag: shortTagOut,
      plainIntro: resolvedPlainIntro,
      isVariantOverride: isOverride || noMtpCaptionChanged || baseIntroHasMtp,
    };
  }

  return { family, shortTag: baseTag, plainIntro: baseIntro, isVariantOverride: false };
}

/** Filter representative model families for the model-first paper guide (searches ALL 327+ models) */
export function selectGuideFamilies(
  atlas: ArchAtlasV1,
  idx: AtlasIndexes,
  opts: {
    scope: StarterModelScope;
    query?: string;
    taxFamilies?: Record<string, { name?: string; shortTag?: string }>;
  },
): AtlasFamily[] {
  const q = (opts.query || "").trim().toLowerCase();
  const baseList: AtlasFamily[] = (() => {
    if (q) return atlas.families;
    if (opts.scope === "starter") {
      return STARTER_FAMILY_IDS.map((id) => idx.familyById.get(id)).filter((f): f is AtlasFamily => Boolean(f));
    }
    if (opts.scope === "flagship") return atlas.families.filter((f) => f.tier === "flagship");
    if (opts.scope === "media") return atlas.families.filter((f) => f.group === "media_audio");
    if (opts.scope === "science") return atlas.families.filter((f) => f.group === "frontier_science");
    return atlas.families;
  })();

  const filtered = q
    ? baseList.filter((f) => matchesFamilySearch(f, q, idx, opts.taxFamilies))
    : [...baseList];

  return filtered.sort((a, b) => {
    const d = compareReleaseDesc(getFamilyLatestDate(a.familyId, idx), getFamilyLatestDate(b.familyId, idx));
    if (d !== 0) return d;
    return baseList.indexOf(a) - baseList.indexOf(b);
  });
}

/* Dedicated Hash Router for /open-weight-model-ark-202612/atlas/ */
export type AtlasTab = "arch" | "matrix" | "models" | "orgs" | "roadmap" | "papers" | "graph";

export interface AtlasRouteState {
  tab: AtlasTab;
  familyId?: string;
  group?: AtlasFamilyGroup;
  nodeId?: string;
  mechanismId?: string;
  compareLeft?: string;
  compareRight?: string;
  paperId?: string;
  paperModelId?: string;
  paperPath?: "basics" | "latest" | "all";
  modelSlug?: string;
  orgId?: string;
  trackId?: string;
}

function safeDecodeSegment(seg: string): string | null {
  try {
    return decodeURIComponent(seg);
  } catch {
    return null;
  }
}

export function parseAtlasHash(hashStr: string): AtlasRouteState {
  const clean = (hashStr || "").replace(/^#/, "");
  if (!clean || !clean.startsWith("/")) return { tab: "arch" };
  const [pathPart, queryPart = ""] = clean.split("?");
  const segs = pathPart.split("/").filter(Boolean);
  const qs = new URLSearchParams(queryPart);
  const head = segs[0] || "arch";
  const slugParam = qs.get("slug") || undefined;

  if (head === "matrix" || head === "mech" || head === "compare") {
    const st: AtlasRouteState = { tab: "matrix" };
    if (head === "mech" && segs[1]) {
      const dec = safeDecodeSegment(segs[1]);
      if (dec === null) return { tab: "arch" };
      st.mechanismId = dec;
    }
    if (qs.get("mech")) st.mechanismId = qs.get("mech") || undefined;
    if (head === "compare" && segs[1] && segs[2]) {
      const decL = safeDecodeSegment(segs[1]);
      const decR = safeDecodeSegment(segs[2]);
      if (decL === null || decR === null) return { tab: "arch" };
      st.compareLeft = decL;
      st.compareRight = decR;
    }
    if (qs.get("left")) st.compareLeft = qs.get("left") || undefined;
    if (qs.get("right")) st.compareRight = qs.get("right") || undefined;
    return st;
  }

  if (head === "models") {
    const st: AtlasRouteState = { tab: "models" };
    if (segs[1]) {
      const dec = safeDecodeSegment(segs[1]);
      if (dec === null) return { tab: "arch" };
      st.familyId = dec;
    }
    if (qs.get("fam")) st.familyId = qs.get("fam") || undefined;
    const grpParam = qs.get("grp") as AtlasFamilyGroup | null;
    if (grpParam && Object.hasOwn(GROUP_LABELS, grpParam)) st.group = grpParam;
    if (qs.get("mech")) st.mechanismId = qs.get("mech") || undefined;
    if (qs.get("org")) st.orgId = qs.get("org") || undefined;
    if (slugParam) st.modelSlug = slugParam;
    return st;
  }

  if (head === "orgs") {
    const st: AtlasRouteState = { tab: "orgs" };
    if (segs[1]) {
      const dec = safeDecodeSegment(segs[1]);
      if (dec === null) return { tab: "arch" };
      st.orgId = dec;
    }
    if (qs.get("org")) st.orgId = qs.get("org") || undefined;
    return st;
  }

  if (head === "roadmap") {
    const st: AtlasRouteState = { tab: "roadmap" };
    if (segs[1]) {
      const dec = safeDecodeSegment(segs[1]);
      if (dec === null) return { tab: "arch" };
      st.trackId = dec;
    }
    if (qs.get("track")) st.trackId = qs.get("track") || undefined;
    return st;
  }

  if (head === "graph") {
    const st: AtlasRouteState = { tab: "graph" };
    if (segs[1]) {
      const dec = safeDecodeSegment(segs[1]);
      if (dec === null) return { tab: "arch" };
      st.modelSlug = dec;
    }
    if (slugParam) st.modelSlug = slugParam;
    return st;
  }

  if (head === "papers" || head === "paper") {
    const st: AtlasRouteState = { tab: "papers" };
    if (segs[1]) {
      const dec = safeDecodeSegment(segs[1]);
      if (dec === null) return { tab: "arch" };
      st.paperId = dec;
    }
    if (qs.get("id")) st.paperId = qs.get("id") || undefined;
    if (qs.get("model")) st.paperModelId = qs.get("model") || undefined;
    const pathParam = qs.get("path");
    if (pathParam === "basics" || pathParam === "all") st.paperPath = pathParam;
    if (slugParam) st.modelSlug = slugParam;
    return st;
  }

  const st: AtlasRouteState = { tab: "arch" };
  if (head === "arch" && segs[1]) {
    const dec = safeDecodeSegment(segs[1]);
    if (dec === null) return { tab: "arch" };
    st.familyId = dec;
  }
  if (qs.get("node")) st.nodeId = qs.get("node") || undefined;
  if (slugParam) st.modelSlug = slugParam;
  return st;
}

export function buildAtlasHash(state: AtlasRouteState): string {
  const qs = new URLSearchParams();
  if (state.tab === "matrix") {
    if (state.mechanismId) qs.set("mech", state.mechanismId);
    if (state.compareLeft && state.compareRight) {
      qs.set("left", state.compareLeft);
      qs.set("right", state.compareRight);
    }
    const q = qs.toString();
    return `#/matrix${q ? `?${q}` : ""}`;
  }
  if (state.tab === "models") {
    if (state.group) qs.set("grp", state.group);
    if (state.mechanismId) qs.set("mech", state.mechanismId);
    if (state.orgId) qs.set("org", state.orgId);
    if (state.modelSlug) qs.set("slug", state.modelSlug);
    const q = qs.toString();
    const base = state.familyId ? `#/models/${encodeURIComponent(state.familyId)}` : "#/models";
    return `${base}${q ? `?${q}` : ""}`;
  }
  if (state.tab === "orgs") {
    const base = state.orgId ? `#/orgs/${encodeURIComponent(state.orgId)}` : "#/orgs";
    return base;
  }
  if (state.tab === "roadmap") {
    if (state.trackId) qs.set("track", state.trackId);
    const q = qs.toString();
    return `#/roadmap${q ? `?${q}` : ""}`;
  }
  if (state.tab === "graph") {
    return state.modelSlug ? `#/graph/${encodeURIComponent(state.modelSlug)}` : "#/graph";
  }
  if (state.tab === "papers") {
    if (state.paperModelId) qs.set("model", state.paperModelId);
    if (state.paperModelId && state.paperPath && state.paperPath !== "latest") qs.set("path", state.paperPath);
    if (state.modelSlug) qs.set("slug", state.modelSlug);
    const q = qs.toString();
    const base = state.paperId ? `#/papers/${encodeURIComponent(state.paperId)}` : "#/papers";
    return `${base}${q ? `?${q}` : ""}`;
  }
  if (state.nodeId) qs.set("node", state.nodeId);
  if (state.modelSlug) qs.set("slug", state.modelSlug);
  const q = qs.toString();
  const base = state.familyId ? `#/arch/${encodeURIComponent(state.familyId)}` : "#/arch";
  return `${base}${q ? `?${q}` : ""}`;
}

export function buildMainArkUrl(
  baseUrl: string,
  hashPath: string,
  locale: Locale,
  opts?: { explicitLang?: boolean },
): string {
  const root = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const langQ = opts?.explicitLang ? `?lang=${locale}` : locale === "en" ? "?lang=en" : "";
  return `${root}${langQ}${hashPath}`;
}

import { getAtlasBasePath } from "./navLinks";

export function buildAtlasSubpageUrl(
  baseUrl: string,
  state: AtlasRouteState,
  locale: Locale,
  opts?: { explicitLang?: boolean },
): string {
  const langQ = opts?.explicitLang ? `?lang=${locale}` : locale === "en" ? "?lang=en" : "";
  return `${getAtlasBasePath(baseUrl)}${langQ}${buildAtlasHash(state)}`;
}

/** Runtime fetch & Zod validation for /data/arch-atlas.json */
export async function loadArchAtlasData(): Promise<ArchAtlasV1> {
  const base = import.meta.env.BASE_URL || "/";
  const res = await fetch(`${base}data/arch-atlas.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading arch-atlas.json`);
  const json = await res.json();
  return ArchAtlasSchema.parse(json);
}

/** Category & group display labels (KO/EN) */
export const CATEGORY_LABELS: Record<AtlasCategoryId, { ko: string; en: string; icon: string }> = {
  attention: { ko: "어텐션 · KV 압축", en: "Attention & KV Compression", icon: "🎯" },
  linear_ssm: { ko: "선형 · SSM · RNN", en: "Linear · SSM · RNN", icon: "⚡" },
  moe_memory: { ko: "MoE · 조건부 메모리 · 양자화", en: "MoE · Memory · Quantization", icon: "🧩" },
  depth_residual: { ko: "잔차 스트림 · 루프 · 위치인코딩", en: "Residual · Loop · PosEnc", icon: "🔁" },
  decoding: { ko: "MTP · 투기적 디코딩 · 확산 LLM", en: "MTP · SpecDec · Diffusion LLM", icon: "🚀" },
  multimodal: { ko: "멀티모달 · DiT · 3D · 과학", en: "Multimodal · DiT · 3D · Science", icon: "🌐" },
};

export const GROUP_LABELS: Record<AtlasFamilyGroup, { ko: string; en: string; icon: string }> = {
  hybrid_linear: { ko: "하이브리드 선형 · SSM", en: "Hybrid Linear · SSM", icon: "⚡" },
  mla_sparse: { ko: "MLA · 동적 희소 어텐션", en: "MLA · Dynamic Sparse", icon: "🎯" },
  swa_global: { ko: "SWA · 인터리브 · 표준 MoE/Dense", en: "SWA · Interleaved · MoE/Dense", icon: "🧱" },
  frontier_alt: { ko: "루프 · 3진 1.58b · 확산 LLM · RNN", en: "Looped · Ternary · dLLM · RNN", icon: "🧪" },
  media_audio: { ko: "이미지/영상 DiT · 음성 · RAG 인코더", en: "Image/Video DiT · Audio · RAG", icon: "🎨" },
  frontier_science: { ko: "OCR · GUI · 3D · VLA · 월드 · 수학 · 바이오", en: "OCR · GUI · 3D · VLA · World · Bio", icon: "🔬" },
};

export const PAPER_KIND_LABELS: Record<AtlasPaperKind, { ko: string; en: string }> = {
  foundational: { ko: "원천 논문", en: "Foundational" },
  model_report: { ko: "모델 리포트", en: "Model Report" },
  kernel_system: { ko: "커널 · 엔진", en: "Kernel / System" },
  analysis: { ko: "분석 · 서빙", en: "Analysis" },
};

export interface AtlasModelSourceMeta {
  model: string;
  repo: string;
  url?: string;
  prec: string;
  origGb: number;
  layers?: number | string | null;
  experts?: string | null;
  ctxK?: number | null;
  isVariantOverride: boolean;
  xrayLoadState: "loading" | "loaded" | "error";
  xray?: {
    headerCoverage: "all_shards" | "representative_shards" | "config_only" | "none";
    isComplete: boolean;
    probedShards: number;
    totalShards: number;
    directTensors: number;
    propagatedTensors: number;
    unprobedTensors: number;
    totalTensors: number;
    commitSha?: string | null;
    primaryQuant: string;
    dtypes: string[];
    totalGb: number;
  } | null;
}

/** Pure Markdown summary exporter for Atlas family or model-scoped views. */
export function buildAtlasFamilyMarkdown(
  family: AtlasFamily,
  familyName: string,
  models: CatalogRow[],
  mechLabels: string[],
  papers: { shortTitle: string; arxivId?: string; url: string }[],
  locale: Locale,
  modelSource?: AtlasModelSourceMeta | null,
): string {
  const isEn = locale === "en";
  const lines = [
    `# ${familyName} (${family.familyId})`,
    `- **Summary**: ${isEn ? family.headlineEn : family.headlineKo}`,
    `- **Attention**: ${family.specs.attnPattern}`,
    `- **FFN/MoE**: ${family.specs.ffnPattern}`,
    `- **KV/Memory**: ${family.specs.kvTrait}`,
    `- **Positional Encoding**: ${family.specs.posEncoding}`,
    `- **Mechanisms (${mechLabels.length})**: ${mechLabels.join(", ")}`,
    `- **Models (${models.length})**: ${models.slice(0, 10).map((m) => m.model).join(", ")}`,
  ];
  if (modelSource) {
    let xrayLine: string;
    if (modelSource.xrayLoadState === "loading") {
      xrayLine = isEn
        ? `- **X-Ray headers**: _Loading X-Ray index (not yet verified; catalog-listed values shown above)._`
        : `- **X-Ray 실측**: _X-Ray 인덱스 불러오는 중(아직 확인 전 · 위 카탈로그 기재 수치 기준)._`;
    } else if (modelSource.xrayLoadState === "error") {
      xrayLine = isEn
        ? `- **X-Ray headers**: _Unavailable (failed to load X-Ray index; catalog-listed values shown above)._`
        : `- **X-Ray 실측**: _X-Ray 인덱스 로드 실패로 확인 불가(위 카탈로그 기재 수치 기준)._`;
    } else if (modelSource.xray) {
      const x = modelSource.xray;
      const shaPart = x.commitSha ? ` @ \`${x.commitSha.slice(0, 10)}\`` : "";
      const dtypePart = `\`${x.primaryQuant}\` [${x.dtypes.join(", ")}]`;
      const hasProp = x.propagatedTensors > 0;
      if (x.headerCoverage === "all_shards" && x.isComplete && !hasProp) {
        xrayLine = isEn
          ? `- **X-Ray observed headers (all shards)** (${x.probedShards}/${x.totalShards} shards${shaPart}; direct ${x.directTensors}/${x.totalTensors} tensors): ${dtypePart} · ${x.totalGb.toFixed(2)} GB`
          : `- **X-Ray 전 샤드 실측 헤더** (${x.probedShards}/${x.totalShards} 샤드${shaPart} · 직접 측정 ${x.directTensors}/${x.totalTensors} 텐서): ${dtypePart} · ${x.totalGb.toFixed(2)} GB`;
      } else if (!x.isComplete && !hasProp) {
        xrayLine = isEn
          ? `- **X-Ray partial direct headers** (${x.probedShards}/${x.totalShards} probed shards${shaPart}; direct ${x.directTensors} + unprobed ${x.unprobedTensors} tensors, partial/incomplete): ${dtypePart} · ${x.totalGb.toFixed(2)} GB (direct headers only; unprobed tensors excluded)`
          : `- **X-Ray 부분 직접 실측 헤더** (${x.probedShards}/${x.totalShards} 샤드 프로브${shaPart} · 직접 측정 ${x.directTensors} + 미측정 ${x.unprobedTensors} 텐서 · 부분 집계): ${dtypePart} · ${x.totalGb.toFixed(2)} GB (직접 실측분만 · 미측정 제외)`;
      } else if (x.isComplete) {
        xrayLine = isEn
          ? `- **X-Ray representative-shard estimate** (${x.probedShards}/${x.totalShards} probed shards${shaPart}; direct ${x.directTensors} + propagated ${x.propagatedTensors} tensors): ${dtypePart} · ${x.totalGb.toFixed(2)} GB (includes propagated estimates)`
          : `- **X-Ray 대표 샤드 기반 추정 집계** (${x.probedShards}/${x.totalShards} 샤드 직접 프로브${shaPart} · 직접 ${x.directTensors} + 전파 추정 ${x.propagatedTensors} 텐서): ${dtypePart} · ${x.totalGb.toFixed(2)} GB (전파 추정분 포함)`;
      } else {
        xrayLine = isEn
          ? `- **X-Ray partial representative-shard estimate** (${x.probedShards}/${x.totalShards} probed shards${shaPart}; direct ${x.directTensors} + propagated ${x.propagatedTensors} + unprobed ${x.unprobedTensors} tensors, partial/incomplete): ${dtypePart} · ${x.totalGb.toFixed(2)} GB (includes propagated estimates; unprobed tensors excluded)`
          : `- **X-Ray 대표 샤드 부분 추정 집계** (${x.probedShards}/${x.totalShards} 샤드 직접 프로브${shaPart} · 직접 ${x.directTensors} + 전파 추정 ${x.propagatedTensors} + 미측정 ${x.unprobedTensors} 텐서 · 부분 집계): ${dtypePart} · ${x.totalGb.toFixed(2)} GB (전파 추정 포함 · 미측정 제외)`;
      }
    } else {
      xrayLine = isEn
        ? `- **X-Ray headers**: _Not dissected for this checkpoint (catalog-listed values only)._`
        : `- **X-Ray 실측**: _이 판본의 safetensors 헤더 해부 없음(위 카탈로그 기재 수치 기준)._`;
    }

    lines.push(
      ``,
      `## Selected Checkpoint Source`,
      `- **Catalog entry**: ${modelSource.model} · \`${modelSource.repo}\`${modelSource.url ? ` (${modelSource.url})` : ""} · Catalog listed: ${modelSource.prec} / ${modelSource.origGb.toFixed(2)} GB${modelSource.experts ? ` · ${modelSource.experts}` : ""}`,
      xrayLine,
      ``,
      `## Family Background References (${papers.length})`,
      ...(modelSource.isVariantOverride
        ? [
            isEn
              ? `_Note: Family-level background literature; catalog-listed totals and X-Ray observed/estimated metadata (when present) are separated above._`
              : `_참고: 계열 수준의 배경 문헌이며, 카탈로그 보관 수치와 X-Ray 실측·추정 정보(존재 시)를 위 항목에 구분 표기했습니다._`,
          ]
        : []),
      ...papers.map((p) => `- ${p.shortTitle}${p.arxivId ? ` (arXiv:${p.arxivId})` : ""}: ${p.url}`),
    );
  } else {
    lines.push(
      ``,
      `## Primary Sources (${papers.length})`,
      ...papers.map((p) => `- ${p.shortTitle}${p.arxivId ? ` (arXiv:${p.arxivId})` : ""}: ${p.url}`),
    );
  }
  return lines.join("\n");
}
