/* Pure TypeScript Community Benchmarks Schema, Safe URL Guard & Lazy Loader (Zero React/DOM coupling) */
import { z } from "./zod";
import type { CatalogRow } from "./types";

export interface CommunityBenchmarkSource {
  community: string;
  communityKo: string;
  baseUrl: string;
  attribution: string;
  attributionKo: string;
  optOutUrl: string;
}

export interface CommunityBenchmarkEntry {
  id: string;
  postId: string;
  sourceUrl: string;
  modelId: string;
  modelSlug: string;
  hwPresetId: string | null;
  hwLabel: string;
  engineId: string;
  quant: string;
  decodeTps: number | null;
  prefillTps: number | null;
  contextK: number | null;
  measuredDate: string;
  summaryKo: string;
  summaryEn: string;
}

export interface CommunityBenchmarksV1 {
  schemaVersion: "1.0.0";
  generatedAt: string;
  source: CommunityBenchmarkSource;
  entries: CommunityBenchmarkEntry[];
}

export const SAFE_COMMUNITY_URL_RE = /^https:\/\/arca\.live\/b\/aihomelab\/\d+$/;
const SAFE_HTTPS_URL_RE = /^https:\/\/[^\s"'<>]+$/;

export function isSafeCommunityUrl(url: string): boolean {
  return SAFE_COMMUNITY_URL_RE.test(url);
}

export function isSafeHttpsUrl(url: string): boolean {
  return SAFE_HTTPS_URL_RE.test(url);
}

export const CommunityBenchmarkSourceSchema = z
  .object({
    community: z.string().min(1),
    communityKo: z.string().min(1),
    baseUrl: z.string().regex(SAFE_HTTPS_URL_RE, "baseUrl must be a valid https:// URL"),
    attribution: z.string().min(1),
    attributionKo: z.string().min(1),
    optOutUrl: z.string().regex(SAFE_HTTPS_URL_RE, "optOutUrl must be a valid https:// URL"),
  })
  .passthrough();

export const CommunityBenchmarkEntrySchema = z
  .object({
    id: z.string().min(1),
    postId: z.string().regex(/^\d+$/, "postId must be numeric"),
    sourceUrl: z.string().regex(SAFE_COMMUNITY_URL_RE, "sourceUrl must match https://arca.live/b/aihomelab/{postId}"),
    modelId: z.string().min(1),
    modelSlug: z.string().min(1),
    hwPresetId: z.string().min(1).nullable(),
    hwLabel: z.string().min(1),
    engineId: z.string().min(1),
    quant: z.string().min(1),
    decodeTps: z.number().finite().positive().nullable(),
    prefillTps: z.number().finite().positive().nullable(),
    contextK: z.number().finite().positive().nullable(),
    measuredDate: z.string().min(1),
    summaryKo: z.string(),
    summaryEn: z.string(),
  })
  .passthrough();

export const CommunityBenchmarksSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    generatedAt: z.string().min(1),
    source: CommunityBenchmarkSourceSchema,
    entries: z.array(CommunityBenchmarkEntrySchema),
  })
  .passthrough();

let cachedBenchmarksPromise: Promise<CommunityBenchmarksV1 | null> | null = null;

/** Lazy-fetch public/data/community-benchmarks.json once per session; never throws on failure. */
export function loadCommunityBenchmarks(): Promise<CommunityBenchmarksV1 | null> {
  if (cachedBenchmarksPromise) return cachedBenchmarksPromise;
  cachedBenchmarksPromise = (async () => {
    try {
      if (typeof fetch !== "function") return null;
      const rawBase = import.meta.env?.BASE_URL || "/";
      const base = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
      const res = await fetch(`${base}data/community-benchmarks.json`);
      if (!res.ok) return null;
      const raw: unknown = await res.json();
      const parsed = CommunityBenchmarksSchema.safeParse(raw);
      if (!parsed.success) return null;
      return parsed.data as CommunityBenchmarksV1;
    } catch {
      return null;
    }
  })();
  return cachedBenchmarksPromise;
}

/** Filter benchmarks by modelId and rank by: matching hwPresetId -> matching engineId -> latest measuredDate. */
export function getBenchmarksForModel(
  data: CommunityBenchmarksV1 | null,
  modelId: string,
  opts?: { hwPresetId?: string | null; engineId?: string | null },
): CommunityBenchmarkEntry[] {
  if (!data || !modelId) return [];
  const targetHw = opts?.hwPresetId || null;
  const targetEngine = opts?.engineId || null;

  return data.entries
    .filter((entry) => entry.modelId === modelId)
    .sort((a, b) => {
      const aHw = targetHw && a.hwPresetId === targetHw ? 1 : 0;
      const bHw = targetHw && b.hwPresetId === targetHw ? 1 : 0;
      if (bHw !== aHw) return bHw - aHw;

      const aEng = targetEngine && a.engineId === targetEngine ? 1 : 0;
      const bEng = targetEngine && b.engineId === targetEngine ? 1 : 0;
      if (bEng !== aEng) return bEng - aEng;

      const dateCmp = b.measuredDate.localeCompare(a.measuredDate);
      if (dateCmp !== 0) return dateCmp;

      const tpsDiff = (b.decodeTps ?? -1) - (a.decodeTps ?? -1);
      if (tpsDiff !== 0) return tpsDiff;

      return a.id.localeCompare(b.id);
    });
}

export interface BenchmarkedModelSummary {
  row: CatalogRow;
  count: number;
  entries: CommunityBenchmarkEntry[];
  topEntry: CommunityBenchmarkEntry;
  maxDecodeTps: number | null;
  matchesCurrentHw: boolean;
}

/** Map of modelId -> number of verified community benchmark entries (O(1) badge/filter lookup). */
export function getBenchmarkedModelCountMap(data: CommunityBenchmarksV1 | null): Map<string, number> {
  const counts = new Map<string, number>();
  if (!data) return counts;
  for (const e of data.entries) {
    counts.set(e.modelId, (counts.get(e.modelId) || 0) + 1);
  }
  return counts;
}

/** Group community benchmarks by model and return spotlight summaries ranked by PC match -> run count -> top tok/s. */
export function buildBenchmarkedModelSummaries(
  data: CommunityBenchmarksV1 | null,
  allRows: CatalogRow[],
  currentHwPresetId?: string | null,
): BenchmarkedModelSummary[] {
  if (!data || data.entries.length === 0 || allRows.length === 0) return [];
  const rowsById = new Map<string, CatalogRow>();
  for (const r of allRows) {
    if (r.inf?.runnable) rowsById.set(r.id, r);
  }
  const grouped = new Map<string, CommunityBenchmarkEntry[]>();
  for (const e of data.entries) {
    if (!rowsById.has(e.modelId)) continue;
    const list = grouped.get(e.modelId);
    if (list) list.push(e);
    else grouped.set(e.modelId, [e]);
  }
  const targetHw = currentHwPresetId || null;
  const out: BenchmarkedModelSummary[] = [];
  for (const [modelId, rawList] of grouped.entries()) {
    const row = rowsById.get(modelId)!;
    const entries = [...rawList].sort((a, b) => {
      const aHw = targetHw && a.hwPresetId === targetHw ? 1 : 0;
      const bHw = targetHw && b.hwPresetId === targetHw ? 1 : 0;
      if (bHw !== aHw) return bHw - aHw;
      const tpsDiff = (b.decodeTps ?? -1) - (a.decodeTps ?? -1);
      if (tpsDiff !== 0) return tpsDiff;
      return b.measuredDate.localeCompare(a.measuredDate);
    });
    const maxDecodeTps = entries.reduce<number | null>(
      (mx, e) => (e.decodeTps !== null && (mx === null || e.decodeTps > mx) ? e.decodeTps : mx),
      null,
    );
    out.push({
      row,
      count: entries.length,
      entries,
      topEntry: entries[0],
      maxDecodeTps,
      matchesCurrentHw: Boolean(targetHw && entries.some((e) => e.hwPresetId === targetHw)),
    });
  }
  out.sort((a, b) => {
    if (a.matchesCurrentHw !== b.matchesCurrentHw) return a.matchesCurrentHw ? -1 : 1;
    if (b.count !== a.count) return b.count - a.count;
    const tpsDiff = (b.maxDecodeTps ?? -1) - (a.maxDecodeTps ?? -1);
    if (tpsDiff !== 0) return tpsDiff;
    return a.row.model.localeCompare(b.row.model);
  });
  return out;
}
