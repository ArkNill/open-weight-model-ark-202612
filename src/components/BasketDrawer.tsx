import React, { useEffect, useMemo, useRef, useState } from "react";
import { tMod, tSheet } from "@core/i18n";
import { buildBasketLlmMd } from "@core/llmExport";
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
  getHfLinkLabel,
  isHfSearchUrl,
  parseSelectionImportJson,
  type SelectionImportResult,
  type StorageBudget,
} from "@core/presets";
import {
  bumpClipboardReq,
  claimClipboardReq,
  isLatestClipboardReq,
  subscribeClipboardReq,
} from "@core/urlHistory";
import { MAX_URL_SELECTED } from "@core/urlState";
import type { CatalogRow, EvalResult, Locale, SavedStoragePlan, SheetKey } from "@core/types";
import { useLocale } from "../i18n";
import { GateBadge } from "./Badges";
import { CopyLlmButton } from "./CopyLlmButton";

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

function localizedHfLinkLabel(row: CatalogRow, locale: Locale): string {
  if (locale === "ko") return getHfLinkLabel(row);
  if (isHfSearchUrl(row.link_url)) return "HF Search ↗";
  if (row.sheetKey === "s4" || row.link_url.includes("/datasets/")) return "Dataset Card ↗";
  return "Model Card ↗";
}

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
  const { locale, t } = useLocale();
  const [sortLargest, setSortLargest] = useState(true);
  const [planName, setPlanName] = useState("");
  const [activeDiffPlanId, setActiveDiffPlanId] = useState<string | null>(null);
  const [trimGuideOpen, setTrimGuideOpen] = useState(false);
  const [scriptFallback, setScriptFallback] = useState<string | null>(null);
  const [importState, setImportState] = useState<SelectionImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scriptAreaRef = useRef<HTMLTextAreaElement>(null);
  const mountedRef = useRef(true);
  const scriptReqIdRef = useRef(0);
  const selIdsKey = useMemo(() => selRows.map((r) => r.id).join(","), [selRows]);

  useEffect(() => {
    mountedRef.current = true;
    const unsub = subscribeClipboardReq((seq) => {
      if (seq !== scriptReqIdRef.current) setScriptFallback(null);
    });
    return () => {
      unsub();
      mountedRef.current = false;
      if (isLatestClipboardReq(scriptReqIdRef.current)) bumpClipboardReq();
      scriptReqIdRef.current = 0;
    };
  }, []);

  useEffect(() => {
    if (isLatestClipboardReq(scriptReqIdRef.current)) bumpClipboardReq();
    scriptReqIdRef.current = 0;
    setScriptFallback(null);
  }, [open, selIdsKey, locale]);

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
    const map: Record<string, { key: SheetKey; count: number; gb: number; ids: string[] }> = {};
    for (const r of selRows) {
      const k = (r.sheetKey || "s1") as SheetKey;
      if (!map[k]) map[k] = { key: k, count: 0, gb: 0, ids: [] };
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
  const fmtCount = (n: number) => (locale === "en" ? `${n}` : `${n}종`);

  const getFitBadgeLabel = (ev: EvalResult) => {
    if (locale === "ko") return ev.badge;
    if (ev.status === "full") return `🟢 ${t("fullVram")}`;
    if (ev.status === "hybrid") return `🟡 ${t("hybridOffload")}`;
    if (ev.status === "over") return `🔴 ${t("overSpec")}`;
    return ev.badge;
  };

  const handleSavePlan = () => {
    if (selRows.length === 0) return;
    const defaultName =
      locale === "en"
        ? `Plan ${savedPlans.length + 1} (${targetTb}TB)`
        : `보관안 ${savedPlans.length + 1} (${targetTb}TB)`;
    onSavePlan(planName.trim() || defaultName);
    setPlanName("");
  };

  const handleCopyHfScript = () => {
    if (selRows.length === 0) return;
    const script = buildHfDownloadScript(selRows);
    const reqId = claimClipboardReq();
    scriptReqIdRef.current = reqId;
    const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (clip && typeof clip.writeText === "function") {
      clip.writeText(script).then(
        () => {
          if (!mountedRef.current || reqId !== scriptReqIdRef.current || !isLatestClipboardReq(reqId)) return;
          setScriptFallback(null);
          onNotify?.(
            locale === "en"
              ? `Copied HF download script for ${selRows.length} selected items!`
              : `선택 ${selRows.length}종의 HF 다운로드 명령을 복사했습니다!`,
          );
        },
        () => {
          if (!mountedRef.current || reqId !== scriptReqIdRef.current || !isLatestClipboardReq(reqId)) return;
          setScriptFallback(script);
          onNotify?.(
            locale === "en"
              ? "Clipboard access was blocked. Copy the commands from the box below."
              : "클립보드 접근이 제한되어 아래 텍스트 영역에 명령을 표시했습니다.",
          );
        },
      );
    } else {
      setScriptFallback(script);
      onNotify?.(
        locale === "en"
          ? "Clipboard API unavailable. Copy the commands from the box below."
          : "클립보드 API가 없어 아래 텍스트 영역에 명령을 표시했습니다.",
      );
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
    onNotify?.(
      locale === "en"
        ? `Saved ${selRows.length} basket items to JSON.`
        : `보관함 ${selRows.length}종을 JSON으로 저장했습니다.`,
    );
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      const msg =
        locale === "en"
          ? "Storage plan JSON exceeds the 2 MB size limit."
          : "보관안 JSON 파일 크기가 허용 상한(2 MB)을 초과합니다.";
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
      const msg =
        locale === "en"
          ? "Unable to read the storage plan JSON file."
          : "보관안 JSON 파일을 읽을 수 없습니다.";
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
        aria-label={t("importJson")}
      />

      {/* Header & Rich Actions */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] pb-2.5">
        <div className="min-w-0 max-w-full">
          <strong className="text-sm">
            {t("basketHeading")} ({fmtCount(selRows.length)})
          </strong>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-2xs text-[var(--muted)] tabular-nums">
            <span className="min-w-0 break-words">
              {t("basketUsedLabel")}{" "}
              {isTinyTotal ? (
                <>
                  <strong className="whitespace-nowrap">{fmtCompactSize(selGb)}</strong>{" "}
                  <span>
                    (<span className="whitespace-nowrap">{fmtGB(selGb, true)} GB</span> ·{" "}
                    <span className="whitespace-nowrap">{locale === "en" ? "< 0.01 TB" : "0.01 TB 미만"}</span>)
                  </span>
                </>
              ) : (
                <>
                  <strong className="whitespace-nowrap">{fmtGB(selGb)} GB</strong>{" "}
                  <span>
                    (<span className="whitespace-nowrap">{fmtTB(selGb)} TB</span> ·{" "}
                    <span className="whitespace-nowrap">OS ≈ {fmtTiB(selGb)} TiB</span>)
                  </span>
                </>
              )}
            </span>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 break-words">
              {locale === "en" ? "vs" : "목표"} <strong className="whitespace-nowrap">{targetTb} TB</strong>{" "}
              <span className="whitespace-nowrap">(OS ≈ {fmtTbAsTiB(targetTb)} TiB)</span>
              {locale === "en" ? " — " : " 대비 "}
              <strong
                className={`whitespace-nowrap ${storageBudget.isOver ? "text-[var(--err)]" : "text-[var(--ok)]"}`}
              >
                {storageBudget.isOver
                  ? `⛔ ${Math.abs(storageBudget.remainingTb).toFixed(2)} TB ${t("basketExceeded")}`
                  : `${storageBudget.remainingTb.toFixed(2)} TB ${t("basketRemaining")}`}
              </strong>
            </span>
          </div>
          {selRows.length > MAX_URL_SELECTED && (
            <div className="mt-1 text-2xs font-semibold text-[var(--warn)]">
              {locale === "en"
                ? `ℹ️ Over ${MAX_URL_SELECTED} items — use Save JSON below (URL share links include up to ${MAX_URL_SELECTED} items).`
                : `ℹ️ ${MAX_URL_SELECTED}종 초과 → 아래 JSON 저장 이용 (URL 링크에는 최대 ${MAX_URL_SELECTED}종까지만 포함)`}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <CopyLlmButton
            size="xs"
            className="min-h-[44px] min-w-[44px] justify-center sm:min-h-0 sm:min-w-0"
            disabled={selRows.length === 0}
            resetKey={`${selIdsKey}|${targetTb}|${locale}`}
            buildMarkdown={() =>
              buildBasketLlmMd({
                rows: selRows,
                selGb,
                targetTb,
                budget: storageBudget,
                locale,
              })
            }
            onNotify={onNotify}
          />
          <button
            type="button"
            disabled={selRows.length === 0}
            onClick={handleCopyHfScript}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40 sm:min-h-0 sm:min-w-0"
            title={
              locale === "en"
                ? "Copy public Hugging Face CLI download commands for selected items"
                : "선택 항목의 공개 Hugging Face CLI 다운로드 명령 복사"
            }
          >
            {t("basketScriptBtn")}
          </button>
          <button
            type="button"
            disabled={selRows.length === 0 || !onCopyBasketShareLink}
            onClick={() => onCopyBasketShareLink?.()}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40 sm:min-h-0 sm:min-w-0"
            title={
              selRows.length > MAX_URL_SELECTED
                ? locale === "en"
                  ? `Over ${MAX_URL_SELECTED} items — use Save JSON`
                  : `${MAX_URL_SELECTED}종 초과 → 아래 JSON 저장 이용`
                : locale === "en"
                  ? "Copy shareable URL including current basket selection"
                  : "현재 보관함 선택 항목이 포함된 공유 링크 복사"
            }
          >
            {t("basketShareBtn")}
          </button>
          <button
            type="button"
            disabled={runnableSelRows.length === 0 || !onAddCompareBatch}
            onClick={() => onAddCompareBatch?.(runnableSelRows.slice(0, 4))}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40 sm:min-h-0 sm:min-w-0"
            title={
              locale === "en"
                ? `Send up to 4 runnable items to VS Compare (${Math.min(4, runnableSelRows.length)} ready)`
                : `구동 가능 항목 최대 4종을 VS 비교로 보내기 (현재 ${Math.min(4, runnableSelRows.length)}종)`
            }
          >
            {t("basketCompareBtn")}
          </button>
          <button
            type="button"
            onClick={() => setSortLargest((v) => !v)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] sm:min-h-0 sm:min-w-0"
          >
            {locale === "en"
              ? sortLargest
                ? "↓ Largest"
                : "Added Order"
              : sortLargest
                ? "↓ 큰 용량순"
                : "담은 순"}
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] sm:min-h-0 sm:min-w-0"
          >
            📄 {t("exportCsv")}
          </button>
          <button
            type="button"
            disabled={selRows.length === 0}
            onClick={handleExportJson}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40 sm:min-h-0 sm:min-w-0"
          >
            💾 {t("exportJson")}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] sm:min-h-0 sm:min-w-0"
          >
            📂 {t("importJson")}
          </button>
          <button
            type="button"
            disabled={selRows.length === 0}
            onClick={onClearSelected}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold hover:border-[var(--accent)] disabled:opacity-40 sm:min-h-0 sm:min-w-0"
          >
            {t("basketClearBtn")}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] px-2 py-1 font-semibold hover:bg-[var(--surface2)] sm:min-h-0 sm:min-w-0"
          >
            {t("close")} ✕
          </button>
        </div>
      </div>

      {/* Clipboard Fallback Read-only Textarea for HF Download Script */}
      {scriptFallback !== null && selRows.length > 0 && (
        <div className="mt-2.5 space-y-1.5 rounded-lg border border-[var(--accent)]/60 bg-[var(--surface2)] p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-2xs">
            <strong className="text-[var(--text)]">
              {locale === "en" ? "📋 HF Download Commands (Manual Copy)" : "📋 HF 다운로드 명령 (직접 복사)"}
            </strong>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => scriptAreaRef.current?.select()}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)] sm:min-h-0 sm:min-w-0"
              >
                {t("copyLlmSelectAll")}
              </button>
              <button
                type="button"
                onClick={() => setScriptFallback(null)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-semibold hover:border-[var(--accent)] sm:min-h-0 sm:min-w-0"
              >
                {t("close")} ✕
              </button>
            </div>
          </div>
          <textarea
            ref={scriptAreaRef}
            readOnly
            value={scriptFallback}
            rows={5}
            aria-label={t("basketScriptBtn")}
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
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded border border-current/40 px-2 py-0.5 font-semibold sm:min-h-0 sm:min-w-0"
              >
                {t("close")} ✕
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 space-y-0.5 tabular-nums">
                <div className="font-bold text-[var(--text)]">
                  {locale === "en"
                    ? `📂 JSON Import Preview: ${importState.validIds.length} valid · ${importState.missingIds.length} missing · ${importState.mismatchedSlugs.length} slug changed · target ${importState.targetTb} TB`
                    : `📂 JSON 복원 미리보기: 유효 ${importState.validIds.length}종 · 누락 ${importState.missingIds.length}종 · 슬러그 변경 ${importState.mismatchedSlugs.length}종 · 목표 ${importState.targetTb} TB`}
                </div>
                {importState.generatedAt && (
                  <div className="text-[var(--muted)]">
                    {locale === "en" ? "Catalog Snapshot:" : "기준 카탈로그:"} {importState.generatedAt.slice(0, 10)}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={importState.validIds.length === 0}
                  onClick={() => handleApplyImport("replace")}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)] disabled:opacity-40 sm:min-h-0 sm:min-w-0"
                >
                  {locale === "en" ? "Replace Selection" : "교체 불러오기"}
                </button>
                <button
                  type="button"
                  disabled={importState.validIds.length === 0}
                  onClick={() => handleApplyImport("merge")}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-40 sm:min-h-0 sm:min-w-0"
                >
                  {locale === "en" ? "Merge with Current" : "현재에 합치기"}
                </button>
                <button
                  type="button"
                  onClick={() => setImportState(null)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-semibold text-[var(--muted)] hover:text-[var(--text)] sm:min-h-0 sm:min-w-0"
                >
                  {t("cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* HDD Target Quick Presets + Sheet Subtotals (with batch remove ×) */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface2)]/70 p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-[var(--muted)]">
            {locale === "en" ? `${t("basketTargetTb")} (Decimal):` : "목표 HDD (10진법):"}
          </span>
          {QUICK_HDD_TARGETS.map((tb) => (
            <button
              key={tb}
              type="button"
              onClick={() => onQuickTargetTb(tb)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border px-2 py-0.5 font-mono font-bold sm:min-h-0 sm:min-w-0 ${
                targetTb === tb
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {tb}TB
            </button>
          ))}
          <label className="ml-1 flex items-center gap-1 text-[var(--muted)]">
            {locale === "en" ? "Custom" : "직접"}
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
              className="min-h-[44px] w-14 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-center font-mono text-[var(--text)] sm:min-h-0"
              aria-label={t("basketTargetTb")}
            />
            TB
          </label>
          {storageBudget.isOver && (
            <button
              type="button"
              onClick={() => setTrimGuideOpen((v) => !v)}
              aria-expanded={trimGuideOpen}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border px-2 py-0.5 font-bold transition sm:min-h-0 sm:min-w-0 ${
                trimGuideOpen
                  ? "border-[var(--err)] bg-[var(--err)] text-white"
                  : "border-[var(--err)] bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
              }`}
            >
              {locale === "en" ? "✂️ Trim Over Budget" : "✂️ 초과분 줄이기"} {trimGuideOpen ? "▴" : "▾"}
            </button>
          )}
        </div>
        {sheetSubtotals.length > 0 && (
          <div className="flex flex-wrap gap-1.5 text-2xs text-[var(--muted)] tabular-nums">
            {sheetSubtotals.map((st) => {
              const sheetTitle = tSheet(st.key, locale, "short");
              return (
                <span key={st.key} className="inline-flex items-center gap-1 rounded bg-[var(--surface)] px-2 py-0.5">
                  <span>
                    {sheetTitle}: <strong>{fmtCount(st.count)}</strong> (
                    {st.gb > 0 && st.gb < 1 ? fmtCompactSize(st.gb) : `${fmtGB(st.gb)}G`})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSheetIds(st.ids)}
                    className="ml-0.5 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded px-0.5 font-bold text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--err)] sm:min-h-0 sm:min-w-0"
                    aria-label={
                      locale === "en"
                        ? `Remove all ${st.count} items from ${sheetTitle}`
                        : `${sheetTitle} 항목 ${st.count}종 모두 제거`
                    }
                    title={
                      locale === "en"
                        ? `Remove all ${st.count} items from ${sheetTitle}`
                        : `${sheetTitle} 항목 ${st.count}종 일괄 제거`
                    }
                  >
                    ×
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Over-Budget Trim Guide */}
      {storageBudget.isOver && trimGuideOpen && (
        <div className="mt-2.5 space-y-2 rounded-lg border border-[var(--err)]/50 bg-[var(--b-err-bg)]/40 p-2.5 text-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-[var(--text)]">
              {singleRemovalFixes.length > 0
                ? locale === "en"
                  ? `${t("basketOverTrimTitle")} (${singleRemovalFixes.length} items · smallest sacrifice first)`
                  : `✂️ 1종만 제외하면 즉시 목표(${targetTb} TB) 이내로 들어오는 항목 (${singleRemovalFixes.length}종 · 희생 최소순)`
                : locale === "en"
                  ? `✂️ Removing 1 item cannot clear the ${Math.abs(storageBudget.remainingTb).toFixed(2)} TB overage — top 5 largest items`
                  : `✂️ 단일 제외로 초과(${Math.abs(storageBudget.remainingTb).toFixed(2)} TB) 해소 불가 — 용량 상위 5종`}
            </strong>
            <button
              type="button"
              onClick={() => setTrimGuideOpen(false)}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[var(--muted)] hover:text-[var(--text)] sm:min-h-0 sm:min-w-0"
            >
              {t("close")} ✕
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
                        ? locale === "en"
                          ? `→ ${afterRemainingTb.toFixed(2)} TB remaining if removed`
                          : `→ 제외 시 ${afterRemainingTb.toFixed(2)} TB 남음`
                        : locale === "en"
                          ? `→ ${Math.abs(afterRemainingTb).toFixed(2)} TB over if removed`
                          : `→ 제외 시 ${Math.abs(afterRemainingTb).toFixed(2)} TB 초과`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleSelect(r.id)}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md border border-[var(--err)]/60 bg-[var(--b-err-bg)] px-2 py-0.5 font-bold text-[var(--b-err-fg)] hover:opacity-90 sm:min-h-0 sm:min-w-0"
                  >
                    ✕ {locale === "en" ? "Remove" : "제외"}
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
            <span className="font-bold text-[var(--muted)]">
              {locale === "en" ? "💾 Saved Plans (Local):" : "💾 보관안 저장(로컬):"}
            </span>
            <input
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && selRows.length > 0) {
                  e.preventDefault();
                  handleSavePlan();
                }
              }}
              placeholder={t("basketPlanPlaceholder")}
              className="min-h-[44px] w-40 max-w-full rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs outline-none sm:min-h-0"
            />
            <button
              type="button"
              disabled={selRows.length === 0}
              onClick={handleSavePlan}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)] disabled:opacity-40 sm:min-h-0 sm:min-w-0"
            >
              {t("basketSavePlan")}
            </button>
            {savedPlans.length >= 8 && (
              <span className="text-3xs font-semibold text-[var(--warn)]">
                {locale === "en"
                  ? "⚠️ Max 8 plans stored — saving another replaces the oldest plan."
                  : "⚠️ 최대 8개 보관 중 — 새로 저장 시 가장 오래된 보관안이 대체됩니다"}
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
                    className={`inline-flex max-w-full items-center gap-0.5 rounded-lg border text-2xs transition sm:gap-1 sm:px-2 sm:py-0.5 ${
                      isPreview
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveDiffPlanId((cur) => (cur === p.id ? null : p.id))}
                      aria-expanded={isPreview}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center px-2 py-1 text-left font-semibold [overflow-wrap:anywhere] hover:text-[var(--accent)] sm:min-h-0 sm:min-w-0 sm:px-0 sm:py-0"
                      title={
                        locale === "en"
                          ? `Preview diff for ${p.ids.length} items · target ${p.targetTb}TB`
                          : `${p.ids.length}종 · 목표 ${p.targetTb}TB 차이 미리보기`
                      }
                    >
                      📂 {p.name} ({fmtCount(p.ids.length)})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeDiffPlanId === p.id) setActiveDiffPlanId(null);
                        onDeletePlan(p.id);
                      }}
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--err)] sm:min-h-0 sm:min-w-0"
                      aria-label={locale === "en" ? `Delete ${p.name}` : `${p.name} 삭제`}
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
            <div className="min-w-0 max-w-full space-y-0.5">
              <div className="font-bold [overflow-wrap:anywhere] text-[var(--text)]">
                📂 {activeDiffPlan.name} <span className="font-normal text-[var(--muted)]">({activeDiffPlan.savedAt})</span>
              </div>
              <div className="text-[var(--text)]">
                {locale === "en" ? "Common" : "공통"} <strong>{activeDiff.commonIds.length}</strong> ·{" "}
                {locale === "en" ? "Added" : "추가"}{" "}
                <strong className="text-[var(--ok)]">
                  +{activeDiff.addedIds.length} (+{fmtGB(activeDiff.addedGb)} GB)
                </strong>{" "}
                · {locale === "en" ? "Removed" : "빠짐"}{" "}
                <strong className="text-[var(--err)]">
                  -{activeDiff.removedIds.length} (-{fmtGB(activeDiff.removedGb)} GB)
                </strong>{" "}
                · {locale === "en" ? "Target" : "목표"} <strong>{targetTb}→{activeDiffPlan.targetTb}TB</strong>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleApplyPlanMode(activeDiffPlan, "replace")}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)] sm:min-h-0 sm:min-w-0"
              >
                {locale === "en" ? "Replace Selection" : "교체 불러오기"}
              </button>
              <button
                type="button"
                onClick={() => handleApplyPlanMode(activeDiffPlan, "merge")}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)] sm:min-h-0 sm:min-w-0"
              >
                {locale === "en" ? "Merge with Current" : "현재에 합치기"}
              </button>
              <button
                type="button"
                onClick={() => setActiveDiffPlanId(null)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-semibold text-[var(--muted)] hover:text-[var(--text)] sm:min-h-0 sm:min-w-0"
              >
                {t("cancel")}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Selected Items List */}
      {sortedRows.length === 0 ? (
        <div className="py-5 text-center text-[var(--muted)]">{t("basketEmpty")}</div>
      ) : (
        <div className="mt-2 max-h-60 divide-y divide-[var(--border)] overflow-y-auto">
          {sortedRows.map((r) => {
            const ev = evalMap?.get(r.id);
            const rowIsDs = r.sheetKey === "s4";
            const rowSheetKey = (r.sheetKey || "s1") as SheetKey;
            const fitCls =
              ev?.status === "full" ? "b-ok" : ev?.status === "hybrid" ? "b-warn" : ev?.status === "over" ? "b-err" : "b-data";

            return (
              <div key={r.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold [overflow-wrap:anywhere]">{r.model}</span>
                    {r.inf?.runnable && ev && <span className={`badge badge-wrap ${fitCls}`}>{getFitBadgeLabel(ev)}</span>}
                    <GateBadge lic={r.lic} />
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-[var(--muted)] tabular-nums">
                    <span>{tSheet(rowSheetKey, locale, "short")}</span>
                    <span>{tMod(r.mod, locale)}</span>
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
                      {localizedHfLinkLabel(r, locale)}
                    </a>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                  {r.inf?.runnable && (
                    <button
                      type="button"
                      onClick={() => onOpenWorkbench(r)}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)] sm:min-h-[30px] sm:min-w-0"
                      aria-label={
                        locale === "en" ? `Analyze ${r.model} in Workbench` : `${r.model} 워크벤치에서 분석`
                      }
                    >
                      🔬 {locale === "en" ? "Analyze" : "분석"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleSelect(r.id)}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--border)] px-2 py-1 text-2xs font-semibold text-[var(--muted)] hover:border-[var(--err)] hover:text-[var(--err)] sm:min-h-[30px] sm:min-w-0"
                    aria-label={
                      locale === "en" ? `Remove ${r.model} from basket` : `${r.model} 보관함에서 제거`
                    }
                  >
                    ✕ {locale === "en" ? "Remove" : "제거"}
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
