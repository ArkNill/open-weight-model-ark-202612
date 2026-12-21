import React, { useMemo, useState } from "react";
import type { CatalogRow, PlatformId, TaxonomyV3 } from "@core/types";

interface Props {
  allRows: CatalogRow[];
  taxonomy: TaxonomyV3;
  onOpenWorkbench: (row: CatalogRow) => void;
  onExploreArchFamily: (famId: string) => void;
}

export const RoadmapView: React.FC<Props> = ({ allRows, taxonomy, onOpenWorkbench, onExploreArchFamily }) => {
  const byName = useMemo(() => Object.fromEntries(allRows.map((r) => [r.model, r])), [allRows]);
  const engines = useMemo(() => Object.values(taxonomy.engines), [taxonomy]);

  const [activeTrackId, setActiveTrackId] = useState<string>("all");
  const [engPlat, setEngPlat] = useState<"all" | PlatformId>("all");
  const [engOffloadOnly, setEngOffloadOnly] = useState(false);
  const [engNvmeOnly, setEngNvmeOnly] = useState(false);

  const visibleTracks = useMemo(
    () => (activeTrackId === "all" ? taxonomy.roadmap : taxonomy.roadmap.filter((t) => t.id === activeTrackId)),
    [taxonomy.roadmap, activeTrackId],
  );

  const filteredEngines = useMemo(
    () =>
      engines.filter((e) => {
        if (engPlat !== "all" && !e.platforms.includes(engPlat)) return false;
        if (engOffloadOnly && !e.supportsOffload) return false;
        if (engNvmeOnly && !e.supportsNvme) return false;
        return true;
      }),
    [engines, engPlat, engOffloadOnly, engNvmeOnly],
  );

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
        <div>
          <h2 className="text-base font-extrabold">🗺️ 2024 → 2026 오픈웨이트 아키텍처 &amp; 추론 엔진 진화 로드맵</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            5개 진화 트랙과 13종 추론 엔진 생태계를 한눈에 보고, 대표 모델(🔬 워크벤치) 또는 계열 전체(📚 카탈로그 필터)로 즉시 이동할 수 있습니다.
          </p>
        </div>

        {/* Track Quick-Jump TOC */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setActiveTrackId("all")}
            aria-pressed={activeTrackId === "all"}
            className={`rounded-lg border px-2.5 py-1 font-bold ${
              activeTrackId === "all"
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface2)]"
            }`}
          >
            전체 5트랙 보기
          </button>
          {taxonomy.roadmap.map((tr) => (
            <button
              key={tr.id}
              type="button"
              onClick={() => setActiveTrackId(tr.id)}
              aria-pressed={activeTrackId === tr.id}
              className={`rounded-lg border px-2.5 py-1 font-semibold ${
                activeTrackId === tr.id
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
              }`}
            >
              {tr.title}
            </button>
          ))}
        </div>
      </div>

      {visibleTracks.map((tr) => (
        <section key={tr.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h3 className="text-sm font-extrabold">{tr.title}</h3>
          <p className="mb-3 text-xs text-[var(--muted)]">{tr.sub}</p>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            {tr.nodes.map((nd, idx) => {
              const famSet = new Set(nd.families || []);
              const famCount = allRows.filter((r) => r.arch?.family && famSet.has(r.arch.family)).length;
              const matched = (nd.sampleModels || []).map((name) => byName[name]).filter(Boolean);
              const primaryFam = (nd.families || []).find((f) =>
                allRows.some((r) => r.arch?.family === f),
              );
              return (
                <div key={idx} className="flex flex-col rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="badge b-nat">{nd.era}</span>
                      {famCount > 0 && <span className="text-2xs text-[var(--muted)] tabular-nums">아카이브 {famCount}종</span>}
                    </div>
                    <h4 className="mt-2 break-keep text-xs font-extrabold">{nd.title}</h4>
                    <p className="mt-1 break-keep text-2xs leading-relaxed text-[var(--muted)]">{nd.desc}</p>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {matched.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onOpenWorkbench(r)}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-left text-2xs font-semibold hover:border-[var(--accent)]"
                      >
                        🔬 {r.model.replace(" Instruct", "").replace(" (+M3.1-Flash)", "")}
                      </button>
                    ))}
                  </div>
                  {primaryFam && (
                    <div className="mt-auto pt-2.5">
                      <button
                        type="button"
                        onClick={() => onExploreArchFamily(primaryFam)}
                        className="text-2xs font-bold text-[var(--accent)] hover:underline"
                      >
                        📚 이 계열 카탈로그에서 보기 →
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold">
            ⚙️ 2026 오픈웨이트 추론 엔진 생태계 비교 ({filteredEngines.length}/{engines.length}종)
          </h3>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
            <select
              value={engPlat}
              onChange={(e) => setEngPlat(e.target.value as "all" | PlatformId)}
              className="min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1"
            >
              <option value="all">플랫폼: 전체</option>
              <option value="blackwell">Blackwell (FP4/FP8)</option>
              <option value="ada">Ada/Hopper (FP8)</option>
              <option value="ampere">Ampere (BF16)</option>
              <option value="apple">Apple Silicon (MLX)</option>
              <option value="amd_gpu">AMD GPU</option>
              <option value="cpu">CPU 전용</option>
            </select>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold">
              <input type="checkbox" checked={engOffloadOnly} onChange={(e) => setEngOffloadOnly(e.target.checked)} />
              RAM 오프로드
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold">
              <input type="checkbox" checked={engNvmeOnly} onChange={(e) => setEngNvmeOnly(e.target.checked)} />
              NVMe 지원
            </label>
          </div>
        </div>

        <div className="overflow-x-auto">
        <table className="ark-table w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
              <th className="whitespace-nowrap p-2.5">엔진</th>
              <th className="whitespace-nowrap p-2.5">분류</th>
              <th className="p-2.5">포맷 · 최저 비트</th>
              <th className="min-w-[9.5rem] whitespace-nowrap p-2.5">오프로드 · NVMe</th>
              <th className="p-2.5">투기적 디코딩</th>
              <th className="p-2.5">핵심 특징 &amp; 주의점</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {filteredEngines.map((e) => (
              <tr key={e.id}>
                <td className="whitespace-nowrap p-2.5 font-bold">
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
                  <div className="whitespace-nowrap text-2xs text-[var(--muted)]">최저 ~{e.minBpw} bpw</div>
                </td>
                <td className="min-w-[9.5rem] whitespace-nowrap p-2.5">
                  <div>{e.supportsOffload ? (e.expertCache ? "✅ ExpertCache" : "✅ RAM 오프로드") : "풀 VRAM / TP"}</div>
                  <div className="text-2xs text-[var(--muted)]">{e.supportsNvme ? "NVMe 스트리밍" : "-"}</div>
                </td>
                <td className="p-2.5">
                  {(() => {
                    const specs = e.specMethods
                      .filter((s) => s !== "none")
                      .map((s) => taxonomy.specDecoders[s]?.short || s);
                    if (specs.length === 0) return "-";
                    return (
                      <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
                        {specs.map((label, i) => (
                          <span key={label} className="whitespace-nowrap">
                            {label}
                            {i < specs.length - 1 ? "," : ""}
                          </span>
                        ))}
                      </div>
                    );
                  })()}
                </td>
                <td className="break-keep p-2.5">
                  <div>{e.tagline}</div>
                  <div className="mt-0.5 text-2xs text-[var(--muted)]">
                    <span className="font-bold text-[var(--warn)]">주의:</span> {e.caveat}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>
    </div>
  );
};
