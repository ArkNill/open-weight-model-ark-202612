import React, { useMemo, useState } from "react";
import {
  CATEGORY_LABELS,
  getFamilyLatestDate,
  isPartialMechanismOnFamily,
  rowHasMechanism,
  type ArchAtlasV1,
  type AtlasCategoryId,
  type AtlasFamily,
  type AtlasIndexes,
  type AtlasMechanism,
  type FamilyComparison,
} from "@core/archAtlas";
import type { Locale } from "@core/types";
import { PaperRow } from "./PaperRow";

export type MatrixSubMode = "table" | "mechanism" | "diff";

interface Props {
  atlas: ArchAtlasV1;
  indexes: AtlasIndexes;
  taxFamilies: Record<string, { shortTag?: string; name?: string; year?: string }>;
  locale: Locale;
  subMode: MatrixSubMode;
  onChangeSubMode: (mode: MatrixSubMode) => void;
  activeMech: AtlasMechanism | null;
  onSelectMech: (mechId: string) => void;
  compareLeftId: string;
  compareRightId: string;
  familyComparison: FamilyComparison | null;
  onChangeCompare: (leftId: string, rightId: string) => void;
  onSelectFamily: (familyId: string, modelSlug?: string) => void;
  onOpenPaper: (paperId: string) => void;
}

export const MatrixSection: React.FC<Props> = ({
  atlas,
  indexes,
  taxFamilies,
  locale,
  subMode,
  onChangeSubMode,
  activeMech,
  onSelectMech,
  compareLeftId,
  compareRightId,
  familyComparison,
  onChangeCompare,
  onSelectFamily,
  onOpenPaper,
}) => {
  const isEn = locale === "en";
  const [tableCat, setTableCat] = useState<AtlasCategoryId | "all">("all");
  const [tableScope, setTableScope] = useState<"flagship" | "all">("flagship");
  const [mechCat, setMechCat] = useState<AtlasCategoryId | "all">("all");
  const [showAllSharedRelated, setShowAllSharedRelated] = useState(false);

  const visibleMechs = useMemo(() => {
    if (tableCat === "all") return atlas.mechanisms;
    const subset = atlas.mechanisms.filter((m) => m.category === tableCat);
    if (activeMech && !subset.some((m) => m.id === activeMech.id)) {
      return [activeMech, ...subset];
    }
    return subset;
  }, [atlas.mechanisms, tableCat, activeMech]);

  const flagshipCount = useMemo(
    () => atlas.families.filter((f) => f.tier === "flagship").length,
    [atlas.families],
  );

  const tableFamilies: AtlasFamily[] = useMemo(() => {
    const base =
      tableScope === "flagship"
        ? atlas.families.filter((f) => f.tier === "flagship")
        : [...atlas.families];
    return [...base].sort((a, b) =>
      getFamilyLatestDate(b.familyId, indexes).localeCompare(getFamilyLatestDate(a.familyId, indexes)),
    );
  }, [atlas.families, tableScope, indexes]);

  const mechListForDetail = useMemo(() => {
    return mechCat === "all"
      ? atlas.mechanisms
      : atlas.mechanisms.filter((m) => m.category === mechCat);
  }, [atlas.mechanisms, mechCat]);

  const activeMechFamilies = useMemo(() => {
    if (!activeMech) return [];
    return indexes.familiesByMechId.get(activeMech.id) || [];
  }, [activeMech, indexes]);

  const activeMechPapers = useMemo(() => {
    if (!activeMech) return [];
    return activeMech.paperIds
      .map((pid) => indexes.paperById.get(pid))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [activeMech, indexes]);

  return (
    <div className="space-y-4">
      {/* Clean 3-Mode Sub-Navigation (Matrix Table First!) */}
      <div className="ark-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5 sm:px-4">
        <div>
          <h2 className="text-lg font-extrabold text-[var(--text)]">
            {isEn ? "Adopted Mechanisms & Family Comparison" : "차용 기술 매트릭스 · 비교"}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {isEn
              ? `All ${atlas.mechanisms.length} mechanisms across ${atlas.families.length} families — switch between table, mechanism explainer, and 1:1 diff.`
              : `전체 ${atlas.families.length}개 계열과 ${atlas.mechanisms.length}개 핵심 기술을 표·기술 해설·1:1 차이 비교로 나눠 봅니다.`}
          </p>
        </div>

        <div
          role="tablist"
          aria-label={isEn ? "Matrix views" : "매트릭스 보기 전환"}
          className="inline-flex flex-wrap rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-1 text-xs font-bold"
        >
          {(
            [
              ["table", isEn ? `Matrix Table (${atlas.mechanisms.length})` : `매트릭스 표 (${atlas.mechanisms.length})`],
              ["mechanism", isEn ? "Mechanism Guide" : "기술별 해설"],
              ["diff", isEn ? "1:1 Family Diff" : "패밀리 1:1 비교"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subMode === id}
              onClick={() => onChangeSubMode(id)}
              className={`min-h-[34px] rounded-lg px-3 py-1.5 transition ${
                subMode === id
                  ? "bg-[var(--accent)] text-[var(--on-accent)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* MODE 1: FULL MATRIX TABLE (ALL 24 MECHANISMS — ZERO SILENT.slice(0,15) TRUNCATION) */}
      {subMode === "table" && (
        <section className="ark-card min-w-0 overflow-hidden rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTableCat("all")}
                className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-3xs font-bold ${
                  tableCat === "all"
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)]"
                }`}
              >
                {isEn ? `All ${atlas.mechanisms.length}` : `전체 기술 ${atlas.mechanisms.length}`}
              </button>
              {(Object.keys(CATEGORY_LABELS) as AtlasCategoryId[]).map((cid) => (
                <button
                  key={cid}
                  type="button"
                  onClick={() => setTableCat(cid)}
                  className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-3xs font-semibold ${
                    tableCat === cid
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                  }`}
                >
                  {isEn ? CATEGORY_LABELS[cid].en : CATEGORY_LABELS[cid].ko}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-0.5 text-3xs font-bold">
              <button
                type="button"
                onClick={() => setTableScope("flagship")}
                className={`rounded-md px-2.5 py-1 ${
                  tableScope === "flagship"
                    ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                    : "text-[var(--muted)]"
                }`}
              >
                {isEn ? `Flagship (${flagshipCount})` : `주력 LLM·VLM (${flagshipCount})`}
              </button>
              <button
                type="button"
                onClick={() => setTableScope("all")}
                className={`rounded-md px-2.5 py-1 ${
                  tableScope === "all"
                    ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                    : "text-[var(--muted)]"
                }`}
              >
                {isEn ? `All (${atlas.families.length})` : `전체 (${atlas.families.length})`}
              </button>
            </div>
          </div>

          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-3xs text-[var(--muted)]">
            <span>
              {isEn
                ? `Showing ${tableFamilies.length} families × ${visibleMechs.length} mechanisms. Click a family row for its 2D diagram, or a column header for its mechanism guide.`
                : `현재 ${tableFamilies.length}개 계열 × ${visibleMechs.length}개 기술 표시 중. 행을 누르면 2D 구조도, 열 제목을 누르면 해당 기술 해설로 이동합니다.`}
            </span>
            <span className="inline-flex items-center gap-2 font-semibold text-[var(--text)]/80">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--accent)]" aria-hidden="true" />
                {isEn ? "Family-wide" : "계열 공통"}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-[var(--accent)] bg-[var(--accent-soft)]" aria-hidden="true" />
                {isEn ? "Selected variants (model-level filter)" : "일부 판본 채택 (모델 단위 필터 반영)"}
              </span>
            </span>
          </p>

          <div className="mt-3 max-h-[70vh] overflow-auto rounded-xl border border-[var(--border)]">
            <table className="ark-table w-full border-collapse text-left text-2xs">
              <thead className="sticky top-0 z-20 bg-[var(--surface2)]">
                <tr className="border-b border-[var(--border)]">
                  <th
                    scope="col"
                    className="sticky left-0 z-30 min-w-[180px] border-r border-[var(--border)] bg-[var(--surface2)] px-3 py-2.5 font-extrabold text-[var(--text)]"
                  >
                    {isEn ? "Family / Rep. Model" : "계열 · 대표 모델"}
                  </th>
                  {visibleMechs.map((m) => (
                    <th key={m.id} scope="col" className="px-2 py-2 text-center font-bold">
                      <button
                        type="button"
                        onClick={() => onSelectMech(m.id)}
                        className={`whitespace-nowrap rounded-md px-2 py-1 transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] ${
                          activeMech?.id === m.id ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--text)]"
                        }`}
                      >
                        {m.shortLabel}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableFamilies.map((f) => {
                  const tf = taxFamilies[f.familyId];
                  const rep = indexes.modelsByFamilyId.get(f.familyId)?.[0];
                  const mSet = new Set(f.mechanismIds);
                  return (
                    <tr key={f.familyId} className="border-b border-[var(--border)]/60 hover:bg-[var(--surface2)]/70">
                      <th
                        scope="row"
                        className="sticky left-0 z-10 border-r border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left font-bold"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectFamily(f.familyId)}
                          className="block max-w-[200px] truncate text-left text-[var(--accent)] hover:underline"
                          title={tf?.name || tf?.shortTag || f.familyId}
                        >
                          {tf?.name || tf?.shortTag || f.familyId}
                        </button>
                        {rep ? (
                          <button
                            type="button"
                            onClick={() => onSelectFamily(f.familyId, rep.slug)}
                            className="block max-w-[200px] truncate text-left text-3xs font-normal text-[var(--muted)] hover:text-[var(--accent)] hover:underline"
                            title={isEn ? `Inspect checkpoint: ${rep.model}` : `대표 판본 보기: ${rep.model}`}
                          >
                            {isEn ? "Rep:" : "대표:"} {rep.model}
                          </button>
                        ) : (
                          <span className="block max-w-[200px] truncate text-3xs font-normal text-[var(--muted)]">
                            {tf?.shortTag || f.familyId}
                          </span>
                        )}
                      </th>
                      {visibleMechs.map((m) => {
                        const has = mSet.has(m.id);
                        const famModels = indexes.modelsByFamilyId.get(f.familyId);
                        const isPartial = has && isPartialMechanismOnFamily(f, m.id, famModels);
                        return (
                          <td key={m.id} className="px-2 py-2 text-center">
                            {isPartial ? (
                              <span
                                role="img"
                                aria-label={isEn ? "Selected variants only" : "일부 판본 채택"}
                                className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[var(--accent)] bg-[var(--accent-soft)] align-middle"
                                title={
                                  isEn
                                    ? `${tf?.shortTag}: Selected variants only (${m.shortLabel} — see model-level filter)`
                                    : `${tf?.shortTag}: 일부 판본 채택 (${m.shortLabel} — 모델 단위 필터 참조)`
                                }
                              />
                            ) : has ? (
                              <span
                                role="img"
                                aria-label={isEn ? "Recorded" : "채택 기록 있음"}
                                className="inline-block h-3.5 w-3.5 rounded-full bg-[var(--accent)] align-middle"
                                title={
                                  isEn
                                    ? `${tf?.shortTag}: Recorded (${m.shortLabel})`
                                    : `${tf?.shortTag}: 채택 기록 있음 (${m.shortLabel})`
                                }
                              />
                            ) : (
                              <span
                                role="img"
                                aria-label={isEn ? "Not recorded" : "기록 없음"}
                                className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--border)] align-middle"
                                title={isEn ? "Not recorded" : "기록 없음"}
                              />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* MODE 2: MECHANISM EXPLAINER (Clean Master-Detail, No 57-Pill Soup) */}
      {subMode === "mechanism" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[270px_minmax(0,1fr)]">
          <aside className="ark-card rounded-2xl p-3">
            <div className="mb-2 flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setMechCat("all")}
                className={`rounded-md px-2 py-1 text-3xs font-bold ${
                  mechCat === "all"
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                {isEn ? `All (${atlas.mechanisms.length})` : `전체 (${atlas.mechanisms.length})`}
              </button>
              {(Object.keys(CATEGORY_LABELS) as AtlasCategoryId[]).map((cid) => (
                <button
                  key={cid}
                  type="button"
                  onClick={() => setMechCat(cid)}
                  className={`rounded-md px-2 py-1 text-3xs font-semibold ${
                    mechCat === cid
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {(isEn ? CATEGORY_LABELS[cid].en : CATEGORY_LABELS[cid].ko).split("·")[0].trim()}
                </button>
              ))}
            </div>

            <div className="max-h-[58vh] space-y-1 overflow-y-auto pr-0.5">
              {mechListForDetail.map((m) => {
                const active = activeMech?.id === m.id;
                const count = (indexes.familiesByMechId.get(m.id) || []).length;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMech(m.id)}
                    aria-pressed={active}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-bold transition ${
                      active
                        ? "bg-[var(--accent)] text-[var(--on-accent)]"
                        : "text-[var(--text)] hover:bg-[var(--surface2)]"
                    }`}
                  >
                    <span className="truncate">{m.shortLabel}</span>
                    <span className={`ml-2 shrink-0 font-mono text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          {activeMech && (
            <section className="ark-card space-y-5 rounded-2xl p-5">
              <div>
                <p className="text-xs font-semibold text-[var(--accent)]">
                  {isEn ? CATEGORY_LABELS[activeMech.category].en : CATEGORY_LABELS[activeMech.category].ko}
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono">{activeMech.complexity}</span>
                </p>
                <h3 className="mt-1 text-xl font-extrabold text-[var(--text)]">
                  {isEn ? activeMech.nameEn : activeMech.nameKo}
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl bg-[var(--surface2)] p-4">
                  <div className="text-xs font-extrabold text-[var(--accent)]">
                    {isEn ? "How It Works" : "핵심 동작 원리"}
                  </div>
                  <p className="ark-reading mt-1.5 text-sm text-[var(--text)]">
                    {isEn ? activeMech.summaryEn : activeMech.summaryKo}
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-4">
                  <div className="text-xs font-extrabold text-[var(--ok)]">
                    {isEn ? "Why Open-Weight Models Adopt It" : "오픈웨이트 채택 이유"}
                  </div>
                  <p className="ark-reading mt-1.5 text-sm text-[var(--text)]">
                    {isEn ? activeMech.whyAdoptedEn : activeMech.whyAdoptedKo}
                  </p>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-extrabold text-[var(--muted)]">
                  {isEn
                    ? `Families Recording This Mechanism (${activeMechFamilies.length})`
                    : `이 기술이 기록된 오픈웨이트 계열 (${activeMechFamilies.length}개)`}
                </h4>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeMechFamilies.map((f) => {
                    const famModels = indexes.modelsByFamilyId.get(f.familyId) || [];
                    const isPartial = isPartialMechanismOnFamily(f, activeMech.id, famModels);
                    const matchedModels = isPartial
                      ? famModels.filter((r) => rowHasMechanism(r, f, activeMech.id))
                      : famModels;
                    const displayLabel = isPartial
                      ? matchedModels.length === 1
                        ? matchedModels[0].model
                        : matchedModels.length > 1
                          ? isEn
                            ? `${matchedModels[0].model} +${matchedModels.length - 1} more`
                            : `${matchedModels[0].model} 외 ${matchedModels.length - 1}종`
                          : taxFamilies[f.familyId]?.shortTag || f.familyId
                      : taxFamilies[f.familyId]?.shortTag || taxFamilies[f.familyId]?.name || f.familyId;
                    const famScopeTitle = isPartial
                      ? isEn
                        ? `Family: ${taxFamilies[f.familyId]?.name || f.familyId} (${matchedModels.length}/${famModels.length} matching variants)`
                        : `소속 계열: ${taxFamilies[f.familyId]?.name || f.familyId} (일치 판본 ${matchedModels.length}/${famModels.length}종)`
                      : taxFamilies[f.familyId]?.name || f.familyId;
                    return (
                      <button
                        key={f.familyId}
                        type="button"
                        title={famScopeTitle}
                        onClick={() => onSelectFamily(f.familyId, isPartial ? matchedModels[0]?.slug : undefined)}
                        className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)] ${
                          isPartial
                            ? "border-dashed border-[var(--accent)]/60 bg-[var(--accent-soft)]/40"
                            : "border-[var(--border)] bg-[var(--surface2)]"
                        }`}
                      >
                        {displayLabel}
                        {isPartial
                          ? isEn
                            ? ` (partial · ${matchedModels.length}/${famModels.length})`
                            : ` (일부 · ${matchedModels.length}/${famModels.length}종)`
                          : ""}{" "}
                        →
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeMechPapers.length > 0 && (
                <div className="space-y-2.5 border-t border-[var(--border)] pt-4">
                  <h4 className="text-sm font-extrabold text-[var(--text)]">
                    {isEn
                      ? `Related Primary Sources (${activeMechPapers.length})`
                      : `관련 1차 자료 (${activeMechPapers.length}건)`}
                  </h4>
                  <div className="space-y-2.5">
                    {activeMechPapers.map((p) => (
                      <PaperRow
                        key={p.id}
                        paper={p}
                        locale={locale}
                        indexes={indexes}
                        taxFamilies={taxFamilies}
                        onOpenPaper={onOpenPaper}
                        onSelectFamily={onSelectFamily}
                      />
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* MODE 3: 1:1 FAMILY DIFF (Differences First, Honest Shared-Source Provenance) */}
      {subMode === "diff" && familyComparison && (
        <section className="ark-card space-y-5 rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-extrabold text-[var(--text)]">
              {isEn ? "1:1 Architecture Comparison (Differences First)" : "2개 계열 아키텍처 1:1 비교 (차이점 우선)"}
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label={isEn ? "Left family" : "왼쪽 비교 계열"}
                value={compareLeftId}
                onChange={(e) => onChangeCompare(e.target.value, compareRightId)}
                className="min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-bold text-[var(--text)]"
              >
                {atlas.families.map((f) => (
                  <option key={f.familyId} value={f.familyId}>
                    {taxFamilies[f.familyId]?.shortTag || f.familyId}
                  </option>
                ))}
              </select>
              <span className="font-extrabold text-[var(--muted)]">vs</span>
              <select
                aria-label={isEn ? "Right family" : "오른쪽 비교 계열"}
                value={compareRightId}
                onChange={(e) => onChangeCompare(compareLeftId, e.target.value)}
                className="min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-bold text-[var(--text)]"
              >
                {atlas.families.map((f) => (
                  <option key={f.familyId} value={f.familyId}>
                    {taxFamilies[f.familyId]?.shortTag || f.familyId}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Side-by-Side Differences First */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {(
              [
                [familyComparison.left, familyComparison.leftOnlyMechanisms],
                [familyComparison.right, familyComparison.rightOnlyMechanisms],
              ] as const
            ).map(([fam, uniqueMechs]) => {
              const tf = taxFamilies[fam.familyId];
              const rep = indexes.modelsByFamilyId.get(fam.familyId)?.[0];
              return (
                <div key={fam.familyId} className="rounded-xl bg-[var(--surface2)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <button
                        type="button"
                        onClick={() => onSelectFamily(fam.familyId)}
                        className="text-left text-base font-extrabold text-[var(--accent)] hover:underline"
                      >
                        {tf?.name || tf?.shortTag || fam.familyId} ↗
                      </button>
                      {rep ? (
                        <button
                          type="button"
                          onClick={() => onSelectFamily(fam.familyId, rep.slug)}
                          className="block text-left text-3xs text-[var(--muted)] hover:text-[var(--accent)] hover:underline"
                        >
                          {isEn ? "Rep:" : "대표:"} {rep.model}
                        </button>
                      ) : (
                        <div className="text-3xs text-[var(--muted)]">{tf?.shortTag || fam.familyId}</div>
                      )}
                    </div>
                    <span className="font-mono text-3xs font-bold text-[var(--muted)]">
                      {indexes.paperById.get(fam.paperIds[0])?.year || ""}
                    </span>
                  </div>

                  {/* Unique Mechanisms Highlighted First */}
                  <div className="mt-3">
                    <div className="text-3xs font-extrabold text-[var(--text)]">
                      {isEn ? "Unique to This Family" : "이 계열만의 고유 기술"}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {uniqueMechs.length > 0 ? (
                        uniqueMechs.map((m) => {
                          const isPartial = isPartialMechanismOnFamily(
                            fam,
                            m.id,
                            indexes.modelsByFamilyId.get(fam.familyId),
                          );
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => onSelectMech(m.id)}
                              className={`rounded-md px-2 py-0.5 text-3xs font-bold hover:underline ${
                                isPartial
                                  ? "border border-dashed border-[var(--accent)]/60 bg-[var(--accent-soft)]/60 text-[var(--accent)]"
                                  : "bg-[var(--b-custom-bg)] text-[var(--b-custom-fg)]"
                              }`}
                            >
                              {m.shortLabel}
                              {isPartial ? (isEn ? " (partial)" : " (일부)") : ""}
                            </button>
                          );
                        })
                      ) : (
                        <span className="text-3xs text-[var(--muted)]">
                          {isEn ? "None (all shared)" : "고유 기술 없음"}
                        </span>
                      )}
                    </div>
                  </div>

                  <dl className="mt-3 space-y-1.5 border-t border-[var(--border)]/70 pt-3 text-xs">
                    <div>
                      <dt className="inline font-bold text-[var(--muted)]">{isEn ? "Attention: " : "어텐션: "}</dt>
                      <dd className="inline text-[var(--text)]">{fam.specs.attnPattern}</dd>
                    </div>
                    <div>
                      <dt className="inline font-bold text-[var(--muted)]">{isEn ? "FFN/MoE: " : "FFN/MoE: "}</dt>
                      <dd className="inline text-[var(--text)]">{fam.specs.ffnPattern}</dd>
                    </div>
                    <div>
                      <dt className="inline font-bold text-[var(--muted)]">{isEn ? "KV / Memory: " : "KV·메모리: "}</dt>
                      <dd className="inline text-[var(--text)]">{fam.specs.kvTrait}</dd>
                    </div>
                    <div>
                      <dt className="inline font-bold text-[var(--muted)]">{isEn ? "Position: " : "위치 인코딩: "}</dt>
                      <dd className="inline text-[var(--text)]">{fam.specs.posEncoding}</dd>
                    </div>
                  </dl>
                </div>
              );
            })}
          </div>

          {/* Shared Mechanisms & Honest Provenance Split */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-[var(--border)] p-4">
              <h4 className="text-xs font-extrabold text-[var(--text)]">
                {isEn
                  ? `Shared Mechanisms (${familyComparison.sharedMechanisms.length})`
                  : `공통 기술 (${familyComparison.sharedMechanisms.length}개)`}
              </h4>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {familyComparison.sharedMechanisms.map((m) => {
                  const partialLeft = isPartialMechanismOnFamily(
                    familyComparison.left,
                    m.id,
                    indexes.modelsByFamilyId.get(familyComparison.left.familyId),
                  );
                  const partialRight = isPartialMechanismOnFamily(
                    familyComparison.right,
                    m.id,
                    indexes.modelsByFamilyId.get(familyComparison.right.familyId),
                  );
                  const isAnyPartial = partialLeft || partialRight;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onSelectMech(m.id)}
                      className={`rounded-md px-2.5 py-1 text-3xs font-bold hover:underline ${
                        isAnyPartial
                          ? "border border-dashed border-[var(--accent)]/60 bg-[var(--accent-soft)]/60 text-[var(--accent)]"
                          : "bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]"
                      }`}
                    >
                      {m.shortLabel}
                      {isAnyPartial ? (isEn ? " (partial)" : " (일부)") : ""}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border)] p-4">
              <h4 className="text-xs font-extrabold text-[var(--text)]">
                {isEn
                  ? `Shared Foundational Sources (${familyComparison.sharedFoundationalPapers.length})`
                  : `공통 기반 원천 자료 (${familyComparison.sharedFoundationalPapers.length}건)`}
              </h4>
              <p className="mt-0.5 text-3xs text-[var(--muted)]">
                {isEn
                  ? `Direct family core overlap: ${familyComparison.sharedCorePapers.length} · Mechanism-linked total: ${familyComparison.sharedPapers.length} (not a citation graph)`
                  : `직접 핵심 자료 교집합 ${familyComparison.sharedCorePapers.length}건 · 공통 기술 경유 연관 자료 ${familyComparison.sharedPapers.length}건 (실제 참고문헌 인용과 구분)`}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(showAllSharedRelated
                  ? familyComparison.sharedFoundationalPapers
                  : familyComparison.sharedFoundationalPapers.slice(0, 8)
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onOpenPaper(p.id)}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-3xs font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
                  >
                    {p.shortTitle}
                  </button>
                ))}
                {familyComparison.sharedFoundationalPapers.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSharedRelated((v) => !v)}
                    className="rounded-md px-2 py-0.5 text-3xs font-bold text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    {showAllSharedRelated
                      ? isEn
                        ? "Show less"
                        : "접기"
                      : isEn
                        ? `+${familyComparison.sharedFoundationalPapers.length - 8} more`
                        : `+${familyComparison.sharedFoundationalPapers.length - 8}건 더 보기`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
