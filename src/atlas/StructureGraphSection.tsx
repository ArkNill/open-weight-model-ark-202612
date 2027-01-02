import React, { useEffect, useMemo, useRef, useState } from "react";
import { buildMainArkUrl, type ArchAtlasV1, type AtlasIndexes } from "@core/archAtlas";
import { buildXraySubpageUrl } from "@core/xray";
import {
  buildExploreSubgraph,
  buildGraphExportSnapshot,
  computeExploreGraphLayout,
  loadStructureNeighbors,
  type ExploreEdge,
  type ExploreNode,
  type GraphLayerToggles,
  type StructureNeighborsV1,
} from "@core/structureGraph";
import type { CatalogRow, Locale } from "@core/types";

interface Props {
  atlas: ArchAtlasV1;
  indexes: AtlasIndexes;
  allRows: CatalogRow[];
  locale: Locale;
  baseUrl: string;
  initialSlug?: string;
  onChangeSeedSlug: (slug: string) => void;
  onSelectFamilyArch: (familyId: string, slug?: string) => void;
  onSelectMechanism: (mechId: string) => void;
  onOpenPaper: (paperId: string) => void;
}

const DEFAULT_SEED = "qwen3-5-27b";

const FEATURED_SEED_HUBS: ReadonlyArray<{ slug: string; labelKo: string; labelEn: string }> = [
  { slug: "river-ai-river-1-base-2-66t-a52-8b", labelKo: "River-1-Base 2.66T", labelEn: "River-1-Base 2.66T" },
  { slug: "qwen4-35b-a3b", labelKo: "Qwen4-35B-A3B", labelEn: "Qwen4-35B-A3B" },
  { slug: "deepseek-v4-1-flash-1214", labelKo: "DeepSeek-V4.1", labelEn: "DeepSeek-V4.1" },
  { slug: "gemma-4-26b-a4b-instruct", labelKo: "Gemma 4 26B-A4B", labelEn: "Gemma 4 26B-A4B" },
  { slug: "ifm-k2-horizon-375b-a23b", labelKo: "K2-Horizon-375B", labelEn: "K2-Horizon-375B" },
  { slug: "openbmb-minicpm-o-5-5-35-9b-a3b", labelKo: "MiniCPM-o 5.5", labelEn: "MiniCPM-o 5.5" },
  { slug: "qwen3-5-27b", labelKo: "Qwen3.5-27B", labelEn: "Qwen3.5-27B" },
];

const EDGE_LABELS: Record<string, { ko: string; en: string }> = {
  verified_lineage: { ko: "출처 확인 계보 (유향)", en: "Verified Lineage (Directed)" },
  exact_shape: { ko: "Exact 차원비 유사 (무방향)", en: "Exact Shape Similarity (Undirected)" },
  code_ast: { ko: "코드 AST 유사 (무방향)", en: "Code AST Similarity (Undirected)" },
  topology_dist: { ko: "구조 분포 유사 (무방향)", en: "Topology Similarity (Undirected)" },
  uses_mechanism: { ko: "기법 적용", en: "Uses Mechanism" },
  related_reading: { ko: "관련 문헌", en: "Related Reading" },
};

const CODE_BASIS_LABELS: Record<string, { ko: string; en: string }> = {
  custom_vs_custom: { ko: "커스텀 코드 ↔ 커스텀 코드", en: "Custom Repo ↔ Custom Repo" },
  custom_vs_upstream: { ko: "커스텀 코드 ↔ Transformers 표준", en: "Custom Repo ↔ Transformers Upstream" },
  upstream_vs_upstream: { ko: "Transformers 교차 구현", en: "Transformers Cross-Implementation" },
};

const RELATION_LABELS: Record<string, { ko: string; en: string }> = {
  fine_tuned_from: { ko: "파인튜닝 파생", en: "Fine-tuned from" },
  continued_pretraining: { ko: "지속 사전학습", en: "Continued pretraining" },
  quantized_from: { ko: "양자화 파생", en: "Quantized from" },
  merged_from: { ko: "병합 파생", en: "Merged from" },
  distilled_from: { ko: "증류 파생", en: "Distilled from" },
  abliterated_from: { ko: "비검열(Abliterated) 파생", en: "Abliterated from" },
};

export const StructureGraphSection: React.FC<Props> = ({
  atlas,
  indexes,
  allRows,
  locale,
  baseUrl,
  initialSlug,
  onChangeSeedSlug,
  onSelectFamilyArch,
  onSelectMechanism,
  onOpenPaper,
}) => {
  const isEn = locale === "en";

  const [neighborsDoc, setNeighborsDoc] = useState<StructureNeighborsV1 | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [seedQuery, setSeedQuery] = useState("");
  const [historyStack, setHistoryStack] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<"graph" | "table">("graph");
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(null);
  const [selectedEdgeKey, setSelectedEdgeKey] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [toggles, setToggles] = useState<GraphLayerToggles>({
    showVerifiedLineage: true,
    showExactShape: true,
    showCodeAst: true,
    showTopologyDist: true,
    showMechLiterature: true,
  });

  useEffect(() => {
    let alive = true;
    loadStructureNeighbors(baseUrl)
      .then((doc) => {
        if (!alive) return;
        setNeighborsDoc(doc);
        setLoadState("ready");
      })
      .catch((err) => {
        if (!alive) return;
        setLoadErr(String(err instanceof Error ? err.message : err));
        setLoadState("error");
      });
    return () => {
      alive = false;
    };
  }, [baseUrl]);

  const rowBySlug = useMemo(() => new Map(allRows.map((r) => [r.slug, r])), [allRows]);
  const xraySlugSet = useMemo(
    () => new Set((neighborsDoc?.nodes || []).map((n) => n.slug)),
    [neighborsDoc],
  );

  const activeSeedSlug = useMemo(() => {
    if (initialSlug && rowBySlug.has(initialSlug)) return initialSlug;
    if (rowBySlug.has(DEFAULT_SEED)) return DEFAULT_SEED;
    return allRows[0]?.slug || "";
  }, [initialSlug, rowBySlug, allRows]);

  useEffect(() => {
    setExpandedKeys(new Set());
    setSelectedNodeKey(activeSeedSlug ? `model:${activeSeedSlug}` : null);
    setSelectedEdgeKey(null);
  }, [activeSeedSlug]);

  const selectableModels = useMemo(() => {
    const q = seedQuery.trim().toLowerCase();
    const sorted = [...allRows].sort((a, b) => {
      const ax = xraySlugSet.has(a.slug) ? 1 : 0;
      const bx = xraySlugSet.has(b.slug) ? 1 : 0;
      if (bx !== ax) return bx - ax;
      return (b.released || "").localeCompare(a.released || "");
    });
    if (!q) return sorted.slice(0, 140);
    return sorted
      .filter(
        (r) =>
          r.model.toLowerCase().includes(q) ||
          r.slug.toLowerCase().includes(q) ||
          (r.arch?.family || "").toLowerCase().includes(q),
      )
      .slice(0, 80);
  }, [allRows, seedQuery, xraySlugSet]);

  const subgraph = useMemo(
    () =>
      buildExploreSubgraph({
        seedSlug: activeSeedSlug,
        neighborsDoc,
        atlas,
        indexes,
        allRows,
        toggles,
        expandedKeys,
        maxNodes: 40,
        maxEdges: 80,
        locale,
      }),
    [activeSeedSlug, neighborsDoc, atlas, indexes, allRows, toggles, expandedKeys, locale],
  );

  const layout = useMemo(() => computeExploreGraphLayout(subgraph), [subgraph]);

  const edgeCountsByToggle = useMemo(() => {
    let lineage = 0;
    let exact = 0;
    let codeAst = 0;
    let topology = 0;
    let mechLit = 0;
    for (const e of subgraph.edges) {
      if (e.kind === "verified_lineage") lineage += 1;
      else if (e.kind === "exact_shape") exact += 1;
      else if (e.kind === "code_ast") codeAst += 1;
      else if (e.kind === "topology_dist") topology += 1;
      else mechLit += 1;
    }
    return {
      showVerifiedLineage: lineage,
      showExactShape: exact,
      showCodeAst: codeAst,
      showTopologyDist: topology,
      showMechLiterature: mechLit,
    };
  }, [subgraph.edges]);

  const featuredHubs = useMemo(
    () => FEATURED_SEED_HUBS.filter((h) => rowBySlug.has(h.slug)),
    [rowBySlug],
  );

  const nodeByKey = useMemo(() => new Map(subgraph.nodes.map((n) => [n.key, n])), [subgraph.nodes]);
  const selectedNode: ExploreNode | null = selectedNodeKey ? nodeByKey.get(selectedNodeKey) || null : null;
  const selectedEdge: ExploreEdge | null = selectedEdgeKey
    ? subgraph.edges.find((e) => e.key === selectedEdgeKey) || null
    : null;

  const chooseSeed = (nextSlug: string) => {
    if (!nextSlug || nextSlug === activeSeedSlug) return;
    setHistoryStack((prev) => [...prev.slice(-15), activeSeedSlug]);
    onChangeSeedSlug(nextSlug);
  };

  const goBackSeed = () => {
    if (historyStack.length === 0) return;
    const prev = historyStack[historyStack.length - 1];
    setHistoryStack((st) => st.slice(0, -1));
    onChangeSeedSlug(prev);
  };

  const toggleExpandNode = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleExportJson = () => {
    const snap = buildGraphExportSnapshot(subgraph);
    const jsonText = JSON.stringify(snap, null, 2) + "\n";
    const dataUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonText)}`;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `model-ark-graph-${subgraph.seedSlug}.json`;
    a.click();
  };

  const handleExportSvg = () => {
    const el = svgRef.current;
    if (!el) return;
    const clone = el.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(layout.width));
    clone.setAttribute("height", String(layout.height));
    const cs = getComputedStyle(document.documentElement);
    const vars = ["--bg", "--surface", "--surface2", "--border", "--text", "--muted", "--accent", "--accent-soft"];
    const rootVars = vars
      .map((v) => `${v}:${(cs.getPropertyValue(v) || "").trim() || "#111827"};`)
      .join("");
    const styleEl = document.createElementNS("http://www.w3.org/2000/svg", "style");
    styleEl.textContent = `:root{${rootVars}}text{font-family:system-ui,-apple-system,sans-serif;}`;
    clone.insertBefore(styleEl, clone.firstChild);
    const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bgRect.setAttribute("width", String(layout.width));
    bgRect.setAttribute("height", String(layout.height));
    bgRect.setAttribute("fill", (cs.getPropertyValue("--bg") || "").trim() || "#0f172a");
    clone.insertBefore(bgRect, styleEl.nextSibling);
    const svgText = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}\n`;
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `model-ark-graph-${subgraph.seedSlug}.svg`;
    a.click();
  };

  const nodeFill = (n: ExploreNode, isSelected: boolean): { bg: string; stroke: string; fg: string } => {
    if (n.kind === "seed") return { bg: "var(--accent-soft)", stroke: "var(--accent)", fg: "var(--accent)" };
    if (n.kind === "mechanism") return { bg: "var(--surface2)", stroke: isSelected ? "var(--accent)" : "#7c3aed", fg: "var(--text)" };
    if (n.kind === "paper") return { bg: "var(--surface2)", stroke: isSelected ? "var(--accent)" : "#0d9488", fg: "var(--text)" };
    return {
      bg: isSelected ? "var(--accent-soft)" : "var(--surface)",
      stroke: isSelected ? "var(--accent)" : "var(--border)",
      fg: "var(--text)",
    };
  };

  const edgeStroke = (e: ExploreEdge, isSelected: boolean): { color: string; dash?: string; width: number } => {
    if (e.kind === "verified_lineage") {
      return { color: "#16a34a", width: isSelected ? 3 : 2.2 };
    }
    if (e.kind === "exact_shape") {
      return { color: "#2563eb", dash: "6 4", width: isSelected ? 2.8 : 2 };
    }
    if (e.kind === "code_ast") {
      return { color: "#0891b2", dash: "4 3", width: isSelected ? 2.6 : 1.8 };
    }
    if (e.kind === "topology_dist") {
      return { color: "#ea580c", dash: "3 4", width: isSelected ? 2.4 : 1.5 };
    }
    if (e.kind === "uses_mechanism") {
      return { color: "#7c3aed", dash: "2 3", width: isSelected ? 2 : 1.2 };
    }
    return { color: "#0d9488", dash: "2 3", width: isSelected ? 2 : 1.2 };
  };

  const formatNodeShort = (label: string, maxLen = 20): string =>
    label.length > maxLen ? `${label.slice(0, maxLen - 1)}…` : label;

  return (
    <div className="space-y-4">
      {/* Header & Strict Evidence Boundary Banner */}
      <div className="ark-card rounded-2xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[var(--text)] sm:text-lg">
              {isEn
                ? "Structure Similarity & Verified Lineage Explorer"
                : "구조 유사도 · 출처 확인 계보 탐색 그래프"}
            </h2>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {isEn
                ? "Strictly separates Verified Lineage (solid directed arrows from official primary sources) from Measured Structural Similarity (dashed undirected edges from offline static tensor-shape, modeling_*.py AST, and topology analysis; never auto-promoted)."
                : "공식 1차 출처로 확인된 출처 확인 계보(유향 실선)와 오프라인 정적 텐서·modeling_*.py AST·토폴로지 실측 유사도(무방향 점선 · 자동 승격 없음)를 스키마·화면·내보내기에서 엄격 분리합니다."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
            <button
              type="button"
              onClick={goBackSeed}
              disabled={historyStack.length === 0}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-[var(--text)] disabled:opacity-40"
            >
              {isEn ? "← Back" : "← 이전"}
            </button>
            <button
              type="button"
              onClick={() => setExpandedKeys(new Set())}
              disabled={expandedKeys.size === 0}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-[var(--text)] disabled:opacity-40"
            >
              {isEn ? "Collapse 2-hop" : "2-hop 접기"}
            </button>
            <button
              type="button"
              onClick={handleExportSvg}
              disabled={viewMode !== "graph"}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-40"
            >
              {isEn ? "Export SVG ↓" : "SVG 저장 ↓"}
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-[var(--accent)] hover:border-[var(--accent)]"
            >
              {isEn ? "Export JSON ↓" : "JSON 내보내기 ↓"}
            </button>
          </div>
        </div>

        {/* Seed Picker + 3-Layer + Lineage Toggles */}
        <div className="mt-3 grid gap-2.5 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={seedQuery}
              onChange={(e) => setSeedQuery(e.target.value)}
              placeholder={isEn ? "Filter seed models (X-Ray first)..." : "시작 모델 검색 (X-Ray 우선)..."}
              aria-label={isEn ? "Filter seed models" : "시작 모델 검색"}
              className="min-w-[180px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs text-[var(--text)]"
            />
            <select
              value={activeSeedSlug}
              onChange={(e) => chooseSeed(e.target.value)}
              aria-label={isEn ? "Select seed model" : "시작 모델 선택"}
              className="min-w-[220px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)]"
            >
              {selectableModels.map((r) => (
                <option key={r.slug} value={r.slug}>
                  {xraySlugSet.has(r.slug) ? "[X-Ray] " : ""}
                  {r.model}
                </option>
              ))}
            </select>
          </div>

          <div
            role="group"
            aria-label={isEn ? "Graph view mode" : "그래프 보기 모드"}
            className="inline-flex overflow-hidden rounded-lg border border-[var(--border)] text-xs font-bold"
          >
            <button
              type="button"
              onClick={() => setViewMode("graph")}
              aria-pressed={viewMode === "graph"}
              className={`px-3 py-1.5 ${
                viewMode === "graph"
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface2)] text-[var(--text)]"
              }`}
            >
              {isEn ? "SVG + Table" : "그래프 + 표"}
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              aria-pressed={viewMode === "table"}
              className={`border-l border-[var(--border)] px-3 py-1.5 ${
                viewMode === "table"
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface2)] text-[var(--text)]"
              }`}
            >
              {isEn ? "Accessible Table" : "표·목록 전용"}
            </button>
          </div>
        </div>

        {/* Quick Seed Hub Presets */}
        {featuredHubs.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-2xs">
            <span className="font-bold text-[var(--muted)]">
              {isEn ? "Quick hubs:" : "추천 허브:"}
            </span>
            {featuredHubs.map((hub) => {
              const isCur = hub.slug === activeSeedSlug;
              return (
                <button
                  key={hub.slug}
                  type="button"
                  aria-pressed={isCur}
                  onClick={() => chooseSeed(hub.slug)}
                  className={`rounded-md border px-2 py-0.5 font-semibold transition ${
                    isCur
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                  }`}
                >
                  {isEn ? hub.labelEn : hub.labelKo}
                </button>
              );
            })}
          </div>
        )}

        {/* Layer Toggles */}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              {
                key: "showVerifiedLineage",
                labelKo: "출처 확인 계보 (실선 →)",
                labelEn: "Verified Lineage (solid →)",
                dot: "#16a34a",
              },
              {
                key: "showExactShape",
                labelKo: "1단 Exact 차원비 (all_shards · 점선)",
                labelEn: "L1 Exact Shape (all_shards · dashed)",
                dot: "#2563eb",
              },
              {
                key: "showCodeAst",
                labelKo: "2단 코드 AST (modeling_*.py · 점선)",
                labelEn: "L2 Code AST (modeling_*.py · dashed)",
                dot: "#0891b2",
              },
              {
                key: "showTopologyDist",
                labelKo: "3단 구조 분포 (Mixer/Config · 점선)",
                labelEn: "L3 Topology Dist (Mixer/Config · dashed)",
                dot: "#ea580c",
              },
              {
                key: "showMechLiterature",
                labelKo: "4단 기법·문헌 (행별 1→2-hop)",
                labelEn: "L4 Mechanisms & Papers (1→2-hop)",
                dot: "#7c3aed",
              },
            ] as const
          ).map((item) => {
            const active = toggles[item.key];
            const cnt = edgeCountsByToggle[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setToggles((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold transition ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]"
                    : "border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]"
                }`}
              >
                <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: item.dot }} />
                <span>{isEn ? item.labelEn : item.labelKo}</span>
                {active && (
                  <span className="rounded bg-[var(--surface)] px-1 font-mono text-3xs text-[var(--muted)]">
                    {cnt}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Status / Exclusion Disclosure */}
        {loadState === "error" && (
          <div className="mt-3 rounded-xl border border-[var(--b-warn-fg)]/40 bg-[var(--surface2)] p-3 text-xs text-[var(--b-warn-fg)]">
            {isEn
              ? `Offline structure index unavailable (${loadErr}); showing row-level mechanism & literature links only.`
              : `정적 구조 유사도 인덱스 로드 실패(${loadErr}) — 행별 기법·문헌 연결만 표시하며 도감 기능은 정상 유지됩니다.`}
          </div>
        )}
        {subgraph.seedXray && !subgraph.seedXray.exactEligible && (
          <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-2xs text-[var(--muted)]">
            {isEn
              ? `Note: ${subgraph.seedXray.model} is excluded from L1 Exact Shape (${subgraph.seedXray.excludedReason}; direct=${subgraph.seedXray.directPct}%) to prevent propagated-shard bias. L2 Topology & L3 Mechanism layers remain available.`
              : `안내: ${subgraph.seedXray.model}은(는) 전파값 왜곡 방지를 위해 1단 Exact 차원비 비교군에서 제외됨(${subgraph.seedXray.excludedReason} · 직접 측정률 ${subgraph.seedXray.directPct}%). 2단 구조 분포와 3단 기법·문헌 연결로 탐색할 수 있습니다.`}
          </div>
        )}
        {!subgraph.seedXray && subgraph.seedRow && (
          <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-2xs text-[var(--muted)]">
            {isEn
              ? `${subgraph.seedRow.model} has no X-Ray safetensors dissection yet; showing Verified Lineage and row-level Mechanism/Literature links.`
              : `${subgraph.seedRow.model}은(는) 아직 X-Ray 실물 해부가 없는 항목입니다. 출처 확인 계보 및 행별 기법·문헌 경로만 표시합니다(유사도 없음 ≠ 유사도 0).`}
          </div>
        )}
      </div>

      {/* Main Split: SVG Canvas (hidden on <640px mobile in favor of list-first) + Inspector */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          {viewMode === "graph" && (
            <div className="ark-card hidden rounded-2xl p-3 sm:block">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-3xs text-[var(--muted)]">
                <span>
                  {isEn
                    ? `Showing ${subgraph.nodes.length} nodes · ${subgraph.edges.length} edges (cap 40n/80e)`
                    : `표시 중: 노드 ${subgraph.nodes.length}개 · 간선 ${subgraph.edges.length}개 (상한 40노드/80간선)`}
                  {subgraph.truncatedNodes || subgraph.truncatedEdges
                    ? isEn
                      ? " · capped"
                      : " · 상한 적용됨"
                    : ""}
                </span>
                <span>
                  {isEn
                    ? "Click any node/edge for evidence · Click 1-hop node again to expand 2-hop"
                    : "노드/간선 클릭으로 근거 확인 · 1-hop 노드 확장 버튼으로 2-hop 펼치기"}
                </span>
              </div>

              <svg
                ref={svgRef}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                role="img"
                aria-label={
                  isEn
                    ? `Structure exploration graph centered on ${subgraph.seedRow?.model || activeSeedSlug}`
                    : `${subgraph.seedRow?.model || activeSeedSlug} 중심 구조 탐색 그래프`
                }
                className="h-auto w-full rounded-xl border border-[var(--border)] bg-[var(--bg)]"
              >
                <defs>
                  <marker
                    id="sgLineageArrow"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#16a34a" />
                  </marker>
                </defs>

                {/* Edges */}
                {subgraph.edges.map((e) => {
                  const a = layout.posByKey.get(e.from);
                  const b = layout.posByKey.get(e.to);
                  if (!a || !b) return null;
                  const isSel = selectedEdgeKey === e.key;
                  const st = edgeStroke(e, isSel);
                  const mx = Math.round((a.x + b.x) / 2);
                  const my = Math.round((a.y + b.y) / 2);
                  return (
                    <g
                      key={e.key}
                      onClick={() => {
                        setSelectedEdgeKey(e.key);
                        setSelectedNodeKey(null);
                      }}
                      className="cursor-pointer"
                    >
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke="transparent"
                        strokeWidth={12}
                      />
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke={st.color}
                        strokeWidth={st.width}
                        strokeDasharray={st.dash}
                        markerEnd={e.directed ? "url(#sgLineageArrow)" : undefined}
                        opacity={isSel ? 1 : 0.78}
                      />
                      {typeof e.score === "number" && (
                        <g transform={`translate(${mx}, ${my})`}>
                          <rect
                            x={-18}
                            y={-9}
                            width={36}
                            height={18}
                            rx={5}
                            fill="var(--surface)"
                            stroke={st.color}
                            strokeWidth={1}
                          />
                          <text
                            textAnchor="middle"
                            dy={3.5}
                            fontSize={9.5}
                            fontWeight={700}
                            fill={st.color}
                          >
                            {e.score.toFixed(2)}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Nodes */}
                {layout.nodes.map(({ node, x, y }) => {
                  const isSel = selectedNodeKey === node.key;
                  const isExp = expandedKeys.has(node.key);
                  const pal = nodeFill(node, isSel);
                  const w = node.kind === "seed" ? 168 : 136;
                  const h = node.kind === "seed" ? 46 : 38;
                  return (
                    <g
                      key={node.key}
                      transform={`translate(${x - w / 2}, ${y - h / 2})`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${node.label} (${node.kind})`}
                      onClick={() => {
                        setSelectedNodeKey(node.key);
                        setSelectedEdgeKey(null);
                      }}
                      onKeyDown={(ev) => {
                        if (ev.key === "Enter" || ev.key === " ") {
                          ev.preventDefault();
                          setSelectedNodeKey(node.key);
                          setSelectedEdgeKey(null);
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      <rect
                        width={w}
                        height={h}
                        rx={node.kind === "mechanism" ? 18 : 10}
                        fill={pal.bg}
                        stroke={pal.stroke}
                        strokeWidth={isSel || node.kind === "seed" ? 2.4 : 1.3}
                      />
                      <text
                        x={w / 2}
                        y={node.kind === "seed" ? 19 : 16}
                        textAnchor="middle"
                        fontSize={node.kind === "seed" ? 11 : 10}
                        fontWeight={800}
                        fill={pal.fg}
                      >
                        {formatNodeShort(node.label, node.kind === "seed" ? 22 : 18)}
                      </text>
                      <text
                        x={w / 2}
                        y={node.kind === "seed" ? 34 : 29}
                        textAnchor="middle"
                        fontSize={8.5}
                        fill="var(--muted)"
                      >
                        {formatNodeShort(
                          `${isExp ? "[2-hop] " : ""}${node.subLabel}`,
                          node.kind === "seed" ? 26 : 22,
                        )}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {/* Equivalent Accessible Table / Mobile List-First View */}
          <div className="ark-card rounded-2xl p-4">
            <h3 className="text-sm font-extrabold text-[var(--text)]">
              {isEn
                ? `Connections & Evidence Table (${subgraph.edges.length})`
                : `연결 관계 · 실측 근거 표 (${subgraph.edges.length}건)`}
            </h3>
            {subgraph.edges.length === 0 ? (
              <p className="mt-2 text-xs text-[var(--muted)]">
                {isEn
                  ? "No edges match the active layers for this seed model. Enable additional layers or pick another seed."
                  : "현재 선택한 레이어 조건에서 이 모델과 연결된 간선이 없습니다. 다른 레이어를 켜거나 시작 모델을 변경해 보세요."}
              </p>
            ) : (
              <div className="mt-2.5 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-3xs text-[var(--muted)]">
                      <th className="py-1.5 pr-2">{isEn ? "Evidence Kind" : "근거 유형"}</th>
                      <th className="py-1.5 pr-2">{isEn ? "Connected Target" : "연결 대상"}</th>
                      <th className="py-1.5 pr-2">{isEn ? "Score / Relation" : "점수 · 관계"}</th>
                      <th className="py-1.5 pr-2">{isEn ? "Differences / Basis" : "차이점 · 출처"}</th>
                      <th className="py-1.5 text-right">{isEn ? "Actions" : "이동"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]/60">
                    {subgraph.edges.map((e) => {
                      const seedKey = `model:${subgraph.seedSlug}`;
                      const otherKey = e.from === seedKey ? e.to : e.from;
                      const other = nodeByKey.get(otherKey);
                      const fromNode = nodeByKey.get(e.from);
                      const toNode = nodeByKey.get(e.to);
                      const kindInfo = EDGE_LABELS[e.kind];
                      const relInfo = e.relation ? RELATION_LABELS[e.relation] : null;
                      return (
                        <tr
                          key={e.key}
                          onClick={() => {
                            setSelectedEdgeKey(e.key);
                            setSelectedNodeKey(null);
                          }}
                          className={`cursor-pointer transition hover:bg-[var(--surface2)]/70 ${
                            selectedEdgeKey === e.key ? "bg-[var(--accent-soft)]/50" : ""
                          }`}
                        >
                          <td className="py-2 pr-2 font-semibold whitespace-nowrap">
                            <span
                              className={`inline-block rounded-md px-1.5 py-0.5 text-3xs font-bold ${
                                e.kind === "verified_lineage"
                                  ? "bg-emerald-500/15 text-emerald-500"
                                  : e.kind === "exact_shape"
                                    ? "bg-blue-500/15 text-blue-500"
                                    : e.kind === "code_ast"
                                      ? "bg-cyan-500/15 text-cyan-500"
                                      : e.kind === "topology_dist"
                                        ? "bg-orange-500/15 text-orange-500"
                                        : "bg-violet-500/15 text-violet-500"
                              }`}
                            >
                              {isEn ? kindInfo.en : kindInfo.ko}
                            </span>
                          </td>
                          <td className="py-2 pr-2 font-bold text-[var(--text)]">
                            {e.directed
                              ? `${fromNode?.label || e.from} → ${toNode?.label || e.to}`
                              : other?.label || otherKey}
                          </td>
                          <td className="py-2 pr-2 font-mono text-2xs whitespace-nowrap">
                            {typeof e.score === "number"
                              ? e.score.toFixed(3)
                              : relInfo
                                ? isEn
                                  ? relInfo.en
                                  : relInfo.ko
                                : "-"}
                          </td>
                          <td className="py-2 pr-2 text-2xs text-[var(--muted)]">
                            {e.differences && e.differences.length > 0
                              ? e.differences.join(" · ")
                              : e.locator || e.sharedSummary || "-"}
                          </td>
                          <td className="py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {other?.kind === "model" && other.slug && (
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    chooseSeed(other.slug!);
                                  }}
                                  className="rounded border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-3xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
                                >
                                  {isEn ? "Center" : "중심"}
                                </button>
                              )}
                              {other?.kind === "model" && other.hasXray && subgraph.seedXray && other.slug && (
                                <a
                                  href={buildXraySubpageUrl(
                                    baseUrl,
                                    { tab: "compare", compareLeft: subgraph.seedSlug, compareRight: other.slug },
                                    locale,
                                  )}
                                  onClick={(ev) => ev.stopPropagation()}
                                  className="rounded border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-1.5 py-0.5 text-3xs font-bold text-[var(--accent)]"
                                >
                                  {isEn ? "X-Ray Diff ↗" : "X-Ray 비교 ↗"}
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right Side Evidence Inspector */}
        <aside className="ark-card h-fit rounded-2xl p-4 space-y-3">
          <h3 className="text-sm font-extrabold text-[var(--text)]">
            {isEn ? "Evidence Inspector" : "근거 · 차이점 인스펙터"}
          </h3>

          {selectedEdge ? (
            <div className="space-y-2.5 text-xs">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3">
                <div className="text-3xs font-bold text-[var(--accent)]">
                  {isEn ? EDGE_LABELS[selectedEdge.kind].en : EDGE_LABELS[selectedEdge.kind].ko}
                </div>
                <div className="mt-1 font-bold text-[var(--text)]">
                  {nodeByKey.get(selectedEdge.from)?.label || selectedEdge.from}
                  {selectedEdge.directed ? " → " : " ↔ "}
                  {nodeByKey.get(selectedEdge.to)?.label || selectedEdge.to}
                </div>
                {typeof selectedEdge.score === "number" && (
                  <div className="mt-1 font-mono text-xs text-[var(--text)]">
                    {isEn ? "Score:" : "유사도 점수:"} <strong>{selectedEdge.score.toFixed(4)}</strong>
                  </div>
                )}
                {selectedEdge.sharedSummary && (
                  <p className="mt-1.5 text-2xs text-[var(--muted)]">{selectedEdge.sharedSummary}</p>
                )}
              </div>

              {selectedEdge.codeEvidence && (
                <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-2.5 text-2xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-bold text-cyan-500">
                      {isEn ? "Static AST Analysis (Tier 2)" : "정적 코드 AST 분석 (Tier 2)"}
                    </span>
                    <span className="rounded bg-[var(--surface)] px-1.5 py-0.5 font-semibold text-3xs text-[var(--text)]">
                      {isEn
                        ? CODE_BASIS_LABELS[selectedEdge.codeEvidence.codeBasis]?.en || selectedEdge.codeEvidence.codeBasis
                        : CODE_BASIS_LABELS[selectedEdge.codeEvidence.codeBasis]?.ko || selectedEdge.codeEvidence.codeBasis}
                    </span>
                  </div>
                  <div className="font-mono text-[var(--text)]">
                    AST: {selectedEdge.codeEvidence.astSubtreeScore.toFixed(2)} · Winnow:{" "}
                    {selectedEdge.codeEvidence.winnowingScore.toFixed(2)} · Residual:{" "}
                    {selectedEdge.codeEvidence.residualNovelScore.toFixed(2)}
                  </div>
                  {selectedEdge.codeEvidence.commonAncestor && (
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-3xs text-[var(--muted)]">
                      {isEn
                        ? `3-way boilerplate control: ${selectedEdge.codeEvidence.commonAncestor} explains ${Math.round(selectedEdge.codeEvidence.ancestorExplainedRatio * 100)}% of shared subtrees.`
                        : `3-way 공통 템플릿 감산: ${selectedEdge.codeEvidence.commonAncestor}가 공유 서브트리의 ${Math.round(selectedEdge.codeEvidence.ancestorExplainedRatio * 100)}%를 설명합니다.`}
                    </div>
                  )}
                  <div className="text-3xs text-[var(--muted)]">
                    <div>
                      {isEn ? "Matched roles:" : "일치 역할:"}{" "}
                      <span className="font-mono text-[var(--text)]">
                        {selectedEdge.codeEvidence.matchedRoles.join(", ") || "-"}
                      </span>
                    </div>
                    {selectedEdge.codeEvidence.divergedRoles.length > 0 && (
                      <div>
                        {isEn ? "Diverged roles:" : "상이 역할:"}{" "}
                        <span className="font-mono text-[var(--text)]">
                          {selectedEdge.codeEvidence.divergedRoles.join(", ")}
                        </span>
                      </div>
                    )}
                    <div className="mt-1 truncate font-mono">A: {selectedEdge.codeEvidence.aCode}</div>
                    <div className="truncate font-mono">B: {selectedEdge.codeEvidence.bCode}</div>
                  </div>
                </div>
              )}

              {selectedEdge.observedCoverage && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-2.5 text-2xs">
                  <div className="font-bold text-[var(--text)]">
                    {isEn ? "Observed Coverage" : "실측 커버리지"}
                  </div>
                  <div className="mt-1 font-mono text-[var(--muted)]">
                    A: {selectedEdge.observedCoverage.aCoverage} ({selectedEdge.observedCoverage.aDirectPct}%) · B:{" "}
                    {selectedEdge.observedCoverage.bCoverage} ({selectedEdge.observedCoverage.bDirectPct}%)
                  </div>
                </div>
              )}

              {selectedEdge.differences && selectedEdge.differences.length > 0 && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-2.5 text-2xs">
                  <div className="font-bold text-[var(--text)]">
                    {isEn ? "Observed Differences" : "확인된 차이점"}
                  </div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[var(--muted)]">
                    {selectedEdge.differences.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedEdge.sourceUrl && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-2xs">
                  <div className="font-bold text-emerald-500">
                    {isEn ? "Primary Source Verification" : "1차 출처 검증 근거"}
                  </div>
                  <p className="mt-1 text-[var(--text)]">{selectedEdge.locator}</p>
                  <a
                    href={selectedEdge.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-block font-semibold text-[var(--accent)] underline"
                  >
                    {isEn ? "Open Primary Source ↗" : "1차 출처 열기 ↗"}
                  </a>
                </div>
              )}

              {nodeByKey.get(selectedEdge.from)?.hasXray && nodeByKey.get(selectedEdge.to)?.hasXray && (
                <a
                  href={buildXraySubpageUrl(
                    baseUrl,
                    {
                      tab: "compare",
                      compareLeft: nodeByKey.get(selectedEdge.from)?.slug,
                      compareRight: nodeByKey.get(selectedEdge.to)?.slug,
                    },
                    locale,
                  )}
                  className="block w-full rounded-xl bg-[var(--accent)] px-3 py-2 text-center text-xs font-bold text-[var(--on-accent)]"
                >
                  {isEn ? "Inspect Layer Diff in X-Ray ↗" : "X-Ray에서 두 모델 레이어 비교 ↗"}
                </a>
              )}
            </div>
          ) : selectedNode ? (
            <div className="space-y-2.5 text-xs">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3">
                <div className="text-3xs font-bold uppercase text-[var(--accent)]">
                  {selectedNode.kind} · hop {selectedNode.hop}
                </div>
                <div className="mt-1 text-sm font-extrabold text-[var(--text)]">{selectedNode.label}</div>
                {selectedNode.subLabel && (
                  <div className="mt-0.5 text-2xs text-[var(--muted)]">{selectedNode.subLabel}</div>
                )}
              </div>

              {selectedNode.xrayMeta && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-2.5 font-mono text-2xs text-[var(--muted)] space-y-1">
                  <div>
                    coverage: {selectedNode.xrayMeta.headerCoverage} ({selectedNode.xrayMeta.directPct}% direct)
                  </div>
                  <div>
                    layers: {selectedNode.xrayMeta.numLayers} · hidden: {selectedNode.xrayMeta.hiddenSize ?? "-"} ·{" "}
                    {selectedNode.xrayMeta.isMoe ? "MoE" : "Dense"}
                  </div>
                  <div>mixers: {selectedNode.xrayMeta.mixers.join(", ") || "-"}</div>
                  {selectedNode.xrayMeta.codeMeta && (
                    <div className="pt-1 border-t border-[var(--border)] space-y-0.5">
                      <div>
                        code: {selectedNode.xrayMeta.codeMeta.provenance === "custom_auto_map" ? "custom" : "transformers"} ·{" "}
                        {selectedNode.xrayMeta.codeMeta.components} comp
                      </div>
                      <a
                        href={selectedNode.xrayMeta.codeMeta.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block font-sans font-semibold text-[var(--accent)] underline break-all"
                      >
                        {selectedNode.xrayMeta.codeMeta.fileName}@{selectedNode.xrayMeta.codeMeta.commitSha} ↗
                      </a>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {selectedNode.hop === 1 && (selectedNode.kind === "model" || selectedNode.kind === "mechanism") && (
                  <button
                    type="button"
                    onClick={() => toggleExpandNode(selectedNode.key)}
                    className="rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-xs font-bold text-[var(--on-accent)]"
                  >
                    {expandedKeys.has(selectedNode.key)
                      ? isEn
                        ? "Collapse 2-hop"
                        : "2-hop 접기"
                      : isEn
                        ? "Expand 2-hop +"
                        : "2-hop 확장 +"}
                  </button>
                )}
                {selectedNode.kind === "model" && selectedNode.slug && selectedNode.slug !== activeSeedSlug && (
                  <button
                    type="button"
                    onClick={() => chooseSeed(selectedNode.slug!)}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    {isEn ? "Recenter on Model" : "이 모델 중심으로 재탐색"}
                  </button>
                )}
                {(selectedNode.kind === "model" || selectedNode.kind === "seed") && selectedNode.familyId && (
                  <button
                    type="button"
                    onClick={() => onSelectFamilyArch(selectedNode.familyId!, selectedNode.slug)}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    {isEn ? "Open Diagram" : "구조도 보기"}
                  </button>
                )}
                {(selectedNode.kind === "model" || selectedNode.kind === "seed") && selectedNode.slug && (
                  <a
                    href={buildMainArkUrl(baseUrl, `#/wb/${encodeURIComponent(selectedNode.slug)}`, locale, {
                      explicitLang: true,
                    })}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    {isEn ? "Open Workbench ↗" : "방주 워크벤치 ↗"}
                  </a>
                )}
                {(selectedNode.kind === "model" || selectedNode.kind === "seed") && selectedNode.hasXray && selectedNode.slug && (
                  <a
                    href={buildXraySubpageUrl(baseUrl, { tab: "inspect", slug: selectedNode.slug }, locale)}
                    className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1.5 text-xs font-bold text-[var(--accent)]"
                  >
                    {isEn ? "Open X-Ray ↗" : "X-Ray 해부 ↗"}
                  </a>
                )}
                {selectedNode.kind === "mechanism" && selectedNode.mechId && (
                  <button
                    type="button"
                    onClick={() => onSelectMechanism(selectedNode.mechId!)}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    {isEn ? "Open in Matrix" : "매트릭스에서 보기"}
                  </button>
                )}
                {selectedNode.kind === "paper" && selectedNode.paperId && (
                  <button
                    type="button"
                    onClick={() => onOpenPaper(selectedNode.paperId!)}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    {isEn ? "Inspect Paper" : "논문 카드 보기"}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[var(--muted)]">
              {isEn
                ? "Select any node or edge to inspect observed metrics, differences, and X-Ray verification links."
                : "노드나 간선을 선택하면 실측 지표, 차이점, X-Ray 검증 링크가 여기에 표시됩니다."}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
};

export default StructureGraphSection;
