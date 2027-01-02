import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ArchAtlasSchema,
  EXTERNAL_DRAFT_SPEC_BY_FAMILY,
  STARTER_FAMILY_IDS,
  buildAtlasFamilyMarkdown,
  buildAtlasHash,
  buildAtlasIndexes,
  buildAtlasSubpageUrl,
  buildMainArkUrl,
  buildTopologyLayout,
  compareAtlasFamilies,
  filterAtlasPapers,
  findMatchedModelInFamily,
  getFamilyLatestDate,
  getFamilyPaperGuide,
  getFamilyPlainIntro,
  getNodePapers,
  getNodePapersSplit,
  isPartialMechanismOnFamily,
  matchesFamilySearch,
  parseAtlasHash,
  resolveAtlasFamilyForRow,
  rowHasMechanism,
  selectGuideFamilies,
} from "../archAtlas";
import {
  scanForbiddenApis,
  scanForbiddenAssetRequests,
  scanPublicLeaks,
} from "../privacyGuard";
import { compareRowsByLatest, formatReleaseBadge } from "../recency";
import {
  StructureNeighborsSchema,
  buildExploreSubgraph,
  buildGraphExportSnapshot,
  computeExploreGraphLayout,
} from "../structureGraph";
import { buildBlueprintLayout, resolveRowBlueprintArch, stageImpactExplain } from "../blueprint";
import {
  bumpClipboardReq,
  claimClipboardReq,
  createThrottledHashReplacer,
  isLatestClipboardReq,
  subscribeClipboardReq,
} from "../urlHistory";
import {
  AUTO_EXPAND_ORG,
  resolveExpandedOrgId,
  resolveNextExpandedOrgOnHashPropChange,
} from "../orgs";
import { buildAllModelQuants, buildModelScenarios, buildQuantMatrix, evaluateModel, hasExtendedCtx, resolveEffectiveRowArch, resolveWorkbenchConfig } from "../engine";
import { buildSingleEngineCmd, buildWorkbenchCommands, engineSupportsSpecCli } from "../commands";
import { buildCompareItems, canCompareSpeed, computeCompareDelta } from "../compare";
import { buildCompareLlmMd, buildWorkbenchLlmMd } from "../llmExport";
import { tRole } from "../i18n";
import { buildContextCurve, detectContextCliffs, estimatePerformance, formatPerfQuickSummary } from "../perf";
import { getEffectiveOs } from "../appleSilicon";
import { buildHashRoute, parseHashRoute, resolveRouteHw } from "../urlState";
import { HW_PRESETS, HW_PRESET_BY_ID, activePresetId, calcMediaPlacement, fmtMinFloorGb, fmtNvmeSpill, fmtRam, fmtSpillDecimal, fmtVramComparePair, fmtVramReq, getHwBudget, getLlmUsableRamGb, getMediaMinUmaRamGb, getSingleNodeHwBudget, hasDecodeKvCache, isCommercialTagLic, isConstantStateRow, isLlmRole, isMediaRole, needsRagMultiNodeSplit } from "../presets";
import type { CatalogV3, TaxonomyV3, WorkbenchOverrides } from "../types";

const APP_ROOT = path.resolve(__dirname, "../../..");

describe("Open-Weight Architecture & Papers Atlas (/atlas/)", () => {
  const rawAtlas = fs.readFileSync(path.join(APP_ROOT, "public/data/arch-atlas.json"), "utf-8");
  const catalog = JSON.parse(
    fs.readFileSync(path.join(APP_ROOT, "public/data/catalog.json"), "utf-8"),
  ) as CatalogV3;
  const taxonomy = JSON.parse(
    fs.readFileSync(path.join(APP_ROOT, "public/data/taxonomy.json"), "utf-8"),
  ) as TaxonomyV3;
  const allRows = catalog.sheets.flatMap((s) =>
    s.rows.map((r) => ({ ...r, sheetKey: s.key, sheetLabel: s.label })),
  );
  const atlas = ArchAtlasSchema.parse(JSON.parse(rawAtlas));
  const idx = buildAtlasIndexes(atlas, allRows);

  it("covers 100% of taxonomy archFamilies with zero dangling refs and zero leaks", () => {
    expect(scanPublicLeaks(rawAtlas)).toEqual([]);

    const taxFams = Object.keys(taxonomy.archFamilies).sort();
    const atlasFams = atlas.families.map((f) => f.familyId).sort();
    expect(atlasFams).toEqual(taxFams);
    expect(atlas.papers.length).toBeGreaterThanOrEqual(70);
    expect(atlas.mechanisms.length).toBeGreaterThanOrEqual(20);

    for (const m of atlas.mechanisms) {
      for (const pid of m.paperIds) {
        expect(idx.paperById.has(pid), `Unknown paper ${pid} in mech ${m.id}`).toBe(true);
      }
    }

    for (const f of atlas.families) {
      for (const mid of f.mechanismIds) {
        expect(idx.mechById.has(mid), `Unknown mech ${mid} in family ${f.familyId}`).toBe(true);
      }
      for (const pid of f.paperIds) {
        expect(idx.paperById.has(pid), `Unknown paper ${pid} in family ${f.familyId}`).toBe(true);
      }
      for (const rfid of f.relatedFamilyIds) {
        expect(idx.familyById.has(rfid), `Unknown related ${rfid} in ${f.familyId}`).toBe(true);
        expect(rfid).not.toBe(f.familyId);
      }
    }
  });

  it("computes valid 2D SVG topology layouts for all 42 families in KO and EN", () => {
    for (const f of atlas.families) {
      for (const loc of ["ko", "en"] as const) {
        const layout = buildTopologyLayout(f, loc);
        expect(layout.totalW).toBeGreaterThan(300);
        expect(layout.totalH).toBeGreaterThan(100);
        expect(layout.nodes.length).toBe(f.diagram.nodes.length);
        expect(layout.edges.length).toBe(f.diagram.edges.length);

        for (const n of layout.nodes) {
          expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true);
          expect(n.w).toBeGreaterThan(100);
          expect(n.h).toBeGreaterThan(60);
          expect(n.titleLines.length).toBeGreaterThanOrEqual(1);
        }
        for (const e of layout.edges) {
          expect(e.pathD.startsWith("M ")).toBe(true);
          expect(Number.isFinite(e.labelX) && Number.isFinite(e.labelY)).toBe(true);
        }
      }
    }
  });

  it("supports node paper inspection, 2-family diff, paper filters, and hash routes", () => {
    const dsV4 = idx.familyById.get("deepseek_v4_mla_dsa")!;
    const mlaNode = dsV4.diagram.nodes.find((n) => n.mechanismId === "mla")!;
    const papers = getNodePapers(mlaNode, idx);
    expect(papers.length).toBeGreaterThanOrEqual(3);
    expect(papers.some((p) => p.arxivId === "2405.04434")).toBe(true);

    const diff = compareAtlasFamilies("deepseek_v4_mla_dsa", "qwen4_engram_moe", idx);
    expect(diff).not.toBeNull();
    expect(diff!.sharedMechanisms.map((m) => m.id)).toContain("dsa_csa");
    expect(diff!.sharedMechanisms.map((m) => m.id)).toContain("fine_moe");
    expect(diff!.sharedMechanisms.map((m) => m.id)).toContain("engram_ple");
    expect(diff!.leftOnlyMechanisms.map((m) => m.id)).toContain("mla");
    expect(diff!.rightOnlyMechanisms.map((m) => m.id)).toContain("gdn");

    const engramHits = filterAtlasPapers(atlas.papers, idx, { query: "2601.07372" });
    expect(engramHits.length).toBe(1);
    expect(engramHits[0].id).toBe("engram_2026");

    const parsedArch = parseAtlasHash("#/arch/qwen4_engram_moe?node=ple");
    expect(parsedArch).toEqual({ tab: "arch", familyId: "qwen4_engram_moe", nodeId: "ple" });
    expect(buildAtlasHash(parsedArch)).toBe("#/arch/qwen4_engram_moe?node=ple");

    const parsedMatrix = parseAtlasHash("#/matrix?mech=mla&left=deepseek_v4_mla_dsa&right=kimi_k31_kda_latent");
    expect(parsedMatrix).toEqual({
      tab: "matrix",
      mechanismId: "mla",
      compareLeft: "deepseek_v4_mla_dsa",
      compareRight: "kimi_k31_kda_latent",
    });

    expect(buildMainArkUrl("/open-weight-model-ark-202612/", "#/wb/deepseek-v4-1-flash-1214", "en")).toBe(
      "/open-weight-model-ark-202612/?lang=en#/wb/deepseek-v4-1-flash-1214",
    );
    expect(
      buildAtlasSubpageUrl("/open-weight-model-ark-202612/", { tab: "arch", familyId: "qwen4_engram_moe" }, "ko"),
    ).toBe("/open-weight-model-ark-202612/atlas/#/arch/qwen4_engram_moe");
  });

  it("provides curated model-first paper guides with official representative models and 2-step reading order", () => {
    // 1) All 12 curated starter families exist and top 5 highlight latest Dec 2026 releases
    expect(STARTER_FAMILY_IDS.length).toBe(12);
    expect(atlas.families.length).toBe(42);
    expect(atlas.papers.length).toBeGreaterThanOrEqual(101);
    const starters = selectGuideFamilies(atlas, idx, { scope: "starter" });
    expect(starters.length).toBe(12);
    expect(starters[0].familyId).toBe("qwen4_engram_moe");
    const starterSet = new Set(starters.map((f) => f.familyId));
    for (const fid of [
      "deepseek_v4_mla_dsa",
      "qwen4_engram_moe",
      "mistral5_nemochonk_moe",
      "muse_glimmer_vlm",
      "ling_ring_hybrid_moe",
    ]) {
      expect(starterSet.has(fid), `Missing starter ${fid}`).toBe(true);
    }
    for (const scope of ["starter", "flagship", "all"] as const) {
      const list = selectGuideFamilies(atlas, idx, { scope });
      for (let i = 1; i < list.length; i += 1) {
        const prev = getFamilyLatestDate(list[i - 1].familyId, idx);
        const cur = getFamilyLatestDate(list[i].familyId, idx);
        if (prev && cur) {
          expect(cur <= prev, `selectGuideFamilies(${scope}) inverted at ${i}: ${cur} > ${prev}`).toBe(true);
        }
      }
    }
    expect(getFamilyPaperGuide("mistral5_nemochonk_moe", idx)!.primaryModel!.slug).toBe(
      "mistral-5-nano-nemochonk-nano",
    );
    expect(getFamilyPaperGuide("muse_glimmer_vlm", idx)!.primaryModel!.slug).toBe(
      "meta-muse-glimmer-1-5-30b",
    );
    expect(getFamilyPaperGuide("ling_ring_hybrid_moe", idx)!.primaryModel!.slug).toBe(
      "inclusionai-ling-3-3-flash",
    );
    expect(getFamilyPaperGuide("ling_ring_hybrid_moe", idx)!.hint?.prePaperNoteKo).toBeTruthy();

    for (const f of starters) {
      const guide = getFamilyPaperGuide(f.familyId, idx);
      expect(guide, `Missing guide for ${f.familyId}`).not.toBeNull();
      expect(guide!.primaryModel, `Missing primary model for ${f.familyId}`).not.toBeNull();
      expect(guide!.primaryModel!.sheetKey).toBe("s1");
      expect(guide!.primaryModel!.model).not.toMatch(/obliterated|uncensored|abliterated/i);
      expect(guide!.corePapers.length).toBeGreaterThanOrEqual(2);

      // Step 1 (core) and Step 2 (foundational) must be strictly disjoint
      const coreIds = new Set(guide!.corePapers.map((p) => p.id));
      for (const ref of guide!.foundationalPapers) {
        expect(coreIds.has(ref.paper.id)).toBe(false);
      }
      expect(guide!.totalPaperCount).toBe(guide!.corePapers.length + guide!.foundationalPapers.length);
    }

    // 2) Model-name search finds non-starter families across all 42 families
    const wanHits = selectGuideFamilies(atlas, idx, {
      scope: "starter",
      query: "Wan 2.2",
      taxFamilies: taxonomy.archFamilies,
    });
    expect(wanHits.map((f) => f.familyId)).toContain("dit_video_3d");

    // 3) #/papers?model=<fid> hash route round-trip
    const parsedModelGuide = parseAtlasHash("#/papers?model=deepseek_v4_mla_dsa");
    expect(parsedModelGuide).toEqual({ tab: "papers", paperModelId: "deepseek_v4_mla_dsa" });
    expect(buildAtlasHash(parsedModelGuide)).toBe("#/papers?model=deepseek_v4_mla_dsa");
    expect(
      buildAtlasSubpageUrl(
        "/open-weight-model-ark-202612/",
        { tab: "papers", paperModelId: "gemma4_swa_dense" },
        "en",
      ),
    ).toBe("/open-weight-model-ark-202612/atlas/?lang=en#/papers?model=gemma4_swa_dense");
  });

  it("recovers 100% full-name model search, separates foundational papers honestly, and localizes EN SVG edges", () => {
    // 1) Every catalog model linked to an atlas family must be found by its full exact name
    const linkedRows = allRows.filter(
      (r): r is typeof r & { arch: { family: string } } =>
        typeof r.arch?.family === "string" && idx.familyById.has(r.arch.family),
    );
    expect(linkedRows.length).toBeGreaterThanOrEqual(320);
    for (const r of linkedRows) {
      const fam = idx.familyById.get(r.arch.family)!;
      expect(
        matchesFamilySearch(fam, r.model, idx, taxonomy.archFamilies),
        `Sidebar search missed full name: ${r.model}`,
      ).toBe(true);
      const guideHits = selectGuideFamilies(atlas, idx, {
        scope: "starter",
        query: r.model,
        taxFamilies: taxonomy.archFamilies,
      });
      expect(
        guideHits.some((f) => f.familyId === fam.familyId),
        `Guide search missed full name: ${r.model}`,
      ).toBe(true);
      expect(findMatchedModelInFamily(fam.familyId, r.model, idx)?.slug).toBe(r.slug);
    }

    // 2) Foundational papers must not pull unrelated other models' tech reports
    for (const f of atlas.families) {
      const guide = getFamilyPaperGuide(f.familyId, idx)!;
      expect(guide.readingPaths.fromBasics.length).toBeGreaterThanOrEqual(1);
      expect(guide.readingPaths.latestFirst.length).toBeGreaterThanOrEqual(1);
      const plainKo = getFamilyPlainIntro(f, "ko");
      const plainEn = getFamilyPlainIntro(f, "en");
      expect(plainKo.question.length).toBeGreaterThan(5);
      expect(plainEn.answer.length).toBeGreaterThan(5);
      for (const ref of guide.foundationalPapers) {
        const directNodePids = new Set(f.diagram.nodes.flatMap((n) => n.paperIds || []));
        if (!directNodePids.has(ref.paper.id)) {
          expect(ref.paper.kind, `${f.familyId} leaked model_report ${ref.paper.id}`).not.toBe("model_report");
        }
      }
    }

    // 3) Compare separates direct core intersection from mechanism-related papers
    const diff = compareAtlasFamilies("deepseek_v4_mla_dsa", "qwen4_engram_moe", idx)!;
    expect(diff.sharedCorePapers.length).toBe(0);
    expect(diff.sharedFoundationalPapers.every((p) => p.kind !== "model_report")).toBe(true);
    expect(diff.sharedPapers.length).toBeGreaterThanOrEqual(diff.sharedFoundationalPapers.length);

    // 4) Node paper split distinguishes direct node refs from mechanism background refs
    const dsV4 = idx.familyById.get("deepseek_v4_mla_dsa")!;
    const mlaNode = dsV4.diagram.nodes.find((n) => n.mechanismId === "mla")!;
    const split = getNodePapersSplit(mlaNode, idx);
    expect(split.directPapers.length).toBeGreaterThanOrEqual(2);
    const directIds = new Set(split.directPapers.map((p) => p.id));
    expect(split.backgroundPapers.every((p) => !directIds.has(p.id))).toBe(true);

    // 5) EN topology edge labels contain zero Hangul characters
    for (const f of atlas.families) {
      const enLayout = buildTopologyLayout(f, "en");
      for (const e of enLayout.edges) {
        if (e.displayLabel) {
          expect(e.displayLabel, `Hangul leaked in EN edge: ${e.displayLabel}`).not.toMatch(/[가-힣]/);
        }
      }
    }

    // 6) modelSlug round-trip in Atlas hash router
    const withSlug = parseAtlasHash("#/arch/deepseek_v4_mla_dsa?node=mla&slug=deepseek-v4-1-flash-1214");
    expect(withSlug).toEqual({
      tab: "arch",
      familyId: "deepseek_v4_mla_dsa",
      nodeId: "mla",
      modelSlug: "deepseek-v4-1-flash-1214",
    });
    expect(buildAtlasHash(withSlug)).toBe("#/arch/deepseek_v4_mla_dsa?node=mla&slug=deepseek-v4-1-flash-1214");
  });

  it("passes zero-probing, zero-3rd-party-asset, and zero-leak policy across /atlas/ files", () => {
    const targets = [
      "atlas/index.html",
      "src/atlas/main.tsx",
      "src/atlas/AtlasApp.tsx",
      "src/atlas/TopologySvg.tsx",
      "src/atlas/MatrixSection.tsx",
      "src/atlas/ModelsSection.tsx",
      "src/atlas/OrgsSection.tsx",
      "src/atlas/RoadmapSection.tsx",
      "src/atlas/PapersSection.tsx",
      "src/atlas/PaperRow.tsx",
      "src/core/archAtlas.ts",
      "src/core/recency.ts",
      "pipeline/build_arch_atlas.py",
    ];
    for (const rel of targets) {
      const content = fs.readFileSync(path.join(APP_ROOT, rel), "utf-8");
      expect(scanForbiddenApis(content), `Forbidden browser API in ${rel}`).toEqual([]);
      expect(scanForbiddenAssetRequests(content), `Forbidden external asset in ${rel}`).toEqual([]);
      expect(scanPublicLeaks(content), `Public leak in ${rel}`).toEqual([]);
    }
  });

  it("enforces catalog data parity (zero orphan papers, arXiv month match, ctxK parity, latest-first sorting)", () => {
    // 1) Zero orphan papers & arXiv YYMM parity
    const refPapers = new Set<string>();
    for (const f of atlas.families) for (const pid of f.paperIds) refPapers.add(pid);
    for (const m of atlas.mechanisms) for (const pid of m.paperIds) refPapers.add(pid);
    for (const p of atlas.papers) {
      expect(refPapers.has(p.id), `Orphan paper: ${p.id}`).toBe(true);
      const m = (p.url || "").match(/arxiv\.org\/(?:abs|pdf)\/(\d{2})(\d{2})\./);
      if (m) {
        expect(p.year, `arXiv year mismatch on ${p.id}`).toBe(2000 + Number(m[1]));
        if (p.month) expect(p.month, `arXiv month mismatch on ${p.id}`).toBe(Number(m[2]));
      }
    }

    // 2) Non-zero ctxK === max_ctx_k parity & 2-A regression anchors
    const byId = Object.fromEntries(allRows.map((r) => [r.id, r]));
    for (const r of allRows) {
      if ((r.arch?.ctxK || 0) > 0 && (r.inf?.max_ctx_k || 0) > 0) {
        expect(r.arch.ctxK, `ctxK != max_ctx_k on ${r.id}`).toBe(r.inf.max_ctx_k);
      }
    }
    expect(byId["1_120"]?.note).not.toContain("신축");
    expect(byId["1_120"]?.inf.params_b).toBe(5.1);
    expect(byId["1_242"]?.note).not.toContain("T2V MoE T2V MoE");
    expect(byId["1_91"]?.lic).toContain("cc-by-nc");
    expect(byId["1_104"]?.lic).toContain("apache-2.0");
    expect(byId["1_14"]?.mod).toBe("멀티모달");
    expect(byId["1_15"]?.mod).toBe("멀티모달");
    expect(byId["1_265"]?.inf.params_b).toBe(0.63);
    expect(byId["1_275"]?.inf.params_b).toBe(1.55);
    expect(byId["1_285"]?.inf.params_b).toBe(1.14);
    expect(byId["1_244"]?.inf.params_b).toBe(13.6);
    expect(taxonomy.archFamilies.qwen38_dense_gdn.specSupport).toContain("mtp");
    expect(taxonomy.archFamilies.glm53_hybrid_mhc.stages[3]?.sub).not.toContain("Pro 753B");

    // 3) Latest-first sorting puts Dec 31 flagships ahead of older entries & preserves undated order
    const s1Rows = allRows.filter((r) => r.sheetKey === "s1");
    const latestS1 = [...s1Rows].sort(compareRowsByLatest);
    expect(latestS1[0].released).toBe("2026-12-31");
    expect(latestS1[0].id).toBe("1_323"); // River AI River-1-Base (2.66T, 2026-12-31)
    expect(formatReleaseBadge("2026-12-31")).toBe("26.12.31");
    expect(formatReleaseBadge("2026-04")).toBe("26.04");
    expect(getFamilyLatestDate("ling_ring_hybrid_moe", idx)).toBe("2026-12-26");
    const s4Rows = allRows.filter((r) => r.sheetKey === "s4");
    const latestS4 = [...s4Rows].sort(compareRowsByLatest);
    expect(latestS4.map((r) => r.no)).toEqual(s4Rows.map((r) => r.no));

    // 4) Atlas & catalog data parity regressions
    // no React hooks placed after early return in AtlasApp.tsx
    const atlasAppSrc = fs.readFileSync(path.join(APP_ROOT, "src/atlas/AtlasApp.tsx"), "utf-8");
    const earlyRetIdx = atlasAppSrc.indexOf("if (!atlas || !arkData || !indexes)");
    expect(earlyRetIdx).toBeGreaterThan(0);
    const afterEarlyRet = atlasAppSrc.slice(earlyRetIdx);
    expect(afterEarlyRet).not.toMatch(/\buse(?:Memo|State|Effect|Callback|Ref)\s*\(/);

    // official release dates & synchronized notes (incl. catalog-additions 1_321)
    expect(byId["1_321"]?.released).toBe("2025-12-19");
    expect(byId["1_292"]?.released).toBe("2025-06-06");
    expect(byId["1_44"]?.released).toBe("2024-12-04");
    expect(byId["1_272"]?.released).toBe("2026-03-23");
    expect(byId["1_274"]?.released).toBe("2026-01-13");
    expect(byId["1_120"]?.released).toBe("2026-10-16");
    expect(byId["1_120"]?.note).not.toContain("12/14");
    expect(byId["1_27"]?.released).toBe("2026-08-12");
    expect(byId["1_14"]?.released).toBe("2026-11-20");
    expect(byId["1_90"]?.released).toBe("2026-04");
    expect(byId["1_91"]?.released).toBeUndefined();

    // Ling-3.2-flash A25B + taxonomy sync + independent Ling-3.3 card
    expect(byId["1_36"]?.inf.active_b).toBe(25);
    expect(byId["1_36"]?.arch.experts).toContain("A25B");
    expect(taxonomy.archFamilies.ling_ring_hybrid_moe.ffnType).toContain("560B-A25B");
    expect(idx.paperById.has("ling33_flash_hf")).toBe(true);

    // BitNet b1.58 2B4T 4K context
    expect(byId["1_190"]?.arch.ctxK).toBe(4);
    expect(byId["1_190"]?.inf.max_ctx_k).toBe(4);

    // FP32 audio bf16_eq_gb corrections
    expect(byId["1_265"]?.inf.bf16_eq_gb).toBe(1.26);
    expect(byId["1_275"]?.inf.bf16_eq_gb).toBe(3.11);
    expect(byId["1_285"]?.inf.bf16_eq_gb).toBe(2.8);

    // avoid @tanstack/table-core@8.21.3 sortUndefined:"last" non-antisymmetric bug
    const catSheetSrc = fs.readFileSync(path.join(APP_ROOT, "src/views/CatalogSheetView.tsx"), "utf-8");
    expect(catSheetSrc).not.toMatch(/sortUndefined\s*:\s*["']last["']/);

    // latestFirst reading path is monotonically non-increasing across all 42 families
    for (const f of atlas.families) {
      const guide = getFamilyPaperGuide(f.familyId, idx)!;
      const ym = guide.readingPaths.latestFirst.map((p) => p.year * 100 + (p.month || 0));
      for (let i = 1; i < ym.length; i += 1) {
        expect(ym[i], `${f.familyId} latestFirst order broken at idx ${i}`).toBeLessThanOrEqual(ym[i - 1]);
      }
    }

    // GLM-5.4 documented in both KO and EN adoption notes + looped_depth + DeepSeek EN 256-384E
    const glmFam = idx.familyById.get("glm53_hybrid_mhc")!;
    expect(glmFam.adoptionNotesEn).toContain("GLM-5.4");
    expect(glmFam.mechanismIds).toContain("looped_depth");
    const dsV4Fam = idx.familyById.get("deepseek_v4_mla_dsa")!;
    expect(dsV4Fam.diagram.captionEn).toContain("256–384E");

    // regressions
    // fine_moe uses example wording, not invalid global ceiling
    const fineMoe = idx.mechById.get("fine_moe")!;
    expect(fineMoe.summaryKo).not.toContain("최대 24,576");
    expect(fineMoe.summaryEn).not.toContain("up to 24,576");

    // remaining 5 rows
    expect(byId["1_320"]?.released).toBe("2026-05-31");
    expect(byId["1_261"]?.released).toBe("2026-05-31");
    expect(byId["1_306"]?.released).toBe("2026-12-19");
    expect(byId["1_307"]?.released).toBe("2026-12-19");
    expect(byId["1_20"]?.released).toBe("2026-11");

    // official active_b on Qwen4 (3B) & Qwen3.8-Flash-Next (6B)
    for (const q4Id of ["1_4", "2_8", "2_9", "2_10", "2_35"]) {
      expect(byId[q4Id]?.inf.active_b, `${q4Id} active_b`).toBe(3);
    }
    for (const q38Id of ["1_26", "2_29"]) {
      expect(byId[q38Id]?.inf.active_b, `${q38Id} active_b`).toBe(6);
    }

    // (BitNet 4K warning) & (FP32 converted label, not lossless native)
    const rtx24 = HW_PRESET_BY_ID["rtx24"].hw;
    const bitnetScenarios = buildModelScenarios(byId["1_190"], rtx24, taxonomy, "ko");
    const bitnetExt = bitnetScenarios.find((s) => s.id === "extreme")!;
    expect(bitnetExt.warn).toContain("4K");
    expect(bitnetExt.warn).not.toContain("8K");

    const parakeetEv = evaluateModel(byId["1_265"], rtx24, taxonomy, "ko");
    expect(parakeetEv.quant).toContain("FP32 변환");
    expect(parakeetEv.tip).not.toContain("무손실");

    // Exhaustive regression across ALL runnable pure-FP32 models (incl. 5 LLM/VLM rows) in KO & EN
    const fp32Runnable = allRows.filter(
      (r) => r.inf?.runnable && /^fp32\b/i.test((r.prec || "").trim()) && !/\b(?:bf16|fp16)\b/i.test(r.prec || ""),
    );
    expect(fp32Runnable.length).toBeGreaterThanOrEqual(27);
    const bigGpu = HW_PRESET_BY_ID["rtx5090"].hw;
    for (const r of fp32Runnable) {
      for (const loc of ["ko", "en"] as const) {
        const scs = buildModelScenarios(r, bigGpu, taxonomy, loc);
        const opt = scs.find((s) => s.id === "optimal")!;
        expect(opt.title, `${r.id} (${loc}) optimal.title`).not.toMatch(/Lossless|무손실|원본/);
        expect(opt.tag, `${r.id} (${loc}) optimal.tag`).not.toMatch(/Lossless|Native|무손실|원본/);
        expect(opt.quantLabel, `${r.id} (${loc}) optimal.quantLabel`).not.toMatch(/Lossless|Native|무손실|원본/);
        const cfg = resolveWorkbenchConfig(
          r,
          bigGpu,
          { wbScenario: "optimal", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 4096 },
          taxonomy,
          loc,
        )!;
        expect(cfg).not.toBeNull();
        expect(cfg.quant.label, `${r.id} (${loc}) wb quant.label`).not.toMatch(/Lossless|Native|무손실|원본/);
        expect(cfg.quantQuality.badge, `${r.id} (${loc}) wb quality.badge`).not.toMatch(/Lossless|Native|무손실|원본/);
        const mat = buildQuantMatrix(r, bigGpu, {}, taxonomy, { locale: loc }, loc);
        const bf16Row = mat.find((m) => m.cand.id === "bf16");
        if (bf16Row) {
          expect(bf16Row.cand.label, `${r.id} (${loc}) matrix bf16`).not.toMatch(/Lossless|Native|무손실|원본/);
          expect(bf16Row.quality.badge, `${r.id} (${loc}) matrix quality`).not.toMatch(/Lossless|Native|무손실|원본/);
        }
      }
    }

    // paperPath round-trip in Atlas hash router
    const parsedPath = parseAtlasHash("#/papers/deepseek_v2_2024?model=deepseek_v4_mla_dsa&path=basics");
    expect(parsedPath).toEqual({
      tab: "papers",
      paperId: "deepseek_v2_2024",
      paperModelId: "deepseek_v4_mla_dsa",
      paperPath: "basics",
    });
    expect(buildAtlasHash(parsedPath)).toBe("#/papers/deepseek_v2_2024?model=deepseek_v4_mla_dsa&path=basics");

    // frontier_domains 2026-12 is last in authored array (first when reversed to Latest->Past)
    const fdTrack = taxonomy.roadmap.find((t) => t.id === "frontier_domains")!;
    expect(fdTrack.nodes[fdTrack.nodes.length - 1]?.era).toBe("2026-12");

    // auto-expanded OrgsView resolves real org id and never leaks internal "__auto__" sentinel into Atlas URL
    const autoResolved = resolveExpandedOrgId(AUTO_EXPAND_ORG, "community_deriv");
    expect(autoResolved).toBe("community_deriv");
    const autoUrl = buildAtlasSubpageUrl("/open-weight-model-ark-202612/", { tab: "orgs", orgId: autoResolved || undefined }, "ko", {
      explicitLang: true,
    });
    expect(autoUrl).toBe("/open-weight-model-ark-202612/atlas/?lang=ko#/orgs/community_deriv");
    expect(autoUrl).not.toContain(AUTO_EXPAND_ORG);

    const collapsedResolved = resolveExpandedOrgId(null, "community_deriv");
    expect(collapsedResolved).toBeNull();
    expect(
      buildAtlasSubpageUrl("/open-weight-model-ark-202612/", { tab: "orgs", orgId: collapsedResolved || undefined }, "en", {
        explicitLang: true,
      }),
    ).toBe("/open-weight-model-ark-202612/atlas/?lang=en#/orgs");
    expect(resolveExpandedOrgId(AUTO_EXPAND_ORG, null)).toBeNull();

    // same-document hash org switches sync expandedOrgId while preserving manual collapse
    expect(resolveNextExpandedOrgOnHashPropChange(null, "ant", undefined)).toEqual({
      shouldUpdate: true,
      nextExpandedOrgId: "ant",
      nextPendingLocal: undefined,
    });
    expect(resolveNextExpandedOrgOnHashPropChange("ant", "alibaba", undefined)).toEqual({
      shouldUpdate: true,
      nextExpandedOrgId: "alibaba",
      nextPendingLocal: undefined,
    });
    // Browser back from #/orgs/alibaba -> #/orgs restores auto expansion like fresh reload
    expect(resolveNextExpandedOrgOnHashPropChange("alibaba", null, undefined)).toEqual({
      shouldUpdate: true,
      nextExpandedOrgId: AUTO_EXPAND_ORG,
      nextPendingLocal: undefined,
    });
    // Manual collapse on #/orgs/ant (pendingLocal === null) must NOT snap back to auto expansion
    expect(resolveNextExpandedOrgOnHashPropChange("ant", null, null)).toEqual({
      shouldUpdate: false,
      nextExpandedOrgId: null,
      nextPendingLocal: undefined,
    });
    // External navigation overriding a stale local pending click still applies
    expect(resolveNextExpandedOrgOnHashPropChange("ant", "deepseek", null)).toEqual({
      shouldUpdate: true,
      nextExpandedOrgId: "deepseek",
      nextPendingLocal: undefined,
    });
  });

  it("enforces catalog parity: native_ctx_k CLI guard, 45 layers, 9 VLMs, licenses, RAG MoE, model-level mechanisms, dataset notes", () => {
    const byId = Object.fromEntries(allRows.map((r) => [r.id, r]));

    // 1): native_ctx_k vs extended max_ctx_k + CLI clamping guard + llms.txt < 2048 B
    const llmsBytes = fs.readFileSync(path.join(APP_ROOT, "llms.txt")).byteLength;
    expect(llmsBytes).toBeLessThan(2048);

    for (const [id, expNative, expMax] of [
      ["1_26", 256, 1024],
      ["2_29", 256, 1024],
      ["1_27", 256, 1024],
      ["1_36", 256, 1024],
      ["1_155", 256, 1024],
      ["1_183", 256, 512],
      ["1_289", 40, 128],
    ] as const) {
      const r = byId[id];
      expect(r?.inf.native_ctx_k, `${id} native_ctx_k`).toBe(expNative);
      expect(r?.inf.max_ctx_k, `${id} max_ctx_k`).toBe(expMax);
      expect(r?.arch.ctxK, `${id} arch.ctxK`).toBe(expMax);
      expect(hasExtendedCtx(r!.inf)).toBe(true);
    }
    expect(byId["1_18"]?.inf.max_ctx_k).toBe(1024);
    expect(byId["1_35"]?.inf.max_ctx_k).toBe(128);
    expect(byId["1_166"]?.inf.max_ctx_k).toBe(8);
    expect(byId["1_176"]?.inf.max_ctx_k).toBe(198);
    expect(byId["1_177"]?.inf.max_ctx_k).toBe(198);
    expect(byId["1_180"]?.inf.max_ctx_k).toBe(16);
    expect(byId["1_188"]?.inf.max_ctx_k).toBe(32);

    const b200x8 = {
      ...HW_PRESET_BY_ID["rtx5090"].hw,
      vram: 192,
      gpus: 8,
      ram: 1536,
      ctx: 1048576,
    };
    const q38Cfg = resolveWorkbenchConfig(
      byId["1_26"],
      b200x8,
      { wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: "bf16", wbKv: "FP16", wbSpec: "none", wbAttn: null, wbPromptLen: 524288 },
      taxonomy,
      "en",
    )!;
    expect(q38Cfg.ctx).toBe(1048576);
    expect(q38Cfg.nativeCtxTokens).toBe(262144);
    expect(q38Cfg.ctxRequiresExt).toBe(true);
    expect(q38Cfg.cliSafeCtx).toBe(262144);

    for (const [eid, flag] of [
      ["vllm", "--max-model-len 262144"],
      ["sglang", "--context-length 262144"],
      ["llamacpp", "--ctx-size 262144"],
    ] as const) {
      const cmdEn = buildSingleEngineCmd(eid, byId["1_26"], q38Cfg, null, taxonomy, "en");
      const cmdKo = buildSingleEngineCmd(eid, byId["1_26"], q38Cfg, null, taxonomy, "ko");
      expect(cmdEn, `${eid} EN clamp`).toContain(flag);
      expect(cmdEn, `${eid} EN no unclamped 1M`).not.toContain("1048576");
      expect(cmdEn, `${eid} EN YaRN warning`).toContain("YaRN/RoPE");
      expect(cmdKo, `${eid} KO clamp`).toContain(flag);
      expect(cmdKo, `${eid} KO YaRN warning`).toContain("클램프");
    }

    // Native 1M model (GLM-5.3) must NOT be clamped
    const glm53Cfg = resolveWorkbenchConfig(
      byId["1_18"],
      b200x8,
      { wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: "bf16", wbKv: "FP16", wbSpec: "none", wbAttn: null, wbPromptLen: 524288 },
      taxonomy,
      "en",
    )!;
    expect(glm53Cfg.ctxRequiresExt).toBe(false);
    expect(buildSingleEngineCmd("vllm", byId["1_18"], glm53Cfg, null, taxonomy, "en")).toContain("--max-model-len 1048576");

    // 2): All 103 dissected X-Ray detail JSONs match catalog arch.layers
    const xrayDir = path.join(APP_ROOT, "public/data/xray");
    const xrayFiles = fs.readdirSync(xrayDir).filter((f) => f.endsWith(".json"));
    expect(xrayFiles.length).toBeGreaterThanOrEqual(103);
    for (const f of xrayFiles) {
      const xd = JSON.parse(fs.readFileSync(path.join(xrayDir, f), "utf-8")) as { id: string; numLayers: number; mtpLayers?: number };
      const r = byId[xd.id];
      expect(r, `Catalog row missing for X-Ray ${xd.id}`).toBeDefined();
      const cl = r.arch?.layers;
      expect(cl, `Missing arch.layers on ${xd.id}`).toBeDefined();
      if (xd.id === "1_297") {
        expect(String(cl)).toContain("3 MTP");
      } else if (typeof cl === "number") {
        expect(cl, `Layer mismatch on ${xd.id}`).toBe(xd.numLayers);
      } else {
        expect(String(cl), `Layer string prefix mismatch on ${xd.id}`).toMatch(new RegExp(`^${xd.numLayers}\\b`));
      }
    }

    // 3): 9 verified multimodal VLMs + 1_107/1_234 excluded as img_dit
    for (const vid of ["1_19", "1_33", "1_36", "1_168", "1_175", "1_186", "1_290", "1_295", "1_310", "2_22"]) {
      expect(byId[vid]?.inf.is_vlm, `${vid} is_vlm`).toBe(true);
      expect(byId[vid]?.mod, `${vid} mod`).toBe("멀티모달");
    }
    expect(byId["1_107"]?.inf.is_vlm).toBe(false);
    expect(byId["1_234"]?.inf.is_vlm).toBe(false);

    // 4): Licenses & isCommercialTagLic consistency
    for (const gid of ["1_1", "1_2", "1_3", "2_3", "2_6", "2_7"]) {
      expect(byId[gid]?.lic, `${gid} Gemma 4 Apache-2.0`).toBe("apache-2.0 / Open");
      expect(isCommercialTagLic(byId[gid]?.lic)).toBe(true);
    }
    expect(byId["1_91"]?.lic).toBe("cc-by-nc (비상업) / Open");
    expect(byId["1_91"]?.lic).not.toContain("4.0");
    expect(isCommercialTagLic(byId["1_91"]?.lic)).toBe(false);
    expect(isCommercialTagLic(byId["1_310"]?.lic)).toBe(false);
    for (const oid of [
      "1_6", "1_13", "1_14", "1_15", "1_33", "1_34", "1_36", "1_58", "1_66", "1_70", "1_79",
      "1_87", "1_88", "1_112", "1_113", "1_114", "1_115", "1_116", "1_122",
      "1_133", "1_134", "1_135", "2_32", "2_33", "3_1", "3_2",
    ]) {
      expect(byId[oid]?.lic, `${oid} license upgraded from Open`).not.toBe("Open");
      expect(isCommercialTagLic(byId[oid]?.lic), `${oid} commercial tag`).toBe(true);
    }

    // 5): RAG MoE is_moe=true & CLI matches selected quant/engine (vllm/BF16 -> TEI --task embed, llamacpp/GGUF -> llama-server --embedding)
    expect(byId["1_197"]?.inf.is_moe).toBe(true);
    expect(byId["1_203"]?.inf.is_moe).toBe(true);
    expect(byId["1_209"]?.inf.is_moe).toBe(false);
    for (const ragId of ["1_197", "1_203"]) {
      for (const preset of HW_PRESETS) {
        const hw = preset.hw;
        for (const sc of ["extreme", "sweet", "my_rig", "optimal"] as const) {
          const cfg = resolveWorkbenchConfig(
            byId[ragId],
            hw,
            { wbScenario: sc, wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 4096 },
            taxonomy,
            "ko",
          )!;
          const cmds = buildWorkbenchCommands(byId[ragId], cfg, null, taxonomy, "ko");
          if (cfg.engineId === "llamacpp" || cfg.quant.fmt === "gguf") {
            expect(cmds[0]?.id, `${ragId}/${preset.id}/${sc} GGUF primary cmd`).toBe("llamacpp");
            expect(cmds[0]?.code, `${ragId}/${preset.id}/${sc} llama.cpp embedding`).toContain("--embedding");
            expect(cmds[0]?.code, `${ragId}/${preset.id}/${sc} no TEI float16 on GGUF`).not.toContain("--dtype float16");
          } else {
            const needsMultiGpu = needsRagMultiNodeSplit(cfg.quant.wGb, cfg.simHw, getHwBudget(cfg.simHw, "ko"), byId[ragId].inf.role, "ko");
            if (needsMultiGpu) {
              expect(cmds[0]?.id, `${ragId}/${preset.id}/${sc} multi-GPU primary cmd`).toBe("vllm");
              expect(cmds[0]?.code, `${ragId}/${preset.id}/${sc} multi-GPU parallel flag`).toMatch(/--(?:tensor|pipeline)-parallel-size \d+/);
            } else {
              expect(cmds[0]?.id, `${ragId}/${preset.id}/${sc} primary cmd`).toBe("tei");
              expect(cmds[0]?.code, `${ragId}/${preset.id}/${sc} TEI router`).toContain("text-embeddings-router");
            }
            expect(cmds[0]?.code, `${ragId}/${preset.id}/${sc} vLLM pooling runner`).toContain("--runner pooling");
            expect(cmds[0]?.code, `${ragId}/${preset.id}/${sc} no removed --task`).not.toContain("--task ");
          }
        }
      }
    }

    // 6): Model-level mechanism filtering (engram_ple=15, looped_depth=6) & partial flags
    const mappedRunnable = allRows.filter((r) => Boolean(r.arch?.family && idx.familyById.has(r.arch.family)));
    const engramIds = mappedRunnable
      .filter((r) => rowHasMechanism(r, idx.familyById.get(r.arch.family!)!, "engram_ple"))
      .map((r) => r.id)
      .sort();
    expect(engramIds).toEqual(
      [
        "1_3", "1_4", "1_16", "1_26", "1_154", "1_173", "1_302", "1_315",
        "1_323", "1_325", "1_326", "1_345", "1_346", "1_347", "1_352", "1_354", "1_355", "1_358",
        "2_7", "2_8", "2_9", "2_10", "2_20", "2_29", "2_35", "2_49", "2_50",
      ].sort(),
    );

    const loopIds = mappedRunnable
      .filter((r) => rowHasMechanism(r, idx.familyById.get(r.arch.family!)!, "looped_depth"))
      .map((r) => r.id)
      .sort();
    expect(loopIds).toEqual(["1_14", "1_298", "1_303", "2_42", "2_46", "2_47"].sort());
    expect(loopIds).not.toContain("1_314");
    expect(loopIds).not.toContain("1_18");
    expect(loopIds).not.toContain("1_19");

    expect(isPartialMechanismOnFamily(idx.familyById.get("deepseek_v4_mla_dsa")!, "engram_ple")).toBe(true);
    expect(isPartialMechanismOnFamily(idx.familyById.get("gemma4_swa_dense")!, "engram_ple")).toBe(true);
    expect(isPartialMechanismOnFamily(idx.familyById.get("frontier_moe_1m")!, "engram_ple")).toBe(true);
    expect(isPartialMechanismOnFamily(idx.familyById.get("qwen4_engram_moe")!, "engram_ple")).toBe(false);
    expect(isPartialMechanismOnFamily(idx.familyById.get("glm53_hybrid_mhc")!, "looped_depth")).toBe(true);
    expect(isPartialMechanismOnFamily(idx.familyById.get("inkling2_looped_moe")!, "looped_depth")).toBe(true);
    expect(isPartialMechanismOnFamily(idx.familyById.get("nemotron35_mamba2_moe")!, "looped_depth")).toBe(true);

    // 7): 1_14 & 1_16 transparent parameter accounting notes
    expect(byId["1_14"]?.note).toContain("3.4B");
    expect(byId["1_14"]?.note).toContain("4.4B");
    expect(byId["1_16"]?.arch.layers).toBe(40);
    expect(byId["1_16"]?.arch.experts).toContain("384E");
    expect(byId["1_16"]?.note).toContain("552B");
    expect(byId["1_16"]?.note).toContain("763.2B");

    // 8) Variant metadata, context clamping & mechanism filter invariants
    // LFM3-Omni 1_184 native 128000 tokens -> 125K (no 131072 overshoot)
    expect(byId["1_184"]?.inf.max_ctx_k).toBe(125);
    expect(byId["1_184"]?.arch.ctxK).toBe(125);
    const lfmCfg = resolveWorkbenchConfig(
      byId["1_184"],
      { ...HW_PRESET_BY_ID["rtx5090"].hw, ctx: 131072 },
      { wbScenario: "optimal", wbEngine: "vllm", wbQuantId: "bf16", wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 4096 },
      taxonomy,
      "en",
    )!;
    expect(lfmCfg.ctx).toBeLessThanOrEqual(128000);

    // 1_27 and 1_34 BF16 text-only repos are not misclassified as VLM
    for (const tid of ["1_27", "1_34"]) {
      expect(byId[tid]?.inf.is_vlm, `${tid} non-VLM`).toBe(false);
      expect(byId[tid]?.mod, `${tid} text mod`).toBe("텍스트");
      expect(byId[tid]?.inf.mmproj_gb || 0, `${tid} mmproj`).toBe(0);
      expect(byId[tid]?.inf.domains, `${tid} domains`).not.toContain("vlm");
    }

    // 1_182 Granite 4.1 Switch matches real 64L Dense + 7 LoRA (0 routed experts, 65.6 GB)
    expect(byId["1_182"]?.inf.is_moe).toBe(false);
    expect(byId["1_182"]?.inf.role).toBe("llm_dense");
    expect(byId["1_182"]?.arch.family).toBe("dense_gqa_std");
    expect(byId["1_182"]?.orig_gb).toBe(65.6);

    // 1_314 Inkling-2-Small sub/note_hint & blueprint carry no 3x loop / 128E claims
    expect(byId["1_314"]?.sub).not.toMatch(/Loop/i);
    expect(byId["1_314"]?.inf.note_hint).not.toMatch(/Looped/i);
    const inkSmallBp = resolveRowBlueprintArch(byId["1_314"], taxonomy.archFamilies["inkling2_looped_moe"])!;
    expect(inkSmallBp.stages.some((s) => s.kind === "loop")).toBe(false);
    expect(inkSmallBp.summary).not.toContain("3× 루프로");
    expect(inkSmallBp.stages.map((s) => s.title).join(" ")).toContain("384E");

    // latent_moe filter contains zero Dense models (1_170, 1_182, 1_303, 2_47 excluded) & includes ERNIE 1_34
    const latentMoeRows = mappedRunnable.filter((r) =>
      rowHasMechanism(r, idx.familyById.get(r.arch.family!)!, "latent_moe"),
    );
    expect(latentMoeRows.some((r) => !r.inf.is_moe)).toBe(false);
    expect(latentMoeRows.map((r) => r.id)).toContain("1_34");
    expect(byId["1_170"]?.arch.family).toBe("dense_gqa_std");

    // fine_moe filter contains zero Dense models; gdn is aligned between matrix and Dory 1_303/2_47
    const fineMoeRows = mappedRunnable.filter((r) =>
      rowHasMechanism(r, idx.familyById.get(r.arch.family!)!, "fine_moe"),
    );
    expect(fineMoeRows.some((r) => !r.inf.is_moe)).toBe(false);
    expect(idx.familyById.get("nemotron35_mamba2_moe")?.mechanismIds).toContain("gdn");
    expect(isPartialMechanismOnFamily(idx.familyById.get("nemotron35_mamba2_moe")!, "gdn")).toBe(true);

    // attentionBadge/attnComplexity & KO loop explanation match variant reality
    expect(inkSmallBp.attentionBadge).not.toMatch(/Loop/i);
    expect(inkSmallBp.attnComplexity).not.toContain("3×");
    const doryBp = resolveRowBlueprintArch(byId["1_303"], taxonomy.archFamilies["nemotron35_mamba2_moe"])!;
    expect(doryBp.stages.some((s) => s.kind === "moe")).toBe(false);
    expect(doryBp.stages.some((s) => s.kind === "loop")).toBe(true);
    expect(doryBp.attentionBadge).not.toContain("Mamba-2");
    const doryLoopStage = doryBp.stages.find((s) => s.kind === "loop")!;
    const doryLoopExplainKo = stageImpactExplain(doryLoopStage, doryBp, "ko");
    expect(doryLoopExplainKo.body).not.toContain("3회");
    expect(doryLoopExplainKo.body).not.toContain("48층");

    // Models confirmed mtpLayers=0 never auto-enable native MTP CLI flags
    for (const noMtpId of ["1_303", "1_301", "1_183", "1_289", "2_47"]) {
      expect(byId[noMtpId]?.inf.has_mtp, `${noMtpId} has_mtp`).toBe(false);
      const wbCfg = resolveWorkbenchConfig(
        byId[noMtpId],
        HW_PRESET_BY_ID["rtx5090"].hw,
        { wbScenario: "optimal", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 4096 },
        taxonomy,
        "en",
      )!;
      expect(wbCfg.specId, `${noMtpId} optimal specId`).not.toBe("mtp");
      expect(wbCfg.arch?.specSupport || [], `${noMtpId} arch specSupport`).not.toContain("mtp");
    }

    // Nemotron 1_12 512E Top-22 & ERNIE 1_34 text-only note consistency
    expect(byId["1_12"]?.arch.experts).toContain("512E");
    expect(byId["1_12"]?.arch.experts).not.toContain("128E");
    expect(byId["1_34"]?.note).not.toContain("옴니모달");

    // Atlas models route preserves grp parameter round-trip
    const grpRoute = parseAtlasHash("#/models?grp=hybrid_linear&mech=engram_ple");
    expect(grpRoute).toEqual({ tab: "models", group: "hybrid_linear", mechanismId: "engram_ple" });
    expect(buildAtlasHash(grpRoute)).toBe("#/models?grp=hybrid_linear&mech=engram_ple");

    // v4 regressions
    // latent_moe includes ZONOS3 1_304; gdn includes 1_225/1_295/1_304/1_310; mla excludes 1_289/1_294/1_295/1_310/1_176 and includes 1_21/1_34/1_287/1_288; dsa_csa includes 1_20/1_21/1_34/1_288/1_296
    expect(latentMoeRows.map((r) => r.id)).toContain("1_304");
    const gdnIds = mappedRunnable
      .filter((r) => rowHasMechanism(r, idx.familyById.get(r.arch.family!)!, "gdn"))
      .map((r) => r.id);
    for (const gid of ["1_225", "1_295", "1_304", "1_310", "1_303", "2_47"]) {
      expect(gdnIds, `${gid} in gdn`).toContain(gid);
    }
    const mlaIds = mappedRunnable
      .filter((r) => rowHasMechanism(r, idx.familyById.get(r.arch.family!)!, "mla"))
      .map((r) => r.id);
    for (const mid of ["1_21", "1_34", "1_37", "1_167", "1_173", "1_287", "1_288", "1_290", "1_302", "1_315"]) {
      expect(mlaIds, `${mid} in mla`).toContain(mid);
    }
    for (const nonMla of ["1_289", "1_294", "1_295", "1_310", "1_176"]) {
      expect(mlaIds, `${nonMla} excluded from mla`).not.toContain(nonMla);
    }
    const dsaIds = mappedRunnable
      .filter((r) => rowHasMechanism(r, idx.familyById.get(r.arch.family!)!, "dsa_csa"))
      .map((r) => r.id);
    for (const did of ["1_20", "1_21", "1_31", "1_34", "1_288", "1_296", "1_302", "1_315"]) {
      expect(dsaIds, `${did} in dsa_csa`).toContain(did);
    }
    for (const nonDsa of ["1_174", "1_175", "1_176", "1_177"]) {
      expect(dsaIds, `${nonDsa} excluded from dsa_csa`).not.toContain(nonDsa);
    }

    // Variant-specific 2D Atlas topology/specs/intro for Inkling-2-Small (1_314) and Dory2.0-4B (1_303, 2_47)
    const inkFam = idx.familyById.get("inkling2_looped_moe")!;
    for (const loc of ["ko", "en"] as const) {
      const inkSmallAtlas = resolveAtlasFamilyForRow(inkFam, byId["1_314"], loc, taxonomy.archFamilies["inkling2_looped_moe"].shortTag);
      expect(inkSmallAtlas.isVariantOverride).toBe(true);
      expect(inkSmallAtlas.shortTag).not.toMatch(/3×|Loop(?!ed\s*MoE)|24→48/i);
      expect(inkSmallAtlas.shortTag).toContain("Non-Looped");
      expect(inkSmallAtlas.plainIntro.answer).toContain("48");
      expect(inkSmallAtlas.family.mechanismIds).not.toContain("looped_depth");
      expect(inkSmallAtlas.family.specs.ffnPattern).toContain("384E");
      expect(inkSmallAtlas.family.diagram.nodes.some((n) => Boolean(n.loopBadge))).toBe(false);
      expect(buildTopologyLayout(inkSmallAtlas.family, loc).nodes.length).toBe(4);

      const inkMiniAtlas = resolveAtlasFamilyForRow(inkFam, byId["1_14"], loc, taxonomy.archFamilies["inkling2_looped_moe"].shortTag);
      expect(inkMiniAtlas.isVariantOverride).toBe(false);
    }
    const nemoFam = idx.familyById.get("nemotron35_mamba2_moe")!;
    for (const doryId of ["1_303", "2_47"]) {
      for (const loc of ["ko", "en"] as const) {
        const doryAtlas = resolveAtlasFamilyForRow(nemoFam, byId[doryId], loc, taxonomy.archFamilies["nemotron35_mamba2_moe"].shortTag);
        expect(doryAtlas.isVariantOverride).toBe(true);
        expect(doryAtlas.shortTag).not.toContain("Mamba-2");
        expect(doryAtlas.plainIntro.answer).toContain("52");
        expect(doryAtlas.family.mechanismIds).toEqual(["gdn", "gqa", "looped_depth"]);
        expect(doryAtlas.family.specs.ffnPattern).toContain("Dense 4.1B");
        expect(doryAtlas.family.specs.kvTrait).toContain("256K");
        expect(doryAtlas.family.diagram.nodes.some((n) => n.kind === "moe")).toBe(false);
        expect(buildTopologyLayout(doryAtlas.family, loc).nodes.length).toBe(5);
      }
    }

    // X-Ray real artifact parity on glm-5-3-flash, kimi-k3-1-pro, mistral-large-4, tencent-hy4-1-flash
    const glm53f = JSON.parse(fs.readFileSync(path.join(xrayDir, "glm-5-3-flash.json"), "utf-8")) as { layers: { mixerKind: string }[] };
    expect(glm53f.layers.filter((l) => l.mixerKind === "linear_kda").length).toBe(34);
    expect(glm53f.layers.filter((l) => l.mixerKind === "mla_dsa").length).toBe(11);
    const kimi31 = JSON.parse(fs.readFileSync(path.join(xrayDir, "kimi-k3-1-pro.json"), "utf-8")) as { layers: { mixerKind: string }[] };
    expect(kimi31.layers.filter((l) => l.mixerKind === "linear_kda").length).toBe(69);
    expect(kimi31.layers.filter((l) => l.mixerKind === "mla_dsa").length).toBe(24);
    const ml4 = JSON.parse(fs.readFileSync(path.join(xrayDir, "mistral-large-4-1t-a52b.json"), "utf-8")) as {
      mtpLayers: number;
      mtpBlocks: { tensorCount: number }[];
    };
    expect(ml4.mtpLayers).toBe(3);
    expect(ml4.mtpBlocks.map((b) => b.tensorCount)).toEqual([18, 10, 10]);
    const hy41 = JSON.parse(fs.readFileSync(path.join(xrayDir, "tencent-hy4-1-flash.json"), "utf-8")) as {
      auxBlocks: { block: string; tensorCount: number; tensorGroups: { template: string; count: number }[] }[];
      configSummary: { indexerSummary?: string | null };
    };
    // Real schema fields (block / tensorGroups) assert Head=2 (0 dfly), Other=91 unique dfly keys, and exact single target key
    const hy41Head = hy41.auxBlocks.find((b) => b.block === "head");
    const hy41Other = hy41.auxBlocks.find((b) => b.block === "other");
    expect(hy41Head).toBeDefined();
    expect(hy41Other).toBeDefined();
    expect(hy41Head!.tensorCount).toBe(2);
    expect(hy41Head!.tensorGroups.filter((g) => g.template.includes("dfly_layers")).length).toBe(0);
    const hy41OtherDfly = hy41Other!.tensorGroups.filter((g) => g.template.includes("dfly_layers"));
    expect(hy41OtherDfly.reduce((acc, g) => acc + g.count, 0)).toBe(91);
    expect(new Set(hy41OtherDfly.map((g) => g.template)).size).toBe(91);
    const targetDflyHits = hy41.auxBlocks.flatMap((b) =>
      b.tensorGroups
        .filter((g) => g.template === "model.dfly_layers.logit_correction.hidden_norm.weight")
        .map((g) => ({ block: b.block, count: g.count })),
    );
    expect(targetDflyHits).toEqual([{ block: "other", count: 1 }]);

    // v5 regressions
    // NemoChonk dsa_csa (not mla), Inkling gqa + attn_res, Frontier gqa/swa_sinks partial precision
    for (const ncId of ["1_150", "1_151"]) {
      expect(dsaIds, `${ncId} in dsa_csa`).toContain(ncId);
      expect(mlaIds, `${ncId} excluded from mla`).not.toContain(ncId);
    }
    const gqaIds = mappedRunnable
      .filter((r) => rowHasMechanism(r, idx.familyById.get(r.arch.family!)!, "gqa"))
      .map((r) => r.id);
    const swaIds = mappedRunnable
      .filter((r) => rowHasMechanism(r, idx.familyById.get(r.arch.family!)!, "swa_sinks"))
      .map((r) => r.id);
    const attnResIds = mappedRunnable
      .filter((r) => rowHasMechanism(r, idx.familyById.get(r.arch.family!)!, "attn_res"))
      .map((r) => r.id);
    for (const inkId of ["1_14", "1_314"]) {
      expect(gqaIds, `${inkId} in gqa`).toContain(inkId);
      expect(attnResIds, `${inkId} in attn_res`).toContain(inkId);
    }
    expect(gqaIds).toContain("1_39");
    expect(gqaIds).toContain("1_183");
    expect(gqaIds).not.toContain("1_167");
    expect(swaIds).toContain("1_173");
    expect(swaIds).toContain("1_183");
    expect(swaIds).toContain("1_302");
    expect(swaIds).not.toContain("1_167");

    // Inkling Small 0 shared + BF16 head + gqa/attn_res; Dory 1_303 (8.25 GB) vs 2_47 CHiPS (8.24 GB BF16 GGUF) + EN edge 24L core
    const inkSmallKo = resolveAtlasFamilyForRow(inkFam, byId["1_314"], "ko", taxonomy.archFamilies["inkling2_looped_moe"].shortTag);
    expect(inkSmallKo.family.mechanismIds).toContain("gqa");
    expect(inkSmallKo.family.mechanismIds).toContain("attn_res");
    expect(inkSmallKo.family.diagram.nodes.find((n) => n.id === "moe")?.subKo).toContain("공유 0개");
    expect(inkSmallKo.family.diagram.nodes.find((n) => n.id === "moe")?.subEn).toContain("0 shared");
    expect(inkSmallKo.family.diagram.nodes.find((n) => n.id === "head")?.labelEn).toContain("BF16 Output Head");
    expect(inkSmallKo.family.diagram.nodes.every((n) => (n.paperIds || []).length === 0)).toBe(true);

    const dory1303En = resolveAtlasFamilyForRow(nemoFam, byId["1_303"], "en", taxonomy.archFamilies["nemotron35_mamba2_moe"].shortTag);
    const dory247En = resolveAtlasFamilyForRow(nemoFam, byId["2_47"], "en", taxonomy.archFamilies["nemotron35_mamba2_moe"].shortTag);
    expect(dory1303En.family.headlineEn).toContain("8.25 GB");
    expect(dory247En.family.headlineEn).toContain("8.24 GB");
    expect(dory247En.family.headlineEn).toContain("BF16 GGUF");
    expect(dory247En.family.diagram.nodes.find((n) => n.id === "head")?.badge).toBe("8.24 GB");
    expect(buildTopologyLayout(dory1303En.family, "en").edges.some((e) => e.displayLabel === "24L core")).toBe(true);
    expect(buildTopologyLayout(dory1303En.family, "en").edges.some((e) => e.displayLabel === "24L 코어")).toBe(false);
    expect(idx.mechById.get("looped_depth")?.complexity).not.toContain("3×");

    // Every partial-adoption family button resolves a matchedModels[0].slug AND scoped drawer/copy mechanismIds match exact row mechanisms
    let partialButtonsChecked = 0;
    for (const mech of atlas.mechanisms) {
      for (const fam of atlas.families) {
        if (!fam.mechanismIds.includes(mech.id)) continue;
        if (!(fam.partialMechanismIds || []).includes(mech.id)) continue;
        const famModels = idx.modelsByFamilyId.get(fam.familyId) || [];
        const matched = famModels.filter((r) => rowHasMechanism(r, fam, mech.id));
        expect(matched.length, `${mech.id}@${fam.familyId} has matched model`).toBeGreaterThan(0);
        expect(matched[0].slug, `${mech.id}@${fam.familyId} matched slug`).toBeTruthy();
        expect(rowHasMechanism(matched[0], fam, mech.id)).toBe(true);
        const scoped = resolveAtlasFamilyForRow(fam, matched[0], "en", taxonomy.archFamilies[fam.familyId]?.shortTag);
        const expectedMechs = fam.mechanismIds.filter((mid) => rowHasMechanism(matched[0], fam, mid));
        expect(scoped.family.mechanismIds, `${mech.id}@${fam.familyId} scoped mechs for ${matched[0].id}`).toEqual(expectedMechs);
        partialButtonsChecked += 1;
      }
    }
    expect(partialButtonsChecked).toBeGreaterThanOrEqual(32);

    // contrast: Mistral Small 4 (1_167) pure MLA has no GQA/SWA in Atlas scoped view or Workbench blueprint + empty paperIds
    const frontierFam = idx.familyById.get("frontier_moe_1m")!;
    const ms4Scoped = resolveAtlasFamilyForRow(frontierFam, byId["1_167"], "en", taxonomy.archFamilies["frontier_moe_1m"]?.shortTag);
    expect(ms4Scoped.family.mechanismIds).toContain("mla");
    expect(ms4Scoped.family.mechanismIds).not.toContain("gqa");
    expect(ms4Scoped.family.mechanismIds).not.toContain("swa_sinks");
    expect(ms4Scoped.family.specs.attnPattern).toContain("MLA");
    expect(ms4Scoped.family.diagram.nodes.find((n) => n.id === "attn")?.badge).toBe("100% MLA");
    expect(ms4Scoped.family.diagram.nodes.find((n) => n.id === "attn")?.paperIds).toEqual([]);
    const ms4Bp = resolveRowBlueprintArch(byId["1_167"], taxonomy.archFamilies["frontier_moe_1m"]);
    expect(ms4Bp?.attentionBadge).toBe("100% MLA");

    // universal invariants:
    // (a) Family view (row=null) preserves 100% of all 42 family mechanismIds (0 dropped partial mechanisms!)
    for (const fam of atlas.families) {
      const famView = resolveAtlasFamilyForRow(fam, null, "en", taxonomy.archFamilies[fam.familyId]?.shortTag);
      expect(famView.family.mechanismIds, `family view ${fam.familyId}`).toEqual(fam.mechanismIds);
    }
    // (b) Scoped row view across ALL 356 runnable rows has ZERO diagram nodes whose mechanismId falls outside row's effective mechanisms!
    for (const r of mappedRunnable) {
      const fam = idx.familyById.get(r.arch.family!)!;
      const sv = resolveAtlasFamilyForRow(fam, r, "en", taxonomy.archFamilies[fam.familyId]?.shortTag);
      const effSet = new Set(sv.family.mechanismIds);
      for (const node of sv.family.diagram.nodes) {
        if (node.mechanismId) {
          expect(effSet.has(node.mechanismId), `${r.id} node ${node.id} mech=${node.mechanismId} within effective`).toBe(true);
        }
      }
    }
    // Spot checks for: GLM-5.4 (1_298) no KDA, Cascade (1_301) no LatentMoE/NVFP4/MTP, Hy4.1 (1_302) no GQA
    const glm54View = resolveAtlasFamilyForRow(idx.familyById.get("glm53_hybrid_mhc")!, byId["1_298"], "en");
    expect(glm54View.family.specs.attnPattern).toContain("No KDA");
    expect(glm54View.family.diagram.nodes.some((n) => n.mechanismId === "kda")).toBe(false);
    const cascadeView = resolveAtlasFamilyForRow(nemoFam, byId["1_301"], "en");
    expect(cascadeView.family.specs.ffnPattern).not.toContain("NVFP4");
    expect(cascadeView.family.diagram.nodes.some((n) => n.mechanismId === "latent_moe" || n.mechanismId === "mtp_spec")).toBe(false);
    const hy41View = resolveAtlasFamilyForRow(frontierFam, byId["1_302"], "en");
    expect(hy41View.family.specs.attnPattern).toContain("No GQA");
    expect(hy41View.family.specs.attnPattern).not.toMatch(/(?<!No )\bGQA\b/);

    // Bidirectional X-Ray -> Atlas invariant across ALL non-helper dissected models (incl. Q>KV>1 GQA check!)
    const xrayIndex = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "public/data/xray-index.json"), "utf-8")) as {
      models: { id: string; slug: string; status: string; isHelper?: boolean; mixerKinds?: string[]; mtpLayers?: number; isMoe?: boolean }[];
    };
    for (const xm of xrayIndex.models) {
      if (xm.status !== "ok" || xm.isHelper) continue;
      const crow = byId[xm.id];
      if (!crow || !crow.arch?.family) continue;
      const cfam = idx.familyById.get(crow.arch.family);
      if (!cfam) continue;
      const mixers = new Set(xm.mixerKinds || []);
      if (mixers.has("mla_dsa") || mixers.has("sparse_attn")) {
        expect(rowHasMechanism(crow, cfam, "dsa_csa"), `${xm.id} X-Ray sparse/dsa -> Atlas dsa_csa`).toBe(true);
      }
      if (mixers.has("mla") || mixers.has("mla_dsa")) {
        expect(rowHasMechanism(crow, cfam, "mla"), `${xm.id} X-Ray mla -> Atlas mla`).toBe(true);
      }
      if (mixers.has("swa_attn")) {
        expect(rowHasMechanism(crow, cfam, "swa_sinks"), `${xm.id} X-Ray swa -> Atlas swa_sinks`).toBe(true);
      }
      if (mixers.has("mamba")) {
        expect(rowHasMechanism(crow, cfam, "mamba2"), `${xm.id} X-Ray mamba -> Atlas mamba2`).toBe(true);
      }
      if (mixers.has("linear_gdn")) {
        expect(rowHasMechanism(crow, cfam, "gdn"), `${xm.id} X-Ray gdn -> Atlas gdn`).toBe(true);
      }
      if (mixers.has("linear_kda")) {
        expect(rowHasMechanism(crow, cfam, "kda"), `${xm.id} X-Ray kda -> Atlas kda`).toBe(true);
      }
      if ((xm.mtpLayers || 0) > 0) {
        expect(rowHasMechanism(crow, cfam, "mtp_spec"), `${xm.id} X-Ray mtpLayers=${xm.mtpLayers} -> Atlas mtp_spec`).toBe(true);
      }
      if (xm.isMoe) {
        expect(rowHasMechanism(crow, cfam, "fine_moe"), `${xm.id} X-Ray isMoe -> Atlas fine_moe`).toBe(true);
      }
      // GQA invariant: Q > KV > 1 && Q % KV === 0 on any full/swa/sparse attention model must appear in Atlas gqa filter
      if (mixers.has("full_attn") || mixers.has("swa_attn") || mixers.has("sparse_attn")) {
        const det = JSON.parse(fs.readFileSync(path.join(xrayDir, `${xm.slug}.json`), "utf-8")) as {
          configSummary?: { numAttnHeads?: number | null; numKvHeads?: number | null };
        };
        const qh = det.configSummary?.numAttnHeads;
        const kvh = det.configSummary?.numKvHeads;
        if (typeof qh === "number" && typeof kvh === "number" && kvh > 1 && qh > kvh && qh % kvh === 0) {
          expect(rowHasMechanism(crow, cfam, "gqa"), `${xm.id} (${xm.slug}) Q/KV=${qh}/${kvh} -> Atlas gqa`).toBe(true);
        }
      }
    }
    // Step-3.7 (1_33) must stay excluded from dsa_csa while Step-5 (1_32) is included
    const stepFam = idx.familyById.get("step_swa_moe")!;
    expect(rowHasMechanism(byId["1_32"], stepFam, "dsa_csa")).toBe(true);
    expect(rowHasMechanism(byId["1_33"], stepFam, "dsa_csa")).toBe(false);

    // ERNIE 5.5 Flash separates 6 MLA+DSA layers from 37 compressed_attn layers (not 43 mla_dsa)
    const ernie55 = JSON.parse(fs.readFileSync(path.join(xrayDir, "ernie-5-5-flash-preview.json"), "utf-8")) as {
      layers: { index: number; mixerKind: string }[];
    };
    expect(ernie55.layers.filter((l) => l.mixerKind === "mla_dsa").map((l) => l.index)).toEqual([7, 14, 21, 28, 35, 42]);
    expect(ernie55.layers.filter((l) => l.mixerKind === "compressed_attn").length).toBe(37);

    // Throttled hash replacer survives 106 rapid keydowns AND never overwrites after back/external hashchange
    let fakeNow = 0;
    let currentHash = "#/model/test/layer/0";
    let calls = 0;
    const queued: (() => void)[] = [];
    const replacer = createThrottledHashReplacer({
      minIntervalMs: 120,
      now: () => fakeNow,
      setTimer: (fn) => {
        queued.push(fn);
        return queued.length;
      },
      clearTimer: () => {
        queued.length = 0;
      },
      getHash: () => currentHash,
      applyReplace: (h) => {
        calls += 1;
        if (calls > 100) throw new Error("SecurityError: >100 replaceState calls");
        currentHash = h;
      },
    });
    for (let i = 1; i <= 106; i += 1) {
      fakeNow += 54;
      replacer.replace(`#/model/test/layer/${i}`);
      if (queued.length > 0 && fakeNow % 120 < 54) {
        const cb = queued.shift()!;
        cb();
      }
    }
    while (queued.length > 0) {
      queued.shift()!();
    }
    expect(calls).toBeLessThan(80);
    expect(currentHash).toBe("#/model/test/layer/106");
    // Queue a replace, then simulate external navigation (#/directory) before timer fires -> stale L107 must NOT overwrite!
    fakeNow += 20;
    replacer.replace("#/model/test/layer/107");
    currentHash = "#/directory";
    while (queued.length > 0) {
      queued.shift()!();
    }
    expect(currentHash).toBe("#/directory");

    // Real X-Ray artifact checks (NemoChonk sparse_attn + linear_gdn, Ling linear_kda, Transcribe mamba, GLM/Hy4.1 active/cfg indexer)
    const ncFlash = JSON.parse(fs.readFileSync(path.join(xrayDir, "mistral-5-flash-nemochonk-flash.json"), "utf-8")) as { layers: { mixerKind: string }[] };
    expect(ncFlash.layers.filter((l) => l.mixerKind === "sparse_attn").length).toBe(12);
    expect(ncFlash.layers.filter((l) => l.mixerKind === "mla_dsa").length).toBe(0);
    expect(ncFlash.layers.filter((l) => l.mixerKind === "linear_gdn").length).toBe(40);
    const ncNano = JSON.parse(fs.readFileSync(path.join(xrayDir, "mistral-5-nano-nemochonk-nano.json"), "utf-8")) as { layers: { mixerKind: string }[] };
    expect(ncNano.layers.filter((l) => l.mixerKind === "sparse_attn").length).toBe(8);
    expect(ncNano.layers.filter((l) => l.mixerKind === "mla_dsa").length).toBe(0);
    expect(ncNano.layers.filter((l) => l.mixerKind === "linear_gdn").length).toBe(32);
    const ling32 = JSON.parse(fs.readFileSync(path.join(xrayDir, "ling-3-2-flash-3-0-flash.json"), "utf-8")) as { layers: { mixerKind: string }[] };
    expect(ling32.layers.filter((l) => l.mixerKind === "linear_kda").length).toBe(63);
    expect(ling32.layers.filter((l) => l.mixerKind === "mla").length).toBe(9);
    const ling33 = JSON.parse(fs.readFileSync(path.join(xrayDir, "inclusionai-ling-3-3-flash.json"), "utf-8")) as { layers: { mixerKind: string }[] };
    expect(ling33.layers.filter((l) => l.mixerKind === "linear_kda").length).toBe(63);
    expect(ling33.layers.filter((l) => l.mixerKind === "mla_dsa").length).toBe(9);
    const transcribe = JSON.parse(fs.readFileSync(path.join(xrayDir, "nvidia-nemotron-3-5-transcribe-30b-a4b.json"), "utf-8")) as { layers: { mixerKind: string }[] };
    expect(transcribe.layers.filter((l) => l.mixerKind === "mamba").length).toBe(23);
    expect(transcribe.layers.filter((l) => l.mixerKind === "linear_gdn").length).toBe(0);
    const glm53fFull = JSON.parse(fs.readFileSync(path.join(xrayDir, "glm-5-3-flash.json"), "utf-8")) as { configSummary: { indexerSummary?: string | null } };
    expect(glm53fFull.configSummary.indexerSummary).toContain("11 active / 45 cfg");
    expect(hy41.configSummary.indexerSummary).toContain("12 active / 42 cfg");

    // === Round-3 v8 regression guards ===
    // Scoped specs, captions, and Workbench blueprint badges stay 100% consistent across all variant rows
    const glmFam = idx.familyById.get("glm53_hybrid_mhc")!;
    const glm47View = resolveAtlasFamilyForRow(glmFam, byId["1_176"], "en");
    expect(glm47View.family.specs.kvTrait).toContain("No Linear State");
    expect(glm47View.family.specs.posEncoding).toContain("198K");
    expect(glm47View.family.specs.posEncoding).not.toContain("256K–1M");
    const glm47Bp = resolveRowBlueprintArch(byId["1_176"], taxonomy.archFamilies["glm53_hybrid_mhc"]);
    expect(glm47Bp?.attentionBadge).toBe("Full GQA");

    const glm54Scoped = resolveAtlasFamilyForRow(glmFam, byId["1_298"], "en");
    expect(glm54Scoped.family.specs.kvTrait).toContain("No KDA Linear State");
    expect(glm54Scoped.family.specs.kvTrait).not.toMatch(/^Linear State/);
    const glm54Bp = resolveRowBlueprintArch(byId["1_298"], taxonomy.archFamilies["glm53_hybrid_mhc"]);
    expect(glm54Bp?.attentionBadge).not.toContain("Hybrid");
    const glm53Bp = resolveRowBlueprintArch(byId["1_18"], taxonomy.archFamilies["glm53_hybrid_mhc"]);
    expect(glm53Bp?.attentionBadge).toBe("MLA + DSA");

    const cascadeScoped = resolveAtlasFamilyForRow(nemoFam, byId["1_301"], "en");
    expect(cascadeScoped.family.diagram.captionEn).toContain("does not use LatentMoE");
    expect(cascadeScoped.family.diagram.captionKo).toContain("사용하지 않습니다");
    const cascadeBp = resolveRowBlueprintArch(byId["1_301"], taxonomy.archFamilies["nemotron35_mamba2_moe"]);
    expect(cascadeBp?.stages.some((s) => /MTP 없음/.test(s.sub || ""))).toBe(true);

    for (const rid of ["1_302", "1_173", "1_34"]) {
      const bp = resolveRowBlueprintArch(byId[rid], taxonomy.archFamilies["frontier_moe_1m"]);
      expect(bp?.attentionBadge, `${rid} workbench badge must not claim GQA`).not.toContain("GQA");
      expect(bp?.attentionBadge, `${rid} workbench badge must include MLA`).toContain("MLA");
    }

    const mathFam = idx.familyById.get("math_formal_prover")!;
    for (const rid of ["1_310", "1_289", "1_294", "1_295"]) {
      const mv = resolveAtlasFamilyForRow(mathFam, byId[rid], "en");
      expect(mv.family.specs.attnPattern, `${rid} specs must state No MLA`).toContain("No MLA");
      expect(mv.family.specs.attnPattern, `${rid} specs must not say MLA / GQA`).not.toContain("MLA / GQA");
      const mbp = resolveRowBlueprintArch(byId[rid], taxonomy.archFamilies["math_formal_prover"]);
      expect(mbp?.attentionBadge, `${rid} workbench badge must not claim MLA`).not.toContain("MLA");
    }

    // Distinguish all_shards observed vs representative_shards estimate vs partial vs loading/error/not dissected
    const xrayIndexFull = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "public/data/xray-index.json"), "utf-8")) as {
      models: {
        id: string;
        slug: string;
        status: string;
        headerCoverage: "all_shards" | "representative_shards" | "config_only" | "none";
        isComplete: boolean;
        probedShards: number;
        totalShards: number;
        directTensors: number;
        propagatedTensors: number;
        unprobedTensors: number;
        totalTensors: number;
        commitSha?: string | null;
        quantProfile: { primary: string; dtypes: string[] };
        totalBytes: number;
      }[];
    };
    const xmById = Object.fromEntries(xrayIndexFull.models.map((m) => [m.id, m]));
    const makeMd = (rid: string, loadState: "loading" | "loaded" | "error", loc: "ko" | "en" = "en") => {
      const r = byId[rid];
      const f = idx.familyById.get(r.arch.family!)!;
      const sv = resolveAtlasFamilyForRow(f, r, loc);
      const xm = loadState === "loaded" ? xmById[rid] : undefined;
      return buildAtlasFamilyMarkdown(sv.family, r.model, [r], sv.family.mechanismIds, [], loc, {
        model: r.model,
        repo: r.link_txt,
        url: r.link_url,
        prec: r.prec,
        origGb: r.orig_gb,
        isVariantOverride: sv.isVariantOverride,
        xrayLoadState: loadState,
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
      });
    };
    // all_shards (1_167) -> observed headers + Summary preserves Catalog provenance
    const md167En = makeMd("1_167", "loaded", "en");
    expect(md167En).toContain("X-Ray observed headers (all shards)");
    expect(md167En).toContain("Catalog BF16");
    // representative_shards complete (1_298) -> representative-shard estimate (never claims observed headers)
    const md298En = makeMd("1_298", "loaded", "en");
    expect(md298En).toContain("X-Ray representative-shard estimate");
    expect(md298En).toContain("includes propagated estimates");
    expect(md298En).not.toContain("X-Ray observed headers");
    // representative_shards complete (1_302 after full shard patch) -> complete representative-shard estimate
    const md302En = makeMd("1_302", "loaded", "en");
    expect(md302En).toContain("X-Ray representative-shard estimate");
    expect(md302En).toContain("includes propagated estimates");
    expect(md302En).not.toContain("partial/incomplete");
    // synthetic representative_shards incomplete -> partial/incomplete + unprobed count
    const r302 = byId["1_302"];
    const f302 = idx.familyById.get(r302.arch.family!)!;
    const sv302 = resolveAtlasFamilyForRow(f302, r302, "en");
    const xm302 = xmById["1_302"];
    const md302PartialEn = buildAtlasFamilyMarkdown(sv302.family, r302.model, [r302], sv302.family.mechanismIds, [], "en", {
      model: r302.model,
      repo: r302.link_txt,
      url: r302.link_url,
      prec: r302.prec,
      origGb: r302.orig_gb,
      isVariantOverride: sv302.isVariantOverride,
      xrayLoadState: "loaded",
      xray: {
        headerCoverage: "representative_shards",
        isComplete: false,
        probedShards: xm302.probedShards - 2,
        totalShards: xm302.totalShards,
        directTensors: xm302.directTensors - 2,
        propagatedTensors: xm302.propagatedTensors,
        unprobedTensors: 2,
        totalTensors: xm302.totalTensors,
        commitSha: xm302.commitSha,
        primaryQuant: xm302.quantProfile.primary,
        dtypes: xm302.quantProfile.dtypes,
        totalGb: xm302.totalBytes / 1e9,
      },
    });
    expect(md302PartialEn).toContain("X-Ray partial representative-shard estimate");
    expect(md302PartialEn).toContain("partial/incomplete");
    expect(md302PartialEn).toContain("unprobed");
    // loading & error must NOT claim "Not dissected"
    const mdLoadingEn = makeMd("1_167", "loading", "en");
    expect(mdLoadingEn).toContain("Loading X-Ray index");
    expect(mdLoadingEn).not.toContain("Not dissected");
    const mdErrorKo = makeMd("1_167", "error", "ko");
    expect(mdErrorKo).toContain("로드 실패");
    expect(mdErrorKo).not.toContain("헤더 해부 없음");
    // 1_314 caption separates catalog size from shard-header structure check
    const inkSmall = resolveAtlasFamilyForRow(idx.familyById.get("inkling2_looped_moe")!, byId["1_314"], "en");
    expect(inkSmall.family.diagram.captionEn).toContain("catalog-listed size");
    expect(inkSmall.family.diagram.captionKo).toContain("카탈로그 보관 용량");
    // Workbench Markdown preserves catalog-listed provenance label
    const wbCfg167 = resolveWorkbenchConfig(
      byId["1_167"],
      HW_PRESET_BY_ID["rtx5090"].hw,
      { wbScenario: "optimal", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 4096 },
      taxonomy,
      "en",
    )!;
    const wbMd167En = buildWorkbenchLlmMd({
      row: byId["1_167"],
      hw: HW_PRESET_BY_ID["rtx5090"].hw,
      cfg: wbCfg167,
      perf: null,
      cmd: null,
      taxonomy,
      locale: "en",
    });
    expect(wbMd167En).toContain("Catalog Listed Size / Precision");
    const wbMd167Ko = buildWorkbenchLlmMd({
      row: byId["1_167"],
      hw: HW_PRESET_BY_ID["rtx5090"].hw,
      cfg: wbCfg167,
      perf: null,
      cmd: null,
      taxonomy,
      locale: "ko",
    });
    expect(wbMd167Ko).toContain("카탈로그 기재 용량 / 정밀도");

    // String arch.layers (131+ rows) must NEVER have a stray 'L' suffix appended
    let nonNumericLayerRows = 0;
    for (const r of mappedRunnable) {
      const lyr = r.arch?.layers;
      if (typeof lyr === "string" && lyr.trim() && !/^\d+$/.test(lyr.trim())) {
        nonNumericLayerRows += 1;
        const fam = idx.familyById.get(r.arch.family!)!;
        const sv = resolveAtlasFamilyForRow(fam, r, "en");
        expect(sv.family.headlineEn, `${r.id} stray L on "${lyr}"`).not.toContain(`${lyr}L`);
        expect(sv.family.headlineKo, `${r.id} stray L on "${lyr}"`).not.toContain(`${lyr}L`);
      }
    }
    expect(nonNumericLayerRows).toBeGreaterThanOrEqual(100);

    // Malformed percent-encoded hashes must recover gracefully with zero URIError throws
    for (const badAtlasHash of ["#/arch/%", "#/mech/%", "#/compare/%/a", "#/models/%", "#/orgs/%", "#/roadmap/%", "#/papers/%"]) {
      expect(() => parseAtlasHash(badAtlasHash)).not.toThrow();
      expect(parseAtlasHash(badAtlasHash).tab).toBe("arch");
    }
    for (const badArkHash of ["#/wb/%", "#/orgs/%", "#/wb/%E0%A4%A"]) {
      expect(() => parseHashRoute(badArkHash, byId)).not.toThrow();
      expect(parseHashRoute(badArkHash, byId).view).toBe("summary");
    }

    // === Round-3 v9 regression guards (residual,) ===
    // deepseek_v32_mla non-DSA rows (1_174/175/177) reach non-DSA branch with zero stray ')'
    const dsV32Fam = idx.familyById.get("deepseek_v32_mla")!;
    for (const rid of ["1_174", "1_175", "1_177"]) {
      const av = resolveAtlasFamilyForRow(dsV32Fam, byId[rid], "en");
      expect(av.family.specs.attnPattern, `${rid} no stray paren`).not.toContain("100% MLA)");
      expect(av.family.specs.attnPattern, `${rid} No DSA`).toContain("No DSA");
      expect(av.shortTag, `${rid} no 256E`).not.toContain("256E");
      const bp = resolveRowBlueprintArch(byId[rid], taxonomy.archFamilies["deepseek_v32_mla"])!;
      expect(bp.attentionBadge, `${rid} bp badge`).toBe("100% MLA");
      expect(bp.stages.some((s) => /Sparse Indexer|256E/.test(`${s.title} ${s.sub}`)), `${rid} no DSA/256E stage`).toBe(false);
    }
    // Positive control: 1_31 DeepSeek-V3.2 keeps DSA
    expect(resolveRowBlueprintArch(byId["1_31"], taxonomy.archFamilies["deepseek_v32_mla"])?.attentionBadge).toContain("Sparse");
    // GLM hybridRatio & 1_18 selective DSA, Cascade 1_301 text-only/31.6B, math plainIntro, BitNet 1_190 2.4B
    expect(resolveRowBlueprintArch(byId["1_176"], taxonomy.archFamilies["glm53_hybrid_mhc"])?.hybridRatio).not.toContain("Hybrid Linear");
    expect(resolveRowBlueprintArch(byId["1_298"], taxonomy.archFamilies["glm53_hybrid_mhc"])?.hybridRatio).not.toContain("Hybrid Linear");
    expect(resolveRowBlueprintArch(byId["1_18"], taxonomy.archFamilies["glm53_hybrid_mhc"])?.hybridRatio).toContain("Selective DSA");
    const casBp = resolveRowBlueprintArch(byId["1_301"], taxonomy.archFamilies["nemotron35_mamba2_moe"])!;
    expect(casBp.stages[0]?.sub).toContain("Text-Only");
    expect(casBp.kvNote).not.toContain("120B");
    for (const rid of ["1_310", "1_289", "1_294", "1_295"]) {
      const avEn = resolveAtlasFamilyForRow(mathFam, byId[rid], "en");
      expect(avEn.plainIntro.answer, `${rid} plainIntro no MLA/GQA`).not.toContain("MLA/GQA");
    }
    const bitnetAv = resolveAtlasFamilyForRow(idx.familyById.get("ternary_dense")!, byId["1_190"], "en");
    expect(bitnetAv.plainIntro.answer).not.toContain("27B");
    expect(bitnetAv.family.specs.ffnPattern).not.toContain("8.84");
    const bitnetBp = resolveRowBlueprintArch(byId["1_190"], taxonomy.archFamilies["ternary_dense"])!;
    expect(bitnetBp.summary).not.toContain("27B");
    expect(bitnetBp.stages.some((s) => /8\.84|Vision|mmproj/i.test(`${s.title} ${s.sub}`))).toBe(false);

    // Every has_mtp=false checkpoint has ZERO built-in Native MTP claims on Workbench stages/modules or Atlas nodes
    for (const r of mappedRunnable) {
      if (r.inf?.has_mtp !== false) continue;
      const tf = r.arch?.family ? taxonomy.archFamilies[r.arch.family] : null;
      const bp = resolveRowBlueprintArch(r, tf);
      if (bp) {
        for (const st of bp.stages) {
          if (st.kind === "head") {
            expect(st.title, `${r.id} bp head title no +MTP`).not.toMatch(/\+\s*(?:Native\s+)?MTP/i);
            expect(st.sub || "", `${r.id} bp head sub no built-in MTP`).not.toMatch(
              /내장\s*MTP\s*(?:헤드(?!\s*없음)|가속)|Multi-Token Prediction/i,
            );
          }
        }
      }
      const af = r.arch?.family ? idx.familyById.get(r.arch.family) : null;
      if (af) {
        const av = resolveAtlasFamilyForRow(af, r, "en");
        for (const node of av.family.diagram.nodes) {
          expect(node.labelEn, `${r.id} atlas node no Native MTP`).not.toMatch(/Native MTP|\+\s*MTP/i);
          expect(node.badge, `${r.id} atlas badge no NATIVE MTP`).not.toMatch(/NATIVE MTP|^MTP$/i);
        }
      }
    }

    // Non-MLA checkpoints (1_176, 1_289, 1_294, 1_295, 1_310) NEVER auto-select FlashMLA across all 43 presets x 4 scenarios
    for (const rid of ["1_176", "1_289", "1_294", "1_295", "1_310"]) {
      const r = byId[rid];
      const bp = resolveRowBlueprintArch(r, taxonomy.archFamilies[r.arch.family!])!;
      expect(bp.recommendedAttn, `${rid} recommendedAttn`).not.toBe("flashmla");
      expect(bp.attnKernels || [], `${rid} attnKernels`).not.toContain("flashmla");
      for (const preset of HW_PRESETS) {
        for (const sc of ["extreme", "sweet", "my_rig", "optimal"] as const) {
          const cfg = resolveWorkbenchConfig(
            r,
            preset.hw,
            { wbScenario: sc, wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 4096 },
            taxonomy,
            "en",
          );
          if (!cfg) continue;
          expect(cfg.attnId, `${rid}@${preset.id}/${sc} attnId`).not.toBe("flashmla");
          const cmds = buildWorkbenchCommands(r, cfg, null, taxonomy, "en");
          for (const c of cmds) {
            expect(c.code, `${rid}@${preset.id}/${sc}/${c.id} no FLASHMLA`).not.toMatch(/FLASHMLA|--attention-backend flashmla/i);
          }
        }
      }
    }

    // Kimi-K2.5 (1_174) & Kimi-K2.7-Code (1_175) use native INT4 QAT, NEVER MXFP4; positive control 1_20 keeps MXFP4
    for (const rid of ["1_174", "1_175"]) {
      const r = byId[rid];
      expect(r.inf.max_native).toBe("int4");
      const cfg = resolveWorkbenchConfig(
        r,
        HW_PRESET_BY_ID["rtx5090"].hw,
        { wbScenario: "optimal", wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: null, wbPromptLen: 4096 },
        taxonomy,
        "en",
      )!;
      expect(cfg.quant.fmt).toBe("int4");
      expect(cfg.quant.label).toContain("INT4 QAT");
      expect(cfg.quant.label).not.toContain("MXFP4");
      const cmds = buildWorkbenchCommands(r, cfg, null, taxonomy, "en");
      for (const c of cmds) {
        expect(c.code, `${rid}/${c.id} no MXFP4`).not.toContain("MXFP4");
      }
    }
    expect(byId["1_20"].inf.max_native).toBe("mxfp4");

    // Balanced parentheses across ALL 356 runnable rows' resolved Atlas specs
    for (const r of mappedRunnable) {
      const fam = idx.familyById.get(r.arch.family!)!;
      const sv = resolveAtlasFamilyForRow(fam, r, "en");
      for (const [k, v] of Object.entries(sv.family.specs)) {
        const opens = (v.match(/\(/g) || []).length;
        const closes = (v.match(/\)/g) || []).length;
        expect(opens, `${r.id} specs.${k} balanced parens: ${v}`).toBe(closes);
      }
    }

    // PapersSection.tsx must declare ALL React hooks strictly BEFORE any conditional early return (prevents React #300/#310)
    const papersSrc = fs.readFileSync(path.resolve(__dirname, "../../atlas/PapersSection.tsx"), "utf-8");
    const earlyReturnIdx = papersSrc.indexOf("if (activePaper) {");
    expect(earlyReturnIdx).toBeGreaterThan(0);
    const afterEarlyReturn = papersSrc.slice(earlyReturnIdx);
    const hooksAfterReturn = afterEarlyReturn.match(/\buse(?:State|Effect|Memo|Callback|Ref|Reducer|Context|LayoutEffect)\s*\(/g) || [];
    expect(hooksAfterReturn, "PapersSection hooks after conditional return").toEqual([]);

    // External drafter labels on has_mtp=false rows MUST match actual specSupport (never hardcode unsupported drafters)
    expect(casBp.stages.find((s) => s.kind === "head")?.title).toContain("BF16 LM Head");
    expect(casBp.stages.find((s) => s.kind === "head")?.sub || "").not.toMatch(/DSpark|DFlash/i);
    const int4Bp = resolveRowBlueprintArch(byId["1_299"], taxonomy.archFamilies["deepseek_v4_mla_dsa"])!;
    expect(int4Bp.stages.find((s) => s.kind === "head")?.sub || "").toContain("DSpark");
    expect(int4Bp.stages.find((s) => s.kind === "head")?.sub || "").not.toMatch(/DFlash|LiLiCorr/i);
    const coderNextBp = resolveRowBlueprintArch(byId["1_159"], taxonomy.archFamilies["qwen36_moe_gdn"])!;
    expect(coderNextBp.stages.find((s) => s.kind === "head")?.sub || "").toContain("DFlash2");
    expect(coderNextBp.stages.find((s) => s.kind === "head")?.sub || "").toContain("DSpark");
    expect(coderNextBp.stages.find((s) => s.kind === "head")?.sub || "").not.toMatch(/LiLiCorr|EAGLE/i);

    // residual: BitNet 1_190 relu2 FFN (not SwiGLU), GLM-4.7-Flash 1_177 64E Top-4, and non-VLM LLM input nodes
    expect(bitnetAv.family.specs.ffnPattern).toMatch(/ReLU²|relu2/i);
    expect(bitnetAv.family.specs.ffnPattern).not.toMatch(/SwiGLU/i);
    expect(bitnetAv.family.diagram.nodes.find((n) => n.id === "ffn")?.labelEn).not.toMatch(/SwiGLU/i);
    expect(bitnetBp.stages.find((s) => s.kind === "dense")?.title).toMatch(/ReLU²/i);
    const glmFlashAv = resolveAtlasFamilyForRow(dsV32Fam, byId["1_177"], "en");
    const glmFlashBp = resolveRowBlueprintArch(byId["1_177"], taxonomy.archFamilies["deepseek_v32_mla"])!;
    expect(glmFlashAv.shortTag).toContain("64E");
    expect(glmFlashAv.shortTag).not.toBe("100% MLA · MLA");
    expect(glmFlashBp.stages.find((s) => s.kind === "moe")?.title).toContain("64E");
    expect(glmFlashBp.stages.find((s) => s.kind === "moe")?.title).not.toBe("Sparse MoE (MLA)");
    const visInputCheckRe = /vision|vit|\bvl\b|vlm|비전|멀티모달|multimodal|perception|mmproj/i;
    for (const rid of ["1_301", "1_159", "1_27", "1_34", "1_39", "1_183", "1_155", "1_35", "1_185"]) {
      const r = byId[rid];
      const af = idx.familyById.get(r.arch.family!)!;
      const avKo = resolveAtlasFamilyForRow(af, r, "ko");
      const avEn = resolveAtlasFamilyForRow(af, r, "en");
      for (const n of avKo.family.diagram.nodes.filter((x) => x.kind === "input")) {
        expect(`${n.labelKo} ${n.subKo}`, `${rid} atlas input KO`).not.toMatch(/(?:텍스트\s*\/\s*VL|Native\s+ViT|네이티브\s*ViT|멀티모달)/i);
      }
      for (const n of avEn.family.diagram.nodes.filter((x) => x.kind === "input")) {
        expect(`${n.labelEn} ${n.subEn}`, `${rid} atlas input EN`).not.toMatch(/(?:Text\s*\/\s*VL|Native\s+ViT|Multimodal)/i);
      }
      const bp = resolveRowBlueprintArch(r, taxonomy.archFamilies[r.arch.family!])!;
      for (const st of bp.stages.filter((x) => x.kind === "input")) {
        expect(`${st.title} ${st.sub || ""}`, `${rid} bp input`).not.toMatch(/Text\s*\+\s*Vision|Perception\/Vision|멀티모달/i);
        expect(visInputCheckRe.test(st.title), `${rid} bp input title no vision`).toBe(false);
      }
    }

    // residual: EXTERNAL_DRAFT_SPEC_BY_FAMILY sync with taxonomy.json & zero positive MTP claims across all 22 has_mtp=false rows
    for (const [fid, tf] of Object.entries(taxonomy.archFamilies)) {
      const expectedExt = (tf.specSupport || []).filter((s) => s !== "none" && s !== "ngram" && s !== "mtp" && s !== "dmtp");
      expect(EXTERNAL_DRAFT_SPEC_BY_FAMILY[fid] || [], `ext drafters sync for ${fid}`).toEqual(expectedExt);
    }
    const positiveMtpRe = /(?<![A-Za-z])MTP(?![A-Za-z])/i;
    const negatedMtpRe =
      /(?:내장\s*)?MTP(?:\s*헤드)?\s*(?:없음|미사용|사용하지)|(?:no|without)\s+(?:[^.;,()]{0,48}\s+)?(?:built-in\s+|native\s+)?mtp\b/i;
    for (const rid of ["1_25", "1_174", "1_175", "1_190", "1_296"]) {
      const r = byId[rid];
      const af = idx.familyById.get(r.arch.family!)!;
      expect(rowHasMechanism(r, af, "mtp_spec"), `${rid} has no external drafter -> mtp_spec=false`).toBe(false);
    }
    for (const rid of ["1_159", "1_299"]) {
      const r = byId[rid];
      const af = idx.familyById.get(r.arch.family!)!;
      expect(rowHasMechanism(r, af, "mtp_spec"), `${rid} has external drafter -> mtp_spec=true`).toBe(true);
    }
    for (const r of mappedRunnable) {
      if (r.inf?.has_mtp !== false) continue;
      const tf = r.arch?.family ? taxonomy.archFamilies[r.arch.family] : null;
      const bp = resolveRowBlueprintArch(r, tf);
      if (bp) {
        for (const field of [bp.name, bp.summary, bp.kvNote, bp.perfNote]) {
          if (positiveMtpRe.test(field)) {
            expect(field, `${r.id} bp text must negate MTP`).toMatch(negatedMtpRe);
          }
        }
      }
      const af = r.arch?.family ? idx.familyById.get(r.arch.family) : null;
      if (af) {
        for (const loc of ["ko", "en"] as const) {
          const av = resolveAtlasFamilyForRow(af, r, loc);
          const checkTexts = [av.plainIntro.answer, av.family.diagram.captionKo, av.family.diagram.captionEn];
          for (const txt of checkTexts) {
            if (positiveMtpRe.test(txt)) {
              expect(txt, `${r.id} (${loc}) atlas copy must negate MTP`).toMatch(negatedMtpRe);
            }
          }
        }
      }
    }

    // matrix parity: Across all 42 families x 24 mechanisms (1,008 cells), family-wide vs partial matches actual row-level counts
    let wideCount = 0;
    let partialCount = 0;
    let absentCount = 0;
    for (const fam of atlas.families) {
      const famModels = idx.modelsByFamilyId.get(fam.familyId) || [];
      for (const mech of atlas.mechanisms) {
        const has = fam.mechanismIds.includes(mech.id);
        if (!has) {
          absentCount += 1;
          continue;
        }
        const isPart = isPartialMechanismOnFamily(fam, mech.id, famModels);
        const matched = famModels.filter((r) => rowHasMechanism(r, fam, mech.id));
        if (isPart) {
          partialCount += 1;
          expect(matched.length, `${fam.familyId}x${mech.id} partial must have at least 1 matched model`).toBeGreaterThan(0);
        } else {
          wideCount += 1;
          expect(matched.length, `${fam.familyId}x${mech.id} family-wide must match all models`).toBe(famModels.length);
        }
      }
    }
    expect(wideCount + partialCount + absentCount).toBe(atlas.families.length * atlas.mechanisms.length);
    for (const fid of ["deepseek_v32_mla", "minimax_m3_msa_moe", "ling_ring_hybrid_moe", "ternary_dense"]) {
      const fam = idx.familyById.get(fid)!;
      const famModels = idx.modelsByFamilyId.get(fid) || [];
      expect(isPartialMechanismOnFamily(fam, "mtp_spec", famModels), `${fid} mtp_spec is partial`).toBe(true);
    }

    // BlueprintSvg lower Atlas link preserves modelSlug: row.slug
    const bpSvgSrc = fs.readFileSync(path.resolve(__dirname, "../../components/BlueprintSvg.tsx"), "utf-8");
    expect(bpSvgSrc).toContain("{ tab: \"arch\", familyId: arch.id, modelSlug: row.slug }");

    // hybridRatio & Ring-2.6 posEncoding: zero Multimodal/Vision badges on text-only LLM checkpoints
    for (const rid of ["1_34", "1_39", "1_183"]) {
      const r = byId[rid];
      const bp = resolveRowBlueprintArch(r, taxonomy.archFamilies[r.arch.family!])!;
      expect(bp.hybridRatio, `${rid} hybridRatio no multimodal`).not.toMatch(/멀티모달|multimodal|비전|vision/i);
    }
    const ringAv = resolveAtlasFamilyForRow(idx.familyById.get("ling_ring_hybrid_moe")!, byId["1_35"], "en");
    expect(ringAv.family.specs.posEncoding).not.toMatch(/Native Multimodal/i);

    // stageImpactExplain Dense/Head guidance strictly matches resolved row's actual specSupport across ALL 356 rows
    for (const r of mappedRunnable) {
      const tf = r.arch?.family ? taxonomy.archFamilies[r.arch.family] : null;
      const bp = resolveRowBlueprintArch(r, tf);
      if (!bp) continue;
      const activeSpecs = (bp.specSupport || []).filter((s) => s !== "none" && s !== "ngram");
      for (const st of bp.stages) {
        for (const loc of ["ko", "en"] as const) {
          const ex = stageImpactExplain(st, bp, loc);
          if (st.kind === "dense") {
            if (!activeSpecs.includes("dflash2")) {
              expect(ex.body, `${r.id} (${loc}) dense no unsupported DFlash2`).not.toContain("DFlash2");
            }
            if (!activeSpecs.includes("dspine")) {
              expect(ex.body, `${r.id} (${loc}) dense no unsupported DSpine`).not.toContain("DSpine");
            }
          }
          if (st.kind === "head" && activeSpecs.length === 0) {
            expect(ex.body, `${r.id} (${loc}) std head no fabricated speedup multiplier`).not.toMatch(/1\.4[~–-]3\.0×/);
          }
        }
      }
    }

    // BitNet EN copy preserves intact parallel negation without truncation
    expect(bitnetAv.plainIntro.answer).toContain("no vision encoder or built-in MTP");
    expect(bitnetAv.plainIntro.answer).not.toContain("built-in)");
    expect(bitnetAv.family.diagram.captionEn).not.toContain("built-in)");

    // Non-LLM world_model_interactive (Cosmos3-Super 1_261) keeps its own multimodal description intact
    const cosmosBp = resolveRowBlueprintArch(byId["1_261"], taxonomy.archFamilies["world_model_interactive"])!;
    expect((cosmosBp.specialModules || []).some((m) => m.includes("Cosmos3-Super"))).toBe(true);

    // All 3 apps (App, AtlasApp, XrayApp) guard delayed clipboard rejection with shareReqIdRef
    for (const rel of ["../../App.tsx", "../../atlas/AtlasApp.tsx", "../../xray/XrayApp.tsx"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf-8");
      expect(src, `${rel} shareReqIdRef`).toContain("shareReqIdRef");
    }

    // reachability: 2_9 drops unreachable DMTP, 2_26 drops unreachable LiLiCorr; positive controls 1_4 & 1_12 preserve them!
    const q4UncArch = resolveEffectiveRowArch(byId["2_9"], taxonomy)!;
    expect(q4UncArch.specSupport).not.toContain("dmtp");
    const q4UncHead = q4UncArch.stages.find((s) => s.kind === "head")!;
    expect(`${q4UncHead.title} ${q4UncHead.sub || ""}`).not.toMatch(/\bDMTP\b/i);
    expect(stageImpactExplain(q4UncHead, q4UncArch, "ko").body).not.toContain("DMTP");
    expect(resolveEffectiveRowArch(byId["1_4"], taxonomy)!.specSupport).toContain("dmtp");

    const nemoAblArch = resolveEffectiveRowArch(byId["2_26"], taxonomy)!;
    expect(nemoAblArch.specSupport).not.toContain("lilicorr");
    const nemoAblHead = nemoAblArch.stages.find((s) => s.kind === "head")!;
    expect(`${nemoAblHead.title} ${nemoAblHead.sub || ""}`).not.toMatch(/LiLiCorr/i);
    expect(stageImpactExplain(nemoAblHead, nemoAblArch, "ko").body).not.toContain("LiLiCorr");
    expect(resolveEffectiveRowArch(byId["1_12"], taxonomy)!.specSupport).toContain("lilicorr");

    // Non-autoregressive families (rag_encoder, diffusion_llm_block, dit_image_mmdit, dit_video_3d, vision_geo_foundation, etc.)
    // NEVER receive "Standard Autoregressive" or "표준 자동회귀" head guidance!
    const nonArFamilies = new Set([
      "rag_encoder",
      "diffusion_llm_block",
      "dit_image_mmdit",
      "dit_video_3d",
      "vision_geo_foundation",
      "gen_3d_ovoxel_sdf",
      "world_model_interactive",
      "bio_genomics_struct",
      "audio_asr_tts",
      "audio_omni",
      "robotics_vla",
    ]);
    for (const r of mappedRunnable) {
      const fid = r.arch?.family;
      if (!fid || !nonArFamilies.has(fid)) continue;
      const effArch = resolveEffectiveRowArch(r, taxonomy);
      if (!effArch) continue;
      for (const st of effArch.stages.filter((s) => s.kind === "head")) {
        for (const loc of ["ko", "en"] as const) {
          const ex = stageImpactExplain(st, effArch, loc);
          expect(`${ex.heading} ${ex.body}`, `${r.id} (${fid}/${loc}) non-AR head`).not.toMatch(
            /Standard Autoregressive|표준 자동회귀/i,
          );
        }
      }
    }
    // Positive control: BitNet 1_190 retains standard autoregressive explanation
    const bitnetEff = resolveEffectiveRowArch(byId["1_190"], taxonomy)!;
    const bitnetHead = bitnetEff.stages.find((s) => s.kind === "head")!;
    expect(stageImpactExplain(bitnetHead, bitnetEff, "en").heading).toContain("Standard Autoregressive");
    expect(stageImpactExplain(bitnetHead, bitnetEff, "ko").body).toContain("표준 자동회귀");

    // MatrixSection partial mechanism button does NOT prefix mismatched family shortTag onto specific variant name
    const matrixSrc = fs.readFileSync(path.resolve(__dirname, "../../atlas/MatrixSection.tsx"), "utf-8");
    expect(matrixSrc).not.toContain("taxFamilies[f.familyId]?.shortTag || f.familyId} · ${matchedModels[0]?.model");

    // Visible SVG node subLines across ALL 42 families & ALL 356 runnable rows have ZERO unclosed parens!
    for (const loc of ["ko", "en"] as const) {
      for (const fam of atlas.families) {
        const lay = buildTopologyLayout(fam, loc);
        for (const n of lay.nodes) {
          const vis = n.subLines.join(" ");
          const o = (vis.match(/\(/g) || []).length;
          const c = (vis.match(/\)/g) || []).length;
          expect(o, `Atlas fam ${fam.familyId}/${n.node.id} (${loc}) balanced visible subLines: ${vis}`).toBe(c);
        }
      }
      for (const r of mappedRunnable) {
        const af = idx.familyById.get(r.arch.family!)!;
        const sv = resolveAtlasFamilyForRow(af, r, loc);
        const lay = buildTopologyLayout(sv.family, loc);
        for (const n of lay.nodes) {
          const vis = n.subLines.join(" ");
          const o = (vis.match(/\(/g) || []).length;
          const c = (vis.match(/\)/g) || []).length;
          expect(o, `Atlas row ${r.id}/${n.node.id} (${loc}) balanced visible subLines: ${vis}`).toBe(c);
        }
        const bp = resolveEffectiveRowArch(r, taxonomy);
        const bpLay = buildBlueprintLayout(bp);
        if (bpLay) {
          for (const bn of bpLay.nodes) {
            const vis = bn.subLines.join(" ");
            const o = (vis.match(/\(/g) || []).length;
            const c = (vis.match(/\)/g) || []).length;
            expect(o, `Blueprint ${r.id}/#${bn.idx} (${loc}) balanced visible subLines: ${vis}`).toBe(c);
          }
        }
      }
    }
    const topoSrc = fs.readFileSync(path.resolve(__dirname, "../../atlas/TopologySvg.tsx"), "utf-8");
    expect(topoSrc).toContain("n.subLines.map(");

    // residual: Visible 2-line SVG subLines across ALL 42 families + ALL 356 rows NEVER drop negation phrases!
    for (const loc of ["ko", "en"] as const) {
      const negRe =
        loc === "ko"
          ? /(미채택|미사용|없음|없이|mtpLayers=0)/gi
          : /(not in this model|no\s+[a-z0-9/+-]+|without\s+[a-z0-9/+-]+|mtpLayers=0)/gi;
      const checkNegPreserved = (label: string, subRaw: string, subLines: string[]) => {
        const rawMatches = [...subRaw.matchAll(negRe)].map((m) => m[0].toLowerCase());
        if (!rawMatches.length) return;
        const vis = subLines.join(" ").toLowerCase();
        for (const tok of rawMatches) {
          expect(vis, `${label} (${loc}) dropped negation "${tok}" from "${subRaw}" -> "${vis}"`).toContain(tok);
        }
      };
      for (const fam of atlas.families) {
        const lay = buildTopologyLayout(fam, loc);
        for (const n of lay.nodes) {
          checkNegPreserved(`fam:${fam.familyId}/${n.node.id}`, loc === "en" ? n.node.subEn : n.node.subKo, n.subLines);
        }
      }
      for (const r of mappedRunnable) {
        const af = idx.familyById.get(r.arch.family!)!;
        const sv = resolveAtlasFamilyForRow(af, r, loc);
        const lay = buildTopologyLayout(sv.family, loc);
        for (const n of lay.nodes) {
          checkNegPreserved(`row:${r.id}/${n.node.id}`, loc === "en" ? n.node.subEn : n.node.subKo, n.subLines);
        }
      }
    }
    // Spot checks for: 1_176#lin (FAMILY REF), 1_184#ffn (FAMILY REF), 1_301#lmoe (no LatentMoE), 1_18#lin & 1_298#lin (No KDA)
    for (const [rid, nodeId, expKo, expEn] of [
      ["1_176", "lin", "미채택", "not in this model"],
      ["1_184", "ffn", "미채택", "not in this model"],
      ["1_301", "lmoe", "LatentMoE 미사용", "No LatentMoE"],
      ["1_18", "lin", "KDA 선형층 미사용", "No KDA linear layers"],
      ["1_298", "lin", "KDA 선형층 미사용", "No KDA linear layers"],
    ] as const) {
      const r = byId[rid];
      const af = idx.familyById.get(r.arch.family!)!;
      for (const loc of ["ko", "en"] as const) {
        const sv = resolveAtlasFamilyForRow(af, r, loc);
        const lay = buildTopologyLayout(sv.family, loc);
        const nd = lay.nodes.find((n) => n.node.id === nodeId)!;
        expect(nd.subLines.join(" ").toLowerCase()).toContain((loc === "ko" ? expKo : expEn).toLowerCase());
      }
    }
  });

  it("enforces drafter reachability, speculative CLI mapping, and hardware budget invariants", () => {
    const byId = Object.fromEntries(allRows.map((r) => [r.id, r]));
    const runnable = allRows.filter((r) => r.inf?.runnable);
    const hw5090 = HW_PRESET_BY_ID["rtx5090"].hw;
    const mkOv = (o: Partial<WorkbenchOverrides>): WorkbenchOverrides => ({
      wbScenario: "optimal",
      wbEngine: null,
      wbQuantId: null,
      wbKv: null,
      wbSpec: null,
      wbAttn: null,
      wbPromptLen: 8192,
      ...o,
    });

    // 1.: 319 reachable non-trivial (row, spec) pairs preserved; OFF-only 11 rows never recommend spec decoding;
    //    head titles/subs clean ('LM Head + MTP', no unreachable engine names), Atlas variant view separates unreachable drafters
    let totalNonTrivialPairs = 0;
    for (const r of runnable) {
      const arch = resolveEffectiveRowArch(r, taxonomy);
      if (!arch) continue;
      for (const sp of arch.specSupport) {
        if (sp !== "none" && sp !== "ngram") totalNonTrivialPairs++;
      }
    }
    expect(totalNonTrivialPairs).toBe(319);

    const offOnlyIds = ["1_162", "1_163", "1_164", "1_165", "1_166", "1_316", "1_191", "1_230", "1_231", "1_232", "1_321"];
    for (const rid of offOnlyIds) {
      const r = byId[rid];
      for (const loc of ["ko", "en"] as const) {
        const scs = buildModelScenarios(r, hw5090, taxonomy, loc);
        const opt = scs.find((s) => s.id === "optimal")!;
        expect(opt.specDefault, `${rid} optimal specDefault`).toBe("none");
        expect(opt.desc, `${rid} (${loc}) optimal desc must not claim spec decoding`).not.toMatch(
          /speculative decoding|투기적 디코딩/i,
        );
        const cfg = resolveWorkbenchConfig(r, hw5090, mkOv({ wbScenario: "optimal", wbSpec: null }), taxonomy, loc)!;
        const perf = estimatePerformance(r, cfg, taxonomy, loc);
        expect(perf.bottleneck.detail, `${rid} (${loc}) perf must not advise tab ④`).not.toMatch(
          /tab ④|④ 탭/i,
        );
      }
    }

    // Workbench head title/sub formatting & unreachable engine pruning (2_26, 1_14, 2_42)
    const nemoAblHead = resolveEffectiveRowArch(byId["2_26"], taxonomy)!.stages.find((s) => s.kind === "head")!;
    expect(nemoAblHead.title).toBe("LM Head + MTP");
    expect(nemoAblHead.sub || "").not.toMatch(/llama\.cpp|LiLiCorr/i);
    for (const rid of ["1_14", "2_42"]) {
      const inkHead = resolveEffectiveRowArch(byId[rid], taxonomy)!.stages.find((s) => s.kind === "head")!;
      expect(inkHead.sub || "", `${rid} head sub drops unreachable Basalt`).not.toMatch(/\bBasalt\b/i);
    }

    // Atlas variant view separates unreachable drafters (2_9 DMTP, 2_26 LiLiCorr) while preserving family & positive controls (1_4, 1_12)
    for (const loc of ["ko", "en"] as const) {
      const q4Fam = idx.familyById.get("qwen4_engram_moe")!;
      const av29 = resolveAtlasFamilyForRow(q4Fam, byId["2_9"], loc);
      const head29 = av29.family.diagram.nodes.find((n) => n.kind === "head")!;
      expect(`${head29.labelKo} ${head29.labelEn} ${head29.subKo} ${head29.subEn}`).not.toMatch(/\bDMTP\b/i);
      expect(head29.paperIds || []).not.toContain("dmtp_2026");
      const av14 = resolveAtlasFamilyForRow(q4Fam, byId["1_4"], loc);
      const head14 = av14.family.diagram.nodes.find((n) => n.kind === "head")!;
      expect(`${head14.labelKo} ${head14.labelEn} ${head14.subKo} ${head14.subEn}`).toMatch(/\bDMTP\b/i);
      expect(head14.paperIds || []).toContain("dmtp_2026");

      const n35Fam = idx.familyById.get("nemotron35_mamba2_moe")!;
      const av226 = resolveAtlasFamilyForRow(n35Fam, byId["2_26"], loc);
      const head226 = av226.family.diagram.nodes.find((n) => n.kind === "head")!;
      expect(`${head226.labelKo} ${head226.labelEn} ${head226.subKo} ${head226.subEn}`).not.toMatch(/LiLiCorr/i);
      expect(head226.paperIds || []).not.toContain("lilicorr_2026");
      const av112 = resolveAtlasFamilyForRow(n35Fam, byId["1_12"], loc);
      const head112 = av112.family.diagram.nodes.find((n) => n.kind === "head")!;
      expect(`${head112.labelKo} ${head112.labelEn}`).toMatch(/LiLiCorr/i);
      expect(head112.paperIds || []).toContain("lilicorr_2026");
    }

    // 2.: Zero identical-CLI active (row, engine, spec) combos across ALL runnable models & engines!
    const checkedCombos = new Set<string>();
    let activeCmdDiffCount = 0;
    for (const r of runnable) {
      const arch = resolveEffectiveRowArch(r, taxonomy);
      if (!arch) continue;
      const nonNoneSpecs = arch.specSupport.filter((s) => s !== "none");
      if (!nonNoneSpecs.length) continue;
      for (const preset of HW_PRESETS) {
        const baseCfg = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: "my_rig", wbSpec: "none" }), taxonomy, "en");
        if (!baseCfg || baseCfg.engineBlocked) continue;
        for (const eid of baseCfg.quantCompatEngines) {
          for (const sp of nonNoneSpecs) {
            const key = `${r.id}|${eid}|${sp}`;
            if (checkedCombos.has(key)) continue;
            checkedCombos.add(key);
            const onCfg = resolveWorkbenchConfig(
              r,
              preset.hw,
              mkOv({ wbScenario: "my_rig", wbEngine: eid, wbSpec: sp }),
              taxonomy,
              "en",
            );
            if (!onCfg || onCfg.engineBlocked || onCfg.engineId !== eid || onCfg.specId !== sp) continue;
            const offCfg = { ...onCfg, specId: "none" };
            for (const loc of ["ko", "en"] as const) {
              const pOn = estimatePerformance(r, onCfg, taxonomy, loc);
              const pOff = estimatePerformance(r, offCfg, taxonomy, loc);
              const cmdOn = buildSingleEngineCmd(eid, r, onCfg, pOn, taxonomy, loc);
              const cmdOff = buildSingleEngineCmd(eid, r, offCfg, pOff, taxonomy, loc);
              expect(cmdOn, `${key} (${loc}) active spec must change generated CLI`).not.toBe(cmdOff);
            }
            activeCmdDiffCount++;
          }
        }
      }
    }
    expect(activeCmdDiffCount).toBeGreaterThan(500);

    // Explicit checks: Qwen4 + SGLang + DFlash2 falls back to OFF (no phantom speedup), while vLLM DFlash2 & SGLang MTP stay active!
    const q4SglangDflash = resolveWorkbenchConfig(
      byId["1_4"],
      hw5090,
      mkOv({ wbScenario: "optimal", wbEngine: "sglang", wbQuantId: "bf16", wbSpec: "dflash2" }),
      taxonomy,
      "en",
    )!;
    expect(q4SglangDflash.specId).toBe("none");
    expect(engineSupportsSpecCli("sglang", "dflash2")).toBe(false);
    expect(engineSupportsSpecCli("sglang", "mtp")).toBe(true);
    const q4VllmDflash = resolveWorkbenchConfig(
      byId["1_4"],
      hw5090,
      mkOv({ wbScenario: "optimal", wbEngine: "vllm", wbQuantId: "bf16", wbSpec: "dflash2" }),
      taxonomy,
      "en",
    )!;
    expect(q4VllmDflash.specId).toBe("dflash2");
    expect(buildSingleEngineCmd("vllm", byId["1_4"], q4VllmDflash, null, taxonomy, "en")).toContain('"method":"dflash"');
    // Alt preview command on unmapped engine emits explicit caveat comment
    expect(buildSingleEngineCmd("sglang", byId["1_4"], q4VllmDflash, null, taxonomy, "en")).toContain("no verified CLI flag mapping");

    // 3.: Non-AR attention/memory consistency + DINOv3 / Cosmos-Reason2 / GR00T head specificity
    const noKvAttnFamilies = new Set([
      "rag_encoder",
      "dit_image_mmdit",
      "dit_video_3d",
      "vision_geo_foundation",
      "gen_3d_ovoxel_sdf",
      "world_model_interactive",
      "bio_genomics_struct",
      "audio_asr_tts",
      "audio_omni",
      "robotics_vla",
    ]);
    for (const r of runnable) {
      const fid = r.arch?.family;
      if (!fid || !noKvAttnFamilies.has(fid)) continue;
      const arch = resolveEffectiveRowArch(r, taxonomy);
      if (!arch) continue;
      for (const st of arch.stages.filter((s) => s.kind === "attn")) {
        for (const loc of ["ko", "en"] as const) {
          const ex = stageImpactExplain(st, arch, loc);
          expect(`${ex.heading} ${ex.body}`, `${r.id} (${fid}/${loc}) attn no AR KV growth`).not.toMatch(
            /KV cache growth|KV 캐시 크기를 결정/i,
          );
        }
      }
    }
    // DINOv3 (1_260) SSL dense features vs geometry/mask
    const dinoArch = resolveEffectiveRowArch(byId["1_260"], taxonomy)!;
    const dinoHead = dinoArch.stages.find((s) => s.kind === "head")!;
    expect(stageImpactExplain(dinoHead, dinoArch, "en").body).toMatch(/dense.*visual features|SSL/i);
    expect(stageImpactExplain(dinoHead, dinoArch, "en").body).not.toMatch(/depth, camera pose|segmentation masks/i);
    expect(stageImpactExplain(dinoHead, dinoArch, "ko").body).toContain("밀집");
    expect(stageImpactExplain(dinoHead, dinoArch, "ko").body).not.toMatch(/깊이·카메라 포즈|분할 마스크/);

    // Cosmos-Reason2 (1_230, 1_321) System 2 reasoning VLM vs GR00T (1_232) continuous control action chunks
    for (const rid of ["1_230", "1_321"]) {
      const cArch = resolveEffectiveRowArch(byId[rid], taxonomy)!;
      const cHead = cArch.stages.find((s) => s.kind === "head")!;
      expect(stageImpactExplain(cHead, cArch, "en").body).toMatch(/System 2|physical chain-of-thought/i);
      expect(stageImpactExplain(cHead, cArch, "en").body).not.toContain("continuous robot control action chunks");
      expect(stageImpactExplain(cHead, cArch, "ko").body).toContain("System 2");
    }
    const grootArch = resolveEffectiveRowArch(byId["1_232"], taxonomy)!;
    expect(stageImpactExplain(grootArch.stages.find((s) => s.kind === "head")!, grootArch, "en").body).toContain(
      "continuous robot control action chunks",
    );

    // RAG & Vision Geo LLM export & MemoryStackBar never label working buffer as KV Cache
    const ragRow = runnable.find((r) => r.arch?.family === "rag_encoder")!;
    const ragCfg = resolveWorkbenchConfig(ragRow, hw5090, mkOv({ wbScenario: "optimal" }), taxonomy, "en")!;
    const ragPerf = estimatePerformance(ragRow, ragCfg, taxonomy, "en");
    const ragMd = buildWorkbenchLlmMd({ row: ragRow, hw: hw5090, cfg: ragCfg, perf: ragPerf, cmd: null, taxonomy, locale: "en" });
    expect(ragMd).toContain("WorkBuf 0.5G");
    expect(ragMd).not.toContain("KV 0.5G");
    const geoRow = byId["1_258"];
    const geoCfg = resolveWorkbenchConfig(geoRow, hw5090, mkOv({ wbScenario: "optimal" }), taxonomy, "en")!;
    const geoPerf = estimatePerformance(geoRow, geoCfg, taxonomy, "en");
    const geoMd = buildWorkbenchLlmMd({ row: geoRow, hw: hw5090, cfg: geoCfg, perf: geoPerf, cmd: null, taxonomy, locale: "en" });
    expect(geoMd).toContain("WorkBuf 0.8G");
    expect(geoMd).not.toContain("KV 0.8G");
    const memBarSrc = fs.readFileSync(path.resolve(__dirname, "../../components/MemoryStackBar.tsx"), "utf-8");
    expect(memBarSrc).toContain("Work Buffer / Act");
    const wbSrc = fs.readFileSync(path.resolve(__dirname, "../../views/WorkbenchView.tsx"), "utf-8");
    expect(wbSrc).toContain("hasDecodeKvCache");

    // 4.: Dense models NEVER show kind='moe' / ExpertCache; MoE DiT/Video 3 models show kind='moe' + BlockSwap copy
    for (const r of runnable) {
      if (r.inf.is_moe) continue;
      const arch = resolveEffectiveRowArch(r, taxonomy);
      if (!arch) continue;
      const moeStages = arch.stages.filter((s) => s.kind === "moe");
      expect(moeStages.length, `Dense row ${r.id} (${r.model}) must have 0 kind='moe' stages`).toBe(0);
    }
    for (const rid of ["1_107", "1_234", "1_247"]) {
      const mArch = resolveEffectiveRowArch(byId[rid], taxonomy)!;
      const moeSt = mArch.stages.find((s) => s.kind === "moe");
      expect(moeSt, `MoE DiT/Video ${rid} must have kind='moe' denoiser`).toBeTruthy();
      for (const loc of ["ko", "en"] as const) {
        const ex = stageImpactExplain(moeSt!, mArch, loc);
        expect(ex.body).toMatch(/BlockSwap/i);
        expect(ex.body).not.toMatch(/Strata|All parameters activate every token|모든 파라미터가 매 토큰/i);
      }
    }

    // 5.: Constant-state RWKV-7 (1_191) has KV=0 flat from 4K to 1M, no KV tuning advice, no llama.cpp KV cache flags
    const rwkv = byId["1_191"];
    expect(isConstantStateRow(rwkv)).toBe(true);
    expect(hasDecodeKvCache(rwkv)).toBe(false);
    const rwkv4kCfg = resolveWorkbenchConfig(
      rwkv,
      hw5090,
      mkOv({ wbScenario: "optimal", wbEngine: "llamacpp", wbKv: "FP16", wbPromptLen: 4096 }),
      taxonomy,
      "en",
    )!;
    const rwkv1mCfg = resolveWorkbenchConfig(
      rwkv,
      hw5090,
      mkOv({ wbScenario: "optimal", wbEngine: "llamacpp", wbKv: "FP16", wbPromptLen: 1048576 }),
      taxonomy,
      "en",
    )!;
    const pRwkv4k = estimatePerformance(rwkv, rwkv4kCfg, taxonomy, "en");
    const pRwkv1m = estimatePerformance(rwkv, rwkv1mCfg, taxonomy, "en");
    expect(pRwkv4k.kind).toBe("llm");
    expect(pRwkv1m.kind).toBe("llm");
    if (pRwkv4k.kind === "llm" && pRwkv1m.kind === "llm") {
      expect(pRwkv4k.vramKvGb).toBe(0);
      expect(pRwkv1m.vramKvGb).toBe(0);
      expect(pRwkv1m.kvAtPromptGb).toBe(0);
      expect(pRwkv1m.kvAtCtxGb).toBe(0);
      expect(pRwkv1m.decodeTps).toBeCloseTo(pRwkv4k.decodeTps, 6);
    }
    const rwkvArch = resolveEffectiveRowArch(rwkv, taxonomy)!;
    const rwkvHead = rwkvArch.stages.find((s) => s.kind === "head")!;
    expect(stageImpactExplain(rwkvHead, rwkvArch, "en").body).toMatch(/zero KV cache growth/i);
    expect(stageImpactExplain(rwkvHead, rwkvArch, "en").body).not.toMatch(/KV cache tuning/i);
    expect(stageImpactExplain(rwkvHead, rwkvArch, "ko").body).toContain("KV 캐시 증가 없음");
    const rwkvCmd = buildSingleEngineCmd("llamacpp", rwkv, rwkv1mCfg, pRwkv1m, taxonomy, "en");
    expect(rwkvCmd).not.toContain("--cache-type-k");
    // Positive control: BitNet 1_190 keeps 4K max_ctx_k cap
    const bitnet1mCfg = resolveWorkbenchConfig(byId["1_190"], hw5090, mkOv({ wbScenario: "optimal", wbPromptLen: 1048576 }), taxonomy, "en")!;
    expect(bitnet1mCfg.promptLen).toBe(4096);
  });

  it("enforces end-to-end workbench, CLI, media placement, and attention backend invariants", () => {
    const allRows = catalog.sheets.flatMap((s) => s.rows);
    const idx = buildAtlasIndexes(atlas, allRows);
    const runnable = allRows.filter((r) => r.inf?.runnable);
    const byId = Object.fromEntries(runnable.map((r) => [r.id, r]));
    const hw5090 = HW_PRESET_BY_ID.rtx5090.hw;
    const hwRtx12 = HW_PRESET_BY_ID.rtx12.hw;
    const mkOv = (o: Partial<WorkbenchOverrides> = {}): WorkbenchOverrides => ({
      wbScenario: "my_rig",
      wbQuantId: null,
      wbEngine: null,
      wbKv: null,
      wbSpec: null,
      wbAttn: null,
      wbPromptLen: 8192,
      ...o,
    });

    // 1.: Infernix / TensorFold / vLLM distinct DFlash2 vs DSpine checkpoints + pairwise distinct active spec CLIs
    const q38Ids = ["1_5", "1_7", "1_10", "1_11", "1_160", "1_313", "2_1", "2_2", "2_4", "2_5", "2_11", "2_34", "2_38"];
    for (const rid of q38Ids) {
      const r = byId[rid];
      for (const [eid, qid, dfTok, dsTok] of [
        ["infernix", "fp8", "./drafter-dflash2", "./drafter-dspine"],
        ["tensorfold", "bf16", "./drafter-dflash2", "./drafter-dspine"],
        ["vllm", "bf16", "<DFLASH2_REPO>", "<DSPINE_REPO>"],
      ] as const) {
        for (const loc of ["ko", "en"] as const) {
          const cDf = resolveWorkbenchConfig(
            r,
            hw5090,
            mkOv({ wbScenario: "optimal", wbEngine: eid, wbQuantId: qid, wbSpec: "dflash2" }),
            taxonomy,
            loc,
          )!;
          const cDs = resolveWorkbenchConfig(
            r,
            hw5090,
            mkOv({ wbScenario: "optimal", wbEngine: eid, wbQuantId: qid, wbSpec: "dspine" }),
            taxonomy,
            loc,
          )!;
          if (cDf.engineId !== eid || cDs.engineId !== eid) continue;
          const cmdDf = buildSingleEngineCmd(eid, r, cDf, null, taxonomy, loc);
          const cmdDs = buildSingleEngineCmd(eid, r, cDs, null, taxonomy, loc);
          expect(cmdDf, `${rid}/${eid}/${loc} DFlash2 token`).toContain(dfTok);
          expect(cmdDs, `${rid}/${eid}/${loc} DSpine token`).toContain(dsTok);
          expect(cmdDs, `${rid}/${eid}/${loc} DSpine must not contain DFlash2 path`).not.toContain(dfTok);
          expect(cmdDs).not.toBe(cmdDf);
          if (eid === "vllm") {
            expect(cmdDf).toContain('"method":"dflash"');
            expect(cmdDs).toContain('"method":"dflash"');
          }
        }
      }
    }
    // Pairwise distinct active specs for EVERY (row, engine, quant) across multi-platform presets (: strip comments & cover AWQ)
    const stripComments = (cmd: string): string =>
      cmd
        .split("\n")
        .filter((l) => !l.trimStart().startsWith("#"))
        .join("\n")
        .trim();
    const multiPlatPresets = [
      "rtx5090",
      "rtx24",
      "h100x8",
      "quad96",
      "dgx_spark",
      "mi300x",
      "strix128",
      "mac128",
      "epyc_cpu2t",
    ].map((pid) => HW_PRESET_BY_ID[pid].hw);
    const checkedRowEngKeys = new Set<string>();
    const checkedRowEngQuantKeys = new Set<string>();
    let pairwiseCheckedPairs = 0;
    for (const r of runnable) {
      const arch = resolveEffectiveRowArch(r, taxonomy);
      if (!arch) continue;
      const specs = arch.specSupport.filter((s) => s !== "none");
      if (specs.length < 2) continue;
      for (const phw of multiPlatPresets) {
        const quants = buildAllModelQuants(r, phw, "en");
        for (const cand of quants) {
          const cfgBase = resolveWorkbenchConfig(
            r,
            phw,
            mkOv({ wbScenario: "my_rig", wbQuantId: cand.id, wbSpec: "none" }),
            taxonomy,
            "en",
          );
          if (!cfgBase || cfgBase.engineBlocked || cfgBase.quant.id !== cand.id) continue;
          for (const eid of cfgBase.quantCompatEngines) {
            const activeSpecs = specs.filter((sp) => engineSupportsSpecCli(eid, sp));
            if (activeSpecs.length < 2) continue;
            const pk = `${r.id}|${eid}|${cand.id}`;
            if (checkedRowEngQuantKeys.has(pk)) continue;
            checkedRowEngQuantKeys.add(pk);
            const isNewRowEng = !checkedRowEngKeys.has(`${r.id}|${eid}`);
            checkedRowEngKeys.add(`${r.id}|${eid}`);
            const cmdsBySpec = activeSpecs.map((sp) => {
              const resolved = resolveWorkbenchConfig(
                r,
                phw,
                mkOv({ wbScenario: "my_rig", wbQuantId: cand.id, wbEngine: eid, wbSpec: sp }),
                taxonomy,
                "en",
              );
              expect(resolved && !resolved.engineBlocked && resolved.engineId === eid && resolved.specId === sp, `resolve ${pk}/${sp}`).toBe(true);
              return stripComments(buildSingleEngineCmd(eid, r, resolved!, null, taxonomy, "en"));
            });
            expect(new Set(cmdsBySpec).size, `pairwise distinct exec CLIs for ${pk}`).toBe(activeSpecs.length);
            if (isNewRowEng) {
              pairwiseCheckedPairs += (activeSpecs.length * (activeSpecs.length - 1)) / 2;
            }
          }
        }
      }
    }
    expect(checkedRowEngKeys.size).toBeGreaterThanOrEqual(373);
    expect(pairwiseCheckedPairs).toBeGreaterThanOrEqual(1045);
    // Explicit AWQ vLLM check for 2_9 & 2_32 on quad96 in KO & EN across all 4 active specs
    const quad96Hw = HW_PRESET_BY_ID["quad96"].hw;
    for (const rid of ["2_9", "2_32"] as const) {
      for (const loc of ["ko", "en"] as const) {
        const awqSpecs = ["mtp", "dflash2", "dspark", "ngram"] as const;
        const execs = awqSpecs.map((sp) => {
          const cfg = resolveWorkbenchConfig(
            byId[rid],
            quad96Hw,
            mkOv({ wbScenario: "my_rig", wbEngine: "vllm", wbQuantId: "awq4", wbSpec: sp }),
            taxonomy,
            loc,
          )!;
          expect(cfg.engineBlocked).toBe(false);
          expect(cfg.engineId).toBe("vllm");
          expect(cfg.quant.id).toBe("awq4");
          expect(cfg.specId).toBe(sp);
          return stripComments(buildSingleEngineCmd("vllm", byId[rid], cfg, null, taxonomy, loc));
        });
        expect(new Set(execs).size, `${rid} quad96/vllm/awq4/${loc} 4 distinct specs`).toBe(4);
      }
    }

    // 2.: NVMe + specId==="none" MUST ALWAYS yield specMid === 1 & decodeTps === baseDecodeTps (173 LLM × 43 presets × 4 scenarios × KO/EN)
    const llmRows = runnable.filter((r) => isLlmRole(r.inf.role));
    let nvmeOffChecked = 0;
    for (const r of llmRows) {
      for (const preset of HW_PRESETS) {
        for (const sc of ["extreme", "sweet", "my_rig", "optimal"] as const) {
          const cfg = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: sc, wbSpec: "none" }), taxonomy, "en");
          if (!cfg || cfg.engineBlocked) continue;
          const p = estimatePerformance(r, cfg, taxonomy, "en");
          if (p.kind !== "llm") continue;
          expect(p.specMid, `${r.id}/${preset.id}/${sc} OFF specMid`).toBe(1);
          expect(p.decodeTps, `${r.id}/${preset.id}/${sc} OFF decodeTps`).toBe(p.baseDecodeTps);
          if (p.ssdSpillGb > 0.2) nvmeOffChecked++;
        }
      }
    }
    expect(nvmeOffChecked).toBeGreaterThan(1000);
    // Explicit NVMe regressions (1_163 mac24, 1_31 strix64, 2_23 dgx_spark, 2_31 strix64 under real NVMe my_rig) + UMA sweet full-residency + DMTP>=128K NVMe cap
    for (const [rid, pid, sc] of [
      ["1_163", "mac24", "my_rig"],
      ["1_31", "strix64", "my_rig"],
      ["2_23", "dgx_spark", "my_rig"],
      ["2_31", "strix64", "my_rig"],
    ] as const) {
      const cfg = resolveWorkbenchConfig(byId[rid], HW_PRESET_BY_ID[pid].hw, mkOv({ wbScenario: sc }), taxonomy, "en")!;
      expect(cfg.specId, `${rid}/${pid}/${sc} NVMe default specId==none`).toBe("none");
      const p = estimatePerformance(byId[rid], cfg, taxonomy, "en");
      expect(p.kind).toBe("llm");
      if (p.kind === "llm") {
        expect(p.ssdSpillGb, `${rid}/${pid}/${sc} genuinely spills to NVMe`).toBeGreaterThan(0.2);
        expect(p.specMid).toBe(1);
        expect(p.decodeTps).toBe(p.baseDecodeTps);
      }
    }
    // Former UMA sweet NVMe spill cases now size full-resident unified virtual rigs (ssd==0, ram==0)
    for (const [rid, pid] of [
      ["1_31", "strix64"],
      ["2_23", "dgx_spark"],
      ["2_31", "strix64"],
    ] as const) {
      const cfgS = resolveWorkbenchConfig(byId[rid], HW_PRESET_BY_ID[pid].hw, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
      const pS = estimatePerformance(byId[rid], cfgS, taxonomy, "en");
      expect(cfgS.scenario.offloadMode, `${rid}/${pid}/sweet unified offloadMode==full`).toBe("full");
      expect(pS.kind === "llm" && pS.ssdSpillGb, `${rid}/${pid}/sweet SSD==0`).toBeLessThanOrEqual(1e-4);
      expect(pS.kind === "llm" && pS.ramOffloadGb, `${rid}/${pid}/sweet RAM==0`).toBeLessThanOrEqual(1e-4);
    }
    // Exhaustive default-spec guard: across all 173 LLM × 43 presets × 4 scenarios, ANY default NVMe spill MUST auto-disable specId
    let nvmeDefaultChecked = 0;
    for (const r of llmRows) {
      for (const preset of HW_PRESETS) {
        for (const sc of ["extreme", "sweet", "my_rig", "optimal"] as const) {
          const cfg = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: sc }), taxonomy, "en");
          if (!cfg || cfg.engineBlocked) continue;
          const p = estimatePerformance(r, cfg, taxonomy, "en");
          if (p.kind !== "llm" || p.ssdSpillGb <= 0.2) continue;
          nvmeDefaultChecked++;
          expect(cfg.specId, `default NVMe ${r.id}/${preset.id}/${sc} disables spec`).toBe("none");
          expect(p.specMid).toBe(1);
          expect(p.decodeTps).toBe(p.baseDecodeTps);
        }
      }
    }
    expect(nvmeDefaultChecked).toBeGreaterThan(1500);
    // DMTP >= 128K on NVMe MUST resolve real Basalt+DMTP+NVMe and drop 1.04 -> 1.025 (mutation-sensitive!)
    const bw32NvmeHw = { plat: "blackwell" as const, vram: 32, gpus: 1, ram: 32, ctx: 131072, mode: "balanced" as const };
    const cfgDmtp127 = resolveWorkbenchConfig(
      byId["1_4"],
      bw32NvmeHw,
      mkOv({ wbScenario: "my_rig", wbEngine: "basalt", wbQuantId: "fp8", wbSpec: "dmtp", wbPromptLen: 131071 }),
      taxonomy,
      "en",
    )!;
    const cfgDmtp128 = resolveWorkbenchConfig(
      byId["1_4"],
      bw32NvmeHw,
      mkOv({ wbScenario: "my_rig", wbEngine: "basalt", wbQuantId: "fp8", wbSpec: "dmtp", wbPromptLen: 131072 }),
      taxonomy,
      "en",
    )!;
    expect(cfgDmtp127.engineId).toBe("basalt");
    expect(cfgDmtp127.specId).toBe("dmtp");
    expect(cfgDmtp128.engineId).toBe("basalt");
    expect(cfgDmtp128.specId).toBe("dmtp");
    const pDmtp127 = estimatePerformance(byId["1_4"], cfgDmtp127, taxonomy, "en");
    const pDmtp128 = estimatePerformance(byId["1_4"], cfgDmtp128, taxonomy, "en");
    expect(pDmtp127.kind).toBe("llm");
    expect(pDmtp128.kind).toBe("llm");
    if (pDmtp127.kind === "llm" && pDmtp128.kind === "llm") {
      expect(pDmtp127.ssdSpillGb).toBeGreaterThan(0.2);
      expect(pDmtp128.ssdSpillGb).toBeGreaterThan(0.2);
      expect(pDmtp127.specMid).toBeCloseTo(1.04, 6);
      expect(pDmtp128.specMid).toBeCloseTo(1.025, 6);
    }

    // 3. -B: RWKV-7 (1_191) ExLlamaV3/evaluateModel + ALL 183 non-LLM + 5 audio_omni ignore wbKv & omit KV flags
    const rwkv = byId["1_191"];
    for (const loc of ["ko", "en"] as const) {
      const cfgNull = resolveWorkbenchConfig(
        rwkv,
        hw5090,
        mkOv({ wbScenario: "optimal", wbQuantId: "exl5", wbEngine: "exl3", wbKv: null }),
        taxonomy,
        loc,
      )!;
      const cfgQ4 = resolveWorkbenchConfig(
        rwkv,
        hw5090,
        mkOv({ wbScenario: "optimal", wbQuantId: "exl5", wbEngine: "exl3", wbKv: "Q4_0" }),
        taxonomy,
        loc,
      )!;
      expect(cfgNull.kv).toBe("-");
      expect(cfgQ4.kv).toBe("-");
      const cmdNull = buildSingleEngineCmd("exl3", rwkv, cfgNull, null, taxonomy, loc);
      const cmdQ4 = buildSingleEngineCmd("exl3", rwkv, cfgQ4, null, taxonomy, loc);
      expect(cmdNull).not.toContain("cache_mode:");
      expect(cmdQ4).toBe(cmdNull);
      for (const preset of HW_PRESETS) {
        const ev = evaluateModel(rwkv, preset.hw, taxonomy, loc);
        expect(ev.kvQuant, `evaluateModel ${preset.id}/${loc} kvQuant`).toBe("-");
        expect(ev.kvGb, `evaluateModel ${preset.id}/${loc} kvGb`).toBe(0);
        expect(`${ev.speedCore} ${ev.speedCapText} ${ev.tip}`, `evaluateModel ${preset.id}/${loc} no KV label`).not.toMatch(
          /\bKV\s+(?:FP16|Q8|Q4)|\((?:FP16|Q8|Q4)\)|(?:FP16|Q8|Q4)\s+KV/i,
        );
      }
    }
    const audioOmniIds = ["1_82", "1_86", "1_87", "1_304", "1_312"];
    for (const rid of audioOmniIds) {
      const r = byId[rid];
      for (const [eid, qid, badKv] of [
        ["llamacpp", "bf16", "Q4_0"],
        ["vllm", "bf16", "FP8"],
        ["koboldcpp", "q4", "Q4_0"],
      ] as const) {
        for (const loc of ["ko", "en"] as const) {
          const cfgBad = resolveWorkbenchConfig(
            r,
            hw5090,
            mkOv({ wbScenario: "optimal", wbQuantId: qid, wbEngine: eid, wbKv: badKv }),
            taxonomy,
            loc,
          )!;
          const cfgDef = resolveWorkbenchConfig(
            r,
            hw5090,
            mkOv({ wbScenario: "optimal", wbQuantId: qid, wbEngine: eid, wbKv: null }),
            taxonomy,
            loc,
          )!;
          expect(cfgBad.engineId, `B/ ${rid}/${eid} actual engine`).toBe(eid);
          expect(cfgBad.kv).toBe("-");
          const cmdBad = buildSingleEngineCmd(eid, r, cfgBad, null, taxonomy, loc);
          const cmdDef = buildSingleEngineCmd(eid, r, cfgDef, null, taxonomy, loc);
          expect(cmdBad, `B ${rid}/${eid}/${loc} no KV flag`).not.toMatch(
            /--cache-type-k|--kv-cache-dtype|--quantkv|cache_mode:/i,
          );
          expect(cmdBad).toBe(cmdDef);
        }
      }
    }
    const nonKvRows = runnable.filter((r) => !hasDecodeKvCache(r, resolveEffectiveRowArch(r, taxonomy)));
    expect(nonKvRows.length).toBe(204);
    for (const r of nonKvRows) {
      const cfg = resolveWorkbenchConfig(r, hw5090, mkOv({ wbScenario: "optimal", wbKv: "Q4_0" }), taxonomy, "en")!;
      expect(cfg.kv, `B/ ${r.id} ignores wbKv`).toBe("-");
    }

    // 4.: Inkling Mini (1_14, 2_42) + siblings (1_152, 2_41, 1_150, 2_37, Gemma4 11 rows) have 0 unreachable engines
    for (const rid of ["1_14", "2_42"]) {
      const r = byId[rid];
      const arch = resolveEffectiveRowArch(r, taxonomy)!;
      const head = arch.stages.find((s) => s.kind === "head")!;
      const joined = `${arch.specialModules.join(" ")} ${arch.perfNote} ${head.sub || ""}`;
      expect(joined, `${rid} drops unreachable Basalt`).not.toMatch(/\bBasalt\b/i);
      expect(head.sub || "", `${rid} head decouples Maya from DFlash2`).toContain("DFlash2(Strata/llama.cpp/vLLM)");
      expect(arch.perfNote, `${rid} perfNote decouples Maya from DFlash2`).toContain("Maya에서 DSpark");
      expect(arch.perfNote).not.toMatch(/Basalt\/Strata\/Maya|Strata\/Maya가.*DFlash2/i);
      const av = resolveAtlasFamilyForRow(idx.familyById.get("inkling2_looped_moe")!, r, "ko");
      expect(av.family.diagram.nodes.map((n) => `${n.subKo} ${n.subEn}`).join(" ")).not.toMatch(/\bBasalt\b/i);
    }
    for (const rid of ["1_152", "2_41", "1_150", "2_37"]) {
      const arch = resolveEffectiveRowArch(byId[rid], taxonomy)!;
      expect(`${arch.specialModules.join(" ")} ${arch.perfNote}`, `${rid} drops unreachable Basalt`).not.toMatch(/\bBasalt\b/i);
    }
    const ergo241Arch = resolveEffectiveRowArch(byId["2_41"], taxonomy)!;
    expect(`${ergo241Arch.specialModules.join(" ")} ${ergo241Arch.perfNote}`, "2_41 drops unreachable Strata").not.toMatch(/\bStrata\b/i);
    const ergo241Atlas = resolveAtlasFamilyForRow(idx.familyById.get("amazon_ergo_moe")!, byId["2_41"], "en");
    expect(ergo241Atlas.family.diagram.nodes.find((n) => n.id === "head")!.subEn).not.toMatch(/\bStrata\b/i);
    for (const r of runnable.filter((x) => x.arch?.family === "gemma4_swa_dense")) {
      expect(resolveEffectiveRowArch(r, taxonomy)!.perfNote, `Gemma4 ${r.id} drops Infernix`).not.toMatch(/\bInfernix\b/i);
    }

    // 5. -A: Atlas ?slug= + Markdown + Workbench badges scoped per variant (DINOv3, SAM 3, Cosmos-Reason2, MolmoAct, Bio, Audio)
    const vGeoFam = idx.familyById.get("vision_geo_foundation")!;
    const vlaFam = idx.familyById.get("robotics_vla")!;
    const bioFam = idx.familyById.get("bio_genomics_struct")!;
    const omniFam = idx.familyById.get("audio_omni")!;
    const asrFam = idx.familyById.get("audio_asr_tts")!;

    for (const loc of ["ko", "en"] as const) {
      const dinoAv = resolveAtlasFamilyForRow(vGeoFam, byId["1_260"], loc);
      const dinoOut = dinoAv.family.diagram.nodes.find((n) => n.id === "out")!;
      expect(`${dinoOut.labelEn} ${dinoOut.labelKo}`).not.toMatch(/Depth|Pose|Mask|기하|깊이|분할/i);
      const dinoMd = buildAtlasFamilyMarkdown(dinoAv.family, byId["1_260"].model, [byId["1_260"]], [], [], loc);
      expect(dinoMd).not.toMatch(/SAM 3|VGGT|Multi-View Camera Geometry/i);

      for (const rid of ["1_230", "1_321"]) {
        const cAv = resolveAtlasFamilyForRow(vlaFam, byId[rid], loc);
        expect(cAv.family.diagram.nodes.find((n) => n.id === "sys1")!.badge).toBe("FAMILY REF");
        const cOut = cAv.family.diagram.nodes.find((n) => n.id === "out")!;
        expect(`${cOut.labelEn} ${cOut.labelKo}`).not.toMatch(/Joint Control|관절 제어/i);
        const cMd = buildAtlasFamilyMarkdown(cAv.family, byId[rid].model, [byId[rid]], [], [], loc);
        expect(cMd).not.toMatch(/Continuous Flow Action DiT \(System 1\)|GR00T 3B/i);
      }
      const mAv = resolveAtlasFamilyForRow(vlaFam, byId["1_231"], loc);
      expect(mAv.family.diagram.nodes.find((n) => n.id === "sys1")!.badge).toBe("FAMILY REF");
    }
    const dinoBp = resolveEffectiveRowArch(byId["1_260"], taxonomy)!;
    expect(dinoBp.hybridRatio).not.toMatch(/밀집 기하·분할 헤드/);
    for (const rid of ["1_230", "1_321", "1_231"]) {
      const bp = resolveEffectiveRowArch(byId[rid], taxonomy)!;
      expect(bp.attentionBadge).not.toContain("Action Expert");
      expect(bp.hybridRatio).not.toContain("연속 제어 액션 청크 디코더");
    }
    expect(resolveAtlasFamilyForRow(bioFam, byId["1_291"], "en").family.diagram.nodes.find((n) => n.id === "pair")!.badge).toBe("FAMILY REF");
    expect(resolveAtlasFamilyForRow(bioFam, byId["1_292"], "en").family.diagram.nodes.find((n) => n.id === "hyena")!.badge).toBe("FAMILY REF");
    for (const rid of ["1_82", "1_87", "1_312"]) {
      const oAv = resolveAtlasFamilyForRow(omniFam, byId[rid], "en");
      const think = oAv.family.diagram.nodes.find((n) => n.id === "think")!;
      expect(think.kind).toBe("dense");
      expect(think.labelEn).not.toContain("MoE");
    }
    const sampleAsr = runnable.find((r) => r.arch?.family === "audio_asr_tts" && r.inf.role === "audio_asr")!;
    const sampleTts = runnable.find((r) => r.arch?.family === "audio_asr_tts" && r.inf.role === "audio_tts")!;
    expect(resolveAtlasFamilyForRow(asrFam, sampleAsr, "en").family.diagram.nodes.find((n) => n.id === "tts")!.badge).toBe("FAMILY REF");
    expect(resolveAtlasFamilyForRow(asrFam, sampleTts, "en").family.diagram.nodes.find((n) => n.id === "asr")!.badge).toBe("FAMILY REF");

    // 6.: Dense models NEVER get MoE / ExpertCache offload bottleneck diagnosis (43 presets × 4 scenarios × KO/EN + manual BF16 + CPU)
    const denseLlms = llmRows.filter((r) => !r.inf.is_moe);
    let denseOffloadChecked = 0;
    for (const r of denseLlms) {
      for (const preset of HW_PRESETS) {
        for (const sc of ["extreme", "sweet", "my_rig", "optimal"] as const) {
          for (const loc of ["ko", "en"] as const) {
            const cfg = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: sc }), taxonomy, loc);
            if (!cfg || cfg.engineBlocked) continue;
            const p = estimatePerformance(r, cfg, taxonomy, loc);
            if (p.kind !== "llm") continue;
            if (p.ramOffloadGb > 0.2 || preset.hw.plat === "cpu") {
              denseOffloadChecked++;
              expect(`${p.bottleneck.label} ${p.bottleneck.detail}`, `Dense ${r.id}/${preset.id}/${sc}/${loc}`).not.toMatch(
                /\bMoE\b|ExpertCache|전문가/i,
              );
            }
          }
        }
      }
    }
    expect(denseOffloadChecked).toBeGreaterThan(2000);
    // Explicit v13 reproductions: 1_221, 1_289, 1_310, 1_165 BF16 Markdown copy + positive MoE control
    for (const [rid, ov] of [
      ["1_221", mkOv({ wbScenario: "my_rig" })],
      ["1_289", mkOv({ wbScenario: "extreme" })],
      ["1_310", mkOv({ wbScenario: "extreme" })],
      ["1_165", mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbQuantId: "bf16" })],
    ] as const) {
      for (const loc of ["ko", "en"] as const) {
        const r = byId[rid];
        const cfg = resolveWorkbenchConfig(r, hwRtx12, ov, taxonomy, loc)!;
        const p = estimatePerformance(r, cfg, taxonomy, loc);
        const md = buildWorkbenchLlmMd({ row: r, hw: hwRtx12, cfg, perf: p, cmd: null, taxonomy, locale: loc });
        expect(`${p.bottleneck.label} ${p.bottleneck.detail}`, `explicit ${rid}/${loc}`).not.toMatch(
          /\bMoE\b|ExpertCache|전문가/i,
        );
        expect(md, `MD ${rid}/${loc}`).not.toMatch(/MoE Offload|MoE 오프로드|ExpertCache/i);
      }
    }
    // Positive MoE control retains MoE Offload / ExpertCache diagnosis
    const moeOffCfg = resolveWorkbenchConfig(byId["1_4"], hwRtx12, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbQuantId: "q4" }), taxonomy, "en")!;
    const moeOffPerf = estimatePerformance(byId["1_4"], moeOffCfg, taxonomy, "en");
    if (moeOffPerf.kind === "llm" && moeOffPerf.ssdSpillGb <= 0.2 && moeOffPerf.ramOffloadGb > 0.2) {
      expect(moeOffPerf.bottleneck.label).toContain("MoE Offload");
    }

    // 7.: BF16 vs Q4 llama.cpp CLIs are ALWAYS distinct (-BF16.gguf vs -UD-Q4_K_XL.gguf); 5 fixed-quant models NEVER emit UD-Q4_K_XL
    let bf16DistinctCount = 0;
    for (const r of runnable) {
      const cBf16 = resolveWorkbenchConfig(
        r,
        hw5090,
        mkOv({ wbScenario: "optimal", wbEngine: "llamacpp", wbQuantId: "bf16", wbSpec: "none", wbKv: "FP16" }),
        taxonomy,
        "en",
      );
      const cQ4 = resolveWorkbenchConfig(
        r,
        hw5090,
        mkOv({ wbScenario: "optimal", wbEngine: "llamacpp", wbQuantId: "q4", wbSpec: "none", wbKv: "FP16" }),
        taxonomy,
        "en",
      );
      if (
        !cBf16 ||
        !cQ4 ||
        cBf16.engineBlocked ||
        cQ4.engineBlocked ||
        cBf16.engineId !== "llamacpp" ||
        cQ4.engineId !== "llamacpp" ||
        cBf16.quant.id !== "bf16" ||
        cQ4.quant.id !== "q4"
      ) {
        continue;
      }
      const execBf16 = stripComments(buildSingleEngineCmd("llamacpp", r, cBf16, null, taxonomy, "en"));
      const execQ4 = stripComments(buildSingleEngineCmd("llamacpp", r, cQ4, null, taxonomy, "en"));
      const expectedQ4Tag = cQ4.quant.label.includes("Q4_K_M") ? "-Q4_K_M.gguf" : "-UD-Q4_K_XL.gguf";
      expect(execBf16, `${r.id} BF16 must not use UD-Q4_K_XL`).not.toContain("UD-Q4_K_XL");
      expect(execBf16, `${r.id} BF16 must use -BF16.gguf`).toContain("-BF16.gguf");
      expect(execQ4, `${r.id} Q4 must match candidate label (${expectedQ4Tag})`).toContain(expectedQ4Tag);
      if (expectedQ4Tag === "-Q4_K_M.gguf") {
        expect(execQ4, `${r.id} Q4_K_M must not emit UD-Q4_K_XL`).not.toContain("UD-Q4_K_XL");
      }
      expect(execBf16, `${r.id} BF16 != Q4 exec CLI`).not.toBe(execQ4);
      bf16DistinctCount++;
    }
    expect(bf16DistinctCount).toBeGreaterThanOrEqual(134);
    // Explicit audio_omni 5-model check for llama.cpp & KoboldCpp
    for (const rid of ["1_82", "1_86", "1_87", "1_304", "1_312"] as const) {
      for (const eid of ["llamacpp", "koboldcpp"] as const) {
        const cfg = resolveWorkbenchConfig(
          byId[rid],
          hw5090,
          mkOv({ wbScenario: "optimal", wbEngine: eid, wbQuantId: "q4", wbSpec: "none" }),
          taxonomy,
          "en",
        )!;
        expect(cfg.engineId).toBe(eid);
        expect(cfg.quant.label).toContain("Q4_K_M");
        const exec = stripComments(buildSingleEngineCmd(eid, byId[rid], cfg, null, taxonomy, "en"));
        expect(exec, `audio ${rid}/${eid} Q4_K_M`).toContain("-Q4_K_M.gguf");
        expect(exec, `audio ${rid}/${eid} no UD-Q4_K_XL`).not.toContain("UD-Q4_K_XL");
      }
    }
    // BitNet 1_190 gguf_fixed conversion guidance present in comments (: comment-only check so disabling ggufConvNote fails!)
    for (const loc of ["ko", "en"] as const) {
      const bitnetCfg = resolveWorkbenchConfig(byId["1_190"], hw5090, mkOv({ wbScenario: "optimal" }), taxonomy, loc)!;
      const bitnetComments = buildSingleEngineCmd("llamacpp", byId["1_190"], bitnetCfg, null, taxonomy, loc)
        .split("\n")
        .filter((l) => l.trimStart().startsWith("#"))
        .join("\n");
      expect(bitnetComments, `BitNet ${loc} comment cites safetensors conversion`).toMatch(/safetensors/i);
      expect(bitnetComments, `BitNet ${loc} comment cites local GGUF path`).toMatch(/GGUF/i);
    }

    for (const [rid, expectedTag] of [
      ["1_15", "Q2_0-MTP"],
      ["1_190", "1.58bit-ternary"],
      ["2_28", "UD-Q2_K_XL"],
      ["2_31", "JANGT"],
      ["2_41", "JANGHT3.0"],
    ] as const) {
      const r = byId[rid];
      for (const preset of HW_PRESETS) {
        for (const sc of ["extreme", "sweet", "my_rig", "optimal"] as const) {
          const cfg = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: sc }), taxonomy, "en");
          if (!cfg || cfg.engineBlocked) continue;
          const cmds = buildWorkbenchCommands(r, cfg, null, taxonomy, "en");
          for (const c of cmds) {
            expect(c.code, `fixed ${rid}/${preset.id}/${sc}/${c.id} never Q4`).not.toContain("UD-Q4_K_XL");
            if (c.code.includes(".gguf") || c.code.includes(".strata")) {
              expect(c.code, `fixed ${rid}/${preset.id}/${sc}/${c.id} expected tag`).toContain(expectedTag);
            }
          }
        }
      }
    }

    // 8.: Tab 5 Blueprint MoE stage uses reachableCustomEngines while preserving 8 models / 58 sweet auto-picks
    const moeEngPairs: ReadonlyArray<[string, RegExp]> = [
      ["strata", /\bStrata\b/i],
      ["basalt", /\bBasalt\b/i],
      ["maya", /\bMaya\b/i],
      ["ik_llama", /\bik_llama\b/i],
    ];
    for (const r of runnable) {
      const arch = resolveEffectiveRowArch(r, taxonomy);
      if (!arch) continue;
      const reachSet = new Set(arch.reachableCustomEngines ?? arch.customEngines ?? []);
      for (const st of arch.stages) {
        if (st.kind !== "moe") continue;
        for (const loc of ["ko", "en"] as const) {
          const ex = stageImpactExplain(st, arch, loc);
          for (const [eid, re] of moeEngPairs) {
            if (!reachSet.has(eid)) {
              expect(ex.body, `Tab5 MoE ${r.id}/${loc} must not cite unreachable ${eid}`).not.toMatch(re);
            }
          }
        }
      }
    }
    // regression lock: ALL 8 models / 58 sweet configurations locked
    const cpuPresetIds = HW_PRESETS.filter((p) => p.hw.plat === "cpu").map((p) => p.id);
    const bwAndCpuPresetIds = HW_PRESETS.filter((p) => p.hw.plat === "blackwell" || p.hw.plat === "cpu").map((p) => p.id);
    for (const rid of ["1_14", "2_42"] as const) {
      for (const pid of cpuPresetIds) {
        const cfg = resolveWorkbenchConfig(byId[rid], HW_PRESET_BY_ID[pid].hw, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
        expect(cfg.engineId, `${rid}/${pid} sweet preserves llamacpp`).toBe("llamacpp");
      }
    }
    for (const rid of ["1_150", "2_37", "1_152", "2_9", "2_32"] as const) {
      for (const pid of bwAndCpuPresetIds) {
        const cfg = resolveWorkbenchConfig(byId[rid], HW_PRESET_BY_ID[pid].hw, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
        expect(cfg.engineId, `${rid}/${pid} sweet preserves llamacpp`).toBe("llamacpp");
      }
    }
    for (const pid of ["rx7900xtx", "mi300x", "strix64", "strix128"] as const) {
      const cfg = resolveWorkbenchConfig(byId["2_41"], HW_PRESET_BY_ID[pid].hw, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
      expect(cfg.engineId, `2_41/${pid} sweet preserves ik_llama`).toBe("ik_llama");
      expect(cfg.specId, `2_41/${pid} sweet preserves mtp`).toBe("mtp");
    }
    // 5 models with none of Strata/Basalt/Maya/ik_llama reachable
    for (const rid of ["1_162", "1_164", "1_185", "1_225", "1_316"]) {
      const arch = resolveEffectiveRowArch(byId[rid], taxonomy)!;
      const moeSt = arch.stages.find((s) => s.kind === "moe");
      if (moeSt) {
        for (const loc of ["ko", "en"] as const) {
          expect(stageImpactExplain(moeSt, arch, loc).body).not.toMatch(/Strata|Basalt|Maya|ik_llama|ExpertCache/i);
        }
      }
    }

    // 9.: Zero FAMILY REF vs mechanismIds contradiction (18+ rows) + corrected audio roles (1_267/269/277/279/282/284/285)
    for (const rid of ["1_230", "1_231", "1_321"]) {
      expect(rowHasMechanism(byId[rid], vlaFam, "mmdit_flow"), `${rid} no mmdit_flow`).toBe(false);
      const av = resolveAtlasFamilyForRow(vlaFam, byId[rid], "en");
      expect(av.family.mechanismIds).not.toContain("mmdit_flow");
      const md = buildAtlasFamilyMarkdown(
        av.family,
        byId[rid].model,
        [byId[rid]],
        av.family.mechanismIds.map((m) => idx.mechById.get(m)?.shortLabel || m),
        [],
        "en",
      );
      expect(md).not.toContain("Flow MMDiT");
    }
    expect(rowHasMechanism(byId["1_232"], vlaFam, "mmdit_flow")).toBe(true);
    for (const rid of ["1_291", "1_293"]) {
      expect(rowHasMechanism(byId[rid], bioFam, "mmdit_flow"), `${rid} no mmdit_flow`).toBe(false);
      expect(resolveAtlasFamilyForRow(bioFam, byId[rid], "en").family.mechanismIds).not.toContain("mmdit_flow");
      const bp = resolveEffectiveRowArch(byId[rid], taxonomy)!;
      const head = bp.stages.find((s) => s.kind === "head")!;
      expect(stageImpactExplain(head, bp, "en").body).not.toMatch(/3D coordinates|binding affinity/i);
      expect(stageImpactExplain(head, bp, "ko").body).not.toMatch(/3D 좌표|결합친화도/);
    }
    expect(rowHasMechanism(byId["1_292"], bioFam, "mmdit_flow")).toBe(true);
    // Corrected audio roles & Atlas/CLI alignment
    for (const rid of ["1_267", "1_269"]) {
      expect(byId[rid].inf.role, `${rid} role=audio_asr`).toBe("audio_asr");
      expect(rowHasMechanism(byId[rid], asrFam, "mmdit_flow")).toBe(false);
      const av = resolveAtlasFamilyForRow(asrFam, byId[rid], "en");
      expect(av.family.diagram.nodes.find((n) => n.id === "tts")!.badge).toBe("FAMILY REF");
      expect(av.family.diagram.nodes.find((n) => n.id === "asr")!.badge).not.toBe("FAMILY REF");
      expect(av.family.specs.attnPattern).not.toContain("No ASR Branch");
    }
    for (const rid of ["1_277", "1_279"]) {
      expect(byId[rid].inf.role, `${rid} role=audio_s2s`).toBe("audio_s2s");
      const av = resolveAtlasFamilyForRow(asrFam, byId[rid], "en");
      expect(av.family.diagram.nodes.find((n) => n.id === "asr")!.badge).not.toBe("FAMILY REF");
      expect(av.family.diagram.nodes.find((n) => n.id === "tts")!.badge).not.toBe("FAMILY REF");
    }
    for (const rid of ["1_284", "1_285"]) {
      expect(byId[rid].inf.role, `${rid} role=audio_music`).toBe("audio_music");
    }
    // 1_282 Meta SAM-Audio-Large: audio_sep across catalog, tRole, Atlas, CLI & Markdown
    expect(byId["1_282"].inf.role).toBe("audio_sep");
    expect(tRole("audio_sep", "ko")).toContain("음원 분리");
    expect(tRole("audio_sep", "en")).toContain("Source Separation");
    expect(rowHasMechanism(byId["1_282"], asrFam, "mmdit_flow")).toBe(false);
    const samAudioAv = resolveAtlasFamilyForRow(asrFam, byId["1_282"], "en");
    expect(samAudioAv.family.specs.attnPattern).toMatch(/Source Separation/i);
    expect(samAudioAv.family.diagram.captionKo).toContain("음원 분리");
    expect(samAudioAv.family.diagram.captionKo).not.toContain("전용 오디오 합성");
    const samAudioCfg = resolveWorkbenchConfig(byId["1_282"], hw5090, mkOv({ wbScenario: "optimal" }), taxonomy, "en")!;
    const samAudioCmds = buildWorkbenchCommands(byId["1_282"], samAudioCfg, null, taxonomy, "en");
    expect(samAudioCmds[0].code).toMatch(/Source Separation/i);
    expect(samAudioCmds[0].code).not.toMatch(/Music \/ SFX Generation/i);
    const samAudioMd = buildWorkbenchLlmMd({ row: byId["1_282"], hw: hw5090, cfg: samAudioCfg, perf: null, cmd: samAudioCmds[0], taxonomy, locale: "en" });
    expect(samAudioMd).toContain("Audio Source Separation");
    expect(samAudioMd).not.toContain("SFX / Audio Gen");

    // 1_89 ThinkSound (audio_sfx), 1_88 LongCat-AudioDiT2-NAR (audio_tts), 1_84 AmphionLive-Talker (companion audio_tts), 1_94 Sophon (full S2S), 1_71 YuE2 (ABC score)
    expect(byId["1_89"].inf.role).toBe("audio_sfx");
    const thinkAv = resolveAtlasFamilyForRow(asrFam, byId["1_89"], "en");
    expect(thinkAv.family.diagram.nodes.find((n) => n.id === "out")!.labelEn).not.toMatch(/S2S/i);
    expect(thinkAv.family.diagram.nodes.find((n) => n.id === "asr")!.badge).toBe("FAMILY REF");
    expect(byId["1_88"].inf.role).toBe("audio_tts");
    expect(resolveAtlasFamilyForRow(asrFam, byId["1_88"], "en").family.diagram.nodes.find((n) => n.id === "out")!.labelEn).not.toMatch(/S2S/i);
    expect(byId["1_84"].inf.role).toBe("audio_tts");
    const talkerAv = resolveAtlasFamilyForRow(asrFam, byId["1_84"], "en");
    expect(talkerAv.family.diagram.nodes.find((n) => n.id === "asr")!.badge).toBe("FAMILY REF");
    expect(talkerAv.family.diagram.nodes.find((n) => n.id === "out")!.badge).toBe("TALKER OUT");
    const talkerCfg = resolveWorkbenchConfig(byId["1_84"], hw5090, mkOv({ wbScenario: "optimal" }), taxonomy, "en")!;
    expect(buildWorkbenchCommands(byId["1_84"], talkerCfg, null, taxonomy, "en")[0].name).toContain("TALKER");
    // v17: 1_94 Sophon-Realtime-v2-29B MUST remain full S2S (NEVER companion Talker)
    expect(byId["1_94"].inf.role).toBe("audio_s2s");
    const sophonAv = resolveAtlasFamilyForRow(asrFam, byId["1_94"], "en");
    expect(sophonAv.family.diagram.nodes.find((n) => n.id === "out")!.badge).toBe("S2S OUT");
    expect(sophonAv.family.diagram.nodes.find((n) => n.id === "asr")!.badge).not.toBe("FAMILY REF");
    const sophonCfg = resolveWorkbenchConfig(byId["1_94"], hw5090, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const sophonCmd = buildWorkbenchCommands(byId["1_94"], sophonCfg, null, taxonomy, "en")[0];
    expect(sophonCmd.name).toContain("S2S");
    expect(sophonCmd.name).not.toContain("TALKER");
    // v17: 1_71 YuE2 & 1_282 SAM-Audio Tab 5 Blueprint output stage & CLI alignment
    const yue2Av = resolveAtlasFamilyForRow(asrFam, byId["1_71"], "en");
    expect(yue2Av.family.diagram.nodes.find((n) => n.id === "out")!.labelEn).toContain("ABC");
    expect(yue2Av.family.diagram.nodes.find((n) => n.id === "out")!.labelEn).not.toMatch(/Vocoder/i);
    const yue2Bp = resolveEffectiveRowArch(byId["1_71"], taxonomy)!;
    const yue2Head = yue2Bp.stages.find((s) => s.kind === "head")!;
    expect(stageImpactExplain(yue2Head, yue2Bp, "en").heading).toContain("ABC");
    expect(stageImpactExplain(yue2Head, yue2Bp, "ko").heading).toContain("ABC");
    const yue2Cfg = resolveWorkbenchConfig(byId["1_71"], hw5090, mkOv({ wbScenario: "optimal" }), taxonomy, "en")!;
    expect(buildWorkbenchCommands(byId["1_71"], yue2Cfg, null, taxonomy, "en")[0].code).toMatch(/ABC/i);
    const samBp = resolveEffectiveRowArch(byId["1_282"], taxonomy)!;
    const samHead = samBp.stages.find((s) => s.kind === "head")!;
    expect(stageImpactExplain(samHead, samBp, "en").heading).toMatch(/Source Separation/i);
    expect(stageImpactExplain(samHead, samBp, "ko").heading).toContain("음원 분리");

    // 10.: Apple MLX 13 presets preserve distinct precision paths (bf16 != mlx8, mlx5 != mlx4) & auto-picks
    const applePresets = HW_PRESETS.filter((p) => p.hw.plat === "apple");
    let mlxBf16Checked = 0;
    let mlx5Checked = 0;
    for (const preset of applePresets) {
      for (const r of runnable) {
        const cBf = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: "my_rig", wbEngine: "mlx", wbQuantId: "bf16", wbSpec: "none" }), taxonomy, "en");
        const cM8 = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: "my_rig", wbEngine: "mlx", wbQuantId: "mlx8", wbSpec: "none" }), taxonomy, "en");
        if (cBf && !cBf.engineBlocked && cBf.engineId === "mlx" && cBf.quant.id === "bf16") {
          const eBf = stripComments(buildSingleEngineCmd("mlx", r, cBf, null, taxonomy, "en"));
          expect(eBf, `${r.id}/${preset.id} bf16 never -8bit`).not.toContain("-8bit");
          if (cM8 && !cM8.engineBlocked && cM8.engineId === "mlx" && cM8.quant.id === "mlx8") {
            const eM8 = stripComments(buildSingleEngineCmd("mlx", r, cM8, null, taxonomy, "en"));
            expect(eBf, `${r.id}/${preset.id} bf16 != mlx8`).not.toBe(eM8);
          }
          mlxBf16Checked++;
        }
        const cM5 = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: "my_rig", wbEngine: "mlx", wbQuantId: "mlx5", wbSpec: "none" }), taxonomy, "en");
        const cM4 = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: "my_rig", wbEngine: "mlx", wbQuantId: "mlx4", wbSpec: "none" }), taxonomy, "en");
        if (cM5 && !cM5.engineBlocked && cM5.engineId === "mlx" && cM5.quant.id === "mlx5") {
          const eM5 = stripComments(buildSingleEngineCmd("mlx", r, cM5, null, taxonomy, "en"));
          expect(eM5, `${r.id}/${preset.id} mlx5 uses -5bit`).toContain("-5bit");
          expect(eM5, `${r.id}/${preset.id} mlx5 never -4bit`).not.toContain("-4bit");
          if (cM4 && !cM4.engineBlocked && cM4.engineId === "mlx" && cM4.quant.id === "mlx4") {
            const eM4 = stripComments(buildSingleEngineCmd("mlx", r, cM4, null, taxonomy, "en"));
            expect(eM5, `${r.id}/${preset.id} mlx5 != mlx4`).not.toBe(eM4);
          }
          mlx5Checked++;
        }
      }
    }
    expect(mlxBf16Checked).toBeGreaterThanOrEqual(1690);
    expect(mlx5Checked).toBeGreaterThanOrEqual(1976);
    // Pure-FP32 MLX bf16 conversion guidance + auto-pick regressions (1_5 mac36, 1_86 mac128)
    const mac128Hw = HW_PRESET_BY_ID["mac128"].hw;
    for (const rid of ["1_180", "1_187", "1_214", "1_229"] as const) {
      const cfg = resolveWorkbenchConfig(byId[rid], mac128Hw, mkOv({ wbScenario: "my_rig", wbEngine: "mlx", wbQuantId: "bf16" }), taxonomy, "en")!;
      const cmd = buildSingleEngineCmd("mlx", byId[rid], cfg, null, taxonomy, "en");
      expect(cmd, `FP32 ${rid} local -bf16 path`).toContain("-bf16");
      expect(cmd, `FP32 ${rid} convert guidance`).toMatch(/FP32→BF16|mlx_lm\.convert/i);
    }
    const auto15 = resolveWorkbenchConfig(byId["1_5"], HW_PRESET_BY_ID["mac36"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    if (auto15.engineId === "mlx" && auto15.quant.id === "mlx5") {
      expect(stripComments(buildSingleEngineCmd("mlx", byId["1_5"], auto15, null, taxonomy, "en"))).toContain("-5bit");
    }
    const auto186 = resolveWorkbenchConfig(byId["1_86"], mac128Hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    expect(stripComments(buildSingleEngineCmd(auto186.engineId, byId["1_86"], auto186, null, taxonomy, "en"))).not.toContain("-8bit");

    // 11.: 134 non-LLM/non-Media × 43 presets × 4 scenarios fit/memory/engine/CLI parity
    const nonLlmNonMedia = runnable.filter((r) => !isLlmRole(r.inf.role) && !isMediaRole(r.inf.role));
    expect(nonLlmNonMedia.length).toBe(134);
    for (const r of nonLlmNonMedia) {
      for (const preset of HW_PRESETS) {
        const evNow = evaluateModel(r, preset.hw, taxonomy, "en");
        const scs = buildModelScenarios(r, preset.hw, taxonomy, "en");
        for (const sc of scs) {
          const cfg = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: sc.id }), taxonomy, "en")!;
          expect(cfg.quant.id, `${r.id}/${preset.id}/${sc.id} quantId`).toBe(sc.quantId);
          expect(cfg.quant.bpw, `${r.id}/${preset.id}/${sc.id} bpw`).toBe(sc.bpw);
          expect(Math.abs(cfg.quant.wGb - sc.wGb), `${r.id}/${preset.id}/${sc.id} wGb`).toBeLessThan(1e-6);
          expect(cfg.engineId, `${r.id}/${preset.id}/${sc.id} engineId`).toBe(sc.engineId);
          const qm = buildQuantMatrix(r, preset.hw, mkOv({ wbScenario: sc.id }), taxonomy, { mode: "current", currentCfg: cfg, locale: "en" }, "en");
          const activeRow = qm.find((m) => m.cand.id === cfg.quant.id)!;
          const p = estimatePerformance(r, cfg, taxonomy, "en");
          const simBudget = getHwBudget(cfg.simHw, "en");
          // v18 +: WorkBuf reserved inside usableVram, RAM capped to physical usableRam/0(UMA), and total weight conserved across VRAM+RAM+spill
          expect(p.vramWeightGb + p.vramKvGb + p.vramSpecGb, `${r.id}/${preset.id}/${sc.id} VRAM <= usableVram`).toBeLessThanOrEqual(simBudget.usableVram + 1e-6);
          expect(p.ramOffloadGb, `${r.id}/${preset.id}/${sc.id} RAM <= physical cap`).toBeLessThanOrEqual((simBudget.isUnified ? 0 : simBudget.usableRam) + 1e-6);
          expect(Math.abs(p.vramWeightGb + p.ramOffloadGb + p.ssdSpillGb - cfg.quant.wGb), `${r.id}/${preset.id}/${sc.id} weight split conserved`).toBeLessThan(1e-6);
          if (sc.id === "sweet" || sc.id === "optimal") {
            expect(activeRow.fitStatus, `${r.id}/${preset.id}/${sc.id} Tab2 full fit`).toBe("full");
            expect(p.ramOffloadGb, `${r.id}/${preset.id}/${sc.id} zero RAM offload`).toBe(0);
          } else if (sc.id === "my_rig") {
            expect(activeRow.fitStatus, `${r.id}/${preset.id}/my_rig Tab1==Tab2 fit`).toBe(evNow.status);
            if (preset.hw.plat === "cpu") {
              expect(p.vramWeightGb + p.vramKvGb + p.vramSpecGb, `${r.id}/${preset.id} CPU VRAM==0`).toBe(0);
            }
          }
        }
        // evaluateModel display engine agrees with my_rig quick-copy CLI engine for RAG & Omni
        if (r.inf.role === "rag_embed" || r.inf.role === "rag_rerank" || r.inf.role === "audio_omni") {
          const rigCfg = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
          const rigCmd = buildWorkbenchCommands(r, rigCfg, null, taxonomy, "en")[0];
          if (rigCmd.engineId === "llamacpp") {
            expect(evNow.eng.primary, `${r.id}/${preset.id} summary matches llamacpp`).toMatch(/llama\.cpp/i);
          } else if (rigCmd.engineId === "vllm") {
            expect(evNow.eng.primary, `${r.id}/${preset.id} summary matches vLLM/TEI`).toMatch(/vLLM|TEI/i);
          } else if (rigCmd.engineId === "mlx") {
            expect(evNow.eng.primary, `${r.id}/${preset.id} summary matches MLX`).toMatch(/mlx/i);
          }
        }
      }
    }
    // Reranker 5 models NEVER combine --reranking with --pooling mean; RAG BF16 llamacpp includes GGUF prep note
    for (const rid of ["1_41", "1_43", "1_45", "1_193", "1_207"] as const) {
      for (const preset of HW_PRESETS) {
        for (const sc of ["extreme", "sweet", "my_rig", "optimal"] as const) {
          const cfg = resolveWorkbenchConfig(byId[rid], preset.hw, mkOv({ wbScenario: sc }), taxonomy, "en")!;
          const cmd = buildWorkbenchCommands(byId[rid], cfg, null, taxonomy, "en")[0];
          if (cmd.id === "llamacpp") {
            expect(cmd.code, `${rid}/${preset.id}/${sc} has --reranking`).toContain("--reranking");
            expect(cmd.code, `${rid}/${preset.id}/${sc} no --pooling mean`).not.toContain("--pooling mean");
          }
        }
      }
    }
    //
    // 1): Inspect executable command lines (stripComments) separately from comment hints
    for (const rid of ["1_197", "1_200"] as const) {
      for (const loc of ["ko", "en"] as const) {
        const ragOffCfg = resolveWorkbenchConfig(byId[rid], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, loc)!;
        const ragOffPerf = estimatePerformance(byId[rid], ragOffCfg, taxonomy, loc);
        expect(ragOffPerf.ramOffloadGb).toBeGreaterThan(0.2);
        for (const pArg of [ragOffPerf, null] as const) {
          const cmd = buildWorkbenchCommands(byId[rid], ragOffCfg, pArg, taxonomy, loc)[0];
          const execOnly = stripComments(cmd.code);
          expect(execOnly, `${rid}/${loc}/${pArg ? "perf": "null"} exec uses -ngl auto`).toContain("-ngl auto");
          expect(execOnly, `${rid}/${loc} exec never -ngl 99`).not.toContain("-ngl 99");
          expect(execOnly, `${rid}/${loc} exec never -ngl 32`).not.toContain("-ngl 32");
          expect(execOnly, `${rid}/${loc} exec never pairs -ot with -ngl auto`).not.toContain(" -ot ");
          expect(execOnly, `${rid}/${loc} exec never removed --mmap`).not.toMatch(/(?:^|\s)--(?:no-)?mmap(?:\s|$)/);
        }
      }
    }
    // small positive RAM offload (0 < ramOffloadGb <= 0.2): perf vs null parity and -ngl auto on executable line
    const smallOffCases: Array<{ rid: string; hw: typeof hw5090 }> = [
      { rid: "1_41", hw: { plat: "ada", vram: 4, gpus: 2, ram: 128, ctx: 8192, mode: "balanced" } },
      { rid: "1_192", hw: { plat: "ada", vram: 3, gpus: 3, ram: 128, ctx: 8192, mode: "balanced" } },
    ];
    for (const tc of smallOffCases) {
      const cfgS = resolveWorkbenchConfig(byId[tc.rid], tc.hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
      const perfS = estimatePerformance(byId[tc.rid], cfgS, taxonomy, "en");
      expect(perfS.ramOffloadGb, `${tc.rid} small RAM offload > 0`).toBeGreaterThan(0);
      expect(perfS.ramOffloadGb, `${tc.rid} small RAM offload <= 0.2`).toBeLessThanOrEqual(0.2);
      const cmdWithPerf = buildWorkbenchCommands(byId[tc.rid], cfgS, perfS, taxonomy, "en")[0].code;
      const cmdNullPerf = buildWorkbenchCommands(byId[tc.rid], cfgS, null, taxonomy, "en")[0].code;
      expect(cmdWithPerf, `${tc.rid} perf vs null exact parity`).toBe(cmdNullPerf);
      expect(stripComments(cmdWithPerf), `${tc.rid} exec uses -ngl auto`).toContain("-ngl auto");
      expect(stripComments(cmdWithPerf), `${tc.rid} exec never -ngl 99`).not.toContain("-ngl 99");
    }
    // ultra-low custom VRAM (vram=0, 1, 1.5, 1.7, 1.8): CPU fallback parity (fit, RAM cap, CPU physics, audio 0.6G IEEE-754 boundary)
    const cpu64Hw = { plat: "cpu" as const, vram: 0, gpus: 1, ram: 64, ctx: 8192, mode: "balanced" as const };
    const cpu8Hw = { plat: "cpu" as const, vram: 0, gpus: 1, ram: 8, ctx: 8192, mode: "balanced" as const };
    for (const customVram of [0, 1, 1.5, 1.7]) {
      const lowHw = { plat: "ada" as const, vram: customVram, gpus: 1, ram: 64, ctx: 8192, mode: "balanced" as const };
      const lowBudget = getHwBudget(lowHw, "en");
      for (const r of nonLlmNonMedia) {
        const evLow = evaluateModel(r, lowHw, taxonomy, "en");
        const cfgLow = resolveWorkbenchConfig(r, lowHw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
        const pLow = estimatePerformance(r, cfgLow, taxonomy, "en");
        expect(pLow.vramWeightGb + pLow.vramKvGb + pLow.vramSpecGb, `vram=${customVram} ${r.id} VRAM <= usableVram`).toBeLessThanOrEqual(lowBudget.usableVram + 1e-6);
        expect(pLow.ramOffloadGb, `vram=${customVram} ${r.id} RAM <= usableRam`).toBeLessThanOrEqual(lowBudget.usableRam + 1e-6);
        expect(Math.abs(pLow.vramWeightGb + pLow.ramOffloadGb + pLow.ssdSpillGb - cfgLow.quant.wGb), `vram=${customVram} ${r.id} weight conserved`).toBeLessThan(1e-6);
        // usableVram <= 0.5 <= min workBuf (0.5): clean CPU+RAM fallback across Tab1, Tab2, bar, CLI, and CPU physics
        expect(pLow.vramWeightGb + pLow.vramKvGb, `vram=${customVram} ${r.id} CPU fallback VRAM==0`).toBe(0);
        if (evLow.status === "hybrid") {
          expect(evLow.vramNeed, `vram=${customVram} ${r.id} Tab1 vramNeed==0`).toBe(0);
        }
        const cfgCpuRef = resolveWorkbenchConfig(r, cpu64Hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
        const pCpuRef = estimatePerformance(r, cfgCpuRef, taxonomy, "en");
        if (pLow.kind === "rag" && pCpuRef.kind === "rag") {
          expect(pLow.docsPerSec, `vram=${customVram} ${r.id} RAG speed matches CPU-only`).toBe(pCpuRef.docsPerSec);
        } else if (pLow.kind === "audio" && pCpuRef.kind === "audio") {
          expect(pLow.rtf, `vram=${customVram} ${r.id} Audio RTF matches CPU-only`).toBe(pCpuRef.rtf);
        }
      }
      const ragLowCfg = resolveWorkbenchConfig(byId["1_42"], lowHw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
      const ragLowCmd = buildWorkbenchCommands(byId["1_42"], ragLowCfg, estimatePerformance(byId["1_42"], ragLowCfg, taxonomy, "en"), taxonomy, "en")[0];
      expect(ragLowCmd.id, `vram=${customVram} 1_42 switches to llamacpp CPU`).toBe("llamacpp");
      expect(stripComments(ragLowCmd.code), `vram=${customVram} 1_42 exec uses -ngl 0`).toContain("-ngl 0");
      // tight-RAM parity: CPU fallback must check usableRam (not usableTotal=usableVram+usableRam)
      const tightLowHw = { plat: "ada" as const, vram: customVram, gpus: 1, ram: 8, ctx: 8192, mode: "balanced" as const };
      for (const rid of ["1_194", "1_62"] as const) {
        const evTight = evaluateModel(byId[rid], tightLowHw, taxonomy, "en");
        const evCpuTight = evaluateModel(byId[rid], cpu8Hw, taxonomy, "en");
        expect(evTight.status, `vram=${customVram} ram=8 ${rid} status == CPU-only`).toBe(evCpuTight.status);
        expect(evTight.quantId, `vram=${customVram} ram=8 ${rid} quantId == CPU-only`).toBe(evCpuTight.quantId);
        const qmTight = buildQuantMatrix(byId[rid], tightLowHw, mkOv({ wbScenario: "my_rig" }), taxonomy, { mode: "preset", locale: "en" }, "en");
        const qmCpuTight = buildQuantMatrix(byId[rid], cpu8Hw, mkOv({ wbScenario: "my_rig" }), taxonomy, { mode: "preset", locale: "en" }, "en");
        expect(qmTight.map((x) => x.fitStatus), `vram=${customVram} ram=8 ${rid} Tab2 fits == CPU-only`).toEqual(qmCpuTight.map((x) => x.fitStatus));
      }
    }
    // IEEE-754 decimal headroom boundary parity across all 3 non-LLM workBuf tiers (exact +1e-4 -> CPU; +2e-4 -> GPU)
    const boundaryTiers: Array<{ rid: string; vramTie: number; vramAbove: number }> = [
      { rid: "1_42", vramTie: 1.7001, vramAbove: 1.7002 },
      { rid: "1_86", vramTie: 1.8001, vramAbove: 1.8002 },
      { rid: "1_249", vramTie: 2.0001, vramAbove: 2.0002 },
    ];
    for (const bt of boundaryTiers) {
      const tieHw = { plat: "ada" as const, vram: bt.vramTie, gpus: 1, ram: 64, ctx: 8192, mode: "balanced" as const };
      const aboveHw = { plat: "ada" as const, vram: bt.vramAbove, gpus: 1, ram: 64, ctx: 8192, mode: "balanced" as const };
      const pTie = estimatePerformance(byId[bt.rid], resolveWorkbenchConfig(byId[bt.rid], tieHw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!, taxonomy, "en");
      const pAbove = estimatePerformance(byId[bt.rid], resolveWorkbenchConfig(byId[bt.rid], aboveHw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!, taxonomy, "en");
      expect(pTie.vramWeightGb + pTie.vramKvGb, `${bt.rid} at exact +1e-4 tie (${bt.vramTie}) -> CPU`).toBe(0);
      expect(pAbove.vramKvGb, `${bt.rid} above +1e-4 (${bt.vramAbove}) -> GPU`).toBeGreaterThan(0);
    }
    // CPU-only & CPU-fallback true physical over-memory reports need on ramNeed (vramNeed === 0), while tight-headroom (<1.5G) fits stay hybrid
    for (const overHw of [cpu8Hw, { plat: "ada" as const, vram: 1.7, gpus: 1, ram: 8, ctx: 8192, mode: "balanced" as const }]) {
      const evTight194 = evaluateModel(byId["1_194"], overHw, taxonomy, "en");
      expect(evTight194.status, "1_194 Q4 (2.65G <= 4.0G usableRam) stays runnable tight hybrid").toBe("hybrid");
      const evOver140 = evaluateModel(byId["1_40"], overHw, taxonomy, "en");
      expect(evOver140.status, "1_40 Q4 (5.0G > 4.0G usableRam) is true physical over").toBe("over");
      expect(evOver140.vramNeed, "CPU over vramNeed==0").toBe(0);
      expect(evOver140.ramNeed, "CPU over ramNeed>0").toBeGreaterThan(4.0);
    }
    // parseHashRoute rejects fractional gpus (2.5, 3.5) while preserving valid integer gpus (3)
    expect(parseHashRoute("#/wb/qwen3-reranker-8b?hw=rtx12&gpus=2.5", byId).hwPatch?.gpus, "rejects gpus=2.5").toBe(1);
    expect(parseHashRoute("#/wb/qwen3-reranker-8b?hw=rtx12&gpus=3.5", byId).hwPatch?.gpus, "rejects gpus=3.5").toBe(1);
    expect(parseHashRoute("#/wb/qwen3-reranker-8b?hw=rtx12&gpus=3", byId).hwPatch?.gpus, "preserves integer gpus=3").toBe(3);
    // P2 IEEE-754 boundary: exact 1e-4 boundary must agree between perf and perf=null
    const epsHw = { plat: "ada" as const, vram: 40.2235, gpus: 1, ram: 128, ctx: 8192, mode: "balanced" as const };
    const epsCfg = resolveWorkbenchConfig(byId["1_197"], epsHw, mkOv({ wbScenario: "my_rig", wbQuantId: "q8", wbEngine: "llamacpp" }), taxonomy, "en")!;
    const epsPerf = estimatePerformance(byId["1_197"], epsCfg, taxonomy, "en");
    expect(buildWorkbenchCommands(byId["1_197"], epsCfg, epsPerf, taxonomy, "en")[0].code, "P2 exact 1e-4 boundary perf == null").toBe(
      buildWorkbenchCommands(byId["1_197"], epsCfg, null, taxonomy, "en")[0].code,
    );
    // Mutation-sensitive checks for (a) Tab1 share sum & single-decimal formatting + WorkbenchView usage, (b) manual quant keeps virtual rig fixed
    const wbViewSrc = fs.readFileSync(path.join(APP_ROOT, "src/views/WorkbenchView.tsx"), "utf-8");
    expect(wbViewSrc, "WorkbenchView Tab1 uses fmtVramReq(sc.vramReq)").toContain("fmtVramReq(sc.vramReq)");
    expect(wbViewSrc, "WorkbenchView never double-rounds sc.vramReq.toFixed(0)").not.toContain("sc.vramReq.toFixed(0)");
    const rtx12Hw = HW_PRESET_BY_ID["rtx12"].hw;
    const rtx12Budget = getHwBudget(rtx12Hw, "en");
    const evWemm = evaluateModel(byId["1_197"], rtx12Hw, taxonomy, "en");
    const wemmQ4Need = (byId["1_197"].inf.bf16_eq_gb || 0) * 0.33 + 1.5;
    expect(evWemm.status).toBe("hybrid");
    expect(evWemm.vramNeed, "WeMM hybrid vramNeed <= usableVram").toBeLessThanOrEqual(rtx12Budget.usableVram + 0.05);
    expect(Math.abs(evWemm.vramNeed + evWemm.ramNeed - wemmQ4Need), "WeMM vramNeed + ramNeed == total need (no double counting)").toBeLessThanOrEqual(0.11);
    expect(fmtVramReq(evWemm.vramNeed), "WeMM Tab1 formatted VRAM matches 10.8G (not rounded up to 11G)").toBe("10.8G");
    const ev162 = evaluateModel(byId["1_62"], rtx12Hw, taxonomy, "en");
    expect(fmtVramReq(ev162.vramNeed), "1_62 Tab1 formatted VRAM preserves 4.5G (no double-rounding to 5G)").toBe("4.5G");
    for (const pid of ["mac24", "rtx12"] as const) {
      const baseRig = HW_PRESET_BY_ID[pid].hw;
      const cfgAuto = resolveWorkbenchConfig(byId["1_40"], baseRig, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
      const cfgBf16 = resolveWorkbenchConfig(byId["1_40"], baseRig, mkOv({ wbScenario: "sweet", wbQuantId: "bf16" }), taxonomy, "en")!;
      const cfgQ8 = resolveWorkbenchConfig(byId["1_40"], baseRig, mkOv({ wbScenario: "sweet", wbQuantId: "q8" }), taxonomy, "en")!;
      expect(cfgBf16.simHw.vram, `${pid}/sweet manual BF16 keeps virtual rig vram fixed`).toBe(cfgAuto.simHw.vram);
      expect(cfgBf16.simHw.gpus, `${pid}/sweet manual BF16 keeps virtual rig gpus fixed`).toBe(cfgAuto.simHw.gpus);
      expect(cfgBf16.simHw.ram, `${pid}/sweet manual BF16 keeps virtual rig ram fixed`).toBe(cfgAuto.simHw.ram);
      expect(cfgQ8.simHw.vram, `${pid}/sweet manual Q8 keeps virtual rig vram fixed`).toBe(cfgAuto.simHw.vram);
      const qmBf16 = buildQuantMatrix(byId["1_40"], baseRig, mkOv({ wbScenario: "sweet", wbQuantId: "bf16" }), taxonomy, { mode: "current", currentCfg: cfgBf16, locale: "en" }, "en");
      const bfRow = qmBf16.find((m) => m.cand.id === "bf16")!;
      // 1_40 BF16 (15.15+0.5=15.65G <= 16G usableVram on mac24/sweet, < 1.5G comfort headroom) stays tight hybrid (never expands rig to full)
      expect(bfRow.fitStatus, `${pid}/sweet manual BF16 does not falsely expand rig to full`).toBe("hybrid");
      if (pid === "mac24") {
        expect(bfRow.fitLabel, "1_40 mac24/sweet manual BF16 marks Tight VRAM (<1.5G)").toContain("Tight VRAM");
      }
    }
    const cfg197Mac24SweetBf16 = resolveWorkbenchConfig(byId["1_197"], HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "sweet", wbQuantId: "bf16" }), taxonomy, "en")!;
    const qm197Mac24SweetBf16 = buildQuantMatrix(byId["1_197"], HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "sweet", wbQuantId: "bf16" }), taxonomy, { mode: "current", currentCfg: cfg197Mac24SweetBf16, locale: "en" }, "en");
    expect(qm197Mac24SweetBf16.find((m) => m.cand.id === "bf16")!.fitStatus, "1_197 mac24/sweet manual BF16 true overflow stays over").toBe("over");
    // Zero removed --mmap / --no-mmap flags in llama.cpp commands (LLM + Omni + RAG); accurate -ncmoe CPU direction & --load-mode none tip
    const llmMoeOffCfg = resolveWorkbenchConfig(byId["1_17"], rtx12Hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const llmMoeOffPerf = estimatePerformance(byId["1_17"], llmMoeOffCfg, taxonomy, "en");
    const llmMoeCmd = buildSingleEngineCmd("llamacpp", byId["1_17"], llmMoeOffCfg, llmMoeOffPerf, taxonomy, "en");
    const llmMoeCmdKo = buildSingleEngineCmd("llamacpp", byId["1_17"], llmMoeOffCfg, llmMoeOffPerf, taxonomy, "ko");
    expect(stripComments(llmMoeCmd), "LLM llamacpp exec never --mmap").not.toMatch(/(?:^|\s)--(?:no-)?mmap(?:\s|$)/);
    expect(llmMoeCmd, "LLM llamacpp tip never removed --no-mmap").not.toContain("--no-mmap");
    expect(llmMoeCmd, "LLM llamacpp MoE tip uses --load-mode none & block-indexed CPU offload").toContain("--load-mode none");
    expect(llmMoeCmd, "EN tip states first N blocks (0..N-1, including leading dense blocks) on CPU").toContain("first N blocks (0..N-1, including leading dense blocks) on CPU");
    expect(llmMoeCmd, "EN tip avoids claiming avoids page faults").not.toContain("avoids page faults");
    expect(llmMoeCmdKo, "KO tip states 앞단 0~(N-1)번 블록(앞쪽 Dense 블록 포함)").toContain("앞단 0~(N-1)번 블록(앞쪽 Dense 블록 포함)");
    expect(llmMoeCmdKo, "KO tip never claims --load-mode none speeds up cold load or unconditionally avoids page faults").not.toMatch(/초기 로딩 빠름|페이지 폴트 회피/);
    const omniOffCfg = resolveWorkbenchConfig(byId["1_82"], rtx12Hw, mkOv({ wbScenario: "extreme" }), taxonomy, "en")!;
    const omniOffPerf = estimatePerformance(byId["1_82"], omniOffCfg, taxonomy, "en");
    const omniOffCmd = buildSingleEngineCmd("llamacpp", byId["1_82"], omniOffCfg, omniOffPerf, taxonomy, "en");
    expect(stripComments(omniOffCmd), "Omni llamacpp exec never --mmap").not.toMatch(/(?:^|\s)--(?:no-)?mmap(?:\s|$)/);
    for (const loc of ["ko", "en"] as const) {
      const ragBf16CpuCfg = resolveWorkbenchConfig(byId["1_40"], HW_PRESET_BY_ID["cpu128"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "bf16" }), taxonomy, loc)!;
      const ragBf16CpuCmd = buildWorkbenchCommands(byId["1_40"], ragBf16CpuCfg, null, taxonomy, loc)[0];
      expect(ragBf16CpuCmd.id).toBe("llamacpp");
      const commentLines = ragBf16CpuCmd.code.split("\n").filter((l) => l.trimStart().startsWith("#"));
      expect(
        commentLines.some((l) => /Convert HF checkpoint|동일 정밀도 GGUF로 변환/i.test(l) && /BF16/i.test(l) && /GGUF/i.test(l)),
        `RAG BF16 ${loc} single comment line cites conversion + BF16 + GGUF`,
      ).toBe(true);
    }
    // RAG llamacpp vs vLLM CLI alignment (: zero --task;: original Qwen3/Qwen3-VL reranker classification overrides)
    const ragSweet = resolveWorkbenchConfig(byId["1_40"], hw5090, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
    expect(ragSweet.engineId).toBe("llamacpp");
    expect(ragSweet.quant.id).toBe("q8");
    const ragSweetCmd = buildWorkbenchCommands(byId["1_40"], ragSweet, null, taxonomy, "en")[0];
    expect(ragSweetCmd.engineId).toBe("llamacpp");
    expect(ragSweetCmd.code).toContain("-Q8_0.gguf");
    expect(ragSweetCmd.code).toContain("--embedding");
    expect(stripComments(ragSweetCmd.code)).toContain("-ngl 99");
    expect(ragSweetCmd.code).not.toContain("--dtype float16");
    const ragOpt = resolveWorkbenchConfig(byId["1_40"], hw5090, mkOv({ wbScenario: "optimal" }), taxonomy, "en")!;
    expect(ragOpt.engineId).toBe("vllm");
    const ragOptCmd = buildWorkbenchCommands(byId["1_40"], ragOpt, null, taxonomy, "en")[0];
    expect(ragOptCmd.code).toContain("--dtype float16");
    expect(stripComments(ragOptCmd.code)).toContain("--runner pooling");
    expect(ragOptCmd.code).not.toContain("--task ");
    for (const r of runnable.filter((x) => x.inf.role === "rag_embed" || x.inf.role === "rag_rerank")) {
      const cfgV = resolveWorkbenchConfig(r, hw5090, mkOv({ wbScenario: "optimal", wbEngine: "vllm" }), taxonomy, "en")!;
      const cmdV = buildWorkbenchCommands(r, cfgV, null, taxonomy, "en")[0];
      const execV = stripComments(cmdV.code);
      const vllmLine = execV.split("\n").find((l) => l.trim().startsWith("vllm serve ")) || "";
      expect(vllmLine, `${r.id} vLLM exec line uses --runner pooling`).toContain("--runner pooling");
      expect(cmdV.code, `${r.id} vLLM never --task`).not.toContain("--task ");
      // Count both space-separated and equals-form --hf-overrides flags (rejects duplicates), then parse full JSON payload
      const allHfOverridesCount = [...vllmLine.matchAll(/(?:^|\s)--hf-overrides(?=\s|=|$)/g)].length;
      const ovMatches = [...vllmLine.matchAll(/(?:^|\s)--hf-overrides(?:\s+|=)'(\{[^']+\})'(?=\s|$)/g)];
      if (r.id === "1_41" || r.id === "1_43") {
        expect(allHfOverridesCount, `${r.id} exact --hf-overrides flag count == 1`).toBe(1);
        expect(ovMatches.length, `${r.id} exactly one --hf-overrides JSON pair`).toBe(1);
        expect(JSON.parse(ovMatches[0][1])).toEqual({
          architectures: ["Qwen3ForSequenceClassification"],
          classifier_from_token: ["no", "yes"],
          is_original_qwen3_reranker: true,
        });
      } else if (r.id === "1_193") {
        expect(allHfOverridesCount, `${r.id} exact --hf-overrides flag count == 1`).toBe(1);
        expect(ovMatches.length, `${r.id} exactly one --hf-overrides JSON pair`).toBe(1);
        expect(JSON.parse(ovMatches[0][1])).toEqual({
          architectures: ["Qwen3VLForSequenceClassification"],
          classifier_from_token: ["no", "yes"],
          is_original_qwen3_reranker: true,
        });
      } else {
        expect(allHfOverridesCount, `${r.id} non-Qwen3-reranker --hf-overrides count == 0`).toBe(0);
        expect(ovMatches.length, `${r.id} non-Qwen3-reranker omits --hf-overrides`).toBe(0);
      }
    }
    // Multi-GPU / Multi-Node UMA RAG, RPC safety, per-node sum, tips & offload numeric verification
    const multiGpuCases: Array<{ pid: string; rid: string; expectedFlag: string }> = [
      { pid: "dual64", rid: "1_200", expectedFlag: "--tensor-parallel-size 2" },
      { pid: "quad96", rid: "1_197", expectedFlag: "--tensor-parallel-size 4" },
      { pid: "quad96", rid: "1_200", expectedFlag: "--tensor-parallel-size 4" },
      { pid: "quad5090", rid: "1_197", expectedFlag: "--tensor-parallel-size 4" },
      { pid: "quad5090", rid: "1_200", expectedFlag: "--tensor-parallel-size 4" },
    ];
    for (const mc of multiGpuCases) {
      const evM = evaluateModel(byId[mc.rid], HW_PRESET_BY_ID[mc.pid].hw, taxonomy, "en");
      expect(evM.eng.primary, `${mc.pid}/${mc.rid} summary omits TEI on multi-GPU vLLM`).toBe("vLLM");
      const cfgM = resolveWorkbenchConfig(byId[mc.rid], HW_PRESET_BY_ID[mc.pid].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
      expect(cfgM.engineId, `${mc.pid}/${mc.rid} uses vllm`).toBe("vllm");
      const cmdM = buildWorkbenchCommands(byId[mc.rid], cfgM, estimatePerformance(byId[mc.rid], cfgM, taxonomy, "en"), taxonomy, "en")[0];
      const execM = stripComments(cmdM.code);
      expect(execM, `${mc.pid}/${mc.rid} emits ${mc.expectedFlag}`).toContain(mc.expectedFlag);
      expect(execM, `${mc.pid}/${mc.rid} omits single-GPU TEI router`).not.toContain("text-embeddings-router");
    }
    // NVIDIA UMA cluster (RTX Spark 64G × 2 = 128G total, 53G/node usable, 106G cluster usable): WeMM & Harrier require 2-node Ray + TP=2 + exact util 0.85
    const spark64x2Hw = { plat: "nvidia_uma" as const, vram: 64, gpus: 2, ram: 128, ctx: 32768, mode: "balanced" as const };
    expect(getSingleNodeHwBudget(spark64x2Hw, "en").usableVram, "Spark64x2 single-node usable == 53G").toBe(53);
    expect(getHwBudget(spark64x2Hw, "en").usableVram, "Spark64x2 cluster usable == 53×2 == 106G").toBe(106);
    for (const rid of ["1_197", "1_200"] as const) {
      const evSp = evaluateModel(byId[rid], spark64x2Hw, taxonomy, "en");
      expect(evSp.eng.primary, `Spark64x2 ${rid} summary is vLLM (no TEI)`).toBe("vLLM");
      const cfgSp = resolveWorkbenchConfig(byId[rid], spark64x2Hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
      const cmdSp = buildWorkbenchCommands(byId[rid], cfgSp, estimatePerformance(byId[rid], cfgSp, taxonomy, "en"), taxonomy, "en")[0];
      const execSp = stripComments(cmdSp.code);
      expect(execSp, `Spark64x2 ${rid} emits TP=2`).toContain("--tensor-parallel-size 2");
      expect(execSp, `Spark64x2 ${rid} emits Ray multi-node backend`).toContain("--distributed-executor-backend ray");
      const utilFlags = [...execSp.matchAll(/(?:^|\s)--gpu-memory-utilization(?=\s|=|$)/g)];
      const utilVals = [...execSp.matchAll(/(?:^|\s)--gpu-memory-utilization(?:\s+|=)(\S+)/g)];
      expect(utilFlags.length, `Spark64x2 ${rid} exact --gpu-memory-utilization flag count == 1`).toBe(1);
      expect(utilVals.length, `Spark64x2 ${rid} exact --gpu-memory-utilization value count == 1`).toBe(1);
      expect(utilVals[0][1], `Spark64x2 ${rid} --gpu-memory-utilization == 0.85`).toBe("0.85");
      expect(execSp, `Spark64x2 ${rid} omits single-GPU TEI`).not.toContain("text-embeddings-router");
      expect(cmdSp.code, `Spark64x2 ${rid} never mentions 0.0.0.0`).not.toContain("0.0.0.0");
    }
    // Apple Mac 2, 3, 4 & 8-node clusters emit exact N-1 unique peers on port 50052, official ggml-rpc-server + -DGGML_RPC=ON, and zero 0.0.0.0
    const macClusterCases: Array<{ label: string; hw: typeof hw5090; rid: string; nodes: number }> = [
      { label: "Mac24x2", hw: { plat: "apple", vram: 24, gpus: 2, ram: 48, ctx: 32768, mode: "balanced" }, rid: "1_197", nodes: 2 },
      { label: "Mac36x3", hw: { plat: "apple", vram: 36, gpus: 3, ram: 108, ctx: 32768, mode: "balanced" }, rid: "1_197", nodes: 3 },
      { label: "Mac36x4", hw: { plat: "apple", vram: 36, gpus: 4, ram: 144, ctx: 32768, mode: "balanced" }, rid: "1_197", nodes: 4 },
      { label: "Mac16x8", hw: { plat: "apple", vram: 16, gpus: 8, ram: 128, ctx: 16384, mode: "balanced", macChip: "m5_base", clusterLink: "tb4" }, rid: "1_197", nodes: 8 },
    ];
    for (const mc of macClusterCases) {
      const singleB = getSingleNodeHwBudget(mc.hw, "en");
      const clusterB = getHwBudget(mc.hw, "en");
      expect(clusterB.usableVram, `${mc.label} cluster usable == single×${mc.nodes}`).toBe(singleB.usableVram * mc.nodes);
      const expectedPeers = Array.from({ length: mc.nodes - 1 }, (_, i) => `<peer${i + 1}>:50052`);
      for (const loc of ["ko", "en"] as const) {
        const cfgMc = resolveWorkbenchConfig(byId[mc.rid], mc.hw, mkOv({ wbScenario: "my_rig" }), taxonomy, loc)!;
        const cmdMc = buildWorkbenchCommands(byId[mc.rid], cfgMc, estimatePerformance(byId[mc.rid], cfgMc, taxonomy, loc), taxonomy, loc)[0];
        const execMc = stripComments(cmdMc.code);
        const rpcFlags = [...execMc.matchAll(/(?:^|\s)--rpc(?=\s|=|$)/g)];
        const rpcVals = [...execMc.matchAll(/(?:^|\s)--rpc(?:\s+|=)(\S+)/g)];
        expect(rpcFlags.length, `${mc.label}/${loc} exact --rpc flag count == 1`).toBe(1);
        expect(rpcVals.length, `${mc.label}/${loc} exact --rpc value count == 1`).toBe(1);
        const peers = rpcVals[0][1].split(",");
        expect(peers, `${mc.label}/${loc} exact N-1 peers`).toEqual(expectedPeers);
        expect(new Set(peers).size, `${mc.label}/${loc} unique peer count == ${mc.nodes - 1}`).toBe(mc.nodes - 1);
        expect(cmdMc.code, `${mc.label}/${loc} exact official binary token ggml-rpc-server`).toMatch(/(?:^|[\s'"])ggml-rpc-server(?:\.exe)?(?=\s|$)/);
        expect(cmdMc.code, `${mc.label}/${loc} documents -DGGML_RPC=ON build requirement`).toContain("-DGGML_RPC=ON");
        expect(cmdMc.code, `${mc.label}/${loc} never recommends 0.0.0.0 (including comments)`).not.toContain("0.0.0.0");
      }
    }
    // Single-node fitting RAG on Mac36x3 (1_42 1.2G) stays local (no --rpc)
    const mac36x3Hw = { plat: "apple" as const, vram: 36, gpus: 3, ram: 108, ctx: 32768, mode: "balanced" as const };
    const cfgMac3Small = resolveWorkbenchConfig(byId["1_42"], mac36x3Hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    expect(stripComments(buildWorkbenchCommands(byId["1_42"], cfgMac3Small, null, taxonomy, "en")[0].code), "Mac36x3 small RAG omits --rpc").not.toContain("--rpc");
    // Multi-node UMA per-node sum prevents overestimating cluster budget (Mac 16G×4 -> 9×4=36G -> WeMM Q4; NVIDIA UMA 18G×4 -> 13×4=52G -> Harrier Q8)
    const mac16x4Hw = { plat: "apple" as const, vram: 16, gpus: 4, ram: 64, ctx: 16384, mode: "balanced" as const, macChip: "m5_base" as const, clusterLink: "tb4" as const };
    expect(getSingleNodeHwBudget(mac16x4Hw, "en").usableVram, "Mac16x4 single == 9G").toBe(9);
    expect(getHwBudget(mac16x4Hw, "en").usableVram, "Mac16x4 cluster == 36G (not 47G)").toBe(36);
    const evMac16x4Wemm = evaluateModel(byId["1_197"], mac16x4Hw, taxonomy, "en");
    expect(evMac16x4Wemm.status, "Mac16x4 WeMM fits at Q4").toBe("full");
    expect(evMac16x4Wemm.quantId, "Mac16x4 WeMM demotes Q8(38.5G>36G) to Q4").toBe("q4");
    const nv18x4Hw = { plat: "nvidia_uma" as const, vram: 18, gpus: 4, ram: 72, ctx: 16384, mode: "balanced" as const };
    expect(getSingleNodeHwBudget(nv18x4Hw, "en").usableVram, "NV18x4 single == 13G").toBe(13);
    expect(getHwBudget(nv18x4Hw, "en").usableVram, "NV18x4 cluster == 52G").toBe(52);
    const evNv18x4Harrier = evaluateModel(byId["1_200"], nv18x4Hw, taxonomy, "en");
    expect(evNv18x4Harrier.status, "NV18x4 Harrier fits at Q8").toBe("full");
    expect(evNv18x4Harrier.quantId, "NV18x4 Harrier demotes BF16(54.0G>52G) to Q8").toBe("q8");
    // Distributed Q8/Q4 RAG never claims "single GPU" in either language
    const mac24x2Hw = { plat: "apple" as const, vram: 24, gpus: 2, ram: 48, ctx: 16384, mode: "balanced" as const };
    const mac24x3Hw = { plat: "apple" as const, vram: 24, gpus: 3, ram: 72, ctx: 16384, mode: "balanced" as const };
    for (const loc of ["ko", "en"] as const) {
      const evDistQ4 = evaluateModel(byId["1_197"], mac24x2Hw, taxonomy, loc);
      expect(evDistQ4.quantId, `Mac24x2 WeMM Q4/${loc}`).toBe("q4");
      expect(evDistQ4.tip, `Mac24x2 WeMM Q4/${loc} never says single GPU`).not.toMatch(/단일 GPU|single GPU/i);
      const evDistQ8 = evaluateModel(byId["1_200"], mac24x3Hw, taxonomy, loc);
      expect(evDistQ8.quantId, `Mac24x3 Harrier Q8/${loc}`).toBe("q8");
      expect(evDistQ8.tip, `Mac24x3 Harrier Q8/${loc} never says single GPU`).not.toMatch(/단일 GPU|single GPU/i);
    }
    // Single-node full headroom (1.5G) matches multi-node split check (1_40 BF16 15.15+1.5=16.65 > 16G single -> splits across 2 nodes on Mac 24G×2)
    const ev140Mac24x1 = evaluateModel(byId["1_40"], { ...mac24x2Hw, gpus: 1, ram: 24 }, taxonomy, "en");
    expect(ev140Mac24x1.quantId, "1_40 Mac24x1 cannot fit BF16 -> Q8").toBe("q8");
    const ev140Mac24x2 = evaluateModel(byId["1_40"], mac24x2Hw, taxonomy, "en");
    expect(ev140Mac24x2.quantId, "1_40 Mac24x2 fits BF16 across 2 nodes").toBe("bf16");
    const cfg140Mac24x2 = resolveWorkbenchConfig(byId["1_40"], mac24x2Hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    expect(needsRagMultiNodeSplit(cfg140Mac24x2.quant.wGb, mac24x2Hw, getHwBudget(mac24x2Hw, "en"), byId["1_40"].inf.role, "en"), "1_40 Mac24x2 splits across 2 nodes").toBe(true);
    expect(stripComments(buildWorkbenchCommands(byId["1_40"], cfg140Mac24x2, null, taxonomy, "en")[0].code), "1_40 Mac24x2 emits --rpc <peer1>:50052").toContain("--rpc <peer1>:50052");
    // Non-power-of-two multi-GPU (3 GPUs) uses --pipeline-parallel-size 3
    const threeGpuHw = { plat: "ada" as const, vram: 12, gpus: 3, ram: 128, ctx: 8192, mode: "balanced" as const };
    const cfg3g = resolveWorkbenchConfig(byId["1_41"], threeGpuHw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    expect(stripComments(buildWorkbenchCommands(byId["1_41"], cfg3g, null, taxonomy, "en")[0].code), "3-GPU uses --pipeline-parallel-size 3").toContain("--pipeline-parallel-size 3");
    // RAG RAM offload — exact single --cpu-offload-gb flag & full integer token across 3+ distinct expected values (1, 4, 14)
    const assertExactCpuOffloadGb = (execCmd: string, expectedGb: number, label: string) => {
      const allFlags = [...execCmd.matchAll(/(?:^|\s)--cpu-offload-gb(?=\s|=|$)/g)];
      const valMatches = [...execCmd.matchAll(/(?:^|\s)--cpu-offload-gb(?:\s+|=)(\S+)/g)];
      expect(allFlags.length, `${label} exact --cpu-offload-gb flag count == 1`).toBe(1);
      expect(valMatches.length, `${label} exact --cpu-offload-gb value count == 1`).toBe(1);
      expect(valMatches[0][1], `${label} exact integer token == "${expectedGb}"`).toBe(String(expectedGb));
    };
    const vram2Hw = { plat: "ada" as const, vram: 2, gpus: 1, ram: 128, ctx: 8192, mode: "balanced" as const };
    const ev206Auto = evaluateModel(byId["1_206"], vram2Hw, taxonomy, "en");
    expect(ev206Auto.eng.primaryId, "evaluateModel 1_206/vram=2 selects llamacpp").toBe("llamacpp");
    expect(ev206Auto.eng.primary, "evaluateModel 1_206/vram=2 summary never TEI/vLLM").toMatch(/llama\.cpp/i);
    const cfg206Auto = resolveWorkbenchConfig(byId["1_206"], vram2Hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    expect(cfg206Auto.engineId, "1_206/vram=2 hybrid offload auto-selects llamacpp").toBe("llamacpp");
    expect(stripComments(buildWorkbenchCommands(byId["1_206"], cfg206Auto, null, taxonomy, "en")[0].code)).toContain("-ngl auto");
    const cfg43Vllm = resolveWorkbenchConfig(byId["1_43"], vram2Hw, mkOv({ wbScenario: "my_rig", wbQuantId: "bf16", wbEngine: "vllm" }), taxonomy, "en")!;
    assertExactCpuOffloadGb(stripComments(buildWorkbenchCommands(byId["1_43"], cfg43Vllm, null, taxonomy, "en")[0].code), 1, "1_43/2G");
    const cfg206Vllm = resolveWorkbenchConfig(byId["1_206"], vram2Hw, mkOv({ wbScenario: "my_rig", wbEngine: "vllm" }), taxonomy, "en")!;
    assertExactCpuOffloadGb(stripComments(buildWorkbenchCommands(byId["1_206"], cfg206Vllm, null, taxonomy, "en")[0].code), 4, "1_206/2G");
    // Multi-GPU manual vLLM with RAM offload divides offload per GPU (1_41 16.39G on 6G×2 -> 4; 1_197 71.34G on 12G×3 -> 14)
    const vram6x2Hw = { plat: "ada" as const, vram: 6, gpus: 2, ram: 128, ctx: 8192, mode: "balanced" as const };
    const cfg41Vllm = resolveWorkbenchConfig(byId["1_41"], vram6x2Hw, mkOv({ wbScenario: "my_rig", wbQuantId: "bf16", wbEngine: "vllm" }), taxonomy, "en")!;
    const exec41Vllm = stripComments(buildWorkbenchCommands(byId["1_41"], cfg41Vllm, null, taxonomy, "en")[0].code);
    expect(exec41Vllm).toContain("--tensor-parallel-size 2");
    assertExactCpuOffloadGb(exec41Vllm, 4, "1_41/6G×2");
    const cfg197Vllm3g = resolveWorkbenchConfig(byId["1_197"], threeGpuHw, mkOv({ wbScenario: "my_rig", wbQuantId: "bf16", wbEngine: "vllm" }), taxonomy, "en")!;
    const exec197Vllm3g = stripComments(buildWorkbenchCommands(byId["1_197"], cfg197Vllm3g, null, taxonomy, "en")[0].code);
    expect(exec197Vllm3g).toContain("--pipeline-parallel-size 3");
    assertExactCpuOffloadGb(exec197Vllm3g, 14, "1_197/12G×3");

    // General LLM llama.cpp on multi-node UMA clusters emits exact --rpc <peer1..N-1>:50052 + ggml-rpc-server + -DGGML_RPC=ON & zero 0.0.0.0 when exceeding single-node budget
    const m516x2Hw = { plat: "apple" as const, vram: 16, gpus: 2, ram: 32, ctx: 16384, mode: "balanced" as const, os: "macos" as const, macChip: "m5_base" as const, clusterLink: "tb4" as const };
    const llmRpcCases: Array<{ label: string; rid: string; hw: typeof hw5090; nodes: number; eng?: string | null; expectExe?: boolean }> = [
      { label: "1_9/M5_16x2", rid: "1_9", hw: m516x2Hw, nodes: 2, eng: null, expectExe: false },
      { label: "1_17/Mac192x4", rid: "1_17", hw: { plat: "apple", vram: 192, gpus: 4, ram: 768, ctx: 16384, mode: "balanced", macChip: "m3_ultra_60", clusterLink: "tb5_rdma" }, nodes: 4, eng: null, expectExe: false },
      { label: "1_17/Mac96x8", rid: "1_17", hw: { plat: "apple", vram: 96, gpus: 8, ram: 768, ctx: 16384, mode: "balanced", macChip: "m4_max_40", clusterLink: "tb5_rdma" }, nodes: 8, eng: "llamacpp", expectExe: false },
      { label: "1_21/mac_tb_512", rid: "1_21", hw: HW_PRESET_BY_ID["mac_tb_512"].hw, nodes: 4, eng: "llamacpp", expectExe: false },
      { label: "1_28/dgx_spark_x4", rid: "1_28", hw: HW_PRESET_BY_ID["dgx_spark_x4"].hw, nodes: 4, eng: "llamacpp", expectExe: false },
      { label: "1_314/dgx_spark_x2", rid: "1_314", hw: HW_PRESET_BY_ID["dgx_spark_x2"].hw, nodes: 2, eng: "llamacpp", expectExe: false },
      { label: "1_9/AMD_APU_16x2_Win", rid: "1_9", hw: { plat: "amd_apu", vram: 16, gpus: 2, ram: 32, ctx: 16384, mode: "balanced", os: "windows" }, nodes: 2, eng: "llamacpp", expectExe: true },
      { label: "1_9/AMD_APU_16x2_Linux", rid: "1_9", hw: { plat: "amd_apu", vram: 16, gpus: 2, ram: 32, ctx: 16384, mode: "balanced", os: "linux" }, nodes: 2, eng: "llamacpp", expectExe: false },
      // KV boundary: 1_232 on M5 16G×2 (w=6.57 + mm=1.0 + act=0.865 = 8.435G <= 9G, + 16K FP16 KV 1.0G = 9.435G > 9G -> MUST emit --rpc)
      { label: "1_232/M5_16x2_KV_boundary", rid: "1_232", hw: m516x2Hw, nodes: 2, eng: "llamacpp", expectExe: false },
    ];
    for (const lc of llmRpcCases) {
      const expPeers = Array.from({ length: lc.nodes - 1 }, (_, i) => `<peer${i + 1}>:50052`);
      for (const loc of ["ko", "en"] as const) {
        const cfgL = resolveWorkbenchConfig(byId[lc.rid], lc.hw, mkOv({ wbScenario: "my_rig", wbEngine: lc.eng ?? null, wbPromptLen: null }), taxonomy, loc)!;
        expect(cfgL.engineId, `${lc.label}/${loc} uses llamacpp`).toBe("llamacpp");
        const cmdL = buildWorkbenchCommands(byId[lc.rid], cfgL, estimatePerformance(byId[lc.rid], cfgL, taxonomy, loc), taxonomy, loc)[0];
        const execL = stripComments(cmdL.code);
        const rpcFlags = [...execL.matchAll(/(?:^|\s)--rpc(?=\s|=|$)/g)];
        const rpcVals = [...execL.matchAll(/(?:^|\s)--rpc(?:\s+|=)(\S+)/g)];
        expect(rpcFlags.length, `${lc.label}/${loc} exact --rpc flag count == 1`).toBe(1);
        expect(rpcVals.length, `${lc.label}/${loc} exact --rpc value count == 1`).toBe(1);
        expect(rpcVals[0][1].split(","), `${lc.label}/${loc} exact N-1 peers`).toEqual(expPeers);
        const rpcBinPattern = lc.expectExe
          ? /'ggml-rpc-server\.exe -H <peer-ip> -p 50052'/
          : /'ggml-rpc-server -H <peer-ip> -p 50052'/;
        expect(cmdL.code, `${lc.label}/${loc} peer startup command & port 50052`).toMatch(rpcBinPattern);
        expect(cmdL.code, `${lc.label}/${loc} notes -DGGML_RPC=ON`).toContain("-DGGML_RPC=ON");
        expect(cmdL.code, `${lc.label}/${loc} zero 0.0.0.0`).not.toContain("0.0.0.0");
        expect(execL, `${lc.label}/${loc} zero removed --draft-max`).not.toContain("--draft-max");
      }
    }
    // Single-node fitting small LLM on M5 16G×2 (1_313 ~3G <= 9G single) stays local without --rpc
    const cfgSmallLlm = resolveWorkbenchConfig(byId["1_313"], m516x2Hw, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbPromptLen: null }), taxonomy, "en")!;
    expect(stripComments(buildWorkbenchCommands(byId["1_313"], cfgSmallLlm, null, taxonomy, "en")[0].code), "1_313/M5_16x2 fits single node -> no --rpc").not.toContain("--rpc");

    // llama.cpp v1.2.0 never emits removed --draft-max; uses --spec-draft-n-max for eagle3/mtp and --spec-ngram-simple-size-m for ngram-simple
    const cfgEagle = resolveWorkbenchConfig(byId["1_9"], m516x2Hw, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbSpec: "eagle3", wbPromptLen: null }), taxonomy, "en")!;
    const execEagle = stripComments(buildSingleEngineCmd("llamacpp", byId["1_9"], { ...cfgEagle, specId: "eagle3" }, null, taxonomy, "en"));
    expect(execEagle, "eagle3 zero --draft-max").not.toContain("--draft-max");
    expect(execEagle, "eagle3 uses --spec-draft-n-max 6").toContain("--spec-draft-n-max 6");
    const cfgNgram = resolveWorkbenchConfig(byId["1_9"], m516x2Hw, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbSpec: "ngram", wbPromptLen: null }), taxonomy, "en")!;
    const execNgram = stripComments(buildSingleEngineCmd("llamacpp", byId["1_9"], cfgNgram, null, taxonomy, "en"));
    expect(execNgram, "ngram zero --draft-max").not.toContain("--draft-max");
    expect(execNgram, "ngram uses --spec-type ngram-simple --spec-ngram-simple-size-m 8").toContain("--spec-type ngram-simple --spec-ngram-simple-size-m 8");
    for (const preset of HW_PRESETS) {
      for (const r of allRows) {
        if (!r.inf?.runnable || !isLlmRole(r.inf.role)) continue;
        const cfgR = resolveWorkbenchConfig(r, preset.hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en");
        if (!cfgR || cfgR.engineId !== "llamacpp") continue;
        const cmdR = stripComments(buildWorkbenchCommands(r, cfgR, estimatePerformance(r, cfgR, taxonomy, "en"), taxonomy, "en")[0].code);
        expect(cmdR, `${r.id}/${preset.id} zero --draft-max`).not.toContain("--draft-max");
      }
    }

    // Shared hardware links never inherit stale os/macChip/clusterLink, preserve Linux on custom NVIDIA UMA 64G preset compaction, guard unsanitized os=macos, and App.tsx calls resolveRouteHw & unconditionally clears previewHw/previewLabel
    const appTsxSrc = fs.readFileSync(path.join(APP_ROOT, "src/App.tsx"), "utf-8");
    expect(appTsxSrc, "App.tsx applyHashRoute calls resolveRouteHw(prev, parsed)").toContain("setHw((prev) => resolveRouteHw(prev, parsed))");
    expect(appTsxSrc, "App.tsx never uses legacy hwPatch spread merge").not.toContain("{ ...prev, ...parsed.hwPatch }");
    expect(appTsxSrc, "App.tsx applyHashRoute unconditionally clears previewHw").not.toMatch(/if\s*\(\s*parsed\.view\s*!==\s*"workbench"\s*\)\s*\{\s*setPreviewHw\(null\)/);
    // Catch previewgone / previewlabel removal mutations directly inside applyHashRoute body
    const applyRouteBody = appTsxSrc.match(/const applyHashRoute = useCallback\(([\s\S]*?)\n\s*\},\n\s*\[rowsById/)?.[1] || "";
    expect(applyRouteBody, "applyHashRoute explicitly clears setPreviewHw(null)").toContain("setPreviewHw(null);");
    expect(applyRouteBody, "applyHashRoute explicitly clears setPreviewLabel(null)").toContain("setPreviewLabel(null);");
    // Catch app8 / rec8 / cat8 / no4k / click8 regressions across UI entry points
    expect(appTsxSrc, "App.tsx DEFAULT_WB_OV uses wbPromptLen: null").toMatch(/DEFAULT_WB_OV[\s\S]{0,260}wbPromptLen:\s*null/);
    expect(appTsxSrc, "App.tsx openWorkbench preserves exact null default when promptLen omitted").toMatch(
      /const nextPrompt = opts\?\.promptLen \? Math\.min\(opts\.promptLen,\s*\(r\.inf\.max_ctx_k \|\| 128\) \* 1024\) : null;/,
    );
    const recViewSrc = fs.readFileSync(path.join(APP_ROOT, "src/views/RecommenderView.tsx"), "utf-8");
    expect(recViewSrc, "RecommenderView quick CLI uses wbPromptLen: null").toMatch(/buildQuickModelInfo[\s\S]{0,360}wbPromptLen:\s*null/);
    const catViewSrc = fs.readFileSync(path.join(APP_ROOT, "src/views/CatalogSheetView.tsx"), "utf-8");
    expect(catViewSrc, "CatalogSheetView detailCli uses wbPromptLen: null").toMatch(/detailCli = useMemo[\s\S]{0,360}wbPromptLen:\s*null/);
    expect(wbViewSrc, "WorkbenchView altPromptLen offers scenario.ctx recovery").toMatch(/cfg\.scenario\.ctx > 0 && cfg\.promptLen > cfg\.scenario\.ctx\s*\?\s*cfg\.scenario\.ctx/);
    // Catch cardzero / spillzero / tinyalt / arialabel / what-if copy regressions
    expect(wbViewSrc, "WorkbenchView Tab 1 uses fmtNvmeSpill(sc.nvmeSpillGb)").toContain("fmtNvmeSpill(sc.nvmeSpillGb)");
    expect(wbViewSrc, "WorkbenchView never uses sc.nvmeSpillGb.toFixed(0)").not.toContain("sc.nvmeSpillGb.toFixed(0)");
    expect(wbViewSrc, "WorkbenchView uses fmtSpillDecimal(perf.ssdSpillGb)").toContain("fmtSpillDecimal(perf.ssdSpillGb)");
    expect(wbViewSrc, "WorkbenchView uses fmtSpillDecimal(altPerf.ssdSpillGb)").toContain("fmtSpillDecimal(altPerf.ssdSpillGb)");
    expect(wbViewSrc, "WorkbenchView omits perf.ssdSpillGb.toFixed(1)G").not.toContain("perf.ssdSpillGb.toFixed(1)}G");
    expect(wbViewSrc, "WorkbenchView omits altPerf.ssdSpillGb.toFixed(1)").not.toContain("altPerf.ssdSpillGb.toFixed(1)");
    expect(wbViewSrc, "WorkbenchView distinguishes cut vs change input copy").toContain('altPromptLen < cfg.promptLen\n                            ? "What if you cut input?"\n                            : "What if you change 1 setting?"');
    const memBarSrc = fs.readFileSync(path.join(APP_ROOT, "src/components/MemoryStackBar.tsx"), "utf-8");
    expect(memBarSrc, "MemoryStackBar uses fmtSpillDecimal(s.gb)").toContain("fmtSpillDecimal(s.gb)");
    expect(memBarSrc, 'MemoryStackBar aria-label uses fmtSpillDecimal(s.gb, "GB")').toContain('fmtSpillDecimal(s.gb, "GB")');
    expect(memBarSrc, "MemoryStackBar omits s.gb.toFixed(1)").not.toContain("s.gb.toFixed(1)");
    expect(memBarSrc, "MemoryStackBar retains sub-0.01G ssd/ram segments (>1e-4)").toContain('s.key === "ssd" || s.key === "ram" ? s.gb > 1e-4 : s.gb > 0.01');
    const ctxChartSrc = fs.readFileSync(path.join(APP_ROOT, "src/components/ContextCurveChart.tsx"), "utf-8");
    expect(ctxChartSrc, "ContextCurveChart checks fitsFullVram === false for dotColor").toContain("fitsFullVram === false");
    expect(ctxChartSrc, "ContextCurveChart tooltip shows positive NVMe spill with fmtSpillDecimal").toContain("p.ssdSpillGb > 0 ? ` + NVMe ${fmtSpillDecimal(p.ssdSpillGb)}`");
    const linkNvUma = parseHashRoute("#/wb/tencent-wemm-embedding-omni-35b-a3b?sub=options&eng=llamacpp&plat=nvidia_uma&vram=64&gpus=2&ram=128&ctx=32768&mode=balanced", byId);
    const hwNvUma = resolveRouteHw(m516x2Hw, linkNvUma);
    expect(hwNvUma.os, "NV UMA custom link clears stale macos").toBeUndefined();
    expect(hwNvUma.macChip, "NV UMA custom link clears stale macChip").toBeUndefined();
    expect(hwNvUma.clusterLink, "NV UMA custom link clears stale clusterLink").toBeUndefined();
    expect(getEffectiveOs(hwNvUma), "NV UMA custom link effective OS is linux").toBe("linux");
    expect(buildHashRoute({ view: "workbench", wbSlug: "tencent-wemm-embedding-omni-35b-a3b", hw: hwNvUma }), "NV UMA re-serialized URL omits os=macos").not.toContain("os=macos");
    // Direct buildHashRoute with unsanitized os="macos" on custom non-Apple and all non-Apple presets never emits os=macos
    expect(
      buildHashRoute({ view: "workbench", wbSlug: "tencent-wemm-embedding-omni-35b-a3b", hw: { ...hwNvUma, os: "macos" } }),
      "unsanitized custom non-Apple os=macos blocked in buildHashRoute",
    ).not.toContain("os=macos");
    for (const preset of HW_PRESETS) {
      if (preset.hw.plat === "apple") continue;
      expect(
        buildHashRoute({ view: "rec", hw: { ...preset.hw, os: "macos" } }),
        `unsanitized preset ${preset.id} os=macos blocked in buildHashRoute`,
      ).not.toContain("os=macos");
    }
    // Custom NVIDIA UMA 64G×1 (default OS Linux) compacted to rtx_spark64 preserves os=linux across share round-trip
    const customNvUma64 = { plat: "nvidia_uma" as const, vram: 64, gpus: 1, ram: 64, ctx: 32768, mode: "balanced" as const };
    expect(getEffectiveOs(customNvUma64), "custom NV UMA 64G defaults to linux").toBe("linux");
    expect(activePresetId(customNvUma64), "custom NV UMA 64G compacts to rtx_spark64").toBe("rtx_spark64");
    const sharedNvUma64 = buildHashRoute({ view: "rec", hw: customNvUma64 });
    expect(sharedNvUma64, "compacted rtx_spark64 preserves explicit os=linux").toContain("os=linux");
    const restoredNvUma64 = resolveRouteHw(HW_PRESET_BY_ID["rtx24"].hw, parseHashRoute(sharedNvUma64, byId));
    expect(getEffectiveOs(restoredNvUma64), "round-trip custom NV UMA 64G remains linux").toBe("linux");
    const cfg15Before = resolveWorkbenchConfig(byId["1_15"], customNvUma64, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbPromptLen: null }), taxonomy, "en")!;
    const cfg15After = resolveWorkbenchConfig(byId["1_15"], restoredNvUma64, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbPromptLen: null }), taxonomy, "en")!;
    const cmd15Before = stripComments(buildWorkbenchCommands(byId["1_15"], cfg15Before, estimatePerformance(byId["1_15"], cfg15Before, taxonomy, "en"), taxonomy, "en")[0].code);
    const cmd15After = stripComments(buildWorkbenchCommands(byId["1_15"], cfg15After, estimatePerformance(byId["1_15"], cfg15After, taxonomy, "en"), taxonomy, "en")[0].code);
    expect(cmd15After, "1_15 CLI exec line identical after share round-trip").toBe(cmd15Before);
    expect(cmd15After, "1_15 Linux CLI omits.exe").not.toContain(".exe");
    const cfgNvUmaCmd = resolveWorkbenchConfig(byId["1_197"], hwNvUma, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbPromptLen: null }), taxonomy, "en")!;
    const nvUmaCode = buildWorkbenchCommands(byId["1_197"], cfgNvUmaCmd, null, taxonomy, "en")[0].code;
    expect(nvUmaCode, "NV UMA Linux omits.exe").not.toContain(".exe");
    expect(nvUmaCode, "NV UMA Linux uses ggml-rpc-server").toContain("ggml-rpc-server");
    const hwDgx4 = resolveRouteHw(m516x2Hw, parseHashRoute("#/wb/qwen3-coder-480b-a35b-instruct?sub=options&hw=dgx_spark_x4", byId));
    expect(activePresetId(hwDgx4), "dgx_spark_x4 preset identity preserved over saved Mac").toBe("dgx_spark_x4");
    expect(getEffectiveOs(hwDgx4), "dgx_spark_x4 effective OS is linux").toBe("linux");
    const hwMac512 = resolveRouteHw(m516x2Hw, parseHashRoute("#/wb/mistral-large-4-1t-a52b?sub=options&hw=mac_tb_512", byId));
    expect(activePresetId(hwMac512), "mac_tb_512 preset identity preserved over saved M5").toBe("mac_tb_512");
    expect(hwMac512.macChip, "mac_tb_512 clears stale m5_base").toBeUndefined();
    expect(hwMac512.clusterLink, "mac_tb_512 clears stale tb4").toBeUndefined();
    // Explicit OS override, omitted-HW link, and partial ctx override behave cleanly
    const hwNvWin = resolveRouteHw(m516x2Hw, parseHashRoute("#/wb/tencent-wemm-embedding-omni-35b-a3b?plat=nvidia_uma&vram=64&gpus=2&ram=128&os=windows", byId));
    expect(getEffectiveOs(hwNvWin), "explicit os=windows honored").toBe("windows");
    const hwOmitted = resolveRouteHw(m516x2Hw, parseHashRoute("#/wb/qwen3-coder-30b-a3b-instruct?sub=options", byId));
    expect(hwOmitted.macChip, "omitted HW link keeps saved Mac").toBe("m5_base");
    const hwPartialCtx = resolveRouteHw(m516x2Hw, parseHashRoute("#/rec?ctx=65536", byId));
    expect(hwPartialCtx.macChip, "partial ctx-only link keeps saved Mac").toBe("m5_base");
    expect(hwPartialCtx.ctx, "partial ctx-only link updates ctx").toBe(65536);
    // All 43 presets restore identically over a saved Mac M5 session
    for (const preset of HW_PRESETS) {
      const route = buildHashRoute({ view: "rec", hw: preset.hw });
      const restored = resolveRouteHw(m516x2Hw, parseHashRoute(route, byId));
      expect(getEffectiveOs(restored), `preset ${preset.id} OS parity over saved M5`).toBe(getEffectiveOs(preset.hw));
      expect(activePresetId(restored), `preset ${preset.id} activePresetId parity over saved M5`).toBe(preset.id);
      expect(buildHashRoute({ view: "rec", hw: restored }), `preset ${preset.id} URL parity over saved M5`).toBe(route);
    }

    // Tab 1 LLM my_rig Requires displays actual model VRAM/RAM/NVMe requirement in both KO/EN, separates over-spec RAM vs NVMe, and never rounds positive NVMe spill down to 0G
    for (const loc of ["ko", "en"] as const) {
      for (const rigHw of [m516x2Hw, hw5090, HW_PRESET_BY_ID["dgx_spark_x4"].hw]) {
        const ev19 = evaluateModel(byId["1_9"], rigHw, taxonomy, loc);
        const sc19 = buildModelScenarios(byId["1_9"], rigHw, taxonomy, loc).find((s) => s.id === "my_rig")!;
        const ev313 = evaluateModel(byId["1_313"], rigHw, taxonomy, loc);
        const sc313 = buildModelScenarios(byId["1_313"], rigHw, taxonomy, loc).find((s) => s.id === "my_rig")!;
        expect(sc19.vramReq, `${loc} 1_9 vramReq matches evaluateModel on ${rigHw.plat}×${rigHw.gpus}`).toBe(Number(ev19.vramNeed.toFixed(1)));
        expect(sc19.ramReq, `${loc} 1_9 ramReq matches evaluateModel on ${rigHw.plat}×${rigHw.gpus}`).toBe(Number(ev19.ramNeed.toFixed(1)));
        expect(sc313.vramReq, `${loc} 1_313 vramReq matches evaluateModel on ${rigHw.plat}×${rigHw.gpus}`).toBe(Number(ev313.vramNeed.toFixed(1)));
        expect(sc313.ramReq, `${loc} 1_313 ramReq matches evaluateModel on ${rigHw.plat}×${rigHw.gpus}`).toBe(Number(ev313.ramNeed.toFixed(1)));
        expect(sc19.vramReq, `${loc} 1_9 requires strictly more VRAM than 1_313`).toBeGreaterThan(sc313.vramReq);
      }
      // positive RAM (hybrid/CPU-only): 1_9 on cpu128
      const cpu128 = HW_PRESET_BY_ID["cpu128"].hw;
      const ev19Cpu = evaluateModel(byId["1_9"], cpu128, taxonomy, loc);
      const sc19Cpu = buildModelScenarios(byId["1_9"], cpu128, taxonomy, loc).find((s) => s.id === "my_rig")!;
      expect(sc19Cpu.vramReq, `${loc} 1_9/cpu128 VRAM==0`).toBe(0);
      expect(sc19Cpu.ramReq, `${loc} 1_9/cpu128 positive RAM matches evaluateModel`).toBe(Number(ev19Cpu.ramNeed.toFixed(1)));
      expect(sc19Cpu.ramReq, `${loc} 1_9/cpu128 RAM > 30G`).toBeGreaterThan(30);
      // over-spec RAM placement & NVMe separation: 1_17 on rtx12 (aligned with DISCRETE_RAM_WORKBUF_GB = 1.0)
      const rtx12 = HW_PRESET_BY_ID["rtx12"].hw;
      const sc117Rtx12 = buildModelScenarios(byId["1_17"], rtx12, taxonomy, loc).find((s) => s.id === "my_rig")!;
      const b12 = getHwBudget(rtx12, loc);
      expect(sc117Rtx12.vramReq, `${loc} 1_17/rtx12 vramReq == usableVram`).toBe(Number(b12.usableVram.toFixed(1)));
      expect(sc117Rtx12.ramReq, `${loc} 1_17/rtx12 ramReq == getLlmUsableRamGb (NVMe excluded)`).toBe(Number(getLlmUsableRamGb(b12).toFixed(1)));
      expect(sc117Rtx12.nvmeSpillGb, `${loc} 1_17/rtx12 positive NVMe spill`).toBeGreaterThan(300);
      expect(fmtNvmeSpill(sc117Rtx12.nvmeSpillGb), `${loc} 1_17/rtx12 >=10G NVMe formatted as integer G`).toMatch(/^\d+G$/);
      // sub-0.5G positive NVMe spill: 1_33 on rtx_spark64 (never 0G) & fmtNvmeSpill / fmtSpillDecimal sub-0.05G -> <0.1G
      const sc33Spark = buildModelScenarios(byId["1_33"], HW_PRESET_BY_ID["rtx_spark64"].hw, taxonomy, loc).find((s) => s.id === "my_rig")!;
      expect(sc33Spark.nvmeSpillGb, `${loc} 1_33/rtx_spark64 positive sub-0.5G spill`).toBeGreaterThan(0);
      expect(sc33Spark.nvmeSpillGb, `${loc} 1_33/rtx_spark64 < 0.5G`).toBeLessThan(0.5);
      const expected33Label = fmtNvmeSpill(sc33Spark.nvmeSpillGb);
      expect(expected33Label, `${loc} 1_33/rtx_spark64 non-zero formatted spill`).not.toBe("0G");
      expect(sc33Spark.warn, `${loc} 1_33/rtx_spark64 warn shows ${expected33Label}`).toContain(expected33Label);
      expect(sc33Spark.warn, `${loc} 1_33/rtx_spark64 warn never says 0G`).not.toMatch(/by 0G|0G 초과/);
    }
    expect(fmtNvmeSpill(0.16332), "0.163G -> 0.2G").toBe("0.2G");
    expect(fmtNvmeSpill(0.0365), "0.0365G -> <0.1G").toBe("<0.1G");
    expect(fmtSpillDecimal(0.0365, " GB"), "0.0365 GB -> <0.1 GB").toBe("<0.1 GB");

    // Default speculative decoding VRAM cost included in single-node RPC check, full-resident specDefault gate, & 1-node perf/CLI
    const cfg209M5x2 = resolveWorkbenchConfig(byId["1_209"], m516x2Hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
    expect(cfg209M5x2.specId, "1_209/M5_16x2 keeps default mtp (fits 18G cluster)").toBe("mtp");
    const perf209M5x2 = estimatePerformance(byId["1_209"], cfg209M5x2, taxonomy, "en");
    const exec209M5x2 = stripComments(buildWorkbenchCommands(byId["1_209"], cfg209M5x2, perf209M5x2, taxonomy, "en")[0].code);
    expect(exec209M5x2, "1_209/M5_16x2 with MTP emits --rpc <peer1>:50052").toContain("--rpc <peer1>:50052");
    expect(perf209M5x2.kind === "llm" && perf209M5x2.ssdSpillGb, "1_209/M5_16x2 zero NVMe spill").toBe(0);
    // Single-node M5 16G with explicit BF16 + FP16 KV + MTP must account vramSpecGb=0.8, ssdSpillGb>0.4, and -ngl 32
    const m516x1Hw = { ...m516x2Hw, gpus: 1, ram: 16, clusterLink: undefined };
    const cfg209M5x1Mtp = resolveWorkbenchConfig(byId["1_209"], m516x1Hw, mkOv({ wbScenario: "my_rig", wbQuantId: "bf16", wbKv: "FP16", wbSpec: "mtp", wbPromptLen: 8192 }), taxonomy, "en")!;
    const perf209M5x1Mtp = estimatePerformance(byId["1_209"], cfg209M5x1Mtp, taxonomy, "en");
    expect(perf209M5x1Mtp.kind === "llm" && perf209M5x1Mtp.vramSpecGb, "1_209/M5_16x1 explicit MTP vramSpecGb==0.8").toBe(0.8);
    expect(perf209M5x1Mtp.kind === "llm" && perf209M5x1Mtp.ssdSpillGb, "1_209/M5_16x1 explicit MTP overflows >0.4G").toBeGreaterThan(0.4);
    expect(stripComments(buildWorkbenchCommands(byId["1_209"], cfg209M5x1Mtp, perf209M5x1Mtp, taxonomy, "en")[0].code), "1_209/M5_16x1 explicit MTP emits -ngl 32").toContain("-ngl 32");
    const cfg209NoSpec = resolveWorkbenchConfig(byId["1_209"], m516x2Hw, mkOv({ wbScenario: "my_rig", wbSpec: "none", wbPromptLen: null }), taxonomy, "en")!;
    const perf209NoSpec = estimatePerformance(byId["1_209"], cfg209NoSpec, taxonomy, "en");
    expect(stripComments(buildWorkbenchCommands(byId["1_209"], cfg209NoSpec, perf209NoSpec, taxonomy, "en")[0].code), "1_209/M5_16x2 spec=none fits 1 node locally").not.toContain("--rpc");
    expect(perf209NoSpec.kind === "llm" && perf209NoSpec.ssdSpillGb, "1_209/M5_16x2 spec=none zero NVMe spill on 1 node").toBe(0);
    const m516x4Hw = { ...m516x2Hw, gpus: 4, ram: 64 };
    const cfg151M5x4 = resolveWorkbenchConfig(byId["1_151"], m516x4Hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
    expect(cfg151M5x4.specId, "1_151/M5_16x4 drops MTP to none so 35.8G full-resident never overflows 36G").toBe("none");
    const perf151M5x4 = estimatePerformance(byId["1_151"], cfg151M5x4, taxonomy, "en");
    expect(perf151M5x4.kind === "llm" && perf151M5x4.ssdSpillGb, "1_151/M5_16x4 zero NVMe spill").toBe(0);
    expect(stripComments(buildWorkbenchCommands(byId["1_151"], cfg151M5x4, perf151M5x4, taxonomy, "en")[0].code), "1_151/M5_16x4 zero -ot offload").not.toContain("-ot");

    // 4K-clamped full-resident models, Tab 2 Active Config parity, Tab 3 Last Full VRAM cliff, and sub-0.05G Markdown NVMe formatting
    const cfg223Mac24 = resolveWorkbenchConfig(byId["1_223"], HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
    expect(cfg223Mac24.promptLen, "1_223/mac24 default promptLen == 4096").toBe(4096);
    expect(cfg223Mac24.ctx, "1_223/mac24 default ctx == 4096").toBe(4096);
    const perf223Def = estimatePerformance(byId["1_223"], cfg223Mac24, taxonomy, "en");
    expect(perf223Def.kind === "llm" && perf223Def.ssdSpillGb, "1_223/mac24 default 4K zero spill").toBe(0);
    expect(stripComments(buildWorkbenchCommands(byId["1_223"], cfg223Mac24, perf223Def, taxonomy, "en")[0].code), "1_223/mac24 default CLI --ctx-size 4096").toContain("--ctx-size 4096");
    // Tab 3 context curve lastFullVram picks 4K (4096) with zero spill, never spilling 8K
    const cliffs223 = detectContextCliffs(buildContextCurve(byId["1_223"], cfg223Mac24, taxonomy, "en"));
    expect(cliffs223.lastFullVram?.promptLen, "1_223/mac24 lastFullVram == 4096").toBe(4096);
    const cfg223Exp8k = resolveWorkbenchConfig(byId["1_223"], HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "my_rig", wbPromptLen: 8192 }), taxonomy, "en")!;
    expect(cfg223Exp8k.ctx, "1_223/mac24 explicit plen=8192 expands ctx to 8192").toBe(8192);
    const perf223Exp8k = estimatePerformance(byId["1_223"], cfg223Exp8k, taxonomy, "en");
    expect(perf223Exp8k.kind === "llm" && perf223Exp8k.ssdSpillGb, "1_223/mac24 explicit 8K detects positive memory overflow").toBeGreaterThan(0);
    expect(perf223Exp8k.bottleneck.cls, "1_223/mac24 explicit 8K warns instead of claiming Full Resident").toBe("b-warn");
    expect(buildHashRoute({ view: "workbench", wbSlug: byId["1_223"].slug, hw: HW_PRESET_BY_ID["mac24"].hw, wbOverrides: { wbPromptLen: 8192 } }), "explicit plen=8192 preserved in URL").toContain("plen=8192");
    // Tab 2 Active Config never marks spilling rows as green full-resident
    const mat223Exp8k = buildQuantMatrix(byId["1_223"], HW_PRESET_BY_ID["mac24"].hw, { wbPromptLen: 8192 }, taxonomy, { mode: "current", currentCfg: cfg223Exp8k, locale: "en" }, "en");
    expect(mat223Exp8k.find((m) => m.cand.id === cfg223Exp8k.quant.id)?.fitStatus, "1_223/mac24 8K Q3 row is NOT full").not.toBe("full");
    const mat209Mtp = buildQuantMatrix(byId["1_209"], m516x1Hw, { wbPromptLen: 8192 }, taxonomy, { mode: "current", currentCfg: cfg209M5x1Mtp, locale: "en" }, "en");
    expect(mat209Mtp.find((m) => m.cand.id === "bf16")?.fitStatus, "1_209/M5x1 MTP BF16 row is NOT full").not.toBe("full");
    const cfg151MtpMan = resolveWorkbenchConfig(byId["1_151"], m516x4Hw, mkOv({ wbScenario: "my_rig", wbSpec: "mtp", wbPromptLen: null }), taxonomy, "en")!;
    const mat151Man = buildQuantMatrix(byId["1_151"], m516x4Hw, {}, taxonomy, { mode: "current", currentCfg: cfg151MtpMan, locale: "en" }, "en");
    expect(mat151Man.find((m) => m.cand.id === cfg151MtpMan.quant.id)?.fitStatus, "1_151/M5x4 manual MTP row is NOT full").not.toBe("full");
    const mat151Auto = buildQuantMatrix(byId["1_151"], m516x4Hw, {}, taxonomy, { mode: "current", currentCfg: cfg151M5x4, locale: "en" }, "en");
    expect(mat151Auto.find((m) => m.cand.id === cfg151M5x4.quant.id)?.fitStatus, "1_151/M5x4 auto OFF row IS full").toBe("full");

    const cfg157M5x2 = resolveWorkbenchConfig(byId["1_157"], m516x2Hw, mkOv({ wbScenario: "my_rig", wbSpec: "none", wbPromptLen: null }), taxonomy, "en")!;
    expect(cfg157M5x2.ctx, "1_157/M5_16x2 default ctx == 4096").toBe(4096);
    expect(stripComments(buildWorkbenchCommands(byId["1_157"], cfg157M5x2, estimatePerformance(byId["1_157"], cfg157M5x2, taxonomy, "en"), taxonomy, "en")[0].code), "1_157/M5_16x2 default CLI --ctx-size 4096").toContain("--ctx-size 4096");
    expect(detectContextCliffs(buildContextCurve(byId["1_157"], cfg157M5x2, taxonomy, "en")).lastFullVram?.promptLen, "1_157/M5_16x2 lastFullVram == 4096").toBe(4096);
    // 1_157 M5_16x2 explicit 8K (0.0365G spill) Markdown displays NVMe <0.1 GB, never NVMe 0.0 GB
    const cfg157Exp8k = resolveWorkbenchConfig(byId["1_157"], m516x2Hw, mkOv({ wbScenario: "my_rig", wbSpec: "none", wbPromptLen: 8192 }), taxonomy, "en")!;
    const perf157Exp8k = estimatePerformance(byId["1_157"], cfg157Exp8k, taxonomy, "en");
    const md157Exp8k = buildWorkbenchLlmMd({ row: byId["1_157"], hw: m516x2Hw, cfg: cfg157Exp8k, perf: perf157Exp8k, cmd: null, taxonomy, locale: "en" });
    expect(md157Exp8k, "1_157/M5x2 8K Markdown shows NVMe <0.1 GB").toContain("NVMe <0.1 GB");
    expect(md157Exp8k, "1_157/M5x2 8K Markdown never shows NVMe 0.0 GB").not.toContain("NVMe 0.0 GB");

    // Local single-node llama.cpp runs on multi-node UMA clusters never multiply throughput by idle nodes and drop false RPC engine label in BOTH KO & EN
    const m5NodeCounts = [1, 2, 4, 8] as const;
    for (const loc of ["ko", "en"] as const) {
      const m5Perfs = m5NodeCounts.map((n) => {
        const h = { ...m516x2Hw, gpus: n, ram: 16 * n, ...(n === 1 ? { clusterLink: undefined } : {}) };
        const c = resolveWorkbenchConfig(byId["1_313"], h, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbSpec: "none", wbPromptLen: null }), taxonomy, loc)!;
        const p = estimatePerformance(byId["1_313"], c, taxonomy, loc);
        const ev = evaluateModel(byId["1_313"], h, taxonomy, loc);
        const cmd = stripComments(buildWorkbenchCommands(byId["1_313"], c, p, taxonomy, loc)[0].code);
        return { n, p, ev, cmd };
      });
      const base1 = m5Perfs[0];
      expect(base1.p.kind).toBe("llm");
      for (const item of m5Perfs) {
        expect(item.cmd, `${loc} 1_313 M5×${item.n} exec line identical to 1-node`).toBe(base1.cmd);
        expect(item.ev.eng.primary, `${loc} 1_313 M5×${item.n} primary engine omits RPC`).toBe("llama.cpp (Metal)");
        if (base1.p.kind === "llm" && item.p.kind === "llm") {
          expect(item.p.decodeTps, `${loc} 1_313 M5×${item.n} decodeTps == 1-node`).toBeCloseTo(base1.p.decodeTps, 6);
          expect(item.p.prefillTps, `${loc} 1_313 M5×${item.n} prefillTps == 1-node`).toBeCloseTo(base1.p.prefillTps, 6);
        }
      }
      expect(evaluateModel(byId["1_9"], m516x2Hw, taxonomy, loc).eng.primary, `${loc} 1_9/M5_16x2 keeps RPC label`).toContain("RPC");
      expect(evaluateModel(byId["1_313"], HW_PRESET_BY_ID["dgx_spark_x4"].hw, taxonomy, loc).eng.primary, `${loc} 1_313/dgx_spark_x4 omits RPC`).not.toContain("RPC");
      const amdApu16x2 = { plat: "amd_apu" as const, vram: 16, gpus: 2, ram: 32, ctx: 16384, mode: "balanced" as const, os: "linux" as const };
      expect(evaluateModel(byId["1_313"], amdApu16x2, taxonomy, loc).eng.primary, `${loc} 1_313/AMD_APU_16x2 omits RPC`).not.toContain("RPC");
      expect(evaluateModel(byId["1_162"], amdApu16x2, taxonomy, loc).eng.primary, `${loc} 1_162/AMD_APU_16x2 keeps RPC`).toContain("RPC");
      // Catch apubad mutation on an actual local llama.cpp AMD APU sample (1_184 @ 32K)
      const amdApu16x2_32k = { ...amdApu16x2, ctx: 32768 };
      const ev184Apu = evaluateModel(byId["1_184"], amdApu16x2_32k, taxonomy, loc);
      expect(ev184Apu.eng.primaryId, `${loc} 1_184/AMD_APU_16x2_32K picks llamacpp`).toBe("llamacpp");
      expect(ev184Apu.eng.primary, `${loc} 1_184/AMD_APU_16x2_32K local llamacpp omits RPC`).not.toContain("RPC");
    }

    // regression guards
    // Preset quant matrix respects bestEng supported KV types (vLLM/TensorFold never assume unsupported Q4 KV)
    const qm230Preset = buildQuantMatrix(byId["1_230"], HW_PRESET_BY_ID["rtx24"].hw, {}, taxonomy, { mode: "preset", locale: "en" }, "en");
    const nvfp4Row230 = qm230Preset.find((m) => m.cand.id === "nvfp4")!;
    expect(nvfp4Row230.fitStatus, "1_230/rtx24 NVFP4 preset mode is NOT full (vLLM has no Q4 KV)").not.toBe("full");
    expect(nvfp4Row230.ctxCap?.maxQ4K, "vLLM masks unsupported maxQ4K to 0").toBe(0);
    const qm1Mac36Preset = buildQuantMatrix(byId["1_1"], HW_PRESET_BY_ID["mac36"].hw, {}, taxonomy, { mode: "preset", locale: "en" }, "en");
    expect(qm1Mac36Preset.find((m) => m.cand.id === "exl5")?.fitStatus, "1_1/mac36 EXL5 preset mode is NOT full").not.toBe("full");
    // Quant matrix ctxCap deducts active spec decoder VRAM
    const cfg157Mac96 = resolveWorkbenchConfig(byId["1_157"], HW_PRESET_BY_ID["mac96"].hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
    const qm157Mac96 = buildQuantMatrix(byId["1_157"], HW_PRESET_BY_ID["mac96"].hw, {}, taxonomy, { mode: "current", currentCfg: cfg157Mac96, locale: "en" }, "en");
    const bf16Row157 = qm157Mac96.find((m) => m.cand.id === cfg157Mac96.quant.id)!;
    expect(bf16Row157.ctxCap?.maxQ8K, "1_157/mac96 BF16+DFlash2 maxQ8K <= 68K").toBeLessThanOrEqual(68);
    const p157AtCap = estimatePerformance(byId["1_157"], { ...cfg157Mac96, promptLen: (bf16Row157.ctxCap?.maxQ8K || 4) * 1024, ctx: Math.max(cfg157Mac96.ctx, (bf16Row157.ctxCap?.maxQ8K || 4) * 1024) }, taxonomy, "en");
    expect(p157AtCap.kind === "llm" && p157AtCap.ssdSpillGb, "1_157/mac96 filling advertised maxQ8K has SSD==0").toBeLessThanOrEqual(1e-4);
    // Minor RAM offload (1e-4 < RAM <= 0.2G) never claims Full VRAM or emits -ngl 99
    const cfg3Rtx12Q8 = resolveWorkbenchConfig(byId["1_3"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "q8", wbPromptLen: null }), taxonomy, "en")!;
    const perf3Rtx12Q8 = estimatePerformance(byId["1_3"], cfg3Rtx12Q8, taxonomy, "en");
    expect(perf3Rtx12Q8.kind === "llm" && perf3Rtx12Q8.ramOffloadGb, "1_3/rtx12 Q8 minor RAM offload > 1e-4").toBeGreaterThan(1e-4);
    expect(perf3Rtx12Q8.bottleneck.cls, "1_3/rtx12 Q8 bottleneck is NOT b-ok").toBe("b-warn");
    expect(stripComments(buildWorkbenchCommands(byId["1_3"], cfg3Rtx12Q8, perf3Rtx12Q8, taxonomy, "en")[0].code), "1_3/rtx12 Q8 emits -ngl 32").toContain("-ngl 32");
    // micro-RAM offload (<0.05G): Markdown & UI never print RAM 0.0 GB beside Minor RAM Offload
    const cfg162Q8 = resolveWorkbenchConfig(byId["1_162"], HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "q8", wbPromptLen: null }), taxonomy, "en")!;
    const perf162Q8 = estimatePerformance(byId["1_162"], cfg162Q8, taxonomy, "en");
    expect(perf162Q8.kind === "llm" && perf162Q8.ramOffloadGb, "1_162/rtx5090 Q8 micro RAM > 1e-4").toBeGreaterThan(1e-4);
    expect(perf162Q8.kind === "llm" && perf162Q8.ramOffloadGb, "1_162/rtx5090 Q8 micro RAM < 0.05").toBeLessThan(0.05);
    const md162Q8 = buildWorkbenchLlmMd({ row: byId["1_162"], hw: HW_PRESET_BY_ID["rtx5090"].hw, cfg: cfg162Q8, perf: perf162Q8, cmd: null, taxonomy, locale: "en" });
    expect(md162Q8, "1_162/rtx5090 Q8 Markdown shows RAM <0.1 GB").toContain("RAM <0.1 GB");
    expect(md162Q8, "1_162/rtx5090 Q8 Markdown never shows RAM 0.0 GB").not.toContain("RAM 0.0 GB");
    expect(wbViewSrc, "WorkbenchView formats positive micro RAM offload via fmtSpillDecimal").toContain("fmtSpillDecimal(perf.ramOffloadGb)");
    expect(wbViewSrc, "WorkbenchView never formats perf.ramOffloadGb.toFixed(1)").not.toContain("perf.ramOffloadGb.toFixed(1)");
    // TensorFold (supportsOffload=false) with RAM>0 & SSD=0 never shows nvme badge
    const cfg1RxExl5 = resolveWorkbenchConfig(byId["1_1"], HW_PRESET_BY_ID["rx7900xtx"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "exl5", wbPromptLen: null }), taxonomy, "en")!;
    const qm1RxCur = buildQuantMatrix(byId["1_1"], HW_PRESET_BY_ID["rx7900xtx"].hw, {}, taxonomy, { mode: "current", currentCfg: cfg1RxExl5, locale: "en" }, "en");
    expect(qm1RxCur.find((m) => m.cand.id === "exl5")?.fitStatus, "1_1/rx7900xtx EXL5 TensorFold is over, never nvme").toBe("over");
    // CPU-only mmproj_gb & fixed-overhead deficit parity between Tab 1 card and perf.ssdSpillGb
    const cpu16Hw = { ...HW_PRESET_BY_ID["cpu128"].hw, ram: 16 };
    const cfg1Cpu16 = resolveWorkbenchConfig(byId["1_1"], cpu16Hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
    const p1Cpu16 = estimatePerformance(byId["1_1"], cfg1Cpu16, taxonomy, "en");
    expect(p1Cpu16.kind === "llm" && Math.abs(p1Cpu16.ssdSpillGb - cfg1Cpu16.scenario.nvmeSpillGb), "1_1/cpu16 Tab 1 nvmeSpill == perf.ssdSpill").toBeLessThan(0.01);
    const m1_8x1 = { plat: "apple" as const, vram: 8, gpus: 1, ram: 8, ctx: 16384, mode: "balanced" as const, os: "macos" as const, macChip: "m1_base" as const };
    const cfg1M1 = resolveWorkbenchConfig(byId["1_1"], m1_8x1, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
    const p1M1 = estimatePerformance(byId["1_1"], cfg1M1, taxonomy, "en");
    expect(p1M1.kind === "llm" && Math.abs(p1M1.ssdSpillGb - cfg1M1.scenario.nvmeSpillGb), "1_1/M1_8G Tab 1 nvmeSpill == perf.ssdSpill (~9.9G)").toBeLessThan(0.01);
    // Practical virtual scenario (sc=sweet) satisfies its own advertised placement
    const cfg300Sweet = resolveWorkbenchConfig(byId["1_300"], HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "sweet", wbPromptLen: null }), taxonomy, "en")!;
    const p300Sweet64 = estimatePerformance(byId["1_300"], { ...cfg300Sweet, promptLen: cfg300Sweet.ctx }, taxonomy, "en");
    expect(p300Sweet64.kind === "llm" && p300Sweet64.ramOffloadGb, "1_300/rtx5090 sweet 64K RAM==0").toBeLessThanOrEqual(1e-4);
    const lladaRow = allRows.find((r) => r.slug === "inclusionai-llada-2-2-flash")!;
    const cfgLladaSweet = resolveWorkbenchConfig(lladaRow, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "sweet", wbPromptLen: null }), taxonomy, "en")!;
    expect(cfgLladaSweet.scenario.offloadMode === "full" || cfgLladaSweet.engine.supportsOffload, "LLaDA sweet engine supports its advertised offloadMode").toBe(true);
    const nemotron120 = allRows.find((r) => r.slug === "nvidia-nemotron-3-5-super-vl-120b-a12b")!;
    const cfgNemSweet = resolveWorkbenchConfig(nemotron120, HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "sweet", wbPromptLen: null }), taxonomy, "en")!;
    const pNemSweet = estimatePerformance(nemotron120, cfgNemSweet, taxonomy, "en");
    expect(pNemSweet.kind === "llm" && pNemSweet.ssdSpillGb, "Nemotron-120B/mac24 sweet SSD==0").toBeLessThanOrEqual(1e-4);
    // Recommender primaryId is always compatible with chosen quant & matches Workbench engineId
    const diffGemma = allRows.find((r) => r.slug === "google-diffusiongemma-26b-a4b")!;
    const evDiffG = evaluateModel(diffGemma, HW_PRESET_BY_ID["rtx12"].hw, taxonomy, "en");
    const cfgDiffG = resolveWorkbenchConfig(diffGemma, HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
    expect(evDiffG.eng.primaryId, "DiffusionGemma/rtx12 recommender engineId == workbench engineId").toBe(cfgDiffG.engineId);
    const uniMergeRow = allRows.find((r) => r.slug === "uni-merge-qwen3-5-0-8b-16-in-1")!;
    const uniMergeApu = { plat: "amd_apu" as const, vram: 16, gpus: 2, ram: 32, ctx: 16384, mode: "balanced" as const, os: "linux" as const };
    const uniMergeEvaluation = evaluateModel(uniMergeRow, uniMergeApu, taxonomy, "en");
    const uniMergeConfig = resolveWorkbenchConfig(uniMergeRow, uniMergeApu, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
    expect(uniMergeEvaluation.eng.primaryId, "Uni-Merge/amd_apu 16x2 recommender engineId == workbench engineId").toBe(uniMergeConfig.engineId);
    expect(uniMergeEvaluation.eng.primaryId, "Uni-Merge/amd_apu 16x2 picks tensorfold").toBe("tensorfold");
    // Tab 1 & Recommender default requirement includes active default spec VRAM (1_209 M5 16G×2 MTP 0.8G -> 9.8G)
    const ev209M5 = evaluateModel(byId["1_209"], m516x2Hw, taxonomy, "en");
    const sc209M5 = buildModelScenarios(byId["1_209"], m516x2Hw, taxonomy, "en").find((s) => s.id === "my_rig")!;
    expect(sc209M5.vramReq, "1_209/M5x2 Tab 1 includes MTP 0.8G (9.8G > 9.0G)").toBeGreaterThanOrEqual(9.7);
    expect(Number(ev209M5.vramNeed.toFixed(1)), "1_209/M5x2 ev.vramNeed == sc.vramReq").toBe(sc209M5.vramReq);
    // Active Config quant matrix preserves attnId="auto" so active row speed == perf.decodeTps
    const cfg184Rtx24 = resolveWorkbenchConfig(byId["1_184"], HW_PRESET_BY_ID["rtx24"].hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
    const p184Rtx24 = estimatePerformance(byId["1_184"], cfg184Rtx24, taxonomy, "en");
    const qm184Rtx24 = buildQuantMatrix(byId["1_184"], HW_PRESET_BY_ID["rtx24"].hw, {}, taxonomy, { mode: "current", currentCfg: cfg184Rtx24, locale: "en" }, "en");
    const sel184 = qm184Rtx24.find((m) => m.cand.id === cfg184Rtx24.quant.id)!;
    expect(sel184.perf?.kind === "llm" && p184Rtx24.kind === "llm" && sel184.perf.decodeTps, "1_184/rtx24 Active Config speed == top perf").toBeCloseTo(p184Rtx24.kind === "llm" ? p184Rtx24.decodeTps : -1, 4);
    // Custom NVIDIA UMA 64G + explicit Windows matches compacted rtx_spark64 pre/post share (including CLI comments!)
    const customNv64Win = { plat: "nvidia_uma" as const, vram: 64, gpus: 1, ram: 64, ctx: 32768, mode: "balanced" as const, os: "windows" as const };
    const sharedNv64Win = resolveRouteHw(HW_PRESET_BY_ID["rtx24"].hw, parseHashRoute(buildHashRoute({ view: "rec", hw: customNv64Win }), byId));
    for (const loc of ["ko", "en"] as const) {
      expect(evaluateModel(byId["1_1"], customNv64Win, taxonomy, loc).eng.primary, `${loc} custom NV64 Win == shared rtx_spark64 label`).toBe(
        evaluateModel(byId["1_1"], sharedNv64Win, taxonomy, loc).eng.primary,
      );
      const cfgCustomVllm = resolveWorkbenchConfig(byId["1_1"], customNv64Win, mkOv({ wbScenario: "my_rig", wbEngine: "vllm", wbPromptLen: null }), taxonomy, loc)!;
      const cfgSharedVllm = resolveWorkbenchConfig(byId["1_1"], sharedNv64Win, mkOv({ wbScenario: "my_rig", wbEngine: "vllm", wbPromptLen: null }), taxonomy, loc)!;
      const cmdCustomFull = buildWorkbenchCommands(byId["1_1"], cfgCustomVllm, estimatePerformance(byId["1_1"], cfgCustomVllm, taxonomy, loc), taxonomy, loc)[0].code;
      const cmdSharedFull = buildWorkbenchCommands(byId["1_1"], cfgSharedVllm, estimatePerformance(byId["1_1"], cfgSharedVllm, taxonomy, loc), taxonomy, loc)[0].code;
      expect(cmdCustomFull, `${loc} custom NV64 Win full CLI (with comments) == shared rtx_spark64`).toBe(cmdSharedFull);
      expect(cmdCustomFull, `${loc} custom NV64 Win vLLM comment includes Windows on ARM`).toContain("Windows on ARM");
    }

    // regression & mutation guards
    // (maskclean): WorkbenchView masks unsupported Q4 KV with "—" instead of raw maxQ4K
    expect(wbViewSrc, "WorkbenchView masks unsupported Q4 KV cell with em-dash").toContain(
      'm.bestEng.kvTypes.some((k) => kvMultiplier(k) < 0.45) ? fmtCtxK(m.ctxCap.maxQ4K) : "—"',
    );
    expect(wbViewSrc, "WorkbenchView never renders unmasked maxQ8K / maxQ4K").not.toContain(
      "${fmtCtxK(m.ctxCap.maxQ8K)} / ${fmtCtxK(m.ctxCap.maxQ4K)}",
    );
    // (capt): Combined-pool ctxCapT deducts active spec VRAM on hybrid rows (1_5/rtx12 Q8_0 + MTP -> 46K, 47K spills)
    const cfg5Rtx12 = resolveWorkbenchConfig(byId["1_5"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
    const qm5Rtx12 = buildQuantMatrix(byId["1_5"], HW_PRESET_BY_ID["rtx12"].hw, {}, taxonomy, { mode: "current", currentCfg: cfg5Rtx12, locale: "en" }, "en");
    const row5Rtx12 = qm5Rtx12.find((m) => m.cand.id === cfg5Rtx12.quant.id)!;
    const cap5Q8 = row5Rtx12.ctxCap?.maxQ8K || 0;
    expect(cap5Q8, "1_5/rtx12 hybrid MTP ctxCapT maxQ8K <= 46K").toBeLessThanOrEqual(46);
    const p5AtCap = estimatePerformance(byId["1_5"], { ...cfg5Rtx12, kv: "Q8_0", promptLen: cap5Q8 * 1024, ctx: Math.max(cfg5Rtx12.ctx, cap5Q8 * 1024) }, taxonomy, "en");
    const p5OverCap = estimatePerformance(byId["1_5"], { ...cfg5Rtx12, kv: "Q8_0", promptLen: (cap5Q8 + 1) * 1024, ctx: Math.max(cfg5Rtx12.ctx, (cap5Q8 + 1) * 1024) }, taxonomy, "en");
    expect(p5AtCap.kind === "llm" && p5AtCap.ssdSpillGb, "1_5/rtx12 at maxQ8K SSD==0").toBeLessThanOrEqual(1e-4);
    expect(p5OverCap.kind === "llm" && p5OverCap.ssdSpillGb, "1_5/rtx12 at maxQ8K+1K spills > 1e-4").toBeGreaterThan(1e-4);
    // Non-offload engine in over state keeps VRAM-only ctxCapV (never combined VRAM+RAM ctxCapT)
    const cfg230Vllm = resolveWorkbenchConfig(byId["1_230"], HW_PRESET_BY_ID["rtx24"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "nvfp4", wbEngine: "vllm", wbKv: "FP8", wbSpec: "none", wbPromptLen: 4096 }), taxonomy, "en")!;
    const qm230Cur = buildQuantMatrix(byId["1_230"], HW_PRESET_BY_ID["rtx24"].hw, {}, taxonomy, { mode: "current", currentCfg: cfg230Vllm, locale: "en" }, "en");
    expect(qm230Cur.find((m) => m.cand.id === "nvfp4")?.ctxCap?.maxQ8K, "1_230/rtx24 vLLM over keeps VRAM cap 2K, never 128K").toBe(2);
    const cfg1Fp8Vllm = resolveWorkbenchConfig(byId["1_1"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "fp8", wbEngine: "vllm", wbSpec: "none", wbPromptLen: 4096 }), taxonomy, "en")!;
    const qm1Rtx12Cur = buildQuantMatrix(byId["1_1"], HW_PRESET_BY_ID["rtx12"].hw, {}, taxonomy, { mode: "current", currentCfg: cfg1Fp8Vllm, locale: "en" }, "en");
    expect(qm1Rtx12Cur.find((m) => m.cand.id === "fp8")?.ctxCap?.maxQ8K, "1_1/rtx12 vLLM FP8 over keeps VRAM cap 0K, never 21K").toBe(0);
    // Non-offload / non-NVMe engines with ssdSpillGb > 0.2 never claim NVMe SSD streaming in perf or Markdown
    const cfg1Bf16Vllm = resolveWorkbenchConfig(byId["1_1"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "bf16", wbEngine: "vllm", wbSpec: "none" }), taxonomy, "en")!;
    const p1Bf16Vllm = estimatePerformance(byId["1_1"], cfg1Bf16Vllm, taxonomy, "en");
    expect(p1Bf16Vllm.kind === "llm" && p1Bf16Vllm.ssdSpillGb, "1_1/rtx12 BF16 vLLM > 20G overflow").toBeGreaterThan(20);
    expect(p1Bf16Vllm.bottleneck.label, "vLLM large overflow never claims NVMe Streaming").not.toContain("NVMe");
    expect(p1Bf16Vllm.bottleneck.cls, "vLLM large overflow is b-err").toBe("b-err");
    const md1Bf16Vllm = buildWorkbenchLlmMd({ row: byId["1_1"], hw: HW_PRESET_BY_ID["rtx12"].hw, cfg: cfg1Bf16Vllm, perf: p1Bf16Vllm, cmd: null, taxonomy, locale: "en" });
    expect(md1Bf16Vllm, "vLLM Markdown never prints NVMe Streaming Bottleneck").not.toContain("NVMe SSD Streaming");
    expect(md1Bf16Vllm, "vLLM Markdown notes Offload/NVMe unsupported").toContain("Offload/NVMe unsupported");
    // Recommender omits unsupported Q4 KV from ctxInfo, speedCapText, tip, and candTable
    const ev3Rtx12 = evaluateModel(byId["1_3"], HW_PRESET_BY_ID["rtx12"].hw, taxonomy, "en");
    expect(ev3Rtx12.eng.primaryId, "1_3/rtx12 recommends vLLM").toBe("vllm");
    expect(ev3Rtx12.ctxInfo?.maxQ4K, "1_3/rtx12 vLLM maxQ4K == 0").toBe(0);
    expect(ev3Rtx12.ctxInfo?.supportsQ4Kv, "1_3/rtx12 vLLM supportsQ4Kv == false").toBe(false);
    expect(ev3Rtx12.speedCapText || "", "1_3/rtx12 speedCapText omits Q4").not.toContain("Q4");
    expect(ev3Rtx12.tip, "1_3/rtx12 tip omits Q4").not.toContain("Q4");
    // Recommender ctxInfo & candTable deduct active spec decoder VRAM (1_157/mac96 <= 68K, 1_15/rtx16 <= 36K)
    const ev157Mac96 = evaluateModel(byId["1_157"], HW_PRESET_BY_ID["mac96"].hw, taxonomy, "en");
    expect(ev157Mac96.ctxInfo?.maxQ8K, "1_157/mac96 recommender maxQ8K <= 68K").toBeLessThanOrEqual(68);
    expect(ev157Mac96.candTable?.[0]?.vQ8K, "1_157/mac96 candTable BF16 vQ8K <= 68K").toBeLessThanOrEqual(68);
    const ev15Rtx16 = evaluateModel(byId["1_15"], HW_PRESET_BY_ID["rtx16"].hw, taxonomy, "en");
    expect(ev15Rtx16.ctxInfo?.maxQ8K, "1_15/rtx16 recommender maxQ8K <= 36K").toBeLessThanOrEqual(36);
    // Recommender candTable hybrid cap reserves DISCRETE_RAM_WORKBUF_GB (1_1/rtx12 GGUF Q8_0 cannot fit hybrid)
    const ev1Rtx12 = evaluateModel(byId["1_1"], HW_PRESET_BY_ID["rtx12"].hw, taxonomy, "en");
    const q8Cand1 = ev1Rtx12.candTable?.find((c) => c.label.includes("Q8_0"));
    expect(q8Cand1?.fitsHybrid, "1_1/rtx12 GGUF Q8_0 fitsHybrid == false (1G RAM reserve)").toBe(false);
    expect(q8Cand1?.tQ4K, "1_1/rtx12 GGUF Q8_0 tQ4K == 0").toBe(0);
    // Multi-node practical virtual rigs never display Single-GPU tag or total RAM as per-node in chipLabel
    const kimiPro = allRows.find((r) => r.slug === "kimi-k3-1-pro")!;
    const cfgKimiSweet = resolveWorkbenchConfig(kimiPro, HW_PRESET_BY_ID["dgx_spark"].hw, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
    const pKimiSweet = estimatePerformance(kimiPro, cfgKimiSweet, taxonomy, "en");
    expect(cfgKimiSweet.scenario.tag, "multi-node sweet tag omits Single-GPU").not.toContain("Single-GPU");
    expect(cfgKimiSweet.scenario.virtualNodes, "multi-node sweet virtualNodes == simHw.gpus").toBe(cfgKimiSweet.simHw.gpus);
    expect(pKimiSweet.kind === "llm" && pKimiSweet.phys.chipLabel, "chipLabel uses per-node v, never 5×2240G").toContain(`${cfgKimiSweet.simHw.gpus}×${cfgKimiSweet.simHw.vram}G`);
    // Fixed-buffer overflow wording separates weights from fixed buffers on 1_1/M1_8G
    expect(p1M1.kind === "llm" && p1M1.bottleneck.detail, "1_1/M1_8G separates weights from fixed buffers").not.toContain("9.9G of weights");
    expect(p1M1.kind === "llm" && p1M1.bottleneck.detail, "1_1/M1_8G mentions fixed buffers").toContain("fixed KV/act/projector");
    // Extreme scenario NVMe spill parity (1_17/rtx12) and supported KV alignment (2_26/rtx12 Strata)
    const cfg17Ext = resolveWorkbenchConfig(byId["1_17"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "extreme" }), taxonomy, "en")!;
    const p17Ext = estimatePerformance(byId["1_17"], cfg17Ext, taxonomy, "en");
    expect(p17Ext.kind === "llm" && Math.abs(p17Ext.ssdSpillGb - cfg17Ext.scenario.nvmeSpillGb), "1_17/rtx12 extreme card nvmeSpill == perf.ssdSpill").toBeLessThan(0.05);
    const sc226Ext = buildModelScenarios(byId["2_26"], HW_PRESET_BY_ID["rtx12"].hw, taxonomy, "en").find((s) => s.id === "extreme")!;
    expect(sc226Ext.kv, "2_26/rtx12 extreme Strata uses supported KV (not Q4_0)").not.toBe("Q4_0");
    expect(sc226Ext.warn, "2_26/rtx12 extreme Strata warn omits Q4 KV").not.toContain("Q4 KV");
    // Profile-less NVIDIA UMA 64G 1-node vs 2/4/8-node local llama.cpp yield identical perf & chipLabel
    const nv64Base = { plat: "nvidia_uma" as const, vram: 64, gpus: 1, ram: 64, ctx: 32768, mode: "balanced" as const, os: "linux" as const };
    const cfg15Nv1 = resolveWorkbenchConfig(byId["1_15"], nv64Base, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbPromptLen: null }), taxonomy, "en")!;
    const p15Nv1 = estimatePerformance(byId["1_15"], cfg15Nv1, taxonomy, "en");
    for (const n of [2, 4, 8] as const) {
      const nvN = { ...nv64Base, gpus: n, ram: 64 * n };
      const cfgN = resolveWorkbenchConfig(byId["1_15"], nvN, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbPromptLen: null }), taxonomy, "en")!;
      const pN = estimatePerformance(byId["1_15"], cfgN, taxonomy, "en");
      if (p15Nv1.kind === "llm" && pN.kind === "llm") {
        expect(pN.decodeTps, `1_15 NV_UMA 64G×${n} decodeTps == 1-node`).toBeCloseTo(p15Nv1.decodeTps, 6);
        expect(pN.ttftSec, `1_15 NV_UMA 64G×${n} ttftSec == 1-node`).toBeCloseTo(p15Nv1.ttftSec, 6);
      }
    }

    // rtx_spark64/128 with explicit os=linux never emits Windows on ARM / WSL2 vLLM guidance or engine label
    for (const pid of ["rtx_spark64", "rtx_spark128"] as const) {
      const winHw = HW_PRESET_BY_ID[pid].hw;
      const linHw = { ...winHw, os: "linux" as const };
      for (const loc of ["ko", "en"] as const) {
        const evWin = evaluateModel(byId["1_1"], winHw, taxonomy, loc);
        const evLin = evaluateModel(byId["1_1"], linHw, taxonomy, loc);
        expect(evWin.eng.primary, `${pid}/${loc} Windows shows WSL2`).toContain("WSL2");
        expect(evLin.eng.primary, `${pid}/${loc} Linux omits WSL2`).not.toContain("WSL2");
        const cfgLin = resolveWorkbenchConfig(byId["1_1"], linHw, mkOv({ wbScenario: "my_rig", wbEngine: "vllm", wbPromptLen: null }), taxonomy, loc)!;
        const cmdLin = buildWorkbenchCommands(byId["1_1"], cfgLin, estimatePerformance(byId["1_1"], cfgLin, taxonomy, loc), taxonomy, loc)[0].code;
        expect(cmdLin, `${pid}/${loc} Linux vLLM omits Windows on ARM / WSL2`).not.toMatch(/WSL2|Windows on ARM/);
        const cfgWin = resolveWorkbenchConfig(byId["1_1"], winHw, mkOv({ wbScenario: "my_rig", wbEngine: "vllm", wbPromptLen: null }), taxonomy, loc)!;
        const cmdWin = buildWorkbenchCommands(byId["1_1"], cfgWin, estimatePerformance(byId["1_1"], cfgWin, taxonomy, loc), taxonomy, loc)[0].code;
        expect(cmdWin, `${pid}/${loc} Windows vLLM retains WSL2`).toContain("WSL2");
      }
    }

    // Engine-supported KV types evaluated before full-fit ctx clamping (1_5/dual64, 1_176/dgx_spark_x2, 1_302/amd_apu 16G×8)
    const fullFitClampCases = [
      { label: "1_5/dual64", rid: "1_5", hw: HW_PRESET_BY_ID["dual64"].hw },
      { label: "1_176/dgx_spark_x2", rid: "1_176", hw: HW_PRESET_BY_ID["dgx_spark_x2"].hw },
    ];
    for (const tc of fullFitClampCases) {
      for (const loc of ["ko", "en"] as const) {
        const cfgT = resolveWorkbenchConfig(byId[tc.rid], tc.hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, loc)!;
        expect(cfgT.scenario.offloadMode, `${tc.label}/${loc} remains full-resident`).toBe("full");
        const pDef = estimatePerformance(byId[tc.rid], cfgT, taxonomy, loc);
        expect(pDef.kind === "llm" && pDef.ramOffloadGb, `${tc.label}/${loc} default RAM==0`).toBeLessThanOrEqual(1e-4);
        expect(pDef.kind === "llm" && pDef.ssdSpillGb, `${tc.label}/${loc} default SSD==0`).toBeLessThanOrEqual(1e-4);
        const pFullCtx = estimatePerformance(byId[tc.rid], { ...cfgT, promptLen: cfgT.cliSafeCtx }, taxonomy, loc);
        expect(pFullCtx.kind === "llm" && pFullCtx.ramOffloadGb, `${tc.label}/${loc} full cliSafeCtx RAM==0`).toBeLessThanOrEqual(1e-4);
        expect(pFullCtx.kind === "llm" && pFullCtx.ssdSpillGb, `${tc.label}/${loc} full cliSafeCtx SSD==0`).toBeLessThanOrEqual(1e-4);
      }
    }
    const apu16x8Hw = { plat: "amd_apu" as const, vram: 16, gpus: 8, ram: 128, ctx: 16384, mode: "balanced" as const, os: "linux" as const };
    for (const loc of ["ko", "en"] as const) {
      const cfg302 = resolveWorkbenchConfig(byId["1_302"], apu16x8Hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, loc)!;
      const p302Def = estimatePerformance(byId["1_302"], cfg302, taxonomy, loc);
      const p302Cli = estimatePerformance(byId["1_302"], { ...cfg302, promptLen: cfg302.cliSafeCtx }, taxonomy, loc);
      expect(p302Def.kind === "llm" && p302Def.ssdSpillGb, `1_302/apu_16x8/${loc} default SSD==0`).toBeLessThanOrEqual(1e-4);
      expect(p302Cli.kind === "llm" && p302Cli.ssdSpillGb, `1_302/apu_16x8/${loc} cliSafeCtx SSD==0`).toBeLessThanOrEqual(1e-4);
    }

    // Extreme fallback uses unified activation & KV cost so Tab 1 fits-in-memory never contradicts perf NVMe spill
    const nvmeFallbackSpillCases = [
      { label: "1_221/mac36", rid: "1_221", hw: HW_PRESET_BY_ID["mac36"].hw },
      { label: "1_32/rtx5090", rid: "1_32", hw: HW_PRESET_BY_ID["rtx5090"].hw },
      { label: "1_287/dual48", rid: "1_287", hw: HW_PRESET_BY_ID["dual48"].hw },
      { label: "1_288/dual48", rid: "1_288", hw: HW_PRESET_BY_ID["dual48"].hw },
      { label: "1_181/m1_8x4", rid: "1_181", hw: { plat: "apple" as const, vram: 8, gpus: 4, ram: 32, ctx: 16384, mode: "balanced" as const, os: "macos" as const, macChip: "m1_base" as const, clusterLink: "tb4" as const } },
    ];
    for (const tc of nvmeFallbackSpillCases) {
      const cfgE = resolveWorkbenchConfig(byId[tc.rid], tc.hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
      const pE = estimatePerformance(byId[tc.rid], cfgE, taxonomy, "en");
      expect(pE.kind === "llm" && pE.ssdSpillGb, `${tc.label} perf spills > 1e-4`).toBeGreaterThan(1e-4);
      expect(cfgE.scenario.nvmeSpillGb, `${tc.label} Tab 1 reports positive NVMe`).toBeGreaterThan(0);
      expect(cfgE.scenario.offloadMode, `${tc.label} Tab 1 offloadMode == nvme`).toBe("nvme");
    }
    const nvmeFallbackFitCases = [
      { label: "1_30/mac96", rid: "1_30", hw: HW_PRESET_BY_ID["mac96"].hw },
      { label: "1_176/m1pro_32x4", rid: "1_176", hw: { plat: "apple" as const, vram: 32, gpus: 4, ram: 128, ctx: 16384, mode: "balanced" as const, os: "macos" as const, macChip: "m1_pro" as const, clusterLink: "tb4" as const } },
      { label: "1_176/m3pro_18x8", rid: "1_176", hw: { plat: "apple" as const, vram: 18, gpus: 8, ram: 144, ctx: 16384, mode: "balanced" as const, os: "macos" as const, macChip: "m3_pro" as const, clusterLink: "tb4" as const } },
    ];
    for (const tc of nvmeFallbackFitCases) {
      const cfgE = resolveWorkbenchConfig(byId[tc.rid], tc.hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
      const pE = estimatePerformance(byId[tc.rid], cfgE, taxonomy, "en");
      expect(cfgE.scenario.nvmeSpillGb, `${tc.label} Tab 1 nvme==0`).toBe(0);
      expect(pE.kind === "llm" && pE.ssdSpillGb, `${tc.label} perf SSD==0`).toBeLessThanOrEqual(1e-4);
    }

    // Hybrid recommendations on rtx12 respect DISCRETE_RAM_WORKBUF_GB so default prompt never spills to SSD
    for (const rid of ["1_1", "1_181", "1_182", "2_3", "2_12", "2_13"] as const) {
      const cfgH = resolveWorkbenchConfig(byId[rid], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbPromptLen: null }), taxonomy, "en")!;
      expect(cfgH.scenario.offloadMode, `${rid}/rtx12 remains hybrid`).toBe("hybrid");
      const pH = estimatePerformance(byId[rid], cfgH, taxonomy, "en");
      expect(pH.kind === "llm" && pH.ssdSpillGb, `${rid}/rtx12 hybrid default prompt SSD==0`).toBeLessThanOrEqual(1e-4);
    }

    // Fixed-quant 7 models: no false 4-bit floor on sweet, physical storage-eq bpw exact (2_31 == 1.18), perf floor separation
    for (const rid of ["1_15", "1_190", "2_26", "2_28", "2_31", "2_35", "2_41"] as const) {
      const fq = byId[rid].inf.fixed_quant!;
      const expectedStorageBpw = Number(Math.max(0.5, Math.min(16, (fq.gb / Math.max(0.5, byId[rid].inf.bf16_eq_gb || 16)) * 16)).toFixed(2));
      const cands = buildAllModelQuants(byId[rid], hw5090, "en");
      expect(cands[0].bpw, `fixed ${rid} storage-eq bpw exact`).toBe(expectedStorageBpw);
      for (const loc of ["ko", "en"] as const) {
        const scSweet = buildModelScenarios(byId[rid], hw5090, taxonomy, loc).find((s) => s.id === "sweet")!;
        expect(scSweet.title, `fixed ${rid}/${loc} sweet title no 4-bit floor`).not.toMatch(/4-bit|4비트/i);
        expect(scSweet.tag, `fixed ${rid}/${loc} sweet tag no 4-bit`).not.toMatch(/4-bit|4비트/i);
        expect(scSweet.desc, `fixed ${rid}/${loc} sweet desc no ≥4-bit`).not.toMatch(/≥4-bit/);
      }
    }
    expect(buildAllModelQuants(byId["2_31"], hw5090, "en")[0].bpw).toBe(1.18);
    // 2_31 fixed_quant preserves 1.8 bpw Roofline floor (matches explicit 1.8 bpw & differs from unclamped 1.18 non-fixed)
    const c231 = resolveWorkbenchConfig(byId["2_31"], hw5090, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
    const p231 = estimatePerformance(byId["2_31"], c231, taxonomy, "en");
    const p231At18 = estimatePerformance(byId["2_31"], { ...c231, quant: { ...c231.quant, bpw: 1.8 } }, taxonomy, "en");
    const p231Unclamped = estimatePerformance(byId["2_31"], { ...c231, quant: { ...c231.quant, fmt: "gguf" } }, taxonomy, "en");
    expect(p231.kind === "llm" && p231At18.kind === "llm" && p231Unclamped.kind === "llm").toBe(true);
    if (p231.kind === "llm" && p231At18.kind === "llm" && p231Unclamped.kind === "llm") {
      expect(p231.decodeTps, "2_31 fixed_quant applies 1.8 bpw floor").toBe(p231At18.decodeTps);
      expect(p231.decodeTps, "2_31 differs from unclamped 1.18 bpw").toBeLessThan(p231Unclamped.decodeTps);
    }
    // General IQ1_S (1.75 bpw) does NOT inherit 1.8 bpw floor
    const oss120 = allRows.find((r) => r.slug === "openai-gpt-oss-120b")!;
    const cIq1 = resolveWorkbenchConfig(oss120, hw5090, mkOv({ wbScenario: "my_rig", wbQuantId: "iq1_s" }), taxonomy, "en")!;
    const pIq1 = estimatePerformance(oss120, cIq1, taxonomy, "en");
    const pIq1At18 = estimatePerformance(oss120, { ...cIq1, quant: { ...cIq1.quant, bpw: 1.8 } }, taxonomy, "en");
    if (pIq1.kind === "llm" && pIq1At18.kind === "llm") {
      expect(cIq1.quant.bpw).toBe(1.75);
      expect(pIq1.decodeTps, "IQ1_S preserves exact 1.75 bpw (faster than 1.8 bpw clamp)").toBeGreaterThan(pIq1At18.decodeTps);
    }
    const bnCfgKo = resolveWorkbenchConfig(byId["1_190"], hw5090, mkOv({ wbScenario: "sweet" }), taxonomy, "ko")!;
    const bnCfgEn = resolveWorkbenchConfig(byId["1_190"], hw5090, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
    expect(bnCfgKo.quantQuality.short).not.toContain("4-bit");
    expect(bnCfgEn.quantQuality.short).not.toContain("4-bit");
    expect(buildWorkbenchLlmMd({ row: byId["1_190"], hw: hw5090, cfg: bnCfgKo, perf: null, cmd: null, taxonomy, locale: "ko" })).toContain("저장환산");
    expect(buildWorkbenchLlmMd({ row: byId["1_190"], hw: hw5090, cfg: bnCfgEn, perf: null, cmd: null, taxonomy, locale: "en" })).toContain("storage-eq");

    // residual, -residual, regression guards
    // residual: Unsupported overflow path yields memoryUnsupported=true, zero simulated disk speed, and no false NVMe cliff
    const cfg1Bf16Vllm28 = resolveWorkbenchConfig(byId["1_1"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "bf16", wbEngine: "vllm", wbSpec: "none" }), taxonomy, "en")!;
    const p1Bf16Vllm28 = estimatePerformance(byId["1_1"], cfg1Bf16Vllm28, taxonomy, "en");
    expect(p1Bf16Vllm28.kind === "llm" && p1Bf16Vllm28.memoryUnsupported, "1_1/rtx12 BF16 vLLM memoryUnsupported").toBe(true);
    expect(p1Bf16Vllm28.kind === "llm" && p1Bf16Vllm28.decodeTps, "decodeTps == 0").toBe(0);
    expect(p1Bf16Vllm28.kind === "llm" && p1Bf16Vllm28.ssdActiveRatio, "ssdActiveRatio == 0").toBe(0);
    const curve1Vllm28 = buildContextCurve(byId["1_1"], cfg1Bf16Vllm28, taxonomy, "en");
    const cliffs1Vllm28 = detectContextCliffs(curve1Vllm28);
    expect(curve1Vllm28.every((pt) => pt.memoryUnsupported && pt.decodeTps === 0), "all curve points unsupported & decode=0").toBe(true);
    expect(cliffs1Vllm28.firstNvmeCliff, "no false NVMe cliff").toBeNull();
    expect(cliffs1Vllm28.startsNvme, "startsNvme == false").toBe(false);
    expect(cliffs1Vllm28.startsUnsupported, "startsUnsupported == true").toBe(true);
    expect(cliffs1Vllm28.firstUnsupportedCliff?.promptLen, "firstUnsupportedCliff == 2048").toBe(2048);
    const md1Vllm28 = buildWorkbenchLlmMd({ row: byId["1_1"], hw: HW_PRESET_BY_ID["rtx12"].hw, cfg: cfg1Bf16Vllm28, perf: p1Bf16Vllm28, cmd: null, taxonomy, locale: "en" });
    expect(md1Vllm28, "Markdown reports N/A headline").toContain("N/A (Exceeds engine memory limit)");
    const cfg16Maya28 = resolveWorkbenchConfig(byId["1_16"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "exl5", wbEngine: "maya" }), taxonomy, "en")!;
    const p16Maya28 = estimatePerformance(byId["1_16"], cfg16Maya28, taxonomy, "en");
    expect(p16Maya28.kind === "llm" && p16Maya28.memoryUnsupported && p16Maya28.decodeTps === 0, "1_16/rtx12 Maya unsupported & decode=0").toBe(true);

    // residual: Multi-node sweet virtual rig with non-distributed engine (Strata) discloses virtual pooled estimate vs 1-node control
    const dsv4Pro = allRows.find((r) => r.slug === "deepseek-v4-pro")!;
    const cfgDsSweet28 = resolveWorkbenchConfig(dsv4Pro, HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
    const pDsSweet28 = estimatePerformance(dsv4Pro, cfgDsSweet28, taxonomy, "en");
    const cmdDsMulti28 = buildWorkbenchCommands(dsv4Pro, cfgDsSweet28, pDsSweet28, taxonomy, "en")[0].code;
    const cfgDsSingleCtl = { ...cfgDsSweet28, simHw: { ...cfgDsSweet28.simHw, gpus: 1, ram: cfgDsSweet28.simHw.vram } };
    const cmdDsSingleCtl = buildWorkbenchCommands(dsv4Pro, cfgDsSingleCtl, estimatePerformance(dsv4Pro, cfgDsSingleCtl, taxonomy, "en"), taxonomy, "en")[0].code;
    expect(cfgDsSweet28.simHw.gpus, "DeepSeek-V4-Pro mac24 sweet multi-node").toBeGreaterThan(1);
    expect(cmdDsMulti28, "multi-node command differs from 1-node control").not.toBe(cmdDsSingleCtl);
    expect(cmdDsMulti28, "discloses Multi-Node Virtual Estimate").toContain("Multi-Node Virtual Estimate");
    expect(cmdDsMulti28, "never emits 0.0.0.0").not.toContain("0.0.0.0");

    // Compare view & export reflect active promptLen (32K vs 8K) and pass supportsOffload/Nvme to MemoryStackBar
    const gemmaE4b = allRows.find((r) => r.slug === "gemma-4-e4b-instruct")!;
    const cmp32k = buildCompareItems([gemmaE4b, byId["1_1"]], HW_PRESET_BY_ID["rtx12"].hw, taxonomy, 32768, 128, "en");
    expect(cmp32k[0].ev.status, "gemma-4-e4b/rtx12 32K status==over").toBe("over");
    expect(cmp32k[0].ev.badge, "gemma-4-e4b/rtx12 32K badge mentions Over VRAM").toContain("Over VRAM");
    expect(cmp32k[0].perf?.kind === "llm" && cmp32k[0].perf.memoryUnsupported, "32K perf memoryUnsupported").toBe(true);
    const cmpMd32k = buildCompareLlmMd({ items: cmp32k, hw: HW_PRESET_BY_ID["rtx12"].hw, promptLen: 32768, outputTokens: 128, locale: "en" });
    expect(cmpMd32k, "32K compare Markdown shows Over VRAM").toContain("Over VRAM");
    const cmp8k = buildCompareItems([gemmaE4b, byId["1_1"]], HW_PRESET_BY_ID["rtx12"].hw, taxonomy, 8192, 128, "en");
    expect(cmp8k[0].ev.status, "gemma-4-e4b/rtx12 8K status==full").toBe("full");
    const cmpViewSrc = fs.readFileSync(path.join(APP_ROOT, "src/views/CompareView.tsx"), "utf-8");
    expect(cmpViewSrc.match(/supportsOffload=\{/g)?.length || 0, "CompareView passes supportsOffload to both MemoryStackBars").toBeGreaterThanOrEqual(2);

    // Platform-blocked quantization formats are blocked in Recommender candTable and hide ctxCap in Tab 2 quant matrix
    const dsv32 = allRows.find((r) => r.slug === "deepseek-v3-2")!;
    for (const pid of ["mac_tb_1t", "mac_tb_2t"] as const) {
      const evDs = evaluateModel(dsv32, HW_PRESET_BY_ID[pid].hw, taxonomy, "en");
      const fp8Row = evDs.candTable?.find((c) => c.label.includes("FP8"));
      expect(fp8Row?.platformBlocked, `dsv32/${pid} FP8 platformBlocked`).toBe(true);
      expect(fp8Row?.fitsVram, `dsv32/${pid} FP8 fitsVram==false`).toBe(false);
      expect(fp8Row?.fitsHybrid, `dsv32/${pid} FP8 fitsHybrid==false`).toBe(false);
      expect(fp8Row?.vQ8K, `dsv32/${pid} FP8 vQ8K==0`).toBe(0);
    }
    for (const pid of ["cpu128", "epyc_cpu2t"] as const) {
      const ev235 = evaluateModel(byId["2_35"], HW_PRESET_BY_ID[pid].hw, taxonomy, "en");
      expect(ev235.candTable?.[0]?.platformBlocked, `2_35/${pid} NVFP4 platformBlocked`).toBe(true);
      expect(ev235.candTable?.[0]?.fitsHybrid, `2_35/${pid} NVFP4 fitsHybrid==false`).toBe(false);
      expect(ev235.candTable?.[0]?.tQ8K, `2_35/${pid} NVFP4 tQ8K==0`).toBe(0);
    }
    const qmDsMac = buildQuantMatrix(dsv32, HW_PRESET_BY_ID["mac_tb_1t"].hw, {}, taxonomy, { mode: "preset", locale: "en" }, "en");
    expect(qmDsMac.filter((m) => m.fitStatus === "blocked").every((m) => m.ctxCap === null), "Tab 2 blocked rows set ctxCap=null").toBe(true);

    // Fixed-buffer VRAM overflow computes exact deficit without double-counting or exceeding usableVram
    const cfg1Fp8Long = resolveWorkbenchConfig(byId["1_1"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "fp8", wbEngine: "vllm", wbKv: "FP16", wbSpec: "none", wbPromptLen: 131072 }), taxonomy, "en")!;
    const p1Fp8Long = estimatePerformance(byId["1_1"], cfg1Fp8Long, taxonomy, "en");
    expect(p1Fp8Long.kind).toBe("llm");
    if (p1Fp8Long.kind === "llm") {
      const b12 = getHwBudget(HW_PRESET_BY_ID["rtx12"].hw, "en");
      const vSum = p1Fp8Long.vramWeightGb + p1Fp8Long.vramKvGb + p1Fp8Long.vramSpecGb + (p1Fp8Long.vramFixedGb || 0);
      expect(vSum, "1_1/rtx12 FP8 128K VRAM loaded <= usableVram").toBeLessThanOrEqual(b12.usableVram + 1e-6);
      expect(p1Fp8Long.ssdSpillGb, "1_1/rtx12 FP8 128K deficit == 45.1916G (not 32.54G)").toBeCloseTo(45.1916, 2);
      expect(vSum + p1Fp8Long.ramOffloadGb + p1Fp8Long.ssdSpillGb, "memory conservation exact").toBeCloseTo(p1Fp8Long.totalNeedGb || 0, 4);
    }
    const cfg1M1Long = resolveWorkbenchConfig(byId["1_1"], m1_8x1, mkOv({ wbScenario: "my_rig", wbPromptLen: 131072 }), taxonomy, "en")!;
    const p1M1Long = estimatePerformance(byId["1_1"], cfg1M1Long, taxonomy, "en");
    if (p1M1Long.kind === "llm") {
      const vSumM1 = p1M1Long.vramWeightGb + p1M1Long.vramKvGb + p1M1Long.vramSpecGb + (p1M1Long.vramFixedGb || 0);
      expect(vSumM1, "1_1/M1_8G 128K GPU pool <= usableVram (3G)").toBeLessThanOrEqual(getHwBudget(m1_8x1, "en").usableVram + 1e-6);
      expect(vSumM1 + p1M1Long.ssdSpillGb, "1_1/M1_8G 128K zero double-count").toBeCloseTo(p1M1Long.totalNeedGb || 0, 4);
    }

    // Alt CLI normalizes unsupported primary KV and Markdown aligns engine/KV/perf to selected alt cmd
    const ocrRow = allRows.find((r) => r.slug === "inclusionai-finerich-4b-ocr")!;
    const cfgOcrRtx12 = resolveWorkbenchConfig(ocrRow, HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pOcrRtx12 = estimatePerformance(ocrRow, cfgOcrRtx12, taxonomy, "en");
    const cmdsOcr = buildWorkbenchCommands(ocrRow, cfgOcrRtx12, pOcrRtx12, taxonomy, "en");
    const altLlamaCmd = cmdsOcr.find((c) => c.engineId === "llamacpp")!;
    expect(altLlamaCmd.code, "alt llama.cpp emits supported q8_0 KV").toContain("--cache-type-k q8_0 --cache-type-v q8_0");
    expect(altLlamaCmd.code, "alt llama.cpp never emits unsupported fp8 KV").not.toContain("--cache-type-k fp8");
    const mdOcrAlt = buildWorkbenchLlmMd({ row: ocrRow, hw: HW_PRESET_BY_ID["rtx12"].hw, cfg: cfgOcrRtx12, perf: pOcrRtx12, cmd: altLlamaCmd, taxonomy, locale: "en" });
    expect(mdOcrAlt, "alt Markdown aligns Engine to llama.cpp").toContain("| Engine | llama.cpp |");
    expect(mdOcrAlt, "alt Markdown aligns KV to Q8_0").toContain("KV Q8_0");
    const cfg31RxSweet = resolveWorkbenchConfig(byId["1_31"], HW_PRESET_BY_ID["rx7900xtx"].hw, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
    const cmds31Rx = buildWorkbenchCommands(byId["1_31"], cfg31RxSweet, estimatePerformance(byId["1_31"], cfg31RxSweet, taxonomy, "en"), taxonomy, "en");
    for (const ac of cmds31Rx.filter((c) => c.engineId === "llamacpp" || c.engineId === "ik_llama")) {
      expect(ac.code, `1_31/rx7900xtx ${ac.engineId} omits unsupported int8 KV`).not.toMatch(/(?:--cache-type-k|-ctk)\s+int8/);
    }
    // Alt-engine attnId parity: Gemma 4 omits vLLM --attention-backend (head_dim=512 > 256), while standard non-MLA models emit vLLM FLASHINFER & SGLang flashinfer
    const cfg1_5090Sweet = resolveWorkbenchConfig(byId["1_1"], HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
    const p1_5090Sweet = estimatePerformance(byId["1_1"], cfg1_5090Sweet, taxonomy, "en");
    const cmds1_5090Sweet = buildWorkbenchCommands(byId["1_1"], cfg1_5090Sweet, p1_5090Sweet, taxonomy, "en");
    const altVllm5090 = cmds1_5090Sweet.find((c) => c.engineId === "vllm")!;
    const altSgl5090 = cmds1_5090Sweet.find((c) => c.engineId === "sglang")!;
    expect(cfg1_5090Sweet.engineId, "basalt primary precondition").toBe("basalt");
    expect(cfg1_5090Sweet.attnId, "basalt primary auto-adjusted attnId").toBe("auto");
    expect(altVllm5090.code, "Gemma 4 basalt->vllm omits --attention-backend for head_dim=512").not.toContain("--attention-backend");
    expect(altVllm5090.code, "vllm omits removed VLLM_ATTENTION_BACKEND env").not.toContain("VLLM_ATTENTION_BACKEND");
    expect(altSgl5090.code, "basalt->sglang on Blackwell emits --attention-backend flashinfer").toContain("--attention-backend flashinfer");
    const mdAltSgl5090 = buildWorkbenchLlmMd({ row: byId["1_1"], hw: HW_PRESET_BY_ID["rtx5090"].hw, cfg: cfg1_5090Sweet, perf: p1_5090Sweet, cmd: altSgl5090, taxonomy, locale: "en" });
    expect(mdAltSgl5090, "alt Markdown aligns Attention to FlashInfer on Blackwell").toContain(taxonomy.attentionKernels.flashinfer.short);
    const cfg10_5090Sweet = resolveWorkbenchConfig(byId["1_10"], HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "sweet" }), taxonomy, "en")!;
    const p10_5090Sweet = estimatePerformance(byId["1_10"], cfg10_5090Sweet, taxonomy, "en");
    const altVllm10 = buildWorkbenchCommands(byId["1_10"], cfg10_5090Sweet, p10_5090Sweet, taxonomy, "en").find((c) => c.engineId === "vllm")!;
    expect(altVllm10.code, "non-MLA standard model alt vllm emits --attention-backend FLASHINFER").toContain("--attention-backend FLASHINFER");
    const cfg10_Quad96 = resolveWorkbenchConfig(byId["1_10"], HW_PRESET_BY_ID["quad96"].hw, mkOv({ wbScenario: "my_rig", wbEngine: "vllm", wbKv: "FP16", wbAttn: "fa2" }), taxonomy, "en")!;
    const p10_Quad96 = estimatePerformance(byId["1_10"], cfg10_Quad96, taxonomy, "en");
    const cmds10_Quad96 = buildWorkbenchCommands(byId["1_10"], cfg10_Quad96, p10_Quad96, taxonomy, "en");
    const altSglQuad96 = cmds10_Quad96.find((c) => c.engineId === "sglang")!;
    expect(cfg10_Quad96.engineId, "quad96 vllm primary precondition").toBe("vllm");
    expect(cfg10_Quad96.attnId, "quad96 vllm primary fa2 precondition").toBe("fa2");
    expect(altSglQuad96.code, "vllm(fa2)->sglang resolves flashinfer").toContain("--attention-backend flashinfer");
    const mdAltSglQuad96 = buildWorkbenchLlmMd({ row: byId["1_10"], hw: HW_PRESET_BY_ID["quad96"].hw, cfg: cfg10_Quad96, perf: p10_Quad96, cmd: altSglQuad96, taxonomy, locale: "en" });
    expect(mdAltSglQuad96, "alt Markdown aligns Attention to FlashInfer").toContain(taxonomy.attentionKernels.flashinfer.short);

    // Unsupported non-NVMe threshold unified at >1e-4 across 0.05G and 0.19997G boundary
    for (const plen of [42972, 45781, 45782] as const) {
      const cfg151Maya = resolveWorkbenchConfig(byId["1_151"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "q2", wbEngine: "maya", wbKv: "FP16", wbSpec: "none", wbPromptLen: plen }), taxonomy, "en")!;
      const p151Maya = estimatePerformance(byId["1_151"], cfg151Maya, taxonomy, "en");
      expect(p151Maya.kind === "llm" && p151Maya.memoryUnsupported, `1_151/rtx12 Maya plen=${plen} memoryUnsupported`).toBe(true);
    }

    // TensorFold on Apple avoids false categorical "does not support NVMe" claim
    const cfg1MacTf = resolveWorkbenchConfig(byId["1_1"], HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "exl5", wbEngine: "tensorfold" }), taxonomy, "en")!;
    const p1MacTf = estimatePerformance(byId["1_1"], cfg1MacTf, taxonomy, "en");
    expect(p1MacTf.kind === "llm" && p1MacTf.memoryUnsupportedReason, "TensorFold Apple reason==tensorfold_unverified").toBe("tensorfold_unverified");
    expect(p1MacTf.bottleneck.detail, "omits categorical NVMe-unsupported claim").not.toContain("does not support host RAM offload or NVMe");
    expect(p1MacTf.bottleneck.detail, "notes unmodeled Apple SSD FSR").toContain("FSR");

    // Local single-node execution on multi-node NVIDIA UMA sets localSingleNode=true
    const nv64x2 = { ...nv64Base, gpus: 2, ram: 128 };
    const cfg15Nv2 = resolveWorkbenchConfig(byId["1_15"], nv64x2, mkOv({ wbScenario: "my_rig", wbEngine: "llamacpp", wbPromptLen: null }), taxonomy, "en")!;
    const p15Nv2 = estimatePerformance(byId["1_15"], cfg15Nv2, taxonomy, "en");
    expect(p15Nv2.kind === "llm" && p15Nv2.localSingleNode, "1_15 NV_UMA 64Gx2 localSingleNode==true").toBe(true);

    // Extreme scenario that fits fully in VRAM omits false RAM Offload label
    const gemma12b = allRows.find((r) => r.slug === "gemma-4-12b-instruct")!;
    const sc12Ext = buildModelScenarios(gemma12b, HW_PRESET_BY_ID["rtx12"].hw, taxonomy, "en").find((s) => s.id === "extreme")!;
    expect(sc12Ext.offloadMode, "gemma-4-12b extreme offloadMode==full").toBe("full");
    expect(sc12Ext.tag, "gemma-4-12b extreme tag omits RAM Offload").not.toContain("RAM Offload");

    // CLI emits resident context notice when active prompt fits but CLI ctx exceeds resident limit (incl. sub-1K exact token floor)
    const cfg230Rtx24_2k = resolveWorkbenchConfig(byId["1_230"], HW_PRESET_BY_ID["rtx24"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "nvfp4", wbEngine: "vllm", wbKv: "FP8", wbSpec: "none", wbPromptLen: 2048 }), taxonomy, "en")!;
    const cmd230_2k = buildWorkbenchCommands(byId["1_230"], cfg230Rtx24_2k, estimatePerformance(byId["1_230"], cfg230Rtx24_2k, taxonomy, "en"), taxonomy, "en")[0].code;
    expect(cmd230_2k, "1_230/rtx24 2K emits Resident Context Notice").toContain("Resident Context Notice");
    expect(cmd230_2k, "preserves explicit --max-model-len").toContain("--max-model-len 32768");
    const cfg12bRtx16Sub1k = resolveWorkbenchConfig(gemma12b, HW_PRESET_BY_ID["rtx16"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "fp8", wbEngine: "vllm", wbPromptLen: 512 }), taxonomy, "en")!;
    const cmd12bSub1k = buildWorkbenchCommands(gemma12b, cfg12bRtx16Sub1k, estimatePerformance(gemma12b, cfg12bRtx16Sub1k, taxonomy, "en"), taxonomy, "en")[0].code;
    expect(cmd12bSub1k, "sub-1K limit reports exact tokens instead of 1K").toContain("913 tokens");
    expect(cmd12bSub1k, "sub-1K limit never recommends unsafe <= 1K").not.toContain("≤ 1K");

    // Fully platform-blocked models mark platformBlocked=true with no foreign engine in Recommender & Compare
    for (const pid of ["cpu128", "epyc_cpu2t"] as const) {
      const ev235Cpu = evaluateModel(byId["2_35"], HW_PRESET_BY_ID[pid].hw, taxonomy, "en");
      expect(ev235Cpu.platformBlocked, `2_35/${pid} platformBlocked==true`).toBe(true);
      expect(ev235Cpu.eng.primaryId, `2_35/${pid} primaryId==null`).toBeNull();
      expect(ev235Cpu.eng.primary, `2_35/${pid} no foreign Basalt`).not.toContain("Basalt");
      expect(ev235Cpu.vramNeed, `2_35/${pid} vramNeed==0`).toBe(0);
    }

    // Manual wbKv / wbSpec preserved for alt CLI & Markdown when primary engine adjusted them
    const cfgOcrManKv = resolveWorkbenchConfig(ocrRow, HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbEngine: "vllm", wbKv: "Q4_0" }), taxonomy, "en")!;
    const pOcrManKv = estimatePerformance(ocrRow, cfgOcrManKv, taxonomy, "en");
    const altLlamaManKv = buildWorkbenchCommands(ocrRow, cfgOcrManKv, pOcrManKv, taxonomy, "en").find((c) => c.engineId === "llamacpp")!;
    expect(altLlamaManKv.code, "alt llama.cpp restores requested q4_0 KV").toContain("--cache-type-k q4_0 --cache-type-v q4_0");
    const mdOcrManKv = buildWorkbenchLlmMd({ row: ocrRow, hw: HW_PRESET_BY_ID["rtx12"].hw, cfg: cfgOcrManKv, perf: pOcrManKv, cmd: altLlamaManKv, taxonomy, locale: "en" });
    expect(mdOcrManKv, "Markdown matches alt llama.cpp Q4_0 KV").toContain("KV Q4_0");
    const cfgQ4ManSpec = resolveWorkbenchConfig(byId["1_4"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbSpec: "ngram" }), taxonomy, "en")!;
    const pQ4ManSpec = estimatePerformance(byId["1_4"], cfgQ4ManSpec, taxonomy, "en");
    const altLlamaNgram = buildWorkbenchCommands(byId["1_4"], cfgQ4ManSpec, pQ4ManSpec, taxonomy, "en").find((c) => c.engineId === "llamacpp")!;
    expect(altLlamaNgram.code, "alt llama.cpp restores requested ngram spec").toContain("--spec-type ngram-simple");

    // Multi-node UMA non-distributed engines fitting 1 node use 1-node physics/speed (matching mac128)
    const nem120 = allRows.find((r) => r.slug === "nemotron-3-5-super-vl-120b-abliterated")!;
    const cfgNem128 = resolveWorkbenchConfig(nem120, HW_PRESET_BY_ID["mac128"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pNem128 = estimatePerformance(nem120, cfgNem128, taxonomy, "en");
    const cfgNem256 = resolveWorkbenchConfig(nem120, HW_PRESET_BY_ID["mac_tb_256"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pNem256 = estimatePerformance(nem120, cfgNem256, taxonomy, "en");
    expect(pNem256.kind === "llm" && pNem256.localSingleNode, "mac_tb_256 Strata localSingleNode==true").toBe(true);
    if (pNem128.kind === "llm" && pNem256.kind === "llm") {
      expect(pNem256.decodeTps, "mac_tb_256 single-node Strata matches mac128 decodeTps").toBeCloseTo(pNem128.decodeTps, 2);
    }

    // Alt CLI exceeding target engine memory embeds explicit VRAM/memory-limit warning
    const q38Next = allRows.find((r) => r.slug === "qwen3-8-flash-next")!;
    const cfgQ38 = resolveWorkbenchConfig(q38Next, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const altVllmQ38 = buildWorkbenchCommands(q38Next, cfgQ38, estimatePerformance(q38Next, cfgQ38, taxonomy, "en"), taxonomy, "en").find((c) => c.engineId === "vllm")!;
    expect(altVllmQ38.code, "unsupported alt vLLM CLI embeds VRAM Limit Exceeded warning").toContain("VRAM Limit Exceeded");

    // Tab 2 Active Config engine & speed match resolveWorkbenchConfig on click (0 engine flip, 0 speed jump)
    const cfg14Dual = resolveWorkbenchConfig(byId["1_4"], HW_PRESET_BY_ID["dual64"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const qm14Dual = buildQuantMatrix(byId["1_4"], HW_PRESET_BY_ID["dual64"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, { mode: "current", currentCfg: cfg14Dual, locale: "en" }, "en");
    const fp8Row14 = qm14Dual.find((m) => m.cand.id === "fp8")!;
    const clicked14Fp8 = resolveWorkbenchConfig(byId["1_4"], HW_PRESET_BY_ID["dual64"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "fp8", wbEngine: null }), taxonomy, "en")!;
    expect(clicked14Fp8.engineId, "1_4/dual64 FP8 click preserves table engine").toBe(fp8Row14.bestEngineId);
    expect(clicked14Fp8.engineId, "1_4/dual64 FP8 picks offload-capable basalt").toBe("basalt");
    const glm47f = allRows.find((r) => r.slug === "z-ai-glm-4-7-flash")!;
    const cfgGlm5090 = resolveWorkbenchConfig(glm47f, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const qmGlm5090 = buildQuantMatrix(glm47f, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, { mode: "current", currentCfg: cfgGlm5090, locale: "en" }, "en");
    const nvfp4Glm = qmGlm5090.find((m) => m.cand.id === "nvfp4")!;
    const clickedGlmNvfp4 = resolveWorkbenchConfig(glm47f, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "nvfp4", wbEngine: null }), taxonomy, "en")!;
    const clickedGlmPerf = estimatePerformance(glm47f, clickedGlmNvfp4, taxonomy, "en");
    if (nvfp4Glm.perf?.kind === "llm" && clickedGlmPerf.kind === "llm") {
      expect(Math.abs(nvfp4Glm.perf.decodeTps - clickedGlmPerf.decodeTps), "GLM-4.7-Flash NVFP4 speed matches click").toBeLessThan(0.5);
    }

    // Media UMA placement never exceeds physical RAM & CPU-only allocates 0G VRAM
    const mmH3 = allRows.find((r) => r.slug === "minimax-h3-image")!;
    const cmpMmMac36 = buildCompareItems([mmH3], HW_PRESET_BY_ID["mac36"].hw, taxonomy, 2048, 128, "en")[0];
    expect(cmpMmMac36.ev.status, "minimax-h3-image/mac36 not green when TE exceeds 36G").toBe("over");
    if (cmpMmMac36.perf?.kind === "media") {
      expect(cmpMmMac36.perf.vramWeightGb + cmpMmMac36.perf.vramKvGb + cmpMmMac36.perf.ramOffloadGb, "UMA total <= usableRam").toBeLessThanOrEqual(getHwBudget(HW_PRESET_BY_ID["mac36"].hw, "en").usableRam + 1e-4);
    }
    const cfgMediaCpu = resolveWorkbenchConfig(byId["1_98"], HW_PRESET_BY_ID["cpu128"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pMediaCpu = estimatePerformance(byId["1_98"], cfgMediaCpu, taxonomy, "en");
    expect(pMediaCpu.vramWeightGb + pMediaCpu.vramKvGb, "CPU-only media VRAM == 0").toBe(0);

    // Platform-blocked config produces empty context curve (no bogus RAM offload from 2K)
    const cfgDsBlocked = resolveWorkbenchConfig(dsv32, HW_PRESET_BY_ID["mac_tb_1t"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "fp8_nat" }), taxonomy, "en")!;
    expect(buildContextCurve(dsv32, cfgDsBlocked, taxonomy, "en"), "blocked config yields empty curve").toEqual([]);

    // RAM-spilled KV is charged at host RAM bandwidth rather than VRAM bandwidth
    const cfgGlimRtx12 = resolveWorkbenchConfig(byId["1_157"], HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "q3", wbEngine: "llamacpp", wbKv: "FP16", wbPromptLen: 131072 }), taxonomy, "en")!;
    const pGlimRtx12 = estimatePerformance(byId["1_157"], cfgGlimRtx12, taxonomy, "en");
    expect(pGlimRtx12.kind === "llm" && pGlimRtx12.decodeTps < 2.2, "RAM-spilled KV timed at RAM bandwidth (<2.2 tok/s vs 2.72)").toBe(true);

    // === v30 Regression Suite ===
    // Blocked my_rig clears foreign engine/reqs in Tab 1, and blocked perf/Markdown emit zero synthetic placement
    for (const [rid, pid] of [["2_35", "cpu128"], ["2_26", "epyc_cpu2t"]] as const) {
      const scRig = buildModelScenarios(byId[rid], HW_PRESET_BY_ID[pid].hw, taxonomy, "en").find((s) => s.id === "my_rig")!;
      expect(scRig.platformBlocked, `${rid}/${pid} my_rig platformBlocked==true`).toBe(true);
      expect(scRig.engineId, `${rid}/${pid} my_rig engineId empty`).toBe("");
      expect(scRig.vramReq, `${rid}/${pid} my_rig vramReq==0`).toBe(0);
      expect(scRig.ramReq, `${rid}/${pid} my_rig ramReq==0`).toBe(0);
      const cfgBlk = resolveWorkbenchConfig(byId[rid], HW_PRESET_BY_ID[pid].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
      const pBlk = estimatePerformance(byId[rid], cfgBlk, taxonomy, "en");
      expect(pBlk.vramWeightGb + pBlk.ramOffloadGb + pBlk.ssdSpillGb, `${rid}/${pid} blocked perf placement==0`).toBe(0);
      const mdBlk = buildWorkbenchLlmMd({ row: byId[rid], hw: HW_PRESET_BY_ID[pid].hw, cfg: cfgBlk, perf: pBlk, cmd: null, taxonomy, locale: "en" });
      expect(mdBlk, `${rid}/${pid} Markdown reports N/A Memory Split`).toContain("Memory Split**: N/A (Platform Unsupported");
      expect(mdBlk, `${rid}/${pid} Markdown omits synthetic RAM GB`).not.toMatch(/Memory Split\*\*: VRAM/);
    }
    const q38Big = allRows.find((r) => r.slug === "qwen3-8-2-4t-a95b")!;
    const cfgQ38ExlBlk = resolveWorkbenchConfig(q38Big, HW_PRESET_BY_ID["cpu128"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "exl5" }), taxonomy, "en")!;
    const pQ38ExlBlk = estimatePerformance(q38Big, cfgQ38ExlBlk, taxonomy, "en");
    expect(pQ38ExlBlk.ramOffloadGb, "qwen3-8-2-4t-a95b/cpu128/exl5 zero synthetic 1663G RAM").toBe(0);

    // SGLang aligns attention kernel metadata, speed, and CLI to valid runtime backend (Blackwell->FlashInfer; Ada non-MLA FP16->FA3)
    const q359b = allRows.find((r) => r.slug === "qwen3-5-9b")!;
    const cfgQ359 = resolveWorkbenchConfig(q359b, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pQ359 = estimatePerformance(q359b, cfgQ359, taxonomy, "en");
    const altSglQ359 = buildWorkbenchCommands(q359b, cfgQ359, pQ359, taxonomy, "en").find((c) => c.engineId === "sglang")!;
    const mdAltSglQ359 = buildWorkbenchLlmMd({ row: q359b, hw: HW_PRESET_BY_ID["rtx5090"].hw, cfg: cfgQ359, perf: pQ359, cmd: altSglQ359, taxonomy, locale: "en" });
    expect(altSglQ359.code, "SGLang alt on Blackwell emits --attention-backend flashinfer").toContain("--attention-backend flashinfer");
    expect(mdAltSglQ359, "SGLang alt Markdown reports FlashInfer (not FA4/FA3)").toContain(taxonomy.attentionKernels.flashinfer.short);
    expect(mdAltSglQ359, "SGLang alt Markdown omits FA4").not.toContain(taxonomy.attentionKernels.fa4.short);
    const g431 = allRows.find((r) => r.slug === "gemma-4-31b-instruct")!;
    const cfgG4SglFa4 = resolveWorkbenchConfig(g431, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "my_rig", wbEngine: "sglang", wbAttn: "fa4" }), taxonomy, "en")!;
    const cfgG4SglFi = resolveWorkbenchConfig(g431, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "my_rig", wbEngine: "sglang", wbAttn: "flashinfer" }), taxonomy, "en")!;
    expect(cfgG4SglFa4.attnId, "SGLang direct fa4 on Blackwell normalizes to flashinfer").toBe("flashinfer");
    expect(cfgG4SglFa4.attnAutoAdjusted, "SGLang direct fa4 marks attnAutoAdjusted").toBe(true);
    const pG4Fa4 = estimatePerformance(g431, cfgG4SglFa4, taxonomy, "en");
    const pG4Fi = estimatePerformance(g431, cfgG4SglFi, taxonomy, "en");
    if (pG4Fa4.kind === "llm" && pG4Fi.kind === "llm") {
      expect(pG4Fa4.decodeTps, "SGLang fa4 vs flashinfer on Blackwell identical decodeTps").toBe(pG4Fi.decodeTps);
    }
    const cfgQ359AdaFa4 = resolveWorkbenchConfig(q359b, HW_PRESET_BY_ID["rtx24"].hw, mkOv({ wbScenario: "my_rig", wbEngine: "sglang", wbKv: "FP16", wbAttn: "fa4" }), taxonomy, "en")!;
    expect(cfgQ359AdaFa4.attnId, "SGLang Ada non-MLA FP16 fa4 normalizes to fa3").toBe("fa3");

    // WorkbenchView guards active-row re-select and deduplicates blocked reason cards
    const wbViewSrcV30 = fs.readFileSync(path.join(APP_ROOT, "src/views/WorkbenchView.tsx"), "utf-8");
    expect(wbViewSrcV30, "pickQuant guards active quantId re-select").toContain("if (quantId === cfg.quant.id) return;");
    expect(wbViewSrcV30, "deduplicates blocked reason card in Tab 3").toContain("!(isLlm && (curve.length >= 2 || isEngineBlocked))");

    // UMA media sequential peak preserves exact TE excess (MiniMax-H3-Image on mac36=5.7415G, mac24=16.7015G)
    const cfgMm36 = resolveWorkbenchConfig(mmH3, HW_PRESET_BY_ID["mac36"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pMm36 = estimatePerformance(mmH3, cfgMm36, taxonomy, "en");
    expect(pMm36.kind === "media" && pMm36.memoryUnsupported, "minimax-h3-image/mac36 memoryUnsupported==true").toBe(true);
    expect(pMm36.ssdSpillGb, "minimax-h3-image/mac36 exact spill 5.7415G").toBeCloseTo(5.7415, 2);
    const cfgMm24 = resolveWorkbenchConfig(mmH3, HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pMm24 = estimatePerformance(mmH3, cfgMm24, taxonomy, "en");
    expect(pMm24.ssdSpillGb, "minimax-h3-image/mac24 exact spill 16.7015G").toBeCloseTo(16.7015, 2);

    // Media fit/perf/CLI parity across discrete BlockSwap, no-NVMe spill, and active quant change
    const pan2 = allRows.find((r) => r.slug === "pan2")!;
    const cfgPanRtx12 = resolveWorkbenchConfig(pan2, HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const qmPanRtx12 = buildQuantMatrix(pan2, HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, { mode: "current", currentCfg: cfgPanRtx12, locale: "en" }, "en");
    const panQ5Rtx12 = qmPanRtx12.find((m) => m.cand.id === "gguf_q5")!;
    expect(panQ5Rtx12.fitStatus, "pan2/rtx12 Q5_K_M marked over (not hybrid BlockSwap)").toBe("over");
    expect(panQ5Rtx12.perf?.kind === "media" && panQ5Rtx12.perf.ssdSpillGb > 0.7 && panQ5Rtx12.perf.memoryUnsupported, "pan2/rtx12 Q5 spill >0.7G & unsupported").toBe(true);

    const cfgPanMac24 = resolveWorkbenchConfig(pan2, HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pPanMac24 = estimatePerformance(pan2, cfgPanMac24, taxonomy, "en");
    expect(pPanMac24.kind === "media" && pPanMac24.memoryUnsupported && pPanMac24.totalSec === 0, "pan2/mac24 no-NVMe spill omits time").toBe(true);
    const cmdPanMac24 = buildWorkbenchCommands(pan2, cfgPanMac24, pPanMac24, taxonomy, "en")[0];
    expect(cmdPanMac24.code, "pan2/mac24 ComfyUI CLI warns Memory Limit Exceeded").toContain("Memory Limit Exceeded");
    const mdPanMac24 = buildWorkbenchLlmMd({ row: pan2, hw: HW_PRESET_BY_ID["mac24"].hw, cfg: cfgPanMac24, perf: pPanMac24, cmd: cmdPanMac24, taxonomy, locale: "en" });
    expect(mdPanMac24, "pan2/mac24 Markdown reports Over Memory (not NVMe)").toContain("Over Memory");
    expect(mdPanMac24, "pan2/mac24 Markdown omits NVMe spill label").not.toMatch(/· NVMe [0-9]/);

    const flux2 = allRows.find((r) => r.slug === "flux-2-dev")!;
    const cfgFluxBf16 = resolveWorkbenchConfig(flux2, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "bf16" }), taxonomy, "en")!;
    const cmdFluxBf16 = buildWorkbenchCommands(flux2, cfgFluxBf16, estimatePerformance(flux2, cfgFluxBf16, taxonomy, "en"), taxonomy, "en")[0].code;
    expect(cmdFluxBf16, "flux-2-dev/rtx5090 BF16 emits --lowvram").toContain("--lowvram");
    expect(cmdFluxBf16, "flux-2-dev/rtx5090 BF16 omits stale --highvram").not.toContain("--highvram");
    const cfgPanMac36Q5 = resolveWorkbenchConfig(pan2, HW_PRESET_BY_ID["mac36"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q5" }), taxonomy, "en")!;
    const pPanMac36Q5 = estimatePerformance(pan2, cfgPanMac36Q5, taxonomy, "en");
    const qmPanMac36 = buildQuantMatrix(pan2, HW_PRESET_BY_ID["mac36"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q5" }), taxonomy, { mode: "current", currentCfg: cfgPanMac36Q5, locale: "en" }, "en");
    const rowPanMac36Q5 = qmPanMac36.find((m) => m.cand.id === "gguf_q5")!;
    if (pPanMac36Q5.kind === "media" && rowPanMac36Q5.perf?.kind === "media") {
      expect(Math.abs(pPanMac36Q5.totalSec - rowPanMac36Q5.perf.totalSec), "pan2/mac36 Q5 table == Tab 3 totalSec").toBeLessThan(1e-6);
    }
    expect(buildWorkbenchCommands(pan2, cfgPanMac36Q5, pPanMac36Q5, taxonomy, "en")[0].code, "pan2/mac36 Q5 emits --lowvram").toContain("--lowvram");

    // Non-LLM (Audio/RAG) placement respects physical caps and separates overflow into ssdSpillGb
    const zonos = allRows.find((r) => r.slug === "zyphra-zonos3-small-61b-audio-moe")!;
    const cfgZonosMac24 = resolveWorkbenchConfig(zonos, HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pZonosMac24 = estimatePerformance(zonos, cfgZonosMac24, taxonomy, "en");
    expect(pZonosMac24.vramWeightGb + pZonosMac24.vramKvGb, "zonos/mac24 GPU pool <= 16G").toBeLessThanOrEqual(16.0 + 1e-4);
    expect(pZonosMac24.ramOffloadGb, "zonos/mac24 UMA RAM offload == 0").toBe(0);
    expect(pZonosMac24.ssdSpillGb, "zonos/mac24 spill > 25G").toBeGreaterThan(25.0);
    expect(pZonosMac24.kind === "audio" && pZonosMac24.memoryUnsupported && pZonosMac24.rtf === 0, "zonos/mac24 RTF omitted when over memory").toBe(true);
    const cfgZonosRtx12 = resolveWorkbenchConfig(zonos, HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pZonosRtx12 = estimatePerformance(zonos, cfgZonosRtx12, taxonomy, "en");
    expect(pZonosRtx12.ramOffloadGb, "zonos/rtx12 RAM <= 28G usableRam").toBeLessThanOrEqual(28.0 + 1e-4);
    expect(pZonosRtx12.ssdSpillGb, "zonos/rtx12 spill > 2.5G").toBeGreaterThan(2.5);

    // CPU-only media TE ratio unified at 0.55 across Recommender, Tab 1, and perf placement
    for (const [rid, pid] of [["1_106", "cpu128"], ["1_98", "epyc_cpu2t"]] as const) {
      const evCpu = evaluateModel(byId[rid], HW_PRESET_BY_ID[pid].hw, taxonomy, "en");
      const cfgCpu = resolveWorkbenchConfig(byId[rid], HW_PRESET_BY_ID[pid].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
      const pCpu = estimatePerformance(byId[rid], cfgCpu, taxonomy, "en");
      expect(evCpu.ramNeed, `${rid}/${pid} ev.ramNeed == perf total`).toBeCloseTo(pCpu.ramOffloadGb + pCpu.ssdSpillGb, 3);
    }

    // Discrete multi-GPU non-distributed runs use multi-GPU copy (never multi-node / 2-node cluster)
    const q435 = allRows.find((r) => r.slug === "qwen4-35b-a3b")!;
    const cfgQ4Dual = resolveWorkbenchConfig(q435, HW_PRESET_BY_ID["dual64"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "fp8", wbEngine: "basalt" }), taxonomy, "en")!;
    const pQ4Dual = estimatePerformance(q435, cfgQ4Dual, taxonomy, "en");
    const cmdQ4Dual = buildWorkbenchCommands(q435, cfgQ4Dual, pQ4Dual, taxonomy, "en")[0];
    const mdQ4Dual = buildWorkbenchLlmMd({ row: q435, hw: HW_PRESET_BY_ID["dual64"].hw, cfg: cfgQ4Dual, perf: pQ4Dual, cmd: cmdQ4Dual, taxonomy, locale: "en" });
    expect(pQ4Dual.formulaNotes.join(" "), "dual64 formulaNotes says multi-GPU (not multi-node)").not.toMatch(/multi-node|\b2 nodes\b/i);
    expect(cmdQ4Dual.code, "dual64 CLI avoids 2-node cluster").not.toMatch(/2-node|multi-node/i);
    expect(mdQ4Dual, "dual64 Markdown says 2× GPU (not 2-node)").toContain("2× GPU");
    expect(mdQ4Dual, "dual64 Markdown omits 2-node").not.toContain("2-node");

    // formulaNotes explicitly separates weight tier split from KV tier split
    if (pGlimRtx12.kind === "llm") {
      const readLine = pGlimRtx12.formulaNotes.find((n) => n.startsWith("Active reads/token:")) || "";
      expect(readLine, "weight split attaches to weights").toMatch(/weights 13\.70 GB \([^)]*VRAM 0% \/ RAM 100%\)/);
      expect(readLine, "KV split attaches to KV").toMatch(/KV 17\.50 GB \(VRAM 39% \/ RAM 61%\)/);
    }

    // UMA media over preserves full sequential peak in Recommender, Tab 1 & Markdown (MiniMax-H3-Image on mac36/mac24 = 36.7015G)
    for (const pid of ["mac36", "mac24"] as const) {
      const evMmUma = evaluateModel(mmH3, HW_PRESET_BY_ID[pid].hw, taxonomy, "en");
      expect(evMmUma.status, `minimax-h3-image/${pid} over`).toBe("over");
      expect(evMmUma.vramNeed + evMmUma.ramNeed, `minimax-h3-image/${pid} ev demand == 36.7015G`).toBeCloseTo(36.7015, 2);
      const scMmRig = buildModelScenarios(mmH3, HW_PRESET_BY_ID[pid].hw, taxonomy, "en").find((s) => s.id === "my_rig")!;
      expect(scMmRig.vramReq + scMmRig.ramReq, `minimax-h3-image/${pid} Tab 1 my_rig demand == 36.7015G`).toBeCloseTo(36.7015, 2);
    }

    // BlockSwap minimum GPU VRAM failure omits time/ranking/adds CLI warning; Recommender distinguishes installed GPU min & total demand
    const evPanRtx12 = evaluateModel(pan2, HW_PRESET_BY_ID["rtx12"].hw, taxonomy, "en");
    expect(evPanRtx12.status, "pan2/rtx12 over").toBe("over");
    expect(evPanRtx12.speedNote, "pan2/rtx12 does not label total 36G as min host RAM").not.toContain("/ RAM 36G");
    expect(evPanRtx12.speedNote, "pan2/rtx12 reports installed GPU min & total demand").toMatch(/Min 14G\+ GPU.*Need 36\.2G total/);
    const pPanRtx12 = estimatePerformance(pan2, cfgPanRtx12, taxonomy, "en");
    expect(pPanRtx12.kind === "media" && pPanRtx12.memoryUnsupported && pPanRtx12.memoryUnsupportedReason === "below_min_swap_vram" && pPanRtx12.totalSec === 0, "pan2/rtx12 Q4 omits time due to below_min_swap_vram").toBe(true);
    expect(buildWorkbenchCommands(pan2, cfgPanRtx12, pPanRtx12, taxonomy, "en")[0].code, "pan2/rtx12 Q4 CLI warns Below BlockSwap Minimum VRAM").toContain("Below BlockSwap Minimum VRAM");
    const mova720 = allRows.find((r) => r.slug === "mova-720p")!;
    const cmpPanMova = buildCompareItems([pan2, mova720], HW_PRESET_BY_ID["rtx12"].hw, taxonomy, 8192, 512, "en");
    expect(canCompareSpeed(cmpPanMova[0], cmpPanMova[1]), "pan2 vs mova-720p on rtx12 cannot compare speed").toBe(false);
    expect(computeCompareDelta(cmpPanMova[0], cmpPanMova[1], "en")?.text, "same-role media over reports memory/VRAM limit (not Different role/unit)").toContain("memory/VRAM limit");
    // 16G GPU + 32G RAM (same 32G host RAM as rtx12) passes pan2 as hybrid
    const evPan16g32r = evaluateModel(pan2, { ...HW_PRESET_BY_ID["rtx12"].hw, vram: 16 }, taxonomy, "en");
    expect(evPan16g32r.status, "pan2 on 16G GPU + 32G RAM fits hybrid").toBe("hybrid");

    // All media virtual rigs (extreme / sweet / optimal) satisfy their own default quantization requirements
    const flux1 = allRows.find((r) => r.slug === "flux-1-dev")!;
    for (const [mRow, pid, scId, expectedFit] of [
      [flux1, "rtx12", "extreme", "non-over"],
      [pan2, "rtx12", "extreme", "non-over"],
      [pan2, "mac36", "sweet", "full"],
      [flux1, "rtx12", "sweet", "full"],
      [mmH3, "mac36", "sweet", "full"],
    ] as const) {
      const scCfg = resolveWorkbenchConfig(mRow, HW_PRESET_BY_ID[pid].hw, mkOv({ wbScenario: scId }), taxonomy, "en")!;
      const scQm = buildQuantMatrix(mRow, HW_PRESET_BY_ID[pid].hw, mkOv({ wbScenario: scId }), taxonomy, { mode: "current", currentCfg: scCfg, locale: "en" }, "en");
      const activeRow = scQm.find((m) => m.cand.id === scCfg.quant.id)!;
      if (expectedFit === "full") {
        expect(activeRow.fitStatus, `${mRow.slug}/${pid}/${scId} active row is full`).toBe("full");
      } else {
        expect(activeRow.fitStatus, `${mRow.slug}/${pid}/${scId} active row is not over`).not.toBe("over");
      }
      const scPerf = estimatePerformance(mRow, scCfg, taxonomy, "en");
      expect(scPerf.kind === "media" && !scPerf.memoryUnsupported && scPerf.ssdSpillGb <= 1e-4, `${mRow.slug}/${pid}/${scId} perf runnable with 0 spill`).toBe(true);
    }

    // Non-LLM tight-headroom (<1.5G) runs are hybrid/runnable, distinct from true physical overflow
    const evWemmMac36 = evaluateModel(byId["1_197"], HW_PRESET_BY_ID["mac36"].hw, taxonomy, "en");
    expect(evWemmMac36.status, "1_197/mac36 tight headroom is hybrid (runnable)").toBe("hybrid");
    expect(evWemmMac36.badge, "1_197/mac36 badge marks Tight VRAM").toContain("Tight VRAM");
    const evWemmMac24 = evaluateModel(byId["1_197"], HW_PRESET_BY_ID["mac24"].hw, taxonomy, "en");
    expect(evWemmMac24.status, "1_197/mac24 true physical overflow stays over").toBe("over");

    // Same-role media comparison with one side over memory does not emit Different role/unit
    const cmpMmFlux = buildCompareItems([mmH3, flux1], HW_PRESET_BY_ID["mac36"].hw, taxonomy, 8192, 512, "en");
    const deltaMmFlux = computeCompareDelta(cmpMmFlux[0], cmpMmFlux[1], "en");
    expect(deltaMmFlux?.text, "minimax-h3-image vs flux-1-dev on mac36 omits Different role/unit").not.toContain("Different role/unit");
    expect(deltaMmFlux?.text, "minimax-h3-image vs flux-1-dev on mac36 states memory/VRAM limit").toContain("memory/VRAM limit");
    expect(computeCompareDelta(cmpMmFlux[0], cmpMmFlux[0], "en"), "self-compare returns null").toBeNull();

    // UMA TE peak omits bogus DiT Act/VAE split & full-resident DiT with RAM TE avoids BlockSwap bottleneck
    const cfgMm48 = resolveWorkbenchConfig(mmH3, HW_PRESET_BY_ID["mac48"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pMm48 = estimatePerformance(mmH3, cfgMm48, taxonomy, "en");
    expect(pMm48.kind === "media" && pMm48.peakStage === "te" && pMm48.vramKvGb === 0, "minimax-h3-image/mac48 TE peak sets vramKvGb==0").toBe(true);
    expect(pMm48.vramWeightGb + pMm48.ramOffloadGb, "minimax-h3-image/mac48 conserves 36.7015G TE peak").toBeCloseTo(36.7015, 2);
    expect(pMm48.bottleneck.label, "minimax-h3-image/mac48 full DiT avoids BlockSwap bottleneck").not.toContain("BlockSwap");
    const cfgFluxRtx12 = resolveWorkbenchConfig(flux1, HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pFluxRtx12 = estimatePerformance(flux1, cfgFluxRtx12, taxonomy, "en");
    expect(pFluxRtx12.bottleneck.label, "flux-1-dev/rtx12 Q4 full DiT avoids BlockSwap bottleneck").not.toContain("BlockSwap");

    // CPU-only media generation does not charge synthetic 24 GB/s PCIe swap per step (invariant to TE size)
    const cfgMmCpu = resolveWorkbenchConfig(mmH3, HW_PRESET_BY_ID["cpu128"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const pMmCpu = estimatePerformance(mmH3, cfgMmCpu, taxonomy, "en");
    const mmH3HalfTe = { ...mmH3, inf: { ...mmH3.inf, te_gb: (mmH3.inf.te_gb || 0) / 2 } };
    const pMmCpuHalfTe = estimatePerformance(mmH3HalfTe, cfgMmCpu, taxonomy, "en");
    if (pMmCpu.kind === "media" && pMmCpuHalfTe.kind === "media") {
      expect(pMmCpu.secPerStep, "CPU-only media secPerStep independent of TE size (zero synthetic PCIe)").toBeCloseTo(pMmCpuHalfTe.secPerStep, 6);
    }

    // fmtRam formats fractional inputs cleanly without IEEE-754 trailing noise
    expect(fmtRam(10.700000000000001), "fmtRam cleans 10.700000000000001").toBe("10.7G");
    expect(fmtRam(2.701500000000003), "fmtRam cleans 2.701500000000003").toBe("2.7G");

    // Blocked engine omits synthetic KV/spec/attention settings in config and Markdown
    const q4Cyber = allRows.find((r) => r.slug === "qwen4-35b-a3b-cybersecurity")!;
    const cfgCyberBlk = resolveWorkbenchConfig(q4Cyber, HW_PRESET_BY_ID["cpu128"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    expect(cfgCyberBlk.engineBlocked, "qwen4-35b-a3b-cybersecurity/cpu128 blocked").toBe(true);
    expect(cfgCyberBlk.kv, "blocked config sets kv == '-'").toBe("-");
    expect(cfgCyberBlk.specId, "blocked config sets specId == 'none'").toBe("none");
    expect(cfgCyberBlk.attnAutoAdjusted, "blocked config sets attnAutoAdjusted == false").toBe(false);
    const mdCyberBlk = buildWorkbenchLlmMd({ row: q4Cyber, hw: HW_PRESET_BY_ID["cpu128"].hw, cfg: cfgCyberBlk, perf: estimatePerformance(q4Cyber, cfgCyberBlk, taxonomy, "en"), cmd: null, taxonomy, locale: "en" });
    expect(mdCyberBlk, "blocked Markdown omits synthetic KV INT8").toContain("KV - (Not Applied)");
    expect(mdCyberBlk, "blocked Markdown marks Speculative/Attention N/A").toContain("N/A (Platform Unsupported)");

    // === v32 Regression Suite ===
    // Exact BlockSwap floor (9.2G -> usable 7.999999999999999 vs min 8G) passes; 0.01G shortfall stays blocked with distinct precision & <0.1G deficit
    const hwFluxExact = { ...HW_PRESET_BY_ID["rtx12"].hw, vram: 9.2, ram: 32 };
    const evFluxExact = evaluateModel(flux1, hwFluxExact, taxonomy, "en");
    expect(evFluxExact.status, "flux-1-dev at exact 9.2G floor fits hybrid").toBe("hybrid");
    const cfgFluxExact = resolveWorkbenchConfig(flux1, hwFluxExact, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pFluxExact = estimatePerformance(flux1, cfgFluxExact, taxonomy, "en");
    expect(pFluxExact.kind === "media" && !pFluxExact.memoryUnsupported && pFluxExact.totalSec > 0, "flux-1-dev 9.2G computes positive time").toBe(true);
    expect(buildWorkbenchCommands(flux1, cfgFluxExact, pFluxExact, taxonomy, "en")[0].code, "flux-1-dev 9.2G omits floor warning").not.toContain("Below BlockSwap Minimum VRAM");
    const hwPanShort = { ...HW_PRESET_BY_ID["rtx12"].hw, vram: 13.19, ram: 256 };
    const cfgPanShort = resolveWorkbenchConfig(pan2, hwPanShort, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pPanShort = estimatePerformance(pan2, cfgPanShort, taxonomy, "en");
    expect(pPanShort.kind === "media" && pPanShort.memoryUnsupported && pPanShort.memoryUnsupportedReason === "below_min_swap_vram", "pan2 13.19G blocked").toBe(true);
    expect(pPanShort.bottleneck.label, "pan2 13.19G differentiates 11.99G < 12.00G").toContain("11.99G < 12.00G");
    expect(pPanShort.bottleneck.detail, "pan2 13.19G reports <0.1G deficit (never 0.0G)").toContain("<0.1G");
    expect(fmtVramComparePair(11.99, 12.0), "fmtVramComparePair upgrades precision").toEqual(["11.99G", "12.00G"]);

    // Tight Pareto-minimal media extreme rig (one step below fails) + execution mode copy matches actual swapTrafficGb
    const scPanExt = buildModelScenarios(pan2, HW_PRESET_BY_ID["rtx12"].hw, taxonomy, "en").find((s) => s.id === "extreme")!;
    expect(scPanExt.vramReq, "pan2 extreme minVram == 14").toBe(14);
    expect(scPanExt.ramReq, "pan2 extreme minRam == 28").toBe(28);
    expect(scPanExt.offloadMode, "pan2 extreme requires BlockSwap hybrid").toBe("hybrid");
    const sc129Ext = buildModelScenarios(byId["1_129"], HW_PRESET_BY_ID["rtx12"].hw, taxonomy, "en").find((s) => s.id === "extreme")!;
    expect(sc129Ext.vramReq, "1_129 extreme minVram == 8").toBe(8);
    expect(sc129Ext.ramReq, "1_129 extreme minRam == 8").toBe(8);
    expect(sc129Ext.offloadMode, "1_129 extreme full resident").toBe("full");
    const flux3Klein = allRows.find((r) => r.slug === "flux-3-image-klein")!;
    const scF3kExt = buildModelScenarios(flux3Klein, HW_PRESET_BY_ID["rtx12"].hw, taxonomy, "en").find((s) => s.id === "extreme")!;
    expect(scF3kExt.offloadMode, "flux-3-image-klein extreme aligns full resident").toBe("full");
    expect(scF3kExt.quantLabel, "flux-3-image-klein extreme omits BlockSwap 20").not.toContain("BlockSwap");
    expect(scF3kExt.desc, "flux-3-image-klein extreme omits removed --normalvram").not.toContain("--normalvram");
    expect(scF3kExt.desc, "flux-3-image-klein extreme omits --lowvram").not.toContain("--lowvram");
    expect(scF3kExt.desc, "flux-3-image-klein extreme references default VRAM mode").toContain("default VRAM mode");

    // RAM-only shortage keeps current GPU (never asks for larger GPU); UMA searches from 8G; usable floor never rounds down
    const flux2Klein = allRows.find((r) => r.slug === "flux-2-klein-4b")!;
    const evF2k88 = evaluateModel(flux2Klein, { ...HW_PRESET_BY_ID["rtx12"].hw, vram: 8, ram: 8 }, taxonomy, "en");
    expect(evF2k88.status, "FLUX.2-klein-4B 8G/8G over due to TE RAM").toBe("over");
    expect(evF2k88.speedNote, "FLUX.2-klein-4B 8G/8G asks for RAM 9G+ (not 10G+ GPU)").toContain("Min RAM 9G+");
    expect(evF2k88.speedNote, "FLUX.2-klein-4B 8G/8G confirms current GPU OK").not.toContain("Min 10G+ GPU");
    expect(evaluateModel(flux2Klein, { ...HW_PRESET_BY_ID["rtx12"].hw, vram: 8, ram: 9 }, taxonomy, "en").status, "FLUX.2-klein-4B 8G/9G passes full").toBe("full");
    expect(getMediaMinUmaRamGb((flux2Klein.inf.bf16_eq_gb || 16) * 0.31, flux2Klein.inf.te_gb || 0, flux2Klein.inf.role, "amd_apu", "en"), "FLUX.2-klein-4B AMD APU min UMA == 11G").toBe(11);
    expect(fmtMinFloorGb(11.490775), "usable floor 11.490775 never rounds down to 11").toBe("11.5");

    // Recommender quick summary guards memoryUnsupported before formatting zero RTF / chunks/s / media range
    const quickZonos = formatPerfQuickSummary(pZonosMac24, "en");
    expect(quickZonos.isUnsupported, "zonos/mac24 quick summary unsupported").toBe(true);
    expect(quickZonos.label, "zonos/mac24 quick summary omits RTF 0.00").not.toContain("RTF 0.00");
    expect(quickZonos.detail, "zonos/mac24 quick summary omits Faster than real-time").not.toContain("Faster than real-time");
    const cfgWemm24 = resolveWorkbenchConfig(byId["1_197"], HW_PRESET_BY_ID["mac24"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const quickWemm24 = formatPerfQuickSummary(estimatePerformance(byId["1_197"], cfgWemm24, taxonomy, "en"), "en");
    expect(quickWemm24.isUnsupported, "1_197/mac24 quick summary unsupported").toBe(true);
    expect(quickWemm24.label, "1_197/mac24 omits 0 chunks/s").not.toContain("chunks/s");
    const quickPan12 = formatPerfQuickSummary(pPanRtx12, "en");
    expect(quickPan12.isUnsupported, "pan2/rtx12 quick summary unsupported").toBe(true);
    expect(quickPan12.detail, "pan2/rtx12 omits empty Range").not.toContain("Range");

    // Multi-node media pooled estimate (ComfyUI lacks distributed CLI) emits warnings in perf, CLI, and Markdown
    const hyImg3 = allRows.find((r) => r.slug === "hunyuanimage-3-0-instruct")!;
    const cfgHySpark2 = resolveWorkbenchConfig(hyImg3, HW_PRESET_BY_ID["dgx_spark_x2"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "bf16" }), taxonomy, "en")!;
    const pHySpark2 = estimatePerformance(hyImg3, cfgHySpark2, taxonomy, "en");
    expect(pHySpark2.kind === "media" && pHySpark2.virtualMultiNode && pHySpark2.singleNodeExceeds, "hunyuanimage-3-0-instruct/dgx_spark_x2 BF16 flags virtualMultiNode & singleNodeExceeds").toBe(true);
    expect(pHySpark2.bottleneck.label, "bottleneck discloses Virtual Multi-Node Estimate").toContain("Virtual Multi-Node Estimate");
    const cmdHySpark2 = buildWorkbenchCommands(hyImg3, cfgHySpark2, pHySpark2, taxonomy, "en")[0];
    expect(cmdHySpark2.code, "CLI embeds Multi-Node Virtual Estimate warning").toContain("Multi-Node Virtual Estimate");
    const mdHySpark2 = buildWorkbenchLlmMd({ row: hyImg3, hw: HW_PRESET_BY_ID["dgx_spark_x2"].hw, cfg: cfgHySpark2, perf: pHySpark2, cmd: cmdHySpark2, taxonomy, locale: "en" });
    expect(mdHySpark2, "Markdown embeds Execution Scope Virtual pooled 2-node estimate").toContain("Execution Scope**: Virtual pooled 2-node estimate");

    // CPU-only media fitting in RAM is hybrid (consistent across Recommender, Tab 2, Compare), while true RAM overflow stays over
    const evMmCpu = evaluateModel(mmH3, HW_PRESET_BY_ID["cpu128"].hw, taxonomy, "en");
    expect(evMmCpu.status, "minimax-h3-image/cpu128 fitting Q4 is hybrid (runnable)").toBe("hybrid");
    const qmMmCpu = buildQuantMatrix(mmH3, HW_PRESET_BY_ID["cpu128"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, { mode: "current", currentCfg: cfgMmCpu, locale: "en" }, "en");
    expect(qmMmCpu.find((m) => m.cand.id === "gguf_q4")!.fitStatus, "Tab 2 Q4 on cpu128 is hybrid").toBe("hybrid");
    const evHyCpu64 = evaluateModel(hyImg3, { ...HW_PRESET_BY_ID["cpu128"].hw, ram: 32 }, taxonomy, "en");
    expect(evHyCpu64.status, "hunyuanimage-3-0-instruct on 32G CPU RAM stays over").toBe("over");
    expect(calcMediaPlacement((hyImg3.inf.bf16_eq_gb || 16) * 0.31, hyImg3.inf.te_gb || 0, hyImg3.inf.role, getHwBudget({ ...HW_PRESET_BY_ID["cpu128"].hw, ram: 32 }, "en")).ssdSpillGb, "32G CPU overflow > 0").toBeGreaterThan(1e-4);

    // Platform-blocked comparison on same role reports platform unsupported (not Different role/unit) in both directions & Markdown
    const cmpBlkVsOk = buildCompareItems([q4Cyber, q435], HW_PRESET_BY_ID["cpu128"].hw, taxonomy, 8192, 512, "en");
    expect(computeCompareDelta(cmpBlkVsOk[0], cmpBlkVsOk[1], "en")?.text, "blocked base vs ok same-role reports platform unsupported").toContain("platform unsupported");
    expect(computeCompareDelta(cmpBlkVsOk[1], cmpBlkVsOk[0], "en")?.text, "ok base vs blocked same-role reports platform unsupported").toContain("platform unsupported");
    const mdCmpBlk = buildCompareLlmMd({ items: cmpBlkVsOk, hw: HW_PRESET_BY_ID["cpu128"].hw, promptLen: 8192, outputTokens: 512, locale: "en" });
    expect(mdCmpBlk, "Compare Markdown omits Different role/unit for same-role blocked pair").not.toContain("Different role/unit");
    expect(mdCmpBlk, "Compare Markdown includes platform unsupported").toContain("platform unsupported");

    // WorkbenchView renders single-node UMA practical cut as Unified Memory (never duplicate VRAM X · RAM X)
    const wbViewSrcV32 = fs.readFileSync(path.join(APP_ROOT, "src/views/WorkbenchView.tsx"), "utf-8");
    expect(wbViewSrcV32, "WorkbenchView handles single-node sc.virtualUnified branch").toContain("sc.virtualUnified ?");

    // === v33 Regression Suite ===
    // Dual-GPU where both 1-GPU and 2-GPU swap (extraSwapGb > 1e-4) is flagged virtualMultiNode (never Local 1/2 GPU)
    const cfgHyDual48 = resolveWorkbenchConfig(hyImg3, HW_PRESET_BY_ID["dual48"].hw, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pHyDual48 = estimatePerformance(hyImg3, cfgHyDual48, taxonomy, "en");
    expect(pHyDual48.kind === "media" && pHyDual48.virtualMultiNode && pHyDual48.mediaMultiScopeKind === "pooled_reduces_swap", "1_107/dual48 Q4 flagged virtualMultiNode (pooled_reduces_swap)").toBe(true);
    const cmdHyDual48 = buildWorkbenchCommands(hyImg3, cfgHyDual48, pHyDual48, taxonomy, "en")[0];
    expect(cmdHyDual48.code, "1_107/dual48 Q4 CLI emits Multi-GPU Virtual Estimate (never fits identically on 1 GPU)").toContain("Multi-GPU Virtual Estimate");
    const mdHyDual48 = buildWorkbenchLlmMd({ row: hyImg3, hw: HW_PRESET_BY_ID["dual48"].hw, cfg: cfgHyDual48, perf: pHyDual48, cmd: cmdHyDual48, taxonomy, locale: "en" });
    expect(mdHyDual48, "1_107/dual48 Q4 Markdown reports Virtual pooled 2× GPU estimate").toContain("Virtual pooled 2× GPU estimate");

    // CPU-only fitting media emits standalone --cpu (never --lowvram / --use-sage-attention / BlockSwap 15-20)
    const cfgPanCpu = resolveWorkbenchConfig(pan2, HW_PRESET_BY_ID["cpu128"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    const cmdPanCpu = buildWorkbenchCommands(pan2, cfgPanCpu, estimatePerformance(pan2, cfgPanCpu, taxonomy, "en"), taxonomy, "en")[0].code;
    expect(cmdPanCpu, "pan2/cpu128 CLI uses --cpu").toContain("python main.py --cpu --listen 127.0.0.1 --port 8188");
    expect(cmdPanCpu, "pan2/cpu128 CLI omits --lowvram").not.toContain("--lowvram");
    expect(cmdPanCpu, "pan2/cpu128 CLI omits --use-sage-attention").not.toContain("--use-sage-attention");
    expect(cmdPanCpu, "pan2/cpu128 CLI omits GPU BlockSwap tip").not.toContain("15–20 blocks");

    // ComfyUI v0.50.0 default VRAM mode omits removed --normalvram flag
    const cfgF3kExt = resolveWorkbenchConfig(flux3Klein, HW_PRESET_BY_ID["rtx12"].hw, mkOv({ wbScenario: "extreme" }), taxonomy, "en")!;
    const cmdF3kExt = buildWorkbenchCommands(flux3Klein, cfgF3kExt, estimatePerformance(flux3Klein, cfgF3kExt, taxonomy, "en"), taxonomy, "en")[0].code;
    expect(cmdF3kExt, "ComfyUI default VRAM mode omits removed --normalvram").not.toContain("--normalvram");
    expect(cmdF3kExt, "ComfyUI default VRAM mode omits --lowvram").not.toContain("--lowvram");
    expect(cmdF3kExt, "ComfyUI default VRAM mode keeps valid launch line").toContain("python main.py --use-sage-attention --listen 127.0.0.1 --port 8188");

    // Recommender & Compare disclose virtual pooled execution scope and block direct local vs pooled speed delta
    const evHySpark2 = evaluateModel(hyImg3, HW_PRESET_BY_ID["dgx_spark_x2"].hw, taxonomy, "en");
    expect(evHySpark2.speedNote, "1_107/dgx_spark_x2 Recommender omits Single-GPU fast generation").not.toContain("Single-GPU fast generation");
    expect(evHySpark2.speedNote, "1_107/dgx_spark_x2 Recommender discloses Virtual 2-node pooled").toContain("Virtual 2-node pooled");
    const cmpHyVsFlux = buildCompareItems([hyImg3, flux1], HW_PRESET_BY_ID["dgx_spark_x2"].hw, taxonomy, 8192, 512, "en");
    expect(canCompareSpeed(cmpHyVsFlux[0], cmpHyVsFlux[1]), "pooled vs 1-node local cannot compare speed directly").toBe(false);
    expect(computeCompareDelta(cmpHyVsFlux[0], cmpHyVsFlux[1], "en")?.text, "Compare delta reports virtual pooled vs 1-device local").toContain("virtual pooled vs 1-device local");
    const mdCmpHyFlux = buildCompareLlmMd({ items: cmpHyVsFlux, hw: HW_PRESET_BY_ID["dgx_spark_x2"].hw, promptLen: 8192, outputTokens: 512, locale: "en" });
    expect(mdCmpHyFlux, "Compare Markdown marks Virtual Pooled on 1_107").toContain("Virtual Pooled");

    // (4-decimal URL shortfall): 7.9999 vs 8.0 never renders equal 8.000G < 8.000G
    expect(fmtVramComparePair(7.9999, 8.0), "4-decimal shortfall resolves to 7.9999G vs 8.0000G").toEqual(["7.9999G", "8.0000G"]);

    // (full-resident min GPU floor + RAM-only swap tip + 1e-4 RAM tolerance boundary)
    const evF3k88 = evaluateModel(flux3Klein, { ...HW_PRESET_BY_ID["rtx12"].hw, vram: 8, ram: 8 }, taxonomy, "en");
    expect(evF3k88.speedNote, "flux-3-image-klein 8G/8G uses DiT peak 6.9G+ (not 8G+ swap floor)").toContain("Min 9G+ GPU (usable 6.9G+)");
    const ev102Rtx16 = evaluateModel(byId["1_102"], HW_PRESET_BY_ID["rtx16"].hw, taxonomy, "en");
    expect(ev102Rtx16.tip, "1_102/rtx16 RAM-only shortage with swap distinguishes BlockSwap from full resident").toContain("BlockSwap");
    const evFlux1045 = evaluateModel(flux1, { ...HW_PRESET_BY_ID["rtx12"].hw, vram: 10.45145, ram: 8 }, taxonomy, "en");
    expect(evFlux1045.speedNote, "1e-4 RAM tolerance boundary recommends 10G+ (not 11G+)").toContain("Min RAM 10G+");

    // Media Q4 candidate label cleanly separates format name from BlockSwap mode
    expect(buildAllModelQuants(flux3Klein, HW_PRESET_BY_ID["rtx12"].hw, "en").find((c) => c.id === "gguf_q4")!.label, "Q4 candidate label omits hardcoded (BlockSwap)").toBe("GGUF Q4_K_M");
    expect(cmdF3kExt, "full-resident extreme CLI header omits (BlockSwap)").not.toContain("(BlockSwap)");

    // Paired single-device limit & unit terminology across UMA swap floor, discrete GPU+RAM pool, and UMA pooled swap
    const hwApple12x2 = { plat: "apple" as const, vram: 12, gpus: 2, ram: 24, ctx: 0, mode: "balanced" as const };
    const cfgF3kApple2 = resolveWorkbenchConfig(flux3Klein, hwApple12x2, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pF3kApple2 = estimatePerformance(flux3Klein, cfgF3kApple2, taxonomy, "en");
    expect(pF3kApple2.kind === "media" && pF3kApple2.mediaMultiScopeKind === "single_below_swap_vram", "Apple 12Gx2 Q4 classified single_below_swap_vram").toBe(true);
    expect(pF3kApple2.bottleneck.detail, "Apple 12Gx2 compares 6.0G GPU allocation vs 8.0G floor").toContain("6.0G");
    const hwDual48Ram16 = { ...HW_PRESET_BY_ID["dual48"].hw, ram: 16 };
    const cfgHyDual16 = resolveWorkbenchConfig(hyImg3, hwDual48Ram16, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pHyDual16 = estimatePerformance(hyImg3, cfgHyDual16, taxonomy, "en");
    const mdHyDual16 = buildWorkbenchLlmMd({ row: hyImg3, hw: hwDual48Ram16, cfg: cfgHyDual16, perf: pHyDual16, cmd: buildWorkbenchCommands(hyImg3, cfgHyDual16, pHyDual16, taxonomy, "en")[0], taxonomy, locale: "en" });
    expect(mdHyDual16, "dual48&ram=16 reports 1-GPU + host RAM usable pool ~34.8G (never 1-node 22.8G)").toContain("1-GPU + host RAM usable pool ~34.8G");
    expect(mdHyDual16, "dual48&ram=16 never mixes 1-node wording").not.toContain("1-node");
    const hwM1_16x2 = { plat: "apple" as const, vram: 16, gpus: 2, ram: 32, ctx: 0, mode: "balanced" as const };
    const cfgF2kM1x2 = resolveWorkbenchConfig(flux2Klein, hwM1_16x2, mkOv({ wbScenario: "my_rig", wbQuantId: "bf16" }), taxonomy, "en")!;
    const pF2kM1x2 = estimatePerformance(flux2Klein, cfgF2kM1x2, taxonomy, "en");
    const cmdF2kM1x2 = buildWorkbenchCommands(flux2Klein, cfgF2kM1x2, pF2kM1x2, taxonomy, "en")[0];
    const mdF2kM1x2 = buildWorkbenchLlmMd({ row: flux2Klein, hw: hwM1_16x2, cfg: cfgF2kM1x2, perf: pF2kM1x2, cmd: cmdF2kM1x2, taxonomy, locale: "en" });
    expect(cmdF2kM1x2.code, "M1 16Gx2 uses multi-node wording (never multi-GPU extension)").not.toContain("multi-GPU");
    expect(mdF2kM1x2, "M1 16Gx2 Markdown uses 1-node GPU allocation ~9.0G (not 12G)").toContain("1-node GPU allocation ~9.0G");

    // === v34 Regression Suite ===
    // Tab ② Quant Matrix discloses virtual pooled scope (non-green badge, short & tooltip) in both preset & active modes
    const cfgHySpark2V34 = resolveWorkbenchConfig(hyImg3, HW_PRESET_BY_ID["dgx_spark_x2"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, "en")!;
    for (const mode of ["preset", "current"] as const) {
      const matHy = buildQuantMatrix(hyImg3, HW_PRESET_BY_ID["dgx_spark_x2"].hw, mkOv({ wbScenario: "my_rig" }), taxonomy, { mode, currentCfg: cfgHySpark2V34, locale: "en" });
      const bf16Row = matHy.find((m) => m.cand.id === "bf16")!;
      const fp8Row = matHy.find((m) => m.cand.id === "fp8")!;
      expect(bf16Row.fitLabel, `${mode} BF16 must not be green`).not.toContain("🟢");
      expect(bf16Row.fitLabel, `${mode} BF16 marks Virtual 2-Node`).toContain("Virtual 2-Node");
      expect(bf16Row.mediaScopeNote?.singleNodeExceeds, `${mode} BF16 marks singleNodeExceeds`).toBe(true);
      expect(fp8Row.fitLabel, `${mode} FP8 stays green 1-node`).toContain("🟢");
      expect(fp8Row.mediaScopeNote, `${mode} FP8 has no virtual scope note`).toBeUndefined();
    }

    // Multi-GPU over RAM advice separates 1-GPU local vs virtual pooled & never advises lower quant when all 6 cands fail 1-device
    const evHy2x8 = evaluateModel(hyImg3, { plat: "ada", vram: 8, gpus: 2, ram: 32, ctx: 0, mode: "balanced" }, taxonomy, "en");
    expect(evHy2x8.status).toBe("over");
    expect(evHy2x8.speedNote, "2x8G+32G never claims current GPU OK").not.toContain("current GPU OK");
    expect(evHy2x8.speedNote, "2x8G+32G gives 1-GPU min GPU & discloses Virtual pooled RAM").toContain("1-GPU Min");
    expect(evHy2x8.speedNote, "2x8G+32G discloses Virtual 2× GPU pooled").toContain("Virtual 2× GPU pooled");
    const evHyDual48Ram8 = evaluateModel(hyImg3, { ...HW_PRESET_BY_ID["dual48"].hw, ram: 8 }, taxonomy, "en");
    expect(evHyDual48Ram8.speedNote, "dual48&ram=8 leads with 1-GPU local RAM 36G+").toContain("1-GPU Min RAM 36G+");
    expect(evHyDual48Ram8.speedNote, "dual48&ram=8 separates Virtual pooled RAM 13G+").toContain("RAM 13G+");
    const evHy2x8Ram45 = evaluateModel(hyImg3, { plat: "ada", vram: 8, gpus: 2, ram: 45, ctx: 0, mode: "balanced" }, taxonomy, "en");
    expect(evHy2x8Ram45.tip, "2x8G+45G Q4 does not advise lower quant when all 6 catalog cands fail 1 GPU").not.toMatch(/lower.*quant|smaller.*quant/i);
    expect(evHy2x8Ram45.tip, "2x8G+45G Q4 states no provided quant fits 1 GPU").toContain("No provided quant fits 1 GPU");

    // ComfyUI excludes unverified radial_sparse, requires prereq/fallback notice on --use-sage-attention, and working Auto = PyTorch SDPA 1.00x
    const cfgPanOpt = resolveWorkbenchConfig(pan2, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "optimal" }), taxonomy, "en")!;
    expect(cfgPanOpt.compatAttnKernels, "ComfyUI omits radial_sparse").not.toContain("radial_sparse");
    expect(cfgPanOpt.attnId, "PAN2 optimal defaults to verified sage_attn").toBe("sage_attn");
    const pPanOpt = estimatePerformance(pan2, cfgPanOpt, taxonomy, "en");
    const cmdPanOpt = buildWorkbenchCommands(pan2, cfgPanOpt, pPanOpt, taxonomy, "en")[0];
    expect(cmdPanOpt.code, "CLI omits Radial Sparse text").not.toContain("Radial Sparse");
    expect(cmdPanOpt.code, "SageAttention CLI documents pip install sageattention prereq").toContain("pip install sageattention");
    expect(cmdPanOpt.code, "SageAttention CLI documents Auto / ComfyUI default fallback").toContain("ComfyUI default auto-selected attention");
    const cfgPanAuto = resolveWorkbenchConfig(pan2, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbScenario: "optimal", wbAttn: "auto" }), taxonomy, "en")!;
    const pPanAuto = estimatePerformance(pan2, cfgPanAuto, taxonomy, "en");
    const cmdPanAuto = buildWorkbenchCommands(pan2, cfgPanAuto, pPanAuto, taxonomy, "en")[0];
    expect(cfgPanAuto.attnId, "explicit Auto selects auto (not scenario default)").toBe("auto");
    expect(cmdPanAuto.code, "Auto omits --use-sage-attention").not.toContain("--use-sage-attention");
    expect(pPanAuto.kind === "media" && pPanOpt.kind === "media" && pPanAuto.totalSec > pPanOpt.totalSec, "Auto 1.00x is slower than SageAttn 1.45x").toBe(true);
    const autoUrl = buildHashRoute({ view: "workbench", wbSlug: "flux-1-dev", wbSubTab: "options", wbOverrides: mkOv({ wbAttn: "auto" }), hw: HW_PRESET_BY_ID["rtx24"].hw });
    expect(parseHashRoute(autoUrl, byId).wbOverrides?.wbAttn, "?attn=auto round-trips via URL").toBe("auto");

    // local_single_device matches 1-node UMA TE placement & 1-GPU ComfyUI VRAM flag
    const m4Pro2 = { plat: "apple" as const, os: "macos" as const, macChip: "m4_pro" as const, vram: 48, gpus: 2, ram: 96, ctx: 0, mode: "balanced" as const };
    const m4Pro1 = { ...m4Pro2, gpus: 1, ram: 48 };
    const pMm2 = estimatePerformance(byId["1_106"], resolveWorkbenchConfig(byId["1_106"], m4Pro2, mkOv({ wbQuantId: "gguf_q4" }), taxonomy, "en")!, taxonomy, "en");
    const pMm1 = estimatePerformance(byId["1_106"], resolveWorkbenchConfig(byId["1_106"], m4Pro1, mkOv({ wbQuantId: "gguf_q4" }), taxonomy, "en")!, taxonomy, "en");
    expect(pMm2.kind === "media" && pMm1.kind === "media" && Math.abs(pMm2.vramWeightGb - pMm1.vramWeightGb) < 1e-6 && Math.abs(pMm2.ramOffloadGb - pMm1.ramOffloadGb) < 1e-6, "1_106 M4Pro 48Gx2 Q4 matches 1-node 34.0G/2.7G placement").toBe(true);
    const cfgF3kDual48 = resolveWorkbenchConfig(flux3Klein, HW_PRESET_BY_ID["dual48"].hw, mkOv({ wbQuantId: "bf16" }), taxonomy, "en")!;
    const cmdF3kDual48 = buildWorkbenchCommands(flux3Klein, cfgF3kDual48, estimatePerformance(flux3Klein, cfgF3kDual48, taxonomy, "en"), taxonomy, "en")[0].code;
    expect(cmdF3kDual48, "flux-3-image-klein/dual48 BF16 uses 1-GPU 24G threshold (no --highvram)").not.toContain("--highvram");

    // Host-RAM-only TE overflow uses host usable RAM & Blocked priority in Markdown + zero double tilde
    const hwMmHostOver = { plat: "ada" as const, vram: 48, gpus: 2, ram: 16, ctx: 0, mode: "balanced" as const };
    const cfgMmHostOver = resolveWorkbenchConfig(byId["1_106"], hwMmHostOver, mkOv({ wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pMmHostOver = estimatePerformance(byId["1_106"], cfgMmHostOver, taxonomy, "en");
    const mdMmHostOver = buildWorkbenchLlmMd({ row: byId["1_106"], hw: hwMmHostOver, cfg: cfgMmHostOver, perf: pMmHostOver, cmd: buildWorkbenchCommands(byId["1_106"], cfgMmHostOver, pMmHostOver, taxonomy, "en")[0], taxonomy, locale: "en" });
    expect(mdMmHostOver, "1_106 ada 48x2/16 Q4 Markdown reports Blocked Local 1/2 GPU TE host RAM vs ~12.0G").toContain("Blocked — Local 1/2 GPU (DiT fits on 1 GPU; TE host RAM 36.7G exceeds host usable RAM ~12.0G by +24.7G");
    const mdF3kDual48 = buildWorkbenchLlmMd({ row: flux3Klein, hw: HW_PRESET_BY_ID["dual48"].hw, cfg: cfgF3kDual48, perf: estimatePerformance(flux3Klein, cfgF3kDual48, taxonomy, "en"), cmd: buildWorkbenchCommands(flux3Klein, cfgF3kDual48, estimatePerformance(flux3Klein, cfgF3kDual48, taxonomy, "en"), taxonomy, "en")[0], taxonomy, locale: "en" });
    expect(mdF3kDual48, "local_single_device EN Markdown omits double tilde ~~").not.toContain("~~");

    // 7-decimal shortfall (7.9999999 vs 8.0) stays blocked without printing equal-number inequality
    const hwTinyShort = { plat: "ada" as const, vram: 9.1999999, gpus: 1, ram: 32, ctx: 0, mode: "balanced" as const };
    const cfgTinyShort = resolveWorkbenchConfig(flux1, hwTinyShort, mkOv({ wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pTinyShort = estimatePerformance(flux1, cfgTinyShort, taxonomy, "en");
    const cmdTinyShort = buildWorkbenchCommands(flux1, cfgTinyShort, pTinyShort, taxonomy, "en")[0].code;
    expect(pTinyShort.kind === "media" && pTinyShort.memoryUnsupportedReason === "below_min_swap_vram", "1e-7G shortfall still blocks").toBe(true);
    expect(pTinyShort.bottleneck.label, "omits equal-number 8.000000G < 8.000000G").not.toContain("8.000000G");
    expect(cmdTinyShort, "CLI omits equal-number 8.000000G < 8.000000G").not.toContain("8.000000G");

    // === v35 Regression Suite (Q5/FP8+blocked, LLM CLI/perf parity, copy race, 8.701G, Apple/CPU) ===
    // FLUX.2-dev Q5 on 2x16G+32G pairs keep-Q5 (43G+) and switch-to-Q4 (39G+); blocked Q4 never advises lower GGUF
    const flux2Dev = allRows.find((r) => r.slug === "flux-2-dev")!;
    const hw2x16Ram32 = { plat: "ada" as const, vram: 16, gpus: 2, ram: 32, ctx: 0, mode: "balanced" as const };
    const cfgF2Q5 = resolveWorkbenchConfig(flux2Dev, hw2x16Ram32, mkOv({ wbQuantId: "gguf_q5" }), taxonomy, "en")!;
    const pF2Q5 = estimatePerformance(flux2Dev, cfgF2Q5, taxonomy, "en");
    expect(pF2Q5.kind === "media" && pF2Q5.singleDeviceFallback?.summaryEn, "Q5 keeps 43G+ and pairs Q4 39G+").toContain("43G+");
    expect(pF2Q5.kind === "media" && pF2Q5.singleDeviceFallback?.summaryEn, "Q5 labels GGUF Q4_K_M for 39G+").toContain("GGUF Q4_K_M: RAM 39G+");
    const cfgHyBlockedQ4 = resolveWorkbenchConfig(hyImg3, { plat: "ada", vram: 8, gpus: 2, ram: 32, ctx: 0, mode: "balanced" }, mkOv({ wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pHyBlockedQ4 = estimatePerformance(hyImg3, cfgHyBlockedQ4, taxonomy, "en");
    const cmdHyBlockedQ4 = buildWorkbenchCommands(hyImg3, cfgHyBlockedQ4, pHyBlockedQ4, taxonomy, "en")[0].code;
    expect(pHyBlockedQ4.bottleneck.detail, "blocked Q4 omits lower GGUF suggestion").not.toMatch(/lower GGUF|smaller GGUF/i);
    expect(cmdHyBlockedQ4, "blocked Q4 CLI omits smaller GGUF suggestion").not.toMatch(/smaller GGUF|lower GGUF/i);

    // vLLM 0.20.0 uses --attention-backend CLI (zero VLLM_ATTENTION_BACKEND env); identical effective args => identical perf
    const q359 = byId["1_10"];
    const cfgVllmFa4 = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbEngine: "vllm", wbAttn: "fa4" }), taxonomy, "en")!;
    const cfgVllmFa3 = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbEngine: "vllm", wbAttn: "fa3" }), taxonomy, "en")!;
    const cfgVllmFi = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbEngine: "vllm", wbAttn: "flashinfer" }), taxonomy, "en")!;
    const cfgVllmFa2 = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbEngine: "vllm", wbKv: "FP16", wbAttn: "fa2" }), taxonomy, "en")!;
    const cfgVllmAuto = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbEngine: "vllm", wbKv: "FP16", wbAttn: "auto" }), taxonomy, "en")!;
    expect(cfgVllmFa4.attnId, "vLLM fa4 normalizes to flashinfer").toBe("flashinfer");
    expect(cfgVllmFa3.attnId, "vLLM fa3 normalizes to flashinfer").toBe("flashinfer");
    const pVllmFi = estimatePerformance(q359, cfgVllmFi, taxonomy, "en");
    const pVllmFa2 = estimatePerformance(q359, cfgVllmFa2, taxonomy, "en");
    const pVllmAuto = estimatePerformance(q359, cfgVllmAuto, taxonomy, "en");
    expect(pVllmFa2.kind === "llm" && pVllmAuto.kind === "llm" && pVllmFa2.decodeTps === pVllmAuto.decodeTps && pVllmFa2.ttftSec === pVllmAuto.ttftSec, "vLLM FA2/Auto identical 1.00x baseline").toBe(true);
    expect(pVllmFa2.kind === "llm" && pVllmFa2.formulaNotes.join(" "), "vLLM FA2 does not falsely claim auto-select").not.toContain("auto-selects natively");
    const cmdVllmFi = buildWorkbenchCommands(q359, cfgVllmFi, pVllmFi, taxonomy, "en")[0].code;
    const cmdVllmFa2 = buildWorkbenchCommands(q359, cfgVllmFa2, pVllmFa2, taxonomy, "en")[0].code;
    expect(cmdVllmFi, "vLLM FlashInfer emits --attention-backend FLASHINFER").toContain("--attention-backend FLASHINFER");
    expect(cmdVllmFi, "vLLM omits removed VLLM_ATTENTION_BACKEND").not.toContain("VLLM_ATTENTION_BACKEND");
    expect(cmdVllmFa2, "vLLM FP16 FA2 emits --attention-backend FLASH_ATTN").toContain("--attention-backend FLASH_ATTN");
    // vLLM FP8 KV drops FLASH_ATTN (SM90-only) and MLA models use Auto (no SM90-100 FLASHMLA / non-MLA FLASHINFER)
    const cfgVllmFp8 = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["rtx24"].hw, mkOv({ wbEngine: "vllm", wbKv: "FP8", wbAttn: "fa2" }), taxonomy, "en")!;
    expect(cfgVllmFp8.compatAttnKernels, "vLLM FP8 KV drops fa2").not.toContain("fa2");
    expect(cfgVllmFp8.attnId, "vLLM FP8 KV fa2 adjusts to flashinfer").toBe("flashinfer");
    const cfgGlmVllm = resolveWorkbenchConfig(glm47f, HW_PRESET_BY_ID["pro96"].hw, mkOv({ wbEngine: "vllm" }), taxonomy, "en")!;
    expect(cfgGlmVllm.compatAttnKernels, "vLLM MLA pro96 keeps Auto only").toEqual(["auto"]);
    expect(cfgGlmVllm.attnId, "vLLM MLA pro96 resolves to auto").toBe("auto");
    const cfgLlaFa3 = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbEngine: "llamacpp", wbAttn: "fa3" }), taxonomy, "en")!;
    const cfgLlaAuto = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbEngine: "llamacpp", wbAttn: "auto" }), taxonomy, "en")!;
    const pLlaFa3 = estimatePerformance(q359, cfgLlaFa3, taxonomy, "en");
    const pLlaAuto = estimatePerformance(q359, cfgLlaAuto, taxonomy, "en");
    expect(pLlaFa3.kind === "llm" && pLlaAuto.kind === "llm" && pLlaFa3.decodeTps === pLlaAuto.decodeTps && pLlaFa3.ttftSec === pLlaAuto.ttftSec, "llama.cpp FA3/Auto identical CLI => identical perf").toBe(true);
    const cfgMlxMetal = resolveWorkbenchConfig(byId["1_157"], HW_PRESET_BY_ID["mac48"].hw, mkOv({ wbEngine: "mlx", wbAttn: "metal_sdpa" }), taxonomy, "en")!;
    const cfgMlxAuto = resolveWorkbenchConfig(byId["1_157"], HW_PRESET_BY_ID["mac48"].hw, mkOv({ wbEngine: "mlx", wbAttn: "auto" }), taxonomy, "en")!;
    const pMlxMetal = estimatePerformance(byId["1_157"], cfgMlxMetal, taxonomy, "en");
    const pMlxAuto = estimatePerformance(byId["1_157"], cfgMlxAuto, taxonomy, "en");
    expect(pMlxMetal.kind === "llm" && pMlxAuto.kind === "llm" && pMlxMetal.decodeTps === pMlxAuto.decodeTps && pMlxMetal.ttftSec === pMlxAuto.ttftSec, "MLX Metal/Auto identical CLI => identical perf").toBe(true);

    // SGLang drops FA3 on Blackwell/UMA, FP8 KV (fp8_e5m2 -> triton override), and SM8x+MLA; keeps FA3 on Ada non-MLA FP16
    const cfgSglAdaFp8 = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["rtx24"].hw, mkOv({ wbEngine: "sglang", wbKv: "FP8", wbAttn: "fa3" }), taxonomy, "en")!;
    expect(cfgSglAdaFp8.engineId, "SGLang FP8 KV engine precondition").toBe("sglang");
    expect(cfgSglAdaFp8.compatAttnKernels, "SGLang FP8 KV excludes fa3").not.toContain("fa3");
    expect(cfgSglAdaFp8.attnId, "SGLang FP8 KV fa3 -> flashinfer").toBe("flashinfer");
    const dsV32 = allRows.find((r) => r.slug === "deepseek-v3-2")!;
    const cfgSglAdaMla = resolveWorkbenchConfig(dsV32, HW_PRESET_BY_ID["h100x8"].hw, mkOv({ wbQuantId: "fp8", wbEngine: "sglang", wbKv: "FP16", wbAttn: "fa3" }), taxonomy, "en")!;
    expect(cfgSglAdaMla.engineId, "SGLang SM8x+MLA engine precondition").toBe("sglang");
    expect(cfgSglAdaMla.compatAttnKernels, "SGLang SM8x+MLA excludes fa3").not.toContain("fa3");
    const cfgSglSpark = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["dgx_spark"].hw, mkOv({ wbEngine: "sglang", wbKv: "FP16", wbAttn: "fa3" }), taxonomy, "en")!;
    expect(cfgSglSpark.engineId, "SGLang nvidia_uma engine precondition").toBe("sglang");
    expect(cfgSglSpark.compatAttnKernels, "SGLang nvidia_uma excludes fa3").not.toContain("fa3");
    const cfgSglAdaFp16 = resolveWorkbenchConfig(q359, HW_PRESET_BY_ID["rtx24"].hw, mkOv({ wbEngine: "sglang", wbKv: "FP16", wbAttn: "fa3" }), taxonomy, "en")!;
    expect(cfgSglAdaFp16.engineId, "SGLang Ada non-MLA FP16 engine precondition").toBe("sglang");
    expect(cfgSglAdaFp16.attnId, "SGLang Ada non-MLA FP16 allows fa3").toBe("fa3");

    // Blocked multi-GPU host_ram preserves virtual-pooled vs 1-GPU local scope + 1-GPU min
    const hwAda12x2Ram16 = { plat: "ada" as const, vram: 12, gpus: 2, ram: 16, ctx: 0, mode: "balanced" as const };
    const cfgMovaBlk = resolveWorkbenchConfig(mova720, hwAda12x2Ram16, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pMovaBlk = estimatePerformance(mova720, cfgMovaBlk, taxonomy, "en");
    expect(pMovaBlk.kind === "media" && pMovaBlk.memoryUnsupported && pMovaBlk.virtualMultiNode && pMovaBlk.pooledMinHostRamVirtualOnly, "mova-720p 2x12+16 virtual-only host RAM").toBe(true);
    expect(pMovaBlk.bottleneck.detail, "mova-720p 2x12+16 discloses external multi-GPU extension & 13G+/26G+ 1-GPU min").toMatch(/external multi-GPU extension.*13G\+.*26G\+/i);
    const hwAda16x2Ram16 = { plat: "ada" as const, vram: 16, gpus: 2, ram: 16, ctx: 0, mode: "balanced" as const };
    const cfgF2Blk = resolveWorkbenchConfig(flux2, hwAda16x2Ram16, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pF2Blk = estimatePerformance(flux2, cfgF2Blk, taxonomy, "en");
    expect(pF2Blk.kind === "media" && pF2Blk.memoryUnsupported && pF2Blk.pooledMinHostRamVirtualOnly, "flux-2-dev 2x16+16 virtual-only host RAM").toBe(true);
    expect(pF2Blk.bottleneck.detail, "flux-2-dev 2x16+16 pairs virtual 31G+ with 1-GPU 39G+").toMatch(/31G\+.*39G\+/);
    const hwAda32x2Ram16 = { plat: "ada" as const, vram: 32, gpus: 2, ram: 16, ctx: 0, mode: "balanced" as const };
    const cfgF2Loc = resolveWorkbenchConfig(flux2, hwAda32x2Ram16, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pF2Loc = estimatePerformance(flux2, cfgF2Loc, taxonomy, "en");
    expect(pF2Loc.kind === "media" && pF2Loc.memoryUnsupported && !pF2Loc.virtualMultiNode && pF2Loc.mediaMultiScopeKind === "local_single_device", "flux-2-dev 2x32+16 stays 1-GPU local before & after RAM upgrade").toBe(true);

    // Row-level MLA truth: 1_167 (mistral-small-4 MLA in frontier_moe_1m) drops FA3 on Ada; 1_289 (goedel-prover GQA) allows FA3 on Ada FP16
    const ms4 = allRows.find((r) => r.slug === "mistral-small-4-119b-a6-5b")!;
    const cfgMs4Sgl = resolveWorkbenchConfig(ms4, { plat: "ada", vram: 48, gpus: 8, ram: 512, ctx: 0, mode: "balanced" }, mkOv({ wbQuantId: "bf16", wbEngine: "sglang", wbKv: "FP16", wbAttn: "fa4" }), taxonomy, "en")!;
    expect(cfgMs4Sgl.engineId, "1_167 sglang precondition").toBe("sglang");
    expect(cfgMs4Sgl.compatAttnKernels, "1_167 MLA variant excludes fa3 on Ada").not.toContain("fa3");
    expect(cfgMs4Sgl.attnId, "1_167 MLA variant fa4 -> flashinfer").toBe("flashinfer");
    const goedel = allRows.find((r) => r.slug === "goedel-prover-v2-32b")!;
    const cfgGoedelSgl = resolveWorkbenchConfig(goedel, { plat: "ada", vram: 48, gpus: 2, ram: 256, ctx: 0, mode: "balanced" }, mkOv({ wbQuantId: "bf16", wbEngine: "sglang", wbKv: "FP16", wbAttn: "fa3" }), taxonomy, "en")!;
    expect(cfgGoedelSgl.engineId, "1_289 sglang precondition").toBe("sglang");
    expect(cfgGoedelSgl.attnId, "1_289 GQA variant allows fa3 on Ada FP16").toBe("fa3");

    // Same-RAM 41G (1_106 2x16+16), Q5-only RAM-alone note (ltx-2-5-22b 2x12+16), and 1e-4 precision URL scope parity
    const cfgMm16x2 = resolveWorkbenchConfig(byId["1_106"], { plat: "ada", vram: 16, gpus: 2, ram: 16, ctx: 0, mode: "balanced" }, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q4" }), taxonomy, "en")!;
    const pMm16x2 = estimatePerformance(byId["1_106"], cfgMm16x2, taxonomy, "en");
    expect(pMm16x2.bottleneck.detail, "1_106 2x16+16 Q4 omits contradictory 'suffices only for virtual' when 1-GPU also runs at 41G+").not.toContain("suffices only for virtual");
    expect(pMm16x2.bottleneck.detail, "1_106 2x16+16 Q4 notes 1-GPU local runs at 41G+ with BlockSwap").toContain("1-GPU local also runs at 41G+");
    const ltx25 = allRows.find((r) => r.slug === "ltx-2-5-22b")!;
    const cfgLtxQ5 = resolveWorkbenchConfig(ltx25, { plat: "ada", vram: 12, gpus: 2, ram: 16, ctx: 0, mode: "balanced" }, mkOv({ wbScenario: "my_rig", wbQuantId: "gguf_q5" }), taxonomy, "en")!;
    const pLtxQ5 = estimatePerformance(ltx25, cfgLtxQ5, taxonomy, "en");
    expect(pLtxQ5.bottleneck.detail, "ltx-2-5-22b Q5 places RAM-alone warning on Q5 before Q4 alternative").toMatch(/RAM upgrade alone cannot run on 1 GPU\); or switch to GGUF Q4_K_M: RAM 26G\+ \(current 1 GPU OK\)\./);
    const hwMmPrec16 = { plat: "ada" as const, vram: 16.17125, gpus: 2, ram: 16, ctx: 0, mode: "balanced" as const };
    const hwMmPrec41 = { ...hwMmPrec16, ram: 41 };
    const pMmPrec16 = estimatePerformance(byId["1_106"], resolveWorkbenchConfig(byId["1_106"], hwMmPrec16, mkOv({ wbQuantId: "gguf_q4" }), taxonomy, "en")!, taxonomy, "en");
    const pMmPrec41 = estimatePerformance(byId["1_106"], resolveWorkbenchConfig(byId["1_106"], hwMmPrec41, mkOv({ wbQuantId: "gguf_q4" }), taxonomy, "en")!, taxonomy, "en");
    expect(pMmPrec16.kind === "media" && pMmPrec41.kind === "media" && pMmPrec16.mediaMultiScopeKind === pMmPrec41.mediaMultiScopeKind && pMmPrec16.mediaMultiScopeKind === "local_single_device", "1e-4 precision URL keeps identical local_single_device scope before & after RAM upgrade").toBe(true);

    // Behavioral test for app-wide cross-surface clipboard request coordinator
    const events: number[] = [];
    const unsubClip = subscribeClipboardReq((seq) => events.push(seq));
    const r1 = claimClipboardReq();
    expect(isLatestClipboardReq(r1), "r1 is latest initially").toBe(true);
    const r2 = claimClipboardReq();
    expect(isLatestClipboardReq(r1), "r1 invalidated immediately when r2 starts on another surface").toBe(false);
    expect(isLatestClipboardReq(r2), "r2 is latest").toBe(true);
    bumpClipboardReq();
    expect(isLatestClipboardReq(r2), "bump invalidates r2").toBe(false);
    expect(events.length, "subscriber notified on every claim/bump").toBe(3);
    unsubClip();

    // WorkbenchView unmount invalidation + CopyLlmButton reqId/mounted/buildMarkdown/resetKey guards
    const wbViewSrcV36 = fs.readFileSync(path.join(APP_ROOT, "src/views/WorkbenchView.tsx"), "utf-8");
    const copyLlmSrcV36 = fs.readFileSync(path.join(APP_ROOT, "src/components/CopyLlmButton.tsx"), "utf-8");
    expect(wbViewSrcV36, "copyReqIdRef present").toContain("copyReqIdRef.current");
    expect(wbViewSrcV36, "activeCmdCodeRef present").toContain("activeCmdCodeRef.current");
    expect(wbViewSrcV36, "mountedRef unmount cleanup present").toContain("mountedRef.current = false;");
    expect(wbViewSrcV36, "Tab 3 keeps scope badge when blocked").not.toContain('perf.kind === "media" && !perf.memoryUnsupported && (cfg.simHw.gpus || 1) > 1');
    expect(copyLlmSrcV36, "CopyLlmButton guards reqIdRef + mountedRef + buildMarkdownRef").toContain("buildMarkdownRef.current() !== md");
    expect(wbViewSrcV36, "WorkbenchView passes resetKey to CopyLlmButton").toContain("resetKey={`${row.id}|");

    // vLLM model-property constraints: Gemma 4 (head_dim=512) & GPT-OSS (attention sinks) stay on Auto
    for (const [rid, pid, qid] of [
      ["1_1", "pro96", "bf16"],
      ["1_2", "pro96", "bf16"],
      ["1_3", "rtx24", null],
      ["1_153", "pro96", "bf16"],
      ["1_154", "rtx24", null],
      ["1_186", "pro96", "bf16"],
      ["1_38", "pro96", null],
      ["1_156", "rtx24", null],
    ] as const) {
      const targetRow = byId[rid];
      const baseOv = qid ? { wbEngine: "vllm", wbQuantId: qid } : { wbEngine: "vllm" };
      const cfgDef = resolveWorkbenchConfig(targetRow, HW_PRESET_BY_ID[pid].hw, mkOv(baseOv), taxonomy, "en")!;
      expect(cfgDef.engineId, `${rid}@${pid} vLLM engine precondition`).toBe("vllm");
      expect(cfgDef.compatAttnKernels, `${rid}@${pid} vLLM restricts explicit backend to auto`).toEqual(["auto"]);
      expect(cfgDef.attnId, `${rid}@${pid} vLLM default resolves to auto`).toBe("auto");
      const cmdDef = buildWorkbenchCommands(targetRow, cfgDef, estimatePerformance(targetRow, cfgDef, taxonomy, "en"), taxonomy, "en")[0].code;
      expect(cmdDef, `${rid}@${pid} vLLM omits --attention-backend`).not.toContain("--attention-backend");
      const cfgFa2 = resolveWorkbenchConfig(targetRow, HW_PRESET_BY_ID[pid].hw, mkOv({ ...baseOv, wbKv: "FP16", wbAttn: "fa2" }), taxonomy, "en")!;
      expect(cfgFa2.attnId, `${rid}@${pid} vLLM explicit FP16 FA2 falls back to auto`).toBe("auto");
    }

    // SGLang model-class allowlists (GPT-OSS / Llama 4 disallow flashinfer) & SM90a/SM100a FlashMLA exclusion on generic tiers
    const gptOss20 = byId["1_156"];
    const gptOss120 = byId["1_38"];
    const cfgSglGpt5090 = resolveWorkbenchConfig(gptOss20, HW_PRESET_BY_ID["rtx5090"].hw, mkOv({ wbEngine: "sglang" }), taxonomy, "en")!;
    expect(cfgSglGpt5090.engineId, "GPT-OSS SGLang rtx5090 precondition").toBe("sglang");
    expect(cfgSglGpt5090.compatAttnKernels, "GPT-OSS SGLang rtx5090 excludes flashinfer").toEqual(["auto"]);
    expect(cfgSglGpt5090.attnId, "GPT-OSS SGLang rtx5090 resolves to auto").toBe("auto");
    const cmdSglGpt5090 = buildWorkbenchCommands(gptOss20, cfgSglGpt5090, estimatePerformance(gptOss20, cfgSglGpt5090, taxonomy, "en"), taxonomy, "en")[0].code;
    expect(cmdSglGpt5090, "GPT-OSS SGLang rtx5090 omits --attention-backend").not.toContain("--attention-backend");
    const cfgSglGpt24Fp8 = resolveWorkbenchConfig(gptOss20, HW_PRESET_BY_ID["rtx24"].hw, mkOv({ wbEngine: "sglang", wbKv: "FP8", wbAttn: "fa3" }), taxonomy, "en")!;
    expect(cfgSglGpt24Fp8.engineId, "GPT-OSS SGLang rtx24 FP8 precondition").toBe("sglang");
    expect(cfgSglGpt24Fp8.attnId, "GPT-OSS SGLang rtx24 FP8+fa3 falls back to auto").toBe("auto");
    const cfgSglGptPro96 = resolveWorkbenchConfig(gptOss120, HW_PRESET_BY_ID["pro96"].hw, mkOv({ wbEngine: "sglang" }), taxonomy, "en")!;
    expect(cfgSglGptPro96.engineId, "GPT-OSS 120B SGLang pro96 precondition").toBe("sglang");
    expect(cfgSglGptPro96.attnId, "GPT-OSS 120B SGLang pro96 resolves to auto").toBe("auto");
    for (const rid of ["1_171", "1_172"]) {
      const cfgL4 = resolveWorkbenchConfig(byId[rid], HW_PRESET_BY_ID["h200x8"].hw, mkOv({ wbEngine: "sglang", wbQuantId: "fp8" }), taxonomy, "en")!;
      expect(cfgL4.engineId, `${rid} SGLang precondition`).toBe("sglang");
      expect(cfgL4.compatAttnKernels, `${rid} SGLang excludes flashinfer`).not.toContain("flashinfer");
    }
    for (const pid of ["pro96", "a100x2", "dgx_spark"]) {
      const cfgMlaSgl = resolveWorkbenchConfig(glm47f, HW_PRESET_BY_ID[pid].hw, mkOv({ wbEngine: "sglang", wbQuantId: "bf16" }), taxonomy, "en")!;
      expect(cfgMlaSgl.engineId, `MLA SGLang ${pid} precondition`).toBe("sglang");
      expect(cfgMlaSgl.compatAttnKernels, `MLA SGLang ${pid} excludes flashmla`).not.toContain("flashmla");
      const cmdMlaSgl = buildWorkbenchCommands(glm47f, cfgMlaSgl, estimatePerformance(glm47f, cfgMlaSgl, taxonomy, "en"), taxonomy, "en")[0].code;
      expect(cmdMlaSgl, `MLA SGLang ${pid} omits --attention-backend flashmla`).not.toContain("--attention-backend flashmla");
    }

    // Atlas / X-Ray cross-surface clipboard epoch coordination & WorkbenchView command tab reset/clamping
    const atlasAppSrc = fs.readFileSync(path.join(APP_ROOT, "src/atlas/AtlasApp.tsx"), "utf-8");
    const xrayAppSrc = fs.readFileSync(path.join(APP_ROOT, "src/xray/XrayApp.tsx"), "utf-8");
    const surgeryLabSrc = fs.readFileSync(path.join(APP_ROOT, "src/xray/SurgeryQuantLab.tsx"), "utf-8");
    expect(atlasAppSrc, "AtlasApp uses app-wide clipboard coordinator").toContain("claimClipboardReq()");
    expect(atlasAppSrc, "AtlasApp subscribes to clipboard coordinator").toContain("subscribeClipboardReq(");
    expect(xrayAppSrc, "XrayApp uses app-wide clipboard coordinator").toContain("claimClipboardReq()");
    expect(xrayAppSrc, "XrayApp subscribes to clipboard coordinator").toContain("subscribeClipboardReq(");
    expect(surgeryLabSrc, "SurgeryQuantLab uses app-wide clipboard coordinator").toContain("claimClipboardReq()");
    expect(surgeryLabSrc, "SurgeryQuantLab guards execCommand with latest epoch").toContain('isCurrent() ? document.execCommand("copy") : false');
    expect(wbViewSrcV36, "WorkbenchView resets cmdIdx when model or primary engine changes").toContain("[row.id, primaryEngineId]");
    expect(wbViewSrcV36, "WorkbenchView highlights command tabs using clamped safeCmdIdx").toContain("idx === safeCmdIdx");

    // Exact-ceiling minimum rule applies equally when inequality is shown (6.800G < 8.701G) OR omitted (8.701G)
    const hwIdg8 = { plat: "ada" as const, vram: 8, gpus: 1, ram: 256, ctx: 0, mode: "balanced" as const };
    const cfgIdg8 = resolveWorkbenchConfig(byId["1_99"], hwIdg8, mkOv({ wbQuantId: "fp8" }), taxonomy, "en")!;
    const pIdg8 = estimatePerformance(byId["1_99"], cfgIdg8, taxonomy, "en");
    expect(pIdg8.bottleneck.label, "1_99 FP8 8G shows 6.800G < 8.701G (never 8.7G)").toContain("6.800G < 8.701G");
    const hwIdg = { plat: "ada" as const, vram: 9.9009999, gpus: 1, ram: 256, ctx: 0, mode: "balanced" as const };
    const cfgIdg = resolveWorkbenchConfig(byId["1_99"], hwIdg, mkOv({ wbQuantId: "fp8" }), taxonomy, "en")!;
    const pIdg = estimatePerformance(byId["1_99"], cfgIdg, taxonomy, "en");
    expect(pIdg.bottleneck.label, "1_99 FP8 preserves 8.701G floor (never 8.7G)").toContain("8.701G");
    const hwIdgPass = { plat: "ada" as const, vram: 9.901, gpus: 1, ram: 256, ctx: 0, mode: "balanced" as const };
    const cfgIdgPass = resolveWorkbenchConfig(byId["1_99"], hwIdgPass, mkOv({ wbQuantId: "fp8" }), taxonomy, "en")!;
    const pIdgPass = estimatePerformance(byId["1_99"], cfgIdgPass, taxonomy, "en");
    expect(pIdgPass.kind === "media" && !pIdgPass.memoryUnsupported && pIdgPass.totalSec > 0, "1_99 FP8 re-entering displayed floor 8.701+1.2=9.901G passes").toBe(true);

    // Apple/CPU ComfyUI Auto never hardcodes PyTorch SDPA
    const cfgMacAuto = resolveWorkbenchConfig(flux1, HW_PRESET_BY_ID["mac48"].hw, mkOv({ wbAttn: "auto" }), taxonomy, "en")!;
    const cmdMacAuto = buildWorkbenchCommands(flux1, cfgMacAuto, estimatePerformance(flux1, cfgMacAuto, taxonomy, "en"), taxonomy, "en")[0].code;
    expect(cmdMacAuto, "Apple Auto omits hardcoded PyTorch SDPA").not.toContain("PyTorch SDPA");
    expect(cmdMacAuto, "Apple Auto notes ComfyUI default auto-selected attention").toContain("ComfyUI default auto-selected attention");
  });

  it("enforces structure similarity vs verified lineage separation, #/graph routing, and gallery/SVG export UX guards", () => {
    // 1) Parse and validate static structure-neighbors.v1.json via strict Zod discriminated schemas
    const rawGraph = JSON.parse(
      fs.readFileSync(path.join(APP_ROOT, "public/data/structure-neighbors.v1.json"), "utf-8"),
    );
    const sg = StructureNeighborsSchema.parse(rawGraph);
    expect(sg.nodes.length).toBeGreaterThanOrEqual(129);
    expect(sg.stats.verifiedLineageEdges).toBe(sg.verifiedLineage.length);
    expect(sg.verifiedLineage.length).toBeGreaterThanOrEqual(10);
    expect(sg.stats.codeAnalyzedNodes).toBeGreaterThanOrEqual(100);
    expect(sg.stats.codeAstPairs).toBeGreaterThanOrEqual(50);
    expect(sg.measuredSimilarity.filter((e) => e.scope === "code_ast").length).toBe(sg.stats.codeAstPairs);
    // Strict boundary: every exact_shape pair uses all_shards only; every code_ast pair has codeEvidence and remains undirected
    for (const e of sg.measuredSimilarity) {
      expect(e.aId < e.bId).toBe(true);
      if (e.scope === "exact_shape") {
        expect(e.observedCoverage.aCoverage).toBe("all_shards");
        expect(e.observedCoverage.bCoverage).toBe("all_shards");
        expect(e.codeEvidence).toBeUndefined();
      } else if (e.scope === "code_ast") {
        expect(e.codeEvidence).toBeDefined();
        expect(e.codeEvidence!.residualNovelScore).toBeLessThanOrEqual(1);
      } else {
        expect(e.codeEvidence).toBeUndefined();
      }
    }
    // Reject tampering: directed field injected into measuredSimilarity or code_ast missing codeEvidence must fail Zod strict parse
    expect(
      StructureNeighborsSchema.safeParse({
        ...rawGraph,
        measuredSimilarity: [{ ...rawGraph.measuredSimilarity[0], parentId: "1_160" }],
      }).success,
    ).toBe(false);
    const firstAstEdge = rawGraph.measuredSimilarity.find((e: { scope: string }) => e.scope === "code_ast");
    expect(firstAstEdge).toBeDefined();
    const { codeEvidence: _omit, ...tamperedAstEdge } = firstAstEdge;
    expect(
      StructureNeighborsSchema.safeParse({
        ...rawGraph,
        measuredSimilarity: [tamperedAstEdge],
      }).success,
    ).toBe(false);

    // 2) #/graph/<slug> hash parsing & building + 1->2-hop subgraph + layout + strictly separated JSON export
    const parsedGraph = parseAtlasHash("#/graph/qwen3-5-27b");
    expect(parsedGraph).toEqual({ tab: "graph", modelSlug: "qwen3-5-27b" });
    expect(buildAtlasHash(parsedGraph)).toBe("#/graph/qwen3-5-27b");

    const sub1 = buildExploreSubgraph({
      seedSlug: "qwen3-5-27b",
      neighborsDoc: sg,
      atlas,
      indexes: idx,
      allRows,
      toggles: {
        showVerifiedLineage: true,
        showExactShape: true,
        showCodeAst: true,
        showTopologyDist: true,
        showMechLiterature: true,
      },
      locale: "en",
    });
    expect(sub1.nodes.length).toBeGreaterThan(3);
    expect(sub1.nodes.length).toBeLessThanOrEqual(40);
    expect(sub1.edges.length).toBeLessThanOrEqual(80);
    expect(sub1.edges.some((e) => e.kind === "exact_shape")).toBe(true);
    expect(sub1.edges.some((e) => e.kind === "verified_lineage" && e.directed)).toBe(true);

    const subAst = buildExploreSubgraph({
      seedSlug: "qwen4-35b-a3b",
      neighborsDoc: sg,
      atlas,
      indexes: idx,
      allRows,
      toggles: {
        showVerifiedLineage: false,
        showExactShape: false,
        showCodeAst: true,
        showTopologyDist: false,
        showMechLiterature: false,
      },
      locale: "en",
    });
    expect(subAst.edges.some((e) => e.kind === "code_ast" && !e.directed && Boolean(e.codeEvidence))).toBe(true);

    const lay = computeExploreGraphLayout(sub1);
    expect(lay.nodes.length).toBe(sub1.nodes.length);

    const exported = buildGraphExportSnapshot(sub1) as {
      verifiedLineage: unknown[];
      measuredSimilarity: unknown[];
      mechanismAndLiterature: unknown[];
    };
    expect(Array.isArray(exported.verifiedLineage)).toBe(true);
    expect(Array.isArray(exported.measuredSimilarity)).toBe(true);
    expect(Array.isArray(exported.mechanismAndLiterature)).toBe(true);

    // 3) Raschka UX 4 items: SVG/PNG uses data:image/svg+xml (never blob: img under strict CSP),
    //    gallery & YAML/JSONL client export exist, and Further Reading footer cites external links cleanly
    const topoSrc = fs.readFileSync(path.join(APP_ROOT, "src/atlas/TopologySvg.tsx"), "utf-8");
    const modelsSrc = fs.readFileSync(path.join(APP_ROOT, "src/atlas/ModelsSection.tsx"), "utf-8");
    const atlasSrc = fs.readFileSync(path.join(APP_ROOT, "src/atlas/AtlasApp.tsx"), "utf-8");
    expect(topoSrc).toContain("data:image/svg+xml;charset=utf-8,");
    expect(topoSrc).not.toContain("createObjectURL");
    expect(modelsSrc).toContain('viewMode === "gallery"');
    expect(modelsSrc).toContain("open-weight-model-ark-models.yml");
    expect(modelsSrc).toContain("/blob/main/config.json");
    expect(atlasSrc).toContain("React.lazy");
    expect(atlasSrc).toContain("sebastianraschka.com/llm-architecture-gallery/");
  });
});
