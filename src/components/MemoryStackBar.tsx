import React from "react";
import { NVME_SPILL_THRESHOLD_GB } from "@core/perf";
import { fmtRam, fmtSpillDecimal, getHwBudget, getSingleNodeHwBudget } from "@core/presets";
import type { HwSpec, PerfResult } from "@core/types";
import { useLocale } from "../i18n";

interface Props {
  perf: PerfResult;
  simHw: HwSpec;
  compact?: boolean;
  isMedia?: boolean;
  supportsOffload?: boolean;
  supportsNvme?: boolean;
}

export const MemoryStackBar: React.FC<Props> = ({
  perf,
  simHw,
  compact = false,
  isMedia = false,
  supportsOffload = true,
  supportsNvme = true,
}) => {
  const { locale, t } = useLocale();
  const isLocalSingleDevice =
    (simHw.gpus || 1) > 1 &&
    ((perf.kind === "llm" && Boolean(perf.localSingleNode)) ||
      (perf.kind === "media" && perf.mediaMultiScopeKind === "local_single_device"));
  const totalBudget = getHwBudget(simHw, locale);
  const budget = isLocalSingleDevice ? getSingleNodeHwBudget(simHw, locale) : totalBudget;
  const wGb = Math.max(0, perf.vramWeightGb || 0);
  const kvGb = Math.max(0, perf.vramKvGb || 0);
  const spGb = Math.max(0, perf.vramSpecGb || 0);
  const fixedVramGb = perf.kind === "llm" ? Math.max(0, perf.vramFixedGb || 0) : 0;
  const fixedRamGb = perf.kind === "llm" ? Math.max(0, perf.ramFixedGb || 0) : 0;
  const ramGb = Math.max(0, (perf.ramOffloadGb || 0) + fixedRamGb);
  const ssdGb = Math.max(0, perf.ssdSpillGb || 0);
  const total = wGb + kvGb + spGb + fixedVramGb + ramGb + ssdGb;
  const isTensorFoldUnverified =
    perf.kind === "llm" && perf.memoryUnsupportedReason === "tensorfold_unverified";

  if (!Number.isFinite(total) || total <= 0) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs text-[var(--muted)]">
        {locale === "en" ? `${t("memStackTitle")}: N/A` : `${t("memStackTitle")}: 산출 불가`}
      </div>
    );
  }

  const isMediaTePeak = perf.kind === "media" && perf.peakStage === "te";
  const segments = [
    {
      key: "vram_w",
      label: isMediaTePeak
        ? locale === "en"
          ? "GPU Pool (TE Peak)"
          : "GPU 풀 (TE 피크)"
        : budget.isUnified
          ? locale === "en"
            ? "GPU Pool Weights"
            : "GPU 풀 가중치"
          : t("memVramWeight"),
      gb: wGb,
      color: "var(--accent)",
      cls: "",
    },
    {
      key: "vram_kv",
      label:
        isMedia || perf.kind === "media"
          ? locale === "en"
            ? "Activations / VAE"
            : "활성·VAE/작업"
          : perf.kind !== "llm"
            ? locale === "en"
              ? "Work Buffer / Act"
              : "작업 버퍼/활성"
            : t("kvCache"),
      gb: kvGb,
      color: "#22d3ee",
      cls: "",
    },
    {
      key: "vram_sp",
      label: locale === "en" ? "Spec / Aux" : "투기/보조",
      gb: spGb,
      color: "#a78bfa",
      cls: "",
    },
    {
      key: "vram_fix",
      label: locale === "en" ? "Act / Proj" : "활성·프로젝터",
      gb: fixedVramGb,
      color: "#38bdf8",
      cls: "",
    },
    {
      key: "ram",
      label: !supportsOffload
        ? locale === "en"
          ? "Over VRAM (No Offload)"
          : "VRAM 초과 (오프로드 미지원)"
        : t("memRamOffload"),
      gb: ramGb,
      color: "var(--warn)",
      cls: "",
    },
    {
      key: "ssd",
      label: isTensorFoldUnverified
        ? locale === "en"
          ? "Over VRAM (No Verified Offload)"
          : "VRAM 초과 (검증 경로 없음)"
        : !supportsOffload
          ? locale === "en"
            ? "Over VRAM (No Offload)"
            : "VRAM 초과 (오프로드 미지원)"
          : !supportsNvme
            ? locale === "en"
              ? "Over Memory (No NVMe)"
              : "메모리 초과 (NVMe 미지원)"
            : t("memNvmeSpill"),
      gb: ssdGb,
      color: "var(--err)",
      cls: "nvme-hatch",
    },
  ].filter((s) => (s.key === "ssd" || s.key === "ram" ? s.gb > 1e-4 : s.gb > 0.01));

  const vramSum = wGb + kvGb + spGb + fixedVramGb;
  const vramBudgetNote = budget.isCpuOnly
    ? locale === "en"
      ? `CPU Only · Usable RAM ~${budget.usableRam.toFixed(0)}G`
      : `CPU 전용 · 가용 RAM ~${budget.usableRam.toFixed(0)}G`
    : isLocalSingleDevice
      ? budget.isUnified
        ? locale === "en"
          ? `Local 1/${simHw.gpus} node ${fmtRam(budget.ramTotal)} (GPU pool ~${budget.usableVram.toFixed(0)}G · Cluster ${fmtRam(totalBudget.ramTotal)})`
          : `로컬 1/${simHw.gpus}노드 ${fmtRam(budget.ramTotal)} (GPU 할당 ~${budget.usableVram.toFixed(0)}G · 보유 총량 ${fmtRam(totalBudget.ramTotal)})`
        : locale === "en"
          ? `Local 1/${simHw.gpus} GPU (Usable VRAM ~${budget.usableVram.toFixed(1)}G · Usable RAM ~${budget.usableRam.toFixed(0)}G)`
          : `로컬 1/${simHw.gpus} GPU (단일 가용 VRAM ~${budget.usableVram.toFixed(1)}G · 가용 RAM ~${budget.usableRam.toFixed(0)}G)`
      : budget.isUnified
        ? locale === "en"
          ? `Unified ${fmtRam(budget.ramTotal)} (GPU pool ~${budget.usableVram.toFixed(0)}G)`
          : `통합 메모리 ${fmtRam(budget.ramTotal)} (GPU 할당 ~${budget.usableVram.toFixed(0)}G)`
        : locale === "en"
          ? `Usable VRAM ~${budget.usableVram.toFixed(1)}G · Usable RAM ~${budget.usableRam.toFixed(0)}G`
          : `가용 VRAM ~${budget.usableVram.toFixed(1)}G · 가용 RAM ~${budget.usableRam.toFixed(0)}G`;

  return (
    <div
      className={`flex h-full flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface2)] ${compact ? "p-2.5" : "p-3"} text-xs`}
    >
      <div>
        {compact ? (
          <div className="space-y-0.5">
            <div className="font-bold">🧱 {t("memStackTitle")}</div>
            <div className="whitespace-nowrap font-mono text-2xs text-[var(--muted)] tabular-nums">
              {locale === "en" ? `Total ${total.toFixed(1)} GB` : `합계 ${total.toFixed(1)} GB`}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-bold">
              🧱 {t("memStackTitle")}{" "}
              <span className="whitespace-nowrap font-mono tabular-nums text-[var(--muted)]">
                ({locale === "en" ? `Total ${total.toFixed(1)} GB` : `합계 ${total.toFixed(1)} GB`})
              </span>
            </span>
            <span className="text-2xs text-[var(--muted)]">{vramBudgetNote}</span>
          </div>
        )}

        {/* 5-segment 100% composition bar (exact proportion, no fake minimum widths) */}
        <div
          className="mt-1.5 flex h-3 w-full overflow-hidden rounded-full bg-[var(--surface)]"
          role="img"
          aria-label={
            locale === "en"
              ? `Memory allocation total ${total.toFixed(1)}GB: ${segments.map((s) => `${s.label} ${fmtSpillDecimal(s.gb, "GB")}`).join(", ")}`
              : `적재 구성 총 ${total.toFixed(1)}GB: ${segments.map((s) => `${s.label} ${fmtSpillDecimal(s.gb, "GB")}`).join(", ")}`
          }
        >
          {segments.map((s) => {
            const pct = (s.gb / total) * 100;
            return (
              <div
                key={s.key}
                className={`h-full ${s.cls}`}
                style={{ width: `${pct.toFixed(2)}%`, backgroundColor: s.cls ? undefined : s.color }}
                title={`${s.label}: ${s.gb.toFixed(2)} GB (${pct.toFixed(1)}%)`}
              />
            );
          })}
        </div>

        {/* Color-independent numeric legend */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs tabular-nums">
          {segments.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-xs ${s.cls}`}
                style={{ backgroundColor: s.cls ? undefined : s.color }}
              />
              <span className="text-[var(--muted)]">{s.label}</span>
              <strong>{fmtSpillDecimal(s.gb)}</strong>
            </span>
          ))}
        </div>
      </div>

      {!compact && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-1.5 text-2xs text-[var(--muted)] tabular-nums">
          <span>
            {budget.isCpuOnly
              ? locale === "en"
                ? `RAM loaded ${fmtSpillDecimal(ramGb)} / usable ~${budget.usableRam.toFixed(0)}G`
                : `RAM 적재 ${fmtSpillDecimal(ramGb)} / 가용 ~${budget.usableRam.toFixed(0)}G`
              : isLocalSingleDevice
                ? budget.isUnified
                  ? locale === "en"
                    ? `Local 1-node pool ${vramSum.toFixed(1)}G / ~${budget.usableVram.toFixed(0)}G (Cluster ${fmtRam(totalBudget.ramTotal)})`
                    : `로컬 1노드 적재 ${vramSum.toFixed(1)}G / ~${budget.usableVram.toFixed(0)}G (보유 총량 ${fmtRam(totalBudget.ramTotal)})`
                  : locale === "en"
                    ? `Local 1-GPU VRAM ${vramSum.toFixed(1)}G / ~${budget.usableVram.toFixed(1)}G · RAM ${fmtSpillDecimal(ramGb)} / ~${budget.usableRam.toFixed(0)}G`
                    : `로컬 1-GPU VRAM ${vramSum.toFixed(1)}G / ~${budget.usableVram.toFixed(1)}G · RAM ${fmtSpillDecimal(ramGb)} / ~${budget.usableRam.toFixed(0)}G`
                : budget.isUnified
                  ? locale === "en"
                    ? `Unified pool ${vramSum.toFixed(1)}G / GPU pool ~${budget.usableVram.toFixed(0)}G`
                    : `통합 풀 적재 ${vramSum.toFixed(1)}G / GPU 할당 ~${budget.usableVram.toFixed(0)}G`
                  : `VRAM ${vramSum.toFixed(1)}G / ~${budget.usableVram.toFixed(1)}G · RAM ${fmtSpillDecimal(ramGb)} / ~${budget.usableRam.toFixed(0)}G`}
          </span>
          {!supportsOffload && ramGb + ssdGb > 1e-4 ? (
            <span className="font-bold text-[var(--err)]">
              {isTensorFoldUnverified
                ? locale === "en"
                  ? `⚠ Over VRAM ${fmtSpillDecimal(ramGb + ssdGb)} (No Verified Offload Path)`
                  : `⚠ VRAM 한도 초과 ${fmtSpillDecimal(ramGb + ssdGb)} (검증 오프로드 경로 없음)`
                : locale === "en"
                  ? `⚠ Over VRAM ${fmtSpillDecimal(ramGb + ssdGb)} (Engine Requires Full VRAM)`
                  : `⚠ VRAM 한도 초과 ${fmtSpillDecimal(ramGb + ssdGb)} (오프로드 미지원)`}
            </span>
          ) : !supportsNvme && ssdGb > 1e-4 ? (
            <span className="font-bold text-[var(--err)]">
              {locale === "en"
                ? `⚠ Over Memory ${fmtSpillDecimal(ssdGb)} (Engine Does Not Support NVMe)`
                : `⚠ 메모리 한도 초과 ${fmtSpillDecimal(ssdGb)} (NVMe 미지원)`}
            </span>
          ) : ssdGb > NVME_SPILL_THRESHOLD_GB ? (
            <span className="font-bold text-[var(--err)]">
              {locale === "en"
                ? `⚠ NVMe Spill ${ssdGb.toFixed(1)}G (Disk Streaming Bottleneck)`
                : `⚠ NVMe 스필 ${ssdGb.toFixed(1)}G (디스크 스트리밍 병목)`}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
};
