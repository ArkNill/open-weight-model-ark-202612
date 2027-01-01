import React, { useEffect, useMemo, useRef, useState } from "react";
import { buildAtlasSubpageUrl } from "@core/archAtlas";
import { tMod } from "@core/i18n";
import {
  AUTO_EXPAND_ORG,
  buildOrgSummaries,
  matchesOrgQuery,
  resolveExpandedOrgId,
  resolveNextExpandedOrgOnHashPropChange,
  type OrgKind,
} from "@core/orgs";
import {
  calcNetSelectionPreview,
  fmtGB,
  fmtTB,
  fmtTiB,
  getHwBudget,
} from "@core/presets";
import type { CatalogRow, EvalResult, HwSpec, TaxonomyV3 } from "@core/types";
import { ModBadge } from "@components/Badges";
import { useLocale } from "../i18n";

interface Props {
  allRows: CatalogRow[];
  hw: HwSpec;
  taxonomy: TaxonomyV3;
  evalMap: Map<string, EvalResult>;
  selected: Set<string>;
  selGb: number;
  targetTb: number;
  initialOrgId?: string | null;
  onSelectOrgId?: (orgId: string | null) => void;
  onToggleSelect: (id: string) => void;
  onSelectBatch: (ids: string[]) => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onAddCompare: (row: CatalogRow) => void;
  onOpenInCatalogOrg?: (orgId: string, query?: string) => void;
}

type SortKey = "latest_desc" | "gb_desc" | "count_desc" | "runnable_desc" | "name_asc";

export const OrgsView: React.FC<Props> = ({
  allRows,
  hw,
  evalMap,
  selected,
  selGb,
  targetTb,
  initialOrgId,
  onSelectOrgId,
  onToggleSelect,
  onSelectBatch,
  onOpenWorkbench,
  onAddCompare,
  onOpenInCatalogOrg,
}) => {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const baseUrl = import.meta.env.BASE_URL || "/";
  const budget = getHwBudget(hw, locale);

  const [query, setQuery] = useState("");
  const hfNamespaceCount = useMemo(
    () =>
      new Set(
        allRows
          .map((r) => (r.link_txt.includes("/") ? r.link_txt.split("/")[0].toLowerCase() : ""))
          .filter(Boolean),
      ).size,
    [allRows],
  );
  const [kindFilter, setKindFilter] = useState<"all" | OrgKind>("all");
  const [sortBy, setSortBy] = useState<SortKey>("latest_desc");
  const [expandedOrgId, setExpandedOrgId] = useState<string | null>(() => initialOrgId || AUTO_EXPAND_ORG);
  const prevInitialOrgIdRef = useRef<string | null>(initialOrgId ?? null);
  const pendingLocalOrgIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const nextProp = initialOrgId ?? null;
    const transition = resolveNextExpandedOrgOnHashPropChange(
      prevInitialOrgIdRef.current,
      nextProp,
      pendingLocalOrgIdRef.current,
    );
    prevInitialOrgIdRef.current = nextProp;
    pendingLocalOrgIdRef.current = transition.nextPendingLocal;
    if (transition.shouldUpdate) {
      setExpandedOrgId(transition.nextExpandedOrgId);
    }
  }, [initialOrgId]);

  const evalById = useMemo(() => Object.fromEntries(evalMap.entries()), [evalMap]);
  const orgSummaries = useMemo(
    () => buildOrgSummaries(allRows, evalById, locale),
    [allRows, evalById, locale],
  );

  const totalOrigGb = useMemo(
    () => allRows.reduce((s, r) => s + (r.orig_gb || 0), 0),
    [allRows],
  );

  const filteredOrgs = useMemo(() => {
    const list = orgSummaries.filter((o) => {
      if (kindFilter !== "all" && o.kind !== kindFilter) return false;
      return matchesOrgQuery(o, query);
    });
    const sorted = [...list];
    if (sortBy === "latest_desc") {
      sorted.sort(
        (a, b) =>
          b.latestReleased.localeCompare(a.latestReleased) ||
          b.totalOrigGb - a.totalOrigGb ||
          b.totalCount - a.totalCount,
      );
    } else if (sortBy === "gb_desc") sorted.sort((a, b) => b.totalOrigGb - a.totalOrigGb || b.totalCount - a.totalCount);
    else if (sortBy === "count_desc") sorted.sort((a, b) => b.totalCount - a.totalCount || b.totalOrigGb - a.totalOrigGb);
    else if (sortBy === "runnable_desc") sorted.sort((a, b) => b.runnableOkCount - a.runnableOkCount || b.totalOrigGb - a.totalOrigGb);
    else sorted.sort((a, b) => (isEn ? a.name.localeCompare(b.name) : a.nameKo.localeCompare(b.nameKo, "ko")));
    return sorted;
  }, [orgSummaries, kindFilter, query, sortBy, isEn]);

  const resolvedExpandedOrgId = resolveExpandedOrgId(expandedOrgId, filteredOrgs[0]?.id ?? null);

  const toggleExpand = (orgId: string) => {
    const next = resolvedExpandedOrgId === orgId ? null : orgId;
    setExpandedOrgId(next);
    if (onSelectOrgId && (initialOrgId ?? null) !== next) {
      pendingLocalOrgIdRef.current = next;
    }
    onSelectOrgId?.(next);
  };

  return (
    <div className="space-y-4">
      {/* Header Summary */}
      <section className="ark-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--text)]">
              {isEn
                ? `🏢 Models by Organization / Developer (${orgSummaries.length} Groups · ${allRows.length} Items)`
                : `🏢 개발사 · 회사별 모델 리스트 (${orgSummaries.length}개 그룹 · 총 ${allRows.length}종)`}
            </h2>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {isEn
                ? `Normalized across ${hfNamespaceCount} Hugging Face namespaces (e.g., Qwen+Wan+Tongyi → Alibaba) with raw HF tags preserved. Total Ark: ${fmtTB(totalOrigGb)} TB (OS ≈ ${fmtTiB(totalOrigGb)} TiB).`
                : `HF 네임스페이스 ${hfNamespaceCount}개를 개발사 기준으로 통합(예: Qwen+Wan-AI+Tongyi → 알리바바)하고 원본 계정을 병기했습니다. 전체 방주 ${fmtTB(totalOrigGb)} TB (OS ≈ ${fmtTiB(totalOrigGb)} TiB) · 현재 PC: ${budget.effectiveGpuLabel}.`}
            </p>
          </div>
          <a
            href={buildAtlasSubpageUrl(baseUrl, { tab: "orgs", orgId: resolvedExpandedOrgId || undefined }, locale, {
              explicitLang: true,
            })}
            className="inline-flex min-h-[36px] shrink-0 items-center rounded-xl border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
          >
            {isEn ? "View Companies in Arch Atlas ↗" : "도감에서 회사별 아키텍처 보기 ↗"}
          </a>
        </div>

        {/* Search + Kind + Sort */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isEn
                ? "Search company, HF namespace (Qwen, zai-org...), or model..."
                : "회사명, HF 계정(Qwen, zai-org, dealignai...), 모델명 검색..."
            }
            className="min-h-[36px] min-w-[220px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-1 text-2xs">
            {(
              [
                ["all", isEn ? "All" : "전체"],
                ["lab", isEn ? "Labs / Companies" : "개발사 · 연구소"],
                ["community_deriv", isEn ? "Community Derivatives" : "커뮤니티 파생"],
                ["research_dataset", isEn ? "Datasets / Benchmarks" : "데이터셋 · 벤치마크"],
              ] as ["all" | OrgKind, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                aria-pressed={kindFilter === k}
                className={`min-h-[32px] rounded-lg border px-2.5 py-1 font-bold transition ${
                  kindFilter === k
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            aria-label={isEn ? "Sort organizations" : "회사 정렬"}
            className="min-h-[36px] w-full sm:w-auto min-w-0 max-w-full [contain:paint] focus-visible:outline-2 focus-visible:outline-offset-[-2px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold text-[var(--text)]"
          >
            <option value="latest_desc">{isEn ? "Sort: Latest Release" : "정렬: 최신 출시순"}</option>
            <option value="gb_desc">{isEn ? "Sort: Largest Storage (TB)" : "정렬: 원본 용량 큰순"}</option>
            <option value="count_desc">{isEn ? "Sort: Most Models" : "정렬: 모델 수 많은순"}</option>
            <option value="runnable_desc">{isEn ? "Sort: Most Runnable on My PC" : "정렬: 내 PC 구동 가능순"}</option>
            <option value="name_asc">{isEn ? "Sort: Name (A–Z)" : "정렬: 이름순"}</option>
          </select>
        </div>
      </section>

      {/* Organization Accordion / List */}
      <div className="space-y-2.5">
        {filteredOrgs.map((org) => {
          const isOpen = resolvedExpandedOrgId === org.id;
          const preview = calcNetSelectionPreview(selected, org.rows, selGb, targetTb);
          const allSelected = org.rows.length > 0 && preview.newCount === 0;
          const pctOfArk = totalOrigGb > 0 ? (org.totalOrigGb / totalOrigGb) * 100 : 0;

          return (
            <section
              key={org.id}
              className={`ark-card overflow-hidden rounded-2xl transition ${
                isOpen ? "ring-1 ring-[var(--accent)]/60" : ""
              }`}
            >
              <div className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                <button
                  type="button"
                  onClick={() => toggleExpand(org.id)}
                  aria-expanded={isOpen}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-[var(--text)]">
                      {isEn ? org.name : org.nameKo}
                    </span>
                    <span className="rounded-md bg-[var(--surface2)] px-1.5 py-0.5 font-mono text-3xs font-bold text-[var(--muted)]">
                      {org.totalCount}{isEn ? " items" : "종"}
                    </span>
                    <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-2xs font-extrabold text-[var(--accent)] tabular-nums">
                      {org.totalOrigGb >= 1000 ? `${org.tbText} TB` : `${fmtGB(org.totalOrigGb)} GB`}
                      <span className="ml-1 font-normal text-[var(--muted)]">
                        (≈ {org.tibText} TiB · {pctOfArk.toFixed(1)}%)
                      </span>
                    </span>
                    {org.runnableCount > 0 && (
                      <span className="rounded-md bg-[var(--b-ok-bg)] px-1.5 py-0.5 text-3xs font-bold text-[var(--b-ok-fg)] tabular-nums">
                        {isEn
                          ? `PC fit ${org.runnableOkCount}/${org.runnableCount}`
                          : `내 PC ${org.runnableOkCount}/${org.runnableCount}종`}
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-2xs text-[var(--muted)]">{isEn ? org.descEn : org.descKo}</p>

                  {/* Raw HF namespaces & modalities */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 text-3xs">
                    {org.rawHfOrgs.slice(0, 6).map((hf) => (
                      <span
                        key={hf}
                        className="rounded border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 font-mono text-[var(--muted)]"
                      >
                        @{hf}
                      </span>
                    ))}
                    {org.rawHfOrgs.length > 6 && (
                      <span className="text-[var(--muted)]">+{org.rawHfOrgs.length - 6}</span>
                    )}
                    <span className="mx-0.5 text-[var(--border)]">·</span>
                    {org.modalities.slice(0, 4).map((m) => (
                      <span key={m} className="text-[var(--muted)]">
                        {tMod(m, locale)}
                      </span>
                    ))}
                  </div>
                </button>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectBatch(org.rows.map((r) => r.id))}
                    disabled={allSelected}
                    className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-2xs font-bold tabular-nums transition ${
                      allSelected
                        ? "border-[var(--ok)]/40 bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]"
                        : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                    }`}
                  >
                    {allSelected
                      ? isEn
                        ? "✓ All in Basket"
                        : "✓ 전체 담김"
                      : isEn
                        ? `+ Basket (${preview.newCount} · +${fmtTB(preview.addedGb)} TB)`
                        : `+ 전체 담기 (${preview.newCount}종 · +${fmtTB(preview.addedGb)} TB)`}
                  </button>

                  {org.archFamilyIds.length > 0 && (
                    <a
                      href={buildAtlasSubpageUrl(baseUrl, { tab: "orgs", orgId: org.id }, locale, {
                        explicitLang: true,
                      })}
                      className="inline-flex min-h-[34px] items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                    >
                      {isEn ? `Atlas (${org.archFamilyIds.length} arch) ↗` : `도감 (${org.archFamilyIds.length}계열) ↗`}
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => toggleExpand(org.id)}
                    className="min-h-[34px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-2xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    {isOpen ? (isEn ? "Collapse ▲" : "접기 ▲") : isEn ? "Models ▼" : "모델 목록 ▼"}
                  </button>
                </div>
              </div>

              {/* Expanded Model List */}
              {isOpen && (
                <div className="border-t border-[var(--border)] bg-[var(--surface2)]/30 p-3 sm:p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-2xs text-[var(--muted)]">
                    <span>
                      {isEn
                        ? `Showing ${org.rows.length} entries (latest release first)`
                        : `${org.rows.length}종 (최신 출시순) · 체크박스로 보관함 용량 즉시 계산`}
                    </span>
                    {onOpenInCatalogOrg && (
                      <button
                        type="button"
                        onClick={() => onOpenInCatalogOrg(org.id, org.rawHfOrgs[0])}
                        className="font-bold text-[var(--accent)] hover:underline"
                      >
                        {isEn ? "Filter in Full Catalog →" : "전체 카탈로그에서 필터링 →"}
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="ark-table w-full border-collapse text-left text-xs tabular-nums">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                          <th scope="col" className="w-9 p-2 text-center">✓</th>
                          <th scope="col" className="p-2">{isEn ? "Model / HF Repo" : "모델명 / HF 계정"}</th>
                          <th scope="col" className="p-2">{isEn ? "Modality" : "모달리티"}</th>
                          <th scope="col" className="p-2 text-right">{isEn ? "Original Size" : "원본 용량"}</th>
                          <th scope="col" className="p-2">{isEn ? "My PC Fit & Engine" : "내 PC 판정 · 엔진"}</th>
                          <th scope="col" className="p-2 text-right">{isEn ? "Actions" : "작업"}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]/60">
                        {org.rows.map((r) => {
                          const ev = evalMap.get(r.id);
                          const isSel = selected.has(r.id);
                          return (
                            <tr
                              key={r.id}
                              className={`transition hover:bg-[var(--surface2)]/60 ${
                                isSel ? "bg-[var(--accent-soft)]/30" : ""
                              }`}
                            >
                              <td className="p-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={isSel}
                                  onChange={() => onToggleSelect(r.id)}
                                  aria-label={`${r.model} 선택`}
                                  className="h-4 w-4 accent-[var(--accent)]"
                                />
                              </td>
                              <td className="p-2">
                                <div className="font-bold text-[var(--text)]">{r.model}</div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-3xs text-[var(--muted)]">
                                  <a
                                    href={r.link_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono hover:text-[var(--accent)] hover:underline"
                                  >
                                    {r.link_txt} ↗
                                  </a>
                                  <span>·</span>
                                  <span>{r.prec}</span>
                                </div>
                              </td>
                              <td className="p-2">
                                <ModBadge mod={r.mod} />
                              </td>
                              <td className="p-2 text-right font-mono font-bold">
                                <div>
                                  {r.orig_gb >= 1000 ? `${fmtTB(r.orig_gb)} TB` : `${fmtGB(r.orig_gb)} GB`}
                                </div>
                                {r.orig_gb >= 100 && (
                                  <div className="text-3xs font-normal text-[var(--muted)]">
                                    ≈ {fmtTiB(r.orig_gb)} TiB
                                  </div>
                                )}
                              </td>
                              <td className="p-2">
                                {ev && r.inf?.runnable ? (
                                  <div className="space-y-0.5">
                                    <span
                                      className={`badge ${
                                        ev.status === "full"
                                          ? "b-ok"
                                          : ev.status === "hybrid"
                                            ? "b-warn"
                                            : "b-err"
                                      }`}
                                    >
                                      {ev.badge}
                                    </span>
                                    <div className="text-3xs text-[var(--muted)]">
                                      {ev.quant} · {ev.eng.primary}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-3xs text-[var(--muted)]">
                                    {isEn ? "Non-runnable (Dataset/LoRA)" : "보조/데이터셋"}
                                  </span>
                                )}
                              </td>
                              <td className="p-2 text-right">
                                <div className="flex justify-end gap-1">
                                  {r.inf?.runnable && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => onOpenWorkbench(r)}
                                        className="rounded-lg bg-[var(--accent)] px-2 py-1 text-3xs font-bold text-[var(--on-accent)] hover:opacity-95"
                                      >
                                        {isEn ? "Setup" : "실행 설정"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onAddCompare(r)}
                                        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-3xs font-bold hover:border-[var(--accent)]"
                                      >
                                        {isEn ? "VS" : "비교"}
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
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
