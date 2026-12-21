/* SVG Architecture Blueprint Pure Geometry & Stage Explanations (Zero HTML strings) */
import type { ArchFamily, ArchStage, Locale } from "./types";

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

/** Word-boundary line wrapper for SVG text blocks (never mid-word slices short English/Korean titles) */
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

  for (const tok of tokens) {
    const candidate = cur ? `${cur} ${tok}` : tok;
    if (strUnits(candidate) <= maxUnits) {
      cur = candidate;
      continue;
    }
    if (cur) {
      lines.push(cur);
      if (lines.length >= maxLines) {
        return lines;
      }
      cur = tok;
    } else {
      // Single overlong token: break cleanly on slash or hyphen if possible
      const splitIdx = Math.max(tok.lastIndexOf("/", Math.floor(maxUnits)), tok.lastIndexOf("-", Math.floor(maxUnits)));
      if (splitIdx > 2 && splitIdx < tok.length - 1) {
        lines.push(tok.slice(0, splitIdx + 1));
        cur = tok.slice(splitIdx + 1);
      } else {
        lines.push(tok);
        cur = "";
      }
      if (lines.length >= maxLines) {
        return lines;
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
  // Ensure the final line never overflows wildly
  if (lines.length === maxLines && strUnits(lines[maxLines - 1]) > maxUnits + 4) {
    let s = lines[maxLines - 1];
    while (s.length > 4 && strUnits(s + "…") > maxUnits + 2) s = s.slice(0, -1);
    lines[maxLines - 1] = `${s.trimEnd()}…`;
  }
  return lines;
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
    const subLines = wrapSvgLines(st.sub || "", 26, 2);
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
  if (locale === "en") {
    switch (stage.kind) {
      case "memory":
        return {
          heading: "Memory & Offload Impact",
          body: `${stage.title} performs O(1) sparse row lookups per token, so placing it in host RAM or NVMe Direct I/O incurs a much gentler bandwidth penalty than dense weights.`,
        };
      case "mixer":
        return {
          heading: "KV Cache & Prefill Impact",
          body: `Linear/SSM recurrent mixers (${stage.title}) maintain fixed-size state as context grows, achieving O(L) prefill and ultra-low KV footprint.`,
        };
      case "attn":
        return {
          heading: "Attention & Long-Range Recall",
          body: `${stage.title} governs long-context recall and KV cache growth (${arch.attnComplexity} · ${arch.attentionBadge}).`,
        };
      case "loop":
        return {
          heading: "Recurrent Depth Amplification",
          body: "Reuses physical weights across recurrent loop passes to gain deeper effective reasoning depth while keeping disk/VRAM compact. Pin the loop core in VRAM first.",
        };
      case "moe":
        return {
          heading: "MoE Routing & Offload Core",
          body: "With a small active-to-total parameter ratio, keeping hot experts in VRAM ExpertCache while offloading cold experts to RAM (Strata / Basalt / Maya / ik_llama) works exceptionally well.",
        };
      case "dense":
        return {
          heading: "Dense Compute Block",
          body: "All parameters activate every token. Full VRAM residency delivers peak efficiency; pairing NVFP4/FP8/EXL3/Q4 quantization with block drafting (DFlash2/DSpine) yields major speedups.",
        };
      case "head":
        return {
          heading: "Output & Speculative Decoding",
          body: `${stage.sub} enables 1.4–3.0× decode speedups past the memory-bandwidth ceiling when paired with compatible drafters.`,
        };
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
      return {
        heading: "KV 캐시 & 프리필 영향",
        body: `선형/SSM 재귀 믹서(${stage.title})는 컨텍스트가 길어져도 고정 크기 상태만 유지해 O(L) 프리필과 초저 KV 캐시를 달성합니다.`,
      };
    case "attn":
      return {
        heading: "어텐션 & 문맥 회상",
        body: `${stage.title} 단계가 장거리 문맥 회상과 KV 캐시 크기를 결정합니다. (${arch.kvNote})`,
      };
    case "loop":
      return {
        heading: "순환 깊이 증폭",
        body: "물리 가중치를 3회 반복 재사용해 디스크/VRAM 용량은 컴팩트하게 유지하면서 48층 깊이의 추론력을 확보합니다. 루프 코어를 VRAM에 최우선 상주하세요.",
      };
    case "moe":
      return {
        heading: "MoE 라우팅 & 오프로드 핵심",
        body: "전체 파라미터 대비 활성 파라미터 비율이 작아, 핫(Hot) 전문가를 VRAM ExpertCache에 두고 나머지를 RAM 오프로드하는 Strata/Basalt/Maya/ik_llama 방식에 최적입니다.",
      };
    case "dense":
      return {
        heading: "밀집 연산 블록",
        body: "모든 파라미터가 매 토큰 활성화됩니다. 풀 VRAM 상주 시 최고 효율이며, NVFP4/FP8/EXL3/Q4 양자화와 블록 드래프팅(DFlash2/DSpine) 조합 효과가 큽니다.",
      };
    case "head":
      return {
        heading: "출력 & 투기적 디코딩",
        body: `${stage.sub} 경로를 통해 메모리 대역폭 병목(Decode)을 1.4~3.0×까지 돌파할 수 있습니다.`,
      };
    default:
      return {
        heading: "입력 파이프라인",
        body: `${stage.sub} — VLM/멀티모달 모델의 경우 비전 인코더(mmproj) 약 1~3GB가 VRAM에 추가 상주합니다.`,
      };
  }
}
