import React, { useEffect, useMemo, useRef, useState } from "react";
import { fmtGB, matchRowSearch } from "@core/presets";
import type { CatalogRow } from "@core/types";
import { ModBadge } from "./Badges";

interface Props {
  open: boolean;
  rows: CatalogRow[];
  selected: Set<string>;
  onClose: () => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onAddCompare: (row: CatalogRow) => void;
  onToggleSelect: (id: string) => void;
  onOpenInCatalog: (row: CatalogRow, query?: string) => void;
  onSearchAllInCatalog: (query: string) => void;
}

export const CommandPalette: React.FC<Props> = ({
  open,
  rows,
  selected,
  onClose,
  onOpenWorkbench,
  onAddCompare,
  onToggleSelect,
  onOpenInCatalog,
  onSearchAllInCatalog,
}) => {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const { hits, totalMatched } = useMemo(() => {
    const q = query.trim();
    if (!q) {
      const top = rows.filter((r) => r.inf?.runnable).slice(0, 14);
      return { hits: top, totalMatched: rows.length };
    }
    const scored = rows
      .map((r) => ({ r, score: matchRowSearch(r, q) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || (b.r.inf?.params_b || 0) - (a.r.inf?.params_b || 0));
    return { hits: scored.slice(0, 20).map((x) => x.r), totalMatched: scored.length };
  }, [query, rows]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const item = listRef.current?.querySelector<HTMLElement>(`[data-palette-idx="${activeIdx}"]`);
    item?.scrollIntoView({ block: "nearest" });
  }, [open, activeIdx]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(Math.max(0, hits.length - 1), i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && hits[activeIdx]) {
        e.preventDefault();
        const target = hits[activeIdx];
        if (e.shiftKey && target.inf?.runnable) {
          onAddCompare(target);
        } else if (target.inf?.runnable) {
          onOpenWorkbench(target);
        } else {
          onOpenInCatalog(target, query.trim() || undefined);
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, hits, activeIdx, query, onClose, onOpenWorkbench, onAddCompare, onOpenInCatalog]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-3 pt-8 backdrop-blur-xs sm:p-4 sm:pt-14"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="통합 빠른 검색"
    >
      <div
        className="flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <span className="text-sm text-[var(--muted)]">🔍</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="모델·LoRA·데이터셋 통합 검색 (예: Wan2.2 / Wan 2.2 / OCR / MoE / 리포)..."
            className="min-w-0 w-full bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
          />
          <kbd className="shrink-0 rounded border border-[var(--border)] px-1.5 py-0.5 text-3xs text-[var(--muted)]">ESC</kbd>
        </div>

        <div ref={listRef} className="min-h-0 flex-1 divide-y divide-[var(--border)] overflow-y-auto">
          {hits.length === 0 ? (
            <div className="p-6 text-center text-sm text-[var(--muted)]">일치하는 항목이 없습니다.</div>
          ) : (
            hits.map((r, idx) => {
              const isAct = idx === activeIdx;
              const isSel = selected.has(r.id);
              return (
                <div
                  key={r.id}
                  data-palette-idx={idx}
                  onMouseEnter={() => setActiveIdx(idx)}
                  className={`flex flex-wrap items-center justify-between gap-2 border-l-2 px-4 py-2.5 transition ${
                    isAct
                      ? "border-l-[var(--accent)] bg-[var(--surface2)]"
                      : "border-l-transparent hover:bg-[var(--surface2)]"
                  }`}
                >
                  <div className="min-w-[180px] flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold break-words">{r.model}</span>
                      <ModBadge mod={r.mod} />
                      <span className="text-xs text-[var(--muted)]">{r.cat}</span>
                      {!r.inf?.runnable && (
                        <span className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-3xs text-[var(--muted)]">
                          {r.sheetLabel || r.sheetKey}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-xs text-[var(--muted)] tabular-nums">
                      {r.sub} · <span className="whitespace-nowrap">원본 {fmtGB(r.orig_gb, r.sheetKey === "s4")} GB</span> · {r.link_txt}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleSelect(r.id)}
                      className={`rounded-lg border px-2 py-1 text-xs font-semibold ${
                        isSel
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border)] hover:bg-[var(--surface)]"
                      }`}
                    >
                      {isSel ? "✅ 담김" : "+ 담기"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenInCatalog(r, query.trim() || undefined);
                        onClose();
                      }}
                      className="rounded-lg border border-[var(--border)] px-2 py-1 text-xs font-semibold hover:bg-[var(--surface)]"
                    >
                      항목 열기
                    </button>
                    {r.inf?.runnable && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onOpenWorkbench(r);
                            onClose();
                          }}
                          className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--on-accent)] hover:opacity-90"
                        >
                          🔬 분석
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onAddCompare(r);
                            onClose();
                          }}
                          className="rounded-lg border border-[var(--border)] px-2 py-1 text-xs font-semibold hover:bg-[var(--surface)]"
                        >
                          + VS
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {hits[activeIdx] && (
          <div
            data-palette-active-repo
            className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--border)] bg-[var(--surface2)]/90 px-4 py-2 text-2xs"
          >
            <div className="min-w-0 flex-1">
              <span className="mr-1.5 font-bold text-[var(--muted)]">선택 리포:</span>
              <span className="font-mono text-[var(--text)] break-all">{hits[activeIdx].link_txt}</span>
              <span className="ml-2 whitespace-nowrap text-[var(--muted)] tabular-nums">
                ({hits[activeIdx].prec} · {fmtGB(hits[activeIdx].orig_gb, hits[activeIdx].sheetKey === "s4")} GB · {hits[activeIdx].lic})
              </span>
            </div>
            <a
              href={hits[activeIdx].link_url}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 whitespace-nowrap font-semibold text-[var(--accent)] hover:underline"
            >
              HF 원문 ↗
            </a>
          </div>
        )}

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--surface2)]/60 px-4 py-2 text-2xs text-[var(--muted)]">
          <span>↑↓ 이동 · Enter 열기 · Shift+Enter VS 추가 · Esc 닫기</span>
          {query.trim() && totalMatched > 0 && (
            <button
              type="button"
              onClick={() => {
                onSearchAllInCatalog(query.trim());
                onClose();
              }}
              className="font-bold text-[var(--accent)] hover:underline"
            >
              전체 {totalMatched}건 통합 카탈로그에서 보기 →
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
