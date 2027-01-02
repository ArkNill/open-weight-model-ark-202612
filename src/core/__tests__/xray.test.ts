import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  XrayDetailSchema,
  XrayDetailStrictSchema,
  XrayIndexSchema,
  XrayIndexStrictSchema,
  buildAtlasUrlFromXray,
  buildMainArkUrlFromXray,
  buildPlainModelSummary,
  buildPracticalRecipes,
  buildPresetPlan,
  buildXrayAgentMarkdown,
  buildXrayCompactJson,
  buildXrayHash,
  buildXraySubpageUrl,
  compareXrayDirectoryModels,
  compareXrayModels,
  computeCoreNonExpertBytes,
  computeNoFfnLayers,
  computePrunableAuxBytes,
  computeRoleShareOfMeasured,
  computeRoleShareOfTotal,
  fmtBytes,
  getLayerTensorGroups,
  getXrayAccountingBasis,
  normalizeXrayReleaseKey,
  parseXrayHash,
  resolveCompareSelection,
  simulateSurgeryAndQuant,
  validateXrayFlagConsistency,
  type XrayIndexModel,
} from "../xray";
import { scanForbiddenApis, scanForbiddenAssetRequests, scanPublicLeaks } from "../privacyGuard";

const APP_ROOT = path.resolve(__dirname, "../../..");

describe("Open-Weight Model Layer & Expert X-Ray (/xray/)", () => {
  const indexPath = path.join(APP_ROOT, "public/data/xray-index.json");
  const jsonlPath = path.join(APP_ROOT, "public/data/xray-summary.jsonl");
  const detailDir = path.join(APP_ROOT, "public/data/xray");
  const rawIndex = fs.readFileSync(indexPath, "utf-8");
  const rawJsonl = fs.readFileSync(jsonlPath, "utf-8");
  const index = XrayIndexSchema.parse(JSON.parse(rawIndex));
  const okModels = index.models.filter((m) => m.status === "ok");

  it("validates xray-index, catalog parity, JSONL strict types, 100% of detail JSONs, and zero leaks", () => {
    expect(scanPublicLeaks(rawIndex)).toEqual([]);
    expect(scanPublicLeaks(rawJsonl)).toEqual([]);
    expect(index.stats.dissected).toBeGreaterThanOrEqual(100);
    expect(okModels.length).toBe(index.stats.dissected);

    // Bidirectional catalog target selection & source-copied field parity (incl. RAG MoE exclusion)
    const catalog = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "public/data/catalog.json"), "utf-8")) as {
      sheets: { key: string; rows: { id: string; slug: string; model: string; cat: string; prec: string; lic: string; orig_gb: number; link_url?: string; link_txt?: string; inf?: { is_moe?: boolean; role?: string }; arch?: { family?: string | null } }[] }[];
    };
    const LLM_CATS = new Set(["공식 LLM", "초대형 MoE (T1)", "초대형 MoE (T2)", "확산 LLM", "수학/과학"]);
    const s1Rows = catalog.sheets.find((s) => s.key === "s1")?.rows ?? [];
    const expectedTargetSlugs = new Set(
      s1Rows
        .filter((r) => {
          const role = String(r.inf?.role || "").trim().toLowerCase();
          if (r.cat === "RAG" || role === "rag" || role.startsWith("rag_")) return false;
          return Boolean(r.inf?.is_moe) || LLM_CATS.has(r.cat);
        })
        .map((r) => r.slug),
    );
    const catBySlug = new Map<string, { id: string; slug: string; model: string; lic: string; cat: string; prec: string; origGb: number; archFamily: string | null; repoId: string | null }>();
    for (const sh of catalog.sheets) {
      for (const r of sh.rows) {
        const mUrl = String(r.link_url || "").match(/^https:\/\/huggingface\.co\/([^/\s]+\/[^/\s?#]+)/);
        const repoId = mUrl ? mUrl[1] : /^[^/\s]+\/[^/\s]+$/.test(String(r.link_txt || "").trim()) ? String(r.link_txt).trim() : null;
        catBySlug.set(r.slug, {
          id: r.id,
          slug: r.slug,
          model: r.model,
          lic: String(r.lic || ""),
          cat: r.cat || "",
          prec: String(r.prec || ""),
          origGb: Number(r.orig_gb || 0),
          archFamily: r.arch?.family ?? null,
          repoId,
        });
      }
    }
    const seenIds = new Set<string>();
    const seenSlugs = new Set<string>();
    for (const m of index.models) {
      expect(seenIds.has(m.id), `Duplicate id ${m.id}`).toBe(false);
      expect(seenSlugs.has(m.slug), `Duplicate slug ${m.slug}`).toBe(false);
      seenIds.add(m.id);
      seenSlugs.add(m.slug);
      const crow = catBySlug.get(m.slug);
      expect(crow, `Slug ${m.slug} missing from catalog.json`).toBeDefined();
      expect(m.id).toBe(crow!.id);
      expect(m.model).toBe(crow!.model);
      expect(m.lic).toBe(crow!.lic);
      expect(m.cat).toBe(crow!.cat);
      expect(m.prec).toBe(crow!.prec);
      expect(m.origGb).toBeCloseTo(crow!.origGb, 5);
      expect(m.archFamily).toBe(crow!.archFamily);
      if (crow!.repoId) expect(m.repoId).toBe(crow!.repoId);
    }
    expect(seenSlugs).toEqual(expectedTargetSlugs);

    const jsonlLines = rawJsonl.trim().split("\n");
    expect(jsonlLines.length).toBe(okModels.length);
    const jsonlBySlug = new Map<string, Record<string, unknown>>();
    for (const ln of jsonlLines) {
      const rec = JSON.parse(ln) as Record<string, unknown>;
      expect(typeof rec.slug).toBe("string");
      expect(typeof rec.upstreamLicense).toBe("string");
      expect(typeof rec.isComplete).toBe("boolean");
      expect(typeof rec.isHelper).toBe("boolean");
      expect(typeof rec.directTensors).toBe("number");
      expect(typeof rec.propagatedTensors).toBe("number");
      expect([
        "all_shards_direct",
        "rep_shards_propagated_complete",
        "rep_shards_propagated_partial",
        "direct_partial",
      ]).toContain(rec.accountingBasis);
      expect(typeof rec.accountedRoutedExpertPct).toBe("number");
      if (rec.propagatedTensors === 0 && rec.headerCoverage === "all_shards") {
        expect(typeof rec.measuredRoutedExpertPct).toBe("number");
      } else {
        // Never conflate propagated totals with direct-only measured share!
        expect(rec.measuredRoutedExpertPct).toBeNull();
      }
      expect(rec.unprobedByRole).toBeTypeOf("object");
      if (rec.isComplete) {
        expect(typeof rec.routedExpertPct).toBe("number");
      } else {
        // Whole-model routedExpertPct MUST be withheld (null) on partial models!
        expect(rec.routedExpertPct).toBeNull();
      }
      jsonlBySlug.set(String(rec.slug), rec);
    }

    const diskFiles = fs.readdirSync(detailDir).filter((f) => f.endsWith(".json")).sort();
    const expectedFiles = okModels.map((m) => `${m.slug}.json`).sort();
    expect(diskFiles).toEqual(expectedFiles);

    for (const m of okModels) {
      const fpath = path.join(detailDir, `${m.slug}.json`);
      const raw = fs.readFileSync(fpath, "utf-8");
      expect(scanPublicLeaks(raw), `Leak in ${m.slug}.json`).toEqual([]);
      const det = XrayDetailSchema.parse(JSON.parse(raw));
      expect(det.slug).toBe(m.slug);
      expect(det.id).toBe(m.id);
      expect(det.repoId).toBe(m.repoId);
      expect(det.numLayers).toBe(m.numLayers);
      expect(det.roleBytes).toEqual(m.roleBytes);
      expect(det.unprobedByRole).toEqual(m.unprobedByRole);
      expect(det.totalBytes).toBeGreaterThan(0);

      const jrec = jsonlBySlug.get(m.slug);
      expect(jrec).toBeDefined();
      expect(jrec!.id).toBe(m.id);
      expect(jrec!.unprobedByRole).toEqual(m.unprobedByRole);

      // roleBytes sum === totalBytes
      const rbSum = Object.values(det.roleBytes).reduce((a, b) => a + b, 0);
      expect(rbSum, `roleBytes sum mismatch in ${m.slug}`).toBe(det.totalBytes);

      // Zero corrupted split dots (e.g. "ffnexperts." / "mlpexperts." / "layers.1experts.")
      for (const [pid, groups] of Object.entries(det.layerProfiles)) {
        for (const g of groups) {
          expect(g.template, `Missing dot before experts in ${m.slug} ${pid}`).not.toMatch(/[a-z0-9]experts\.\{E\}/);
        }
      }

      if (det.layers.length > 0) {
        const firstGroups = getLayerTensorGroups(det, det.layers[0]);
        expect(firstGroups.length).toBeGreaterThan(0);
        for (const g of firstGroups) {
          expect(g.template.includes("{L}")).toBe(false);
        }
      }

      // Compact JSON must stay genuinely compact (< 3,000 bytes, never 500 KB!)
      const cjson = buildXrayCompactJson(det);
      expect(Buffer.byteLength(cjson, "utf-8"), `Compact JSON bloated on ${m.slug}`).toBeLessThan(3000);
      if (det.isComplete) {
        expect(det.unprobedTensors, `isComplete=true with unprobed in ${m.slug}`).toBe(0);
        expect(det.shardOverflowCount, `isComplete=true with overflow in ${m.slug}`).toBe(0);
      }
    }
  });

  it("enforces exact FP4-in-I8 & BitNet 4x parameter recovery and architecture accuracy", () => {
    const load = (slug: string) =>
      XrayDetailSchema.parse(JSON.parse(fs.readFileSync(path.join(detailDir, `${slug}.json`), "utf-8")));

    // DeepSeek V4 Pro & V4.1 Flash FP4 experts in I8 must match exact logical params (~1.6T / ~763B)!
    const v4Pro = load("deepseek-v4-pro");
    expect(v4Pro.totalParamsExtracted).toBeGreaterThan(1_550_000_000_000);
    expect(v4Pro.totalParamsExtracted).toBeLessThan(1_650_000_000_000);
    const v4ProHyb = simulateSurgeryAndQuant(v4Pro, buildPresetPlan("moe_gpu_ram_hybrid", v4Pro));
    const v4ProRouted = v4ProHyb.byRole.find((r) => r.role === "routed_expert")!;
    // 1.547T logical routed params * 4.25 / 8 ≈ 822 GB (NOT halved to 411 GB!)
    expect(v4ProRouted.newBytes).toBeGreaterThan(780_000_000_000);

    const v41 = load("deepseek-v4-1-flash-1214");
    expect(v41.totalParamsExtracted).toBeGreaterThan(740_000_000_000);
    expect(v41.roleBytes.memory_table).toBeGreaterThan(180_000_000_000);
    expect(v41.roleBytes.vision).toBeGreaterThan(800_000_000); // vision.blocks isolated

    // BitNet b1.58 4x U8 ternary packing (~2.41B)
    const bitnet = load("microsoft-bitnet-b1-58-2b4t");
    expect(bitnet.totalParamsExtracted).toBeGreaterThan(2_350_000_000);
    expect(bitnet.totalParamsExtracted).toBeLessThan(2_500_000_000);

    // Amazon Ergo MoE 256E fused_3d, L0 dense, shared_expert > 16GB, MXFP4 same-quant preserves exact 574,988,746,752 B!
    const ergo = load("amazon-ergo-1-1t-a55b");
    expect(ergo.moeLayers).toBeGreaterThanOrEqual(60);
    expect(ergo.expertLayout).toBe("fused_3d");
    expect(ergo.layers[0].ffnKind).toBe("dense");
    expect(ergo.roleBytes.routed_expert).toBeGreaterThan(500_000_000_000);
    expect(ergo.roleBytes.shared_expert).toBeGreaterThan(16_000_000_000);
    const ergoMxfp4Plan = buildPresetPlan("original", ergo);
    ergoMxfp4Plan.roles.routed_expert = { quant: "mxfp4", placement: "gpu" };
    const ergoMxfp4Sim = simulateSurgeryAndQuant(ergo, ergoMxfp4Plan);
    expect(ergoMxfp4Sim.byRole.find((r) => r.role === "routed_expert")?.newBytes).toBe(574_988_746_752);

    // Kimi K3.1 REAP 50% preserves fixed latent projections (exact 723,228,033,024 B!)
    const kimi = load("kimi-k3-1-pro");
    expect(kimi.numActiveExperts).toBe(16);
    expect(kimi.mixerKinds).toContain("linear_kda");
    const kimiReap50 = buildPresetPlan("original", kimi);
    kimiReap50.prunedExpertPct = 50;
    const kimiReapSim = simulateSurgeryAndQuant(kimi, kimiReap50);
    expect(kimiReapSim.expertPruneSavedBytes).toBe(723_228_033_024);

    // Inkling Mini/Small F32 [1] outer_scale_denominator stay fixed (unsplit) under REAP 50%, AND mixed FP4/FP8 experts re-quantize FP4 layers while preserving native FP8 layers!
    const inkMini = load("inkling-2-mini");
    const inkMiniReap = buildPresetPlan("original", inkMini);
    inkMiniReap.prunedExpertPct = 50;
    expect(simulateSurgeryAndQuant(inkMini, inkMiniReap).expertPruneSavedBytes).toBe(7_835_232_256);
    const inkMiniFp8 = buildPresetPlan("original", inkMini);
    inkMiniFp8.roles.routed_expert = { quant: "fp8", placement: "gpu" };
    // 20 FP4 layers re-quantized to FP8 (8.25 bpw) + 4 native FP8 layers preserved verbatim
    expect(simulateSurgeryAndQuant(inkMini, inkMiniFp8).byRole.find((r) => r.role === "routed_expert")?.newBytes).toBe(
      24_843_386_892,
    );

    const inkSmall = load("thinking-machines-inkling-2-small");
    const inkSmallReap = buildPresetPlan("original", inkSmall);
    inkSmallReap.prunedExpertPct = 50;
    expect(simulateSurgeryAndQuant(inkSmall, inkSmallReap).expertPruneSavedBytes).toBe(188_045_389_824);
    const inkSmallFp8 = buildPresetPlan("original", inkSmall);
    inkSmallFp8.roles.routed_expert = { quant: "fp8", placement: "gpu" };
    // FP4 layers up-quantized to FP8 + native FP8 layers preserved verbatim (strictly > original mixed bytes)
    expect(simulateSurgeryAndQuant(inkSmall, inkSmallFp8).byRole.find((r) => r.role === "routed_expert")?.newBytes).toBeGreaterThan(
      inkSmall.roleBytes.routed_expert,
    );

    // Mistral Small 4 BF16 [128] *_proj_activation_scale classified as quant_aux, preserved on FP8 same-quant, AND scales along E-axis under REAP 50%!
    const mistral4 = load("mistral-small-4-119b-a6-5b");
    const mistral4ActScale = Object.values(mistral4.layerProfiles)
      .flat()
      .find((g) => g.template.includes("down_proj_activation_scale"));
    expect(mistral4ActScale?.tensorKind).toBe("quant_aux");
    expect(mistral4ActScale?.isScale).toBe(true);
    const mistral4Fp8 = buildPresetPlan("original", mistral4);
    mistral4Fp8.roles.routed_expert = { quant: "fp8", placement: "gpu" };
    expect(simulateSurgeryAndQuant(mistral4, mistral4Fp8).byRole.find((r) => r.role === "routed_expert")?.newBytes).toBe(
      mistral4.roleBytes.routed_expert,
    );
    const mistral4Reap = buildPresetPlan("original", mistral4);
    mistral4Reap.prunedExpertPct = 50;
    expect(simulateSurgeryAndQuant(mistral4, mistral4Reap).expertPruneSavedBytes).toBe(57_982_076_928);

    // Per-layer ordered compress_ratios (incl. backbone vs extra) & indexer_types preserved in detail JSON!
    expect(v41.configSummary.compressRatiosByLayer?.length).toBe(43);
    expect(v41.configSummary.compressRatiosByLayer?.[3]).toBe(2);
    expect(v41.configSummary.compressRatiosByLayer?.[21]).toBe(1);
    expect(v41.configSummary.compressRatiosBackboneCount).toBe(40);
    expect(v41.configSummary.compressRatiosSchedule).toContain("extra[40-42]");

    const mistralLarge = load("mistral-large-4-1t-a52b");
    expect(mistralLarge.configSummary.indexerTypesByLayer?.length).toBe(72);
    expect(mistralLarge.configSummary.indexerTypesByLayer?.[16]).toBe("full");
    expect(mistralLarge.configSummary.indexerTypesByLayer?.[17]).toBe("shared");

    const glm54 = load("z-ai-glm-5-4");
    expect(glm54.configSummary.indexerTypesByLayer?.length).toBe(78);
    expect(glm54.configSummary.indexerTypesByLayer?.[2]).toBe("full");
    expect(glm54.configSummary.indexerTypesByLayer?.[3]).toBe("shared");

    // Granite Switch 64 Dense layers keep dense_ffn > 50 GB (not 0 B!)
    const granite = load("ibm-granite-4-1-switch-30b");
    expect(granite.isMoe).toBe(false);
    expect(granite.roleBytes.dense_ffn).toBeGreaterThan(50_000_000_000);

    // Inkling unembed & Zonos3 text_lm_head protected as lm_head (not other!)
    const inkling = load("thinking-machines-inkling-2-small");
    expect(inkling.roleBytes.lm_head).toBeGreaterThan(1_800_000_000);
    for (const t of [...inkling.loraTargets.attn, ...inkling.loraTargets.mlp]) {
      expect(t).not.toMatch(/amax|denominator/i);
    }
    const zonos3 = load("zyphra-zonos3-small-61b-audio-moe");
    expect(zonos3.roleBytes.lm_head).toBeGreaterThan(200_000_000);

    // Previously partial models are now 100% complete (0 unprobed, 100% byte balance)
    const hy41 = load("tencent-hy4-1-flash");
    const hy4Base = load("tencent-hy4-flash-base");
    const longcat = load("meituan-longcat-2-5-1-78t");
    const river1 = load("river-ai-river-1-base-2-66t-a52-8b");
    for (const cm of [hy4Base, hy41, longcat, river1]) {
      expect(cm.isComplete, `${cm.slug} should be complete`).toBe(true);
      expect(cm.unprobedTensors, `${cm.slug} unprobed`).toBe(0);
      expect(cm.unprobedByRole, `${cm.slug} unprobedByRole`).toEqual({});
      expect(cm.byteBalancePct, `${cm.slug} byteBalancePct`).toBe(100);
    }
    expect(hy41.layers.find((l) => l.index === 11)?.hasMemoryTable).toBe(true);
    expect(hy41.layers.find((l) => l.index === 21)?.hasMemoryTable).toBe(true);

    // Partial-model contract (synthetic fixtures): withhold whole-model % shares, separate unprobedByRole, and never mislabel partial sum as total!
    const hy4BasePartial = {
      ...hy4Base,
      isComplete: false,
      directTensors: hy4Base.directTensors - 1,
      unprobedTensors: 1,
      unprobedByRole: { memory_table: 1 },
      byteBalancePct: 92.78,
    };
    const hy41Partial = {
      ...hy41,
      isComplete: false,
      directTensors: hy41.directTensors - 2,
      unprobedTensors: 2,
      unprobedByRole: { memory_table: 2 },
      byteBalancePct: 85.62,
    };
    const longcatPartial = {
      ...longcat,
      isComplete: false,
      directTensors: longcat.directTensors - 21,
      unprobedTensors: 21,
      unprobedByRole: { memory_table: 15, mtp: 6 },
      byteBalancePct: 90.05,
    };
    for (const pm of [hy4BasePartial, hy41Partial, longcatPartial]) {
      expect(computeRoleShareOfTotal(pm, "routed_expert")).toBeNull();
      expect(computeRoleShareOfMeasured(pm, "routed_expert")).toBeGreaterThan(50);
      const koSum = buildPlainModelSummary(pm, "ko");
      const enSum = buildPlainModelSummary(pm, "en");
      expect(koSum.bullets.join(" ")).not.toMatch(/전체의\s+\d/);
      expect(enSum.bullets.join(" ")).not.toMatch(/of total weights/);
      expect(koSum.bullets.join(" ")).toContain("보류");
      expect(enSum.bullets.join(" ")).toContain("withheld");
      expect(koSum.offloadHighlight).toContain("미측정");
      expect(enSum.offloadHighlight).toContain("unprobed");
    }
    const kimiVsLongcat = compareXrayModels(kimi, longcatPartial, "ko");
    const auxRow = kimiVsLongcat.find((r) => r.labelEn.includes("Auxiliary"))!;
    expect(auxRow.right).toContain("미측정");
    expect(auxRow.right).toContain("MTP헤드 6키");
    const memRow = kimiVsLongcat.find((r) => r.labelEn.includes("Memory Table"))!;
    expect(memRow.right).toContain("미측정 15키");
    expect(memRow.right).toContain("보류");

    const gptOss = load("openai-gpt-oss-120b");
    expect(gptOss.expertLayout).toBe("fused_4d");
    // GPT-OSS BF16 re-quantization drops old MXFP4 scales cleanly (exact 229,403,197,440 B!)
    const gptBf16Plan = buildPresetPlan("original", gptOss);
    gptBf16Plan.roles.routed_expert = { quant: "bf16", placement: "gpu" };
    const gptBf16Sim = simulateSurgeryAndQuant(gptOss, gptBf16Plan);
    expect(gptBf16Sim.byRole.find((r) => r.role === "routed_expert")?.newBytes).toBe(229_403_197_440);

    const gptOss20 = load("openai-gpt-oss-20b");
    const gpt20Bf16Plan = buildPresetPlan("original", gptOss20);
    gpt20Bf16Plan.roles.routed_expert = { quant: "bf16", placement: "gpu" };
    const gpt20Bf16Sim = simulateSurgeryAndQuant(gptOss20, gpt20Bf16Plan);
    expect(gpt20Bf16Sim.byRole.find((r) => r.role === "routed_expert")?.newBytes).toBe(38_233_866_240);

    // HunyuanImage moe_topk array -> 8, Zaya final router slots -> 17
    const hyImg = load("hunyuanimage-3-0-instruct");
    expect(hyImg.numActiveExperts).toBe(8);
    const zaya = load("zyphra-zaya1-5-8b-diffusion");
    expect(zaya.routerSlots).toBe(17);

    // NemoChonk mtp_layers isolated in mtp (not other!)
    const nemochonk = load("mistral-5-flash-nemochonk-flash");
    expect(nemochonk.mtpLayers).toBeGreaterThanOrEqual(1);
    expect(nemochonk.roleBytes.mtp).toBeGreaterThan(5_000_000_000);

    const qCoder = load("qwen3-coder-next-80b-a3b");
    expect(qCoder.mixerKinds).toContain("linear_gdn");
    expect(qCoder.mixerKinds).not.toContain("mamba");

    // Gemma 4 26B-A4B BF16 router.scale stays trainable weight (scaleBytes=0)
    const gemmaMoe = load("gemma-4-26b-a4b-instruct");
    expect(gemmaMoe.scaleBytes).toBe(0);
    expect(gemmaMoe.roleParams.router).toBeGreaterThan(0);

    // Patched/fixed complete models have 0 unprobed & 0 shard overflow!
    for (const completeSlug of ["ring-2-6-1t", "qwen3-8-flash-next", "ernie-5-5-flash-preview"]) {
      const m = load(completeSlug);
      expect(m.isComplete, `${completeSlug} should be complete`).toBe(true);
      expect(m.unprobedTensors, `${completeSlug} unprobed`).toBe(0);
      expect(m.shardOverflowCount, `${completeSlug} overflow`).toBe(0);
    }
  });

  it("guarantees ZERO overlap & ZERO truncation across ALL 103 models", () => {
    const load = (slug: string) =>
      XrayDetailSchema.parse(JSON.parse(fs.readFileSync(path.join(detailDir, `${slug}.json`), "utf-8")));

    for (const m of okModels) {
      const det = load(m.slug);
      const txtPlan = buildPresetPlan("text_only_lossless", det);
      const rec = buildPracticalRecipes(det, txtPlan);

      const protRe = rec.hfProtectRegex.startsWith("^") ? new RegExp(rec.hfProtectRegex) : null;
      const expRe = rec.hfExpertRegex.startsWith("^") ? new RegExp(rec.hfExpertRegex) : null;
      const dropRe = rec.hfDropRegex.startsWith("^") ? new RegExp(rec.hfDropRegex) : null;

      // Check every backbone layer template
      const denseIdxs = det.layers.filter((l) => l.ffnKind === "dense").map((l) => l.index);
      const denseProtSet = new Set(det.isMoe && denseIdxs.length > 0 && denseIdxs.length <= 8 ? denseIdxs : []);
      for (const lay of det.layers) {
        const groups = det.layerProfiles[lay.profileId] || [];
        for (const g of groups) {
          const sample = g.template.replace(/\{L\}/g, String(lay.index)).replace(/\{E\}/g, "0").replace(/\{S\}/g, "0").replace(/\{B\}/g, "0");
          const wantProt = g.role === "router" || g.role === "norm" || g.role === "shared_expert" || (g.role === "dense_ffn" && denseProtSet.has(lay.index));
          const wantExp = g.role === "routed_expert";
          if (wantProt) {
            expect(protRe?.test(sample), `Protect missed ${sample} in ${m.slug}`).toBe(true);
            expect(expRe?.test(sample) ?? false, `Expert collided with protect ${sample} in ${m.slug}`).toBe(false);
          }
          if (wantExp) {
            expect(expRe?.test(sample), `Expert missed ${sample} in ${m.slug}`).toBe(true);
            expect(protRe?.test(sample) ?? false, `Protect collided with expert ${sample} in ${m.slug}`).toBe(false);
          }
          expect(dropRe?.test(sample) ?? false, `Drop leaked into backbone ${sample} in ${m.slug}`).toBe(false);
        }
      }
      // Check MTP templates: NEVER matched by backbone Protect or Expert regexes !
      if (!det.isHelper && det.mtpBlocks.length > 0) {
        for (const mb of det.mtpBlocks) {
          for (const g of mb.tensorGroups) {
            const sample = g.template.replace(/\{E\}/g, "0").replace(/\{S\}/g, "0").replace(/\{B\}/g, "0");
            expect(dropRe?.test(sample), `Drop missed MTP ${sample} in ${m.slug}`).toBe(true);
            expect(protRe?.test(sample) ?? false, `Protect collided with MTP ${sample} in ${m.slug}`).toBe(false);
            expect(expRe?.test(sample) ?? false, `Expert collided with MTP ${sample} in ${m.slug}`).toBe(false);
          }
        }
      }
    }

    // Original plan must NOT force CPU -ot; unsupported RAM role (e.g. attn) MUST disable -ot copy!
    const qwen4 = load("qwen4-35b-a3b");
    const origRec = buildPracticalRecipes(qwen4, buildPresetPlan("original", qwen4));
    expect(origRec.llamaCppCommand).not.toContain("=CPU");
    expect(origRec.llamaCppCopyDisabled).toBe(false);

    const hybRec = buildPracticalRecipes(qwen4, buildPresetPlan("moe_gpu_ram_hybrid", qwen4));
    expect(hybRec.llamaCppCommand).toContain("=CPU");
    expect(hybRec.llamaCppCommand).not.toContain("\n");
    expect(hybRec.llamaCppCopyDisabled).toBe(false);

    const badRamPlan = buildPresetPlan("original", qwen4);
    badRamPlan.roles.attn = { quant: "keep", placement: "cpu_ram" };
    const badRamRec = buildPracticalRecipes(qwen4, badRamPlan);
    expect(badRamRec.llamaCppCopyDisabled).toBe(true);
    expect(badRamRec.llamaCppUnsupportedRamRoles).toContain("attn");
  });

  it("handles exact trailing-layer pruning, integer REAP, helper protection, diff, and safe hash routing", () => {
    const qwen4 = XrayDetailSchema.parse(JSON.parse(fs.readFileSync(path.join(detailDir, "qwen4-35b-a3b.json"), "utf-8")));
    const dspark = XrayDetailSchema.parse(JSON.parse(fs.readFileSync(path.join(detailDir, "inclusionai-ling-3-3-flash-dspark.json"), "utf-8")));

    // Trailing 1-layer prune on Original equals exact last layer's totalBytes!
    const p1 = buildPresetPlan("original", qwen4);
    p1.prunedLayerCount = 1;
    const s1 = simulateSurgeryAndQuant(qwen4, p1);
    const lastLayer = qwen4.layers[qwen4.layers.length - 1];
    expect(s1.layerPruneSavedBytes).toBe(lastLayer.totalBytes);
    expect(s1.prunedLayerIndices).toEqual([lastLayer.index]);

    // Integer REAP experts (256 * 15% = 38 whole experts, NOT 38.4!)
    const pReap = buildPresetPlan("original", qwen4);
    pReap.prunedExpertPct = 15;
    const sReap = simulateSurgeryAndQuant(qwen4, pReap);
    expect(sReap.prunedExpertsInt).toBe(38);
    expect(sReap.remainingExpertsInt).toBe(218);

    // Helper drafter keeps 100% bytes on text_only_lossless preset AND reports full coreNonExpertBytes (12.86 GB, not 0!)
    expect(dspark.isHelper).toBe(true);
    expect(computeCoreNonExpertBytes(dspark)).toBe(dspark.totalBytes);
    expect(computePrunableAuxBytes(dspark)).toBe(0);
    const dsSim = simulateSurgeryAndQuant(dspark, buildPresetPlan("text_only_lossless", dspark));
    expect(dsSim.resultBytes).toBe(dspark.totalBytes);

    // Plain summary, diff, MD export
    const sumKo = buildPlainModelSummary(qwen4, "ko");
    expect(sumKo.headline.length).toBeGreaterThan(10);
    expect(compareXrayModels(qwen4, dspark, "ko").length).toBeGreaterThanOrEqual(11);
    const md = buildXrayAgentMarkdown(qwen4, "ko");
    expect(md).toContain(qwen4.lic);
    expect(md).toContain("MITNC-1.0");

    // Malformed percent-encoding never throws URIError; one-sided compare hash round-trips & never overwrites user choice!
    expect(parseXrayHash("#/model/%")).toEqual({ tab: "inspect", invalidHash: true });
    expect(parseXrayHash("#/compare")).toEqual({ tab: "compare" });
    expect(buildXrayHash({ tab: "compare" })).toBe("#/compare");
    const oneLeftHash = buildXrayHash({ tab: "compare", compareLeft: "openai-gpt-oss-120b", compareRight: "" });
    expect(oneLeftHash).toBe("#/compare/openai-gpt-oss-120b/");
    expect(parseXrayHash(oneLeftHash)).toEqual({ tab: "compare", compareLeft: "openai-gpt-oss-120b", compareRight: "" });
    const oneRightHash = buildXrayHash({ tab: "compare", compareLeft: "", compareRight: "openai-gpt-oss-120b" });
    expect(oneRightHash).toBe("#/compare//openai-gpt-oss-120b");
    expect(parseXrayHash(oneRightHash)).toEqual({ tab: "compare", compareLeft: "", compareRight: "openai-gpt-oss-120b" });

    // Fresh default vs missing pair recovery (both A->B and B->A retain single selection and withhold table until 2 valid models!)
    const freshSel = resolveCompareSelection(index.models, parseXrayHash("#/compare"), "deepseek-v4-1-flash-1214", "z-ai-glm-5-4");
    expect(freshSel.isFreshDefault).toBe(true);
    expect(freshSel.hasValidPair).toBe(true);
    expect(freshSel.left?.slug).toBe("deepseek-v4-1-flash-1214");
    expect(freshSel.right?.slug).toBe("z-ai-glm-5-4");

    const missingSel = resolveCompareSelection(index.models, parseXrayHash("#/compare/missing/not-here"), "deepseek-v4-1-flash-1214", "z-ai-glm-5-4");
    expect(missingSel.hasValidPair).toBe(false);
    expect(missingSel.left).toBeNull();
    expect(missingSel.right).toBeNull();
    expect(missingSel.missingSlugs).toEqual(["missing", "not-here"]);

    const pickAOnly = resolveCompareSelection(index.models, parseXrayHash(oneLeftHash), "deepseek-v4-1-flash-1214", "z-ai-glm-5-4");
    expect(pickAOnly.hasValidPair).toBe(false);
    expect(pickAOnly.left?.slug).toBe("openai-gpt-oss-120b");
    expect(pickAOnly.right).toBeNull();

    const pickAThenB = resolveCompareSelection(
      index.models,
      parseXrayHash(buildXrayHash({ tab: "compare", compareLeft: "openai-gpt-oss-120b", compareRight: "kimi-k3-1-pro" })),
      "deepseek-v4-1-flash-1214",
      "z-ai-glm-5-4",
    );
    expect(pickAThenB.hasValidPair).toBe(true);
    expect(pickAThenB.left?.slug).toBe("openai-gpt-oss-120b");
    expect(pickAThenB.right?.slug).toBe("kimi-k3-1-pro");

    const pickBOnly = resolveCompareSelection(index.models, parseXrayHash(oneRightHash), "deepseek-v4-1-flash-1214", "z-ai-glm-5-4");
    expect(pickBOnly.hasValidPair).toBe(false);
    expect(pickBOnly.left).toBeNull();
    expect(pickBOnly.right?.slug).toBe("openai-gpt-oss-120b");

    const pickBThenA = resolveCompareSelection(
      index.models,
      parseXrayHash(buildXrayHash({ tab: "compare", compareLeft: "kimi-k3-1-pro", compareRight: "openai-gpt-oss-120b" })),
      "deepseek-v4-1-flash-1214",
      "z-ai-glm-5-4",
    );
    expect(pickBThenA.hasValidPair).toBe(true);
    expect(pickBThenA.left?.slug).toBe("kimi-k3-1-pro");
    expect(pickBThenA.right?.slug).toBe("openai-gpt-oss-120b");

    const r1 = parseXrayHash("#/model/qwen4-35b-a3b/layer/5");
    expect(buildXrayHash(r1)).toBe("#/model/qwen4-35b-a3b/layer/5");
    expect(buildXraySubpageUrl("/open-weight-model-ark-202612/", r1, "ko")).toBe(
      "/open-weight-model-ark-202612/xray/?lang=ko#/model/qwen4-35b-a3b/layer/5",
    );
    expect(buildMainArkUrlFromXray("/open-weight-model-ark-202612/", "#/wb/qwen4-35b-a3b", "en")).toBe(
      "/open-weight-model-ark-202612/?lang=en#/wb/qwen4-35b-a3b",
    );
    expect(buildAtlasUrlFromXray("/open-weight-model-ark-202612/", "deepseek_v4_mla_dsa", "ko", "deepseek-v4-pro")).toBe(
      "/open-weight-model-ark-202612/atlas/?lang=ko#/arch/deepseek_v4_mla_dsa?slug=deepseek-v4-pro",
    );
    expect(fmtBytes(1_500_000_000)).toBe("1.50 GB");
  });

  it("rejects all cross-file tampering cases (strict Zod/Python mutations) while passing clean copy", () => {
    // 1. Zod independently rejects spoofed Hy4 Base, invalid calendar date, missing layer roleBytes key, duplicate layer index, bad group shape, quantBytes=0, and all_shards spoof
    const hy4BaseRaw = JSON.parse(fs.readFileSync(path.join(detailDir, "tencent-hy4-flash-base.json"), "utf-8"));
    const gemmaRaw = JSON.parse(fs.readFileSync(path.join(detailDir, "gemma-4-e4b-instruct.json"), "utf-8"));
    const ergoRaw = JSON.parse(fs.readFileSync(path.join(detailDir, "amazon-ergo-1-1t-a55b.json"), "utf-8"));
    expect(XrayDetailSchema.safeParse(hy4BaseRaw).success).toBe(true);
    expect(XrayDetailSchema.safeParse(gemmaRaw).success).toBe(true);
    expect(XrayDetailSchema.safeParse(ergoRaw).success).toBe(true);
    expect(
      XrayDetailSchema.safeParse({
        ...hy4BaseRaw,
        isComplete: true,
        directTensors: hy4BaseRaw.directTensors - 1,
        unprobedTensors: 1,
        unprobedByRole: { memory_table: 1 },
      }).success,
    ).toBe(false);
    expect(XrayDetailSchema.safeParse({ ...hy4BaseRaw, unprobedByRole: { mtp: 1 } }).success).toBe(false);
    expect(
      XrayDetailSchema.safeParse({
        ...hy4BaseRaw,
        layers: hy4BaseRaw.layers.map((l: { index: number }) => (l.index === 21 ? { ...l, unprobedCount: 1 } : l)),
      }).success,
    ).toBe(false);
    expect(XrayDetailSchema.safeParse({ ...hy4BaseRaw, numLayers: 9999 }).success).toBe(false);
    expect(XrayDetailSchema.safeParse({ ...hy4BaseRaw, commitSha: "" }).success).toBe(false);
    expect(XrayDetailSchema.safeParse({ ...hy4BaseRaw, roleParams: {} }).success).toBe(false);
    expect(XrayIndexSchema.safeParse({ ...index, generatedAt: "not-a-date" }).success).toBe(false);
    expect(XrayIndexSchema.safeParse({ ...index, generatedAt: "2026-02-30T00:00:00Z" }).success).toBe(false);

    // v5 Zod cases: missing layers[0].roleBytes.dense_ffn, duplicate layer index, mismatched group shape, quantBytes=0, Ergo all_shards spoof
    const gemmaDelRole = structuredClone(gemmaRaw);
    delete gemmaDelRole.layers[0].roleBytes.dense_ffn;
    expect(XrayDetailSchema.safeParse(gemmaDelRole).success).toBe(false);

    const gemmaDupL = structuredClone(gemmaRaw);
    gemmaDupL.layers[1].index = 0;
    expect(XrayDetailSchema.safeParse(gemmaDupL).success).toBe(false);

    const gemmaBadShape = structuredClone(gemmaRaw);
    gemmaBadShape.layerProfiles.P0[0].shape = [1];
    expect(XrayDetailSchema.safeParse(gemmaBadShape).success).toBe(false);

    const gemmaBadQuant = structuredClone(gemmaRaw);
    gemmaBadQuant.quantBytes.BF16 = 0;
    expect(XrayDetailSchema.safeParse(gemmaBadQuant).success).toBe(false);

    expect(XrayDetailSchema.safeParse({ ...ergoRaw, headerCoverage: "all_shards" }).success).toBe(false);
    expect(XrayDetailSchema.safeParse({ ...ergoRaw, directTensors: 1275, propagatedTensors: 0 }).success).toBe(false);
    expect(XrayDetailSchema.safeParse({ ...ergoRaw, probedShards: ergoRaw.totalShards }).success).toBe(false);

    // v7 Zod checks: MiMo partial_probed lower bounds, all_shards headerSource, rawDtype<->quant, dtypes, 8B*totalShards cap, and UNPROBED scale preservation!
    const mimoRaw = JSON.parse(fs.readFileSync(path.join(detailDir, "mimo-v2-6-pro-rl.json"), "utf-8"));
    const mimoDirectSpoof = structuredClone(mimoRaw);
    mimoDirectSpoof.directTensors = mimoDirectSpoof.totalTensors;
    mimoDirectSpoof.propagatedTensors = 0;
    mimoDirectSpoof.missingWeightMapKeysCount = 0;
    expect(XrayDetailSchema.safeParse(mimoDirectSpoof).success).toBe(false);

    const mimoAllSpoof = structuredClone(mimoDirectSpoof);
    mimoAllSpoof.headerCoverage = "all_shards";
    mimoAllSpoof.probedShards = mimoAllSpoof.totalShards;
    expect(XrayDetailSchema.safeParse(mimoAllSpoof).success).toBe(false);

    const gemmaRawI16 = structuredClone(gemmaRaw);
    gemmaRawI16.layerProfiles.P0[0].rawDtype = "I16";
    expect(XrayDetailSchema.safeParse(gemmaRawI16).success).toBe(false);

    const gemmaBadDtypes = structuredClone(gemmaRaw);
    gemmaBadDtypes.quantProfile.dtypes = ["MXFP4"];
    expect(XrayDetailSchema.safeParse(gemmaBadDtypes).success).toBe(false);

    const gemmaPartL0 = structuredClone(gemmaRaw);
    gemmaPartL0.layers[0].headerSource = "partial_probed";
    expect(XrayDetailSchema.safeParse(gemmaPartL0).success).toBe(false);

    const ergoBadRef = structuredClone(ergoRaw);
    ergoBadRef.layers[2].headerSource = "propagated_from_L9999";
    expect(XrayDetailSchema.safeParse(ergoBadRef).success).toBe(false);

    const ergoTightCap = structuredClone(ergoRaw);
    ergoTightCap.repoSafetensorsBytes = ergoTightCap.totalBytes + 519; // < 8 * 65 = 520
    ergoTightCap.byteBalancePct = 100.0;
    expect(XrayDetailSchema.safeParse(ergoTightCap).success).toBe(false);

    // unit test: UNPROBED parent weight with sibling observed quant_aux scale must preserve scale bytes (0 B false saving on FP8 re-quant)
    const mistralDetail = XrayDetailSchema.parse(
      JSON.parse(fs.readFileSync(path.join(detailDir, "mistral-small-4-119b-a6-5b.json"), "utf-8")),
    );
    const mistralBroken = structuredClone(mistralDetail);
    const l29 = mistralBroken.layers.find((l) => l.index === 29)!;
    const p29 = structuredClone(mistralBroken.layerProfiles[l29.profileId]);
    l29.profileId = "P_broken29";
    mistralBroken.layerProfiles.P_broken29 = p29;
    const downGrp = p29.find((g) => g.template.endsWith("experts.down_proj") && g.tensorKind === "weight")!;
    const removedBytes = downGrp.totalBytes;
    downGrp.rawDtype = "UNPROBED";
    downGrp.quant = "UNPROBED";
    downGrp.shape = [];
    downGrp.bytesPerTensor = 0;
    downGrp.totalBytes = 0;
    downGrp.params = 0;
    l29.totalBytes -= removedBytes;
    l29.roleBytes.routed_expert -= removedBytes;
    mistralBroken.totalBytes -= removedBytes;
    mistralBroken.roleBytes.routed_expert -= removedBytes;
    const planOrig = buildPresetPlan("original", mistralBroken);
    const planFp8 = structuredClone(planOrig);
    planFp8.roles.routed_expert.quant = "fp8";
    const simOrig = simulateSurgeryAndQuant(mistralBroken, planOrig);
    const simFp8 = simulateSurgeryAndQuant(mistralBroken, planFp8);
    expect(simFp8.resultBytes).toBe(simOrig.resultBytes);
    expect(simFp8.savedBytes).toBe(0);

    // 2. Python validate_xray_bundle passes clean copy and rejects every tampered clone without touching disk!
    const pyCode = [
      "import copy, json, pathlib, sys",
      `sys.path.insert(0, ${JSON.stringify(path.join(APP_ROOT, "pipeline"))})`,
      "import export_v3_data as ev",
      `root = pathlib.Path(${JSON.stringify(APP_ROOT)})`,
      "cat = json.loads((root / 'public/data/catalog.json').read_text(encoding='utf-8'))",
      "cat_by_slug = {r['slug']: r for sh in cat['sheets'] for r in sh['rows']}",
      "idx = json.loads((root / 'public/data/xray-index.json').read_text(encoding='utf-8'))",
      "jsonl_txt = (root / 'public/data/xray-summary.jsonl').read_text(encoding='utf-8')",
      "xschema = json.loads((root / 'schemas/xray.schema.json').read_text(encoding='utf-8'))",
      "details = {p.stem: json.loads(p.read_text(encoding='utf-8')) for p in sorted((root / 'public/data/xray').glob('*.json'))}",
      "def run_val(i_obj, j_txt, d_map):",
      "    return ev.validate_xray_bundle(cat_by_slug=cat_by_slug, xray_idx_obj=i_obj, xray_jsonl_text=j_txt, detail_by_slug=d_map, catalog_obj=cat, xschema=xschema)",
      "clean_errs = run_val(idx, jsonl_txt, details)",
      "assert clean_errs == [], f'Clean copy failed: {clean_errs[:5]}'",
      "gemma_slug = next(m['slug'] for m in idx['models'] if m['status']=='ok' and 'gemma-4-e4b' in m['slug'])",
      "ergo_slug = 'amazon-ergo-1-1t-a55b'",
      "first_id = idx['models'][0]['id']",
      "# v4 Case 1-4",
      "i1 = copy.deepcopy(idx)",
      "m1 = next(m for m in i1['models'] if m['slug'] == gemma_slug)",
      "m1['roleBytes']['router'] += m1['roleBytes']['dense_ffn']; m1['roleBytes']['dense_ffn'] = 0",
      "assert run_val(i1, jsonl_txt, details), 'Case 1 must fail'",
      "i2, d2 = copy.deepcopy(idx), copy.deepcopy(details)",
      "next(m for m in i2['models'] if m['slug'] == gemma_slug)['id'] = first_id; d2[gemma_slug]['id'] = first_id",
      "j2 = '\\n'.join(json.dumps({**json.loads(ln), 'id': first_id}) if json.loads(ln)['slug'] == gemma_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(i2, j2, d2), 'Case 2 must fail'",
      "d3 = copy.deepcopy(details); d3[gemma_slug]['numLayers'] = 9999",
      "assert run_val(idx, jsonl_txt, d3), 'Case 3 must fail'",
      "i4, d4 = copy.deepcopy(idx), copy.deepcopy(details); hy_slug = 'tencent-hy4-flash-base'",
      "for target in (next(m for m in i4['models'] if m['slug'] == hy_slug), d4[hy_slug]):",
      "    target['isComplete'] = True; target['directTensors'] -= 1; target['unprobedTensors'] = 1; target['unprobedByRole'] = {'memory_table': 1}",
      "j4 = '\\n'.join(json.dumps({**json.loads(ln), 'isComplete': True, 'directTensors': json.loads(ln)['directTensors'] - 1, 'unprobedTensors': 1, 'unprobedByRole': {'memory_table': 1}}) if json.loads(ln)['slug'] == hy_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(i4, j4, d4), 'Case 4 must fail'",
      "# v5 Case 6: Delete layers[0].roleBytes.dense_ffn on Gemma E4B",
      "d6 = copy.deepcopy(details); del d6[gemma_slug]['layers'][0]['roleBytes']['dense_ffn']",
      "assert run_val(idx, jsonl_txt, d6), 'Case 6 (deleted layer roleBytes key) must fail'",
      "# v5 Case 7: Spoof Ergo headerCoverage=all_shards across index/detail/JSONL + stats",
      "i7, d7 = copy.deepcopy(idx), copy.deepcopy(details)",
      "next(m for m in i7['models'] if m['slug'] == ergo_slug)['headerCoverage'] = 'all_shards'",
      "i7['stats']['allShardsCount'] += 1; i7['stats']['repShardsCount'] -= 1",
      "d7[ergo_slug]['headerCoverage'] = 'all_shards'",
      "j7 = '\\n'.join(json.dumps({**json.loads(ln), 'headerCoverage': 'all_shards'}) if json.loads(ln)['slug'] == ergo_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(i7, j7, d7), 'Case 7 (Ergo all_shards spoof) must fail'",
      "# v5 Case 8a/8b/8c: Ergo direct/prop 1275/0, Ergo probedShards=65, Hy4 Base missingWeightMapKeysCount=0",
      "i8a, d8a = copy.deepcopy(idx), copy.deepcopy(details)",
      "for target in (next(m for m in i8a['models'] if m['slug'] == ergo_slug), d8a[ergo_slug]): target['directTensors'] = 1275; target['propagatedTensors'] = 0",
      "assert run_val(i8a, jsonl_txt, d8a), 'Case 8a must fail'",
      "i8b, d8b = copy.deepcopy(idx), copy.deepcopy(details)",
      "for target in (next(m for m in i8b['models'] if m['slug'] == ergo_slug), d8b[ergo_slug]): target['probedShards'] = target['totalShards']",
      "assert run_val(i8b, jsonl_txt, d8b), 'Case 8b must fail'",
      "d8c = copy.deepcopy(details); d8c[hy_slug]['missingWeightMapKeysCount'] = 0",
      "assert run_val(idx, jsonl_txt, d8c), 'Case 8c must fail'",
      "# v5 Case 9: Drop one gated row from xray-index (110 -> 109)",
      "i9 = copy.deepcopy(idx)",
      "gated_idx = next(k for k, m in enumerate(i9['models']) if m['status'] != 'ok')",
      "i9['models'].pop(gated_idx); i9['stats']['totalTargeted'] -= 1; i9['stats']['skippedCount'] -= 1",
      "assert run_val(i9, jsonl_txt, details), 'Case 9 (dropped catalog target row) must fail'",
      "# v5 Case 10: Tamper Gemma lic across index/detail/JSONL",
      "i10, d10 = copy.deepcopy(idx), copy.deepcopy(details)",
      "next(m for m in i10['models'] if m['slug'] == gemma_slug)['lic'] = 'mit / Open'; d10[gemma_slug]['lic'] = 'mit / Open'",
      "j10 = '\\n'.join(json.dumps({**json.loads(ln), 'upstreamLicense': 'mit / Open'}) if json.loads(ln)['slug'] == gemma_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(i10, j10, d10), 'Case 10 (catalog lic mismatch) must fail'",
      "# v5 Case 11a/11b/11c: Duplicate L0, P0 shape=[1], quantBytes.BF16=0",
      "d11a = copy.deepcopy(details); d11a[gemma_slug]['layers'][1]['index'] = 0",
      "assert run_val(idx, jsonl_txt, d11a), 'Case 11a (duplicate layer index) must fail'",
      "d11b = copy.deepcopy(details); d11b[gemma_slug]['layerProfiles']['P0'][0]['shape'] = [1]",
      "assert run_val(idx, jsonl_txt, d11b), 'Case 11b (mismatched group shape) must fail'",
      "d11c = copy.deepcopy(details); d11c[gemma_slug]['quantBytes']['BF16'] = 0",
      "assert run_val(idx, jsonl_txt, d11c), 'Case 11c (quantBytes=0) must fail'",
      "# Extra strictness checks (JSONL null-key deletion, bool->int 0, stats.configOnlyCount=10000, detail root=[], empty commitSha)",
      "j5a = '\\n'.join(json.dumps({k: v for k, v in json.loads(ln).items() if k != 'activeExperts'}) if json.loads(ln)['slug'] == gemma_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(idx, j5a, details), 'Case 5a must fail'",
      "j5b = '\\n'.join(json.dumps({**json.loads(ln), 'isHelper': 0}) if json.loads(ln)['slug'] == gemma_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(idx, j5b, details), 'Case 5b must fail'",
      "i5c = copy.deepcopy(idx); i5c['stats']['configOnlyCount'] = 10000",
      "assert run_val(i5c, jsonl_txt, details), 'Case 5c must fail'",
      "d5d = copy.deepcopy(details); d5d[gemma_slug] = []",
      "assert run_val(idx, jsonl_txt, d5d), 'Case 5d must fail'",
      "i5e, d5e = copy.deepcopy(idx), copy.deepcopy(details)",
      "next(m for m in i5e['models'] if m['slug'] == gemma_slug)['commitSha'] = ''; d5e[gemma_slug]['commitSha'] = ''",
      "assert run_val(i5e, jsonl_txt, d5e), 'Case 5e must fail'",
      "# v6 Case 12: Kimi direct/prop 497340/0 + missingWeightMapKeysCount=0 (contradicts propagated layers); Ergo L2 headerSource=probed; Hy4 L21 headerSource=probed; Ergo config_only; Gemma balance=100.01 / repoBytes=0 / primary=MXFP4",
      "kimi_slug = 'kimi-k3-1-pro'",
      "i12a, d12a = copy.deepcopy(idx), copy.deepcopy(details)",
      "km = next(m for m in i12a['models'] if m['slug'] == kimi_slug)",
      "km['directTensors'] = km['totalTensors']; km['propagatedTensors'] = 0",
      "d12a[kimi_slug]['directTensors'] = d12a[kimi_slug]['totalTensors']; d12a[kimi_slug]['propagatedTensors'] = 0; d12a[kimi_slug]['missingWeightMapKeysCount'] = 0",
      "assert run_val(i12a, jsonl_txt, d12a), 'Case 12a (Kimi propagated->direct spoof) must fail'",
      "d12b = copy.deepcopy(details); d12b[ergo_slug]['layers'][2]['headerSource'] = 'probed'",
      "assert run_val(idx, jsonl_txt, d12b), 'Case 12b (Ergo L2 headerSource=probed) must fail'",
      "i12c, d12c = copy.deepcopy(idx), copy.deepcopy(details)",
      "l21_12c = next(l for l in d12c[hy_slug]['layers'] if l['index']==21)",
      "p12c = copy.deepcopy(d12c[hy_slug]['layerProfiles'][l21_12c['profileId']])",
      "m12c_entry = next(g for g in p12c if g['role'] == 'memory_table')",
      "m12c_bytes = m12c_entry['totalBytes']",
      "m12c_entry.update({'quant': 'UNPROBED', 'rawDtype': 'UNPROBED', 'bytesPerTensor': 0, 'totalBytes': 0, 'params': 0, 'shape': []})",
      "d12c[hy_slug]['layerProfiles']['P_UNP_TEST'] = p12c",
      "l21_12c['profileId'] = 'P_UNP_TEST'; l21_12c['totalBytes'] -= m12c_bytes; l21_12c['roleBytes']['memory_table'] -= m12c_bytes; l21_12c['unprobedCount'] = 1; l21_12c['headerSource'] = 'probed'",
      "assert any('headerSource=probed contradicts unprobedCount=1' in e for e in run_val(i12c, jsonl_txt, d12c)), 'Case 12c (Hy4 L21 headerSource=probed with unprobed) must fail'",
      "i12d, d12d = copy.deepcopy(idx), copy.deepcopy(details)",
      "next(m for m in i12d['models'] if m['slug'] == ergo_slug)['headerCoverage'] = 'config_only'; d12d[ergo_slug]['headerCoverage'] = 'config_only'",
      "i12d['stats']['repShardsCount'] -= 1; i12d['stats']['configOnlyCount'] += 1",
      "j12d = '\\n'.join(json.dumps({**json.loads(ln), 'headerCoverage': 'config_only'}) if json.loads(ln)['slug'] == ergo_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(i12d, j12d, d12d), 'Case 12d (ok model with config_only) must fail'",
      "i12e, d12e = copy.deepcopy(idx), copy.deepcopy(details)",
      "next(m for m in i12e['models'] if m['slug'] == gemma_slug)['byteBalancePct'] = 100.01; d12e[gemma_slug]['byteBalancePct'] = 100.01",
      "j12e = '\\n'.join(json.dumps({**json.loads(ln), 'byteBalancePct': 100.01}) if json.loads(ln)['slug'] == gemma_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(i12e, j12e, d12e), 'Case 12e (byteBalancePct=100.01) must fail'",
      "i12f, d12f = copy.deepcopy(idx), copy.deepcopy(details)",
      "next(m for m in i12f['models'] if m['slug'] == gemma_slug)['quantProfile']['primary'] = 'MXFP4'; d12f[gemma_slug]['quantProfile']['primary'] = 'MXFP4'",
      "j12f = '\\n'.join(json.dumps({**json.loads(ln), 'primaryQuant': 'MXFP4'}) if json.loads(ln)['slug'] == gemma_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(i12f, j12f, d12f), 'Case 12f (quantProfile.primary spoof) must fail'",
      "# v7 Case 13a-13f: MiMo partial_probed direct/all_shards/lower-bound spoofs, Gemma all_shards partial_probed / rawDtype=I16 / quantProfile.dtypes, Ergo invalid headerSource & 8B*totalShards physical cap",
      "mimo_slug = 'mimo-v2-6-pro-rl'",
      "i13a, d13a = copy.deepcopy(idx), copy.deepcopy(details)",
      "mm = next(m for m in i13a['models'] if m['slug'] == mimo_slug)",
      "mm['directTensors'] = mm['totalTensors']; mm['propagatedTensors'] = 0",
      "d13a[mimo_slug]['directTensors'] = d13a[mimo_slug]['totalTensors']; d13a[mimo_slug]['propagatedTensors'] = 0; d13a[mimo_slug]['missingWeightMapKeysCount'] = 0",
      "assert run_val(i13a, jsonl_txt, d13a), 'Case 13a (MiMo rep direct=total) must fail'",
      "i13b, d13b = copy.deepcopy(i13a), copy.deepcopy(d13a)",
      "mmb = next(m for m in i13b['models'] if m['slug'] == mimo_slug)",
      "mmb['headerCoverage'] = 'all_shards'; mmb['probedShards'] = mmb['totalShards']",
      "i13b['stats']['allShardsCount'] += 1; i13b['stats']['repShardsCount'] -= 1",
      "d13b[mimo_slug]['headerCoverage'] = 'all_shards'; d13b[mimo_slug]['probedShards'] = d13b[mimo_slug]['totalShards']",
      "j13b = '\\n'.join(json.dumps({**json.loads(ln), 'headerCoverage': 'all_shards'}) if json.loads(ln)['slug'] == mimo_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(i13b, j13b, d13b), 'Case 13b (MiMo all_shards with partial_probed) must fail'",
      "i13c, d13c = copy.deepcopy(idx), copy.deepcopy(details)",
      "for target in (next(m for m in i13c['models'] if m['slug'] == mimo_slug), d13c[mimo_slug]): target['directTensors'] = 159972; target['propagatedTensors'] = 68",
      "d13c[mimo_slug]['missingWeightMapKeysCount'] = 68",
      "assert run_val(i13c, jsonl_txt, d13c), 'Case 13c (MiMo prop=68 < 69 partial_probed) must fail'",
      "i13c2, d13c2 = copy.deepcopy(idx), copy.deepcopy(details)",
      "for target in (next(m for m in i13c2['models'] if m['slug'] == mimo_slug), d13c2[mimo_slug]): target['directTensors'] = 11; target['propagatedTensors'] = 160029",
      "d13c2[mimo_slug]['missingWeightMapKeysCount'] = 160029",
      "assert run_val(i13c2, jsonl_txt, d13c2), 'Case 13c2 (MiMo direct=11 < 80) must fail'",
      "d13d1 = copy.deepcopy(details); d13d1[gemma_slug]['layers'][0]['headerSource'] = 'partial_probed'",
      "assert run_val(idx, jsonl_txt, d13d1), 'Case 13d1 (Gemma all_shards L0 partial_probed) must fail'",
      "d13d2 = copy.deepcopy(details); d13d2[ergo_slug]['layers'][2]['headerSource'] = 'propagated_from_L9999'",
      "assert run_val(idx, jsonl_txt, d13d2), 'Case 13d2 (Ergo dangling L9999 ref) must fail'",
      "d13d3 = copy.deepcopy(details); d13d3[ergo_slug]['layers'][2]['headerSource'] = ''",
      "assert run_val(idx, jsonl_txt, d13d3), 'Case 13d3 (Ergo empty headerSource) must fail'",
      "d13e1 = copy.deepcopy(details); d13e1[gemma_slug]['layerProfiles']['P0'][0]['rawDtype'] = 'I16'",
      "assert run_val(idx, jsonl_txt, d13e1), 'Case 13e1 (Gemma P0[0] rawDtype=I16 vs quant=BF16) must fail'",
      "i13e2, d13e2 = copy.deepcopy(idx), copy.deepcopy(details)",
      "next(m for m in i13e2['models'] if m['slug'] == gemma_slug)['quantProfile']['dtypes'] = ['MXFP4']; d13e2[gemma_slug]['quantProfile']['dtypes'] = ['MXFP4']",
      "j13e2 = '\\n'.join(json.dumps({**json.loads(ln), 'dtypes': ['MXFP4']}) if json.loads(ln)['slug'] == gemma_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(i13e2, j13e2, d13e2), 'Case 13e2 (Gemma quantProfile.dtypes spoof) must fail'",
      "i13f, d13f = copy.deepcopy(idx), copy.deepcopy(details)",
      "em = next(m for m in i13f['models'] if m['slug'] == ergo_slug)",
      "em['repoSafetensorsBytes'] = em['totalBytes'] + 519; em['byteBalancePct'] = 100.0",
      "d13f[ergo_slug]['repoSafetensorsBytes'] = d13f[ergo_slug]['totalBytes'] + 519; d13f[ergo_slug]['byteBalancePct'] = 100.0",
      "j13f = '\\n'.join(json.dumps({**json.loads(ln), 'byteBalancePct': 100.0}) if json.loads(ln)['slug'] == ergo_slug else ln for ln in jsonl_txt.splitlines()) + '\\n'",
      "assert run_val(i13f, j13f, d13f), 'Case 13f (Ergo 65 shards headroom 519B < 520B) must fail'",
      "print('ALL_XRAY_MUTATION_CHECKS_PASS')",
    ].join("\n");
    const out = execFileSync("python3", ["-I", "-B", "-c", pyCode], { encoding: "utf-8" });
    expect(out.trim()).toBe("ALL_XRAY_MUTATION_CHECKS_PASS");
  });

  it("passes zero-probing & zero-external-asset privacy guards across xray HTML and TSX sources", () => {
    const html = fs.readFileSync(path.join(APP_ROOT, "xray/index.html"), "utf-8");
    expect(scanForbiddenApis(html)).toEqual([]);
    expect(scanForbiddenAssetRequests(html)).toEqual([]);
    expect(scanPublicLeaks(html)).toEqual([]);

    const xraySrcDir = path.join(APP_ROOT, "src/xray");
    for (const name of fs.readdirSync(xraySrcDir)) {
      if (!name.endsWith(".ts") && !name.endsWith(".tsx")) continue;
      const src = fs.readFileSync(path.join(xraySrcDir, name), "utf-8");
      expect(scanForbiddenApis(src), `Forbidden API in src/xray/${name}`).toEqual([]);
      expect(scanPublicLeaks(src), `Leak in src/xray/${name}`).toEqual([]);
    }
  });

  it("covers noFfn layer sums, isVlm/isMoe strict checks, dynamic XrayApp count, and recency sorting", () => {
    const load = (slug: string) =>
      XrayDetailSchema.parse(JSON.parse(fs.readFileSync(path.join(detailDir, `${slug}.json`), "utf-8")));

    // 1. noFfn layer sums reflected in headline (KO/EN), compare view, Markdown, and Compact JSON (<3KB)
    const nemotron = load("nvidia-nemotron-3-5-super-vl-120b-a12b");
    const nemochonk = load("mistral-5-flash-nemochonk-flash");
    const dory2 = load("nvidia-nemotron-labs-dory2-0-4b");
    const qwen4 = load("qwen4-35b-a3b");

    expect(computeNoFfnLayers(nemotron)).toBe(48);
    expect(computeNoFfnLayers(nemochonk)).toBe(16);
    expect(computeNoFfnLayers(dory2)).toBe(29);
    expect(computeNoFfnLayers(qwen4)).toBe(0);

    // MoE hybrid with noFfn
    expect(buildPlainModelSummary(nemotron, "ko").headline).toContain("FFN없음 48층");
    expect(buildPlainModelSummary(nemotron, "en").headline).toContain("48 NoFFN");
    expect(buildPlainModelSummary(nemochonk, "ko").headline).toContain("Dense 4층 + MoE 36층 + FFN없음 16층");
    expect(buildPlainModelSummary(nemochonk, "en").headline).toContain("4 Dense + 36 MoE + 16 NoFFN");
    // Dense hybrid with noFfn (Dory2)
    expect(buildPlainModelSummary(dory2, "ko").headline).toContain("Dense 23층 + FFN없음 29층");
    expect(buildPlainModelSummary(dory2, "en").headline).toContain("23 Dense + 29 NoFFN");
    // Standard model without noFfn should NOT emit NoFFN
    expect(buildPlainModelSummary(qwen4, "en").headline).not.toContain("NoFFN");

    // Compare view includes NoFFN whenever either model has noFfn > 0
    const cmpHybrid = compareXrayModels(nemotron, qwen4, "ko");
    const layerRow = cmpHybrid.find((r) => r.labelEn.startsWith("Total Layers"))!;
    expect(layerRow.labelKo).toContain("NoFFN");
    expect(layerRow.labelEn).toContain("NoFFN");
    expect(layerRow.left).toContain("48 NoFFN");
    expect(layerRow.right).toContain("0 NoFFN");

    const cmpPlain = compareXrayModels(qwen4, qwen4, "en");
    expect(cmpPlain.find((r) => r.labelEn.startsWith("Total Layers"))!.labelEn).toBe("Total Layers (Dense / MoE / MTP)");

    // Markdown & Compact JSON include noFfn and stay under <3KB
    for (const det of [nemotron, nemochonk, dory2]) {
      const n = computeNoFfnLayers(det);
      expect(buildXrayAgentMarkdown(det, "en")).toContain(`/${n}NoFFN/`);
      const cj = buildXrayCompactJson(det);
      expect(Buffer.byteLength(cj, "utf-8")).toBeLessThan(3000);
      expect(JSON.parse(cj).layers.noFfn).toBe(n);
    }
    expect(buildXrayAgentMarkdown(qwen4, "en")).not.toContain("NoFFN");
    expect(JSON.parse(buildXrayCompactJson(qwen4)).layers.noFfn).toBe(0);

    // 2. isVlm / isMoe / layer-sum / released schema validation
    const gemmaClean = JSON.parse(fs.readFileSync(path.join(detailDir, "gemma-4-e4b-instruct.json"), "utf-8"));
    expect(XrayDetailStrictSchema.safeParse({ ...gemmaClean, released: "2026-12-24" }).success).toBe(true);
    expect(XrayDetailStrictSchema.safeParse({ ...gemmaClean, released: "2026-04" }).success).toBe(true);
    expect(XrayDetailStrictSchema.safeParse({ ...gemmaClean, released: "2026" }).success).toBe(true);
    expect(XrayDetailStrictSchema.safeParse({ ...gemmaClean, released: null }).success).toBe(true);
    expect(XrayDetailSchema.safeParse({ ...gemmaClean, released: "2026-02-30" }).success).toBe(false);
    expect(XrayDetailSchema.safeParse({ ...gemmaClean, released: "2026-13" }).success).toBe(false);
    expect(XrayDetailSchema.safeParse({ ...gemmaClean, released: "not-a-date" }).success).toBe(false);
    expect(XrayDetailSchema.safeParse({ ...gemmaClean, denseLayers: gemmaClean.numLayers + 1 }).success).toBe(false);
    expect(XrayDetailSchema.safeParse({ ...gemmaClean, isMoe: true }).success).toBe(false);

    // Strict flag validator catches 1_27-style VLM=true with 0 vision, allows unprobed vision, and catches 1_182/1_297 MoE 5-field leak
    const fakeNoVisVlm = {
      ...qwen4,
      isVlm: true,
      roleBytes: { ...qwen4.roleBytes, vision: 0 },
      unprobedByRole: {},
    };
    expect(validateXrayFlagConsistency(fakeNoVisVlm).some((i) => i.path[0] === "isVlm")).toBe(true);
    expect(
      validateXrayFlagConsistency({ ...fakeNoVisVlm, unprobedByRole: { vision: 1 } }),
    ).toEqual([]);

    for (const leakedField of ["numExperts", "numActiveExperts", "numSharedExperts", "firstKDense", "routerSlots"] as const) {
      const leakedDense = { ...gemmaClean, [leakedField]: 8 };
      const issues = validateXrayFlagConsistency(leakedDense);
      expect(issues.some((i) => i.path[0] === leakedField), `must catch ${leakedField}`).toBe(true);
      expect(XrayDetailStrictSchema.safeParse(leakedDense).success).toBe(false);
    }
    expect(
      XrayIndexStrictSchema.safeParse({
        ...index,
        models: [index.models.find((m) => m.slug === "gemma-4-e4b-instruct")!],
      }).success,
    ).toBe(true);

    // 3. XrayApp.tsx has zero hardcoded "103종" strings & schemas stay synced with released
    const xrayAppSrc = fs.readFileSync(path.join(APP_ROOT, "src/xray/XrayApp.tsx"), "utf-8");
    expect(xrayAppSrc).not.toContain("103종");
    expect(xrayAppSrc).toContain("okModels.length");

    const schemaSrc = fs.readFileSync(path.join(APP_ROOT, "schemas/xray.schema.json"), "utf-8");
    const schemaPub = fs.readFileSync(path.join(APP_ROOT, "public/schemas/xray.schema.json"), "utf-8");
    expect(schemaPub).toBe(schemaSrc);
    expect(JSON.parse(schemaSrc).properties.models.items.properties.released).toBeDefined();

    // 4. DirectorySection recency sort & layout invariants
    expect(normalizeXrayReleaseKey("2026-12-24")).toBe("2026-12-24");
    expect(normalizeXrayReleaseKey("2026-04")).toBe("2026-04-00");
    expect(normalizeXrayReleaseKey("2026")).toBe("2026-00-00");
    expect(normalizeXrayReleaseKey(null)).toBe("");

    const baseM = index.models.find((m) => m.status === "ok" && m.isComplete)!;
    const mk = (slug: string, model: string, patch: Partial<XrayIndexModel>): XrayIndexModel => ({
      ...baseM,
      slug,
      model,
      ...patch,
    });
    const sample: XrayIndexModel[] = [
      mk("undated-b", "Undated-B", { released: null, totalBytes: 500 }),
      mk("old-2025", "Old-2025", { released: "2025-12-31", totalBytes: 900 }),
      mk("year-2026", "Year-2026", { released: "2026", totalBytes: 100 }),
      mk("month-2026-12", "Month-2026-12", { released: "2026-12", totalBytes: 100 }),
      mk("tie-skipped", "Tie-Skipped", { released: "2026-12-24", status: "gated", isComplete: false, totalBytes: 0 }),
      mk("tie-partial", "Tie-Partial", { released: "2026-12-24", status: "ok", isComplete: false, totalBytes: 9999 }),
      mk("tie-small", "Tie-Alpha", { released: "2026-12-24", status: "ok", isComplete: true, totalBytes: 200 }),
      mk("tie-big", "Tie-Beta", { released: "2026-12-24", status: "ok", isComplete: true, totalBytes: 800 }),
      mk("tie-big-a", "Tie-AA", { released: "2026-12-24", status: "ok", isComplete: true, totalBytes: 800 }),
      mk("undated-a", "Undated-A", { released: undefined, totalBytes: 900 }),
    ];

    const descSlugs = [...sample].sort((a, b) => compareXrayDirectoryModels(a, b, "released", false)).map((m) => m.slug);
    expect(descSlugs).toEqual([
      "tie-big-a",
      "tie-big",
      "tie-small",
      "tie-partial",
      "tie-skipped",
      "month-2026-12",
      "year-2026",
      "old-2025",
      "undated-a",
      "undated-b",
    ]);

    const ascSlugs = [...sample].sort((a, b) => compareXrayDirectoryModels(a, b, "released", true)).map((m) => m.slug);
    expect(ascSlugs.slice(0, 3)).toEqual(["old-2025", "year-2026", "month-2026-12"]);
    // Undated ALWAYS stays at the bottom even in ascending mode!
    expect(ascSlugs.slice(-2)).toEqual(["undated-a", "undated-b"]);

    // Antisymmetry check across all pairs
    for (const a of sample) {
      expect(compareXrayDirectoryModels(a, a, "released", false)).toBe(0);
      for (const b of sample) {
        const ab = Math.sign(compareXrayDirectoryModels(a, b, "released", false));
        const ba = Math.sign(compareXrayDirectoryModels(b, a, "released", false));
        expect(ab).toBe(ba === 0 ? 0 : -ba);
      }
    }

    const dirSrc = fs.readFileSync(path.join(APP_ROOT, "src/xray/DirectorySection.tsx"), "utf-8");
    expect(dirSrc).toContain('useState<SortCol>("released")');
    expect(dirSrc).toContain("formatReleaseBadge");
    const thCount = (dirSrc.match(/<th\b/g) || []).length;
    expect(thCount).toBe(11);
    expect(dirSrc).toContain("colSpan={8}");
  });

  it("never labels propagated partial/representative sums as direct-only measured across summary, compare, directory, and JSONL", () => {
    const partialPropSlugs = index.models
      .filter((m) => m.status === "ok" && !m.isComplete)
      .map((m) => m.slug)
      .sort();
    expect(partialPropSlugs).toEqual([]);
    const refDirect = index.models.find((m) => m.slug === "mistral-small-4-119b-a6-5b")!;
    expect(getXrayAccountingBasis(refDirect)).toBe("all_shards_direct");

    // Synthetic propagated-partial regression check: summary & compare never label propagated partial sums as direct-only measured
    for (const slug of ["tencent-hy4-1-flash", "meituan-longcat-2-5-1-78t"] as const) {
      const m = index.models.find((x) => x.slug === slug)!;
      const syntheticPartialIdx: XrayIndexModel = {
        ...m,
        isComplete: false,
        directTensors: m.directTensors - 2,
        unprobedTensors: 2,
        unprobedByRole: { memory_table: 2 },
        byteBalancePct: 90.0,
      };
      expect(getXrayAccountingBasis(syntheticPartialIdx)).toBe("rep_shards_propagated_partial");
      const baseDet = XrayDetailSchema.parse(JSON.parse(fs.readFileSync(path.join(detailDir, `${slug}.json`), "utf-8")));
      const syntheticPartialDet = {
        ...baseDet,
        isComplete: false,
        directTensors: baseDet.directTensors - 2,
        unprobedTensors: 2,
        unprobedByRole: { memory_table: 2 },
        byteBalancePct: 90.0,
      };

      for (const loc of ["ko", "en"] as const) {
        const sum = buildPlainModelSummary(syntheticPartialDet, loc);
        const allText = [sum.headline, ...sum.bullets, sum.offloadHighlight].join("\n");
        expect(allText, `${slug} (${loc}) summary no 'Measured'`).not.toMatch(
          /Measured\s+(?:Routed|always-active|offload|core|Dense)|of measured weights|측정분\s*기준|측정된\s*(?:라우팅|상시|Dense)|측정\s*오프로드|부분\s*실측/i,
        );
        expect(allText, `${slug} (${loc}) summary discloses propagated`).toMatch(/propagated|prop\.|전파\s*포함/i);

        const cmpRows = compareXrayModels(syntheticPartialIdx, refDirect, loc);
        const coreRow = cmpRows.find((r) => /GPU Core Floor|GPU 상주 핵심부/.test(`${r.labelEn} ${r.labelKo}`))!;
        expect(coreRow.left, `${slug} (${loc}) compare core not labeled measured`).not.toMatch(/\(measured\)|\(측정분\)/i);
        expect(coreRow.left, `${slug} (${loc}) compare core discloses prop`).toMatch(/prop\.|전파\s*포함/i);
      }
    }

    // Complete representative-shard models (all 39) disclose rep.+prop. in summary & compare
    const completeRepModels = index.models.filter((m) => m.status === "ok" && m.isComplete && m.propagatedTensors > 0);
    expect(completeRepModels.length).toBe(39);
    const kimi = index.models.find((x) => x.slug === "moonshot-kimi-k2-5")!;
    expect(getXrayAccountingBasis(kimi)).toBe("rep_shards_propagated_complete");
    const kimiDet = XrayDetailSchema.parse(JSON.parse(fs.readFileSync(path.join(detailDir, "moonshot-kimi-k2-5.json"), "utf-8")));
    expect(buildPlainModelSummary(kimiDet, "en").bullets[0]).toMatch(/propagated|rep\. shards/i);
    expect(buildPlainModelSummary(kimiDet, "ko").bullets[0]).toContain("전파 포함");

    // Zero-propagated partial model (headerCoverage='representative_shards', propagatedTensors=0, isComplete=false)
    // MUST classify as 'direct_partial' (NOT 'rep_shards_propagated_partial') across TS & Python!
    const syntheticZeroPropPartial: XrayIndexModel = {
      ...refDirect,
      isComplete: false,
      headerCoverage: "representative_shards",
      directTensors: 2,
      propagatedTensors: 0,
      unprobedTensors: 1,
      unprobedByRole: { other: 1 },
      totalTensors: 3,
    };
    expect(getXrayAccountingBasis(syntheticZeroPropPartial)).toBe("direct_partial");
    const refDirectDet = XrayDetailSchema.parse(
      JSON.parse(fs.readFileSync(path.join(detailDir, `${refDirect.slug}.json`), "utf-8")),
    );
    const syntheticZeroPropDet = {
      ...refDirectDet,
      isComplete: false,
      headerCoverage: "representative_shards" as const,
      directTensors: refDirectDet.totalTensors - 1,
      propagatedTensors: 0,
      unprobedTensors: 1,
      unprobedByRole: { other: 1 },
    };
    for (const loc of ["ko", "en"] as const) {
      const sum = buildPlainModelSummary(syntheticZeroPropDet, loc);
      const txt = [sum.headline, ...sum.bullets, sum.offloadHighlight].join("\n");
      expect(txt, `zero-prop partial (${loc}) must not claim propagated`).not.toMatch(/propagated|prop\.|전파\s*포함/i);
      const cmp = compareXrayModels(syntheticZeroPropPartial, refDirect, loc);
      const coreRow = cmp.find((r) => /GPU Core Floor|GPU 상주 핵심부/.test(`${r.labelEn} ${r.labelKo}`))!;
      expect(coreRow.left, `zero-prop partial (${loc}) compare core no prop`).not.toMatch(/prop\.|전파\s*포함/i);
      // residual: X-Ray agent markdown must NOT label propagated=0 partial as incl. propagated!
      const md = buildXrayAgentMarkdown(syntheticZeroPropDet, loc);
      expect(md, `zero-prop MD (${loc}) no incl. propagated`).not.toMatch(/incl\. propagated|부분·전파 포함|전파 포함/i);
    }
    const labSrc = fs.readFileSync(path.join(APP_ROOT, "src/xray/SurgeryQuantLab.tsx"), "utf-8");
    expect(labSrc).toContain("detail.propagatedTensors > 0");
    const inspSrc = fs.readFileSync(path.join(APP_ROOT, "src/xray/LayerInspector.tsx"), "utf-8");
    expect(inspSrc).toContain('resolved.layer.headerSource === "unprobed"');
    expect(inspSrc).toContain('resolved.layer.headerSource === "partial_direct"');
    expect(inspSrc).not.toContain("detail.propagatedTensors");

    // residual: Strict per-layer headerSource bounds in both Zod (normal+Strict) & Python (normal+-S)
    // Generate a real mixed-partial detail via build_xray_data.dissect_model where L0=probed, L1=partial_direct (prop=0), L2=partial_propagated (prop=1)
    const pyPartialOutput = execFileSync(
      "python3",
      [
        "-I",
        "-B",
        "-c",
        [
          "import copy, json, sys",
          "sys.path.insert(0, 'pipeline')",
          "import build_xray_data as bx",
          "import export_v3_data as ex",
          "cat = json.loads(open('public/data/catalog.json').read())",
          "rows = [r for s in cat['sheets'] for r in s['rows']]",
          "ref_row = next(r for r in rows if r['slug'] == 'microsoft-bitnet-b1-58-2b4t')",
          "fake_row = {**ref_row, 'inf': {**ref_row['inf'], 'is_moe': False, 'is_vlm': False, 'has_mtp': False}}",
          "raw = {",
          "  'status': 'ok', 'repoId': 'test/mixed-partial', 'commitSha': '222',",
          "  'shards': ['s1.safetensors', 's2.safetensors', 's3.safetensors'],",
          "  'shardSizes': {'s1.safetensors': 16512, 's2.safetensors': 16512, 's3.safetensors': 16512},",
          "  'weightMap': {",
          "    'model.layers.0.self_attn.q_proj.weight': 's1.safetensors',",
          "    'model.layers.0.self_attn.k_proj.weight': 's1.safetensors',",
          "    'model.layers.1.self_attn.q_proj.weight': 's2.safetensors',",
          "    'model.layers.1.self_attn.k_proj.weight': 's2.safetensors',",
          "    'model.layers.2.self_attn.q_proj.weight': 's3.safetensors',",
          "    'model.layers.2.self_attn.k_proj.weight': 's2.safetensors',",
          "    'model.layers.3.self_attn.q_proj.weight': 's2.safetensors',",
          "  },",
          "  'config': {'num_hidden_layers': 4},",
          "  'headers': {",
          "    's1.safetensors': {",
          "      'model.layers.0.self_attn.q_proj.weight': {'dtype': 'BF16', 'shape': [64, 64], 'data_offsets': [0, 8192]},",
          "      'model.layers.0.self_attn.k_proj.weight': {'dtype': 'BF16', 'shape': [64, 64], 'data_offsets': [8192, 16384]},",
          "    },",
          "    's2.safetensors': {",
          "      'model.layers.1.self_attn.q_proj.weight': {'dtype': 'BF16', 'shape': [64, 64], 'data_offsets': [0, 8192]},",
          "    },",
          "  },",
          "}",
          "idx_m, det_m = bx.dissect_model(fake_row, raw)",
          "idx_entry = json.loads(open('public/data/xray-index.json').read())['models'][0]",
          "e = {**idx_entry, 'isComplete': False, 'headerCoverage': 'representative_shards', 'directTensors': 2, 'propagatedTensors': 0, 'unprobedTensors': 1, 'unprobedByRole': {'other': 1}}",
          "rec = bx._build_jsonl_record(e)",
          "print(json.dumps({'det': det_m, 'basis': rec['accountingBasis'], 'routed': rec['routedExpertPct'], 'meas': rec['measuredRoutedExpertPct']}))",
        ].join("\n"),
      ],
      { cwd: APP_ROOT, encoding: "utf-8" },
    );
    const pyPartialResult = JSON.parse(pyPartialOutput.trim());
    expect(pyPartialResult.basis).toBe("direct_partial");
    expect(pyPartialResult.routed).toBeNull();
    expect(pyPartialResult.meas).toBeNull();

    const mixedDet = pyPartialResult.det;
    expect(mixedDet.layers[0].headerSource).toBe("probed");
    expect(mixedDet.layers[1].headerSource).toBe("partial_direct");
    expect(mixedDet.layers[2].headerSource).toBe("partial_propagated");
    expect(mixedDet.layers[3].headerSource).toBe("unprobed");
    // Clean mixed detail passes both Zod normal & Strict
    expect(XrayDetailSchema.safeParse(mixedDet).success).toBe(true);
    expect(XrayDetailStrictSchema.safeParse(mixedDet).success).toBe(true);

    // Mutate L3 (100% unprobed: unprobedCount === tensorCount === 1) to partial_propagated / partial_direct / partial_probed -> ALL rejected!
    for (const badSrc of ["partial_propagated", "partial_direct", "partial_probed"]) {
      const badDet = structuredClone(mixedDet);
      badDet.layers[3].headerSource = badSrc;
      expect(XrayDetailSchema.safeParse(badDet).success, `Zod rejects all-unprobed L3 as ${badSrc}`).toBe(false);
      expect(XrayDetailStrictSchema.safeParse(badDet).success, `Zod Strict rejects all-unprobed L3 as ${badSrc}`).toBe(false);
    }
    // Mutate L1 (only 1 non-unprobed tensor, 0 propagated) to partial_probed -> rejected!
    const badPartialProbed = structuredClone(mixedDet);
    badPartialProbed.layers[1].headerSource = "partial_probed";
    expect(XrayDetailSchema.safeParse(badPartialProbed).success).toBe(false);
    expect(XrayDetailStrictSchema.safeParse(badPartialProbed).success).toBe(false);
    // Mutate L0 (unprobedCount === 0) to partial_direct / partial_propagated -> rejected!
    for (const badSrc of ["partial_direct", "partial_propagated"]) {
      const badL0 = structuredClone(mixedDet);
      badL0.layers[0].headerSource = badSrc;
      expect(XrayDetailSchema.safeParse(badL0).success, `Zod rejects 0-unprobed L0 as ${badSrc}`).toBe(false);
      expect(XrayDetailStrictSchema.safeParse(badL0).success, `Zod Strict rejects 0-unprobed L0 as ${badSrc}`).toBe(false);
    }

    // Verify Python validate_xray_bundle rejects the same L3 partial_propagated mutation in BOTH normal & -S modes!
    for (const pyFlags of [["-I", "-B"], ["-I", "-B", "-S"]]) {
      const pyValOut = execFileSync(
        "python3",
        [
          ...pyFlags,
          "-c",
          [
            "import json, os, sys, tempfile",
            "sys.path.insert(0, 'pipeline')",
            "import build_xray_data as bx, export_v3_data as ex",
            "cat = json.loads(open('public/data/catalog.json').read())",
            "rows = [r for s in cat['sheets'] for r in s['rows']]",
            "ref_row = next(r for r in rows if r['slug'] == 'microsoft-bitnet-b1-58-2b4t')",
            "fake_row = {**ref_row, 'inf': {**ref_row['inf'], 'is_moe': False, 'is_vlm': False, 'has_mtp': False}}",
            "raw = {",
            "  'status': 'ok', 'repoId': 'test/mixed-partial', 'commitSha': '222',",
            "  'shards': ['s1.safetensors', 's2.safetensors', 's3.safetensors'],",
            "  'shardSizes': {'s1.safetensors': 16512, 's2.safetensors': 16512, 's3.safetensors': 16512},",
            "  'weightMap': {",
            "    'model.layers.0.self_attn.q_proj.weight': 's1.safetensors',",
            "    'model.layers.0.self_attn.k_proj.weight': 's1.safetensors',",
            "    'model.layers.1.self_attn.q_proj.weight': 's2.safetensors',",
            "    'model.layers.1.self_attn.k_proj.weight': 's2.safetensors',",
            "    'model.layers.2.self_attn.q_proj.weight': 's3.safetensors',",
            "    'model.layers.2.self_attn.k_proj.weight': 's2.safetensors',",
            "    'model.layers.3.self_attn.q_proj.weight': 's2.safetensors',",
            "  },",
            "  'config': {'num_hidden_layers': 4},",
            "  'headers': {",
            "    's1.safetensors': {",
            "      'model.layers.0.self_attn.q_proj.weight': {'dtype': 'BF16', 'shape': [64, 64], 'data_offsets': [0, 8192]},",
            "      'model.layers.0.self_attn.k_proj.weight': {'dtype': 'BF16', 'shape': [64, 64], 'data_offsets': [8192, 16384]},",
            "    },",
            "    's2.safetensors': {",
            "      'model.layers.1.self_attn.q_proj.weight': {'dtype': 'BF16', 'shape': [64, 64], 'data_offsets': [0, 8192]},",
            "    },",
            "  },",
            "}",
            "idx_m, det_m = bx.dissect_model(fake_row, raw)",
            "det_m['layers'][3]['headerSource'] = 'partial_propagated'",
            "idx_obj = {'schemaVersion': '1.0.0', 'generatedAt': '2026-12-30T00:00:00Z', 'stats': {'totalTargeted': 1, 'dissected': 1, 'moeCount': 0, 'denseCount': 1, 'skippedCount': 0, 'allShardsCount': 0, 'repShardsCount': 1, 'configOnlyCount': 0}, 'models': [idx_m]}",
            "errs = ex.validate_xray_bundle(cat_by_slug={fake_row['slug']: fake_row}, xray_idx_obj=idx_obj, xray_jsonl_text=json.dumps(bx._build_jsonl_record(idx_m)) + '\\n', detail_by_slug={idx_m['slug']: det_m})",
            "print(json.dumps({'rejected': any('partial_propagated' in e for e in errs)}))",
          ].join("\n"),
        ],
        { cwd: APP_ROOT, encoding: "utf-8" },
      );
      expect(JSON.parse(pyValOut.trim()).rejected, `Python ${pyFlags.join(" ")} rejects all-unprobed partial_propagated`).toBe(true);
    }
  });
});
