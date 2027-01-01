/* Pure Cross-App Deep-Link & Explicit-Language URL Resolver (Zero DOM, Zero Heavy Runtime Imports, Zero Browser API Probing)
 * Keeps top switcher and body cross-links 100% consistent across:
 *   - Ark    (`/`)
 *   - Atlas  (`/atlas/`)
 *   - X-Ray  (`/xray/`)
 */
import type { AtlasIndexes, AtlasRouteState } from "./archAtlas";
import type { XrayIndexModel, XrayRouteState } from "./xray";
import type { CatalogRow, Locale, TopView } from "./types";

export type ArkAppId = "ark" | "atlas" | "xray";
export type XrayModelAvailability = "ok" | "skipped" | "missing" | "unknown";
export type XrayIndexLoadState = "loading" | "loaded" | "error";

export interface AppLinkTarget {
  href: string;
  /** Optional contextual description when destination falls back (e.g., skipped model or directory). */
  hint?: string;
}

export interface CrossAppHrefs {
  ark: AppLinkTarget;
  atlas: AppLinkTarget;
  xray: AppLinkTarget;
}

export type SiteBridgeId = "portal" | "blog" | "ark" | "chronicle" | "weightdock";

export interface SiteBridgeItem {
  id: SiteBridgeId;
  href: string;
  label: string;
  current: boolean;
}

export interface SiteBridgeEnv {
  portalRoot?: string;
  timelinePath?: string;
  weightdockPath?: string;
  blogUrl?: string;
}

function normBase(baseUrl: string): string {
  return baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
}

function readEnvStr(key: keyof ImportMetaEnv): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return (env?.[key] || "").trim();
}

/** Resolve Atlas app root path (supports hoisted portal `/atlas/` or standalone `<base>atlas/`). */
export function getAtlasBasePath(baseUrl: string, override?: string): string {
  const raw = (override ?? readEnvStr("VITE_ATLAS_PATH")).trim();
  return raw ? normBase(raw) : `${normBase(baseUrl)}atlas/`;
}

/** Resolve X-Ray app root path (supports hoisted portal `/xray/` or standalone `<base>xray/`). */
export function getXrayBasePath(baseUrl: string, override?: string): string {
  const raw = (override ?? readEnvStr("VITE_XRAY_PATH")).trim();
  return raw ? normBase(raw) : `${normBase(baseUrl)}xray/`;
}

/** Resolve public canonical site base URL for Markdown/JSON exports (portal or standalone Pages). */
export function getPublicSiteBaseUrl(): string {
  const origin = (readEnvStr("VITE_SITE_ORIGIN") || "https://arknill.github.io").replace(/\/+$/, "");
  const base = normBase(readEnvStr("VITE_BASE_PATH") || "/open-weight-model-ark-202612/");
  return `${origin}${base}`;
}

/** Build public cross-site navigation links (standalone 3-site bridge or full portal navigation when env vars are set). */
export function buildSiteBridgeLinks(
  baseUrl: string,
  locale: Locale,
  envOverride?: SiteBridgeEnv,
): ReadonlyArray<SiteBridgeItem> {
  const isEn = locale === "en";
  const portalRoot = (envOverride?.portalRoot ?? readEnvStr("VITE_PORTAL_ROOT")).trim();
  const timelinePath = (envOverride?.timelinePath ?? readEnvStr("VITE_TIMELINE_PATH")).trim();
  const weightdockPath = (envOverride?.weightdockPath ?? readEnvStr("VITE_WEIGHTDOCK_PATH")).trim();
  const blogUrl = (envOverride?.blogUrl ?? readEnvStr("VITE_BLOG_URL")).trim();

  if (portalRoot || weightdockPath || blogUrl) {
    const items: SiteBridgeItem[] = [];
    if (portalRoot) {
      items.push({
        id: "portal",
        href: `${normBase(portalRoot)}?lang=${locale}`,
        label: isEn ? "Portal" : "포털",
        current: false,
      });
    }
    items.push({
      id: "ark",
      href: `${normBase(baseUrl)}?lang=${locale}`,
      label: isEn ? "Model Ark" : "모델 방주",
      current: true,
    });
    if (timelinePath) {
      items.push({
        id: "chronicle",
        href: `${normBase(timelinePath)}?lang=${locale}`,
        label: isEn ? "Timeline" : "연대기",
        current: false,
      });
    }
    if (weightdockPath) {
      items.push({
        id: "weightdock",
        href: `${normBase(weightdockPath)}?lang=${locale}`,
        label: "WeightDock",
        current: false,
      });
    }
    if (blogUrl) {
      const cleanBlog = normBase(blogUrl);
      items.push({
        id: "blog",
        href: isEn ? cleanBlog : `${cleanBlog}ko/`,
        label: isEn ? "Blog" : "블로그",
        current: false,
      });
    }
    return items;
  }

  return [
    {
      id: "blog",
      href: isEn ? "/" : "/ko/",
      label: isEn ? "Blog" : "블로그",
      current: false,
    },
    {
      id: "ark",
      href: `${normBase(baseUrl)}?lang=${locale}`,
      label: isEn ? "Model Ark" : "모델 방주",
      current: true,
    },
    {
      id: "chronicle",
      href: `${normBase(timelinePath || "/llm-chronicle/")}?lang=${locale}`,
      label: isEn ? "LLM Chronicle" : "LLM 연대기",
      current: false,
    },
  ];
}

function formatAtlasHashLite(state: AtlasRouteState): string {
  const qs = new URLSearchParams();
  if (state.tab === "matrix") {
    if (state.mechanismId) qs.set("mech", state.mechanismId);
    if (state.compareLeft && state.compareRight) {
      qs.set("left", state.compareLeft);
      qs.set("right", state.compareRight);
    }
    const q = qs.toString();
    return `#/matrix${q ? `?${q}` : ""}`;
  }
  if (state.tab === "models") {
    if (state.mechanismId) qs.set("mech", state.mechanismId);
    if (state.orgId) qs.set("org", state.orgId);
    if (state.modelSlug) qs.set("slug", state.modelSlug);
    const q = qs.toString();
    const base = state.familyId ? `#/models/${encodeURIComponent(state.familyId)}` : "#/models";
    return `${base}${q ? `?${q}` : ""}`;
  }
  if (state.tab === "orgs") {
    return state.orgId ? `#/orgs/${encodeURIComponent(state.orgId)}` : "#/orgs";
  }
  if (state.tab === "roadmap") {
    if (state.trackId) qs.set("track", state.trackId);
    const q = qs.toString();
    return `#/roadmap${q ? `?${q}` : ""}`;
  }
  if (state.tab === "papers") {
    if (state.paperModelId) qs.set("model", state.paperModelId);
    if (state.modelSlug) qs.set("slug", state.modelSlug);
    const q = qs.toString();
    const base = state.paperId ? `#/papers/${encodeURIComponent(state.paperId)}` : "#/papers";
    return `${base}${q ? `?${q}` : ""}`;
  }
  if (state.nodeId) qs.set("node", state.nodeId);
  if (state.modelSlug) qs.set("slug", state.modelSlug);
  const q = qs.toString();
  const base = state.familyId ? `#/arch/${encodeURIComponent(state.familyId)}` : "#/arch";
  return `${base}${q ? `?${q}` : ""}`;
}

function formatXrayHashLite(route: XrayRouteState): string {
  if (route.tab === "directory") return "#/directory";
  if (route.tab === "compare") {
    if (route.compareLeft !== undefined || route.compareRight !== undefined) {
      return `#/compare/${encodeURIComponent(route.compareLeft || "")}/${encodeURIComponent(route.compareRight || "")}`;
    }
    return "#/compare";
  }
  if (route.slug) {
    if (route.layerIdx !== undefined && route.layerIdx >= 0) {
      return `#/model/${encodeURIComponent(route.slug)}/layer/${route.layerIdx}`;
    }
    return `#/model/${encodeURIComponent(route.slug)}`;
  }
  return "#/";
}

function arkUrl(baseUrl: string, hashPath: string, locale: Locale): string {
  return `${normBase(baseUrl)}?lang=${locale}${hashPath}`;
}

function atlasUrl(baseUrl: string, state: AtlasRouteState, locale: Locale): string {
  return `${getAtlasBasePath(baseUrl)}?lang=${locale}${formatAtlasHashLite(state)}`;
}

function xrayUrl(baseUrl: string, route: XrayRouteState, locale: Locale): string {
  return `${getXrayBasePath(baseUrl)}?lang=${locale}${formatXrayHashLite(route)}`;
}

/** Build a URL with explicit `?lang=ko|en` on the outer query while keeping the hash intact. */
export function buildExplicitLangUrl(pathWithOptionalQuery: string, hash: string, locale: Locale): string {
  const normHash = hash ? (hash.startsWith("#") ? hash : `#${hash}`) : "";
  const url = new URL(pathWithOptionalQuery, "https://ark.invalid");
  url.searchParams.delete("theme");
  url.searchParams.set("lang", locale);
  return `${url.pathname}${url.search}${normHash}`;
}

/** Build a shareable absolute URL (or path+query+hash in SSR/Node) with explicit `?lang=ko|en`. */
export function buildShareablePageUrl(
  hash: string,
  locale: Locale,
  locationLike?: { origin: string; pathname: string; search?: string },
): string {
  const normHash = hash ? (hash.startsWith("#") ? hash : `#${hash}`) : "#/";
  const loc =
    locationLike ??
    (typeof window !== "undefined"
      ? { origin: window.location.origin, pathname: window.location.pathname, search: window.location.search }
      : null);
  if (loc) {
    const url = new URL(`${loc.origin}${loc.pathname}${loc.search || ""}`);
    url.searchParams.delete("theme");
    url.searchParams.set("lang", locale);
    return `${url.origin}${url.pathname}${url.search}${normHash}`;
  }
  return `?lang=${locale}${normHash}`;
}

/** Build a lookup map of slug -> "ok" | "skipped" from the loaded X-Ray index. */
export function buildXrayStatusMap(
  models: ReadonlyArray<Pick<XrayIndexModel, "slug" | "status">>,
): Map<string, "ok" | "skipped"> {
  const map = new Map<string, "ok" | "skipped">();
  for (const m of models) {
    map.set(m.slug, m.status === "ok" ? "ok" : "skipped");
  }
  return map;
}

export function getXrayAvailability(
  slug: string | null | undefined,
  statusMap: ReadonlyMap<string, "ok" | "skipped"> | null | undefined,
): XrayModelAvailability {
  if (!slug) return "missing";
  if (!statusMap) return "unknown";
  const st = statusMap.get(slug);
  if (st === "ok") return "ok";
  if (st === "skipped") return "skipped";
  return "missing";
}

function buildXrayTargetForSlug(
  baseUrl: string,
  slug: string | null | undefined,
  statusMap: ReadonlyMap<string, "ok" | "skipped"> | null | undefined,
  locale: Locale,
  xrayLoadState: XrayIndexLoadState = "loading",
): AppLinkTarget {
  const isEn = locale === "en";
  if (!slug) {
    return { href: xrayUrl(baseUrl, { tab: "inspect" }, locale) };
  }
  const avail = getXrayAvailability(slug, statusMap);
  if (avail === "ok") {
    return { href: xrayUrl(baseUrl, { tab: "inspect", slug }, locale) };
  }
  if (avail === "skipped") {
    return {
      href: xrayUrl(baseUrl, { tab: "inspect", slug }, locale),
      hint: isEn
        ? "Opens X-Ray status notice (gated / non-safetensors)"
        : "해부도 보류 안내 열기 (게이트·비-safetensors)",
    };
  }
  if (avail === "unknown") {
    if (xrayLoadState === "error") {
      return {
        href: xrayUrl(baseUrl, { tab: "inspect", slug }, locale),
        hint: isEn
          ? "Open model in X-Ray (index check failed)"
          : "해부도에서 직접 열기 (인덱스 확인 실패)",
      };
    }
    return {
      href: xrayUrl(baseUrl, { tab: "inspect", slug }, locale),
      hint: isEn ? "Checking X-Ray index availability..." : "해부도 수록 여부 확인 중...",
    };
  }
  return {
    href: xrayUrl(baseUrl, { tab: "directory" }, locale),
    hint: isEn ? "Model not in X-Ray — open target directory" : "해부도 미수록 모델 — 대상 목록 열기",
  };
}

/** Resolve top-bar cross-app links from Model Ark (`/`). */
export function resolveArkCrossLinks(params: {
  baseUrl: string;
  locale: Locale;
  view: TopView;
  currentHash: string;
  /** Strictly the displayed runnable workbench row when `view === "workbench"`, null otherwise or when slug is invalid. */
  workbenchRow: CatalogRow | null;
  catalogArches?: string[];
  validFamilyIds?: ReadonlySet<string>;
  selectedOrgId?: string | null;
  xrayStatusMap?: ReadonlyMap<string, "ok" | "skipped"> | null;
  xrayLoadState?: XrayIndexLoadState;
}): CrossAppHrefs {
  const {
    baseUrl,
    locale,
    view,
    currentHash,
    workbenchRow,
    catalogArches = [],
    validFamilyIds,
    selectedOrgId,
    xrayStatusMap,
    xrayLoadState = "loading",
  } = params;
  const isEn = locale === "en";

  const arkSelf: AppLinkTarget = {
    href: arkUrl(baseUrl, currentHash || "#/", locale),
  };

  // 1. Workbench with verified active model
  if (view === "workbench" && workbenchRow) {
    const fid = workbenchRow.arch?.family;
    const hasValidFamily = Boolean(fid && (!validFamilyIds || validFamilyIds.has(fid)));
    const atlasHref = hasValidFamily
      ? atlasUrl(baseUrl, { tab: "arch", familyId: fid!, modelSlug: workbenchRow.slug }, locale)
      : atlasUrl(baseUrl, { tab: "arch" }, locale);
    const xrayTarget = buildXrayTargetForSlug(baseUrl, workbenchRow.slug, xrayStatusMap, locale, xrayLoadState);
    return {
      ark: arkSelf,
      atlas: { href: atlasHref },
      xray: xrayTarget,
    };
  }

  // 2. Catalog filtered to exactly one valid architecture family
  const isCatalog = view === "catalog" || view === "s1" || view === "s2" || view === "s3" || view === "s4";
  if (isCatalog && catalogArches.length === 1) {
    const fid = catalogArches[0];
    const valid = !validFamilyIds || validFamilyIds.has(fid);
    if (valid) {
      return {
        ark: arkSelf,
        atlas: { href: atlasUrl(baseUrl, { tab: "arch", familyId: fid }, locale) },
        xray: {
          href: xrayUrl(baseUrl, { tab: "directory" }, locale),
          hint: isEn ? "Open X-Ray target directory" : "해부도 대상 목록 열기",
        },
      };
    }
  }

  // 3. Organization detail view
  if (view === "orgs") {
    return {
      ark: arkSelf,
      atlas: {
        href: atlasUrl(baseUrl, selectedOrgId ? { tab: "orgs", orgId: selectedOrgId } : { tab: "orgs" }, locale),
      },
      xray: {
        href: xrayUrl(baseUrl, { tab: "directory" }, locale),
        hint: isEn ? "Open X-Ray target directory" : "해부도 대상 목록 열기",
      },
    };
  }

  // 4. Roadmap redirect notice -> Atlas roadmap
  if (view === "roadmap") {
    return {
      ark: arkSelf,
      atlas: { href: atlasUrl(baseUrl, { tab: "roadmap" }, locale) },
      xray: { href: xrayUrl(baseUrl, { tab: "inspect" }, locale) },
    };
  }

  // 5. Summary / Recommender / Compare / Multi-family catalog: never reuse stale wbSlug
  return {
    ark: arkSelf,
    atlas: { href: atlasUrl(baseUrl, { tab: "arch" }, locale) },
    xray: { href: xrayUrl(baseUrl, { tab: "inspect" }, locale) },
  };
}

/** Resolve top-bar cross-app links from Architecture & Papers Atlas (`/atlas/`). */
export function resolveAtlasCrossLinks(params: {
  baseUrl: string;
  locale: Locale;
  route: AtlasRouteState;
  currentHash: string;
  indexes: AtlasIndexes | null;
  activeFamilyId: string | null;
  /** Optional primary model resolved by `getFamilyPaperGuide` when on `papers` tab */
  paperGuidePrimaryModel?: CatalogRow | null;
  xrayStatusMap?: ReadonlyMap<string, "ok" | "skipped"> | null;
  xrayLoadState?: XrayIndexLoadState;
}): CrossAppHrefs {
  const {
    baseUrl,
    locale,
    route,
    currentHash,
    indexes,
    activeFamilyId,
    paperGuidePrimaryModel,
    xrayStatusMap,
    xrayLoadState = "loading",
  } = params;
  const isEn = locale === "en";

  const atlasSelf: AppLinkTarget = {
    href:
      currentHash && currentHash.startsWith("#/")
        ? `${getAtlasBasePath(baseUrl)}?lang=${locale}${currentHash}`
        : atlasUrl(baseUrl, route, locale),
  };

  // Helper to resolve Ark + X-Ray from a verified familyId + optional modelSlug
  const fromFamily = (fid: string, preferredSlug?: string, fallbackPrimary?: CatalogRow | null): CrossAppHrefs => {
    const models = indexes?.modelsByFamilyId.get(fid) || [];
    const matchedSlugRow = preferredSlug ? models.find((m) => m.slug === preferredSlug) || null : null;
    const chosen = matchedSlugRow || fallbackPrimary || models[0] || null;

    const arkHref =
      chosen && chosen.inf?.runnable
        ? arkUrl(baseUrl, `#/wb/${encodeURIComponent(chosen.slug)}`, locale)
        : arkUrl(baseUrl, `#/catalog?arch=${encodeURIComponent(fid)}`, locale);

    const xrayTarget = chosen
      ? buildXrayTargetForSlug(baseUrl, chosen.slug, xrayStatusMap, locale, xrayLoadState)
      : {
          href: xrayUrl(baseUrl, { tab: "directory" }, locale),
          hint: isEn ? "Open X-Ray target directory" : "해부도 대상 목록 열기",
        };

    return {
      ark: { href: arkHref },
      atlas: atlasSelf,
      xray: xrayTarget,
    };
  };

  if (route.tab === "arch" && activeFamilyId) {
    return fromFamily(activeFamilyId, route.modelSlug, null);
  }

  if (route.tab === "papers") {
    // Strictly key off `paperModelId` — NEVER fall back to default arch family!
    if (route.paperModelId && indexes?.familyById.has(route.paperModelId)) {
      return fromFamily(route.paperModelId, route.modelSlug, paperGuidePrimaryModel);
    }
    return {
      ark: { href: arkUrl(baseUrl, "#/", locale) },
      atlas: atlasSelf,
      xray: { href: xrayUrl(baseUrl, { tab: "inspect" }, locale) },
    };
  }

  if (route.tab === "orgs") {
    return {
      ark: {
        href: arkUrl(baseUrl, route.orgId ? `#/orgs/${encodeURIComponent(route.orgId)}` : "#/orgs", locale),
      },
      atlas: atlasSelf,
      xray: {
        href: xrayUrl(baseUrl, { tab: "directory" }, locale),
        hint: isEn ? "Open X-Ray target directory" : "해부도 대상 목록 열기",
      },
    };
  }

  if (route.tab === "models") {
    return {
      ark: {
        href: arkUrl(
          baseUrl,
          route.familyId ? `#/catalog?arch=${encodeURIComponent(route.familyId)}` : "#/catalog",
          locale,
        ),
      },
      atlas: atlasSelf,
      xray: {
        href: xrayUrl(baseUrl, { tab: "directory" }, locale),
        hint: isEn ? "Open X-Ray target directory" : "해부도 대상 목록 열기",
      },
    };
  }

  // Matrix / Roadmap without a single selected model: link to general app roots
  return {
    ark: { href: arkUrl(baseUrl, "#/", locale) },
    atlas: atlasSelf,
    xray: { href: xrayUrl(baseUrl, { tab: "inspect" }, locale) },
  };
}

/** Resolve top-bar cross-app links from Layer & Expert X-Ray (`/xray/`). */
export function resolveXrayCrossLinks(params: {
  baseUrl: string;
  locale: Locale;
  route: XrayRouteState;
  currentHash: string;
  /** Verified index/detail model when on `inspect` tab (even while detail JSON is still loading or errored). */
  inspectedModel: Pick<XrayIndexModel, "slug" | "isHelper" | "archFamily"> | null;
}): CrossAppHrefs {
  const { baseUrl, locale, route, currentHash, inspectedModel } = params;
  const xraySelf: AppLinkTarget = {
    href:
      currentHash && currentHash.startsWith("#/")
        ? `${getXrayBasePath(baseUrl)}?lang=${locale}${currentHash}`
        : xrayUrl(baseUrl, route, locale),
  };

  if (route.tab === "inspect" && inspectedModel) {
    const arkHash = inspectedModel.isHelper ? "#/catalog" : `#/wb/${encodeURIComponent(inspectedModel.slug)}`;
    const atlasState: AtlasRouteState = inspectedModel.archFamily
      ? { tab: "arch", familyId: inspectedModel.archFamily, modelSlug: inspectedModel.slug }
      : { tab: "arch" };
    return {
      ark: { href: arkUrl(baseUrl, arkHash, locale) },
      atlas: { href: atlasUrl(baseUrl, atlasState, locale) },
      xray: xraySelf,
    };
  }

  // Compare / Directory / Unknown slug: do not pick one side arbitrarily
  return {
    ark: { href: arkUrl(baseUrl, "#/", locale) },
    atlas: { href: atlasUrl(baseUrl, { tab: "arch" }, locale) },
    xray: xraySelf,
  };
}
