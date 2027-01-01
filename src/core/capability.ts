/* Hardware-Aware Capability Engine — Built on AA II v5.1.1-First Data SSOT (Pure TS · Zero DOM) */
import {
  AA_ATTRIBUTION,
  AA_CALIBRATION_LABEL,
  AA_II_V5_VERIFIED_BANDS,
  AA_LEADERBOARD_URL,
  DERIVATIVE_PARENT_ID,
  DOMAIN_SOTA_SCORES,
  STANDALONE_S2_SCORES,
  UNRANKED_LLM_ESTIMATES,
  type AaSuiteVersion,
} from "./aaiiData";
import { compareReleaseDesc } from "./recency";
import type { CatalogRow, EvalResult, Locale } from "./types";

export { AA_ATTRIBUTION, AA_CALIBRATION_LABEL, AA_LEADERBOARD_URL };

export type CapabilityTier = "S+" | "S" | "A+" | "A" | "B+" | "B" | "C";
export type CapabilityBasis = "aa_ii_v5" | "unranked_est" | "derivative_base" | "domain_sota" | "arch_heuristic";
export type RecSortMode = "perf_eff" | "perf_base" | "latest" | "rank" | "ctx_desc" | "orig_asc";

export interface ModelCapability {
  baseScore: number;
  tier: CapabilityTier;
  basis: CapabilityBasis;
  /** True only when directly verified on AA Intelligence Index v5.x (v5.1.1 / v5.1 / v5.0.2 / v5.0). */
  aaVerified: boolean;
  /** True for Sheet-2 derivatives whose Sheet-1 parent is AA II v5.x verified. */
  parentAaVerified: boolean;
  aaSuite?: AaSuiteVersion;
  noteKo?: string;
  noteEn?: string;
  isLlmFamily: boolean;
  isDerivative: boolean;
}

export interface EffectiveCapability extends ModelCapability {
  effectiveScore: number;
  effectiveTier: CapabilityTier;
  quantRetention: number;
  fitPenalty: number;
}

const LLM_ROLES = new Set(["llm_dense", "llm_moe", "llm_dllm"]);

export function scoreToTier(score: number): CapabilityTier {
  if (score >= 90) return "S+";
  if (score >= 81) return "S";
  if (score >= 71) return "A+";
  if (score >= 60) return "A";
  if (score >= 50) return "B+";
  if (score >= 38) return "B";
  return "C";
}

function clampScore(v: number): number {
  return Math.round(Math.max(0, Math.min(100, v)) * 10) / 10;
}

/** Resolve intrinsic (unquantized) capability directly from the AA II v5.1.1-first data SSOT. */
export function getModelCapability(row: CatalogRow): ModelCapability {
  const role = row.inf?.role || "";
  const isLlmFamily = LLM_ROLES.has(role);
  const isDerivative = row.sheetKey === "s2" || row.id.startsWith("2_");

  // 1. Directly verified on AA Intelligence Index v5.x
  const verified = AA_II_V5_VERIFIED_BANDS[row.id];
  if (verified) {
    return {
      baseScore: verified.arkScore,
      tier: scoreToTier(verified.arkScore),
      basis: "aa_ii_v5",
      aaVerified: true,
      parentAaVerified: false,
      aaSuite: verified.suite,
      noteKo: verified.noteKo,
      noteEn: verified.noteEn,
      isLlmFamily: true,
      isDerivative: false,
    };
  }

  // 2. Official Sheet-1 LLM currently unranked / N/A / deprecated on AA II v5.1.1
  const unranked = UNRANKED_LLM_ESTIMATES[row.id];
  if (unranked) {
    return {
      baseScore: unranked.arkScore,
      tier: scoreToTier(unranked.arkScore),
      basis: "unranked_est",
      aaVerified: false,
      parentAaVerified: false,
      noteKo: unranked.noteKo,
      noteEn: unranked.noteEn,
      isLlmFamily: true,
      isDerivative: false,
    };
  }

  // 3. Sheet-2 derivative inheriting official Sheet-1 parent standing (-1.5 offset)
  const parentId = DERIVATIVE_PARENT_ID[row.id];
  if (parentId) {
    const parentVerified = AA_II_V5_VERIFIED_BANDS[parentId];
    const parentEst = UNRANKED_LLM_ESTIMATES[parentId];
    const parentScore = parentVerified?.arkScore ?? parentEst?.arkScore ?? 65;
    const baseScore = clampScore(parentScore - 1.5);
    return {
      baseScore,
      tier: scoreToTier(baseScore),
      basis: "derivative_base",
      aaVerified: false,
      parentAaVerified: Boolean(parentVerified),
      aaSuite: parentVerified?.suite,
      isLlmFamily: true,
      isDerivative: true,
    };
  }

  // 4. Standalone Sheet-2 models without a direct Sheet-1 parent
  if (row.id in STANDALONE_S2_SCORES) {
    const baseScore = STANDALONE_S2_SCORES[row.id];
    return {
      baseScore,
      tier: scoreToTier(baseScore),
      basis: "derivative_base",
      aaVerified: false,
      parentAaVerified: false,
      isLlmFamily: true,
      isDerivative: true,
    };
  }

  // 5. Non-LLM domain SOTA benchmarks (OCR, Image/Video DiT, Audio, RAG, Math, GUI, 3D)
  if (row.id in DOMAIN_SOTA_SCORES) {
    const baseScore = DOMAIN_SOTA_SCORES[row.id];
    return {
      baseScore,
      tier: scoreToTier(baseScore),
      basis: "domain_sota",
      aaVerified: false,
      parentAaVerified: false,
      isLlmFamily,
      isDerivative,
    };
  }

  // 6. Deterministic fallback for remaining specialized models
  const tierBonus = row.inf?.tier === 1 ? 8 : 0;
  const params = row.inf?.params_b || 1;
  const scaleBonus = Math.min(14, Math.log2(Math.max(1, params)) * 2.2);
  const baseScore = clampScore((isLlmFamily ? 44 : 62) + tierBonus + scaleBonus);
  return {
    baseScore,
    tier: scoreToTier(baseScore),
    basis: "arch_heuristic",
    aaVerified: false,
    parentAaVerified: false,
    isLlmFamily,
    isDerivative,
  };
}

/** Estimate quality retention factor for the selected quantization on the user's hardware. */
export function getQuantRetention(row: CatalogRow, ev: EvalResult): number {
  const bpw = ev.bpw || 16;
  const fmt = (ev.fmt || "").toLowerCase();
  const isNative = row.p_grp === "native";

  if (bpw >= 14) return 1.0;
  if (bpw >= 7.8) return 0.995; // FP8 / Q8_0 / INT8
  if (bpw >= 5.4) return 0.98; // Q6_K / Q5_K_M / EXL3 5bpw
  if (bpw >= 4.0) {
    if (isNative && (fmt === "mxfp4" || fmt === "int4" || fmt === "nvfp4" || fmt === "fp8")) return 0.985;
    if (fmt === "nvfp4" || fmt === "mxfp4" || fmt === "int4") return 0.97;
    return 0.955; // Q4_K_M / IQ4_XS / W4A16 / AWQ / EXL3 4bpw / MLX 4-bit
  }
  if (bpw >= 3.1) return 0.89; // IQ3 / Q3
  if (bpw >= 2.2) return 0.79; // UD-Q2_K_XL / IQ2 (heavy compression)
  if (isNative && fmt === "ternary") return 0.95; // Native BitNet / Ternary-Bonsai
  return 0.74;
}

/** Compute hardware-aware Effective Capability Score consistently across ALL hardware platforms. */
export function computeEffectiveCapability(row: CatalogRow, ev: EvalResult): EffectiveCapability {
  const cap = getModelCapability(row);
  if (ev.status === "na") {
    return { ...cap, effectiveScore: 0, effectiveTier: "C", quantRetention: 0, fitPenalty: 100 };
  }

  const quantRetention = getQuantRetention(row, ev);
  let fitPenalty = 0;
  if (ev.status === "full") {
    fitPenalty = ev.ctxInfo?.clamped ? 2.5 : 0;
  } else if (ev.status === "hybrid") {
    // Applies uniformly to GPU+RAM offload AND CPU+RAM servers (sparse MoE penalized less than dense)
    fitPenalty = (row.inf?.is_moe ? 5.5 : 10.0) + (ev.ctxInfo?.clamped ? 2.0 : 0);
  } else {
    // status === "over"
    fitPenalty = 45.0;
  }

  const effectiveScore = clampScore(cap.baseScore * quantRetention - fitPenalty);
  return {
    ...cap,
    effectiveScore,
    effectiveTier: scoreToTier(effectiveScore),
    quantRetention,
    fitPenalty,
  };
}

/** Unified AA II-first comparator for Recommender, Summary Top-10, Stacks, and Compare auto-pick. */
export function compareByCapability(
  a: { r: CatalogRow; ev: EvalResult },
  b: { r: CatalogRow; ev: EvalResult },
  opts: { mode: "perf_eff" | "perf_base"; prioritizeLlm?: boolean },
): number {
  const ca = computeEffectiveCapability(a.r, a.ev);
  const cb = computeEffectiveCapability(b.r, b.ev);

  // 1. Runnable (full/hybrid) always precedes over/na
  const aRun = a.ev.status === "full" || a.ev.status === "hybrid" ? 1 : 0;
  const bRun = b.ev.status === "full" || b.ev.status === "hybrid" ? 1 : 0;
  if (aRun !== bRun) return bRun - aRun;

  // 2. In All-Domains views, lead with general/coding LLMs so small OCR/embed models don't bury flagships
  if (opts.prioritizeLlm && ca.isLlmFamily !== cb.isLlmFamily) {
    return ca.isLlmFamily ? -1 : 1;
  }

  // 3. Primary capability ordering
  if (opts.mode === "perf_base") {
    if (cb.baseScore !== ca.baseScore) return cb.baseScore - ca.baseScore;
    if (cb.effectiveScore !== ca.effectiveScore) return cb.effectiveScore - ca.effectiveScore;
  } else {
    if (cb.effectiveScore !== ca.effectiveScore) return cb.effectiveScore - ca.effectiveScore;
    if (cb.baseScore !== ca.baseScore) return cb.baseScore - ca.baseScore;
  }

  // 4. Deterministic AA II-first tie-breakers: Official > Derivative, AA-verified > Estimate, Latest Release, Fit, Params
  if (ca.isDerivative !== cb.isDerivative) return ca.isDerivative ? 1 : -1;
  if (ca.aaVerified !== cb.aaVerified) return ca.aaVerified ? -1 : 1;
  const relCmp = compareReleaseDesc(a.r.released, b.r.released);
  if (relCmp !== 0) return relCmp;
  if (b.ev.rankScore !== a.ev.rankScore) return b.ev.rankScore - a.ev.rankScore;
  return (b.r.inf?.params_b || 0) - (a.r.inf?.params_b || 0);
}

/** Compact badge label (adds '*' on AA II unranked LLM estimates for transparent provenance). */
export function formatCapabilityBadge(cap: EffectiveCapability, mode: "eff" | "base" = "eff"): string {
  const tier = mode === "base" ? cap.tier : cap.effectiveTier;
  const score = Math.round(mode === "base" ? cap.baseScore : cap.effectiveScore);
  const estMark = cap.isLlmFamily && !cap.aaVerified && !cap.parentAaVerified ? "*" : "";
  return `${tier} · ${score}${estMark}`;
}

export function getTierBadgeStyle(tier: CapabilityTier): string {
  switch (tier) {
    case "S+":
      return "border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]";
    case "S":
      return "border-[var(--ok)]/50 bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]";
    case "A+":
      return "border-[var(--info)]/50 bg-[var(--b-info-bg)] text-[var(--b-info-fg)]";
    case "A":
      return "border-[var(--warn)]/45 bg-[var(--b-warn-bg)] text-[var(--b-warn-fg)]";
    default:
      return "border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]";
  }
}

export function formatCapabilityTooltip(cap: EffectiveCapability, locale: Locale): string {
  const retPct = Math.round(cap.quantRetention * 100);
  const suiteTag = cap.aaSuite ? `AA II ${cap.aaSuite}` : AA_CALIBRATION_LABEL;
  if (locale === "en") {
    const basisTxt =
      cap.basis === "aa_ii_v5"
        ? `Verified on ${suiteTag} open-weight standings (${AA_ATTRIBUTION.sourceCreditEn})`
        : cap.basis === "unranked_est"
          ? `Unranked/N/A on ${AA_CALIBRATION_LABEL} — conservative sibling/report estimate (*)`
          : cap.basis === "derivative_base"
            ? cap.parentAaVerified
              ? `Inherited from ${suiteTag}-verified parent (-1.5 derivative offset)`
              : "Inherited from unranked parent (-1.5 derivative offset, *)"
            : cap.basis === "domain_sota"
              ? "Domain SOTA relative index (independent of LLM AA II)"
              : "Architecture & scale heuristic estimate";
    const note = cap.noteEn ? ` · Note: ${cap.noteEn}` : "";
    return `Ark Perf Index: Base ${cap.baseScore} (${cap.tier}) → Effective on PC ${cap.effectiveScore} (${cap.effectiveTier}) · Quant retention ~${retPct}%${cap.fitPenalty > 0 ? ` · Fit/Offload -${cap.fitPenalty}` : ""} · ${basisTxt}${note}`;
  }
  const basisTxt =
    cap.basis === "aa_ii_v5"
      ? `${suiteTag} 오픈웨이트 검증 서열 정규화 (${AA_ATTRIBUTION.sourceCreditKo})`
      : cap.basis === "unranked_est"
        ? `${AA_CALIBRATION_LABEL} 미등재(N/A) · 형제 모델·공식 리포트 기반 보수적 추정(*)`
        : cap.basis === "derivative_base"
          ? cap.parentAaVerified
            ? `${suiteTag} 검증 원본 상속 (파생 -1.5 보정)`
            : "미등재 원본 상속 (파생 -1.5 보정, *)"
          : cap.basis === "domain_sota"
            ? "해당 특화 도메인 SOTA 상대 서열 (LLM AA II와 별도)"
            : "아키텍처·규모 기반 상대 추정";
  const note = cap.noteKo ? ` · 참고: ${cap.noteKo}` : "";
  return `방주 성능 지수: 원본 ${cap.baseScore} (${cap.tier}) → 내 PC 실효 ${cap.effectiveScore} (${cap.effectiveTier}) · 양자화 유지 ~${retPct}%${cap.fitPenalty > 0 ? ` · 오프로드/제약 -${cap.fitPenalty}` : ""} · ${basisTxt}${note}`;
}
