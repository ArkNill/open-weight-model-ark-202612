import React, { useState } from "react";
import { computeSafePromptForOutput, estimateCompletionTime } from "@core/perf";
import { fmtCtx, fmtNum, fmtSecMs } from "@core/presets";
import type { CompareOutputTokens, PerfLlmResult } from "@core/types";

interface Props {
  perf: PerfLlmResult;
  ctx: number;
  engineName: string;
  onSelectSafePrompt?: (promptLen: number) => void;
  outTokens?: CompareOutputTokens;
  onChangeOutTokens?: (n: CompareOutputTokens) => void;
  modelMaxK?: number;
}

export const CompletionMeter: React.FC<Props> = ({
  perf,
  ctx,
  engineName,
  onSelectSafePrompt,
  outTokens,
  onChangeOutTokens,
  modelMaxK,
}) => {
  const [internalOut, setInternalOut] = useState<CompareOutputTokens>(outTokens ?? 128);
  const isControlled = outTokens !== undefined && onChangeOutTokens !== undefined;
  const activeOut: CompareOutputTokens = isControlled ? outTokens : internalOut;
  const setActiveOut = (n: CompareOutputTokens) => {
    if (isControlled) {
      onChangeOutTokens(n);
    } else {
      setInternalOut(n);
      onChangeOutTokens?.(n);
    }
  };

  const est = estimateCompletionTime(perf, activeOut, ctx);
  const isExactMultipleOf1024 = est.promptLen > 0 && est.promptLen % 1024 === 0;

  if (!est.fitsContext) {
    const exactSafe = computeSafePromptForOutput(ctx, modelMaxK || 128, activeOut);
    const showSecondary2k = exactSafe !== 2048 && 2048 + activeOut <= ctx;
    return (
      <div className="rounded-xl border border-[var(--warn)]/40 bg-[var(--surface2)] p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-extrabold text-[var(--warn)]">⚠️ 출력 공간 부족 (문맥 초과)</span>
            <p className="mt-0.5 text-2xs text-[var(--muted)] tabular-nums">
              {isExactMultipleOf1024 ? (
                <>
                  현재 입력({fmtCtx(est.promptLen)}) + 출력({activeOut}토큰)이 시나리오 문맥 상한({fmtCtx(est.ctx)})을{" "}
                  {est.overflowTokens.toLocaleString()}토큰 초과합니다.
                </>
              ) : (
                <>
                  입력 {est.promptLen.toLocaleString()} + 출력 {activeOut} / 상한 {est.ctx.toLocaleString()} (
                  {est.overflowTokens.toLocaleString()}토큰 초과)
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1">
              {([128, 512] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setActiveOut(n)}
                  aria-pressed={activeOut === n}
                  className={`rounded-md border px-2 py-0.5 text-2xs font-bold ${
                    activeOut === n
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface)]"
                  }`}
                >
                  {n}토큰
                </button>
              ))}
            </div>
            {onSelectSafePrompt && exactSafe > 0 && (
              <button
                type="button"
                onClick={() => onSelectSafePrompt(exactSafe)}
                className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-bold text-[var(--on-accent)] tabular-nums hover:opacity-90"
              >
                답변 {activeOut} 확보 · 입력 {exactSafe.toLocaleString()}으로
              </button>
            )}
            {onSelectSafePrompt && showSecondary2k && (
              <button
                type="button"
                onClick={() => onSelectSafePrompt(2048)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--accent)]"
              >
                입력 2K로 보기
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const ttftPct = est.totalSec > 0 ? (est.ttftSec / est.totalSec) * 100 : 50;
  const decPct = Math.max(0, 100 - ttftPct);

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-extrabold">⏱️ 체감 완료 시간 (TTFT + {activeOut}토큰 응답)</span>
          <span className="font-mono text-sm font-extrabold text-[var(--ok)] tabular-nums">
            약 {fmtSecMs(est.totalSec)}
          </span>
          <span className="text-2xs text-[var(--muted)] tabular-nums">
            (추정 범위 {fmtSecMs(est.totalRange[0])} ~ {fmtSecMs(est.totalRange[1])})
          </span>
        </div>
        <div className="flex items-center gap-1">
          {([128, 512] as const).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setActiveOut(n)}
              aria-pressed={activeOut === n}
              className={`rounded-md border px-2 py-0.5 text-2xs font-bold ${
                activeOut === n
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {n}토큰
            </button>
          ))}
        </div>
      </div>

      {/* Unified Horizontal Phase Bar: TTFT wait + Decode generation */}
      <div
        className="mt-2 flex h-3.5 w-full overflow-hidden rounded-full bg-[var(--surface)]"
        role="img"
        aria-label={`첫 응답 대기 ${fmtSecMs(est.ttftSec)}, 이후 생성 ${fmtSecMs(est.decodeSec)}, 총 ${fmtSecMs(est.totalSec)}`}
      >
        <div
          style={{ width: `${ttftPct.toFixed(1)}%`, background: "var(--warn)" }}
          title={`첫 토큰 대기(TTFT): ${fmtSecMs(est.ttftSec)} (${ttftPct.toFixed(0)}%)`}
        />
        <div
          style={{ width: `${decPct.toFixed(1)}%`, background: "var(--ok)" }}
          title={`나머지 ${activeOut - 1}토큰 생성: ${fmtSecMs(est.decodeSec)} (${decPct.toFixed(0)}%)`}
        />
      </div>

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-2xs text-[var(--muted)] tabular-nums">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            <span className="mr-1 inline-block h-2 w-2 rounded-xs" style={{ background: "var(--warn)" }} />
            첫 응답 대기(TTFT) <strong className="text-[var(--text)]">{fmtSecMs(est.ttftSec)}</strong> ({ttftPct.toFixed(0)}%)
          </span>
          <span>
            <span className="mr-1 inline-block h-2 w-2 rounded-xs" style={{ background: "var(--ok)" }} />
            생성({activeOut - 1}토큰 · {fmtNum(perf.decodeTps)} tok/s){" "}
            <strong className="text-[var(--text)]">{fmtSecMs(est.decodeSec)}</strong> ({decPct.toFixed(0)}%)
          </span>
        </div>
        <span>
          {isExactMultipleOf1024 ? (
            <>
              입력 {fmtCtx(est.promptLen)} · 문맥 {fmtCtx(est.ctx)} · {engineName}
            </>
          ) : (
            <>
              입력 {est.promptLen.toLocaleString()} + 출력 {activeOut} / 상한 {est.ctx.toLocaleString()} · {engineName}
            </>
          )}
        </span>
      </div>
    </div>
  );
};
