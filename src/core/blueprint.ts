/* SVG Architecture Blueprint Pure Geometry & Stage Explanations (Zero HTML strings) */
import type { ArchFamily, ArchStage, CatalogRow, Locale } from "./types";

export interface StagePalette {
  fill: string;
  stroke: string;
  text: string;
  badge: string;
}

export const STAGE_COLORS: Record<string, StagePalette> = {
  input:  { fill: "#eff6ff", stroke: "#1d4ed8", text: "#1e3a8a", badge: "INPUT" },
  memory: { fill: "#f5f3ff", stroke: "#6d28d9", text: "#4c1d95", badge: "O(1) MEM" },
  mixer:  { fill: "#ecfeff", stroke: "#0e7490", text: "#155e75", badge: "LINEAR/SSM" },
  attn:   { fill: "#fefce8", stroke: "#a16207", text: "#713f12", badge: "ATTENTION" },
  loop:   { fill: "#fff7ed", stroke: "#c2410c", text: "#7c2d12", badge: "3× LOOP" },
  moe:    { fill: "#fdf2f8", stroke: "#be185d", text: "#831843", badge: "SPARSE MoE" },
  dense:  { fill: "#f0fdf4", stroke: "#15803d", text: "#14532d", badge: "DENSE FFN" },
  head:   { fill: "#f1f5f9", stroke: "#475569", text: "#0f172a", badge: "HEAD / SPEC" },
};

export interface BlueprintNodeLayout {
  idx: number;
  x: number;
  y: number;
  w: number;
  h: number;
  stage: ArchStage;
  palette: StagePalette;
  titleShort: string;
  titleLines: string[];
  subLine1: string;
  subLine2: string;
  subLines: string[];
  hasArrow: boolean;
  isLoop: boolean;
  loopLabel?: string;
}

export interface BlueprintLayout {
  totalW: number;
  totalH: number;
  gap: number;
  nodes: BlueprintNodeLayout[];
}

/** Word-boundary line wrapper for SVG text blocks (never drops trailing tokens silently or leaves dangling open parens —) */
export function wrapSvgLines(raw: string, maxUnits: number, maxLines: number): string[] {
  const clean = String(raw || "").trim().replace(/\s+/g, " ");
  if (!clean) return [];
  const charUnits = (ch: string) => (/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/.test(ch) ? 1.55 : 1);
  const strUnits = (s: string) => {
    let sum = 0;
    for (const ch of s) sum += charUnits(ch);
    return sum;
  };
  if (strUnits(clean) <= maxUnits) return [clean];

  const tokens = clean.split(" ");
  const lines: string[] = [];
  let cur = "";

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const candidate = cur ? `${cur} ${tok}` : tok;
    if (strUnits(candidate) <= maxUnits) {
      cur = candidate;
      continue;
    }
    if (lines.length + 1 >= maxLines) {
      // Final line: append remaining tokens so overflow trimming can balance parens cleanly instead of silently dropping words
      cur = cur ? `${cur} ${tokens.slice(i).join(" ")}` : tokens.slice(i).join(" ");
      break;
    }
    if (cur) {
      lines.push(cur);
      cur = tok;
    } else {
      const splitIdx = Math.max(tok.lastIndexOf("/", Math.floor(maxUnits)), tok.lastIndexOf("-", Math.floor(maxUnits)));
      if (splitIdx > 2 && splitIdx < tok.length - 1) {
        lines.push(tok.slice(0, splitIdx + 1));
        cur = tok.slice(splitIdx + 1);
      } else {
        lines.push(tok);
        cur = "";
      }
    }
  }
  if (cur) {
    if (lines.length < maxLines) {
      lines.push(cur);
    } else {
      lines[maxLines - 1] = `${lines[maxLines - 1]} ${cur}`;
    }
  }
  // Ensure the final line never overflows wildly and never leaves an unclosed parenthesis across visible lines
  if (lines.length > 0 && strUnits(lines[lines.length - 1]) > maxUnits + 4) {
    let s = lines[lines.length - 1];
    while (s.length > 4 && strUnits(s + "…") > maxUnits + 2) s = s.slice(0, -1);
    const trimmed = s.replace(/[\s·,/+-]+$/, "");
    // Check parenthesis balance across all visible lines; if trimming cut inside "(...)", drop dangling "(" segments cleanly (bounded for nested parens)
    const priorText = lines.slice(0, -1).join(" ");
    let balanced = trimmed;
    let guard = 0;
    while (guard++ < 8) {
      const combined = `${priorText} ${balanced}`;
      const opens = (combined.match(/\(/g) || []).length;
      const closes = (combined.match(/\)/g) || []).length;
      if (opens <= closes) break;
      const lastOpen = balanced.lastIndexOf("(");
      if (lastOpen >= 0) {
        const beforeParen = balanced.slice(0, lastOpen).replace(/[\s·,/+-]+$/, "");
        if (beforeParen) {
          balanced = beforeParen;
          continue;
        }
      }
      balanced = `${balanced}…)`;
      break;
    }
    lines[lines.length - 1] = balanced.endsWith("…)") ? balanced : `${balanced}…`;
  }
  return lines;
}

const EXT_SPEC_LABELS: Record<string, string> = {
  dflash2: "DFlash2",
  dspine: "DSpine",
  dspark: "DSpark",
  dmtp: "DMTP",
  lilicorr: "LiLiCorr",
  eagle3: "EAGLE-3",
};

const LLM_TEXT_ELIGIBLE_ROLES = new Set([
  "llm_dense",
  "llm_moe",
  "llm_dllm",
  "math_prover",
]);

function isBpTextOnlyLlmRow(row: CatalogRow): boolean {
  return row.inf?.is_vlm === false && LLM_TEXT_ELIGIBLE_ROLES.has(row.inf?.role || "");
}

const BP_VISION_INPUT_RE = /vision|vit|\bvl\b|vlm|비전|멀티모달|multimodal|perception|mmproj|오디오|audio/i;
const BP_MTP_TOKEN_RE = /(?<![A-Za-z])MTP(?![A-Za-z])/i;
const BP_MTP_NEGATED_RE =
  /(?:내장\s*)?MTP(?:\s*헤드)?\s*(?:없음|미사용)|(?:no|without)\s+(?:[^.;,()]{0,48}\s+)?(?:built-in\s+|native\s+)?mtp\b/i;

function stripBuiltInMtpCopy(text: string): string {
  if (!text || !BP_MTP_TOKEN_RE.test(text) || BP_MTP_NEGATED_RE.test(text)) return text;
  return text
    .replace(/\s*[+·/]\s*(?:Native\s+|내장\s*)?MTP(?:\s*헤드)?/gi, "")
    .replace(/(?:Native\s+|내장\s*)?MTP\s*[+·/]\s*/gi, "")
    .replace(/\s*(?:및|과|와)\s*(?:Native\s+|내장\s*)?MTP(?:\s*헤드)?/gi, "")
    .replace(/(?<![A-Za-z])(?:Native\s+|내장\s*)?MTP(?:\s*헤드)?(?![A-Za-z])/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.)])/g, "$1")
    .trim();
}

export function resolveRowBlueprintArch(row: CatalogRow, arch: ArchFamily | null): ArchFamily | null {
  if (!arch) return null;
  const mechs = row.arch?.mechanisms || [];
  let resolved: ArchFamily = arch;

  // Non-looped Inkling-2-Small (48L 384E Top-8 +0S MoE, BF16 unembed / MXFP4·FP8 body)
  if (arch.id === "inkling2_looped_moe" && !mechs.includes("looped_depth")) {
    const smallGb = typeof row.orig_gb === "number" && row.orig_gb > 0 ? `${row.orig_gb.toFixed(1)} GB` : "393.5 GB";
    resolved = {
      ...arch,
      name: "Inkling-2-Small · 48L 384E Top-8 Non-Looped MoE",
      attentionBadge: "48L SWA + GQA",
      attnComplexity: "O(L·W) · 48L Physical Backbone",
      summary:
        "물리 48층 전체를 독립 가중치로 구성한 비루프 384E Top-8(+0 공유) MoE(594B-A17B) VLM입니다. Inkling-2-Mini(24L·128E·3× 루프)와 달리 루프 재사용 없이 48물리층(40 SWA + 8 Full GQA · AttnRes)과 384E 전문가로 확장했습니다.",
      kvNote: "40 SWA + 8 Full GQA 하이브리드 어텐션으로 1M 장문 컨텍스트의 KV 메모리 증가를 억제합니다.",
      perfNote:
        `총 594.1B 중 토큰당 17B만 활성화(384E Top-8 · 공유 0개)되며, 출력 헤드(unembed)는 BF16, 전체 본체는 공식 ModelOpt MXFP4/FP8 혼합정밀도(카탈로그 기재 ${smallGb})입니다.`,
      hybridRatio: "48 Physical Layers (Non-Looped 40 SWA + 8 Full GQA · AttnRes)",
      specialModules: ["384E Top-8 Sparse MoE (+0 Shared)", "AttnRes (6L/block)", "BF16 Head / MXFP4·FP8 Body", "Vision Encoder (VLM)"],
      stages: [
        { kind: "input", title: "멀티모달 입력", sub: "1M Context · Vision + Text" },
        { kind: "attn", title: "48L SWA + GQA", sub: "비루프 48물리층 · AttnRes" },
        { kind: "moe", title: "384E Top-8 MoE", sub: "594B 총량 · 17B 활성 · 공유 0개" },
        { kind: "head", title: "BF16 출력 헤드", sub: `카탈로그 ${smallGb} MXFP4/FP8 원본` },
      ],
    };
  }

  // Dense looped Nemotron-Labs Dory2.0-4B & CHiPS variants (dynamic row orig_gb/prec)
  if (arch.id === "nemotron35_mamba2_moe" && !row.inf.is_moe && mechs.includes("looped_depth")) {
    const gbText = typeof row.orig_gb === "number" && row.orig_gb > 0 ? `${row.orig_gb.toFixed(2)} GB` : "8.25 GB";
    const precShort = (row.prec || "BF16").split("(")[0].trim();
    const modelTitle = row.model.replace(/^NVIDIA\s+/i, "");
    resolved = {
      ...arch,
      name: `${modelTitle} · 1~4× Elastic Looped Dense`,
      attentionBadge: "GDN Linear + 1~4× Loop",
      attnComplexity: "O(L) GDN + 1~4× Elastic Recurrence",
      summary:
        "4.1B Dense 백본에 Gated DeltaNet(GDN) 선형 믹서 + Full-Attention과 1~4× 탄력 루프(Elastic Latent Recurrence · 14+24n+14 = 52/76/100/124 통과층)를 결합한 경량 추론 모델입니다.",
      kvNote: "대부분의 층이 고정 크기 상태의 GDN 선형 믹서로 동작해 256K 문맥에서도 KV 캐시 증가가 극도로 작습니다.",
      perfNote:
        `4.1B Dense 가중치(카탈로그 기재 ${precShort} ${gbText}) 전체를 8~12GB VRAM에 상주시키고, 문제 난이도에 따라 1~4× 루프 깊이(52/76/100/124층)를 동적 선택합니다.`,
      hybridRatio: "52 Layers (23 Dense FFN + 29 NoFFN GDN/Attn · 1~4× → 52–124L)",
      specialModules: ["Gated DeltaNet (GDN)", "1~4× Elastic Loop (52–124L)", "Dense 4.1B (0 Routed Experts)"],
      stages: [
        { kind: "input", title: "텍스트 입력", sub: "256K Context · Dense 4.1B" },
        { kind: "mixer", title: "GDN Linear + Full-Attn", sub: "고정 상태 선형 믹서 + 전역 어텐션" },
        { kind: "loop", title: "1~4× 탄력 루프 코어", sub: "14+24n+14 = 52/76/100/124 통과층" },
        { kind: "dense", title: "Dense FFN (23L)", sub: "0 Routed Experts · 풀 VRAM 상주" },
        { kind: "head", title: `로컬 ${precShort} 출력 헤드`, sub: `카탈로그 ${gbText} 단일 GPU 추론` },
      ],
    };
  }

  // Nemotron standard Sparse MoE variant (e.g. Cascade-3-30B-A3B 1_301 — no LatentMoE / NVFP4 / MTP / Vision)
  if (arch.id === "nemotron35_mamba2_moe" && row.inf.is_moe && !mechs.includes("latent_moe")) {
    const precShort = (row.prec || "BF16").split("(")[0].trim();
    const expLabel = row.arch?.experts || "128E Top-6 Sparse MoE";
    const paramLabel = row.inf?.params_b ? `${row.inf.params_b}B` : "31.6B";
    const actLabel = row.inf?.active_b ? `A${row.inf.active_b}B` : "A3B";
    resolved = {
      ...resolved,
      name: `${row.model} · Mamba-2 + Standard Sparse MoE`,
      attentionBadge: "Mamba-2 + GQA",
      attnComplexity: "O(L) Mamba-2 SSM + 선택적 GQA",
      hybridRatio: "52L Mamba-2 SSM + Selective GQA + Standard Sparse MoE",
      summary:
        `Mamba-2 SSM 주력과 소수 GQA 앵커에 표준 Sparse MoE(${paramLabel}-${actLabel})를 결합한 텍스트 전용 판본입니다(상위 Super/Ultra의 LatentMoE·NVFP4·비전·내장 MTP 미사용).`,
      kvNote:
        `다수 Mamba-2 SSM 층이 고정 상태(O(1))로 동작하고 소수 GQA 앵커만 KV 캐시를 사용해 ${paramLabel}(활성 ${actLabel}) 규모에서도 1M 장문맥 메모리 증가를 억제합니다.`,
      perfNote: `표준 Sparse MoE(${expLabel} · 카탈로그 기재 ${precShort})로 동작하며 내장 MTP 헤드 없이 표준 자동회귀 디코딩을 사용합니다.`,
      specialModules: ["Mamba-2 SSM", "Selective GQA", "Standard Sparse MoE (No LatentMoE)", "Text-Only (No Vision)"],
      stages: resolved.stages.map((st) => {
        if (st.kind === "input") {
          return { ...st, title: "텍스트 입력", sub: `1M Context · Text-Only (${paramLabel}-${actLabel})` };
        }
        if (st.kind === "moe") {
          return { ...st, title: "표준 Sparse MoE", sub: `${expLabel} (No LatentMoE)` };
        }
        if (st.kind === "head") {
          return { ...st, title: `${precShort} LM Head`, sub: "표준 자동회귀 출력 (내장 MTP 없음)" };
        }
        return st;
      }),
    };
  }

  // GLM family non-KDA / GQA-only variants (GLM-4.7 1_176 full GQA; GLM-5.3 1_18 MLA+selective DSA; GLM-5.4 1_298 MLA+DSA 2x Loop)
  if (arch.id === "glm53_hybrid_mhc") {
    const hasKda = mechs.includes("kda");
    const hasMla = mechs.includes("mla");
    const hasDsa = mechs.includes("dsa_csa");
    const hasGqa = mechs.includes("gqa");
    const hasLoop = mechs.includes("looped_depth");
    if (hasGqa && !hasMla && !hasKda) {
      const ctxLabel = row.arch?.ctxK ? `${row.arch.ctxK}K` : "198K";
      resolved = {
        ...resolved,
        name: `${row.model} · Full GQA Sparse MoE`,
        attentionBadge: "Full GQA",
        attnComplexity: "O(L²) 전층 Full GQA (No KDA / No MLA)",
        hybridRatio: "92L Full GQA (No KDA / No MLA)",
        specialModules: ["Full GQA (96Q/8KV)", "Sparse MoE", `${ctxLabel} Context`],
        summary: `KDA 선형층이나 MLA/DSA 없이 전층 Full GQA와 Sparse MoE로 구성된 판본입니다(${ctxLabel} 문맥).`,
        kvNote: `전층 표준 GQA KV 캐시(${ctxLabel} 문맥)를 사용하며 선형 상태나 저랭크 MLA 압축은 적용되지 않습니다.`,
        stages: [
          { kind: "input", title: "토큰 입력", sub: `${ctxLabel} Context · GQA Backbone` },
          { kind: "attn", title: "전층 Full GQA", sub: "KDA 선형·MLA/DSA 미사용" },
          { kind: "moe", title: "Sparse MoE", sub: row.arch?.experts || "Sparse MoE" },
          { kind: "head", title: "LM Head + MTP", sub: "표준 출력 헤드" },
        ],
      };
    } else if (hasMla && !hasKda) {
      resolved = {
        ...resolved,
        name: `${row.model} · ${hasLoop ? "MLA+DSA + 2× Loop MoE" : "MLA + Selective DSA MoE"}`,
        attentionBadge: hasLoop ? "MLA + DSA · 2× Loop" : hasDsa ? "MLA + DSA" : "100% MLA",
        attnComplexity: hasDsa
          ? hasLoop
            ? "O(L·k) 전층 MLA + 희소 인덱서 (No KDA)"
            : "O(L·k) MLA 백본 + 선택적 DSA (No KDA)"
          : "O(L²) 전층 MLA (No KDA)",
        hybridRatio: hasLoop
          ? "78L MLA+DSA · 2× Loop Core (No KDA)"
          : "78L MLA + Selective DSA (No KDA)",
        specialModules: hasLoop
          ? ["MLA + DSA", "2× Loop Core (26+28×2+24L)", "mHC", "Native MTP"]
          : ["MLA Backbone + Selective DSA", "mHC", "Native MTP"],
        summary: hasLoop
          ? "KDA 선형층 없이 전층 MLA+DSA 백본과 2× Loop Transformer 코어를 결합한 대형 MoE 판본입니다."
          : "KDA 선형층 없이 MLA 저랭크 백본에 선택적 DSA 희소 인덱서와 mHC 안정화를 적용한 대형 MoE 판본입니다.",
        kvNote: "KDA 선형 상태 없이 MLA 저랭크 잠재 KV와 DSA 희소 인덱서로 장문맥 메모리를 절감합니다.",
        stages: [
          { kind: "input", title: "토큰 입력 + mHC", sub: "1M Agentic SWE Context" },
          {
            kind: "attn",
            title: hasLoop ? "전층 MLA + DSA" : hasDsa ? "MLA + 선택적 DSA" : "전층 MLA",
            sub: "KDA 선형층 미사용",
          },
          ...(hasLoop ? [{ kind: "loop" as const, title: "2× Loop 코어", sub: "26 + 28×2 + 24L 반복 코어" }] : []),
          { kind: "moe", title: "Sparse MoE", sub: row.arch?.experts || "Sparse MoE" },
          { kind: "head", title: "LM Head + MTP/DFlash", sub: "고속 투기적 디코딩" },
        ],
      };
    }
  }

  // Frontier 1M MoE checkpoints (pure MLA, MLA+SWA/Compressed without GQA, or GQA-only without MLA)
  if (arch.id === "frontier_moe_1m" && mechs.length > 0) {
    const hasMla = mechs.includes("mla");
    const hasDsa = mechs.includes("dsa_csa");
    const hasGqa = mechs.includes("gqa");
    const hasSwa = mechs.includes("swa_sinks");
    const hasLatentMoe = mechs.includes("latent_moe");
    const lyrPrefix =
      typeof row.arch?.layers === "number" && row.arch.layers > 0 ? `${row.arch.layers}L ` : "";
    const textOnlyTag = row.inf?.is_vlm === false ? " (Text-Only)" : "";
    if (hasMla && !hasGqa && !hasSwa) {
      resolved = {
        ...resolved,
        attentionBadge: hasDsa ? "MLA + DSA" : "100% MLA",
        attnComplexity: hasDsa ? "O(L·k) Low-Rank MLA + Sparse Indexer" : "O(L²) Low-Rank MLA KV Compression",
        hybridRatio: `${lyrPrefix}${hasDsa ? "MLA + DSA" : "100% MLA"} Sparse MoE${textOnlyTag}`,
        kvNote: hasDsa
          ? "MLA 저랭크 KV 잠재 압축과 희소 인덱서(DSA)를 결합해 초장문 문맥 KV 메모리를 억제합니다."
          : "100% Multi-Head Latent Attention(MLA) 저랭크 잠재 투영으로 GQA/SWA 없이 KV 캐시 크기를 압축합니다.",
        stages: resolved.stages.map((st) =>
          st.kind === "attn"
            ? {
                ...st,
                title: hasDsa ? "MLA + DSA" : "100% MLA",
                sub: hasDsa ? "저랭크 KV 압축 + 희소 인덱서" : "KV 저랭크 압축 (GQA/SWA 미사용)",
              }
            : st,
        ),
      };
    } else if (hasMla && hasSwa && !hasGqa) {
      const isCompressedHybrid = hasLatentMoe && row.id === "1_34";
      resolved = {
        ...resolved,
        attentionBadge: isCompressedHybrid
          ? "MLA+DSA + Compressed"
          : hasDsa
            ? "MLA+DSA + SWA"
            : "MLA + SWA",
        attnComplexity: isCompressedHybrid
          ? "O(L·k) MLA+DSA + 압축 어텐션 (No GQA)"
          : "O(L·k) MLA+DSA + 로컬 SWA (No GQA)",
        hybridRatio: isCompressedHybrid
          ? "43L (37 Compressed + 6 MLA+DSA · Text-Only)"
          : `${lyrPrefix}MLA${hasDsa ? "+DSA" : ""} + Local SWA Sparse MoE${textOnlyTag}`,
        kvNote: isCompressedHybrid
          ? "37층 압축 어텐션(Compressed Attn)과 6층 MLA+DSA를 결합해 GQA 없이 1M 장문맥 KV를 억제합니다."
          : "MLA+DSA 저랭크 희소 어텐션과 로컬 SWA 윈도우를 결합해 GQA 없이 1M 장문맥 KV를 억제합니다.",
        stages: resolved.stages.map((st) =>
          st.kind === "attn"
            ? {
                ...st,
                title: isCompressedHybrid ? "MLA+DSA + 압축 어텐션" : hasDsa ? "MLA+DSA + SWA" : "MLA + SWA",
                sub: isCompressedHybrid ? "37층 압축 + 6층 MLA+DSA (GQA 미사용)" : "저랭크 MLA/DSA + 로컬 SWA (GQA 미사용)",
              }
            : st,
        ),
      };
    } else if (hasGqa && !hasMla && !hasDsa) {
      resolved = {
        ...resolved,
        attentionBadge: hasSwa ? "GQA + SWA" : "Full GQA",
        attnComplexity: hasSwa ? "O(L·W) SWA + O(L²) GQA" : "O(L²) Full GQA",
        hybridRatio: `${lyrPrefix}${hasSwa ? "Local SWA + Global GQA" : "100% Full GQA"} Sparse MoE${textOnlyTag}`,
        kvNote: hasSwa
          ? "로컬 SWA 윈도우와 전역 GQA를 혼합해 장문맥 KV 증가를 제어합니다(MLA/DSA 미사용)."
          : "표준 Full GQA KV 캐시를 사용합니다(MLA/DSA/SWA 미사용).",
        stages: resolved.stages.map((st) =>
          st.kind === "attn"
            ? {
                ...st,
                title: hasSwa ? "GQA + SWA" : "Full GQA",
                sub: hasSwa ? "로컬 윈도우 + 전역 GQA" : "전층 표준 GQA (MLA 미사용)",
              }
            : st,
        ),
      };
    }
  }

  // Math Formal Prover family (GDN+GQA Dense/MoE, GQA-only Dense/MoE, or MLA/MLA+DSA MoE)
  if (arch.id === "math_formal_prover" && mechs.length > 0) {
    const hasMla = mechs.includes("mla");
    const hasDsa = mechs.includes("dsa_csa");
    const hasGqa = mechs.includes("gqa");
    const hasGdn = mechs.includes("gdn");
    const ffnTitle = row.inf.is_moe ? "Prover Sparse MoE" : "Prover Dense FFN";
    const ffnSub = row.arch?.experts || (row.inf.is_moe ? "Sparse MoE" : "Dense Backbone");
    if (hasGdn && hasGqa && !hasMla) {
      resolved = {
        ...resolved,
        attentionBadge: "GDN + GQA Prover",
        attnComplexity: "O(L) GDN 선형 + 전역 GQA · 검증기 루프",
        kvNote: "Gated DeltaNet(GDN) 선형 상태와 소수 Full GQA 앵커를 결합하며 MLA는 사용하지 않습니다.",
        stages: resolved.stages.map((st) => {
          if (st.kind === "attn") return { ...st, title: "GDN 선형 + Full GQA", sub: "선형+GQA 백본 (MLA 미사용)" };
          if (st.kind === "moe") return { ...st, kind: row.inf.is_moe ? "moe" : "dense", title: ffnTitle, sub: ffnSub };
          return st;
        }),
      };
    } else if (hasGqa && !hasMla && !hasGdn) {
      resolved = {
        ...resolved,
        attentionBadge: "GQA Prover / Verifier",
        attnComplexity: "O(L²) Full GQA · 컴파일러 검증기 루프",
        kvNote: "표준 Full GQA 백본 위에서 장문 증명 트리와 Lean 4 / 검증기 피드백을 반복합니다(MLA 미사용).",
        stages: resolved.stages.map((st) => {
          if (st.kind === "attn") return { ...st, title: "Full GQA", sub: "표준 GQA 백본 (MLA 미사용)" };
          if (st.kind === "moe") return { ...st, kind: row.inf.is_moe ? "moe" : "dense", title: ffnTitle, sub: ffnSub };
          return st;
        }),
      };
    } else if (hasMla && !hasGqa) {
      resolved = {
        ...resolved,
        attentionBadge: hasDsa ? "MLA + DSA Prover" : "MLA Prover",
        attnComplexity: hasDsa ? "O(L·k) MLA+DSA · 검증기 루프" : "O(L²) MLA 저랭크 · 검증기 루프",
        stages: resolved.stages.map((st) => {
          if (st.kind === "attn") return { ...st, title: hasDsa ? "Long-CoT MLA + DSA" : "Long-CoT MLA", sub: "저랭크 MLA 백본 (GQA 미사용)" };
          if (st.kind === "moe") return { ...st, title: ffnTitle, sub: ffnSub };
          return st;
        }),
      };
    }
  }

  // DeepSeek V3/V3.2 MLA family rows without DSA (1_174 Kimi-K2.5, 1_175 Kimi-K2.7-Code, 1_177 GLM-4.7-Flash)
  // Note: mla is family-common on deepseek_v32_mla; only dsa_csa is partial (so rows with empty/omitted arch.mechanisms are non-DSA 100% MLA!)
  if (arch.id === "deepseek_v32_mla" && !mechs.includes("dsa_csa")) {
    const expLabel = row.arch?.experts || "Sparse MoE";
    const expMatch = expLabel.match(/(\d+\s*E(?:\s*Top-\d+)?)/i);
    const expShort = expMatch ? expMatch[1].replace(/\s+/g, " ") : "MoE";
    const precShort = (row.prec || "").split("(")[0].trim();
    resolved = {
      ...resolved,
      name: `${row.model} · 100% MLA Sparse MoE`,
      attentionBadge: "100% MLA",
      attnComplexity: "O(L²) 100% MLA 저랭크 압축 (DSA 미사용)",
      hybridRatio: "100% MLA (No DSA)",
      summary: `희소 인덱서(DSA) 없이 전층 100% Multi-Head Latent Attention(MLA) 저랭크 KV 압축과 ${expLabel}를 결합한 판본입니다.`,
      kvNote: "전층 MLA 저랭크 잠재 투영으로 KV 캐시를 ~93% 압축합니다(DSA 희소 인덱서 미사용).",
      specialModules: ["100% MLA KV 압축 (No DSA)", ...(precShort ? [`카탈로그 ${precShort}`] : [])],
      stages: resolved.stages.map((st) => {
        if (st.kind === "attn") return { ...st, title: "100% MLA", sub: "저랭크 KV 압축 (DSA 미사용)" };
        if (st.kind === "moe") return { ...st, title: `Sparse MoE (${expShort})`, sub: expLabel };
        return st;
      }),
    };
  }

  // Compact 2.4B BitNet b1.58 2B4T (1_190) — distinct from 27B/8.84GB ternary family baseline
  if (arch.id === "ternary_dense" && (row.inf.params_b || 0) > 0 && (row.inf.params_b || 0) < 10) {
    const gbText = typeof row.orig_gb === "number" && row.orig_gb > 0 ? `${row.orig_gb.toFixed(2)} GB` : "1.18 GB";
    const ctxText = row.inf?.native_ctx_k ? `${row.inf.native_ctx_k}K` : row.arch?.ctxK ? `${row.arch.ctxK}K` : "4K";
    const lyrText = row.arch?.layers ? `${row.arch.layers}L` : "30L";
    resolved = {
      ...resolved,
      name: `${row.model} · ${row.inf.params_b}B Native 1.58-bit Ternary Dense`,
      attentionBadge: "1.58-bit Ternary GQA",
      attnComplexity: "O(L²) 초경량 3진 GQA (Text-Only)",
      hybridRatio: `${lyrText} 100% Native 1.58-bit Ternary Dense`,
      summary: `가중치를 {-1, 0, +1} 3진으로 네이티브 학습한 ${row.inf.params_b}B 경량 텍스트 전용 Dense 모델입니다(${ctxText} 기본 문맥 · 카탈로그 ${gbText} · 비전/내장 MTP 없음).`,
      kvNote: `${lyrText} GQA 백본(${ctxText} 기본 문맥)으로 초저용량 KV 캐시만 사용해 CPU나 소형 GPU에 즉시 상주합니다.`,
      perfNote: `${row.inf.params_b}B 네이티브 3진 가중치(카탈로그 ${gbText})로 GPU 없는 CPU 환경에서도 고속 추론이 가능합니다.`,
      specialModules: [`네이티브 {-1,0,+1} 3진 가중치 (${row.inf.params_b}B · 카탈로그 ${gbText})`, `${ctxText} 텍스트 전용 (No Vision)`, "CPU / 소형 GPU 초경량 상주"],
      stages: [
        { kind: "input", title: "텍스트 입력", sub: `${ctxText} Context · Text-Only` },
        { kind: "attn", title: "GQA 어텐션", sub: `3진 Q/K/V 투영 (${lyrText})` },
        { kind: "dense", title: "Ternary {-1, 0, +1} ReLU² FFN", sub: `${row.inf.params_b}B Dense (relu2) · 카탈로그 ${gbText}` },
        { kind: "head", title: "LM Head (표준 출력)", sub: "내장 MTP 헤드 없음 (표준 디코딩)" },
      ],
    };
  }

  // When real weights confirm mtpLayers=0 (has_mtp=false), strip built-in MTP from specSupport,
  // recommendedSpec, blueprint title/summary/notes, specialModules, and head stage, naming ONLY actually supported external drafters.
  if (row.inf?.has_mtp === false) {
    const nextSupport = (resolved.specSupport || []).filter((s) => s !== "mtp" && s !== "dmtp");
    const extSpecLabels = nextSupport
      .filter((s) => s !== "none" && s !== "ngram" && Boolean(EXT_SPEC_LABELS[s]))
      .map((s) => EXT_SPEC_LABELS[s]);
    const cleanName = stripBuiltInMtpCopy(resolved.name);
    const cleanSummary = stripBuiltInMtpCopy(resolved.summary);
    const cleanKvNote = stripBuiltInMtpCopy(resolved.kvNote);
    const cleanPerfNote = stripBuiltInMtpCopy(resolved.perfNote);
    const cleanModules = (resolved.specialModules || [])
      .map((m) => {
        if (!BP_MTP_TOKEN_RE.test(m) || BP_MTP_NEGATED_RE.test(m)) return m;
        if (/FP8|I8|MXFP4|NVFP4/i.test(m)) {
          return `${stripBuiltInMtpCopy(m)} (내장 MTP 없음)`.replace(/\s{2,}/g, " ").trim();
        }
        const matchedExt = extSpecLabels.filter((lbl) => m.toLowerCase().includes(lbl.toLowerCase()));
        if (matchedExt.length > 0) {
          return `${matchedExt.join(" / ")} 선택 호환 (내장 MTP 없음)`;
        }
        return "";
      })
      .filter(Boolean);
    const cleanStages = resolved.stages.map((st) => {
      if (st.kind !== "head") return st;
      const stText = `${st.title} ${st.sub || ""}`;
      if (BP_MTP_NEGATED_RE.test(stText) || !BP_MTP_TOKEN_RE.test(stText)) return st;
      if (extSpecLabels.length > 0) {
        return {
          ...st,
          title: "LM Head (내장 MTP 없음)",
          sub: `내장 MTP 없음 · 호환 엔진 시 ${extSpecLabels.join(" / ")} 선택 가능`,
        };
      }
      return {
        ...st,
        title:
          st.title
            .replace(/\s*\+\s*(?:Native\s+)?(?:LiLiCorr\/)?MTP(?:\/DFlash\d?)?/gi, "")
            .replace(/(?<![A-Za-z])(?:Native\s+)?MTP(?![A-Za-z])/gi, "")
            .trim() || "LM Head (표준 출력)",
        sub: "표준 자동회귀 출력 (내장 MTP 없음)",
      };
    });
    resolved = {
      ...resolved,
      name: cleanName,
      summary: cleanSummary,
      kvNote: cleanKvNote,
      perfNote: cleanPerfNote,
      specSupport: nextSupport.length ? nextSupport : ["none"],
      recommendedSpec:
        resolved.recommendedSpec === "mtp" || resolved.recommendedSpec === "dmtp"
          ? "none"
          : resolved.recommendedSpec,
      specialModules: cleanModules,
      stages: cleanStages,
    };
  }

  // Text-only LLM checkpoints (role in LLM_TEXT_ELIGIBLE_ROLES & is_vlm=false) must never inherit Vision/ViT/VL/Multimodal labels
  if (isBpTextOnlyLlmRow(row)) {
    const ctxStr = row.arch?.ctxK
      ? `${row.arch.ctxK}K Context`
      : row.inf?.native_ctx_k
        ? `${row.inf.native_ctx_k}K Context`
        : "";
    const hasVisionInputStage = resolved.stages.some(
      (st) => st.kind === "input" && BP_VISION_INPUT_RE.test(`${st.title} ${st.sub || ""}`),
    );
    const hasVisionModule = (resolved.specialModules || []).some(
      (m) => BP_VISION_INPUT_RE.test(m) && !/no\s+vision|비전\s*없음|비전\s*미사용/i.test(m),
    );
    const hasVisionHybridRatio =
      Boolean(resolved.hybridRatio) &&
      /멀티모달|multimodal|비전|vision|\bvit\b/i.test(resolved.hybridRatio) &&
      !/no\s+vision|비전\s*없음|비전\s*미사용/i.test(resolved.hybridRatio);
    if (hasVisionInputStage || hasVisionModule || hasVisionHybridRatio) {
      const cleanHybridRatio = hasVisionHybridRatio
        ? `${resolved.attentionBadge || "Text-Only"} ${row.inf.is_moe ? "Sparse MoE" : "Dense"} (Text-Only)`
        : resolved.hybridRatio;
      resolved = {
        ...resolved,
        hybridRatio: cleanHybridRatio,
        specialModules: (resolved.specialModules || []).filter(
          (m) => !BP_VISION_INPUT_RE.test(m) || /no\s+vision|비전\s*없음|비전\s*미사용/i.test(m),
        ),
        stages: resolved.stages.map((st) => {
          if (st.kind !== "input" || !BP_VISION_INPUT_RE.test(`${st.title} ${st.sub || ""}`)) return st;
          return {
            ...st,
            title: BP_VISION_INPUT_RE.test(st.title) ? "텍스트 입력" : st.title,
            sub: ctxStr ? `${ctxStr} · 텍스트 전용 (비전 인코더 없음)` : "텍스트 전용 (비전 인코더 없음)",
          };
        }),
      };
    }
  }

  // Vision/Geometry role-specific heads, badges & modules (DINOv3 SSL dense visual features vs SAM 3 segmentation vs 3D geometry/depth)
  if (arch.id === "vision_geo_foundation") {
    const isDinov3 = row.id === "1_260" || /dinov3/i.test(row.model);
    const isSam3 = row.id === "1_259" || /\bsam\s*3\b/i.test(row.model);
    const pLabel = row.inf?.params_b ? `${row.inf.params_b}B` : "";
    if (isDinov3) {
      resolved = {
        ...resolved,
        name: `${row.model} · SSL Dense Feature ViT`,
        attentionBadge: "Gram-Anchored ViT",
        hybridRatio: `${pLabel || "6.7B"} ViT-7B SSL 백본 (Gram Anchoring · 밀집 시각 특징)`,
        specialModules: [
          "17억 이미지 SSL 7B 밀집 특징 백본 (DINOv3)",
          "Gram Anchoring 패치 안정화",
          "1-Pass 피드포워드 특징 추출 (깊이·분할 헤드 별도)",
        ],
        summary: `자기지도 학습(Gram Anchoring) 기반 ${pLabel || "6.7B"} 비전 백본으로, 다운스트림 비전 작업용 밀집 패치·전역 시각 특징을 1-Pass로 추출합니다(깊이·포즈·분할 헤드 미포함).`,
        stages: [
          { kind: "input", title: "단안 이미지 패치 입력", sub: "고해상도 RGB 이미지 → 패치 토큰" },
          { kind: "attn", title: "Gram-Anchored ViT Attn", sub: "자기지도 전역 시각 표현 어텐션" },
          { kind: "dense", title: `ViT Dense FFN (${pLabel || "6.7B"})`, sub: "피드포워드 밀집 시각 특징 백본" },
          { kind: "head", title: "DINOv3 밀집 특징 출력", sub: "자기지도 밀집 패치·전역 시각 특징 (SSL Feature Backbone)" },
        ],
      };
    } else if (isSam3) {
      resolved = {
        ...resolved,
        name: `${row.model} · Open-Vocab Concept Segmentation`,
        attentionBadge: "Concept-Prompted ViT",
        hybridRatio: `${pLabel || "0.86B"} 비전-개념 교차 어텐션 → 오픈어휘 분할·추적 헤드`,
        specialModules: [
          "오픈 어휘 개념 분할 · 비디오 추적 (SAM 3)",
          "텍스트·예시 개념 프롬프트 교차 어텐션",
          "1-Pass 분할 마스크 출력 (깊이·3D 포즈 별도)",
        ],
        summary: "텍스트·예시 개념 프롬프트를 조건으로 이미지와 비디오에서 오픈 어휘 분할 마스크와 객체 추적을 1-Pass로 수행하는 분할 파운데이션 모델입니다.",
        stages: [
          { kind: "input", title: "이미지/비디오 + 개념 프롬프트", sub: "RGB 프레임 · 텍스트/예시 개념 입력" },
          { kind: "attn", title: "비전-개념 교차 어텐션", sub: "시각 특징과 오픈어휘 개념 프롬프트 정렬" },
          { kind: "dense", title: `마스크 디코더 (${pLabel || "0.86B"})`, sub: "피드포워드 분할·비디오 추적 디코딩" },
          { kind: "head", title: "오픈어휘 분할 마스크 출력", sub: "텍스트·예시 개념 프롬프트 기반 분할 마스크 (SAM 3)" },
        ],
      };
    } else {
      resolved = {
        ...resolved,
        name: `${row.model} · 3D Geometry & Depth ViT`,
        attentionBadge: "Multi-View Geometry ViT",
        hybridRatio: `${pLabel ? `${pLabel} ` : ""}피드포워드 ViT 백본 → 3D 기하·깊이·카메라 포즈 헤드`,
        specialModules: [
          "단일 패스 3D 포인트맵 · 깊이 · 카메라 포즈 추정",
          "반복 Bundle Adjustment 없는 피드포워드 기하 추론",
        ],
        summary: "단일 피드포워드 패스로 단안·다뷰 이미지에서 깊이, 카메라 포즈, 3D 포인트맵 등 기하 구조를 직접 추정하는 비전 파운데이션 모델입니다.",
        stages: [
          { kind: "input", title: "단안 / 다뷰 이미지 입력", sub: "RGB 프레임 시퀀스 입력" },
          { kind: "attn", title: "Frame + Global ViT Attn", sub: "교차 프레임·전역 3D 일관성 어텐션" },
          { kind: "dense", title: "DPT / Camera Geometry Head", sub: "피드포워드 밀집 기하 디코딩" },
          { kind: "head", title: "Depth · Pose · 3D 기하", sub: "단일 패스 깊이·카메라 포즈·3D 포인트맵 출력" },
        ],
      };
    }
  }

  // Robotics VLA role-specific heads, badges & modules (Cosmos-Reason2 System 2 physical VLM vs MolmoAct reasoning vs GR00T System 1 continuous action)
  if (arch.id === "robotics_vla") {
    const isCosmosReason = row.id === "1_230" || row.id === "1_321" || /cosmos-reason/i.test(row.model);
    const isMolmoAct = row.id === "1_231" || /molmoact/i.test(row.model);
    const pLabel = row.inf?.params_b ? `${row.inf.params_b}B` : "";
    if (isCosmosReason) {
      resolved = {
        ...resolved,
        name: `${row.model} · Physical Reasoning VLM (System 2)`,
        attentionBadge: "Physical Reasoning VLM (System 2)",
        hybridRatio: `${pLabel || "8B/32B"} Dense 물리·공간 추론 VLM (System 2 · 연속 액션 DiT 별도)`,
        specialModules: [
          "물리 법칙 · 3D 시공간 인과 추론 (Cosmos-Reason2)",
          "고수준 작업 계획 CoT (System 2 VLM)",
          "연속 관절 제어 DiT 미포함 (GR00T 등 System 1과 구분)",
        ],
        summary: `물리 법칙·3D 공간 관계·장기 행동 계획을 추론하는 System 2 물리 VLM(${pLabel || "8B/32B"})입니다. 연속 관절 제어 청크 생성(GR00T System 1)과 구분됩니다.`,
        stages: [
          { kind: "input", title: "다중 카메라·비디오 + 지시", sub: "RGB 프레임 시퀀스 · 물리/공간 질의" },
          { kind: "attn", title: "물리·공간 추론 VLM (System 2)", sub: "3D 충돌·역학·장기 목표 계획 추론" },
          { kind: "dense", title: `Dense VLM FFN${pLabel ? ` (${pLabel})` : ""}`, sub: "System 2 물리 추론 백본 (연속 액션 DiT 별도)" },
          { kind: "head", title: "물리·공간 추론 출력 (System 2)", sub: "물리 CoT · 행동 계획 텍스트/토큰 출력" },
        ],
      };
    } else if (isMolmoAct) {
      resolved = {
        ...resolved,
        name: `${row.model} · Action Reasoning VLM`,
        attentionBadge: "Action Reasoning VLM",
        hybridRatio: `${pLabel || "7.7B"} 비전-언어 행동 추론 백본 → 2D→3D 깊이 기반 궤적 계획`,
        specialModules: [
          "2D→3D 깊이 기반 행동 궤적 추론 (MolmoAct)",
          "공간 그라운딩 · 단계별 행동 계획",
          "GR00T 연속 관절 Flow DiT와 구분",
        ],
        summary: `시각 관측과 언어 지시에서 2D→3D 깊이 기반 행동 궤적과 단계별 작업 계획을 추론하는 행동 추론 VLM(${pLabel || "7.7B"})입니다.`,
        stages: [
          { kind: "input", title: "비전 관측 + 언어 지시", sub: "RGB 관측 · 목표 작업 프롬프트" },
          { kind: "attn", title: "행동 추론 VLM (MolmoAct)", sub: "공간 그라운딩 · 단계별 행동 계획" },
          { kind: "dense", title: `Dense FFN${pLabel ? ` (${pLabel})` : ""}`, sub: "행동 추론 백본 (0 Routed Experts)" },
          { kind: "head", title: "행동 추론 · 궤적 계획 출력", sub: "시각 관측 기반 행동 추론·계획 토큰 출력" },
        ],
      };
    } else {
      resolved = {
        ...resolved,
        specialModules: [
          "휴머노이드 관절 Flow Action Expert (GR00T-N1.6)",
          "System 2 VLM + System 1 연속 제어 청크 디코더",
        ],
      };
    }
  }

  // sibling: Bio Genomics vs Biomolecular Folding role-specific scoping
  if (arch.id === "bio_genomics_struct") {
    const isEvo2 = row.id === "1_291" || /evo\s*2/i.test(row.model);
    const isBoltz2 = row.id === "1_292" || /boltz-2/i.test(row.model);
    const isAlphaGenome = row.id === "1_293" || /alphagenome/i.test(row.model);
    if (isEvo2) {
      resolved = {
        ...resolved,
        name: `${row.model} · StripedHyena-2 1M-bp Genomics`,
        attentionBadge: "StripedHyena-2 (1M bp)",
        hybridRatio: "40B StripedHyena-2 다중 하이브리드 컨볼루션 (1M bp DNA)",
        specialModules: [
          "100만 염기(1M bp) 단일 뉴클레오타이드 해상도 (Evo 2 40B)",
          "StripedHyena-2 장거리 컨볼루션+어텐션 (3D 폴딩 모델과 구분)",
        ],
        summary: "StripedHyena-2 다중 하이브리드 컨볼루션으로 최대 100만 염기(1M bp) 전장 DNA 서열을 단일 뉴클레오타이드 해상도로 모델링하는 유전체 파운데이션 모델입니다.",
        stages: [
          { kind: "input", title: "DNA 1M bp 서열 입력", sub: "단일 뉴클레오타이드 염기 토큰" },
          { kind: "mixer", title: "StripedHyena-2 믹서", sub: "장거리 다중 하이브리드 컨볼루션 + 어텐션" },
          { kind: "dense", title: "Genomics Dense FFN (40B)", sub: "전장 유전체 표현 백본" },
          { kind: "head", title: "유전체 생성 · 변이 효과", sub: "DNA 서열 모델링 · 변이 기능 영향 예측" },
        ],
      };
    } else if (isBoltz2) {
      resolved = {
        ...resolved,
        name: `${row.model} · Pairformer + All-Atom Folding`,
        attentionBadge: "Pairformer + Diffusion",
        hybridRatio: "Pairformer 잔기·원자쌍 어텐션 + 전-원자 3D 확산·친화도 헤드",
        specialModules: [
          "단백질-리간드 3D 복합체 구조 예측 (Boltz-2 MIT)",
          "결합친화도(ΔG) 동시 예측 · 전-원자 확산 (DNA 유전체 모델과 구분)",
        ],
        summary: "Pairformer 쌍 어텐션과 전-원자 3D 확산 모듈을 결합해 단백질-소분자 복합체 3D 좌표와 결합친화도(ΔG)를 동시 예측하는 구조생물학 모델입니다.",
        stages: [
          { kind: "input", title: "단백질·리간드 + MSA 입력", sub: "서열 · 다중서열정렬 · 분자 그래프" },
          { kind: "attn", title: "Pairformer 쌍 어텐션", sub: "잔기·원자 쌍 상호작용 표현" },
          { kind: "dense", title: "전-원자 3D 확산 모듈", sub: "3D 원자 좌표 디노이징" },
          { kind: "head", title: "3D 복합체 · 결합친화도", sub: "PDB/mmCIF 3D 좌표 · ΔG 결합친화도 출력" },
        ],
      };
    } else if (isAlphaGenome) {
      resolved = {
        ...resolved,
        name: `${row.model} · Multimodal Regulatory Genomics`,
        attentionBadge: "1M-bp Regulatory Genomics",
        hybridRatio: "1M bp 장거리 멀티모달 유전체 조절·발현 예측 백본",
        specialModules: [
          "1M bp 멀티모달 유전체 조절·발현 예측 (AlphaGenome)",
          "단일 염기 변이 기능 영향 프로파일 (3D 폴딩 모델과 구분)",
        ],
        summary: "최대 1M bp DNA 서열에서 유전자 발현, 스플라이싱, 염색질 접근성 등 멀티모달 유전체 조절 신호와 변이 효과를 예측하는 유전체 모델입니다.",
        stages: [
          { kind: "input", title: "DNA 1M bp 서열 입력", sub: "장거리 유전체 염기 시퀀스" },
          { kind: "mixer", title: "장거리 유전체 인코더", sub: "1M bp 조절 요소·문맥 통합" },
          { kind: "dense", title: "멀티모달 조절 예측 헤드", sub: "발현·스플라이싱·염색질 트랙 디코딩" },
          { kind: "head", title: "유전체 조절 · 변이 효과", sub: "멀티모달 유전체 기능·변이 프로파일 출력" },
        ],
      };
    }
  }

  // Scope Tab 5 Blueprint output stage for specialized audio_asr_tts variants (ABC score, source separation, companion Talker, V2A/SFX)
  if (arch.id === "audio_asr_tts") {
    const isCompanionTalker = /\btalker\b/i.test(row.model || "") || /필수\s*동반/i.test(row.note || "");
    const isAbcScore = /\bABC\b|악보|심볼릭/i.test(`${row.model || ""} ${row.sub || ""} ${row.note || ""}`);
    const isAudioSep = row.inf?.role === "audio_sep" || /음원\s*분리|source\s*separation|sam-audio/i.test(`${row.model || ""} ${row.sub || ""} ${row.note || ""}`);
    const isSfxFoley = row.inf?.role === "audio_sfx";
    if (isAbcScore) {
      resolved = {
        ...resolved,
        stages: resolved.stages.map((st) =>
          st.kind === "head"
            ? { ...st, title: "ABC 심볼릭 악보 출력", sub: "풀송 심볼릭 악보 표기 생성 (보코더 파형 아님)" }
            : st,
        ),
      };
    } else if (isAudioSep) {
      resolved = {
        ...resolved,
        stages: resolved.stages.map((st) =>
          st.kind === "head"
            ? { ...st, title: "분리된 타깃 음원 출력", sub: "텍스트·영상·구간 조건부 음원 분리 (Stem Separation)" }
            : st,
        ),
      };
    } else if (isCompanionTalker) {
      resolved = {
        ...resolved,
        stages: resolved.stages.map((st) =>
          st.kind === "head"
            ? { ...st, title: "동반 Talker 음성 파형", sub: "본체 S2S 모델 연계 저지연 음성 코덱 출력" }
            : st,
        ),
      };
    } else if (isSfxFoley) {
      resolved = {
        ...resolved,
        stages: resolved.stages.map((st) =>
          st.kind === "head"
            ? { ...st, title: "효과음 · Foley 파형 출력", sub: "영상·텍스트 조건부 V2A/SFX 오디오 생성" }
            : st,
        ),
      };
    }
  }

  // Universal Dense <-> MoE stage consistency guard across ALL 356 playable rows
  if (!row.inf.is_moe && resolved.stages.some((st) => st.kind === "moe")) {
    const pLabel = row.inf?.params_b ? `${row.inf.params_b}B` : "Dense";
    resolved = {
      ...resolved,
      specialModules: (resolved.specialModules || []).filter(
        (m) => !/\bMoE\b|ExpertCache|24B-A2B|35B-A3B|Sparse\s+MoE/i.test(m),
      ),
      stages: resolved.stages.map((st) => {
        if (st.kind !== "moe") return st;
        if (arch.id === "diffusion_llm_block") {
          return { ...st, kind: "dense", title: "Denoise Dense FFN", sub: `${pLabel} Dense 백본 (0 Routed Experts)` };
        }
        if (arch.id === "liquid_lfm_hybrid") {
          return { ...st, kind: "dense", title: "Edge Dense FFN", sub: `${pLabel} Dense 백본 (0 Routed Experts)` };
        }
        if (arch.id === "gui_cua_agent") {
          return { ...st, kind: "dense", title: "CUA Dense 플래너 백본", sub: `${pLabel} Dense VLM (0 Routed Experts)` };
        }
        return {
          ...st,
          kind: "dense",
          title: st.title.replace(/Sparse\s+MoE|MoE\s*\/?\s*/gi, "").trim() || "Dense FFN",
          sub: `${pLabel} Dense 백본 (0 Routed Experts)`,
        };
      }),
    };
  } else if (
    row.inf.is_moe &&
    (arch.id === "dit_image_mmdit" || arch.id === "dit_video_3d") &&
    resolved.stages.some((st) => st.kind === "dense")
  ) {
    const pLabel = row.inf?.params_b ? `${row.inf.params_b}B` : "MoE";
    const aLabel = row.inf?.active_b ? `A${row.inf.active_b}B` : "";
    const sizeTag = aLabel ? `${pLabel}-${aLabel}` : pLabel;
    resolved = {
      ...resolved,
      stages: resolved.stages.map((st) => {
        if (st.kind !== "dense") return st;
        if (arch.id === "dit_video_3d") {
          return {
            ...st,
            kind: "moe",
            title: `Video MoE DiT (${sizeTag})`,
            sub: "희소 전문가 디노이저 · BlockSwap / FP8·GGUF",
          };
        }
        return {
          ...st,
          kind: "moe",
          title: `MoE Flow Denoiser (${sizeTag})`,
          sub: "희소 전문가 디노이저 · SageAttn / TeaCache",
        };
      }),
    };
  }

  // Non-MLA checkpoints must NEVER inherit FlashMLA as recommended or compatible attention backend!
  const MLA_COMMON_FAMILIES = new Set([
    "deepseek_v4_mla_dsa",
    "deepseek_v32_mla",
    "kimi_k31_kda_latent",
    "ling_ring_hybrid_moe",
  ]);
  const rowHasMla = MLA_COMMON_FAMILIES.has(arch.id) || mechs.includes("mla");
  if (!rowHasMla && (resolved.recommendedAttn === "flashmla" || resolved.attnKernels?.includes("flashmla"))) {
    const filteredKernels = (resolved.attnKernels || []).filter((k) => k !== "flashmla");
    const fallbackAttn =
      resolved.recommendedAttn === "flashmla"
        ? (["fa4", "fa3", "fa2", "flashinfer"] as const).find((k) => filteredKernels.includes(k)) || "auto"
        : resolved.recommendedAttn;
    resolved = {
      ...resolved,
      attnKernels: filteredKernels.length ? filteredKernels : ["auto"],
      recommendedAttn: fallbackAttn,
    };
  }

  return resolved;
}

export function buildBlueprintLayout(arch: ArchFamily | null): BlueprintLayout | null {
  if (!arch || !arch.stages || !arch.stages.length) return null;
  const stages = arch.stages;
  const boxW = 196;
  const gap = 28;
  const padX = 20;
  const padY = 24;

  const wrapped = stages.map((st) => {
    const titleLines = wrapSvgLines(st.title, 23, 2);
    const subLines = wrapSvgLines(st.sub || "", 26, 3);
    return { st, titleLines, subLines };
  });

  const maxTitleLines = Math.max(1, ...wrapped.map((w) => w.titleLines.length));
  const maxSubLines = Math.max(1, ...wrapped.map((w) => w.subLines.length));
  const boxH = 34 + maxTitleLines * 15 + 6 + maxSubLines * 15 + 10;

  const totalW = padX * 2 + stages.length * boxW + (stages.length - 1) * gap;
  const hasLoop = stages.some((s) => s.kind === "loop");
  const totalH = padY * 2 + boxH + (hasLoop ? 34 : 12);

  const nodes: BlueprintNodeLayout[] = wrapped.map(({ st, titleLines, subLines }, idx) => {
    const basePal = STAGE_COLORS[st.kind] || STAGE_COLORS.head;
    let palette = basePal;
    let loopLabel: string | undefined;
    if (st.kind === "loop") {
      const m = `${st.title} ${st.sub || ""}`.match(/(\d+)\s*[×x]|×\s*(\d+)|(\d+)\s*(?:회|times?)/i);
      const count = m ? m[1] || m[2] || m[3] : null;
      palette = { ...basePal, badge: count ? `${count}× LOOP` : "LOOP" };
      loopLabel = count ? `×${count} Loop Recurrence` : "Loop Recurrence";
    }
    return {
      idx,
      x: padX + idx * (boxW + gap),
      y: padY,
      w: boxW,
      h: boxH,
      stage: st,
      palette,
      titleShort: st.title,
      titleLines,
      subLine1: subLines[0] || "",
      subLine2: subLines[1] || "",
      subLines,
      hasArrow: idx < stages.length - 1,
      isLoop: st.kind === "loop",
      loopLabel,
    };
  });

  return { totalW, totalH, gap, nodes };
}

export function stageImpactExplain(
  stage: ArchStage,
  arch: ArchFamily,
  locale: Locale = "ko",
): { heading: string; body: string } {
  // Ground speculative/drafter guidance strictly in this resolved row's actual specSupport!
  const activeSpecLabels = (arch.specSupport || [])
    .filter((s) => s !== "none" && s !== "ngram")
    .map((s) => (s === "mtp" ? "Native MTP" : EXT_SPEC_LABELS[s] || ""))
    .filter(Boolean);
  const specList = activeSpecLabels.join(" / ");
  const hasBuiltInMtp = (arch.specSupport || []).includes("mtp");
  const subText = (stage.sub || "").trim();
  const isNegatedHead = BP_MTP_NEGATED_RE.test(`${stage.title} ${subText}`);

  if (locale === "en") {
    switch (stage.kind) {
      case "memory":
        return {
          heading: "Memory & Offload Impact",
          body: `${stage.title} performs O(1) sparse row lookups per token, so placing it in host RAM or NVMe Direct I/O incurs a much gentler bandwidth penalty than dense weights.`,
        };
      case "mixer":
        if (arch.id === "rwkv7_linear_rnn") {
          return {
            heading: "Constant O(1) Matrix State (KV = 0)",
            body: `${stage.title} maintains a fixed-size recurrent matrix state with zero KV cache growth as context scales to 1M+ tokens.`,
          };
        }
        return {
          heading: "KV Cache & Prefill Impact",
          body: `Linear/SSM recurrent mixers (${stage.title}) maintain fixed-size state as context grows, achieving O(L) prefill and ultra-low KV footprint.`,
        };
      case "attn":
        if (arch.id === "rag_encoder") {
          return {
            heading: "Single-Pass Encoder Attention",
            body: `${stage.title} runs single-pass attention across the input chunk (${arch.attnComplexity} · ${arch.attentionBadge}; no autoregressive decode KV cache — batch size and prefill compute govern throughput).`,
          };
        }
        if (arch.id === "dit_image_mmdit" || arch.id === "dit_video_3d" || arch.id === "gen_3d_ovoxel_sdf" || arch.id === "world_model_interactive") {
          return {
            heading: "Spatial / Spatio-Temporal DiT Attention",
            body: `${stage.title} computes cross-modal and spatial/temporal patch attention (${arch.attnComplexity} · ${arch.attentionBadge}; no autoregressive decode KV cache — latent resolution, frame/step count, and activation peaks govern VRAM).`,
          };
        }
        if (arch.id === "vision_geo_foundation") {
          return {
            heading: "Feed-Forward Vision Attention",
            body: `${stage.title} executes single forward-pass visual/multi-view attention (${arch.attnComplexity} · ${arch.attentionBadge}; no autoregressive decode KV cache — input resolution and view count govern VRAM peak).`,
          };
        }
        if (arch.id === "diffusion_llm_block") {
          return {
            heading: "Prefix-Causal + Bidirectional Block Attention",
            body: `${stage.title} combines committed-prefix reuse with bidirectional denoising inside each active block (${arch.attnComplexity} · ${arch.attentionBadge}).`,
          };
        }
        if (arch.id === "bio_genomics_struct") {
          return {
            heading: "Pairformer / Structure Attention",
            body: `${stage.title} models sequence and pairwise residue/atomic interactions (${arch.attnComplexity} · ${arch.attentionBadge}; sequence/MSA length governs activation memory rather than LLM decode KV cache).`,
          };
        }
        if (arch.id === "robotics_vla") {
          return {
            heading: "Multimodal Physical / Spatial Attention",
            body: `${stage.title} fuses multi-view camera frames and language instructions (${arch.attnComplexity} · ${arch.attentionBadge}; view count and control-loop latency govern memory/speed).`,
          };
        }
        if (arch.id === "audio_asr_tts" || arch.id === "audio_omni") {
          return {
            heading: "Audio / Speech Sequence Attention",
            body: `${stage.title} aligns audio frames and text/speech tokens (${arch.attnComplexity} · ${arch.attentionBadge}; clip duration and codec frame rate govern memory and RTF).`,
          };
        }
        return {
          heading: "Attention & Long-Range Recall",
          body: `${stage.title} governs long-context recall and KV cache growth (${arch.attnComplexity} · ${arch.attentionBadge}).`,
        };
      case "loop":
        return {
          heading: "Recurrent Depth Amplification",
          body: "Reuses physical weights across recurrent loop passes to gain deeper effective reasoning depth while keeping disk/VRAM compact. Pin the loop core in VRAM first.",
        };
      case "moe": {
        if (arch.id === "dit_image_mmdit" || arch.id === "dit_video_3d") {
          return {
            heading: "Sparse MoE DiT Denoiser",
            body: `${subText ? `${subText} — ` : ""}Only a sparse subset of expert parameters activates per patch/step. Combine FP8/GGUF quantization with ComfyUI BlockSwap and sequential text-encoder offload to fit consumer VRAM.`,
          };
        }
        const availEngs = (
          [
            ["strata", "Strata"],
            ["basalt", "Basalt"],
            ["maya", "Maya"],
            ["ik_llama", "ik_llama"],
          ] as const
        ).filter(([id]) => (arch.reachableCustomEngines ?? arch.customEngines ?? []).includes(id));
        const hasEc = availEngs.some(([id]) => id === "strata" || id === "basalt" || id === "maya");
        const names = availEngs.map(([, label]) => label);
        return {
          heading: "MoE Routing & Offload Core",
          body:
            names.length > 0 && hasEc
              ? `With a small active-to-total parameter ratio, keeping hot experts in VRAM ExpertCache while offloading cold experts to RAM (${names.join(" / ")}) works well.`
              : names.length > 0
                ? `With a small active-to-total parameter ratio, offloading cold experts to host RAM (${names.join(" / ")}) keeps VRAM usage compact.`
                : "Only a sparse subset of parameters activates per token. Check compatible engines in tab ④ for full-VRAM quantization or host-RAM offload.",
        };
      }
      case "dense":
        return {
          heading: "Dense Compute Block",
          body: specList
            ? `All parameters activate every token. Full VRAM residency delivers peak efficiency; pairing appropriate quantization (native format, FP8/EXL3/Q4) with supported speculative options (${specList}) can improve decode throughput in compatible engines.`
            : "All parameters activate every token. Full VRAM residency and appropriate quantization (native format, FP8/EXL3/Q4, etc.) are the primary levers for memory-bandwidth efficiency.",
        };
      case "head": {
        // Never label non-autoregressive encoders, diffusion/flow LLMs, VAE image/video decoders,
        // single-pass vision/3D/bio/audio/robotics heads as "Standard Autoregressive" or claim decode KV tuning!
        if (arch.id === "rag_encoder") {
          return {
            heading: "Pooling / Scoring Output (1-Pass)",
            body: `${subText ? `${subText} — ` : ""}Single-pass encoder output producing dense embeddings or relevance scores (no autoregressive token decode or decode KV cache; batch prefill throughput governs speed).`,
          };
        }
        if (arch.id === "diffusion_llm_block") {
          return {
            heading: "Parallel Block Denoising Output",
            body: `${subText ? `${subText} — ` : ""}Non-autoregressive parallel block unmasking / flow-refinement output. Denoising steps, block size, and committed-prefix reuse govern throughput.`,
          };
        }
        if (arch.id === "dit_image_mmdit") {
          return {
            heading: "VAE Image Decode Output",
            body: `${subText ? `${subText} — ` : ""}Decodes denoised latents into RGB images via VAE (no autoregressive KV cache; output resolution and tiled VAE govern VRAM peak).`,
          };
        }
        if (arch.id === "dit_video_3d") {
          return {
            heading: "3D VAE Video Decode Output",
            body: `${subText ? `${subText} — ` : ""}Reconstructs spatiotemporal latents into video frames via 3D VAE (no autoregressive KV cache; resolution, frame count, and tiled 3D VAE govern VRAM peak).`,
          };
        }
        if (arch.id === "vision_geo_foundation") {
          const headText = `${stage.title} ${subText}`;
          if (/dinov3|ssl|밀집\s*특징|feature\s*backbone/i.test(headText)) {
            return {
              heading: "Self-Supervised Dense Feature Backbone (1-Pass)",
              body: `${subText ? `${subText} — ` : ""}Single forward-pass ViT backbone outputting Gram-anchored dense patch and global visual features for downstream vision tasks (no autoregressive decode or KV cache).`,
            };
          }
          if (/sam\s*3|분할\s*마스크|segmentation/i.test(headText)) {
            return {
              heading: "Open-Vocabulary Segmentation Head (1-Pass)",
              body: `${subText ? `${subText} — ` : ""}Single forward-pass head predicting prompt-conditioned segmentation masks directly (no autoregressive decode or KV cache).`,
            };
          }
          return {
            heading: "Single-Pass Vision / Geometry Head",
            body: `${subText ? `${subText} — ` : ""}Single forward-pass head predicting depth, camera pose, or 3D geometry directly (no autoregressive decode or KV cache).`,
          };
        }
        if (arch.id === "gen_3d_ovoxel_sdf") {
          return {
            heading: "3D Asset / Mesh Output",
            body: `${subText ? `${subText} — ` : ""}Reconstructs 3D geometry, PBR textures, or 3DGS assets from latent representations (no autoregressive text KV cache).`,
          };
        }
        if (arch.id === "world_model_interactive") {
          return {
            heading: "Interactive Frame Stream Output",
            body: `${subText ? `${subText} — ` : ""}Generates continuous action-conditioned visual frames in real time via causal 3D DiT + VAE (not standard text AR KV decoding).`,
          };
        }
        if (arch.id === "bio_genomics_struct") {
          const headText = `${stage.title} ${subText} ${arch.name}`;
          if (/유전체|변이|dna|genomic|evo\s*2|alphagenome/i.test(headText) && !/boltz|3d\s*복합체|친화도/i.test(headText)) {
            return {
              heading: "Genomics & Variant Effect Head",
              body: `${subText ? `${subText} — ` : ""}Models long-range DNA sequences and predicts regulatory or variant functional effects directly (no autoregressive text KV cache; distinct from 3D folding models).`,
            };
          }
          return {
            heading: "3D Structure & Binding Affinity Head",
            body: `${subText ? `${subText} — ` : ""}Predicts biomolecular 3D coordinates and binding affinity (ΔG) directly (no autoregressive text KV cache).`,
          };
        }
        if (arch.id === "audio_asr_tts" || arch.id === "audio_omni") {
          const headText = `${stage.title} ${subText}`;
          if (/abc|심볼릭|악보|symbolic/i.test(headText)) {
            return {
              heading: "ABC Symbolic Music Score Output",
              body: `${subText ? `${subText} — ` : ""}Outputs full-song symbolic music notation in ABC format (not speech transcription or neural vocoder waveform reconstruction).`,
            };
          }
          if (/음원\s*분리|stem\s*separation|분리된\s*타깃/i.test(headText)) {
            return {
              heading: "Audio Source Separation Output",
              body: `${subText ? `${subText} — ` : ""}Isolates target audio stems and residuals conditioned on text, visual, or time-span prompts (source separation, distinct from ASR transcription or generative TTS/SFX).`,
            };
          }
          if (/talker|동반/i.test(headText)) {
            return {
              heading: "Companion Talker Speech Output",
              body: `${subText ? `${subText} — ` : ""}Companion low-latency speech-codec Talker decoder paired with its base S2S model (requires base S2S model; not a standalone ASR/S2S system).`,
            };
          }
          if (/효과음|foley|v2a|sfx/i.test(headText)) {
            return {
              heading: "SFX / V2A Foley Audio Output",
              body: `${subText ? `${subText} — ` : ""}Synthesizes video- or text-conditioned sound effects and Foley audio (distinct from ASR transcription or bidirectional S2S dialogue).`,
            };
          }
          return {
            heading: "Audio / Speech Output Stage",
            body: `${subText ? `${subText} — ` : ""}Produces speech transcripts or reconstructs audio waveforms via neural vocoder/codec (no dedicated speculative drafter configured in this preset).`,
          };
        }
        if (arch.id === "robotics_vla") {
          const headText = `${stage.title} ${subText}`;
          if (/system\s*2|물리·공간\s*추론/i.test(headText)) {
            return {
              heading: "Physical & Spatial Reasoning Output (System 2 VLM)",
              body: `${subText ? `${subText} — ` : ""}Outputs physical chain-of-thought and high-level task plans from multimodal visual inputs (System 2 reasoning VLM, distinct from System 1 continuous joint-action DiT).`,
            };
          }
          if (/행동\s*추론|궤적\s*계획|action\s*reason/i.test(headText)) {
            return {
              heading: "Action Reasoning & Planning Output",
              body: `${subText ? `${subText} — ` : ""}Outputs grounded action reasoning and trajectory plans from visual observations (not standard text-only AR decoding).`,
            };
          }
          return {
            heading: "Continuous Control Action Head",
            body: `${subText ? `${subText} — ` : ""}Outputs continuous robot control action chunks from multimodal observations (not standard text-only AR decoding).`,
          };
        }
        if (arch.id === "rwkv7_linear_rnn") {
          return {
            heading: "Constant-RAM Autoregressive Output (KV = 0)",
            body: `${subText ? `${subText} — ` : ""}Autoregressive token output backed by fixed-size WKV-7 recurrent matrix state with zero KV cache growth. Weight quantization and memory bandwidth govern decode speed.`,
          };
        }
        return {
          heading: specList ? "Output & Speculative Decoding" : "Output Stage (Standard Autoregressive)",
          body: !specList
            ? `${subText ? `${subText} — ` : ""}Standard autoregressive output path with no dedicated speculative option enabled in this preset. Quantization and KV cache tuning govern decode speed.`
            : !hasBuiltInMtp || isNegatedHead
              ? `${subText ? `${subText} — ` : ""}No built-in MTP head; compatible engine configurations allow selecting ${specList} (actual speedup varies by engine and workload).`
              : `${subText ? `${subText} — ` : ""}Pairing supported speculative options (${specList}) with a compatible engine can alleviate the memory-bandwidth decode bottleneck.`,
        };
      }
      default:
        return {
          heading: "Input Pipeline",
          body: `${stage.sub} — For VLM/multimodal models, the vision encoder (mmproj) typically requires an extra ~1–3 GB resident in VRAM.`,
        };
    }
  }

  switch (stage.kind) {
    case "memory":
      return {
        heading: "메모리/오프로드 영향",
        body: `${stage.title}는 토큰당 극소수 행만 O(1) 조회하므로 호스트 RAM이나 NVMe Direct I/O에 배치해도 대역폭 병목이 훨씬 완만합니다.`,
      };
    case "mixer":
      if (arch.id === "rwkv7_linear_rnn") {
        return {
          heading: "고정 O(1) 행렬 상태 (KV 캐시 0)",
          body: `${stage.title} 단계가 문맥 길이에 무관한 고정 크기 재귀 행렬 상태만 유지해 KV 캐시 증가(0 GB) 없이 일정한 디코드 속도를 유지합니다.`,
        };
      }
      return {
        heading: "KV 캐시 & 프리필 영향",
        body: `선형/SSM 재귀 믹서(${stage.title})는 컨텍스트가 길어져도 고정 크기 상태만 유지해 O(L) 프리필과 초저 KV 캐시를 달성합니다.`,
      };
    case "attn":
      if (arch.id === "rag_encoder") {
        return {
          heading: "단일 패스 인코더 어텐션",
          body: `${stage.title} 단계가 입력 청크 전체를 1-Pass로 인코딩합니다(자기회귀 디코드 KV 캐시 없음 · 배치 크기와 프리필 연산량이 처리량을 좌우).`,
        };
      }
      if (arch.id === "dit_image_mmdit" || arch.id === "dit_video_3d" || arch.id === "gen_3d_ovoxel_sdf" || arch.id === "world_model_interactive") {
        return {
          heading: "공간·시공간 DiT 어텐션",
          body: `${stage.title} 단계가 조건 입력과 잠재 패치 간 공간/시공간 어텐션을 수행합니다(LLM 디코드 KV 캐시가 아니라 해상도·프레임/스텝 수와 활성 텐서 피크 VRAM이 핵심).`,
        };
      }
      if (arch.id === "vision_geo_foundation") {
        return {
          heading: "피드포워드 비전 어텐션",
          body: `${stage.title} 단계가 단일 전방 패스로 시각·다뷰 특징을 결합합니다(자기회귀 디코드 KV 캐시 없음 · 입력 해상도와 뷰 수가 VRAM 피크를 좌우).`,
        };
      }
      if (arch.id === "diffusion_llm_block") {
        return {
          heading: "프리픽스 인과 + 블록 양방향 어텐션",
          body: `${stage.title} 단계가 확정 프리픽스 재사용과 활성 블록 내 양방향 디노이징을 결합합니다(${arch.attnComplexity} · ${arch.attentionBadge}).`,
        };
      }
      if (arch.id === "bio_genomics_struct") {
        return {
          heading: "바이오 구조 · 페어포머 어텐션",
          body: `${stage.title} 단계가 서열과 잔기/원자 쌍 상호작용을 모델링합니다(LLM 디코드 KV 캐시와 달리 서열 길이와 MSA 조건이 활성 메모리를 좌우).`,
        };
      }
      if (arch.id === "robotics_vla") {
        return {
          heading: "멀티모달 물리 · 공간 어텐션",
          body: `${stage.title} 단계가 다뷰 시각 관측과 언어 지시를 통합합니다(다뷰 프레임 토큰과 제어 루프 지연 시간이 메모리·속도의 핵심).`,
        };
      }
      if (arch.id === "audio_asr_tts" || arch.id === "audio_omni") {
        return {
          heading: "음성 · 오디오 시퀀스 어텐션",
          body: `${stage.title} 단계가 오디오 프레임과 텍스트·음성 토큰을 정렬합니다(오디오 길이와 코덱 프레임 레이트가 메모리와 RTF를 좌우).`,
        };
      }
      return {
        heading: "어텐션 & 문맥 회상",
        body: `${stage.title} 단계가 장거리 문맥 회상과 KV 캐시 크기를 결정합니다. (${arch.kvNote})`,
      };
    case "loop": {
      const isElastic4 = /1~4|1-4|elastic|4×|×4/i.test(`${stage.title} ${stage.sub || ""}`);
      return {
        heading: "순환 깊이 증폭",
        body: isElastic4
          ? "입력 14층·반복 코어 24층·출력 14층 구조에서 물리 가중치를 1~4회 탄력 반복(Elastic Recurrence)해 컴팩트한 용량으로 추론 깊이를 동적 확장합니다. 루프 코어를 VRAM에 최우선 상주하세요."
          : `${stage.title}(${stage.sub}) 구간에서 물리 가중치를 반복 재사용해 디스크/VRAM 용량은 컴팩트하게 유지하면서 유효 추론 깊이를 증폭합니다. 루프 코어를 VRAM에 최우선 상주하세요.`,
      };
    }
    case "moe": {
      if (arch.id === "dit_image_mmdit" || arch.id === "dit_video_3d") {
        return {
          heading: "희소 MoE DiT 디노이저",
          body: `${subText ? `${subText} — ` : ""}전체 파라미터 중 일부 전문가만 스텝/패치마다 활성화되는 희소 MoE 디노이저입니다. FP8/GGUF 양자화와 ComfyUI BlockSwap·텍스트 인코더 순차 오프로드로 소비자 GPU VRAM에 맞출 수 있습니다.`,
        };
      }
      const availEngs = (
        [
          ["strata", "Strata"],
          ["basalt", "Basalt"],
          ["maya", "Maya"],
          ["ik_llama", "ik_llama"],
        ] as const
      ).filter(([id]) => (arch.reachableCustomEngines ?? arch.customEngines ?? []).includes(id));
      const hasEc = availEngs.some(([id]) => id === "strata" || id === "basalt" || id === "maya");
      const names = availEngs.map(([, label]) => label);
      return {
        heading: "MoE 라우팅 & 오프로드 핵심",
        body:
          names.length > 0 && hasEc
            ? `전체 파라미터 대비 활성 파라미터 비율이 작아, 핫(Hot) 전문가를 VRAM ExpertCache에 두고 나머지를 RAM 오프로드하는 ${names.join("/")} 방식에 유리합니다.`
            : names.length > 0
              ? `전체 파라미터 대비 활성 파라미터 비율이 작아, 콜드 전문가를 RAM으로 오프로드하는 ${names.join("/")} 방식에 유리합니다.`
              : "전체 파라미터 대비 활성 파라미터 비율이 작아 매 토큰 일부 전문가만 활성화됩니다. ④ 탭의 호환 엔진에서 풀 VRAM 양자화 또는 RAM 오프로드 구성을 확인하세요.",
      };
    }
    case "dense":
      return {
        heading: "밀집 연산 블록",
        body: specList
          ? `모든 파라미터가 매 토큰 활성화됩니다. 풀 VRAM 상주 시 최고 효율이며, 적합한 양자화(원본 포맷·FP8/EXL3/Q4 등)와 지원 가속 옵션(${specList}) 조합을 호환 엔진에서 활용할 수 있습니다.`
          : "모든 파라미터가 매 토큰 활성화됩니다. 풀 VRAM 상주와 적합한 양자화(원본 포맷·FP8/EXL3/Q4 등) 선택이 메모리 대역폭 효율의 핵심입니다.",
      };
    case "head": {
      if (arch.id === "rag_encoder") {
        return {
          heading: "임베딩 · 리랭킹 풀링 출력 (1-Pass)",
          body: `${subText ? `${subText} — ` : ""}단일 전방 패스로 밀집 벡터나 관련도 점수를 산출하는 인코더 출력 단계입니다(자기회귀 디코딩·디코드 KV 캐시 없음 · 배치 크기와 프리필 처리량이 핵심).`,
        };
      }
      if (arch.id === "diffusion_llm_block") {
        return {
          heading: "병렬 블록 디노이징 출력",
          body: `${subText ? `${subText} — ` : ""}토큰을 하나씩 생성하는 표준 자기회귀가 아니라 블록 단위로 병렬 언마스크·정제(Diffusion/Flow)하는 출력 단계입니다. 스텝 수·블록 크기·확정 프리픽스 재사용이 속도를 좌우합니다.`,
        };
      }
      if (arch.id === "dit_image_mmdit") {
        return {
          heading: "VAE 이미지 복원 출력",
          body: `${subText ? `${subText} — ` : ""}디노이징된 잠재 표현을 고해상도 이미지로 복원하는 VAE 디코드 단계입니다(AR KV 캐시 없음 · 출력 해상도와 Tiled VAE 설정이 VRAM 피크를 좌우).`,
        };
      }
      if (arch.id === "dit_video_3d") {
        return {
          heading: "3D VAE 영상 복원 출력",
          body: `${subText ? `${subText} — ` : ""}시공간 잠재 텐서를 영상 프레임으로 복원하는 3D VAE 디코드 단계입니다(AR KV 캐시 없음 · 해상도·프레임 수·Tiled 3D VAE 설정이 VRAM 피크를 좌우).`,
        };
      }
      if (arch.id === "vision_geo_foundation") {
        const headText = `${stage.title} ${subText}`;
        if (/dinov3|ssl|밀집\s*특징|feature\s*backbone/i.test(headText)) {
          return {
            heading: "자기지도 밀집 시각 특징 출력 (1-Pass)",
            body: `${subText ? `${subText} — ` : ""}단일 전방 패스로 다운스트림 비전 작업용 밀집 패치·전역 시각 특징(Gram-anchored SSL Features)을 추출하는 백본 출력 단계입니다(자기회귀 디코딩·KV 캐시 없음).`,
          };
        }
        if (/sam\s*3|분할\s*마스크|segmentation/i.test(headText)) {
          return {
            heading: "오픈어휘 분할 마스크 출력 (1-Pass)",
            body: `${subText ? `${subText} — ` : ""}단일 전방 패스로 텍스트·예시 개념 프롬프트에 대응하는 분할 마스크를 직접 예측하는 출력 단계입니다(자기회귀 디코딩·KV 캐시 없음).`,
          };
        }
        return {
          heading: "단일 패스 비전 · 기하 출력",
          body: `${subText ? `${subText} — ` : ""}단일 전방 패스로 깊이·카메라 포즈·3D 기하를 직접 예측하는 출력 단계입니다(자기회귀 디코딩·KV 캐시 없음).`,
        };
      }
      if (arch.id === "gen_3d_ovoxel_sdf") {
        return {
          heading: "3D 메시 · 에셋 복원 출력",
          body: `${subText ? `${subText} — ` : ""}잠재 표현에서 3D 형상·PBR 텍스처·3DGS 에셋을 복원하는 출력 단계입니다(텍스트 자기회귀 KV 캐시 없음).`,
        };
      }
      if (arch.id === "world_model_interactive") {
        return {
          heading: "실시간 인터랙티브 프레임 출력",
          body: `${subText ? `${subText} — ` : ""}액션 조건에 따라 인과 3D DiT + VAE로 연속 프레임을 생성하는 스트리밍 출력 단계입니다(표준 텍스트 AR KV 디코딩과 다름).`,
        };
      }
      if (arch.id === "bio_genomics_struct") {
        const headText = `${stage.title} ${subText} ${arch.name}`;
        if (/유전체|변이|dna|genomic|evo\s*2|alphagenome/i.test(headText) && !/boltz|3d\s*복합체|친화도/i.test(headText)) {
          return {
            heading: "유전체 서열 · 변이 효과 예측 출력",
            body: `${subText ? `${subText} — ` : ""}장거리 DNA 서열 모델링 및 유전체 조절·변이 기능 영향을 직접 예측하는 출력 단계입니다(텍스트 자기회귀 KV 캐시 없음 · 3D 분자 폴딩 모델과 구분).`,
          };
        }
        return {
          heading: "3D 복합체 · 결합친화도 예측 출력",
          body: `${subText ? `${subText} — ` : ""}단백질·리간드 3D 좌표와 결합친화도(ΔG)를 직접 예측하는 출력 단계입니다(텍스트 자기회귀 KV 캐시 없음).`,
        };
      }
      if (arch.id === "audio_asr_tts" || arch.id === "audio_omni") {
        const headText = `${stage.title} ${subText}`;
        if (/abc|심볼릭|악보|symbolic/i.test(headText)) {
          return {
            heading: "ABC 심볼릭 악보 출력",
            body: `${subText ? `${subText} — ` : ""}음성 전사나 신경망 보코더 파형 복원이 아니라, 텍스트·스타일 조건에서 풀송 ABC 표기법 심볼릭 악보를 생성하는 출력 단계입니다.`,
          };
        }
        if (/음원\s*분리|stem\s*separation|분리된\s*타깃/i.test(headText)) {
          return {
            heading: "조건부 음원 분리 출력",
            body: `${subText ? `${subText} — ` : ""}텍스트·영상·시간 구간 조건에 따라 혼합 오디오에서 타깃 음원과 잔여 성분을 분리하는 출력 단계입니다(음성 전사나 생성형 TTS/SFX와 구분).`,
          };
        }
        if (/talker|동반/i.test(headText)) {
          return {
            heading: "동반 Talker 음성 출력",
            body: `${subText ? `${subText} — ` : ""}본체 S2S 모델과 연계해 저지연 음성 코덱·파형을 생성하는 필수 동반 Talker 디코더 단계입니다(단독 양방향 ASR/S2S 시스템 아님).`,
          };
        }
        if (/효과음|foley|v2a|sfx/i.test(headText)) {
          return {
            heading: "효과음 · V2A/Foley 오디오 출력",
            body: `${subText ? `${subText} — ` : ""}영상·텍스트 조건에 맞춰 효과음·Foley 오디오를 생성하는 출력 단계입니다(음성 전사나 양방향 S2S 대화와 구분).`,
          };
        }
        return {
          heading: "음성 · 오디오 파형 출력",
          body: `${subText ? `${subText} — ` : ""}음성 전사 텍스트를 출력하거나 신경망 보코더·코덱으로 오디오 파형을 복원하는 단계입니다(이 프리셋에 설정된 전용 투기적 드래프터 옵션 없음).`,
        };
      }
      if (arch.id === "robotics_vla") {
        const headText = `${stage.title} ${subText}`;
        if (/system\s*2|물리·공간\s*추론/i.test(headText)) {
          return {
            heading: "물리 · 공간 추론 출력 (System 2 VLM)",
            body: `${subText ? `${subText} — ` : ""}멀티모달 시각 입력에서 물리 법칙 추론(CoT)과 고수준 작업 계획을 출력하는 System 2 추론 VLM 단계입니다(System 1 연속 관절 제어 DiT와 구분).`,
          };
        }
        if (/행동\s*추론|궤적\s*계획|action\s*reason/i.test(headText)) {
          return {
            heading: "행동 추론 · 궤적 계획 출력",
            body: `${subText ? `${subText} — ` : ""}시각 관측을 바탕으로 단계별 행동 추론과 궤적 계획 토큰을 출력하는 단계입니다(표준 텍스트 전용 AR 디코딩과 다름).`,
          };
        }
        return {
          heading: "연속 제어 액션 청크 출력",
          body: `${subText ? `${subText} — ` : ""}멀티모달 관측에서 로봇 연속 제어 액션 청크를 출력하는 단계입니다(표준 텍스트 전용 AR 디코딩과 다름).`,
        };
      }
      if (arch.id === "rwkv7_linear_rnn") {
        return {
          heading: "고정 상태 출력 단계 (KV 캐시 0)",
          body: `${subText ? `${subText} — ` : ""}고정 크기 WKV-7 재귀 행렬 상태로 토큰을 생성하는 선형 RNN 출력 단계입니다(KV 캐시 증가 없음 · KV 튜닝 대신 가중치 양자화와 메모리 대역폭이 디코딩 속도를 좌우).`,
        };
      }
      return {
        heading: specList ? "출력 & 투기적 디코딩" : "표준 출력 단계",
        body: !specList
          ? `${subText ? `${subText} — ` : ""}이 워크벤치 프리셋에 활성화된 전용 투기적 디코딩 옵션이 없는 표준 자동회귀 출력 단계입니다. 양자화와 KV 캐시 최적화가 디코딩 속도를 좌우합니다.`
          : !hasBuiltInMtp || isNegatedHead
            ? `${subText ? `${subText} — ` : ""}내장 MTP 헤드는 없으며, 호환 엔진 구성에서 ${specList} 옵션을 선택할 수 있습니다(실제 가속 효과는 엔진·작업에 따라 다름).`
            : `${subText ? `${subText} — ` : ""}지원 가속 옵션(${specList})을 호환 엔진과 결합하면 메모리 대역폭 병목(Decode)을 완화할 수 있습니다.`,
      };
    }
    default:
      return {
        heading: "입력 파이프라인",
        body: `${stage.sub} — VLM/멀티모달 모델의 경우 비전 인코더(mmproj) 약 1~3GB가 VRAM에 추가 상주합니다.`,
      };
  }
}
