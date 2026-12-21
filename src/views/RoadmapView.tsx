import React, { useMemo, useState } from "react";
import { tEngineGroup, tPlatform, tRoadmapTrack } from "@core/i18n";
import { PLATFORMS } from "@core/presets";
import type { CatalogRow, HwSpec, Locale, PlatformId, TaxonomyV3 } from "@core/types";
import { useLocale } from "../i18n";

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

function resolveEngineGroup(group: string, groupLabel: string, locale: Locale): string {
  const fromCore = tEngineGroup(group, groupLabel, locale);
  if (locale === "ko" || fromCore !== groupLabel) return fromCore;
  if (group === "gguf") return "General GGUF · Hybrid";
  if (group === "prod") {
    return groupLabel.includes("Apple") ? "Apple Unified Memory" : "Production · Full VRAM";
  }
  return fromCore;
}

function fmtEra(era: string, locale: Locale): string {
  if (locale === "ko") return era;
  return era.replace("상반기", "H1").replace("하반기", "H2");
}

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
  const { locale, t } = useLocale();
  const isEn = locale === "en";
  const byName = useMemo(() => Object.fromEntries(allRows.map((r) => [r.model, r])), [allRows]);
  const engines = useMemo(() => Object.values(taxonomy.engines), [taxonomy]);
  const specDecoders = useMemo(() => Object.values(taxonomy.specDecoders || {}), [taxonomy]);
  const attentionKernels = useMemo(() => Object.values(taxonomy.attentionKernels || {}), [taxonomy]);

  const [activeTrackId, setActiveTrackId] = useState<string>("all");
  const [engPlat, setEngPlat] = useState<"all" | PlatformId>("all");
  const [engOffloadOnly, setEngOffloadOnly] = useState(false);
  const [engNvmeOnly, setEngNvmeOnly] = useState(false);

  const visibleTracks = useMemo(
    () => (activeTrackId === "all" ? taxonomy.roadmap : taxonomy.roadmap.filter((tItem) => tItem.id === activeTrackId)),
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

  const myPlatLabel = hw ? tPlatform(hw.plat, locale, true) : "";
  const isMyPlatActive = Boolean(hw && engPlat === hw.plat);

  return (
    <div id="roadmap-top" className="space-y-4">
      <div className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div>
          <h2 className="text-base font-extrabold">{t("roadTitle")}</h2>
          <p className="mt-1 break-keep text-xs text-[var(--muted)]">
            {isEn
              ? `${t("roadSubtitle")} Inspect ${engines.length} inference engines and jump directly to representative models (🔬 Workbench) or family filters (📚 Catalog).`
              : `${taxonomy.roadmap.length}개 진화 트랙과 ${engines.length}종 추론 엔진 생태계를 한눈에 보고, 대표 모델(🔬 워크벤치) 또는 계열 전체(📚 카탈로그 필터)로 즉시 이동할 수 있습니다.`}
          </p>
        </div>

        {isEn && (
          <p className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-2xs text-[var(--muted)]">
            {t("bpEnNoteNotice")}
          </p>
        )}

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
            {isEn ? `All ${taxonomy.roadmap.length} Tracks` : `전체 ${taxonomy.roadmap.length}트랙 보기`}
          </button>
          {taxonomy.roadmap.map((tr) => {
            const trText = resolveTrackText(tr.id, tr.title, tr.sub, locale);
            return (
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
                {trText.title}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => scrollToSection("roadmap-engines-section")}
            className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1 font-bold text-[var(--accent)] hover:border-[var(--accent)]"
          >
            {isEn ? `⚙️ Engines (${engines.length}) ↓` : `⚙️ 엔진표 ${engines.length}종 ↓`}
          </button>
        </div>
      </div>

      {visibleTracks.map((tr) => {
        const trText = resolveTrackText(tr.id, tr.title, tr.sub, locale);
        return (
          <section key={tr.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="text-sm font-extrabold">{trText.title}</h3>
            <p className="mb-3 break-keep text-xs text-[var(--muted)]">{trText.sub}</p>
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
                        <span className="badge b-nat">{fmtEra(nd.era, locale)}</span>
                        {famCount > 0 && (
                          <span className="text-2xs text-[var(--muted)] tabular-nums">
                            {isEn ? `${famCount} in archive` : `아카이브 ${famCount}종`}
                          </span>
                        )}
                      </div>
                      <h4 className="mt-2 break-keep text-xs font-extrabold">{nd.title}</h4>
                      <p className="mt-1 break-keep text-2xs leading-relaxed text-[var(--muted)]">{nd.desc}</p>
                    </div>
                    {matched.length > 0 && (
                      <div className="mt-2.5 space-y-1">
                        <div className="text-3xs font-semibold text-[var(--muted)]">{t("roadSampleModels")}</div>
                        <div className="flex flex-wrap gap-1">
                          {matched.map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => onOpenWorkbench(r)}
                              title={isEn ? `Open ${r.model} in Workbench` : `${r.model} 워크벤치 열기`}
                              className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-left text-2xs font-semibold hover:border-[var(--accent)]"
                            >
                              🔬 {r.model.replace(" Instruct", "").replace(" (+M3.1-Flash)", "")}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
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
                          {isEn
                            ? `📚 ${t("roadOpenFamily")} (${famCount}) →`
                            : `📚 ${t("roadOpenFamily")} (${famCount}종) →`}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      <section
        id="roadmap-engines-section"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-extrabold">
              {isEn
                ? `⚙️ 2026 Open-Weight Inference Engine Ecosystem (${filteredEngines.length}/${engines.length})`
                : `⚙️ 2026 오픈웨이트 추론 엔진 생태계 비교 (${filteredEngines.length}/${engines.length}종)`}
            </h3>
            <button
              type="button"
              onClick={() => scrollToSection("roadmap-top")}
              className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
            >
              {isEn ? "↑ Back to Tracks" : "↑ 트랙으로"}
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
                {isEn ? `My PC Platform (${myPlatLabel})` : `내 PC 플랫폼 (${myPlatLabel})`}
              </button>
            )}
            <select
              value={engPlat}
              aria-label={isEn ? "Filter engines by supported platform" : "엔진 지원 플랫폼 필터"}
              onChange={(e) => setEngPlat(e.target.value as "all" | PlatformId)}
              className="min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1"
            >
              <option value="all">{isEn ? "Platform: All" : "플랫폼: 전체"}</option>
              {PLATFORMS.map((p) => {
                const shortLabel = tPlatform(p.id, locale, true);
                return (
                  <option key={p.id} value={p.id}>
                    {p.id === "amd_apu" ? `${shortLabel} (Strix Halo)` : shortLabel}
                  </option>
                );
              })}
            </select>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold">
              <input
                type="checkbox"
                checked={engOffloadOnly}
                onChange={(e) => setEngOffloadOnly(e.target.checked)}
              />
              {isEn ? "RAM Offload" : "RAM 오프로드"}
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-semibold">
              <input
                type="checkbox"
                checked={engNvmeOnly}
                onChange={(e) => setEngNvmeOnly(e.target.checked)}
              />
              {isEn ? "NVMe Support" : "NVMe 지원"}
            </label>
          </div>
        </div>

        <div className="min-w-0 overflow-x-auto">
          <table className="ark-table w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                <th className="whitespace-nowrap p-2.5">{t("engine")}</th>
                <th className="whitespace-nowrap p-2.5">{t("category")}</th>
                <th className="p-2.5">{isEn ? "Formats · Min Bits" : "포맷 · 최저 비트"}</th>
                <th className="min-w-[9.5rem] whitespace-nowrap p-2.5">
                  {isEn ? "Offload · NVMe" : "오프로드 · NVMe"}
                </th>
                <th className="p-2.5">{t("speculative")}</th>
                <th className="p-2.5">{isEn ? "Highlights & Caveats" : "핵심 특징 & 주의점"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filteredEngines.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-xs text-[var(--muted)]">
                    {isEn
                      ? "No inference engines match the selected filters."
                      : "선택한 조건에 일치하는 추론 엔진이 없습니다."}{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setEngPlat("all");
                        setEngOffloadOnly(false);
                        setEngNvmeOnly(false);
                      }}
                      className="ml-1 font-bold text-[var(--accent)] hover:underline"
                    >
                      {t("catClearFilters")}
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
                              title={
                                isEn
                                  ? `Inspect ${activeWbRow.model} with ${e.name} in Workbench`
                                  : `${activeWbRow.model}을(를) ${e.name} 엔진으로 워크벤치에서 검토`
                              }
                              className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-3xs font-semibold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              {isEn ? "🔬 Try in Workbench" : "🔬 현재 모델로 검토"}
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
                          {resolveEngineGroup(e.group, e.groupLabel, locale)}
                        </span>
                      </td>
                      <td className="p-2.5 align-top">
                        <div>{e.formats.join(" · ")}</div>
                        <div className="whitespace-nowrap text-2xs text-[var(--muted)]">
                          {isEn ? `Min ~${e.minBpw} bpw` : `최저 ~${e.minBpw} bpw`}
                        </div>
                      </td>
                      <td className="min-w-[9.5rem] whitespace-nowrap p-2.5 align-top">
                        <div>
                          {e.supportsOffload
                            ? e.expertCache
                              ? "✅ ExpertCache"
                              : isEn
                                ? "✅ RAM Offload"
                                : "✅ RAM 오프로드"
                            : isEn
                              ? "Full VRAM / TP"
                              : "풀 VRAM / TP"}
                        </div>
                        <div className="text-2xs text-[var(--muted)]">
                          {e.supportsNvme ? (isEn ? "NVMe Streaming" : "NVMe 스트리밍") : "-"}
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
                          <span className="font-bold text-[var(--warn)]">{isEn ? "Caveat:" : "주의:"}</span> {e.caveat}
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
            {isEn
              ? `📚 Speculative Decoding (${specDecoders.length}) & Attention Kernels (${attentionKernels.length}) Reference`
              : `📚 투기적 디코딩 (${specDecoders.length}종) & 어텐션 커널 (${attentionKernels.length}종) 상세 레퍼런스`}
          </span>
          <span className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold text-[var(--muted)]">
            <span className="group-open:hidden">{isEn ? "Expand ▾" : "펼치기 ▾"}</span>
            <span className="hidden group-open:inline">{isEn ? "Collapse ▴" : "접기 ▴"}</span>
          </span>
        </summary>

        <div className="mt-4 space-y-5">
          {/* Speculative Decoders Table */}
          <div className="space-y-2">
            <div>
              <h4 className="text-xs font-extrabold">
                {isEn
                  ? `⚡ Speculative Decoding Methods (${specDecoders.length})`
                  : `⚡ 투기적 디코딩 기법 비교 (${specDecoders.length}종)`}
              </h4>
              <p className="text-2xs text-[var(--muted)]">
                {isEn
                  ? "Mean Acceptance Length (MAL), Full-VRAM / Hybrid-offload speedup multipliers, extra VRAM overhead, and reference papers/docs."
                  : "평균 수락 길이(MAL), 풀 VRAM / 하이브리드 오프로드 가속 배율, 추가 VRAM 부담 및 참고 논문·문서 링크입니다."}
              </p>
            </div>
            <div className="min-w-0 overflow-x-auto">
              <table className="ark-table w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                    <th className="whitespace-nowrap p-2.5">{isEn ? "Method" : "기법"}</th>
                    <th className="whitespace-nowrap p-2.5">MAL</th>
                    <th className="whitespace-nowrap p-2.5">{isEn ? "GPU Speedup" : "GPU 가속"}</th>
                    <th className="whitespace-nowrap p-2.5">{isEn ? "Hybrid Speedup" : "하이브리드 가속"}</th>
                    <th className="whitespace-nowrap p-2.5">{isEn ? "Extra VRAM" : "추가 VRAM"}</th>
                    <th className="p-2.5">{isEn ? "Description & Caveats" : "설명 & 주의점"}</th>
                    <th className="whitespace-nowrap p-2.5">{isEn ? "Ref" : "자료"}</th>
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
                            <span className="font-bold text-[var(--warn)]">{isEn ? "Caveat:" : "주의:"}</span>{" "}
                            {s.caveat}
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
                            {isEn ? "Paper / Docs ↗" : "논문/문서 ↗"}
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
              <h4 className="text-xs font-extrabold">
                {isEn
                  ? `🧠 Attention Kernels (${attentionKernels.length})`
                  : `🧠 어텐션 커널 비교 (${attentionKernels.length}종)`}
              </h4>
              <p className="text-2xs text-[var(--muted)]">
                {isEn
                  ? "Supported platforms, relative Prefill / Decode multipliers, eligibility conditions, and caveats."
                  : "지원 플랫폼, Prefill / Decode 상대 배율 및 적용 조건·주의점입니다."}
              </p>
            </div>
            <div className="min-w-0 overflow-x-auto">
              <table className="ark-table w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                    <th className="whitespace-nowrap p-2.5">{isEn ? "Kernel" : "커널"}</th>
                    <th className="p-2.5">{isEn ? "Platforms" : "지원 플랫폼"}</th>
                    <th className="whitespace-nowrap p-2.5">{isEn ? "Prefill Mult" : "Prefill 배율"}</th>
                    <th className="whitespace-nowrap p-2.5">{isEn ? "Decode Mult" : "Decode 배율"}</th>
                    <th className="p-2.5">{isEn ? "Description & Caveats" : "설명 & 주의점"}</th>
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
                          <span className="badge b-ok">{isEn ? "All Platforms" : "전체 플랫폼"}</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {k.platforms.map((pid) => (
                              <span
                                key={pid}
                                className="rounded border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-3xs font-semibold whitespace-nowrap"
                              >
                                {tPlatform(pid, locale, true)}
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
                            <span className="font-bold text-[var(--warn)]">{isEn ? "Caveat:" : "주의:"}</span>{" "}
                            {k.caveat}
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
