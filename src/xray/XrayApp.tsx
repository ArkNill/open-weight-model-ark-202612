import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArkTopChrome, type ChromeSectionItem } from "@components/ArkTopChrome";
import { APP_VERSION } from "@core/i18n";
import { buildAtlasSubpageUrl } from "@core/archAtlas";
import { buildShareablePageUrl, resolveXrayCrossLinks } from "@core/navLinks";
import {
  buildAtlasUrlFromXray,
  buildMainArkUrlFromXray,
  buildPlainModelSummary,
  buildXrayHash,
  fmtGb,
  fmtParams,
  formatUnprobedByRoleSummary,
  getRoleBytes,
  loadXrayDetail,
  loadXrayIndex,
  parseXrayHash,
  resolveCompareSelection,
  type XrayDetailV1,
  type XrayIndexModel,
  type XrayIndexV1,
  type XrayRouteState,
} from "@core/xray";
import { consumeThemeQueryParam, safeGetTheme, safeSetTheme } from "../display/storage";
import {
  bumpClipboardReq,
  claimClipboardReq,
  createThrottledHashReplacer,
  isLatestClipboardReq,
  subscribeClipboardReq,
} from "@core/urlHistory";
import { useLocale } from "../i18n";
import { DirectorySection } from "./DirectorySection";
import { LayerInspector } from "./LayerInspector";
import { LayerStripSvg, type SelectedBlockTarget } from "./LayerStripSvg";
import { ModelCompareSection } from "./ModelCompareSection";
import { SurgeryQuantLab } from "./SurgeryQuantLab";

const STORAGE_THEME = "open_weight_ark_theme_v1";
const DEFAULT_SLUG = "deepseek-v4-1-flash-1214";

type SidebarGroupId = "memtable" | "giant_moe" | "local_moe" | "dense_hybrid" | "specialized";

function classifySidebarGroup(m: XrayIndexModel): SidebarGroupId {
  if (getRoleBytes(m.roleBytes, "memory_table") > 0) return "memtable";
  if (m.isMoe && (m.cat.includes("초대형") || m.totalBytes >= 250e9)) return "giant_moe";
  if (m.isMoe && (m.cat === "공식 LLM" || m.cat === "확산 LLM")) return "local_moe";
  if (!m.isMoe && (m.cat === "공식 LLM" || m.cat === "확산 LLM")) return "dense_hybrid";
  return "specialized";
}

const SIDEBAR_GROUPS: { id: SidebarGroupId; ko: string; en: string; shortKo: string; shortEn: string }[] = [
  { id: "memtable", ko: "★ O(1) 메모리표 (Engram · PLE)", en: "★ O(1) Memory Table (Engram · PLE)", shortKo: "★ 메모리표", shortEn: "★ MemTable" },
  { id: "giant_moe", ko: "초대형 MoE (T1 · T2)", en: "Frontier Giant MoE (T1 · T2)", shortKo: "초대형 MoE", shortEn: "Giant MoE" },
  { id: "local_moe", ko: "로컬 · 중형 MoE", en: "Local & Mid-Scale MoE", shortKo: "로컬·중형 MoE", shortEn: "Local MoE" },
  { id: "dense_hybrid", ko: "Dense · 하이브리드 LLM", en: "Dense & Hybrid LLM", shortKo: "Dense·하이브리드", shortEn: "Dense·Hybrid" },
  { id: "specialized", ko: "수학 · 멀티모달 · 오디오 · 비전 MoE", en: "Math · Multimodal · Audio · Vision", shortKo: "특화·멀티모달", shortEn: "Specialized" },
];

export const XrayApp: React.FC = () => {
  const { locale, setLocale } = useLocale();
  const isEn = locale === "en";
  const baseUrl = import.meta.env.BASE_URL || "/";

  const [theme, setTheme] = useState<"dark" | "light">(() => safeGetTheme(STORAGE_THEME));
  const [displayOpen, setDisplayOpen] = useState(false);
  const [beginnerMode, setBeginnerMode] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [shareFallbackUrl, setShareFallbackUrl] = useState<string | null>(null);
  const shareTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const shareReqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    const unsub = subscribeClipboardReq((seq) => {
      if (seq !== shareReqIdRef.current) setShareFallbackUrl(null);
    });
    return () => {
      unsub();
      mountedRef.current = false;
      if (isLatestClipboardReq(shareReqIdRef.current)) bumpClipboardReq();
      shareReqIdRef.current = 0;
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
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

  const [indexData, setIndexData] = useState<XrayIndexV1 | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);

  // Per-slug detail cache, loading & error isolation — NEVER locks app on one 404!
  const [detailCache, setDetailCache] = useState<Record<string, XrayDetailV1>>({});
  const [detailErrorBySlug, setDetailErrorBySlug] = useState<Record<string, string>>({});
  const [loadingSlug, setLoadingSlug] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [route, setRoute] = useState<XrayRouteState>(() => parseXrayHash(window.location.hash));
  const [lastValidSlug, setLastValidSlug] = useState<string>(DEFAULT_SLUG);
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState<SidebarGroupId | "all">("all");
  const [selectedBlock, setSelectedBlock] = useState<SelectedBlockTarget>({ kind: "layer", index: 0 });

  const sidebarRef = useRef<HTMLElement | null>(null);
  const activeItemRef = useRef<HTMLButtonElement | null>(null);
  const mobileModelBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);
  const wasMobileDrawerOpenRef = useRef(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    safeSetTheme(STORAGE_THEME, theme);
    consumeThemeQueryParam();
  }, [theme]);

  useEffect(() => {
    let alive = true;
    loadXrayIndex()
      .then((idx) => {
        if (alive) setIndexData(idx);
      })
      .catch((e) => {
        if (alive) setIndexError(String(e instanceof Error ? e.message : e));
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onNav = () => {
      hashReplacerRef.current?.cancel();
      const next = parseXrayHash(window.location.hash);
      setRoute((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    window.addEventListener("hashchange", onNav);
    window.addEventListener("popstate", onNav);
    return () => {
      window.removeEventListener("hashchange", onNav);
      window.removeEventListener("popstate", onNav);
    };
  }, []);

  // Dismiss stale manual share URL and invalidate pending clipboard promises on locale or route change
  useEffect(() => {
    if (isLatestClipboardReq(shareReqIdRef.current)) bumpClipboardReq();
    shareReqIdRef.current = 0;
    setShareFallbackUrl(null);
  }, [locale, route]);

  // Mobile model drawer focus management + Escape + Tab focus trap
  useEffect(() => {
    if (!wasMobileDrawerOpenRef.current && mobileDrawerOpen) {
      requestAnimationFrame(() => {
        mobileSearchRef.current?.focus();
      });
    } else if (wasMobileDrawerOpenRef.current && !mobileDrawerOpen) {
      mobileModelBtnRef.current?.focus();
    }
    wasMobileDrawerOpenRef.current = mobileDrawerOpen;
  }, [mobileDrawerOpen]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setMobileDrawerOpen(false);
        return;
      }
      if (e.key === "Tab" && mobileDrawerRef.current) {
        const focusables = Array.from(
          mobileDrawerRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !mobileDrawerRef.current.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [mobileDrawerOpen]);

  const hashReplacerRef = useRef<ReturnType<typeof createThrottledHashReplacer> | null>(null);
  if (!hashReplacerRef.current) {
    hashReplacerRef.current = createThrottledHashReplacer({ minIntervalMs: 120 });
  }
  useEffect(() => () => hashReplacerRef.current?.cancel(), []);

  const navigate = useCallback((next: XrayRouteState, replace = false) => {
    setRoute(next);
    const hash = buildXrayHash(next);
    if (replace) {
      hashReplacerRef.current?.replace(hash);
    } else {
      hashReplacerRef.current?.cancel();
      if (window.location.hash !== hash) {
        window.location.hash = hash;
      }
    }
  }, []);

  const okModels = useMemo(
    () => (indexData ? indexData.models.filter((m) => m.status === "ok") : []),
    [indexData],
  );

  // Strict requested-slug resolution! Never silently display DeepSeek when user requested an unsupported/gated model!
  const requestedInspect = useMemo(() => {
    if (!indexData) return { state: "loading" as const };
    if (route.invalidHash) return { state: "invalid_hash" as const };
    if (route.tab !== "inspect") return { state: "inactive" as const };

    const req = route.slug;
    if (!req) {
      const def =
        okModels.find((m) => m.slug === lastValidSlug) ||
        okModels.find((m) => m.slug === DEFAULT_SLUG) ||
        okModels[0];
      return def ? { state: "ok" as const, model: def } : { state: "not_found" as const, slug: "" };
    }
    const found = indexData.models.find((m) => m.slug === req);
    if (!found) {
      return { state: "not_found" as const, slug: req };
    }
    if (found.status !== "ok") {
      return { state: "skipped" as const, model: found };
    }
    return { state: "ok" as const, model: found };
  }, [indexData, route, okModels, lastValidSlug]);

  const activeSlug = requestedInspect.state === "ok" ? requestedInspect.model.slug : "";
  const activeDetail = activeSlug ? detailCache[activeSlug] || null : null;
  const activeDetailError = activeSlug ? detailErrorBySlug[activeSlug] || null : null;

  useEffect(() => {
    if (activeSlug) setLastValidSlug(activeSlug);
  }, [activeSlug]);

  // Fetch detail ONLY when on inspect tab with a valid ok slug, using AbortController so fast A->B->A never freezes!
  useEffect(() => {
    if (route.tab !== "inspect" || !activeSlug) {
      setLoadingSlug(null);
      return;
    }
    if (detailCache[activeSlug]) {
      setLoadingSlug(null);
      return;
    }
    const ctrl = new AbortController();
    setLoadingSlug(activeSlug);
    setDetailErrorBySlug((prev) => {
      if (!(activeSlug in prev)) return prev;
      const next = { ...prev };
      delete next[activeSlug];
      return next;
    });
    loadXrayDetail(activeSlug, ctrl.signal)
      .then((det) => {
        if (ctrl.signal.aborted) return;
        setDetailCache((prev) => ({ ...prev, [activeSlug]: det }));
        setLoadingSlug((cur) => (cur === activeSlug ? null : cur));
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        setDetailErrorBySlug((prev) => ({
          ...prev,
          [activeSlug]: String(e instanceof Error ? e.message : e),
        }));
        setLoadingSlug((cur) => (cur === activeSlug ? null : cur));
      });
    return () => {
      ctrl.abort();
    };
  }, [route.tab, activeSlug, detailCache, retryTick]);

  // FIX: Only auto-select default layer when switching to a NEW model slug (never overwrite Aux/MTP click when hash layerIdx clears!)
  const prevSlugRef = useRef<string | null>(null);
  const [invalidLayerNotice, setInvalidLayerNotice] = useState<number | null>(null);

  useEffect(() => {
    if (!activeDetail) return;
    const slugChanged = prevSlugRef.current !== activeDetail.slug;
    prevSlugRef.current = activeDetail.slug;

    if (route.layerIdx !== undefined) {
      if (activeDetail.layers.some((l) => l.index === route.layerIdx)) {
        setInvalidLayerNotice(null);
        setSelectedBlock({ kind: "layer", index: route.layerIdx });
        return;
      }
      setInvalidLayerNotice(route.layerIdx);
    } else {
      setInvalidLayerNotice(null);
      if (!slugChanged) return;
    }

    const memL = activeDetail.layers.find((l) => l.hasMemoryTable);
    const moeL = activeDetail.layers.find((l) => l.ffnKind === "moe");
    const firstL = memL || moeL || activeDetail.layers[0];
    if (firstL) setSelectedBlock({ kind: "layer", index: firstL.index });
    else if (activeDetail.mtpBlocks[0]) setSelectedBlock({ kind: "mtp", index: activeDetail.mtpBlocks[0].index ?? 0 });
    else if (activeDetail.auxBlocks[0]?.block) setSelectedBlock({ kind: "aux", block: activeDetail.auxBlocks[0].block });
  }, [activeDetail?.slug, route.layerIdx]);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return okModels.filter((m) => {
      if (!q && groupFilter !== "all" && classifySidebarGroup(m) !== groupFilter) return false;
      if (!q) return true;
      const hasMem = getRoleBytes(m.roleBytes, "memory_table") > 0;
      return (
        m.model.toLowerCase().includes(q) ||
        m.repoId.toLowerCase().includes(q) ||
        m.cat.toLowerCase().includes(q) ||
        (hasMem && (q.includes("engram") || q.includes("ple") || "engram".includes(q) || "ple".includes(q))) ||
        m.mixerKinds.some((x) => x.toLowerCase().includes(q)) ||
        m.quantProfile.primary.toLowerCase().includes(q)
      );
    });
  }, [okModels, search, groupFilter]);

  const groupedSidebar = useMemo(() => {
    const map = new Map<SidebarGroupId, XrayIndexModel[]>();
    for (const m of filteredModels) {
      const g = classifySidebarGroup(m);
      const list = map.get(g) || [];
      list.push(m);
      map.set(g, list);
    }
    return SIDEBAR_GROUPS.map((g) => [g, map.get(g.id) || []] as const).filter(([, list]) => list.length > 0);
  }, [filteredModels]);

  const selectModel = (slug: string) => {
    setMobileDrawerOpen(false);
    navigate({ tab: "inspect", slug });
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const handleSelectBlock = (target: SelectedBlockTarget) => {
    setSelectedBlock(target);
    if (target.kind === "layer" && activeSlug) {
      navigate({ tab: "inspect", slug: activeSlug, layerIdx: target.index }, true);
    } else if (activeSlug && route.layerIdx !== undefined) {
      // Clear stale /layer/<n> hash when inspecting aux or MTP blocks!
      navigate({ tab: "inspect", slug: activeSlug }, true);
    }
  };

  const plainSummary = useMemo(
    () => (activeDetail ? buildPlainModelSummary(activeDetail, locale) : null),
    [activeDetail, locale],
  );

  const inspectedModelForLinks = useMemo(() => {
    if (route.tab !== "inspect") return null;
    if (activeDetail) return activeDetail;
    if (requestedInspect.state === "ok" || requestedInspect.state === "skipped") {
      return requestedInspect.model;
    }
    return null;
  }, [route.tab, activeDetail, requestedInspect]);

  const appHrefs = useMemo(
    () =>
      resolveXrayCrossLinks({
        baseUrl,
        locale,
        route,
        currentHash: buildXrayHash(route),
        inspectedModel: inspectedModelForLinks,
      }),
    [baseUrl, locale, route, inspectedModelForLinks],
  );

  const handleShareLink = useCallback(() => {
    const shareUrl = buildShareablePageUrl(buildXrayHash(route), locale);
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
        flashShareStatus(isEn ? "Copied current X-Ray link!" : "현재 해부도 링크를 복사했습니다!");
      },
      () => {
        if (!isCurrentShare()) return;
        setShareFallbackUrl(shareUrl);
      },
    );
  }, [route, locale, isEn, flashShareStatus]);

  const xrayPageTitle = isEn ? "Open-Weight Model Layer & Expert X-Ray" : "오픈웨이트 모델 레이어 · 전문가 해부도";

  if (indexError) {
    return (
      <div className="min-h-screen pb-12">
        <ArkTopChrome
          appId="xray"
          title={xrayPageTitle}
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
            <strong>{isEn ? "Failed to load X-Ray index" : "모델 해부도 인덱스 로드 실패"}</strong>
            <p className="mt-1 font-mono text-xs">{indexError}</p>
          </div>
        </main>
      </div>
    );
  }

  if (!indexData) {
    return (
      <div className="min-h-screen pb-12">
        <ArkTopChrome
          appId="xray"
          title={xrayPageTitle}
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
          {isEn ? "Loading Real-Weight Layer & Expert X-Ray..." : "오픈웨이트 모델 레이어 · 전문가 해부도 불러오는 중..."}
        </main>
      </div>
    );
  }

  const pickOtherSlug = (left: string) => {
    const pref = left === "z-ai-glm-5-4" ? "deepseek-v4-1-flash-1214" : "z-ai-glm-5-4";
    if (okModels.some((m) => m.slug === pref) && pref !== left) return pref;
    return okModels.find((m) => m.slug !== left)?.slug || left;
  };

  const defaultCompareLeft = lastValidSlug || okModels[0]?.slug || "";
  const defaultCompareRight = pickOtherSlug(defaultCompareLeft);
  const compareSelection = resolveCompareSelection(indexData.models, route, defaultCompareLeft, defaultCompareRight);

  const renderSidebar = (searchInputRef?: React.RefObject<HTMLInputElement | null>) => (
    <div className="space-y-3">
      <div>
        <input
          ref={searchInputRef}
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={isEn ? "Search models" : "모델 검색"}
          placeholder={isEn ? `Search ${okModels.length} models, Engram, FP8...` : `${okModels.length}종 모델 · Engram · PLE · FP8 검색...`}
          className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none lg:min-h-[36px]"
        />
        <div className="mt-2 flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => {
              setGroupFilter("all");
              setSearch("");
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md px-2 py-0.5 text-3xs font-bold lg:min-h-0 lg:min-w-0 ${
              groupFilter === "all" && !search.trim()
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "bg-[var(--surface2)] text-[var(--muted)]"
            }`}
          >
            {isEn ? `All (${okModels.length})` : `전체 (${okModels.length})`}
          </button>
          {SIDEBAR_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                setGroupFilter(g.id);
                setSearch("");
              }}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md px-2 py-0.5 text-3xs font-semibold lg:min-h-0 lg:min-w-0 ${
                groupFilter === g.id && !search.trim()
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {(isEn ? g.shortEn : g.shortKo)}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {groupedSidebar.map(([grp, list]) => (
          <div key={grp.id}>
            <div className="mb-1 px-1 text-3xs font-extrabold uppercase tracking-wide text-[var(--muted)]">
              {isEn ? grp.en : grp.ko} ({list.length})
            </div>
            <div className="space-y-1">
              {list.map((m) => {
                const isAct = m.slug === activeSlug;
                const hasMem = getRoleBytes(m.roleBytes, "memory_table") > 0;
                return (
                  <button
                    key={m.slug}
                    ref={isAct ? activeItemRef : undefined}
                    type="button"
                    onClick={() => selectModel(m.slug)}
                    aria-current={isAct ? "true" : undefined}
                    className={`w-full rounded-xl border px-2.5 py-2 text-left transition ${
                      isAct
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-transparent bg-transparent text-[var(--text)] hover:bg-[var(--surface2)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-extrabold">{m.model}</span>
                      <span
                        className="shrink-0 font-mono text-3xs text-[var(--muted)]"
                        title={
                          !m.isComplete
                            ? isEn
                              ? `Partial sum (excludes unprobed: ${formatUnprobedByRoleSummary(m, locale)})`
                              : `부분 합계 (미측정 제외: ${formatUnprobedByRoleSummary(m, locale)})`
                            : undefined
                        }
                      >
                        {!m.isComplete ? `~${fmtGb(m.totalBytes, 0)} (${isEn ? "part" : "부분"})` : fmtGb(m.totalBytes, 0)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-3xs text-[var(--muted)]">
                      <span className="truncate">
                        {m.numLayers}L · {m.isMoe ? `${m.numExperts ?? "?"}E ${m.expertLayout}` : "Dense"}
                      </span>
                      <span className="shrink-0">
                        {hasMem ? "★PLE " : ""}
                        {m.quantProfile.primary}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const xraySections: ChromeSectionItem[] = [
    {
      id: "inspect",
      label: isEn ? "Layers" : "레이어",
      shortLabel: isEn ? "Layers" : "레이어",
      compactLabel: isEn ? "Layers" : "레이어",
      active: route.tab === "inspect",
      onSelect: () => {
        setMobileDrawerOpen(false);
        navigate({ tab: "inspect", slug: lastValidSlug });
        window.scrollTo({ top: 0, behavior: "auto" });
      },
    },
    {
      id: "compare",
      label: isEn ? "Compare" : "구조 비교",
      shortLabel: isEn ? "Compare" : "구조 비교",
      compactLabel: isEn ? "Compare" : "구조 비교",
      active: route.tab === "compare",
      onSelect: () => {
        setMobileDrawerOpen(false);
        navigate({
          tab: "compare",
          compareLeft: route.compareLeft ?? defaultCompareLeft,
          compareRight: route.compareRight ?? defaultCompareRight,
        });
        window.scrollTo({ top: 0, behavior: "auto" });
      },
    },
    {
      id: "directory",
      label: isEn ? `Directory (${indexData.stats.totalTargeted})` : `대상 목록 (${indexData.stats.totalTargeted})`,
      shortLabel: isEn ? "Directory" : "대상 목록",
      compactLabel: isEn ? "Directory" : "대상 목록",
      active: route.tab === "directory",
      onSelect: () => {
        setMobileDrawerOpen(false);
        navigate({ tab: "directory" });
        window.scrollTo({ top: 0, behavior: "auto" });
      },
    },
  ];

  const xrayContextActions =
    route.tab === "inspect" ? (
      <>
        <button
          ref={mobileModelBtnRef}
          type="button"
          onClick={() => {
            setDisplayOpen(false);
            setMobileDrawerOpen((o) => !o);
          }}
          aria-expanded={mobileDrawerOpen}
          aria-haspopup="dialog"
          className="ark-chrome-focus ark-chrome-dock-btn inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-bold text-[var(--text)] hover:border-[var(--accent)] lg:hidden"
        >
          {isEn ? "Models" : "모델"}
        </button>
        <button
          type="button"
          aria-pressed={beginnerMode}
          onClick={() => setBeginnerMode((b) => !b)}
          className={`ark-chrome-focus ark-chrome-dock-btn inline-flex items-center whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
            beginnerMode
              ? "border-[var(--ok)] bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]"
              : "border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
          }`}
        >
          <span className="ark-chrome-wide-only">
            {beginnerMode ? (isEn ? "Beginner Guide ON" : "초보자 해설 ON") : isEn ? "Beginner Guide OFF" : "초보자 해설 OFF"}
          </span>
          <span className="ark-chrome-mid-only">
            {beginnerMode ? (isEn ? "Guide ON" : "해설 ON") : isEn ? "Guide OFF" : "해설 OFF"}
          </span>
          <span className="ark-chrome-narrow-only">
            {beginnerMode ? (isEn ? "Guide ON" : "해설 ON") : isEn ? "Guide OFF" : "해설 OFF"}
          </span>
        </button>
      </>
    ) : null;

  return (
    <div className="min-h-screen pb-12">
      <ArkTopChrome
        appId="xray"
        title={xrayPageTitle}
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
        sections={xraySections}
        sectionsAriaLabel={isEn ? "X-Ray sections" : "해부도 섹션"}
        contextActions={xrayContextActions}
      />

      <main id="ark-main-content" tabIndex={-1} className="ark-shell px-3 pt-4 outline-none sm:px-5">
        {route.tab === "directory" ? (
          <DirectorySection
            models={indexData.models}
            baseUrl={baseUrl}
            locale={locale}
            onInspect={(slug) => selectModel(slug)}
            onCompare={(slug) => navigate({ tab: "compare", compareLeft: slug, compareRight: pickOtherSlug(slug) })}
          />
        ) : route.tab === "compare" ? (
          <ModelCompareSection
            models={indexData.models}
            selection={compareSelection}
            onChangePair={(l, r) => navigate({ tab: "compare", compareLeft: l, compareRight: r })}
            onInspect={(slug) => selectModel(slug)}
            theme={theme}
            locale={locale}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[270px_minmax(0,1fr)]">
            <div className="min-w-0 lg:hidden">
              <button
                type="button"
                aria-expanded={mobileDrawerOpen}
                aria-haspopup="dialog"
                onClick={() => setMobileDrawerOpen((o) => !o)}
                className="flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-left text-xs font-extrabold text-[var(--text)]"
              >
                <span className="min-w-0 break-all">
                  {isEn ? "Select Model" : "해부할 모델 선택"}: {activeDetail?.model || route.slug || lastValidSlug}
                </span>
                <span className="shrink-0">{mobileDrawerOpen ? "▲" : "▼"}</span>
              </button>
            </div>

            {mobileDrawerOpen &&
              typeof document !== "undefined" &&
              createPortal(
                <div className="fixed inset-0 z-40 lg:hidden" role="presentation">
                  <div
                    className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
                    onClick={() => setMobileDrawerOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    ref={mobileDrawerRef}
                    role="dialog"
                    aria-modal="true"
                    aria-label={isEn ? "Select X-Ray model" : "해부할 모델 선택"}
                    className="ark-card fixed inset-x-2 top-[calc(var(--content-top)+4px)] z-50 flex max-h-[calc(100dvh-var(--content-top)-1rem)] flex-col overflow-hidden rounded-2xl shadow-2xl"
                  >
                    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2">
                      <strong className="text-xs font-extrabold text-[var(--text)]">
                        {isEn ? `Select Model (${okModels.length})` : `해부할 모델 선택 (${okModels.length}종)`}
                      </strong>
                      <button
                        type="button"
                        onClick={() => setMobileDrawerOpen(false)}
                        aria-label={isEn ? "Close" : "닫기"}
                        className="ark-chrome-focus min-h-[44px] min-w-[44px] rounded-lg border border-[var(--border)] px-2 text-xs font-bold hover:bg-[var(--surface2)]"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto p-3">{renderSidebar(mobileSearchRef)}</div>
                  </div>
                </div>,
                document.body,
              )}

            <aside
              ref={sidebarRef}
              className="ark-card hidden max-h-[calc(100dvh-var(--content-top)-1rem)] overflow-y-auto rounded-2xl p-3 lg:sticky lg:top-[var(--content-top)] lg:block"
            >
              {renderSidebar()}
            </aside>

            <div className="min-w-0 space-y-4">
              {/* Explicit handling for invalid hash / skipped / unsupported slug */}
              {requestedInspect.state === "invalid_hash" ? (
                <div className="ark-card rounded-2xl p-6 text-sm">
                  <strong className="text-[var(--b-warn-fg)]">
                    {isEn ? "Malformed URL hash" : "잘못 인코딩된 URL 경로입니다"}
                  </strong>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {isEn ? "Select any dissected model from the sidebar or open the directory." : "좌측 사이드바에서 모델을 선택하거나 전체 DB 표로 이동하세요."}
                  </p>
                  <button
                    type="button"
                    onClick={() => selectModel(DEFAULT_SLUG)}
                    className="mt-3 rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--on-accent)]"
                  >
                    {isEn ? "Open Default Model" : "대표 모델 열기"}
                  </button>
                </div>
              ) : requestedInspect.state === "skipped" ? (
                <div className="ark-card rounded-2xl p-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold text-[var(--text)]">{requestedInspect.model.model}</h2>
                    <span className="rounded-md bg-[var(--b-warn-bg)] px-2 py-0.5 font-mono text-3xs font-bold text-[var(--b-warn-fg)]">
                      {requestedInspect.model.status}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-[var(--muted)]">
                    {isEn
                      ? `Real-weight safetensors header dissection is unavailable for this repository (${requestedInspect.model.statusNote || requestedInspect.model.status}). We never use personal auth tokens or fabricate layer tensors.`
                      : `이 저장소는 비인증 공개 safetensors 헤더 해부가 불가합니다 (${requestedInspect.model.statusNote || requestedInspect.model.status}). 개인 토큰을 쓰거나 텐서 구조를 추정·대체하지 않습니다.`}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
                    <a
                      href={requestedInspect.model.repoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-[var(--accent)]"
                    >
                      {requestedInspect.model.repoId} ↗
                    </a>
                    <a
                      href={buildMainArkUrlFromXray(baseUrl, `#/wb/${encodeURIComponent(requestedInspect.model.slug)}`, locale)}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-[var(--text)]"
                    >
                      {isEn ? "Open in Model Ark ↗" : "방주 워크벤치로 돌아가기 ↗"}
                    </a>
                    <button
                      type="button"
                      onClick={() => navigate({ tab: "directory" })}
                      className="rounded-xl bg-[var(--accent)] px-3 py-1.5 text-[var(--on-accent)]"
                    >
                      {isEn ? `Browse Dissected DB (${okModels.length})` : `해부 완료 ${okModels.length}종 보기`}
                    </button>
                  </div>
                </div>
              ) : requestedInspect.state === "not_found" ? (
                <div className="ark-card rounded-2xl p-6">
                  <h2 className="text-base font-extrabold text-[var(--text)]">
                    {isEn ? "Model not in X-Ray Safetensors Scope" : "현재 X-Ray 해부 대상 외 모델입니다"}
                  </h2>
                  <p className="mt-1 break-all font-mono text-xs text-[var(--muted)] [overflow-wrap:anywhere]">slug: {requestedInspect.slug || "(empty)"}</p>
                  <p className="mt-2 text-xs text-[var(--muted)]">
                    {isEn
                      ? `Layer X-Ray covers Sheet-1 official MoE & flagship Dense/Hybrid LLM safetensors repositories (${okModels.length} dissected out of ${indexData.models.length} targets). Uncensored derivatives, datasets, and non-LLM media models are browsable in Model Ark.`
                      : `레이어 해부도 v1은 Sheet-1 공식 MoE 및 대표 Dense·하이브리드 LLM 원본(대상 ${indexData.models.length}종 중 ${okModels.length}종 실물 해부 완료)을 대상으로 합니다. 파생·미디어·데이터셋 모델은 모델 방주에서 확인하실 수 있습니다.`}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
                    {requestedInspect.slug ? (
                      <a
                        href={buildMainArkUrlFromXray(baseUrl, `#/wb/${encodeURIComponent(requestedInspect.slug)}`, locale)}
                        className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-[var(--text)]"
                      >
                        {isEn ? "Back to Model Ark ↗" : "방주에서 이 모델 보기 ↗"}
                      </a>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => navigate({ tab: "directory" })}
                      className="rounded-xl bg-[var(--accent)] px-3 py-1.5 text-[var(--on-accent)]"
                    >
                      {isEn ? `Browse All ${okModels.length} Dissected Models` : `해부 완료 ${okModels.length}종 DB 열기`}
                    </button>
                  </div>
                </div>
              ) : activeDetailError ? (
                /* Scoped detail fetch error with Retry (app & navigation stay 100% unlocked!) */
                <div className="ark-card rounded-2xl p-6 text-sm">
                  <strong className="break-all text-[var(--err)] [overflow-wrap:anywhere]">
                    {isEn ? `Failed to load detail JSON for ${activeSlug}` : `${activeSlug} 상세 데이터 로드 실패`}
                  </strong>
                  <p className="mt-1 break-all font-mono text-xs text-[var(--muted)] [overflow-wrap:anywhere]">{activeDetailError}</p>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setRetryTick((t) => t + 1)}
                      className="rounded-xl bg-[var(--accent)] px-3 py-1.5 text-[var(--on-accent)]"
                    >
                      {isEn ? "Retry" : "다시 시도"}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate({ tab: "directory" })}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-[var(--text)]"
                    >
                      {isEn ? "Open Directory" : "전체 목록으로"}
                    </button>
                  </div>
                </div>
              ) : !activeDetail || (loadingSlug === activeSlug && !activeDetail) ? (
                <div className="ark-card rounded-2xl p-8 text-center text-sm text-[var(--muted)]">
                  {isEn ? `Loading ${activeSlug} safetensors anatomy...` : `${activeSlug} 실물 레이어 데이터 불러오는 중...`}
                </div>
              ) : (
                <>
                  {/* Model Hero & Plain Summary Card */}
                  <div className="ark-card rounded-2xl p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg font-extrabold text-[var(--text)] sm:text-xl">{activeDetail.model}</h2>
                          <span className="rounded-md bg-[var(--b-nat-bg)] px-2 py-0.5 font-mono text-3xs font-bold text-[var(--b-nat-fg)]">
                            {activeDetail.quantProfile.primary}
                          </span>
                          {activeDetail.isMoe ? (
                            <span className="rounded-md bg-[var(--b-ok-bg)] px-2 py-0.5 font-mono text-3xs font-bold text-[var(--b-ok-fg)]">
                              MoE {activeDetail.numExperts ?? "?"}E / Top-{activeDetail.numActiveExperts ?? "?"} · {activeDetail.expertLayout}
                            </span>
                          ) : (
                            <span className="rounded-md bg-[var(--surface2)] px-2 py-0.5 font-mono text-3xs font-bold text-[var(--muted)]">
                              Dense
                            </span>
                          )}
                          {getRoleBytes(activeDetail.roleBytes, "memory_table") > 0 ? (
                            <span className="rounded-md bg-[var(--b-custom-bg)] px-2 py-0.5 font-mono text-3xs font-bold text-[var(--b-custom-fg)]">
                              ★ Engram/PLE {fmtGb(getRoleBytes(activeDetail.roleBytes, "memory_table"), 1)}
                            </span>
                          ) : null}
                          {activeDetail.lic ? (
                            <span className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 font-mono text-3xs font-semibold text-[var(--muted)]">
                              {isEn ? "Upstream:" : "원본:"} {activeDetail.lic}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-3xs text-[var(--muted)]">
                          <a
                            href={activeDetail.repoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--accent)] hover:underline"
                          >
                            {activeDetail.repoId} ↗
                          </a>
                          <span>·</span>
                          <span>commit {(activeDetail.commitSha || "main").slice(0, 10)}</span>
                          <span>·</span>
                          <span>
                            {activeDetail.headerCoverage === "all_shards"
                              ? isEn
                                ? `All ${activeDetail.totalShards} Shards Probed`
                                : `전 샤드 실측 (${activeDetail.probedShards}/${activeDetail.totalShards})`
                              : isEn
                                ? `Index 100% + ${activeDetail.probedShards}/${activeDetail.totalShards} Rep Shards`
                                : `전체 인덱스 + 대표 샤드 ${activeDetail.probedShards}/${activeDetail.totalShards} 실측`}
                          </span>
                          {activeDetail.byteBalancePct !== null ? (
                            <>
                              <span>·</span>
                              <span>
                                {isEn ? "Balance" : "정합"} {activeDetail.byteBalancePct}%
                              </span>
                            </>
                          ) : null}
                          {activeDetail.unprobedTensors > 0 ? (
                            <>
                              <span>·</span>
                              <span className="text-[var(--b-warn-fg)]">
                                {isEn
                                  ? `unprobed=${activeDetail.unprobedTensors} (${formatUnprobedByRoleSummary(activeDetail, locale)})`
                                  : `미측정 ${activeDetail.unprobedTensors}키 (${formatUnprobedByRoleSummary(activeDetail, locale)})`}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-3xs font-bold">
                        <button
                          type="button"
                          onClick={() =>
                            navigate({
                              tab: "compare",
                              compareLeft: activeDetail.slug,
                              compareRight: pickOtherSlug(activeDetail.slug),
                            })
                          }
                          className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-[var(--text)] hover:border-[var(--accent)]"
                        >
                          {isEn ? "Compare Diff" : "타 모델 비교"}
                        </button>
                        {!activeDetail.isHelper ? (
                          <a
                            href={buildMainArkUrlFromXray(baseUrl, `#/wb/${encodeURIComponent(activeDetail.slug)}`, locale)}
                            className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-[var(--text)] hover:border-[var(--accent)]"
                          >
                            {isEn ? "VRAM Workbench ↗" : "방주 워크벤치 ↗"}
                          </a>
                        ) : null}
                        {activeDetail.archFamily ? (
                          <a
                            href={buildAtlasUrlFromXray(baseUrl, activeDetail.archFamily, locale, activeDetail.slug)}
                            className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-[var(--text)] hover:border-[var(--accent)]"
                          >
                            {isEn ? "Papers & Origin ↗" : "도감·논문 원리 ↗"}
                          </a>
                        ) : null}
                        <a
                          href={buildAtlasSubpageUrl(baseUrl, { tab: "graph", modelSlug: activeDetail.slug }, locale, {
                            explicitLang: true,
                          })}
                          className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[var(--accent)] hover:border-[var(--accent)]"
                        >
                          {isEn ? "Structure Graph ↗" : "구조 유사도 그래프 ↗"}
                        </a>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                      {[
                        {
                          k: activeDetail.isComplete
                            ? activeDetail.headerCoverage === "all_shards" && activeDetail.propagatedTensors === 0
                              ? isEn
                                ? "Total Size (Exact)"
                                : "실측 총용량"
                              : isEn
                                ? "Total Size (Rep.+Prop.)"
                                : "대표 헤더 합계 (전파 포함)"
                            : activeDetail.propagatedTensors > 0
                              ? isEn
                                ? `Partial Est. (${activeDetail.unprobedTensors} unprobed · incl. prop.)`
                                : `부분 추정 합계 (전파 포함 · 미측정 ${activeDetail.unprobedTensors}키 제외)`
                              : isEn
                                ? `Known Size (${activeDetail.unprobedTensors} unprobed)`
                                : `측정분 합계 (미측정 ${activeDetail.unprobedTensors}키)`,
                          v: activeDetail.isComplete ? fmtGb(activeDetail.totalBytes) : `~${fmtGb(activeDetail.totalBytes)}`,
                        },
                        {
                          k: activeDetail.isComplete
                            ? isEn
                              ? "Logical Params"
                              : "논리 파라미터"
                            : activeDetail.propagatedTensors > 0
                              ? isEn
                                ? "Partial Est. Params (incl. prop.)"
                                : "부분 추정 파라미터 (전파 포함)"
                              : isEn
                                ? "Known Params (Partial)"
                                : "측정 파라미터 (부분)",
                          v: activeDetail.isComplete
                            ? fmtParams(activeDetail.totalParamsExtracted)
                            : `~${fmtParams(activeDetail.totalParamsExtracted)}`,
                        },
                        {
                          k: isEn ? "Hidden / Vocab" : "Hidden / Vocab",
                          v: `${activeDetail.hiddenSize ?? "?"} / ${activeDetail.vocabSize ? `${Math.round(activeDetail.vocabSize / 1000)}K` : "?"}`,
                        },
                        {
                          k: isEn ? "Heads (Q/KV · Dim)" : "헤드(Q/KV · 폭)",
                          v: `${activeDetail.configSummary.numAttnHeads ?? "?"}/${activeDetail.configSummary.numKvHeads ?? "?"} · ${activeDetail.configSummary.qkHeadDim ?? activeDetail.configSummary.headDim ?? "?"}${activeDetail.configSummary.vHeadDim && activeDetail.configSummary.vHeadDim !== (activeDetail.configSummary.qkHeadDim ?? activeDetail.configSummary.headDim) ? `/v${activeDetail.configSummary.vHeadDim}` : ""}${activeDetail.configSummary.globalHeadDim && activeDetail.configSummary.globalHeadDim !== (activeDetail.configSummary.qkHeadDim ?? activeDetail.configSummary.headDim) ? `/g${activeDetail.configSummary.globalHeadDim}` : ""}`,
                        },
                        {
                          k: isEn ? "Tied Emb" : "임베딩 공유",
                          v:
                            activeDetail.tieWordEmbeddings === null
                              ? "?"
                              : activeDetail.tieWordEmbeddings
                                ? isEn
                                  ? "Tied"
                                  : "공유(Tied)"
                                : isEn
                                  ? "Separate"
                                  : "분리",
                        },
                        {
                          k: isEn ? "Tensors / Profiles" : "텐서 / 고유층형",
                          v: `${activeDetail.totalTensors.toLocaleString()} / ${Object.keys(activeDetail.layerProfiles).length}`,
                        },
                      ].map((item) => (
                        <div key={item.k} className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5">
                          <div className="text-3xs text-[var(--muted)]">{item.k}</div>
                          <div className="font-mono text-xs font-extrabold text-[var(--text)]">{item.v}</div>
                        </div>
                      ))}
                    </div>

                    {activeDetail.configSummary.hybridAttnSummary || activeDetail.configSummary.indexerSummary || activeDetail.configSummary.indexerTypesSchedule || (activeDetail.configSummary.compressRatios && activeDetail.configSummary.compressRatios.length > 0) ? (
                      <div className="mt-2 flex flex-wrap gap-1.5 text-3xs font-mono text-[var(--muted)]">
                        {activeDetail.configSummary.hybridAttnSummary ? (
                          <span className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5">
                            Hybrid: {activeDetail.configSummary.hybridAttnSummary}
                          </span>
                        ) : null}
                        {activeDetail.configSummary.indexerSummary ? (
                          <span
                            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5"
                            title={activeDetail.configSummary.indexerTypesSchedule || undefined}
                          >
                            Indexer: {activeDetail.configSummary.indexerSummary}
                            {activeDetail.configSummary.indexerTypesSchedule
                              ? ` (${activeDetail.configSummary.indexerSummary.includes(" active / ") ? "raw cfg: " : ""}${activeDetail.configSummary.indexerTypesSchedule.length > 60 ? `${activeDetail.configSummary.indexerTypesSchedule.slice(0, 57)}…` : activeDetail.configSummary.indexerTypesSchedule})`
                              : ""}
                          </span>
                        ) : null}
                        {activeDetail.configSummary.compressRatiosSchedule || (activeDetail.configSummary.compressRatios && activeDetail.configSummary.compressRatios.length > 0) ? (
                          <span
                            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5"
                            title={activeDetail.configSummary.compressRatiosSchedule || undefined}
                          >
                            compress_ratios:{" "}
                            {activeDetail.configSummary.compressRatiosSchedule
                              ? activeDetail.configSummary.compressRatiosSchedule.length > 72
                                ? `${activeDetail.configSummary.compressRatiosSchedule.slice(0, 69)}…`
                                : activeDetail.configSummary.compressRatiosSchedule
                              : `[${activeDetail.configSummary.compressRatios?.join(", ")}]`}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {invalidLayerNotice !== null ? (
                      <div className="mt-2 rounded-xl border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-3 py-1.5 text-2xs font-semibold text-[var(--b-warn-fg)]">
                        {isEn
                          ? `Layer #${invalidLayerNotice} does not exist in ${activeDetail.model} — showing default layer.`
                          : `${activeDetail.model}에 Layer #${invalidLayerNotice}이(가) 존재하지 않아 기본 레이어를 표시합니다.`}
                      </div>
                    ) : null}

                    {plainSummary ? (
                      <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3 text-2xs">
                        <div className="font-extrabold text-[var(--text)]">{plainSummary.headline}</div>
                        {beginnerMode ? (
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[var(--muted)]">
                            {plainSummary.bullets.map((b, i) => (
                              <li key={i}>{b}</li>
                            ))}
                            <li>{plainSummary.expertLayoutNote}</li>
                          </ul>
                        ) : (
                          <div className="mt-1 font-mono text-3xs text-[var(--accent)]">{plainSummary.offloadHighlight}</div>
                        )}
                      </div>
                    ) : null}
                  </div>

                  <LayerStripSvg
                    detail={activeDetail}
                    selected={selectedBlock}
                    onSelect={handleSelectBlock}
                    theme={theme}
                    locale={locale}
                  />

                  <LayerInspector
                    detail={activeDetail}
                    selected={selectedBlock}
                    theme={theme}
                    locale={locale}
                    beginnerMode={beginnerMode}
                  />

                  <SurgeryQuantLab detail={activeDetail} baseUrl={baseUrl} locale={locale} />
                </>
              )}
            </div>
          </div>
        )}

        <footer className="mt-8 border-t border-[var(--border)] pt-4 text-center text-3xs text-[var(--muted)]">
          <p>
            {isEn
              ? "100% static public metadata database parsed from unauthenticated Hugging Face config.json & safetensors headers (upstream model weights retain their own licenses; zero browser probing)."
              : "100% 공개 정적 메타데이터 DB — 비인증 Hugging Face config.json 및 safetensors 헤더에서 추출 (각 모델 원본 가중치는 고유 업스트림 라이선스를 따르며, 브라우저 프로빙 0%)."}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-3 font-mono">
            <span className="rounded bg-[var(--b-custom-bg)] px-1.5 py-0.5 font-bold text-[var(--b-custom-fg)]">
              X-Ray {APP_VERSION}
            </span>
            <a href={`${baseUrl}data/xray-index.json`} className="hover:text-[var(--accent)] hover:underline">
              xray-index.json
            </a>
            <a href={`${baseUrl}data/xray-summary.jsonl`} className="hover:text-[var(--accent)] hover:underline">
              xray-summary.jsonl (LLM Feed)
            </a>
            <a href={`${baseUrl}schemas/xray.schema.json`} className="hover:text-[var(--accent)] hover:underline">
              xray.schema.json
            </a>
            <a href={`${baseUrl}llms.txt`} className="hover:text-[var(--accent)] hover:underline">
              llms.txt
            </a>
            <a href={`${baseUrl}LICENSE.txt`} className="hover:text-[var(--accent)] hover:underline">
              MITNC-1.0
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
};
