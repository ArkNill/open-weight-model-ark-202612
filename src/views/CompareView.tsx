import React, { useMemo, useState } from "react";
import { buildCompareItems } from "@core/compare";
import { fmtCtxK, fmtGB, fmtNum, fmtSecMs, getHwBudget } from "@core/presets";
import type { CatalogRow, HwSpec, TaxonomyV3 } from "@core/types";
import { ModBadge, PrecBadge } from "@components/Badges";

interface Props {
  allRows: CatalogRow[];
  compareSlugs: string[];
  hw: HwSpec;
  taxonomy: TaxonomyV3;
  onChangeCompareSlugs: (slugs: string[]) => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onCopyShareLink: () => void;
}

export const CompareView: React.FC<Props> = ({
  allRows,
  compareSlugs,
  hw,
  taxonomy,
  onChangeCompareSlugs,
  onOpenWorkbench,
  onCopyShareLink,
}) => {
  const [pickSlug, setPickSlug] = useState("");
  const runnable = useMemo(() => allRows.filter((r) => r.inf?.runnable), [allRows]);
  const bySlug = useMemo(() => Object.fromEntries(allRows.map((r) => [r.slug, r])), [allRows]);

  const activeRows = useMemo(
    () => compareSlugs.map((s) => bySlug[s]).filter((r): r is CatalogRow => Boolean(r)),
    [compareSlugs, bySlug],
  );

  const items = useMemo(() => buildCompareItems(activeRows, hw, taxonomy), [activeRows, hw, taxonomy]);
  const budget = getHwBudget(hw);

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

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold">⚖️ 모델 나란히 비교 ({activeRows.length}/4종)</h2>
            <p className="text-xs text-[var(--muted)]">현재 PC 기준: {budget.effectiveGpuLabel}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={pickSlug}
              onChange={(e) => setPickSlug(e.target.value)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs"
            >
              <option value="">+ 비교 모델 추가 (최대 4종)</option>
              {runnable.map((r) => (
                <option key={r.id} value={r.slug}>
                  {r.model} ({fmtGB(r.orig_gb)} GB)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={addModel}
              disabled={!pickSlug || activeRows.length >= 4}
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
              <button
                type="button"
                onClick={() => onChangeCompareSlugs([])}
                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface2)]"
              >
                비우기
              </button>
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
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                <th className="w-36 p-3 font-bold text-[var(--muted)]">비교 항목</th>
                {items.map(({ row }) => (
                  <th key={row.id} className="min-w-[200px] p-3 align-top">
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-sm font-extrabold">{row.model}</span>
                      <button
                        type="button"
                        onClick={() => removeModel(row.slug)}
                        className="rounded px-1.5 py-0.5 text-[11px] text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--err)]"
                        title="비교 목록에서 제거"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <ModBadge mod={row.mod} />
                      <PrecBadge prec={row.prec} grp={row.p_grp} />
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenWorkbench(row)}
                      className="mt-2 rounded-md bg-[var(--accent)] px-2 py-1 text-[11px] font-semibold text-[var(--on-accent)]"
                    >
                      🔬 워크벤치 열기
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              <tr>
                <td className="p-3 font-semibold text-[var(--muted)]">원본 용량</td>
                {items.map(({ row }) => (
                  <td key={row.id} className="p-3 font-mono font-bold">{fmtGB(row.orig_gb)} GB</td>
                ))}
              </tr>
              <tr>
                <td className="p-3 font-semibold text-[var(--muted)]">파라미터 / 활성</td>
                {items.map(({ row }) => (
                  <td key={row.id} className="p-3">
                    {row.inf.is_moe ? `${row.inf.params_b}B (활성 ${row.inf.active_b}B MoE)` : `${row.inf.params_b || "-"}B`}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-3 font-semibold text-[var(--muted)]">현재 PC 적합도</td>
                {items.map(({ row, ev }) => (
                  <td key={row.id} className="p-3 font-bold">{ev.badge}</td>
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
                <td className="p-3 font-semibold text-[var(--muted)]">예상 Decode / Prefill</td>
                {items.map(({ row, perf }) => (
                  <td key={row.id} className="p-3 font-mono">
                    {perf?.kind === "llm" ? (
                      <>
                        <div className="font-bold text-[var(--ok)]">⚡ {fmtNum(perf.decodeTps)} tok/s</div>
                        <div className="text-[var(--muted)]">🚀 {fmtNum(perf.prefillTps, 0)} tok/s · TTFT {fmtSecMs(perf.ttftSec)}</div>
                      </>
                    ) : perf?.kind === "media" ? (
                      <span>⏱️ {fmtSecMs(perf.totalSec)} ({perf.steps}스텝)</span>
                    ) : perf?.kind === "rag" ? (
                      <span>⚡ {fmtNum(perf.docsPerSec, 0)} 청크/초</span>
                    ) : perf?.kind === "audio" ? (
                      <span>🎙️ RTF {perf.rtf.toFixed(2)}×</span>
                    ) : perf?.kind === "unsupported" ? (
                      <span className="font-sans text-[11px] text-[var(--muted)]">ℹ️ 미지원 ({perf.roleLabel})</span>
                    ) : (
                      "-"
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-3 font-semibold text-[var(--muted)]">최대 문맥 (모델 / 실사용)</td>
                {items.map(({ row, ev }) => (
                  <td key={row.id} className="p-3">
                    모델 {row.inf.max_ctx_k ? fmtCtxK(row.inf.max_ctx_k) : "-"}
                    {ev.ctxInfo && (
                      <div className="text-[var(--muted)]">
                        FP16 {fmtCtxK(ev.ctxInfo.maxFp16K)} · Q8 {fmtCtxK(ev.ctxInfo.maxQ8K)} · Q4 {fmtCtxK(ev.ctxInfo.maxQ4K)}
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
                  <td key={row.id} className="p-3">{row.lic}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
