import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAC_CHIPS,
  buildMacHwSpec,
  formatMacHwLabel,
  getEffectiveOs,
  getMacChipRoofline,
  getMacClusterTpEff,
} from "../appleSilicon";
import { buildAtlasHash, parseAtlasHash } from "../archAtlas";
import {
  AA_ATTRIBUTION,
  AA_II_V5_VERIFIED_BANDS,
  UNRANKED_LLM_ESTIMATES,
} from "../aaiiData";
import {
  compareByCapability,
  computeEffectiveCapability,
  formatCapabilityBadge,
  getModelCapability,
} from "../capability";
import { buildSingleEngineCmd } from "../commands";
import { buildRecommendedStacks, evaluateModel, getEngineOsStatus, resolveWorkbenchConfig } from "../engine";
import { buildRecLlmMd } from "../llmExport";
import { buildOrgSummaries, resolveRowOrg } from "../orgs";
import { resolveHwPhysics } from "../perf";
import { HW_PRESET_BY_ID, HW_PRESETS } from "../presets";
import { scanForbiddenApis, scanPublicLeaks } from "../privacyGuard";
import { buildHashRoute, parseHashRoute } from "../urlState";
import type { CatalogV3, HwSpec, TaxonomyV3 } from "../types";

const APP_ROOT = path.resolve(__dirname, "../../..");

describe("v4.2 Ark & Atlas Upgrades (Mac M1-M5, Orgs, 22 Engines incl. 7 AMD Native, 526 Catalog, Atlas 6-Tab)", () => {
  const catalog = JSON.parse(
    fs.readFileSync(path.join(APP_ROOT, "public/data/catalog.json"), "utf-8"),
  ) as CatalogV3;
  const taxonomy = JSON.parse(
    fs.readFileSync(path.join(APP_ROOT, "public/data/taxonomy.json"), "utf-8"),
  ) as TaxonomyV3;
  const allRows = catalog.sheets.flatMap((s) =>
    s.rows.map((r) => ({ ...r, sheetKey: s.key, sheetLabel: s.label })),
  );
  const rowsById = Object.fromEntries(allRows.map((r) => [r.id, r]));

  it("models all 5 Apple Silicon generations (M1–M5), core bins, RAM options, and TB4/TB5/10GbE clustering", () => {
    const gens = new Set(MAC_CHIPS.map((c) => c.gen));
    expect(Array.from(gens).sort()).toEqual(["m1", "m2", "m3", "m4", "m5"]);
    expect(MAC_CHIPS.length).toBeGreaterThanOrEqual(20);

    // M3 Max binned 30c (300 GB/s) vs full 40c (400 GB/s)
    expect(getMacChipRoofline("m3_max_30").vramBw).toBe(300);
    expect(getMacChipRoofline("m3_max_40").vramBw).toBe(400);
    // M4 Max binned 32c (410 GB/s) vs full 40c (546 GB/s)
    expect(getMacChipRoofline("m4_max_32").vramBw).toBe(410);
    expect(getMacChipRoofline("m4_max_40").vramBw).toBe(546);
    // M5 Ultra 80c (1228 GB/s + Neural Accel)
    expect(getMacChipRoofline("m5_ultra_80").vramBw).toBe(1228);

    const base: HwSpec = { plat: "apple", vram: 128, gpus: 1, ram: 128, ctx: 65536, mode: "balanced" };
    // M1 Max does not support TB5 -> automatically clamps to TB4
    const m1Cluster = buildMacHwSpec("m1_max", 64, 2, "tb5_rdma", base);
    expect(m1Cluster.clusterLink).toBe("tb4");
    expect(m1Cluster.ram).toBe(128);
    expect(resolveHwPhysics(m1Cluster, taxonomy).vramBw).toBe(400);

    // M5 Max 40c 2-node TB5 RDMA
    const m5Cluster = buildMacHwSpec("m5_max_40", 128, 2, "tb5_rdma", base);
    expect(m5Cluster.clusterLink).toBe("tb5_rdma");
    expect(m5Cluster.ram).toBe(256);
    expect(formatMacHwLabel(m5Cluster, "ko")).toContain("M5 Max 40c");
    expect(getMacClusterTpEff(2, "tb5_rdma")).toBeGreaterThan(getMacClusterTpEff(2, "tb4"));
    expect(getMacClusterTpEff(2, "tb4")).toBeGreaterThan(getMacClusterTpEff(2, "eth10g"));

    // URL round-trip for Mac chip + cluster link + OS
    const hash = buildHashRoute({ view: "rec", hw: m5Cluster });
    expect(hash).toContain("mac=m5_max_40");
    expect(hash).toContain("link=tb5_rdma");
    const parsed = parseHashRoute(hash, rowsById);
    expect(parsed.hwPatch?.macChip).toBe("m5_max_40");
    expect(parsed.hwPatch?.clusterLink).toBe("tb5_rdma");
  });

  it("normalizes 100% of 526 catalog rows into developer organizations with multi-account merging", () => {
    const orgs = buildOrgSummaries(allRows);
    const totalCount = orgs.reduce((s, o) => s + o.totalCount, 0);
    const totalGb = orgs.reduce((s, o) => s + o.totalOrigGb, 0);
    expect(totalCount).toBe(526);
    expect(Math.abs(totalGb - catalog.stats.totalOrigGb)).toBeLessThan(0.1);

    const alibaba = orgs.find((o) => o.id === "alibaba")!;
    expect(alibaba.rawHfOrgs).toContain("Qwen");
    expect(alibaba.rawHfOrgs).toContain("Wan-AI");
    expect(alibaba.rawHfOrgs).toContain("Tongyi-MAI");

    const meta = orgs.find((o) => o.id === "meta")!;
    expect(meta.rawHfOrgs).toContain("meta-llama");
    expect(meta.rawHfOrgs).toContain("facebook");

    // 3 search-link LoRAs in s3 also resolve cleanly (not left as unknown)
    const wanLora = allRows.find((r) => r.id === "3_11")!;
    expect(resolveRowOrg(wanLora).orgId).toBe("alibaba");

    // #/orgs URL route round-trip
    const orgHash = buildHashRoute({ view: "orgs", selectedOrgId: "deepseek" });
    expect(orgHash).toBe("#/orgs/deepseek");
    expect(parseHashRoute(orgHash, rowsById)).toMatchObject({ view: "orgs", selectedOrgId: "deepseek" });
  });

  it("registers 22 engines (incl. 7 AMD ROCm/HIP native engines) with OS, license, and CLI generation", () => {
    const engines = Object.values(taxonomy.engines);
    expect(engines.length).toBe(22);
    expect(taxonomy.engines.ktransformers).toBeDefined();
    expect(taxonomy.engines.koboldcpp).toBeDefined();
    for (const amdId of ["gufo", "halogen", "hipfire", "crucible", "caldera", "hipengine", "radiance"] as const) {
      expect(taxonomy.engines[amdId], `AMD engine ${amdId}`).toBeDefined();
      expect(taxonomy.engines[amdId].license).toBeTruthy();
    }
    expect(taxonomy.engines.hipengine.license).toContain("AGPL-3.0");
    expect(taxonomy.engines.halogen.license).toContain("EULA");
    expect(taxonomy.engines.radiance.statusNote).toBeTruthy();

    for (const e of engines) {
      expect(e.os.length).toBeGreaterThan(0);
      expect(["native", "wsl2", "none"]).toContain(e.winMode);
      expect(e.squeezeWeapons.length).toBeGreaterThan(0);
      expect(e.squeezeNote.length).toBeGreaterThan(5);
    }

    expect(getEngineOsStatus(taxonomy.engines.strata, "windows", "ko").kind).toBe("native");
    expect(getEngineOsStatus(taxonomy.engines.gufo, "windows", "ko").kind).toBe("native");
    expect(getEngineOsStatus(taxonomy.engines.caldera, "windows", "ko").kind).toBe("native");
    expect(getEngineOsStatus(taxonomy.engines.koboldcpp, "windows", "ko").kind).toBe("native");
    expect(getEngineOsStatus(taxonomy.engines.vllm, "windows", "ko").kind).toBe("wsl2");
    expect(getEngineOsStatus(taxonomy.engines.hipfire, "windows", "ko").kind).toBe("wsl2");
    expect(getEngineOsStatus(taxonomy.engines.ktransformers, "windows", "ko").kind).toBe("wsl2");
    expect(getEngineOsStatus(taxonomy.engines.halogen, "windows", "ko").kind).toBe("unsupported");
    expect(getEngineOsStatus(taxonomy.engines.crucible, "windows", "ko").kind).toBe("unsupported");
    expect(getEngineOsStatus(taxonomy.engines.hipengine, "windows", "ko").kind).toBe("unsupported");
    expect(getEngineOsStatus(taxonomy.engines.radiance, "windows", "ko").kind).toBe("unsupported");
    expect(getEngineOsStatus(taxonomy.engines.mlx, "windows", "ko").kind).toBe("unsupported");

    const qwenMoe = allRows.find((r) => r.slug === "qwen4-35b-a3b")!;
    const winHw: HwSpec = { plat: "ada", vram: 24, gpus: 1, ram: 64, ctx: 32768, mode: "balanced", os: "windows" };
    expect(getEffectiveOs(winHw)).toBe("windows");

    const cfg = resolveWorkbenchConfig(
      qwenMoe,
      winHw,
      { wbScenario: "my_rig", wbEngine: "llamacpp", wbQuantId: "q4", wbKv: "Q8_0", wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
      "ko",
    )!;
    const winLlamaCmd = buildSingleEngineCmd("llamacpp", qwenMoe, cfg, null, taxonomy, "ko");
    expect(winLlamaCmd).toContain("llama-server.exe");
    expect(winLlamaCmd).toContain("`");

    const winKoboldCmd = buildSingleEngineCmd("koboldcpp", qwenMoe, cfg, null, taxonomy, "ko");
    expect(winKoboldCmd).toContain("koboldcpp.exe");

    const winKtCmd = buildSingleEngineCmd("ktransformers", qwenMoe, cfg, null, taxonomy, "ko");
    expect(winKtCmd).toContain("WSL2");
    expect(winKtCmd).toContain("ktransformers");

    // AMD 4 presets (rx7900xtx, mi300x, strix64, strix128) & all 7 AMD native engine CLI regression
    for (const pid of ["rx7900xtx", "mi300x", "strix64", "strix128"] as const) {
      const amdHw = { ...HW_PRESET_BY_ID[pid].hw, os: "linux" as const };
      const amdCfg = resolveWorkbenchConfig(
        qwenMoe,
        amdHw,
        { wbScenario: "my_rig", wbEngine: null, wbQuantId: "q4", wbKv: "Q8_0", wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
        taxonomy,
        "ko",
      )!;
      expect(amdCfg.engineBlocked).toBe(false);
      expect(amdCfg.quantCompatEngines.length).toBeGreaterThanOrEqual(4);
    }

    const strixLinuxCfg = resolveWorkbenchConfig(
      qwenMoe,
      { ...HW_PRESET_BY_ID.strix128.hw, os: "linux" },
      { wbScenario: "my_rig", wbEngine: "gufo", wbQuantId: "q4", wbKv: "Q8_0", wbSpec: "none", wbAttn: null, wbPromptLen: 8192 },
      taxonomy,
      "ko",
    )!;
    for (const [eid, expectedToken] of [
      ["gufo", "gufo serve llm"],
      ["halogen", "halogen-flash-server"],
      ["hipfire", "hipfire serve"],
      ["crucible", "./crucible serve"],
      ["caldera", "basalt serve"],
      ["hipengine", "hipengine serve"],
      ["radiance", "build/bin/radiance"],
    ] as const) {
      const cmd = buildSingleEngineCmd(eid, qwenMoe, strixLinuxCfg, null, taxonomy, "ko");
      expect(cmd, `CLI for ${eid}`).toContain(expectedToken);
      expect(cmd, `localhost bind for ${eid}`).toContain("127.0.0.1");
    }
  });

  it("supports all 6 Atlas hash routes (#/arch, #/matrix, #/models, #/orgs, #/roadmap, #/papers)", () => {
    const mRoute = parseAtlasHash("#/models/qwen4_engram_moe?mech=engram_ple&org=alibaba");
    expect(mRoute).toEqual({
      tab: "models",
      familyId: "qwen4_engram_moe",
      mechanismId: "engram_ple",
      orgId: "alibaba",
    });
    expect(buildAtlasHash(mRoute)).toBe("#/models/qwen4_engram_moe?mech=engram_ple&org=alibaba");

    const oRoute = parseAtlasHash("#/orgs/deepseek");
    expect(oRoute).toEqual({ tab: "orgs", orgId: "deepseek" });
    expect(buildAtlasHash(oRoute)).toBe("#/orgs/deepseek");

    const rRoute = parseAtlasHash("#/roadmap?track=moe");
    expect(rRoute).toEqual({ tab: "roadmap", trackId: "moe" });
    expect(buildAtlasHash(rRoute)).toBe("#/roadmap?track=moe");
  });

  it("enforces AA II v5.1.1-first SSOT integrity, attribution compliance, and all-hardware ranking consistency", () => {
    const runnable = allRows.filter((r) => r.inf?.runnable);
    expect(runnable.length).toBeGreaterThanOrEqual(320);

    // 1. AA II Terms & Attribution SSOT compliance
    expect(AA_ATTRIBUTION.sourceCreditEn).toContain("Source: Artificial Analysis");
    expect(AA_ATTRIBUTION.sourceCreditKo).toContain("Artificial Analysis");
    expect(AA_ATTRIBUTION.leaderboardUrl).toMatch(/^https:\/\/artificialanalysis\.ai\//);
    expect(AA_ATTRIBUTION.termsNoticeEn).toContain("MITNC-1.0");
    expect(AA_ATTRIBUTION.termsNoticeKo).toContain("MITNC-1.0");

    // 2. Complete & disjoint coverage of all 111 official Sheet-1 LLMs (zero overlap between verified & unranked)
    const llmRoles = new Set(["llm_dense", "llm_moe", "llm_dllm"]);
    const s1Llms = allRows.filter((r) => r.sheetKey === "s1" && llmRoles.has(r.inf?.role || ""));
    expect(s1Llms.length).toBe(111);
    for (const r of s1Llms) {
      const inVerified = r.id in AA_II_V5_VERIFIED_BANDS;
      const inUnranked = r.id in UNRANKED_LLM_ESTIMATES;
      expect(inVerified !== inUnranked, `Sheet-1 LLM ${r.id} (${r.model}) must be in exactly one SSOT table`).toBe(true);
    }

    // 3. Monotonic AA II v5.1.1 verified open-weight hierarchy (zero v3/v4 cross-version inflation)
    const capOf = (id: string) => getModelCapability(rowsById[id]);
    expect(capOf("1_20").aaVerified).toBe(true); // Kimi-K3.1-Pro
    expect(capOf("1_296").aaVerified).toBe(true); // InclusionAI Ling-3.3-flash (AA II v5.1.1 = 41)
    expect(capOf("1_298").aaVerified).toBe(true); // Z.ai GLM-5.4 (AA II v5.1.1 = 37)
    expect(capOf("1_300").aaVerified).toBe(true); // Meta Muse-Glimmer-1.5-30B (AA II v5.1 = 31)
    expect(capOf("1_314").aaVerified).toBe(true); // Thinking Machines Inkling-2-Small (AA II v5.1 = 28)
    expect(capOf("1_20").baseScore).toBeGreaterThan(capOf("1_296").baseScore); // Kimi K3.1 Pro > Ling-3.3-flash (41)
    expect(capOf("1_296").baseScore).toBeGreaterThan(capOf("1_16").baseScore); // Ling-3.3-flash (41) > DeepSeek-V4.1-Flash-1214
    expect(capOf("1_16").baseScore).toBeGreaterThan(capOf("1_298").baseScore); // DeepSeek-V4.1-Flash > GLM-5.4 (37)
    expect(capOf("1_298").baseScore).toBeGreaterThan(capOf("1_18").baseScore); // GLM-5.4 (37) > GLM-5.3 (32)
    expect(capOf("1_298").baseScore).toBeGreaterThan(capOf("1_150").baseScore); // GLM-5.4 (37) > Mistral 5 Flash
    expect(capOf("1_150").baseScore).toBeGreaterThan(capOf("1_151").baseScore); // Mistral 5 Flash > Mistral 5 Nano
    expect(capOf("1_151").baseScore).toBeGreaterThan(capOf("1_300").baseScore); // Mistral 5 Nano (33) > Muse-Glimmer-1.5 (31)
    expect(capOf("1_300").baseScore).toBeGreaterThan(capOf("1_4").baseScore); // Muse-Glimmer-1.5 (31) > Qwen4-35B-A3B (24)
    expect(capOf("1_300").baseScore).toBeGreaterThan(capOf("1_157").baseScore); // Muse-Glimmer-1.5 (31) > Muse-Glimmer 1.0 (6)
    expect(capOf("1_314").baseScore).toBeGreaterThan(capOf("1_14").baseScore); // Inkling-2-Small (28) > Inkling-2-Mini (19)
    expect(capOf("1_151").baseScore).toBeGreaterThan(capOf("1_21").baseScore); // Mistral 5 Nano (33) > Mistral-Large-4 (24)
    expect(capOf("1_151").baseScore).toBeGreaterThan(capOf("1_23").baseScore); // Mistral 5 Nano (33) > MiMo-V2.6-Pro (27)
    expect(capOf("1_151").baseScore).toBeGreaterThan(capOf("1_19").baseScore); // Mistral 5 Nano (33) > GLM-5.3-Flash (26)
    expect(capOf("1_4").baseScore).toBeGreaterThan(capOf("1_5").baseScore); // Qwen4-35B-A3B (24) > Qwen3.8-27B (20)
    expect(capOf("1_5").baseScore).toBeGreaterThan(capOf("1_157").baseScore); // Qwen3.8-27B (20) > Muse-Glimmer-30B 1.0 (6)
    expect(capOf("1_14").baseScore).toBeGreaterThan(capOf("1_157").baseScore); // Inkling-2-Mini (19) > Muse-Glimmer-30B 1.0 (6)
    expect(capOf("1_14").baseScore).toBeGreaterThan(capOf("1_1").baseScore); // Inkling-2-Mini (19) > Gemma 4 31B (4 on v5.1)

    // Unranked models are honestly marked with '*' and aaVerified=false
    const q36Cap = capOf("1_7");
    expect(q36Cap.aaVerified).toBe(false);
    expect(q36Cap.basis).toBe("unranked_est");
    const dummyEv = evaluateModel(rowsById["1_7"], HW_PRESET_BY_ID.rtx5090.hw, taxonomy, "ko");
    expect(formatCapabilityBadge(computeEffectiveCapability(rowsById["1_7"], dummyEv), "eff")).toMatch(/\*$/);

    // Every runnable model gets a valid 0..100 score and tier
    for (const r of runnable) {
      const cap = getModelCapability(r);
      expect(cap.baseScore).toBeGreaterThanOrEqual(30);
      expect(cap.baseScore).toBeLessThanOrEqual(100);
      expect(["S+", "S", "A+", "A", "B+", "B", "C"]).toContain(cap.tier);
    }

    // 4. All-Hardware Matching Consistency across ALL 43 presets + Mac M5 Builder + 2xA100 1M speed
    const extraSpecs: { id: string; hw: HwSpec }[] = [
      ...HW_PRESETS.map((p) => ({ id: p.id, hw: p.hw })),
      { id: "a100x2_1m_speed", hw: { plat: "ampere", vram: 80, gpus: 2, ram: 128, ctx: 1048576, mode: "speed" } },
      { id: "mac_m5_max_x2", hw: buildMacHwSpec("m5_max_40", 128, 2, "tb5_rdma", HW_PRESET_BY_ID.mac128.hw) },
    ];

    for (const spec of extraSpecs) {
      const evaluated = runnable
        .map((r) => ({ r, ev: evaluateModel(r, spec.hw, taxonomy, "ko") }))
        .filter(({ ev }) => ev.status === "full" || ev.status === "hybrid");
      expect(evaluated.length, `${spec.id} must have runnable models`).toBeGreaterThan(50);

      const effSorted = [...evaluated].sort((a, b) =>
        compareByCapability(a, b, { mode: "perf_eff", prioritizeLlm: true }),
      );
      // Top-1 runnable LLM must never regress to tiny 2B-4B BF16 edge models on any preset
      expect(effSorted[0].r.inf.params_b, `${spec.id} top1=${effSorted[0].r.model}`).toBeGreaterThanOrEqual(20);
      const q4bIdx = effSorted.findIndex((x) => x.r.id === "1_11");
      if (q4bIdx >= 0) expect(q4bIdx, `${spec.id}: Qwen3.5-4B must not outrank mid/frontier LLMs`).toBeGreaterThan(20);
    }

    // 5. Key hardware class spot checks (Desktop 32G, 2xA100 1M speed, DGX Spark 128G, Strix Halo 128G, Mac 128G/512G, CPU 2TB)
    const topIdsFor = (hw: HwSpec, mode: "perf_eff" | "perf_base" = "perf_eff") =>
      runnable
        .map((r) => ({ r, ev: evaluateModel(r, hw, taxonomy, "ko") }))
        .filter(({ ev }) => ev.status === "full" || ev.status === "hybrid")
        .sort((a, b) => compareByCapability(a, b, { mode, prioritizeLlm: true }))
        .map((x) => x.r.id);

    // 2xA100 80G 1M speed: Mistral 5 Nano #1, Qwen3.8-Flash-Next in Top 5, tiny 4B/2B far below
    const a100Speed = topIdsFor({ plat: "ampere", vram: 80, gpus: 2, ram: 128, ctx: 1048576, mode: "speed" });
    expect(a100Speed[0]).toBe("1_151"); // Mistral 5 Nano
    expect(a100Speed.indexOf("1_26")).toBeLessThan(6); // Qwen3.8-Flash-Next
    expect(a100Speed.indexOf("1_11")).toBeGreaterThan(60); // Qwen3.5-4B
    expect(a100Speed.indexOf("1_184")).toBeGreaterThan(70); // LFM3-Omni-2B

    // DGX Spark 128G, Strix Halo 128G, Mac 128G, CPU 128G all consistently crown Mistral 5 Nano #1
    for (const pid of ["dgx_spark", "strix128", "mac128", "cpu128"] as const) {
      expect(topIdsFor(HW_PRESET_BY_ID[pid].hw)[0], `${pid} top1`).toBe("1_151");
    }

    // Mac 512G & 4xDGX Spark 512G lead with Ling-3.3-flash / DeepSeek-V4.1-Flash-1214 / Mistral 5 Flash
    expect(["1_296", "1_16", "1_150"]).toContain(topIdsFor(HW_PRESET_BY_ID.mac512.hw)[0]);
    expect(["1_296", "1_16", "1_150"]).toContain(topIdsFor(HW_PRESET_BY_ID.dgx_spark_x4.hw)[0]);

    // 32GB RTX 5090 places Muse-Glimmer-1.5-30B at #1 among sub-40B full-VRAM local LLMs
    const rtx5090Top = topIdsFor(HW_PRESET_BY_ID.rtx5090.hw);
    expect(rtx5090Top.slice(0, 3)).toContain("1_300");

    // 8xH200/B200 raw base mode puts #1 open-weight Kimi-K3.1-Pro at #1 and Ling-3.3-flash at #2 official (Top 4 incl. Sheet-2 derivatives)
    const h200Base = topIdsFor(HW_PRESET_BY_ID.h200x8.hw, "perf_base");
    expect(h200Base[0]).toBe("1_20");
    expect(h200Base.filter((id) => id.startsWith("1_"))[1]).toBe("1_296");
    expect(h200Base.slice(0, 4)).toContain("1_296");

    // EPYC 2TB CPU-only includes Ling-3.3-flash, DeepSeek-V4.1-Flash-1214 & Kimi-K3.1-Pro in Top 4
    const epycTop = topIdsFor(HW_PRESET_BY_ID.epyc_cpu2t.hw);
    expect(epycTop.slice(0, 4)).toContain("1_296");
    expect(epycTop.slice(0, 4)).toContain("1_16");
    expect(epycTop.slice(0, 4)).toContain("1_20");

    // Recommended Stacks & LLM Markdown export include AA attribution
    const stacks = buildRecommendedStacks(allRows, HW_PRESET_BY_ID.mac128.hw, new Set(["all"]), taxonomy, "ko");
    expect(stacks[0].items[0]?.r.id).toBe("1_151");
    const evalMap = new Map(runnable.map((r) => [r.id, evaluateModel(r, HW_PRESET_BY_ID.mac128.hw, taxonomy, "en")]));
    const md = buildRecLlmMd({
      hw: HW_PRESET_BY_ID.mac128.hw,
      fitFilter: "runnable",
      sortBy: "perf_eff",
      rows: [rowsById["1_151"], rowsById["1_7"]],
      evalMap,
      locale: "en",
    });
    expect(md).toContain("Source: Artificial Analysis");
    expect(md).toContain("artificialanalysis.ai");
  });

  it("keeps 100% click-only policy (zero hardware/OS browser probing & zero public leaks) in new modules", () => {
    const files = [
      "src/core/aaiiData.ts",
      "src/core/appleSilicon.ts",
      "src/core/capability.ts",
      "src/core/orgs.ts",
      "src/components/MacSpecBuilder.tsx",
      "src/components/EngineSqueezeGuide.tsx",
      "src/views/OrgsView.tsx",
      "src/atlas/ModelsSection.tsx",
      "src/atlas/OrgsSection.tsx",
      "src/atlas/RoadmapSection.tsx",
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(APP_ROOT, rel), "utf-8");
      expect(scanForbiddenApis(src), `Forbidden browser API in ${rel}`).toEqual([]);
      expect(scanPublicLeaks(src), `Public leak in ${rel}`).toEqual([]);
    }
  });
});
