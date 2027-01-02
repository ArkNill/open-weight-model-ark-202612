/* Pure Structure Similarity & Verified Lineage Graph Core (Zero DOM/React coupling) */
import { z } from "./zod";
import { rowHasMechanism, type ArchAtlasV1, type AtlasIndexes } from "./archAtlas";
import type { CatalogRow } from "./types";

const HttpsUrlSchema = z.string().refine((u) => /^https:\/\/[^\s]+$/i.test(u), {
  message: "Must be an https:// URL",
});

export const CodeMetaSchema = z
  .object({
    provenance: z.enum(["custom_auto_map", "upstream_transformers"]),
    fileName: z.string().min(1),
    commitSha: z.string().min(4),
    sourceUrl: HttpsUrlSchema,
    components: z.number().int().min(1),
  })
  .strict();

export const CodeAstEvidenceSchema = z
  .object({
    codeBasis: z.enum(["custom_vs_custom", "custom_vs_upstream", "upstream_vs_upstream"]),
    astSubtreeScore: z.number().min(0).max(1),
    winnowingScore: z.number().min(0).max(1),
    residualNovelScore: z.number().min(0).max(1),
    commonAncestor: z.string().nullable(),
    ancestorExplainedRatio: z.number().min(0).max(1),
    matchedRoles: z.array(z.string()),
    divergedRoles: z.array(z.string()),
    aCode: z.string().min(1),
    bCode: z.string().min(1),
  })
  .strict();

export const StructureNodeSchema = z
  .object({
    id: z.string().min(1),
    slug: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/),
    model: z.string().min(1),
    family: z.string().nullable(),
    headerCoverage: z.enum(["all_shards", "representative_shards", "config_only", "none"]),
    isComplete: z.boolean(),
    isHelper: z.boolean(),
    isMoe: z.boolean(),
    numLayers: z.number().int().min(0),
    hiddenSize: z.number().int().nullable(),
    directPct: z.number().min(0).max(100),
    exactEligible: z.boolean(),
    excludedReason: z.string().nullable(),
    mixers: z.array(z.string()),
    codeMeta: CodeMetaSchema.nullable().optional(),
  })
  .strict();

export const VerifiedLineageEdgeSchema = z
  .object({
    edgeKind: z.literal("verified_lineage"),
    parentId: z.string().min(1),
    childId: z.string().min(1),
    parentSlug: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/),
    childSlug: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/),
    relation: z.enum([
      "fine_tuned_from",
      "continued_pretraining",
      "quantized_from",
      "merged_from",
      "distilled_from",
      "abliterated_from",
    ]),
    sourceUrl: HttpsUrlSchema,
    locator: z.string().min(1),
    evidenceBasis: z.enum(["official_declaration", "verified_checkpoint_lineage"]),
    checkedAt: z.string().regex(/^20[12][0-9]-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/),
    reviewStatus: z.literal("verified"),
  })
  .strict()
  .refine((e) => e.parentId !== e.childId, { message: "Lineage edge cannot self-loop" });

export const MeasuredSimilarityEdgeSchema = z
  .object({
    edgeKind: z.literal("measured_similarity"),
    aId: z.string().min(1),
    bId: z.string().min(1),
    aSlug: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/),
    bSlug: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/),
    scope: z.enum(["exact_shape", "topology_dist", "code_ast"]),
    score: z.number().min(0).max(1),
    observedCoverage: z
      .object({
        aCoverage: z.enum(["all_shards", "representative_shards"]),
        bCoverage: z.enum(["all_shards", "representative_shards"]),
        aDirectPct: z.number().min(0).max(100),
        bDirectPct: z.number().min(0).max(100),
      })
      .strict(),
    sharedSummary: z.string().min(1),
    differences: z.array(z.string()),
    codeEvidence: CodeAstEvidenceSchema.optional(),
  })
  .strict()
  .refine((e) => e.aId < e.bId, { message: "Measured similarity edge must be undirected canonical (aId < bId)" })
  .refine(
    (e) =>
      e.scope !== "exact_shape" ||
      (e.observedCoverage.aCoverage === "all_shards" && e.observedCoverage.bCoverage === "all_shards"),
    { message: "exact_shape scope strictly excludes propagated representative_shards models" },
  )
  .refine((e) => (e.scope === "code_ast") === Boolean(e.codeEvidence), {
    message: "codeEvidence is required on code_ast edges and forbidden on non-code_ast edges",
  });

export const StructureNeighborsSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    algorithmVersion: z.string().min(1),
    generatedAt: z.string(),
    inputDigests: z.record(z.string(), z.string().regex(/^[0-9a-f]{12}$/)),
    stats: z
      .object({
        totalNodes: z.number().int().min(0),
        exactEligibleNodes: z.number().int().min(0),
        exactPairs: z.number().int().min(0),
        topologyPairs: z.number().int().min(0),
        codeAnalyzedNodes: z.number().int().min(0),
        codeAstPairs: z.number().int().min(0),
        verifiedLineageEdges: z.number().int().min(0),
      })
      .strict(),
    nodes: z.array(StructureNodeSchema),
    verifiedLineage: z.array(VerifiedLineageEdgeSchema),
    measuredSimilarity: z.array(MeasuredSimilarityEdgeSchema),
  })
  .strict();

export type CodeMeta = z.infer<typeof CodeMetaSchema>;
export type CodeAstEvidence = z.infer<typeof CodeAstEvidenceSchema>;

export type StructureNodeMeta = z.infer<typeof StructureNodeSchema>;
export type VerifiedLineageEdge = z.infer<typeof VerifiedLineageEdgeSchema>;
export type MeasuredSimilarityEdge = z.infer<typeof MeasuredSimilarityEdgeSchema>;
export type StructureNeighborsV1 = z.infer<typeof StructureNeighborsSchema>;

let cachedNeighborsPromise: Promise<StructureNeighborsV1> | null = null;

export function loadStructureNeighbors(baseUrl?: string): Promise<StructureNeighborsV1> {
  if (!cachedNeighborsPromise) {
    const base = baseUrl ?? import.meta.env.BASE_URL ?? "/";
    const norm = base.endsWith("/") ? base : `${base}/`;
    cachedNeighborsPromise = fetch(`${norm}data/structure-neighbors.v1.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading structure-neighbors.v1.json`);
        return res.json();
      })
      .then((raw) => StructureNeighborsSchema.parse(raw))
      .catch((err) => {
        cachedNeighborsPromise = null;
        throw err;
      });
  }
  return cachedNeighborsPromise;
}

export interface GraphLayerToggles {
  showVerifiedLineage: boolean;
  showExactShape: boolean;
  showCodeAst?: boolean;
  showTopologyDist: boolean;
  showMechLiterature: boolean;
}

export type ExploreNodeKind = "seed" | "model" | "mechanism" | "paper";
export type ExploreEdgeKind =
  | "verified_lineage"
  | "exact_shape"
  | "code_ast"
  | "topology_dist"
  | "uses_mechanism"
  | "related_reading";

export interface ExploreNode {
  key: string;
  kind: ExploreNodeKind;
  hop: 0 | 1 | 2;
  label: string;
  subLabel: string;
  slug?: string;
  rowId?: string;
  familyId?: string | null;
  mechId?: string;
  paperId?: string;
  paperUrl?: string;
  hasXray?: boolean;
  xrayMeta?: StructureNodeMeta;
}

export interface ExploreEdge {
  key: string;
  kind: ExploreEdgeKind;
  directed: boolean;
  from: string;
  to: string;
  score?: number;
  relation?: string;
  sourceUrl?: string;
  locator?: string;
  evidenceBasis?: string;
  sharedSummary?: string;
  differences?: string[];
  observedCoverage?: MeasuredSimilarityEdge["observedCoverage"];
  codeEvidence?: CodeAstEvidence;
}

export interface ExploreSubgraph {
  seedSlug: string;
  seedRow: CatalogRow | null;
  seedXray: StructureNodeMeta | null;
  nodes: ExploreNode[];
  edges: ExploreEdge[];
  truncatedNodes: boolean;
  truncatedEdges: boolean;
}

export function buildExploreSubgraph(opts: {
  seedSlug: string;
  neighborsDoc: StructureNeighborsV1 | null;
  atlas: ArchAtlasV1;
  indexes: AtlasIndexes;
  allRows: CatalogRow[];
  toggles: GraphLayerToggles;
  expandedKeys?: ReadonlySet<string>;
  maxNodes?: number;
  maxEdges?: number;
  locale: "ko" | "en";
}): ExploreSubgraph {
  const {
    seedSlug,
    neighborsDoc,
    atlas,
    indexes,
    allRows,
    toggles,
    expandedKeys = new Set<string>(),
    maxNodes = 40,
    maxEdges = 80,
    locale,
  } = opts;
  const isEn = locale === "en";

  const rowBySlug = new Map<string, CatalogRow>();
  const rowById = new Map<string, CatalogRow>();
  for (const r of allRows) {
    rowBySlug.set(r.slug, r);
    rowById.set(r.id, r);
  }
  const xrayBySlug = new Map<string, StructureNodeMeta>();
  const xrayById = new Map<string, StructureNodeMeta>();
  if (neighborsDoc) {
    for (const n of neighborsDoc.nodes) {
      xrayBySlug.set(n.slug, n);
      xrayById.set(n.id, n);
    }
  }

  const seedRow = rowBySlug.get(seedSlug) || null;
  const seedXray = xrayBySlug.get(seedSlug) || null;
  if (!seedRow) {
    return {
      seedSlug,
      seedRow: null,
      seedXray: null,
      nodes: [],
      edges: [],
      truncatedNodes: false,
      truncatedEdges: false,
    };
  }

  const nodesMap = new Map<string, ExploreNode>();
  const edgesMap = new Map<string, ExploreEdge>();
  let truncatedNodes = false;
  let truncatedEdges = false;

  const addNode = (node: ExploreNode): boolean => {
    const existing = nodesMap.get(node.key);
    if (existing) {
      if (node.hop < existing.hop) existing.hop = node.hop;
      return true;
    }
    if (nodesMap.size >= maxNodes) {
      truncatedNodes = true;
      return false;
    }
    nodesMap.set(node.key, node);
    return true;
  };

  const addEdge = (edge: ExploreEdge): boolean => {
    if (edgesMap.has(edge.key)) return true;
    if (!nodesMap.has(edge.from) || !nodesMap.has(edge.to)) return false;
    if (edgesMap.size >= maxEdges) {
      truncatedEdges = true;
      return false;
    }
    edgesMap.set(edge.key, edge);
    return true;
  };

  const makeModelNode = (row: CatalogRow, hop: 0 | 1 | 2): ExploreNode => {
    const xm = xrayBySlug.get(row.slug);
    const parts: string[] = [];
    if (xm) {
      parts.push(`${xm.numLayers}L`);
      if (xm.headerCoverage === "representative_shards") {
        parts.push(isEn ? `rep ${xm.directPct}%` : `대표 ${xm.directPct}%`);
      } else if (xm.headerCoverage === "all_shards") {
        parts.push(isEn ? "all shards" : "전 샤드");
      }
    } else if (row.inf?.params_b) {
      parts.push(`${row.inf.params_b}B`);
    }
    if (row.arch?.family) parts.push(row.arch.family);
    return {
      key: `model:${row.slug}`,
      kind: hop === 0 ? "seed" : "model",
      hop,
      label: row.model,
      subLabel: parts.join(" · "),
      slug: row.slug,
      rowId: row.id,
      familyId: row.arch?.family || null,
      hasXray: Boolean(xm),
      xrayMeta: xm,
    };
  };

  addNode(makeModelNode(seedRow, 0));

  const expandModelNeighbors = (targetRow: CatalogRow, nextHop: 1 | 2) => {
    const targetKey = `model:${targetRow.slug}`;

    // 1. Verified Lineage (directed, strictly curated official primary sources)
    if (toggles.showVerifiedLineage && neighborsDoc) {
      for (const e of neighborsDoc.verifiedLineage) {
        if (e.parentId !== targetRow.id && e.childId !== targetRow.id) continue;
        const otherId = e.parentId === targetRow.id ? e.childId : e.parentId;
        const otherRow = rowById.get(otherId);
        if (!otherRow) continue;
        if (!addNode(makeModelNode(otherRow, nextHop))) continue;
        const fromKey = `model:${e.parentSlug}`;
        const toKey = `model:${e.childSlug}`;
        addEdge({
          key: `vl:${e.parentId}->${e.childId}:${e.relation}`,
          kind: "verified_lineage",
          directed: true,
          from: fromKey,
          to: toKey,
          relation: e.relation,
          sourceUrl: e.sourceUrl,
          locator: e.locator,
          evidenceBasis: e.evidenceBasis,
        });
      }
    }

    // 2. Measured Structural Similarity (undirected: exact_shape, code_ast, and/or topology_dist)
    const wantCodeAst = Boolean(toggles.showCodeAst);
    if ((toggles.showExactShape || wantCodeAst || toggles.showTopologyDist) && neighborsDoc) {
      const scopeOrder: Record<MeasuredSimilarityEdge["scope"], number> = {
        exact_shape: 0,
        code_ast: 1,
        topology_dist: 2,
      };
      const relevant = neighborsDoc.measuredSimilarity.filter(
        (e) =>
          (e.aId === targetRow.id || e.bId === targetRow.id) &&
          ((e.scope === "exact_shape" && toggles.showExactShape) ||
            (e.scope === "code_ast" && wantCodeAst) ||
            (e.scope === "topology_dist" && toggles.showTopologyDist)),
      );
      relevant.sort((x, y) => {
        if (x.scope !== y.scope) return scopeOrder[x.scope] - scopeOrder[y.scope];
        return y.score - x.score;
      });
      for (const e of relevant) {
        const otherId = e.aId === targetRow.id ? e.bId : e.aId;
        const otherRow = rowById.get(otherId);
        if (!otherRow) continue;
        if (!addNode(makeModelNode(otherRow, nextHop))) continue;
        addEdge({
          key: `ms:${e.scope}:${e.aId}<->${e.bId}`,
          kind: e.scope,
          directed: false,
          from: `model:${e.aSlug}`,
          to: `model:${e.bSlug}`,
          score: e.score,
          sharedSummary: e.sharedSummary,
          differences: e.differences,
          observedCoverage: e.observedCoverage,
          codeEvidence: e.codeEvidence,
        });
      }
    }

    // 3. Row-scoped Mechanism & Literature Bipartite Links (strictly respects rowHasMechanism!)
    if (toggles.showMechLiterature && targetRow.arch?.family) {
      const fam = indexes.familyById.get(targetRow.arch.family);
      if (fam) {
        const effMechs = atlas.mechanisms.filter((m) => rowHasMechanism(targetRow, fam, m.id));
        for (const m of effMechs) {
          const mKey = `mech:${m.id}`;
          if (
            !addNode({
              key: mKey,
              kind: "mechanism",
              hop: nextHop,
              label: isEn ? m.shortLabel : m.nameKo,
              subLabel: isEn ? m.nameEn : m.shortLabel,
              mechId: m.id,
            })
          ) {
            continue;
          }
          addEdge({
            key: `um:${targetRow.id}->${m.id}`,
            kind: "uses_mechanism",
            directed: false,
            from: targetKey,
            to: mKey,
            sharedSummary: isEn ? `Adopts ${m.nameEn}` : `${m.nameKo} 기법 적용`,
          });
        }
        // Core papers for seed only at hop 1 (avoids clutter on 2-hop model expansions)
        if (nextHop === 1) {
          for (const pid of fam.paperIds.slice(0, 4)) {
            const p = indexes.paperById.get(pid);
            if (!p) continue;
            const pKey = `paper:${p.id}`;
            if (
              !addNode({
                key: pKey,
                kind: "paper",
                hop: 1,
                label: p.shortTitle,
                subLabel: `${p.year} · ${p.org}`,
                paperId: p.id,
                paperUrl: p.url,
              })
            ) {
              continue;
            }
            addEdge({
              key: `rp:${targetRow.id}->${p.id}`,
              kind: "related_reading",
              directed: false,
              from: targetKey,
              to: pKey,
              sharedSummary: isEn ? "Family primary reference" : "계열 1차 참고 문헌",
            });
          }
        }
      }
    }
  };

  // Hop 1 from seed
  expandModelNeighbors(seedRow, 1);

  // Hop 2 expansions for explicitly clicked 1-hop nodes (ResearchRabbit-style incremental expansion)
  const hop1Keys = [...nodesMap.values()].filter((n) => n.hop === 1).map((n) => n.key);
  for (const key of hop1Keys) {
    if (!expandedKeys.has(key)) continue;
    const node = nodesMap.get(key);
    if (!node) continue;
    if (node.kind === "model" && node.slug) {
      const mRow = rowBySlug.get(node.slug);
      if (mRow) expandModelNeighbors(mRow, 2);
    } else if (node.kind === "mechanism" && node.mechId && toggles.showMechLiterature) {
      const mech = indexes.mechById.get(node.mechId);
      if (!mech) continue;
      // Add up to 4 peer models sharing this exact row-level mechanism (preferring X-Ray dissected models)
      const peers: CatalogRow[] = [];
      for (const r of allRows) {
        if (r.slug === seedRow.slug || !r.arch?.family) continue;
        const f = indexes.familyById.get(r.arch.family);
        if (f && rowHasMechanism(r, f, mech.id)) peers.push(r);
      }
      peers.sort((a, b) => {
        const ax = xrayBySlug.has(a.slug) ? 1 : 0;
        const bx = xrayBySlug.has(b.slug) ? 1 : 0;
        if (bx !== ax) return bx - ax;
        return (b.released || "").localeCompare(a.released || "");
      });
      for (const pr of peers.slice(0, 4)) {
        if (!addNode(makeModelNode(pr, 2))) continue;
        addEdge({
          key: `um:${pr.id}->${mech.id}`,
          kind: "uses_mechanism",
          directed: false,
          from: `model:${pr.slug}`,
          to: node.key,
          sharedSummary: isEn ? `Shares ${mech.nameEn}` : `${mech.nameKo} 공유`,
        });
      }
      // Add up to 2 foundational papers for this mechanism
      for (const pid of mech.paperIds.slice(0, 2)) {
        const p = indexes.paperById.get(pid);
        if (!p) continue;
        const pKey = `paper:${p.id}`;
        if (
          !addNode({
            key: pKey,
            kind: "paper",
            hop: 2,
            label: p.shortTitle,
            subLabel: `${p.year} · ${p.org}`,
            paperId: p.id,
            paperUrl: p.url,
          })
        ) {
          continue;
        }
        addEdge({
          key: `mp:${mech.id}->${p.id}`,
          kind: "related_reading",
          directed: false,
          from: node.key,
          to: pKey,
          sharedSummary: isEn ? "Mechanism reference paper" : "기법 원 논문",
        });
      }
    }
  }

  return {
    seedSlug: seedRow.slug,
    seedRow,
    seedXray,
    nodes: [...nodesMap.values()],
    edges: [...edgesMap.values()],
    truncatedNodes,
    truncatedEdges,
  };
}

export interface PositionedGraphNode {
  node: ExploreNode;
  x: number;
  y: number;
}

export interface ExploreGraphLayout {
  width: number;
  height: number;
  nodes: PositionedGraphNode[];
  posByKey: Map<string, { x: number; y: number }>;
}

/** Deterministic concentric 2D SVG layout (0 external layout libraries) */
export function computeExploreGraphLayout(subgraph: ExploreSubgraph): ExploreGraphLayout {
  const width = 920;
  const height = 560;
  const cx = width / 2;
  const cy = height / 2;
  const posByKey = new Map<string, { x: number; y: number }>();
  const positioned: PositionedGraphNode[] = [];

  const hop0 = subgraph.nodes.filter((n) => n.hop === 0);
  const hop1 = subgraph.nodes.filter((n) => n.hop === 1);
  const hop2 = subgraph.nodes.filter((n) => n.hop === 2);

  for (const n of hop0) {
    posByKey.set(n.key, { x: cx, y: cy });
    positioned.push({ node: n, x: cx, y: cy });
  }

  const placeRing = (list: ExploreNode[], rx: number, ry: number, angleOffset: number) => {
    const count = list.length;
    if (count === 0) return;
    // Group by kind for clean visual clustering
    const sorted = [...list].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
      return a.key.localeCompare(b.key);
    });
    for (let i = 0; i < count; i += 1) {
      const angle = angleOffset + (2 * Math.PI * i) / count;
      const x = Math.round(cx + rx * Math.cos(angle));
      const y = Math.round(cy + ry * Math.sin(angle));
      posByKey.set(sorted[i].key, { x, y });
      positioned.push({ node: sorted[i], x, y });
    }
  };

  placeRing(hop1, hop2.length > 0 ? 225 : 270, hop2.length > 0 ? 155 : 190, -Math.PI / 2);
  placeRing(hop2, 385, 240, -Math.PI / 2 + Math.PI / Math.max(6, hop2.length));

  return { width, height, nodes: positioned, posByKey };
}

/** Export subgraph JSON while strictly separating Verified Lineage vs Measured Similarity vs Bipartite Literature */
export function buildGraphExportSnapshot(subgraph: ExploreSubgraph): Record<string, unknown> {
  return {
    exportKind: "open_weight_model_ark_structure_graph_snapshot",
    seedSlug: subgraph.seedSlug,
    notice:
      "verifiedLineage contains ONLY curated directed official declarations; measuredSimilarity contains undirected static tensor-shape, modeling_*.py AST, and topology distances and MUST NOT be interpreted as proven derivation.",
    nodes: subgraph.nodes.map((n) => ({
      key: n.key,
      kind: n.kind,
      hop: n.hop,
      label: n.label,
      slug: n.slug ?? null,
      familyId: n.familyId ?? null,
      hasXray: Boolean(n.hasXray),
    })),
    verifiedLineage: subgraph.edges
      .filter((e) => e.kind === "verified_lineage")
      .map((e) => ({
        from: e.from,
        to: e.to,
        relation: e.relation,
        sourceUrl: e.sourceUrl,
        locator: e.locator,
        evidenceBasis: e.evidenceBasis,
      })),
    measuredSimilarity: subgraph.edges
      .filter((e) => e.kind === "exact_shape" || e.kind === "code_ast" || e.kind === "topology_dist")
      .map((e) => ({
        scope: e.kind,
        undirectedEndpoints: [e.from, e.to],
        score: e.score,
        observedCoverage: e.observedCoverage,
        sharedSummary: e.sharedSummary,
        differences: e.differences || [],
        ...(e.codeEvidence ? { codeEvidence: e.codeEvidence } : {}),
      })),
    mechanismAndLiterature: subgraph.edges
      .filter((e) => e.kind === "uses_mechanism" || e.kind === "related_reading")
      .map((e) => ({
        kind: e.kind,
        endpoints: [e.from, e.to],
        summary: e.sharedSummary,
      })),
  };
}
