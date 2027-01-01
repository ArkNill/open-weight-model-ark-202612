import React, { useMemo } from "react";
import {
  buildMacHwSpec,
  formatMacHwLabel,
  getMacChipsByGen,
  getMacClusterTpEff,
  inferMacChipFromHw,
  inferMacClusterLink,
  MAC_CLUSTER_LINKS,
  MAC_GENS,
} from "@core/appleSilicon";
import { fmtRam, getHwBudget } from "@core/presets";
import type { HwSpec, MacChipId, MacClusterLink, MacGen } from "@core/types";
import { useLocale } from "../i18n";

interface Props {
  hw: HwSpec;
  onChangeHw: (next: HwSpec) => void;
  compact?: boolean;
}

const NODE_COUNTS = [1, 2, 4, 8] as const;

export const MacSpecBuilder: React.FC<Props> = ({ hw, onChangeHw, compact = false }) => {
  const { locale } = useLocale();
  const isEn = locale === "en";

  const activeChip = useMemo(() => inferMacChipFromHw(hw), [hw]);
  const activeGen: MacGen = activeChip.gen;
  const activeNodes = Math.max(1, hw.gpus || 1);
  const perNodeRam = useMemo(() => {
    const raw = Math.max(8, Math.round(hw.ram / activeNodes));
    return activeChip.ramOptions.includes(raw) ? raw : activeChip.defaultRam;
  }, [hw.ram, activeNodes, activeChip]);
  const activeLink: MacClusterLink = useMemo(() => inferMacClusterLink(hw), [hw]);

  const genChips = useMemo(() => getMacChipsByGen(activeGen), [activeGen]);
  const budget = useMemo(() => getHwBudget(hw, locale), [hw, locale]);
  const tpEff = getMacClusterTpEff(activeNodes, activeLink);
  const effTotalBw = Math.round(activeChip.memBw * tpEff);

  const selectGen = (gen: MacGen) => {
    const chips = getMacChipsByGen(gen);
    const sameTier = chips.find((c) => c.tier === activeChip.tier) || chips[chips.length - 1] || chips[0];
    if (!sameTier) return;
    const nextRam = sameTier.ramOptions.includes(perNodeRam) ? perNodeRam : sameTier.defaultRam;
    onChangeHw(buildMacHwSpec(sameTier.id, nextRam, activeNodes, activeLink, hw));
  };

  const selectChip = (chipId: MacChipId) => {
    onChangeHw(buildMacHwSpec(chipId, perNodeRam, activeNodes, activeLink, hw));
  };

  const selectRam = (ramGb: number) => {
    onChangeHw(buildMacHwSpec(activeChip.id, ramGb, activeNodes, activeLink, hw));
  };

  const selectNodes = (nodes: number) => {
    const nextLink: MacClusterLink =
      nodes <= 1 ? "single" : activeLink === "single" ? activeChip.maxLink : activeLink;
    onChangeHw(buildMacHwSpec(activeChip.id, perNodeRam, nodes, nextLink, hw));
  };

  const selectLink = (link: MacClusterLink) => {
    const nextNodes = link === "single" ? 1 : activeNodes <= 1 ? 2 : activeNodes;
    onChangeHw(buildMacHwSpec(activeChip.id, perNodeRam, nextNodes, link, hw));
  };

  return (
    <div className="space-y-3 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/35 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-[var(--text)]">
            {isEn
              ? "🍎 Apple Silicon Detailed Builder (M1–M5 · Core Bin · RAM · Clustering)"
              : "🍎 Apple Silicon 세부 빌더 (M1~M5 · 칩/GPU 코어 · RAM · 클러스터링)"}
          </div>
          <p className="mt-0.5 text-2xs text-[var(--muted)]">
            {isEn
              ? "Bandwidth, GPU cores, Neural Accelerators (M5), and TB4/TB5 RDMA efficiency directly drive Roofline speed & CLI."
              : "세대·GPU 코어 비닝별 실제 메모리 대역폭(68~1,228 GB/s)·M5 Neural Accelerator·TB4/TB5 RDMA 효율이 속도 추정과 CLI에 즉시 반영됩니다."}
          </p>
        </div>
        <span className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-mono text-2xs font-bold text-[var(--accent)]">
          {formatMacHwLabel(hw, locale)}
        </span>
      </div>

      {/* Step 1: Generation (M1 ~ M5) */}
      <div className="space-y-1.5">
        <div className="text-2xs font-extrabold text-[var(--muted)]">
          {isEn ? "1. Chip Generation (M1–M5)" : "1. 세대 선택 (M1 ~ M5)"}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {MAC_GENS.map((g) => {
            const on = g.id === activeGen;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => selectGen(g.id)}
                aria-pressed={on}
                className={`min-h-[34px] rounded-lg border px-3 py-1 text-left transition ${
                  on
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]"
                }`}
              >
                <span className="text-xs font-extrabold">{g.label}</span>
                {!compact && (
                  <span className={`ml-1.5 text-3xs ${on ? "opacity-90" : "text-[var(--muted)]"}`}>
                    {isEn ? g.noteEn : g.noteKo}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Tier & GPU Core Bin */}
      <div className="space-y-1.5">
        <div className="text-2xs font-extrabold text-[var(--muted)]">
          {isEn
            ? "2. Tier & GPU Core Bin (Memory Bandwidth)"
            : "2. 칩 등급 · GPU 코어 비닝 (실측 메모리 대역폭)"}
        </div>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {genChips.map((c) => {
            const on = c.id === activeChip.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => selectChip(c.id)}
                aria-pressed={on}
                className={`rounded-lg border px-2.5 py-2 text-left transition ${
                  on
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]"
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs font-extrabold">
                  <span>{c.shortLabel}</span>
                  <span className="font-mono text-2xs">{c.memBw} GB/s</span>
                </div>
                <div className={`mt-0.5 text-3xs ${on ? "opacity-90" : "text-[var(--muted)]"}`}>
                  {c.cpuCores} · {c.gpuCores}c GPU
                  {c.neuralAccel ? " · NA" : ""} · {c.maxLink === "tb5_rdma" ? "TB5" : "TB4"}
                </div>
              </button>
            );
          })}
        </div>
        <p className="text-2xs text-[var(--muted)]">
          {isEn ? activeChip.noteEn : activeChip.noteKo}
        </p>
      </div>

      {/* Step 3 & 4: Per-Node RAM + Clustering */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1.5">
          <div className="text-2xs font-extrabold text-[var(--muted)]">
            {isEn ? "3. Unified RAM per Mac" : "3. 노드당 통합 메모리 (RAM)"}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {activeChip.ramOptions.map((r) => {
              const on = r === perNodeRam;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => selectRam(r)}
                  aria-pressed={on}
                  className={`min-h-[34px] rounded-lg border px-3 py-1 font-mono text-xs font-bold transition ${
                    on
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]"
                  }`}
                >
                  {r}GB
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-2xs font-extrabold text-[var(--muted)]">
            {isEn ? "4. Clustering (Nodes × Interconnect)" : "4. 클러스터링 (대수 × 연결 방식)"}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {NODE_COUNTS.map((n) => {
              const on = n === activeNodes;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => selectNodes(n)}
                  aria-pressed={on}
                  className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                    on
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]"
                  }`}
                >
                  {n === 1 ? (isEn ? "1 (Solo)" : "1대 단독") : isEn ? `${n}× Cluster` : `${n}대 연결`}
                </button>
              );
            })}
          </div>

          {activeNodes > 1 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {MAC_CLUSTER_LINKS.filter((l) => l.id !== "single").map((link) => {
                const unsupported = link.requiresTb5 && activeChip.maxLink !== "tb5_rdma";
                const on = activeLink === link.id;
                return (
                  <button
                    key={link.id}
                    type="button"
                    disabled={unsupported}
                    onClick={() => selectLink(link.id)}
                    aria-pressed={on}
                    title={
                      unsupported
                        ? isEn
                          ? `${activeChip.shortLabel} supports up to TB4 (TB5 requires M3 Ultra or M4/M5 Pro+)`
                          : `${activeChip.shortLabel}은(는) TB4까지 지원합니다 (TB5는 M3 Ultra·M4/M5 Pro 이상)`
                        : isEn
                          ? link.backendEn
                          : link.backendKo
                    }
                    className={`min-h-[30px] rounded-lg border px-2.5 py-1 text-2xs font-bold transition ${
                      unsupported
                        ? "cursor-not-allowed border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)] opacity-50 line-through"
                        : on
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]"
                    }`}
                  >
                    {isEn ? link.shortEn : link.shortKo} ({link.bwLabel.split(" ")[0]})
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Live Effective Spec Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-2xs tabular-nums">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-[var(--text)]">
            {isEn ? "Total Unified:" : "합산 통합메모리:"} {fmtRam(hw.ram)}
          </span>
          <span className="text-[var(--muted)]">
            ({isEn ? "GPU alloc" : "GPU 할당"} ~{budget.usableVram.toFixed(0)} GB)
          </span>
          <span className="text-[var(--border)]">·</span>
          <span className="font-mono font-bold text-[var(--accent)]">
            {isEn ? "Eff. BW" : "유효 대역폭"} {effTotalBw} GB/s
            {activeNodes > 1 ? ` (${tpEff.toFixed(2)}×)` : ""}
          </span>
          <span className="text-[var(--border)]">·</span>
          <span className="text-[var(--muted)]">
            {isEn
              ? MAC_CLUSTER_LINKS.find((l) => l.id === activeLink)?.backendEn
              : MAC_CLUSTER_LINKS.find((l) => l.id === activeLink)?.backendKo}
          </span>
        </div>
        <span className="text-3xs text-[var(--muted)]">
          {isEn
            ? "Note: Community benchmarks also include an early M6 reference sample."
            : "※ 커뮤니티 실측에는 차세대 M6 참고 표본 1건도 별도 수록되어 있습니다."}
        </span>
      </div>
    </div>
  );
};
