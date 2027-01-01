import React, { useMemo, useState } from "react";
import { compareByCapability } from "@core/capability";
import {
  COMPARE_OUTPUT_OPTIONS,
  COMPARE_PROMPT_OPTIONS,
  buildCompareItems,
  clearCompareOpponents,
  computeCompareDelta,
  cycleCompareSlot,
  findMaxCommonComparePrompt,
  pinCompareBase,
  replaceCompareSlot,
  type CompareItem,
} from "@core/compare";
import { tPresetGroup } from "@core/i18n";
import { buildCompareLlmMd } from "@core/llmExport";
import { NVME_SPILL_THRESHOLD_GB } from "@core/perf";
import {
  HW_PRESETS,
  PRESET_GROUPS,
  activePresetId,
  fmtCtx,
  fmtCtxK,
  fmtGB,
  fmtNum,
  fmtSecMs,
  getHwBudget,
  isConstantStateRow,
  isLlmRole,
  isMediaRole,
} from "@core/presets";
import type {
  CatalogRow,
  CompareOutputTokens,
  ComparePromptLen,
  HwSpec,
  Locale,
  TaxonomyV3,
} from "@core/types";
import { ModBadge, PrecBadge } from "@components/Badges";
import { CopyLlmButton } from "@components/CopyLlmButton";
import { MemoryStackBar } from "@components/MemoryStackBar";
import { useLocale } from "../i18n";

interface Props {
  allRows: CatalogRow[];
  compareSlugs: string[];
  hw: HwSpec;
  taxonomy: TaxonomyV3;
  comparePrompt?: ComparePromptLen;
  onChangeComparePrompt?: (p: ComparePromptLen) => void;
  compareOut?: CompareOutputTokens;
  onChangeCompareOut?: (o: CompareOutputTokens) => void;
  onChangeHw?: (hw: HwSpec) => void;
  onChangeCompareSlugs: (slugs: string[]) => void;
  onOpenWorkbench: (
    row: CatalogRow,
    opts?: { promptLen?: number; outputTokens?: CompareOutputTokens },
  ) => void;
  onCopyShareLink: () => void;
  onNotify?: (msg: string) => void;
}

function renderSpeedSummary(
  item: CompareItem,
  idx: number,
  baseItem: CompareItem | null,
  activeOut: CompareOutputTokens,
  locale: Locale,
): React.ReactNode {
  const isEn = locale === "en";
  const { perf, completion } = item;
  const delta = idx > 0 && baseItem ? computeCompareDelta(baseItem, item, locale) : null;
  const deltaCls =
    delta?.tone === "ok"
      ? "text-[var(--ok)]"
      : delta?.tone === "warn"
        ? "text-[var(--warn)]"
        : "text-[var(--muted)]";
  const isExtremeFallback =
    item.ev.status === "over" ||
    (perf?.kind === "llm" && perf.ssdSpillGb > NVME_SPILL_THRESHOLD_GB);

  if (item.cfg?.engineBlocked) {
    return (
      <div className="font-sans font-bold text-[var(--err)]">
        {isEn ? "⛔ Platform Unsupported" : "⛔ 플랫폼 미지원"}
      </div>
    );
  }

  if (perf?.kind === "llm") {
    if (perf.memoryUnsupported) {
      return (
        <div className="space-y-0.5">
          <div className="font-sans font-bold text-[var(--err)]">
            {isEn ? "⛔ Exceeds engine memory limit (N/A)" : "⛔ 엔진 메모리 한도 초과 (실행 불가)"}
          </div>
          {completion && !completion.fitsContext && (
            <div className="font-sans text-2xs font-semibold text-[var(--warn)]">
              {isEn ? "⚠️ Also exceeds context limit" : "⚠️ 문맥 상한도 초과"}
            </div>
          )}
        </div>
      );
    }
    return (
      <div className="space-y-0.5">
        {completion?.fitsContext ? (
          <div className={`font-bold ${isExtremeFallback ? "text-[var(--warn)]" : "text-[var(--ok)]"}`}>
            {isEn
              ? `⏱️ ~${fmtSecMs(completion.totalSec, locale)} (${activeOut} tok)`
              : `⏱️ ${activeOut}토큰 약 ${fmtSecMs(completion.totalSec, locale)}`}
            {isExtremeFallback && (
              <span className="ml-1 font-sans text-3xs font-semibold">
                {isEn ? "(Extreme Est.)" : "(극한 컷 추정)"}
              </span>
            )}
          </div>
        ) : (
          <div className="font-sans font-bold text-[var(--warn)]">
            {isEn ? "⚠️ Context overflow (shorten prompt)" : "⚠️ 문맥 초과 (입력 축소 필요)"}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-1.5 text-2xs text-[var(--muted)]">
          <span className="whitespace-nowrap">Decode {fmtNum(perf.decodeTps)} tok/s</span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">TTFT {fmtSecMs(perf.ttftSec, locale)}</span>
        </div>
        {delta && <div className={`font-sans text-2xs font-bold ${deltaCls}`}>{delta.text}</div>}
      </div>
    );
  }

  if (perf?.kind === "media") {
    if (perf.memoryUnsupported) {
      return (
        <div className="font-sans font-bold text-[var(--err)]">
          {perf.memoryUnsupportedReason === "below_min_swap_vram"
            ? isEn
              ? "⛔ Below BlockSwap min VRAM (N/A)"
              : "⛔ BlockSwap 최소 VRAM 미달 (실행 불가)"
            : isEn
              ? "⛔ Exceeds memory limit (N/A)"
              : "⛔ 메모리 한도 초과 (실행 불가)"}
        </div>
      );
    }
    return (
      <div className="space-y-0.5">
        <div>
          {isEn
            ? `⏱️ ${fmtSecMs(perf.totalSec, locale)} (${perf.steps} steps)`
            : `⏱️ ${fmtSecMs(perf.totalSec, locale)} (${perf.steps}스텝)`}
          {perf.virtualMultiNode && (
            <span className="ml-1 font-sans text-3xs font-semibold text-[var(--warn)]">
              {isEn ? "(Virtual Pooled)" : "(가상 합산)"}
            </span>
          )}
        </div>
        {delta && <div className={`font-sans text-2xs font-bold ${deltaCls}`}>{delta.text}</div>}
      </div>
    );
  }

  if (perf?.kind === "rag") {
    if (perf.memoryUnsupported) {
      return (
        <div className="font-sans font-bold text-[var(--err)]">
          {isEn ? "⛔ Exceeds memory limit (N/A)" : "⛔ 메모리 한도 초과 (실행 불가)"}
        </div>
      );
    }
    return (
      <div className="space-y-0.5">
        <div>
          {isEn ? `⚡ ${fmtNum(perf.docsPerSec, 0)} chunks/s` : `⚡ ${fmtNum(perf.docsPerSec, 0)} 청크/초`}
        </div>
        {delta && <div className={`font-sans text-2xs font-bold ${deltaCls}`}>{delta.text}</div>}
      </div>
    );
  }

  if (perf?.kind === "audio") {
    if (perf.memoryUnsupported) {
      return (
        <div className="font-sans font-bold text-[var(--err)]">
          {isEn ? "⛔ Exceeds memory limit (N/A)" : "⛔ 메모리 한도 초과 (실행 불가)"}
        </div>
      );
    }
    return (
      <div className="space-y-0.5">
        <div>🎙️ RTF {perf.rtf.toFixed(2)}</div>
        {delta && <div className={`font-sans text-2xs font-bold ${deltaCls}`}>{delta.text}</div>}
      </div>
    );
  }

  if (perf?.kind === "unsupported") {
    return (
      <span className="font-sans text-2xs text-[var(--muted)]">
        {isEn ? `ℹ️ Unsupported (${perf.roleLabel})` : `ℹ️ 미지원 (${perf.roleLabel})`}
      </span>
    );
  }

  return "-";
}

export const CompareView: React.FC<Props> = ({
  allRows,
  compareSlugs,
  hw,
  taxonomy,
  comparePrompt,
  onChangeComparePrompt,
  compareOut,
  onChangeCompareOut,
  onChangeHw,
  onChangeCompareSlugs,
  onOpenWorkbench,
  onCopyShareLink,
  onNotify,
}) => {
  const { locale, t } = useLocale();
  const isEn = locale === "en";
  const [pickSlug, setPickSlug] = useState("");
  const [localPrompt, setLocalPrompt] = useState<ComparePromptLen>(2048);
  const [localOut, setLocalOut] = useState<CompareOutputTokens>(128);
  const [pinBaseLocked, setPinBaseLocked] = useState(true);
  const [mobileMode, setMobileMode] = useState<"table" | "pair">("table");
  const [pairIdx, setPairIdx] = useState<number>(1);

  const activePrompt: ComparePromptLen = comparePrompt !== undefined ? comparePrompt : localPrompt;
  const activeOut: CompareOutputTokens = compareOut !== undefined ? compareOut : localOut;

  const handleChangePrompt = (p: ComparePromptLen) => {
    setLocalPrompt(p);
    onChangeComparePrompt?.(p);
  };

  const handleChangeOut = (o: CompareOutputTokens) => {
    setLocalOut(o);
    onChangeCompareOut?.(o);
  };

  const runnable = useMemo(() => allRows.filter((r) => r.inf?.runnable), [allRows]);
  const bySlug = useMemo(() => Object.fromEntries(allRows.map((r) => [r.slug, r])), [allRows]);

  const activeRows = useMemo(
    () => compareSlugs.map((s) => bySlug[s]).filter((r): r is CatalogRow => Boolean(r)),
    [compareSlugs, bySlug],
  );

  const items = useMemo(
    () => buildCompareItems(activeRows, hw, taxonomy, activePrompt, activeOut, locale),
    [activeRows, hw, taxonomy, activePrompt, activeOut, locale],
  );
  const budget = getHwBudget(hw, locale);
  const curPid = activePresetId(hw);
  const baseItem = items[0] || null;

  const llmItems = useMemo(() => items.filter((it) => it.perf?.kind === "llm"), [items]);
  const llmCount = llmItems.length;
  const fitCount = useMemo(
    () => llmItems.filter((it) => Boolean(it.completion?.fitsContext)).length,
    [llmItems],
  );
  const hasLlmOverflow = llmCount > 0 && fitCount < llmCount;
  const commonPrompt = useMemo(
    () => (hasLlmOverflow ? findMaxCommonComparePrompt(items, activeOut) : null),
    [hasLlmOverflow, items, activeOut],
  );

  const loadRunnablePairForMyPc = () => {
    const scored = runnable
      .map((r) => {
        const its = buildCompareItems([r], hw, taxonomy, activePrompt, activeOut, locale);
        return { r, it: its[0] };
      })
      .filter((x) => x.it && (x.it.ev.status === "full" || x.it.ev.status === "hybrid") && x.it.perf?.kind === "llm")
      .sort((a, b) =>
        compareByCapability(
          { r: a.r, ev: a.it.ev },
          { r: b.r, ev: b.it.ev },
          { mode: "perf_eff", prioritizeLlm: true },
        ),
      );
    const officialPreferred = scored.filter((x) => {
      const doms = x.r.inf.domains || [];
      return x.r.sheetKey === "s1" && (doms.includes("general") || doms.includes("coding"));
    });
    const pickPool = officialPreferred.length >= 2 ? officialPreferred : scored;
    const slugs = pickPool.slice(0, 2).map((x) => x.r.slug);
    if (slugs.length >= 2) {
      onChangeCompareSlugs(slugs);
    } else {
      loadExamples();
    }
  };

  const loadExamples = () => {
    const defaults = [
      "Mistral 5 Flash (NemoChonk-Flash)",
      "DeepSeek-V4.1-Flash-1214",
      "GLM-5.3",
    ];
    const slugs = defaults
      .map((name) => runnable.find((r) => r.model === name)?.slug)
      .filter((s): s is string => Boolean(s));
    if (slugs.length > 0) onChangeCompareSlugs(slugs);
  };

  const addModel = () => {
    if (!pickSlug || activeRows.length >= 4) return;
    const cur = activeRows.map((r) => r.slug);
    if (!cur.includes(pickSlug)) onChangeCompareSlugs([...cur, pickSlug]);
    setPickSlug("");
  };

  const removeModel = (slug: string) => {
    onChangeCompareSlugs(activeRows.map((r) => r.slug).filter((s) => s !== slug));
  };

  const openWbWithIo = (row: CatalogRow) => {
    onOpenWorkbench(row, { promptLen: activePrompt, outputTokens: activeOut });
  };

  const activeSlugs = activeRows.map((r) => r.slug);
  const isFullSlots = activeRows.length >= 4;
  const safePairIdx = items.length >= 2 ? Math.min(Math.max(1, pairIdx), items.length - 1) : 1;
  const pairOpponent = items.length >= 2 ? items[safePairIdx] : null;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="flex flex-wrap items-center gap-1.5 text-base font-extrabold">
                <span>{t("cmpTitle")}</span>
                <span className="rounded-full bg-[var(--surface2)] px-2 py-0.5 text-2xs font-bold text-[var(--muted)] tabular-nums">
                  {activeRows.length}/4
                </span>
              </h2>
              <p className="break-keep text-xs text-[var(--muted)]">
                {isEn ? (
                  <>
                    Premise: <strong>Same PC ({budget.effectiveGpuLabel}) · Auto-tuned per model</strong> ·{" "}
                    <span className="whitespace-nowrap">
                      Prompt {fmtCtx(activePrompt)} / Output {activeOut} tok
                    </span>
                  </>
                ) : (
                  <>
                    비교 전제: <strong>같은 PC ({budget.effectiveGpuLabel}) · 모델별 자동 추천</strong> ·{" "}
                    <span className="whitespace-nowrap">
                      입력 {fmtCtx(activePrompt)} / 출력 {activeOut}토큰
                    </span>
                  </>
                )}
              </p>
            </div>
            {onChangeHw && (
              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-2xs">
                <label htmlFor="compare-pc-preset" className="whitespace-nowrap font-bold text-[var(--muted)]">
                  {isEn ? "🖥️ Quick PC Switch:" : "🖥️ PC 빠른 전환:"}
                </label>
                <select
                  id="compare-pc-preset"
                  value={curPid || ""}
                  onChange={(e) => {
                    const p = HW_PRESETS.find((x) => x.id === e.target.value);
                    if (p) onChangeHw({ ...p.hw });
                  }}
                  className="min-w-0 max-w-full w-full sm:w-auto [contain:paint] focus-visible:outline-2 focus-visible:outline-offset-[-2px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs font-semibold text-[var(--text)]"
                >
                  <option value="">
                    {isEn ? `Custom (${budget.effectiveGpuLabel})` : `커스텀 (${budget.effectiveGpuLabel})`}
                  </option>
                  {PRESET_GROUPS.map((grp) => (
                    <optgroup key={grp.id} label={tPresetGroup(grp.id, locale)}>
                      {HW_PRESETS.filter((p) => p.grp === grp.id).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} ({p.sub})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 border-t border-[var(--border)]/60 pt-2.5">
            <div
              role="group"
              aria-label={t("promptLen")}
              className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-2xs"
            >
              {COMPARE_PROMPT_OPTIONS.map((pLen) => (
                <button
                  key={pLen}
                  type="button"
                  aria-pressed={activePrompt === pLen}
                  onClick={() => handleChangePrompt(pLen)}
                  className={`rounded px-2 py-0.5 font-bold ${
                    activePrompt === pLen
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {isEn ? `In ${fmtCtx(pLen)}` : `입력 ${fmtCtx(pLen)}`}
                </button>
              ))}
            </div>
            <div
              role="group"
              aria-label={t("outputTokens")}
              className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-2xs"
            >
              {COMPARE_OUTPUT_OPTIONS.map((oLen) => (
                <button
                  key={oLen}
                  type="button"
                  aria-pressed={activeOut === oLen}
                  onClick={() => handleChangeOut(oLen)}
                  className={`rounded px-2 py-0.5 font-bold tabular-nums ${
                    activeOut === oLen
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {isEn ? `Out ${oLen}` : `출력 ${oLen}`}
                </button>
              ))}
            </div>
            <select
              value={pickSlug}
              disabled={isFullSlots}
              aria-label={t("cmpAddModel")}
              onChange={(e) => setPickSlug(e.target.value)}
              className="min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs disabled:opacity-50"
            >
              <option value="">
                {isFullSlots
                  ? isEn
                    ? "Max 4 reached (swap from column headers)"
                    : "최대 4종 도달 (열 헤더에서 바로 교체)"
                  : isEn
                    ? `+ ${t("cmpAddModel")} (max 4)`
                    : `+ ${t("cmpAddModel")} (최대 4종)`}
              </option>
              {runnable.map((r) => (
                <option key={r.id} value={r.slug}>
                  {r.model} ({fmtGB(r.orig_gb)} GB)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={addModel}
              disabled={!pickSlug || isFullSlots}
              className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--on-accent)] disabled:opacity-40"
            >
              {isEn ? "Add" : "추가"}
            </button>
            {activeRows.length > 0 && (
              <>
                {pinBaseLocked && activeRows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onChangeCompareSlugs(clearCompareOpponents(activeSlugs))}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-semibold hover:border-[var(--accent)]"
                    title={
                      isEn
                        ? "Keep #1 Base pinned and clear opponent slots (1–3)"
                        : "1번 기준 모델을 고정한 채 비교 상대(1~3)만 비웁니다"
                    }
                  >
                    {t("cmpClearOpponents")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onChangeCompareSlugs([])}
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface2)]"
                >
                  {t("basketClearBtn")}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onCopyShareLink}
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              {isEn ? "🔗 Copy VS Link" : "🔗 비교 링크 복사"}
            </button>
            <CopyLlmButton
              size="xs"
              disabled={items.length === 0}
              resetKey={`${items.map((x) => x.row.id).join(",")}|${activePrompt}|${activeOut}|${hw.plat}:${hw.vram}:${hw.gpus}:${hw.ram}:${hw.ctx}:${hw.mode}:${hw.profile || ""}:${hw.macChip || ""}|${locale}`}
              buildMarkdown={() =>
                buildCompareLlmMd({
                  items,
                  hw,
                  promptLen: activePrompt,
                  outputTokens: activeOut,
                  locale,
                })
              }
              onNotify={onNotify}
            />
          </div>
        </div>

        {/* Common Prompt Fit Helper Banner when any LLM overflows */}
        {hasLlmOverflow && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-3 py-2 text-xs text-[var(--b-warn-fg)]">
            <span className="break-keep font-bold tabular-nums">
              {isEn
                ? `⚠️ Under current I/O (Prompt ${fmtCtx(activePrompt)} + Output ${activeOut} tok), ${fitCount} of ${llmCount} LLMs fit context`
                : `⚠️ 현재 조건(입력 ${fmtCtx(activePrompt)} + 출력 ${activeOut}) 기준 LLM ${llmCount}종 중 ${fitCount}종 응답 가능`}
            </span>
            {commonPrompt !== null && commonPrompt !== activePrompt && (
              <button
                type="button"
                onClick={() => handleChangePrompt(commonPrompt)}
                className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)] hover:opacity-90"
              >
                {isEn
                  ? `${t("cmpCommonPrompt")} (${fmtCtx(commonPrompt)})`
                  : `모두 들어가는 입력 ${fmtCtx(commonPrompt)} 맞추기`}
              </button>
            )}
          </div>
        )}

        {activeRows.length > 1 && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-2 text-2xs text-[var(--muted)]">
            <span>
              {isEn
                ? "📌 Pin #1 Base model and swap opponents in columns 1–3 via ◀/▶ or dropdowns."
                : "📌 1번 기준 모델을 고정하고 비교 1~3 열에서 ◀/▶ 또는 드롭다운으로 상대를 바로 전환할 수 있습니다."}
            </span>
            {mobileMode === "table" && (
              <span className="font-semibold text-[var(--accent)] sm:hidden">
                {isEn
                  ? `← Scroll horizontally to view VS 1–${activeRows.length - 1} →`
                  : `← 좌우로 스크롤해 비교 1~${activeRows.length - 1} 보기 →`}
              </span>
            )}
          </div>
        )}

        {/* Mobile Pair View Toggle (sm:hidden) */}
        {items.length >= 2 && (
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-2 sm:hidden">
            <span className="text-2xs font-semibold text-[var(--muted)]">
              {isEn ? "Mobile Layout" : "모바일 비교 레이아웃"}
            </span>
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-2xs">
              <button
                type="button"
                aria-pressed={mobileMode === "table"}
                onClick={() => setMobileMode("table")}
                className={`rounded px-2.5 py-1 font-bold transition ${
                  mobileMode === "table"
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "text-[var(--muted)]"
                }`}
              >
                {isEn ? "Full Table" : "전체 표"}
              </button>
              <button
                type="button"
                aria-pressed={mobileMode === "pair"}
                onClick={() => setMobileMode("pair")}
                className={`rounded px-2.5 py-1 font-bold transition ${
                  mobileMode === "pair"
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "text-[var(--muted)]"
                }`}
              >
                {isEn ? "Base + 1 Pair" : "기준+1쌍 보기"}
              </button>
            </div>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="ark-card rounded-2xl p-8 text-center text-xs text-[var(--muted)]">
          <p className="text-base font-extrabold text-[var(--text)]">
            {isEn ? "Compare 2 to 4 Models Side by Side" : "2~4개 모델을 같은 조건으로 나란히 비교합니다"}
          </p>
          <p className="ark-reading mx-auto mt-1.5 text-sm">
            {isEn
              ? "Start with two runnable models on the current PC, or inspect a frontier MoE stress-test comparison."
              : "현재 PC에서 바로 돌아가는 대표 후보 2종으로 비교를 시작하거나, 초대형 MoE 한계 비교 예시를 열어 볼 수 있습니다."}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={loadRunnablePairForMyPc}
              className="min-h-[40px] rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--on-accent)] hover:opacity-95"
            >
              {isEn ? "Compare 2 Runnable Candidates on Current PC" : "현재 PC 구동 가능 대표 2종 비교하기"}
            </button>
            <button
              type="button"
              onClick={loadExamples}
              className="min-h-[40px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-4 py-2 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              {isEn ? "Frontier MoE Limit Comparison (3 Models)" : "초대형 프론티어 MoE 한계 비교 (3종)"}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Pair Comparison View (strictly sm:hidden, zero horizontal overflow) */}
          {mobileMode === "pair" && items.length >= 2 && baseItem && pairOpponent && (
            <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] sm:hidden">
              <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--surface2)] p-2.5">
                <span className="text-2xs font-bold text-[var(--muted)]">
                  {isEn ? "Opponent:" : "상대 선택:"}
                </span>
                {items.slice(1).map((opp, idx) => {
                  const targetIdx = idx + 1;
                  const active = safePairIdx === targetIdx;
                  return (
                    <button
                      key={opp.row.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPairIdx(targetIdx)}
                      title={opp.row.model}
                      className={`rounded-md border px-2 py-1 text-2xs font-bold transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]"
                      }`}
                    >
                      {isEn ? `VS ${targetIdx}` : `비교 ${targetIdx}`}
                    </button>
                  );
                })}
              </div>

              <div className="divide-y divide-[var(--border)] tabular-nums">
                {/* Pair Header Row */}
                <div className="grid grid-cols-2 gap-2 bg-[var(--surface2)]/60 p-2.5">
                  {[
                    { item: baseItem, colIdx: 0 },
                    { item: pairOpponent, colIdx: safePairIdx },
                  ].map(({ item, colIdx }) => (
                    <div key={item.row.id} className="flex min-w-0 flex-col justify-between gap-1.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          {colIdx === 0 ? (
                            <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-3xs font-bold text-[var(--accent)]">
                              📌 {t("cmpBaseBadge")}
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-3xs font-bold text-[var(--muted)]">
                                {isEn ? `VS ${colIdx}` : `비교 ${colIdx}`}
                              </span>
                              <button
                                type="button"
                                onClick={() => onChangeCompareSlugs(pinCompareBase(activeSlugs, item.row.slug))}
                                className="rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 text-3xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                              >
                                {t("cmpPinBase")}
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="break-words text-xs font-extrabold leading-snug">{item.row.model}</div>
                        <div className="flex flex-wrap gap-1">
                          <ModBadge mod={item.row.mod} />
                          <PrecBadge prec={item.row.prec} grp={item.row.p_grp} />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openWbWithIo(item.row)}
                        className="w-full rounded-md bg-[var(--accent)] px-2 py-1 text-2xs font-semibold text-[var(--on-accent)]"
                      >
                        {isEn ? "🔬 Open Workbench" : "🔬 워크벤치 열기"}
                      </button>
                    </div>
                  ))}
                </div>

                {/* Fit */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">{t("cmpMetricFit")}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="min-w-0 break-keep text-xs font-bold">{baseItem.ev.badge}</div>
                    <div className="min-w-0 break-keep text-xs font-bold">{pairOpponent.ev.badge}</div>
                  </div>
                </div>

                {/* Speed / Completion */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">
                    {isEn
                      ? `${t("cmpMetricComplete")} (${activeOut} tok) / Speed`
                      : `${t("cmpMetricComplete")} (${activeOut}토큰) / 속도`}
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-2xs">
                    <div className="min-w-0 break-words">
                      {renderSpeedSummary(baseItem, 0, baseItem, activeOut, locale)}
                    </div>
                    <div className="min-w-0 break-words">
                      {renderSpeedSummary(pairOpponent, safePairIdx, baseItem, activeOut, locale)}
                    </div>
                  </div>
                </div>

                {/* Memory Stack */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">
                    {t("cmpMetricMem")} (VRAM·RAM·NVMe)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[baseItem, pairOpponent].map((it) => (
                      <div key={it.row.id} className="min-w-0">
                        {it.cfg?.engineBlocked ? (
                          <div className="rounded-lg border border-[var(--err)]/40 bg-[var(--b-err-bg)] px-2.5 py-2 text-2xs font-semibold text-[var(--b-err-fg)]">
                            {isEn ? "⛔ Platform Unsupported (No Engine)" : "⛔ 플랫폼 미지원 (호환 엔진 없음)"}
                          </div>
                        ) : it.perf && it.cfg ? (
                          <MemoryStackBar
                            perf={it.perf}
                            simHw={it.cfg.simHw}
                            compact
                            isMedia={isMediaRole(it.row.inf.role)}
                            supportsOffload={it.cfg.engine.supportsOffload}
                            supportsNvme={isLlmRole(it.row.inf.role) ? it.cfg.engine.supportsNvme : false}
                          />
                        ) : (
                          <span className="text-2xs text-[var(--muted)]">-</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Quant & Engine */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">{t("cmpMetricQuant")}</div>
                  <div className="grid grid-cols-2 gap-2 text-2xs">
                    {[baseItem, pairOpponent].map(({ row, ev, cfg }) => (
                      <div key={row.id} className="min-w-0 break-words">
                        <div className="font-semibold">{cfg?.quant.label || ev.quant}</div>
                        <div className="text-[var(--muted)]">
                          {cfg?.engineBlocked
                            ? isEn
                              ? "Unsupported (No Engine)"
                              : "미지원 (호환 엔진 없음)"
                            : cfg?.engine.name || ev.eng.primary}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Original GB */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">{t("originalSize")}</div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[baseItem, pairOpponent].map(({ row }) => (
                      <div key={row.id} className="min-w-0">
                        <div className="font-mono font-bold">{fmtGB(row.orig_gb)} GB</div>
                        <div className="text-3xs text-[var(--muted)]">
                          {row.inf.is_moe
                            ? isEn
                              ? `${row.inf.params_b}B (${row.inf.active_b}B active)`
                              : `${row.inf.params_b}B (활성 ${row.inf.active_b}B)`
                            : `${row.inf.params_b || "-"}B`}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* License */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">
                    {isEn ? "License / Terms" : "라이선스 / 약관"}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-2xs">
                    <div className="min-w-0 break-words">{baseItem.row.lic}</div>
                    <div className="min-w-0 break-words">{pairOpponent.row.lic}</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Desktop & Full Table View */}
          <div
            className={`${
              mobileMode === "pair" && items.length >= 2 ? "hidden sm:block" : ""
            } min-w-0 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]`}
          >
            <table className="ark-table w-full border-collapse text-left text-xs lg:table-fixed">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                  <th className="w-32 p-3 font-bold text-[var(--muted)] lg:w-36">
                    {isEn ? "Metric" : "비교 항목"}
                  </th>
                  {items.map(({ row }, colIdx) => {
                    const slotLocked = colIdx === 0 && pinBaseLocked;
                    return (
                      <th key={row.id} className="min-w-[215px] p-3 align-top lg:min-w-0">
                        <div className="flex items-start justify-between gap-1">
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex min-h-[24px] flex-wrap items-center gap-1">
                              {colIdx === 0 ? (
                                <button
                                  type="button"
                                  onClick={() => setPinBaseLocked((v) => !v)}
                                  aria-pressed={pinBaseLocked}
                                  className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-3xs font-bold transition ${
                                    pinBaseLocked
                                      ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/40"
                                      : "bg-[var(--surface)] text-[var(--muted)]"
                                  }`}
                                  title={
                                    isEn
                                      ? `${t("cmpLockBase")} (when locked, clear opponents without removing Base)`
                                      : `${t("cmpLockBase")} 토글 (고정 시 상대만 비우기 가능)`
                                  }
                                >
                                  {pinBaseLocked
                                    ? isEn
                                      ? "📌 Base Locked"
                                      : "📌 기준 고정"
                                    : t("cmpBaseBadge")}
                                </button>
                              ) : (
                                <>
                                  <span className="inline-block text-3xs font-semibold text-[var(--muted)]">
                                    {isEn ? `VS ${colIdx}` : `비교 ${colIdx}`}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onChangeCompareSlugs(pinCompareBase(activeSlugs, row.slug))}
                                    className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-3xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                    title={
                                      isEn ? "Promote this model to #1 Base slot" : "이 모델을 1번 기준 모델로 승격"
                                    }
                                  >
                                    {t("cmpPinBase")}
                                  </button>
                                </>
                              )}
                            </div>
                            <div className="text-sm font-extrabold">{row.model}</div>
                          </div>
                          <button
                            type="button"
                            disabled={colIdx === 0 && pinBaseLocked && items.length > 1}
                            onClick={() => removeModel(row.slug)}
                            className="rounded px-1.5 py-0.5 text-2xs text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--err)] disabled:opacity-30"
                            aria-label={isEn ? `Remove ${row.model} from comparison` : `${row.model} 비교에서 제거`}
                            title={
                              colIdx === 0 && pinBaseLocked && items.length > 1
                                ? isEn
                                  ? "Unlock base slot to remove"
                                  : "기준 고정 해제 후 제거 가능"
                                : isEn
                                  ? "Remove from comparison"
                                  : "비교에서 제거"
                            }
                          >
                            ✕
                          </button>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <ModBadge mod={row.mod} />
                          <PrecBadge prec={row.prec} grp={row.p_grp} />
                        </div>
                        {/* v3.3 Inline Opponent Switcher / Base Switcher (width-safe in table-fixed & auto) */}
                        <div className="mt-2 flex min-w-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={slotLocked}
                            onClick={() =>
                              onChangeCompareSlugs(cycleCompareSlot(activeSlugs, colIdx, runnable, -1, pinBaseLocked))
                            }
                            className="shrink-0 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-3xs font-bold hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-35"
                            aria-label={
                              isEn ? `Switch slot ${colIdx + 1} to previous model` : `슬롯 ${colIdx + 1} 이전 모델로 전환`
                            }
                            title={
                              slotLocked
                                ? isEn
                                  ? "Unlock base slot to swap"
                                  : "기준 고정 해제 후 교체 가능"
                                : isEn
                                  ? "Previous model in same role"
                                  : "동일 역할군 이전 모델로 전환"
                            }
                          >
                            ◀
                          </button>
                          <select
                            value={row.slug}
                            disabled={slotLocked}
                            onChange={(e) =>
                              onChangeCompareSlugs(
                                replaceCompareSlot(activeSlugs, colIdx, e.target.value, pinBaseLocked),
                              )
                            }
                            aria-label={
                              isEn ? `Quick swap model in slot ${colIdx + 1}` : `슬롯 ${colIdx + 1} 모델 빠른 교체`
                            }
                            title={
                              slotLocked
                                ? isEn
                                  ? "Unlock base slot to swap"
                                  : "기준 고정 해제 후 교체 가능"
                                : isEn
                                  ? "Quickly swap comparison model"
                                  : "비교 모델 빠르게 교체"
                            }
                            className="w-0 min-w-0 flex-1 truncate rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-3xs font-normal disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {runnable.map((cand) => (
                              <option
                                key={cand.id}
                                value={cand.slug}
                                disabled={pinBaseLocked && colIdx > 0 && cand.slug === activeSlugs[0]}
                              >
                                {cand.model}
                                {pinBaseLocked && colIdx > 0 && cand.slug === activeSlugs[0]
                                  ? isEn
                                    ? " (Base Locked)"
                                    : " (기준 고정)"
                                  : ""}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={slotLocked}
                            onClick={() =>
                              onChangeCompareSlugs(cycleCompareSlot(activeSlugs, colIdx, runnable, 1, pinBaseLocked))
                            }
                            className="shrink-0 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-3xs font-bold hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-35"
                            aria-label={
                              isEn ? `Switch slot ${colIdx + 1} to next model` : `슬롯 ${colIdx + 1} 다음 모델로 전환`
                            }
                            title={
                              slotLocked
                                ? isEn
                                  ? "Unlock base slot to swap"
                                  : "기준 고정 해제 후 교체 가능"
                                : isEn
                                  ? "Next model in same role"
                                  : "동일 역할군 다음 모델로 전환"
                            }
                          >
                            ▶
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => openWbWithIo(row)}
                          className="mt-2 rounded-md bg-[var(--accent)] px-2 py-1 text-2xs font-semibold text-[var(--on-accent)]"
                        >
                          {isEn ? "🔬 Open Workbench" : "🔬 워크벤치 열기"}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] tabular-nums">
                {/* Top 3 Answer-First Rows: Fit -> Completion Time/Speed -> Memory Stack */}
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">{t("cmpMetricFit")}</td>
                  {items.map(({ row, ev }) => (
                    <td key={row.id} className="p-3 font-bold">
                      {ev.badge}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">
                    {isEn
                      ? `${t("cmpMetricComplete")} (${activeOut} tok) / Speed`
                      : `${t("cmpMetricComplete")} (${activeOut}토큰) / 속도`}
                  </td>
                  {items.map((item, idx) => (
                    <td key={item.row.id} className="p-3 font-mono">
                      {renderSpeedSummary(item, idx, baseItem, activeOut, locale)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">
                    {t("cmpMetricMem")} (VRAM·RAM·NVMe)
                  </td>
                  {items.map(({ row, perf, cfg }) => (
                    <td key={row.id} className="h-px p-3 align-top">
                      {cfg?.engineBlocked ? (
                        <div className="rounded-lg border border-[var(--err)]/40 bg-[var(--b-err-bg)] px-2.5 py-2 text-2xs font-semibold text-[var(--b-err-fg)]">
                          {isEn ? "⛔ Platform Unsupported (No Engine)" : "⛔ 플랫폼 미지원 (호환 엔진 없음)"}
                        </div>
                      ) : perf && cfg ? (
                        <MemoryStackBar
                          perf={perf}
                          simHw={cfg.simHw}
                          compact
                          isMedia={isMediaRole(row.inf.role)}
                          supportsOffload={cfg.engine.supportsOffload}
                          supportsNvme={isLlmRole(row.inf.role) ? cfg.engine.supportsNvme : false}
                        />
                      ) : (
                        "-"
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">{t("cmpMetricQuant")}</td>
                  {items.map(({ row, ev, cfg }) => (
                    <td key={row.id} className="p-3">
                      <div className="font-semibold">{cfg?.quant.label || ev.quant}</div>
                      <div className="text-[var(--muted)]">
                        {cfg?.engineBlocked
                          ? isEn
                            ? "Unsupported (No Engine)"
                            : "미지원 (호환 엔진 없음)"
                          : cfg?.engine.name || ev.eng.primary}
                      </div>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">{t("originalSize")}</td>
                  {items.map(({ row }) => (
                    <td key={row.id} className="p-3 font-mono font-bold">
                      {fmtGB(row.orig_gb)} GB
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">
                    {isEn ? "Params / Active" : "파라미터 / 활성"}
                  </td>
                  {items.map(({ row }) => (
                    <td key={row.id} className="p-3">
                      {row.inf.is_moe
                        ? isEn
                          ? `${row.inf.params_b}B (${row.inf.active_b}B active MoE)`
                          : `${row.inf.params_b}B (활성 ${row.inf.active_b}B MoE)`
                        : `${row.inf.params_b || "-"}B`}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="break-keep p-3 font-semibold text-[var(--muted)]">
                    {isEn ? (
                      <>
                        Max Context
                        <br />
                        (Model / Usable)
                      </>
                    ) : (
                      <>
                        최대 문맥
                        <br />
                        (모델 / 실사용)
                      </>
                    )}
                  </td>
                  {items.map(({ row, ev, cfg, arch }) => (
                    <td key={row.id} className="p-3">
                      {isEn ? "Model" : "모델"} {row.inf.max_ctx_k ? fmtCtxK(row.inf.max_ctx_k) : "-"}
                      {cfg?.engineBlocked ? (
                        <div className="text-[var(--err)]">
                          {isEn ? "Platform Unsupported" : "플랫폼 미지원"}
                        </div>
                      ) : ev.ctxInfo && (
                        <div className="text-[var(--muted)]">
                          {ev.status === "over" &&
                          ev.ctxInfo.maxFp16K === 0 &&
                          ev.ctxInfo.maxQ8K === 0 &&
                          ev.ctxInfo.maxQ4K === 0
                            ? isEn
                              ? "Insufficient memory under standard settings (check Extreme Cut)"
                              : "표준 설정 메모리 부족 (극한 컷 별도 확인)"
                            : isConstantStateRow(row, arch)
                              ? isEn
                                ? `O(1) State (KV 0) · Max ${fmtCtxK(ev.ctxInfo.maxFp16K)}`
                                : `고정 O(1) 상태 (KV 0) · 최대 ${fmtCtxK(ev.ctxInfo.maxFp16K)}`
                              : ev.ctxInfo.supportsQ4Kv === false
                                ? `FP16 ${fmtCtxK(ev.ctxInfo.maxFp16K)} · Q8 ${fmtCtxK(ev.ctxInfo.maxQ8K)}`
                                : `FP16 ${fmtCtxK(ev.ctxInfo.maxFp16K)} · Q8 ${fmtCtxK(ev.ctxInfo.maxQ8K)} · Q4 ${fmtCtxK(ev.ctxInfo.maxQ4K)}`}
                        </div>
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">
                    {isEn ? "Architecture / Attention" : "아키텍처 / 어텐션"}
                  </td>
                  {items.map(({ row, arch }) => (
                    <td key={row.id} className="p-3">
                      <div className="font-semibold">{arch?.attentionBadge || "-"}</div>
                      <div className="text-[var(--muted)]">{arch?.attnComplexity || ""}</div>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">
                    {isEn ? "License / Terms" : "라이선스 / 약관"}
                  </td>
                  {items.map(({ row }) => (
                    <td key={row.id} className="p-3">
                      {row.lic}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
