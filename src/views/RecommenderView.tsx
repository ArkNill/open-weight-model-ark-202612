import React, { useEffect, useMemo, useState } from "react";
import { buildRecommendedStacks, evaluateModel } from "@core/engine";
import {
  CTX_OPTS,
  DOMAIN_OPTS,
  GPU_CNT_OPTS,
  HW_PRESETS,
  MODE_OPTS,
  PLATFORMS,
  PLAT_BY_ID,
  PRESET_GROUPS,
  RAM_OPTS,
  VRAM_OPTS,
  activePresetId,
  fmtCtxK,
  fmtGB,
  fmtRam,
  getHwBudget,
} from "@core/presets";
import type { CatalogRow, HwSpec, TaxonomyV3 } from "@core/types";
import { ModBadge } from "@components/Badges";

interface Props {
  allRows: CatalogRow[];
  hw: HwSpec;
  taxonomy: TaxonomyV3;
  selected: Set<string>;
  onChangeHw: (hw: HwSpec) => void;
  onToggleSelect: (id: string) => void;
  onSelectBatch: (ids: string[]) => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onAddCompare: (row: CatalogRow) => void;
}

export const RecommenderView: React.FC<Props> = ({
  allRows,
  hw,
  taxonomy,
  selected,
  onChangeHw,
  onToggleSelect,
  onSelectBatch,
  onOpenWorkbench,
  onAddCompare,
}) => {
  const [domSet, setDomSet] = useState<Set<string>>(() => new Set(["all"]));
  const [fitFilter, setFitFilter] = useState<"runnable" | "full" | "hybrid" | "all">("runnable");
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(120);

  useEffect(() => {
    setVisibleCount(120);
  }, [fitFilter, domSet, search, hw]);

  const curPid = activePresetId(hw);
  const platInfo = PLAT_BY_ID[hw.plat];
  const budget = getHwBudget(hw);

  const toggleDom = (id: string) => {
    setDomSet((prev) => {
      if (id === "all") return new Set(["all"]);
      const next = new Set(prev);
      next.delete("all");
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next.size === 0 ? new Set(["all"]) : next;
    });
  };

  const stacks = useMemo(() => buildRecommendedStacks(allRows, hw, domSet, taxonomy), [allRows, hw, domSet, taxonomy]);

  const scopedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows
      .filter((r) => r.inf?.runnable)
      .filter((r) => {
        if (!domSet.has("all")) {
          const rDoms = r.inf.domains || [];
          if (!rDoms.some((d) => domSet.has(d))) return false;
        }
        if (q && !`${r.model} ${r.cat} ${r.sub} ${r.mod}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .map((r) => ({ r, ev: evaluateModel(r, hw, taxonomy) }))
      .sort((a, b) => b.ev.rankScore - a.ev.rankScore || (b.r.inf.params_b || 0) - (a.r.inf.params_b || 0));
  }, [allRows, hw, taxonomy, domSet, search]);

  const counts = useMemo(() => {
    let full = 0;
    let hybrid = 0;
    for (const { ev } of scopedRows) {
      if (ev.status === "full") full++;
      else if (ev.status === "hybrid") hybrid++;
    }
    return { all: scopedRows.length, runnable: full + hybrid, full, hybrid };
  }, [scopedRows]);

  const evalRows = useMemo(() => {
    return scopedRows.filter(({ ev }) => {
      if (fitFilter === "runnable" && ev.status !== "full" && ev.status !== "hybrid") return false;
      if (fitFilter === "full" && ev.status !== "full") return false;
      if (fitFilter === "hybrid" && ev.status !== "hybrid") return false;
      return true;
    });
  }, [scopedRows, fitFilter]);

  const shownRows = useMemo(() => evalRows.slice(0, visibleCount), [evalRows, visibleCount]);

  return (
    <div className="space-y-4">
      {/* 100% Click-Based Hardware Selector */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold">🛠️ 내 PC 맞춤 추천 (100% 클릭 선택식 · 하드웨어 자동 스캔 없음)</h2>
            <p className="text-xs text-[var(--muted)]">현재 기준: {budget.effectiveGpuLabel} · 목표 문맥 {fmtCtxK(Math.round(hw.ctx / 1024))}</p>
          </div>
          <span className="badge b-ok">🔒 프라이버시 로컬 연산</span>
        </div>

        <div className="space-y-2">
          {PRESET_GROUPS.map((grp) => (
            <div key={grp.id} className="flex flex-wrap items-center gap-1.5">
              <span className="w-36 shrink-0 text-xs font-bold text-[var(--muted)]">{grp.label}</span>
              {HW_PRESETS.filter((p) => p.grp === grp.id).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onChangeHw({ ...p.hw })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    curPid === p.id
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          ))}
        </div>

        <div className="grid gap-2 border-t border-[var(--border)] pt-3 sm:grid-cols-2 lg:grid-cols-6 text-xs">
          <label className="flex flex-col gap-1">
            <span className="font-bold text-[var(--muted)]">플랫폼</span>
            <select
              value={hw.plat}
              onChange={(e) => onChangeHw({ ...hw, plat: e.target.value as HwSpec["plat"] })}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
            >
              {PLATFORMS.map((p) => (
                <option key={p.id} value={p.id}>{p.short}</option>
              ))}
            </select>
          </label>

          {!platInfo.unified && !platInfo.cpuOnly && (
            <>
              <label className="flex flex-col gap-1">
                <span className="font-bold text-[var(--muted)]">GPU당 VRAM</span>
                <select
                  value={hw.vram}
                  onChange={(e) => onChangeHw({ ...hw, vram: Number(e.target.value) })}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                >
                  {VRAM_OPTS.map((v) => (
                    <option key={v} value={v}>{v} GB</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-bold text-[var(--muted)]">GPU 개수</span>
                <select
                  value={hw.gpus}
                  onChange={(e) => onChangeHw({ ...hw, gpus: Number(e.target.value) })}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
                >
                  {GPU_CNT_OPTS.map((g) => (
                    <option key={g} value={g}>{g}× GPU</option>
                  ))}
                </select>
              </label>
            </>
          )}

          <label className="flex flex-col gap-1">
            <span className="font-bold text-[var(--muted)]">{platInfo.unified ? "통합 메모리" : "시스템 RAM"}</span>
            <select
              value={hw.ram}
              onChange={(e) => onChangeHw({ ...hw, ram: Number(e.target.value) })}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
            >
              {RAM_OPTS.map((r) => (
                <option key={r} value={r}>{fmtRam(r)}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-bold text-[var(--muted)]">목표 컨텍스트</span>
            <select
              value={hw.ctx}
              onChange={(e) => onChangeHw({ ...hw, ctx: Number(e.target.value) })}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
            >
              {CTX_OPTS.map((c) => (
                <option key={c.v} value={c.v}>{c.label}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-bold text-[var(--muted)]">추천 성향</span>
            <select
              value={hw.mode}
              onChange={(e) => onChangeHw({ ...hw, mode: e.target.value as HwSpec["mode"] })}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-1.5"
            >
              {MODE_OPTS.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-1.5 border-t border-[var(--border)] pt-3">
          {DOMAIN_OPTS.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => toggleDom(d.id)}
              className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                domSet.has(d.id)
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface2)]"
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
      </section>

      {/* 3 Recommended Stacks */}
      <section className="grid gap-3 lg:grid-cols-3">
        {stacks.map((st) => (
          <div key={st.title} className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div>
              <h3 className="text-sm font-extrabold">{st.title}</h3>
              <p className="mb-3 text-xs text-[var(--muted)]">{st.desc}</p>
              <div className="space-y-1.5 text-xs">
                {st.items.length === 0 ? (
                  <div className="rounded-lg bg-[var(--surface2)] px-2.5 py-3 text-center text-[11px] text-[var(--muted)]">
                    선택한 도메인 · PC 조건에 해당하는 추천 모델이 없습니다.
                  </div>
                ) : (
                  st.items.map(({ roleName, r, ev }) => (
                    <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface2)] px-2.5 py-1.5">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold text-[var(--muted)]">{roleName}</div>
                        <button
                          type="button"
                          onClick={() => onOpenWorkbench(r)}
                          className="truncate text-left font-bold hover:text-[var(--accent)]"
                        >
                          {r.model}
                        </button>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--muted)]">{ev.quant.split(" ")[0]}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-[var(--border)] pt-2.5 text-xs">
              <span className="text-[var(--muted)]">
                구동 ~<strong>{fmtGB(st.totRunGb)}G</strong> · 원본 {fmtGB(st.totOrigGb)}G
              </span>
              <button
                type="button"
                disabled={st.items.length === 0}
                onClick={() => onSelectBatch(st.items.map((i) => i.r.id))}
                className="rounded-lg bg-[var(--accent)] px-2.5 py-1 font-bold text-[var(--on-accent)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                + 조합 일괄 담기
              </button>
            </div>
          </div>
        ))}
      </section>

      {/* Filtered Match List */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                ["runnable", `구동 가능 (${counts.runnable})`],
                ["full", `🟢 풀 VRAM (${counts.full})`],
                ["hybrid", `🟡 하이브리드 (${counts.hybrid})`],
                ["all", `전체 (${counts.all})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFitFilter(k)}
                className={`rounded-lg border px-2.5 py-1 font-semibold ${
                  fitFilter === k
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface2)]"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[var(--muted)]">
              {evalRows.length}건 중 {shownRows.length}건 표시
            </span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="결과 내 모델 검색..."
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
                <th className="p-2">담기</th>
                <th className="p-2">모델</th>
                <th className="p-2">적합도</th>
                <th className="p-2">추천 양자화 · 엔진</th>
                <th className="p-2">컨텍스트 / 메모리</th>
                <th className="p-2">분석</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {shownRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs text-[var(--muted)]">
                    <p>현재 조건(적합도·도메인·검색어)에 해당하는 모델이 없습니다.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setFitFilter("runnable");
                        setDomSet(new Set(["all"]));
                        setSearch("");
                      }}
                      className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 font-semibold text-[var(--text)] hover:border-[var(--accent)]"
                    >
                      필터 초기화
                    </button>
                  </td>
                </tr>
              ) : (
                shownRows.map(({ r, ev }) => (
                  <tr key={r.id} className="hover:bg-[var(--surface2)]">
                    <td className="p-2">
                      <input type="checkbox" checked={selected.has(r.id)} onChange={() => onToggleSelect(r.id)} />
                    </td>
                    <td className="p-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="font-bold">{r.model}</span>
                        <ModBadge mod={r.mod} />
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">{r.cat} · {r.sub} · 원본 {fmtGB(r.orig_gb)} GB</div>
                    </td>
                    <td className="p-2 font-bold whitespace-nowrap">{ev.badge}</td>
                    <td className="p-2">
                      <div className="font-semibold">{ev.quant}</div>
                      <div className="text-[11px] text-[var(--muted)]">{ev.eng.primary}</div>
                    </td>
                    <td className="p-2 text-[11px] text-[var(--muted)]">
                      <div>{ev.speedNote}</div>
                      <div>VRAM {ev.vramNeed.toFixed(1)}G{ev.ramNeed > 0 ? ` + RAM ${ev.ramNeed.toFixed(1)}G` : ""}</div>
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenWorkbench(r)}
                          className="rounded-md bg-[var(--accent)] px-2 py-1 font-semibold text-[var(--on-accent)]"
                        >
                          🔬
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddCompare(r)}
                          className="rounded-md border border-[var(--border)] px-2 py-1 font-semibold"
                          title="VS 비교에 추가"
                        >
                          ⚖️
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {evalRows.length > shownRows.length && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 border-t border-[var(--border)] pt-3 text-xs">
            <span className="text-[var(--muted)]">
              {evalRows.length}건 중 {shownRows.length}건 표시
            </span>
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + 120)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 font-bold hover:border-[var(--accent)]"
            >
              다음 {Math.min(120, evalRows.length - shownRows.length)}건 더 보기
            </button>
            <button
              type="button"
              onClick={() => setVisibleCount(evalRows.length)}
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
            >
              전체 {evalRows.length}건 모두 보기
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
