import React, { useMemo } from "react";
import {
  ROLE_META,
  XRAY_ROLE_KEYS,
  compareXrayModels,
  computeRoleShareOfMeasured,
  computeRoleShareOfTotal,
  fmtGb,
  formatUnprobedByRoleSummary,
  getRoleBytes,
  getRoleUnprobedCount,
  type ResolvedCompareSelection,
  type XrayIndexModel,
} from "@core/xray";
import type { Locale } from "@core/types";

interface Props {
  models: XrayIndexModel[];
  selection: ResolvedCompareSelection;
  onChangePair: (left: string, right: string) => void;
  onInspect: (slug: string) => void;
  theme: "dark" | "light";
  locale: Locale;
}

const QUICK_PAIRS: { label: string; left: string; right: string }[] = [
  { label: "DeepSeek-V4.1-Flash vs GLM-5.4", left: "deepseek-v4-1-flash-1214", right: "z-ai-glm-5-4" },
  { label: "Qwen4-35B-A3B vs Gemma-4-26B-A4B", left: "qwen4-35b-a3b", right: "gemma-4-26b-a4b-instruct" },
  { label: "Kimi-K3.1-Pro vs LongCat-2.5", left: "kimi-k3-1-pro", right: "meituan-longcat-2-5-1-78t" },
  { label: "Ling-3.3-flash vs INTELLECT-4", left: "inclusionai-ling-3-3-flash", right: "primeintellect-intellect-4" },
  { label: "DeepSeek-V4.1 vs Hy4.1 (Engram)", left: "deepseek-v4-1-flash-1214", right: "tencent-hy4-1-flash" },
];

export const ModelCompareSection: React.FC<Props> = ({
  models,
  selection,
  onChangePair,
  onInspect,
  theme,
  locale,
}) => {
  const isDark = theme === "dark";
  const isEn = locale === "en";
  const okModels = useMemo(() => models.filter((m) => m.status === "ok"), [models]);

  const { left, right, missingSlugs: missingNotice, hasValidPair } = selection;
  const awaitingOtherSide = !hasValidPair && missingNotice.length === 0 && (Boolean(left) !== Boolean(right) || (!left && !right));

  const diffRows = useMemo(
    () => (hasValidPair && left && right ? compareXrayModels(left, right, locale) : []),
    [hasValidPair, left, right, locale],
  );

  if (!okModels.length) return null;

  const renderRoleBar = (m: XrayIndexModel) => {
    const segs = XRAY_ROLE_KEYS.map((k) => {
      const b = getRoleBytes(m.roleBytes, k);
      const wholePct = computeRoleShareOfTotal(m, k);
      const measPct = computeRoleShareOfMeasured(m, k);
      const unprobed = getRoleUnprobedCount(m, k);
      return { k, b, wholePct, measPct, unprobed, meta: ROLE_META[k] };
    })
      .filter((s) => s.b > 0 || s.unprobed > 0)
      .sort((a, b) => b.b - a.b);

    const unprobedDesc = !m.isComplete ? formatUnprobedByRoleSummary(m, locale) : "";

    return (
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-2xs">
          <button
            type="button"
            onClick={() => onInspect(m.slug)}
            className="min-w-0 max-w-full truncate text-left font-extrabold text-[var(--accent)] hover:underline"
          >
            {m.model} ↗
          </button>
          <span className="min-w-0 break-words font-mono font-bold text-[var(--text)]">
            {m.isComplete
              ? fmtGb(m.totalBytes)
              : m.propagatedTensors > 0
                ? `~${fmtGb(m.totalBytes)} (${isEn ? "partial est., incl. propagated · unprobed excl." : "부분 추정 합계 · 전파 포함 · 미측정 제외"})`
                : `~${fmtGb(m.totalBytes)} (${isEn ? "measured only" : "측정분만"})`}
          </span>
        </div>
        {!m.isComplete ? (
          <div className="break-words text-3xs font-semibold text-[var(--b-warn-fg)]">
            {m.propagatedTensors > 0
              ? isEn
                ? `Partial estimated breakdown (${m.directTensors.toLocaleString()} direct + ${m.propagatedTensors.toLocaleString()} propagated · whole-model % withheld · excludes ${unprobedDesc} unprobed)`
                : `부분 추정 바이트 구성 (직접 ${m.directTensors.toLocaleString()} + 전파 ${m.propagatedTensors.toLocaleString()}키 포함 · 전체 대비 % 보류 · 미측정 ${unprobedDesc} 제외)`
              : isEn
                ? `Measured-byte breakdown (whole-model % withheld · excludes ${unprobedDesc} unprobed)`
                : `측정된 바이트 내 구성 (전체 대비 % 보류 · 미측정 ${unprobedDesc} 제외)`}
          </div>
        ) : null}
        <div className="flex h-3.5 w-full overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface2)]">
          {segs
            .filter((s) => s.b > 0)
            .map((s) => (
              <div
                key={s.k}
                style={{
                  width: `${Math.max(0.8, s.measPct)}%`,
                  backgroundColor: isDark ? s.meta.colorDark : s.meta.colorLight,
                }}
                title={
                  s.wholePct !== null
                    ? `${isEn ? s.meta.labelEn : s.meta.labelKo}: ${fmtGb(s.b)} (${s.wholePct.toFixed(1)}%)`
                    : m.propagatedTensors > 0
                      ? `${isEn ? s.meta.labelEn : s.meta.labelKo}: ${fmtGb(s.b)} (${s.measPct.toFixed(1)}% ${isEn ? "of partial est. incl. propagated; whole-model % withheld" : "부분 추정(전파 포함) 기준 · 전체 % 보류"}${s.unprobed > 0 ? `, +${s.unprobed} unprobed` : ""})`
                      : `${isEn ? s.meta.labelEn : s.meta.labelKo}: ${fmtGb(s.b)} (${s.measPct.toFixed(1)}% ${isEn ? "of measured; whole-model % withheld" : "측정분 기준 · 전체 % 보류"}${s.unprobed > 0 ? `, +${s.unprobed} unprobed` : ""})`
                }
              />
            ))}
        </div>
        <div className="flex flex-wrap gap-2 text-3xs text-[var(--muted)]">
          {segs.slice(0, 6).map((s) => (
            <span key={s.k} className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2 w-2 rounded-sm"
                style={{ backgroundColor: isDark ? s.meta.colorDark : s.meta.colorLight }}
              />
              {isEn ? s.meta.shortEn : s.meta.shortKo}{" "}
              {s.wholePct !== null
                ? `${s.wholePct.toFixed(1)}%`
                : `${fmtGb(s.b, 1)} (${s.measPct.toFixed(1)}% ${m.propagatedTensors > 0 ? (isEn ? "est." : "추정") : isEn ? "meas." : "측정"}${s.unprobed > 0 ? ` +${s.unprobed}?` : ""})`}
            </span>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {hasValidPair && left && right && (!left.isComplete || !right.isComplete) ? (
        <div className="ark-card rounded-2xl border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-4 py-2.5 text-xs font-semibold text-[var(--b-warn-fg)]">
          {isEn
            ? `Partial-coverage model included (${[!left.isComplete ? `${left.model}: ${left.unprobedTensors} unprobed [${formatUnprobedByRoleSummary(left, locale)}]` : null, !right.isComplete ? `${right.model}: ${right.unprobedTensors} unprobed [${formatUnprobedByRoleSummary(right, locale)}]` : null].filter(Boolean).join("; ")}) — whole-model byte delta and full-model percentage shares are withheld (partial totals include propagated estimates where present and exclude unprobed tensors).`
            : `부분 집계 모델 포함 (${[!left.isComplete ? `${left.model} 미측정 ${left.unprobedTensors}키 [${formatUnprobedByRoleSummary(left, locale)}]` : null, !right.isComplete ? `${right.model} 미측정 ${right.unprobedTensors}키 [${formatUnprobedByRoleSummary(right, locale)}]` : null].filter(Boolean).join("; ")}) — 총 용량 차이와 전체 대비 비중 비교는 보류하며, 부분 합계(전파 추정 포함 시 명시 · 미측정 제외) 기준 분모로 표시합니다.`}
        </div>
      ) : null}

      {missingNotice.length > 0 ? (
        <div className="ark-card rounded-2xl border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-4 py-2.5 text-xs font-semibold text-[var(--b-warn-fg)] [overflow-wrap:anywhere]">
          {isEn
            ? `Requested compare slug(s) not available in X-Ray DB: ${missingNotice.join(", ")} — select two dissected models or a quick pair below to compare.`
            : `요청한 비교 슬러그(${missingNotice.join(", ")})가 실측 X-Ray DB에 없습니다. 아래에서 유효한 2개 모델이나 빠른 비교 쌍을 선택하세요.`}
        </div>
      ) : awaitingOtherSide ? (
        <div className="ark-card rounded-2xl border border-[var(--border)] bg-[var(--surface2)] px-4 py-2.5 text-xs font-semibold text-[var(--muted)]">
          {isEn
            ? "Select both Model A and Model B below to display comparison bars and diff table."
            : "비교 모델 A와 B를 모두 선택하면 막대와 구조 비교 표가 표시됩니다."}
        </div>
      ) : null}

      <div className="ark-card rounded-2xl p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-[var(--text)]">
            {isEn ? "Side-by-Side Real-Weight Structure Diff" : "2모델 실물 레이어 · 전문가 구조 나란히 비교"}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PAIRS.filter(
              (qp) => okModels.some((m) => m.slug === qp.left) && okModels.some((m) => m.slug === qp.right),
            ).map((qp) => (
              <button
                key={qp.label}
                type="button"
                onClick={() => onChangePair(qp.left, qp.right)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-3xs font-semibold text-[var(--text)] hover:border-[var(--accent)]"
              >
                {qp.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="xray-compare-left" className="mb-1 block text-3xs font-bold text-[var(--muted)]">
              {isEn ? "Model A (Left)" : "비교 모델 A (좌측)"}
            </label>
            <select
              id="xray-compare-left"
              value={left?.slug || ""}
              onChange={(e) => onChangePair(e.target.value, right?.slug || "")}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs font-bold text-[var(--text)]"
            >
              {!left ? <option value="">{isEn ? "-- Select Model A --" : "-- 비교 모델 A 선택 --"}</option> : null}
              {okModels.map((m) => (
                <option key={m.slug} value={m.slug}>
                  {m.model} ({m.isMoe ? `MoE ${m.numExperts ?? "?"}E` : "Dense"} · {m.isComplete ? fmtGb(m.totalBytes) : `~${fmtGb(m.totalBytes)} partial`})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="xray-compare-right" className="mb-1 block text-3xs font-bold text-[var(--muted)]">
              {isEn ? "Model B (Right)" : "비교 모델 B (우측)"}
            </label>
            <select
              id="xray-compare-right"
              value={right?.slug || ""}
              onChange={(e) => onChangePair(left?.slug || "", e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs font-bold text-[var(--text)]"
            >
              {!right ? <option value="">{isEn ? "-- Select Model B --" : "-- 비교 모델 B 선택 --"}</option> : null}
              {okModels.map((m) => (
                <option key={m.slug} value={m.slug}>
                  {m.model} ({m.isMoe ? `MoE ${m.numExperts ?? "?"}E` : "Dense"} · {m.isComplete ? fmtGb(m.totalBytes) : `~${fmtGb(m.totalBytes)} partial`})
                </option>
              ))}
            </select>
          </div>
        </div>

        {hasValidPair && left && right ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {renderRoleBar(left)}
            {renderRoleBar(right)}
          </div>
        ) : null}
      </div>

      {hasValidPair && left && right ? (
        <div className="ark-card overflow-x-auto rounded-2xl">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-[var(--surface2)] text-3xs text-[var(--muted)]">
              <tr>
                <th className="px-3.5 py-2.5 font-bold">{isEn ? "Structural Dimension" : "실물 해부 항목"}</th>
                <th className="px-3.5 py-2.5 font-bold text-[var(--text)]">{left.model}</th>
                <th className="px-3.5 py-2.5 font-bold text-[var(--text)]">{right.model}</th>
                <th className="px-3.5 py-2.5 font-bold">{isEn ? "Delta" : "차이"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {diffRows.map((r) => (
                <tr key={r.labelEn} className="hover:bg-[var(--surface2)]/60">
                  <td className="px-3.5 py-2.5 font-semibold text-[var(--muted)]">
                    {isEn ? r.labelEn : r.labelKo}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[var(--text)]">{r.left}</td>
                  <td className="px-3.5 py-2.5 font-mono text-[var(--text)]">{r.right}</td>
                  <td className="px-3.5 py-2.5 font-mono text-2xs text-[var(--accent)]">{r.diffNote || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
};
