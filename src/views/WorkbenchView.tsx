import React, { useMemo, useState } from "react";
import { buildQuantMatrix, resolveWorkbenchConfig } from "@core/engine";
import { buildContextCurve, estimatePerformance } from "@core/perf";
import { buildWorkbenchCommands } from "@core/commands";
import {
  HW_PRESETS,
  PROMPT_LEN_OPTS,
  activePresetId,
  fmtCtx,
  fmtCtxK,
  fmtGB,
  fmtNum,
  fmtRam,
  fmtSecMs,
  getHwBudget,
  getRepoId,
  isLlmRole,
  isMediaRole,
} from "@core/presets";
import type {
  CatalogRow,
  HwSpec,
  ScenarioId,
  TaxonomyV3,
  WorkbenchOverrides,
  WorkbenchSubTab,
} from "@core/types";
import { ModBadge, PrecBadge } from "@components/Badges";
import { BlueprintSvg } from "@components/BlueprintSvg";
import { CompletionMeter } from "@components/CompletionMeter";
import { ContextCurveChart } from "@components/ContextCurveChart";
import { MemoryStackBar } from "@components/MemoryStackBar";

const FEATURED_MODELS = [
  "Mistral 5 Flash (NemoChonk-Flash)",
  "Amazon Ergo (1.1T-A55B)",
  "Google DiffusionGemma 26B-A4B",
  "Qwen3.8-Flash-Next",
  "Qwen4-35B-A3B",
  "DeepSeek-V4.1-Flash-1214",
  "GLM-5.3",
  "Inkling-2-Mini",
  "DeepSeek-OCR-2",
  "XLang OpenCUA-32B",
  "Microsoft TRELLIS.2-4B",
  "NVIDIA Cosmos3-Super (64B)",
  "DeepSeek-Math-V2",
  "Wan 2.2 I2V 14B",
];

interface Props {
  allRows: CatalogRow[];
  row: CatalogRow;
  hw: HwSpec;
  taxonomy: TaxonomyV3;
  subTab: WorkbenchSubTab;
  overrides: WorkbenchOverrides;
  selected: Set<string>;
  onSelectModel: (row: CatalogRow) => void;
  onChangeHw: (hw: HwSpec) => void;
  onChangeSubTab: (sub: WorkbenchSubTab) => void;
  onChangeOverrides: (next: WorkbenchOverrides) => void;
  onToggleSelect: (id: string) => void;
  onAddCompare: (row: CatalogRow) => void;
  onGoHwSetup: () => void;
  onCopyShareLink: () => void;
  onNotify: (msg: string) => void;
}

export const WorkbenchView: React.FC<Props> = ({
  allRows,
  row,
  hw,
  taxonomy,
  subTab,
  overrides,
  selected,
  onSelectModel,
  onChangeHw,
  onChangeSubTab,
  onChangeOverrides,
  onToggleSelect,
  onAddCompare,
  onGoHwSetup,
  onCopyShareLink,
  onNotify,
}) => {
  const [stageIdx, setStageIdx] = useState(0);
  const [cmdIdx, setCmdIdx] = useState(0);
  const [showFeatured, setShowFeatured] = useState(false);
  const [showAllQuickQuants, setShowAllQuickQuants] = useState(false);
  const [wrapCli, setWrapCli] = useState(false);

  const runnableRows = useMemo(() => allRows.filter((r) => r.inf?.runnable), [allRows]);
  const byName = useMemo(() => Object.fromEntries(runnableRows.map((r) => [r.model, r])), [runnableRows]);
  const groups = useMemo(() => {
    const g: Record<string, CatalogRow[]> = {};
    for (const r of runnableRows) {
      const k = `${r.sheetKey === "s2" ? "2. " : "1. "}${r.cat}`;
      (g[k] ||= []).push(r);
    }
    return Object.entries(g);
  }, [runnableRows]);

  const cfg = useMemo(() => resolveWorkbenchConfig(row, hw, overrides, taxonomy), [row, hw, overrides, taxonomy]);
  const perf = useMemo(() => (cfg ? estimatePerformance(row, cfg, taxonomy) : null), [row, cfg, taxonomy]);
  const matrix = useMemo(() => buildQuantMatrix(row, hw, overrides, taxonomy), [row, hw, overrides, taxonomy]);
  const cmds = useMemo(() => (cfg ? buildWorkbenchCommands(row, cfg, perf, taxonomy) : []), [row, cfg, perf, taxonomy]);
  const curve = useMemo(() => (cfg ? buildContextCurve(row, cfg, taxonomy) : []), [row, cfg, taxonomy]);

  if (!cfg || !perf) {
    return <div className="rounded-xl border border-[var(--border)] p-8 text-center text-sm text-[var(--muted)]">분석 가능한 모델을 선택해 주세요.</div>;
  }

  const budget = getHwBudget(hw);
  const curPid = activePresetId(hw);
  const isLlm = isLlmRole(row.inf.role);
  const repoId = getRepoId(row);
  const activeCmd = cmds[Math.min(cmdIdx, Math.max(0, cmds.length - 1))];

  const pickQuant = (quantId: string) => {
    onChangeOverrides({
      ...overrides,
      wbQuantId: quantId,
      wbEngine: null, // auto-reconcile engine for chosen quant format
    });
    setCmdIdx(0);
  };

  const pickScenario = (sc: ScenarioId) => {
    onChangeOverrides({
      ...overrides,
      wbScenario: sc,
      wbEngine: null,
      wbQuantId: null,
      wbKv: null,
      wbSpec: null,
      wbAttn: "auto",
    });
    setCmdIdx(0);
  };

  const copyText = (text: string, msg: string) => {
    navigator.clipboard?.writeText(text).then(
      () => onNotify(msg),
      () => onNotify("클립보드 복사에 실패했습니다."),
    );
  };

  const subTabs: { id: WorkbenchSubTab; label: string }[] = [
    { id: "scenarios", label: "① 시나리오 (최저~최상 · 엔진)" },
    { id: "quants", label: `② 양자화별 전체 비교 (${cfg.allCands.length}종)` },
    { id: "perf", label: "③ 예상 퍼포먼스 & 문맥 절벽" },
    { id: "options", label: "④ 투기적 디코딩 · 어텐션 & CLI" },
    { id: "blueprint", label: "⑤ 아키텍처 설계도 & 공식 문서" },
  ];

  return (
    <div className="space-y-4">
      {/* Header & Live Performance Ribbon */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <label className="text-xs font-extrabold">🔬 분석 모델</label>
            <select
              value={row.id}
              onChange={(e) => {
                const next = runnableRows.find((r) => r.id === e.target.value);
                if (next) {
                  setStageIdx(0);
                  setCmdIdx(0);
                  onSelectModel(next);
                }
              }}
              className="min-w-0 max-w-full w-full sm:w-auto rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 text-xs font-semibold"
            >
              {groups.map(([g, list]) => (
                <optgroup key={g} label={g}>
                  {list.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.model} ({fmtGB(r.orig_gb)} GB{r.inf.is_moe ? ` · ${r.inf.params_b}B-A${r.inf.active_b}B` : ""})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <ModBadge mod={row.mod} />
            <PrecBadge prec={row.prec} grp={row.p_grp} />
            {cfg.arch && <span className="badge b-custom">{cfg.arch.attentionBadge}</span>}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onToggleSelect(row.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                selected.has(row.id)
                  ? "border border-[var(--border)] bg-[var(--surface2)]"
                  : "bg-[var(--accent)] text-[var(--on-accent)]"
              }`}
            >
              {selected.has(row.id) ? "✅ 장바구니 담김" : "+ 장바구니"}
            </button>
            <button
              type="button"
              onClick={() => onAddCompare(row)}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              ⚖️ VS 비교
            </button>
            <button
              type="button"
              onClick={onCopyShareLink}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              🔗 딥링크 복사
            </button>
            <a
              href={row.link_url}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface2)]"
            >
              HF 원문 ↗
            </a>
          </div>
        </div>

        {/* Compact Quick Model Switcher (hidden on mobile until expanded so hero stays above the fold) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowFeatured((v) => !v)}
            aria-expanded={showFeatured}
            className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-bold hover:border-[var(--accent)]"
          >
            {showFeatured ? "주요 모델 접기 ▴" : "주요 대표 모델 ▾"}
          </button>
          <div className={`${showFeatured ? "flex" : "hidden sm:flex"} flex-wrap items-center gap-1.5`}>
            {(showFeatured ? FEATURED_MODELS : FEATURED_MODELS.slice(0, 4))
              .map((name) => byName[name])
              .filter(Boolean)
              .map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setStageIdx(0);
                    setCmdIdx(0);
                    onSelectModel(r);
                  }}
                  className={`rounded-full border px-2.5 py-0.5 text-2xs font-semibold ${
                    r.id === row.id
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                  }`}
                >
                  {r.model.replace(" Instruct", "").replace(" (+M3.1-Flash)", "")}
                </button>
              ))}
          </div>
        </div>

        {/* PC Quick Selector Bar */}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 text-xs">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <strong>🖥️ 내 PC:</strong>
            <select
              value={curPid || ""}
              onChange={(e) => {
                const p = HW_PRESETS.find((x) => x.id === e.target.value);
                if (p) onChangeHw({ ...p.hw });
              }}
              className="min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs"
            >
              <option value="">커스텀 ({budget.effectiveGpuLabel})</option>
              {HW_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.sub})
                </option>
              ))}
            </select>
            <button type="button" onClick={onGoHwSetup} className="rounded-md border border-[var(--border)] px-2 py-1 text-2xs">
              세부 스펙 수정 →
            </button>
          </div>
          <span className="text-[var(--muted)]">
            원본 <strong>{fmtGB(row.orig_gb)} GB</strong> ·{" "}
            {row.inf.is_moe ? (
              <>
                <strong>{row.inf.params_b}B (활성 {row.inf.active_b}B)</strong>
              </>
            ) : (
              <strong>{row.inf.params_b || "-"}B</strong>
            )}{" "}
            · 최대 문맥 <strong>{row.inf.max_ctx_k ? fmtCtxK(row.inf.max_ctx_k) : "-"}</strong>
          </span>
        </div>

        {/* Live Perf Ribbon (long dynamic badges use badge-wrap so 390px mobile never overflows horizontally) */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-2.5">
          {cfg.scenario.id === "my_rig" ? (
            <span className="badge b-nat">🖥️ 내 PC 실사양 기준</span>
          ) : (
            <>
              <span className="badge badge-wrap b-warn min-w-0">🧪 가상 시나리오: {cfg.simLabel}</span>
              <button
                type="button"
                onClick={() => pickScenario("my_rig")}
                className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-2xs font-semibold hover:border-[var(--accent)]"
              >
                내 PC 기준으로 복귀
              </button>
            </>
          )}
          {perf.kind === "llm" ? (
            <>
              <span className="badge b-ok">⚡ Decode {fmtNum(perf.decodeTps)} tok/s</span>
              <span className="badge b-nat">🚀 Prefill {fmtNum(perf.prefillTps, 0)} tok/s</span>
              <span className="badge b-warn">⏱️ TTFT {fmtSecMs(perf.ttftSec)} ({fmtCtx(perf.promptLen)})</span>
            </>
          ) : perf.kind === "media" ? (
            <span className="badge b-ok">⏱️ 예상 생성 {fmtSecMs(perf.totalSec)} ({perf.steps}스텝)</span>
          ) : perf.kind === "rag" ? (
            <span className="badge b-ok">⚡ {fmtNum(perf.docsPerSec, 0)} 청크/초</span>
          ) : perf.kind === "audio" ? (
            <span className="badge b-ok">🎙️ RTF {perf.rtf.toFixed(2)}×</span>
          ) : (
            <span className="badge badge-wrap b-data min-w-0">ℹ️ 속도 추정 미지원 ({perf.roleLabel})</span>
          )}
          <span className="badge badge-wrap b-custom min-w-0">⚙️ 현재 적용: {cfg.engine.name} · {cfg.quant.label}</span>
          <span className={`badge ${cfg.quantQuality.cls}`}>{cfg.quantQuality.badge}</span>
          {perf.kind !== "unsupported" && (
            <span className={`badge badge-wrap min-w-0 ${perf.bottleneck.cls}`}>{perf.bottleneck.label}</span>
          )}
        </div>

        {/* Wave 2 Killer UX #2 & #4: Unified TTFT+N Completion Meter + 5-Segment Memory Stack Bar */}
        <div className="grid gap-2.5 lg:grid-cols-2">
          {perf.kind === "llm" && (
            <CompletionMeter
              perf={perf}
              ctx={cfg.ctx}
              engineName={cfg.engine.name}
              onSelectSafePrompt={(p) => onChangeOverrides({ ...overrides, wbPromptLen: p })}
            />
          )}
          <div className={perf.kind === "llm" ? "" : "lg:col-span-2"}>
            <MemoryStackBar perf={perf} simHw={cfg.simHw} isMedia={isMediaRole(row.inf.role)} />
          </div>
        </div>
      </section>

      {/* Sub-navigation */}
      <nav className="flex flex-wrap gap-1.5">
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeSubTab(t.id)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
              subTab === t.id
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface2)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Quick Quant Switcher Bar on Perf & Options (compact by default when >5 candidates) */}
      {(subTab === "perf" || subTab === "options") && (() => {
        const hasMany = cfg.allCands.length > 5;
        const compactCands = hasMany && !showAllQuickQuants
          ? Array.from(new Map([cfg.quant, ...cfg.allCands.slice(0, 3)].map((c) => [c.id, c])).values())
          : cfg.allCands;
        return (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs">
            <span className="font-bold text-[var(--muted)]">양자화 빠른 전환:</span>
            {compactCands.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => pickQuant(c.id)}
                className={`rounded-full border px-2.5 py-0.5 text-2xs font-semibold ${
                  cfg.quant.id === c.id
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                }`}
              >
                {c.label} ({c.wGb.toFixed(1)}G)
              </button>
            ))}
            {hasMany && (
              <button
                type="button"
                onClick={() => setShowAllQuickQuants((v) => !v)}
                aria-expanded={showAllQuickQuants}
                className="rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-0.5 text-2xs font-bold text-[var(--accent)] hover:border-[var(--accent)]"
              >
                {showAllQuickQuants ? "접기 ▴" : `전체 ${cfg.allCands.length}종 펼치기 ▾`}
              </button>
            )}
          </div>
        );
      })()}

      {/* SUBTAB 1: 4 Scenarios & Engine Picker */}
      {subTab === "scenarios" && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            {cfg.scenarios.map((sc) => {
              const active = sc.id === cfg.scenario.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => pickScenario(sc.id)}
                  className={`flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]/30"
                      : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-extrabold">{sc.icon} {sc.title}</span>
                    </div>
                    <span className={`badge mt-1.5 ${sc.tagCls}`}>{sc.tag}</span>
                    <div className="mt-2.5 space-y-1 break-keep text-xs">
                      <div><strong>양자화:</strong> {sc.quantLabel} ({sc.wGb.toFixed(1)}G)</div>
                      <div><strong>엔진:</strong> {taxonomy.engines[sc.engineId]?.name || sc.engineId}</div>
                      <div><strong>요구:</strong> VRAM {sc.vramReq.toFixed(0)}G · RAM {fmtRam(sc.ramReq)}{sc.nvmeSpillGb > 0 ? ` + NVMe ${sc.nvmeSpillGb.toFixed(0)}G` : ""}</div>
                    </div>
                    <p className="mt-2 break-keep text-2xs leading-relaxed text-[var(--muted)]">{sc.desc}</p>
                  </div>
                  {sc.warn && <div className="mt-2 break-keep rounded-lg bg-amber-500/10 p-2 text-2xs text-[var(--warn)]">{sc.warn}</div>}
                </button>
              );
            })}
          </div>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="mb-2 text-sm font-extrabold">⚙️ 추론 엔진 선택 (호환 엔진 하이라이트)</h3>
            <div className="flex flex-wrap gap-1.5">
              {Object.values(taxonomy.engines).map((e) => {
                const compat = cfg.quantCompatEngines.includes(e.id);
                const isSel = cfg.engineId === e.id;
                return (
                  <button
                    key={e.id}
                    type="button"
                    disabled={!compat}
                    onClick={() => {
                      if (!compat) return;
                      onChangeOverrides({ ...overrides, wbEngine: e.id });
                      setCmdIdx(0);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                      isSel
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : compat
                          ? "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                          : "cursor-not-allowed border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                    }`}
                    title={compat ? e.tagline : `${e.tagline} (현재 양자화 또는 플랫폼 미지원)`}
                  >
                    {e.name} {compat ? "✓" : ""}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-[var(--muted)]">
              선택 엔진: <strong>{cfg.engine.name}</strong> — {cfg.engine.tagline}{" "}
              <a href={cfg.engine.url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                공식 저장소 ↗
              </a>
            </p>
          </section>
        </div>
      )}

      {/* SUBTAB 2: Full Quantization Matrix */}
      {subTab === "quants" && (
        <section className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold">② 양자화별 전체 비교 매트릭스 (클릭 시 전 기능 자동 연동)</h3>
              <p className="text-xs text-[var(--muted)]">
                각 행은 <strong>내 PC({budget.effectiveGpuLabel})</strong> 기준 해당 포맷의 대표 추천 엔진 추정치입니다. 상단 현재 적용 설정(<strong>{cfg.engine.name}</strong> · {cfg.scenario.title})과 엔진·시나리오가 다르면 속도가 달라질 수 있으며, 행을 클릭하면 해당 양자화로 전환됩니다.
              </p>
            </div>
          </div>
          <table className="ark-table w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                <th className="p-2.5">양자화 포맷</th>
                <th className="whitespace-nowrap p-2.5">품질 등급</th>
                <th className="whitespace-nowrap p-2.5 text-right">가중치(GB)</th>
                <th className="whitespace-nowrap p-2.5">내 PC 적합도</th>
                <th className="whitespace-nowrap p-2.5">추천 엔진</th>
                <th className="whitespace-nowrap p-2.5">추천 속도</th>
                <th className="whitespace-nowrap p-2.5">상주 한도 (Q8/Q4)</th>
                <th className="whitespace-nowrap p-2.5">링크</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {matrix.map((m) => {
                const isAct = m.cand.id === cfg.quant.id;
                const isBlocked = m.fitStatus === "blocked";
                const speedDiffers =
                  isAct &&
                  m.perf?.kind === "llm" &&
                  perf.kind === "llm" &&
                  Math.abs(m.perf.decodeTps - perf.decodeTps) >= 0.5;
                const differsFromActive = isAct && (m.bestEng.id !== cfg.engineId || cfg.scenario.id !== "my_rig" || speedDiffers);
                return (
                  <tr
                    key={m.cand.id}
                    onClick={() => {
                      if (!isBlocked) pickQuant(m.cand.id);
                    }}
                    className={`transition ${
                      isBlocked
                        ? "cursor-not-allowed opacity-55"
                        : isAct
                          ? "cursor-pointer bg-[var(--accent-soft)]"
                          : "cursor-pointer hover:bg-[var(--surface2)]"
                    }`}
                  >
                    <td className="p-2.5 font-bold">
                      {isAct ? "▶ " : ""}
                      {m.cand.label}
                      <div className="text-2xs font-normal text-[var(--muted)]">{m.cand.bpw} bpw</div>
                      {m.hwWarn && <div className="break-keep text-3xs text-[var(--warn)]">⚠ {m.hwWarn}</div>}
                    </td>
                    <td className="whitespace-nowrap p-2.5"><span className={`badge ${m.quality.cls}`}>{m.quality.short}</span></td>
                    <td className="whitespace-nowrap p-2.5 text-right font-mono font-bold tabular-nums">{m.cand.wGb.toFixed(1)}</td>
                    <td className="whitespace-nowrap p-2.5 font-bold">{m.fitLabel}</td>
                    <td className="whitespace-nowrap p-2.5">
                      <div>{m.bestEng.name}</div>
                      {differsFromActive && (
                        <div className="text-3xs text-[var(--muted)]">현재 적용: {cfg.engine.name}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-2.5 font-mono tabular-nums">
                      {m.perf?.kind === "llm" ? (
                        <div>{fmtNum(m.perf.decodeTps)} tok/s</div>
                      ) : m.perf?.kind === "media" ? (
                        <div>{fmtSecMs(m.perf.totalSec)}</div>
                      ) : m.perf?.kind === "rag" ? (
                        <div>{fmtNum(m.perf.docsPerSec, 0)}/s</div>
                      ) : m.perf?.kind === "audio" ? (
                        <div>RTF {m.perf.rtf.toFixed(2)}×</div>
                      ) : m.perf?.kind === "unsupported" ? (
                        <span className="font-sans text-2xs text-[var(--muted)]">미지원</span>
                      ) : (
                        "-"
                      )}
                      {differsFromActive && perf.kind === "llm" && (
                        <div className="font-sans text-3xs text-[var(--accent)]">
                          상단 적용({cfg.kv}·{fmtCtx(cfg.promptLen)}): {fmtNum(perf.decodeTps)} tok/s
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-2.5 font-mono text-2xs tabular-nums">
                      {m.ctxCap
                        ? m.fitStatus === "nvme" && m.ctxCap.maxQ8K === 0 && m.ctxCap.maxQ4K === 0
                          ? <span className="font-sans text-[var(--warn)]">NVMe 경유 (상주 불가)</span>
                          : `${fmtCtxK(m.ctxCap.maxQ8K)} / ${fmtCtxK(m.ctxCap.maxQ4K)}`
                        : "-"}
                    </td>
                    <td className="whitespace-nowrap p-2.5" onClick={(e) => e.stopPropagation()}>
                      <a href={m.hf.url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                        {m.hf.label}
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {/* SUBTAB 3: Roofline Performance & Context-Cliff Curve */}
      {subTab === "perf" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold">③ Roofline 물리 성능 추정 ({cfg.simLabel})</h3>
              {isLlm && (
                <div className="flex flex-wrap items-center gap-1 text-xs">
                  <span className="font-bold text-[var(--muted)]">프롬프트 길이:</span>
                  {PROMPT_LEN_OPTS.filter((opt) => opt.v <= Math.max(8192, (row.inf.max_ctx_k || 128) * 1024)).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      onClick={() => onChangeOverrides({ ...overrides, wbPromptLen: opt.v })}
                      className={`rounded-md border px-2 py-0.5 text-2xs font-semibold ${
                        cfg.promptLen === opt.v
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {perf.kind === "llm" && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">Decode 속도</div>
                  <div className="mt-1 text-xl font-extrabold text-[var(--ok)]">{fmtNum(perf.decodeTps)} tok/s</div>
                  <div className="text-2xs text-[var(--muted)]">TPOT {perf.tpotMs.toFixed(1)} ms · 범위 {fmtNum(perf.decodeRange[0])}~{fmtNum(perf.decodeRange[1])}</div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">Prefill 속도</div>
                  <div className="mt-1 text-xl font-extrabold text-[var(--accent)]">{fmtNum(perf.prefillTps, 0)} tok/s</div>
                  <div className="text-2xs text-[var(--muted)]">입력 {fmtCtx(perf.promptLen)} 기준</div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">첫 토큰 지연 (TTFT)</div>
                  <div className="mt-1 text-xl font-extrabold text-[var(--warn)]">{fmtSecMs(perf.ttftSec)}</div>
                  <div className="text-2xs text-[var(--muted)]">범위 {fmtSecMs(perf.ttftRange[0])} ~ {fmtSecMs(perf.ttftRange[1])}</div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">메모리 계층 분배</div>
                  <div className="mt-1 text-sm font-bold">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb + perf.vramSpecGb).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)]">
                    RAM {perf.ramOffloadGb.toFixed(1)}G · NVMe {perf.ssdSpillGb.toFixed(1)}G
                  </div>
                </div>
              </div>
            )}

            {perf.kind === "unsupported" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">속도 추정 상태</div>
                  <div className="mt-1 text-base font-extrabold">ℹ️ 속도 추정 미지원 ({perf.roleLabel})</div>
                  <div className="mt-1 text-2xs text-[var(--muted)]">
                    잘못된 단위(RTF·청크/초) 대신 VRAM 적합도와{" "}
                    <a href={row.link_url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
                      공식 HF 모델 카드 ↗
                    </a>
                    를 기준으로 확인하세요.
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <div className="text-xs text-[var(--muted)]">예상 메모리 배치</div>
                  <div className="mt-1 text-sm font-bold">
                    VRAM {(perf.vramWeightGb + perf.vramKvGb).toFixed(1)}G
                  </div>
                  <div className="text-2xs text-[var(--muted)]">
                    RAM 오프로드 {perf.ramOffloadGb.toFixed(1)}G · 적용 엔진 {cfg.engine.name}
                  </div>
                </div>
              </div>
            )}

            {!(isLlm && curve.length >= 2) && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3 text-xs">
                <div className="font-bold">{perf.bottleneck.label}</div>
                <p className="mt-1 text-[var(--muted)]">{perf.bottleneck.detail}</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-2xs text-[var(--muted)]">
                  {perf.formulaNotes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {isLlm && curve.length >= 2 && (
            <div className="grid gap-4 2xl:grid-cols-12">
              <div className="min-w-0 2xl:col-span-7">
                <ContextCurveChart
                  points={curve}
                  activePromptLen={cfg.promptLen}
                  onSelectPromptLen={(len) => onChangeOverrides({ ...overrides, wbPromptLen: len })}
                />
              </div>
              <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs 2xl:col-span-5">
                <div className="font-bold">{perf.bottleneck.label}</div>
                <p className="mt-1.5 leading-relaxed text-[var(--muted)]">{perf.bottleneck.detail}</p>
                <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-2xs leading-relaxed text-[var(--muted)]">
                  {perf.formulaNotes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: Speculative Decoding, Attention, KV & Live CLI */}
      {subTab === "options" && (
        <div className="space-y-4">
          <div className="grid gap-3 lg:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h4 className="mb-2 text-xs font-extrabold">🚀 투기적 디코딩 (9종)</h4>
              <div className="flex flex-wrap gap-1.5">
                {Object.values(taxonomy.specDecoders).map((sp) => {
                  const ok =
                    sp.id === "none" ||
                    (cfg.arch?.specSupport.includes(sp.id) && cfg.engine.specMethods.includes(sp.id));
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      disabled={!ok}
                      onClick={() => onChangeOverrides({ ...overrides, wbSpec: sp.id })}
                      className={`rounded-lg border px-2 py-1 text-2xs font-semibold ${
                        cfg.specId === sp.id
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : ok
                            ? "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                            : "cursor-not-allowed border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                      }`}
                      title={ok ? sp.desc : `${sp.desc} (현재 모델·엔진 미지원)`}
                    >
                      {sp.short}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h4 className="mb-2 text-xs font-extrabold">⚡ 어텐션 커널 (10종)</h4>
              <div className="flex flex-wrap gap-1.5">
                {Object.values(taxonomy.attentionKernels).map((ak) => {
                  const ok = ak.id === "auto" || ak.platforms.includes(cfg.simHw.plat);
                  return (
                    <button
                      key={ak.id}
                      type="button"
                      disabled={!ok}
                      onClick={() => onChangeOverrides({ ...overrides, wbAttn: ak.id })}
                      className={`rounded-lg border px-2 py-1 text-2xs font-semibold ${
                        cfg.attnId === ak.id
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : ok
                            ? "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                            : "cursor-not-allowed border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                      }`}
                      title={ok ? ak.desc : `${ak.desc} (현재 플랫폼 미지원)`}
                    >
                      {ak.short}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h4 className="mb-2 text-xs font-extrabold">🧊 KV 캐시 정밀도</h4>
              <div className="flex flex-wrap gap-1.5">
                {cfg.engine.kvTypes.map((kv) => (
                  <button
                    key={kv}
                    type="button"
                    onClick={() => onChangeOverrides({ ...overrides, wbKv: kv })}
                    className={`rounded-lg border px-2.5 py-1 text-2xs font-semibold ${
                      cfg.kv === kv
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)]"
                    }`}
                  >
                    {kv}
                  </button>
                ))}
              </div>
              {cfg.engineId === "strata" && cfg.kv === "Q8_0" && (
                <p className="mt-2 text-3xs text-[var(--muted)]">
                  ℹ️ Strata CLI에서는 <code className="font-mono text-[var(--text)]">Q8_0</code> 선택이{" "}
                  <code className="font-mono text-[var(--text)]">--kv int8</code> 플래그로 매핑됩니다.
                </p>
              )}
            </div>
          </div>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {cmds.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCmdIdx(idx)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      idx === cmdIdx
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)]"
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
              {activeCmd && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWrapCli((v) => !v)}
                    aria-pressed={wrapCli}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      wrapCli
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                    }`}
                    title="긴 명령어를 화면 폭에 맞춰 줄바꿈 표시합니다(복사되는 원문은 동일합니다)."
                  >
                    {wrapCli ? "↩ 줄바꿈 켜짐" : "↩ 줄바꿈"}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(activeCmd.code, "실행 CLI 커맨드를 복사했습니다!")}
                    className="rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]"
                  >
                    📋 CLI 복사
                  </button>
                </div>
              )}
            </div>
            {activeCmd && (
              <pre
                className={`overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 ${
                  wrapCli ? "whitespace-pre-wrap break-all" : "whitespace-pre"
                }`}
              >
                <code>{activeCmd.code}</code>
              </pre>
            )}
          </section>
        </div>
      )}

      {/* SUBTAB 5: SVG Architecture Blueprint & Verified Official Docs */}
      {subTab === "blueprint" && (
        <div className="space-y-4">
          <BlueprintSvg row={row} arch={cfg.arch} activeIdx={stageIdx} onSelectStage={setStageIdx} />

          {cfg.arch && (
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs space-y-2">
              <h3 className="text-sm font-extrabold">📐 {cfg.arch.name}</h3>
              <p className="text-[var(--muted)]">{cfg.arch.summary}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg bg-[var(--surface2)] p-2.5"><strong>KV/메모리:</strong> {cfg.arch.kvNote}</div>
                <div className="rounded-lg bg-[var(--surface2)] p-2.5"><strong>성능 핵심:</strong> {cfg.arch.perfNote}</div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <a
                  href={`https://huggingface.co/${repoId}/raw/main/config.json`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1 font-semibold text-[var(--accent)] hover:bg-[var(--surface2)]"
                >
                  HF config.json 원문 ↗
                </a>
                {cfg.arch.docs.map((d, i) => (
                  <a
                    key={i}
                    href={d.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-[var(--border)] px-2.5 py-1 font-semibold hover:bg-[var(--surface2)]"
                  >
                    {d.label} ↗
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
