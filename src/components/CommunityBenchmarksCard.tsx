import React from "react";
import {
  isSafeCommunityUrl,
  isSafeHttpsUrl,
  type CommunityBenchmarkEntry,
  type CommunityBenchmarkSource,
} from "@core/communityBenchmarks";
import { fmtCtxK, fmtNum } from "@core/presets";
import type { TaxonomyV3 } from "@core/types";
import { useLocale } from "../i18n";

export interface CommunityBenchmarksCardProps {
  entries: CommunityBenchmarkEntry[];
  source: CommunityBenchmarkSource;
  currentHwPresetId: string | null;
  currentEngineId: string;
  estimatedDecodeTps?: number | null;
  taxonomy: TaxonomyV3;
}

const KOREAN_CHAR_RE = /[\uAC00-\uD7A3]/;

function fmtMeasuredDecode(v: number): string {
  if (v >= 1000) return Math.round(v).toLocaleString("en-US");
  return v.toFixed(1);
}

function fmtMeasuredPrefill(v: number): string {
  if (v >= 100) return Math.round(v).toLocaleString("en-US");
  return v.toFixed(1);
}

function fmtMeasuredContext(contextK: number): string {
  if (contextK > 0 && contextK < 1) return String(Math.round(contextK * 1024));
  return fmtCtxK(contextK);
}

export const CommunityBenchmarksCard: React.FC<CommunityBenchmarksCardProps> = ({
  entries,
  source,
  currentHwPresetId,
  currentEngineId,
  estimatedDecodeTps = null,
  taxonomy,
}) => {
  const { locale } = useLocale();
  const isEn = locale === "en";

  if (entries.length === 0) return null;

  const hasValidEst =
    estimatedDecodeTps !== null &&
    estimatedDecodeTps !== undefined &&
    Number.isFinite(estimatedDecodeTps) &&
    estimatedDecodeTps > 0;
  const communityName = isEn
    ? source.community || "ArcaLive AI Homelab"
    : source.communityKo || "아카라이브 AI 홈랩";
  const sameHwCount = currentHwPresetId
    ? entries.filter((e) => e.hwPresetId === currentHwPresetId).length
    : 0;

  return (
    <section
      id="wb-community-benchmarks"
      aria-label={
        isEn
          ? `Community measured benchmarks (${entries.length})`
          : `커뮤니티 실측 참조 (${entries.length}건)`
      }
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="text-sm font-extrabold">
            {isEn
              ? `📊 Community Measured Benchmarks (${communityName} · ${entries.length})`
              : `📊 커뮤니티 실측 참조 (${communityName} · ${entries.length}건)`}
          </h3>
          {sameHwCount > 0 && (
            <span className="badge b-ok">
              🎯 {isEn ? `${sameHwCount} Same PC Match` : `동일 PC 일치 ${sameHwCount}건`}
            </span>
          )}
        </div>
        <span className="text-3xs text-[var(--muted)]">
          {isEn
            ? "Reference logs · settings & prompt lengths vary"
            : "참고용 실측 · 엔진 옵션·입력 길이 상이"}
        </span>
      </div>

      <div className="space-y-2">
        {entries.map((entry) => {
          const isSameHw = Boolean(currentHwPresetId && entry.hwPresetId === currentHwPresetId);
          const isSameEngine = Boolean(currentEngineId && entry.engineId === currentEngineId);
          const engineName = taxonomy.engines[entry.engineId]?.name || entry.engineId;
          const summary = isEn
            ? entry.summaryEn || entry.summaryKo
            : entry.summaryKo || entry.summaryEn;
          const safeUrl = isSafeCommunityUrl(entry.sourceUrl);

          return (
            <div
              key={entry.id}
              className={`rounded-xl border p-3 text-xs transition ${
                isSameHw
                  ? "border-[var(--accent)]/50 bg-[var(--accent-soft)]/50"
                  : "border-[var(--border)] bg-[var(--surface2)]/65"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-extrabold text-[var(--text)]">{entry.hwLabel}</span>
                    {isSameHw && (
                      <span className="badge b-ok">
                        🎯 {isEn ? "Same PC Preset" : "동일 PC 프리셋"}
                      </span>
                    )}
                    {isSameEngine && (
                      <span className="badge b-nat">
                        ⚙️ {isEn ? "Same Engine" : "동일 엔진"}
                      </span>
                    )}
                    <span className="badge b-custom">{engineName}</span>
                    <span className="badge b-data font-mono">{entry.quant}</span>
                    {entry.contextK !== null && (
                      <span className="badge b-data font-mono tabular-nums">
                        Ctx {fmtMeasuredContext(entry.contextK)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
                    {entry.decodeTps !== null && (
                      <span className="font-extrabold text-[var(--ok)]">
                        ⚡ Decode {fmtMeasuredDecode(entry.decodeTps)} tok/s
                      </span>
                    )}
                    {entry.prefillTps !== null && (
                      <span className="font-semibold text-[var(--accent)]">
                        🚀 Prefill {fmtMeasuredPrefill(entry.prefillTps)} tok/s
                      </span>
                    )}
                    {isSameHw && entry.decodeTps !== null && hasValidEst && (
                      <span className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-sans text-2xs font-semibold text-[var(--text)] tabular-nums">
                        {isEn
                          ? `Measured ${fmtMeasuredDecode(entry.decodeTps)} tok/s vs Roofline Est. ~${fmtNum(estimatedDecodeTps)} tok/s`
                          : `실측 ${fmtMeasuredDecode(entry.decodeTps)} tok/s vs 이론 추정 ~${fmtNum(estimatedDecodeTps)} tok/s`}
                      </span>
                    )}
                  </div>

                  {summary && (
                    <p
                      lang={isEn && KOREAN_CHAR_RE.test(summary) ? "ko" : undefined}
                      className="m-0 break-keep text-2xs leading-relaxed text-[var(--muted)]"
                    >
                      {summary}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                  <span className="font-mono text-3xs text-[var(--muted)] tabular-nums">
                    {entry.measuredDate}
                  </span>
                  {safeUrl && (
                    <a
                      href={entry.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)] hover:underline"
                    >
                      {isEn ? "View Post ↗" : "원글 보기 ↗"}
                    </a>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 text-3xs text-[var(--muted)]">
        <span className="break-keep">
          {isEn ? source.attribution : source.attributionKo}
        </span>
        {isSafeHttpsUrl(source.optOutUrl) && (
          <a
            href={source.optOutUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 shrink break-words [overflow-wrap:anywhere] font-semibold text-[var(--accent)] hover:underline"
          >
            {isEn
              ? "Corrections · Opt-Out · Submit Benchmark ↗"
              : "정정 · 링크 삭제(옵트아웃) · 실측 제보 ↗"}
          </a>
        )}
      </div>
    </section>
  );
};
