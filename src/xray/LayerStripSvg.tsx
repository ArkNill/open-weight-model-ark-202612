import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  MIXER_META,
  ROLE_META,
  XRAY_ROLE_KEYS,
  computeRoleShareOfMeasured,
  computeRoleShareOfTotal,
  fmtBytes,
  fmtGb,
  formatUnprobedByRoleSummary,
  getRoleBytes,
  getRoleUnprobedCount,
  type XrayDetailV1,
  type XrayLayer,
} from "@core/xray";
import type { Locale } from "@core/types";

export type StripColorMode = "arch" | "quant" | "bytes" | "sensitivity";

export type SelectedBlockTarget =
  | { kind: "layer"; index: number }
  | { kind: "aux"; block: string }
  | { kind: "mtp"; index: number };

interface Props {
  detail: XrayDetailV1;
  selected: SelectedBlockTarget;
  onSelect: (target: SelectedBlockTarget) => void;
  theme: "dark" | "light";
  locale: Locale;
}

function quantColor(q: string, isDark: boolean): string {
  const u = q.toUpperCase();
  if (u === "MIXED") return isDark ? "#c084fc" : "#7e22ce";
  if (u.includes("F32") || u.includes("FP32")) return isDark ? "#f87171" : "#b91c1c";
  if (u.includes("BF16") || u.includes("F16")) return isDark ? "#60a5fa" : "#1d4ed8";
  if (u.includes("MXFP8") || u.includes("FP8") || u.includes("INT8") || u === "I8") return isDark ? "#34d399" : "#047857";
  if (u.includes("MXFP4") || u.includes("FP4") || u.includes("INT4") || u.includes("TERNARY")) return isDark ? "#fbbf24" : "#b45309";
  return isDark ? "#94a3b8" : "#475569";
}

function sensitivityColor(layer: XrayLayer, isDark: boolean): string {
  if (layer.hasMemoryTable) return isDark ? "#c084fc" : "#6d28d9";
  if (layer.sensitivity === "high" || layer.ffnKind === "dense") return isDark ? "#fbbf24" : "#b45309";
  if (layer.ffnKind === "moe") return isDark ? "#4ade80" : "#15803d";
  return isDark ? "#38bdf8" : "#0369a1";
}

function bytesHeatColor(bytes: number, maxBytes: number, isDark: boolean): string {
  const ratio = maxBytes > 0 ? Math.min(1, bytes / maxBytes) : 0;
  if (ratio >= 0.8) return isDark ? "#f472b6" : "#9d174d";
  if (ratio >= 0.45) return isDark ? "#fbbf24" : "#b45309";
  if (ratio >= 0.2) return isDark ? "#38bdf8" : "#0369a1";
  return isDark ? "#64748b" : "#64748b";
}

/** Always color by mixer first so Dense hybrid models (e.g. Gemma 4 SWA vs Full) remain distinct! */
function archLayerColor(layer: XrayLayer, isDark: boolean): string {
  if (layer.hasMemoryTable) return isDark ? "#c084fc" : "#6d28d9";
  const m = MIXER_META[layer.mixerKind];
  if (m && layer.mixerKind !== "none") return isDark ? m.colorDark : m.colorLight;
  if (layer.ffnKind === "dense") return isDark ? "#a3e635" : "#4d7c0f";
  return isDark ? "#4ade80" : "#15803d";
}

export const LayerStripSvg: React.FC<Props> = ({ detail, selected, onSelect, theme, locale }) => {
  const isDark = theme === "dark";
  const isEn = locale === "en";
  const [colorMode, setColorMode] = useState<StripColorMode>("arch");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const layerRefs = useRef<Map<number, SVGGElement>>(new Map());
  const pendingFocusLayerRef = useRef<number | null>(null);

  const layers = detail.layers;
  const maxLayerBytes = useMemo(() => Math.max(1, ...layers.map((l) => l.totalBytes)), [layers]);

  const activeLayerPos = useMemo(() => {
    if (selected.kind !== "layer") return -1;
    return layers.findIndex((l) => l.index === selected.index);
  }, [layers, selected]);

  // Move real DOM focus + scroll into view on keyboard Arrow/Home/End navigation!
  useEffect(() => {
    if (selected.kind !== "layer") return;
    if (pendingFocusLayerRef.current !== selected.index) return;
    pendingFocusLayerRef.current = null;
    const el = layerRefs.current.get(selected.index);
    if (el) {
      el.focus({ preventScroll: false });
      if (typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
  }, [selected]);

  const selectLayerViaKeyboard = (layerIndex: number) => {
    pendingFocusLayerRef.current = layerIndex;
    onSelect({ kind: "layer", index: layerIndex });
  };

  const stepLayer = (delta: number, fromKeyboard = false) => {
    if (!layers.length) return;
    const curPos = activeLayerPos >= 0 ? activeLayerPos : 0;
    const nextPos = (curPos + delta + layers.length) % layers.length;
    const nextIdx = layers[nextPos].index;
    if (fromKeyboard) selectLayerViaKeyboard(nextIdx);
    else onSelect({ kind: "layer", index: nextIdx });
  };

  const padX = 16;
  const topY = 26;
  const barH = 74;
  const n = Math.max(1, layers.length);
  const slotW = n <= 36 ? 22 : n <= 64 ? 14 : 10;
  const gap = n <= 36 ? 4 : n <= 64 ? 3 : 2;
  const innerW = n * slotW + Math.max(0, n - 1) * gap;
  const svgW = Math.max(520, innerW + padX * 2);
  const svgH = topY + barH + 34;

  const hoveredLayer = hoveredIdx !== null ? layers.find((l) => l.index === hoveredIdx) || null : null;

  const roleSegments = useMemo(() => {
    return XRAY_ROLE_KEYS.map((k) => {
      const bytes = getRoleBytes(detail.roleBytes, k);
      const wholePct = computeRoleShareOfTotal(detail, k);
      const measPct = computeRoleShareOfMeasured(detail, k);
      const unprobed = getRoleUnprobedCount(detail, k);
      return { role: k, bytes, wholePct, measPct, unprobed, meta: ROLE_META[k] };
    })
      .filter((s) => s.bytes > 0 || s.unprobed > 0)
      .sort((a, b) => b.bytes - a.bytes);
  }, [detail]);

  const auxByKind = useMemo(() => {
    const map = new Map<string, (typeof detail.auxBlocks)[number]>();
    for (const b of detail.auxBlocks) if (b.block) map.set(b.block, b);
    return map;
  }, [detail.auxBlocks]);

  const modes: { id: StripColorMode; ko: string; en: string }[] = [
    { id: "arch", ko: "믹서·구조별", en: "Mixer & Arch" },
    { id: "quant", ko: "원본 정밀도", en: "Original Quant" },
    { id: "bytes", ko: "용량 히트맵", en: "Byte Heatmap" },
    { id: "sensitivity", ko: "보호 구간(휴리스틱)", en: "Sensitivity (Heuristic)" },
  ];

  const fillFor = (l: XrayLayer): string => {
    if (colorMode === "quant") return quantColor(l.dominantQuant, isDark);
    if (colorMode === "bytes") return bytesHeatColor(l.totalBytes, maxLayerBytes, isDark);
    if (colorMode === "sensitivity") return sensitivityColor(l, isDark);
    return archLayerColor(l, isDark);
  };

  // Dynamic legend for current colorMode
  const legendItems = useMemo(() => {
    if (colorMode === "arch") {
      return detail.mixerKinds.map((mk) => {
        const m = MIXER_META[mk] || MIXER_META.none;
        return { color: isDark ? m.colorDark : m.colorLight, label: m.short };
      });
    }
    if (colorMode === "quant") {
      const qs = Array.from(new Set(layers.map((l) => l.dominantQuant)));
      return qs.map((q) => ({ color: quantColor(q, isDark), label: q }));
    }
    if (colorMode === "sensitivity") {
      return [
        { color: isDark ? "#fbbf24" : "#b45309", label: isEn ? "High / Dense" : "보호 권장(Dense)" },
        { color: isDark ? "#4ade80" : "#15803d", label: isEn ? "MoE Quant Target" : "MoE 압축 대상" },
        { color: isDark ? "#c084fc" : "#6d28d9", label: "Engram/PLE" },
      ];
    }
    return [
      { color: isDark ? "#f472b6" : "#9d174d", label: "≥80% peak" },
      { color: isDark ? "#fbbf24" : "#b45309", label: "45–79%" },
      { color: isDark ? "#38bdf8" : "#0369a1", label: "20–44%" },
      { color: "#64748b", label: "<20%" },
    ];
  }, [colorMode, detail.mixerKinds, layers, isDark, isEn]);

  return (
    <div className="ark-card rounded-2xl p-3.5 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-extrabold text-[var(--text)]">
            {isEn ? `Full-Model Layer X-Ray (${layers.length} Layers)` : `전 층 실물 단면도 (총 ${layers.length}층)`}
          </h3>
          {layers.length > 0 ? (
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface2)] text-xs font-semibold">
              <button
                type="button"
                onClick={() => stepLayer(-1)}
                className="min-h-[30px] px-2 py-0.5 hover:bg-[var(--surface)]"
                aria-label={isEn ? "Previous layer" : "이전 층"}
              >
                ←
              </button>
              <span className="border-x border-[var(--border)] px-2 py-0.5 font-mono text-2xs tabular-nums text-[var(--text)]">
                {selected.kind === "layer"
                  ? `L${selected.index}`
                  : selected.kind === "mtp"
                    ? `MTP ${selected.index}`
                    : selected.block.toUpperCase()}
              </span>
              <button
                type="button"
                onClick={() => stepLayer(1)}
                className="min-h-[30px] px-2 py-0.5 hover:bg-[var(--surface)]"
                aria-label={isEn ? "Next layer" : "다음 층"}
              >
                →
              </button>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1" role="group" aria-label={isEn ? "X-Ray color mode" : "단면도 색상 기준"}>
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={colorMode === m.id}
              onClick={() => setColorMode(m.id)}
              className={`rounded-lg px-2.5 py-1 text-3xs font-bold transition ${
                colorMode === m.id
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {isEn ? m.en : m.ko}
            </button>
          ))}
        </div>
      </div>

      {/* Auxiliary Non-Backbone Module Buttons */}
      <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-3xs">
        <span className="font-bold text-[var(--muted)]">{isEn ? "Modules:" : "부속 모듈:"}</span>
        {(["embedding", "memory_table", "vision", "audio", "head", "other"] as const).map((bkey) => {
          const blk = auxByKind.get(bkey);
          if (!blk) return null;
          const isActive = selected.kind === "aux" && selected.block === bkey;
          const labelMap: Record<string, [string, string]> = {
            embedding: ["임베딩", "Embed"],
            memory_table: ["전역 PLE 표", "Global PLE"],
            vision: ["비전", "Vision"],
            audio: ["오디오", "Audio"],
            head: ["출력헤드", "LM Head"],
            other: ["기타", "Other"],
          };
          return (
            <button
              key={bkey}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSelect({ kind: "aux", block: bkey })}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold transition ${
                isActive
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
              }`}
            >
              <span>{isEn ? labelMap[bkey][1] : labelMap[bkey][0]}</span>
              <span className="font-mono text-[var(--muted)]">
                {blk.unprobedCount > 0 ? `~${fmtBytes(blk.totalBytes)}` : fmtBytes(blk.totalBytes)}
              </span>
              {blk.unprobedCount > 0 ? (
                <span className="rounded bg-[var(--b-warn-bg)] px-1 font-mono text-[var(--b-warn-fg)]">
                  {isEn ? `+${blk.unprobedCount} unprobed` : `+미측정 ${blk.unprobedCount}키`}
                </span>
              ) : null}
            </button>
          );
        })}
        {detail.mtpBlocks.map((mb) => {
          const idx = mb.index ?? 0;
          const isActive = selected.kind === "mtp" && selected.index === idx;
          return (
            <button
              key={`mtp-${idx}`}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSelect({ kind: "mtp", index: idx })}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold transition ${
                isActive
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
              }`}
            >
              <span>MTP-{idx}</span>
              <span className="font-mono text-[var(--muted)]">
                {mb.unprobedCount > 0 ? `~${fmtBytes(mb.totalBytes)}` : fmtBytes(mb.totalBytes)}
              </span>
              {mb.unprobedCount > 0 ? (
                <span className="rounded bg-[var(--b-warn-bg)] px-1 font-mono text-[var(--b-warn-fg)]">
                  {isEn ? `+${mb.unprobedCount} unprobed` : `+미측정 ${mb.unprobedCount}키`}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Main Interactive SVG Layer Strip (roving tabindex + Arrow/Home/End keys!) */}
      {layers.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-2">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="h-auto w-full min-w-[500px] select-none"
            role="group"
            aria-label={isEn ? `${detail.model} interactive layer strip` : `${detail.model} 전 층 레이어 단면도`}
          >
            <line
              x1={padX}
              y1={topY + barH + 2}
              x2={svgW - padX}
              y2={topY + barH + 2}
              stroke={isDark ? "#334155" : "#cbd5e1"}
              strokeWidth={1}
            />

            {layers.map((layer, pos) => {
              const x = padX + pos * (slotW + gap);
              const isSel = selected.kind === "layer" && selected.index === layer.index;
              const isHov = hoveredIdx === layer.index;
              const isRovingFocus = isSel || (activeLayerPos < 0 && pos === 0);
              const hRatio = Math.max(0.28, Math.sqrt(layer.totalBytes / maxLayerBytes));
              const rectH =
                colorMode === "bytes"
                  ? Math.round(barH * hRatio)
                  : layer.hasMemoryTable
                    ? barH
                    : layer.ffnKind === "dense"
                      ? Math.round(barH * 0.72)
                      : Math.round(barH * 0.88);
              const y = topY + (barH - rectH);
              const fill = fillFor(layer);
              const tickStep = layers.length <= 24 ? 2 : layers.length <= 48 ? 4 : 8;
              // Hide regular tick if it sits immediately adjacent (within 2 positions) to active selected tick!
              const nearSel = activeLayerPos >= 0 && !isSel && Math.abs(pos - activeLayerPos) <= 2;
              const showTick = isSel || (!nearSel && (pos === 0 || pos === layers.length - 1 || layer.index % tickStep === 0));

              return (
                <g
                  key={layer.index}
                  ref={(node) => {
                    if (node) layerRefs.current.set(layer.index, node);
                    else layerRefs.current.delete(layer.index);
                  }}
                  role="button"
                  tabIndex={isRovingFocus ? 0 : -1}
                  aria-pressed={isSel}
                  aria-label={`Layer ${layer.index} ${layer.ffnKind} ${layer.mixerKind} ${fmtBytes(layer.totalBytes)}${layer.unprobedCount > 0 ? ` (${layer.unprobedCount} unprobed)` : ""}`}
                  className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                  onClick={() => onSelect({ kind: "layer", index: layer.index })}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight") {
                      e.preventDefault();
                      stepLayer(1, true);
                    } else if (e.key === "ArrowLeft") {
                      e.preventDefault();
                      stepLayer(-1, true);
                    } else if (e.key === "Home") {
                      e.preventDefault();
                      selectLayerViaKeyboard(layers[0].index);
                    } else if (e.key === "End") {
                      e.preventDefault();
                      selectLayerViaKeyboard(layers[layers.length - 1].index);
                    } else if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect({ kind: "layer", index: layer.index });
                    }
                  }}
                  onMouseEnter={() => setHoveredIdx(layer.index)}
                  onMouseLeave={() => setHoveredIdx((cur) => (cur === layer.index ? null : cur))}
                >
                  {layer.hasMemoryTable ? (
                    <circle
                      cx={x + slotW / 2}
                      cy={11}
                      r={Math.min(4.5, slotW * 0.35)}
                      fill={isDark ? "#c084fc" : "#6d28d9"}
                    />
                  ) : layer.ffnKind === "dense" && detail.isMoe ? (
                    <rect
                      x={x + slotW * 0.2}
                      y={8}
                      width={slotW * 0.6}
                      height={5}
                      rx={1.5}
                      fill={isDark ? "#a3e635" : "#4d7c0f"}
                    />
                  ) : null}

                  <rect
                    x={x}
                    y={y}
                    width={slotW}
                    height={rectH}
                    rx={slotW >= 14 ? 3 : 2}
                    fill={fill}
                    fillOpacity={isSel ? 1 : isHov ? 0.92 : 0.78}
                    stroke={
                      isSel
                        ? isDark
                          ? "#ffffff"
                          : "#0f172a"
                        : layer.unprobedCount > 0
                          ? isDark
                            ? "#fbbf24"
                            : "#b45309"
                          : isHov
                            ? isDark
                              ? "#e2e8f0"
                              : "#334155"
                            : "none"
                    }
                    strokeDasharray={!isSel && layer.unprobedCount > 0 ? "3 2" : undefined}
                    strokeWidth={isSel ? 2.2 : layer.unprobedCount > 0 ? 1.6 : 1.2}
                  />

                  {isSel ? (
                    <polygon
                      points={`${x + slotW / 2},${topY + barH + 5} ${x + slotW / 2 - 4},${topY + barH + 11} ${x + slotW / 2 + 4},${topY + barH + 11}`}
                      fill={isDark ? "#60a5fa" : "#1d4ed8"}
                    />
                  ) : null}

                  {showTick ? (
                    <text
                      x={x + slotW / 2}
                      y={topY + barH + 24}
                      textAnchor="middle"
                      fontSize={isSel ? 10.5 : 9}
                      fontWeight={isSel ? 800 : 600}
                      fill={isSel ? (isDark ? "#93c5fd" : "#1d4ed8") : isDark ? "#94a3b8" : "#475569"}
                      fontFamily="var(--font-mono)"
                    >
                      {layer.index}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>

          {/* Status & Dynamic Legend */}
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1 text-3xs text-[var(--muted)]">
            {hoveredLayer ? (
              <span className="font-mono text-[var(--text)]">
                L{hoveredLayer.index} · {MIXER_META[hoveredLayer.mixerKind]?.short || hoveredLayer.mixerKind} ·{" "}
                {hoveredLayer.ffnKind === "moe"
                  ? `MoE ${hoveredLayer.numExperts}E${hoveredLayer.hasSharedExpert ? "+Shared" : ""}`
                  : hoveredLayer.ffnKind.toUpperCase()}
                {hoveredLayer.hasMemoryTable ? " · ★Engram/PLE" : ""} · {hoveredLayer.dominantQuant} ·{" "}
                {hoveredLayer.unprobedCount > 0
                  ? `~${fmtBytes(hoveredLayer.totalBytes)} (${isEn ? `+${hoveredLayer.unprobedCount} unprobed` : `+미측정 ${hoveredLayer.unprobedCount}키`})`
                  : fmtBytes(hoveredLayer.totalBytes)}
              </span>
            ) : (
              <span>
                {isEn
                  ? "Click or use Arrow/Home/End keys to inspect each layer."
                  : "막대를 클릭하거나 방향키(←/→/Home/End)로 각 층의 내부 구조를 탐색하세요."}
              </span>
            )}
            <div className="flex flex-wrap items-center gap-2.5">
              {legendItems.map((it) => (
                <span key={it.label} className="inline-flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: it.color }} />
                  <span>{it.label}</span>
                </span>
              ))}
              {detail.isMoe && detail.denseLayers > 0 ? (
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-sm bg-[#84cc16]" />
                  <span>{isEn ? "Top bar = Dense" : "상단표시=Dense층"}</span>
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3 text-xs text-[var(--muted)]">
          {isEn
            ? "No numbered backbone layers observed in this helper/drafter checkpoint — inspect the auxiliary / MTP modules above."
            : "번호가 매겨진 본체 백본 층이 없는 보조/드래프터 체크포인트입니다 — 상단의 부속·MTP 모듈 버튼을 선택해 확인하세요."}
        </div>
      )}

      {/* Whole-Model Role Byte Composition Bar */}
      <div className="mt-3">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-3xs">
          <span className="font-bold text-[var(--muted)]">
            {detail.isComplete
              ? detail.headerCoverage === "all_shards" && detail.propagatedTensors === 0
                ? isEn
                  ? "Whole-Model Real Weight Composition (All-Shard Exact Bytes)"
                  : "전체 원본 가중치 역할별 비중 (전 샤드 실측 바이트)"
                : isEn
                  ? `Whole-Model Weight Composition (Rep. Shards + Propagated Sum: ${detail.directTensors.toLocaleString()} direct + ${detail.propagatedTensors.toLocaleString()} propagated)`
                  : `전체 원본 가중치 역할별 비중 (대표 헤더 합계 · 전파 포함: 직접 ${detail.directTensors.toLocaleString()} + 전파 ${detail.propagatedTensors.toLocaleString()}키)`
              : detail.propagatedTensors > 0
                ? isEn
                  ? `Partial Estimated Weight Composition (${detail.directTensors.toLocaleString()} direct + ${detail.propagatedTensors.toLocaleString()} propagated; whole-model % withheld — excludes ${formatUnprobedByRoleSummary(detail, locale)} unprobed)`
                  : `부분 추정 가중치 구성 (직접 ${detail.directTensors.toLocaleString()} + 전파 ${detail.propagatedTensors.toLocaleString()}키 포함 · 전체 대비 % 보류 — 미측정 ${formatUnprobedByRoleSummary(detail, locale)} 제외)`
                : isEn
                  ? `Measured-Only Weight Composition (Whole-model % withheld — excludes ${formatUnprobedByRoleSummary(detail, locale)} unprobed)`
                  : `측정된 가중치 내 구성 (전체 대비 % 보류 — 미측정 ${formatUnprobedByRoleSummary(detail, locale)} 제외)`}
          </span>
          <span className="font-mono font-bold text-[var(--text)]">
            {detail.isComplete
              ? fmtGb(detail.totalBytes)
              : detail.propagatedTensors > 0
                ? `~${fmtGb(detail.totalBytes)} (${isEn ? "partial est., incl. propagated · unprobed excl." : "부분 추정 합계 · 전파 포함 · 미측정 제외"})`
                : `~${fmtGb(detail.totalBytes)} (${isEn ? "measured only" : "측정분만"})`}
            {detail.scaleBytes > 0 ? (
              <span className="ml-1.5 font-normal text-[var(--muted)]">
                ({isEn ? "incl. quant aux" : "양자화 스케일 포함"} {fmtBytes(detail.scaleBytes)})
              </span>
            ) : null}
          </span>
        </div>

        <div className="flex h-3.5 w-full overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface2)]">
          {roleSegments
            .filter((seg) => seg.bytes > 0)
            .map((seg) => (
              <div
                key={seg.role}
                style={{
                  width: `${Math.max(0.6, seg.measPct)}%`,
                  backgroundColor: isDark ? seg.meta.colorDark : seg.meta.colorLight,
                }}
                title={
                  seg.wholePct !== null
                    ? `${isEn ? seg.meta.labelEn : seg.meta.labelKo}: ${fmtGb(seg.bytes)} (${seg.wholePct.toFixed(1)}%)`
                    : detail.propagatedTensors > 0
                      ? `${isEn ? seg.meta.labelEn : seg.meta.labelKo}: ${fmtGb(seg.bytes)} (${seg.measPct.toFixed(1)}% ${isEn ? "of partial est. incl. propagated; whole-model % withheld" : "부분 추정(전파 포함) 기준 · 전체 % 보류"}${seg.unprobed > 0 ? `, +${seg.unprobed} unprobed` : ""})`
                      : `${isEn ? seg.meta.labelEn : seg.meta.labelKo}: ${fmtGb(seg.bytes)} (${seg.measPct.toFixed(1)}% ${isEn ? "of measured; whole-model % withheld" : "측정분 기준 · 전체 % 보류"}${seg.unprobed > 0 ? `, +${seg.unprobed} unprobed` : ""})`
                }
              />
            ))}
        </div>

        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-3xs">
          {roleSegments.map((seg) => (
            <span key={seg.role} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                style={{ backgroundColor: isDark ? seg.meta.colorDark : seg.meta.colorLight }}
              />
              <span className="font-semibold text-[var(--text)]">{isEn ? seg.meta.shortEn : seg.meta.shortKo}</span>
              <span className="font-mono text-[var(--muted)]">
                {seg.wholePct !== null
                  ? `${fmtBytes(seg.bytes)} (${seg.wholePct.toFixed(1)}%)`
                  : `${fmtBytes(seg.bytes)} (${seg.measPct.toFixed(1)}% ${detail.propagatedTensors > 0 ? (isEn ? "est." : "추정") : isEn ? "meas." : "측정"}${seg.unprobed > 0 ? ` · +${seg.unprobed} ${isEn ? "unprobed" : "미측정"}` : ""})`}
              </span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
