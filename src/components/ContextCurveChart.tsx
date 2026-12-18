import React from "react";
import { fmtNum, fmtSecMs } from "@core/presets";
import type { ContextCurvePoint } from "@core/types";

interface Props {
  points: ContextCurvePoint[];
  activePromptLen: number;
  onSelectPromptLen: (len: number) => void;
}

export const ContextCurveChart: React.FC<Props> = ({ points, activePromptLen, onSelectPromptLen }) => {
  if (points.length < 2) return null;

  const w = 680;
  const h = 210;
  const padL = 48;
  const padR = 24;
  const padT = 22;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxTps = Math.max(1, ...points.map((p) => p.decodeTps));
  const xAt = (i: number) => padL + (i / Math.max(1, points.length - 1)) * plotW;
  const yAt = (tps: number) => padT + plotH - (tps / (maxTps * 1.12)) * plotH;

  const pathD = points.map((p, i) => `${i === 0 ? "M" : "L"} ${xAt(i).toFixed(1)} ${yAt(p.decodeTps).toFixed(1)}`).join(" ");
  const areaD = `${pathD} L ${xAt(points.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${padL} ${(padT + plotH).toFixed(1)} Z`;

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold">📈 문맥 길이별 Decode 속도 &amp; 오프로드 절벽 곡선 (Context-Cliff)</h4>
          <p className="text-xs text-[var(--muted)]">
            포인트를 클릭하면 해당 입력 길이(Prompt Length)로 즉시 시뮬레이션합니다. (초록=풀VRAM · 주황=RAM/NVMe 오프로드)
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full min-w-[520px]" role="img" aria-label="문맥 길이별 Decode 속도 곡선">
          {[0.25, 0.5, 0.75, 1].map((frac) => {
            const val = maxTps * 1.12 * frac;
            const y = yAt(val);
            return (
              <g key={frac}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--border)" strokeDasharray="3 3" />
                <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="10" fill="var(--muted)">
                  {fmtNum(val, 0)}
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
            const dotColor = p.ssdSpillGb > 0.2 ? "var(--err)" : p.isOffloaded ? "var(--warn)" : "var(--ok)";
            return (
              <g
                key={p.promptLen}
                className="cursor-pointer"
                onClick={() => onSelectPromptLen(p.promptLen)}
              >
                {isSel && <circle cx={x} cy={y} r={9} fill={dotColor} opacity={0.25} />}
                <circle cx={x} cy={y} r={isSel ? 5.5 : 4.2} fill={dotColor} stroke="var(--surface)" strokeWidth="1.5" />
                <text x={x} y={y - 9} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--text)">
                  {fmtNum(p.decodeTps)}
                </text>
                <text x={x} y={h - 10} textAnchor="middle" fontSize="10" fontWeight={isSel ? "800" : "500"} fill={isSel ? "var(--accent)" : "var(--muted)"}>
                  {p.label}
                </text>
                <title>{`${p.label} 입력 · Decode ${fmtNum(p.decodeTps)} tok/s · TTFT ${fmtSecMs(p.ttftSec)} · VRAM ${p.vramUsedGb}G${p.ramOffloadGb > 0 ? ` + RAM ${p.ramOffloadGb}G` : ""}`}</title>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
