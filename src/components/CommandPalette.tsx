import React, { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { buildAtlasSubpageUrl } from "@core/archAtlas";
import { tMod, tPresetGroup, tSheet } from "@core/i18n";
import { fmtCompactSize, fmtGB, getHfLinkLabel, HW_PRESET_BY_ID, isHfSearchUrl, matchRowSearch } from "@core/presets";
import type { CatalogRow, EvalResult, Locale, SheetKey, TopView } from "@core/types";
import { useLocale } from "../i18n";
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

const QUICK_PRESET_IDS = ["rtx24", "rtx5090", "dgx_spark", "mac128"] as const;

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0,
  );
}

function localizedHfLinkLabel(row: CatalogRow, locale: Locale): string {
  if (locale === "ko") return getHfLinkLabel(row);
  if (isHfSearchUrl(row.link_url)) return "HF Search ↗";
  if (row.sheetKey === "s4" || row.link_url.includes("/datasets/")) return "Dataset Card ↗";
  return "Model Card ↗";
}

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
  const { locale, t } = useLocale();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  // Save previous focus on open, focus search input, and restore focus on close
  useEffect(() => {
    let focusTimer: number | null = null;
    if (open && !wasOpenRef.current) {
      prevFocusRef.current =
        typeof document !== "undefined" && document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setQuery("");
      setActiveIdx(0);
      focusTimer = window.setTimeout(() => inputRef.current?.focus(), 10);
    } else if (!open && wasOpenRef.current) {
      const prev = prevFocusRef.current;
      prevFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    }
    wasOpenRef.current = open;
    return () => {
      if (focusTimer !== null) window.clearTimeout(focusTimer);
    };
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
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !dialogRef.current.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(Math.max(0, hits.length - 1), i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && hits[activeIdx]) {
        // Avoid hijacking Enter when user tabbed to a button or link (e.g. "+ Add")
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

  const quickNavChips: ReadonlyArray<{ view: TopView; label: string }> = [
    { view: "summary", label: t("navSummary") },
    { view: "rec", label: t("navRec") },
    { view: "workbench", label: t("navWorkbench") },
    { view: "compare", label: t("navCompare") },
    { view: "orgs", label: t("navOrgs") },
    { view: "catalog", label: t("navCatalog") },
  ];

  const getFitBadgeLabel = (ev: EvalResult) => {
    if (locale === "ko") return ev.badge;
    if (ev.status === "full") return `🟢 ${t("fullVram")}`;
    if (ev.status === "hybrid") return `🟡 ${t("hybridOffload")}`;
    if (ev.status === "over") return `🔴 ${t("overSpec")}`;
    return ev.badge;
  };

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
      aria-label={locale === "en" ? "Quick Search" : "통합 빠른 검색"}
    >
      <div
        ref={dialogRef}
        className="flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <span className="text-sm text-[var(--muted)]" aria-hidden="true">
            🔍
          </span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("cmdPlaceholder")}
            role="combobox"
            aria-expanded={true}
            aria-controls="ark-cmd-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeHit ? `ark-cmd-opt-${activeIdx}` : undefined}
            aria-label={t("cmdPlaceholder")}
            className="min-w-0 w-full bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
          />
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded border border-[var(--border)] px-1.5 py-0.5 text-3xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
            aria-label={t("close")}
          >
            ESC
          </button>
        </div>

        {/* Empty-Query Quick Navigation · Theme · PC Preset Chip Bar */}
        {isEmptyQuery && hasQuickActions && (
          <div className="shrink-0 space-y-1.5 border-b border-[var(--border)] bg-[var(--surface2)]/45 px-4 py-2 text-2xs">
            <div className="flex flex-wrap items-center justify-between gap-1 font-bold text-[var(--muted)]">
              <span>{locale === "en" ? "⚡ Quick Jump · Switch" : "⚡ 빠른 이동 · 전환"}</span>
              {onQuickPreset && <span className="font-normal">{t("cmdSectionPresets")}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {onNavigate &&
                quickNavChips.map((chip) => (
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
              <a
                href={buildAtlasSubpageUrl(import.meta.env.BASE_URL || "/", { tab: "arch" }, locale, {
                  explicitLang: true,
                })}
                onClick={onClose}
                className="rounded-md border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
              >
                {locale === "en" ? "📐 Arch Atlas" : "📐 아키텍처·논문 도감"}
              </a>
              <a
                href={buildAtlasSubpageUrl(import.meta.env.BASE_URL || "/", { tab: "papers" }, locale, {
                  explicitLang: true,
                })}
                onClick={onClose}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
              >
                {locale === "en" ? "📚 Model Guides & Papers" : "📚 모델별 논문 가이드"}
              </a>
              {onToggleTheme && (
                <button
                  type="button"
                  onClick={() => onToggleTheme()}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                >
                  {locale === "en" ? "🌓 Toggle Theme" : "🌓 테마 전환"}
                </button>
              )}
              {onQuickPreset &&
                QUICK_PRESET_IDS.map((pid) => {
                  const preset = HW_PRESET_BY_ID[pid];
                  if (!preset) return null;
                  const grpLabel = tPresetGroup(preset.grp, locale);
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => onQuickPreset(pid)}
                      className="rounded-md border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
                      title={`${preset.label} (${grpLabel} · ${preset.sub}) — ${t("cmdApplyHw")}`}
                    >
                      🖥️ {preset.label}
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        <div
          id="ark-cmd-listbox"
          ref={listRef}
          role="listbox"
          aria-label={t("cmdSectionModels")}
          className="min-h-0 flex-1 divide-y divide-[var(--border)] overflow-y-auto"
        >
          {hits.length === 0 ? (
            <div className="p-6 text-center text-sm text-[var(--muted)]">{t("cmdEmpty")}</div>
          ) : (
            hits.map((r, idx) => {
              const isAct = idx === activeIdx;
              const isSel = selected.has(r.id);
              const ev = evalMap?.get(r.id);
              const fitCls =
                ev?.status === "full" ? "b-ok" : ev?.status === "hybrid" ? "b-warn" : ev?.status === "over" ? "b-err" : "b-data";
              const showRecentHeader = isEmptyQuery && recentCount > 0 && idx === 0;
              const showSuggestHeader = isEmptyQuery && recentCount > 0 && idx === recentCount;
              const sheetKey = (r.sheetKey || "s1") as SheetKey;

              return (
                <Fragment key={r.id}>
                  {showRecentHeader && (
                    <div className="bg-[var(--surface2)]/55 px-4 py-1 text-3xs font-bold text-[var(--muted)]">
                      {locale === "en" ? `🕒 Recently Viewed (${recentCount})` : `🕒 최근 본 항목 (${recentCount})`}
                    </div>
                  )}
                  {showSuggestHeader && (
                    <div className="bg-[var(--surface2)]/55 px-4 py-1 text-3xs font-bold text-[var(--muted)]">
                      ✨ {t("cmdSectionModels")}
                    </div>
                  )}
                  <div
                    id={`ark-cmd-opt-${idx}`}
                    role="option"
                    aria-selected={isAct}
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
                        {r.inf?.runnable && ev && <span className={`badge ${fitCls}`}>{getFitBadgeLabel(ev)}</span>}
                        <span className="text-xs text-[var(--muted)]">{r.cat}</span>
                        {!r.inf?.runnable && (
                          <span className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-3xs text-[var(--muted)]">
                            {tSheet(sheetKey, locale, "short")}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-[var(--muted)] tabular-nums">
                        {r.sub} ·{" "}
                        <span className="whitespace-nowrap">
                          {locale === "en" ? "Orig." : "원본"}{" "}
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
                        {locale === "en" ? (isSel ? "✅ Saved" : "+ Add") : isSel ? "✅ 담김" : "+ 담기"}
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
                        {locale === "en" ? t("cmdOpenCat") : "항목 열기"}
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
                            🔬 {t("cmdOpenWb")}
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
              <span className="mr-1.5 font-bold text-[var(--muted)]">
                {locale === "en" ? "Selected Repo:" : "선택 리포:"}
              </span>
              <span className="font-mono text-[var(--text)] break-all">{activeHit.link_txt}</span>
              <span className="ml-1.5 break-words [overflow-wrap:anywhere] text-[var(--muted)] tabular-nums">
                ({tMod(activeHit.mod, locale)} · {activeHit.prec} ·{" "}
                {activeHit.orig_gb > 0 && activeHit.orig_gb < 0.001
                  ? `${fmtCompactSize(activeHit.orig_gb)} (${fmtGB(activeHit.orig_gb, activeHit.sheetKey === "s4")} GB)`
                  : `${fmtGB(activeHit.orig_gb, activeHit.sheetKey === "s4")} GB`}{" "}
                · {activeHit.lic})
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              {activeHit.arch?.family && (
                <a
                  href={buildAtlasSubpageUrl(
                    import.meta.env.BASE_URL || "/",
                    { tab: "arch", familyId: activeHit.arch.family },
                    locale,
                    { explicitLang: true },
                  )}
                  onClick={onClose}
                  className="shrink-0 whitespace-nowrap font-semibold text-[var(--accent)] hover:underline"
                >
                  {locale === "en" ? "📐 2D Atlas ↗" : "📐 2D 도감 ↗"}
                </a>
              )}
              <a
                href={activeHit.link_url}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 whitespace-nowrap font-semibold text-[var(--accent)] hover:underline"
              >
                {localizedHfLinkLabel(activeHit, locale)}
              </a>
            </div>
          </div>
        )}

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--surface2)]/60 px-4 py-2 text-2xs text-[var(--muted)]">
          <span>
            {locale === "en"
              ? `${t("cmdEscHint")} · Shift+Enter add VS · Tab focus`
              : "↑↓ 이동 · Enter 열기 · Shift+Enter VS 추가 · Tab 이동 · Esc 닫기"}
          </span>
          {query.trim() && totalMatched > 0 && (
            <button
              type="button"
              onClick={() => {
                onSearchAllInCatalog(query.trim());
                onClose();
              }}
              className="font-bold text-[var(--accent)] hover:underline"
            >
              {locale === "en"
                ? `View all ${totalMatched} matches in Catalog →`
                : `전체 ${totalMatched}건 통합 카탈로그에서 보기 →`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
