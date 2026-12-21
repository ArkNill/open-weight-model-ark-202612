import React, { useMemo, useState } from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from "@tanstack/react-table";
import { evaluateModel } from "@core/engine";
import { fmtGB } from "@core/presets";
import type { CatalogRow, CatalogSheet, EvalResult, HwSpec, TaxonomyV3 } from "@core/types";
import { ModBadge, PrecBadge } from "@components/Badges";

interface RowWithEval {
  row: CatalogRow;
  ev: EvalResult;
}

interface Props {
  sheet: CatalogSheet;
  hw: HwSpec;
  taxonomy: TaxonomyV3;
  selected: Set<string>;
  initialModFilter?: string;
  onToggleSelect: (id: string) => void;
  onSelectBatch: (ids: string[]) => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onAddCompare: (row: CatalogRow) => void;
}

const columnHelper = createColumnHelper<RowWithEval>();

export const CatalogSheetView: React.FC<Props> = ({
  sheet,
  hw,
  taxonomy,
  selected,
  initialModFilter,
  onToggleSelect,
  onSelectBatch,
  onOpenWorkbench,
  onAddCompare,
}) => {
  const mods = useMemo(() => ["전체", ...Array.from(new Set(sheet.rows.map((r) => r.mod)))], [sheet]);
  const cats = useMemo(() => ["전체", ...Array.from(new Set(sheet.rows.map((r) => r.cat)))], [sheet]);
  const [search, setSearch] = useState("");
  const [modFilter, setModFilter] = useState(() =>
    initialModFilter && mods.includes(initialModFilter) ? initialModFilter : "전체",
  );
  const [catFilter, setCatFilter] = useState("전체");
  const [onlySelected, setOnlySelected] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([{ id: "no", desc: false }]);
  const isDs = sheet.key === "s4";
  const sheetSelectedCount = useMemo(
    () => sheet.rows.filter((r) => selected.has(r.id)).length,
    [sheet.rows, selected],
  );

  const data = useMemo<RowWithEval[]>(() => {
    const q = search.trim().toLowerCase();
    return sheet.rows
      .filter((r) => {
        if (onlySelected && !selected.has(r.id)) return false;
        if (modFilter !== "전체" && r.mod !== modFilter) return false;
        if (catFilter !== "전체" && r.cat !== catFilter) return false;
        if (q && !`${r.model} ${r.cat} ${r.sub} ${r.link_txt} ${r.lic} ${r.note}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .map((row) => ({ row, ev: evaluateModel(row, hw, taxonomy) }));
  }, [sheet.rows, onlySelected, selected, modFilter, catFilter, search, hw, taxonomy]);

  const columns = useMemo(
    () => [
      columnHelper.display({
        id: "sel",
        header: () => "담기",
        cell: (info) => (
          <input
            type="checkbox"
            checked={selected.has(info.row.original.row.id)}
            onChange={() => onToggleSelect(info.row.original.row.id)}
          />
        ),
      }),
      columnHelper.accessor((x) => x.row.no, {
        id: "no",
        header: "#",
        cell: (info) => <span className="font-mono text-[var(--muted)]">{info.getValue()}</span>,
      }),
      columnHelper.accessor((x) => x.row.model, {
        id: "model",
        header: "모델 / 항목명",
        cell: (info) => {
          const r = info.row.original.row;
          return (
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold">{r.model}</span>
                <ModBadge mod={r.mod} />
              </div>
              <div className="text-[11px] text-[var(--muted)]">
                {r.cat} · {r.sub} ·{" "}
                <a href={r.link_url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                  {r.link_txt} ↗
                </a>
              </div>
              {r.note && (
                <div className="mt-0.5 max-w-md truncate text-[11px] text-[var(--muted)] opacity-85" title={r.note}>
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
          const tinyHint = isDs && val > 0 && val < 0.001 ? `≈ ${(val * 1000).toFixed(2)} MB (${Math.round(val * 1e6)} KB)` : undefined;
          return (
            <span className="font-mono font-bold" title={tinyHint}>
              {fmtGB(val, isDs)}
            </span>
          );
        },
      }),
      columnHelper.accessor((x) => x.row.prec, {
        id: "prec",
        header: "정밀도",
        cell: (info) => <PrecBadge prec={info.row.original.row.prec} grp={info.row.original.row.p_grp} />,
      }),
      columnHelper.accessor((x) => x.ev.rankScore, {
        id: "fit",
        header: "내 PC 적합도",
        cell: (info) => {
          const { row, ev } = info.row.original;
          if (!row.inf?.runnable) return <span className="text-[11px] text-[var(--muted)]">-</span>;
          return (
            <div>
              <div className="font-bold whitespace-nowrap">{ev.badge}</div>
              <div className="text-[11px] text-[var(--muted)]">{ev.quant}</div>
            </div>
          );
        },
      }),
      columnHelper.accessor((x) => x.row.lic, {
        id: "lic",
        header: "라이선스",
        cell: (info) => <span className="text-[11px]">{info.getValue()}</span>,
      }),
      columnHelper.display({
        id: "actions",
        header: "분석",
        cell: (info) => {
          const r = info.row.original.row;
          if (!r.inf?.runnable) return null;
          return (
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => onOpenWorkbench(r)}
                className="rounded-md bg-[var(--accent)] px-2 py-1 text-[11px] font-bold text-[var(--on-accent)]"
              >
                🔬
              </button>
              <button
                type="button"
                onClick={() => onAddCompare(r)}
                className="rounded-md border border-[var(--border)] px-2 py-1 text-[11px] font-bold"
              >
                ⚖️
              </button>
            </div>
          );
        },
      }),
    ],
    [selected, onToggleSelect, isDs, onOpenWorkbench, onAddCompare],
  );

  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold">
              {sheet.icon} {sheet.label} ({data.length}/{sheet.rows.length}종)
            </h2>
            <p className="text-xs text-[var(--muted)]">{sheet.desc}</p>
          </div>
          <button
            type="button"
            onClick={() => onSelectBatch(data.map((d) => d.row.id))}
            className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface2)]"
          >
            표시된 {data.length}종 전체 담기
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="모델명, 카테고리, HF 리포, 라이선스, 비고 검색..."
            className="min-w-[220px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 outline-none"
          />
          <select
            value={modFilter}
            onChange={(e) => setModFilter(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5"
          >
            {mods.map((m) => (
              <option key={m} value={m}>모달리티: {m}</option>
            ))}
          </select>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5"
          >
            {cats.map((c) => (
              <option key={c} value={c}>분류: {c}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setOnlySelected((v) => !v)}
            className={`rounded-lg border px-2.5 py-1.5 font-semibold transition ${
              onlySelected
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
            }`}
          >
            {onlySelected ? `✅ 이 시트 체크만 (${sheetSelectedCount}종)` : `체크 항목만 (${sheetSelectedCount}종)`}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                {hg.headers.map((h) => (
                  <th
                    key={h.id}
                    onClick={h.column.getToggleSortingHandler()}
                    className={`p-2.5 select-none ${h.column.getCanSort() ? "cursor-pointer hover:text-[var(--text)]" : ""}`}
                  >
                    {flexRender(h.column.columnDef.header, h.getContext())}
                    {h.column.getIsSorted() === "asc" ? " ▲" : h.column.getIsSorted() === "desc" ? " ▼" : ""}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="p-8 text-center text-xs text-[var(--muted)]">
                  <p>현재 시트 필터 조건에 맞는 항목이 없습니다.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setModFilter("전체");
                      setCatFilter("전체");
                      setOnlySelected(false);
                    }}
                    className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    시트 필터 초기화
                  </button>
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((r) => (
                <tr key={r.id} className="hover:bg-[var(--surface2)]">
                  {r.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="p-2.5 align-top">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
