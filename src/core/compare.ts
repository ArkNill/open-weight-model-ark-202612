/* Side-by-Side Model VS Comparison Engine (2~4 models, Pure TS) */
import { evaluateModel, resolveWorkbenchConfig } from "./engine";
import { estimateCompletionTime, estimatePerformance } from "./perf";
import { fmtNum, fmtSecMs, getArchFamily } from "./presets";
import type {
  ArchFamily,
  CatalogRow,
  CompareOutputTokens,
  ComparePromptLen,
  CompletionTimeEstimate,
  EvalResult,
  HwSpec,
  Locale,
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
  completion: CompletionTimeEstimate | null;
  outputTokens: CompareOutputTokens;
  arch: ArchFamily | null;
}

export interface CompareDeltaInfo {
  text: string;
  tone: "ok" | "warn" | "muted";
}

export function canCompareSpeed(base: CompareItem, other: CompareItem): boolean {
  if (!base.perf || !other.perf) return false;
  if (base.perf.kind !== other.perf.kind) return false;
  if (base.perf.kind === "unsupported") return false;
  if (base.perf.kind === "llm" && other.perf.kind === "llm") {
    return (
      base.perf.promptLen === other.perf.promptLen &&
      Boolean(base.completion?.fitsContext) &&
      Boolean(other.completion?.fitsContext)
    );
  }
  if (base.perf.kind === "media" && other.perf.kind === "media") {
    return base.perf.isVid === other.perf.isVid;
  }
  if (base.perf.kind === "rag" || base.perf.kind === "audio") {
    return base.row.inf.role === other.row.inf.role;
  }
  return true;
}

export function computeCompareDelta(
  base: CompareItem,
  other: CompareItem,
  locale: Locale = "ko",
): CompareDeltaInfo | null {
  if (!base.perf || !other.perf) return null;
  const isEn = locale === "en";
  if (
    base.perf.kind !== other.perf.kind ||
    ((base.perf.kind === "media" || base.perf.kind === "rag" || base.perf.kind === "audio") &&
      !canCompareSpeed(base, other))
  ) {
    return {
      text: isEn ? "Different role/unit (compare individually)" : "역할/단위 다름 (단독 비교)",
      tone: "muted",
    };
  }
  if (!canCompareSpeed(base, other)) return null;

  if (base.perf.kind === "llm" && other.perf.kind === "llm" && base.completion && other.completion) {
    const diffSec = other.completion.totalSec - base.completion.totalSec;
    if (Math.abs(diffSec) < 0.05) return null;
    return diffSec < 0
      ? {
          text: isEn
            ? `⚡ ${fmtSecMs(Math.abs(diffSec), "en")} faster vs base`
            : `⚡ 기준 대비 ${fmtSecMs(Math.abs(diffSec), "ko")} 빠름`,
          tone: "ok",
        }
      : {
          text: isEn
            ? `⏱ ${fmtSecMs(diffSec, "en")} slower vs base`
            : `⏱ 기준 대비 ${fmtSecMs(diffSec, "ko")} 느림`,
          tone: "warn",
        };
  }

  if (base.perf.kind === "media" && other.perf.kind === "media") {
    const diffSec = other.perf.totalSec - base.perf.totalSec;
    if (Math.abs(diffSec) < 0.1) return null;
    return diffSec < 0
      ? {
          text: isEn
            ? `⚡ ${fmtSecMs(Math.abs(diffSec), "en")} faster vs base`
            : `⚡ 기준 대비 ${fmtSecMs(Math.abs(diffSec), "ko")} 빠름`,
          tone: "ok",
        }
      : {
          text: isEn
            ? `⏱ ${fmtSecMs(diffSec, "en")} slower vs base`
            : `⏱ 기준 대비 ${fmtSecMs(diffSec, "ko")} 느림`,
          tone: "warn",
        };
  }

  if (base.perf.kind === "rag" && other.perf.kind === "rag") {
    const diffDocs = other.perf.docsPerSec - base.perf.docsPerSec;
    if (Math.abs(diffDocs) < 1) return null;
    return diffDocs > 0
      ? {
          text: isEn
            ? `⚡ +${fmtNum(diffDocs, 0)} chunks/s faster vs base`
            : `⚡ 기준 대비 +${fmtNum(diffDocs, 0)} 청크/초 빠름`,
          tone: "ok",
        }
      : {
          text: isEn
            ? `⏱ -${fmtNum(Math.abs(diffDocs), 0)} chunks/s slower vs base`
            : `⏱ 기준 대비 -${fmtNum(Math.abs(diffDocs), 0)} 청크/초 느림`,
          tone: "warn",
        };
  }

  if (base.perf.kind === "audio" && other.perf.kind === "audio") {
    // Standard RTF = processing time / audio duration (lower RTF = faster)
    const diffRtf = other.perf.rtf - base.perf.rtf;
    if (Math.abs(diffRtf) < 0.05) return null;
    return diffRtf < 0
      ? {
          text: isEn
            ? `⚡ ΔRTF -${Math.abs(diffRtf).toFixed(2)} faster vs base`
            : `⚡ 기준 대비 ΔRTF -${Math.abs(diffRtf).toFixed(2)} 빠름`,
          tone: "ok",
        }
      : {
          text: isEn
            ? `⏱ ΔRTF +${diffRtf.toFixed(2)} slower vs base`
            : `⏱ 기준 대비 ΔRTF +${diffRtf.toFixed(2)} 느림`,
          tone: "warn",
        };
  }

  return null;
}

export const COMPARE_PROMPT_OPTIONS: readonly ComparePromptLen[] = [2048, 8192, 32768];
export const COMPARE_OUTPUT_OPTIONS: readonly CompareOutputTokens[] = [128, 512];

export function findMaxCommonComparePrompt(
  items: CompareItem[],
  outputTokens: CompareOutputTokens,
): ComparePromptLen | null {
  const llmItems = items.filter((it) => it.perf?.kind === "llm" && it.cfg);
  if (llmItems.length === 0) return null;
  const desc: ComparePromptLen[] = [32768, 8192, 2048];
  for (const p of desc) {
    const allFit = llmItems.every((it) => {
      const limit = Math.min(it.cfg!.ctx, (it.row.inf.max_ctx_k || 128) * 1024);
      return p + outputTokens <= limit;
    });
    if (allFit) return p;
  }
  return null;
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

export function buildCompareItems(
  rows: CatalogRow[],
  hw: HwSpec,
  tax: TaxonomyV3,
  promptOverride = 2048,
  outputTokens: CompareOutputTokens = 128,
  locale: Locale = "ko",
): CompareItem[] {
  return rows.slice(0, 4).map((row) => {
    const ev = evaluateModel(row, hw, tax, locale);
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
            wbOutputTokens: outputTokens,
          },
          tax,
          locale,
        )
      : null;
    const perf = cfg ? estimatePerformance(row, cfg, tax, locale) : null;
    const completion =
      perf && perf.kind === "llm" && cfg ? estimateCompletionTime(perf, outputTokens, cfg.ctx) : null;
    const completion128 =
      outputTokens === 128
        ? completion
        : perf && perf.kind === "llm" && cfg
          ? estimateCompletionTime(perf, 128, cfg.ctx)
          : null;
    const arch = getArchFamily(row, tax);
    return { row, ev, cfg, perf, completion128, completion, outputTokens, arch };
  });
}
