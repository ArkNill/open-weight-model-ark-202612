import React from "react";
import {
  CATEGORY_LABELS,
  PAPER_KIND_LABELS,
  type AtlasFamily,
  type AtlasIndexes,
  type AtlasPaper,
} from "@core/archAtlas";
import type { Locale } from "@core/types";

export function fmtYearMonth(p: AtlasPaper): string {
  return p.month ? `${p.year}-${String(p.month).padStart(2, "0")}` : String(p.year);
}

interface PaperRowProps {
  paper: AtlasPaper;
  locale: Locale;
  indexes: AtlasIndexes;
  taxFamilies: Record<string, { shortTag?: string; name?: string }>;
  onOpenPaper: (paperId: string) => void;
  onSelectFamily: (familyId: string) => void;
  highlightNote?: string;
}

/** Clean scannable row replacing the noisy 6-zone 8-chip PaperCard */
export const PaperRow: React.FC<PaperRowProps> = ({
  paper,
  locale,
  indexes,
  taxFamilies,
  onOpenPaper,
  onSelectFamily,
  highlightNote,
}) => {
  const isEn = locale === "en";
  const kindInfo = PAPER_KIND_LABELS[paper.kind];
  const catInfo = CATEGORY_LABELS[paper.category];
  // Honest provenance: show DIRECTLY linked families first (never claim indirect mechanism matches as "adopted")
  const directFams: AtlasFamily[] = indexes.directFamiliesByPaperId.get(paper.id) || [];
  const summary = isEn ? paper.summaryEn : paper.summaryKo;

  return (
    <article className="ark-card rounded-xl p-4 transition hover:border-[var(--accent)]/60">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-extrabold leading-snug text-[var(--text)]">
            <button
              type="button"
              onClick={() => onOpenPaper(paper.id)}
              className="text-left text-[var(--text)] transition hover:text-[var(--accent)] hover:underline"
            >
              {paper.shortTitle}
            </button>
          </h3>
          <p className="mt-0.5 text-3xs text-[var(--muted)]">
            <span className="font-semibold text-[var(--text)]">{isEn ? kindInfo.en : kindInfo.ko}</span>
            <span aria-hidden="true"> · </span>
            <span>{isEn ? catInfo.en : catInfo.ko}</span>
            <span aria-hidden="true"> · </span>
            <span>{paper.org}</span>
            <span aria-hidden="true"> · </span>
            <span className="tabular-nums">{fmtYearMonth(paper)}</span>
            {paper.arxivId && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono text-[var(--accent)]">arXiv:{paper.arxivId}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenPaper(paper.id)}
            className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-3xs font-semibold text-[var(--text)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            {isEn ? "Read Notes" : "요약 읽기"}
          </button>
          <a
            href={paper.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[32px] items-center rounded-lg border border-[var(--border)] px-2.5 py-1 text-3xs font-semibold text-[var(--accent)] transition hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
          >
            {paper.arxivId ? "arXiv ↗" : isEn ? "Source ↗" : "원문 ↗"}
          </a>
          {paper.codeUrl && (
            <a
              href={paper.codeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[32px] items-center rounded-lg border border-[var(--border)] px-2.5 py-1 text-3xs font-semibold text-[var(--text)] transition hover:border-[var(--accent)] hover:bg-[var(--surface2)]"
            >
              {isEn ? "Repo ↗" : "레포 ↗"}
            </a>
          )}
        </div>
      </div>

      <p className="ark-reading mt-2 text-sm text-[var(--text)]">{summary}</p>

      {highlightNote && (
        <p className="mt-1.5 text-xs font-medium text-[var(--accent)]">{highlightNote}</p>
      )}

      {directFams.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)]/60 pt-2 text-3xs">
          <span className="font-semibold text-[var(--muted)]">
            {isEn ? "Direct families:" : "직접 연결 계열:"}
          </span>
          {directFams.slice(0, 4).map((f) => {
            const label = taxFamilies[f.familyId]?.shortTag || taxFamilies[f.familyId]?.name || f.familyId;
            return (
              <button
                key={f.familyId}
                type="button"
                onClick={() => onSelectFamily(f.familyId)}
                className="rounded-md bg-[var(--surface2)] px-2 py-0.5 font-semibold text-[var(--text)] transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
              >
                {label}
              </button>
            );
          })}
          {directFams.length > 4 && (
            <span className="text-[var(--muted)]">+{directFams.length - 4}</span>
          )}
        </div>
      )}
    </article>
  );
};

interface PaperReaderProps {
  paper: AtlasPaper;
  locale: Locale;
  indexes: AtlasIndexes;
  taxFamilies: Record<string, { shortTag?: string; name?: string }>;
  onBack: () => void;
  onSelectFamily: (familyId: string) => void;
  onSelectMechanism: (mechId: string) => void;
  onOpenPaper: (paperId: string) => void;
  nextPaper?: AtlasPaper | null;
}

/** Focused single-column reading view for route.paperId (#/papers/<id>) */
export const PaperReaderView: React.FC<PaperReaderProps> = ({
  paper,
  locale,
  indexes,
  taxFamilies,
  onBack,
  onSelectFamily,
  onSelectMechanism,
  onOpenPaper,
  nextPaper,
}) => {
  const isEn = locale === "en";
  const kindInfo = PAPER_KIND_LABELS[paper.kind];
  const catInfo = CATEGORY_LABELS[paper.category];
  const directFams = indexes.directFamiliesByPaperId.get(paper.id) || [];
  const allFams = indexes.familiesByPaperId.get(paper.id) || [];
  const directSet = new Set(directFams.map((f) => f.familyId));
  const mechRelatedFams = allFams.filter((f) => !directSet.has(f.familyId));
  const linkedMechs = indexes.mechsByPaperId.get(paper.id) || [];

  return (
    <article className="ark-card mx-auto max-w-3xl rounded-2xl p-5 sm:p-7">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs font-bold text-[var(--text)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
        >
          ← {isEn ? "Back to List" : "목록으로 돌아가기"}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={paper.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[36px] items-center rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--on-accent)] transition hover:opacity-95"
          >
            {paper.arxivId ? `arXiv:${paper.arxivId} ↗` : isEn ? "Open Primary Source ↗" : "1차 원문 열기 ↗"}
          </a>
          {paper.codeUrl && (
            <a
              href={paper.codeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[36px] items-center rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              {isEn ? "Official Repo ↗" : "공식 저장소 ↗"}
            </a>
          )}
        </div>
      </div>

      {/* Header & Bibliographic Metadata */}
      <p className="text-xs font-semibold text-[var(--muted)]">
        <span>{isEn ? kindInfo.en : kindInfo.ko}</span>
        <span aria-hidden="true"> · </span>
        <span>{isEn ? catInfo.en : catInfo.ko}</span>
        <span aria-hidden="true"> · </span>
        <span>{paper.org}</span>
        <span aria-hidden="true"> · </span>
        <span className="tabular-nums">{fmtYearMonth(paper)}</span>
      </p>

      <h2 className="mt-1.5 text-2xl font-extrabold leading-tight text-[var(--text)]">{paper.shortTitle}</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">{paper.title}</p>

      {/* Core Problem & Summary */}
      <section className="mt-6 space-y-4">
        <div>
          <h3 className="text-sm font-extrabold text-[var(--accent)]">
            {isEn ? "What Problem Does It Solve?" : "이 자료가 푸는 문제와 핵심 아이디어"}
          </h3>
          <p className="ark-reading mt-1.5 text-base text-[var(--text)]">
            {isEn ? paper.summaryEn : paper.summaryKo}
          </p>
        </div>

        <div className="rounded-xl bg-[var(--surface2)] p-4">
          <h3 className="text-sm font-extrabold text-[var(--text)]">
            {isEn ? "Why It Matters for Open-Weight Models" : "오픈웨이트 생태계에서의 실전 의의"}
          </h3>
          <p className="ark-reading mt-1 text-sm text-[var(--text)]">
            {isEn ? paper.keyInsightEn : paper.keyInsightKo}
          </p>
        </div>
      </section>

      {/* Linked Mechanisms */}
      {linkedMechs.length > 0 && (
        <section className="mt-6 border-t border-[var(--border)] pt-4">
          <h3 className="text-xs font-extrabold text-[var(--muted)]">
            {isEn ? "Related Building-Block Mechanisms" : "연결된 핵심 아키텍처 기술"}
          </h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {linkedMechs.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMechanism(m.id)}
                className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {m.shortLabel} →
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Honest Provenance: Direct vs Mechanism-Related Families */}
      {(directFams.length > 0 || mechRelatedFams.length > 0) && (
        <section className="mt-5 space-y-3 border-t border-[var(--border)] pt-4">
          {directFams.length > 0 && (
            <div>
              <h3 className="text-xs font-extrabold text-[var(--text)]">
                {isEn
                  ? `Directly Linked Model Families (${directFams.length})`
                  : `직접 연결된 오픈웨이트 계열 (${directFams.length}개)`}
              </h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {directFams.map((f) => (
                  <button
                    key={f.familyId}
                    type="button"
                    onClick={() => onSelectFamily(f.familyId)}
                    className="min-h-[32px] rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                  >
                    {taxFamilies[f.familyId]?.shortTag || taxFamilies[f.familyId]?.name || f.familyId} ↗
                  </button>
                ))}
              </div>
            </div>
          )}

          {mechRelatedFams.length > 0 && (
            <details className="rounded-xl bg-[var(--surface2)]/70 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-[var(--muted)]">
                {isEn
                  ? `Shared-Mechanism Related Families (${mechRelatedFams.length} — indirect via shared techniques)`
                  : `공통 기술 경유 연관 계열 (${mechRelatedFams.length}개 · 직접 채택이 아닌 공통 기술 연결)`}
              </summary>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {mechRelatedFams.map((f) => (
                  <button
                    key={f.familyId}
                    type="button"
                    onClick={() => onSelectFamily(f.familyId)}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-3xs font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    {taxFamilies[f.familyId]?.shortTag || taxFamilies[f.familyId]?.name || f.familyId}
                  </button>
                ))}
              </div>
            </details>
          )}
        </section>
      )}

      {/* Next Suggested Read */}
      {nextPaper && (
        <div className="mt-6 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
          <div className="min-w-0">
            <div className="text-3xs font-semibold text-[var(--muted)]">
              {isEn ? "Next Suggested Read" : "다음 추천 자료"}
            </div>
            <div className="truncate text-sm font-bold text-[var(--text)]">{nextPaper.shortTitle}</div>
          </div>
          <button
            type="button"
            onClick={() => onOpenPaper(nextPaper.id)}
            className="min-h-[36px] shrink-0 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-bold text-[var(--accent)]"
          >
            {isEn ? "Continue →" : "이어 읽기 →"}
          </button>
        </div>
      )}
    </article>
  );
};
