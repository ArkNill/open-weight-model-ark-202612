import React, { useEffect, useMemo, useState } from "react";
import {
  CATEGORY_LABELS,
  PAPER_KIND_LABELS,
  buildMainArkUrl,
  filterAtlasPapers,
  findMatchedModelInFamily,
  getFamilyPaperGuide,
  getFamilyPlainIntro,
  resolveAtlasFamilyForRow,
  selectGuideFamilies,
  type ArchAtlasV1,
  type AtlasCategoryId,
  type AtlasIndexes,
  type AtlasPaperKind,
  type StarterModelScope,
} from "@core/archAtlas";
import type { CatalogRow, Locale } from "@core/types";
import { PaperReaderView, PaperRow } from "./PaperRow";

const PAGE_SIZE = 20;

function fmtModelParams(row: CatalogRow): string {
  const tot = row.inf?.params_b;
  const act = row.inf?.active_b;
  if (!tot) return "";
  const totStr = tot >= 1000 ? `${(tot / 1000).toFixed(2).replace(/\.?0+$/, "")}T` : `${tot}B`;
  if (act && act < tot * 0.9) return `${totStr} (A${act}B)`;
  return totStr;
}

interface Props {
  atlas: ArchAtlasV1;
  indexes: AtlasIndexes;
  taxFamilies: Record<string, { shortTag?: string; name?: string }>;
  locale: Locale;
  baseUrl: string;
  selectedModelFamilyId?: string;
  selectedPaperId?: string;
  selectedPaperPath?: "basics" | "latest" | "all";
  preferredSlug?: string;
  onSelectGuideModel: (familyId: string | undefined, slug?: string) => void;
  onOpenPaper: (
    paperId: string | undefined,
    opts?: { clearModel?: boolean; pathMode?: "basics" | "latest" | "all" },
  ) => void;
  onSelectFamilyArch: (familyId: string, slug?: string) => void;
  onSelectMechanism: (mechId: string) => void;
}

export const PapersSection: React.FC<Props> = ({
  atlas,
  indexes,
  taxFamilies,
  locale,
  baseUrl,
  selectedModelFamilyId,
  selectedPaperId,
  selectedPaperPath,
  preferredSlug,
  onSelectGuideModel,
  onOpenPaper,
  onSelectFamilyArch,
  onSelectMechanism,
}) => {
  const isEn = locale === "en";
  const [subTab, setSubTab] = useState<"guide" | "library">(() =>
    !selectedModelFamilyId && selectedPaperId ? "library" : "guide",
  );
  const [modelScope, setModelScope] = useState<StarterModelScope>("starter");
  const [modelSearch, setModelSearch] = useState("");
  const [pickerExpanded, setPickerExpanded] = useState<boolean>(() => !selectedModelFamilyId);
  const [readingPathMode, setReadingPathMode] = useState<"basics" | "latest" | "all">(
    () => selectedPaperPath || "latest",
  );
  const [showFoundational, setShowFoundational] = useState(false);

  useEffect(() => {
    if (selectedPaperId) {
      setReadingPathMode(selectedPaperPath || "latest");
      if (!selectedModelFamilyId) setSubTab("library");
    } else if (selectedPaperPath) {
      setReadingPathMode(selectedPaperPath);
    }
  }, [selectedPaperId, selectedPaperPath, selectedModelFamilyId]);

  const mappedModelCount = useMemo(() => {
    let n = 0;
    for (const list of indexes.modelsByFamilyId.values()) n += list.length;
    return n;
  }, [indexes]);
  const flagshipCount = useMemo(
    () => atlas.families.filter((f) => f.tier === "flagship").length,
    [atlas.families],
  );

  // Library filters
  const [paperQuery, setPaperQuery] = useState("");
  const [paperCat, setPaperCat] = useState<AtlasCategoryId | "all">("all");
  const [paperKind, setPaperKind] = useState<AtlasPaperKind | "all">("all");
  const [paperYear, setPaperYear] = useState<"all" | "2026" | "2025" | "2024" | "classic">("all");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  // Whenever URL selects a specific model family, collapse the 12-card picker so the guide is immediately above the fold
  useEffect(() => {
    if (selectedModelFamilyId) {
      setSubTab("guide");
      setPickerExpanded(false);
    } else {
      setPickerExpanded(true);
    }
  }, [selectedModelFamilyId]);

  const guideFamilies = useMemo(
    () => selectGuideFamilies(atlas, indexes, { scope: modelScope, query: modelSearch, taxFamilies }),
    [atlas, indexes, modelScope, modelSearch, taxFamilies],
  );

  const activeGuide = useMemo(
    () => (selectedModelFamilyId ? getFamilyPaperGuide(selectedModelFamilyId, indexes) : null),
    [selectedModelFamilyId, indexes],
  );

  const filteredPapers = useMemo(
    () =>
      filterAtlasPapers(atlas.papers, indexes, {
        query: paperQuery,
        category: paperCat,
        kind: paperKind,
        yearBucket: paperYear,
      }),
    [atlas.papers, indexes, paperQuery, paperCat, paperKind, paperYear],
  );

  const activePaper = useMemo(
    () => (selectedPaperId ? indexes.paperById.get(selectedPaperId) || null : null),
    [selectedPaperId, indexes],
  );

  const effectivePathMode: "basics" | "latest" | "all" = activePaper
    ? selectedPaperPath || "latest"
    : readingPathMode;

  const displayedPathPapers = useMemo(() => {
    if (!activeGuide) return [];
    return effectivePathMode === "basics"
      ? activeGuide.readingPaths.fromBasics
      : effectivePathMode === "latest"
        ? activeGuide.readingPaths.latestFirst
        : activeGuide.corePapers;
  }, [activeGuide, effectivePathMode]);

  const nextPaperInList = useMemo(() => {
    if (!activePaper) return null;
    const pool = subTab === "guide" && activeGuide ? displayedPathPapers : filteredPapers;
    const i = pool.findIndex((p) => p.id === activePaper.id);
    if (i >= 0 && i + 1 < pool.length) return pool[i + 1];
    return null;
  }, [activePaper, subTab, activeGuide, displayedPathPapers, filteredPapers]);

  const hasLibraryFilter = Boolean(paperQuery.trim() || paperCat !== "all" || paperKind !== "all" || paperYear !== "all");
  const resetLibraryFilters = () => {
    setPaperQuery("");
    setPaperCat("all");
    setPaperKind("all");
    setPaperYear("all");
    setVisibleLimit(PAGE_SIZE);
  };

  const selectedGuideRow =
    preferredSlug && activeGuide
      ? activeGuide.models.find((m) => m.slug === preferredSlug) || null
      : null;
  const resolvedGuideView = useMemo(
    () =>
      activeGuide
        ? resolveAtlasFamilyForRow(
            activeGuide.family,
            selectedGuideRow,
            locale,
            taxFamilies[activeGuide.family.familyId]?.shortTag,
          )
        : null,
    [activeGuide, selectedGuideRow, locale, taxFamilies],
  );
  const activeWbSlug = selectedGuideRow?.slug || activeGuide?.primaryModel?.slug;

  // Individual Paper Reader View (activates route.paperId cleanly!)
  if (activePaper) {
    return (
      <PaperReaderView
        paper={activePaper}
        locale={locale}
        indexes={indexes}
        taxFamilies={taxFamilies}
        onBack={() => onOpenPaper(undefined)}
        onSelectFamily={(fid) => onSelectFamilyArch(fid)}
        onSelectMechanism={onSelectMechanism}
        onOpenPaper={(pid) => onOpenPaper(pid)}
        nextPaper={nextPaperInList}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Mode Switcher: Model-First Guide vs Full 101-Record Library (Mobile-safe single-column stack) */}
      <div className="ark-card grid grid-cols-1 items-center gap-3 rounded-2xl p-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold leading-snug text-[var(--text)]">
            {isEn ? "Open-Weight Papers & Official References" : "모델별 논문 가이드 · 공식 자료 도서관"}
          </h2>
          <p className="ark-reading mt-1 text-xs text-[var(--muted)]">
            {isEn
              ? `Pick a model you recognize for a step-by-step reading path, or search all ${atlas.papers.length} primary papers & model cards directly.`
              : `아는 오픈웨이트 모델을 고르면 읽기 순서를 안내하고, 전체 ${atlas.papers.length}건(논문·리포트·공식 카드)을 직접 검색할 수도 있습니다.`}
          </p>
        </div>

        <div
          role="tablist"
          aria-label={isEn ? "Papers view mode" : "논문 보기 전환"}
          className="inline-flex w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-1 text-xs font-bold md:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "guide"}
            onClick={() => setSubTab("guide")}
            className={`min-h-[36px] flex-1 rounded-lg px-3.5 py-1.5 transition md:flex-initial ${
              subTab === "guide"
                ? "bg-[var(--accent)] text-[var(--on-accent)] shadow-xs"
                : "text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            {isEn ? "Model Guide" : "모델별 입문 가이드"}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "library"}
            onClick={() => setSubTab("library")}
            className={`min-h-[36px] flex-1 rounded-lg px-3.5 py-1.5 transition md:flex-initial ${
              subTab === "library"
                ? "bg-[var(--accent)] text-[var(--on-accent)] shadow-xs"
                : "text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            {isEn ? `All Sources (${atlas.papers.length})` : `전체 자료 (${atlas.papers.length}건)`}
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* SUB-MODE A: MODEL-FIRST GUIDE                                     */}
      {/* ================================================================= */}
      {subTab === "guide" && (
        <div className="space-y-4">
          {/* Active Model Guide Rendered IMMEDIATELY at Top when a Model is Selected! */}
          {activeGuide && (
            <section className="ark-card space-y-5 rounded-2xl p-4 sm:p-6">
              {/* Compact Active Header + Switch Model Bar */}
              <div className="flex flex-col gap-3 border-b border-[var(--border)] pb-4 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                    <span className="font-bold text-[var(--accent)]">
                      {selectedGuideRow
                        ? isEn
                          ? "Selected Checkpoint Reading Guide"
                          : "선택 모델 논문 가이드"
                        : isEn
                          ? "Architecture Family Reading Guide"
                          : "아키텍처 계열 논문 가이드"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {resolvedGuideView?.shortTag ||
                        taxFamilies[activeGuide.family.familyId]?.shortTag ||
                        activeGuide.family.familyId}
                    </span>
                  </div>
                  <h3 className="mt-1 text-xl font-extrabold text-[var(--text)]">
                    {selectedGuideRow
                      ? selectedGuideRow.model
                      : taxFamilies[activeGuide.family.familyId]?.name ||
                        taxFamilies[activeGuide.family.familyId]?.shortTag ||
                        activeGuide.family.familyId}
                  </h3>
                  {selectedGuideRow ? (
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-3xs text-[var(--muted)]">
                      <span>
                        {isEn ? "Family:" : "소속 계열:"}{" "}
                        <strong className="text-[var(--text)]">
                          {taxFamilies[activeGuide.family.familyId]?.name || activeGuide.family.familyId}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isEn
                          ? "Reading list below covers shared family & background papers."
                          : "아래 논문 목록은 계열 공통·배경 문헌 기준입니다."}
                      </span>
                    </div>
                  ) : (
                    activeGuide.primaryModel && (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-3xs text-[var(--muted)]">
                        <span>
                          {isEn ? "Representative checkpoint:" : "대표 판본:"}{" "}
                          <strong className="text-[var(--text)]">{activeGuide.primaryModel.model}</strong>
                          {activeGuide.models.length > 1
                            ? isEn
                              ? ` (${activeGuide.models.length} models in family)`
                              : ` (계열 전체 ${activeGuide.models.length}종)`
                            : ""}
                        </span>
                      </div>
                    )
                  )}
                  <p className="ark-reading mt-1.5 text-sm text-[var(--text)]">
                    {(resolvedGuideView?.plainIntro || getFamilyPlainIntro(activeGuide.family, locale)).answer}
                  </p>
                  {!resolvedGuideView?.isVariantOverride &&
                    (isEn ? activeGuide.hint?.prePaperNoteEn : activeGuide.hint?.prePaperNoteKo) && (
                      <p className="mt-2 rounded-lg bg-[var(--surface2)] px-3 py-2 text-xs text-[var(--muted)]">
                        {isEn ? activeGuide.hint?.prePaperNoteEn : activeGuide.hint?.prePaperNoteKo}
                      </p>
                    )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPickerExpanded((v) => !v)}
                    className="min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
                  >
                    {pickerExpanded
                      ? isEn
                        ? "Hide Model Picker ▲"
                        : "모델 목록 접기 ▲"
                      : isEn
                        ? "Switch Model ▼"
                        : "다른 모델 고르기 ▼"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectFamilyArch(
                        activeGuide.family.familyId,
                        selectedGuideRow ? selectedGuideRow.slug : undefined,
                      )
                    }
                    className="min-h-[36px] rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                  >
                    {isEn ? "2D Diagram →" : "2D 구조도 보기 →"}
                  </button>
                  {activeWbSlug && (
                    <a
                      href={buildMainArkUrl(baseUrl, `#/wb/${encodeURIComponent(activeWbSlug)}?sub=options`, locale, {
                        explicitLang: true,
                      })}
                      title={selectedGuideRow?.model || activeGuide.primaryModel?.model}
                      className="inline-flex min-h-[36px] items-center rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--on-accent)] hover:opacity-95"
                    >
                      {selectedGuideRow
                        ? isEn
                          ? "Run on My PC ↗"
                          : "방주 실행 설정 ↗"
                        : isEn
                          ? "Run Rep Model ↗"
                          : "대표 판본 실행 설정 ↗"}
                    </a>
                  )}
                </div>
              </div>

              {/* P2 Purpose-Driven Reading Path Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex flex-wrap rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setReadingPathMode("basics")}
                    className={`min-h-[32px] rounded-lg px-3 py-1 transition ${
                      readingPathMode === "basics"
                        ? "bg-[var(--surface)] text-[var(--accent)] shadow-xs"
                        : "text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {isEn ? "Path A · From Basics" : "경로 A · 원리부터 읽기"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReadingPathMode("latest")}
                    className={`min-h-[32px] rounded-lg px-3 py-1 transition ${
                      readingPathMode === "latest"
                        ? "bg-[var(--surface)] text-[var(--accent)] shadow-xs"
                        : "text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {isEn ? "Path B · Latest First" : "경로 B · 최신 변경부터"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReadingPathMode("all")}
                    className={`min-h-[32px] rounded-lg px-3 py-1 transition ${
                      readingPathMode === "all"
                        ? "bg-[var(--surface)] text-[var(--accent)] shadow-xs"
                        : "text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {isEn
                      ? `Core Only (${activeGuide.corePapers.length})`
                      : `모델 핵심만 (${activeGuide.corePapers.length}건)`}
                  </button>
                </div>

                <span className="text-3xs text-[var(--muted)]">
                  {readingPathMode === "basics"
                    ? isEn
                      ? "Recommended editorial order: foundation -> model design"
                      : "편집 추천 순서: 핵심 원리 논문 → 최신 모델 리포트"
                    : readingPathMode === "latest"
                      ? isEn
                        ? "Start from the newest release report, then trace back"
                        : "최신 모델 리포트부터 읽고 필요한 원리로 거슬러 내려가기"
                      : isEn
                        ? "Directly linked core sources for this family"
                        : "이 계열에 직접 지정된 핵심 자료"}
                </span>
              </div>

              {/* Ordered Reading List (Concise 3–5 Items First!) */}
              <ol className="space-y-3">
                {displayedPathPapers.map((p, idx) => (
                  <li key={p.id} className="flex items-start gap-3">
                    <span className="mt-3.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-3xs font-extrabold tabular-nums text-[var(--on-accent)]">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <PaperRow
                        paper={p}
                        locale={locale}
                        indexes={indexes}
                        taxFamilies={taxFamilies}
                        onOpenPaper={(pid) => onOpenPaper(pid, { pathMode: readingPathMode })}
                        onSelectFamily={(fid) => onSelectFamilyArch(fid)}
                      />
                    </div>
                  </li>
                ))}
              </ol>

              {/* Step 2 Foundational Building-Block Papers (Strictly Filtered: No Unrelated Model Reports, Collapsed by Default) */}
              {activeGuide.foundationalPapers.length > 0 && (
                <div className="border-t border-[var(--border)] pt-4">
                  <button
                    type="button"
                    onClick={() => setShowFoundational((v) => !v)}
                    aria-expanded={showFoundational}
                    className="flex w-full items-center justify-between rounded-xl bg-[var(--surface2)] px-4 py-3 text-left text-sm font-extrabold text-[var(--text)] transition hover:bg-[var(--surface2)]/80"
                  >
                    <span>
                      {isEn
                        ? `Foundational Building-Block Papers (${activeGuide.foundationalPapers.length})`
                        : `더 깊이 읽기 · 바탕이 된 원천 기술 논문 (${activeGuide.foundationalPapers.length}건)`}
                    </span>
                    <span className="text-xs font-bold text-[var(--accent)]">
                      {showFoundational ? (isEn ? "Hide ▲" : "접기 ▲") : isEn ? "Expand ▼" : "펼쳐 보기 ▼"}
                    </span>
                  </button>

                  {showFoundational && (
                    <div className="mt-3 space-y-2.5">
                      {activeGuide.foundationalPapers.map((ref) => (
                        <PaperRow
                          key={ref.paper.id}
                          paper={ref.paper}
                          locale={locale}
                          indexes={indexes}
                          taxFamilies={taxFamilies}
                          onOpenPaper={(pid) => onOpenPaper(pid)}
                          onSelectFamily={(fid) => onSelectFamilyArch(fid)}
                          highlightNote={
                            ref.viaMechanisms.length > 0
                              ? `${isEn ? "Connected via:" : "연결 기술:"} ${ref.viaMechanisms.map((m) => m.shortLabel).join(" · ")}`
                              : undefined
                          }
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Model Picker (Full 327-model search, clean 2-badge budget, native sibling buttons!) */}
          {pickerExpanded && (
            <section className="ark-card space-y-4 rounded-2xl p-4 sm:p-5">
              {/* Mobile-safe 1-column stack header (fixes 390px 2-char squeeze!) */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_320px] md:items-end">
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold leading-snug text-[var(--text)]">
                    {isEn ? "Pick a Model to Start Reading" : "알고 있는 모델로 시작하기"}
                  </h3>
                  <p className="ark-reading mt-1 text-xs text-[var(--muted)]">
                    {isEn
                      ? `No need to know terms like MLA or GDN first. Search any of the ${mappedModelCount} catalog models or pick a flagship below.`
                      : `MLA·GDN 같은 용어를 몰라도 괜찮습니다. 카탈로그 ${mappedModelCount}개 모델명 전체를 검색하거나 아래 대표 모델을 선택하세요.`}
                  </p>
                </div>

                <div className="w-full min-w-0">
                  <input
                    type="search"
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                    placeholder={
                      isEn ? "Search any model (Phi-4, DeepSeek, Qwen...)" : "모델명 전체 검색 (Phi-4, DeepSeek, Qwen...)"
                    }
                    aria-label={isEn ? "Search models for paper guide" : "논문 가이드 모델 검색"}
                    className="min-h-[38px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              {/* Scope Filter Pills */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["starter", isEn ? "Top 12 Showcase" : "12월 대표 12선"],
                      ["flagship", isEn ? `Frontier LLM (${flagshipCount})` : `프론티어 LLM (${flagshipCount})`],
                      ["media", isEn ? "Image · Video · Audio" : "이미지·영상·음성"],
                      ["science", isEn ? "OCR · Agent · 3D · Sci" : "OCR·에이전트·3D·과학"],
                      ["all", isEn ? `All ${atlas.families.length}` : `전체 ${atlas.families.length}계열`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setModelScope(id);
                        setModelSearch("");
                      }}
                      className={`min-h-[32px] rounded-lg border px-3 py-1 text-3xs font-bold transition ${
                        modelScope === id && !modelSearch.trim()
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {modelSearch.trim() && (
                  <span className="text-3xs font-semibold text-[var(--accent)]">
                    {isEn
                      ? `Searching all ${atlas.families.length} families · ${guideFamilies.length} matches`
                      : `전체 ${atlas.families.length}계열 검색 중 · ${guideFamilies.length}건 일치`}
                  </span>
                )}
              </div>

              {/* Clean Starter Cards: Plain-Korean 1-line summary, <=2 badges, native buttons */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {guideFamilies.map((f) => {
                  const guide = getFamilyPaperGuide(f.familyId, indexes);
                  if (!guide) return null;
                  const matchedModel = modelSearch.trim()
                    ? findMatchedModelInFamily(f.familyId, modelSearch, indexes)
                    : null;
                  const targetModel = matchedModel || guide.primaryModel;
                  const repName = targetModel?.model || taxFamilies[f.familyId]?.shortTag || f.familyId;
                  const params = targetModel ? fmtModelParams(targetModel) : "";
                  const plain = getFamilyPlainIntro(f, locale);
                  const isActive = selectedModelFamilyId === f.familyId;
                  const relTag = guide.hint ? (isEn ? guide.hint.releaseTagEn : guide.hint.releaseTagKo) : undefined;

                  return (
                    <div
                      key={f.familyId}
                      className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                        isActive
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]/60"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="min-w-0 text-sm font-extrabold leading-snug text-[var(--text)]">
                            {repName}
                          </h4>
                          {relTag && (
                            <span className="shrink-0 rounded-full bg-[var(--b-ok-bg)] px-2 py-0.5 text-3xs font-bold text-[var(--b-ok-fg)]">
                              {relTag}
                            </span>
                          )}
                        </div>

                        {matchedModel && matchedModel.slug !== guide.primaryModel?.slug && (
                          <p className="mt-0.5 text-3xs font-semibold text-[var(--accent)]">
                            {isEn ? `Matched model · ${matchedModel.model}` : `검색 일치 · ${matchedModel.model}`}
                          </p>
                        )}

                        <p className="mt-1 text-3xs text-[var(--muted)]">
                          <span>{taxFamilies[f.familyId]?.shortTag || f.familyId}</span>
                          {params ? (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono">{params}</span>
                            </>
                          ) : null}
                          <span aria-hidden="true"> · </span>
                          <span>
                            {isEn
                              ? `${guide.corePapers.length} core · ${guide.foundationalPapers.length} foundation`
                              : `핵심 ${guide.corePapers.length} · 원천 ${guide.foundationalPapers.length}건`}
                          </span>
                        </p>

                        <p className="ark-reading mt-2 line-clamp-2 text-xs text-[var(--text)]">{plain.answer}</p>
                      </div>

                      {/* Sibling Native Interactive Controls (No Nested <a href> Inside <div role="button">!) */}
                      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-2.5">
                        <button
                          type="button"
                          onClick={() => onSelectGuideModel(f.familyId, targetModel?.slug)}
                          className="min-h-[34px] rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)] transition hover:opacity-95"
                        >
                          {isActive
                            ? isEn
                              ? "Viewing Guide"
                              : "가이드 보는 중"
                            : isEn
                              ? "Open Reading Guide →"
                              : "읽기 가이드 열기 →"}
                        </button>
                        {targetModel && (
                          <a
                            href={buildMainArkUrl(baseUrl, `#/wb/${encodeURIComponent(targetModel.slug)}`, locale, {
                              explicitLang: true,
                            })}
                            className="inline-flex min-h-[34px] items-center rounded-lg border border-[var(--border)] px-2.5 py-1 text-3xs font-bold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          >
                            {isEn ? "Run Setup ↗" : "실행 설정 ↗"}
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {guideFamilies.length === 0 && (
                <div className="rounded-xl bg-[var(--surface2)] p-6 text-center text-sm text-[var(--muted)]">
                  {isEn ? "No matching model found." : "일치하는 모델이 없습니다."}{" "}
                  <button
                    type="button"
                    onClick={() => setModelSearch("")}
                    className="ml-2 font-bold text-[var(--accent)] underline"
                  >
                    {isEn ? "Clear search" : "검색 초기화"}
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-MODE B: FULL 101-RECORD LIBRARY (PAGINATED 20 AT A TIME)      */}
      {/* ================================================================= */}
      {subTab === "library" && (
        <section className="space-y-4">
          <div className="ark-card space-y-3 rounded-2xl p-4">
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
              <input
                type="search"
                value={paperQuery}
                onChange={(e) => {
                  setPaperQuery(e.target.value);
                  setVisibleLimit(PAGE_SIZE);
                }}
                placeholder={
                  isEn
                    ? "Search arXiv ID, title, org, MLA, Engram..."
                    : "arXiv 번호 · 제목 · 기관 · 기술명 검색..."
                }
                aria-label={isEn ? "Search all papers and reports" : "전체 자료 검색"}
                className="min-h-[38px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              />

              <select
                aria-label={isEn ? "Category filter" : "분야 필터"}
                value={paperCat}
                onChange={(e) => {
                  setPaperCat(e.target.value as AtlasCategoryId | "all");
                  setVisibleLimit(PAGE_SIZE);
                }}
                className="min-h-[38px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)]"
              >
                <option value="all">{isEn ? "All Categories" : "전체 분야"}</option>
                {(Object.keys(CATEGORY_LABELS) as AtlasCategoryId[]).map((cid) => (
                  <option key={cid} value={cid}>
                    {isEn ? CATEGORY_LABELS[cid].en : CATEGORY_LABELS[cid].ko}
                  </option>
                ))}
              </select>

              <select
                aria-label={isEn ? "Year filter" : "연도 필터"}
                value={paperYear}
                onChange={(e) => {
                  setPaperYear(e.target.value as typeof paperYear);
                  setVisibleLimit(PAGE_SIZE);
                }}
                className="min-h-[38px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)]"
              >
                <option value="all">{isEn ? "All Years" : "전체 연도"}</option>
                <option value="2026">2026</option>
                <option value="2025">2025</option>
                <option value="2024">2024</option>
                <option value="classic">~2023</option>
              </select>

              <select
                aria-label={isEn ? "Document type filter" : "자료 유형 필터"}
                value={paperKind}
                onChange={(e) => {
                  setPaperKind(e.target.value as AtlasPaperKind | "all");
                  setVisibleLimit(PAGE_SIZE);
                }}
                className="min-h-[38px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)]"
              >
                <option value="all">{isEn ? "All Types" : "전체 유형"}</option>
                {(Object.keys(PAPER_KIND_LABELS) as AtlasPaperKind[]).map((kid) => (
                  <option key={kid} value={kid}>
                    {isEn ? PAPER_KIND_LABELS[kid].en : PAPER_KIND_LABELS[kid].ko}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
              <span>
                {isEn
                  ? `Showing ${Math.min(visibleLimit, filteredPapers.length)} of ${filteredPapers.length} matching records (${atlas.papers.length} total)`
                  : `조건 일치 ${filteredPapers.length}건 중 ${Math.min(visibleLimit, filteredPapers.length)}건 표시 (전체 ${atlas.papers.length}건 · 논문/모델 카드/공식 리포트 포함)`}
              </span>
              {hasLibraryFilter && (
                <button
                  type="button"
                  onClick={resetLibraryFilters}
                  className="font-bold text-[var(--accent)] hover:underline"
                >
                  {isEn ? "Reset Filters" : "필터 초기화"}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            {filteredPapers.slice(0, visibleLimit).map((p) => (
              <PaperRow
                key={p.id}
                paper={p}
                locale={locale}
                indexes={indexes}
                taxFamilies={taxFamilies}
                onOpenPaper={(pid) => onOpenPaper(pid, { clearModel: true })}
                onSelectFamily={(fid) => onSelectFamilyArch(fid)}
              />
            ))}
          </div>

          {filteredPapers.length > visibleLimit && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
                className="min-h-[40px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
              >
                {isEn
                  ? `Show ${Math.min(PAGE_SIZE, filteredPapers.length - visibleLimit)} More`
                  : `${Math.min(PAGE_SIZE, filteredPapers.length - visibleLimit)}건 더 보기`}
              </button>
              <button
                type="button"
                onClick={() => setVisibleLimit(filteredPapers.length)}
                className="min-h-[40px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-4 py-2 text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)]"
              >
                {isEn ? `Show All (${filteredPapers.length})` : `전체 ${filteredPapers.length}건 모두 펼치기`}
              </button>
            </div>
          )}

          {filteredPapers.length === 0 && (
            <div className="ark-card rounded-2xl p-8 text-center text-sm text-[var(--muted)]">
              {isEn ? "No matching papers or reports." : "조건에 맞는 자료가 없습니다."}{" "}
              <button type="button" onClick={resetLibraryFilters} className="ml-2 font-bold text-[var(--accent)] underline">
                {isEn ? "Reset Filters" : "필터 초기화"}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
