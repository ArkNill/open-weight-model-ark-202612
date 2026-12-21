import React from "react";
import { buildBlueprintLayout, stageImpactExplain } from "@core/blueprint";
import type { ArchFamily, CatalogRow, WorkbenchSubTab } from "@core/types";

interface Props {
  row: CatalogRow;
  arch: ArchFamily | null;
  activeIdx: number;
  onSelectStage: (idx: number) => void;
  onJumpSubTab?: (tab: WorkbenchSubTab) => void;
  onExploreFamily?: (famId: string) => void;
  peerCount?: number;
}

export const BlueprintSvg: React.FC<Props> = ({
  row,
  arch,
  activeIdx,
  onSelectStage,
  onJumpSubTab,
  onExploreFamily,
  peerCount,
}) => {
  const layout = buildBlueprintLayout(arch);
  if (!arch || !layout) {
    return <div className="rounded-xl border border-[var(--border)] p-6 text-center text-sm text-[var(--muted)]">이 항목은 독립 아키텍처 다이어그램 대상이 아닙니다.</div>;
  }

  const safeIdx = Math.min(activeIdx, layout.nodes.length - 1);
  const curStage = layout.nodes[safeIdx].stage;
  const explain = stageImpactExplain(curStage, arch);

  const stageJump: { label: string; tab: WorkbenchSubTab } | null =
    curStage.kind === "attn" || curStage.kind === "mixer"
      ? { label: "③ 내 문맥에서 KV·성능 보기 →", tab: "perf" }
      : curStage.kind === "moe" || curStage.kind === "memory"
        ? { label: "① 오프로드 시나리오 비교 →", tab: "scenarios" }
        : curStage.kind === "head"
          ? { label: "④ 투기적 디코딩·CLI 보기 →", tab: "options" }
          : null;
  const showStageJump = Boolean(stageJump && onJumpSubTab);
  const showFamilyJump = Boolean(onExploreFamily && peerCount && peerCount > 0);

  const minRenderW = Math.min(layout.totalW, Math.max(540, layout.nodes.length * 145));

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-2xs text-[var(--muted)]">
          <span>📐 아키텍처 파이프라인 ({layout.nodes.length}단계) — 블록이나 아래 단계 버튼을 클릭해 확인하세요</span>
          <span>좁은 화면에서는 좌우 스크롤 지원</span>
        </div>
        <div className="min-w-0 overflow-x-auto pb-1">
          <svg
            viewBox={`0 0 ${layout.totalW} ${layout.totalH}`}
            width={layout.totalW}
            height={layout.totalH}
            style={{ minWidth: `${minRenderW}px`, maxWidth: `${layout.totalW}px`, width: "100%", height: "auto" }}
            className="mx-auto block shrink-0"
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
                  <title>{`${n.palette.badge}: ${n.stage.title}${n.stage.sub ? ` — ${n.stage.sub}` : ""}`}</title>
                  <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="11" fill={c.fill} stroke={c.stroke} strokeWidth={isAct ? 3.2 : 1.8} />
                  {isAct && (
                    <rect x={n.x - 3} y={n.y - 3} width={n.w + 6} height={n.h + 6} rx="13" fill="none" stroke={c.stroke} strokeWidth="1.5" opacity="0.45" />
                  )}
                  <rect x={n.x + 9} y={n.y + 8} width="84" height="16" rx="8" fill={c.stroke} />
                  <text x={n.x + 51} y={n.y + 19} textAnchor="middle" fontSize="9" fontWeight="800" fill="#ffffff">
                    {c.badge}
                  </text>
                  <text x={n.x + 10} y={n.y + 41} fontSize="11.5" fontWeight="800" fill={c.text}>
                    {n.titleLines.map((line, li) => (
                      <tspan key={li} x={n.x + 10} dy={li === 0 ? 0 : 14}>
                        {line}
                      </tspan>
                    ))}
                  </text>
                  {n.subLines.length > 0 && (
                    <text
                      x={n.x + 10}
                      y={n.y + 41 + n.titleLines.length * 14 + 4}
                      fontSize="10.5"
                      fill="#334155"
                    >
                      {n.subLines.map((line, li) => (
                        <tspan key={li} x={n.x + 10} dy={li === 0 ? 0 : 14}>
                          {line}
                        </tspan>
                      ))}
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
                      {n.loopLabel || "Loop Recurrence"}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
        </div>

        {/* Keyboard & Mobile Accessible Stage Selector Buttons (readable even without SVG zoom) */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-2 text-2xs">
          <span className="font-bold text-[var(--muted)]">단계 선택:</span>
          {layout.nodes.map((n) => {
            const isAct = n.idx === safeIdx;
            return (
              <button
                key={n.idx}
                type="button"
                onClick={() => onSelectStage(n.idx)}
                aria-pressed={isAct}
                className={`min-h-[28px] rounded-md border px-2 py-0.5 font-semibold transition ${
                  isAct
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]"
                }`}
              >
                {n.idx + 1}. {n.palette.badge} · {n.stage.title}
              </button>
            );
          })}
        </div>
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
        {(showStageJump || showFamilyJump) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2.5">
            {showStageJump && stageJump && onJumpSubTab && (
              <button
                type="button"
                onClick={() => onJumpSubTab(stageJump.tab)}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
              >
                {stageJump.label}
              </button>
            )}
            {showFamilyJump && onExploreFamily && (
              <button
                type="button"
                onClick={() => onExploreFamily(arch.id)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold text-[var(--text)] hover:border-[var(--accent)]"
              >
                📚 같은 계열 {peerCount}종 카탈로그에서 보기 →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
