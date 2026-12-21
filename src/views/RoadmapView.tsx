import React, { useMemo, useState } from "react";
import { PLATFORMS, PLAT_BY_ID } from "@core/presets";
import type { CatalogRow, HwSpec, PlatformId, TaxonomyV3 } from "@core/types";

interface Props {
  allRows: CatalogRow[];
  taxonomy: TaxonomyV3;
  hw?: HwSpec;
  activeWbRow?: CatalogRow | null;
  onOpenWorkbench: (row: CatalogRow) => void;
  onExploreArchFamily: (famId: string) => void;
  onExploreArchFamilies?: (famIds: string[]) => void;
  onJumpWorkbenchEngine?: (row: CatalogRow, engineId: string) => void;
}

const fmtSpeedRange = (range: [number, number]): string =>
  range[0] === range[1] ? `${range[0].toFixed(1)}×` : `${range[0].toFixed(2)}~${range[1].toFixed(2)}×`;

export const RoadmapView: React.FC<Props> = ({
  allRows,
  taxonomy,
  hw,
  activeWbRow,
  onOpenWorkbench,
  onExploreArchFamily,
  onExploreArchFamilies,
  onJumpWorkbenchEngine,
}) => {
  const byName = useMemo(() => Object.fromEntries(allRows.map((r) => [r.model, r])), [allRows]);
  const engines = useMemo(() => Object.values(taxonomy.engines), [taxonomy]);
  const specDecoders = useMemo(() => Object.values(taxonomy.specDecoders || {}), [taxonomy]);
  const attentionKernels = useMemo(() => Object.values(taxonomy.attentionKernels || {}), [taxonomy]);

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

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const myPlatLabel = hw ? PLAT_BY_ID[hw.plat]?.short || hw.plat : "";
  const isMyPlatActive = Boolean(hw && engPlat === hw.plat);

  return (
    <div id="roadmap-top" className="space-y-4">
      <div className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div>
          <h2 className="text-base font-extrabold">🗺️ 2024 → 2026 오픈웨이트 아키텍처 &amp; 추론 엔진 진화 로드맵</h2>
          <p className="mt-1 break-keep text-xs text-[var(--muted)]">
            5개 진화 트랙과 {engines.length}종 추론 엔진 생태계를 한눈에 보고, 대표 모델(🔬 워크벤치) 또는 계열 전체(📚 카탈로그 필터)로 즉시 이동할 수 있습니다.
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
            전체 {taxonomy.roadmap.length}트랙 보기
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
          <button
            type="button"
            onClick={() => scrollToSection("roadmap-engines-section")}
            className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1 font-bold text-[var(--accent)] hover:border-[var(--accent)]"
          >
            ⚙️ 엔진표 {engines.length}종 ↓
          </button>
        </div>
      </div>

      {visibleTracks.map((tr) => (
        <section key={tr.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h3 className="text-sm font-extrabold">{tr.title}</h3>
          <p className="mb-3 break-keep text-xs text-[var(--muted)]">{tr.sub}</p>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            {tr.nodes.map((nd, idx) => {
              const validFams = (nd.families || []).filter((f) =>
                allRows.some((r) => r.arch?.family === f),
              );
              const famSet = new Set(validFams);
              const famCount = allRows.filter((r) => r.arch?.family && famSet.has(r.arch.family)).length;
              const matched = (nd.sampleModels || []).map((name) => byName[name]).filter(Boolean);
              return (
                <div
                  key={idx}
                  className="flex min-w-0 flex-col rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="badge b-nat">{nd.era}</span>
                      {famCount > 0 && (
                        <span className="text-2xs text-[var(--muted)] tabular-nums">아카이브 {famCount}종</span>
                      )}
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
                  {validFams.length > 0 && (
                    <div className="mt-auto pt-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          onExploreArchFamilies
                            ? onExploreArchFamilies(validFams)
                            : onExploreArchFamily(validFams[0])
                        }
                        className="text-left text-2xs font-bold text-[var(--accent)] hover:underline"
                      >
                        📚 관련 {famCount}종 카탈로그에서 보기 →
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <section
        id="roadmap-engines-section"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-extrabold">
              ⚙️ 2026 오픈웨이트 추론 엔진 생태계 비교 ({filteredEngines.length}/{engines.length}종)
            </h3>
            <button
              type="button"
              onClick={() => scrollToSection("roadmap-top")}
              className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
            >
              ↑ 트랙으로
            </button>
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-xs">
            {hw && (
              <button
                type="button"
                aria-pressed={isMyPlatActive}
                onClick={() => setEngPlat((prev) => (prev === hw.plat ? "all" : hw.plat))}
                className={`rounded-lg border px-2.5 py-1 font-bold transition ${
                  isMyPlatActive
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                }`}
              >
                내 PC 플랫폼 ({myPlatLabel})
              </button>
            )}
            <select
              value={engPlat}
              aria-label="엔진 지원 플랫폼 필터"
              onChange={(e) => setEngPlat(e.target.value as "all" | PlatformId)}
              className="min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1"
            >
              <option value="all">플랫폼: 전체</option>
              {PLATFORMS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === "amd_apu" ? `${p.short} (Strix Halo)` : p.short}
                </option>
              ))}
            </select>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold">
              <input
                type="checkbox"
                checked={engOffloadOnly}
                onChange={(e) => setEngOffloadOnly(e.target.checked)}
              />
              RAM 오프로드
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold">
              <input
                type="checkbox"
                checked={engNvmeOnly}
                onChange={(e) => setEngNvmeOnly(e.target.checked)}
              />
              NVMe 지원
            </label>
          </div>
        </div>

        <div className="min-w-0 overflow-x-auto">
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
              {filteredEngines.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-xs text-[var(--muted)]">
                    선택한 조건에 일치하는 추론 엔진이 없습니다.{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setEngPlat("all");
                        setEngOffloadOnly(false);
                        setEngNvmeOnly(false);
                      }}
                      className="ml-1 font-bold text-[var(--accent)] hover:underline"
                    >
                      필터 초기화
                    </button>
                  </td>
                </tr>
              ) : (
                filteredEngines.map((e) => {
                  const canJumpWb = Boolean(
                    activeWbRow &&
                      activeWbRow.inf?.runnable !== false &&
                      onJumpWorkbenchEngine &&
                      (!hw || e.platforms.includes(hw.plat)),
                  );
                  return (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap p-2.5 align-top font-bold">
                        <a
                          href={e.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[var(--accent)] hover:underline"
                        >
                          {e.name} ↗
                        </a>
                        {canJumpWb && activeWbRow && onJumpWorkbenchEngine && (
                          <div className="mt-1.5">
                            <button
                              type="button"
                              onClick={() => onJumpWorkbenchEngine(activeWbRow, e.id)}
                              title={`${activeWbRow.model}을(를) ${e.name} 엔진으로 워크벤치에서 검토`}
                              className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-3xs font-semibold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              🔬 현재 모델로 검토
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 align-top">
                        <span
                          className={`badge ${
                            e.group === "custom_moe" ? "b-custom" : e.group === "gguf" ? "b-nat" : "b-bf16"
                          }`}
                        >
                          {e.groupLabel}
                        </span>
                      </td>
                      <td className="p-2.5 align-top">
                        <div>{e.formats.join(" · ")}</div>
                        <div className="whitespace-nowrap text-2xs text-[var(--muted)]">
                          최저 ~{e.minBpw} bpw
                        </div>
                      </td>
                      <td className="min-w-[9.5rem] whitespace-nowrap p-2.5 align-top">
                        <div>
                          {e.supportsOffload
                            ? e.expertCache
                              ? "✅ ExpertCache"
                              : "✅ RAM 오프로드"
                            : "풀 VRAM / TP"}
                        </div>
                        <div className="text-2xs text-[var(--muted)]">
                          {e.supportsNvme ? "NVMe 스트리밍" : "-"}
                        </div>
                      </td>
                      <td className="p-2.5 align-top">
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
                      <td className="break-keep p-2.5 align-top">
                        <div>{e.tagline}</div>
                        <div className="mt-0.5 text-2xs text-[var(--muted)]">
                          <span className="font-bold text-[var(--warn)]">주의:</span> {e.caveat}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Collapsible Reference: Speculative Decoding (9종) & Attention Kernels (10종) */}
      <details className="group rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-extrabold select-none">
          <span>
            📚 투기적 디코딩 ({specDecoders.length}종) &amp; 어텐션 커널 ({attentionKernels.length}종) 상세 레퍼런스
          </span>
          <span className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold text-[var(--muted)]">
            <span className="group-open:hidden">펼치기 ▾</span>
            <span className="hidden group-open:inline">접기 ▴</span>
          </span>
        </summary>

        <div className="mt-4 space-y-5">
          {/* Speculative Decoders Table */}
          <div className="space-y-2">
            <div>
              <h4 className="text-xs font-extrabold">⚡ 투기적 디코딩 기법 비교 ({specDecoders.length}종)</h4>
              <p className="text-2xs text-[var(--muted)]">
                평균 수락 길이(MAL), 풀 VRAM / 하이브리드 오프로드 가속 배율, 추가 VRAM 부담 및 참고 논문·문서 링크입니다.
              </p>
            </div>
            <div className="min-w-0 overflow-x-auto">
              <table className="ark-table w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                    <th className="whitespace-nowrap p-2.5">기법</th>
                    <th className="whitespace-nowrap p-2.5">MAL</th>
                    <th className="whitespace-nowrap p-2.5">GPU 가속</th>
                    <th className="whitespace-nowrap p-2.5">하이브리드 가속</th>
                    <th className="whitespace-nowrap p-2.5">추가 VRAM</th>
                    <th className="p-2.5">설명 &amp; 주의점</th>
                    <th className="whitespace-nowrap p-2.5">자료</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {specDecoders.map((s) => (
                    <tr key={s.id}>
                      <td className="whitespace-nowrap p-2.5 align-top">
                        <div className="font-bold">{s.short}</div>
                        <div className="text-2xs text-[var(--muted)]">{s.name}</div>
                      </td>
                      <td className="whitespace-nowrap p-2.5 align-top font-mono text-2xs">{s.malRange}</td>
                      <td className="whitespace-nowrap p-2.5 align-top font-mono font-bold text-[var(--ok)]">
                        {fmtSpeedRange(s.speedupGpu)}
                      </td>
                      <td className="whitespace-nowrap p-2.5 align-top font-mono">
                        {fmtSpeedRange(s.speedupHybrid)}
                      </td>
                      <td className="whitespace-nowrap p-2.5 align-top font-mono">
                        {s.vramAddGb > 0 ? `+${s.vramAddGb.toFixed(1)} GB` : "0 GB"}
                      </td>
                      <td className="break-keep p-2.5 align-top">
                        <div>{s.desc}</div>
                        {s.caveat && (
                          <div className="mt-0.5 text-2xs text-[var(--muted)]">
                            <span className="font-bold text-[var(--warn)]">주의:</span> {s.caveat}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap p-2.5 align-top">
                        {s.paperUrl ? (
                          <a
                            href={s.paperUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-[var(--accent)] hover:underline"
                          >
                            논문/문서 ↗
                          </a>
                        ) : (
                          <span className="text-[var(--muted)]">-</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Attention Kernels Table */}
          <div className="space-y-2 border-t border-[var(--border)] pt-4">
            <div>
              <h4 className="text-xs font-extrabold">🧠 어텐션 커널 비교 ({attentionKernels.length}종)</h4>
              <p className="text-2xs text-[var(--muted)]">
                지원 플랫폼, Prefill / Decode 상대 배율 및 적용 조건·주의점입니다.
              </p>
            </div>
            <div className="min-w-0 overflow-x-auto">
              <table className="ark-table w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                    <th className="whitespace-nowrap p-2.5">커널</th>
                    <th className="p-2.5">지원 플랫폼</th>
                    <th className="whitespace-nowrap p-2.5">Prefill 배율</th>
                    <th className="whitespace-nowrap p-2.5">Decode 배율</th>
                    <th className="p-2.5">설명 &amp; 주의점</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {attentionKernels.map((k) => (
                    <tr key={k.id}>
                      <td className="whitespace-nowrap p-2.5 align-top">
                        <div className="font-bold">{k.short}</div>
                        <div className="text-2xs text-[var(--muted)]">{k.name}</div>
                      </td>
                      <td className="p-2.5 align-top">
                        {k.platforms.length >= PLATFORMS.length ? (
                          <span className="badge b-ok">전체 플랫폼</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {k.platforms.map((pid) => (
                              <span
                                key={pid}
                                className="rounded border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-3xs font-semibold whitespace-nowrap"
                              >
                                {PLAT_BY_ID[pid]?.short || pid}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap p-2.5 align-top font-mono font-bold text-[var(--ok)]">
                        {k.prefillMult.toFixed(2)}×
                      </td>
                      <td className="whitespace-nowrap p-2.5 align-top font-mono font-bold">
                        {k.decodeMult.toFixed(2)}×
                      </td>
                      <td className="break-keep p-2.5 align-top">
                        <div>{k.desc}</div>
                        {k.caveat && (
                          <div className="mt-0.5 text-2xs text-[var(--muted)]">
                            <span className="font-bold text-[var(--warn)]">주의:</span> {k.caveat}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
};
