import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from "@tanstack/react-table";
import { buildWorkbenchCommands } from "@core/commands";
import { bumpClipboardReq, claimClipboardReq, isLatestClipboardReq } from "@core/urlHistory";
import { resolveWorkbenchConfig } from "@core/engine";
import {
  getModSearchAliases,
  normalizeModFilter,
  tGateTag,
  tMod,
  tPgrp,
  tRole,
  tSheet,
  tSheetDesc,
} from "@core/i18n";
import { estimatePerformance } from "@core/perf";
import {
  calcNetSelectionPreview,
  fmtCompactSize,
  fmtGB,
  fmtTB,
  fmtTiB,
  getGatedKind,
  getHfLinkLabel,
  isCommercialTagLic,
  normalizeSearchKey,
} from "@core/presets";
import { compareRowsByLatest, formatReleaseBadge, normalizeReleaseKey } from "@core/recency";
import type { CatalogRow, CatalogScope, CatalogSheet, EvalResult, HwSpec, Modality, TaxonomyV3 } from "@core/types";
import { ModBadge, PrecBadge } from "@components/Badges";
import { useLocale } from "../i18n";

interface RowWithEval {
  row: CatalogRow;
  ev: EvalResult;
}

type ConditionFlag = "gated" | "commercial" | "unreleased" | "compound" | "aux_s1";

const ALL_CONDITION_FLAGS: readonly ConditionFlag[] = [
  "gated",
  "commercial",
  "unreleased",
  "compound",
  "aux_s1",
] as const;

function matchesCondition(r: CatalogRow, flag: ConditionFlag): boolean {
  if (flag === "gated") return getGatedKind(r.lic) !== null;
  if (flag === "commercial") return isCommercialTagLic(r.lic);
  if (flag === "unreleased") return r.p_grp === "unreleased";
  if (flag === "compound") return r.p_grp === "compound";
  return !r.inf?.runnable && r.sheetKey === "s1";
}

interface IndexedScopeRow {
  row: CatalogRow;
  modelLow: string;
  repoLow: string;
  modelNorm: string;
  repoNorm: string;
  metaLow: string;
  metaNorm: string;
  conds: Record<ConditionFlag, boolean>;
}

function buildIndexedRow(row: CatalogRow): IndexedScopeRow {
  const modelLow = row.model.toLowerCase();
  const repoLow = row.link_txt.toLowerCase();
  const metaLow = `${row.cat} ${row.sub} ${row.mod} ${tMod(row.mod, "en")} ${getModSearchAliases(row.mod)} ${tRole(row.inf?.role, "en")} ${row.inf?.role || ""} ${row.prec} ${tPgrp(row.p_grp, "en")} ${row.lic} ${row.arch?.family || ""} ${row.note}`.toLowerCase();
  return {
    row,
    modelLow,
    repoLow,
    modelNorm: normalizeSearchKey(modelLow),
    repoNorm: normalizeSearchKey(repoLow),
    metaLow,
    metaNorm: normalizeSearchKey(metaLow),
    conds: {
      gated: matchesCondition(row, "gated"),
      commercial: matchesCondition(row, "commercial"),
      unreleased: matchesCondition(row, "unreleased"),
      compound: matchesCondition(row, "compound"),
      aux_s1: matchesCondition(row, "aux_s1"),
    },
  };
}

function scoreIndexedRow(item: IndexedScopeRow, qLow: string, qNorm: string): number {
  if (!qLow) return 1;
  if (item.modelLow === qLow || item.repoLow === qLow) return 100;
  if (item.modelLow.includes(qLow) || item.repoLow.includes(qLow)) return 80;
  if (qNorm.length >= 2) {
    if (item.modelNorm === qNorm || item.repoNorm === qNorm) return 90;
    if (item.modelNorm.includes(qNorm) || item.repoNorm.includes(qNorm)) return 65;
  }
  if (item.metaLow.includes(qLow)) return 40;
  if (qNorm.length >= 2 && item.metaNorm.includes(qNorm)) return 30;
  return 0;
}

interface Props {
  scope: CatalogScope;
  sheets: CatalogSheet[];
  allRows: CatalogRow[];
  hw: HwSpec;
  taxonomy: TaxonomyV3;
  evalMap: Map<string, EvalResult>;
  selected: Set<string>;
  selGb: number;
  targetTb: number;
  initialQuery?: string;
  initialModFilter?: string;
  initialArchFilter?: string;
  initialArchFilters?: string[];
  focusRowId?: string | null;
  onClearFocusRow?: () => void;
  onFiltersChange?: (state: { query: string; mod: string; arches: string[] }) => void;
  onChangeScope: (scope: CatalogScope) => void;
  onToggleSelect: (id: string) => void;
  onSelectBatch: (ids: string[]) => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onAddCompare: (row: CatalogRow) => void;
  onNotify: (msg: string) => void;
}

const columnHelper = createColumnHelper<RowWithEval>();

export const CatalogSheetView: React.FC<Props> = ({
  scope,
  sheets,
  allRows,
  hw,
  taxonomy,
  evalMap,
  selected,
  selGb,
  targetTb,
  initialQuery = "",
  initialModFilter = "all",
  initialArchFilter = "all",
  initialArchFilters,
  focusRowId,
  onClearFocusRow,
  onFiltersChange,
  onChangeScope,
  onToggleSelect,
  onSelectBatch,
  onOpenWorkbench,
  onAddCompare,
  onNotify,
}) => {
  const { locale, t } = useLocale();
  const isEn = locale === "en";
  const mountedRef = useRef(true);
  const copyReqIdRef = useRef(0);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (isLatestClipboardReq(copyReqIdRef.current)) bumpClipboardReq();
      copyReqIdRef.current = 0;
    };
  }, []);

  const activeSheet = useMemo(() => (scope === "all" ? null : sheets.find((s) => s.key === scope) || null), [scope, sheets]);
  const scopeRows = useMemo(
    () => (activeSheet ? activeSheet.rows.map((r) => ({ ...r, sheetKey: activeSheet.key, sheetLabel: activeSheet.label })) : allRows),
    [activeSheet, allRows],
  );

  // Precompute normalized search & condition index once per scopeRows change
  const indexedRows = useMemo(() => scopeRows.map(buildIndexedRow), [scopeRows]);

  const mods = useMemo<Array<"all" | Modality>>(
    () => ["all", ...Array.from(new Set(scopeRows.map((r) => r.mod)))],
    [scopeRows],
  );
  const cats = useMemo<string[]>(() => ["all", ...Array.from(new Set(scopeRows.map((r) => r.cat)))], [scopeRows]);
  const archFamilies = useMemo<string[]>(() => {
    const fams = Array.from(new Set(scopeRows.map((r) => r.arch?.family).filter((x): x is string => Boolean(x))));
    return ["all", ...fams.sort()];
  }, [scopeRows]);

  const resolveSafeMod = useCallback(
    (raw: string | null | undefined): "all" | Modality => {
      const norm = normalizeModFilter(raw);
      return norm !== "all" && mods.includes(norm) ? norm : "all";
    },
    [mods],
  );

  const resolvedInitialArches = useMemo(() => {
    const raw =
      initialArchFilters && initialArchFilters.length > 0
        ? initialArchFilters
        : initialArchFilter && initialArchFilter !== "전체" && initialArchFilter !== "all"
          ? [initialArchFilter]
          : [];
    return Array.from(
      new Set(raw.map((s) => s.trim()).filter((s) => Boolean(s) && s !== "전체" && s !== "all")),
    );
  }, [initialArchFilters, initialArchFilter]);
  const resolvedInitialArchesKey = resolvedInitialArches.join(",");

  const CAT_PAGE_SIZE = 30;
  const initialSafeMod = resolveSafeMod(initialModFilter);
  const [search, setSearch] = useState(initialQuery);
  const [rowLimit, setRowLimit] = useState(CAT_PAGE_SIZE);
  const [showCondBar, setShowCondBar] = useState(false);
  const [modFilter, setModFilter] = useState<"all" | Modality>(() => initialSafeMod);
  const [catFilter, setCatFilter] = useState<string>("all");
  const [archFilters, setArchFilters] = useState<string[]>(() => resolvedInitialArches);
  const [unionExpanded, setUnionExpanded] = useState(false);
  const [condFlags, setCondFlags] = useState<Set<ConditionFlag>>(() => new Set());
  const [fitFilter, setFitFilter] = useState<"all" | "runnable" | "full" | "hybrid">("all");
  const [onlySelected, setOnlySelected] = useState(false);
  const [layoutMode, setLayoutMode] = useState<"auto" | "summary" | "table">("auto");
  const [expandedId, setExpandedId] = useState<string | null>(focusRowId || null);
  const [openBasePickerId, setOpenBasePickerId] = useState<string | null>(null);
  const [sorting, setSorting] = useState<SortingState>([{ id: "released", desc: true }]);

  const lastEmittedRef = useRef<{ query: string; mod: "all" | Modality; archesKey: string }>({
    query: initialQuery,
    mod: initialSafeMod,
    archesKey: resolvedInitialArchesKey,
  });
  const prevExternalRef = useRef({
    query: initialQuery,
    mod: initialModFilter,
    archesKey: resolvedInitialArchesKey,
  });

  const emitFilters = useCallback(
    (nextQuery: string, nextMod: "all" | Modality, nextArches: string[]) => {
      lastEmittedRef.current = {
        query: nextQuery,
        mod: nextMod,
        archesKey: nextArches.join(","),
      };
      onFiltersChange?.({ query: nextQuery, mod: nextMod, arches: nextArches });
    },
    [onFiltersChange],
  );

  // Sync external prop changes (same-scope CommandPalette re-search, Roadmap multi-family handoff, hash nav) without breaking typing
  useEffect(() => {
    if (prevExternalRef.current.query !== initialQuery) {
      prevExternalRef.current.query = initialQuery;
      if (initialQuery !== lastEmittedRef.current.query) {
        lastEmittedRef.current.query = initialQuery;
        setSearch(initialQuery);
      }
    }
  }, [initialQuery]);

  useEffect(() => {
    if (prevExternalRef.current.mod !== initialModFilter) {
      prevExternalRef.current.mod = initialModFilter;
      const safeMod = resolveSafeMod(initialModFilter);
      if (safeMod !== lastEmittedRef.current.mod) {
        lastEmittedRef.current.mod = safeMod;
        setModFilter(safeMod);
      }
    }
  }, [initialModFilter, resolveSafeMod]);

  useEffect(() => {
    if (prevExternalRef.current.archesKey !== resolvedInitialArchesKey) {
      prevExternalRef.current.archesKey = resolvedInitialArchesKey;
      if (resolvedInitialArchesKey !== lastEmittedRef.current.archesKey) {
        lastEmittedRef.current.archesKey = resolvedInitialArchesKey;
        setArchFilters(resolvedInitialArches);
        setUnionExpanded(false);
      }
    }
  }, [resolvedInitialArchesKey, resolvedInitialArches]);

  useEffect(() => {
    if (catFilter !== "all" && !cats.includes(catFilter)) {
      setCatFilter("all");
    }
  }, [cats, catFilter]);

  useEffect(() => {
    if (modFilter !== "all" && !mods.includes(modFilter)) {
      setModFilter("all");
      emitFilters(search, "all", archFilters);
    }
  }, [mods, modFilter, search, archFilters, emitFilters]);

  const handleSearchChange = (nextQuery: string) => {
    setSearch(nextQuery);
    emitFilters(nextQuery, modFilter, archFilters);
  };

  const handleModChange = (nextModRaw: string) => {
    const safeMod = resolveSafeMod(nextModRaw);
    setModFilter(safeMod);
    emitFilters(search, safeMod, archFilters);
  };

  const handleArchFiltersChange = (nextArches: string[]) => {
    const clean = Array.from(new Set(nextArches.filter((a) => Boolean(a) && a !== "전체" && a !== "all")));
    setArchFilters(clean);
    if (clean.length <= 1) setUnionExpanded(false);
    emitFilters(search, modFilter, clean);
  };

  const toggleCondFlag = (flag: ConditionFlag) => {
    setCondFlags((prev) => {
      const next = new Set(prev);
      if (next.has(flag)) next.delete(flag);
      else next.add(flag);
      return next;
    });
  };

  const toggleRowExpanded = useCallback((rowId: string) => {
    setExpandedId((cur) => (cur === rowId ? null : rowId));
  }, []);

  const handleExpandableContainerClick = useCallback(
    (e: React.MouseEvent<HTMLElement>, rowId: string) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("button, a, input, select, textarea, label, [data-cat-stop-toggle]")) return;
      if (typeof window !== "undefined" && window.getSelection?.()?.toString()) return;
      toggleRowExpanded(rowId);
    },
    [toggleRowExpanded],
  );

  const handleExpandableContainerKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>, rowId: string) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleRowExpanded(rowId);
      }
    },
    [toggleRowExpanded],
  );

  useEffect(() => {
    if (!focusRowId) return;
    setExpandedId(focusRowId);
    const timer = window.setTimeout(() => {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>(`[data-cat-row="${focusRowId}"]`));
      const visible = nodes.find((el) => el.offsetParent !== null) || nodes[0];
      visible?.scrollIntoView({ block: "center" });
    }, 60);
    const clearTimer = window.setTimeout(() => onClearFocusRow?.(), 3000);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(clearTimer);
    };
  }, [focusRowId, onClearFocusRow]);

  const isDs = scope === "s4";
  const isLora = scope === "s3";

  // Pre-index LoRA <-> Base Model relations from Sheet 3 `inf.bases`
  const rowsByModelName = useMemo(() => Object.fromEntries(allRows.map((r) => [r.model, r])), [allRows]);
  const lorasByBaseName = useMemo(() => {
    const map: Record<string, CatalogRow[]> = {};
    for (const r of allRows) {
      if (r.sheetKey !== "s3" || !r.inf?.bases?.length) continue;
      for (const b of r.inf.bases) {
        (map[b] ||= []).push(r);
      }
    }
    return map;
  }, [allRows]);

  const scopeSelectedCount = useMemo(() => {
    if (selected.size === 0) return 0;
    let cnt = 0;
    for (const r of scopeRows) {
      if (selected.has(r.id)) cnt++;
    }
    return cnt;
  }, [scopeRows, selected]);

  // Only pass `selected` into the filter pipeline when `onlySelected` is active (prevents 434-row refilter on every checkbox toggle)
  const selectedFilterSet = onlySelected ? selected : null;
  const archFilterSet = useMemo(() => new Set(archFilters), [archFilters]);
  const normalizedQuery = useMemo(() => {
    const qLow = search.trim().toLowerCase();
    return { qLow, qNorm: qLow ? normalizeSearchKey(qLow) : "" };
  }, [search]);

  const baseFilteredScored = useMemo<Array<{ item: IndexedScopeRow; score: number }>>(() => {
    const { qLow, qNorm } = normalizedQuery;
    const out: Array<{ item: IndexedScopeRow; score: number }> = [];
    for (const item of indexedRows) {
      const r = item.row;
      if (selectedFilterSet && !selectedFilterSet.has(r.id)) continue;
      if (modFilter !== "all" && r.mod !== modFilter) continue;
      if (catFilter !== "all" && r.cat !== catFilter) continue;
      if (archFilterSet.size > 0 && (!r.arch?.family || !archFilterSet.has(r.arch.family))) continue;
      if (fitFilter !== "all") {
        const ev = evalMap.get(r.id);
        if (fitFilter === "runnable" && ev?.status !== "full" && ev?.status !== "hybrid") continue;
        if (fitFilter === "full" && ev?.status !== "full") continue;
        if (fitFilter === "hybrid" && ev?.status !== "hybrid") continue;
      }
      const score = qLow ? scoreIndexedRow(item, qLow, qNorm) : 1;
      if (score === 0) continue;
      out.push({ item, score });
    }
    return out;
  }, [indexedRows, selectedFilterSet, modFilter, catFilter, archFilterSet, fitFilter, normalizedQuery, evalMap]);

  // Faceted condition counts: accurately reflect intersection with currently active condition pills
  const condCounts = useMemo(() => {
    const counts: Record<ConditionFlag, number> = {
      gated: 0,
      commercial: 0,
      unreleased: 0,
      compound: 0,
      aux_s1: 0,
    };
    const activeFlags = Array.from(condFlags);
    for (const { item } of baseFilteredScored) {
      const c = item.conds;
      if (activeFlags.length === 0) {
        if (c.gated) counts.gated++;
        if (c.commercial) counts.commercial++;
        if (c.unreleased) counts.unreleased++;
        if (c.compound) counts.compound++;
        if (c.aux_s1) counts.aux_s1++;
      } else {
        for (const flag of ALL_CONDITION_FLAGS) {
          if (!c[flag]) continue;
          let ok = true;
          for (const af of activeFlags) {
            if (af !== flag && !c[af]) {
              ok = false;
              break;
            }
          }
          if (ok) counts[flag]++;
        }
      }
    }
    return counts;
  }, [baseFilteredScored, condFlags]);

  const data = useMemo<RowWithEval[]>(() => {
    const activeFlags = Array.from(condFlags);
    const scored: Array<RowWithEval & { score: number }> = [];
    for (const { item, score } of baseFilteredScored) {
      if (activeFlags.length > 0 && !activeFlags.every((flag) => item.conds[flag])) continue;
      const ev = evalMap.get(item.row.id);
      if (!ev) continue;
      scored.push({ row: item.row, ev, score });
    }
    if (normalizedQuery.qLow) {
      scored.sort((a, b) => b.score - a.score);
    }
    return scored;
  }, [baseFilteredScored, condFlags, normalizedQuery.qLow, evalMap]);

  const totalFilteredGb = useMemo(() => data.reduce((s, x) => s + x.row.orig_gb, 0), [data]);
  const netPreview = useMemo(
    () =>
      calcNetSelectionPreview(
        selected,
        data.map((d) => d.row),
        selGb,
        targetTb,
      ),
    [selected, data, selGb, targetTb],
  );

  const releasedSortEntry = sorting.find((s) => s.id === "released");
  const isReleasedDesc = releasedSortEntry ? releasedSortEntry.desc : true;
  const hasReleasedSecondarySort = sorting.length > 1 && sorting[0]?.id === "released";

  const columns = useMemo(
    () => [
      columnHelper.display({
        id: "sel",
        header: () => (isEn ? "Add" : "담기"),
        cell: (info) => {
          const r = info.row.original.row;
          return (
            <div className="flex items-center gap-1">
              <input
                type="checkbox"
                aria-label={isEn ? `Select ${r.model} for basket` : `${r.model} 보관함 선택`}
                checked={selected.has(r.id)}
                onChange={() => onToggleSelect(r.id)}
              />
              <button
                type="button"
                onClick={() => toggleRowExpanded(r.id)}
                className="rounded px-1 text-2xs text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--text)]"
                aria-expanded={expandedId === r.id}
                aria-label={isEn ? `Toggle details for ${r.model}` : `${r.model} 상세 펼치기`}
                title={isEn ? "Expand note, CLI & linked LoRAs" : "비고·CLI·연결 LoRA 펼치기"}
              >
                {expandedId === r.id ? "▾" : "▸"}
              </button>
            </div>
          );
        },
      }),
      columnHelper.accessor((x) => `${x.row.sheetKey || "s1"}-${String(x.row.no).padStart(4, "0")}`, {
        id: "no",
        header: "#",
        cell: (info) => {
          const r = info.row.original.row;
          return (
            <span className="whitespace-nowrap font-mono text-[var(--muted)] tabular-nums">
              {scope === "all" ? `${(r.sheetKey || "s1").toUpperCase()}-${r.no}` : r.no}
            </span>
          );
        },
      }),
      columnHelper.accessor((x) => x.row.model, {
        id: "model",
        header: isEn ? "Model / Item" : "모델 / 항목명",
        cell: (info) => {
          const r = info.row.original.row;
          const relLoras = lorasByBaseName[r.model] || [];
          const roleEn = isEn && r.inf?.role ? tRole(r.inf.role, "en") : "";
          return (
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                {r.inf?.runnable ? (
                  <button
                    type="button"
                    onClick={() => onOpenWorkbench(r)}
                    className="text-left font-bold hover:text-[var(--accent)]"
                  >
                    {r.model}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleRowExpanded(r.id)}
                    aria-expanded={expandedId === r.id}
                    className="text-left font-bold hover:text-[var(--accent)]"
                  >
                    {r.model}
                  </button>
                )}
                <ModBadge mod={r.mod} />
                {relLoras.length > 0 && (
                  <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.2 text-3xs font-bold text-[var(--accent)]">
                    LoRA +{relLoras.length}
                  </span>
                )}
              </div>
              <div className="text-2xs text-[var(--muted)]">
                {roleEn ? `${roleEn} · ` : ""}
                {r.cat} · {r.sub} ·{" "}
                <a href={r.link_url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                  {r.link_txt} ↗
                </a>
              </div>
              {r.note && (
                <div className="ark-cat-note mt-0.5 truncate text-2xs text-[var(--muted)]" lang="ko" title={r.note}>
                  {r.note}
                </div>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor((x) => normalizeReleaseKey(x.row.released) || undefined, {
        id: "released",
        header: isEn ? "Released" : "출시",
        sortDescFirst: true,
        // Avoid @tanstack/table-core@8.21.3 string-mode sortUndefined non-antisymmetric bug on two undefineds
        sortUndefined: isReleasedDesc ? -1 : 1,
        sortingFn: (rowA, rowB) => {
          const a = rowA.original.row;
          const b = rowB.original.row;
          const ka = normalizeReleaseKey(a.released);
          const kb = normalizeReleaseKey(b.released);
          if (ka !== kb) return ka.localeCompare(kb);
          if (hasReleasedSecondarySort) return 0;
          const tie = compareRowsByLatest(a, b);
          return isReleasedDesc ? -tie : tie;
        },
        cell: (info) => {
          const rel = info.row.original.row.released;
          return (
            <span
              className="whitespace-nowrap font-mono text-2xs text-[var(--muted)] tabular-nums"
              title={rel || (isEn ? "Undated" : "출시일 미기재")}
            >
              {rel ? formatReleaseBadge(rel) : "—"}
            </span>
          );
        },
      }),
      columnHelper.accessor((x) => x.row.orig_gb, {
        id: "orig_gb",
        header: isEn ? "Orig GB" : "원본 GB",
        cell: (info) => {
          const val = info.getValue();
          const rowIsDs = info.row.original.row.sheetKey === "s4" || isDs;
          if (val > 0 && val < 0.001) {
            return (
              <div className="whitespace-nowrap font-mono tabular-nums" title={`${fmtGB(val, rowIsDs)} GB (${fmtCompactSize(val)})`}>
                <div className="font-bold">{fmtCompactSize(val)}</div>
                <div className="text-3xs text-[var(--muted)]">{fmtGB(val, rowIsDs)} GB</div>
              </div>
            );
          }
          return (
            <span className="whitespace-nowrap font-mono font-bold tabular-nums">
              {fmtGB(val, rowIsDs)}
            </span>
          );
        },
      }),
      columnHelper.accessor((x) => x.row.prec, {
        id: "prec",
        header: t("precision"),
        cell: (info) => (
          <div className="min-w-[72px] max-w-[11em]">
            <PrecBadge prec={info.row.original.row.prec} grp={info.row.original.row.p_grp} wrap />
          </div>
        ),
      }),
      columnHelper.accessor((x) => x.ev.rankScore, {
        id: "fit",
        header: isLora
          ? isEn
            ? "Compatible Base Models"
            : "호환 베이스 모델"
          : isEn
            ? "PC Fit"
            : "내 PC 적합도",
        cell: (info) => {
          const { row, ev } = info.row.original;
          if (row.sheetKey === "s3" && row.inf?.bases?.length) {
            return (
              <div className="flex flex-wrap gap-1">
                {row.inf.bases.slice(0, 2).map((bName) => {
                  const baseRow = rowsByModelName[bName];
                  return baseRow ? (
                    <button
                      key={bName}
                      type="button"
                      onClick={() => onOpenWorkbench(baseRow)}
                      className="rounded border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-3xs font-semibold hover:border-[var(--accent)]"
                    >
                      🔗 {bName}
                    </button>
                  ) : (
                    <span key={bName} className="text-2xs text-[var(--muted)]">{bName}</span>
                  );
                })}
                {row.inf.bases.length > 2 && (
                  <span className="text-3xs text-[var(--muted)]">+{row.inf.bases.length - 2}</span>
                )}
              </div>
            );
          }
          if (!row.inf?.runnable) {
            return (
              <span className="whitespace-nowrap text-2xs text-[var(--muted)]">
                {isEn ? "Aux / Data" : "보조/자료"}
              </span>
            );
          }
          return (
            <div className="min-w-[134px] max-w-[168px] break-keep">
              <div className="font-bold leading-snug">{ev.badge}</div>
              <div className="text-2xs text-[var(--muted)]">{ev.quant}</div>
            </div>
          );
        },
      }),
      columnHelper.accessor((x) => x.row.lic, {
        id: "lic",
        header: t("license"),
        cell: (info) => <span className="text-2xs break-words [overflow-wrap:anywhere]">{info.getValue()}</span>,
      }),
      columnHelper.display({
        id: "actions",
        header: isEn ? "Actions" : "작업",
        cell: (info) => {
          const r = info.row.original.row;
          if (r.sheetKey === "s3" && r.inf?.bases?.length) {
            const baseRows = r.inf.bases.map((n) => rowsByModelName[n]).filter((x): x is CatalogRow => Boolean(x));
            if (baseRows.length === 0) return null;
            if (baseRows.length > 1) {
              const isOpen = openBasePickerId === r.id;
              return (
                <button
                  type="button"
                  onClick={() => setOpenBasePickerId((cur) => (cur === r.id ? null : r.id))}
                  aria-expanded={isOpen}
                  className={`rounded-md border px-1.5 py-1 text-3xs font-bold whitespace-nowrap transition ${
                    isOpen
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                  }`}
                  title={
                    isEn
                      ? `Choose from ${baseRows.length} compatible base models to add together`
                      : `호환 베이스 ${baseRows.length}종 중 선택하여 함께 담기`
                  }
                >
                  {isEn ? `Pick Base (${baseRows.length}) ${isOpen ? "▴" : "▾"}` : `베이스 선택 (${baseRows.length}) ${isOpen ? "▴" : "▾"}`}
                </button>
              );
            }
            const pairPrev = calcNetSelectionPreview(selected, [r, baseRows[0]], selGb, targetTb);
            const gated = getGatedKind(baseRows[0].lic);
            return (
              <button
                type="button"
                disabled={pairPrev.newCount === 0}
                onClick={() => onSelectBatch(pairPrev.newIds)}
                className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-1 text-3xs font-bold hover:border-[var(--accent)] disabled:opacity-40 whitespace-nowrap"
                title={
                  isEn
                    ? `Add base (${baseRows[0].model}${gated ? ` · gated:${gated}` : ""}) + LoRA (+${fmtGB(pairPrev.addedGb)} GB)`
                    : `베이스(${baseRows[0].model}${gated ? ` · gated:${gated}` : ""}) + LoRA 함께 담기 (+${fmtGB(pairPrev.addedGb)} GB)`
                }
              >
                {pairPrev.newCount === 0 ? (isEn ? "✅ Added" : "✅ 담김") : isEn ? "+Base" : "+베이스"}
              </button>
            );
          }
          if (!r.inf?.runnable) return null;
          return (
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => onOpenWorkbench(r)}
                className="rounded-md bg-[var(--accent)] px-2 py-1 text-2xs font-bold text-[var(--on-accent)]"
                aria-label={isEn ? `Analyze ${r.model} in Workbench` : `${r.model} 워크벤치`}
              >
                🔬
              </button>
              <button
                type="button"
                onClick={() => onAddCompare(r)}
                className="rounded-md border border-[var(--border)] px-2 py-1 text-2xs font-bold"
                aria-label={isEn ? `Add ${r.model} to VS Compare` : `${r.model} VS 비교 추가`}
              >
                ⚖️
              </button>
            </div>
          );
        },
      }),
    ],
    [
      selected,
      expandedId,
      openBasePickerId,
      scope,
      isDs,
      isLora,
      isEn,
      isReleasedDesc,
      hasReleasedSecondarySort,
      t,
      lorasByBaseName,
      rowsByModelName,
      selGb,
      targetTb,
      toggleRowExpanded,
      onToggleSelect,
      onOpenWorkbench,
      onAddCompare,
      onSelectBatch,
    ],
  );

  const table = useReactTable({
    data,
    columns,
    getRowId: (x) => x.row.id,
    state: { sorting },
    onSortingChange: setSorting,
    enableSortingRemoval: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const tableRows = table.getRowModel().rows;
  const sortedFirst = tableRows[0]?.original || null;
  const activeExpanded = expandedId ? data.find((d) => d.row.id === expandedId) || null : null;
  const sideTarget = activeExpanded || sortedFirst;
  const sideTargetRow = sideTarget?.row || null;

  // Lazy CLI snippet synced to the active expanded row OR sorted first visible row (for ultrawide sticky panel)
  const detailCli = useMemo(() => {
    if (!sideTargetRow || !sideTargetRow.inf?.runnable) return null;
    const cfg = resolveWorkbenchConfig(
      sideTargetRow,
      hw,
      { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: null },
      taxonomy,
      locale,
    );
    if (!cfg) return null;
    const perf = estimatePerformance(sideTargetRow, cfg, taxonomy, locale);
    const cmds = buildWorkbenchCommands(sideTargetRow, cfg, perf, taxonomy, locale);
    return { rowId: sideTargetRow.id, cfg, cmd: cmds[0] || null };
  }, [sideTargetRow, hw, taxonomy, locale]);

  const currentSortKey = useMemo(() => {
    if (sorting.length > 1) return "custom";
    const first = sorting[0];
    if (!first) return "no-asc";
    if (first.id === "released") return first.desc ? "released-desc" : "released-asc";
    if (first.id === "orig_gb") return first.desc ? "orig_gb-desc" : "orig_gb-asc";
    if (first.id === "model") return first.desc ? "model-desc" : "model-asc";
    if (first.id === "no") return first.desc ? "no-desc" : "no-asc";
    return "custom";
  }, [sorting]);

  const handleSummarySortChange = (val: string) => {
    if (val === "released-desc") setSorting([{ id: "released", desc: true }]);
    else if (val === "released-asc") setSorting([{ id: "released", desc: false }]);
    else if (val === "orig_gb-desc") setSorting([{ id: "orig_gb", desc: true }]);
    else if (val === "orig_gb-asc") setSorting([{ id: "orig_gb", desc: false }]);
    else if (val === "model-asc") setSorting([{ id: "model", desc: false }]);
    else if (val === "model-desc") setSorting([{ id: "model", desc: true }]);
    else if (val === "no-desc") setSorting([{ id: "no", desc: true }]);
    else setSorting([{ id: "no", desc: false }]);
  };

  const dropdownArchOptions = useMemo(() => {
    if (archFilters.length === 1 && !archFamilies.includes(archFilters[0])) {
      return [...archFamilies, archFilters[0]];
    }
    return archFamilies;
  }, [archFamilies, archFilters]);

  const renderLoraBasePicker = (loraRow: CatalogRow, baseRows: CatalogRow[]) => {
    const loraAlready = selected.has(loraRow.id);
    return (
      <div
        data-cat-stop-toggle="true"
        className="space-y-2 rounded-lg border border-[var(--accent)]/50 bg-[var(--surface)] p-2.5 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-2xs">
            {isEn
              ? `🔗 Pick compatible base (${baseRows.length}) — ${loraRow.model}`
              : `🔗 호환 베이스 선택 (${baseRows.length}종) — ${loraRow.model}`}
          </strong>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={loraAlready}
              onClick={() => onSelectBatch([loraRow.id])}
              className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-3xs font-bold hover:border-[var(--accent)] disabled:opacity-45"
            >
              {loraAlready
                ? isEn
                  ? "✅ LoRA added"
                  : "✅ LoRA 담김"
                : isEn
                  ? `Add LoRA only (+${fmtGB(loraRow.orig_gb)}G)`
                  : `LoRA만 담기 (+${fmtGB(loraRow.orig_gb)}G)`}
            </button>
            <button
              type="button"
              onClick={() => setOpenBasePickerId(null)}
              className="rounded-md border border-[var(--border)] px-1.5 py-0.5 text-3xs text-[var(--muted)] hover:text-[var(--text)]"
              aria-label={isEn ? "Close base picker" : "베이스 선택 닫기"}
            >
              ✕
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {baseRows.map((br) => {
            const pairPrev = calcNetSelectionPreview(selected, [loraRow, br], selGb, targetTb);
            const gateTag = tGateTag(br.lic, locale).gate;
            const baseAlready = selected.has(br.id);
            return (
              <div
                key={br.id}
                className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-2xs"
              >
                <button
                  type="button"
                  onClick={() => onOpenWorkbench(br)}
                  className="font-semibold hover:text-[var(--accent)]"
                >
                  🔬 {br.model}
                </button>
                <span className="font-mono text-3xs text-[var(--muted)] tabular-nums">({fmtGB(br.orig_gb)}G)</span>
                {baseAlready && <span className="badge b-ok">{isEn ? "Base added" : "베이스 담김"}</span>}
                {gateTag && (
                  <span className="badge b-warn" title={br.lic}>
                    🔒 {gateTag}
                  </span>
                )}
                <button
                  type="button"
                  disabled={pairPrev.newCount === 0}
                  onClick={() => onSelectBatch(pairPrev.newIds)}
                  className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-3xs font-bold text-[var(--on-accent)] disabled:opacity-40 whitespace-nowrap tabular-nums"
                >
                  {pairPrev.newCount === 0
                    ? isEn
                      ? "✅ Added"
                      : "✅ 담김"
                    : isEn
                      ? `+Add pair (+${fmtGB(pairPrev.addedGb)}G)`
                      : `+함께 담기 (+${fmtGB(pairPrev.addedGb)}G)`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Unified Catalog Scope Switcher (All 434 + 4 Sheets) */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangeScope("all")}
              aria-pressed={scope === "all"}
              className={`rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums ${
                scope === "all"
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
              }`}
            >
              🌐 {t("all")} ({allRows.length})
            </button>
            {sheets.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => onChangeScope(s.key)}
                aria-pressed={scope === s.key}
                className={`rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums ${
                  scope === s.key
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                }`}
              >
                {s.icon} {tSheet(s.key, locale, "short")} ({s.rows.length})
              </button>
            ))}
          </div>

          {/* Calm Storage Bulk Action (Red warning only when basket is ALREADY over target; hypothetical preview stays neutral!) */}
          <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
            <button
              type="button"
              disabled={netPreview.newCount === 0}
              onClick={() => onSelectBatch(netPreview.newIds)}
              className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-40"
              title={
                netPreview.newCount > 0 && netPreview.afterBudget.isOver
                  ? isEn
                    ? `Adding all ${netPreview.newCount} would exceed target by ${Math.abs(netPreview.afterBudget.remainingTb).toFixed(2)} TB`
                    : `표시 ${netPreview.newCount}종을 모두 담으면 목표 용량을 ${Math.abs(netPreview.afterBudget.remainingTb).toFixed(2)} TB 초과합니다`
                  : undefined
              }
            >
              {data.length === 0
                ? isEn
                  ? "No items"
                  : "표시 항목 없음"
                : netPreview.newCount === 0
                  ? isEn
                    ? `All ${data.length} in basket`
                    : `표시 ${data.length}종 모두 담김`
                  : isEn
                    ? `Add ${netPreview.newCount} to Basket (+${fmtGB(netPreview.addedGb)} GB)`
                    : `필터 결과 ${netPreview.newCount}종 담기 (+${fmtGB(netPreview.addedGb)} GB)`}
            </button>
            <button
              type="button"
              onClick={() => setShowCondBar((v) => !v)}
              aria-expanded={showCondBar || condFlags.size > 0}
              className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-3xs font-bold ${
                condFlags.size > 0
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {isEn
                ? `Conditions${condFlags.size > 0 ? ` (${condFlags.size})` : ""} ${showCondBar ? "▲" : "▼"}`
                : `세부 조건${condFlags.size > 0 ? ` (${condFlags.size})` : ""} ${showCondBar ? "▲" : "▼"}`}
            </button>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)] tabular-nums">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <strong className="text-[var(--text)]">
              {activeSheet
                ? `${activeSheet.icon} ${tSheet(activeSheet.key, locale, "full")}`
                : t("catTitle")}
            </strong>
            <span className="whitespace-nowrap">
              {t("catShowingCount", { shown: data.length, total: scopeRows.length })}
            </span>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 break-words">
              {isEn ? "Original total" : "원본 합계"}{" "}
              <strong>
                {totalFilteredGb >= 1000
                  ? `${fmtTB(totalFilteredGb)} TB`
                  : totalFilteredGb > 0 && totalFilteredGb < 1
                    ? `${fmtCompactSize(totalFilteredGb)} (${fmtGB(totalFilteredGb, isDs)} GB)`
                    : `${fmtGB(totalFilteredGb, isDs)} GB`}
              </strong>
              {totalFilteredGb >= 100 && (
                <span className="ml-1 font-mono text-3xs text-[var(--muted)]">
                  (OS ≈ {fmtTiB(totalFilteredGb)} TiB)
                </span>
              )}
            </span>
            {netPreview.alreadyCount > 0 && (
              <span className="whitespace-nowrap">
                {isEn ? `(${netPreview.alreadyCount} already added)` : `(이미 담김 ${netPreview.alreadyCount}종)`}
              </span>
            )}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {activeSheet && <span className="text-2xs">{tSheetDesc(activeSheet.key, activeSheet.desc, locale)}</span>}
            <div
              className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-3xs font-bold"
              role="group"
              aria-label={isEn ? "Catalog layout mode" : "카탈로그 보기 형태"}
            >
              {(
                [
                  { id: "auto", label: isEn ? "Auto" : "자동" },
                  { id: "summary", label: isEn ? "Cards" : "요약 행" },
                  { id: "table", label: isEn ? "Table" : "표 보기" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setLayoutMode(m.id)}
                  aria-pressed={layoutMode === m.id}
                  className={`rounded-md px-2 py-0.5 transition ${
                    layoutMode === m.id
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:flex sm:min-w-0 sm:flex-wrap">
          <input
            type="search"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder={t("catSearchPlaceholder")}
            aria-label={t("catSearchPlaceholder")}
            className="col-span-2 min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:min-w-[240px] sm:w-auto sm:flex-1"
          />
          <select
            value={modFilter}
            onChange={(e) => handleModChange(e.target.value)}
            aria-label={t("modality")}
            className="min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 sm:w-auto sm:max-w-[180px]"
          >
            {mods.map((m) => (
              <option key={m} value={m}>
                {m === "all" ? t("catAllMods") : `${t("modality")}: ${tMod(m, locale)}`}
              </option>
            ))}
          </select>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            aria-label={t("category")}
            className="min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 sm:w-auto sm:max-w-[200px]"
          >
            {cats.map((c) => (
              <option key={c} value={c}>
                {c === "all" ? `${t("category")}: ${t("all")}` : `${t("category")}: ${c}`}
              </option>
            ))}
          </select>
          {(dropdownArchOptions.length > 1 || archFilters.length > 0) && (
            <select
              value={archFilters.length === 1 ? archFilters[0] : archFilters.length > 1 ? "__union__" : "all"}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "__union__") return;
                handleArchFiltersChange(v === "all" ? [] : [v]);
              }}
              aria-label={t("catArchFilter")}
              className="min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 sm:w-auto sm:max-w-[230px]"
            >
              {archFilters.length > 1 && (
                <option value="__union__">
                  {isEn
                    ? `Architecture: ${archFilters.length} roadmap families (union)`
                    : `아키텍처: 로드맵 ${archFilters.length}계열 (합집합)`}
                </option>
              )}
              {dropdownArchOptions.map((f) => (
                <option key={f} value={f}>
                  {isEn ? "Architecture" : "아키텍처"}:{" "}
                  {f === "all" ? t("all") : taxonomy.archFamilies[f]?.name || f}
                </option>
              ))}
            </select>
          )}
          {!isDs && !isLora && (
            <select
              value={fitFilter}
              onChange={(e) => setFitFilter(e.target.value as "all" | "runnable" | "full" | "hybrid")}
              aria-label={isEn ? "PC fit filter" : "PC 적합도 필터"}
              className="min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 sm:w-auto sm:max-w-[170px]"
            >
              <option value="all">{isEn ? `PC Fit: ${t("all")}` : `PC 적합도: ${t("all")}`}</option>
              <option value="runnable">{t("catOnlyRunnable")}</option>
              <option value="full">{t("recFitFull")}</option>
              <option value="hybrid">{t("recFitHybrid")}</option>
            </select>
          )}
          <button
            type="button"
            onClick={() => setOnlySelected((v) => !v)}
            aria-pressed={onlySelected}
            className={`col-span-2 rounded-lg border px-2.5 py-1.5 font-semibold transition sm:col-span-1 sm:w-auto ${
              onlySelected
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
            }`}
          >
            {onlySelected
              ? isEn
                ? `✅ ${t("catOnlySelected")} (${scopeSelectedCount})`
                : `✅ 체크만 (${scopeSelectedCount}종)`
              : isEn
                ? `${t("catOnlySelected")} (${scopeSelectedCount})`
                : `체크 항목만 (${scopeSelectedCount}종)`}
          </button>
        </div>

        {/* Multi-Family Roadmap Union Pill (>1 arch families) */}
        {archFilters.length > 1 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs">
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--accent)] bg-[var(--accent-soft)] px-2.5 py-0.5 font-bold text-[var(--accent)]">
              <button
                type="button"
                onClick={() => setUnionExpanded((v) => !v)}
                aria-expanded={unionExpanded}
                className="hover:underline"
                title={
                  isEn
                    ? "Click to show/hide individual architecture families"
                    : "클릭해 포함된 개별 아키텍처 계열 보기/접기"
                }
              >
                {isEn
                  ? `🗺️ ${archFilters.length} roadmap families ${unionExpanded ? "▴" : "▾"}`
                  : `🗺️ 로드맵 관련 ${archFilters.length}계열 ${unionExpanded ? "▴" : "▾"}`}
              </button>
              <button
                type="button"
                onClick={() => handleArchFiltersChange([])}
                aria-label={isEn ? "Clear roadmap family union filter" : "로드맵 계열 합집합 필터 해제"}
                className="ml-0.5 rounded px-1 hover:bg-[var(--accent)] hover:text-[var(--on-accent)]"
              >
                ×
              </button>
            </span>
            {unionExpanded &&
              archFilters.map((fam) => {
                const famName = taxonomy.archFamilies[fam]?.name || fam;
                return (
                  <span
                    key={fam}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 font-semibold text-[var(--text)]"
                  >
                    <span>{famName}</span>
                    <button
                      type="button"
                      onClick={() => handleArchFiltersChange(archFilters.filter((x) => x !== fam))}
                      aria-label={isEn ? `Remove ${famName} from filter` : `${famName} 필터에서 제거`}
                      className="text-[var(--muted)] hover:text-[var(--err)]"
                    >
                      ×
                    </button>
                  </span>
                );
              })}
          </div>
        )}

        {/* Collapsible Factual Condition Pill Strip (Access · License Tag · Precision/Source · Aux) */}
        {(showCondBar || condFlags.size > 0) && (
        <div
          className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs tabular-nums"
          role="group"
          aria-label={isEn ? "Condition filters" : "조건 필터"}
        >
          {(
            [
              {
                id: "gated" as const,
                label: isEn ? `Gated (${condCounts.gated})` : `게이트 표기 (${condCounts.gated})`,
              },
              {
                id: "commercial" as const,
                label: isEn
                  ? `License Tag (Apache/MIT/BSD/CC-BY) (${condCounts.commercial})`
                  : `개방형 라이선스 태그(Apache/MIT/BSD/CC-BY) (${condCounts.commercial})`,
              },
              {
                id: "unreleased" as const,
                label: `${tPgrp("unreleased", locale)} (${condCounts.unreleased})`,
              },
              {
                id: "compound" as const,
                label: `${tPgrp("compound", locale)} (${condCounts.compound})`,
              },
              {
                id: "aux_s1" as const,
                label: isEn ? `Aux items only (${condCounts.aux_s1})` : `보조 항목만 (${condCounts.aux_s1})`,
              },
            ] as const
          ).map((pill) => {
            const active = condFlags.has(pill.id);
            const count = condCounts[pill.id];
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => toggleCondFlag(pill.id)}
                aria-pressed={active}
                disabled={!active && count === 0}
                className={`rounded-full border px-2 py-0.5 font-semibold transition ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-45"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
          {condFlags.size > 0 && (
            <button
              type="button"
              onClick={() => setCondFlags(new Set())}
              className="rounded-full border border-[var(--border)] px-2 py-0.5 font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
            >
              {isEn ? "Clear conditions ×" : "조건 해제 ×"}
            </button>
          )}
        </div>
        )}
      </div>

      {/* Container-Responsive Catalog Scope: Summary Rows (<56em) + Full 8-Column Table (>=56em) */}
      <div className="ark-catalog-scope">
        {(() => {
          const visibleColCount = table.getVisibleLeafColumns().length;
          const resetFilters = () => {
            setSearch("");
            setModFilter("all");
            setCatFilter("all");
            setArchFilters([]);
            setUnionExpanded(false);
            setCondFlags(new Set());
            setFitFilter("all");
            setOnlySelected(false);
            emitFilters("", "all", []);
          };

          const renderExpandedContent = (row: CatalogRow, ev: EvalResult, relLoras: CatalogRow[], baseRows: CatalogRow[]) => {
            const rowIsDs = row.sheetKey === "s4";
            const cliMatch = detailCli && detailCli.rowId === row.id && detailCli.cmd ? detailCli : null;
            const sheetTitle = row.sheetKey ? tSheet(row.sheetKey, locale, "full") : row.sheetLabel || "";
            const roleLabel = row.inf?.role ? tRole(row.inf.role, locale) : "";
            return (
              <div className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong>{row.model}</strong>
                    {roleLabel && (
                      <span className="rounded bg-[var(--surface2)] px-1.5 py-0.5 text-3xs font-semibold text-[var(--muted)]">
                        {roleLabel}
                      </span>
                    )}
                    <span className="text-[var(--muted)]">
                      ({sheetTitle} ·{" "}
                      <span className="whitespace-nowrap">
                        {isEn ? "Orig" : "원본"}{" "}
                        {row.orig_gb > 0 && row.orig_gb < 0.001
                          ? `${fmtCompactSize(row.orig_gb)} (${fmtGB(row.orig_gb, rowIsDs)} GB)`
                          : `${fmtGB(row.orig_gb, rowIsDs)} GB`}
                      </span>{" "}
                      · {row.lic})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <a
                      href={row.link_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold text-[var(--accent)] hover:underline"
                    >
                      {getHfLinkLabel(row, locale)}
                    </a>
                    {row.inf?.runnable && (
                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(row)}
                        className="rounded-md bg-[var(--accent)] px-2 py-0.5 font-bold text-[var(--on-accent)]"
                      >
                        {isEn ? "🔬 Deep Workbench Analysis" : "🔬 워크벤치 심층 분석"}
                      </button>
                    )}
                  </div>
                </div>

                {row.note && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 leading-relaxed text-[var(--text)]">
                    {isEn && (
                      <div className="mb-1 text-3xs font-semibold text-[var(--muted)]">
                        📝 Curation Note (Korean source)
                      </div>
                    )}
                    <p lang="ko" className="m-0">
                      {row.note}
                    </p>
                  </div>
                )}

                {row.inf?.runnable && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
                    <div>
                      <span className="font-bold">{isEn ? "My PC Summary:" : "내 PC 요약:"}</span> {ev.badge} · {ev.quant} ·{" "}
                      {ev.eng.primary} · VRAM {ev.vramNeed.toFixed(1)}G
                      {ev.ramNeed > 0 ? ` + RAM ${ev.ramNeed.toFixed(1)}G` : ""}
                    </div>
                    {cliMatch?.cmd && (
                      <button
                        type="button"
                        onClick={() => {
                          const isDl = cliMatch.cmd!.kind === "download";
                          const reqId = claimClipboardReq();
                          copyReqIdRef.current = reqId;
                          navigator.clipboard?.writeText(cliMatch.cmd!.code).then(
                            () => {
                              if (!mountedRef.current || reqId !== copyReqIdRef.current || !isLatestClipboardReq(reqId)) return;
                              onNotify(
                                isEn
                                  ? isDl
                                    ? `Copied download guide for '${row.model}'!`
                                    : `Copied run CLI for '${row.model}'!`
                                  : isDl
                                    ? `'${row.model}' 다운로드 안내를 복사했습니다!`
                                    : `'${row.model}' 실행 CLI를 복사했습니다!`,
                              );
                            },
                            () => {
                              if (!mountedRef.current || reqId !== copyReqIdRef.current || !isLatestClipboardReq(reqId)) return;
                              onNotify(isEn ? "Failed to copy to clipboard." : "복사에 실패했습니다.");
                            },
                          );
                        }}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 font-semibold hover:border-[var(--accent)]"
                      >
                        {cliMatch.cmd.kind === "download"
                          ? isEn
                            ? "📋 Copy Download Guide"
                            : "📋 다운로드 안내 복사"
                          : isEn
                            ? "📋 Quick Copy CLI"
                            : "📋 빠른 CLI 복사"}{" "}
                        ({cliMatch.cmd.name.replace(/^[^:]+:\s*/, "")})
                      </button>
                    )}
                  </div>
                )}

                {relLoras.length > 0 && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
                    <div className="mb-1.5 font-bold">
                      {isEn
                        ? `🧩 Linked LoRAs / Adapters (${relLoras.length})`
                        : `🧩 연결된 LoRA / 어댑터 (${relLoras.length}종)`}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {relLoras.map((lr) => {
                        const prev = calcNetSelectionPreview(selected, [row, lr], selGb, targetTb);
                        return (
                          <div
                            key={lr.id}
                            className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1"
                          >
                            <span className="font-semibold">{lr.model}</span>
                            <span className="font-mono text-2xs text-[var(--muted)]">({fmtGB(lr.orig_gb)}G)</span>
                            <button
                              type="button"
                              disabled={prev.newCount === 0}
                              onClick={() => onSelectBatch(prev.newIds)}
                              className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-3xs font-bold text-[var(--on-accent)] disabled:opacity-40"
                            >
                              {prev.newCount === 0
                                ? isEn
                                  ? "Added"
                                  : "담김"
                                : isEn
                                  ? `+Add pair (+${fmtGB(prev.addedGb)}G)`
                                  : `+함께 담기 (+${fmtGB(prev.addedGb)}G)`}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {baseRows.length > 0 && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
                    <div className="mb-1.5 font-bold">
                      {isEn
                        ? `🔗 Compatible Base Models (${baseRows.length})`
                        : `🔗 호환 베이스 모델 (${baseRows.length}종)`}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {baseRows.map((br) => {
                        const prev = calcNetSelectionPreview(selected, [row, br], selGb, targetTb);
                        const gateTag = tGateTag(br.lic, locale).gate;
                        return (
                          <div
                            key={br.id}
                            className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1"
                          >
                            <button
                              type="button"
                              onClick={() => onOpenWorkbench(br)}
                              className="font-semibold hover:text-[var(--accent)]"
                            >
                              🔬 {br.model}
                            </button>
                            <span className="font-mono text-2xs text-[var(--muted)]">({fmtGB(br.orig_gb)}G)</span>
                            {gateTag && (
                              <span className="badge b-warn" title={br.lic}>
                                🔒 {gateTag}
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={prev.newCount === 0}
                              onClick={() => onSelectBatch(prev.newIds)}
                              className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-3xs font-bold text-[var(--on-accent)] disabled:opacity-40"
                            >
                              {prev.newCount === 0
                                ? isEn
                                  ? "Added"
                                  : "담김"
                                : isEn
                                  ? `+Add pair (+${fmtGB(prev.addedGb)}G)`
                                  : `+함께 담기 (+${fmtGB(prev.addedGb)}G)`}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {isEn && row.note && (
                  <p className="text-3xs text-[var(--muted)]">{t("bpEnNoteNotice")}</p>
                )}
              </div>
            );
          };

          const showSummaryDom = layoutMode !== "table";
          const showTableDom = layoutMode !== "summary";
          const summaryCls = layoutMode === "summary" ? "block" : "ark-cat-summary-auto";
          const tableCls = layoutMode === "table" ? "block" : "ark-cat-table-auto";
          const effectiveLimit = focusRowId ? Math.max(rowLimit, tableRows.length) : rowLimit;
          const visibleTableRows = tableRows.slice(0, effectiveLimit);
          const hasMoreRows = tableRows.length > visibleTableRows.length;

          return (
            <>
              {/* Condition-Preserving Responsive Summary Rows (preserves full license, capacity unit, precision, PC fit, >=24px targets) */}
              {showSummaryDom && (
                <div className={`${summaryCls} space-y-2`} data-testid="catalog-summary-list">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-2xs">
                    <span className="font-semibold text-[var(--muted)] tabular-nums">
                      {isEn ? `Showing ${tableRows.length}` : `표시 ${tableRows.length}종`}
                    </span>
                    <label className="flex min-w-0 items-center gap-1.5 text-[var(--muted)]">
                      <span className="shrink-0">{isEn ? "Sort" : "정렬"}</span>
                      <select
                        value={currentSortKey}
                        onChange={(e) => handleSummarySortChange(e.target.value)}
                        aria-label={isEn ? "Catalog sort order" : "카탈로그 정렬 기준"}
                        className="min-w-0 max-w-full rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 font-semibold text-[var(--text)]"
                      >
                        <option value="released-desc">{t("recSortLatest")}</option>
                        <option value="released-asc">{isEn ? "Oldest Release" : "오래된 출시순"}</option>
                        <option value="no-asc">{isEn ? "By #" : "번호순"}</option>
                        <option value="no-desc">{isEn ? "By # (Desc)" : "번호 역순"}</option>
                        <option value="orig_gb-desc">{t("recSortOrigDesc")}</option>
                        <option value="orig_gb-asc">{t("recSortOrigAsc")}</option>
                        <option value="model-asc">{isEn ? "Model Name" : "모델명순"}</option>
                        <option value="model-desc">{isEn ? "Model Name (Z–A)" : "모델명 역순"}</option>
                        {currentSortKey === "custom" && (
                          <option value="custom" disabled>
                            {isEn ? "Custom Column Sort" : "열 헤더 정렬 적용됨"}
                          </option>
                        )}
                      </select>
                    </label>
                  </div>

                  {tableRows.length === 0 ? (
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--muted)]">
                      <p>{t("noResults")}</p>
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                      >
                        {t("catClearFilters")}
                      </button>
                    </div>
                  ) : (
                    visibleTableRows.map((tr) => {
                      const { row, ev } = tr.original;
                      const isExp = expandedId === row.id;
                      const isFocus = focusRowId === row.id;
                      const isPickerOpen = openBasePickerId === row.id;
                      const rowIsDs = row.sheetKey === "s4" || isDs;
                      const relLoras = lorasByBaseName[row.model] || [];
                      const baseRows = (row.inf?.bases || [])
                        .map((n) => rowsByModelName[n])
                        .filter((x): x is CatalogRow => Boolean(x));
                      const roleEn = isEn && row.inf?.role ? tRole(row.inf.role, "en") : "";

                      return (
                        <article
                          key={`sum-${tr.id}`}
                          data-cat-row={row.id}
                          data-summary-row={row.id}
                          tabIndex={0}
                          aria-expanded={isExp}
                          onClick={(e) => handleExpandableContainerClick(e, row.id)}
                          onKeyDown={(e) => handleExpandableContainerKeyDown(e, row.id)}
                          className={`cursor-pointer rounded-xl border px-2.5 py-2 text-xs transition focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                            isFocus
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
                              : isExp
                                ? "border-[var(--accent)]/60 bg-[var(--surface)]"
                                : "border-[var(--border)] bg-[var(--surface)]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 flex-1 items-start gap-2">
                              <input
                                type="checkbox"
                                aria-label={isEn ? `Select ${row.model} for basket` : `${row.model} 보관함 선택`}
                                checked={selected.has(row.id)}
                                onChange={() => onToggleSelect(row.id)}
                                className="mt-0.5 h-5 w-5 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="font-mono text-3xs text-[var(--muted)] tabular-nums">
                                    {scope === "all" ? `${(row.sheetKey || "s1").toUpperCase()}-${row.no}` : `#${row.no}`}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => (row.inf?.runnable ? onOpenWorkbench(row) : toggleRowExpanded(row.id))}
                                    className="min-h-[24px] text-left font-bold break-words [overflow-wrap:anywhere] hover:text-[var(--accent)]"
                                  >
                                    {row.model}
                                  </button>
                                  <ModBadge mod={row.mod} />
                                  {row.released && (
                                    <span
                                      className="rounded border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.2 font-mono text-3xs font-semibold text-[var(--muted)] tabular-nums"
                                      title={isEn ? `Released ${row.released}` : `출시 ${row.released}`}
                                    >
                                      {formatReleaseBadge(row.released)}
                                    </span>
                                  )}
                                  {relLoras.length > 0 && (
                                    <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-3xs font-bold text-[var(--accent)]">
                                      LoRA +{relLoras.length}
                                    </span>
                                  )}
                                </div>
                                <div className="truncate text-2xs text-[var(--muted)]">
                                  {roleEn ? `${roleEn} · ` : ""}
                                  {row.cat} · {row.sub}
                                </div>
                                <div className="mt-0.5 text-2xs">
                                  <a
                                    href={row.link_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono text-[var(--accent)] break-all hover:underline"
                                  >
                                    {row.link_txt} ↗
                                  </a>
                                </div>
                              </div>
                            </div>
                            <span
                              className="shrink-0 whitespace-nowrap rounded-md bg-[var(--surface2)] px-1.5 py-0.5 text-right font-mono text-2xs font-bold tabular-nums"
                              title={row.orig_gb > 0 && row.orig_gb < 0.001 ? `${fmtGB(row.orig_gb, rowIsDs)} GB` : undefined}
                            >
                              {row.orig_gb > 0 && row.orig_gb < 0.001 ? (
                                <>
                                  {fmtCompactSize(row.orig_gb)}{" "}
                                  <span className="font-normal text-[var(--muted)]">({fmtGB(row.orig_gb, rowIsDs)}G)</span>
                                </>
                              ) : (
                                `${fmtGB(row.orig_gb, rowIsDs)} GB`
                              )}
                            </span>
                          </div>

                          {/* Preserved Essential Conditions: Precision + Fit/Bases + Full Unabbreviated License */}
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[var(--border)]/60 pt-1.5">
                            <PrecBadge prec={row.prec} grp={row.p_grp} wrap />
                            {row.sheetKey === "s3" && row.inf?.bases?.length ? (
                              <span className="text-2xs text-[var(--muted)] break-words">
                                {isEn ? "Base:" : "베이스:"} {row.inf.bases.slice(0, 2).join(", ")}
                                {row.inf.bases.length > 2 ? ` +${row.inf.bases.length - 2}` : ""}
                              </span>
                            ) : row.inf?.runnable ? (
                              <span className="text-2xs font-semibold text-[var(--text)]">
                                {ev.badge} <span className="font-normal text-[var(--muted)]">· {ev.quant}</span>
                              </span>
                            ) : (
                              <span className="text-2xs text-[var(--muted)]">
                                {isEn ? "Aux / Data" : "보조/자료"}
                              </span>
                            )}
                            <span className="text-2xs text-[var(--muted)] break-words [overflow-wrap:anywhere]">
                              <span className="font-semibold text-[var(--text)]">{t("license")}:</span> {row.lic}
                            </span>
                          </div>

                          {row.note && !isExp && (
                            <div className="mt-1 truncate text-2xs text-[var(--muted)]" lang="ko" title={row.note}>
                              {row.note}
                            </div>
                          )}

                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border)]/50 pt-1.5">
                            <button
                              type="button"
                              onClick={() => toggleRowExpanded(row.id)}
                              aria-expanded={isExp}
                              className="min-h-[26px] rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold hover:border-[var(--accent)]"
                            >
                              {isExp
                                ? isEn
                                  ? "▴ Collapse"
                                  : "▴ 상세 접기"
                                : row.sheetKey === "s4"
                                  ? isEn
                                    ? "▾ Note · Source"
                                    : "▾ 비고·출처"
                                  : isEn
                                    ? "▾ Note · CLI"
                                    : "▾ 비고·CLI"}
                            </button>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {row.sheetKey === "s3" && baseRows.length === 1 && (() => {
                                const pairPrev = calcNetSelectionPreview(selected, [row, baseRows[0]], selGb, targetTb);
                                return (
                                  <button
                                    type="button"
                                    disabled={pairPrev.newCount === 0}
                                    onClick={() => onSelectBatch(pairPrev.newIds)}
                                    className="min-h-[26px] rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-bold hover:border-[var(--accent)] disabled:opacity-40 tabular-nums"
                                  >
                                    {pairPrev.newCount === 0
                                      ? isEn
                                        ? "✅ Added"
                                        : "✅ 담김"
                                      : isEn
                                        ? `+Base (+${fmtGB(pairPrev.addedGb)}G)`
                                        : `+베이스 (+${fmtGB(pairPrev.addedGb)}G)`}
                                  </button>
                                );
                              })()}
                              {row.sheetKey === "s3" && baseRows.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setOpenBasePickerId((cur) => (cur === row.id ? null : row.id))}
                                  aria-expanded={isPickerOpen}
                                  className={`min-h-[26px] rounded-md border px-2 py-0.5 text-2xs font-bold transition ${
                                    isPickerOpen
                                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                                      : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                                  }`}
                                >
                                  {isEn
                                    ? `Pick Base (${baseRows.length}) ${isPickerOpen ? "▴" : "▾"}`
                                    : `베이스 선택 (${baseRows.length}) ${isPickerOpen ? "▴" : "▾"}`}
                                </button>
                              )}
                              {row.inf?.runnable && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onOpenWorkbench(row)}
                                    className="min-h-[26px] rounded-md bg-[var(--accent)] px-2.5 py-0.5 text-2xs font-bold text-[var(--on-accent)]"
                                  >
                                    {isEn ? "🔬 Analyze" : "🔬 분석"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onAddCompare(row)}
                                    className="min-h-[26px] rounded-md border border-[var(--border)] px-2 py-0.5 text-2xs font-bold"
                                  >
                                    ⚖️ VS
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {isPickerOpen && baseRows.length > 1 && (
                            <div className="mt-2">{renderLoraBasePicker(row, baseRows)}</div>
                          )}

                          {isExp && (
                            <div data-cat-stop-toggle="true" className="mt-2 border-t border-[var(--border)] pt-2">
                              {renderExpandedContent(row, ev, relLoras, baseRows)}
                            </div>
                          )}
                        </article>
                      );
                    })
                  )}
                </div>
              )}

              {/* Interactive Full 8-Column Table + v3.3 Ultrawide Sticky Detail Panel (active only in wide/auto >=96em) */}
              {showTableDom &&
                (() => {
                  const sideLoras = sideTarget ? lorasByBaseName[sideTarget.row.model] || [] : [];
                  const sideBases = sideTarget
                    ? (sideTarget.row.inf?.bases || [])
                        .map((n) => rowsByModelName[n])
                        .filter((x): x is CatalogRow => Boolean(x))
                    : [];

                  return (
                    <div className={`${tableCls} ark-cat-split`}>
                      <div className="min-w-0 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                        <table className="ark-table w-full border-collapse text-left text-xs">
                          <thead>
                            {table.getHeaderGroups().map((hg) => (
                              <tr key={hg.id} className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                                {hg.headers.map((h) => {
                                  const canSort = h.column.getCanSort();
                                  const sortDir = h.column.getIsSorted();
                                  return (
                                    <th
                                      key={h.id}
                                      scope="col"
                                      aria-sort={
                                        canSort
                                          ? sortDir === "asc"
                                            ? "ascending"
                                            : sortDir === "desc"
                                              ? "descending"
                                              : "none"
                                          : undefined
                                      }
                                      className="whitespace-nowrap p-2.5 select-none"
                                    >
                                      {canSort ? (
                                        <button
                                          type="button"
                                          onClick={h.column.getToggleSortingHandler()}
                                          className="inline-flex items-center gap-1 rounded px-0.5 text-left font-bold text-inherit hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                                        >
                                          <span>{flexRender(h.column.columnDef.header, h.getContext())}</span>
                                          {sortDir && (
                                            <span aria-hidden="true" className="text-3xs">
                                              {sortDir === "asc" ? "▲" : "▼"}
                                            </span>
                                          )}
                                        </button>
                                      ) : (
                                        flexRender(h.column.columnDef.header, h.getContext())
                                      )}
                                    </th>
                                  );
                                })}
                              </tr>
                            ))}
                          </thead>
                          <tbody className="divide-y divide-[var(--border)]">
                            {tableRows.length === 0 ? (
                              <tr>
                                <td colSpan={visibleColCount} className="p-8 text-center text-xs text-[var(--muted)]">
                                  <p>{t("noResults")}</p>
                                  <button
                                    type="button"
                                    onClick={resetFilters}
                                    className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                                  >
                                    {t("catClearFilters")}
                                  </button>
                                </td>
                              </tr>
                            ) : (
                              visibleTableRows.map((tr) => {
                                const { row, ev } = tr.original;
                                const isExp = expandedId === row.id;
                                const isFocus = focusRowId === row.id;
                                const isPickerOpen = openBasePickerId === row.id;
                                const relLoras = lorasByBaseName[row.model] || [];
                                const baseRows = (row.inf?.bases || [])
                                  .map((n) => rowsByModelName[n])
                                  .filter((x): x is CatalogRow => Boolean(x));

                                return (
                                  <Fragment key={tr.id}>
                                    <tr
                                      id={`cat-row-${row.id}`}
                                      data-cat-row={row.id}
                                      tabIndex={0}
                                      aria-expanded={isExp}
                                      onClick={(e) => handleExpandableContainerClick(e, row.id)}
                                      onKeyDown={(e) => handleExpandableContainerKeyDown(e, row.id)}
                                      className={`cursor-pointer transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)] ${
                                        isFocus
                                          ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
                                          : isExp
                                            ? "bg-[var(--surface2)]/80"
                                            : "hover:bg-[var(--surface2)]"
                                      }`}
                                    >
                                      {tr.getVisibleCells().map((cell) => (
                                        <td key={cell.id} className="p-2.5 align-top">
                                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                        </td>
                                      ))}
                                    </tr>

                                    {isPickerOpen && baseRows.length > 1 && (
                                      <tr className="bg-[var(--surface2)]/50">
                                        <td colSpan={visibleColCount} className="p-2.5">
                                          <div className="ark-cat-inline-inner">
                                            {renderLoraBasePicker(row, baseRows)}
                                          </div>
                                        </td>
                                      </tr>
                                    )}

                                    {isExp && (
                                      <tr className="ark-cat-inline-exp bg-[var(--surface2)]/40">
                                        <td colSpan={visibleColCount} className="p-3">
                                          <div className="ark-cat-inline-inner">
                                            {renderExpandedContent(row, ev, relLoras, baseRows)}
                                          </div>
                                        </td>
                                      </tr>
                                    )}
                                  </Fragment>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>

                      {/* Ultrawide Sticky Side Detail Panel (zero impact on focused/<=1280px) */}
                      {sideTarget && (
                        <aside
                          className="ark-cat-side-panel rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm"
                          aria-label={isEn ? "Selected item detail panel" : "선택 항목 상세 패널"}
                          aria-live="polite"
                        >
                          <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2 text-2xs text-[var(--muted)]">
                            <span className="font-bold text-[var(--text)]">
                              {isEn ? "📌 Ultrawide Detail Panel" : "📌 초광폭 상세 패널"}
                            </span>
                            <span>{isEn ? "Click row or ▸ to switch" : "행 또는 ▸ 클릭으로 전환"}</span>
                          </div>
                          {renderExpandedContent(sideTarget.row, sideTarget.ev, sideLoras, sideBases)}
                        </aside>
                      )}
                    </div>
                  );
                })()}

              {/* Progressive Pagination Controls (Preserves Ctrl+F via 'Show All' option!) */}
              {hasMoreRows && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
                  <span className="text-[var(--muted)] tabular-nums">
                    {isEn
                      ? `Showing ${visibleTableRows.length} of ${tableRows.length} items`
                      : `총 ${tableRows.length}종 중 ${visibleTableRows.length}종 표시`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRowLimit((n) => n + CAT_PAGE_SIZE)}
                    className="min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-1.5 font-bold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    {isEn
                      ? `Show ${Math.min(CAT_PAGE_SIZE, tableRows.length - visibleTableRows.length)} More`
                      : `다음 ${Math.min(CAT_PAGE_SIZE, tableRows.length - visibleTableRows.length)}종 더 보기`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRowLimit(tableRows.length)}
                    className="min-h-[36px] rounded-lg border border-[var(--border)] px-3.5 py-1.5 font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
                  >
                    {isEn ? `Show All (${tableRows.length})` : `전체 ${tableRows.length}종 모두 펼치기`}
                  </button>
                </div>
              )}
            </>
          );
        })()}
      </div>
    </div>
  );
};
