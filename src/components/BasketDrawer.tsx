import React, { useMemo, useState } from "react";
import { fmtGB, fmtTB, fmtTbAsTiB, fmtTiB, type StorageBudget } from "@core/presets";
import type { CatalogRow, SavedStoragePlan, SheetKey } from "@core/types";

interface Props {
  open: boolean;
  selRows: CatalogRow[];
  selGb: number;
  targetTb: number;
  targetInput: string;
  storageBudget: StorageBudget;
  savedPlans: SavedStoragePlan[];
  onTargetInputChange: (raw: string) => void;
  onCommitTargetInput: () => void;
  onQuickTargetTb: (tb: number) => void;
  onExportCsv: () => void;
  onClearSelected: () => void;
  onToggleSelect: (id: string) => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onSavePlan: (name: string) => void;
  onLoadPlan: (plan: SavedStoragePlan) => void;
  onDeletePlan: (id: string) => void;
  onClose: () => void;
}

const QUICK_HDD_TARGETS = [16, 24, 30, 48] as const;

export const BasketDrawer: React.FC<Props> = ({
  open,
  selRows,
  selGb,
  targetTb,
  targetInput,
  storageBudget,
  savedPlans,
  onTargetInputChange,
  onCommitTargetInput,
  onQuickTargetTb,
  onExportCsv,
  onClearSelected,
  onToggleSelect,
  onOpenWorkbench,
  onSavePlan,
  onLoadPlan,
  onDeletePlan,
  onClose,
}) => {
  const [sortLargest, setSortLargest] = useState(true);
  const [planName, setPlanName] = useState("");

  const sortedRows = useMemo(() => {
    const arr = [...selRows];
    if (sortLargest) arr.sort((a, b) => b.orig_gb - a.orig_gb);
    return arr;
  }, [selRows, sortLargest]);

  const sheetSubtotals = useMemo(() => {
    const map: Record<string, { key: SheetKey; label: string; count: number; gb: number }> = {};
    for (const r of selRows) {
      const k = (r.sheetKey || "s1") as SheetKey;
      if (!map[k]) map[k] = { key: k, label: r.sheetLabel || k, count: 0, gb: 0 };
      map[k].count++;
      map[k].gb += r.orig_gb;
    }
    return Object.values(map);
  }, [selRows]);

  if (!open) return null;

  return (
    <div className="mt-2 max-h-[min(72dvh,580px)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 text-xs shadow-xl">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
        <div className="min-w-0">
          <strong className="text-sm">📦 보관함 &amp; HDD 용량 플래너 ({selRows.length}종)</strong>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-2xs text-[var(--muted)] tabular-nums">
            <span className="whitespace-nowrap">
              원본 합계 <strong>{fmtGB(selGb)} GB</strong> ({fmtTB(selGb)} TB · OS ≈ {fmtTiB(selGb)} TiB)
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              목표 <strong>{targetTb} TB</strong> (OS ≈ {fmtTbAsTiB(targetTb)} TiB) 대비{" "}
              <strong className={storageBudget.isOver ? "text-[var(--err)]" : "text-[var(--ok)]"}>
                {storageBudget.isOver
                  ? `⛔ ${Math.abs(storageBudget.remainingTb).toFixed(2)} TB 초과`
                  : `${storageBudget.remainingTb.toFixed(2)} TB 남음`}
              </strong>
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSortLargest((v) => !v)}
            className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)]"
          >
            {sortLargest ? "↓ 큰 용량순" : "담은 순"}
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)]"
          >
            📄 선택 CSV
          </button>
          <button
            type="button"
            disabled={selRows.length === 0}
            onClick={onClearSelected}
            className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40"
          >
            전체 비우기
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[var(--border)] px-2 py-1 font-semibold hover:bg-[var(--surface2)]"
          >
            닫기 ✕
          </button>
        </div>
      </div>

      {/* HDD Target Quick Presets + Progress */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface2)]/70 p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-[var(--muted)]">목표 HDD (10진법):</span>
          {QUICK_HDD_TARGETS.map((tb) => (
            <button
              key={tb}
              type="button"
              onClick={() => onQuickTargetTb(tb)}
              className={`rounded-md border px-2 py-0.5 font-mono font-bold ${
                targetTb === tb
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {tb}TB
            </button>
          ))}
          <label className="ml-1 flex items-center gap-1 text-[var(--muted)]">
            직접
            <input
              type="number"
              min={1}
              max={500}
              value={targetInput}
              onChange={(e) => onTargetInputChange(e.target.value)}
              onBlur={onCommitTargetInput}
              onKeyDown={(e) => {
                if (e.key === "Enter") onCommitTargetInput();
              }}
              className="w-14 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-center font-mono text-[var(--text)]"
              aria-label="보관함 목표 HDD 용량 TB"
            />
            TB
          </label>
        </div>
        {sheetSubtotals.length > 0 && (
          <div className="flex flex-wrap gap-1.5 text-2xs text-[var(--muted)] tabular-nums">
            {sheetSubtotals.map((st) => (
              <span key={st.key} className="rounded bg-[var(--surface)] px-2 py-0.5">
                {st.label}: <strong>{st.count}종</strong> ({fmtGB(st.gb)}G)
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Saved Storage Plans (Local Only) */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-[var(--muted)]">💾 보관안 저장(로컬):</span>
          <input
            value={planName}
            onChange={(e) => setPlanName(e.target.value)}
            placeholder="예: 24TB 실전안"
            className="w-36 rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs outline-none"
          />
          <button
            type="button"
            disabled={selRows.length === 0}
            onClick={() => {
              onSavePlan(planName.trim() || `보관안 ${savedPlans.length + 1} (${targetTb}TB)`);
              setPlanName("");
            }}
            className="rounded-md bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)] disabled:opacity-40"
          >
            현재 선택 저장
          </button>
        </div>
        {savedPlans.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {savedPlans.map((p) => (
              <span
                key={p.id}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs"
              >
                <button
                  type="button"
                  onClick={() => onLoadPlan(p)}
                  className="font-semibold hover:text-[var(--accent)]"
                  title={`${p.ids.length}종 · 목표 ${p.targetTb}TB 불러오기`}
                >
                  📂 {p.name} ({p.ids.length}종)
                </button>
                <button
                  type="button"
                  onClick={() => onDeletePlan(p.id)}
                  className="text-[var(--muted)] hover:text-[var(--err)]"
                  aria-label={`${p.name} 삭제`}
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Selected Items List */}
      {sortedRows.length === 0 ? (
        <div className="py-5 text-center text-[var(--muted)]">
          아직 보관함에 담긴 모델이 없습니다. 추천 목록이나 통합 카탈로그에서 체크박스를 선택해 용량을 계산해 보세요.
        </div>
      ) : (
        <div className="mt-2 max-h-60 divide-y divide-[var(--border)] overflow-y-auto">
          {sortedRows.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <span className="font-bold">{r.model}</span>
                <span className="ml-2 text-2xs text-[var(--muted)] tabular-nums">
                  {r.sheetLabel || r.sheetKey} · <span className="font-mono font-semibold">{fmtGB(r.orig_gb, r.sheetKey === "s4")} GB</span>
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {r.inf?.runnable && (
                  <button
                    type="button"
                    onClick={() => onOpenWorkbench(r)}
                    className="min-h-[30px] rounded-md bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)]"
                    aria-label={`${r.model} 워크벤치에서 분석`}
                  >
                    🔬 분석
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onToggleSelect(r.id)}
                  className="min-h-[30px] rounded-md border border-[var(--border)] px-2 py-1 text-2xs font-semibold text-[var(--muted)] hover:border-[var(--err)] hover:text-[var(--err)]"
                  aria-label={`${r.model} 보관함에서 제거`}
                >
                  ✕ 제거
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
