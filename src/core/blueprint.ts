/* SVG Architecture Blueprint Pure Geometry & Stage Explanations (Zero HTML strings) */
import type { ArchFamily, ArchStage } from "./types";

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
  subLine1: string;
  subLine2: string;
  hasArrow: boolean;
  isLoop: boolean;
}

export interface BlueprintLayout {
  totalW: number;
  totalH: number;
  gap: number;
  nodes: BlueprintNodeLayout[];
}

export function buildBlueprintLayout(arch: ArchFamily | null): BlueprintLayout | null {
  if (!arch || !arch.stages || !arch.stages.length) return null;
  const stages = arch.stages;
  const boxW = 168;
  const boxH = 88;
  const gap = 30;
  const padX = 20;
  const padY = 26;
  const totalW = padX * 2 + stages.length * boxW + (stages.length - 1) * gap;
  const hasLoop = stages.some((s) => s.kind === "loop");
  const totalH = padY * 2 + boxH + (hasLoop ? 34 : 14);

  const nodes: BlueprintNodeLayout[] = stages.map((st, idx) => {
    const subStr = String(st.sub || "");
    const subLine1 = subStr.length > 26 ? subStr.slice(0, 26) : subStr;
    const subLine2 = subStr.length > 26 ? subStr.slice(26, 52) + (subStr.length > 52 ? "…" : "") : "";
    return {
      idx,
      x: padX + idx * (boxW + gap),
      y: padY,
      w: boxW,
      h: boxH,
      stage: st,
      palette: STAGE_COLORS[st.kind] || STAGE_COLORS.head,
      titleShort: st.title.slice(0, 19),
      subLine1,
      subLine2,
      hasArrow: idx < stages.length - 1,
      isLoop: st.kind === "loop",
    };
  });

  return { totalW, totalH, gap, nodes };
}

export function stageImpactExplain(stage: ArchStage, arch: ArchFamily): { heading: string; body: string } {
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
