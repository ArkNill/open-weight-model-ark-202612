import React, { useMemo } from "react";
import { NVME_SPILL_THRESHOLD_GB, computeNiceAxis, detectContextCliffs } from "@core/perf";
import { fmtNum, fmtSecMs } from "@core/presets";
import type { ContextCurvePoint } from "@core/types";

interface Props {
  points: ContextCurvePoint[];
  activePromptLen: number;
  onSelectPromptLen: (len: number) => void;
}

export const ContextCurveChart: React.FC<Props> = ({ points, activePromptLen, onSelectPromptLen }) => {
  const cliffs = useMemo(() => detectContextCliffs(points), [points]);
  const maxTps = Math.max(0.5, ...points.map((p) => p.decodeTps));
  const axis = useMemo(() => computeNiceAxis(maxTps, 4), [maxTps]);

  if (points.length < 2) return null;

  const w = 680;
  const h = 215;
  const padL = 48;
  const padR = 24;
  const padT = 26;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xAt = (i: number) => padL + (i / Math.max(1, points.length - 1)) * plotW;
  const yAt = (tps: number) => padT + plotH - (Math.min(tps, axis.max) / Math.max(0.1, axis.max)) * plotH;

  const pathD = points.map((p, i) => `${i === 0 ? "M" : "L"} ${xAt(i).toFixed(1)} ${yAt(p.decodeTps).toFixed(1)}`).join(" ");
  const areaD = `${pathD} L ${xAt(points.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${padL} ${(padT + plotH).toFixed(1)} Z`;

  const firstOffloadIdx = points.findIndex((p) => p.isOffloaded || p.ssdSpillGb > NVME_SPILL_THRESHOLD_GB);
  const firstNvmeIdx = points.findIndex((p) => p.ssdSpillGb > NVME_SPILL_THRESHOLD_GB);

  const fmtTick = (v: number) => {
    if (Math.abs(axis.step - Math.round(axis.step)) < 1e-6) return fmtNum(v, 0);
    if (Math.abs(axis.step * 10 - Math.round(axis.step * 10)) < 1e-6) return v.toFixed(1);
    return v.toFixed(2);
  };

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold">📈 입력 단계별 Decode 속도 &amp; 오프로드 절벽 곡선 (Context-Cliff)</h4>
          <p className="text-xs text-[var(--muted)]">
            단계 포인트나 아래 버튼을 클릭하면 해당 입력 길이(Prompt Length)의 적재 막대와 체감 완료 시간이 즉시 연동됩니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-2xs text-[var(--muted)]">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "var(--ok)" }} />풀 VRAM
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "var(--warn)" }} />RAM 오프로드
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "var(--err)" }} />NVMe 스필
          </span>
        </div>
      </div>

      {/* v3.3 One-Click Cliff Jump Bar */}
      <div className="mb-2.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)]/70 bg-[var(--surface2)]/60 px-2.5 py-1.5 text-2xs">
        <span className="font-bold text-[var(--muted)]">⚡ 절벽 점프:</span>
        {cliffs.lastFullVram ? (
          <button
            type="button"
            onClick={() => onSelectPromptLen(cliffs.lastFullVram!.promptLen)}
            className={`rounded-md border px-2 py-0.5 font-semibold tabular-nums transition ${
              activePromptLen === cliffs.lastFullVram.promptLen
                ? "border-[var(--ok)] bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]"
                : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--ok)]"
            }`}
          >
            🟢 마지막 풀 VRAM ({cliffs.lastFullVram.label})
          </button>
        ) : (
          <span className="rounded-md bg-[var(--surface)] px-2 py-0.5 text-[var(--muted)]">
            2K부터 {cliffs.startsNvme ? "NVMe 스필" : "RAM 오프로드"} 시작
          </span>
        )}
        {cliffs.firstRamCliff && (
          <button
            type="button"
            onClick={() => onSelectPromptLen(cliffs.firstRamCliff!.promptLen)}
            className={`rounded-md border px-2 py-0.5 font-semibold tabular-nums transition ${
              activePromptLen === cliffs.firstRamCliff.promptLen
                ? "border-[var(--warn)] bg-[var(--b-warn-bg)] text-[var(--b-warn-fg)]"
                : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--warn)]"
            }`}
          >
            🟡 첫 RAM 절벽 ({cliffs.firstRamCliff.label}
            {cliffs.ramDropPct !== null ? ` · -${cliffs.ramDropPct}%` : ""})
          </button>
        )}
        {cliffs.firstNvmeCliff && (
          <button
            type="button"
            onClick={() => onSelectPromptLen(cliffs.firstNvmeCliff!.promptLen)}
            className={`rounded-md border px-2 py-0.5 font-semibold tabular-nums transition ${
              activePromptLen === cliffs.firstNvmeCliff.promptLen
                ? "border-[var(--err)] bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
                : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--err)]"
            }`}
          >
            🔴 첫 NVMe 절벽 ({cliffs.firstNvmeCliff.label}
            {cliffs.nvmeDropPct !== null ? ` · -${cliffs.nvmeDropPct}%` : ""})
          </button>
        )}
        {!cliffs.firstRamCliff && !cliffs.firstNvmeCliff && cliffs.lastFullVram && (
          <span className="text-[var(--ok)] font-semibold">전 구간 풀 VRAM 유지 (절벽 없음)</span>
        )}
      </div>

      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${w} ${h}`} className="mx-auto block h-auto w-full min-w-[520px] max-w-[920px]" role="img" aria-label="입력 단계별 Decode 속도 곡선">
          {/* Shaded sample region starting from first RAM/NVMe offload point */}
          {firstOffloadIdx >= 0 && (
            <rect
              x={xAt(firstOffloadIdx)}
              y={padT}
              width={Math.max(0, w - padR - xAt(firstOffloadIdx))}
              height={plotH}
              fill="rgba(245, 158, 11, 0.08)"
            />
          )}
          {firstNvmeIdx >= 0 && (
            <rect
              x={xAt(firstNvmeIdx)}
              y={padT}
              width={Math.max(0, w - padR - xAt(firstNvmeIdx))}
              height={plotH}
              fill="rgba(239, 68, 68, 0.09)"
            />
          )}

          {/* Vertical cliff markers when cliff occurs after index 0 */}
          {cliffs.firstRamCliff && points.indexOf(cliffs.firstRamCliff) > 0 && (
            <line
              x1={xAt(points.indexOf(cliffs.firstRamCliff))}
              y1={padT}
              x2={xAt(points.indexOf(cliffs.firstRamCliff))}
              y2={padT + plotH}
              stroke="var(--warn)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              opacity="0.7"
            />
          )}
          {cliffs.firstNvmeCliff && points.indexOf(cliffs.firstNvmeCliff) > 0 && (
            <line
              x1={xAt(points.indexOf(cliffs.firstNvmeCliff))}
              y1={padT}
              x2={xAt(points.indexOf(cliffs.firstNvmeCliff))}
              y2={padT + plotH}
              stroke="var(--err)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              opacity="0.75"
            />
          )}

          {axis.ticks.map((val) => {
            const y = yAt(val);
            return (
              <g key={val}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--border)" strokeDasharray="3 3" />
                <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="10" fill="var(--muted)">
                  {fmtTick(val)}
                </text>
              </g>
            );
          })}

          <path d={areaD} fill="rgba(96, 165, 250, 0.14)" />
          <path d={pathD} fill="none" stroke="var(--accent)" strokeWidth="2.5" />

          {points.map((p, i) => {
            const x = xAt(i);
            const y = yAt(p.decodeTps);
            const isSel = p.promptLen === activePromptLen;
            const dotColor = p.ssdSpillGb > NVME_SPILL_THRESHOLD_GB ? "var(--err)" : p.isOffloaded ? "var(--warn)" : "var(--ok)";
            const lblAnchor = i === 0 ? "start" : i === points.length - 1 ? "end" : "middle";
            const lblX = i === 0 ? x + 4 : i === points.length - 1 ? x - 4 : x;
            return (
              <g key={p.promptLen} className="cursor-pointer" onClick={() => onSelectPromptLen(p.promptLen)}>
                {isSel && <circle cx={x} cy={y} r={9} fill={dotColor} opacity={0.25} />}
                <circle cx={x} cy={y} r={isSel ? 5.5 : 4.2} fill={dotColor} stroke="var(--surface)" strokeWidth="1.5" />
                <text x={lblX} y={y - 10} textAnchor={lblAnchor} fontSize="9.5" fontWeight="700" fill="var(--text)">
                  {fmtNum(p.decodeTps)}
                </text>
                <text
                  x={x}
                  y={h - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight={isSel ? "800" : "500"}
                  fill={isSel ? "var(--accent)" : "var(--muted)"}
                >
                  {p.label}
                </text>
                <title>{`${p.label} 입력 · Decode ${fmtNum(p.decodeTps)} tok/s · TTFT ${fmtSecMs(p.ttftSec)} · VRAM ${p.vramUsedGb}G${p.ramOffloadGb > 0 ? ` + RAM ${p.ramOffloadGb}G` : ""}${p.ssdSpillGb > NVME_SPILL_THRESHOLD_GB ? ` + NVMe ${p.ssdSpillGb}G` : ""}`}</title>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Keyboard & Touch Accessible Step Selector Buttons */}
      <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-[var(--border)] pt-2 text-2xs">
        <span className="font-bold text-[var(--muted)]">입력 단계 선택:</span>
        {points.map((p) => {
          const isSel = p.promptLen === activePromptLen;
          return (
            <button
              key={p.promptLen}
              type="button"
              onClick={() => onSelectPromptLen(p.promptLen)}
              aria-pressed={isSel}
              className={`rounded-md border px-2 py-0.5 font-mono font-semibold tabular-nums ${
                isSel
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
              }`}
            >
              {p.label} ({fmtNum(p.decodeTps)}/s)
            </button>
          );
        })}
      </div>
    </div>
  );
};
