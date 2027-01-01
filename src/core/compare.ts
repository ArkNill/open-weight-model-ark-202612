/* Side-by-Side Model VS Comparison Engine (2~4 models, Pure TS) */
import { evaluateModel, resolveEffectiveRowArch, resolveWorkbenchConfig } from "./engine";
import { estimateCompletionTime, estimatePerformance } from "./perf";
import { fmtNum, fmtSecMs, getHwBudget, isAudioRole, isLlmRole, isMediaRole, isRagRole } from "./presets";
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
    if (base.perf.memoryUnsupported || other.perf.memoryUnsupported) return false;
    return (
      base.perf.promptLen === other.perf.promptLen &&
      Boolean(base.completion?.fitsContext) &&
      Boolean(other.completion?.fitsContext)
    );
  }
  if (base.perf.kind === "media" && other.perf.kind === "media") {
    if (base.perf.memoryUnsupported || other.perf.memoryUnsupported) return false;
    // Do not compute direct speed delta when one media model requires virtual multi-node/GPU pooling and the other runs locally on 1 device
    if (Boolean(base.perf.virtualMultiNode) !== Boolean(other.perf.virtualMultiNode)) return false;
    return base.perf.isVid === other.perf.isVid;
  }
  if (base.perf.kind === "rag" || base.perf.kind === "audio") {
    if (base.perf.memoryUnsupported || (other.perf.kind === base.perf.kind && other.perf.memoryUnsupported)) {
      return false;
    }
    return base.row.inf.role === other.row.inf.role;
  }
  return true;
}

function roleMetricGroup(role: string | undefined | null): string {
  if (isLlmRole(role)) return "llm";
  if (role === "vid_dit" || role === "vid_avatar" || role === "world_model") return "media_vid";
  if (isMediaRole(role)) return "media_img";
  if (isRagRole(role)) return `rag:${role}`;
  if (isAudioRole(role)) return `audio:${role}`;
  return `other:${role || "unknown"}`;
}

export function computeCompareDelta(
  base: CompareItem,
  other: CompareItem,
  locale: Locale = "ko",
): CompareDeltaInfo | null {
  if (!base.perf || !other.perf) return null;
  if (base.row.id === other.row.id) return null;
  const isEn = locale === "en";
  // Check platform-blocked status before perf.kind unit comparison so same-role pairs never report "Different role/unit"
  const anyBlocked = Boolean(base.cfg?.engineBlocked || other.cfg?.engineBlocked);
  const sameRoleGroup = roleMetricGroup(base.row.inf?.role) === roleMetricGroup(other.row.inf?.role);
  if (anyBlocked && sameRoleGroup) {
    return {
      text: isEn ? "Speed Δ N/A (platform unsupported)" : "속도 비교 불가 (플랫폼 미지원)",
      tone: "muted",
    };
  }
  // Separate role/unit mismatch from memory/VRAM limit incompatibility
  const sameMetricUnit =
    base.perf.kind === other.perf.kind &&
    (base.perf.kind === "llm" ||
      (base.perf.kind === "media" && other.perf.kind === "media" && base.perf.isVid === other.perf.isVid) ||
      ((base.perf.kind === "rag" || base.perf.kind === "audio") && base.row.inf.role === other.row.inf.role));
  if (!sameMetricUnit) {
    if (base.perf.kind === "unsupported" && other.perf.kind === "unsupported") return null;
    return {
      text: isEn ? "Different role/unit (compare individually)" : "역할/단위 다름 (단독 비교)",
      tone: "muted",
    };
  }
  if (!canCompareSpeed(base, other)) {
    const anyMemUnsup =
      (base.perf.kind !== "unsupported" && Boolean(base.perf.memoryUnsupported)) ||
      (other.perf.kind !== "unsupported" && Boolean(other.perf.memoryUnsupported));
    if (anyMemUnsup) {
      return {
        text: isEn ? "Speed Δ N/A (memory/VRAM limit)" : "속도 비교 불가 (메모리·VRAM 한도 초과)",
        tone: "muted",
      };
    }
    const mediaScopeMismatch =
      base.perf.kind === "media" &&
      other.perf.kind === "media" &&
      Boolean(base.perf.virtualMultiNode) !== Boolean(other.perf.virtualMultiNode);
    if (mediaScopeMismatch) {
      return {
        text: isEn
          ? "Speed Δ N/A (virtual pooled vs 1-device local)"
          : "속도 비교 불가 (가상 합산 vs 단일 장치 로컬)",
        tone: "muted",
      };
    }
    return null;
  }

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
  const isEn = locale === "en";
  return rows.slice(0, 4).map((row) => {
    const evBase = evaluateModel(row, hw, tax, locale);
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
            wbAttn: null,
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
    const arch = cfg?.arch ?? resolveEffectiveRowArch(row, tax);

    // Synchronize compare fit status, badge, and memory figures with active promptOverride, platform support & physical media pools
    let ev: EvalResult = evBase;
    if (cfg?.engineBlocked) {
      ev = {
        ...evBase,
        status: "over",
        platformBlocked: true,
        badge: isEn ? "⛔ Platform Unsupported" : "⛔ 플랫폼 미지원",
        vramNeed: 0,
        ramNeed: 0,
        eng: {
          primary: isEn ? "Unsupported" : "미지원",
          primaryId: null,
          secondary: "-",
          gui: "-",
        },
        ctxInfo: undefined,
      };
    } else if (perf?.kind === "media" && cfg) {
      const vramLoaded = perf.vramWeightGb + perf.vramKvGb;
      const ramLoaded = perf.ramOffloadGb;
      if (perf.memoryUnsupported || perf.ssdSpillGb > 1e-4) {
        ev = {
          ...evBase,
          status: "over",
          badge: isEn ? "🔴 Low VRAM/RAM" : "🔴 VRAM/RAM 부족",
          vramNeed: vramLoaded,
          ramNeed: ramLoaded,
        };
      } else {
        ev = {
          ...evBase,
          vramNeed: vramLoaded,
          ramNeed: ramLoaded,
        };
      }
    } else if (perf && (perf.kind === "rag" || perf.kind === "audio" || perf.kind === "unsupported") && cfg) {
      // Synchronize non-LLM actual placement & over-memory status with capped calcNonLlmPlacement
      const vramLoaded = perf.vramWeightGb + perf.vramKvGb;
      const ramLoaded = perf.ramOffloadGb;
      if (perf.ssdSpillGb > 1e-4) {
        ev = {
          ...evBase,
          status: "over",
          badge: isEn ? "🔴 Over Memory" : "🔴 메모리 초과",
          vramNeed: vramLoaded,
          ramNeed: ramLoaded,
        };
      } else {
        ev = {
          ...evBase,
          vramNeed: vramLoaded,
          ramNeed: ramLoaded,
        };
      }
    } else if (perf?.kind === "llm" && cfg) {
      const budget = getHwBudget(cfg.simHw, locale);
      const vramLoaded = perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb + (perf.vramFixedGb || 0);
      const ramLoaded = perf.ramOffloadGb + (perf.ramFixedGb || 0);
      if (evBase.status === "over") {
        // Keep base extreme-fallback over status & 0/0/0 ctxInfo semantics while aligning displayed memory to active prompt
        ev = {
          ...evBase,
          vramNeed: vramLoaded,
          ramNeed: ramLoaded,
        };
      } else if (perf.memoryUnsupported) {
        const badge =
          perf.memoryUnsupportedReason === "tensorfold_unverified"
            ? isEn
              ? "🔴 Over VRAM (No Verified Offload)"
              : "🔴 VRAM 초과 (검증 경로 없음)"
            : !cfg.engine.supportsOffload
              ? isEn
                ? "🔴 Over VRAM (No Offload)"
                : "🔴 VRAM 초과 (오프로드 미지원)"
              : isEn
                ? "🔴 Over Memory (No NVMe)"
                : "🔴 메모리 초과 (NVMe 미지원)";
        ev = {
          ...evBase,
          status: "over",
          badge,
          vramNeed: vramLoaded,
          ramNeed: ramLoaded,
        };
      } else if (!budget.isCpuOnly && perf.ramOffloadGb <= 1e-4 && perf.ssdSpillGb <= 1e-4) {
        ev = {
          ...evBase,
          status: "full",
          badge:
            evBase.status === "full"
              ? evBase.badge
              : budget.isUnified
                ? isEn ? "🟢 Unified Full" : "🟢 통합메모리 풀상주"
                : isEn ? "🟢 Full VRAM" : "🟢 풀 VRAM 쾌적",
          vramNeed: vramLoaded,
          ramNeed: 0,
        };
      } else if (!budget.isUnified && cfg.engine.supportsOffload && perf.ssdSpillGb <= 1e-4) {
        ev = {
          ...evBase,
          status: "hybrid",
          badge: budget.isCpuOnly
            ? isEn ? "🟡 CPU+RAM Run" : "🟡 CPU+RAM 구동"
            : row.inf.is_moe
              ? isEn ? "🟡 MoE Hybrid" : "🟡 MoE 하이브리드"
              : isEn ? "🟡 Partial Offload" : "🟡 부분 오프로드",
          vramNeed: vramLoaded,
          ramNeed: ramLoaded,
        };
      } else if (!budget.isUnified && cfg.engine.supportsOffload && cfg.engine.supportsNvme && perf.ssdSpillGb > 1e-4) {
        ev = {
          ...evBase,
          status: "over",
          badge: isEn ? "🟠 NVMe Streaming" : "🟠 NVMe 스트리밍",
          vramNeed: vramLoaded,
          ramNeed: ramLoaded,
        };
      } else {
        ev = {
          ...evBase,
          status: "over",
          badge: isEn ? "🔴 Over Memory" : "🔴 메모리 초과",
          vramNeed: vramLoaded,
          ramNeed: ramLoaded,
        };
      }
    }

    return { row, ev, cfg, perf, completion128, completion, outputTokens, arch };
  });
}
