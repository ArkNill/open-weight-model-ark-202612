import React, { useMemo, useState } from "react";
import { getEffectiveOs } from "@core/appleSilicon";
import { getEngineOsStatus, getSqueezeTierMeta, SQUEEZE_TIER_ORDER } from "@core/engine";
import { tPlatform } from "@core/i18n";
import type { CatalogRow, EngineSpec, HwSpec, OsId, TaxonomyV3 } from "@core/types";
import { useLocale } from "../i18n";

interface Props {
  taxonomy: TaxonomyV3;
  hw: HwSpec;
  activeRow?: CatalogRow | null;
  onSelectEngine?: (engineId: string) => void;
  onChangeOs?: (os: OsId) => void;
  onClose?: () => void;
  asModal?: boolean;
}

type OsFilter = "all" | "win_native" | "windows" | "linux" | "macos";

export const EngineSqueezeGuide: React.FC<Props> = ({
  taxonomy,
  hw,
  activeRow,
  onSelectEngine,
  onChangeOs,
  onClose,
  asModal = false,
}) => {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const effOs = getEffectiveOs(hw);

  const [osFilter, setOsFilter] = useState<OsFilter>("all");
  const [offloadOnly, setOffloadOnly] = useState(false);
  const [nvmeOnly, setNvmeOnly] = useState(false);
  const [myPlatOnly, setMyPlatOnly] = useState(false);

  const allEngines = useMemo(() => Object.values(taxonomy.engines), [taxonomy.engines]);

  const filtered = useMemo(
    () =>
      allEngines.filter((e) => {
        if (osFilter === "win_native" && e.winMode !== "native") return false;
        if (osFilter === "windows" && e.winMode === "none") return false;
        if (osFilter === "linux" && !e.os.includes("linux")) return false;
        if (osFilter === "macos" && !e.os.includes("macos")) return false;
        if (offloadOnly && !e.supportsOffload) return false;
        if (nvmeOnly && !e.supportsNvme) return false;
        if (myPlatOnly && !e.platforms.includes(hw.plat)) return false;
        return true;
      }),
    [allEngines, osFilter, offloadOnly, nvmeOnly, myPlatOnly, hw.plat],
  );

  const grouped = useMemo(() => {
    const map = new Map<string, EngineSpec[]>();
    for (const tier of SQUEEZE_TIER_ORDER) map.set(tier, []);
    for (const e of filtered) {
      const list = map.get(e.squeezeTier) || [];
      list.push(e);
      map.set(e.squeezeTier, list);
    }
    return SQUEEZE_TIER_ORDER.map((tier) => ({
      tier,
      meta: getSqueezeTierMeta(tier, locale),
      engines: map.get(tier) || [],
    })).filter((g) => g.engines.length > 0);
  }, [filtered, locale]);

  const renderOsBadges = (eng: EngineSpec) => (
    <div className="flex flex-wrap items-center gap-1 text-3xs font-bold">
      {eng.winMode === "native" && (
        <span className="rounded-md bg-[var(--b-ok-bg)] px-1.5 py-0.5 text-[var(--b-ok-fg)]">
          {isEn ? "Win Native" : "Win 네이티브"}
        </span>
      )}
      {eng.winMode === "wsl2" && (
        <span className="rounded-md bg-[var(--b-warn-bg)] px-1.5 py-0.5 text-[var(--b-warn-fg)]">
          Win (WSL2)
        </span>
      )}
      {eng.os.includes("linux") && (
        <span className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-[var(--text)]">
          Linux
        </span>
      )}
      {eng.os.includes("macos") && (
        <span className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-[var(--text)]">
          macOS
        </span>
      )}
    </div>
  );

  const inner = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-[var(--text)]">
            {isEn
              ? `🔥 Hardware-Squeeze Inference Engines & OS Matrix (${allEngines.length} Engines)`
              : `🔥 하드웨어 극한 쥐어짜기 추론 엔진 · OS 호환 가이드 (${allEngines.length}종)`}
          </h3>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {isEn
              ? "When VRAM falls short, pick engines by how they squeeze RAM, CPU, NVMe, and fractional bpw—plus check Windows Native vs WSL2."
              : "VRAM이 모자랄 때 통상 엔진(vLLM·순정 llama.cpp)을 넘어 RAM·CPU·NVMe·초저비트로 끝까지 쥐어짜는 엔진과 Windows 네이티브/WSL2 여부를 한눈에 비교합니다."}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="min-h-[34px] rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-bold hover:border-[var(--accent)]"
          >
            {isEn ? "Close" : "닫기"}
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface2)]/60 p-2.5 text-2xs">
        <span className="mr-1 font-extrabold text-[var(--muted)]">OS:</span>
        {(
          [
            ["all", isEn ? "All OS" : "전체 OS"],
            ["win_native", isEn ? "Win Native Only" : "Win 네이티브만"],
            ["windows", isEn ? "Windows (+WSL2)" : "Windows (WSL2 포함)"],
            ["linux", "Linux"],
            ["macos", "macOS"],
          ] as [OsFilter, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setOsFilter(id)}
            aria-pressed={osFilter === id}
            className={`min-h-[30px] rounded-lg border px-2.5 py-1 font-bold transition ${
              osFilter === id
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]"
            }`}
          >
            {label}
          </button>
        ))}

        <span className="mx-1 text-[var(--border)]">|</span>

        <button
          type="button"
          onClick={() => setOffloadOnly((v) => !v)}
          aria-pressed={offloadOnly}
          className={`min-h-[30px] rounded-lg border px-2.5 py-1 font-bold ${
            offloadOnly
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          }`}
        >
          {isEn ? "RAM Offload" : "RAM 오프로드"}
        </button>
        <button
          type="button"
          onClick={() => setNvmeOnly((v) => !v)}
          aria-pressed={nvmeOnly}
          className={`min-h-[30px] rounded-lg border px-2.5 py-1 font-bold ${
            nvmeOnly
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          }`}
        >
          {isEn ? "NVMe Streaming" : "NVMe 스트리밍"}
        </button>
        <button
          type="button"
          onClick={() => setMyPlatOnly((v) => !v)}
          aria-pressed={myPlatOnly}
          className={`min-h-[30px] rounded-lg border px-2.5 py-1 font-bold ${
            myPlatOnly
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          }`}
        >
          {isEn ? `My HW (${tPlatform(hw.plat, locale, true)})` : `내 장비만 (${tPlatform(hw.plat, locale, true)})`}
        </button>

        {onChangeOs && hw.plat !== "apple" && (
          <div className="ml-auto flex items-center gap-1">
            <span className="font-bold text-[var(--muted)]">{isEn ? "Active OS:" : "현재 OS:"}</span>
            {(["windows", "linux"] as OsId[]).map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => onChangeOs(o)}
                className={`rounded-md border px-2 py-0.5 font-bold ${
                  effOs === o
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                }`}
              >
                {o === "windows" ? "Windows" : "Linux"}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Grouped Engine Cards */}
      {grouped.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-6 text-center text-xs text-[var(--muted)]">
          {isEn ? "No engines match the selected OS/squeeze filters." : "선택한 OS·쥐어짜기 필터에 해당하는 엔진이 없습니다."}
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map(({ tier, meta, engines }) => (
            <section key={tier} className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <h4 className="text-sm font-extrabold text-[var(--text)]">{meta.label}</h4>
                <span className="text-2xs text-[var(--muted)]">{meta.desc}</span>
              </div>
              <div className="grid gap-2.5 md:grid-cols-2">
                {engines.map((eng) => {
                  const osSt = getEngineOsStatus(eng, effOs, locale);
                  const platOk = eng.platforms.includes(hw.plat);
                  return (
                    <div
                      key={eng.id}
                      className={`rounded-xl border p-3 transition ${
                        platOk && osSt.ok
                          ? "border-[var(--border)] bg-[var(--surface)]"
                          : "border-[var(--border)]/60 bg-[var(--surface2)]/40 opacity-80"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <a
                              href={eng.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm font-extrabold text-[var(--accent)] hover:underline"
                            >
                              {eng.name} ↗
                            </a>
                            <span className="rounded-md bg-[var(--surface2)] px-1.5 py-0.5 font-mono text-3xs font-bold text-[var(--muted)]">
                              ≥{eng.minBpw}bpw
                            </span>
                            {eng.license && (
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-3xs font-bold ${
                                  /AGPL|EULA|Custom/i.test(eng.license)
                                    ? "bg-[var(--b-warn-bg)] text-[var(--b-warn-fg)]"
                                    : "border border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]"
                                }`}
                              >
                                {eng.license}
                              </span>
                            )}
                          </div>
                        </div>
                        {renderOsBadges(eng)}
                      </div>

                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--text)]">{eng.squeezeNote}</p>

                      {eng.statusNote && (
                        <p className="mt-1.5 rounded-lg bg-amber-500/15 px-2 py-1 text-3xs font-semibold text-[var(--warn)]">
                          {eng.statusNote}
                        </p>
                      )}

                      {/* Squeeze Weapons */}
                      <div className="mt-2 flex flex-wrap gap-1">
                        {eng.squeezeWeapons.map((w) => (
                          <span
                            key={w}
                            className="rounded-md border border-[var(--accent)]/35 bg-[var(--accent-soft)]/50 px-1.5 py-0.5 text-3xs font-bold text-[var(--accent)]"
                          >
                            {w}
                          </span>
                        ))}
                        {eng.guiWrappers && eng.guiWrappers.length > 0 && (
                          <span className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-3xs font-semibold text-[var(--muted)]">
                            GUI: {eng.guiWrappers.join(" · ")}
                          </span>
                        )}
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-2 text-3xs">
                        <span className="text-[var(--muted)]">
                          {platOk
                            ? osSt.kind === "native"
                              ? isEn
                                ? `✅ Native on your ${tPlatform(hw.plat, locale, true)} (${effOs})`
                                : `✅ 내 장비(${tPlatform(hw.plat, locale, true)} · ${effOs}) 네이티브 지원`
                              : osSt.kind === "wsl2"
                                ? isEn
                                  ? "⚠️ Requires WSL2 / Docker on Windows"
                                  : "⚠️ Windows에서는 WSL2 / Docker 필요"
                                : isEn
                                  ? `⛔ Not available on ${effOs}`
                                  : `⛔ 현재 OS(${effOs}) 미지원`
                            : isEn
                              ? `Hardware: ${eng.platforms.slice(0, 4).map((p) => tPlatform(p, locale, true)).join(", ")}`
                              : `지원 GPU: ${eng.platforms.slice(0, 4).map((p) => tPlatform(p, locale, true)).join(", ")}`}
                        </span>
                        {onSelectEngine && activeRow && platOk && osSt.ok && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectEngine(eng.id);
                              onClose?.();
                            }}
                            className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-3xs font-bold text-[var(--on-accent)] hover:opacity-95"
                          >
                            {isEn ? "Apply to Workbench →" : "워크벤치에 적용 →"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );

  if (!asModal) {
    return <div className="ark-card rounded-2xl p-4 sm:p-5">{inner}</div>;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? "Inference Engine & OS Guide" : "추론 엔진·OS 가이드"}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="my-4 w-full max-w-5xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-2xl sm:p-6">
        {inner}
      </div>
    </div>
  );
};
