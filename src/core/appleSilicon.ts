/* Apple Silicon (M1–M5) Detailed Chip, Core-Bin, RAM & Clustering Spec + OS Helper (Pure TS, 100% Click-Based) */
import type {
  HwRooflineProfile,
  HwSpec,
  Locale,
  MacChipId,
  MacClusterLink,
  MacGen,
  MacTier,
  OsId,
} from "./types";

export interface MacChipSpec {
  id: MacChipId;
  gen: MacGen;
  tier: MacTier;
  label: string;
  shortLabel: string;
  cpuCores: string;
  gpuCores: number;
  memBw: number; // GB/s unified memory bandwidth
  fp16Tf: number; // effective FP16 / Neural-accelerated prefill TFLOPS
  neuralAccel: boolean; // M5 GPU Neural Accelerators
  ramOptions: number[]; // per-node valid unified RAM sizes (GB)
  defaultRam: number;
  maxLink: "tb4" | "tb5_rdma";
  nvmeBw: number;
  noteKo: string;
  noteEn: string;
}

export interface MacClusterLinkSpec {
  id: MacClusterLink;
  labelKo: string;
  labelEn: string;
  shortKo: string;
  shortEn: string;
  bwLabel: string;
  requiresTb5: boolean;
  backendKo: string;
  backendEn: string;
  tpEff: Record<number, number>;
}

export const MAC_GENS: { id: MacGen; label: string; era: string; noteKo: string; noteEn: string }[] = [
  { id: "m1", label: "M1", era: "2020–22", noteKo: "TB3/4 · 최대 128G (Ultra)", noteEn: "TB3/4 · up to 128G (Ultra)" },
  { id: "m2", label: "M2", era: "2022–23", noteKo: "TB3/4 · 최대 192G (Ultra)", noteEn: "TB3/4 · up to 192G (Ultra)" },
  { id: "m3", label: "M3", era: "2023–25", noteKo: "Ultra만 TB5 · 최대 512G", noteEn: "TB5 on Ultra · up to 512G" },
  { id: "m4", label: "M4", era: "2024–25", noteKo: "Pro/Max TB5 · 최대 128G", noteEn: "Pro/Max TB5 · up to 128G" },
  { id: "m5", label: "M5", era: "2025–26", noteKo: "GPU Neural Accel · Ultra 1.2TB/s", noteEn: "GPU Neural Accel · Ultra 1.2TB/s" },
];

export const MAC_CHIPS: MacChipSpec[] = [
  // M1
  {
    id: "m1_base",
    gen: "m1",
    tier: "base",
    label: "M1 (8c GPU · 68 GB/s)",
    shortLabel: "M1 8c",
    cpuCores: "8c CPU",
    gpuCores: 8,
    memBw: 68,
    fp16Tf: 2.6,
    neuralAccel: false,
    ramOptions: [8, 16],
    defaultRam: 16,
    maxLink: "tb4",
    nvmeBw: 3.0,
    noteKo: "소형 3B~8B Q4 입문용 (68 GB/s)",
    noteEn: "Entry 3B–8B Q4 models (68 GB/s)",
  },
  {
    id: "m1_pro",
    gen: "m1",
    tier: "pro",
    label: "M1 Pro (14–16c GPU · 200 GB/s)",
    shortLabel: "M1 Pro 16c",
    cpuCores: "8–10c CPU",
    gpuCores: 16,
    memBw: 200,
    fp16Tf: 5.2,
    neuralAccel: false,
    ramOptions: [16, 32],
    defaultRam: 32,
    maxLink: "tb4",
    nvmeBw: 5.0,
    noteKo: "32G 기준 14B~27B Q4 쾌적",
    noteEn: "14B–27B Q4 comfortable on 32G",
  },
  {
    id: "m1_max",
    gen: "m1",
    tier: "max",
    label: "M1 Max (24–32c GPU · 400 GB/s)",
    shortLabel: "M1 Max 32c",
    cpuCores: "10c CPU",
    gpuCores: 32,
    memBw: 400,
    fp16Tf: 10.4,
    neuralAccel: false,
    ramOptions: [32, 64],
    defaultRam: 64,
    maxLink: "tb4",
    nvmeBw: 5.5,
    noteKo: "가성비 중고 64G/400GB/s 로컬 LLM 인기기",
    noteEn: "Popular value 64G/400GB/s local LLM Mac",
  },
  {
    id: "m1_ultra",
    gen: "m1",
    tier: "ultra",
    label: "M1 Ultra (48–64c GPU · 800 GB/s)",
    shortLabel: "M1 Ultra 64c",
    cpuCores: "20c CPU",
    gpuCores: 64,
    memBw: 800,
    fp16Tf: 21,
    neuralAccel: false,
    ramOptions: [64, 128],
    defaultRam: 128,
    maxLink: "tb4",
    nvmeBw: 6.0,
    noteKo: "128G + 800 GB/s · 70B~120B Q4/MoE 고속 디코드",
    noteEn: "128G + 800 GB/s · fast 70B–120B Q4/MoE decode",
  },
  // M2
  {
    id: "m2_base",
    gen: "m2",
    tier: "base",
    label: "M2 (8–10c GPU · 102 GB/s)",
    shortLabel: "M2 10c",
    cpuCores: "8c CPU",
    gpuCores: 10,
    memBw: 102,
    fp16Tf: 3.6,
    neuralAccel: false,
    ramOptions: [8, 16, 24],
    defaultRam: 24,
    maxLink: "tb4",
    nvmeBw: 3.2,
    noteKo: "24G 옵션으로 14B~24B Q4 구동 가능",
    noteEn: "24G tier fits 14B–24B Q4",
  },
  {
    id: "m2_pro",
    gen: "m2",
    tier: "pro",
    label: "M2 Pro (16–19c GPU · 200 GB/s)",
    shortLabel: "M2 Pro 19c",
    cpuCores: "10–12c CPU",
    gpuCores: 19,
    memBw: 200,
    fp16Tf: 6.8,
    neuralAccel: false,
    ramOptions: [16, 32],
    defaultRam: 32,
    maxLink: "tb4",
    nvmeBw: 5.5,
    noteKo: "200 GB/s · 32G 기준 27B~35B MoE 무난",
    noteEn: "200 GB/s · 27B–35B MoE on 32G",
  },
  {
    id: "m2_max",
    gen: "m2",
    tier: "max",
    label: "M2 Max (30–38c GPU · 400 GB/s)",
    shortLabel: "M2 Max 38c",
    cpuCores: "12c CPU",
    gpuCores: 38,
    memBw: 400,
    fp16Tf: 13.6,
    neuralAccel: false,
    ramOptions: [32, 64, 96],
    defaultRam: 96,
    maxLink: "tb4",
    nvmeBw: 6.0,
    noteKo: "96G + 400 GB/s · 대형 MoE/70B 상주 가능",
    noteEn: "96G + 400 GB/s · fits large MoE / 70B",
  },
  {
    id: "m2_ultra",
    gen: "m2",
    tier: "ultra",
    label: "M2 Ultra (60–76c GPU · 800 GB/s)",
    shortLabel: "M2 Ultra 76c",
    cpuCores: "24c CPU",
    gpuCores: 76,
    memBw: 800,
    fp16Tf: 27.2,
    neuralAccel: false,
    ramOptions: [64, 128, 192],
    defaultRam: 192,
    maxLink: "tb4",
    nvmeBw: 6.5,
    noteKo: "192G + 800 GB/s · Mac Studio 대표 대용량기",
    noteEn: "192G + 800 GB/s · classic high-RAM Mac Studio",
  },
  // M3
  {
    id: "m3_base",
    gen: "m3",
    tier: "base",
    label: "M3 (8–10c GPU · 100 GB/s)",
    shortLabel: "M3 10c",
    cpuCores: "8c CPU",
    gpuCores: 10,
    memBw: 100,
    fp16Tf: 4.1,
    neuralAccel: false,
    ramOptions: [8, 16, 24],
    defaultRam: 24,
    maxLink: "tb4",
    nvmeBw: 3.5,
    noteKo: "Dynamic Caching 도입 · 24G 기준 중형 모델",
    noteEn: "Dynamic Caching · mid-size models on 24G",
  },
  {
    id: "m3_pro",
    gen: "m3",
    tier: "pro",
    label: "M3 Pro (14–18c GPU · 150 GB/s)",
    shortLabel: "M3 Pro 18c",
    cpuCores: "11–12c CPU",
    gpuCores: 18,
    memBw: 150,
    fp16Tf: 7.4,
    neuralAccel: false,
    ramOptions: [18, 36],
    defaultRam: 36,
    maxLink: "tb4",
    nvmeBw: 5.5,
    noteKo: "주의: M2 Pro(200GB/s) 대비 메모리 버스 축소(150 GB/s)",
    noteEn: "Note: narrower 150 GB/s bus than M2 Pro (200 GB/s)",
  },
  {
    id: "m3_max_30",
    gen: "m3",
    tier: "max",
    label: "M3 Max 30c GPU (커트 · 300 GB/s)",
    shortLabel: "M3 Max 30c",
    cpuCores: "14c CPU",
    gpuCores: 30,
    memBw: 300,
    fp16Tf: 12.3,
    neuralAccel: false,
    ramOptions: [36, 96],
    defaultRam: 36,
    maxLink: "tb4",
    nvmeBw: 6.5,
    noteKo: "30코어 비닝 버전은 300 GB/s (40코어 풀칩 400 GB/s 대비 75%)",
    noteEn: "Binned 30c GPU runs at 300 GB/s (vs 400 GB/s on 40c)",
  },
  {
    id: "m3_max_40",
    gen: "m3",
    tier: "max",
    label: "M3 Max 40c GPU (풀칩 · 400 GB/s)",
    shortLabel: "M3 Max 40c",
    cpuCores: "16c CPU",
    gpuCores: 40,
    memBw: 400,
    fp16Tf: 16.4,
    neuralAccel: false,
    ramOptions: [48, 64, 128],
    defaultRam: 128,
    maxLink: "tb4",
    nvmeBw: 6.5,
    noteKo: "128G + 400 GB/s · 랩톱 폼팩터 대형 MoE 기준선",
    noteEn: "128G + 400 GB/s · laptop large-MoE baseline",
  },
  {
    id: "m3_ultra_60",
    gen: "m3",
    tier: "ultra",
    label: "M3 Ultra 60c GPU (커트 · 819 GB/s · TB5)",
    shortLabel: "M3 Ultra 60c",
    cpuCores: "28c CPU",
    gpuCores: 60,
    memBw: 819,
    fp16Tf: 44,
    neuralAccel: false,
    ramOptions: [96, 256],
    defaultRam: 256,
    maxLink: "tb5_rdma",
    nvmeBw: 7.5,
    noteKo: "Thunderbolt 5 RDMA 지원 · 256G/819GB/s",
    noteEn: "Thunderbolt 5 RDMA · 256G at 819 GB/s",
  },
  {
    id: "m3_ultra_80",
    gen: "m3",
    tier: "ultra",
    label: "M3 Ultra 80c GPU (풀칩 · 819 GB/s · TB5)",
    shortLabel: "M3 Ultra 80c",
    cpuCores: "32c CPU",
    gpuCores: 80,
    memBw: 819,
    fp16Tf: 58,
    neuralAccel: false,
    ramOptions: [96, 256, 512],
    defaultRam: 512,
    maxLink: "tb5_rdma",
    nvmeBw: 7.5,
    noteKo: "단일 512G 초대형 MoE 상주 + TB5 RDMA 클러스터 지원",
    noteEn: "512G single-node frontier MoE + TB5 RDMA cluster",
  },
  // M4
  {
    id: "m4_base",
    gen: "m4",
    tier: "base",
    label: "M4 (10c GPU · 120 GB/s)",
    shortLabel: "M4 10c",
    cpuCores: "10c CPU",
    gpuCores: 10,
    memBw: 120,
    fp16Tf: 4.6,
    neuralAccel: false,
    ramOptions: [16, 24, 32],
    defaultRam: 24,
    maxLink: "tb4",
    nvmeBw: 4.5,
    noteKo: "Mac mini M4 24G/32G · 120 GB/s (TB4)",
    noteEn: "Mac mini M4 24G/32G · 120 GB/s (TB4)",
  },
  {
    id: "m4_pro",
    gen: "m4",
    tier: "pro",
    label: "M4 Pro (16–20c GPU · 273 GB/s · TB5)",
    shortLabel: "M4 Pro 20c",
    cpuCores: "12–14c CPU",
    gpuCores: 20,
    memBw: 273,
    fp16Tf: 16,
    neuralAccel: false,
    ramOptions: [24, 48, 64],
    defaultRam: 48,
    maxLink: "tb5_rdma",
    nvmeBw: 6.5,
    noteKo: "273 GB/s + TB5 RDMA · 48G/64G 가성비 클러스터 후보",
    noteEn: "273 GB/s + TB5 RDMA · value 48G/64G cluster node",
  },
  {
    id: "m4_max_32",
    gen: "m4",
    tier: "max",
    label: "M4 Max 32c GPU (커트 · 410 GB/s · TB5)",
    shortLabel: "M4 Max 32c",
    cpuCores: "14c CPU",
    gpuCores: 32,
    memBw: 410,
    fp16Tf: 26,
    neuralAccel: false,
    ramOptions: [36],
    defaultRam: 36,
    maxLink: "tb5_rdma",
    nvmeBw: 7.0,
    noteKo: "32코어 비닝은 36G / 410 GB/s (풀칩 546 GB/s 대비 75%)",
    noteEn: "Binned 32c GPU is 36G / 410 GB/s (vs 546 GB/s on 40c)",
  },
  {
    id: "m4_max_40",
    gen: "m4",
    tier: "max",
    label: "M4 Max 40c GPU (풀칩 · 546 GB/s · TB5)",
    shortLabel: "M4 Max 40c",
    cpuCores: "16c CPU",
    gpuCores: 40,
    memBw: 546,
    fp16Tf: 36,
    neuralAccel: false,
    ramOptions: [48, 64, 128],
    defaultRam: 128,
    maxLink: "tb5_rdma",
    nvmeBw: 7.0,
    noteKo: "546 GB/s + 128G + TB5 RDMA · 2025–26 표준 Mac Studio/MBP",
    noteEn: "546 GB/s + 128G + TB5 RDMA · standard high-bw Mac",
  },
  // M5
  {
    id: "m5_base",
    gen: "m5",
    tier: "base",
    label: "M5 (10c GPU+NA · 153 GB/s)",
    shortLabel: "M5 10c",
    cpuCores: "10c CPU",
    gpuCores: 10,
    memBw: 153,
    fp16Tf: 24,
    neuralAccel: true,
    ramOptions: [16, 24, 32],
    defaultRam: 24,
    maxLink: "tb4",
    nvmeBw: 5.5,
    noteKo: "전 GPU 코어 Neural Accelerator 탑재 → 프리필 대폭 가속 (153 GB/s)",
    noteEn: "GPU Neural Accelerators boost prefill significantly (153 GB/s)",
  },
  {
    id: "m5_pro",
    gen: "m5",
    tier: "pro",
    label: "M5 Pro (16–20c GPU+NA · 307 GB/s · TB5)",
    shortLabel: "M5 Pro 20c",
    cpuCores: "15–18c CPU",
    gpuCores: 20,
    memBw: 307,
    fp16Tf: 44,
    neuralAccel: true,
    ramOptions: [24, 48, 64],
    defaultRam: 48,
    maxLink: "tb5_rdma",
    nvmeBw: 7.0,
    noteKo: "307 GB/s + Neural Accelerator + TB5 RDMA",
    noteEn: "307 GB/s + Neural Accelerators + TB5 RDMA",
  },
  {
    id: "m5_max_32",
    gen: "m5",
    tier: "max",
    label: "M5 Max 32c GPU+NA (커트 · 460 GB/s · TB5)",
    shortLabel: "M5 Max 32c",
    cpuCores: "18c CPU",
    gpuCores: 32,
    memBw: 460,
    fp16Tf: 72,
    neuralAccel: true,
    ramOptions: [36, 48, 64],
    defaultRam: 48,
    maxLink: "tb5_rdma",
    nvmeBw: 7.5,
    noteKo: "32코어 비닝 460 GB/s + Neural Accelerator + TB5 RDMA",
    noteEn: "Binned 32c at 460 GB/s + Neural Accelerators + TB5 RDMA",
  },
  {
    id: "m5_max_40",
    gen: "m5",
    tier: "max",
    label: "M5 Max 40c GPU+NA (풀칩 · 614 GB/s · TB5)",
    shortLabel: "M5 Max 40c",
    cpuCores: "18c CPU",
    gpuCores: 40,
    memBw: 614,
    fp16Tf: 96,
    neuralAccel: true,
    ramOptions: [48, 64, 128],
    defaultRam: 128,
    maxLink: "tb5_rdma",
    nvmeBw: 7.5,
    noteKo: "614 GB/s + 128G + Neural Accelerator · 단일·클러스터 모두 최상급",
    noteEn: "614 GB/s + 128G + Neural Accelerators · top-tier laptop/studio",
  },
  {
    id: "m5_ultra_64",
    gen: "m5",
    tier: "ultra",
    label: "M5 Ultra 64c GPU+NA (커트 · 920 GB/s · TB5)",
    shortLabel: "M5 Ultra 64c",
    cpuCores: "30c CPU",
    gpuCores: 64,
    memBw: 920,
    fp16Tf: 150,
    neuralAccel: true,
    ramOptions: [96, 256],
    defaultRam: 256,
    maxLink: "tb5_rdma",
    nvmeBw: 8.0,
    noteKo: "920 GB/s + 256G + Neural Accelerator + TB5 RDMA",
    noteEn: "920 GB/s + 256G + Neural Accelerators + TB5 RDMA",
  },
  {
    id: "m5_ultra_80",
    gen: "m5",
    tier: "ultra",
    label: "M5 Ultra 80c GPU+NA (풀칩 · 1,228 GB/s · TB5)",
    shortLabel: "M5 Ultra 80c",
    cpuCores: "36c CPU",
    gpuCores: 80,
    memBw: 1228,
    fp16Tf: 195,
    neuralAccel: true,
    ramOptions: [96, 256, 512],
    defaultRam: 512,
    maxLink: "tb5_rdma",
    nvmeBw: 8.0,
    noteKo: "1.2 TB/s 통합대역폭 + 512G · Apple Silicon 최정점 (2~4노드 TB5 시 1~2TB)",
    noteEn: "1.2 TB/s unified bandwidth + 512G · Apple Silicon flagship",
  },
];

export const MAC_CHIP_BY_ID: Record<MacChipId, MacChipSpec> = Object.fromEntries(
  MAC_CHIPS.map((c) => [c.id, c]),
) as Record<MacChipId, MacChipSpec>;

export const MAC_CLUSTER_LINKS: MacClusterLinkSpec[] = [
  {
    id: "single",
    labelKo: "단독 1대 (로컬 UMA)",
    labelEn: "Single Node (Local UMA)",
    shortKo: "단독",
    shortEn: "Single",
    bwLabel: "내부 통합버스",
    requiresTb5: false,
    backendKo: "mlx-lm / llama.cpp Metal",
    backendEn: "mlx-lm / llama.cpp Metal",
    tpEff: { 1: 1.0, 2: 1.0, 3: 1.0, 4: 1.0, 8: 1.0 },
  },
  {
    id: "tb5_rdma",
    labelKo: "Thunderbolt 5 RDMA (80–120 Gbps · JACCL)",
    labelEn: "Thunderbolt 5 RDMA (80–120 Gbps · JACCL)",
    shortKo: "TB5 RDMA",
    shortEn: "TB5 RDMA",
    bwLabel: "80–120 Gbps RDMA",
    requiresTb5: true,
    backendKo: "mlx.launch --backend jaccl / exo RDMA",
    backendEn: "mlx.launch --backend jaccl / exo RDMA",
    tpEff: { 1: 1.0, 2: 1.72, 3: 2.45, 4: 3.15, 8: 5.6 },
  },
  {
    id: "tb4",
    labelKo: "Thunderbolt 4 / USB4 (40 Gbps · EXO·RPC)",
    labelEn: "Thunderbolt 4 / USB4 (40 Gbps · EXO·RPC)",
    shortKo: "TB4",
    shortEn: "TB4",
    bwLabel: "40 Gbps (~3.5 GB/s)",
    requiresTb5: false,
    backendKo: "exo / mlx ring / llama.cpp RPC",
    backendEn: "exo / mlx ring / llama.cpp RPC",
    tpEff: { 1: 1.0, 2: 1.38, 3: 1.82, 4: 2.25, 8: 3.4 },
  },
  {
    id: "eth10g",
    labelKo: "10GbE 유선 LAN (파이프라인 분산)",
    labelEn: "10GbE Wired LAN (Pipeline Parallel)",
    shortKo: "10GbE LAN",
    shortEn: "10GbE LAN",
    bwLabel: "10 Gbps (~1.1 GB/s)",
    requiresTb5: false,
    backendKo: "exo Pipeline / llama.cpp RPC",
    backendEn: "exo Pipeline / llama.cpp RPC",
    tpEff: { 1: 1.0, 2: 1.15, 3: 1.38, 4: 1.6, 8: 2.15 },
  },
];

export const MAC_CLUSTER_LINK_BY_ID: Record<MacClusterLink, MacClusterLinkSpec> = Object.fromEntries(
  MAC_CLUSTER_LINKS.map((l) => [l.id, l]),
) as Record<MacClusterLink, MacClusterLinkSpec>;

export function getMacChipsByGen(gen: MacGen): MacChipSpec[] {
  return MAC_CHIPS.filter((c) => c.gen === gen);
}

export function inferMacChipFromHw(hw: HwSpec): MacChipSpec {
  if (hw.macChip && Object.hasOwn(MAC_CHIP_BY_ID, hw.macChip)) {
    return MAC_CHIP_BY_ID[hw.macChip];
  }
  const nodes = Math.max(1, hw.gpus || 1);
  const perNodeRam = Math.max(8, Math.round(hw.ram / nodes));
  if (perNodeRam >= 256) return MAC_CHIP_BY_ID.m3_ultra_80;
  if (perNodeRam >= 192) return MAC_CHIP_BY_ID.m2_ultra;
  if (perNodeRam >= 64) return MAC_CHIP_BY_ID.m4_max_40;
  if (perNodeRam >= 48) return MAC_CHIP_BY_ID.m4_pro;
  if (perNodeRam >= 36) return MAC_CHIP_BY_ID.m4_max_32;
  if (perNodeRam >= 24) return MAC_CHIP_BY_ID.m5_base;
  return MAC_CHIP_BY_ID.m4_base;
}

export function inferMacClusterLink(hw: HwSpec): MacClusterLink {
  const nodes = Math.max(1, hw.gpus || 1);
  if (nodes <= 1) return "single";
  if (hw.clusterLink && hw.clusterLink !== "single" && Object.hasOwn(MAC_CLUSTER_LINK_BY_ID, hw.clusterLink)) {
    return hw.clusterLink;
  }
  const chip = inferMacChipFromHw(hw);
  return chip.maxLink === "tb5_rdma" ? "tb5_rdma" : "tb4";
}

export function getMacChipRoofline(chipId: MacChipId): HwRooflineProfile {
  const c = Object.hasOwn(MAC_CHIP_BY_ID, chipId) ? MAC_CHIP_BY_ID[chipId] : MAC_CHIP_BY_ID.m4_base;
  return {
    vramBw: c.memBw,
    fp16Tf: c.fp16Tf,
    fp8Tf: c.neuralAccel ? Math.round(c.fp16Tf * 1.45) : c.fp16Tf,
    fp4Tf: c.neuralAccel ? Math.round(c.fp16Tf * 1.8) : c.fp16Tf,
    ramBw: c.memBw,
    pcieBw: 0,
    nvmeBw: c.nvmeBw,
    chipLabel: `Apple ${c.label}`,
  };
}

export function getMacClusterTpEff(nodes: number, link: MacClusterLink): number {
  const n = Math.max(1, nodes);
  if (n <= 1) return 1.0;
  const spec = Object.hasOwn(MAC_CLUSTER_LINK_BY_ID, link) ? MAC_CLUSTER_LINK_BY_ID[link] : MAC_CLUSTER_LINK_BY_ID.tb4;
  return spec.tpEff[n] ?? Math.min(n * 0.65, spec.tpEff[4] * (n / 4) * 0.85);
}

export function buildMacHwSpec(
  chipId: MacChipId,
  perNodeRam: number,
  nodes: number,
  link: MacClusterLink,
  base: HwSpec,
): HwSpec {
  const chip = Object.hasOwn(MAC_CHIP_BY_ID, chipId) ? MAC_CHIP_BY_ID[chipId] : MAC_CHIP_BY_ID.m4_base;
  const validRam = chip.ramOptions.includes(perNodeRam) ? perNodeRam : chip.defaultRam;
  const safeNodes = Math.max(1, Math.min(8, Math.round(nodes)));
  const safeLink: MacClusterLink = Object.hasOwn(MAC_CLUSTER_LINK_BY_ID, link) ? link : "single";
  const effLink: MacClusterLink =
    safeNodes <= 1
      ? "single"
      : safeLink === "single"
        ? chip.maxLink
        : safeLink === "tb5_rdma" && chip.maxLink !== "tb5_rdma"
          ? "tb4"
          : safeLink;
  return {
    ...base,
    plat: "apple",
    os: "macos",
    macChip: chip.id,
    clusterLink: effLink,
    vram: validRam,
    gpus: safeNodes,
    ram: validRam * safeNodes,
    profile: undefined,
  };
}

export function formatMacHwLabel(hw: HwSpec, locale: Locale = "ko"): string {
  const chip = inferMacChipFromHw(hw);
  const nodes = Math.max(1, hw.gpus || 1);
  const perNodeRam = Math.max(8, Math.round(hw.ram / nodes));
  const link = inferMacClusterLink(hw);
  if (nodes <= 1) {
    return `${chip.shortLabel} ${perNodeRam}G`;
  }
  const linkSpec = Object.hasOwn(MAC_CLUSTER_LINK_BY_ID, link) ? MAC_CLUSTER_LINK_BY_ID[link] : MAC_CLUSTER_LINK_BY_ID.tb4;
  const linkShort = locale === "en" ? linkSpec.shortEn : linkSpec.shortKo;
  return `${nodes}×${chip.shortLabel} ${perNodeRam}G (${hw.ram >= 1024 ? `${(hw.ram / 1024).toFixed(hw.ram % 1024 === 0 ? 0 : 1)}TB` : `${hw.ram}G`} ${linkShort})`;
}

const LINUX_DEFAULT_PROFILES = new Set([
  "dgx_spark",
  "dgx_spark_x2",
  "dgx_spark_x4",
  "dgx_spark_x8",
  "jetson_thor",
]);

/** 100% deterministic default OS from hardware spec (zero browser sniffing) */
export function getEffectiveOs(hw: HwSpec): OsId {
  if (hw.plat === "apple") return "macos";
  if (hw.os === "windows" || hw.os === "linux") return hw.os;
  if (hw.os === "macos") return "windows"; // non-Apple hardware cannot run macOS
  if (hw.profile && LINUX_DEFAULT_PROFILES.has(hw.profile)) return "linux";
  if (hw.profile && hw.profile.startsWith("rtx_spark")) return "windows";
  // Datacenter / multi-way server rigs default to Linux; consumer desktop/APU/CPU default to Windows
  if (hw.plat === "nvidia_uma") return "linux";
  if (hw.vram >= 80 || hw.gpus >= 4 || hw.ram >= 1024) return "linux";
  return "windows";
}

export function formatOsLabel(os: OsId, locale: Locale = "ko"): string {
  if (os === "windows") return "Windows";
  if (os === "linux") return "Linux";
  return locale === "en" ? "macOS" : "macOS";
}
