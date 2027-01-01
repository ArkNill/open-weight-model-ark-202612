import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  GROUP_LABELS,
  buildMainArkUrl,
  isPartialMechanismOnFamily,
  resolveAtlasFamilyForRow,
  rowHasMechanism,
  type ArchAtlasV1,
  type AtlasFamilyGroup,
  type AtlasIndexes,
} from "@core/archAtlas";
import { buildOrgSummaries, resolveRowOrg } from "@core/orgs";
import { fmtGB, fmtTB, fmtTiB, isConstantStateRow, isLlmRole } from "@core/presets";
import { compareRowsByLatest, formatReleaseBadge } from "@core/recency";
import { buildXraySubpageUrl, type XrayIndexModel } from "@core/xray";
import type { ArchFamily, CatalogRow, Locale } from "@core/types";

interface Props {
  atlas: ArchAtlasV1;
  indexes: AtlasIndexes;
  allRows: CatalogRow[];
  taxFamilies: Record<string, ArchFamily>;
  locale: Locale;
  baseUrl: string;
  xrayBySlug?: Map<string, XrayIndexModel>;
  initialFamilyId?: string;
  initialGroup?: AtlasFamilyGroup;
  initialMechId?: string;
  initialOrgId?: string;
  initialModelSlug?: string;
  onChangeFilters?: (next: { familyId: string; group: AtlasFamilyGroup | "all"; mechId: string; orgId: string }) => void;
  onSelectFamilyArch: (familyId: string, slug?: string) => void;
  onOpenPaperGuide: (familyId: string, slug?: string) => void;
  onSelectMechanism: (mechId: string) => void;
  onOpenGraph?: (slug: string) => void;
}

const PAGE_SIZE = 30;

function buildHfConfigUrl(linkUrl: string): string | null {
  const m = (linkUrl || "").trim().match(/^https:\/\/huggingface\.co\/([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)\/?$/);
  if (!m) return null;
  if (m[1].startsWith("datasets/") || m[1].startsWith("spaces/")) return null;
  return `https://huggingface.co/${m[1]}/blob/main/config.json`;
}

function formatKvPerToken(row: CatalogRow, isEn: boolean): string {
  if (!row.inf || !isLlmRole(row.inf.role)) return isEn ? "N/A" : "해당 없음";
  if (isConstantStateRow(row)) return isEn ? "0 KB/tok (Const)" : "0 KB/tok (고정)";
  const kvKb = row.inf.kv_mb;
  if (typeof kvKb !== "number" || kvKb <= 0) return "-";
  return `${kvKb} KB/tok`;
}

function yamlScalar(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return "null";
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  return JSON.stringify(val);
}

export const ModelsSection: React.FC<Props> = ({
  atlas,
  indexes,
  allRows,
  taxFamilies,
  locale,
  baseUrl,
  xrayBySlug,
  initialFamilyId,
  initialGroup,
  initialMechId,
  initialOrgId,
  initialModelSlug,
  onChangeFilters,
  onSelectFamilyArch,
  onOpenPaperGuide,
  onSelectMechanism,
  onOpenGraph,
}) => {
  const isEn = locale === "en";

  const [viewMode, setViewMode] = useState<"grouped" | "gallery" | "table">("grouped");
  const [sortMode, setSortMode] = useState<"latest" | "orig_gb" | "name">("latest");
  const [query, setQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState<AtlasFamilyGroup | "all">(initialGroup || "all");
  const [familyFilter, setFamilyFilter] = useState<string>(initialFamilyId || "all");
  const [mechFilter, setMechFilter] = useState<string>(initialMechId || "all");
  const [orgFilter, setOrgFilter] = useState<string>(initialOrgId || "all");
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  // Distinguish local dropdown filter updates (preserve search query) from external hash / back-forward / slug navigation (reset query)
  const makeRouteKey = (fam?: string, grp?: string, mech?: string, org?: string, slug?: string) =>
    `${fam || "all"}|${grp || "all"}|${mech || "all"}|${org || "all"}|${slug || ""}`;
  const lastLocalRouteKeyRef = useRef<string | null>(null);
  const emitLocalFilterChange = (next: {
    familyId: string;
    group: AtlasFamilyGroup | "all";
    mechId: string;
    orgId: string;
  }) => {
    lastLocalRouteKeyRef.current = makeRouteKey(next.familyId, next.group, next.mechId, next.orgId, undefined);
    onChangeFilters?.(next);
  };

  useEffect(() => {
    const incomingKey = makeRouteKey(initialFamilyId, initialGroup, initialMechId, initialOrgId, initialModelSlug);
    const isSelfEmission = lastLocalRouteKeyRef.current === incomingKey;
    lastLocalRouteKeyRef.current = null;
    setGroupFilter(initialGroup || "all");
    setFamilyFilter(initialFamilyId || "all");
    setMechFilter(initialMechId || "all");
    setOrgFilter(initialOrgId || "all");
    if (!isSelfEmission) {
      setQuery("");
    }
    setVisibleCount(PAGE_SIZE);
  }, [initialFamilyId, initialGroup, initialMechId, initialOrgId, initialModelSlug]);

  // All architecture-mapped models (327 runnable models across 42 families)
  const archModels = useMemo(
    () =>
      allRows
        .filter((r) => Boolean(r.arch?.family && indexes.familyById.has(r.arch.family)))
        .map((r) => {
          const fam = indexes.familyById.get(r.arch.family!)!;
          const org = resolveRowOrg(r);
          return { row: r, fam, org };
        }),
    [allRows, indexes],
  );

  const orgOptions = useMemo(() => {
    const sums = buildOrgSummaries(
      archModels.map((m) => m.row),
      undefined,
      locale,
    );
    return sums.filter((o) => o.totalCount > 0);
  }, [archModels, locale]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return archModels.filter(({ row, fam, org }) => {
      if (groupFilter !== "all" && fam.group !== groupFilter) return false;
      if (familyFilter !== "all" && fam.familyId !== familyFilter) return false;
      if (mechFilter !== "all" && !rowHasMechanism(row, fam, mechFilter)) return false;
      if (orgFilter !== "all" && org.orgId !== orgFilter) return false;
      if (!q) return true;
      const taxName = taxFamilies[fam.familyId]?.name || "";
      return (
        row.model.toLowerCase().includes(q) ||
        row.link_txt.toLowerCase().includes(q) ||
        fam.familyId.toLowerCase().includes(q) ||
        taxName.toLowerCase().includes(q) ||
        org.orgName.toLowerCase().includes(q) ||
        org.orgNameKo.toLowerCase().includes(q) ||
        org.rawHfOrg.toLowerCase().includes(q)
      );
    });
  }, [archModels, groupFilter, familyFilter, mechFilter, orgFilter, query, taxFamilies]);

  const sortedFiltered = useMemo(() => {
    const arr = [...filtered];
    if (sortMode === "latest") arr.sort((a, b) => compareRowsByLatest(a.row, b.row));
    else if (sortMode === "orig_gb") arr.sort((a, b) => (b.row.orig_gb || 0) - (a.row.orig_gb || 0));
    else arr.sort((a, b) => a.row.model.localeCompare(b.row.model));
    return arr;
  }, [filtered, sortMode]);

  const groupedByFamily = useMemo(() => {
    const map = new Map<string, typeof filtered>();
    const famOrder: string[] = [];
    for (const item of sortedFiltered) {
      const fid = item.fam.familyId;
      let list = map.get(fid);
      if (!list) {
        list = [];
        map.set(fid, list);
        famOrder.push(fid);
      }
      list.push(item);
    }
    return famOrder
      .map((fid) => {
        const fam = indexes.familyById.get(fid);
        if (!fam) return null;
        return { fam, items: map.get(fid) || [] };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [sortedFiltered, indexes]);

  const totalGb = useMemo(() => filtered.reduce((s, x) => s + (x.row.orig_gb || 0), 0), [filtered]);
  const hasFilter = Boolean(
    query.trim() || groupFilter !== "all" || familyFilter !== "all" || mechFilter !== "all" || orgFilter !== "all",
  );

  const resetFilters = () => {
    setQuery("");
    setGroupFilter("all");
    setFamilyFilter("all");
    setMechFilter("all");
    setOrgFilter("all");
    setVisibleCount(PAGE_SIZE);
    emitLocalFilterChange({ familyId: "all", group: "all", mechId: "all", orgId: "all" });
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <section className="ark-card space-y-3 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--text)]">
              {isEn
                ? `🧩 Architecture-Applied Model Directory (${filtered.length} / ${archModels.length} Models · ${groupedByFamily.length} Families)`
                : `🧩 아키텍처 적용 모델 전수 리스트 (${filtered.length} / ${archModels.length}종 · ${groupedByFamily.length}개 계열)`}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {isEn
                ? `Browse every runnable open-weight model mapped to the ${atlas.families.length} architecture families and ${atlas.mechanisms.length} core mechanisms. Filtered total: ${fmtTB(totalGb)} TB (≈ ${fmtTiB(totalGb)} TiB).`
                : `${atlas.families.length}개 아키텍처 계열과 ${atlas.mechanisms.length}개 핵심 기법(MLA·GDN·DSA·mHC·MoE 등)이 실제 적용된 모델 ${archModels.length}종 전체를 빠짐없이 조회합니다. 표시 합계: ${fmtTB(totalGb)} TB (OS ≈ ${fmtTiB(totalGb)} TiB).`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as "latest" | "orig_gb" | "name")}
              aria-label={isEn ? "Sort models" : "모델 정렬 기준"}
              className="min-h-[34px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold text-[var(--text)]"
            >
              <option value="latest">{isEn ? "Sort: Latest Release" : "정렬: 최신 출시순"}</option>
              <option value="orig_gb">{isEn ? "Sort: Largest Size" : "정렬: 원본 용량순"}</option>
              <option value="name">{isEn ? "Sort: Name (A–Z)" : "정렬: 모델명순"}</option>
            </select>

          <div className="inline-flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const lines: string[] = [
                  "# Open-Weight Model Ark — Filtered Architecture Models Snapshot (MITNC-1.0)",
                  `# Generated client-side from primary catalog metadata (${sortedFiltered.length} models)`,
                  "models:",
                ];
                for (const { row, fam } of sortedFiltered) {
                  const rowAtlas = resolveAtlasFamilyForRow(fam, row, "en", taxFamilies[fam.familyId]?.shortTag);
                  const hfCfg = buildHfConfigUrl(row.link_url);
                  lines.push(`  - slug: ${yamlScalar(row.slug)}`);
                  lines.push(`    model: ${yamlScalar(row.model)}`);
                  lines.push(`    released: ${yamlScalar(row.released || null)}`);
                  lines.push(`    family: ${yamlScalar(fam.familyId)}`);
                  lines.push(`    params_b: ${yamlScalar(row.inf?.params_b ?? null)}`);
                  lines.push(`    active_b: ${yamlScalar(row.inf?.active_b ?? null)}`);
                  lines.push(`    layers: ${yamlScalar(row.arch?.layers ?? null)}`);
                  lines.push(`    decoder: ${yamlScalar(row.inf?.is_moe ? "MoE" : "Dense")}`);
                  lines.push(`    attn_mixer: ${yamlScalar(rowAtlas.family.specs.attnPattern)}`);
                  lines.push(`    kv_fp16_kb_per_tok: ${yamlScalar(isLlmRole(row.inf?.role) ? (isConstantStateRow(row) ? 0 : row.inf?.kv_mb ?? null) : null)}`);
                  lines.push(`    repo_url: ${yamlScalar(row.link_url)}`);
                  if (hfCfg) lines.push(`    hf_config_url: ${yamlScalar(hfCfg)}`);
                }
                const a = document.createElement("a");
                a.href = `data:text/yaml;charset=utf-8,${encodeURIComponent(lines.join("\n") + "\n")}`;
                a.download = "open-weight-model-ark-models.yml";
                a.click();
              }}
              className="min-h-[34px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-2xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              models.yml ↓
            </button>
            <button
              type="button"
              onClick={() => {
                const body =
                  sortedFiltered
                    .map(({ row, fam }) => {
                      const rowAtlas = resolveAtlasFamilyForRow(fam, row, "en", taxFamilies[fam.familyId]?.shortTag);
                      return JSON.stringify({
                        id: row.id,
                        slug: row.slug,
                        model: row.model,
                        released: row.released || null,
                        family: fam.familyId,
                        params_b: row.inf?.params_b ?? null,
                        active_b: row.inf?.active_b ?? null,
                        layers: row.arch?.layers ?? null,
                        decoder: row.inf?.is_moe ? "MoE" : "Dense",
                        attn_mixer: rowAtlas.family.specs.attnPattern,
                        kv_fp16_kb_per_tok: isLlmRole(row.inf?.role)
                          ? isConstantStateRow(row)
                            ? 0
                            : row.inf?.kv_mb ?? null
                          : null,
                        repo_url: row.link_url,
                        hf_config_url: buildHfConfigUrl(row.link_url),
                        has_xray: xrayBySlug?.get(row.slug)?.status === "ok",
                      });
                    })
                    .join("\n") + "\n";
                const a = document.createElement("a");
                a.href = `data:application/x-ndjson;charset=utf-8,${encodeURIComponent(body)}`;
                a.download = "open-weight-model-ark-models.jsonl";
                a.click();
              }}
              className="min-h-[34px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-2xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              JSONL ↓
            </button>
          </div>

          <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setViewMode("grouped")}
              aria-pressed={viewMode === "grouped"}
              className={`rounded-lg px-2.5 py-1.5 ${
                viewMode === "grouped" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
              }`}
            >
              {isEn ? "Grouped" : "계열별"}
            </button>
            <button
              type="button"
              onClick={() => setViewMode("gallery")}
              aria-pressed={viewMode === "gallery"}
              className={`rounded-lg px-2.5 py-1.5 ${
                viewMode === "gallery" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
              }`}
            >
              {isEn ? "Card Gallery" : "카드 갤러리"}
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              aria-pressed={viewMode === "table"}
              className={`rounded-lg px-2.5 py-1.5 ${
                viewMode === "table" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--muted)]"
              }`}
            >
              {isEn ? "Table" : "전체 표"}
            </button>
          </div>
          </div>
        </div>

        {/* Filter Row */}
        <div className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder={isEn ? "Search model, HF org, architecture..." : "모델명, 개발사, 아키텍처 검색..."}
            className="min-h-[36px] w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
          />

          <select
            value={groupFilter}
            onChange={(e) => {
              const nextGrp = e.target.value as AtlasFamilyGroup | "all";
              setGroupFilter(nextGrp);
              setFamilyFilter("all");
              setVisibleCount(PAGE_SIZE);
              emitLocalFilterChange({ familyId: "all", group: nextGrp, mechId: mechFilter, orgId: orgFilter });
            }}
            aria-label={isEn ? "Filter by architecture group" : "아키텍처 그룹 필터"}
            className="min-h-[36px] w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold"
          >
            <option value="all">{isEn ? "All 6 Arch Groups" : "전체 6개 아키텍처 그룹"}</option>
            {(Object.keys(GROUP_LABELS) as AtlasFamilyGroup[]).map((g) => (
              <option key={g} value={g}>
                {GROUP_LABELS[g].icon} {isEn ? GROUP_LABELS[g].en : GROUP_LABELS[g].ko}
              </option>
            ))}
          </select>

          <select
            value={familyFilter}
            onChange={(e) => {
              const nextFam = e.target.value;
              setFamilyFilter(nextFam);
              setVisibleCount(PAGE_SIZE);
              emitLocalFilterChange({ familyId: nextFam, group: groupFilter, mechId: mechFilter, orgId: orgFilter });
            }}
            aria-label={isEn ? "Filter by architecture family" : "아키텍처 계열 필터"}
            className="min-h-[36px] w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold"
          >
            <option value="all">{isEn ? `All ${atlas.families.length} Families` : `전체 ${atlas.families.length}개 계열`}</option>
            {atlas.families.map((f) => (
              <option key={f.familyId} value={f.familyId}>
                {taxFamilies[f.familyId]?.shortTag || f.familyId} ({(indexes.modelsByFamilyId.get(f.familyId) || []).length})
              </option>
            ))}
          </select>

          <select
            value={mechFilter}
            onChange={(e) => {
              const nextMech = e.target.value;
              setMechFilter(nextMech);
              setVisibleCount(PAGE_SIZE);
              emitLocalFilterChange({ familyId: familyFilter, group: groupFilter, mechId: nextMech, orgId: orgFilter });
            }}
            aria-label={isEn ? "Filter by mechanism (model-level)" : "핵심 기법 필터 (모델 단위)"}
            className="min-h-[36px] w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold"
          >
            <option value="all">{isEn ? `All ${atlas.mechanisms.length} Mechanisms (Model-Level)` : `전체 ${atlas.mechanisms.length}개 기법 (모델 단위)`}</option>
            {atlas.mechanisms.map((m) => (
              <option key={m.id} value={m.id}>
                {m.shortLabel} · {isEn ? m.nameEn : m.nameKo}
              </option>
            ))}
          </select>

          <select
            value={orgFilter}
            onChange={(e) => {
              const nextOrg = e.target.value;
              setOrgFilter(nextOrg);
              setVisibleCount(PAGE_SIZE);
              emitLocalFilterChange({ familyId: familyFilter, group: groupFilter, mechId: mechFilter, orgId: nextOrg });
            }}
            aria-label={isEn ? "Filter by company" : "회사별 필터"}
            className="min-h-[36px] w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold"
          >
            <option value="all">{isEn ? "All Companies" : "전체 개발사"}</option>
            {orgOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {isEn ? o.name : o.nameKo} ({o.totalCount})
              </option>
            ))}
          </select>
        </div>

        {hasFilter && (
          <div className="flex items-center justify-between text-2xs">
            <span className="text-[var(--muted)]">
              {isEn ? `Showing ${filtered.length} matching models` : `필터 조건에 맞는 ${filtered.length}종 표시 중`}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="font-bold text-[var(--accent)] hover:underline"
            >
              {isEn ? "Reset Filters" : "필터 초기화"}
            </button>
          </div>
        )}
      </section>

      {/* Grouped by Architecture Family View */}
      {viewMode === "grouped" && (
        <div className="space-y-3">
          {groupedByFamily.map(({ fam, items }) => {
            const tax = taxFamilies[fam.familyId];
            const famGb = items.reduce((s, x) => s + (x.row.orig_gb || 0), 0);
            return (
              <section key={fam.familyId} className="ark-card overflow-hidden rounded-2xl">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)]/70 bg-[var(--surface2)]/40 p-3.5 sm:p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectFamilyArch(fam.familyId)}
                        className="text-left text-sm font-extrabold text-[var(--accent)] hover:underline"
                      >
                        {tax?.name || fam.familyId}
                      </button>
                      <span className="rounded-md bg-[var(--surface)] px-1.5 py-0.5 font-mono text-3xs font-bold text-[var(--text)]">
                        {items.length}{isEn ? " models" : "종"} · {famGb >= 1000 ? `${fmtTB(famGb)} TB` : `${fmtGB(famGb)} GB`}
                      </span>
                    </div>
                    <p className="mt-1 text-2xs text-[var(--muted)]">
                      {isEn ? fam.headlineEn : fam.headlineKo}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {fam.mechanismIds.map((mid) => {
                        const mech = indexes.mechById.get(mid);
                        if (!mech) return null;
                        const isPartial = isPartialMechanismOnFamily(
                          fam,
                          mid,
                          indexes.modelsByFamilyId.get(fam.familyId),
                        );
                        return (
                          <button
                            key={mid}
                            type="button"
                            onClick={() => onSelectMechanism(mid)}
                            title={
                              isPartial
                                ? isEn
                                  ? `${mech.shortLabel}: Adopted by selected variants only`
                                  : `${mech.shortLabel}: 계열 내 일부 판본만 채택`
                                : mech.shortLabel
                            }
                            className={`rounded border px-1.5 py-0.5 text-3xs font-bold hover:border-[var(--accent)] hover:text-[var(--accent)] ${
                              isPartial
                                ? "border-dashed border-[var(--accent)]/60 bg-[var(--accent-soft)]/50 text-[var(--accent)]"
                                : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                            }`}
                          >
                            {mech.shortLabel}
                            {isPartial ? (isEn ? " (partial)" : " (일부)") : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectFamilyArch(fam.familyId)}
                      className="min-h-[32px] rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2.5 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                    >
                      {isEn ? "2D Diagram →" : "2D 구조도 →"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPaperGuide(fam.familyId)}
                      className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-2xs font-bold hover:border-[var(--accent)]"
                    >
                      {isEn ? "Papers" : "논문 가이드"}
                    </button>
                  </div>
                </div>

                <div className="grid min-w-0 gap-1.5 p-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map(({ row, org }) => (
                    <div
                      key={row.id}
                      className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[var(--border)]/70 bg-[var(--surface)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-bold text-[var(--text)]" title={row.model}>
                          {row.model}
                        </div>
                        {row.arch?.mechanisms && row.arch.mechanisms.length > 0 && (
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {row.arch.mechanisms.map((mid) => {
                              const mech = indexes.mechById.get(mid);
                              if (!mech) return null;
                              return (
                                <span
                                  key={mid}
                                  className="rounded bg-[var(--accent-soft)] px-1 py-0.2 text-[10px] font-bold text-[var(--accent)]"
                                >
                                  {mech.shortLabel}
                                </span>
                              );
                            })}
                          </div>
                        )}
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-3xs text-[var(--muted)] tabular-nums">
                          {row.released && (
                            <>
                              <span className="font-mono font-semibold text-[var(--text)]/80">{formatReleaseBadge(row.released)}</span>
                              <span>·</span>
                            </>
                          )}
                          <span>{isEn ? org.orgName.split(" (")[0] : org.orgNameKo.split(" (")[0]}</span>
                          <span>·</span>
                          <span className="font-mono">
                            {row.orig_gb >= 1000 ? `${fmtTB(row.orig_gb)} TB` : `${fmtGB(row.orig_gb)} GB`}
                          </span>
                          <span>·</span>
                          <span>{row.prec}</span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectFamilyArch(fam.familyId, row.slug)}
                          className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-1 text-3xs font-bold hover:border-[var(--accent)]"
                          title={isEn ? "View in 2D Diagram" : "구조도에서 보기"}
                        >
                          🧩
                        </button>
                        <a
                          href={buildMainArkUrl(baseUrl, `#/wb/${encodeURIComponent(row.slug)}`, locale, {
                            explicitLang: true,
                          })}
                          className="rounded-md bg-[var(--accent)] px-2 py-1 text-3xs font-bold text-[var(--on-accent)] hover:opacity-95"
                        >
                          {isEn ? "Run ↗" : "실행 ↗"}
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Flat Table View (with 30-row pagination + Expand All for Ctrl+F) */}
      {viewMode === "table" && (
        <section className="ark-card overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="ark-table w-full border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                  <th scope="col" className="p-2.5">{isEn ? "Model" : "모델명"}</th>
                  <th scope="col" className="p-2.5">{isEn ? "Company" : "개발사"}</th>
                  <th scope="col" className="p-2.5">{isEn ? "Architecture Family" : "적용 아키텍처"}</th>
                  <th scope="col" className="p-2.5 text-right">{isEn ? "Original Size" : "원본 용량"}</th>
                  <th scope="col" className="p-2.5 text-right">{isEn ? "Actions" : "이동"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]/60">
                {sortedFiltered.slice(0, visibleCount).map(({ row, fam, org }) => (
                  <tr key={row.id} className="hover:bg-[var(--surface2)]/60">
                    <td className="p-2.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-bold text-[var(--text)]">
                        <span>{row.model}</span>
                        {row.released && (
                          <span className="rounded border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.2 font-mono text-3xs font-semibold text-[var(--muted)]">
                            {formatReleaseBadge(row.released)}
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-3xs text-[var(--muted)]">
                        {row.link_txt} · {row.prec}
                      </div>
                    </td>
                    <td className="p-2.5 text-2xs font-semibold">
                      {isEn ? org.orgName.split(" (")[0] : org.orgNameKo.split(" (")[0]}
                    </td>
                    <td className="p-2.5">
                      {(() => {
                        const rowAtlas = resolveAtlasFamilyForRow(fam, row, locale, taxFamilies[fam.familyId]?.shortTag);
                        return (
                          <>
                            <button
                              type="button"
                              onClick={() => onSelectFamilyArch(fam.familyId, row.slug)}
                              className="text-left text-xs font-bold text-[var(--accent)] hover:underline"
                            >
                              {rowAtlas.shortTag}
                            </button>
                            <div className="mt-0.5 text-3xs text-[var(--muted)]">{rowAtlas.family.specs.attnPattern}</div>
                          </>
                        );
                      })()}
                    </td>
                    <td className="p-2.5 text-right font-mono font-bold">
                      {row.orig_gb >= 1000 ? `${fmtTB(row.orig_gb)} TB` : `${fmtGB(row.orig_gb)} GB`}
                    </td>
                    <td className="p-2.5 text-right">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectFamilyArch(fam.familyId, row.slug)}
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-3xs font-bold hover:border-[var(--accent)]"
                        >
                          {isEn ? "Diagram" : "구조도"}
                        </button>
                        <a
                          href={buildMainArkUrl(baseUrl, `#/wb/${encodeURIComponent(row.slug)}`, locale, {
                            explicitLang: true,
                          })}
                          className="rounded-lg bg-[var(--accent)] px-2 py-1 text-3xs font-bold text-[var(--on-accent)]"
                        >
                          {isEn ? "Ark ↗" : "방주 ↗"}
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {visibleCount < filtered.length && (
            <div className="flex flex-wrap items-center justify-center gap-2 border-t border-[var(--border)] p-3">
              <button
                type="button"
                onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                className="min-h-[34px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-4 py-1.5 text-xs font-bold hover:border-[var(--accent)]"
              >
                {isEn
                  ? `Load ${Math.min(PAGE_SIZE, filtered.length - visibleCount)} More (${visibleCount}/${filtered.length})`
                  : `${Math.min(PAGE_SIZE, filtered.length - visibleCount)}종 더 보기 (${visibleCount}/${filtered.length})`}
              </button>
              <button
                type="button"
                onClick={() => setVisibleCount(filtered.length)}
                className="min-h-[34px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
              >
                {isEn ? `Expand All (${filtered.length})` : `전체 ${filtered.length}종 펼치기 (Ctrl+F)`}
              </button>
            </div>
          )}
        </section>
      )}
      {viewMode === "gallery" && (
        <section className="space-y-3" aria-label={isEn ? "Uniform Architecture Card Gallery" : "균일 아키텍처 카드 갤러리"}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {sortedFiltered.slice(0, visibleCount).map(({ row, fam, org }) => {
              const rowAtlas = resolveAtlasFamilyForRow(fam, row, locale, taxFamilies[fam.familyId]?.shortTag);
              const primaryPaper =
                fam.paperIds
                  .map((pid) => indexes.paperById.get(pid))
                  .find((p) => p && /arxiv\.org/i.test(p.url)) ||
                fam.paperIds.map((pid) => indexes.paperById.get(pid)).find(Boolean) ||
                null;
              const hfConfigUrl = buildHfConfigUrl(row.link_url);
              const xrayEntry = xrayBySlug?.get(row.slug);
              const hasXray = xrayEntry?.status === "ok";
              const totalAct = row.inf?.params_b
                ? row.inf.active_b
                  ? `${row.inf.params_b}B / A${row.inf.active_b}B`
                  : `${row.inf.params_b}B`
                : `${fmtGB(row.orig_gb)} GB`;
              const decoderTxt = `${row.inf?.is_moe ? "MoE" : "Dense"}${row.arch?.layers ? ` · ${row.arch.layers}L` : ""}`;
              return (
                <article
                  key={row.id}
                  className="ark-card flex flex-col justify-between rounded-2xl p-3.5 transition hover:border-[var(--accent)]/60"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-3xs font-bold text-[var(--muted)]">
                          {isEn ? org.orgName.split(" (")[0] : org.orgNameKo.split(" (")[0]} · {rowAtlas.shortTag}
                        </div>
                        <h3 className="mt-0.5 truncate text-sm font-extrabold text-[var(--text)]" title={row.model}>
                          {row.model}
                        </h3>
                      </div>
                      <span className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 font-mono text-3xs font-bold text-[var(--muted)]">
                        {formatReleaseBadge(row.released) || "-"}
                      </span>
                    </div>

                    {/* 5 Uniform Core Architecture Metrics */}
                    <dl className="mt-3 grid grid-cols-2 gap-1.5 text-2xs">
                      <div className="rounded-lg border border-[var(--border)]/70 bg-[var(--surface2)]/60 px-2 py-1.5">
                        <dt className="text-3xs text-[var(--muted)]">{isEn ? "Total / Active" : "총 / 활성"}</dt>
                        <dd className="mt-0.5 font-mono font-bold text-[var(--text)] truncate">{totalAct}</dd>
                      </div>
                      <div className="rounded-lg border border-[var(--border)]/70 bg-[var(--surface2)]/60 px-2 py-1.5">
                        <dt className="text-3xs text-[var(--muted)]">{isEn ? "Decoder / Layers" : "디코더 · 층"}</dt>
                        <dd className="mt-0.5 font-mono font-bold text-[var(--text)] truncate">{decoderTxt}</dd>
                      </div>
                      <div className="rounded-lg border border-[var(--border)]/70 bg-[var(--surface2)]/60 px-2 py-1.5">
                        <dt className="text-3xs text-[var(--muted)]">{isEn ? "KV Cache (FP16)" : "토큰당 KV (FP16)"}</dt>
                        <dd className="mt-0.5 font-mono font-bold text-[var(--text)] truncate">
                          {formatKvPerToken(row, isEn)}
                        </dd>
                      </div>
                      <div className="rounded-lg border border-[var(--border)]/70 bg-[var(--surface2)]/60 px-2 py-1.5">
                        <dt className="text-3xs text-[var(--muted)]">{isEn ? "Release" : "출시일"}</dt>
                        <dd className="mt-0.5 font-mono font-bold text-[var(--text)] truncate">{row.released || "-"}</dd>
                      </div>
                      <div className="col-span-2 rounded-lg border border-[var(--border)]/70 bg-[var(--surface2)]/60 px-2 py-1.5">
                        <dt className="text-3xs text-[var(--muted)]">{isEn ? "Attention / Mixer" : "어텐션 · 믹서"}</dt>
                        <dd className="mt-0.5 font-semibold text-[var(--text)] truncate" title={rowAtlas.family.specs.attnPattern}>
                          {rowAtlas.family.specs.attnPattern}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Aligned 3 Primary-Source Direct Links (arXiv · HF config.json · X-Ray) + Actions */}
                  <div className="mt-3 space-y-2 border-t border-[var(--border)]/70 pt-2.5">
                    <div className="grid grid-cols-3 gap-1 text-center text-3xs font-bold">
                      {primaryPaper ? (
                        <a
                          href={primaryPaper.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-1 text-[var(--text)] hover:border-[var(--accent)]"
                        >
                          {/arxiv\.org/i.test(primaryPaper.url) ? "arXiv ↗" : isEn ? "Paper ↗" : "논문 ↗"}
                        </a>
                      ) : (
                        <span className="rounded-lg border border-[var(--border)]/40 bg-[var(--surface2)]/30 px-1.5 py-1 text-[var(--muted)]">
                          arXiv -
                        </span>
                      )}
                      {hfConfigUrl ? (
                        <a
                          href={hfConfigUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-1 text-[var(--text)] hover:border-[var(--accent)]"
                        >
                          config.json ↗
                        </a>
                      ) : (
                        <a
                          href={row.link_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-1 text-[var(--text)] hover:border-[var(--accent)]"
                        >
                          {isEn ? "Repo ↗" : "원본 ↗"}
                        </a>
                      )}
                      {hasXray ? (
                        <a
                          href={buildXraySubpageUrl(baseUrl, { tab: "inspect", slug: row.slug }, locale)}
                          className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-1.5 py-1 text-[var(--accent)]"
                        >
                          X-Ray ↗
                        </a>
                      ) : (
                        <span className="rounded-lg border border-[var(--border)]/40 bg-[var(--surface2)]/30 px-1.5 py-1 text-[var(--muted)]">
                          X-Ray -
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-3xs font-bold">
                      <button
                        type="button"
                        onClick={() => onSelectFamilyArch(fam.familyId, row.slug)}
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-[var(--text)] hover:border-[var(--accent)]"
                      >
                        {isEn ? "Diagram" : "구조도"}
                      </button>
                      {onOpenGraph && (
                        <button
                          type="button"
                          onClick={() => onOpenGraph(row.slug)}
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-[var(--text)] hover:border-[var(--accent)]"
                        >
                          {isEn ? "Graph" : "유사도 그래프"}
                        </button>
                      )}
                      <a
                        href={buildMainArkUrl(baseUrl, `#/wb/${encodeURIComponent(row.slug)}`, locale, {
                          explicitLang: true,
                        })}
                        className="rounded-lg bg-[var(--accent)] px-2 py-1 text-[var(--on-accent)]"
                      >
                        {isEn ? "Ark ↗" : "방주 ↗"}
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          {visibleCount < sortedFiltered.length && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                className="min-h-[34px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-4 py-1.5 text-xs font-bold hover:border-[var(--accent)]"
              >
                {isEn
                  ? `Load ${Math.min(PAGE_SIZE, sortedFiltered.length - visibleCount)} More (${visibleCount}/${sortedFiltered.length})`
                  : `${Math.min(PAGE_SIZE, sortedFiltered.length - visibleCount)}종 더 보기 (${visibleCount}/${sortedFiltered.length})`}
              </button>
              <button
                type="button"
                onClick={() => setVisibleCount(sortedFiltered.length)}
                className="min-h-[34px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
              >
                {isEn ? `Expand All (${sortedFiltered.length})` : `전체 ${sortedFiltered.length}종 펼치기`}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
