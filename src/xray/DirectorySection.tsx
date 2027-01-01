import React, { useMemo, useState } from "react";
import { formatReleaseBadge } from "@core/recency";
import {
  MIXER_META,
  buildAtlasUrlFromXray,
  buildMainArkUrlFromXray,
  compareXrayDirectoryModels,
  computeCoreNonExpertBytes,
  computeRoleShareOfMeasured,
  computeRoleShareOfTotal,
  fmtGb,
  formatUnprobedByRoleSummary,
  getRoleBytes,
  getRoleUnprobedCount,
  type XrayDirSortCol,
  type XrayIndexModel,
} from "@core/xray";
import type { Locale } from "@core/types";

interface Props {
  models: XrayIndexModel[];
  baseUrl: string;
  locale: Locale;
  onInspect: (slug: string) => void;
  onCompare: (slug: string) => void;
}

type DirFilter = "all" | "moe" | "dense" | "memtable" | "mixed" | "fused" | "split" | "skipped";
type SortCol = XrayDirSortCol;

export const DirectorySection: React.FC<Props> = ({ models, baseUrl, locale, onInspect, onCompare }) => {
  const isEn = locale === "en";
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DirFilter>("all");
  const [sortCol, setSortCol] = useState<SortCol>("released");
  const [sortAsc, setSortAsc] = useState(false);

  const toggleSort = (col: SortCol) => {
    if (sortCol === col) setSortAsc((a) => !a);
    else {
      setSortCol(col);
      setSortAsc(col === "model");
    }
  };

  // Apply BOTH status filter and search query together (never bypass search on skipped!)
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models
      .filter((m) => {
        if (filter === "skipped") {
          if (m.status === "ok") return false;
        } else if (filter !== "all") {
          if (m.status !== "ok") return false;
          if (filter === "moe" && !m.isMoe) return false;
          if (filter === "dense" && m.isMoe) return false;
          if (filter === "memtable" && getRoleBytes(m.roleBytes, "memory_table") <= 0) return false;
          if (filter === "mixed" && !m.quantProfile.isMixedPrecision) return false;
          if (filter === "fused" && !["fused_3d", "fused_4d", "fused_2d"].includes(m.expertLayout)) return false;
          if (filter === "split" && m.expertLayout !== "split") return false;
        }
        if (!q) return true;
        const hasMem = getRoleBytes(m.roleBytes, "memory_table") > 0;
        return (
          m.model.toLowerCase().includes(q) ||
          m.repoId.toLowerCase().includes(q) ||
          m.cat.toLowerCase().includes(q) ||
          m.lic.toLowerCase().includes(q) ||
          (m.released || "").toLowerCase().includes(q) ||
          (m.statusNote || "").toLowerCase().includes(q) ||
          (hasMem && ("engram".includes(q) || "ple".includes(q) || q.includes("engram") || q.includes("ple"))) ||
          m.mixerKinds.some((x) => x.toLowerCase().includes(q)) ||
          m.quantProfile.dtypes.some((d) => d.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => compareXrayDirectoryModels(a, b, sortCol, sortAsc));
  }, [models, query, filter, sortCol, sortAsc]);

  const filterChips: { id: DirFilter; ko: string; en: string }[] = [
    { id: "all", ko: `전체 (${models.length})`, en: `All (${models.length})` },
    { id: "moe", ko: "MoE", en: "MoE" },
    { id: "dense", ko: "Dense", en: "Dense" },
    { id: "memtable", ko: "★ Engram/PLE 메모리표", en: "★ Engram/PLE MemTable" },
    { id: "mixed", ko: "원본 혼합정밀도", en: "Mixed Precision" },
    { id: "split", ko: "Split 전문가", en: "Split Experts" },
    { id: "fused", ko: "Fused 3D/4D 전문가", en: "Fused 3D/4D Experts" },
    { id: "skipped", ko: "게이트/비-ST", en: "Gated/Non-ST" },
  ];

  const sortAria = (col: SortCol): "ascending" | "descending" | "none" =>
    sortCol !== col ? "none" : sortAsc ? "ascending" : "descending";

  const okCount = useMemo(() => models.filter((m) => m.status === "ok").length, [models]);
  const skippedCount = models.length - okCount;
  const moeCount = useMemo(() => models.filter((m) => m.status === "ok" && m.isMoe).length, [models]);
  const denseCount = okCount - moeCount;

  return (
    <div className="space-y-3">
      <div className="ark-card rounded-2xl p-3.5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)]/70 pb-2 text-2xs">
          <div className="flex flex-wrap items-center gap-1.5 font-mono font-bold tabular-nums text-[var(--text)]">
            <span className="rounded-md bg-[var(--b-custom-bg)] px-1.5 py-0.5 text-3xs text-[var(--b-custom-fg)]">
              X-Ray
            </span>
            <span>
              {isEn
                ? `Targeted ${models.length} · Dissected ${okCount} (MoE ${moeCount} · Dense ${denseCount}) · Skipped ${skippedCount}`
                : `대상 ${models.length} · 해부 ${okCount} (MoE ${moeCount} · Dense ${denseCount}) · 보류 ${skippedCount}`}
            </span>
          </div>
          <span className="text-3xs text-[var(--muted)]">
            {isEn ? "Public HF config.json & safetensors header metadata" : "공개 HF config.json · safetensors 헤더 직추출"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={isEn ? "Filter X-Ray models" : "해부도 모델 검색"}
            placeholder={isEn ? "Filter by model, repo, Engram, PLE, MLA, FP8, MXFP4..." : "모델명 · 리포 · Engram · PLE · MLA · FP8 · MXFP4 검색..."}
            className="min-h-[36px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
          />
          <span className="font-mono text-2xs text-[var(--muted)]">
            {filtered.length} / {models.length}
          </span>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {filterChips.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={filter === c.id}
              onClick={() => {
                setFilter(c.id);
                if (c.id === "all") setQuery("");
              }}
              className={`rounded-lg px-2.5 py-1 text-3xs font-bold transition ${
                filter === c.id
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {isEn ? c.en : c.ko}
            </button>
          ))}
        </div>
      </div>

      <div className="ark-card overflow-x-auto rounded-2xl">
        <table className="w-full border-collapse text-left text-2xs">
          <thead className="bg-[var(--surface2)] text-3xs text-[var(--muted)]">
            <tr>
              <th aria-sort={sortAria("model")} className="px-3 py-2.5 font-bold">
                <button type="button" onClick={() => toggleSort("model")} className="font-bold hover:text-[var(--text)]">
                  {isEn ? "Model" : "모델"} {sortCol === "model" ? (sortAsc ? "↑" : "↓") : ""}
                </button>
              </th>
              <th aria-sort={sortAria("released")} className="whitespace-nowrap px-2 py-2.5 text-right font-bold">
                <button type="button" onClick={() => toggleSort("released")} className="font-bold hover:text-[var(--text)]">
                  {isEn ? "Released" : "출시일"} {sortCol === "released" ? (sortAsc ? "↑" : "↓") : ""}
                </button>
              </th>
              <th aria-sort={sortAria("numLayers")} className="px-2 py-2.5 text-right font-bold">
                <button type="button" onClick={() => toggleSort("numLayers")} className="font-bold hover:text-[var(--text)]">
                  {isEn ? "Layers" : "층수"} {sortCol === "numLayers" ? (sortAsc ? "↑" : "↓") : ""}
                </button>
              </th>
              <th aria-sort={sortAria("numExperts")} className="px-2 py-2.5 font-bold">
                <button type="button" onClick={() => toggleSort("numExperts")} className="font-bold hover:text-[var(--text)]">
                  {isEn ? "Experts / Layout" : "전문가 / 패킹"} {sortCol === "numExperts" ? (sortAsc ? "↑" : "↓") : ""}
                </button>
              </th>
              <th className="px-2 py-2.5 font-bold">{isEn ? "Mixers" : "믹서"}</th>
              <th className="px-2 py-2.5 font-bold">{isEn ? "Quant" : "원본 정밀도"}</th>
              <th aria-sort={sortAria("totalBytes")} className="px-2 py-2.5 text-right font-bold">
                <button type="button" onClick={() => toggleSort("totalBytes")} className="font-bold hover:text-[var(--text)]">
                  {isEn ? "Total GB" : "총 용량"} {sortCol === "totalBytes" ? (sortAsc ? "↑" : "↓") : ""}
                </button>
              </th>
              <th aria-sort={sortAria("coreGb")} className="px-2 py-2.5 text-right font-bold">
                <button type="button" onClick={() => toggleSort("coreGb")} className="font-bold hover:text-[var(--text)]">
                  {isEn ? "GPU Core" : "핵심부"} {sortCol === "coreGb" ? (sortAsc ? "↑" : "↓") : ""}
                </button>
              </th>
              <th aria-sort={sortAria("routedPct")} className="px-2 py-2.5 text-right font-bold">
                <button type="button" onClick={() => toggleSort("routedPct")} className="font-bold hover:text-[var(--text)]">
                  {isEn ? "Routed %" : "전문가%"} {sortCol === "routedPct" ? (sortAsc ? "↑" : "↓") : ""}
                </button>
              </th>
              <th className="px-2 py-2.5 text-right font-bold">{isEn ? "Engram/PLE" : "메모리표"}</th>
              <th className="px-3 py-2.5 text-right font-bold">{isEn ? "Actions" : "이동"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {filtered.map((m) => {
              const routedB = getRoleBytes(m.roleBytes, "routed_expert");
              const memB = getRoleBytes(m.roleBytes, "memory_table");
              const memUnprobed = getRoleUnprobedCount(m, "memory_table");
              const routedWholePct = computeRoleShareOfTotal(m, "routed_expert");
              const routedMeasPct = computeRoleShareOfMeasured(m, "routed_expert");
              const unprobedDesc = !m.isComplete ? formatUnprobedByRoleSummary(m, locale) : "";
              const coreB = computeCoreNonExpertBytes(m);
              return (
                <tr key={m.slug} className="hover:bg-[var(--surface2)]/60">
                  <td className="px-3 py-2">
                    <div className="font-bold text-[var(--text)]">
                      {m.status === "ok" ? (
                        <button
                          type="button"
                          onClick={() => onInspect(m.slug)}
                          className="text-left hover:text-[var(--accent)] hover:underline"
                        >
                          {m.model}
                        </button>
                      ) : (
                        <span className="text-[var(--muted)]">{m.model}</span>
                      )}
                    </div>
                    <div className="font-mono text-3xs text-[var(--muted)]">
                      {m.repoId} · {m.lic || "-"}
                    </div>
                  </td>
                  <td
                    className="whitespace-nowrap px-2 py-2 text-right font-mono text-3xs tabular-nums text-[var(--muted)]"
                    title={m.released || undefined}
                  >
                    {formatReleaseBadge(m.released) || "-"}
                  </td>
                  {m.status !== "ok" ? (
                    <td colSpan={8} className="px-2 py-2 font-mono text-3xs text-[var(--b-warn-fg)]">
                      [{m.status}] {m.statusNote || "Skipped"}
                    </td>
                  ) : (
                    <>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-[var(--text)]">
                        {m.numLayers}L
                        {m.mtpLayers > 0 ? <span className="text-3xs text-[var(--accent)]">+{m.mtpLayers}M</span> : null}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 font-mono">
                        {m.isMoe ? (
                          <span>
                            <strong className="text-[var(--text)]">{m.numExperts ?? "?"}E</strong>
                            {m.numActiveExperts !== null ? `/${m.numActiveExperts}` : "/?"}{" "}
                            <span className="rounded bg-[var(--surface2)] px-1 text-3xs text-[var(--muted)]">
                              {m.expertLayout}
                            </span>
                          </span>
                        ) : (
                          <span className="text-[var(--muted)]">Dense</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-3xs text-[var(--text)]">
                        {m.mixerKinds.map((k) => MIXER_META[k]?.short || k).join("+") || "-"}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 font-mono text-3xs">
                        <span className="font-bold text-[var(--text)]">{m.quantProfile.primary}</span>
                        {m.quantProfile.isMixedPrecision ? <span className="ml-1 text-[var(--b-custom-fg)]">mix</span> : null}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-bold text-[var(--text)]">
                        {!m.isComplete ? (
                          <span
                            title={
                              m.propagatedTensors > 0
                                ? isEn
                                  ? `Partial est. incl. propagated (${m.directTensors.toLocaleString()} direct + ${m.propagatedTensors.toLocaleString()} propagated; excludes ${unprobedDesc} unprobed; balance ${m.byteBalancePct ?? "-"}%)`
                                  : `부분 추정 합계 (직접 ${m.directTensors.toLocaleString()} + 전파 ${m.propagatedTensors.toLocaleString()}키 포함 · 미측정 ${unprobedDesc} 제외 · 정합 ${m.byteBalancePct ?? "-"}%)`
                                : isEn
                                  ? `Partial measured sum (excludes ${unprobedDesc} unprobed; balance ${m.byteBalancePct ?? "-"}%)`
                                  : `부분 측정 합계 (미측정 ${unprobedDesc} 제외 · 정합 ${m.byteBalancePct ?? "-"}%)`
                            }
                          >
                            ~{fmtGb(m.totalBytes, 1)}{" "}
                            <span className="rounded bg-[var(--b-warn-bg)] px-1 text-3xs text-[var(--b-warn-fg)]">
                              {isEn ? `part · ${unprobedDesc}` : `부분 · ${unprobedDesc}`}
                            </span>
                          </span>
                        ) : m.propagatedTensors > 0 ? (
                          <span
                            title={
                              isEn
                                ? `Rep. shards + propagated sum (${m.directTensors.toLocaleString()} direct + ${m.propagatedTensors.toLocaleString()} propagated)`
                                : `대표 헤더 + 전파 포함 합계 (직접 ${m.directTensors.toLocaleString()} + 전파 ${m.propagatedTensors.toLocaleString()}키)`
                            }
                          >
                            {fmtGb(m.totalBytes, 1)}
                          </span>
                        ) : (
                          fmtGb(m.totalBytes, 1)
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-[var(--accent)]">
                        {fmtGb(coreB, 1)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-[var(--b-ok-fg)]">
                        {routedB > 0 ? (
                          routedWholePct !== null ? (
                            m.propagatedTensors > 0 ? (
                              <span
                                title={
                                  isEn
                                    ? `${routedWholePct.toFixed(1)}% of rep. shards + propagated total (${m.directTensors.toLocaleString()} direct + ${m.propagatedTensors.toLocaleString()} propagated)`
                                    : `대표 헤더 전파 포함 합계 기준 ${routedWholePct.toFixed(1)}% (직접 ${m.directTensors.toLocaleString()} + 전파 ${m.propagatedTensors.toLocaleString()}키)`
                                }
                              >
                                {routedWholePct.toFixed(0)}%
                              </span>
                            ) : (
                              `${routedWholePct.toFixed(0)}%`
                            )
                          ) : (
                            <span
                              className="text-[var(--b-warn-fg)]"
                              title={
                                m.propagatedTensors > 0
                                  ? isEn
                                    ? `Whole-model % withheld (${routedMeasPct.toFixed(1)}% of partial est. incl. propagated; excludes ${unprobedDesc} unprobed)`
                                    : `전체 대비 비중 보류 (전파 포함 부분 합계 기준 ${routedMeasPct.toFixed(1)}% · 미측정 ${unprobedDesc} 제외)`
                                  : isEn
                                    ? `Whole-model % withheld (${routedMeasPct.toFixed(1)}% of measured bytes only; excludes ${unprobedDesc} unprobed)`
                                    : `전체 대비 비중 보류 (측정분 기준 ${routedMeasPct.toFixed(1)}% · 미측정 ${unprobedDesc} 제외)`
                              }
                            >
                              {isEn ? "withheld" : "보류"}
                            </span>
                          )
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-[var(--b-custom-fg)]">
                        {memB > 0 || memUnprobed > 0 ? (
                          memUnprobed > 0 ? (
                            <span
                              title={
                                m.propagatedTensors > 0
                                  ? isEn
                                    ? `${fmtGb(memB, 1)} partial est. (incl. prop.) + ${memUnprobed} unprobed memory table key(s)`
                                    : `부분 추정(전파 포함) ${fmtGb(memB, 1)} + 미측정 메모리표 ${memUnprobed}키`
                                  : isEn
                                    ? `${fmtGb(memB, 1)} measured + ${memUnprobed} unprobed memory table key(s)`
                                    : `측정분 ${fmtGb(memB, 1)} + 미측정 메모리표 ${memUnprobed}키`
                              }
                            >
                              ~{fmtGb(memB, 1)}{" "}
                              <span className="text-3xs text-[var(--b-warn-fg)]">
                                (+{memUnprobed}{isEn ? "?" : "미상"})
                              </span>
                            </span>
                          ) : (
                            fmtGb(memB, 1)
                          )
                        ) : (
                          "-"
                        )}
                      </td>
                    </>
                  )}
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1.5 text-3xs font-bold">
                      {m.status === "ok" ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onInspect(m.slug)}
                            className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)] hover:underline"
                          >
                            X-Ray
                          </button>
                          <button
                            type="button"
                            onClick={() => onCompare(m.slug)}
                            className="rounded-md bg-[var(--surface2)] px-2 py-0.5 text-[var(--muted)] hover:text-[var(--text)]"
                          >
                            Diff
                          </button>
                        </>
                      ) : null}
                      <a
                        href={buildMainArkUrlFromXray(
                          baseUrl,
                          m.isHelper ? "#/catalog" : `#/wb/${encodeURIComponent(m.slug)}`,
                          locale,
                        )}
                        className="text-[var(--muted)] hover:text-[var(--accent)]"
                        title={isEn ? "Open in Model Ark" : "모델 방주에서 열기"}
                      >
                        {isEn ? "Ark↗" : "방주↗"}
                      </a>
                      {m.archFamily ? (
                        <a
                          href={buildAtlasUrlFromXray(baseUrl, m.archFamily, locale, m.slug)}
                          className="text-[var(--muted)] hover:text-[var(--accent)]"
                          title={isEn ? "Open in Architecture Atlas" : "도감에서 원리 보기"}
                        >
                          {isEn ? "Atlas↗" : "도감↗"}
                        </a>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
