import React, { useMemo, useState } from "react";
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
  isMediaRole,
} from "@core/presets";
import type {
  CatalogRow,
  CompareOutputTokens,
  ComparePromptLen,
  HwSpec,
  TaxonomyV3,
} from "@core/types";
import { ModBadge, PrecBadge } from "@components/Badges";
import { MemoryStackBar } from "@components/MemoryStackBar";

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
}

function renderSpeedSummary(
  item: CompareItem,
  idx: number,
  baseItem: CompareItem | null,
  activeOut: CompareOutputTokens,
): React.ReactNode {
  const { perf, completion } = item;
  const delta = idx > 0 && baseItem ? computeCompareDelta(baseItem, item) : null;
  const deltaCls =
    delta?.tone === "ok"
      ? "text-[var(--ok)]"
      : delta?.tone === "warn"
        ? "text-[var(--warn)]"
        : "text-[var(--muted)]";
  const isExtremeFallback =
    item.ev.status === "over" ||
    (perf?.kind === "llm" && perf.ssdSpillGb > NVME_SPILL_THRESHOLD_GB);

  if (perf?.kind === "llm") {
    return (
      <div className="space-y-0.5">
        {completion?.fitsContext ? (
          <div className={`font-bold ${isExtremeFallback ? "text-[var(--warn)]" : "text-[var(--ok)]"}`}>
            ⏱️ {activeOut}토큰 약 {fmtSecMs(completion.totalSec)}
            {isExtremeFallback && (
              <span className="ml-1 font-sans text-3xs font-semibold">(극한 컷 추정)</span>
            )}
          </div>
        ) : (
          <div className="font-sans font-bold text-[var(--warn)]">⚠️ 문맥 초과 (입력 축소 필요)</div>
        )}
        <div className="flex flex-wrap items-center gap-x-1.5 text-2xs text-[var(--muted)]">
          <span className="whitespace-nowrap">Decode {fmtNum(perf.decodeTps)} tok/s</span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">TTFT {fmtSecMs(perf.ttftSec)}</span>
        </div>
        {delta && <div className={`font-sans text-2xs font-bold ${deltaCls}`}>{delta.text}</div>}
      </div>
    );
  }

  if (perf?.kind === "media") {
    return (
      <div className="space-y-0.5">
        <div>
          ⏱️ {fmtSecMs(perf.totalSec)} ({perf.steps}스텝)
        </div>
        {delta && <div className={`font-sans text-2xs font-bold ${deltaCls}`}>{delta.text}</div>}
      </div>
    );
  }

  if (perf?.kind === "rag") {
    return (
      <div className="space-y-0.5">
        <div>⚡ {fmtNum(perf.docsPerSec, 0)} 청크/초</div>
        {delta && <div className={`font-sans text-2xs font-bold ${deltaCls}`}>{delta.text}</div>}
      </div>
    );
  }

  if (perf?.kind === "audio") {
    return (
      <div className="space-y-0.5">
        <div>🎙️ RTF {perf.rtf.toFixed(2)}×</div>
        {delta && <div className={`font-sans text-2xs font-bold ${deltaCls}`}>{delta.text}</div>}
      </div>
    );
  }

  if (perf?.kind === "unsupported") {
    return <span className="font-sans text-2xs text-[var(--muted)]">ℹ️ 미지원 ({perf.roleLabel})</span>;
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
}) => {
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
    () => buildCompareItems(activeRows, hw, taxonomy, activePrompt, activeOut),
    [activeRows, hw, taxonomy, activePrompt, activeOut],
  );
  const budget = getHwBudget(hw);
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
              <h2 className="text-base font-extrabold">⚖️ 모델 나란히 비교 ({activeRows.length}/4종)</h2>
              <p className="break-keep text-xs text-[var(--muted)]">
                비교 전제: <strong>같은 PC ({budget.effectiveGpuLabel}) · 모델별 자동 추천</strong> ·{" "}
                <span className="whitespace-nowrap">
                  입력 {fmtCtx(activePrompt)} / 출력 {activeOut}토큰
                </span>
              </p>
            </div>
            {onChangeHw && (
              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-2xs">
                <label htmlFor="compare-pc-preset" className="whitespace-nowrap font-bold text-[var(--muted)]">
                  🖥️ PC 빠른 전환:
                </label>
                <select
                  id="compare-pc-preset"
                  value={curPid || ""}
                  onChange={(e) => {
                    const p = HW_PRESETS.find((x) => x.id === e.target.value);
                    if (p) onChangeHw({ ...p.hw });
                  }}
                  className="min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs font-semibold text-[var(--text)]"
                >
                  <option value="">커스텀 ({budget.effectiveGpuLabel})</option>
                  {PRESET_GROUPS.map((grp) => (
                    <optgroup key={grp.id} label={grp.label}>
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
              aria-label="비교 기준 입력 길이"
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
                  입력 {fmtCtx(pLen)}
                </button>
              ))}
            </div>
            <div
              role="group"
              aria-label="비교 기준 출력 토큰"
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
                  출력 {oLen}
                </button>
              ))}
            </div>
            <select
              value={pickSlug}
              disabled={isFullSlots}
              onChange={(e) => setPickSlug(e.target.value)}
              className="min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs disabled:opacity-50"
            >
              <option value="">
                {isFullSlots ? "최대 4종 도달 (열 헤더에서 바로 교체)" : "+ 비교 모델 추가 (최대 4종)"}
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
              추가
            </button>
            {activeRows.length === 0 ? (
              <button
                type="button"
                onClick={loadExamples}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs font-semibold hover:border-[var(--accent)]"
              >
                ✨ 예시 3종 불러오기
              </button>
            ) : (
              <>
                {pinBaseLocked && activeRows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onChangeCompareSlugs(clearCompareOpponents(activeSlugs))}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-semibold hover:border-[var(--accent)]"
                    title="1번 기준 모델을 고정한 채 비교 상대(1~3)만 비웁니다"
                  >
                    상대만 비우기
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onChangeCompareSlugs([])}
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface2)]"
                >
                  전체 비우기
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onCopyShareLink}
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              🔗 비교 링크 복사
            </button>
          </div>
        </div>

        {/* Common Prompt Fit Helper Banner when any LLM overflows */}
        {hasLlmOverflow && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-3 py-2 text-xs text-[var(--b-warn-fg)]">
            <span className="break-keep font-bold tabular-nums">
              ⚠️ 현재 조건(입력 {fmtCtx(activePrompt)} + 출력 {activeOut}) 기준 LLM {llmCount}종 중 {fitCount}종 응답 가능
            </span>
            {commonPrompt !== null && commonPrompt !== activePrompt && (
              <button
                type="button"
                onClick={() => handleChangePrompt(commonPrompt)}
                className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-2xs font-bold text-[var(--on-accent)] hover:opacity-90"
              >
                모두 들어가는 입력 {fmtCtx(commonPrompt)} 맞추기
              </button>
            )}
          </div>
        )}

        {activeRows.length > 1 && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-2 text-2xs text-[var(--muted)]">
            <span>📌 1번 기준 모델을 고정하고 비교 1~3 열에서 ◀/▶ 또는 드롭다운으로 상대를 바로 전환할 수 있습니다.</span>
            {mobileMode === "table" && (
              <span className="font-semibold text-[var(--accent)] sm:hidden">
                ← 좌우로 스크롤해 비교 1~{activeRows.length - 1} 보기 →
              </span>
            )}
          </div>
        )}

        {/* Mobile Pair View Toggle (sm:hidden) */}
        {items.length >= 2 && (
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-2 sm:hidden">
            <span className="text-2xs font-semibold text-[var(--muted)]">모바일 비교 레이아웃</span>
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
                전체 표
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
                기준+1쌍 보기
              </button>
            </div>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--muted)]">
          <p className="text-sm font-bold text-[var(--text)]">비교 중인 모델이 없습니다 (0/4)</p>
          <p className="mt-1">
            위 선택창에서 모델을 추가하거나 다른 탭의 <strong>⚖️</strong> 버튼으로 최대 4종까지 담을 수 있습니다.
          </p>
          <button
            type="button"
            onClick={loadExamples}
            className="mt-4 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--on-accent)] hover:opacity-90"
          >
            ✨ 대표 프론티어 MoE 예시 3종 불러오기
          </button>
        </div>
      ) : (
        <>
          {/* Mobile Pair Comparison View (strictly sm:hidden, zero horizontal overflow) */}
          {mobileMode === "pair" && items.length >= 2 && baseItem && pairOpponent && (
            <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] sm:hidden">
              <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--surface2)] p-2.5">
                <span className="text-2xs font-bold text-[var(--muted)]">상대 선택:</span>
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
                      비교 {targetIdx}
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
                              📌 기준
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-3xs font-bold text-[var(--muted)]">비교 {colIdx}</span>
                              <button
                                type="button"
                                onClick={() => onChangeCompareSlugs(pinCompareBase(activeSlugs, item.row.slug))}
                                className="rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 text-3xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                              >
                                기준 지정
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
                        🔬 워크벤치 열기
                      </button>
                    </div>
                  ))}
                </div>

                {/* Fit */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">현재 PC 적합도</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="min-w-0 break-keep text-xs font-bold">{baseItem.ev.badge}</div>
                    <div className="min-w-0 break-keep text-xs font-bold">{pairOpponent.ev.badge}</div>
                  </div>
                </div>

                {/* Speed / Completion */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">
                    체감 완료 ({activeOut}토큰) / 속도
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-2xs">
                    <div className="min-w-0 break-words">
                      {renderSpeedSummary(baseItem, 0, baseItem, activeOut)}
                    </div>
                    <div className="min-w-0 break-words">
                      {renderSpeedSummary(pairOpponent, safePairIdx, baseItem, activeOut)}
                    </div>
                  </div>
                </div>

                {/* Memory Stack */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">적재 구성 (VRAM·RAM·NVMe)</div>
                  <div className="grid grid-cols-2 gap-2">
                    {[baseItem, pairOpponent].map((it) => (
                      <div key={it.row.id} className="min-w-0">
                        {it.perf && it.cfg ? (
                          <MemoryStackBar
                            perf={it.perf}
                            simHw={it.cfg.simHw}
                            compact
                            isMedia={isMediaRole(it.row.inf.role)}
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
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">추천 양자화 · 엔진</div>
                  <div className="grid grid-cols-2 gap-2 text-2xs">
                    {[baseItem, pairOpponent].map(({ row, ev, cfg }) => (
                      <div key={row.id} className="min-w-0 break-words">
                        <div className="font-semibold">{cfg?.quant.label || ev.quant}</div>
                        <div className="text-[var(--muted)]">{cfg?.engine.name || ev.eng.primary}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Original GB */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">원본 용량</div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[baseItem, pairOpponent].map(({ row }) => (
                      <div key={row.id} className="min-w-0">
                        <div className="font-mono font-bold">{fmtGB(row.orig_gb)} GB</div>
                        <div className="text-3xs text-[var(--muted)]">
                          {row.inf.is_moe
                            ? `${row.inf.params_b}B (활성 ${row.inf.active_b}B)`
                            : `${row.inf.params_b || "-"}B`}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* License */}
                <div className="p-2.5">
                  <div className="mb-1 text-3xs font-bold text-[var(--muted)]">라이선스 / 약관</div>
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
                  <th className="w-32 p-3 font-bold text-[var(--muted)] lg:w-36">비교 항목</th>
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
                                  title="기준 모델 고정 토글 (고정 시 상대만 비우기 가능)"
                                >
                                  {pinBaseLocked ? "📌 기준 고정" : "기준 모델"}
                                </button>
                              ) : (
                                <>
                                  <span className="inline-block text-3xs font-semibold text-[var(--muted)]">
                                    비교 {colIdx}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onChangeCompareSlugs(pinCompareBase(activeSlugs, row.slug))}
                                    className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-3xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                    title="이 모델을 1번 기준 모델로 승격"
                                  >
                                    기준 지정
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
                            aria-label={`${row.model} 비교에서 제거`}
                            title={
                              colIdx === 0 && pinBaseLocked && items.length > 1
                                ? "기준 고정 해제 후 제거 가능"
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
                            aria-label={`슬롯 ${colIdx + 1} 이전 모델로 전환`}
                            title={slotLocked ? "기준 고정 해제 후 교체 가능" : "동일 역할군 이전 모델로 전환"}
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
                            aria-label={`슬롯 ${colIdx + 1} 모델 빠른 교체`}
                            title={slotLocked ? "기준 고정 해제 후 교체 가능" : "비교 모델 빠르게 교체"}
                            className="w-0 min-w-0 flex-1 truncate rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-3xs font-normal disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {runnable.map((cand) => (
                              <option
                                key={cand.id}
                                value={cand.slug}
                                disabled={pinBaseLocked && colIdx > 0 && cand.slug === activeSlugs[0]}
                              >
                                {cand.model}
                                {pinBaseLocked && colIdx > 0 && cand.slug === activeSlugs[0] ? " (기준 고정)" : ""}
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
                            aria-label={`슬롯 ${colIdx + 1} 다음 모델로 전환`}
                            title={slotLocked ? "기준 고정 해제 후 교체 가능" : "동일 역할군 다음 모델로 전환"}
                          >
                            ▶
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => openWbWithIo(row)}
                          className="mt-2 rounded-md bg-[var(--accent)] px-2 py-1 text-2xs font-semibold text-[var(--on-accent)]"
                        >
                          🔬 워크벤치 열기
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] tabular-nums">
                {/* Top 3 Answer-First Rows: Fit -> Completion Time/Speed -> Memory Stack */}
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">현재 PC 적합도</td>
                  {items.map(({ row, ev }) => (
                    <td key={row.id} className="p-3 font-bold">
                      {ev.badge}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">체감 완료 ({activeOut}토큰) / 속도</td>
                  {items.map((item, idx) => (
                    <td key={item.row.id} className="p-3 font-mono">
                      {renderSpeedSummary(item, idx, baseItem, activeOut)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">적재 구성 (VRAM·RAM·NVMe)</td>
                  {items.map(({ row, perf, cfg }) => (
                    <td key={row.id} className="h-px p-3 align-top">
                      {perf && cfg ? (
                        <MemoryStackBar perf={perf} simHw={cfg.simHw} compact isMedia={isMediaRole(row.inf.role)} />
                      ) : (
                        "-"
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">추천 양자화 · 엔진</td>
                  {items.map(({ row, ev, cfg }) => (
                    <td key={row.id} className="p-3">
                      <div className="font-semibold">{cfg?.quant.label || ev.quant}</div>
                      <div className="text-[var(--muted)]">{cfg?.engine.name || ev.eng.primary}</div>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">원본 용량</td>
                  {items.map(({ row }) => (
                    <td key={row.id} className="p-3 font-mono font-bold">
                      {fmtGB(row.orig_gb)} GB
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">파라미터 / 활성</td>
                  {items.map(({ row }) => (
                    <td key={row.id} className="p-3">
                      {row.inf.is_moe
                        ? `${row.inf.params_b}B (활성 ${row.inf.active_b}B MoE)`
                        : `${row.inf.params_b || "-"}B`}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="break-keep p-3 font-semibold text-[var(--muted)]">
                    최대 문맥
                    <br />
                    (모델 / 실사용)
                  </td>
                  {items.map(({ row, ev }) => (
                    <td key={row.id} className="p-3">
                      모델 {row.inf.max_ctx_k ? fmtCtxK(row.inf.max_ctx_k) : "-"}
                      {ev.ctxInfo && (
                        <div className="text-[var(--muted)]">
                          {ev.status === "over" &&
                          ev.ctxInfo.maxFp16K === 0 &&
                          ev.ctxInfo.maxQ8K === 0 &&
                          ev.ctxInfo.maxQ4K === 0
                            ? "표준 설정 메모리 부족 (극한 컷 별도 확인)"
                            : `FP16 ${fmtCtxK(ev.ctxInfo.maxFp16K)} · Q8 ${fmtCtxK(ev.ctxInfo.maxQ8K)} · Q4 ${fmtCtxK(ev.ctxInfo.maxQ4K)}`}
                        </div>
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">아키텍처 / 어텐션</td>
                  {items.map(({ row, arch }) => (
                    <td key={row.id} className="p-3">
                      <div className="font-semibold">{arch?.attentionBadge || "-"}</div>
                      <div className="text-[var(--muted)]">{arch?.attnComplexity || ""}</div>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[var(--muted)]">라이선스 / 약관</td>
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
