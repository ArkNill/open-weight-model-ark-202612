import React, { useMemo, useRef, useState } from "react";
import { buildTopologyLayout, type AtlasFamily } from "@core/archAtlas";
import type { Locale } from "@core/types";

interface Props {
  family: AtlasFamily;
  familyName: string;
  selectedNodeId: string;
  onSelectNode: (nodeId: string) => void;
  theme: "dark" | "light";
  locale: Locale;
}

export const TopologySvg: React.FC<Props> = ({
  family,
  familyName,
  selectedNodeId,
  onSelectNode,
  theme,
  locale,
}) => {
  const isDark = theme === "dark";
  const isEn = locale === "en";
  const layout = useMemo(() => buildTopologyLayout(family, locale), [family, locale]);
  const [showMobileSvg, setShowMobileSvg] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const serializeStandaloneSvg = (): string | null => {
    const el = svgRef.current;
    if (!el) return null;
    const clone = el.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(layout.totalW));
    clone.setAttribute("height", String(layout.totalH));
    clone.removeAttribute("style");
    clone.removeAttribute("class");
    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
  };

  const handleDownloadSvg = () => {
    const xml = serializeStandaloneSvg();
    if (!xml) return;
    const a = document.createElement("a");
    a.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
    a.download = `${family.familyId}-topology.svg`;
    a.click();
  };

  const handleDownloadPng = () => {
    const xml = serializeStandaloneSvg();
    if (!xml) return;
    // Strict CSP (img-src 'self' data:): load serialized SVG via data: URI instead of blob: URL
    const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(layout.totalW * scale));
      canvas.height = Math.max(1, Math.round(layout.totalH * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = isDark ? "#0c1322" : "#f8fafc";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, layout.totalW, layout.totalH);
      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = `${family.familyId}-topology.png`;
      a.click();
    };
    img.src = dataUri;
  };

  const activeIdx = Math.max(
    0,
    layout.nodes.findIndex((n) => n.node.id === selectedNodeId),
  );
  const totalSteps = layout.nodes.length;

  const goStep = (delta: number) => {
    if (!totalSteps) return;
    const next = (activeIdx + delta + totalSteps) % totalSteps;
    onSelectNode(layout.nodes[next].node.id);
  };

  const connectedNodeIds = useMemo(() => {
    const set = new Set<string>([selectedNodeId]);
    for (const e of layout.edges) {
      if (e.edge.from === selectedNodeId) set.add(e.edge.to);
      if (e.edge.to === selectedNodeId) set.add(e.edge.from);
    }
    return set;
  }, [layout.edges, selectedNodeId]);

  const incomingEdgesByNode = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const e of layout.edges) {
      if (e.style === "loop" || e.style === "accent" || e.style === "dashed") {
        const list = map.get(e.edge.to) || [];
        if (e.displayLabel) list.push(e.displayLabel);
        else if (e.style === "loop") list.push(isEn ? "Loop" : "순환");
        else list.push(isEn ? "Branch" : "분기");
        map.set(e.edge.to, list);
      }
    }
    return map;
  }, [layout.edges, isEn]);

  const edgeStroke = (style: "solid" | "dashed" | "accent" | "loop", active: boolean): string => {
    if (style === "loop") return isDark ? "#fb923c" : "#ea580c";
    if (style === "accent") return isDark ? "#a78bfa" : "#7c3aed";
    if (active) return isDark ? "#60a5fa" : "#1d4ed8";
    return isDark ? "#64748b" : "#64748b";
  };

  const markerFor = (style: "solid" | "dashed" | "accent" | "loop", active: boolean): string => {
    if (style === "loop") return "url(#atlasArrowLoop)";
    if (style === "accent") return "url(#atlasArrowAccent)";
    if (active) return "url(#atlasArrowActive)";
    return "url(#atlasArrow)";
  };

  const activeNodeLayout = layout.nodes[activeIdx];
  const activeTitle = activeNodeLayout
    ? isEn
      ? activeNodeLayout.node.labelEn
      : activeNodeLayout.node.labelKo
    : "";

  return (
    <div className="ark-card rounded-2xl p-3.5 sm:p-4">
      {/* Guided Tour Header: Stepper + Legend */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-extrabold text-[var(--text)]">
            {isEn ? "Architecture Flow" : "토큰 흐름 도식"}
          </span>
          <div
            className="inline-flex items-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface2)] text-xs font-semibold"
            role="group"
            aria-label={isEn ? "Step through architecture blocks" : "블록 단계별 탐색"}
          >
            <button
              type="button"
              onClick={() => goStep(-1)}
              className="min-h-[32px] px-2.5 py-1 transition hover:bg-[var(--surface)]"
              aria-label={isEn ? "Previous block" : "이전 블록"}
            >
              ←
            </button>
            <span className="border-x border-[var(--border)] px-2.5 py-1 tabular-nums text-[var(--text)]">
              {activeIdx + 1} / {totalSteps}
              {activeTitle ? <span className="ml-1.5 hidden text-[var(--accent)] sm:inline">· {activeTitle}</span> : null}
            </span>
            <button
              type="button"
              onClick={() => goStep(1)}
              className="min-h-[32px] px-2.5 py-1 transition hover:bg-[var(--surface)]"
              aria-label={isEn ? "Next block" : "다음 블록"}
            >
              →
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-3xs text-[var(--muted)]">
          <span className="hidden items-center gap-1.5 md:inline-flex">
            <span className="inline-block h-0.5 w-3.5 bg-[#64748b]" />
            {isEn ? "Main Flow" : "주 경로"}
          </span>
          <span className="hidden items-center gap-1.5 md:inline-flex">
            <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-[#7c3aed]" />
            {isEn ? "Branch / Memory" : "분기·메모리"}
          </span>
          <span className="hidden items-center gap-1.5 md:inline-flex">
            <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-[#ea580c]" />
            {isEn ? "Loop" : "루프"}
          </span>
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={handleDownloadSvg}
              aria-label={isEn ? `Download ${familyName} SVG diagram` : `${familyName} SVG 구조도 다운로드`}
              className="min-h-[30px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-3xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              SVG ↓
            </button>
            <button
              type="button"
              onClick={handleDownloadPng}
              aria-label={isEn ? `Download ${familyName} PNG diagram` : `${familyName} PNG 구조도 다운로드`}
              className="min-h-[30px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-3xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              PNG ↓
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowMobileSvg((v) => !v)}
            className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-3xs font-semibold text-[var(--text)] md:hidden"
          >
            {showMobileSvg
              ? isEn
                ? "Step List View"
                : "세로 단계 목록"
              : isEn
                ? "Open 2D Diagram"
                : "2D 전체 도식 보기"}
          </button>
        </div>
      </div>

      {/* Mobile Default: Readable Zero-Horizontal-Scroll Vertical Step List */}
      {!showMobileSvg && (
        <ol className="space-y-2 md:hidden" aria-label={isEn ? "Architecture flow steps" : "아키텍처 단계 목록"}>
          {layout.nodes.map((n, idx) => {
            const isAct = n.node.id === selectedNodeId;
            const title = isEn ? n.node.labelEn : n.node.labelKo;
            const sub = isEn ? n.node.subEn : n.node.subKo;
            const branches = incomingEdgesByNode.get(n.node.id) || [];
            return (
              <li key={n.node.id}>
                <button
                  type="button"
                  onClick={() => onSelectNode(n.node.id)}
                  aria-pressed={isAct}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                    isAct
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)]/60 hover:border-[var(--accent)]/60"
                  }`}
                >
                  <span
                    className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-3xs font-extrabold tabular-nums ${
                      isAct ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-[var(--surface)] text-[var(--muted)] border border-[var(--border)]"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-extrabold text-[var(--text)]">{title}</span>
                      <span className="font-mono text-3xs font-semibold text-[var(--muted)]">{n.node.badge}</span>
                      {branches.length > 0 && (
                        <span className="rounded bg-[var(--b-custom-bg)] px-1.5 py-0.5 text-3xs font-bold text-[var(--b-custom-fg)]">
                          {branches[0]}
                        </span>
                      )}
                    </div>
                    {sub && <p className="mt-0.5 text-xs text-[var(--muted)]">{sub}</p>}
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {/* Desktop Always + Mobile Opt-In: Clean Scalable 2D Topology SVG (Zero Right-Edge Clipping on Desktop) */}
      <div className={`${showMobileSvg ? "block overflow-x-auto" : "hidden md:block"} pb-1`}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${layout.totalW} ${layout.totalH}`}
          style={{
            width: "100%",
            minWidth: showMobileSvg ? `${Math.min(layout.totalW, 680)}px` : undefined,
            maxWidth: `${layout.totalW}px`,
            height: "auto",
          }}
          className="mx-auto block"
          role="img"
          aria-label={
            isEn
              ? `${familyName} interactive architecture topology diagram`
              : `${familyName} 인터랙티브 아키텍처 토폴로지 다이어그램`
          }
        >
          <defs>
            <marker id="atlasArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
            </marker>
            <marker id="atlasArrowActive" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill={isDark ? "#60a5fa" : "#1d4ed8"} />
            </marker>
            <marker id="atlasArrowAccent" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill={isDark ? "#a78bfa" : "#7c3aed"} />
            </marker>
            <marker id="atlasArrowLoop" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill={isDark ? "#fb923c" : "#ea580c"} />
            </marker>
          </defs>

          <rect
            x={2}
            y={2}
            width={layout.totalW - 4}
            height={layout.totalH - 4}
            rx={14}
            fill={isDark ? "#0c1322" : "#f8fafc"}
            stroke={isDark ? "#1e293b" : "#e2e8f0"}
            strokeWidth={1}
          />

          {/* Connector edges */}
          {layout.edges.map((e, i) => {
            const isConn = e.edge.from === selectedNodeId || e.edge.to === selectedNodeId;
            const stroke = edgeStroke(e.style, isConn);
            const lbl = e.displayLabel;
            return (
              <g key={`${e.edge.from}-${e.edge.to}-${i}`} opacity={isConn ? 1 : 0.72}>
                <path
                  d={e.pathD}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isConn ? 2.8 : 2}
                  strokeDasharray={e.style === "dashed" || e.style === "loop" ? "5 3" : undefined}
                  markerEnd={markerFor(e.style, isConn)}
                />
                {lbl && isConn && (
                  <g>
                    <rect
                      x={e.labelX - Math.max(26, lbl.length * 4)}
                      y={e.labelY - 22}
                      width={Math.max(52, lbl.length * 8)}
                      height={16}
                      rx={8}
                      fill={isDark ? "#0f172a" : "#ffffff"}
                      stroke={stroke}
                      strokeWidth={0.9}
                    />
                    <text
                      x={e.labelX}
                      y={e.labelY - 11}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="700"
                      fill={isDark ? "#f1f5f9" : "#1e293b"}
                    >
                      {lbl}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Interactive nodes — larger, calmer, legible typography */}
          {layout.nodes.map((n, idx) => {
            const isAct = n.node.id === selectedNodeId;
            const isNeighbor = connectedNodeIds.has(n.node.id);
            const fill = isDark ? n.palette.fillDark : n.palette.fill;
            const stroke = isDark ? n.palette.strokeDark : n.palette.stroke;
            const text = isDark ? n.palette.textDark : n.palette.text;
            const sub = isDark ? n.palette.subDark : n.palette.sub;
            const titleRaw = isEn ? n.node.labelEn : n.node.labelKo;
            const subRaw = isEn ? n.node.subEn : n.node.subKo;

            return (
              <g
                key={n.node.id}
                className="cursor-pointer transition-opacity"
                opacity={isAct || isNeighbor ? 1 : 0.88}
                onClick={() => onSelectNode(n.node.id)}
              >
                <title>{`${idx + 1}. ${n.node.badge}: ${titleRaw}${subRaw ? ` — ${subRaw}` : ""}`}</title>
                {isAct && (
                  <rect
                    x={n.x - 5}
                    y={n.y - 5}
                    width={n.w + 10}
                    height={n.h + 10}
                    rx={15}
                    fill="none"
                    stroke={isDark ? "#60a5fa" : "#1d4ed8"}
                    strokeWidth={2.5}
                  />
                )}
                <rect
                  x={n.x}
                  y={n.y}
                  width={n.w}
                  height={n.h}
                  rx={12}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isAct ? 3.2 : 1.8}
                />

                {/* Step number + badge */}
                <circle cx={n.x + 19} cy={n.y + 18} r={10} fill={n.palette.badgeBg} />
                <text x={n.x + 19} y={n.y + 22} textAnchor="middle" fontSize="11" fontWeight="800" fill="#ffffff">
                  {idx + 1}
                </text>
                <text x={n.x + 35} y={n.y + 22} fontSize="10.5" fontWeight="800" fill={sub}>
                  {n.node.badge}
                </text>

                {isAct && (
                  <text x={n.x + n.w - 10} y={n.y + 22} textAnchor="end" fontSize="10" fontWeight="800" fill={isDark ? "#93c5fd" : "#1d4ed8"}>
                    {isEn ? "ACTIVE" : "선택됨"}
                  </text>
                )}

                {/* Crisp larger Title lines */}
                <text x={n.x + 12} y={n.y + 49} fontSize="13.5" fontWeight="800" fill={text}>
                  {n.titleLines.map((line, li) => (
                    <tspan key={li} x={n.x + 12} dy={li === 0 ? 0 : 17.5}>
                      {line}
                    </tspan>
                  ))}
                </text>

                {/* Render all wrapped subLines cleanly so parenthetical notes & negations are never clipped */}
                {n.subLines.length > 0 && (
                  <text x={n.x + 12} y={n.y + 49 + n.titleLines.length * 17.5 + 3} fontSize="10.5" fill={sub}>
                    {n.subLines.map((line, li) => (
                      <tspan key={li} x={n.x + 12} dy={li === 0 ? 0 : 13.5}>
                        {line}
                      </tspan>
                    ))}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Caption & Accessible Block Selector Strip */}
      <p className="ark-reading mt-3 text-xs text-[var(--muted)]">
        {isEn ? family.diagram.captionEn : family.diagram.captionKo}
      </p>

      <div className="mt-2.5 hidden flex-wrap items-center gap-1.5 md:flex">
        {layout.nodes.map((n, idx) => {
          const isAct = n.node.id === selectedNodeId;
          const label = isEn ? n.node.labelEn : n.node.labelKo;
          return (
            <button
              key={n.node.id}
              type="button"
              onClick={() => onSelectNode(n.node.id)}
              aria-pressed={isAct}
              className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-3xs font-semibold transition ${
                isAct
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
              }`}
            >
              {idx + 1}. {label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
