import React, { useState } from "react";
import { computeSafePromptForOutput, estimateCompletionTime } from "@core/perf";
import { fmtCtx, fmtNum, fmtSecMs } from "@core/presets";
import type { CompareOutputTokens, PerfLlmResult } from "@core/types";
import { useLocale } from "../i18n";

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
  const { locale, t } = useLocale();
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
  const tokUnit = locale === "en" ? "tok" : "토큰";

  if (perf.memoryUnsupported) {
    return (
      <div className="rounded-xl border border-[var(--err)]/40 bg-[var(--surface2)] p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-extrabold text-[var(--err)]">
              {locale === "en"
                ? `⛔ ${t("meterTitle")}: N/A (Exceeds ${engineName} Memory Limit)`
                : `⛔ ${t("meterTitle")}: 산출 불가 (${engineName} 메모리 한도 초과)`}
            </span>
            <p className="mt-0.5 text-2xs text-[var(--muted)] break-keep">{perf.bottleneck.detail}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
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
                {locale === "en" ? `${n} ${tokUnit}` : `${n}${tokUnit}`}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!est.fitsContext) {
    const exactSafe = computeSafePromptForOutput(ctx, modelMaxK || 128, activeOut);
    const showSecondary2k = exactSafe !== 2048 && 2048 + activeOut <= ctx;
    return (
      <div className="rounded-xl border border-[var(--warn)]/40 bg-[var(--surface2)] p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-extrabold text-[var(--warn)]">
              {locale === "en"
                ? `⚠️ ${t("meterExceedsCtx", { n: est.overflowTokens.toLocaleString() })}`
                : "⚠️ 출력 공간 부족 (문맥 초과)"}
            </span>
            <p className="mt-0.5 text-2xs text-[var(--muted)] tabular-nums">
              {locale === "en" ? (
                isExactMultipleOf1024 ? (
                  <>
                    Current prompt ({fmtCtx(est.promptLen)}) + output ({activeOut} tok) exceeds the scenario context
                    limit ({fmtCtx(est.ctx)}) by {est.overflowTokens.toLocaleString()} tokens.
                  </>
                ) : (
                  <>
                    Prompt {est.promptLen.toLocaleString()} + output {activeOut} / limit {est.ctx.toLocaleString()} (+
                    {est.overflowTokens.toLocaleString()} tok over)
                  </>
                )
              ) : isExactMultipleOf1024 ? (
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
                  {locale === "en" ? `${n} ${tokUnit}` : `${n}${tokUnit}`}
                </button>
              ))}
            </div>
            {onSelectSafePrompt && exactSafe > 0 && (
              <button
                type="button"
                onClick={() => onSelectSafePrompt(exactSafe)}
                className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-bold text-[var(--on-accent)] tabular-nums hover:opacity-90"
              >
                {locale === "en"
                  ? `Reserve ${activeOut} out · Set prompt ${exactSafe.toLocaleString()}`
                  : `답변 ${activeOut} 확보 · 입력 ${exactSafe.toLocaleString()}으로`}
              </button>
            )}
            {onSelectSafePrompt && showSecondary2k && (
              <button
                type="button"
                onClick={() => onSelectSafePrompt(2048)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--accent)]"
              >
                {locale === "en" ? "View at 2K prompt" : "입력 2K로 보기"}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const ttftPct = est.totalSec > 0 ? (est.ttftSec / est.totalSec) * 100 : 50;
  const decPct = Math.max(0, 100 - ttftPct);
  const totalLabel = fmtSecMs(est.totalSec, locale);
  const rangeMinLabel = fmtSecMs(est.totalRange[0], locale);
  const rangeMaxLabel = fmtSecMs(est.totalRange[1], locale);
  const ttftLabel = fmtSecMs(est.ttftSec, locale);
  const decLabel = fmtSecMs(est.decodeSec, locale);

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-extrabold">
            {locale === "en"
              ? `⏱️ ${t("meterTitle")} (TTFT + ${activeOut} tok)`
              : `⏱️ ${t("meterTitle")} (TTFT + ${activeOut}토큰 응답)`}
          </span>
          <span className="font-mono text-sm font-extrabold text-[var(--ok)] tabular-nums">
            {locale === "en" ? `~${totalLabel}` : `약 ${totalLabel}`}
          </span>
          <span className="text-2xs text-[var(--muted)] tabular-nums">
            {locale === "en"
              ? `(est. ${rangeMinLabel} – ${rangeMaxLabel})`
              : `(추정 범위 ${rangeMinLabel} ~ ${rangeMaxLabel})`}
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
              {locale === "en" ? `${n} ${tokUnit}` : `${n}${tokUnit}`}
            </button>
          ))}
        </div>
      </div>

      {/* Unified Horizontal Phase Bar: TTFT wait + Decode generation */}
      <div
        className="mt-2 flex h-3.5 w-full overflow-hidden rounded-full bg-[var(--surface)]"
        role="img"
        aria-label={
          locale === "en"
            ? `First token wait ${ttftLabel}, decode ${decLabel}, total ${totalLabel}`
            : `첫 응답 대기 ${ttftLabel}, 이후 생성 ${decLabel}, 총 ${totalLabel}`
        }
      >
        <div
          style={{ width: `${ttftPct.toFixed(1)}%`, background: "var(--warn)" }}
          title={
            locale === "en"
              ? `First token wait (TTFT): ${ttftLabel} (${ttftPct.toFixed(0)}%)`
              : `첫 토큰 대기(TTFT): ${ttftLabel} (${ttftPct.toFixed(0)}%)`
          }
        />
        <div
          style={{ width: `${decPct.toFixed(1)}%`, background: "var(--ok)" }}
          title={
            locale === "en"
              ? `Remaining ${activeOut - 1} tokens decode: ${decLabel} (${decPct.toFixed(0)}%)`
              : `나머지 ${activeOut - 1}토큰 생성: ${decLabel} (${decPct.toFixed(0)}%)`
          }
        />
      </div>

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-2xs text-[var(--muted)] tabular-nums">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            <span className="mr-1 inline-block h-2 w-2 rounded-xs" style={{ background: "var(--warn)" }} />
            {locale === "en" ? "First token (TTFT)" : "첫 응답 대기(TTFT)"}{" "}
            <strong className="text-[var(--text)]">{ttftLabel}</strong> ({ttftPct.toFixed(0)}%)
          </span>
          <span>
            <span className="mr-1 inline-block h-2 w-2 rounded-xs" style={{ background: "var(--ok)" }} />
            {locale === "en"
              ? `Decode (${activeOut - 1} tok · ${fmtNum(perf.decodeTps)} tok/s)`
              : `생성(${activeOut - 1}토큰 · ${fmtNum(perf.decodeTps)} tok/s)`}{" "}
            <strong className="text-[var(--text)]">{decLabel}</strong> ({decPct.toFixed(0)}%)
          </span>
        </div>
        <span>
          {locale === "en" ? (
            isExactMultipleOf1024 ? (
              <>
                Prompt {fmtCtx(est.promptLen)} · Ctx {fmtCtx(est.ctx)} · {engineName}
              </>
            ) : (
              <>
                Prompt {est.promptLen.toLocaleString()} + out {activeOut} / max {est.ctx.toLocaleString()} · {engineName}
              </>
            )
          ) : isExactMultipleOf1024 ? (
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
