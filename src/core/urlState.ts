/* Stateful Hash Deep-Link Router for GitHub Pages Static SPA (Pure TS)
 * Examples:
 *   #/
 *   #/rec?hw=rtx5090
 *   #/wb/mistral-5-flash-nemochonk-flash?hw=rtx5090&sc=my_rig&q=nvfp4&spec=dflash2&sub=quants
 *   #/compare?m=mistral-5-flash-nemochonk-flash,deepseek-v4-1-flash-1214,glm-5-3&hw=pro96
 *   #/roadmap
 *   #/sheet/s1?sel=1_1,1_4
 */
import { getEffectiveOs, MAC_CHIP_BY_ID, MAC_CLUSTER_LINK_BY_ID } from "./appleSilicon";
import { normalizeModFilter } from "./i18n";
import { DEFAULT_HW, HW_PRESET_BY_ID, PLAT_BY_ID, activePresetId } from "./presets";
import type {
  CatalogRow,
  CompareOutputTokens,
  ComparePromptLen,
  HwSpec,
  Locale,
  MacChipId,
  MacClusterLink,
  ModeId,
  OsId,
  PlatformId,
  RecFitFilter,
  ScenarioId,
  SheetKey,
  TopView,
  WorkbenchOverrides,
  WorkbenchSubTab,
} from "./types";

export const MAX_URL_SELECTED = 80;

const VALID_MODES = new Set<ModeId>(["balanced", "speed", "quality"]);
const VALID_OS = new Set<OsId>(["windows", "linux", "macos"]);
const VALID_REC_FITS = new Set<RecFitFilter>(["runnable", "full", "hybrid", "over", "all"]);
const VALID_COMPARE_PROMPTS = new Set<ComparePromptLen>([2048, 8192, 32768]);
const VALID_OUTPUT_TOKENS = new Set<CompareOutputTokens>([128, 512]);

export interface DeepLinkState {
  view: TopView;
  wbSlug?: string;
  wbSubTab?: WorkbenchSubTab;
  wbOverrides?: Partial<WorkbenchOverrides>;
  compareSlugs?: string[];
  comparePrompt?: ComparePromptLen;
  compareOut?: CompareOutputTokens;
  recFit?: RecFitFilter;
  hwPresetId?: string;
  hwPatch?: Partial<HwSpec>;
  selectedIds?: string[];
  targetTb?: number;
  catalogQuery?: string;
  catalogMod?: string;
  catalogArch?: string;
  catalogArches?: string[];
  catalogOrg?: string;
  selectedOrgId?: string;
}

const VALID_SCENARIOS = new Set<ScenarioId>(["extreme", "sweet", "my_rig", "optimal"]);
const VALID_SUBTABS = new Set<WorkbenchSubTab>(["scenarios", "quants", "perf", "options", "blueprint"]);
const VALID_SHEETS = new Set<SheetKey>(["s1", "s2", "s3", "s4"]);

function parseQueryNumber(qs: URLSearchParams, key: string): number | null {
  const raw = qs.get(key);
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function parseHashRoute(hashStr: string, rowsById: Record<string, CatalogRow>): DeepLinkState {
  const clean = (hashStr || "").replace(/^#/, "");
  if (!clean) return { view: "summary" };

  // Legacy v2 compatibility: #sel=1_1,1_2 or #wb=1_4
  if (!clean.startsWith("/")) {
    const out: DeepLinkState = { view: "summary" };
    const mWb = clean.match(/wb=([0-9_]+)/);
    if (mWb && Object.hasOwn(rowsById, mWb[1])) {
      out.view = "workbench";
      out.wbSlug = rowsById[mWb[1]].slug;
    }
    const mSel = clean.match(/sel=([0-9_,]+)/);
    if (mSel) {
      out.selectedIds = mSel[1].split(",").filter((id) => Object.hasOwn(rowsById, id));
    }
    return out;
  }

  const [pathPart, queryPart = ""] = clean.split("?");
  const segs = pathPart.split("/").filter(Boolean);
  const qs = new URLSearchParams(queryPart);
  const out: DeepLinkState = { view: "summary" };

  const safeDecodeSegment = (seg: string): string | null => {
    try {
      return decodeURIComponent(seg);
    } catch {
      return null;
    }
  };

  const head = segs[0] || "";
  if (head === "rec") out.view = "rec";
  else if (head === "roadmap") out.view = "roadmap";
  else if (head === "orgs") {
    out.view = "orgs";
    if (segs[1]) {
      const dec = safeDecodeSegment(segs[1]);
      if (dec === null) return { view: "summary" };
      out.selectedOrgId = dec;
    } else if (qs.get("org")) {
      out.selectedOrgId = qs.get("org") || undefined;
    }
  } else if (head === "compare") out.view = "compare";
  else if (head === "catalog") out.view = "catalog";
  else if (head === "wb") {
    if (segs[1]) {
      const dec = safeDecodeSegment(segs[1]);
      if (dec === null) return { view: "summary" };
      out.view = "workbench";
      out.wbSlug = dec;
    } else {
      out.view = "workbench";
    }
  } else if (head === "sheet" && segs[1] && VALID_SHEETS.has(segs[1] as SheetKey)) {
    out.view = segs[1] as SheetKey;
  }

  const hwParam = qs.get("hw");
  if (hwParam && Object.hasOwn(HW_PRESET_BY_ID, hwParam)) {
    out.hwPresetId = hwParam;
    out.hwPatch = { ...HW_PRESET_BY_ID[hwParam].hw };
  }
  const platParam = qs.get("plat") as PlatformId | null;
  if (platParam && Object.hasOwn(PLAT_BY_ID, platParam)) {
    out.hwPatch = { ...(out.hwPatch || {}), plat: platParam, profile: undefined };
  }
  const vramParam = parseQueryNumber(qs, "vram");
  if (vramParam !== null && vramParam >= 0 && vramParam <= 512) {
    out.hwPatch = { ...(out.hwPatch || {}), vram: vramParam, profile: undefined };
  }
  const gpusParam = parseQueryNumber(qs, "gpus");
  if (gpusParam !== null && Number.isInteger(gpusParam) && gpusParam >= 1 && gpusParam <= 16) {
    out.hwPatch = { ...(out.hwPatch || {}), gpus: gpusParam, profile: undefined };
  }
  const ramParam = parseQueryNumber(qs, "ram");
  if (ramParam !== null && ramParam >= 8 && ramParam <= 4096) {
    out.hwPatch = { ...(out.hwPatch || {}), ram: ramParam, profile: undefined };
  }
  const ctxParam = parseQueryNumber(qs, "ctx");
  if (ctxParam !== null && ctxParam >= 4096 && ctxParam <= 1048576) {
    out.hwPatch = { ...(out.hwPatch || {}), ctx: ctxParam };
  }
  const modeParam = qs.get("mode") as ModeId | null;
  if (modeParam && VALID_MODES.has(modeParam)) {
    out.hwPatch = { ...(out.hwPatch || {}), mode: modeParam };
  }
  const osParam = qs.get("os") as OsId | null;
  if (osParam && VALID_OS.has(osParam)) {
    out.hwPatch = { ...(out.hwPatch || {}), os: osParam };
  }
  const macParam = qs.get("mac") as MacChipId | null;
  if (macParam && Object.hasOwn(MAC_CHIP_BY_ID, macParam)) {
    out.hwPatch = { ...(out.hwPatch || {}), plat: "apple", os: "macos", macChip: macParam, profile: undefined };
  }
  const linkParam = qs.get("link") as MacClusterLink | null;
  if (linkParam && Object.hasOwn(MAC_CLUSTER_LINK_BY_ID, linkParam)) {
    out.hwPatch = { ...(out.hwPatch || {}), clusterLink: linkParam, profile: undefined };
  }

  const sub = qs.get("sub") as WorkbenchSubTab | null;
  if (sub && VALID_SUBTABS.has(sub)) out.wbSubTab = sub;

  const isCatalogRoute = head === "catalog" || head === "sheet";
  const wbOv: Partial<WorkbenchOverrides> = {};
  const sc = qs.get("sc") as ScenarioId | null;
  if (sc && VALID_SCENARIOS.has(sc)) wbOv.wbScenario = sc;
  if (qs.get("eng")) wbOv.wbEngine = qs.get("eng");
  if (!isCatalogRoute && qs.get("q")) wbOv.wbQuantId = qs.get("q");
  if (qs.get("kv")) wbOv.wbKv = qs.get("kv");
  if (qs.get("spec")) wbOv.wbSpec = qs.get("spec");
  if (qs.get("attn")) wbOv.wbAttn = qs.get("attn");
  const plen = parseQueryNumber(qs, "plen");
  if (plen !== null && plen >= 512 && plen <= 1048576) wbOv.wbPromptLen = plen;
  const outParam = parseQueryNumber(qs, "out");
  if (outParam !== null && VALID_OUTPUT_TOKENS.has(outParam as CompareOutputTokens)) {
    if (head === "compare") out.compareOut = outParam as CompareOutputTokens;
    else if (head === "wb") wbOv.wbOutputTokens = outParam as CompareOutputTokens;
  }
  if (Object.keys(wbOv).length > 0) out.wbOverrides = wbOv;

  if (head === "rec") {
    const fitParam = qs.get("fit") as RecFitFilter | null;
    if (fitParam && VALID_REC_FITS.has(fitParam)) out.recFit = fitParam;
  }

  if (head === "compare") {
    const inParam = parseQueryNumber(qs, "in");
    if (inParam !== null && VALID_COMPARE_PROMPTS.has(inParam as ComparePromptLen)) {
      out.comparePrompt = inParam as ComparePromptLen;
    }
  }

  if (isCatalogRoute) {
    if (qs.get("q")) out.catalogQuery = qs.get("q") || undefined;
    if (qs.get("mod")) out.catalogMod = normalizeModFilter(qs.get("mod"));
    if (qs.get("org")) out.catalogOrg = qs.get("org") || undefined;
    const rawArches = qs
      .getAll("arch")
      .flatMap((v) => v.split(","))
      .map((s) => s.trim())
      .filter(Boolean);
    const uniqArches = Array.from(new Set(rawArches));
    if (uniqArches.length === 1) {
      out.catalogArch = uniqArches[0];
      out.catalogArches = uniqArches;
    } else if (uniqArches.length > 1) {
      out.catalogArches = uniqArches;
      out.catalogArch = uniqArches[0];
    }
  }

  const mParam = qs.get("m");
  if (mParam) {
    out.compareSlugs = mParam.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 4);
  }

  const selParam = qs.get("sel");
  if (selParam) {
    out.selectedIds = selParam.split(",").filter((id) => Object.hasOwn(rowsById, id));
  }
  const tbParam = parseQueryNumber(qs, "tb");
  if (tbParam !== null && tbParam >= 1 && tbParam <= 500) {
    out.targetTb = Math.round(tbParam);
  }

  return out;
}

/** Strip platform-incompatible OS / Apple-only fields and reject prototype-key values so saved rig state stays valid */
export function sanitizeHwSpec(hw: HwSpec): HwSpec {
  const out: HwSpec = { ...hw };
  if (!out.plat || !Object.hasOwn(PLAT_BY_ID, out.plat)) {
    out.plat = DEFAULT_HW.plat;
  }
  if (out.profile && !Object.hasOwn(HW_PRESET_BY_ID, out.profile)) {
    delete out.profile;
  }
  if (out.plat !== "apple") {
    if (out.os === "macos") delete out.os;
    delete out.macChip;
    delete out.clusterLink;
  } else {
    if (out.os === "windows" || out.os === "linux") delete out.os;
    if (out.macChip && !Object.hasOwn(MAC_CHIP_BY_ID, out.macChip)) delete out.macChip;
    if (out.clusterLink && !Object.hasOwn(MAC_CLUSTER_LINK_BY_ID, out.clusterLink)) delete out.clusterLink;
    if (Math.max(1, Math.round(out.gpus || 1)) <= 1) delete out.clusterLink;
    if (out.profile && Object.hasOwn(HW_PRESET_BY_ID, out.profile)) {
      delete out.macChip;
      delete out.clusterLink;
    }
  }
  if (out.os === undefined) delete out.os;
  if (out.macChip === undefined) delete out.macChip;
  if (out.clusterLink === undefined) delete out.clusterLink;
  if (out.profile === undefined) delete out.profile;
  return out;
}

/** Deterministically merge parsed URL hardware parameters without leaking stale OS/macChip/clusterLink from prior sessions */
export function resolveRouteHw(prev: HwSpec, parsed: DeepLinkState): HwSpec {
  if (!parsed.hwPatch) return sanitizeHwSpec(prev);
  const patch = parsed.hwPatch;
  if (parsed.hwPresetId) {
    return sanitizeHwSpec({
      ...DEFAULT_HW,
      profile: undefined,
      os: undefined,
      macChip: undefined,
      clusterLink: undefined,
      ...patch,
    } as HwSpec);
  }
  if (patch.plat !== undefined) {
    const isCompleteCustom = patch.vram !== undefined && patch.gpus !== undefined && patch.ram !== undefined;
    const base: HwSpec = isCompleteCustom
      ? { ...DEFAULT_HW, profile: undefined, os: undefined, macChip: undefined, clusterLink: undefined }
      : { ...prev, profile: undefined, os: undefined, macChip: undefined, clusterLink: undefined };
    return sanitizeHwSpec({ ...base, ...patch });
  }
  return sanitizeHwSpec({ ...prev, ...patch });
}

export function buildHashRoute(params: {
  view: TopView;
  hw?: HwSpec;
  wbSlug?: string;
  wbSubTab?: WorkbenchSubTab;
  wbOverrides?: Partial<WorkbenchOverrides>;
  compareSlugs?: string[];
  comparePrompt?: ComparePromptLen;
  compareOut?: CompareOutputTokens;
  recFit?: RecFitFilter;
  selectedIds?: string[];
  targetTb?: number;
  catalogQuery?: string;
  catalogMod?: string;
  catalogArch?: string;
  catalogArches?: string[];
  catalogOrg?: string;
  selectedOrgId?: string;
}): string {
  const qs = new URLSearchParams();
  let path = "/";
  const appendCatalogParams = () => {
    if (params.catalogQuery) qs.set("q", params.catalogQuery);
    if (params.catalogMod && params.catalogMod !== "all" && params.catalogMod !== "전체") {
      qs.set("mod", params.catalogMod);
    }
    if (params.catalogOrg && params.catalogOrg !== "all" && params.catalogOrg !== "전체") {
      qs.set("org", params.catalogOrg);
    }
    const arches = (params.catalogArches || [])
      .map((s) => s.trim())
      .filter((s) => Boolean(s) && s !== "all" && s !== "전체");
    if (arches.length > 0) {
      for (const a of Array.from(new Set(arches))) qs.append("arch", a);
    } else if (params.catalogArch && params.catalogArch !== "all" && params.catalogArch !== "전체") {
      qs.set("arch", params.catalogArch);
    }
  };

  if (params.view === "rec") {
    path = "/rec";
    if (params.recFit && params.recFit !== "runnable") qs.set("fit", params.recFit);
  } else if (params.view === "roadmap") {
    path = "/roadmap";
  } else if (params.view === "orgs") {
    path = params.selectedOrgId ? `/orgs/${encodeURIComponent(params.selectedOrgId)}` : "/orgs";
  } else if (params.view === "catalog") {
    path = "/catalog";
    appendCatalogParams();
  } else if (params.view === "compare") {
    path = "/compare";
    if (params.compareSlugs?.length) qs.set("m", params.compareSlugs.slice(0, 4).join(","));
    if (params.comparePrompt && params.comparePrompt !== 2048) qs.set("in", String(params.comparePrompt));
    if (params.compareOut && params.compareOut !== 128) qs.set("out", String(params.compareOut));
  } else if (params.view === "workbench") {
    path = params.wbSlug ? `/wb/${encodeURIComponent(params.wbSlug)}` : "/wb";
    if (params.wbSubTab && params.wbSubTab !== "scenarios") qs.set("sub", params.wbSubTab);
    const ov = params.wbOverrides;
    if (ov?.wbScenario && ov.wbScenario !== "my_rig") qs.set("sc", ov.wbScenario);
    if (ov?.wbEngine) qs.set("eng", ov.wbEngine);
    if (ov?.wbQuantId) qs.set("q", ov.wbQuantId);
    if (ov?.wbKv) qs.set("kv", ov.wbKv);
    if (ov?.wbSpec) qs.set("spec", ov.wbSpec);
    if (ov?.wbAttn) qs.set("attn", ov.wbAttn);
    if (ov?.wbPromptLen && ov.wbPromptLen > 0) qs.set("plen", String(ov.wbPromptLen));
    if (ov?.wbOutputTokens && ov.wbOutputTokens !== 128) qs.set("out", String(ov.wbOutputTokens));
  } else if (VALID_SHEETS.has(params.view as SheetKey)) {
    path = `/sheet/${params.view}`;
    appendCatalogParams();
  }

  if (params.hw) {
    const cleanHw = sanitizeHwSpec(params.hw);
    const pid = activePresetId(cleanHw);
    if (pid && Object.hasOwn(HW_PRESET_BY_ID, pid)) {
      qs.set("hw", pid);
      const baseHw = HW_PRESET_BY_ID[pid].hw;
      if (cleanHw.ctx !== baseHw.ctx) qs.set("ctx", String(cleanHw.ctx));
      if (cleanHw.mode !== baseHw.mode) qs.set("mode", cleanHw.mode);
      const effOs = getEffectiveOs(cleanHw);
      if (effOs !== getEffectiveOs(baseHw) && !(cleanHw.plat !== "apple" && effOs === "macos")) {
        qs.set("os", effOs);
      }
    } else {
      const platInfo = Object.hasOwn(PLAT_BY_ID, cleanHw.plat) ? PLAT_BY_ID[cleanHw.plat] : undefined;
      const serVram = platInfo?.unified
        ? Math.min(512, Math.round(cleanHw.ram / Math.max(1, cleanHw.gpus || 1)))
        : cleanHw.vram;
      qs.set("plat", cleanHw.plat);
      qs.set("vram", String(serVram));
      qs.set("gpus", String(cleanHw.gpus));
      qs.set("ram", String(cleanHw.ram));
      qs.set("ctx", String(cleanHw.ctx));
      qs.set("mode", cleanHw.mode);
      if (cleanHw.os && cleanHw.plat !== "apple" && cleanHw.os !== "macos") qs.set("os", cleanHw.os);
      if (cleanHw.plat === "apple" && cleanHw.macChip) qs.set("mac", cleanHw.macChip);
      if (cleanHw.plat === "apple" && cleanHw.gpus > 1 && cleanHw.clusterLink && cleanHw.clusterLink !== "single") {
        qs.set("link", cleanHw.clusterLink);
      }
    }
  }
  if (params.selectedIds?.length) {
    qs.set("sel", params.selectedIds.slice(0, MAX_URL_SELECTED).join(","));
    if (params.targetTb && params.targetTb >= 1 && params.targetTb <= 500) {
      qs.set("tb", String(Math.round(params.targetTb)));
    }
  }

  const qStr = qs.toString();
  return qStr ? `#${path}?${qStr}` : `#${path}`;
}

/** Build full shareable URL preserving language query.
 * By default omits `?lang=ko` for legacy compatibility; pass `{ explicitLang: true }`
 * to emit explicit `?lang=ko` / `?lang=en` so saved browser language cannot override shared links.
 */
export function buildFullShareUrl(
  hash: string,
  locale: Locale = "ko",
  opts?: { explicitLang?: boolean },
): string {
  const normHash = hash.startsWith("#") ? hash : `#${hash}`;
  const explicit = Boolean(opts?.explicitLang);
  const langQuery = explicit ? `?lang=${locale}` : locale === "en" ? "?lang=en" : "";
  if (typeof window !== "undefined") {
    const url = new URL(`${window.location.origin}${window.location.pathname}${window.location.search}`);
    url.searchParams.delete("theme");
    if (explicit || locale === "en") url.searchParams.set("lang", locale);
    else url.searchParams.delete("lang");
    return `${url.origin}${url.pathname}${url.search}${normHash}`;
  }
  return `${langQuery}${normHash}`;
}
