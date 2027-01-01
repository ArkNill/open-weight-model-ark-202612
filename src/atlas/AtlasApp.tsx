import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  GROUP_LABELS,
  buildAtlasFamilyMarkdown,
  buildAtlasHash,
  buildAtlasIndexes,
  buildMainArkUrl,
  compareAtlasFamilies,
  findMatchedModelInFamily,
  getFamilyLatestDate,
  getFamilyPaperGuide,
  getNodePapersSplit,
  loadArchAtlasData,
  matchesFamilySearch,
  parseAtlasHash,
  resolveAtlasFamilyForRow,
  type ArchAtlasV1,
  type AtlasFamily,
  type AtlasFamilyGroup,
  type AtlasModelSourceMeta,
  type AtlasRouteState,
} from "@core/archAtlas";
import { loadArkData } from "@core/dataLoader";
import {
  buildXrayStatusMap,
  buildShareablePageUrl,
  resolveAtlasCrossLinks,
  type XrayIndexLoadState,
} from "@core/navLinks";
import { loadXrayIndex, type XrayIndexModel } from "@core/xray";
import { APP_VERSION } from "@core/i18n";
import type { CatalogRow, CatalogV3, TaxonomyV3 } from "@core/types";
import { ArkTopChrome, type ChromeSectionItem } from "@components/ArkTopChrome";
import { consumeThemeQueryParam, safeGetTheme, safeSetTheme } from "../display/storage";
import {
  bumpClipboardReq,
  claimClipboardReq,
  createThrottledHashReplacer,
  isLatestClipboardReq,
  subscribeClipboardReq,
} from "@core/urlHistory";
import { useLocale } from "../i18n";
import { MatrixSection, type MatrixSubMode } from "./MatrixSection";
import { ModelsSection } from "./ModelsSection";
import { OrgsSection } from "./OrgsSection";

const StructureGraphSection = React.lazy(() => import("./StructureGraphSection"));
import { PaperRow } from "./PaperRow";
import { PapersSection } from "./PapersSection";
import { RoadmapSection } from "./RoadmapSection";
import { TopologySvg } from "./TopologySvg";

const STORAGE_THEME = "open_weight_ark_theme_v1";
const DEFAULT_FAMILY_ID = "deepseek_v4_mla_dsa";

function getPreferredScrollBehavior(): ScrollBehavior {
  return "auto";
}

export const AtlasApp: React.FC = () => {
  const { locale, setLocale } = useLocale();
  const isEn = locale === "en";
  const baseUrl = import.meta.env.BASE_URL || "/";

  const [theme, setTheme] = useState<"dark" | "light">(() => safeGetTheme(STORAGE_THEME));
  const [displayOpen, setDisplayOpen] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [shareFallbackUrl, setShareFallbackUrl] = useState<string | null>(null);
  const shareTimerRef = useRef<number | null>(null);

  const [atlas, setAtlas] = useState<ArchAtlasV1 | null>(null);
  const [arkData, setArkData] = useState<{ catalog: CatalogV3; taxonomy: TaxonomyV3; allRows: CatalogRow[] } | null>(null);
  const [xrayStatusMap, setXrayStatusMap] = useState<Map<string, "ok" | "skipped"> | null>(null);
  const [xrayBySlug, setXrayBySlug] = useState<Map<string, XrayIndexModel>>(new Map());
  const [xrayLoadState, setXrayLoadState] = useState<XrayIndexLoadState>("loading");
  const [error, setError] = useState<string | null>(null);

  const [route, setRoute] = useState<AtlasRouteState>(() => parseAtlasHash(window.location.hash));
  const [matrixSubMode, setMatrixSubMode] = useState<MatrixSubMode>(() => {
    const init = parseAtlasHash(window.location.hash);
    if (init.compareLeft && init.compareRight) return "diff";
    if (init.mechanismId) return "mechanism";
    return "table";
  });

  // #/arch controls
  const [famSearch, setFamSearch] = useState("");
  const [famGroupFilter, setFamGroupFilter] = useState<AtlasFamilyGroup | "all">("all");
  const [mobileFamilyDrawerOpen, setMobileFamilyDrawerOpen] = useState(false);
  const [showSpecsDrawer, setShowSpecsDrawer] = useState(false);
  const [showBgNodePapers, setShowBgNodePapers] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [mdFallbackText, setMdFallbackText] = useState<string | null>(null);

  const sidebarContainerRef = useRef<HTMLElement | null>(null);
  const sidebarActiveRef = useRef<HTMLButtonElement | null>(null);
  const sidebarSearchRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);
  const mainHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const copyMdReqIdRef = useRef(0);
  const copiedMdTimerRef = useRef<number | null>(null);
  const shareReqIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const unsub = subscribeClipboardReq((seq) => {
      if (seq !== shareReqIdRef.current) setShareFallbackUrl(null);
      if (seq !== copyMdReqIdRef.current) setMdFallbackText(null);
    });
    return () => {
      unsub();
      mountedRef.current = false;
      if (isLatestClipboardReq(shareReqIdRef.current) || isLatestClipboardReq(copyMdReqIdRef.current)) {
        bumpClipboardReq();
      }
      shareReqIdRef.current = 0;
      copyMdReqIdRef.current = 0;
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      if (copiedMdTimerRef.current !== null) window.clearTimeout(copiedMdTimerRef.current);
    };
  }, []);

  const flashShareStatus = useCallback((msg: string) => {
    if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    setShareStatus(msg);
    shareTimerRef.current = window.setTimeout(() => {
      setShareStatus(null);
      shareTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    safeSetTheme(STORAGE_THEME, theme);
    consumeThemeQueryParam();
  }, [theme]);

  useEffect(() => {
    let alive = true;
    Promise.all([loadArchAtlasData(), loadArkData(locale)])
      .then(([atlasJson, arkLoaded]) => {
        if (!alive) return;
        const allRows: CatalogRow[] = arkLoaded.catalog.sheets.flatMap((s) =>
          s.rows.map((r) => ({ ...r, sheetKey: s.key, sheetLabel: s.label })),
        );
        setAtlas(atlasJson);
        setArkData({ ...arkLoaded, allRows });
      })
      .catch((e) => {
        if (!alive) return;
        setError(String(e instanceof Error ? e.message : e));
      });
    void loadXrayIndex()
      .then((idx) => {
        if (alive) {
          setXrayStatusMap(buildXrayStatusMap(idx.models));
          setXrayBySlug(new Map(idx.models.map((m) => [m.slug, m])));
          setXrayLoadState("loaded");
        }
      })
      .catch(() => {
        if (alive) setXrayLoadState("error");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onNav = () => {
      hashReplacerRef.current?.cancel();
      const next = parseAtlasHash(window.location.hash);
      setRoute((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      setMdFallbackText(null);
      if (next.tab === "matrix") {
        if (next.compareLeft && next.compareRight) setMatrixSubMode("diff");
        else if (next.mechanismId) setMatrixSubMode("mechanism");
        else setMatrixSubMode("table");
      }
    };
    window.addEventListener("hashchange", onNav);
    window.addEventListener("popstate", onNav);
    return () => {
      window.removeEventListener("hashchange", onNav);
      window.removeEventListener("popstate", onNav);
    };
  }, []);

  // Dismiss stale manual share URL and invalidate pending share clipboard callbacks when locale or route changes
  useEffect(() => {
    if (isLatestClipboardReq(shareReqIdRef.current)) bumpClipboardReq();
    shareReqIdRef.current = 0;
    setShareFallbackUrl(null);
  }, [locale, route]);

  const hashReplacerRef = useRef<ReturnType<typeof createThrottledHashReplacer> | null>(null);
  if (!hashReplacerRef.current) {
    hashReplacerRef.current = createThrottledHashReplacer({ minIntervalMs: 120 });
  }
  useEffect(() => () => hashReplacerRef.current?.cancel(), []);

  const navigate = useCallback((next: AtlasRouteState, replace = false) => {
    setRoute(next);
    const hash = buildAtlasHash(next);
    if (replace) {
      hashReplacerRef.current?.replace(hash);
    } else {
      hashReplacerRef.current?.cancel();
      if (window.location.hash !== hash) {
        window.location.hash = hash;
      }
    }
  }, []);

  const indexes = useMemo(() => {
    if (!atlas || !arkData) return null;
    return buildAtlasIndexes(atlas, arkData.allRows);
  }, [atlas, arkData]);

  const taxFamilies = useMemo(() => arkData?.taxonomy.archFamilies || {}, [arkData]);

  const activeFamily: AtlasFamily | null = useMemo(() => {
    if (!atlas || !indexes) return null;
    if (route.familyId && indexes.familyById.has(route.familyId)) {
      return indexes.familyById.get(route.familyId)!;
    }
    return indexes.familyById.get(DEFAULT_FAMILY_ID) || atlas.families[0] || null;
  }, [atlas, indexes, route.familyId]);

  const activeTaxFam = activeFamily ? taxFamilies[activeFamily.familyId] : undefined;
  const activeModels = useMemo(
    () => (activeFamily && indexes ? indexes.modelsByFamilyId.get(activeFamily.familyId) || [] : []),
    [activeFamily, indexes],
  );
  const selectedRow = useMemo(
    () => (route.modelSlug ? activeModels.find((m) => m.slug === route.modelSlug) || null : null),
    [activeModels, route.modelSlug],
  );
  const primaryModel = selectedRow || activeModels[0] || null;
  // Only scope family mechanisms/specs/diagram to a specific row when user explicitly opened a model slug!
  const resolvedAtlasView = useMemo(
    () =>
      activeFamily
        ? resolveAtlasFamilyForRow(activeFamily, selectedRow, locale, activeTaxFam?.shortTag)
        : null,
    [activeFamily, selectedRow, locale, activeTaxFam?.shortTag],
  );
  const displayFamily: AtlasFamily | null = resolvedAtlasView?.family || activeFamily;

  const activeNodeId: string = useMemo(() => {
    if (!displayFamily) return "";
    if (route.nodeId && displayFamily.diagram.nodes.some((n) => n.id === route.nodeId)) {
      return route.nodeId;
    }
    const preferred =
      displayFamily.diagram.nodes.find((n) => n.mechanismId && (n.paperIds?.length || 0) > 0) ||
      displayFamily.diagram.nodes[1] ||
      displayFamily.diagram.nodes[0];
    return preferred?.id || "";
  }, [displayFamily, route.nodeId]);

  const activeNode = useMemo(
    () => displayFamily?.diagram.nodes.find((n) => n.id === activeNodeId) || null,
    [displayFamily, activeNodeId],
  );

  // Scroll ONLY the sidebar container so the main window never shifts off scrollY=0 on load
  useEffect(() => {
    if (route.tab !== "arch") return;
    const box = sidebarContainerRef.current;
    const el = sidebarActiveRef.current;
    if (box && el) {
      const targetTop = el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2;
      box.scrollTop = Math.max(0, targetTop);
    }
  }, [activeFamily?.familyId, route.tab]);

  // Reset block-level secondary drawers when switching family/node
  useEffect(() => {
    setShowBgNodePapers(false);
  }, [activeFamily?.familyId, activeNodeId]);

  const activeMech = useMemo(() => {
    if (!atlas || !indexes) return null;
    if (route.mechanismId && indexes.mechById.has(route.mechanismId)) {
      return indexes.mechById.get(route.mechanismId)!;
    }
    return atlas.mechanisms[0] || null;
  }, [atlas, indexes, route.mechanismId]);

  const compareLeftId = useMemo(() => {
    if (!atlas || !indexes) return "";
    if (route.compareLeft && indexes.familyById.has(route.compareLeft)) return route.compareLeft;
    return DEFAULT_FAMILY_ID;
  }, [atlas, indexes, route.compareLeft]);

  const compareRightId = useMemo(() => {
    if (!atlas || !indexes) return "";
    if (route.compareRight && indexes.familyById.has(route.compareRight)) return route.compareRight;
    return "qwen4_engram_moe";
  }, [atlas, indexes, route.compareRight]);

  const familyComparison = useMemo(() => {
    if (!indexes || !compareLeftId || !compareRightId) return null;
    return compareAtlasFamilies(compareLeftId, compareRightId, indexes);
  }, [indexes, compareLeftId, compareRightId]);

  // Full 327-model search across sidebar (no.slice(0, 6) truncation!)
  const filteredSidebarFamilies = useMemo(() => {
    if (!atlas || !indexes) return [];
    const q = famSearch.trim();
    return atlas.families.filter((f) => {
      if (!q && famGroupFilter !== "all" && f.group !== famGroupFilter) return false;
      return matchesFamilySearch(f, q, indexes, taxFamilies);
    });
  }, [atlas, indexes, famSearch, famGroupFilter, taxFamilies]);

  const groupedSidebar = useMemo(() => {
    const groups = new Map<AtlasFamilyGroup, AtlasFamily[]>();
    for (const f of filteredSidebarFamilies) {
      const list = groups.get(f.group) || [];
      list.push(f);
      groups.set(f.group, list);
    }
    if (indexes) {
      for (const list of groups.values()) {
        list.sort((a, b) =>
          getFamilyLatestDate(b.familyId, indexes).localeCompare(getFamilyLatestDate(a.familyId, indexes)),
        );
      }
    }
    return Array.from(groups.entries());
  }, [filteredSidebarFamilies, indexes]);

  const selectFamily = (familyId: string, modelSlug?: string) => {
    setMobileFamilyDrawerOpen(false);
    navigate({ tab: "arch", familyId, modelSlug });
    requestAnimationFrame(() => {
      mainHeadingRef.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: getPreferredScrollBehavior() });
    });
  };

  const selectMechanism = (mechId: string) => {
    setMatrixSubMode("mechanism");
    navigate({ tab: "matrix", mechanismId: mechId });
    window.scrollTo({ top: 0, behavior: getPreferredScrollBehavior() });
  };

  const openPaperReader = (
    paperId: string | undefined,
    opts?: { clearModel?: boolean; pathMode?: "basics" | "latest" | "all" },
  ) => {
    const clearModel = Boolean(opts?.clearModel);
    const nextPath = clearModel
      ? undefined
      : opts?.pathMode
        ? opts.pathMode === "latest"
          ? undefined
          : opts.pathMode
        : route.paperPath;
    navigate({
      tab: "papers",
      paperId,
      paperModelId: clearModel ? undefined : route.paperModelId,
      modelSlug: clearModel ? undefined : route.modelSlug,
      paperPath: nextPath,
    });
    window.scrollTo({ top: 0, behavior: getPreferredScrollBehavior() });
  };

  const isModelScoped = Boolean(selectedRow);
  const activeCopyCtxKey = `${locale}|${route.tab}|${activeFamily?.familyId || ""}|${selectedRow?.slug || ""}`;
  const activeCopyCtxRef = useRef(activeCopyCtxKey);
  activeCopyCtxRef.current = activeCopyCtxKey;

  // Invalidate any in-flight clipboard copy callback whenever locale, tab, family, or selected checkpoint changes
  useEffect(() => {
    if (isLatestClipboardReq(copyMdReqIdRef.current)) bumpClipboardReq();
    copyMdReqIdRef.current = 0;
    if (copiedMdTimerRef.current !== null) {
      window.clearTimeout(copiedMdTimerRef.current);
      copiedMdTimerRef.current = null;
    }
    setCopiedMd(false);
    setMdFallbackText(null);
  }, [activeCopyCtxKey]);

  const handleCopyMarkdown = () => {
    if (!displayFamily || !indexes) return;
    const tf = taxFamilies[displayFamily.familyId];
    const name = isModelScoped && selectedRow ? selectedRow.model : tf?.name || displayFamily.familyId;
    const models =
      isModelScoped && selectedRow
        ? [selectedRow]
        : indexes.modelsByFamilyId.get(displayFamily.familyId) || [];
    const mechLabels = displayFamily.mechanismIds.map((m) => indexes.mechById.get(m)?.shortLabel || m);
    const papers = displayFamily.paperIds
      .map((pid) => indexes.paperById.get(pid))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
    const xm = isModelScoped && selectedRow && xrayLoadState === "loaded" ? xrayBySlug.get(selectedRow.slug) : undefined;
    const modelSource: AtlasModelSourceMeta | null =
      isModelScoped && selectedRow
        ? {
            model: selectedRow.model,
            repo: selectedRow.link_txt,
            url: selectedRow.link_url,
            prec: selectedRow.prec,
            origGb: selectedRow.orig_gb,
            layers: selectedRow.arch?.layers ?? null,
            experts: selectedRow.arch?.experts ?? null,
            ctxK: selectedRow.arch?.ctxK ?? null,
            isVariantOverride: Boolean(resolvedAtlasView?.isVariantOverride),
            xrayLoadState,
            xray:
              xm && xm.status === "ok"
                ? {
                    headerCoverage: xm.headerCoverage,
                    isComplete: xm.isComplete,
                    probedShards: xm.probedShards,
                    totalShards: xm.totalShards,
                    directTensors: xm.directTensors,
                    propagatedTensors: xm.propagatedTensors,
                    unprobedTensors: xm.unprobedTensors,
                    totalTensors: xm.totalTensors,
                    commitSha: xm.commitSha,
                    primaryQuant: xm.quantProfile.primary,
                    dtypes: xm.quantProfile.dtypes,
                    totalGb: xm.totalBytes / 1e9,
                  }
                : null,
          }
        : null;
    const md = buildAtlasFamilyMarkdown(displayFamily, name, models, mechLabels, papers, locale, modelSource);
    const reqId = claimClipboardReq();
    copyMdReqIdRef.current = reqId;
    const reqCtx = activeCopyCtxRef.current;
    const isCurrentReq = () =>
      mountedRef.current &&
      copyMdReqIdRef.current === reqId &&
      isLatestClipboardReq(reqId) &&
      activeCopyCtxRef.current === reqCtx;
    const showManualCopy = () => {
      if (!isCurrentReq()) return;
      setCopiedMd(false);
      setMdFallbackText(md);
    };
    if (!navigator.clipboard?.writeText) {
      showManualCopy();
      return;
    }
    void navigator.clipboard.writeText(md).then(
      () => {
        if (!isCurrentReq()) return;
        setMdFallbackText(null);
        setCopiedMd(true);
        if (copiedMdTimerRef.current !== null) window.clearTimeout(copiedMdTimerRef.current);
        copiedMdTimerRef.current = window.setTimeout(() => {
          if (!mountedRef.current) return;
          setCopiedMd(false);
          copiedMdTimerRef.current = null;
        }, 1800);
      },
      () => {
        showManualCopy();
      },
    );
  };

  const paperGuidePrimaryModel = useMemo(() => {
    if (route.tab !== "papers" || !route.paperModelId || !indexes) return null;
    return getFamilyPaperGuide(route.paperModelId, indexes)?.primaryModel || null;
  }, [route.tab, route.paperModelId, indexes]);

  const appHrefs = useMemo(
    () =>
      resolveAtlasCrossLinks({
        baseUrl,
        locale,
        route,
        currentHash: buildAtlasHash(route),
        indexes,
        activeFamilyId: activeFamily?.familyId ?? null,
        paperGuidePrimaryModel,
        xrayStatusMap,
        xrayLoadState,
      }),
    [baseUrl, locale, route, indexes, activeFamily?.familyId, paperGuidePrimaryModel, xrayStatusMap, xrayLoadState],
  );

  const handleShareLink = useCallback(() => {
    const shareUrl = buildShareablePageUrl(buildAtlasHash(route), locale);
    const reqId = claimClipboardReq();
    shareReqIdRef.current = reqId;
    const isCurrentShare = () =>
      mountedRef.current && shareReqIdRef.current === reqId && isLatestClipboardReq(reqId);
    if (!navigator.clipboard?.writeText) {
      if (isCurrentShare()) setShareFallbackUrl(shareUrl);
      return;
    }
    navigator.clipboard.writeText(shareUrl).then(
      () => {
        if (!isCurrentShare()) return;
        setShareFallbackUrl(null);
        flashShareStatus(
          isEn ? "Copied current Atlas link!" : "현재 도감 화면 링크를 복사했습니다!",
        );
      },
      () => {
        if (!isCurrentShare()) return;
        setShareFallbackUrl(shareUrl);
      },
    );
  }, [route, locale, isEn, flashShareStatus]);

  const handleFindFamily = useCallback(() => {
    const desktopInput = sidebarSearchRef.current;
    if (desktopInput && desktopInput.offsetParent !== null) {
      desktopInput.focus();
      desktopInput.select();
      return;
    }
    setMobileFamilyDrawerOpen(true);
    requestAnimationFrame(() => {
      mobileSearchRef.current?.focus();
    });
  }, []);

  const atlasPageTitle = isEn ? "Open-Weight Architecture & Papers Atlas" : "오픈웨이트 AI 아키텍처 · 논문 도감";

  if (error) {
    return (
      <div className="min-h-screen pb-12">
        <ArkTopChrome
          appId="atlas"
          title={atlasPageTitle}
          locale={locale}
          onLocaleChange={setLocale}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          appHrefs={appHrefs}
          defaultWidth="auto"
          displayOpen={displayOpen}
          onToggleDisplay={() => setDisplayOpen((v) => !v)}
          onCloseDisplay={() => setDisplayOpen(false)}
          onShare={handleShareLink}
          shareFallbackUrl={shareFallbackUrl}
          onDismissShareFallback={() => setShareFallbackUrl(null)}
          statusMessage={shareStatus}
        />
        <main id="ark-main-content" tabIndex={-1} className="ark-shell p-6 outline-none">
          <div className="ark-card rounded-2xl p-6 text-sm text-[var(--err)]">
            <strong>{isEn ? "Failed to load Atlas data" : "아키텍처 도감 데이터 로드 실패"}</strong>
            <p className="mt-1 font-mono text-xs">{error}</p>
          </div>
        </main>
      </div>
    );
  }

  if (!atlas || !arkData || !indexes) {
    return (
      <div className="min-h-screen pb-12">
        <ArkTopChrome
          appId="atlas"
          title={atlasPageTitle}
          locale={locale}
          onLocaleChange={setLocale}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          appHrefs={appHrefs}
          defaultWidth="auto"
          displayOpen={displayOpen}
          onToggleDisplay={() => setDisplayOpen((v) => !v)}
          onCloseDisplay={() => setDisplayOpen(false)}
          onShare={handleShareLink}
          shareFallbackUrl={shareFallbackUrl}
          onDismissShareFallback={() => setShareFallbackUrl(null)}
          statusMessage={shareStatus}
        />
        <main id="ark-main-content" tabIndex={-1} className="ark-shell p-8 text-center text-sm text-[var(--muted)] outline-none">
          {isEn ? "Loading Architecture & Papers Atlas..." : "아키텍처 · 논문 도감 불러오는 중..."}
        </main>
      </div>
    );
  }

  const activePlainIntro = resolvedAtlasView?.plainIntro || null;
  const activeNodeSplit = activeNode ? getNodePapersSplit(activeNode, indexes) : { directPapers: [], backgroundPapers: [] };
  const activeNodeMech = activeNode?.mechanismId ? indexes.mechById.get(activeNode.mechanismId) : null;
  const familyCorePapers = activeFamily
    ? activeFamily.paperIds
        .map((pid) => indexes.paperById.get(pid))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .sort((a, b) => b.year - a.year || (b.month || 0) - (a.month || 0) || a.shortTitle.localeCompare(b.shortTitle))
    : [];

  const mappedModelCount = (() => {
    let n = 0;
    for (const list of indexes.modelsByFamilyId.values()) n += list.length;
    return n;
  })();

  const renderFamilySidebarList = (searchRef?: React.RefObject<HTMLInputElement | null>) => (
    <div className="space-y-3">
      <div>
        <input
          ref={searchRef}
          type="search"
          value={famSearch}
          onChange={(e) => setFamSearch(e.target.value)}
          placeholder={
            isEn
              ? `Search all ${mappedModelCount} models, MLA, GDN...`
              : `${mappedModelCount}개 모델명 · 계열 · 기술 검색...`
          }
          aria-label={isEn ? "Search architecture families and models" : "아키텍처 계열 및 모델 검색"}
          className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none lg:min-h-[36px]"
        />
        <div className="mt-2 flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setFamGroupFilter("all")}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md px-2 py-0.5 text-3xs font-bold lg:min-h-0 lg:min-w-0 ${
              famGroupFilter === "all" && !famSearch.trim()
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            {isEn ? `All (${atlas.families.length})` : `전체 (${atlas.families.length})`}
          </button>
          {(Object.keys(GROUP_LABELS) as AtlasFamilyGroup[]).map((gid) => (
            <button
              key={gid}
              type="button"
              onClick={() => {
                setFamGroupFilter(gid);
                setFamSearch("");
              }}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md px-2 py-0.5 text-3xs font-semibold lg:min-h-0 lg:min-w-0 ${
                famGroupFilter === gid && !famSearch.trim()
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {(isEn ? GROUP_LABELS[gid].en : GROUP_LABELS[gid].ko).split("·")[0].trim()}
            </button>
          ))}
        </div>
      </div>

      {groupedSidebar.length === 0 ? (
        <p className="py-4 text-center text-xs text-[var(--muted)]">
          {isEn ? "No matching family or model." : "일치하는 모델이나 계열이 없습니다."}
        </p>
      ) : (
        <div className="space-y-3">
          {groupedSidebar.map(([groupId, fams]) => (
            <div key={groupId}>
              <div className="mb-1 px-1 text-3xs font-extrabold uppercase tracking-wide text-[var(--muted)]">
                {isEn ? GROUP_LABELS[groupId].en : GROUP_LABELS[groupId].ko} ({fams.length})
              </div>
              <div className="space-y-1">
                {fams.map((f) => {
                  const active = activeFamily?.familyId === f.familyId;
                  const tf = taxFamilies[f.familyId];
                  const models = indexes.modelsByFamilyId.get(f.familyId) || [];
                  const matched = famSearch.trim() ? findMatchedModelInFamily(f.familyId, famSearch, indexes) : null;
                  const rep = matched || models[0];
                  return (
                    <button
                      key={f.familyId}
                      ref={active ? sidebarActiveRef : undefined}
                      type="button"
                      onClick={() => selectFamily(f.familyId, matched?.slug)}
                      aria-current={active ? "true" : undefined}
                      className={`w-full rounded-xl border px-2.5 py-2 text-left transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-transparent bg-transparent text-[var(--text)] hover:bg-[var(--surface2)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-extrabold">
                          {matched ? matched.model : tf?.name || tf?.shortTag || f.familyId}
                        </span>
                        <span className="shrink-0 font-mono text-3xs text-[var(--muted)]">{models.length}</span>
                      </div>
                      <div className="mt-0.5 truncate text-3xs text-[var(--muted)]">
                        {matched
                          ? `${isEn ? "Matched" : "검색 일치"} · ${tf?.shortTag || f.familyId}`
                          : rep
                            ? `${isEn ? "Rep:" : "대표:"} ${rep.model}`
                            : tf?.shortTag || f.familyId}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const atlasSections: ChromeSectionItem[] = [
    {
      id: "arch",
      label: isEn ? `Architecture (${atlas.families.length})` : `아키텍처 구조도 (${atlas.families.length})`,
      shortLabel: isEn ? `Diagram (${atlas.families.length})` : `구조도 (${atlas.families.length})`,
      compactLabel: isEn ? "Diagram" : "구조도",
      active: route.tab === "arch",
      onSelect: () => {
        const nextFamilyId =
          route.tab === "papers" && route.paperModelId && indexes.familyById.has(route.paperModelId)
            ? route.paperModelId
            : activeFamily?.familyId;
        const famModels = nextFamilyId ? indexes.modelsByFamilyId.get(nextFamilyId) || [] : [];
        const validSlug =
          route.modelSlug && famModels.some((m) => m.slug === route.modelSlug) ? route.modelSlug : undefined;
        navigate({ tab: "arch", familyId: nextFamilyId, modelSlug: validSlug });
      },
    },
    {
      id: "matrix",
      label: isEn ? `Matrix (${atlas.mechanisms.length})` : `기술 매트릭스 (${atlas.mechanisms.length})`,
      shortLabel: isEn ? `Matrix (${atlas.mechanisms.length})` : `매트릭스 (${atlas.mechanisms.length})`,
      compactLabel: isEn ? "Matrix" : "매트릭스",
      active: route.tab === "matrix",
      onSelect: () => {
        setMatrixSubMode("table");
        navigate({ tab: "matrix", compareLeft: compareLeftId, compareRight: compareRightId });
      },
    },
    {
      id: "models",
      label: isEn ? `Applied Models (${arkData.catalog.stats.runnableItems})` : `적용 모델 (${arkData.catalog.stats.runnableItems})`,
      shortLabel: isEn ? `Models (${arkData.catalog.stats.runnableItems})` : `모델 (${arkData.catalog.stats.runnableItems})`,
      compactLabel: isEn ? "Models" : "적용 모델",
      active: route.tab === "models",
      onSelect: () => navigate({ tab: "models" }),
    },
    {
      id: "orgs",
      label: isEn ? "By Company" : "회사별 아키텍처",
      shortLabel: isEn ? "By Org" : "회사별",
      compactLabel: isEn ? "By Org" : "회사별",
      active: route.tab === "orgs",
      onSelect: () => navigate({ tab: "orgs", orgId: route.orgId }),
    },
    {
      id: "roadmap",
      label: isEn ? `Roadmap (${arkData.taxonomy.roadmap.length})` : `진화 로드맵 (${arkData.taxonomy.roadmap.length})`,
      shortLabel: isEn ? `Roadmap` : `로드맵`,
      compactLabel: isEn ? "Roadmap" : "로드맵",
      active: route.tab === "roadmap",
      onSelect: () => navigate({ tab: "roadmap", trackId: route.trackId }),
    },
    {
      id: "papers",
      label: isEn ? `Guides & Papers (${atlas.papers.length})` : `가이드 · 논문 (${atlas.papers.length})`,
      shortLabel: isEn ? `Papers (${atlas.papers.length})` : `논문 (${atlas.papers.length})`,
      compactLabel: isEn ? "Papers" : "논문",
      active: route.tab === "papers",
      onSelect: () => {
        const nextPaperModelId =
          route.tab === "arch"
            ? activeFamily?.familyId
            : route.paperModelId;
        const nextSlug =
          route.tab === "arch"
            ? isModelScoped && selectedRow
              ? selectedRow.slug
              : undefined
            : route.modelSlug;
        navigate({ tab: "papers", paperModelId: nextPaperModelId, modelSlug: nextSlug });
      },
    },
    {
      id: "graph",
      label: isEn ? "Structure Graph" : "구조 탐색 그래프",
      shortLabel: isEn ? "Graph" : "그래프",
      compactLabel: isEn ? "Graph" : "그래프",
      active: route.tab === "graph",
      onSelect: () => {
        const preferred =
          route.modelSlug ||
          (isModelScoped && selectedRow ? selectedRow.slug : undefined) ||
          "qwen3-5-27b";
        navigate({ tab: "graph", modelSlug: preferred });
      },
    },
  ];

  const atlasContextActions =
    route.tab === "arch" ? (
      <button
        type="button"
        onClick={handleFindFamily}
        className="ark-chrome-focus ark-chrome-dock-btn inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
      >
        <span>{isEn ? "Find Family" : "계열 찾기"}</span>
      </button>
    ) : null;

  return (
    <div className="min-h-screen pb-12">
      <ArkTopChrome
        appId="atlas"
        title={atlasPageTitle}
        locale={locale}
        onLocaleChange={setLocale}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        appHrefs={appHrefs}
        defaultWidth="auto"
        displayOpen={displayOpen}
        onToggleDisplay={() => setDisplayOpen((v) => !v)}
        onCloseDisplay={() => setDisplayOpen(false)}
        onShare={handleShareLink}
        shareFallbackUrl={shareFallbackUrl}
        onDismissShareFallback={() => setShareFallbackUrl(null)}
        statusMessage={shareStatus}
        sections={atlasSections}
        sectionsAriaLabel={isEn ? "Atlas sections" : "도감 섹션"}
        contextActions={atlasContextActions}
      />

      <main id="ark-main-content" tabIndex={-1} className="ark-shell px-3 pt-4 outline-none sm:px-5">
        {/* ================================================================= */}
        {/* TAB 1: ARCHITECTURE EXPLORER (#/arch)                             */}
        {/* ================================================================= */}
        {route.tab === "arch" && activeFamily && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[264px_minmax(0,1fr)]">
            {/* Mobile Compact Family Switcher Bar (42-Family List Closed by Default!) */}
            <div className="ark-card rounded-2xl p-3 lg:hidden">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-3xs font-semibold text-[var(--muted)]">
                    {isModelScoped
                      ? isEn
                        ? "Selected Checkpoint"
                        : "현재 보는 모델 판본"
                      : isEn
                        ? "Current Architecture Family"
                        : "현재 보는 아키텍처 계열"}
                  </div>
                  <div className="truncate text-sm font-extrabold text-[var(--text)]">
                    {isModelScoped && selectedRow
                      ? selectedRow.model
                      : activeTaxFam?.name || activeTaxFam?.shortTag || activeFamily.familyId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileFamilyDrawerOpen((v) => !v)}
                  aria-expanded={mobileFamilyDrawerOpen}
                  className="min-h-[44px] shrink-0 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-bold text-[var(--accent)]"
                >
                  {mobileFamilyDrawerOpen
                    ? isEn
                      ? "Close List ▲"
                      : "목록 닫기 ▲"
                    : isEn
                      ? `Browse ${atlas.families.length} ▼`
                      : `다른 모델 ${atlas.families.length}종 ▼`}
                </button>
              </div>
              {mobileFamilyDrawerOpen && (
                <div className="mt-3 max-h-[60vh] overflow-y-auto border-t border-[var(--border)] pt-3">
                  {renderFamilySidebarList(mobileSearchRef)}
                </div>
              )}
            </div>

            {/* Desktop Compact Sidebar (Auto-Scrolls Active Family Into View Without Moving Window!) */}
            <aside
              ref={sidebarContainerRef}
              className="ark-card hidden max-h-[calc(100dvh-var(--content-top)-1rem)] overflow-y-auto rounded-2xl p-3 lg:sticky lg:top-[var(--content-top)] lg:block"
            >
              {renderFamilySidebarList(sidebarSearchRef)}
            </aside>

            {/* Right Main Reading Canvas: Plain Hero -> Diagram -> Immediate Inspector */}
            <div className="min-w-0 space-y-4">
              {/* Streamlined Plain-Language Hero (Leaves Space for Diagram + Inspector Above the Fold!) */}
              <section className="ark-card rounded-2xl p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-3xs font-semibold text-[var(--muted)]">
                      <span className="text-[var(--accent)]">
                        {isEn ? GROUP_LABELS[activeFamily.group].en : GROUP_LABELS[activeFamily.group].ko}
                      </span>
                      {familyCorePapers[0]?.year && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{familyCorePapers[0].year}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{resolvedAtlasView?.shortTag || activeTaxFam?.shortTag || activeFamily.familyId}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{APP_VERSION}</span>
                    </div>

                    <h2
                      ref={mainHeadingRef}
                      tabIndex={-1}
                      className="mt-1 text-xl font-extrabold leading-tight text-[var(--text)] outline-none sm:text-2xl"
                    >
                      {isModelScoped && selectedRow
                        ? selectedRow.model
                        : activeTaxFam?.name || activeFamily.familyId}
                    </h2>

                    {isModelScoped && selectedRow ? (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-3xs text-[var(--muted)]">
                        <span>
                          {isEn ? "Family:" : "소속 계열:"}{" "}
                          <strong className="text-[var(--text)]">{activeTaxFam?.name || activeFamily.familyId}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => selectFamily(activeFamily.familyId)}
                          className="font-bold text-[var(--accent)] hover:underline"
                        >
                          {isEn ? "View Full Family Overview →" : "계열 전체 구조 보기 →"}
                        </button>
                      </div>
                    ) : (
                      primaryModel && (
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-3xs text-[var(--muted)]">
                          <span>{isEn ? "Representative checkpoint:" : "대표 판본:"}</span>
                          <button
                            type="button"
                            onClick={() => selectFamily(activeFamily.familyId, primaryModel.slug)}
                            className="font-bold text-[var(--accent)] hover:underline"
                          >
                            {primaryModel.model} →
                          </button>
                          {activeModels.length > 1 && (
                            <span>
                              {isEn
                                ? `(${activeModels.length} models in family)`
                                : `(계열 전체 ${activeModels.length}종)`}
                            </span>
                          )}
                        </div>
                      )
                    )}

                    {activePlainIntro && (
                      <div className="mt-2 space-y-1">
                        <p className="text-xs font-bold text-[var(--accent)]">{activePlainIntro.question}</p>
                        <p className="ark-reading text-sm text-[var(--text)]">{activePlainIntro.answer}</p>
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {isModelScoped && selectedRow ? (
                      <a
                        href={buildMainArkUrl(
                          baseUrl,
                          `#/wb/${encodeURIComponent(selectedRow.slug)}?sub=options`,
                          locale,
                          { explicitLang: true },
                        )}
                        className="inline-flex min-h-[36px] items-center rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--on-accent)] hover:opacity-95"
                      >
                        {isEn ? "Check on My PC ↗" : "방주에서 구동 확인 ↗"}
                      </a>
                    ) : (
                      primaryModel && (
                        <a
                          href={buildMainArkUrl(
                            baseUrl,
                            `#/wb/${encodeURIComponent(primaryModel.slug)}?sub=options`,
                            locale,
                            { explicitLang: true },
                          )}
                          title={primaryModel.model}
                          className="inline-flex min-h-[36px] items-center rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--on-accent)] hover:opacity-95"
                        >
                          {isEn ? "Run Rep Model ↗" : "대표 판본 구동 확인 ↗"}
                        </a>
                      )
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        navigate({
                          tab: "papers",
                          paperModelId: activeFamily.familyId,
                          modelSlug: isModelScoped && selectedRow ? selectedRow.slug : undefined,
                        })
                      }
                      className="min-h-[36px] rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
                    >
                      {isEn ? "Paper Guide" : "논문 읽기 순서"}
                    </button>
                  </div>
                </div>

                {/* Collapsible Technical Specs & Modules (Hidden by default to reduce clutter above the diagram) */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)]/70 pt-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowSpecsDrawer((v) => !v)}
                    aria-expanded={showSpecsDrawer}
                    className="font-bold text-[var(--muted)] hover:text-[var(--accent)]"
                  >
                    {showSpecsDrawer
                      ? isEn
                        ? "Hide Specs & Mechanisms ▲"
                        : "세부 사양 · 핵심 기법 접기 ▲"
                      : isEn
                        ? `Show Technical Specs & ${(displayFamily || activeFamily).mechanismIds.length} Mechanisms ▼`
                        : `세부 사양 · 핵심 기법 ${(displayFamily || activeFamily).mechanismIds.length}종 보기 ▼`}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyMarkdown}
                    className="text-3xs font-semibold text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    {copiedMd ? (isEn ? "Copied Summary ✓" : "요약 복사됨 ✓") : isEn ? "Copy Summary" : "요약 복사"}
                  </button>
                </div>

                {mdFallbackText && (
                  <div className="mt-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3">
                    <div className="flex items-center justify-between gap-2 text-3xs font-bold text-[var(--muted)]">
                      <span>
                        {isEn
                          ? "Clipboard unavailable — copy the summary manually:"
                          : "클립보드 접근이 차단되어 아래 요약을 직접 복사해 주세요:"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setMdFallbackText(null)}
                        className="rounded px-1.5 py-0.5 text-[var(--text)] hover:bg-[var(--surface)]"
                      >
                        ✕
                      </button>
                    </div>
                    <textarea
                      readOnly
                      value={mdFallbackText}
                      onFocus={(e) => e.currentTarget.select()}
                      rows={5}
                      className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 font-mono text-3xs text-[var(--text)]"
                    />
                  </div>
                )}

                {showSpecsDrawer && displayFamily && (
                  <div className="mt-3 space-y-3 border-t border-[var(--border)]/60 pt-3">
                    <p className="ark-reading text-xs text-[var(--muted)]">
                      {isEn ? displayFamily.headlineEn : displayFamily.headlineKo}
                    </p>
                    <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                      {(
                        [
                          [isEn ? "Attention / Mixer" : "어텐션 · 믹서", displayFamily.specs.attnPattern],
                          ["FFN / MoE", displayFamily.specs.ffnPattern],
                          [isEn ? "KV / Memory" : "KV · 메모리", displayFamily.specs.kvTrait],
                          [isEn ? "Positional Encoding" : "위치 인코딩", displayFamily.specs.posEncoding],
                        ] as const
                      ).map(([k, v]) => (
                        <div key={k} className="rounded-xl bg-[var(--surface2)] p-3">
                          <dt className="text-3xs font-bold text-[var(--muted)]">{k}</dt>
                          <dd className="mt-1 text-xs font-bold text-[var(--text)]">{v}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-3xs font-bold text-[var(--muted)]">
                        {isModelScoped && primaryModel
                          ? isEn
                            ? "Selected Model Mechanisms:"
                            : "선택 판본 적용 기법:"
                          : isEn
                            ? "Mechanisms:"
                            : "핵심 기법:"}
                      </span>
                      {displayFamily.mechanismIds.map((mid) => {
                        const m = indexes.mechById.get(mid);
                        if (!m) return null;
                        return (
                          <button
                            key={mid}
                            type="button"
                            onClick={() => selectMechanism(mid)}
                            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-3xs font-bold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          >
                            {m.shortLabel} →
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* 2D Topology SVG + Guided Stepper (or Vertical Mobile Stepper) */}
              {displayFamily && (
                <TopologySvg
                  family={displayFamily}
                  familyName={
                    isModelScoped && selectedRow
                      ? selectedRow.model
                      : activeTaxFam?.name || activeFamily.familyId
                  }
                  selectedNodeId={activeNodeId}
                  onSelectNode={(nid) =>
                    navigate({ tab: "arch", familyId: activeFamily.familyId, nodeId: nid, modelSlug: route.modelSlug }, true)
                  }
                  theme={theme}
                  locale={locale}
                />
              )}

              {/* Immediate Selected Block Inspector (Visible right alongside/under diagram!) */}
              {activeNode && (
                <section className="ark-card space-y-4 rounded-2xl p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-3xs font-extrabold text-[var(--accent)]">
                        {activeNode.badge}
                      </span>
                      <h3 className="mt-0.5 text-lg font-extrabold text-[var(--text)]">
                        {isEn ? activeNode.labelEn : activeNode.labelKo}
                      </h3>
                      {(isEn ? activeNode.subEn : activeNode.subKo) && (
                        <p className="mt-0.5 text-xs text-[var(--muted)]">
                          {isEn ? activeNode.subEn : activeNode.subKo}
                        </p>
                      )}
                    </div>
                    {activeNodeMech && (
                      <button
                        type="button"
                        onClick={() => selectMechanism(activeNodeMech.id)}
                        className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-3xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                      >
                        {activeNodeMech.id === "looped_depth" && resolvedAtlasView?.isVariantOverride && activeNode.badge
                          ? activeNode.badge
                          : activeNodeMech.complexity}{" "}
                        →
                      </button>
                    )}
                  </div>

                  {activeNodeMech && (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="rounded-xl bg-[var(--surface2)] p-3.5">
                        <div className="text-xs font-extrabold text-[var(--accent)]">
                          {isEn ? activeNodeMech.nameEn : activeNodeMech.nameKo}
                        </div>
                        <p className="ark-reading mt-1 text-sm text-[var(--text)]">
                          {isEn ? activeNodeMech.summaryEn : activeNodeMech.summaryKo}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[var(--surface2)] p-3.5">
                        <div className="text-xs font-extrabold text-[var(--ok)]">
                          {isEn ? "Why Open-Weight Models Adopt It" : "오픈웨이트 채택 이유"}
                        </div>
                        <p className="ark-reading mt-1 text-sm text-[var(--text)]">
                          {isEn ? activeNodeMech.whyAdoptedEn : activeNodeMech.whyAdoptedKo}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Honest Split: Direct Node Papers vs Mechanism Background Papers */}
                  {(activeNodeSplit.directPapers.length > 0 || activeNodeSplit.backgroundPapers.length > 0) && (
                    <div className="space-y-3 border-t border-[var(--border)]/70 pt-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-extrabold text-[var(--text)]">
                          {isEn
                            ? `Block Sources (Direct ${activeNodeSplit.directPapers.length} · Background ${activeNodeSplit.backgroundPapers.length})`
                            : `이 블록의 근거 자료 (직접 연결 ${activeNodeSplit.directPapers.length} · 기술 배경 ${activeNodeSplit.backgroundPapers.length}건)`}
                        </h4>
                        {activeNodeSplit.backgroundPapers.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowBgNodePapers((v) => !v)}
                            className="text-3xs font-bold text-[var(--accent)] hover:underline"
                          >
                            {showBgNodePapers
                              ? isEn
                                ? "Hide Background Papers ▲"
                                : "기술 배경 자료 접기 ▲"
                              : isEn
                                ? `Show ${activeNodeSplit.backgroundPapers.length} Background Papers ▼`
                                : `기술 배경 자료 ${activeNodeSplit.backgroundPapers.length}건 보기 ▼`}
                          </button>
                        )}
                      </div>

                      <div className="space-y-2.5">
                        {activeNodeSplit.directPapers.map((p) => (
                          <PaperRow
                            key={p.id}
                            paper={p}
                            locale={locale}
                            indexes={indexes}
                            taxFamilies={taxFamilies}
                            onOpenPaper={(pid) => openPaperReader(pid)}
                            onSelectFamily={(fid) => selectFamily(fid)}
                          />
                        ))}
                        {showBgNodePapers &&
                          activeNodeSplit.backgroundPapers.map((p) => (
                            <PaperRow
                              key={p.id}
                              paper={p}
                              locale={locale}
                              indexes={indexes}
                              taxFamilies={taxFamilies}
                              onOpenPaper={(pid) => openPaperReader(pid)}
                              onSelectFamily={(fid) => selectFamily(fid)}
                              highlightNote={
                                activeNodeMech
                                  ? `${isEn ? "Background via" : "기술 배경:"} ${activeNodeMech.shortLabel}`
                                  : undefined
                              }
                            />
                          ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Family Core Papers & Models in Catalog (Clean Accordion / Compact Table) */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <section className="ark-card rounded-2xl p-4">
                  <h3 className="text-sm font-extrabold text-[var(--text)]">
                    {isEn
                      ? `Core Family Sources (${familyCorePapers.length})`
                      : `이 계열 핵심 공식 자료 (${familyCorePapers.length}건)`}
                  </h3>
                  <ul className="mt-2.5 divide-y divide-[var(--border)]/60">
                    {familyCorePapers.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                        <button
                          type="button"
                          onClick={() => openPaperReader(p.id)}
                          className="min-w-0 truncate text-left font-bold text-[var(--text)] hover:text-[var(--accent)] hover:underline"
                        >
                          {p.shortTitle}
                        </button>
                        <a
                          href={p.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 font-semibold text-[var(--accent)] hover:underline"
                        >
                          {p.arxivId ? `arXiv:${p.arxivId} ↗` : isEn ? "Source ↗" : "원문 ↗"}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="ark-card rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-[var(--text)]">
                      {isEn
                        ? `Models in Ark Catalog (${activeModels.length})`
                        : `방주 카탈로그 소속 모델 (${activeModels.length}종)`}
                    </h3>
                    <div className="flex items-center gap-2">
                      {activeModels.length > 6 && (
                        <button
                          type="button"
                          onClick={() => navigate({ tab: "models", familyId: activeFamily.familyId })}
                          className="text-3xs font-bold text-[var(--accent)] hover:underline"
                        >
                          {isEn ? `View All ${activeModels.length} →` : `전체 ${activeModels.length}종 보기 →`}
                        </button>
                      )}
                      <a
                        href={buildMainArkUrl(baseUrl, `#/catalog?arch=${encodeURIComponent(activeFamily.familyId)}`, locale, {
                          explicitLang: true,
                        })}
                        className="text-3xs font-bold text-[var(--muted)] hover:text-[var(--accent)] hover:underline"
                      >
                        {isEn ? "Ark Catalog ↗" : "방주 카탈로그 ↗"}
                      </a>
                    </div>
                  </div>
                  <ul className="mt-2.5 divide-y divide-[var(--border)]/60">
                    {activeModels.slice(0, 6).map((m) => (
                      <li key={m.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => selectFamily(activeFamily.familyId, m.slug)}
                            className="block max-w-full truncate text-left font-bold text-[var(--text)] hover:text-[var(--accent)] hover:underline"
                          >
                            {m.model}
                          </button>
                          <div className="text-3xs text-[var(--muted)]">
                            {m.orig_gb.toFixed(1)} GB · {m.prec} · {m.lic}
                          </div>
                        </div>
                        <a
                          href={buildMainArkUrl(baseUrl, `#/wb/${encodeURIComponent(m.slug)}?sub=options`, locale, {
                            explicitLang: true,
                          })}
                          className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-3xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
                        >
                          {isEn ? "Run Setup ↗" : "실행 설정 ↗"}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: MATRIX & MECHANISM COMPARISON (#/matrix)                   */}
        {/* ================================================================= */}
        {route.tab === "matrix" && (
          <MatrixSection
            atlas={atlas}
            indexes={indexes}
            taxFamilies={taxFamilies}
            locale={locale}
            subMode={matrixSubMode}
            onChangeSubMode={(mode) => {
              setMatrixSubMode(mode);
              if (mode === "diff") {
                navigate({ tab: "matrix", compareLeft: compareLeftId, compareRight: compareRightId }, true);
              } else if (mode === "mechanism" && activeMech) {
                navigate({ tab: "matrix", mechanismId: activeMech.id }, true);
              } else {
                navigate({ tab: "matrix" }, true);
              }
            }}
            activeMech={activeMech}
            onSelectMech={(mid) => {
              setMatrixSubMode("mechanism");
              navigate({ tab: "matrix", mechanismId: mid });
            }}
            compareLeftId={compareLeftId}
            compareRightId={compareRightId}
            familyComparison={familyComparison}
            onChangeCompare={(leftId, rightId) =>
              navigate({ tab: "matrix", compareLeft: leftId, compareRight: rightId })
            }
            onSelectFamily={(fid, slug) => selectFamily(fid, slug)}
            onOpenPaper={(pid) => openPaperReader(pid)}
          />
        )}

        {/* ================================================================= */}
        {/* TAB 3: APPLIED MODELS DIRECTORY (ALL 327 MODELS · #/models)       */}
        {/* ================================================================= */}
        {route.tab === "models" && (
          <ModelsSection
            atlas={atlas}
            indexes={indexes}
            allRows={arkData.allRows}
            taxFamilies={taxFamilies}
            locale={locale}
            baseUrl={baseUrl}
            xrayBySlug={xrayBySlug}
            initialFamilyId={route.familyId}
            initialGroup={route.group}
            initialMechId={route.mechanismId}
            initialOrgId={route.orgId}
            initialModelSlug={route.modelSlug}
            onChangeFilters={(next) =>
              navigate(
                {
                  tab: "models",
                  familyId: next.familyId === "all" ? undefined : next.familyId,
                  group: next.group === "all" ? undefined : next.group,
                  mechanismId: next.mechId === "all" ? undefined : next.mechId,
                  orgId: next.orgId === "all" ? undefined : next.orgId,
                },
                true,
              )
            }
            onSelectFamilyArch={(fid, slug) => selectFamily(fid, slug)}
            onOpenPaperGuide={(fid, slug) => navigate({ tab: "papers", paperModelId: fid, modelSlug: slug })}
            onSelectMechanism={(mid) => selectMechanism(mid)}
            onOpenGraph={(slug) => navigate({ tab: "graph", modelSlug: slug })}
          />
        )}

        {/* ================================================================= */}
        {/* TAB 4: COMPANY / ORGANIZATION ARCHITECTURES (#/orgs)              */}
        {/* ================================================================= */}
        {route.tab === "orgs" && (
          <OrgsSection
            atlas={atlas}
            indexes={indexes}
            allRows={arkData.allRows}
            taxFamilies={taxFamilies}
            locale={locale}
            baseUrl={baseUrl}
            initialOrgId={route.orgId}
            onSelectOrgId={(oid) => navigate({ tab: "orgs", orgId: oid }, true)}
            onSelectFamilyArch={(fid, slug) => selectFamily(fid, slug)}
            onSelectMechanism={(mid) => selectMechanism(mid)}
            onOpenModelsForOrg={(oid) => navigate({ tab: "models", orgId: oid })}
          />
        )}

        {/* ================================================================= */}
        {/* TAB 5: ARCHITECTURE EVOLUTION ROADMAP (MIGRATED · #/roadmap)      */}
        {/* ================================================================= */}
        {route.tab === "roadmap" && (
          <RoadmapSection
            allRows={arkData.allRows}
            taxonomy={arkData.taxonomy}
            locale={locale}
            baseUrl={baseUrl}
            initialTrackId={route.trackId}
            onSelectTrackId={(tid) => navigate({ tab: "roadmap", trackId: tid }, true)}
            onSelectFamilyArch={(fid, slug) => selectFamily(fid, slug)}
            onSelectModelsForFamily={(fid) => navigate({ tab: "models", familyId: fid })}
          />
        )}

        {/* ================================================================= */}
        {/* TAB 6: MODEL-FIRST GUIDES & 102-SOURCE LIBRARY (#/papers)         */}
        {/* ================================================================= */}
        {route.tab === "papers" && (
          <PapersSection
            atlas={atlas}
            indexes={indexes}
            taxFamilies={taxFamilies}
            locale={locale}
            baseUrl={baseUrl}
            selectedModelFamilyId={route.paperModelId}
            selectedPaperId={route.paperId}
            selectedPaperPath={route.paperPath}
            preferredSlug={route.modelSlug}
            onSelectGuideModel={(fid, slug) =>
              navigate({ tab: "papers", paperModelId: fid, modelSlug: slug })
            }
            onOpenPaper={(pid, opts) => openPaperReader(pid, opts)}
            onSelectFamilyArch={(fid, slug) => selectFamily(fid, slug)}
            onSelectMechanism={(mid) => selectMechanism(mid)}
          />
        )}
        {/* ================================================================= */}
        {/* TAB 7: STRUCTURE SIMILARITY & VERIFIED LINEAGE GRAPH (#/graph)    */}
        {/* ================================================================= */}
        {route.tab === "graph" && (
          <React.Suspense
            fallback={
              <div className="ark-card rounded-2xl p-8 text-center text-sm text-[var(--muted)]">
                {isEn ? "Loading structure exploration graph..." : "구조 유사도·계보 그래프 불러오는 중..."}
              </div>
            }
          >
            <StructureGraphSection
              atlas={atlas}
              indexes={indexes}
              allRows={arkData.allRows}
              locale={locale}
              baseUrl={baseUrl}
              initialSlug={route.modelSlug}
              onChangeSeedSlug={(slug) => navigate({ tab: "graph", modelSlug: slug })}
              onSelectFamilyArch={(fid, slug) => selectFamily(fid, slug)}
              onSelectMechanism={(mid) => selectMechanism(mid)}
              onOpenPaper={(pid) => openPaperReader(pid)}
            />
          </React.Suspense>
        )}

        {/* Further Reading / Inspiration (External References Only — Zero Copied Diagrams or Text) */}
        <footer
          aria-label={isEn ? "Further Reading and Inspiration" : "참고 자료 · 영감"}
          className="mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)]/70 p-4 text-xs text-[var(--muted)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-extrabold text-[var(--text)]">
              {isEn ? "Further Reading & UX Inspiration" : "더 읽을거리 · 참고 레퍼런스 (Further Reading)"}
            </span>
            <span className="text-3xs">
              {isEn
                ? "All SVG diagrams, metrics, and code on this site are 100% original from primary public configs & papers."
                : "본 사이트의 모든 SVG 도식·수치·코드는 1차 공개 config/논문 기반 100% 자체 제작입니다."}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-2xs">
            <a
              href="https://sebastianraschka.com/llm-architecture-gallery/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--accent)] hover:underline"
            >
              Sebastian Raschka — LLM Architecture Gallery ↗
            </a>
            <a
              href="https://www.researchrabbit.ai/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--accent)] hover:underline"
            >
              ResearchRabbit — Citation Graph UX ↗
            </a>
            <a
              href="https://huggingface.co/docs/transformers"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--accent)] hover:underline"
            >
              Hugging Face Transformers Docs ↗
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
};
