import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildQuantMatrix,
  buildRecommendedStacks,
  countRunnableForHw,
  evaluateModel,
  resolveWorkbenchConfig,
} from "../engine";
import { buildContextCurve, estimatePerformance } from "../perf";
import { buildWorkbenchCommands } from "../commands";
import { buildBlueprintLayout } from "../blueprint";
import { buildHashRoute, parseHashRoute } from "../urlState";
import { buildCompareItems } from "../compare";
import { calcStorageBudget, DEFAULT_HW, fmtTB, fmtTbAsTiB, fmtTiB, HW_PRESETS } from "../presets";
import { scanForbiddenApis, scanPublicLeaks } from "../privacyGuard";
import type { CatalogRow, CatalogV3, TaxonomyV3 } from "../types";

const APP_ROOT = path.resolve(__dirname, "../../..");
const catalog: CatalogV3 = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "public/data/catalog.json"), "utf-8"));
const taxonomy: TaxonomyV3 = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "public/data/taxonomy.json"), "utf-8"));
const allRows: CatalogRow[] = catalog.sheets.flatMap((s) =>
  s.rows.map((r) => ({ ...r, sheetKey: s.key, sheetLabel: s.label })),
);
const rowsById = Object.fromEntries(allRows.map((r) => [r.id, r]));
const runnableRows = allRows.filter((r) => r.inf?.runnable);

describe("Open-Weight Model Ark v3 Core Regression Suite", () => {
  it("loads schema v3.0.0 with 434 items, 327 runnable, and 0 dangling arch families", () => {
    expect(catalog.schemaVersion).toBe("3.0.0");
    expect(taxonomy.schemaVersion).toBe("3.0.0");
    expect(allRows.length).toBe(434);
    expect(runnableRows.length).toBe(327);
    expect(Object.keys(taxonomy.engines).length).toBe(13);
    expect(Object.keys(taxonomy.specDecoders).length).toBe(9);
    expect(Object.keys(taxonomy.attentionKernels).length).toBe(10);
    expect(Object.keys(taxonomy.archFamilies).length).toBe(41);
    expect(taxonomy.roadmap.length).toBe(5);
    expect(HW_PRESETS.length).toBe(25);

    const uniqueSlugs = new Set(allRows.map((r) => r.slug));
    expect(uniqueSlugs.size).toBe(434);

    for (const r of allRows) {
      if (r.arch?.family) {
        expect(taxonomy.archFamilies[r.arch.family]).toBeDefined();
      }
    }
  });

  it("evaluates all 25 presets x 434 items cleanly with 0 NaN/Infinity", () => {
    for (const preset of HW_PRESETS) {
      const cnt = countRunnableForHw(allRows, preset.hw, taxonomy);
      expect(cnt.total).toBe(327);
      expect(cnt.ok).toBeGreaterThan(0);
      for (const r of runnableRows) {
        const ev = evaluateModel(r, preset.hw, taxonomy);
        expect(Number.isFinite(ev.vramNeed)).toBe(true);
        expect(Number.isFinite(ev.ramNeed)).toBe(true);
        expect(Number.isFinite(ev.rankScore)).toBe(true);
      }
    }
  });

  it("runs 4-tier scenarios, quant matrix, Roofline perf, CLI & SVG blueprint across all 327 runnable models", () => {
    const scenarios = ["extreme", "sweet", "my_rig", "optimal"] as const;
    let totalMatrixRows = 0;
    let totalCmds = 0;
    let totalSvgs = 0;

    for (const r of runnableRows) {
      for (const sc of scenarios) {
        const cfg = resolveWorkbenchConfig(
          r,
          DEFAULT_HW,
          { wbScenario: sc, wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: "auto", wbPromptLen: 8192 },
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

    expect(totalMatrixRows).toBeGreaterThan(2000);
    expect(totalCmds).toBeGreaterThan(1000);
    expect(totalSvgs).toBe(327);
  });

  it("builds context-cliff curves, VS compare items, recommended stacks, and round-trips deep links", () => {
    const sampleLlms = runnableRows.filter((r) => r.inf.role === "llm_moe").slice(0, 3);
    expect(sampleLlms.length).toBe(3);

    const cfg = resolveWorkbenchConfig(
      sampleLlms[0],
      HW_PRESETS[3].hw, // rtx5090
      { wbScenario: "my_rig", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: "auto", wbPromptLen: 8192 },
      taxonomy,
    )!;
    const curve = buildContextCurve(sampleLlms[0], cfg, taxonomy);
    expect(curve.length).toBeGreaterThanOrEqual(4);
    expect(curve.every((pt) => Number.isFinite(pt.decodeTps) && pt.decodeTps > 0)).toBe(true);

    const vs = buildCompareItems(sampleLlms, HW_PRESETS[3].hw, taxonomy);
    expect(vs.length).toBe(3);

    const stacks = buildRecommendedStacks(allRows, HW_PRESETS[3].hw, new Set(["all"]), taxonomy);
    expect(stacks.length).toBe(3);
    expect(stacks[0].items.length).toBeGreaterThan(0);

    const hash = buildHashRoute({
      view: "workbench",
      wbSlug: sampleLlms[0].slug,
      wbSubTab: "quants",
      hw: HW_PRESETS[3].hw,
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
    // 24 TB HDD (decimal) = 21.83 TiB (OS/Windows display)
    expect(fmtTbAsTiB(24)).toBe("21.83");
    expect(fmtTB(catalog.stats.totalOrigGb)).toBe("50.92");
    expect(fmtTiB(catalog.stats.totalOrigGb)).toBe("46.31");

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

  it("passes strict zero-privacy-leak & zero-hardware-probing gates across data and source files", () => {
    const catRaw = fs.readFileSync(path.join(APP_ROOT, "public/data/catalog.json"), "utf-8");
    const taxRaw = fs.readFileSync(path.join(APP_ROOT, "public/data/taxonomy.json"), "utf-8");
    expect(scanPublicLeaks(catRaw)).toEqual([]);
    expect(scanPublicLeaks(taxRaw)).toEqual([]);

    // Scan all TS/TSX source files (excluding privacyGuard.ts itself) for forbidden hardware APIs & leaks
    const srcDir = path.join(APP_ROOT, "src");
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((ent) => {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) return walk(full);
        if (/\.(ts|tsx)$/.test(ent.name) && ent.name !== "privacyGuard.ts") return [full];
        return [];
      });
    for (const fp of walk(srcDir)) {
      const txt = fs.readFileSync(fp, "utf-8");
      expect(scanForbiddenApis(txt), `Forbidden hardware probing API in ${fp}`).toEqual([]);
      expect(scanPublicLeaks(txt), `Forbidden public leak pattern in ${fp}`).toEqual([]);
    }
  });
});
