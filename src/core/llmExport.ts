/* Pure TypeScript LLM-Ready Markdown Exporters (Zero React/DOM, Zero Private State) */
import { computeCompareDelta, type CompareItem } from "./compare";
import { APP_VERSION, tMod, tMode, tRole } from "./i18n";
import {
  fmtCompactSize,
  fmtCtx,
  fmtGB,
  fmtNum,
  fmtSecMs,
  fmtTB,
  fmtTiB,
  getHwBudget,
  getRepoId,
  type StorageBudget,
} from "./presets";
import type {
  CatalogRow,
  CliCommand,
  CompareOutputTokens,
  ComparePromptLen,
  EvalResult,
  HwSpec,
  Locale,
  PerfResult,
  TaxonomyV3,
  WorkbenchConfig,
} from "./types";

const LLM_EXPORT_FOOTER =
  "Source: https://arknill.github.io/open-weight-model-ark-202612/ · License: MITNC-1.0 (https://arknill.github.io/open-weight-model-ark-202612/LICENSE.txt)";

function escMd(val: string | number | null | undefined): string {
  return String(val ?? "-")
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ")
    .replace(/\|/g, "\\|")
    .replace(/\s+/g, " ")
    .trim();
}

function fmtMemPair(vramNeed: number, ramNeed: number): string {
  if (ramNeed > 0.1) return `${vramNeed.toFixed(1)}G / ${ramNeed.toFixed(1)}G`;
  return `${vramNeed.toFixed(1)}G / 0G`;
}

function fmtPerfOneLine(perf: PerfResult | null, locale: Locale): string {
  if (!perf) return "-";
  const isEn = locale === "en";
  switch (perf.kind) {
    case "llm":
      return `${fmtNum(perf.decodeTps, 1)} tok/s (${fmtNum(perf.decodeRange[0], 1)}–${fmtNum(perf.decodeRange[1], 1)}) · TTFT ${fmtSecMs(perf.ttftSec, locale)} · Prefill ${fmtNum(perf.prefillTps, 0)} tok/s`;
    case "media":
      return `${fmtSecMs(perf.totalSec, locale)} (${perf.steps} steps, ${perf.isVid ? (isEn ? "video" : "영상") : isEn ? "image" : "이미지"})`;
    case "rag":
      return `${fmtNum(perf.docsPerSec, 0)} ${isEn ? "chunks/s" : "청크/초"} (${perf.latencyMs.toFixed(1)} ms)`;
    case "audio":
      return `RTF ${perf.rtf.toFixed(2)} (${perf.rtfRange[0].toFixed(2)}–${perf.rtfRange[1].toFixed(2)})`;
    case "unsupported":
      return `${isEn ? "N/A" : "추정 미지원"} (${perf.roleLabel})`;
  }
}

export function buildRecLlmMd(opts: {
  hw: HwSpec;
  fitFilter: string;
  sortBy: string;
  rows: CatalogRow[];
  evalMap: Map<string, EvalResult>;
  locale?: Locale;
  maxItems?: number;
}): string {
  const locale: Locale = opts.locale ?? "ko";
  const isEn = locale === "en";
  const limit = Math.max(1, Math.min(200, Math.round(opts.maxItems ?? 25)));
  const budget = getHwBudget(opts.hw, locale);

  let full = 0;
  let hybrid = 0;
  let over = 0;
  for (const r of opts.rows) {
    const ev = opts.evalMap.get(r.id);
    if (!ev) continue;
    if (ev.status === "full") full++;
    else if (ev.status === "hybrid") hybrid++;
    else if (ev.status === "over") over++;
  }

  const sliced = opts.rows.slice(0, limit);
  const lines: string[] = [];

  if (isEn) {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — PC Hardware Match Summary`);
    lines.push("");
    lines.push(`- **Hardware**: ${escMd(budget.effectiveGpuLabel)} · Target Ctx \`${fmtCtx(opts.hw.ctx)}\` · Mode: ${escMd(tMode(opts.hw.mode, "en"))}`);
    lines.push(`- **Filter / Sort**: fit=\`${escMd(opts.fitFilter)}\` · sort=\`${escMd(opts.sortBy)}\` · Total matched: **${opts.rows.length}** (Full ${full} / Hybrid ${hybrid} / Over ${over})`);
    if (opts.rows.length > sliced.length) {
      lines.push(`- **Display Cap**: Showing top **${sliced.length}** of ${opts.rows.length} rows`);
    }
    lines.push("");
    lines.push("| # | Model | Role | Fit | Quant | VRAM / RAM | Engine | Orig (GB) | License |");
    lines.push("|---:|---|---|---|---|---|---|---:|---|");
  } else {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — PC 스펙 매칭 요약`);
    lines.push("");
    lines.push(`- **장비 스펙**: ${escMd(budget.effectiveGpuLabel)} · 목표 문맥 \`${fmtCtx(opts.hw.ctx)}\` · 모드: ${escMd(tMode(opts.hw.mode, "ko"))}`);
    lines.push(`- **필터 / 정렬**: fit=\`${escMd(opts.fitFilter)}\` · sort=\`${escMd(opts.sortBy)}\` · 일치 항목 **${opts.rows.length}건** (풀상주 ${full} / 하이브리드 ${hybrid} / 초과 ${over})`);
    if (opts.rows.length > sliced.length) {
      lines.push(`- **표시 범위**: 전체 ${opts.rows.length}건 중 상위 **${sliced.length}건** 요약`);
    }
    lines.push("");
    lines.push("| # | 모델 | 역할 | 적합도 | 양자화 | VRAM / RAM | 권장 엔진 | 원본(GB) | 라이선스 |");
    lines.push("|---:|---|---|---|---|---|---|---:|---|");
  }

  sliced.forEach((r, idx) => {
    const ev = opts.evalMap.get(r.id);
    const roleLabel = tRole(r.inf?.role, locale) || r.sub;
    const fit = ev ? ev.badge : "-";
    const quant = ev ? ev.quant : "-";
    const mem = ev ? fmtMemPair(ev.vramNeed, ev.ramNeed) : "-";
    const eng = ev ? ev.eng.primary : "-";
    lines.push(
      `| ${idx + 1} | ${escMd(r.model)} | ${escMd(roleLabel)} | ${escMd(fit)} | ${escMd(quant)} | ${mem} | ${escMd(eng)} | ${fmtGB(r.orig_gb)} | ${escMd(r.lic)} |`,
    );
  });

  lines.push("");
  lines.push(LLM_EXPORT_FOOTER);
  return `${lines.join("\n")}\n`;
}

export function buildWorkbenchLlmMd(opts: {
  row: CatalogRow;
  hw: HwSpec;
  cfg: WorkbenchConfig;
  perf: PerfResult | null;
  cmd: CliCommand | null;
  taxonomy: TaxonomyV3;
  locale?: Locale;
}): string {
  const locale: Locale = opts.locale ?? "ko";
  const isEn = locale === "en";
  const { row, hw, cfg, perf, cmd, taxonomy } = opts;
  const budget = getHwBudget(hw, locale);
  const repo = getRepoId(row);
  const specShort = taxonomy.specDecoders[cfg.specId]?.short || cfg.specId;
  const attnShort = taxonomy.attentionKernels[cfg.attnId]?.short || cfg.attnId;
  const engLabel = cfg.engineBlocked
    ? isEn
      ? `Blocked (${cfg.engineBlockedReason || "Platform Unsupported"})`
      : `실행 불가 (${cfg.engineBlockedReason || "플랫폼 미지원"})`
    : cfg.engine.name;

  const lines: string[] = [];
  if (isEn) {
    lines.push(`# ${escMd(row.model)} — Open-Weight Model Ark ${APP_VERSION} Workbench`);
    lines.push("");
    lines.push("## Model & Configuration");
    lines.push("");
    lines.push("| Field | Value |");
    lines.push("|---|---|");
    lines.push(`| Repository | \`${escMd(repo)}\` (${escMd(row.link_url)}) |`);
    lines.push(`| Role / Modality | ${escMd(tRole(row.inf.role, "en"))} · ${escMd(tMod(row.mod, "en"))} |`);
    lines.push(`| Original Size / Precision | ${fmtGB(row.orig_gb)} GB · ${escMd(row.prec)} |`);
    lines.push(`| License | ${escMd(row.lic)} |`);
    lines.push(`| Selected PC | ${escMd(budget.effectiveGpuLabel)} |`);
    lines.push(`| Active Scenario / Sim Spec | ${escMd(cfg.scenario.title)} · ${escMd(cfg.simLabel)} |`);
    lines.push(`| Quantization | ${escMd(cfg.quant.label)} (${cfg.quant.bpw} bpw · ~${cfg.quant.wGb.toFixed(1)} GB · ${escMd(cfg.quantQuality.short)}) |`);
    lines.push(`| Engine | ${escMd(engLabel)} |`);
    lines.push(`| Context / KV / Prompt | Ctx ${fmtCtx(cfg.ctx)} · KV ${escMd(cfg.kv)} · Prompt ${fmtCtx(cfg.promptLen)} |`);
    lines.push(`| Speculative / Attention | ${escMd(specShort)} · ${escMd(attnShort)} |`);
    if (cfg.arch) {
      lines.push(`| Architecture Family | ${escMd(cfg.arch.name)} (${escMd(cfg.arch.attentionBadge)} · ${escMd(cfg.arch.attnComplexity)}) |`);
    }
  } else {
    lines.push(`# ${escMd(row.model)} — Open-Weight Model Ark ${APP_VERSION} 워크벤치`);
    lines.push("");
    lines.push("## 모델 및 실행 구성");
    lines.push("");
    lines.push("| 항목 | 값 |");
    lines.push("|---|---|");
    lines.push(`| 리포지토리 | \`${escMd(repo)}\` (${escMd(row.link_url)}) |`);
    lines.push(`| 역할 / 모달리티 | ${escMd(tRole(row.inf.role, "ko"))} · ${escMd(tMod(row.mod, "ko"))} |`);
    lines.push(`| 원본 용량 / 정밀도 | ${fmtGB(row.orig_gb)} GB · ${escMd(row.prec)} |`);
    lines.push(`| 라이선스 | ${escMd(row.lic)} |`);
    lines.push(`| 선택 장비 | ${escMd(budget.effectiveGpuLabel)} |`);
    lines.push(`| 활성 시나리오 / 시뮬레이션 스펙 | ${escMd(cfg.scenario.title)} · ${escMd(cfg.simLabel)} |`);
    lines.push(`| 양자화 | ${escMd(cfg.quant.label)} (${cfg.quant.bpw} bpw · ~${cfg.quant.wGb.toFixed(1)} GB · ${escMd(cfg.quantQuality.short)}) |`);
    lines.push(`| 추론 엔진 | ${escMd(engLabel)} |`);
    lines.push(`| 문맥 / KV / 입력 | 문맥 ${fmtCtx(cfg.ctx)} · KV ${escMd(cfg.kv)} · 입력 ${fmtCtx(cfg.promptLen)} |`);
    lines.push(`| 투기적 디코딩 / 어텐션 | ${escMd(specShort)} · ${escMd(attnShort)} |`);
    if (cfg.arch) {
      lines.push(`| 아키텍처 계열 | ${escMd(cfg.arch.name)} (${escMd(cfg.arch.attentionBadge)} · ${escMd(cfg.arch.attnComplexity)}) |`);
    }
  }

  if (perf) {
    lines.push("");
    lines.push(isEn ? "## Analytical Roofline Estimate" : "## Roofline 물리 추정 성능");
    lines.push("");
    lines.push(`- **${isEn ? "Headline" : "추정 속도"}**: ${escMd(fmtPerfOneLine(perf, locale))}`);
    lines.push(
      `- **${isEn ? "Memory Split" : "메모리 배치"}**: VRAM ${(perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb).toFixed(1)} GB (W ${perf.vramWeightGb.toFixed(1)}G + KV ${perf.vramKvGb.toFixed(1)}G${perf.vramSpecGb > 0 ? ` + Spec ${perf.vramSpecGb.toFixed(1)}G` : ""}) · RAM ${perf.ramOffloadGb.toFixed(1)} GB · NVMe ${perf.ssdSpillGb.toFixed(1)} GB`,
    );
    lines.push(`- **${isEn ? "Bottleneck" : "병목 진단"}**: ${escMd(perf.bottleneck.label)} — ${escMd(perf.bottleneck.detail)}`);
  }

  if (cmd) {
    lines.push("");
    lines.push(isEn ? `## CLI Command (${escMd(cmd.name)})` : `## 실행 명령 (${escMd(cmd.name)})`);
    lines.push("");
    lines.push("```bash");
    lines.push(cmd.code.trimEnd());
    lines.push("```");
  }

  lines.push("");
  lines.push(LLM_EXPORT_FOOTER);
  return `${lines.join("\n")}\n`;
}

export function buildCompareLlmMd(opts: {
  items: CompareItem[];
  hw: HwSpec;
  promptLen: ComparePromptLen;
  outputTokens: CompareOutputTokens;
  locale?: Locale;
}): string {
  const locale: Locale = opts.locale ?? "ko";
  const isEn = locale === "en";
  const { items, hw, promptLen, outputTokens } = opts;
  const budget = getHwBudget(hw, locale);
  const base = items[0];

  const lines: string[] = [];
  if (isEn) {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — Side-by-Side Comparison (${items.length})`);
    lines.push("");
    lines.push(`- **Hardware**: ${escMd(budget.effectiveGpuLabel)}`);
    lines.push(`- **Comparison Workload**: Prompt \`${fmtCtx(promptLen)}\` · Output \`${outputTokens} tok\`${base ? ` · Base: **${escMd(base.row.model)}**` : ""}`);
    lines.push("");
    lines.push("| Model | Role | Fit | Quant | VRAM / RAM | Est. Performance | Completion / Metric | Delta vs Base | Engine | License |");
    lines.push("|---|---|---|---|---|---|---|---|---|---|");
  } else {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — 모델 VS 비교 (${items.length}종)`);
    lines.push("");
    lines.push(`- **동일 장비**: ${escMd(budget.effectiveGpuLabel)}`);
    lines.push(`- **비교 조건**: 입력 \`${fmtCtx(promptLen)}\` · 출력 \`${outputTokens} tok\`${base ? ` · 기준 모델: **${escMd(base.row.model)}**` : ""}`);
    lines.push("");
    lines.push("| 모델 | 역할 | 적합도 | 양자화 | VRAM / RAM | 추정 성능 | 완료/핵심 지표 | 기준 대비 Δ | 엔진 | 라이선스 |");
    lines.push("|---|---|---|---|---|---|---|---|---|---|");
  }

  items.forEach((it, idx) => {
    const roleLabel = tRole(it.row.inf?.role, locale) || it.row.sub;
    const quantLabel = it.cfg ? it.cfg.quant.label : it.ev.quant;
    const engLabel = it.cfg?.engineBlocked
      ? isEn ? "Blocked" : "미지원"
      : it.cfg?.engine.name || it.ev.eng.primary;
    const perfStr = fmtPerfOneLine(it.perf, locale);
    const compStr =
      it.completion && it.perf?.kind === "llm"
        ? it.completion.fitsContext
          ? `${fmtSecMs(it.completion.totalSec, locale)} (${outputTokens} tok)`
          : isEn
            ? `Ctx overflow (+${it.completion.overflowTokens} tok)`
            : `문맥 초과 (+${it.completion.overflowTokens} tok)`
        : perfStr;
    const delta = idx === 0 ? (isEn ? "Base" : "기준") : computeCompareDelta(base, it, locale)?.text || "-";
    lines.push(
      `| ${escMd(it.row.model)} | ${escMd(roleLabel)} | ${escMd(it.ev.badge)} | ${escMd(quantLabel)} | ${fmtMemPair(it.ev.vramNeed, it.ev.ramNeed)} | ${escMd(perfStr)} | ${escMd(compStr)} | ${escMd(delta)} | ${escMd(engLabel)} | ${escMd(it.row.lic)} |`,
    );
  });

  lines.push("");
  lines.push(LLM_EXPORT_FOOTER);
  return `${lines.join("\n")}\n`;
}

export function buildBasketLlmMd(opts: {
  rows: CatalogRow[];
  selGb: number;
  targetTb: number;
  budget: StorageBudget;
  locale?: Locale;
}): string {
  const locale: Locale = opts.locale ?? "ko";
  const isEn = locale === "en";
  const { rows, selGb, targetTb, budget } = opts;

  const lines: string[] = [];
  if (isEn) {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — Storage Selection (${rows.length} items)`);
    lines.push("");
    lines.push(`- **Selected Count**: **${rows.length}** items`);
    lines.push(`- **Total Size**: **${fmtCompactSize(selGb)}** (${fmtTB(selGb)} TB decimal · ${fmtTiB(selGb)} TiB OS binary)`);
    lines.push(`- **Target Capacity**: ${targetTb} TB (${budget.targetTiB.toFixed(2)} TiB) · Utilization: **${budget.rawPct.toFixed(1)}%** (${budget.isOver ? "OVER" : "OK"})`);
    lines.push("");
    lines.push("| # | Model | Modality | Orig (GB) | Precision | License | Repo |");
    lines.push("|---:|---|---|---:|---|---|---|");
  } else {
    lines.push(`# Open-Weight Model Ark ${APP_VERSION} — 보관함 선택 목록 (${rows.length}건)`);
    lines.push("");
    lines.push(`- **선택 항목**: **${rows.length}건**`);
    lines.push(`- **합산 용량**: **${fmtCompactSize(selGb)}** (10진 ${fmtTB(selGb)} TB · OS 기준 ${fmtTiB(selGb)} TiB)`);
    lines.push(`- **목표 용량**: ${targetTb} TB (${budget.targetTiB.toFixed(2)} TiB) · 사용률 **${budget.rawPct.toFixed(1)}%** (${budget.isOver ? "초과" : "여유"})`);
    lines.push("");
    lines.push("| # | 모델 | 모달리티 | 원본(GB) | 정밀도 | 라이선스 | 리포지토리 |");
    lines.push("|---:|---|---|---:|---|---|---|");
  }

  rows.forEach((r, idx) => {
    const isDs = r.sheetKey === "s4";
    lines.push(
      `| ${idx + 1} | ${escMd(r.model)} | ${escMd(tMod(r.mod, locale))} | ${fmtGB(r.orig_gb, isDs)} | ${escMd(r.prec)} | ${escMd(r.lic)} | \`${escMd(getRepoId(r))}\` |`,
    );
  });

  lines.push("");
  lines.push(LLM_EXPORT_FOOTER);
  return `${lines.join("\n")}\n`;
}
