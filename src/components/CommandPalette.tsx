import React, { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { fmtCompactSize, fmtGB, getHfLinkLabel, HW_PRESET_BY_ID, matchRowSearch } from "@core/presets";
import type { CatalogRow, EvalResult, TopView } from "@core/types";
import { ModBadge } from "./Badges";

interface Props {
  open: boolean;
  rows: CatalogRow[];
  selected: Set<string>;
  evalMap?: Map<string, EvalResult>;
  recentRowIds?: string[];
  onClose: () => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onAddCompare: (row: CatalogRow) => void;
  onToggleSelect: (id: string) => void;
  onOpenInCatalog: (row: CatalogRow, query?: string) => void;
  onSearchAllInCatalog: (query: string) => void;
  onNavigate?: (v: TopView) => void;
  onQuickPreset?: (presetId: string) => void;
  onToggleTheme?: () => void;
}

const QUICK_NAV_CHIPS: ReadonlyArray<{ view: TopView; label: string }> = [
  { view: "summary", label: "📊 요약" },
  { view: "rec", label: "🛠️ 추천" },
  { view: "workbench", label: "🔬 분석" },
  { view: "compare", label: "⚖️ VS" },
  { view: "catalog", label: "📚 카탈로그" },
  { view: "roadmap", label: "🗺️ 로드맵" },
];

const QUICK_PRESET_IDS = ["rtx24", "rtx5090", "dgx_spark", "mac128"] as const;

export const CommandPalette: React.FC<Props> = ({
  open,
  rows,
  selected,
  evalMap,
  recentRowIds,
  onClose,
  onOpenWorkbench,
  onAddCompare,
  onToggleSelect,
  onOpenInCatalog,
  onSearchAllInCatalog,
  onNavigate,
  onQuickPreset,
  onToggleTheme,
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

  const rowsById = useMemo(() => Object.fromEntries(rows.map((r) => [r.id, r])), [rows]);

  const { hits, recentCount, totalMatched } = useMemo(() => {
    const q = query.trim();
    if (!q) {
      const seen = new Set<string>();
      const recents: CatalogRow[] = [];
      for (const id of recentRowIds || []) {
        const r = rowsById[id];
        if (r && !seen.has(r.id)) {
          seen.add(r.id);
          recents.push(r);
          if (recents.length >= 6) break;
        }
      }
      const rest: CatalogRow[] = [];
      for (const r of rows) {
        if (r.inf?.runnable && !seen.has(r.id)) {
          seen.add(r.id);
          rest.push(r);
          if (recents.length + rest.length >= 14) break;
        }
      }
      return { hits: [...recents, ...rest], recentCount: recents.length, totalMatched: rows.length };
    }
    const scored = rows
      .map((r) => ({ r, score: matchRowSearch(r, q) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || (b.r.inf?.params_b || 0) - (a.r.inf?.params_b || 0));
    return { hits: scored.slice(0, 20).map((x) => x.r), recentCount: 0, totalMatched: scored.length };
  }, [query, rows, rowsById, recentRowIds]);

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
        // Avoid hijacking Enter when user tabbed to a button or link (e.g. "+ 담기")
        const activeEl = document.activeElement;
        const isInteractiveFocused =
          activeEl instanceof HTMLElement &&
          activeEl !== inputRef.current &&
          Boolean(activeEl.closest("button, a, select, textarea, [role='button']"));
        if (isInteractiveFocused) return;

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

  const isEmptyQuery = !query.trim();
  const hasQuickActions = Boolean(onNavigate || onToggleTheme || onQuickPreset);
  const activeHit = hits[activeIdx] || null;

  const openHitRow = (r: CatalogRow) => {
    if (r.inf?.runnable) {
      onOpenWorkbench(r);
    } else {
      onOpenInCatalog(r, query.trim() || undefined);
    }
    onClose();
  };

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

        {/* Empty-Query Quick Navigation · Theme · PC Preset Chip Bar */}
        {isEmptyQuery && hasQuickActions && (
          <div className="shrink-0 space-y-1.5 border-b border-[var(--border)] bg-[var(--surface2)]/45 px-4 py-2 text-2xs">
            <div className="font-bold text-[var(--muted)]">⚡ 빠른 이동 · 전환</div>
            <div className="flex flex-wrap items-center gap-1">
              {onNavigate &&
                QUICK_NAV_CHIPS.map((chip) => (
                  <button
                    key={chip.view}
                    type="button"
                    onClick={() => {
                      onNavigate(chip.view);
                      onClose();
                    }}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    {chip.label}
                  </button>
                ))}
              {onToggleTheme && (
                <button
                  type="button"
                  onClick={() => onToggleTheme()}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                >
                  🌓 테마 전환
                </button>
              )}
              {onQuickPreset &&
                QUICK_PRESET_IDS.map((pid) => {
                  const preset = HW_PRESET_BY_ID[pid];
                  if (!preset) return null;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => onQuickPreset(pid)}
                      className="rounded-md border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
                      title={`${preset.label} (${preset.sub}) 적용`}
                    >
                      🖥️ {preset.label}
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        <div ref={listRef} className="min-h-0 flex-1 divide-y divide-[var(--border)] overflow-y-auto">
          {hits.length === 0 ? (
            <div className="p-6 text-center text-sm text-[var(--muted)]">일치하는 항목이 없습니다.</div>
          ) : (
            hits.map((r, idx) => {
              const isAct = idx === activeIdx;
              const isSel = selected.has(r.id);
              const ev = evalMap?.get(r.id);
              const fitCls =
                ev?.status === "full" ? "b-ok" : ev?.status === "hybrid" ? "b-warn" : ev?.status === "over" ? "b-err" : "b-data";
              const showRecentHeader = isEmptyQuery && recentCount > 0 && idx === 0;
              const showSuggestHeader = isEmptyQuery && recentCount > 0 && idx === recentCount;

              return (
                <Fragment key={r.id}>
                  {showRecentHeader && (
                    <div className="bg-[var(--surface2)]/55 px-4 py-1 text-3xs font-bold text-[var(--muted)]">
                      🕒 최근 본 항목 ({recentCount})
                    </div>
                  )}
                  {showSuggestHeader && (
                    <div className="bg-[var(--surface2)]/55 px-4 py-1 text-3xs font-bold text-[var(--muted)]">
                      ✨ 주요 모델 바로가기
                    </div>
                  )}
                  <div
                    data-palette-idx={idx}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => openHitRow(r)}
                    className={`flex cursor-pointer flex-wrap items-center justify-between gap-2 border-l-2 px-4 py-2.5 transition ${
                      isAct
                        ? "border-l-[var(--accent)] bg-[var(--surface2)]"
                        : "border-l-transparent hover:bg-[var(--surface2)]"
                    }`}
                  >
                    <div className="min-w-[180px] flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold break-words">{r.model}</span>
                        <ModBadge mod={r.mod} />
                        {r.inf?.runnable && ev && <span className={`badge ${fitCls}`}>{ev.badge}</span>}
                        <span className="text-xs text-[var(--muted)]">{r.cat}</span>
                        {!r.inf?.runnable && (
                          <span className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-3xs text-[var(--muted)]">
                            {r.sheetLabel || r.sheetKey}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-[var(--muted)] tabular-nums">
                        {r.sub} ·{" "}
                        <span className="whitespace-nowrap">
                          원본{" "}
                          {r.orig_gb > 0 && r.orig_gb < 0.001
                            ? fmtCompactSize(r.orig_gb)
                            : `${fmtGB(r.orig_gb, r.sheetKey === "s4")} GB`}
                        </span>{" "}
                        · {r.link_txt}
                      </div>
                    </div>
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleSelect(r.id);
                        }}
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
                        onClick={(e) => {
                          e.stopPropagation();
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
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenWorkbench(r);
                              onClose();
                            }}
                            className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--on-accent)] hover:opacity-90"
                          >
                            🔬 분석
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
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
                </Fragment>
              );
            })
          )}
        </div>

        {activeHit && (
          <div
            data-palette-active-repo
            className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--border)] bg-[var(--surface2)]/90 px-4 py-2 text-2xs"
          >
            <div className="min-w-0 flex-1">
              <span className="mr-1.5 font-bold text-[var(--muted)]">선택 리포:</span>
              <span className="font-mono text-[var(--text)] break-all">{activeHit.link_txt}</span>
              <span className="ml-1.5 break-words [overflow-wrap:anywhere] text-[var(--muted)] tabular-nums">
                ({activeHit.prec} ·{" "}
                {activeHit.orig_gb > 0 && activeHit.orig_gb < 0.001
                  ? `${fmtCompactSize(activeHit.orig_gb)} (${fmtGB(activeHit.orig_gb, activeHit.sheetKey === "s4")} GB)`
                  : `${fmtGB(activeHit.orig_gb, activeHit.sheetKey === "s4")} GB`}{" "}
                · {activeHit.lic})
              </span>
            </div>
            <a
              href={activeHit.link_url}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 whitespace-nowrap font-semibold text-[var(--accent)] hover:underline"
            >
              {getHfLinkLabel(activeHit)}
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
