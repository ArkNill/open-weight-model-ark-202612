/* Side-by-Side Model VS Comparison Engine (2~4 models, Pure TS) */
import { evaluateModel, resolveWorkbenchConfig } from "./engine";
import { estimateCompletionTime, estimatePerformance } from "./perf";
import { getArchFamily } from "./presets";
import type {
  ArchFamily,
  CatalogRow,
  CompletionTimeEstimate,
  EvalResult,
  HwSpec,
  PerfResult,
  TaxonomyV3,
  WorkbenchConfig,
} from "./types";

export interface CompareItem {
  row: CatalogRow;
  ev: EvalResult;
  cfg: WorkbenchConfig | null;
  perf: PerfResult | null;
  completion128: CompletionTimeEstimate | null;
  arch: ArchFamily | null;
}

export function canCompareSpeed(base: CompareItem, other: CompareItem): boolean {
  if (!base.perf || !other.perf) return false;
  if (base.perf.kind !== other.perf.kind) return false;
  if (base.perf.kind === "unsupported") return false;
  if (base.perf.kind === "llm" && other.perf.kind === "llm") {
    return (
      base.perf.promptLen === other.perf.promptLen &&
      Boolean(base.completion128?.fitsContext) &&
      Boolean(other.completion128?.fitsContext)
    );
  }
  return true;
}

export function pinCompareBase(slugs: string[], targetSlug: string): string[] {
  const uniq = Array.from(new Set(slugs.filter(Boolean)));
  const rest = uniq.filter((s) => s !== targetSlug);
  return [targetSlug, ...rest].slice(0, 4);
}

export function replaceCompareSlot(
  slugs: string[],
  slotIdx: number,
  nextSlug: string,
  lockBase = false,
): string[] {
  if (!nextSlug || slotIdx < 0 || slotIdx >= slugs.length) return slugs;
  if (lockBase && slotIdx === 0) return slugs;
  const next = [...slugs];
  const existingIdx = next.indexOf(nextSlug);
  if (existingIdx === slotIdx) return slugs;
  if (existingIdx >= 0) {
    if (lockBase && existingIdx === 0) return slugs;
    // Swap positions so no duplicate slug is created and base/opponent stay intact
    const prev = next[slotIdx];
    next[slotIdx] = nextSlug;
    next[existingIdx] = prev;
    return next;
  }
  next[slotIdx] = nextSlug;
  return next;
}

export function cycleCompareSlot(
  slugs: string[],
  slotIdx: number,
  candidates: CatalogRow[],
  direction: 1 | -1,
  lockBase = false,
): string[] {
  if (slotIdx < 0 || slotIdx >= slugs.length || candidates.length === 0) return slugs;
  if (lockBase && slotIdx === 0) return slugs;
  const curSlug = slugs[slotIdx];
  const otherSlugs = new Set(slugs.filter((_, i) => i !== slotIdx));
  const curRow = candidates.find((r) => r.slug === curSlug);
  const sameRolePool = curRow
    ? candidates.filter((r) => r.inf?.role === curRow.inf?.role)
    : candidates;
  const pool = sameRolePool.length > otherSlugs.size + 1 ? sameRolePool : candidates;
  const poolSlugs = pool.map((r) => r.slug);
  const startIdx = Math.max(0, poolSlugs.indexOf(curSlug));
  for (let step = 1; step <= poolSlugs.length; step++) {
    const idx = (startIdx + direction * step + poolSlugs.length) % poolSlugs.length;
    const cand = poolSlugs[idx];
    if (cand && cand !== curSlug && !otherSlugs.has(cand)) {
      const next = [...slugs];
      next[slotIdx] = cand;
      return next;
    }
  }
  return slugs;
}

export function clearCompareOpponents(slugs: string[]): string[] {
  return slugs.length > 0 ? [slugs[0]] : [];
}

export function buildCompareItems(rows: CatalogRow[], hw: HwSpec, tax: TaxonomyV3, promptOverride = 2048): CompareItem[] {
  return rows.slice(0, 4).map((row) => {
    const ev = evaluateModel(row, hw, tax);
    const cfg = row.inf?.runnable
      ? resolveWorkbenchConfig(
          row,
          hw,
          {
            wbScenario: "my_rig",
            wbEngine: null,
            wbQuantId: null,
            wbKv: null,
            wbSpec: null,
            wbAttn: "auto",
            wbPromptLen: Math.min(promptOverride, (row.inf.max_ctx_k || 128) * 1024),
          },
          tax,
        )
      : null;
    const perf = cfg ? estimatePerformance(row, cfg, tax) : null;
    const completion128 =
      perf && perf.kind === "llm" && cfg ? estimateCompletionTime(perf, 128, cfg.ctx) : null;
    const arch = getArchFamily(row, tax);
    return { row, ev, cfg, perf, completion128, arch };
  });
}
