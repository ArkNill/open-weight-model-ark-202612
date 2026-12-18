import React from "react";
import { buildBlueprintLayout, stageImpactExplain } from "@core/blueprint";
import type { ArchFamily, CatalogRow } from "@core/types";

interface Props {
  row: CatalogRow;
  arch: ArchFamily | null;
  activeIdx: number;
  onSelectStage: (idx: number) => void;
}

export const BlueprintSvg: React.FC<Props> = ({ row, arch, activeIdx, onSelectStage }) => {
  const layout = buildBlueprintLayout(arch);
  if (!arch || !layout) {
    return <div className="rounded-xl border border-[var(--border)] p-6 text-center text-sm text-[var(--muted)]">이 항목은 독립 아키텍처 다이어그램 대상이 아닙니다.</div>;
  }

  const safeIdx = Math.min(activeIdx, layout.nodes.length - 1);
  const curStage = layout.nodes[safeIdx].stage;
  const explain = stageImpactExplain(curStage, arch);

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3">
        <svg
          viewBox={`0 0 ${layout.totalW} ${layout.totalH}`}
          width={layout.totalW}
          height={layout.totalH}
          className="mx-auto block max-w-full"
          role="img"
          aria-label={`${row.model} 아키텍처 설계도`}
        >
          <defs>
            <marker id="arkArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
            </marker>
            <marker id="arkArrowLoop" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f97316" />
            </marker>
          </defs>

          {layout.nodes.map((n) => {
            const isAct = n.idx === safeIdx;
            const c = n.palette;
            return (
              <g key={n.idx}>
                <g className="cursor-pointer" onClick={() => onSelectStage(n.idx)}>
                  <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="11" fill={c.fill} stroke={c.stroke} strokeWidth={isAct ? 3.2 : 1.8} />
                  {isAct && (
                    <rect x={n.x - 3} y={n.y - 3} width={n.w + 6} height={n.h + 6} rx="13" fill="none" stroke={c.stroke} strokeWidth="1.5" opacity="0.45" />
                  )}
                  <rect x={n.x + 9} y={n.y + 8} width="78" height="16" rx="8" fill={c.stroke} />
                  <text x={n.x + 48} y={n.y + 19} textAnchor="middle" fontSize="9" fontWeight="800" fill="#ffffff">
                    {c.badge}
                  </text>
                  <text x={n.x + 10} y={n.y + 42} fontSize="11.5" fontWeight="800" fill={c.text}>
                    {n.titleShort}
                  </text>
                  <text x={n.x + 10} y={n.y + 59} fontSize="9.5" fill="#334155">
                    {n.subLine1}
                  </text>
                  {n.subLine2 && (
                    <text x={n.x + 10} y={n.y + 73} fontSize="9.5" fill="#334155">
                      {n.subLine2}
                    </text>
                  )}
                </g>

                {n.hasArrow && (
                  <line
                    x1={n.x + n.w + 2}
                    y1={n.y + n.h / 2}
                    x2={n.x + n.w + layout.gap - 4}
                    y2={n.y + n.h / 2}
                    stroke="#64748b"
                    strokeWidth="2"
                    markerEnd="url(#arkArrow)"
                  />
                )}

                {n.isLoop && (
                  <>
                    <path
                      d={`M ${n.x + n.w - 22} ${n.y + n.h} C ${n.x + n.w - 22} ${n.y + n.h + 26}, ${n.x + 22} ${n.y + n.h + 26}, ${n.x + 22} ${n.y + n.h + 2}`}
                      fill="none"
                      stroke="#f97316"
                      strokeWidth="2.2"
                      strokeDasharray="4 3"
                      markerEnd="url(#arkArrowLoop)"
                    />
                    <text x={n.x + n.w / 2} y={n.y + n.h + 29} textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#ea580c">
                      ×3 Loop Recurrence
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <strong>
            🔎 선택 블록 [{safeIdx + 1}/{layout.nodes.length}]: {curStage.title}
          </strong>
          <span className="text-xs text-[var(--muted)]">설계도 각 블록을 클릭해 메모리·추론 영향을 확인하세요</span>
        </div>
        <p className="m-0 text-xs leading-relaxed text-[var(--text)]">
          <strong>{explain.heading}:</strong> {explain.body}
        </p>
      </div>
    </div>
  );
};
