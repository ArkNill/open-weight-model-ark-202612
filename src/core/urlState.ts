/* Stateful Hash Deep-Link Router for GitHub Pages Static SPA (Pure TS)
 * Examples:
 *   #/
 *   #/rec?hw=rtx5090
 *   #/wb/mistral-5-flash-nemochonk-flash?hw=rtx5090&sc=my_rig&q=nvfp4&spec=dflash2&sub=quants
 *   #/compare?m=mistral-5-flash-nemochonk-flash,deepseek-v4-1-flash-1214,glm-5-3&hw=pro96
 *   #/roadmap
 *   #/sheet/s1?sel=1_1,1_4
 */
import { HW_PRESET_BY_ID, PLAT_BY_ID, activePresetId } from "./presets";
import type { CatalogRow, HwSpec, ModeId, PlatformId, ScenarioId, SheetKey, TopView, WorkbenchOverrides, WorkbenchSubTab } from "./types";

export const MAX_URL_SELECTED = 80;

const VALID_MODES = new Set<ModeId>(["balanced", "speed", "quality"]);

export interface DeepLinkState {
  view: TopView;
  wbSlug?: string;
  wbSubTab?: WorkbenchSubTab;
  wbOverrides?: Partial<WorkbenchOverrides>;
  compareSlugs?: string[];
  hwPresetId?: string;
  hwPatch?: Partial<HwSpec>;
  selectedIds?: string[];
  catalogQuery?: string;
  catalogMod?: string;
  catalogArch?: string;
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
    if (mWb && rowsById[mWb[1]]) {
      out.view = "workbench";
      out.wbSlug = rowsById[mWb[1]].slug;
    }
    const mSel = clean.match(/sel=([0-9_,]+)/);
    if (mSel) {
      out.selectedIds = mSel[1].split(",").filter((id) => Boolean(rowsById[id]));
    }
    return out;
  }

  const [pathPart, queryPart = ""] = clean.split("?");
  const segs = pathPart.split("/").filter(Boolean);
  const qs = new URLSearchParams(queryPart);
  const out: DeepLinkState = { view: "summary" };

  const head = segs[0] || "";
  if (head === "rec") out.view = "rec";
  else if (head === "roadmap") out.view = "roadmap";
  else if (head === "compare") out.view = "compare";
  else if (head === "catalog") out.view = "catalog";
  else if (head === "wb") {
    out.view = "workbench";
    if (segs[1]) out.wbSlug = decodeURIComponent(segs[1]);
  } else if (head === "sheet" && segs[1] && VALID_SHEETS.has(segs[1] as SheetKey)) {
    out.view = segs[1] as SheetKey;
  }

  const hwParam = qs.get("hw");
  if (hwParam && HW_PRESET_BY_ID[hwParam]) {
    out.hwPresetId = hwParam;
    out.hwPatch = { ...HW_PRESET_BY_ID[hwParam].hw };
  }
  const platParam = qs.get("plat") as PlatformId | null;
  if (platParam && PLAT_BY_ID[platParam]) {
    out.hwPatch = { ...(out.hwPatch || {}), plat: platParam };
  }
  const vramParam = parseQueryNumber(qs, "vram");
  if (vramParam !== null && vramParam >= 0 && vramParam <= 512) {
    out.hwPatch = { ...(out.hwPatch || {}), vram: vramParam };
  }
  const gpusParam = parseQueryNumber(qs, "gpus");
  if (gpusParam !== null && gpusParam >= 1 && gpusParam <= 16) {
    out.hwPatch = { ...(out.hwPatch || {}), gpus: gpusParam };
  }
  const ramParam = parseQueryNumber(qs, "ram");
  if (ramParam !== null && ramParam >= 8 && ramParam <= 4096) {
    out.hwPatch = { ...(out.hwPatch || {}), ram: ramParam };
  }
  const ctxParam = parseQueryNumber(qs, "ctx");
  if (ctxParam !== null && ctxParam >= 4096 && ctxParam <= 1048576) {
    out.hwPatch = { ...(out.hwPatch || {}), ctx: ctxParam };
  }
  const modeParam = qs.get("mode") as ModeId | null;
  if (modeParam && VALID_MODES.has(modeParam)) {
    out.hwPatch = { ...(out.hwPatch || {}), mode: modeParam };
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
  if (qs.get("attn")) wbOv.wbAttn = qs.get("attn") || "auto";
  const plen = parseQueryNumber(qs, "plen");
  if (plen !== null && plen >= 512 && plen <= 1048576) wbOv.wbPromptLen = plen;
  if (Object.keys(wbOv).length > 0) out.wbOverrides = wbOv;

  if (isCatalogRoute) {
    if (qs.get("q")) out.catalogQuery = qs.get("q") || undefined;
    if (qs.get("mod")) out.catalogMod = qs.get("mod") || undefined;
    if (qs.get("arch")) out.catalogArch = qs.get("arch") || undefined;
  }

  const mParam = qs.get("m");
  if (mParam) {
    out.compareSlugs = mParam.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 4);
  }

  const selParam = qs.get("sel");
  if (selParam) {
    out.selectedIds = selParam.split(",").filter((id) => Boolean(rowsById[id]));
  }

  return out;
}

export function buildHashRoute(params: {
  view: TopView;
  hw?: HwSpec;
  wbSlug?: string;
  wbSubTab?: WorkbenchSubTab;
  wbOverrides?: Partial<WorkbenchOverrides>;
  compareSlugs?: string[];
  selectedIds?: string[];
  catalogQuery?: string;
  catalogMod?: string;
  catalogArch?: string;
}): string {
  const qs = new URLSearchParams();
  let path = "/";
  if (params.view === "rec") path = "/rec";
  else if (params.view === "roadmap") path = "/roadmap";
  else if (params.view === "catalog") {
    path = "/catalog";
    if (params.catalogQuery) qs.set("q", params.catalogQuery);
    if (params.catalogMod && params.catalogMod !== "전체") qs.set("mod", params.catalogMod);
    if (params.catalogArch && params.catalogArch !== "전체") qs.set("arch", params.catalogArch);
  } else if (params.view === "compare") {
    path = "/compare";
    if (params.compareSlugs?.length) qs.set("m", params.compareSlugs.slice(0, 4).join(","));
  } else if (params.view === "workbench") {
    path = params.wbSlug ? `/wb/${encodeURIComponent(params.wbSlug)}` : "/wb";
    if (params.wbSubTab && params.wbSubTab !== "scenarios") qs.set("sub", params.wbSubTab);
    const ov = params.wbOverrides;
    if (ov?.wbScenario && ov.wbScenario !== "my_rig") qs.set("sc", ov.wbScenario);
    if (ov?.wbEngine) qs.set("eng", ov.wbEngine);
    if (ov?.wbQuantId) qs.set("q", ov.wbQuantId);
    if (ov?.wbKv) qs.set("kv", ov.wbKv);
    if (ov?.wbSpec) qs.set("spec", ov.wbSpec);
    if (ov?.wbAttn && ov.wbAttn !== "auto") qs.set("attn", ov.wbAttn);
    if (ov?.wbPromptLen && ov.wbPromptLen !== 8192) qs.set("plen", String(ov.wbPromptLen));
  } else if (VALID_SHEETS.has(params.view as SheetKey)) {
    path = `/sheet/${params.view}`;
    if (params.catalogQuery) qs.set("q", params.catalogQuery);
    if (params.catalogMod && params.catalogMod !== "전체") qs.set("mod", params.catalogMod);
    if (params.catalogArch && params.catalogArch !== "전체") qs.set("arch", params.catalogArch);
  }

  if (params.hw) {
    const pid = activePresetId(params.hw);
    if (pid) {
      qs.set("hw", pid);
      const baseHw = HW_PRESET_BY_ID[pid].hw;
      if (params.hw.ctx !== baseHw.ctx) qs.set("ctx", String(params.hw.ctx));
      if (params.hw.mode !== baseHw.mode) qs.set("mode", params.hw.mode);
    } else {
      qs.set("plat", params.hw.plat);
      qs.set("vram", String(params.hw.vram));
      qs.set("gpus", String(params.hw.gpus));
      qs.set("ram", String(params.hw.ram));
      qs.set("ctx", String(params.hw.ctx));
      qs.set("mode", params.hw.mode);
    }
  }
  if (params.selectedIds?.length) {
    qs.set("sel", params.selectedIds.slice(0, MAX_URL_SELECTED).join(","));
  }

  const qStr = qs.toString();
  return qStr ? `#${path}?${qStr}` : `#${path}`;
}
