import React, { useMemo } from "react";
import { evaluateModel } from "@core/engine";
import { fmtGB, fmtTB, fmtTiB, getHwBudget } from "@core/presets";
import type { CatalogRow, CatalogV3, HwSpec, SheetKey, TaxonomyV3, TopView } from "@core/types";
import { ModBadge } from "@components/Badges";

interface Props {
  catalog: CatalogV3;
  allRows: CatalogRow[];
  hw: HwSpec;
  taxonomy: TaxonomyV3;
  selected: Set<string>;
  runnableCounts: { full: number; hybrid: number; over: number; ok: number; total: number };
  onNavigate: (view: TopView) => void;
  onNavigateSheetWithMod: (sheet: SheetKey, mod?: string) => void;
  onToggleSelect: (id: string) => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onAddCompare: (row: CatalogRow) => void;
}

export const SummaryView: React.FC<Props> = ({
  catalog,
  allRows,
  hw,
  taxonomy,
  selected,
  runnableCounts,
  onNavigate,
  onNavigateSheetWithMod,
  onToggleSelect,
  onOpenWorkbench,
  onAddCompare,
}) => {
  const { stats, sheets, xlsxName } = catalog;
  const base = import.meta.env.BASE_URL || "/";
  const budget = getHwBudget(hw);

  const okPct = runnableCounts.total > 0 ? (runnableCounts.ok / runnableCounts.total) * 100 : 0;
  const fullPct = runnableCounts.total > 0 ? (runnableCounts.full / runnableCounts.total) * 100 : 0;
  const hybridPct = runnableCounts.total > 0 ? (runnableCounts.hybrid / runnableCounts.total) * 100 : 0;

  const modalityEntries = useMemo(
    () => Object.entries(stats.modalityCounts).sort((a, b) => b[1] - a[1]),
    [stats.modalityCounts],
  );

  const top10 = useMemo(() => {
    const evaluated = allRows
      .filter((r) => r.inf?.runnable)
      .map((r) => ({ r, ev: evaluateModel(r, hw, taxonomy) }));
    const runnableOnly = evaluated.filter((x) => x.ev.status === "full" || x.ev.status === "hybrid");
    const pool = runnableOnly.length > 0 ? runnableOnly : evaluated;
    return pool
      .sort((a, b) => b.ev.rankScore - a.ev.rankScore || (b.r.inf.params_b || 0) - (a.r.inf.params_b || 0))
      .slice(0, 10);
  }, [allRows, hw, taxonomy]);

  return (
    <div className="space-y-4">
      {/* Top KPI Row: Current PC Runnable Ratio FIRST (Left-Top) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between gap-1 text-xs font-semibold text-[var(--muted)]">
            <span>현재 PC 구동 가능</span>
            <button
              type="button"
              onClick={() => onNavigate("rec")}
              className="font-bold text-[var(--accent)] hover:underline"
            >
              PC 변경 →
            </button>
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-[var(--accent)]">{runnableCounts.ok}종</span>
            <span className="text-xs font-semibold text-[var(--muted)]">
              / {runnableCounts.total}종 ({okPct.toFixed(0)}%)
            </span>
          </div>
          <div className="mt-1 truncate text-[11px] text-[var(--muted)]" title={budget.effectiveGpuLabel}>
            {budget.effectiveGpuLabel}
          </div>
          <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]" aria-label="구동 가능 비율">
            <div style={{ width: `${fullPct.toFixed(1)}%`, background: "var(--ok)" }} title={`풀 VRAM ${runnableCounts.full}종`} />
            <div style={{ width: `${hybridPct.toFixed(1)}%`, background: "var(--warn)" }} title={`하이브리드 ${runnableCounts.hybrid}종`} />
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-2 text-[11px] text-[var(--muted)]">
            <span>🟢 풀 {runnableCounts.full}</span>
            <span>🟡 하이브리드 {runnableCounts.hybrid}</span>
            <span>🔴 초과 {runnableCounts.over}</span>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-semibold text-[var(--muted)]">전체 아카이브</div>
          <div className="mt-1 text-2xl font-extrabold">{stats.totalItems}종</div>
          <div className="mt-1 text-xs text-[var(--muted)]">
            {fmtGB(stats.totalOrigGb)} GB ({fmtTB(stats.totalOrigGb)} TB · OS ≈ {fmtTiB(stats.totalOrigGb)} TiB)
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--muted)] opacity-85">10진법 실측 (1 TB = 1,000 GB · HDD 스펙 기준)</div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-semibold text-[var(--muted)]">아키텍처 · 추론 생태계</div>
          <div className="mt-1 text-2xl font-extrabold">41패밀리 · 13엔진</div>
          <div className="mt-1 text-xs text-[var(--muted)]">투기적 디코딩 9종 · 어텐션 커널 10종 · 로드맵 5트랙</div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-semibold text-[var(--muted)]">프라이버시 &amp; 정본 다운로드</div>
          <div className="mt-1 text-base font-bold text-[var(--ok)]">🔒 100% 클릭식 · 자동 스캔 0</div>
          <a
            href={`${base}${xlsxName}`}
            download
            className="mt-2 inline-block rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
          >
            📥 {xlsxName}
          </a>
        </div>
      </div>

      {/* Primary Action Shortcuts */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onNavigate("rec")}
          className="rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)] hover:opacity-90"
        >
          🛠️ 내 PC 맞춤 추천 시작 →
        </button>
        <button type="button" onClick={() => onNavigate("workbench")} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-bold hover:bg-[var(--surface2)]">
          🔬 모델 워크벤치 열기 →
        </button>
        <button type="button" onClick={() => onNavigate("compare")} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-bold hover:bg-[var(--surface2)]">
          ⚖️ 모델 VS 비교 →
        </button>
        <button type="button" onClick={() => onNavigate("roadmap")} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-bold hover:bg-[var(--surface2)]">
          🗺️ 아키텍처 로드맵 →
        </button>
      </div>

      {/* Interactive Distribution Bars: Sheet Volume + Modality Share */}
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-sm font-extrabold">📊 시트별 용량 · 종수 분포 (클릭해 시트 열기)</h3>
            <span className="text-[11px] text-[var(--muted)]">합계 {fmtTB(stats.totalOrigGb)} TB</span>
          </div>
          <div className="space-y-2">
            {sheets.map((s) => {
              const gb = s.rows.reduce((acc, r) => acc + r.orig_gb, 0);
              const pct = stats.totalOrigGb > 0 ? (gb / stats.totalOrigGb) * 100 : 0;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => onNavigate(s.key as SheetKey)}
                  className="block w-full rounded-lg border border-transparent p-1.5 text-left transition hover:border-[var(--border)] hover:bg-[var(--surface2)]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold">
                      {s.icon} {s.label} <span className="font-normal text-[var(--muted)]">({s.rows.length}종)</span>
                    </span>
                    <span className="font-mono text-[11px] text-[var(--muted)]">
                      {fmtTB(gb)} TB ({pct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.max(pct, 1.2).toFixed(1)}%`, background: "var(--accent)" }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-sm font-extrabold">🧩 모달리티 분포 (클릭해 시트 1 필터)</h3>
            <span className="text-[11px] text-[var(--muted)]">총 {stats.totalItems}종</span>
          </div>
          <div className="space-y-2">
            {modalityEntries.map(([mod, count]) => {
              const pct = stats.totalItems > 0 ? (count / stats.totalItems) * 100 : 0;
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => onNavigateSheetWithMod("s1", mod)}
                  className="block w-full rounded-lg border border-transparent p-1.5 text-left transition hover:border-[var(--border)] hover:bg-[var(--surface2)]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold">{mod}</span>
                    <span className="font-mono text-[11px] text-[var(--muted)]">
                      {count}종 ({pct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.max(pct, 1.5).toFixed(1)}%`, background: "var(--ok)" }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Top 10 Quick Entry for Current PC */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold">🏆 현재 PC 추천 Top 10 빠른 진입</h3>
            <p className="text-xs text-[var(--muted)]">
              {budget.effectiveGpuLabel} 기준 상위 추천 모델입니다. 클릭해 워크벤치·VS 비교로 바로 이동하세요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("rec")}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-semibold hover:border-[var(--accent)]"
          >
            전체 {runnableCounts.ok}종 보기 →
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                <th className="p-2">담기</th>
                <th className="p-2">#</th>
                <th className="p-2">모델</th>
                <th className="p-2">적합도</th>
                <th className="p-2">추천 양자화 · 엔진</th>
                <th className="p-2 text-right">원본 GB</th>
                <th className="p-2">분석</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {top10.map(({ r, ev }, idx) => (
                <tr key={r.id} className="hover:bg-[var(--surface2)]">
                  <td className="p-2">
                    <input type="checkbox" checked={selected.has(r.id)} onChange={() => onToggleSelect(r.id)} />
                  </td>
                  <td className="p-2 font-mono text-[var(--muted)]">{idx + 1}</td>
                  <td className="p-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(r)}
                        className="text-left font-bold hover:text-[var(--accent)]"
                      >
                        {r.model}
                      </button>
                      <ModBadge mod={r.mod} />
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">{r.cat} · {r.sub}</div>
                  </td>
                  <td className="p-2 font-bold whitespace-nowrap">{ev.badge}</td>
                  <td className="p-2">
                    <div className="font-semibold">{ev.quant}</div>
                    <div className="text-[11px] text-[var(--muted)]">{ev.eng.primary}</div>
                  </td>
                  <td className="p-2 text-right font-mono font-bold">{fmtGB(r.orig_gb)}</td>
                  <td className="p-2 whitespace-nowrap">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(r)}
                        className="rounded-md bg-[var(--accent)] px-2 py-1 font-semibold text-[var(--on-accent)]"
                        title="워크벤치에서 분석"
                      >
                        🔬
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddCompare(r)}
                        className="rounded-md border border-[var(--border)] px-2 py-1 font-semibold"
                        title="VS 비교에 추가"
                      >
                        ⚖️
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Sheet Breakdown Table */}
      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-xs text-[var(--muted)]">
              <th className="p-3">시트</th>
              <th className="p-3">포함 도메인</th>
              <th className="p-3 text-right">종수</th>
              <th className="p-3 text-right">원본 용량 (GB)</th>
              <th className="p-3 text-right">TB (10진법)</th>
              <th className="p-3 text-right">TiB (OS 표기)</th>
              <th className="p-3 text-right">선택됨</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {sheets.map((s) => {
              const gb = s.rows.reduce((acc, r) => acc + r.orig_gb, 0);
              const selCnt = s.rows.filter((r) => selected.has(r.id)).length;
              return (
                <tr key={s.key} className="cursor-pointer hover:bg-[var(--surface2)]" onClick={() => onNavigate(s.key as SheetKey)}>
                  <td className="p-3 font-bold">
                    {s.icon} {s.label}
                  </td>
                  <td className="p-3 text-xs text-[var(--muted)]">{s.desc}</td>
                  <td className="p-3 text-right font-semibold">{s.rows.length}종</td>
                  <td className="p-3 text-right font-mono">{fmtGB(gb)}</td>
                  <td className="p-3 text-right font-mono">{fmtTB(gb)} TB</td>
                  <td className="p-3 text-right font-mono text-[var(--muted)]">{fmtTiB(gb)} TiB</td>
                  <td className="p-3 text-right text-xs">{selCnt > 0 ? `✅ ${selCnt}종` : "-"}</td>
                </tr>
              );
            })}
            <tr className="bg-[var(--surface2)]/60 font-bold">
              <td className="p-3">전체 합계</td>
              <td className="p-3 text-xs font-normal text-[var(--muted)]">10진법 HDD 스펙 기준 vs 2진법 OS/Windows 표기</td>
              <td className="p-3 text-right">{stats.totalItems}종</td>
              <td className="p-3 text-right font-mono">{fmtGB(stats.totalOrigGb)}</td>
              <td className="p-3 text-right font-mono">{fmtTB(stats.totalOrigGb)} TB</td>
              <td className="p-3 text-right font-mono text-[var(--muted)]">{fmtTiB(stats.totalOrigGb)} TiB</td>
              <td className="p-3 text-right text-xs">{selected.size > 0 ? `✅ ${selected.size}종` : "-"}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)]/60 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--muted)]">
        <strong className="text-[var(--text)]">💡 용량 단위 안내 (10진법 TB vs Windows/OS 표기 TiB):</strong>{" "}
        방주의 모든 원본 보관 용량은 HDD 제조사 스펙과 동일한 <strong>10진법(1 TB = 1,000 GB)</strong>입니다.
        예를 들어 <strong>24 TB HDD</strong>는 Windows 탐색기에서 2진법 환산치인 <strong>약 21.8 TB(21.83 TiB)</strong>로 표시되지만,
        다운로드한 모델 폴더도 똑같이 ~9.1% 작게 표시되므로 상단 보관함 계산기에는 <strong>HDD 스펙 그대로(예: 24 TB, 파일시스템 여유 고려 23~23.5 TB)</strong> 입력해 비교하시면 됩니다.
      </div>
    </div>
  );
};
