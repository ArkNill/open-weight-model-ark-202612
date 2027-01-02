/* Runtime Schema Validation (Zod) + Static JSON Loader */
import { z } from "./zod";
import type { CatalogV3, Locale, TaxonomyV3 } from "./types";

const SAFE_HTTPS_URL_RE = /^https:\/\/[^\s"'<>]+$/;

const ModalitySchema = z.enum(["3D/비전", "과학/바이오", "멀티모달", "음성", "이미지/영상", "텍스트"]);
const PlatformSchema = z.enum([
  "blackwell",
  "ada",
  "ampere",
  "nvidia_uma",
  "apple",
  "amd_gpu",
  "amd_apu",
  "cpu",
]);

const CatalogRowCoreSchema = z
  .object({
    id: z.string().min(1),
    slug: z.string().min(1),
    model: z.string().min(1),
    mod: ModalitySchema,
    orig_gb: z.number().finite().nonnegative(),
    lic: z.string(),
    link_url: z.string().regex(SAFE_HTTPS_URL_RE, "link_url must be a valid https:// URL"),
    inf: z
      .object({
        runnable: z.boolean(),
        role: z.string().min(1),
      })
      .passthrough(),
  })
  .passthrough();

export const CatalogHeaderSchema = z.object({
  schemaVersion: z.literal("3.0.0"),
  generatedAt: z.string(),
  xlsxName: z.string(),
  stats: z.object({
    totalItems: z.number().int().positive(),
    runnableItems: z.number().int().positive(),
    totalOrigGb: z.number().finite().nonnegative(),
  }),
  sheets: z
    .array(
      z.object({
        key: z.enum(["s1", "s2", "s3", "s4"]),
        rows: z.array(CatalogRowCoreSchema),
      }),
    )
    .length(4)
    .refine((sheets) => new Set(sheets.map((s) => s.key)).size === 4, {
      message: "Catalog must contain unique sheets s1..s4",
    }),
});

const EngineSpecSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    url: z.string().regex(SAFE_HTTPS_URL_RE, "engine url must be a valid https:// URL"),
    platforms: z.array(PlatformSchema),
    formats: z.array(z.string()),
    minBpw: z.number().finite().nonnegative(),
    supportsOffload: z.boolean(),
    supportsNvme: z.boolean(),
    expertCache: z.boolean(),
    specMethods: z.array(z.string()),
    attnKernels: z.array(z.string()),
    kvTypes: z.array(z.string()),
  })
  .passthrough();

const SpecDecoderSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    short: z.string().min(1),
    speedupGpu: z.tuple([z.number().finite(), z.number().finite()]),
    speedupHybrid: z.tuple([z.number().finite(), z.number().finite()]),
    vramAddGb: z.number().finite().nonnegative(),
    paperUrl: z.union([z.literal(""), z.string().regex(SAFE_HTTPS_URL_RE, "spec decoder paperUrl must be empty or a valid https:// URL")]),
  })
  .passthrough();

const AttentionKernelSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    short: z.string().min(1),
    platforms: z.array(PlatformSchema),
    prefillMult: z.number().finite().positive(),
    decodeMult: z.number().finite().positive(),
  })
  .passthrough();

const ArchFamilySchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    specSupport: z.array(z.string()),
    attnKernels: z.array(z.string()),
    customEngines: z.array(z.string()),
    stages: z.array(z.object({ kind: z.string(), title: z.string(), sub: z.string() }).passthrough()),
    docs: z.array(
      z
        .object({
          label: z.string(),
          url: z.string().regex(SAFE_HTTPS_URL_RE, "doc url must be a valid https:// URL"),
        })
        .passthrough(),
    ),
  })
  .passthrough();

const HwRooflineSchema = z
  .object({
    vramBw: z.number().finite().nonnegative(),
    fp16Tf: z.number().finite().nonnegative(),
    fp8Tf: z.number().finite().nonnegative(),
    fp4Tf: z.number().finite().nonnegative(),
    ramBw: z.number().finite().nonnegative(),
    pcieBw: z.number().finite().nonnegative(),
    nvmeBw: z.number().finite().nonnegative(),
    chipLabel: z.string().min(1),
  })
  .passthrough();

const RoadmapTrackSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    sub: z.string(),
    nodes: z.array(
      z
        .object({
          era: z.string(),
          title: z.string(),
          desc: z.string(),
          families: z.array(z.string()),
          sampleModels: z.array(z.string()),
        })
        .passthrough(),
    ),
  })
  .passthrough();

export const TaxonomyHeaderSchema = z
  .object({
    schemaVersion: z.literal("3.0.0"),
    engines: z.record(z.string(), EngineSpecSchema),
    specDecoders: z.record(z.string(), SpecDecoderSchema),
    attentionKernels: z.record(z.string(), AttentionKernelSchema),
    archFamilies: z.record(z.string(), ArchFamilySchema),
    roadmap: z.array(RoadmapTrackSchema).min(1),
    hwRoofline: z.record(z.string(), HwRooflineSchema),
  })
  .refine(
    (tax) =>
      Boolean(tax.engines.llamacpp) &&
      Boolean(tax.specDecoders.none) &&
      Boolean(tax.attentionKernels.auto),
    { message: "Taxonomy missing required baseline keys (llamacpp / none / auto)" },
  );

export async function loadArkData(locale: Locale = "ko"): Promise<{ catalog: CatalogV3; taxonomy: TaxonomyV3 }> {
  const base = import.meta.env.BASE_URL || "/";
  const [catRes, taxRes] = await Promise.all([
    fetch(`${base}data/catalog.json`),
    fetch(`${base}data/taxonomy.json`),
  ]);
  if (!catRes.ok) {
    throw new Error(
      locale === "en" ? `Failed to load catalog (${catRes.status})` : `카탈로그 로드 실패 (${catRes.status})`,
    );
  }
  if (!taxRes.ok) {
    throw new Error(
      locale === "en" ? `Failed to load taxonomy (${taxRes.status})` : `분류체계 로드 실패 (${taxRes.status})`,
    );
  }

  const [catRaw, taxRaw] = await Promise.all([catRes.json(), taxRes.json()]);
  try {
    CatalogHeaderSchema.parse(catRaw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      locale === "en" ? `Catalog schema validation failed: ${msg}` : `카탈로그 스키마 검증 실패: ${msg}`,
    );
  }
  try {
    TaxonomyHeaderSchema.parse(taxRaw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      locale === "en" ? `Taxonomy schema validation failed: ${msg}` : `분류체계 스키마 검증 실패: ${msg}`,
    );
  }
  return { catalog: catRaw as CatalogV3, taxonomy: taxRaw as TaxonomyV3 };
}
