import React, { useMemo, useRef, useState } from "react";
import {
  buildHfDownloadScript,
  buildSelectionExportJson,
  calcStoragePlanDiff,
  findSingleRemovalFixes,
  fmtCompactSize,
  fmtGB,
  fmtTB,
  fmtTbAsTiB,
  fmtTiB,
  getGatedKind,
  getHfLinkLabel,
  parseSelectionImportJson,
  type SelectionImportResult,
  type StorageBudget,
} from "@core/presets";
import { MAX_URL_SELECTED } from "@core/urlState";
import type { CatalogRow, EvalResult, SavedStoragePlan, SheetKey } from "@core/types";

interface Props {
  open: boolean;
  selRows: CatalogRow[];
  selGb: number;
  targetTb: number;
  targetInput: string;
  storageBudget: StorageBudget;
  savedPlans: SavedStoragePlan[];
  evalMap?: Map<string, EvalResult>;
  rowsById?: Record<string, CatalogRow>;
  catalogGeneratedAt?: string;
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
  onAddCompareBatch?: (rows: CatalogRow[]) => void;
  onCopyBasketShareLink?: () => void;
  onImportSelectionJson?: (validIds: string[], targetTb: number, mode: "replace" | "merge") => void;
  onLoadPlanMode?: (plan: SavedStoragePlan, mode: "replace" | "merge") => void;
  onRemoveBatch?: (ids: string[]) => void;
  onNotify?: (msg: string) => void;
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
  evalMap,
  rowsById,
  catalogGeneratedAt = "",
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
  onAddCompareBatch,
  onCopyBasketShareLink,
  onImportSelectionJson,
  onLoadPlanMode,
  onRemoveBatch,
  onNotify,
}) => {
  const [sortLargest, setSortLargest] = useState(true);
  const [planName, setPlanName] = useState("");
  const [activeDiffPlanId, setActiveDiffPlanId] = useState<string | null>(null);
  const [trimGuideOpen, setTrimGuideOpen] = useState(false);
  const [scriptFallback, setScriptFallback] = useState<string | null>(null);
  const [importState, setImportState] = useState<SelectionImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scriptAreaRef = useRef<HTMLTextAreaElement>(null);

  const effectiveRowsById = useMemo<Record<string, CatalogRow>>(() => {
    if (rowsById) return rowsById;
    return Object.fromEntries(selRows.map((r) => [r.id, r]));
  }, [rowsById, selRows]);

  const currentSelectedSet = useMemo(() => new Set(selRows.map((r) => r.id)), [selRows]);
  const runnableSelRows = useMemo(() => selRows.filter((r) => r.inf?.runnable), [selRows]);

  const sortedRows = useMemo(() => {
    const arr = [...selRows];
    if (sortLargest) arr.sort((a, b) => b.orig_gb - a.orig_gb);
    return arr;
  }, [selRows, sortLargest]);

  const sheetSubtotals = useMemo(() => {
    const map: Record<string, { key: SheetKey; label: string; count: number; gb: number; ids: string[] }> = {};
    for (const r of selRows) {
      const k = (r.sheetKey || "s1") as SheetKey;
      if (!map[k]) map[k] = { key: k, label: r.sheetLabel || k, count: 0, gb: 0, ids: [] };
      map[k].count++;
      map[k].gb += r.orig_gb;
      map[k].ids.push(r.id);
    }
    return Object.values(map);
  }, [selRows]);

  const activeDiffPlan = useMemo(
    () => (activeDiffPlanId ? savedPlans.find((p) => p.id === activeDiffPlanId) || null : null),
    [activeDiffPlanId, savedPlans],
  );

  const activeDiff = useMemo(() => {
    if (!activeDiffPlan) return null;
    return calcStoragePlanDiff(currentSelectedSet, activeDiffPlan, effectiveRowsById, selGb, targetTb);
  }, [activeDiffPlan, currentSelectedSet, effectiveRowsById, selGb, targetTb]);

  const singleRemovalFixes = useMemo(
    () => (storageBudget.isOver ? findSingleRemovalFixes(selRows, selGb, targetTb) : []),
    [storageBudget.isOver, selRows, selGb, targetTb],
  );

  const topLargestRows = useMemo(
    () => [...selRows].sort((a, b) => b.orig_gb - a.orig_gb).slice(0, 5),
    [selRows],
  );

  if (!open) return null;

  const isTinyTotal = selGb > 0 && selGb < 1;

  const handleSavePlan = () => {
    if (selRows.length === 0) return;
    onSavePlan(planName.trim() || `보관안 ${savedPlans.length + 1} (${targetTb}TB)`);
    setPlanName("");
  };

  const handleCopyHfScript = () => {
    if (selRows.length === 0) return;
    const script = buildHfDownloadScript(selRows);
    const clip = navigator.clipboard;
    if (clip && typeof clip.writeText === "function") {
      clip.writeText(script).then(
        () => {
          setScriptFallback(null);
          onNotify?.(`선택 ${selRows.length}종의 HF 다운로드 명령을 복사했습니다!`);
        },
        () => {
          setScriptFallback(script);
          onNotify?.("클립보드 접근이 제한되어 아래 텍스트 영역에 명령을 표시했습니다.");
        },
      );
    } else {
      setScriptFallback(script);
      onNotify?.("클립보드 API가 없어 아래 텍스트 영역에 명령을 표시했습니다.");
    }
  };

  const handleExportJson = () => {
    if (selRows.length === 0) return;
    const json = buildSelectionExportJson(selRows, targetTb, catalogGeneratedAt);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `open-weight-model-ark-selection-${selRows.length}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(`보관함 ${selRows.length}종을 JSON으로 저장했습니다.`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      const msg = "보관안 JSON 파일 크기가 허용 상한(2 MB)을 초과합니다.";
      setImportState({ ok: false, error: msg });
      onNotify?.(msg);
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseSelectionImportJson(text, effectiveRowsById);
      setImportState(parsed);
      if (!parsed.ok) onNotify?.(parsed.error);
    } catch {
      const msg = "보관안 JSON 파일을 읽을 수 없습니다.";
      setImportState({ ok: false, error: msg });
      onNotify?.(msg);
    }
  };

  const handleApplyImport = (mode: "replace" | "merge") => {
    if (!importState || !importState.ok || importState.validIds.length === 0) return;
    if (onImportSelectionJson) {
      onImportSelectionJson(importState.validIds, importState.targetTb, mode);
    } else {
      for (const id of importState.validIds) {
        if (!currentSelectedSet.has(id)) onToggleSelect(id);
      }
      if (mode === "replace") onQuickTargetTb(importState.targetTb);
    }
    setImportState(null);
  };

  const handleRemoveSheetIds = (ids: string[]) => {
    if (ids.length === 0) return;
    if (onRemoveBatch) onRemoveBatch(ids);
    else ids.forEach((id) => onToggleSelect(id));
  };

  const handleApplyPlanMode = (plan: SavedStoragePlan, mode: "replace" | "merge") => {
    if (onLoadPlanMode) {
      onLoadPlanMode(plan, mode);
    } else if (mode === "replace") {
      onLoadPlan(plan);
    } else if (activeDiff) {
      activeDiff.addedIds.forEach((id) => onToggleSelect(id));
    }
    setActiveDiffPlanId(null);
  };

  return (
    <div className="mt-2 max-h-[min(76dvh,640px)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 text-xs shadow-xl">
      {/* Hidden JSON File Picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportFile}
        className="hidden"
        aria-label="보관안 JSON 파일 불러오기"
      />

      {/* Header & Rich Actions */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] pb-2.5">
        <div className="min-w-0">
          <strong className="text-sm">📦 보관함 &amp; HDD 용량 플래너 ({selRows.length}종)</strong>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-2xs text-[var(--muted)] tabular-nums">
            <span className="whitespace-nowrap">
              원본 합계{" "}
              {isTinyTotal ? (
                <>
                  <strong>{fmtCompactSize(selGb)}</strong> ({fmtGB(selGb, true)} GB · 0.01 TB 미만)
                </>
              ) : (
                <>
                  <strong>{fmtGB(selGb)} GB</strong> ({fmtTB(selGb)} TB · OS ≈ {fmtTiB(selGb)} TiB)
                </>
              )}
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
          {selRows.length > MAX_URL_SELECTED && (
            <div className="mt-1 text-2xs font-semibold text-[var(--warn)]">
              ℹ️ {MAX_URL_SELECTED}종 초과 → 아래 JSON 저장 이용 (URL 링크에는 최대 {MAX_URL_SELECTED}종까지만 포함)
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={selRows.length === 0}
            onClick={handleCopyHfScript}
            className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40"
            title="선택 항목의 공개 Hugging Face CLI 다운로드 명령 복사"
          >
            📋 HF 다운로드 명령
          </button>
          <button
            type="button"
            disabled={selRows.length === 0 || !onCopyBasketShareLink}
            onClick={() => onCopyBasketShareLink?.()}
            className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40"
            title={
              selRows.length > MAX_URL_SELECTED
                ? `${MAX_URL_SELECTED}종 초과 → 아래 JSON 저장 이용`
                : "현재 보관함 선택 항목이 포함된 공유 링크 복사"
            }
          >
            🔗 보관함 링크
          </button>
          <button
            type="button"
            disabled={runnableSelRows.length === 0 || !onAddCompareBatch}
            onClick={() => onAddCompareBatch?.(runnableSelRows.slice(0, 4))}
            className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40"
            title={`구동 가능 항목 최대 4종을 VS 비교로 보내기 (현재 ${Math.min(4, runnableSelRows.length)}종)`}
          >
            ⚖️ VS 보내기
          </button>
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
            onClick={handleExportJson}
            className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40"
          >
            💾 JSON 저장
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)]"
          >
            📂 JSON 복원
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

      {/* Clipboard Fallback Read-only Textarea for HF Download Script */}
      {scriptFallback !== null && selRows.length > 0 && (
        <div className="mt-2.5 space-y-1.5 rounded-lg border border-[var(--accent)]/60 bg-[var(--surface2)] p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-2xs">
            <strong className="text-[var(--text)]">📋 HF 다운로드 명령 (직접 복사)</strong>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => scriptAreaRef.current?.select()}
                className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)]"
              >
                전체 선택
              </button>
              <button
                type="button"
                onClick={() => setScriptFallback(null)}
                className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)]"
              >
                닫기 ✕
              </button>
            </div>
          </div>
          <textarea
            ref={scriptAreaRef}
            readOnly
            value={scriptFallback}
            rows={5}
            aria-label="HF 다운로드 명령 스크립트"
            className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] p-2 font-mono text-2xs text-[var(--text)] outline-none"
          />
        </div>
      )}

      {/* JSON Import Preview Banner (Read-only parsing; zero URL/command execution) */}
      {importState && (
        <div
          className={`mt-2.5 rounded-lg border p-2.5 text-2xs ${
            importState.ok
              ? "border-[var(--accent)]/60 bg-[var(--accent-soft)]"
              : "border-[var(--err)] bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
          }`}
        >
          {!importState.ok ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>⚠️ {importState.error}</span>
              <button
                type="button"
                onClick={() => setImportState(null)}
                className="rounded border border-current/40 px-2 py-0.5 font-semibold"
              >
                닫기 ✕
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 space-y-0.5 tabular-nums">
                <div className="font-bold text-[var(--text)]">
                  📂 JSON 복원 미리보기: 유효 {importState.validIds.length}종 · 누락 {importState.missingIds.length}종 · 슬러그 변경{" "}
                  {importState.mismatchedSlugs.length}종 · 목표 {importState.targetTb} TB
                </div>
                {importState.generatedAt && (
                  <div className="text-[var(--muted)]">기준 카탈로그: {importState.generatedAt.slice(0, 10)}</div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={importState.validIds.length === 0}
                  onClick={() => handleApplyImport("replace")}
                  className="rounded-md bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)] disabled:opacity-40"
                >
                  교체 불러오기
                </button>
                <button
                  type="button"
                  disabled={importState.validIds.length === 0}
                  onClick={() => handleApplyImport("merge")}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-40"
                >
                  현재에 합치기
                </button>
                <button
                  type="button"
                  onClick={() => setImportState(null)}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-semibold text-[var(--muted)] hover:text-[var(--text)]"
                >
                  취소
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* HDD Target Quick Presets + Sheet Subtotals (with batch remove ×) */}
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
          {storageBudget.isOver && (
            <button
              type="button"
              onClick={() => setTrimGuideOpen((v) => !v)}
              aria-expanded={trimGuideOpen}
              className={`rounded-md border px-2 py-0.5 font-bold transition ${
                trimGuideOpen
                  ? "border-[var(--err)] bg-[var(--err)] text-white"
                  : "border-[var(--err)] bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
              }`}
            >
              ✂️ 초과분 줄이기 {trimGuideOpen ? "▴" : "▾"}
            </button>
          )}
        </div>
        {sheetSubtotals.length > 0 && (
          <div className="flex flex-wrap gap-1.5 text-2xs text-[var(--muted)] tabular-nums">
            {sheetSubtotals.map((st) => (
              <span key={st.key} className="inline-flex items-center gap-1 rounded bg-[var(--surface)] px-2 py-0.5">
                <span>
                  {st.label}: <strong>{st.count}종</strong> (
                  {st.gb > 0 && st.gb < 1 ? fmtCompactSize(st.gb) : `${fmtGB(st.gb)}G`})
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveSheetIds(st.ids)}
                  className="ml-0.5 rounded px-0.5 font-bold text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--err)]"
                  aria-label={`${st.label} 항목 ${st.count}종 모두 제거`}
                  title={`${st.label} 항목 ${st.count}종 일괄 제거`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Over-Budget Trim Guide */}
      {storageBudget.isOver && trimGuideOpen && (
        <div className="mt-2.5 space-y-2 rounded-lg border border-[var(--err)]/50 bg-[var(--b-err-bg)]/40 p-2.5 text-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-[var(--text)]">
              {singleRemovalFixes.length > 0
                ? `✂️ 1종만 제외하면 즉시 목표(${targetTb} TB) 이내로 들어오는 항목 (${singleRemovalFixes.length}종 · 희생 최소순)`
                : `✂️ 단일 제외로 초과(${Math.abs(storageBudget.remainingTb).toFixed(2)} TB) 해소 불가 — 용량 상위 5종`}
            </strong>
            <button
              type="button"
              onClick={() => setTrimGuideOpen(false)}
              className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[var(--muted)] hover:text-[var(--text)]"
            >
              접기 ✕
            </button>
          </div>
          <div className="space-y-1">
            {(singleRemovalFixes.length > 0 ? singleRemovalFixes.slice(0, 6) : topLargestRows).map((r) => {
              const afterRemainingTb = targetTb - (selGb - r.orig_gb) / 1000;
              return (
                <div
                  key={`trim-${r.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
                >
                  <div className="min-w-0 flex-1 tabular-nums">
                    <span className="font-bold text-[var(--text)]">{r.model}</span>
                    <span className="ml-1.5 font-mono text-[var(--muted)]">
                      ({fmtGB(r.orig_gb, r.sheetKey === "s4")} GB)
                    </span>
                    <span className={`ml-1.5 font-semibold ${afterRemainingTb >= 0 ? "text-[var(--ok)]" : "text-[var(--err)]"}`}>
                      {afterRemainingTb >= 0
                        ? `→ 제외 시 ${afterRemainingTb.toFixed(2)} TB 남음`
                        : `→ 제외 시 ${Math.abs(afterRemainingTb).toFixed(2)} TB 초과`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleSelect(r.id)}
                    className="shrink-0 rounded-md border border-[var(--err)]/60 bg-[var(--b-err-bg)] px-2 py-0.5 font-bold text-[var(--b-err-fg)] hover:opacity-90"
                  >
                    ✕ 제외
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Saved Storage Plans (Local Only) + Enter-to-Save + Diff Preview */}
      <div className="mt-2.5 space-y-2 border-b border-[var(--border)] pb-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-[var(--muted)]">💾 보관안 저장(로컬):</span>
            <input
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && selRows.length > 0) {
                  e.preventDefault();
                  handleSavePlan();
                }
              }}
              placeholder="예: 24TB 실전안 (Enter)"
              className="w-40 rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs outline-none"
            />
            <button
              type="button"
              disabled={selRows.length === 0}
              onClick={handleSavePlan}
              className="rounded-md bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)] disabled:opacity-40"
            >
              현재 선택 저장
            </button>
            {savedPlans.length >= 8 && (
              <span className="text-3xs font-semibold text-[var(--warn)]">
                ⚠️ 최대 8개 보관 중 — 새로 저장 시 가장 오래된 보관안이 대체됩니다
              </span>
            )}
          </div>
          {savedPlans.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {savedPlans.map((p) => {
                const isPreview = activeDiffPlanId === p.id;
                return (
                  <span
                    key={p.id}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-2xs transition ${
                      isPreview
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveDiffPlanId((cur) => (cur === p.id ? null : p.id))}
                      aria-expanded={isPreview}
                      className="font-semibold hover:text-[var(--accent)]"
                      title={`${p.ids.length}종 · 목표 ${p.targetTb}TB 차이 미리보기`}
                    >
                      📂 {p.name} ({p.ids.length}종)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeDiffPlanId === p.id) setActiveDiffPlanId(null);
                        onDeletePlan(p.id);
                      }}
                      className="text-[var(--muted)] hover:text-[var(--err)]"
                      aria-label={`${p.name} 삭제`}
                    >
                      ✕
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Expanded Saved Plan Diff Preview Card */}
        {activeDiffPlan && activeDiff && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/60 bg-[var(--accent-soft)] p-2.5 text-2xs tabular-nums">
            <div className="min-w-0 space-y-0.5">
              <div className="font-bold text-[var(--text)]">
                📂 {activeDiffPlan.name} <span className="font-normal text-[var(--muted)]">({activeDiffPlan.savedAt})</span>
              </div>
              <div className="text-[var(--text)]">
                공통 <strong>{activeDiff.commonIds.length}</strong> · 추가{" "}
                <strong className="text-[var(--ok)]">
                  +{activeDiff.addedIds.length} (+{fmtGB(activeDiff.addedGb)} GB)
                </strong>{" "}
                · 빠짐{" "}
                <strong className="text-[var(--err)]">
                  -{activeDiff.removedIds.length} (-{fmtGB(activeDiff.removedGb)} GB)
                </strong>{" "}
                · 목표 <strong>{targetTb}→{activeDiffPlan.targetTb}TB</strong>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleApplyPlanMode(activeDiffPlan, "replace")}
                className="rounded-md bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)]"
              >
                교체 불러오기
              </button>
              <button
                type="button"
                onClick={() => handleApplyPlanMode(activeDiffPlan, "merge")}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
              >
                현재에 합치기
              </button>
              <button
                type="button"
                onClick={() => setActiveDiffPlanId(null)}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-semibold text-[var(--muted)] hover:text-[var(--text)]"
              >
                취소
              </button>
            </div>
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
          {sortedRows.map((r) => {
            const ev = evalMap?.get(r.id);
            const gated = getGatedKind(r.lic);
            const rowIsDs = r.sheetKey === "s4";
            const fitCls =
              ev?.status === "full" ? "b-ok" : ev?.status === "hybrid" ? "b-warn" : ev?.status === "over" ? "b-err" : "b-data";

            return (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold break-words [overflow-wrap:anywhere]">{r.model}</span>
                    {r.inf?.runnable && ev && <span className={`badge ${fitCls}`}>{ev.badge}</span>}
                    {gated && (
                      <span className="badge b-warn" title={r.lic}>
                        🔒 gated{gated !== "gated" ? `:${gated}` : ""}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-[var(--muted)] tabular-nums">
                    <span>{r.sheetLabel || r.sheetKey}</span>
                    <span className="font-mono font-semibold text-[var(--text)]">
                      {r.orig_gb > 0 && r.orig_gb < 0.001
                        ? `${fmtCompactSize(r.orig_gb)} (${fmtGB(r.orig_gb, rowIsDs)} GB)`
                        : `${fmtGB(r.orig_gb, rowIsDs)} GB`}
                    </span>
                    <a
                      href={r.link_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[var(--accent)] hover:underline"
                    >
                      {getHfLinkLabel(r)}
                    </a>
                  </div>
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
            );
          })}
        </div>
      )}
    </div>
  );
};
