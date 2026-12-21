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
import { resolveWorkbenchConfig } from "@core/engine";
import { estimatePerformance } from "@core/perf";
import {
  calcNetSelectionPreview,
  fmtCompactSize,
  fmtGB,
  getGatedKind,
  getHfLinkLabel,
  isCommercialTagLic,
  matchRowSearch,
} from "@core/presets";
import type { CatalogRow, CatalogScope, CatalogSheet, EvalResult, HwSpec, SheetKey, TaxonomyV3 } from "@core/types";
import { ModBadge, PrecBadge } from "@components/Badges";

interface RowWithEval {
  row: CatalogRow;
  ev: EvalResult;
}

type ConditionFlag = "gated" | "commercial" | "unreleased" | "compound" | "aux_s1";

function matchesCondition(r: CatalogRow, flag: ConditionFlag): boolean {
  if (flag === "gated") return getGatedKind(r.lic) !== null;
  if (flag === "commercial") return isCommercialTagLic(r.lic);
  if (flag === "unreleased") return r.p_grp === "unreleased";
  if (flag === "compound") return r.p_grp === "compound";
  return !r.inf?.runnable && r.sheetKey === "s1";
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

const SHEET_SHORT: Record<SheetKey, string> = {
  s1: "1. 일반·MoE",
  s2: "2. 무검열·보안",
  s3: "3. LoRA",
  s4: "4. 데이터셋",
};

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
  initialModFilter = "전체",
  initialArchFilter = "전체",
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
  const activeSheet = useMemo(() => (scope === "all" ? null : sheets.find((s) => s.key === scope) || null), [scope, sheets]);
  const scopeRows = useMemo(() => (activeSheet ? activeSheet.rows.map((r) => ({ ...r, sheetKey: activeSheet.key, sheetLabel: activeSheet.label })) : allRows), [activeSheet, allRows]);

  const mods = useMemo(() => ["전체", ...Array.from(new Set(scopeRows.map((r) => r.mod)))], [scopeRows]);
  const cats = useMemo(() => ["전체", ...Array.from(new Set(scopeRows.map((r) => r.cat)))], [scopeRows]);
  const archFamilies = useMemo(() => {
    const fams = Array.from(new Set(scopeRows.map((r) => r.arch?.family).filter((x): x is string => Boolean(x))));
    return ["전체", ...fams.sort()];
  }, [scopeRows]);

  const resolvedInitialArches = useMemo(() => {
    const raw =
      initialArchFilters && initialArchFilters.length > 0
        ? initialArchFilters
        : initialArchFilter && initialArchFilter !== "전체"
          ? [initialArchFilter]
          : [];
    return Array.from(new Set(raw.map((s) => s.trim()).filter((s) => Boolean(s) && s !== "전체")));
  }, [initialArchFilters, initialArchFilter]);
  const resolvedInitialArchesKey = resolvedInitialArches.join(",");

  const [search, setSearch] = useState(initialQuery);
  const [modFilter, setModFilter] = useState(() => (initialModFilter && mods.includes(initialModFilter) ? initialModFilter : "전체"));
  const [catFilter, setCatFilter] = useState("전체");
  const [archFilters, setArchFilters] = useState<string[]>(() => resolvedInitialArches);
  const [unionExpanded, setUnionExpanded] = useState(false);
  const [condFlags, setCondFlags] = useState<Set<ConditionFlag>>(() => new Set());
  const [fitFilter, setFitFilter] = useState<"all" | "runnable" | "full" | "hybrid">("all");
  const [onlySelected, setOnlySelected] = useState(false);
  const [layoutMode, setLayoutMode] = useState<"auto" | "summary" | "table">("auto");
  const [expandedId, setExpandedId] = useState<string | null>(focusRowId || null);
  const [openBasePickerId, setOpenBasePickerId] = useState<string | null>(null);
  const [sorting, setSorting] = useState<SortingState>([{ id: "no", desc: false }]);

  const lastEmittedRef = useRef({
    query: initialQuery,
    mod: initialModFilter && mods.includes(initialModFilter) ? initialModFilter : "전체",
    archesKey: resolvedInitialArchesKey,
  });
  const prevExternalRef = useRef({
    query: initialQuery,
    mod: initialModFilter,
    archesKey: resolvedInitialArchesKey,
  });

  const emitFilters = useCallback(
    (nextQuery: string, nextMod: string, nextArches: string[]) => {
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
      const safeMod = initialModFilter && mods.includes(initialModFilter) ? initialModFilter : "전체";
      if (safeMod !== lastEmittedRef.current.mod) {
        lastEmittedRef.current.mod = safeMod;
        setModFilter(safeMod);
      }
    }
  }, [initialModFilter, mods]);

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
    if (catFilter !== "전체" && !cats.includes(catFilter)) {
      setCatFilter("전체");
    }
  }, [cats, catFilter]);

  useEffect(() => {
    if (modFilter !== "전체" && !mods.includes(modFilter)) {
      setModFilter("전체");
      emitFilters(search, "전체", archFilters);
    }
  }, [mods, modFilter, search, archFilters, emitFilters]);

  const handleSearchChange = (nextQuery: string) => {
    setSearch(nextQuery);
    emitFilters(nextQuery, modFilter, archFilters);
  };

  const handleModChange = (nextMod: string) => {
    setModFilter(nextMod);
    emitFilters(search, nextMod, archFilters);
  };

  const handleArchFiltersChange = (nextArches: string[]) => {
    const clean = Array.from(new Set(nextArches.filter((a) => Boolean(a) && a !== "전체")));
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

  useEffect(() => {
    if (!focusRowId) return;
    setExpandedId(focusRowId);
    const timer = window.setTimeout(() => {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>(`[data-cat-row="${focusRowId}"]`));
      const visible = nodes.find((el) => el.offsetParent !== null) || nodes[0];
      visible?.scrollIntoView({ behavior: "smooth", block: "center" });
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

  const scopeSelectedCount = useMemo(
    () => scopeRows.filter((r) => selected.has(r.id)).length,
    [scopeRows, selected],
  );

  const baseFilteredRows = useMemo<CatalogRow[]>(() => {
    const q = search.trim();
    return scopeRows.filter((r) => {
      if (onlySelected && !selected.has(r.id)) return false;
      if (modFilter !== "전체" && r.mod !== modFilter) return false;
      if (catFilter !== "전체" && r.cat !== catFilter) return false;
      if (archFilters.length > 0 && (!r.arch?.family || !archFilters.includes(r.arch.family))) return false;
      if (q && matchRowSearch(r, q) === 0) return false;
      const ev = evalMap.get(r.id);
      if (fitFilter === "runnable" && ev?.status !== "full" && ev?.status !== "hybrid") return false;
      if (fitFilter === "full" && ev?.status !== "full") return false;
      if (fitFilter === "hybrid" && ev?.status !== "hybrid") return false;
      return true;
    });
  }, [scopeRows, onlySelected, selected, modFilter, catFilter, archFilters, fitFilter, search, evalMap]);

  const condCounts = useMemo(() => {
    const counts: Record<ConditionFlag, number> = {
      gated: 0,
      commercial: 0,
      unreleased: 0,
      compound: 0,
      aux_s1: 0,
    };
    for (const r of baseFilteredRows) {
      if (matchesCondition(r, "gated")) counts.gated++;
      if (matchesCondition(r, "commercial")) counts.commercial++;
      if (matchesCondition(r, "unreleased")) counts.unreleased++;
      if (matchesCondition(r, "compound")) counts.compound++;
      if (matchesCondition(r, "aux_s1")) counts.aux_s1++;
    }
    return counts;
  }, [baseFilteredRows]);

  const data = useMemo<RowWithEval[]>(() => {
    const q = search.trim();
    const activeFlags = Array.from(condFlags);
    const filtered = baseFilteredRows
      .filter((r) => activeFlags.every((flag) => matchesCondition(r, flag)))
      .map((row) => ({ row, ev: evalMap.get(row.id)! }))
      .filter((x) => Boolean(x.ev));

    if (q) {
      filtered.sort((a, b) => matchRowSearch(b.row, q) - matchRowSearch(a.row, q));
    }
    return filtered;
  }, [baseFilteredRows, condFlags, search, evalMap]);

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

  const columns = useMemo(
    () => [
      columnHelper.display({
        id: "sel",
        header: () => "담기",
        cell: (info) => {
          const r = info.row.original.row;
          return (
            <div className="flex items-center gap-1">
              <input
                type="checkbox"
                aria-label={`${r.model} 보관함 선택`}
                checked={selected.has(r.id)}
                onChange={() => onToggleSelect(r.id)}
              />
              <button
                type="button"
                onClick={() => setExpandedId((cur) => (cur === r.id ? null : r.id))}
                className="rounded px-1 text-2xs text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--text)]"
                aria-expanded={expandedId === r.id}
                aria-label={`${r.model} 상세 펼치기`}
                title="비고·CLI·연결 LoRA 펼치기"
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
        header: "모델 / 항목명",
        cell: (info) => {
          const r = info.row.original.row;
          const relLoras = lorasByBaseName[r.model] || [];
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
                    onClick={() => setExpandedId((cur) => (cur === r.id ? null : r.id))}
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
                {r.cat} · {r.sub} ·{" "}
                <a href={r.link_url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                  {r.link_txt} ↗
                </a>
              </div>
              {r.note && (
                <div className="ark-cat-note mt-0.5 truncate text-2xs text-[var(--muted)] opacity-85" title={r.note}>
                  {r.note}
                </div>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor((x) => x.row.orig_gb, {
        id: "orig_gb",
        header: "원본 GB",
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
        header: "정밀도",
        cell: (info) => (
          <div className="min-w-[72px] max-w-[11em]">
            <PrecBadge prec={info.row.original.row.prec} grp={info.row.original.row.p_grp} wrap />
          </div>
        ),
      }),
      columnHelper.accessor((x) => x.ev.rankScore, {
        id: "fit",
        header: isLora ? "호환 베이스 모델" : "내 PC 적합도",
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
          if (!row.inf?.runnable) return <span className="whitespace-nowrap text-2xs text-[var(--muted)]">보조/자료</span>;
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
        header: "라이선스",
        cell: (info) => <span className="text-2xs break-words [overflow-wrap:anywhere]">{info.getValue()}</span>,
      }),
      columnHelper.display({
        id: "actions",
        header: "작업",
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
                  title={`호환 베이스 ${baseRows.length}종 중 선택하여 함께 담기`}
                >
                  베이스 선택 ({baseRows.length}) {isOpen ? "▴" : "▾"}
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
                title={`베이스(${baseRows[0].model}${gated ? ` · gated:${gated}` : ""}) + LoRA 함께 담기 (+${fmtGB(pairPrev.addedGb)} GB)`}
              >
                {pairPrev.newCount === 0 ? "✅ 담김" : `+베이스`}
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
                aria-label={`${r.model} 워크벤치`}
              >
                🔬
              </button>
              <button
                type="button"
                onClick={() => onAddCompare(r)}
                className="rounded-md border border-[var(--border)] px-2 py-1 text-2xs font-bold"
                aria-label={`${r.model} VS 비교 추가`}
              >
                ⚖️
              </button>
            </div>
          );
        },
      }),
    ],
    [selected, expandedId, openBasePickerId, scope, isDs, isLora, lorasByBaseName, rowsByModelName, selGb, targetTb, onToggleSelect, onOpenWorkbench, onAddCompare, onSelectBatch],
  );

  const table = useReactTable({
    data,
    columns,
    getRowId: (x) => x.row.id,
    state: { sorting },
    onSortingChange: setSorting,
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
      { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: "auto", wbPromptLen: 8192 },
      taxonomy,
    );
    if (!cfg) return null;
    const perf = estimatePerformance(sideTargetRow, cfg, taxonomy);
    const cmds = buildWorkbenchCommands(sideTargetRow, cfg, perf, taxonomy);
    return { rowId: sideTargetRow.id, cfg, cmd: cmds[0] || null };
  }, [sideTargetRow, hw, taxonomy]);

  const currentSortKey = useMemo(() => {
    const first = sorting[0];
    if (!first) return "no-asc";
    if (first.id === "orig_gb") return first.desc ? "orig_gb-desc" : "orig_gb-asc";
    if (first.id === "model") return "model-asc";
    return "no-asc";
  }, [sorting]);

  const handleSummarySortChange = (val: string) => {
    if (val === "orig_gb-desc") setSorting([{ id: "orig_gb", desc: true }]);
    else if (val === "orig_gb-asc") setSorting([{ id: "orig_gb", desc: false }]);
    else if (val === "model-asc") setSorting([{ id: "model", desc: false }]);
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
      <div className="space-y-2 rounded-lg border border-[var(--accent)]/50 bg-[var(--surface)] p-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-2xs">🔗 호환 베이스 선택 ({baseRows.length}종) — {loraRow.model}</strong>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={loraAlready}
              onClick={() => onSelectBatch([loraRow.id])}
              className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-3xs font-bold hover:border-[var(--accent)] disabled:opacity-45"
            >
              {loraAlready ? "✅ LoRA 담김" : `LoRA만 담기 (+${fmtGB(loraRow.orig_gb)}G)`}
            </button>
            <button
              type="button"
              onClick={() => setOpenBasePickerId(null)}
              className="rounded-md border border-[var(--border)] px-1.5 py-0.5 text-3xs text-[var(--muted)] hover:text-[var(--text)]"
              aria-label="베이스 선택 닫기"
            >
              ✕
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {baseRows.map((br) => {
            const pairPrev = calcNetSelectionPreview(selected, [loraRow, br], selGb, targetTb);
            const gated = getGatedKind(br.lic);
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
                {baseAlready && <span className="badge b-ok">베이스 담김</span>}
                {gated && (
                  <span className="badge b-warn" title={br.lic}>
                    🔒 gated{gated !== "gated" ? `:${gated}` : ""}
                  </span>
                )}
                <button
                  type="button"
                  disabled={pairPrev.newCount === 0}
                  onClick={() => onSelectBatch(pairPrev.newIds)}
                  className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-3xs font-bold text-[var(--on-accent)] disabled:opacity-40 whitespace-nowrap tabular-nums"
                >
                  {pairPrev.newCount === 0 ? "✅ 담김" : `+함께 담기 (+${fmtGB(pairPrev.addedGb)}G)`}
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
              🌐 전체 ({allRows.length})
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
                {s.icon} {SHEET_SHORT[s.key]} ({s.rows.length})
              </button>
            ))}
          </div>

          {/* Killer UX #3: Net-Increment Batch Add Preview (over-budget warning cleanly separated) */}
          <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
            <button
              type="button"
              disabled={netPreview.newCount === 0}
              onClick={() => onSelectBatch(netPreview.newIds)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold hover:opacity-90 disabled:opacity-40 ${
                netPreview.newCount > 0 && netPreview.afterBudget.isOver
                  ? "border border-[var(--err)] bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
                  : "bg-[var(--accent)] text-[var(--on-accent)]"
              }`}
            >
              {data.length === 0
                ? "표시 항목 없음"
                : netPreview.newCount === 0
                  ? `✅ 표시 ${data.length}종 모두 담김`
                  : `+ ${netPreview.newCount}종 새로 담기 (+${fmtGB(netPreview.addedGb)} GB)`}
            </button>
            {netPreview.newCount > 0 && (
              <span
                className={`whitespace-nowrap rounded-md px-2 py-1 text-2xs font-bold ${
                  netPreview.afterBudget.isOver
                    ? "badge b-err"
                    : "bg-[var(--surface2)] text-[var(--muted)]"
                }`}
              >
                {netPreview.afterBudget.isOver
                  ? `⛔ 목표 대비 ${Math.abs(netPreview.afterBudget.remainingTb).toFixed(2)} TB 초과`
                  : `담기 후 ${netPreview.afterBudget.remainingTb.toFixed(2)} TB 남음`}
              </span>
            )}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)] tabular-nums">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <strong className="text-[var(--text)]">
              {activeSheet ? `${activeSheet.icon} ${activeSheet.label}` : "🌐 전체 통합 카탈로그"}
            </strong>
            <span className="whitespace-nowrap">
              결과 <strong>{data.length}</strong>/{scopeRows.length}종
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              원본 합계{" "}
              <strong>
                {totalFilteredGb > 0 && totalFilteredGb < 1
                  ? `${fmtCompactSize(totalFilteredGb)} (${fmtGB(totalFilteredGb, isDs)} GB)`
                  : `${fmtGB(totalFilteredGb, isDs)} GB`}
              </strong>
            </span>
            {netPreview.alreadyCount > 0 && <span className="whitespace-nowrap">(이미 담김 {netPreview.alreadyCount}종)</span>}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {activeSheet && <span className="text-2xs">{activeSheet.desc}</span>}
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-3xs font-bold" role="group" aria-label="카탈로그 보기 형태">
              {(
                [
                  { id: "auto", label: "자동" },
                  { id: "summary", label: "요약 행" },
                  { id: "table", label: "8열 표" },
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
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="통합 검색 (모델명 · 리포 · 계열 · Wan2.2)..."
            className="col-span-2 min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 outline-none sm:min-w-[240px] sm:w-auto sm:flex-1"
          />
          <select
            value={modFilter}
            onChange={(e) => handleModChange(e.target.value)}
            className="min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 sm:w-auto sm:max-w-[180px]"
          >
            {mods.map((m) => (
              <option key={m} value={m}>
                모달리티: {m}
              </option>
            ))}
          </select>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 sm:w-auto sm:max-w-[200px]"
          >
            {cats.map((c) => (
              <option key={c} value={c}>
                분류: {c}
              </option>
            ))}
          </select>
          {(dropdownArchOptions.length > 1 || archFilters.length > 0) && (
            <select
              value={archFilters.length === 1 ? archFilters[0] : archFilters.length > 1 ? "__union__" : "전체"}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "__union__") return;
                handleArchFiltersChange(v === "전체" ? [] : [v]);
              }}
              className="min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 sm:w-auto sm:max-w-[230px]"
            >
              {archFilters.length > 1 && (
                <option value="__union__">아키텍처: 로드맵 {archFilters.length}계열 (합집합)</option>
              )}
              {dropdownArchOptions.map((f) => (
                <option key={f} value={f}>
                  아키텍처: {f === "전체" ? "전체" : taxonomy.archFamilies[f]?.name || f}
                </option>
              ))}
            </select>
          )}
          {!isDs && !isLora && (
            <select
              value={fitFilter}
              onChange={(e) => setFitFilter(e.target.value as "all" | "runnable" | "full" | "hybrid")}
              className="min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 sm:w-auto sm:max-w-[170px]"
            >
              <option value="all">PC 적합도: 전체</option>
              <option value="runnable">구동 가능만</option>
              <option value="full">🟢 풀 VRAM만</option>
              <option value="hybrid">🟡 하이브리드만</option>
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
            {onlySelected ? `✅ 체크만 (${scopeSelectedCount}종)` : `체크 항목만 (${scopeSelectedCount}종)`}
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
                title="클릭해 포함된 개별 아키텍처 계열 보기/접기"
              >
                🗺️ 로드맵 관련 {archFilters.length}계열 {unionExpanded ? "▴" : "▾"}
              </button>
              <button
                type="button"
                onClick={() => handleArchFiltersChange([])}
                aria-label="로드맵 계열 합집합 필터 해제"
                className="ml-0.5 rounded px-1 hover:bg-[var(--accent)] hover:text-[var(--on-accent)]"
              >
                ×
              </button>
            </span>
            {unionExpanded &&
              archFilters.map((fam) => (
                <span
                  key={fam}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 font-semibold text-[var(--text)]"
                >
                  <span>{taxonomy.archFamilies[fam]?.name || fam}</span>
                  <button
                    type="button"
                    onClick={() => handleArchFiltersChange(archFilters.filter((x) => x !== fam))}
                    aria-label={`${taxonomy.archFamilies[fam]?.name || fam} 필터에서 제거`}
                    className="text-[var(--muted)] hover:text-[var(--err)]"
                  >
                    ×
                  </button>
                </span>
              ))}
          </div>
        )}

        {/* Slim Factual Condition Pill Strip (Access · License Tag · Precision/Source · Aux) */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs tabular-nums" role="group" aria-label="조건 필터">
          {(
            [
              { id: "gated" as const, label: `🔒 게이트 표기 (${condCounts.gated})` },
              { id: "commercial" as const, label: `📜 상용태그(Apache/MIT/BSD) (${condCounts.commercial})` },
              { id: "unreleased" as const, label: `⚠️ 원본 미공개 (${condCounts.unreleased})` },
              { id: "compound" as const, label: `📦 복합 레포 (${condCounts.compound})` },
              { id: "aux_s1" as const, label: `🧩 보조 항목만 (${condCounts.aux_s1})` },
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
              조건 해제 ×
            </button>
          )}
        </div>
      </div>

      {/* Container-Responsive Catalog Scope: Summary Rows (<56em) + Full 8-Column Table (>=56em) */}
      <div className="ark-catalog-scope">
        {(() => {
          const visibleColCount = table.getVisibleLeafColumns().length;
          const resetFilters = () => {
            setSearch("");
            setModFilter("전체");
            setCatFilter("전체");
            setArchFilters([]);
            setUnionExpanded(false);
            setCondFlags(new Set());
            setFitFilter("all");
            setOnlySelected(false);
            emitFilters("", "전체", []);
          };

          const renderExpandedContent = (row: CatalogRow, ev: EvalResult, relLoras: CatalogRow[], baseRows: CatalogRow[]) => {
            const rowIsDs = row.sheetKey === "s4";
            const cliMatch = detailCli && detailCli.rowId === row.id && detailCli.cmd ? detailCli : null;
            return (
              <div className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{row.model}</strong>
                    <span className="text-[var(--muted)]">
                      ({row.sheetLabel || row.sheetKey} ·{" "}
                      <span className="whitespace-nowrap">
                        원본{" "}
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
                      {getHfLinkLabel(row)}
                    </a>
                    {row.inf?.runnable && (
                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(row)}
                        className="rounded-md bg-[var(--accent)] px-2 py-0.5 font-bold text-[var(--on-accent)]"
                      >
                        🔬 워크벤치 심층 분석
                      </button>
                    )}
                  </div>
                </div>

                {row.note && (
                  <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 leading-relaxed text-[var(--text)]">
                    {row.note}
                  </p>
                )}

                {row.inf?.runnable && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
                    <div>
                      <span className="font-bold">내 PC 요약:</span> {ev.badge} · {ev.quant} · {ev.eng.primary} · VRAM{" "}
                      {ev.vramNeed.toFixed(1)}G{ev.ramNeed > 0 ? ` + RAM ${ev.ramNeed.toFixed(1)}G` : ""}
                    </div>
                    {cliMatch?.cmd && (
                      <button
                        type="button"
                        onClick={() => {
                          const isDl = cliMatch.cmd!.kind === "download";
                          navigator.clipboard?.writeText(cliMatch.cmd!.code).then(
                            () =>
                              onNotify(
                                isDl
                                  ? `'${row.model}' 다운로드 안내를 복사했습니다!`
                                  : `'${row.model}' 실행 CLI를 복사했습니다!`,
                              ),
                            () => onNotify("복사에 실패했습니다."),
                          );
                        }}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 font-semibold hover:border-[var(--accent)]"
                      >
                        {cliMatch.cmd.kind === "download" ? "📋 다운로드 안내 복사" : "📋 빠른 CLI 복사"} (
                        {cliMatch.cmd.name.replace(/^[^:]+:\s*/, "")})
                      </button>
                    )}
                  </div>
                )}

                {relLoras.length > 0 && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
                    <div className="mb-1.5 font-bold">🧩 연결된 LoRA / 어댑터 ({relLoras.length}종)</div>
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
                              {prev.newCount === 0 ? "담김" : `+함께 담기 (+${fmtGB(prev.addedGb)}G)`}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {baseRows.length > 0 && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
                    <div className="mb-1.5 font-bold">🔗 호환 베이스 모델 ({baseRows.length}종)</div>
                    <div className="flex flex-wrap gap-1.5">
                      {baseRows.map((br) => {
                        const prev = calcNetSelectionPreview(selected, [row, br], selGb, targetTb);
                        const gated = getGatedKind(br.lic);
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
                            {gated && (
                              <span className="badge b-warn" title={br.lic}>
                                🔒 gated{gated !== "gated" ? `:${gated}` : ""}
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={prev.newCount === 0}
                              onClick={() => onSelectBatch(prev.newIds)}
                              className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-3xs font-bold text-[var(--on-accent)] disabled:opacity-40"
                            >
                              {prev.newCount === 0 ? "담김" : `+함께 담기 (+${fmtGB(prev.addedGb)}G)`}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          };

          const summaryCls =
            layoutMode === "summary" ? "block" : layoutMode === "table" ? "hidden" : "ark-cat-summary-auto";
          const tableCls =
            layoutMode === "table" ? "block" : layoutMode === "summary" ? "hidden" : "ark-cat-table-auto";

          return (
            <>
              {/* Condition-Preserving Responsive Summary Rows (preserves full license, capacity unit, precision, PC fit, >=24px targets) */}
              <div className={`${summaryCls} space-y-2`} data-testid="catalog-summary-list">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-2xs">
                  <span className="font-semibold text-[var(--muted)] tabular-nums">표시 {tableRows.length}종</span>
                  <label className="flex min-w-0 items-center gap-1.5 text-[var(--muted)]">
                    <span className="shrink-0">정렬</span>
                    <select
                      value={currentSortKey}
                      onChange={(e) => handleSummarySortChange(e.target.value)}
                      aria-label="카탈로그 정렬 기준"
                      className="min-w-0 max-w-full rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 font-semibold text-[var(--text)]"
                    >
                      <option value="no-asc">번호순</option>
                      <option value="orig_gb-desc">용량 큰 순</option>
                      <option value="orig_gb-asc">용량 작은 순</option>
                      <option value="model-asc">모델명순</option>
                    </select>
                  </label>
                </div>

                {tableRows.length === 0 ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--muted)]">
                    <p>현재 필터 조건에 맞는 항목이 없습니다.</p>
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                    >
                      카탈로그 필터 초기화
                    </button>
                  </div>
                ) : (
                  tableRows.map((tr) => {
                    const { row, ev } = tr.original;
                    const isExp = expandedId === row.id;
                    const isFocus = focusRowId === row.id;
                    const isPickerOpen = openBasePickerId === row.id;
                    const rowIsDs = row.sheetKey === "s4" || isDs;
                    const relLoras = lorasByBaseName[row.model] || [];
                    const baseRows = (row.inf?.bases || [])
                      .map((n) => rowsByModelName[n])
                      .filter((x): x is CatalogRow => Boolean(x));

                    return (
                      <article
                        key={`sum-${tr.id}`}
                        data-cat-row={row.id}
                        data-summary-row={row.id}
                        className={`rounded-xl border px-2.5 py-2 text-xs transition ${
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
                              aria-label={`${row.model} 보관함 선택`}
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
                                  onClick={() => (row.inf?.runnable ? onOpenWorkbench(row) : setExpandedId((cur) => (cur === row.id ? null : row.id)))}
                                  className="min-h-[24px] text-left font-bold break-words [overflow-wrap:anywhere] hover:text-[var(--accent)]"
                                >
                                  {row.model}
                                </button>
                                <ModBadge mod={row.mod} />
                                {relLoras.length > 0 && (
                                  <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-3xs font-bold text-[var(--accent)]">
                                    LoRA +{relLoras.length}
                                  </span>
                                )}
                              </div>
                              <div className="truncate text-2xs text-[var(--muted)]">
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
                              베이스: {row.inf.bases.slice(0, 2).join(", ")}
                              {row.inf.bases.length > 2 ? ` +${row.inf.bases.length - 2}` : ""}
                            </span>
                          ) : row.inf?.runnable ? (
                            <span className="text-2xs font-semibold text-[var(--text)]">
                              {ev.badge} <span className="font-normal text-[var(--muted)]">· {ev.quant}</span>
                            </span>
                          ) : (
                            <span className="text-2xs text-[var(--muted)]">보조/자료</span>
                          )}
                          <span className="text-2xs text-[var(--muted)] break-words [overflow-wrap:anywhere]">
                            <span className="font-semibold text-[var(--text)]">라이선스:</span> {row.lic}
                          </span>
                        </div>

                        {row.note && !isExp && (
                          <div className="mt-1 truncate text-2xs text-[var(--muted)] opacity-90" title={row.note}>
                            {row.note}
                          </div>
                        )}

                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border)]/50 pt-1.5">
                          <button
                            type="button"
                            onClick={() => setExpandedId((cur) => (cur === row.id ? null : row.id))}
                            aria-expanded={isExp}
                            className="min-h-[26px] rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold hover:border-[var(--accent)]"
                          >
                            {isExp ? "▴ 상세 접기" : row.sheetKey === "s4" ? "▾ 비고·출처" : "▾ 비고·CLI"}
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
                                  {pairPrev.newCount === 0 ? "✅ 담김" : `+베이스 (+${fmtGB(pairPrev.addedGb)}G)`}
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
                                베이스 선택 ({baseRows.length}) {isPickerOpen ? "▴" : "▾"}
                              </button>
                            )}
                            {row.inf?.runnable && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onOpenWorkbench(row)}
                                  className="min-h-[26px] rounded-md bg-[var(--accent)] px-2.5 py-0.5 text-2xs font-bold text-[var(--on-accent)]"
                                >
                                  🔬 분석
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
                          <div className="mt-2 border-t border-[var(--border)] pt-2">
                            {renderExpandedContent(row, ev, relLoras, baseRows)}
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </div>

              {/* Interactive Full 8-Column Table + v3.3 Ultrawide Sticky Detail Panel (active only in wide/auto >=96em) */}
              {(() => {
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
                                const sortDir = h.column.getIsSorted();
                                return (
                                  <th
                                    key={h.id}
                                    onClick={h.column.getToggleSortingHandler()}
                                    aria-sort={sortDir === "asc" ? "ascending" : sortDir === "desc" ? "descending" : "none"}
                                    className={`whitespace-nowrap p-2.5 select-none ${h.column.getCanSort() ? "cursor-pointer hover:text-[var(--text)]" : ""}`}
                                  >
                                    {flexRender(h.column.columnDef.header, h.getContext())}
                                    {sortDir === "asc" ? " ▲" : sortDir === "desc" ? " ▼" : ""}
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
                                <p>현재 필터 조건에 맞는 항목이 없습니다.</p>
                                <button
                                  type="button"
                                  onClick={resetFilters}
                                  className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                                >
                                  카탈로그 필터 초기화
                                </button>
                              </td>
                            </tr>
                          ) : (
                            tableRows.map((tr) => {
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
                                    className={`transition ${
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
                        aria-label="선택 항목 상세 패널"
                        aria-live="polite"
                      >
                        <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2 text-2xs text-[var(--muted)]">
                          <span className="font-bold text-[var(--text)]">📌 초광폭 상세 패널</span>
                          <span>행의 ▸ 클릭으로 전환</span>
                        </div>
                        {renderExpandedContent(sideTarget.row, sideTarget.ev, sideLoras, sideBases)}
                      </aside>
                    )}
                  </div>
                );
              })()}
            </>
          );
        })()}
      </div>
    </div>
  );
};
