import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CRITICAL_ROLES,
  QUANT_OPTIONS,
  ROLE_META,
  XRAY_ROLE_KEYS,
  buildPracticalRecipes,
  buildPresetPlan,
  buildXrayAgentMarkdown,
  buildXrayCompactJson,
  fmtBytes,
  fmtGb,
  formatUnprobedByRoleSummary,
  getRoleBytes,
  simulateSurgeryAndQuant,
  type RolePlacement,
  type SurgeryPresetId,
  type SurgeryQuantPlan,
  type TargetQuantId,
  type XrayDetailV1,
  type XrayRoleKey,
} from "@core/xray";
import type { Locale } from "@core/types";
import {
  bumpClipboardReq,
  claimClipboardReq,
  isLatestClipboardReq,
  subscribeClipboardReq,
} from "@core/urlHistory";

interface Props {
  detail: XrayDetailV1;
  baseUrl: string;
  locale: Locale;
}

const PRESETS: { id: SurgeryPresetId; ko: string; en: string; hintKo: string; hintEn: string }[] = [
  { id: "original", ko: "원본 그대로", en: "Original", hintKo: "HF 원본 정밀도 · 전체 GPU", hintEn: "HF original precision" },
  { id: "dynamic_balanced", ko: "Dynamic 혼합양자화", en: "Dynamic Mixed Quant", hintKo: "라우터/정규화 보호 + 어텐션 Q6 + 전문가 Q4", hintEn: "Protect Router/Norm, Attn Q6, Experts Q4" },
  { id: "moe_gpu_ram_hybrid", ko: "MoE GPU+RAM 하이브리드", en: "MoE GPU+RAM Hybrid", hintKo: "핵심부 GPU + 전문가·메모리표 RAM 오프로드", hintEn: "Core on GPU + Experts & MemTable on RAM" },
  { id: "extreme_squeeze", ko: "극한 다이어트 (IQ3)", en: "Extreme Squeeze (IQ3)", hintKo: "전문가 IQ3 CPU + 비전/오디오/MTP 제거", hintEn: "Experts IQ3 CPU + Drop Vision/Audio/MTP" },
  { id: "text_only_lossless", ko: "텍스트 전용 무손실", en: "Text-Only Lossless", hintKo: "비전·오디오·MTP만 절제, 나머지 원본 유지", hintEn: "Drop Vision/Audio/MTP only, keep rest" },
];

export const SurgeryQuantLab: React.FC<Props> = ({ detail, baseUrl, locale }) => {
  const isEn = locale === "en";
  const defaultPreset: SurgeryPresetId = detail.isHelper
    ? "original"
    : detail.isMoe
      ? "moe_gpu_ram_hybrid"
      : "dynamic_balanced";
  const [activePreset, setActivePreset] = useState<SurgeryPresetId | "custom">(defaultPreset);
  const [plan, setPlan] = useState<SurgeryQuantPlan>(() => buildPresetPlan(defaultPreset, detail));
  const [copyState, setCopyState] = useState<{ key: string; status: "ok" | "fail"; slug: string } | null>(null);
  const [manualCopy, setManualCopy] = useState<{ label: string; text: string } | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const copySeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    const p: SurgeryPresetId = detail.isHelper ? "original" : detail.isMoe ? "moe_gpu_ram_hybrid" : "dynamic_balanced";
    setActivePreset(p);
    setPlan(buildPresetPlan(p, detail));
    if (isLatestClipboardReq(copySeqRef.current)) bumpClipboardReq();
    copySeqRef.current = 0;
    setCopyState(null);
    setManualCopy(null);
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [detail.slug, detail.isMoe, detail.isHelper]);

  useEffect(() => {
    mountedRef.current = true;
    const unsub = subscribeClipboardReq((seq) => {
      if (seq !== copySeqRef.current) setManualCopy(null);
    });
    return () => {
      unsub();
      mountedRef.current = false;
      if (isLatestClipboardReq(copySeqRef.current)) bumpClipboardReq();
      copySeqRef.current = 0;
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const sim = useMemo(() => simulateSurgeryAndQuant(detail, plan), [detail, plan]);
  const recipes = useMemo(() => buildPracticalRecipes(detail, plan), [detail, plan]);
  const activeRoles = useMemo(
    () => XRAY_ROLE_KEYS.filter((k) => getRoleBytes(detail.roleBytes, k) > 0),
    [detail.roleBytes],
  );

  // Lock helper repos, critical core roles, memory_table, AND unclassified `other` from manual drop!
  const isRoleDropLocked = (rk: XrayRoleKey) =>
    detail.isHelper || CRITICAL_ROLES.has(rk) || rk === "memory_table" || rk === "other";

  const applyPreset = (id: SurgeryPresetId) => {
    setActivePreset(id);
    setPlan(buildPresetPlan(id, detail));
  };

  const updateRoleQuant = (role: XrayRoleKey, quant: TargetQuantId) => {
    if (quant === "drop" && isRoleDropLocked(role)) return;
    setActivePreset("custom");
    setPlan((prev) => ({
      ...prev,
      roles: {
        ...prev.roles,
        [role]: {
          quant,
          placement:
            quant === "drop"
              ? "drop"
              : prev.roles[role]?.placement === "drop"
                ? ROLE_META[role].defaultPlacement
                : prev.roles[role]?.placement || "gpu",
        },
      },
    }));
  };

  const updateRolePlacement = (role: XrayRoleKey, placement: RolePlacement) => {
    if (placement === "drop" && isRoleDropLocked(role)) return;
    setActivePreset("custom");
    setPlan((prev) => ({
      ...prev,
      roles: {
        ...prev.roles,
        [role]: {
          quant: placement === "drop" ? "drop" : prev.roles[role]?.quant === "drop" ? "keep" : prev.roles[role]?.quant || "keep",
          placement,
        },
      },
    }));
  };

  // Race-safe clipboard copy (app-wide monotonic epoch + guarded execCommand fallback + manual selectable textarea on deny)
  const copyText = (key: string, text: string) => {
    const slugNow = detail.slug;
    const seq = claimClipboardReq();
    copySeqRef.current = seq;
    const isCurrent = () =>
      mountedRef.current && copySeqRef.current === seq && isLatestClipboardReq(seq);
    const finish = (status: "ok" | "fail") => {
      if (!isCurrent()) return;
      setCopyState({ key, status, slug: slugNow });
      if (status === "fail") {
        setManualCopy({ label: key, text });
      } else {
        setManualCopy(null);
      }
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        if (!isCurrent()) return;
        setCopyState((cur) => (cur?.key === key && cur.slug === slugNow ? null : cur));
      }, 2400);
    };
    const fallbackExecCopy = (): boolean => {
      if (!isCurrent()) return false;
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = isCurrent() ? document.execCommand("copy") : false;
        document.body.removeChild(ta);
        return ok;
      } catch {
        return false;
      }
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard
        .writeText(text)
        .then(() => finish("ok"))
        .catch(() => {
          // Verify latest request epoch BEFORE touching OS clipboard via execCommand
          if (!isCurrent()) return;
          finish(fallbackExecCopy() ? "ok" : "fail");
        });
    } else {
      finish(fallbackExecCopy() ? "ok" : "fail");
    }
  };

  const copyLabel = (key: string, fallback: string) => {
    if (copyState && copyState.key === key && copyState.slug === detail.slug) {
      return copyState.status === "ok"
        ? isEn
          ? "Copied ✓"
          : "복사됨 ✓"
        : isEn
          ? "Copy failed"
          : "복사 실패";
    }
    return fallback;
  };

  const maxLayerPrune = detail.isHelper ? 0 : Math.max(0, Math.min(24, detail.numLayers - 2));
  const deltaText =
    sim.savedPct === 0
      ? "0.0%"
      : sim.savedBytes > 0
        ? `-${sim.savedPct.toFixed(1)}%`
        : `+${Math.abs(sim.savedPct).toFixed(1)}%`;

  return (
    <div className="min-w-0 space-y-4">
      <div className="sr-only" aria-live="polite">
        {copyState ? (copyState.status === "ok" ? "Copied to clipboard" : "Clipboard copy failed") : ""}
      </div>

      {/* Simulator Card */}
      <div className="ark-card min-w-0 rounded-2xl p-3.5 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-[var(--text)]">
              {isEn ? "Re-Quantization · GPU/RAM Offload · Layer Surgery Lab" : "재양자화 · GPU/RAM 오프로드 · 레이어 깎기 시뮬레이터"}
            </h3>
            <p className="mt-0.5 text-3xs text-[var(--muted)]">
              {detail.propagatedTensors > 0
                ? isEn
                  ? "Weight-only estimate (excl. KV cache, runtime workspace & padding) computed per tensor group from representative shard headers + propagated metadata."
                  : "순수 가중치 용량 기준(KV 캐시·런타임 워크스페이스·패딩 제외) — 대표 샤드 실측 및 동일 구조 전파 메타데이터로 그룹별 계산합니다."
                : !detail.isComplete
                  ? isEn
                    ? "Weight-only partial sum (excl. KV cache, runtime workspace & padding) computed per tensor group from directly probed safetensors headers (unprobed tensors excluded at 0 B)."
                    : "순수 가중치 용량 기준(KV 캐시·런타임 워크스페이스·패딩 제외) — 직접 실측된 safetensors 헤더 기준 부분 합계입니다(미측정 텐서 0 B 제외)."
                  : isEn
                    ? "Weight-only estimate (excl. KV cache, runtime workspace & padding) computed per tensor group from exact safetensors metadata."
                    : "순수 가중치 용량 기준(KV 캐시·런타임 워크스페이스·패딩 제외) — 그룹별 실측 파라미터 수와 바이트로 직접 계산합니다."}
            </p>
          </div>
        </div>

        {detail.isHelper ? (
          <div className="mb-3 rounded-xl border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-3 py-2 text-2xs font-semibold text-[var(--b-warn-fg)]">
            {isEn
              ? "Helper / Speculative Drafter repo: standalone drop presets are disabled because this checkpoint is not an independent base LLM."
              : "추측 디코딩 보조(드래프터) 리포입니다. 독립 본체가 아니므로 본체용 자동 절제 프리셋이 비활성화됩니다."}
          </div>
        ) : null}

        {!detail.isComplete ? (
          <div className="mb-3 rounded-xl border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-3 py-2 text-2xs font-semibold text-[var(--b-warn-fg)]">
            {isEn
              ? `Partial header coverage (${detail.directTensors.toLocaleString()} direct / ${detail.propagatedTensors.toLocaleString()} propagated / ${detail.unprobedTensors.toLocaleString()} unprobed [${formatUnprobedByRoleSummary(detail, locale)}], balance ${detail.byteBalancePct ?? "-"}%) — unprobed tensors are excluded (0 B); affected offload/pruning totals are incomplete estimates.`
              : `부분 실측 모델(직접 ${detail.directTensors.toLocaleString()} · 전파 ${detail.propagatedTensors.toLocaleString()} · 미측정 ${detail.unprobedTensors.toLocaleString()}개 [${formatUnprobedByRoleSummary(detail, locale)}] · 정합 ${detail.byteBalancePct ?? "-"}%) — 미측정 텐서는 0 B로 제외되며 영향받는 역할의 오프로드·절제 합계는 부분 추정치입니다.`}
          </div>
        ) : null}

        {/* 1-Click Presets */}
        {!detail.isHelper ? (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={activePreset === p.id}
                onClick={() => applyPreset(p.id)}
                title={isEn ? p.hintEn : p.hintKo}
                className={`rounded-xl border px-2.5 py-1.5 text-3xs font-bold transition ${
                  activePreset === p.id
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                }`}
              >
                {isEn ? p.en : p.ko}
              </button>
            ))}
          </div>
        ) : null}

        {/* 4 Live KPI Cards */}
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-2.5">
            <div className="text-3xs font-semibold text-[var(--muted)]">{isEn ? "Result Weight Size" : "변환 후 가중치 용량"}</div>
            <div className="mt-0.5 font-mono text-base font-extrabold text-[var(--text)]">{fmtGb(sim.resultBytes)}</div>
            <div
              className={`font-mono text-3xs font-bold ${
                sim.savedBytes < 0 ? "text-[var(--warn)]" : sim.savedBytes > 0 ? "text-[var(--ok)]" : "text-[var(--muted)]"
              }`}
            >
              {deltaText}{" "}
              <span className="font-normal text-[var(--muted)]">({isEn ? "orig" : "원본"} {fmtGb(sim.origBytes)})</span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-2.5">
            <div className="text-3xs font-semibold text-[var(--muted)]">{isEn ? "GPU VRAM Resident" : "GPU VRAM 상주분"}</div>
            <div className="mt-0.5 font-mono text-base font-extrabold text-[var(--accent)]">{fmtGb(sim.gpuBytes)}</div>
            <div className="text-3xs text-[var(--muted)]">{isEn ? "Excl. KV cache" : "KV 캐시 별도"}</div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-2.5">
            <div className="text-3xs font-semibold text-[var(--muted)]">{isEn ? "CPU RAM / NVMe Offload" : "CPU RAM / NVMe 오프로드"}</div>
            <div className="mt-0.5 font-mono text-base font-extrabold text-[var(--b-ok-fg)]">{fmtGb(sim.cpuRamBytes)}</div>
            <div className="text-3xs text-[var(--muted)]">{isEn ? "Sparse Experts + MemTable" : "희소 전문가 · 메모리표"}</div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-2.5">
            <div className="text-3xs font-semibold text-[var(--muted)]">{isEn ? "Dropped / Pruned" : "모듈·층 절제 절감"}</div>
            <div className="mt-0.5 font-mono text-base font-extrabold text-[var(--b-custom-fg)]">
              {fmtGb(sim.droppedBytes + sim.layerPruneSavedBytes + sim.expertPruneSavedBytes)}
            </div>
            <div className="text-3xs text-[var(--muted)]">{isEn ? "Aux + Layer/REAP est." : "보조 + 층/REAP 용량추정"}</div>
          </div>
        </div>

        {/* Exact Layer Pruning & Integer REAP Capacity Steppers (mobile-safe flex-wrap!) */}
        {!detail.isHelper && (maxLayerPrune > 0 || (detail.isMoe && getRoleBytes(detail.roleBytes, "routed_expert") > 0)) ? (
          <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-2xs">
            {maxLayerPrune > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-[var(--text)]">
                  {isEn ? "Trailing Layer Prune:" : "후반 레이어 깎기:"}
                </span>
                <button
                  type="button"
                  aria-label={isEn ? "Decrease pruned layers" : "제거 층수 줄이기"}
                  onClick={() => {
                    setActivePreset("custom");
                    setPlan((p) => ({ ...p, prunedLayerCount: Math.max(0, p.prunedLayerCount - 1) }));
                  }}
                  className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono font-bold hover:border-[var(--accent)]"
                >
                  -
                </button>
                <span className="min-w-[44px] text-center font-mono font-extrabold text-[var(--accent)]">
                  -{plan.prunedLayerCount}L
                </span>
                <button
                  type="button"
                  aria-label={isEn ? "Increase pruned layers" : "제거 층수 늘리기"}
                  onClick={() => {
                    setActivePreset("custom");
                    setPlan((p) => ({ ...p, prunedLayerCount: Math.min(maxLayerPrune, p.prunedLayerCount + 1) }));
                  }}
                  className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono font-bold hover:border-[var(--accent)]"
                >
                  +
                </button>
                {sim.prunedLayerIndices.length > 0 ? (
                  <span className="font-mono text-3xs text-[var(--ok)]">
                    (L{sim.prunedLayerIndices[0]}
                    {sim.prunedLayerIndices.length > 1 ? `..L${sim.prunedLayerIndices[sim.prunedLayerIndices.length - 1]}` : ""}: -
                    {fmtBytes(sim.layerPruneSavedBytes)})
                  </span>
                ) : null}
              </div>
            ) : null}

            {detail.isMoe && getRoleBytes(detail.roleBytes, "routed_expert") > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-[var(--text)]">
                  {isEn ? "REAP Expert Prune (est.):" : "REAP 전문가 가지치기(용량추정):"}
                </span>
                {[0, 15, 25, 35, 50].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    aria-pressed={plan.prunedExpertPct === pct}
                    onClick={() => {
                      setActivePreset("custom");
                      setPlan((p) => ({ ...p, prunedExpertPct: pct }));
                    }}
                    className={`rounded-md px-2 py-0.5 font-mono text-3xs font-bold ${
                      plan.prunedExpertPct === pct
                        ? "bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                    }`}
                  >
                    {pct === 0 ? "0%" : `-${pct}%`}
                  </button>
                ))}
                {sim.prunedExpertsInt > 0 ? (
                  <span className="font-mono text-3xs text-[var(--ok)]">
                    (-{sim.prunedExpertsInt}E → {sim.remainingExpertsInt}E · -{fmtBytes(sim.expertPruneSavedBytes)})
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Role-by-Role Interactive Table */}
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full border-collapse text-left text-2xs">
            <thead className="bg-[var(--surface2)] text-3xs text-[var(--muted)]">
              <tr>
                <th className="px-2.5 py-2 font-bold">{isEn ? "Tensor Group" : "텐서 그룹"}</th>
                <th className="px-2 py-2 text-right font-bold">{isEn ? "Original" : "원본 용량"}</th>
                <th className="px-2 py-2 font-bold">{isEn ? "Target Quant" : "목표 양자화"}</th>
                <th className="px-2 py-2 font-bold">{isEn ? "Placement" : "배치 (GPU/RAM)"}</th>
                <th className="px-2.5 py-2 text-right font-bold">{isEn ? "Result" : "변환 후"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {activeRoles.map((rk) => {
                const meta = ROLE_META[rk];
                const outcome = sim.byRole.find((r) => r.role === rk)!;
                const item = plan.roles[rk] || { quant: "keep", placement: "gpu" };
                const lockDrop = isRoleDropLocked(rk);
                return (
                  <tr key={rk} className="hover:bg-[var(--surface2)]/60">
                    <td className="px-2.5 py-2">
                      <div className="font-bold text-[var(--text)]">{isEn ? meta.labelEn : meta.labelKo}</div>
                      <div className="text-3xs text-[var(--muted)]">
                        {isEn ? meta.quantAdviceEn : meta.quantAdviceKo}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-[var(--muted)]">
                      {fmtBytes(outcome.origBytes)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2">
                      <select
                        aria-label={`${meta.labelEn} target quantization`}
                        value={item.quant}
                        onChange={(e) => updateRoleQuant(rk, e.target.value as TargetQuantId)}
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 font-mono text-3xs font-bold text-[var(--text)]"
                      >
                        {QUANT_OPTIONS.filter((q) => !(lockDrop && q.id === "drop")).map((q) => (
                          <option key={q.id} value={q.id}>
                            {isEn ? `${q.shortEn}${q.bpw ? ` (${q.bpw}b)` : ""}` : q.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2">
                      <div className="inline-flex overflow-hidden rounded-lg border border-[var(--border)] text-3xs font-bold">
                        {(["gpu", "cpu_ram", "drop"] as RolePlacement[]).map((pl) => {
                          const dis = pl === "drop" && lockDrop;
                          const active = item.placement === pl;
                          return (
                            <button
                              key={pl}
                              type="button"
                              disabled={dis}
                              aria-pressed={active}
                              title={dis ? (isEn ? "Required core weight (cannot drop)" : "필수 핵심 가중치(삭제 잠금)") : undefined}
                              onClick={() => updateRolePlacement(rk, pl)}
                              className={`px-2 py-1 transition ${
                                dis
                                  ? "cursor-not-allowed bg-[var(--surface2)] text-[var(--muted)]/40"
                                  : active
                                    ? pl === "drop"
                                      ? "bg-[var(--b-err-bg)] text-[var(--b-err-fg)]"
                                      : "bg-[var(--accent)] text-[var(--on-accent)]"
                                    : "bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
                              }`}
                            >
                              {pl === "gpu" ? "GPU" : pl === "cpu_ram" ? "RAM" : isEn ? "Drop" : "제거"}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono font-extrabold text-[var(--text)]">
                      {outcome.placement === "drop" ? (
                        <span className="text-[var(--b-err-fg)]">0 B</span>
                      ) : (
                        fmtBytes(outcome.newBytes)
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Strict grid-cols-1 lg:grid-cols-2 + min-w-0 max-w-full so 320px/390px mobile NEVER overflows! */}
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">
        {/* Card 1: Exact Observed Non-Overlapping HF Safetensors Regexes */}
        <div className="ark-card min-w-0 max-w-full overflow-hidden rounded-2xl p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h4 className="text-xs font-extrabold text-[var(--text)]">
                {isEn ? "Real HF Safetensors Regex (Exact Observed Pin)" : "실측 HF Safetensors 정규식 (원본 1:1 핀 · 비중첩)"}
              </h4>
              <p className="text-3xs text-[var(--muted)]">
                {isEn
                  ? "Exact backbone-pinned Protect / Routed / RAM-Offload / Selected-Drop sets (excludes layer-prune & REAP expert IDs)"
                  : "백본 층 번호 고정 · 무손실 보호/전문가/오프로드/선택절제 식 (층 삭제·REAP 전문가 번호는 별도 지정 필요)"}
              </p>
            </div>
            <button
              type="button"
              disabled={recipes.hfUnsupportedDropRoles.length > 0}
              onClick={() =>
                copyText(
                  "hf",
                  `# Protect (Router/Norm/Embed/Head/Shared/First-K Dense)\n${recipes.hfProtectRegex}\n\n# Routed Experts (Quant/Offload Target)\n${recipes.hfExpertRegex}\n\n# O(1) Lookup Memory Table (RAM Offload Only — Do Not Drop)\n${recipes.hfOffloadRegex}\n\n# Optional Selected Drop (Vision/Audio/MTP)\n${recipes.hfDropRegex}`,
                )
              }
              className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-3xs font-bold hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {copyLabel("hf", isEn ? "Copy" : "복사")}
            </button>
          </div>
          {recipes.hfUnsupportedDropRoles.length > 0 ? (
            <div className="mb-2 rounded-lg border border-[var(--warn)]/40 bg-[var(--b-warn-bg)] px-2.5 py-1.5 text-3xs font-semibold text-[var(--b-warn-fg)]">
              {isEn
                ? `Manual Drop on non-auxiliary roles (${recipes.hfUnsupportedDropRoles.join(", ")}) is simulation-only — HF Drop regex only covers Vision/Audio/MTP, so copy is disabled.`
                : `보조 3종(Vision/Audio/MTP) 외 역할(${recipes.hfUnsupportedDropRoles.join(", ")})의 수동 Drop은 시뮬레이션 전용입니다. 복사식 오적용을 막기 위해 복사를 비활성화했습니다.`}
            </div>
          ) : null}
          <pre className="max-w-full overflow-x-auto rounded-xl bg-[var(--surface2)] p-2.5 font-mono text-3xs leading-relaxed text-[var(--text)]">
{`# Protect (Router / Norm / Embed / Head / Shared / First-K Dense)
${recipes.hfProtectRegex}

# Routed Experts (${detail.expertLayout})
${recipes.hfExpertRegex}

# O(1) Memory Table (RAM Offload — Do Not Drop)
${recipes.hfOffloadRegex}

# Selected Optional Drop (Vision / Audio / MTP)
${recipes.hfDropRegex}`}
          </pre>
        </div>

        {/* Card 2: Single-line llama.cpp -ot + Separate LoRA target_modules Card */}
        <div className="ark-card min-w-0 max-w-full space-y-3 overflow-hidden rounded-2xl p-3.5">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-xs font-extrabold text-[var(--text)]">
                  {isEn ? "llama.cpp / ik_llama.cpp -ot Flags (Plan-Synced)" : "llama.cpp / ik_llama.cpp -ot 옵션 (배치 연동)"}
                </h4>
                <p className="text-3xs text-[var(--muted)]">{isEn ? recipes.llamaCppNoteEn : recipes.llamaCppNoteKo}</p>
              </div>
              <button
                type="button"
                disabled={recipes.llamaCppCopyDisabled}
                onClick={() => copyText("ot", recipes.llamaCppCommand)}
                className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-3xs font-bold hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {copyLabel("ot", isEn ? "Copy -ot" : "-ot 복사")}
              </button>
            </div>
            <pre className="max-w-full overflow-x-auto rounded-xl bg-[var(--surface2)] p-2.5 font-mono text-3xs leading-relaxed text-[var(--text)]">
              {recipes.llamaCppCommand}
            </pre>
          </div>

          <div className="min-w-0 border-t border-[var(--border)] pt-3">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-xs font-extrabold text-[var(--text)]">
                  {isEn ? "Observed LoRA Linear Module Leaves" : "실측 LoRA 선형 모듈 후보 (전 프로필 스캔)"}
                </h4>
                <p className="text-3xs text-[var(--muted)]">
                  {isEn ? "Biases, norms, scales & packed block suffixes excluded (verify PEFT runtime class)" : "bias·norm·scale·패킹 접미사 제외 (런타임 PEFT 모듈명 확인 필요)"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText("lora", `attn=${recipes.loraAttnOnly}\nall_linear=${recipes.loraAllLinear}`)}
                className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-3xs font-bold hover:border-[var(--accent)]"
              >
                {copyLabel("lora", isEn ? "Copy LoRA" : "LoRA 복사")}
              </button>
            </div>
            <pre className="max-w-full overflow-x-auto rounded-xl bg-[var(--surface2)] p-2.5 font-mono text-3xs leading-relaxed text-[var(--text)]">
{`attn_only  = ${recipes.loraAttnOnly}
all_linear = ${recipes.loraAllLinear}`}
            </pre>
          </div>
        </div>
      </div>

      {/* Card 3: True Compact AI/Agent Context Export + Manual Copy Fallback */}
      <div className="ark-card space-y-2.5 rounded-2xl p-3.5">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-extrabold text-[var(--text)]">
              {isEn
                ? `Compact AI / Agent Context Export (${new TextEncoder().encode(buildXrayCompactJson(detail)).length.toLocaleString()} B JSON)`
                : `AI · 코딩 에이전트용 압축 스펙 복사 (JSON ${new TextEncoder().encode(buildXrayCompactJson(detail)).length.toLocaleString()} B)`}
            </div>
            <p className="mt-0.5 text-3xs text-[var(--muted)]">
              {isEn
                ? "Exports original HF spec, upstream license, capped schedule preview & full JSON URL (does not inline full profiles)."
                : "원본 HF 스펙·업스트림 라이선스·상위 8구간 층 스케줄·상세 JSON 링크만 담아 토큰 낭비 없이 주입합니다."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => copyText("md", buildXrayAgentMarkdown(detail, locale))}
              className="rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--on-accent)] transition hover:opacity-90"
            >
              {copyLabel("md", isEn ? "Copy AI Spec (MD)" : "AI용 스펙 복사 (MD)")}
            </button>
            <button
              type="button"
              onClick={() => copyText("json", buildXrayCompactJson(detail))}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs font-bold text-[var(--text)] transition hover:border-[var(--accent)]"
            >
              {copyLabel("json", isEn ? "Copy Compact JSON" : "압축 JSON 복사")}
            </button>
            <a
              href={`${baseUrl}data/xray/${encodeURIComponent(detail.slug)}.json`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 font-mono text-xs font-bold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
            >
              {isEn ? "Full JSON ↗" : "원본 상세 JSON ↗"}
            </a>
          </div>
        </div>
        {manualCopy ? (
          <div className="rounded-xl border border-[var(--warn)]/40 bg-[var(--surface2)] p-2.5">
            <div className="mb-1 flex items-center justify-between gap-2 text-3xs font-bold text-[var(--b-warn-fg)]">
              <span>
                {isEn
                  ? "Clipboard permission blocked — select and copy manually below:"
                  : "브라우저 클립보드 권한이 차단되었습니다. 아래 영역에서 직접 선택해 복사하세요:"}
              </span>
              <button
                type="button"
                onClick={() => setManualCopy(null)}
                className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[var(--text)]"
              >
                {isEn ? "Close" : "닫기"}
              </button>
            </div>
            <textarea
              readOnly
              rows={5}
              value={manualCopy.text}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 font-mono text-3xs text-[var(--text)]"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
};
