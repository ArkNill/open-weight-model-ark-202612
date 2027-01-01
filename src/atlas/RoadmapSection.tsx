import React, { useMemo, useState } from "react";
import { buildMainArkUrl } from "@core/archAtlas";
import { tPlatform, tRoadmapTrack } from "@core/i18n";
import type { CatalogRow, Locale, TaxonomyV3 } from "@core/types";

interface Props {
  allRows: CatalogRow[];
  taxonomy: TaxonomyV3;
  locale: Locale;
  baseUrl: string;
  initialTrackId?: string;
  onSelectTrackId?: (trackId: string | undefined) => void;
  onSelectFamilyArch: (familyId: string, slug?: string) => void;
  onSelectModelsForFamily: (familyId: string) => void;
}

const fmtSpeedRange = (range: [number, number]): string =>
  range[0] === range[1] ? `${range[0].toFixed(1)}×` : `${range[0].toFixed(2)}~${range[1].toFixed(2)}×`;

const FALLBACK_TRACK_EN: Record<string, { title: string; sub: string }> = {
  attn: {
    title: "① Attention & KV Cache Evolution",
    sub: "KV compression, linear, and sparse attention breakthroughs overcoming 1M-context & OOM walls",
  },
  moe: {
    title: "② Parameter Efficiency · MoE · Conditional Memory",
    sub: "Scaling total parameters toward trillion-scale while compressing active per-token compute to consumer PC levels",
  },
  spec: {
    title: "③ Speculative Decoding Evolution",
    sub: "Three pillars of parallel block drafting breaking memory-bandwidth decode bottlenecks",
  },
  engine: {
    title: "④ Custom Inference Engines & Ultra-Compressed Offloading",
    sub: "2026 specialized kernel ecosystems bringing frontier MoE models down to personal PCs",
  },
  frontier_domains: {
    title: "⑤ 2026 Frontier Paradigms (Diffusion LLM · OCR · GUI/CUA · 3D/World · VLA · AI4Science)",
    sub: "New-generation architectures spanning parallel denoising, document OCR, desktop agents, 3D/world simulation, robotics & bio",
  },
};

function resolveTrackText(
  trackId: string,
  title: string,
  sub: string,
  locale: Locale,
): { title: string; sub: string } {
  const fromCore = tRoadmapTrack(trackId, title, sub, locale);
  if (locale === "en" && fromCore.title === title && FALLBACK_TRACK_EN[trackId]) {
    return FALLBACK_TRACK_EN[trackId];
  }
  return fromCore;
}

function fmtEra(era: string, locale: Locale): string {
  if (locale === "ko") return era;
  return era.replace("상반기", "H1").replace("하반기", "H2");
}

export const RoadmapSection: React.FC<Props> = ({
  allRows,
  taxonomy,
  locale,
  baseUrl,
  initialTrackId,
  onSelectTrackId,
  onSelectFamilyArch,
  onSelectModelsForFamily,
}) => {
  const isEn = locale === "en";
  const byName = useMemo(() => Object.fromEntries(allRows.map((r) => [r.model, r])), [allRows]);
  const specDecoders = useMemo(() => Object.values(taxonomy.specDecoders || {}), [taxonomy]);
  const attentionKernels = useMemo(() => Object.values(taxonomy.attentionKernels || {}), [taxonomy]);

  const [activeTrackId, setActiveTrackId] = useState<string>(
    () => initialTrackId || taxonomy.roadmap[0]?.id || "all",
  );
  const [newestFirst, setNewestFirst] = useState(true);
  const [showSpecAndAttn, setShowSpecAndAttn] = useState(false);

  const visibleTracks = useMemo(
    () =>
      activeTrackId === "all"
        ? taxonomy.roadmap
        : taxonomy.roadmap.filter((tItem) => tItem.id === activeTrackId),
    [taxonomy.roadmap, activeTrackId],
  );

  const selectTrack = (tid: string) => {
    setActiveTrackId(tid);
    onSelectTrackId?.(tid === "all" ? undefined : tid);
  };

  return (
    <div className="space-y-4">
      <section className="ark-card space-y-3 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--text)]">
              {isEn
                ? `🗺️ Open-Weight Architecture Evolution Roadmap (${taxonomy.roadmap.length} Tracks)`
                : `🗺️ 오픈웨이트 아키텍처 진화 로드맵 (${taxonomy.roadmap.length}개 트랙)`}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {isEn
                ? "Follow how attention, MoE, speculative decoding, custom offloading engines, and 2026 frontier paradigms evolved—and jump straight into 2D diagrams, applied models, or the Ark workbench."
                : "어텐션·MoE·투기적 디코딩·커스텀 오프로드·2026 프론티어 패러다임의 진화 흐름을 한눈에 보고, 각 노드에서 2D 구조도·적용 모델·방주 워크벤치로 즉시 이동합니다."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-2xs font-bold">
              <button
                type="button"
                onClick={() => setNewestFirst(true)}
                aria-pressed={newestFirst}
                className={`rounded-lg px-2.5 py-1 ${
                  newestFirst ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                }`}
              >
                {isEn ? "Latest → Past" : "최신→과거"}
              </button>
              <button
                type="button"
                onClick={() => setNewestFirst(false)}
                aria-pressed={!newestFirst}
                className={`rounded-lg px-2.5 py-1 ${
                  !newestFirst ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
                }`}
              >
                {isEn ? "Past → Latest" : "과거→최신"}
              </button>
            </div>
            <a
              href={buildMainArkUrl(baseUrl, "#/rec", locale, { explicitLang: true })}
              className="inline-flex min-h-[34px] items-center rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
            >
              {isEn ? "Test on My PC in Ark ↗" : "방주에서 내 PC로 실행 검토 ↗"}
            </a>
          </div>
        </div>

        {/* Track Selector */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => selectTrack("all")}
            aria-pressed={activeTrackId === "all"}
            className={`min-h-[34px] rounded-lg border px-2.5 py-1 font-bold ${
              activeTrackId === "all"
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
            }`}
          >
            {isEn ? `All ${taxonomy.roadmap.length} Tracks` : `전체 ${taxonomy.roadmap.length}트랙 보기`}
          </button>
          {taxonomy.roadmap.map((tr) => {
            const trText = resolveTrackText(tr.id, tr.title, tr.sub, locale);
            return (
              <button
                key={tr.id}
                type="button"
                onClick={() => selectTrack(tr.id)}
                aria-pressed={activeTrackId === tr.id}
                className={`min-h-[34px] rounded-lg border px-2.5 py-1 font-semibold ${
                  activeTrackId === tr.id
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                }`}
              >
                {trText.title}
              </button>
            );
          })}
        </div>
      </section>

      {/* Evolution Track Cards */}
      {visibleTracks.map((tr) => {
        const trText = resolveTrackText(tr.id, tr.title, tr.sub, locale);
        return (
          <section key={tr.id} className="ark-card space-y-3 rounded-2xl p-4 sm:p-5">
            <div>
              <h3 className="text-base font-extrabold text-[var(--text)]">{trText.title}</h3>
              <p className="mt-0.5 text-xs text-[var(--muted)]">{trText.sub}</p>
            </div>

            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {(newestFirst
                ? tr.nodes.map((node, idx) => ({ node, step: idx + 1 })).reverse()
                : tr.nodes.map((node, idx) => ({ node, step: idx + 1 }))
              ).map(({ node, step }) => (
                <div
                  key={`${tr.id}-${step}`}
                  className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface2)]/45 p-3.5"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-3xs font-extrabold text-[var(--accent)]">
                        {fmtEra(node.era, locale)}
                      </span>
                      <span className="font-mono text-3xs text-[var(--muted)]">#{step}</span>
                    </div>
                    <h4 className="text-sm font-extrabold text-[var(--text)]">{node.title}</h4>
                    <p className="text-xs leading-relaxed text-[var(--muted)]">{node.desc}</p>

                    {/* Linked Architecture Families -> instant Atlas 2D diagram */}
                    <div className="space-y-1 pt-1">
                      <div className="text-3xs font-bold text-[var(--muted)]">
                        {isEn ? "Architecture Families:" : "연관 아키텍처 계열:"}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {node.families.map((fid) => {
                          const fam = taxonomy.archFamilies[fid];
                          return (
                            <div key={fid} className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)] text-3xs">
                              <button
                                type="button"
                                onClick={() => onSelectFamilyArch(fid)}
                                className="px-1.5 py-0.5 font-bold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                title={isEn ? "Open 2D Diagram" : "2D 구조도 열기"}
                              >
                                🧩 {fam?.shortTag || fid}
                              </button>
                              <button
                                type="button"
                                onClick={() => onSelectModelsForFamily(fid)}
                                className="border-l border-[var(--border)] px-1.5 py-0.5 font-semibold text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--text)]"
                                title={isEn ? "View Applied Models" : "적용 모델 리스트"}
                              >
                                {isEn ? "Models" : "모델"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Representative Models -> Ark Workbench / Diagram */}
                  {node.sampleModels.length > 0 && (
                    <div className="mt-3 border-t border-[var(--border)]/60 pt-2">
                      <div className="mb-1 text-3xs font-bold text-[var(--muted)]">
                        {isEn ? "Representative Models:" : "대표 모델:"}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {node.sampleModels.map((mName) => {
                          const matched = byName[mName];
                          if (!matched) {
                            return (
                              <span
                                key={mName}
                                className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-3xs text-[var(--muted)]"
                              >
                                {mName}
                              </span>
                            );
                          }
                          return (
                            <a
                              key={mName}
                              href={buildMainArkUrl(baseUrl, `#/wb/${encodeURIComponent(matched.slug)}`, locale, {
                                explicitLang: true,
                              })}
                              className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-3xs font-bold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              🔬 {matched.model} ↗
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {/* Collapsible Speculative Decoding & Attention Kernels Technical Reference */}
      <section className="ark-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-[var(--text)]">
              {isEn
                ? `⚡ Speculative Decoding (${specDecoders.length}) & Attention Kernels (${attentionKernels.length}) Reference`
                : `⚡ 투기적 디코딩 (${specDecoders.length}종) · 어텐션 커널 (${attentionKernels.length}종) 기술 레퍼런스`}
            </h3>
            <p className="mt-0.5 text-2xs text-[var(--muted)]">
              {isEn
                ? "Theoretical speedup ranges and hardware platform constraints behind the Ark simulator."
                : "방주 Roofline 성능 시뮬레이터에 반영되는 투기적 디코딩 가속 배수와 어텐션 커널 지원 기준입니다."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowSpecAndAttn((v) => !v)}
            aria-expanded={showSpecAndAttn}
            className="min-h-[34px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-bold hover:border-[var(--accent)]"
          >
            {showSpecAndAttn
              ? isEn
                ? "Hide Tables ▲"
                : "레퍼런스 표 접기 ▲"
              : isEn
                ? "Show Tables ▼"
                : "레퍼런스 표 펼치기 ▼"}
          </button>
        </div>

        {showSpecAndAttn && (
          <div className="mt-4 space-y-5">
            <div className="overflow-x-auto">
              <h4 className="mb-2 text-xs font-extrabold text-[var(--muted)]">
                {isEn ? "Speculative Decoding Methods" : "투기적 디코딩 기법"}
              </h4>
              <table className="ark-table w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                    <th scope="col" className="p-2">{isEn ? "Method" : "기법"}</th>
                    <th scope="col" className="p-2">{isEn ? "Full VRAM Speedup" : "풀VRAM 가속"}</th>
                    <th scope="col" className="p-2">{isEn ? "Hybrid Speedup" : "오프로드 가속"}</th>
                    <th scope="col" className="p-2">{isEn ? "Summary / Caveat" : "설명 · 주의"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/60">
                  {specDecoders.map((sd) => (
                    <tr key={sd.id}>
                      <td className="p-2 font-bold">
                        {sd.paperUrl ? (
                          <a href={sd.paperUrl} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                            {sd.name} ↗
                          </a>
                        ) : (
                          sd.name
                        )}
                      </td>
                      <td className="p-2 font-mono">{fmtSpeedRange(sd.speedupGpu)}</td>
                      <td className="p-2 font-mono">{fmtSpeedRange(sd.speedupHybrid)}</td>
                      <td className="p-2 text-2xs text-[var(--muted)]">{sd.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto">
              <h4 className="mb-2 text-xs font-extrabold text-[var(--muted)]">
                {isEn ? "Attention Kernels" : "어텐션 커널"}
              </h4>
              <table className="ark-table w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                    <th scope="col" className="p-2">{isEn ? "Kernel" : "커널"}</th>
                    <th scope="col" className="p-2">{isEn ? "Platforms" : "지원 플랫폼"}</th>
                    <th scope="col" className="p-2 text-right">Prefill</th>
                    <th scope="col" className="p-2 text-right">Decode</th>
                    <th scope="col" className="p-2">{isEn ? "Summary" : "설명"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/60">
                  {attentionKernels.map((ak) => (
                    <tr key={ak.id}>
                      <td className="p-2 font-bold">{ak.name}</td>
                      <td className="p-2 text-3xs text-[var(--muted)]">
                        {ak.platforms.map((p) => tPlatform(p, locale, true)).join(", ")}
                      </td>
                      <td className="p-2 text-right font-mono">{ak.prefillMult.toFixed(2)}×</td>
                      <td className="p-2 text-right font-mono">{ak.decodeMult.toFixed(2)}×</td>
                      <td className="p-2 text-2xs text-[var(--muted)]">{ak.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
