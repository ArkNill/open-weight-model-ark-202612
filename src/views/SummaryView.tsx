import React from "react";
import { fmtGB, fmtTB, fmtTiB } from "@core/presets";
import type { CatalogV3, SheetKey, TopView } from "@core/types";

interface Props {
  catalog: CatalogV3;
  selected: Set<string>;
  runnableCounts: { full: number; hybrid: number; over: number; ok: number; total: number };
  onNavigate: (view: TopView) => void;
}

export const SummaryView: React.FC<Props> = ({ catalog, selected, runnableCounts, onNavigate }) => {
  const { stats, sheets, xlsxName } = catalog;
  const base = import.meta.env.BASE_URL || "/";

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-semibold text-[var(--muted)]">전체 아카이브</div>
          <div className="mt-1 text-2xl font-extrabold">{stats.totalItems}종</div>
          <div className="mt-1 text-xs text-[var(--muted)]">
            {fmtGB(stats.totalOrigGb)} GB ({fmtTB(stats.totalOrigGb)} TB · OS ≈ {fmtTiB(stats.totalOrigGb)} TiB)
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--muted)] opacity-85">10진법 실측 (1 TB = 1,000 GB · HDD 스펙 기준)</div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-semibold text-[var(--muted)]">워크벤치 분석 지원</div>
          <div className="mt-1 text-2xl font-extrabold text-[var(--accent)]">{stats.runnableItems}종</div>
          <div className="mt-1 text-xs text-[var(--muted)]">
            현재 PC 구동 가능 {runnableCounts.ok}종 (풀 {runnableCounts.full} · 하이브리드 {runnableCounts.hybrid})
          </div>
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

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onNavigate("rec")} className="rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white hover:opacity-90">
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
        다운로드한 모델 폴더도 똑같이 ~9.1% 작게 표시되므로 하단 계산기에는 <strong>HDD 스펙 그대로(예: 24 TB, 파일시스템 여유 고려 23~23.5 TB)</strong> 입력해 비교하시면 됩니다.
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="mb-2 text-sm font-bold">모달리티 분포 (6개 모달리티)</h3>
        <div className="flex flex-wrap gap-2">
          {Object.entries(stats.modalityCounts).map(([m, c]) => (
            <span key={m} className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-semibold">
              {m}: <strong>{c}종</strong>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
