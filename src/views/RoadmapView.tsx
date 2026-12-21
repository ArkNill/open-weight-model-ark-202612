import React, { useMemo } from "react";
import type { CatalogRow, TaxonomyV3 } from "@core/types";

interface Props {
  allRows: CatalogRow[];
  taxonomy: TaxonomyV3;
  onOpenWorkbench: (row: CatalogRow) => void;
}

export const RoadmapView: React.FC<Props> = ({ allRows, taxonomy, onOpenWorkbench }) => {
  const byName = useMemo(() => Object.fromEntries(allRows.map((r) => [r.model, r])), [allRows]);
  const engines = useMemo(() => Object.values(taxonomy.engines), [taxonomy]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-base font-extrabold">🗺️ 2024 → 2026 오픈웨이트 아키텍처 &amp; 추론 엔진 진화 로드맵</h2>
        <p className="mt-1 text-xs text-[var(--muted)]">
          5개 진화 트랙과 13종 추론 엔진 생태계를 한눈에 보고, 모델 칩을 클릭해 🔬 모델 워크벤치로 즉시 이동할 수 있습니다.
        </p>
      </div>

      {taxonomy.roadmap.map((tr) => (
        <section key={tr.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h3 className="text-sm font-extrabold">{tr.title}</h3>
          <p className="mb-3 text-xs text-[var(--muted)]">{tr.sub}</p>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            {tr.nodes.map((nd, idx) => {
              const famSet = new Set(nd.families || []);
              const famCount = allRows.filter((r) => r.arch?.family && famSet.has(r.arch.family)).length;
              const matched = (nd.sampleModels || []).map((name) => byName[name]).filter(Boolean);
              return (
                <div key={idx} className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="badge b-nat">{nd.era}</span>
                      {famCount > 0 && <span className="text-[11px] text-[var(--muted)]">아카이브 {famCount}종</span>}
                    </div>
                    <h4 className="mt-2 text-xs font-extrabold">{nd.title}</h4>
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">{nd.desc}</p>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {matched.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onOpenWorkbench(r)}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-semibold hover:border-[var(--accent)]"
                      >
                        🔬 {r.model.replace(" Instruct", "").replace(" (+M3.1-Flash)", "")}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <section className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="mb-2 text-sm font-extrabold">⚙️ 2026 오픈웨이트 추론 엔진 생태계 비교 (13종)</h3>
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
              <th className="p-2.5">엔진</th>
              <th className="p-2.5">분류</th>
              <th className="p-2.5">포맷 · 최저 비트</th>
              <th className="p-2.5">오프로드 · NVMe</th>
              <th className="p-2.5">투기적 디코딩</th>
              <th className="p-2.5">핵심 특징 &amp; 주의점</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {engines.map((e) => (
              <tr key={e.id}>
                <td className="p-2.5 font-bold">
                  <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                    {e.name} ↗
                  </a>
                </td>
                <td className="p-2.5">
                  <span className={`badge ${e.group === "custom_moe" ? "b-custom" : e.group === "gguf" ? "b-nat" : "b-bf16"}`}>
                    {e.groupLabel}
                  </span>
                </td>
                <td className="p-2.5">
                  <div>{e.formats.join(" · ")}</div>
                  <div className="text-[11px] text-[var(--muted)]">최저 ~{e.minBpw} bpw</div>
                </td>
                <td className="p-2.5">
                  <div>{e.supportsOffload ? (e.expertCache ? "✅ ExpertCache" : "✅ RAM 오프로드") : "풀VRAM/TP"}</div>
                  <div className="text-[11px] text-[var(--muted)]">{e.supportsNvme ? "NVMe 스트리밍" : "-"}</div>
                </td>
                <td className="p-2.5">
                  {e.specMethods
                    .filter((s) => s !== "none")
                    .map((s) => taxonomy.specDecoders[s]?.short || s)
                    .join(", ") || "-"}
                </td>
                <td className="p-2.5">
                  <div>{e.tagline}</div>
                  <div className="mt-0.5 text-[11px] text-[var(--warn)]">{e.caveat}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};
