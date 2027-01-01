import React, { useMemo, useState } from "react";
import { buildMainArkUrl, type ArchAtlasV1, type AtlasIndexes } from "@core/archAtlas";
import { buildOrgSummaries, matchesOrgQuery, type OrgKind } from "@core/orgs";
import { fmtGB, fmtTB } from "@core/presets";
import type { ArchFamily, CatalogRow, Locale } from "@core/types";

interface Props {
  atlas: ArchAtlasV1;
  indexes: AtlasIndexes;
  allRows: CatalogRow[];
  taxFamilies: Record<string, ArchFamily>;
  locale: Locale;
  baseUrl: string;
  initialOrgId?: string;
  onSelectOrgId?: (orgId: string | undefined) => void;
  onSelectFamilyArch: (familyId: string, slug?: string) => void;
  onSelectMechanism: (mechId: string) => void;
  onOpenModelsForOrg: (orgId: string) => void;
}

export const OrgsSection: React.FC<Props> = ({
  indexes,
  allRows,
  taxFamilies,
  locale,
  baseUrl,
  initialOrgId,
  onSelectOrgId,
  onSelectFamilyArch,
  onSelectMechanism,
  onOpenModelsForOrg,
}) => {
  const isEn = locale === "en";
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | OrgKind>("all");
  const [expandedId, setExpandedId] = useState<string | null>(initialOrgId || "alibaba");

  const orgs = useMemo(() => {
    const runnableRows = allRows.filter((r) => Boolean(r.arch?.family && indexes.familyById.has(r.arch.family)));
    return buildOrgSummaries(runnableRows, undefined, locale);
  }, [allRows, indexes, locale]);

  const filtered = useMemo(
    () =>
      orgs.filter((o) => {
        if (kindFilter !== "all" && o.kind !== kindFilter) return false;
        return matchesOrgQuery(o, query);
      }),
    [orgs, kindFilter, query],
  );

  const toggleOrg = (id: string) => {
    const next = expandedId === id ? null : id;
    setExpandedId(next);
    onSelectOrgId?.(next || undefined);
  };

  return (
    <div className="space-y-4">
      <section className="ark-card space-y-3 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--text)]">
              {isEn
                ? `🏢 Architectures & Models by Company (${orgs.length} Organizations)`
                : `🏢 회사별 아키텍처 · 채택 기법 · 모델 리스트 (${orgs.length}개 개발사)`}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {isEn
                ? "Compare which architecture families and core mechanisms each open-weight AI lab adopts across its released models."
                : "개발사별로 어떤 아키텍처 계열과 핵심 기법(MLA·GDN·SWA·MoE·mHC 등)을 채택했는지 한눈에 비교하고 바로 구조도로 이동합니다."}
            </p>
          </div>
          <a
            href={buildMainArkUrl(baseUrl, "#/orgs", locale, { explicitLang: true })}
            className="inline-flex min-h-[34px] items-center rounded-xl border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3 py-1 text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
          >
            {isEn ? "View Storage & PC Fit in Ark ↗" : "방주에서 용량·PC 호환 보기 ↗"}
          </a>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isEn
                ? "Search company, HF org, or model..."
                : "회사명, HF 계정(Qwen, deepseek-ai...), 모델명 검색..."
            }
            className="min-h-[36px] min-w-[220px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="flex flex-wrap gap-1 text-2xs">
            {(
              [
                ["all", isEn ? "All" : "전체"],
                ["lab", isEn ? "Core Labs" : "개발사 · 연구소"],
                ["community_deriv", isEn ? "Community Fine-tunes" : "커뮤니티 파생"],
              ] as ["all" | OrgKind, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                aria-pressed={kindFilter === k}
                className={`min-h-[32px] rounded-lg border px-2.5 py-1 font-bold ${
                  kindFilter === k
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="space-y-2.5">
        {filtered.map((org) => {
          const isOpen = expandedId === org.id;
          const mechIds = Array.from(
            new Set(
              org.archFamilyIds.flatMap((fid) => indexes.familyById.get(fid)?.mechanismIds || []),
            ),
          );

          return (
            <section
              key={org.id}
              className={`ark-card overflow-hidden rounded-2xl transition ${
                isOpen ? "ring-1 ring-[var(--accent)]/60" : ""
              }`}
            >
              <div className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-start sm:justify-between sm:p-4">
                <button
                  type="button"
                  onClick={() => toggleOrg(org.id)}
                  aria-expanded={isOpen}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-[var(--text)]">
                      {isEn ? org.name : org.nameKo}
                    </span>
                    <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-3xs font-extrabold text-[var(--accent)]">
                      {org.archFamilyIds.length}{isEn ? " arch families" : "개 아키텍처"}
                    </span>
                    <span className="rounded-md bg-[var(--surface2)] px-1.5 py-0.5 font-mono text-3xs font-bold text-[var(--muted)]">
                      {org.totalCount}{isEn ? " models" : "종"} · {org.totalOrigGb >= 1000 ? `${org.tbText} TB` : `${fmtGB(org.totalOrigGb)} GB`} (≈ {org.tibText} TiB)
                    </span>
                  </div>
                  <p className="mt-1 text-2xs text-[var(--muted)]">{isEn ? org.descEn : org.descKo}</p>

                  {/* Adopted Architecture Families */}
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    {org.archFamilyIds.slice(0, 6).map((fid) => (
                      <span
                        key={fid}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-3xs font-bold text-[var(--text)]"
                      >
                        {taxFamilies[fid]?.shortTag || fid}
                      </span>
                    ))}
                    {org.archFamilyIds.length > 6 && (
                      <span className="text-3xs text-[var(--muted)]">+{org.archFamilyIds.length - 6}</span>
                    )}
                  </div>
                </button>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenModelsForOrg(org.id)}
                    className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-2xs font-bold hover:border-[var(--accent)]"
                  >
                    {isEn ? "All Models →" : "적용 모델 탭 →"}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleOrg(org.id)}
                    className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-2xs font-bold hover:border-[var(--accent)]"
                  >
                    {isOpen ? (isEn ? "Collapse ▲" : "접기 ▲") : isEn ? "Details ▼" : "상세 ▼"}
                  </button>
                </div>
              </div>

              {isOpen && (
                <div className="space-y-3 border-t border-[var(--border)] bg-[var(--surface2)]/30 p-3.5 sm:p-4">
                  {/* Adopted Families clickable */}
                  <div>
                    <div className="mb-1.5 text-2xs font-extrabold text-[var(--muted)]">
                      {isEn ? "Adopted Architecture Families (Click for 2D Diagram)" : "채택 아키텍처 계열 (클릭 시 2D 구조도 이동)"}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {org.archFamilyIds.map((fid) => (
                        <button
                          key={fid}
                          type="button"
                          onClick={() => onSelectFamilyArch(fid)}
                          className="rounded-lg border border-[var(--accent)]/40 bg-[var(--surface)] px-2.5 py-1 text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                        >
                          🧩 {taxFamilies[fid]?.name || fid}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Key Mechanisms */}
                  {mechIds.length > 0 && (
                    <div>
                      <div className="mb-1.5 text-2xs font-extrabold text-[var(--muted)]">
                        {isEn ? `Core Mechanisms Used (${mechIds.length})` : `채택 핵심 기법 (${mechIds.length}종)`}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {mechIds.map((mid) => {
                          const m = indexes.mechById.get(mid);
                          if (!m) return null;
                          return (
                            <button
                              key={mid}
                              type="button"
                              onClick={() => onSelectMechanism(mid)}
                              className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-3xs font-bold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              {m.shortLabel} · {isEn ? m.nameEn : m.nameKo}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Models released by this org */}
                  <div>
                    <div className="mb-1.5 text-2xs font-extrabold text-[var(--muted)]">
                      {isEn ? `Models (${org.rows.length})` : `소속 아키텍처 적용 모델 (${org.rows.length}종)`}
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                      {org.rows.map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-bold text-[var(--text)]">{r.model}</div>
                            <div className="truncate text-3xs text-[var(--muted)]">
                              {taxFamilies[r.arch.family || ""]?.shortTag || r.arch.family} ·{" "}
                              {r.orig_gb >= 1000 ? `${fmtTB(r.orig_gb)} TB` : `${fmtGB(r.orig_gb)} GB`}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {r.arch.family && (
                              <button
                                type="button"
                                onClick={() => onSelectFamilyArch(r.arch.family!, r.slug)}
                                className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-1 text-3xs font-bold hover:border-[var(--accent)]"
                              >
                                🧩
                              </button>
                            )}
                            <a
                              href={buildMainArkUrl(baseUrl, `#/wb/${encodeURIComponent(r.slug)}`, locale, {
                                explicitLang: true,
                              })}
                              className="rounded-md bg-[var(--accent)] px-2 py-1 text-3xs font-bold text-[var(--on-accent)]"
                            >
                              {isEn ? "Run ↗" : "방주 ↗"}
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
