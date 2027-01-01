import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ArchAtlasSchema,
  buildAtlasIndexes,
  buildAtlasSubpageUrl,
  buildMainArkUrl,
} from "../archAtlas";
import {
  DEFAULT_STORED_DISPLAY_PREFS,
  DISPLAY_WIDTH_CHOICES,
  isDefaultStoredDisplayPrefs,
  normalizeStoredDisplayPrefs,
  parseStoredDisplayPrefsJson,
  resolveEffectiveDisplayPrefs,
  serializeStoredDisplayPrefs,
} from "../displayPrefs";
import {
  buildExplicitLangUrl,
  buildShareablePageUrl,
  buildSiteBridgeLinks,
  buildXrayStatusMap,
  resolveArkCrossLinks,
  resolveAtlasCrossLinks,
  resolveXrayCrossLinks,
} from "../navLinks";
import {
  scanForbiddenApis,
  scanForbiddenAssetRequests,
  scanPublicLeaks,
} from "../privacyGuard";
import { buildFullShareUrl } from "../urlState";
import { XrayIndexSchema } from "../xray";
import type { CatalogV3, TaxonomyV3 } from "../types";

const APP_ROOT = path.resolve(__dirname, "../../..");
const BASE = "/open-weight-model-ark-202612/";

describe("Unified 3-App Header Core (DisplayPrefs Width Inheritance, Context-Preserving Deep Links, Explicit ?lang)", () => {
  const catalog = JSON.parse(
    fs.readFileSync(path.join(APP_ROOT, "public/data/catalog.json"), "utf-8"),
  ) as CatalogV3;
  const taxonomy = JSON.parse(
    fs.readFileSync(path.join(APP_ROOT, "public/data/taxonomy.json"), "utf-8"),
  ) as TaxonomyV3;
  const atlas = ArchAtlasSchema.parse(
    JSON.parse(fs.readFileSync(path.join(APP_ROOT, "public/data/arch-atlas.json"), "utf-8")),
  );
  const xrayIndex = XrayIndexSchema.parse(
    JSON.parse(fs.readFileSync(path.join(APP_ROOT, "public/data/xray-index.json"), "utf-8")),
  );
  const allRows = catalog.sheets.flatMap((s) =>
    s.rows.map((r) => ({ ...r, sheetKey: s.key, sheetLabel: s.label })),
  );
  const rowsBySlug = Object.fromEntries(allRows.map((r) => [r.slug, r]));
  const atlasIndexes = buildAtlasIndexes(atlas, allRows);
  const xrayStatusMap = buildXrayStatusMap(xrayIndex.models);
  const validFamilies = new Set(Object.keys(taxonomy.archFamilies));

  it("separates app-default body width inheritance from explicit width selection without cross-app contamination", () => {
    expect(DISPLAY_WIDTH_CHOICES.map((c) => c.id)).toEqual(["inherit", "focused", "auto", "wide"]);
    expect(DEFAULT_STORED_DISPLAY_PREFS.width).toBeUndefined();
    expect(isDefaultStoredDisplayPrefs(DEFAULT_STORED_DISPLAY_PREFS)).toBe(true);

    // Changing only font size omits `width` in JSON so Ark stays 1280px (focused) and Atlas/X-Ray stay 1792px (auto)
    const sizeOnly = normalizeStoredDisplayPrefs({ v: 1, size: "xl" });
    expect(sizeOnly.width).toBeUndefined();
    expect(isDefaultStoredDisplayPrefs(sizeOnly)).toBe(false);
    const raw = serializeStoredDisplayPrefs(sizeOnly);
    expect(raw).not.toContain('"width"');
    const reparsed = parseStoredDisplayPrefsJson(raw);
    expect(reparsed.width).toBeUndefined();
    expect(resolveEffectiveDisplayPrefs(reparsed, "focused").width).toBe("focused");
    expect(resolveEffectiveDisplayPrefs(reparsed, "auto").width).toBe("auto");

    // Explicit "focused" or "auto" is NOT default (Restore Defaults button must stay active on Atlas/X-Ray!)
    const explicitFocused = normalizeStoredDisplayPrefs({ v: 1, width: "focused" });
    const explicitAuto = normalizeStoredDisplayPrefs({ v: 1, width: "auto" });
    expect(isDefaultStoredDisplayPrefs(explicitFocused)).toBe(false);
    expect(isDefaultStoredDisplayPrefs(explicitAuto)).toBe(false);
    expect(resolveEffectiveDisplayPrefs(explicitFocused, "auto").width).toBe("focused");
    expect(resolveEffectiveDisplayPrefs(explicitAuto, "focused").width).toBe("auto");

    // Legacy v1 explicit width records are preserved losslessly; invalid/v2 records fall back to inherit
    const legacy = parseStoredDisplayPrefsJson('{"v":1,"size":"lg","width":"auto","density":"compact","font":"system","monoFont":"system"}');
    expect(legacy.width).toBe("auto");
    expect(parseStoredDisplayPrefsJson('{"v":2,"size":"xl","width":"wide"}')).toEqual(DEFAULT_STORED_DISPLAY_PREFS);
    expect(parseStoredDisplayPrefsJson('{"v":1,"size":"lg","width":"bogus"}').width).toBeUndefined();
    expect(parseStoredDisplayPrefsJson("{bad json")).toEqual(DEFAULT_STORED_DISPLAY_PREFS);

    // All 3 HTML entrypoints load external public/boot.js with app-specific default width fallback & CSP placeholder
    const arkHtml = fs.readFileSync(path.join(APP_ROOT, "index.html"), "utf-8");
    const atlasHtml = fs.readFileSync(path.join(APP_ROOT, "atlas/index.html"), "utf-8");
    const xrayHtml = fs.readFileSync(path.join(APP_ROOT, "xray/index.html"), "utf-8");
    const bootJs = fs.readFileSync(path.join(APP_ROOT, "public/boot.js"), "utf-8");
    expect(arkHtml).toContain('src="/boot.js" data-app="ark"');
    expect(atlasHtml).toContain('src="/boot.js" data-app="atlas"');
    expect(xrayHtml).toContain('src="/boot.js" data-app="xray"');
    expect(arkHtml).toContain("__ARK_CSP_META__");
    expect(atlasHtml).toContain("__ARK_CSP_META__");
    expect(xrayHtml).toContain("__ARK_CSP_META__");
    expect(bootJs).toContain('var defaultWidth = app === "ark" ? "focused" : "auto";');
    expect(bootJs).toContain('p.width === "focused" || p.width === "auto" || p.width === "wide" ? p.width : defaultWidth');
  });

  it("preserves Qwen context end-to-end across Ark -> Atlas -> Papers -> X-Ray -> Ark with explicit ?lang=ko|en", () => {
    const qwen = rowsBySlug["qwen4-35b-a3b"];
    expect(qwen).toBeDefined();

    // 1) Ark Workbench (KO) -> Atlas arch + slug, X-Ray model
    const fromArkWb = resolveArkCrossLinks({
      baseUrl: BASE,
      locale: "ko",
      view: "workbench",
      currentHash: "#/wb/qwen4-35b-a3b",
      workbenchRow: qwen,
      validFamilyIds: validFamilies,
      xrayStatusMap,
    });
    expect(fromArkWb.atlas.href).toBe(`${BASE}atlas/?lang=ko#/arch/qwen4_engram_moe?slug=qwen4-35b-a3b`);
    expect(fromArkWb.xray.href).toBe(`${BASE}xray/?lang=ko#/model/qwen4-35b-a3b`);
    expect(fromArkWb.xray.hint).toBeUndefined();

    // 2) Ark Summary must NOT leak stale workbenchRow or default model
    const fromArkSummary = resolveArkCrossLinks({
      baseUrl: BASE,
      locale: "ko",
      view: "summary",
      currentHash: "#/",
      workbenchRow: qwen,
      validFamilyIds: validFamilies,
      xrayStatusMap,
    });
    expect(fromArkSummary.atlas.href).toBe(`${BASE}atlas/?lang=ko#/arch`);
    expect(fromArkSummary.xray.href).toBe(`${BASE}xray/?lang=ko#/`);

    // 3) Ark Catalog single-family filter & Orgs view preserve context
    const fromArkCat = resolveArkCrossLinks({
      baseUrl: BASE,
      locale: "en",
      view: "catalog",
      currentHash: "#/catalog?arch=qwen4_engram_moe",
      workbenchRow: null,
      catalogArches: ["qwen4_engram_moe"],
      validFamilyIds: validFamilies,
      xrayStatusMap,
    });
    expect(fromArkCat.atlas.href).toBe(`${BASE}atlas/?lang=en#/arch/qwen4_engram_moe`);
    expect(fromArkCat.xray.href).toBe(`${BASE}xray/?lang=en#/directory`);

    // 4) Atlas Papers tab MUST use `paperModelId` (fixing the Qwen -> DeepSeek bug!)
    const fromAtlasPapers = resolveAtlasCrossLinks({
      baseUrl: BASE,
      locale: "en",
      route: { tab: "papers", paperModelId: "qwen4_engram_moe", modelSlug: "qwen4-35b-a3b" },
      currentHash: "#/papers?model=qwen4_engram_moe&slug=qwen4-35b-a3b",
      indexes: atlasIndexes,
      activeFamilyId: "deepseek_v4_mla_dsa",
      xrayStatusMap,
    });
    expect(fromAtlasPapers.ark.href).toBe(`${BASE}?lang=en#/wb/qwen4-35b-a3b`);
    expect(fromAtlasPapers.xray.href).toBe(`${BASE}xray/?lang=en#/model/qwen4-35b-a3b`);

    // 5) Atlas Papers overview (no paperModelId) & Matrix must NOT substitute DeepSeek default
    const fromAtlasPapersAll = resolveAtlasCrossLinks({
      baseUrl: BASE,
      locale: "ko",
      route: { tab: "papers" },
      currentHash: "#/papers",
      indexes: atlasIndexes,
      activeFamilyId: "deepseek_v4_mla_dsa",
      xrayStatusMap,
    });
    expect(fromAtlasPapersAll.ark.href).toBe(`${BASE}?lang=ko#/`);
    expect(fromAtlasPapersAll.xray.href).toBe(`${BASE}xray/?lang=ko#/`);

    // 6) While X-Ray index is loading vs failed (statusMap=null), preserve direct model link and distinguish error from loading
    const whileLoadingXray = resolveArkCrossLinks({
      baseUrl: BASE,
      locale: "ko",
      view: "workbench",
      currentHash: "#/wb/qwen4-35b-a3b",
      workbenchRow: qwen,
      validFamilyIds: validFamilies,
      xrayStatusMap: null,
      xrayLoadState: "loading",
    });
    expect(whileLoadingXray.xray.href).toBe(`${BASE}xray/?lang=ko#/model/qwen4-35b-a3b`);
    expect(whileLoadingXray.xray.hint).toContain("확인 중");
    expect(whileLoadingXray.xray.hint).not.toContain("미수록");

    const afterErrorArkXray = resolveArkCrossLinks({
      baseUrl: BASE,
      locale: "ko",
      view: "workbench",
      currentHash: "#/wb/qwen4-35b-a3b",
      workbenchRow: qwen,
      validFamilyIds: validFamilies,
      xrayStatusMap: null,
      xrayLoadState: "error",
    });
    expect(afterErrorArkXray.xray.href).toBe(`${BASE}xray/?lang=ko#/model/qwen4-35b-a3b`);
    expect(afterErrorArkXray.xray.hint).not.toContain("확인 중");
    expect(afterErrorArkXray.xray.hint).toContain("실패");

    const afterErrorAtlasXray = resolveAtlasCrossLinks({
      baseUrl: BASE,
      locale: "en",
      route: { tab: "arch", familyId: "qwen4_engram_moe", modelSlug: "qwen4-35b-a3b" },
      currentHash: "#/arch/qwen4_engram_moe?slug=qwen4-35b-a3b",
      indexes: atlasIndexes,
      activeFamilyId: "qwen4_engram_moe",
      xrayStatusMap: null,
      xrayLoadState: "error",
    });
    expect(afterErrorAtlasXray.xray.href).toBe(`${BASE}xray/?lang=en#/model/qwen4-35b-a3b`);
    expect(afterErrorAtlasXray.xray.hint).not.toContain("Checking");
    expect(afterErrorAtlasXray.xray.hint).toContain("failed");

    // 7) Skipped (gguf_only / gated) vs Missing X-Ray models keep distinct truthful destinations
    const skippedModel = xrayIndex.models.find((m) => m.status !== "ok");
    expect(skippedModel).toBeDefined();
    const skippedRow = rowsBySlug[skippedModel!.slug];
    if (skippedRow) {
      const fromSkipped = resolveArkCrossLinks({
        baseUrl: BASE,
        locale: "ko",
        view: "workbench",
        currentHash: `#/wb/${skippedRow.slug}`,
        workbenchRow: skippedRow,
        validFamilyIds: validFamilies,
        xrayStatusMap,
      });
      expect(fromSkipped.xray.href).toBe(`${BASE}xray/?lang=ko#/model/${encodeURIComponent(skippedRow.slug)}`);
      expect(fromSkipped.xray.hint).toBeTruthy();
    }

    const missingRow = allRows.find((r) => r.inf?.runnable && !xrayStatusMap.has(r.slug));
    expect(missingRow).toBeDefined();
    const fromMissing = resolveArkCrossLinks({
      baseUrl: BASE,
      locale: "ko",
      view: "workbench",
      currentHash: `#/wb/${missingRow!.slug}`,
      workbenchRow: missingRow!,
      validFamilyIds: validFamilies,
      xrayStatusMap,
    });
    expect(fromMissing.xray.href).toBe(`${BASE}xray/?lang=ko#/directory`);
    expect(fromMissing.xray.hint).toBeTruthy();

    // 7) X-Ray inspect (standard vs helper) & compare/directory
    const qwenIdx = xrayIndex.models.find((m) => m.slug === "qwen4-35b-a3b")!;
    const fromXrayQwen = resolveXrayCrossLinks({
      baseUrl: BASE,
      locale: "ko",
      route: { tab: "inspect", slug: "qwen4-35b-a3b", layerIdx: 5 },
      currentHash: "#/model/qwen4-35b-a3b/layer/5",
      inspectedModel: qwenIdx,
    });
    expect(fromXrayQwen.ark.href).toBe(`${BASE}?lang=ko#/wb/qwen4-35b-a3b`);
    expect(fromXrayQwen.atlas.href).toBe(`${BASE}atlas/?lang=ko#/arch/qwen4_engram_moe?slug=qwen4-35b-a3b`);

    const helperIdx = xrayIndex.models.find((m) => m.status === "ok" && m.isHelper)!;
    const fromXrayHelper = resolveXrayCrossLinks({
      baseUrl: BASE,
      locale: "ko",
      route: { tab: "inspect", slug: helperIdx.slug },
      currentHash: `#/model/${helperIdx.slug}`,
      inspectedModel: helperIdx,
    });
    expect(fromXrayHelper.ark.href).toBe(`${BASE}?lang=ko#/catalog`);

    const fromXrayCompare = resolveXrayCrossLinks({
      baseUrl: BASE,
      locale: "en",
      route: { tab: "compare", compareLeft: "qwen4-35b-a3b", compareRight: "deepseek-v4-1-flash-1214" },
      currentHash: "#/compare/qwen4-35b-a3b/deepseek-v4-1-flash-1214",
      inspectedModel: null,
    });
    expect(fromXrayCompare.ark.href).toBe(`${BASE}?lang=en#/`);
    expect(fromXrayCompare.atlas.href).toBe(`${BASE}atlas/?lang=en#/arch`);
  });

  it("emits explicit ?lang=ko|en on outer query without clobbering inner hash params", () => {
    expect(buildExplicitLangUrl(`${BASE}atlas/`, "#/arch/qwen4_engram_moe?node=ple&slug=qwen4-35b-a3b", "ko")).toBe(
      `${BASE}atlas/?lang=ko#/arch/qwen4_engram_moe?node=ple&slug=qwen4-35b-a3b`,
    );
    expect(
      buildShareablePageUrl("#/papers?model=qwen4_engram_moe&slug=qwen4-35b-a3b", "ko", {
        origin: "https://arknill.github.io",
        pathname: `${BASE}atlas/`,
        search: "?lang=en",
      }),
    ).toBe(`https://arknill.github.io${BASE}atlas/?lang=ko#/papers?model=qwen4_engram_moe&slug=qwen4-35b-a3b`);

    expect(buildFullShareUrl("#/rec?hw=rtx5090", "ko", { explicitLang: true })).toContain("?lang=ko#/rec?hw=rtx5090");
    expect(buildMainArkUrl(BASE, "#/wb/qwen4-35b-a3b", "ko", { explicitLang: true })).toBe(
      `${BASE}?lang=ko#/wb/qwen4-35b-a3b`,
    );
    expect(
      buildAtlasSubpageUrl(BASE, { tab: "arch", familyId: "qwen4_engram_moe" }, "ko", { explicitLang: true }),
    ).toBe(`${BASE}atlas/?lang=ko#/arch/qwen4_engram_moe`);
  });

  it("builds 3-site public navigation links for KO and EN", () => {
    const ko = buildSiteBridgeLinks(BASE, "ko");
    expect(ko).toEqual([
      { id: "blog", href: "/ko/", label: "블로그", current: false },
      { id: "ark", href: `${BASE}?lang=ko`, label: "모델 방주", current: true },
      { id: "chronicle", href: "/llm-chronicle/?lang=ko", label: "LLM 연대기", current: false },
    ]);

    const en = buildSiteBridgeLinks(BASE, "en");
    expect(en).toEqual([
      { id: "blog", href: "/", label: "Blog", current: false },
      { id: "ark", href: `${BASE}?lang=en`, label: "Model Ark", current: true },
      { id: "chronicle", href: "/llm-chronicle/?lang=en", label: "LLM Chronicle", current: false },
    ]);

    const chromeSrc = fs.readFileSync(path.join(APP_ROOT, "src/components/ArkTopChrome.tsx"), "utf-8");
    const indexCssSrc = fs.readFileSync(path.join(APP_ROOT, "src/index.css"), "utf-8");
    expect(chromeSrc).toContain('<h1 className="sr-only">{title}</h1>');
    expect(chromeSrc).toContain("buildSiteBridgeLinks");
    expect(chromeSrc).toContain("ark-chrome-bridge-wide");
    expect(chromeSrc).not.toContain('target="_blank"');
    // Portal 5-link mode delays inline reveal until 62em (992px) so EN 816-850px WeightDock never truncates
    expect(indexCssSrc).toContain("@container chrome (min-width: 52em)");
    expect(indexCssSrc).toContain("@container chrome (min-width: 62em)");
    expect(indexCssSrc).toContain("header.ark-chrome-bridge-wide .ark-chrome-bridge-nav");

    // Portal override mode builds 5 top-level navigation links cleanly
    const portalKo = buildSiteBridgeLinks("/ark/", "ko", {
      portalRoot: "/",
      timelinePath: "/timeline/",
      weightdockPath: "/weightdock/",
      blogUrl: "https://arknill.github.io/",
    });
    expect(portalKo.map((x) => `${x.id}:${x.href}`)).toEqual([
      "portal:/?lang=ko",
      "ark:/ark/?lang=ko",
      "chronicle:/timeline/?lang=ko",
      "weightdock:/weightdock/?lang=ko",
      "blog:https://arknill.github.io/ko/",
    ]);
    // Transient ?theme= handoff param is stripped from shareable URLs
    expect(
      buildShareablePageUrl("#/wb/gemma-4-e4b-instruct", "en", {
        origin: "https://arknill.com",
        pathname: "/ark/",
        search: "?theme=light&lang=ko",
      }),
    ).toBe("https://arknill.com/ark/?lang=en#/wb/gemma-4-e4b-instruct");
  });

  it("enforces zero browser probing, zero 3rd-party assets, and zero public leaks across header/display modules", () => {
    const files = [
      "index.html",
      "atlas/index.html",
      "xray/index.html",
      "public/boot.js",
      "public/og/favicon-ark.svg",
      "public/og/favicon-atlas.svg",
      "public/og/favicon-xray.svg",
      "src/core/displayPrefs.ts",
      "src/core/navLinks.ts",
      "src/display/storage.ts",
      "src/display/useDisplayPrefs.ts",
      "src/components/ArkTopChrome.tsx",
      "src/components/DisplaySettings.tsx",
      "src/i18n/index.tsx",
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(APP_ROOT, rel), "utf-8");
      expect(scanForbiddenApis(content), `Forbidden API in ${rel}`).toEqual([]);
      expect(scanForbiddenAssetRequests(content), `Forbidden external asset in ${rel}`).toEqual([]);
      expect(scanPublicLeaks(content), `Public leak in ${rel}`).toEqual([]);
    }
  });
});
