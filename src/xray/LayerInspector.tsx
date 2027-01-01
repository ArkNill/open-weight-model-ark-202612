import React, { useEffect, useMemo, useState } from "react";
import {
  MIXER_META,
  ROLE_META,
  fmtBytes,
  fmtParams,
  getLayerTensorGroups,
  type TensorGroup,
  type XrayAuxBlock,
  type XrayDetailV1,
  type XrayLayer,
  type XrayRoleKey,
} from "@core/xray";
import type { Locale } from "@core/types";
import type { SelectedBlockTarget } from "./LayerStripSvg";

interface Props {
  detail: XrayDetailV1;
  selected: SelectedBlockTarget;
  theme: "dark" | "light";
  locale: Locale;
  beginnerMode: boolean;
}

const LayerInternalSvg: React.FC<{
  layer: XrayLayer;
  groups: TensorGroup[];
  theme: "dark" | "light";
  locale: Locale;
}> = ({ layer, groups, theme, locale }) => {
  const isDark = theme === "dark";
  const isEn = locale === "en";
  const rb = layer.roleBytes;
  const mixerMeta = MIXER_META[layer.mixerKind] || MIXER_META.none;
  const attnBytes = (rb.attn || 0) + (rb.linear_mixer || 0);
  const routerBytes = rb.router || 0;
  const sharedBytes = rb.shared_expert || 0;
  const routedBytes = rb.routed_expert || 0;
  const denseBytes = rb.dense_ffn || 0;
  const memBytes = rb.memory_table || 0;
  const normBytes = rb.norm || 0;

  const routerGroup = groups.find((g) => g.role === "router" && g.tensorKind === "weight");
  const expertGroup = groups.find((g) => g.role === "routed_expert" && g.tensorKind === "weight");

  // WCAG AA >= 4.5:1 foreground colors on both dark (#0f172a) and light (#ffffff) cards!
  const fgRose = isDark ? "#fb7185" : "#be123c";
  const fgPink = isDark ? "#f472b6" : "#9d174d";
  const fgAmber = isDark ? "#fbbf24" : "#92400e";
  const fgGreen = isDark ? "#4ade80" : "#166534";
  const fgLime = isDark ? "#a3e635" : "#3f6212";
  const fgPurple = isDark ? "#d8b4fe" : "#6d28d9";
  const strokeMuted = isDark ? "#334155" : "#cbd5e1";
  const textMain = isDark ? "#f1f5f9" : "#0f172a";
  const textSub = isDark ? "#94a3b8" : "#475569";
  const cardFill = isDark ? "#0f172a" : "#ffffff";

  // Never fake active cells when numActiveExperts is null/unknown!
  const totalE = layer.numExperts || 0;
  const activeK = layer.numActiveExperts;
  const displayCells = Math.min(totalE, 64);
  const cols = displayCells <= 8 ? 8 : 16;
  const rows = Math.max(1, Math.ceil(displayCells / cols));
  const activeCells =
    totalE > 0 && activeK !== null && activeK > 0
      ? Math.max(1, Math.round((activeK / totalE) * displayCells))
      : 0;

  const svgH = layer.hasMemoryTable ? 236 : 194;

  return (
    <div className="space-y-1.5">
      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-2.5">
        <svg
          viewBox={`0 0 820 ${svgH}`}
          className="h-auto w-full min-w-[600px] select-none"
          role="img"
          aria-label={isEn ? `Layer ${layer.index} internal block anatomy` : `Layer ${layer.index} 내부 블록 해부도`}
        >
          <defs>
            <marker id="xrayArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1 L 8 5 L 0 9 z" fill="#64748b" />
            </marker>
          </defs>

          {/* 1. Input Residual + Norm */}
          <rect x={14} y={44} width={104} height={96} rx={10} fill={cardFill} stroke={fgRose} strokeWidth={1.6} />
          <text x={66} y={66} textAnchor="middle" fontSize={10} fontWeight={800} fill={fgRose}>
            INPUT + NORM
          </text>
          <text x={66} y={86} textAnchor="middle" fontSize={11} fontWeight={700} fill={textMain}>
            {isEn ? "Residual" : "잔차 · 정규화"}
          </text>
          <text x={66} y={104} textAnchor="middle" fontSize={10} fontFamily="var(--font-mono)" fill={textSub}>
            {fmtBytes(normBytes)}
          </text>
          <text x={66} y={124} textAnchor="middle" fontSize={9.5} fill={fgRose} fontWeight={700}>
            {isEn ? "KEEP FP32/BF16" : "보호 필수"}
          </text>

          <line x1={118} y1={92} x2={146} y2={92} stroke={strokeMuted} strokeWidth={1.8} markerEnd="url(#xrayArrow)" />

          {/* 2. Token Mixer */}
          <rect
            x={148}
            y={30}
            width={170}
            height={124}
            rx={10}
            fill={cardFill}
            stroke={isDark ? mixerMeta.colorDark : mixerMeta.colorLight}
            strokeWidth={1.8}
          />
          <text
            x={233}
            y={51}
            textAnchor="middle"
            fontSize={10}
            fontWeight={800}
            fill={isDark ? mixerMeta.colorDark : mixerMeta.colorLight}
          >
            {mixerMeta.short.toUpperCase()}
          </text>
          <text x={233} y={71} textAnchor="middle" fontSize={11} fontWeight={800} fill={textMain}>
            {isEn ? mixerMeta.short : mixerMeta.shortKo}
          </text>
          <text x={233} y={92} textAnchor="middle" fontSize={11} fontFamily="var(--font-mono)" fontWeight={700} fill={textMain}>
            {fmtBytes(attnBytes)}
          </text>
          <text x={233} y={110} textAnchor="middle" fontSize={9.5} fill={textSub}>
            {isEn ? "Always Active (100%)" : "매 토큰 100% 활성"}
          </text>
          <text x={233} y={134} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={fgAmber}>
            {isEn ? "GPU Priority · Q6–Q8" : "GPU 상주 1순위 · Q6~Q8"}
          </text>

          <line x1={318} y1={92} x2={348} y2={92} stroke={strokeMuted} strokeWidth={1.8} markerEnd="url(#xrayArrow)" />

          {/* 3. FFN / MoE Area */}
          {layer.ffnKind === "moe" ? (
            <g>
              <rect x={350} y={18} width={144} height={82} rx={10} fill={cardFill} stroke={fgPink} strokeWidth={1.8} />
              <text x={422} y={37} textAnchor="middle" fontSize={9.5} fontWeight={800} fill={fgPink}>
                ROUTER / GATE
              </text>
              <text x={422} y={54} textAnchor="middle" fontSize={11} fontWeight={800} fill={textMain}>
                {totalE}E → {activeK !== null ? `Top-${activeK}` : "Top-?"}
              </text>
              <text x={422} y={70} textAnchor="middle" fontSize={9.5} fontFamily="var(--font-mono)" fill={textSub}>
                {routerGroup ? `[${routerGroup.shape.join("×")}] ${routerGroup.quant}` : fmtBytes(routerBytes)}
              </text>
              <text x={422} y={88} textAnchor="middle" fontSize={9} fontWeight={700} fill={fgPink}>
                {layer.hasRouterBias ? (isEn ? "+ Aux-Free Bias · KEEP" : "+ 로드밸런스 Bias · 보호") : isEn ? "KEEP BF16/FP32" : "BF16/FP32 고정"}
              </text>

              <rect
                x={350}
                y={110}
                width={144}
                height={72}
                rx={10}
                fill={cardFill}
                stroke={layer.hasSharedExpert ? fgAmber : strokeMuted}
                strokeDasharray={layer.hasSharedExpert ? undefined : "4 3"}
                strokeWidth={1.6}
              />
              <text
                x={422}
                y={129}
                textAnchor="middle"
                fontSize={9.5}
                fontWeight={800}
                fill={layer.hasSharedExpert ? fgAmber : textSub}
              >
                SHARED EXPERT
              </text>
              <text x={422} y={148} textAnchor="middle" fontSize={11} fontWeight={700} fill={textMain}>
                {layer.hasSharedExpert ? fmtBytes(sharedBytes) : isEn ? "None" : "없음"}
              </text>
              <text x={422} y={167} textAnchor="middle" fontSize={9} fill={layer.hasSharedExpert ? fgAmber : textSub}>
                {layer.hasSharedExpert ? (isEn ? "Always-On · GPU" : "상시 활성 · GPU") : isEn ? "Routed-Only MoE" : "라우팅 전용 MoE"}
              </text>

              <line x1={494} y1={59} x2={522} y2={59} stroke={fgPink} strokeWidth={1.8} markerEnd="url(#xrayArrow)" />

              <rect x={524} y={14} width={282} height={168} rx={12} fill={cardFill} stroke={fgGreen} strokeWidth={2} />
              <text x={538} y={34} fontSize={10} fontWeight={800} fill={fgGreen}>
                ROUTED ({totalE}E · {layer.expertLayout.toUpperCase()})
              </text>
              <text x={794} y={34} textAnchor="end" fontSize={11} fontFamily="var(--font-mono)" fontWeight={800} fill={textMain}>
                {fmtBytes(routedBytes)}
              </text>
              <text x={538} y={50} fontSize={9.5} fontFamily="var(--font-mono)" fill={textSub}>
                {expertGroup
                  ? `${expertGroup.quant} · ${expertGroup.count > 1 ? `${expertGroup.count}×` : ""}[${expertGroup.shape.join("×")}]`
                  : layer.dominantQuant}
              </text>

              <g transform="translate(538, 62)">
                {Array.from({ length: displayCells }).map((_, idx) => {
                  const c = idx % cols;
                  const r = Math.floor(idx / cols);
                  const cellW = Math.floor(252 / cols) - 2;
                  const cellH = Math.min(18, Math.floor(82 / rows) - 2);
                  const isActive = activeCells > 0 && idx < activeCells;
                  return (
                    <rect
                      key={idx}
                      x={c * (cellW + 2)}
                      y={r * (cellH + 2)}
                      width={Math.max(4, cellW)}
                      height={Math.max(4, cellH)}
                      rx={2}
                      fill={isActive ? (isDark ? "#22c55e" : "#15803d") : isDark ? "#1e293b" : "#e2e8f0"}
                      stroke={isActive ? "#15803d" : isDark ? "#334155" : "#cbd5e1"}
                      strokeWidth={0.7}
                    />
                  );
                })}
              </g>

              <text x={538} y={170} fontSize={9.5} fontWeight={700} fill={fgGreen}>
                {isEn ? "Quant (Q4/MXFP4/IQ3) & CPU Offload (-ot)" : "재양자화(Q4/MXFP4/IQ3) · CPU 오프로드 1순위"}
              </text>
            </g>
          ) : layer.ffnKind === "dense" ? (
            <g>
              <rect x={350} y={30} width={456} height={124} rx={12} fill={cardFill} stroke={fgLime} strokeWidth={2} />
              <text x={578} y={54} textAnchor="middle" fontSize={10.5} fontWeight={800} fill={fgLime}>
                DENSE FEED-FORWARD NETWORK
              </text>
              <text x={578} y={80} textAnchor="middle" fontSize={15} fontFamily="var(--font-mono)" fontWeight={800} fill={textMain}>
                {fmtBytes(denseBytes)}
              </text>
              <text x={578} y={104} textAnchor="middle" fontSize={10.5} fill={textSub}>
                {isEn ? "100% of FFN parameters active on every token." : "라우터 없이 매 토큰 FFN 전체가 100% 참여하는 밀집 층입니다."}
              </text>
              <text x={578} y={130} textAnchor="middle" fontSize={10} fontWeight={700} fill={fgLime}>
                {isEn ? "Early Dense layers in MoE are sensitive — keep Q6–Q8 / GPU" : "MoE 초반 Dense층은 민감도가 높아 Q6~Q8 · GPU 상주 권장"}
              </text>
            </g>
          ) : (
            <g>
              <rect x={350} y={44} width={456} height={96} rx={12} fill={cardFill} stroke={strokeMuted} strokeDasharray="5 4" strokeWidth={1.6} />
              <text x={578} y={86} textAnchor="middle" fontSize={12} fontWeight={800} fill={textMain}>
                {isEn ? "Mixer-Only Layer (No FFN/MoE Sub-block)" : "순수 믹서 층 (FFN / MoE 블록 없음)"}
              </text>
              <text x={578} y={108} textAnchor="middle" fontSize={10} fill={textSub}>
                {isEn ? "Hybrid architecture interleaves pure Mamba/Attention/MLP layers." : "하이브리드 구조에서 믹서와 FFN이 서로 다른 층에 분리 배치됩니다."}
              </text>
            </g>
          )}

          {/* 4. Optional O(1) Memory Table Banner */}
          {layer.hasMemoryTable ? (
            <g transform="translate(14, 190)">
              <rect
                x={0}
                y={0}
                width={792}
                height={36}
                rx={9}
                fill={isDark ? "rgba(168,85,247,0.16)" : "rgba(109,40,217,0.10)"}
                stroke={fgPurple}
                strokeWidth={1.6}
              />
              <text x={14} y={22} fontSize={10.5} fontWeight={800} fill={fgPurple}>
                ★ O(1) LOOKUP MEMORY TABLE (Engram / PLE)
              </text>
              <text x={335} y={22} fontSize={11} fontFamily="var(--font-mono)" fontWeight={800} fill={textMain}>
                {groups.some((g) => g.role === "memory_table" && g.rawDtype === "UNPROBED")
                  ? memBytes > 0
                    ? `~${fmtBytes(memBytes)} (${isEn ? "partial" : "부분"})`
                    : isEn
                      ? "UNPROBED (shard not fetched)"
                      : "미측정 (샤드 미수집)"
                  : fmtBytes(memBytes)}
              </text>
              <text x={778} y={22} textAnchor="end" fontSize={10} fontWeight={700} fill={fgPurple}>
                {isEn ? "Lookup table RAM/NVMe offload candidate" : "조회 전용 표 · RAM/NVMe 오프로드 유력 후보"}
              </text>
            </g>
          ) : null}
        </svg>
      </div>
      {/* Full caption outside SVG so it never clips at 820px! */}
      {layer.ffnKind === "moe" && totalE > 0 ? (
        <p className="px-1 text-3xs text-[var(--muted)]">
          {activeK === null
            ? isEn
              ? `Expert grid: ${totalE} stored experts (${displayCells < totalE ? `showing ${displayCells} representative tiles` : "1 tile = 1 expert"}). Active Top-K not declared in config.json.`
              : `전문가 그리드: 저장 전문가 ${totalE}개 (${displayCells < totalE ? `${displayCells}칸 축약 표시` : "1칸=1전문가"}). config.json에 활성 Top-K 미명시.`
            : isEn
              ? `Expert grid: ${totalE} stored experts (${displayCells < totalE ? `${displayCells} representative tiles` : "1:1"}; highlighted cells ≈ Top-${activeK} active/token).`
              : `전문가 그리드: 저장 전문가 ${totalE}개 (${displayCells < totalE ? `${displayCells}칸 축약` : "1:1"}; 녹색 칸 ≈ 토큰당 Top-${activeK} 활성 비율).`}
        </p>
      ) : null}
    </div>
  );
};

export const LayerInspector: React.FC<Props> = ({ detail, selected, theme, locale, beginnerMode }) => {
  const isEn = locale === "en";
  const [showScales, setShowScales] = useState(true);
  const [roleFilter, setRoleFilter] = useState<string>("all");

  const resolved = useMemo(() => {
    if (selected.kind === "layer") {
      const layer = detail.layers.find((l) => l.index === selected.index) || detail.layers[0] || null;
      if (!layer) return null;
      return {
        kind: "layer" as const,
        layer,
        groups: getLayerTensorGroups(detail, layer),
        totalBytes: layer.totalBytes,
        scaleBytes: layer.scaleBytes,
        tensorCount: layer.tensorCount,
        unprobedCount: layer.unprobedCount,
        title: `Layer ${layer.index}`,
      };
    }
    if (selected.kind === "mtp") {
      const mb: XrayAuxBlock | undefined =
        detail.mtpBlocks.find((m) => (m.index ?? 0) === selected.index) || detail.mtpBlocks[0];
      if (!mb) return null;
      return {
        kind: "mtp" as const,
        aux: mb,
        groups: mb.tensorGroups,
        totalBytes: mb.totalBytes,
        scaleBytes: mb.scaleBytes,
        tensorCount: mb.tensorCount,
        unprobedCount: mb.unprobedCount,
        title: `MTP Layer ${mb.index ?? 0}`,
      };
    }
    const blk = detail.auxBlocks.find((b) => b.block === selected.block) || detail.auxBlocks[0];
    if (!blk) return null;
    return {
      kind: "aux" as const,
      aux: blk,
      groups: blk.tensorGroups,
      totalBytes: blk.totalBytes,
      scaleBytes: blk.scaleBytes,
      tensorCount: blk.tensorCount,
      unprobedCount: blk.unprobedCount,
      title: (blk.block || "AUX").toUpperCase(),
    };
  }, [detail, selected]);

  const presentRoles = useMemo(
    () => (resolved ? Array.from(new Set(resolved.groups.map((g) => g.role))) : []),
    [resolved],
  );

  // Automatically reset stale roleFilter when switching blocks/layers!
  useEffect(() => {
    if (roleFilter !== "all" && !presentRoles.includes(roleFilter)) {
      setRoleFilter("all");
    }
  }, [roleFilter, presentRoles]);

  if (!resolved) return null;

  const visibleGroups = resolved.groups.filter((g) => {
    if (!showScales && (g.isScale || g.tensorKind !== "weight")) return false;
    if (roleFilter !== "all" && g.role !== roleFilter) return false;
    return true;
  });

  return (
    <div className="ark-card rounded-2xl p-3.5 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-mono text-sm font-extrabold text-[var(--text)]">{resolved.title}</h3>
          {resolved.kind === "layer" ? (
            <>
              <span className="rounded-md bg-[var(--b-custom-bg)] px-2 py-0.5 text-3xs font-bold text-[var(--b-custom-fg)]">
                {MIXER_META[resolved.layer.mixerKind]?.short || resolved.layer.mixerKind}
              </span>
              <span className="rounded-md bg-[var(--b-ok-bg)] px-2 py-0.5 text-3xs font-bold text-[var(--b-ok-fg)]">
                {resolved.layer.ffnKind === "moe"
                  ? `MoE ${resolved.layer.numExperts}E (${resolved.layer.expertLayout})`
                  : resolved.layer.ffnKind === "dense"
                    ? "Dense FFN"
                    : "No FFN"}
              </span>
              <span className="rounded-md bg-[var(--b-nat-bg)] px-2 py-0.5 font-mono text-3xs font-bold text-[var(--b-nat-fg)]">
                {resolved.layer.dominantQuant}
              </span>
              <span className="rounded-md bg-[var(--surface2)] px-2 py-0.5 font-mono text-3xs text-[var(--muted)]">
                {resolved.layer.headerSource === "probed"
                  ? isEn
                    ? "Exact Header Probed"
                    : "실측 헤더"
                  : resolved.layer.headerSource === "unprobed"
                    ? isEn
                      ? "Unprobed (0 B)"
                      : "미측정 (0 B)"
                    : resolved.layer.headerSource === "partial_direct"
                      ? isEn
                        ? "Partial Direct Probed"
                        : "부분 직접 실측"
                      : resolved.layer.headerSource === "partial_probed"
                        ? isEn
                          ? "Partial Probed + Propagated"
                          : "부분 실측 + 전파"
                        : resolved.layer.headerSource === "partial_propagated"
                          ? isEn
                            ? "Partial Propagated + Unprobed"
                            : "부분 전파 + 미측정"
                          : isEn
                            ? `Template (${resolved.layer.headerSource})`
                            : `동일 구조 전파 (${resolved.layer.headerSource})`}
              </span>
            </>
          ) : (
            <span className="rounded-md bg-[var(--b-nat-bg)] px-2 py-0.5 font-mono text-3xs font-bold text-[var(--b-nat-fg)]">
              {resolved.aux.dominantQuant}
            </span>
          )}
        </div>

        <div className="font-mono text-xs font-bold text-[var(--text)]">
          {resolved.unprobedCount > 0 ? `~${fmtBytes(resolved.totalBytes)}` : fmtBytes(resolved.totalBytes)}{" "}
          <span className="font-normal text-[var(--muted)]">
            ({resolved.tensorCount} {isEn ? "tensors" : "텐서"}
            {resolved.unprobedCount > 0
              ? isEn
                ? `, +${resolved.unprobedCount} unprobed`
                : `, 미측정 ${resolved.unprobedCount}키 포함`
              : ""}
            )
          </span>
        </div>
      </div>

      {resolved.kind === "layer" ? (
        <LayerInternalSvg layer={resolved.layer} groups={resolved.groups} theme={theme} locale={locale} />
      ) : null}

      {beginnerMode ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {presentRoles.slice(0, 6).map((rk) => {
            const meta = ROLE_META[rk as XrayRoleKey] || ROLE_META.other;
            return (
              <div key={rk} className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-2.5 text-3xs">
                <div className="font-extrabold text-[var(--text)]">{isEn ? meta.labelEn : meta.labelKo}</div>
                <p className="mt-1 text-[var(--muted)]">{isEn ? meta.plainEn : meta.plainKo}</p>
                <p className="mt-1 font-semibold text-[var(--accent)]">
                  {isEn ? meta.quantAdviceEn : meta.quantAdviceKo}
                </p>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="mt-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setRoleFilter("all")}
              className={`rounded-md px-2 py-0.5 text-3xs font-bold ${
                roleFilter === "all"
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface2)] text-[var(--muted)]"
              }`}
            >
              {isEn ? `All (${resolved.groups.length})` : `전체 (${resolved.groups.length})`}
            </button>
            {presentRoles.map((rk) => {
              const meta = ROLE_META[rk as XrayRoleKey] || ROLE_META.other;
              return (
                <button
                  key={rk}
                  type="button"
                  onClick={() => setRoleFilter(rk)}
                  className={`rounded-md px-2 py-0.5 text-3xs font-semibold ${
                    roleFilter === rk
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {isEn ? meta.shortEn : meta.shortKo}
                </button>
              );
            })}
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-3xs text-[var(--muted)]">
            <input
              type="checkbox"
              checked={showScales}
              onChange={(e) => setShowScales(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{isEn ? "Show quant scales & buffers" : "양자화 스케일·버퍼 표시"}</span>
          </label>
        </div>

        <div className="max-h-[380px] overflow-auto rounded-xl border border-[var(--border)]">
          <table className="w-full border-collapse text-left text-2xs">
            <thead className="sticky top-0 bg-[var(--surface2)] text-3xs text-[var(--muted)]">
              <tr>
                <th className="px-2.5 py-2 font-bold">{isEn ? "Real Tensor Template" : "실물 텐서명 패턴"}</th>
                <th className="px-2 py-2 font-bold">{isEn ? "Role" : "역할"}</th>
                <th className="px-2 py-2 text-right font-bold">×N</th>
                <th className="px-2 py-2 font-bold">Shape</th>
                <th className="px-2 py-2 font-bold">Quant / Raw</th>
                <th className="px-2 py-2 text-right font-bold">{isEn ? "Params" : "파라미터"}</th>
                <th className="px-2.5 py-2 text-right font-bold">{isEn ? "Bytes" : "용량"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] font-mono">
              {visibleGroups.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-center font-sans text-xs text-[var(--muted)]">
                    {isEn ? "No tensors match current filter." : "현재 필터에 해당하는 텐서가 없습니다."}{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setRoleFilter("all");
                        setShowScales(true);
                      }}
                      className="font-bold text-[var(--accent)] hover:underline"
                    >
                      {isEn ? "Reset filter" : "필터 초기화"}
                    </button>
                  </td>
                </tr>
              ) : (
                visibleGroups.map((g, idx) => {
                  const meta = ROLE_META[g.role as XrayRoleKey] || ROLE_META.other;
                  return (
                    <tr key={`${g.template}-${idx}`} className="hover:bg-[var(--surface2)]/60">
                      <td className="max-w-[340px] break-all px-2.5 py-1.5 text-[var(--text)]">
                        {g.template}
                        {g.tensorKind === "quant_aux" || g.isScale ? (
                          <span className="ml-1.5 rounded bg-[var(--surface2)] px-1 py-0.5 font-sans text-3xs text-[var(--muted)]">
                            SCALE
                          </span>
                        ) : g.tensorKind === "buffer" ? (
                          <span className="ml-1.5 rounded bg-[var(--surface2)] px-1 py-0.5 font-sans text-3xs text-[var(--muted)]">
                            BUF
                          </span>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 font-sans text-3xs font-semibold text-[var(--muted)]">
                        {isEn ? meta.shortEn : meta.shortKo}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-[var(--text)]">
                        {g.count > 1 ? `×${g.count}` : "1"}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-[var(--muted)]">[{g.shape.join(", ")}]</td>
                      <td className="whitespace-nowrap px-2 py-1.5">
                        <span className="font-bold text-[var(--text)]">{g.quant}</span>
                        {g.quant !== g.rawDtype ? (
                          <span className="ml-1 text-3xs text-[var(--muted)]">({g.rawDtype})</span>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-[var(--muted)]">
                        {g.tensorKind !== "weight" ? "-" : fmtParams(g.params)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-bold tabular-nums text-[var(--text)]">
                        {fmtBytes(g.totalBytes)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
