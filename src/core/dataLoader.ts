/* Runtime Schema Validation (Zod) + Static JSON Loader */
import { z } from "zod";
import type { CatalogV3, TaxonomyV3 } from "./types";

const CatalogHeaderSchema = z.object({
  schemaVersion: z.literal("3.0.0"),
  generatedAt: z.string(),
  xlsxName: z.string(),
  stats: z.object({
    totalItems: z.number().int().positive(),
    runnableItems: z.number().int().positive(),
    totalOrigGb: z.number().nonnegative(),
  }),
  sheets: z.array(z.object({ key: z.enum(["s1", "s2", "s3", "s4"]), rows: z.array(z.any()) })).min(4),
});

const TaxonomyHeaderSchema = z.object({
  schemaVersion: z.literal("3.0.0"),
  engines: z.record(z.any()),
  specDecoders: z.record(z.any()),
  attentionKernels: z.record(z.any()),
  archFamilies: z.record(z.any()),
  roadmap: z.array(z.any()).min(1),
  hwRoofline: z.record(z.any()),
});

export async function loadArkData(): Promise<{ catalog: CatalogV3; taxonomy: TaxonomyV3 }> {
  const base = import.meta.env.BASE_URL || "/";
  const [catRes, taxRes] = await Promise.all([
    fetch(`${base}data/catalog.json`),
    fetch(`${base}data/taxonomy.json`),
  ]);
  if (!catRes.ok) throw new Error(`카탈로그 로드 실패 (${catRes.status})`);
  if (!taxRes.ok) throw new Error(`분류체계 로드 실패 (${taxRes.status})`);

  const [catRaw, taxRaw] = await Promise.all([catRes.json(), taxRes.json()]);
  CatalogHeaderSchema.parse(catRaw);
  TaxonomyHeaderSchema.parse(taxRaw);
  return { catalog: catRaw as CatalogV3, taxonomy: taxRaw as TaxonomyV3 };
}
