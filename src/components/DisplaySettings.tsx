import React, { useEffect, useRef, useState } from "react";
import {
  DISPLAY_DENSITY_OPTIONS,
  DISPLAY_FONT_OPTIONS,
  DISPLAY_SIZE_OPTIONS,
  DISPLAY_WIDTH_OPTIONS,
} from "@core/displayPrefs";
import { useDisplayPrefs } from "../display/useDisplayPrefs";

interface Props {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}

export const DisplaySettings: React.FC<Props> = ({ open, onToggle, onClose }) => {
  const { prefs, isDefault, storageBlocked, updatePrefs, resetPrefs } = useDisplayPrefs();
  const [fontSectionOpen, setFontSectionOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  // Close on outside pointer click
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open, onClose]);

  // Restore focus to trigger button when closing from open state
  useEffect(() => {
    if (wasOpenRef.current && !open) {
      triggerRef.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open]);

  const activeSummary =
    isDefault
      ? null
      : [
          prefs.size !== "base" ? (prefs.size === "lg" ? "112%" : "125%") : null,
          prefs.width !== "auto" ? (prefs.width === "focused" ? "1280" : "넓게") : null,
          prefs.density === "compact" ? "조밀" : null,
          prefs.font === "pretendard" ? "Pretendard" : null,
        ]
          .filter(Boolean)
          .join("·");

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls="ark-display-popover"
        aria-haspopup="dialog"
        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
          open || !isDefault
            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
            : "border-[var(--border)] hover:bg-[var(--surface2)]"
        }`}
        title="글자 크기·화면 폭·표 간격·글꼴 설정"
      >
        Aa 화면{activeSummary ? <span className="ml-1 hidden font-mono text-3xs sm:inline">({activeSummary})</span> : null}
      </button>

      {open && (
        <div
          id="ark-display-popover"
          role="dialog"
          aria-label="화면 및 글꼴 설정"
          className="fixed left-2 right-2 top-14 z-50 mx-auto max-h-[calc(100dvh-4.5rem)] max-w-sm overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs shadow-2xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-1.5 sm:mx-0 sm:w-[360px] sm:max-w-[calc(100vw-1rem)]"
        >
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
            <div>
              <strong className="text-sm">Aa 화면 · 글꼴 최적화</strong>
              <p className="text-2xs text-[var(--muted)]">100% 클릭식 · 현재 화면에 즉시 반영됩니다</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[28px] rounded-lg border border-[var(--border)] px-2 py-0.5 text-xs font-semibold hover:bg-[var(--surface2)]"
              aria-label="화면 설정 닫기"
            >
              ✕
            </button>
          </div>

          <div className="space-y-3.5">
            {/* 1. Font Scale (Typography-only token scaling; root remains 16px) */}
            <fieldset className="space-y-1.5 border-0 p-0 m-0">
              <legend className="text-xs font-bold text-[var(--text)]">
                글자 크기 <span className="font-normal text-2xs text-[var(--muted)]">(글자만 확대 · 도크·여백 보존)</span>
              </legend>
              <div className="grid grid-cols-3 gap-1.5">
                {DISPLAY_SIZE_OPTIONS.map((opt) => {
                  const active = prefs.size === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updatePrefs({ size: opt.id })}
                      className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-center transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                      }`}
                    >
                      <div className="font-bold">{opt.label}</div>
                      <div className={`font-mono text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>{opt.pct}</div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* 2. Container Width */}
            <fieldset className="space-y-1.5 border-0 p-0 m-0">
              <legend className="text-xs font-bold text-[var(--text)]">화면 폭</legend>
              <div className="grid grid-cols-3 gap-1.5">
                {DISPLAY_WIDTH_OPTIONS.map((opt) => {
                  const active = prefs.width === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updatePrefs({ width: opt.id })}
                      className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-center transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                      }`}
                    >
                      <div className="font-bold">{opt.label}</div>
                      <div className={`text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>{opt.hint}</div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* 3. Table Row Density */}
            <fieldset className="space-y-1.5 border-0 p-0 m-0">
              <legend className="text-xs font-bold text-[var(--text)]">
                표 간격 <span className="font-normal text-2xs text-[var(--muted)]">(셀 세로 여백만 조절)</span>
              </legend>
              <div className="grid grid-cols-2 gap-1.5">
                {DISPLAY_DENSITY_OPTIONS.map((opt) => {
                  const active = prefs.density === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updatePrefs({ density: opt.id })}
                      className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-left transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                      }`}
                    >
                      <div className="font-bold">{opt.label}</div>
                      <div className={`text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>{opt.hint}</div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* 4. Collapsible Font Family Selector (Same-Origin Opt-In Pretendard) */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)]/50 p-2.5">
              <button
                type="button"
                onClick={() => setFontSectionOpen((v) => !v)}
                aria-expanded={fontSectionOpen}
                className="flex w-full items-center justify-between gap-2 text-left font-bold"
              >
                <span>
                  {fontSectionOpen ? "▾" : "▸"} 글꼴 선택{" "}
                  <span className="font-normal text-2xs text-[var(--muted)]">
                    (현재: {prefs.font === "pretendard" ? "Pretendard" : "시스템 기본"})
                  </span>
                </span>
                <span className="text-3xs text-[var(--accent)]">{fontSectionOpen ? "접기" : "변경"}</span>
              </button>

              {fontSectionOpen && (
                <fieldset className="mt-2 space-y-1.5 border-0 p-0 m-0">
                  <legend className="sr-only">글꼴 선택</legend>
                  {DISPLAY_FONT_OPTIONS.map((opt) => {
                    const active = prefs.font === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => updatePrefs({ font: opt.id })}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold">{opt.label}</div>
                          <div className={`text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>{opt.hint}</div>
                        </div>
                        <span className="shrink-0 text-xs">{active ? "✓" : ""}</span>
                      </button>
                    );
                  })}
                  <p className="text-3xs leading-relaxed text-[var(--muted)]">
                    Pretendard(v1.3.9 · SIL OFL 1.1)는 동일 출처 동적 분할로 제공되며, 선택 시에만 현재 화면의 글자 조각을 불러옵니다(외부 제3자 서버 요청 0건).
                  </p>
                </fieldset>
              )}
            </div>

            {/* 5. Live Numeric + Korean + CLI Preview Box (Explicitly labeled as sample) */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)]/70 p-2.5">
              <div className="mb-1 flex items-center justify-between text-3xs text-[var(--muted)]">
                <span className="font-bold">표시 예시 (실제 측정치가 아닌 가독성 샘플)</span>
                <span className="font-mono">{prefs.size === "base" ? "100%" : prefs.size === "lg" ? "112.5%" : "125%"}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                <strong className="text-[var(--text)]">Qwen4-35B-A3B</strong>
                <span className="font-mono text-[var(--accent)]">24.0 GB</span>
                <span className="font-mono">128K</span>
                <span className="font-mono text-[var(--ok)]">42.8 tok/s</span>
              </div>
              <div className="mt-0.5 text-2xs text-[var(--muted)]">한글 받침 가독성 · 라이선스 조건 보존 확인</div>
              <div className="mt-1 overflow-x-auto rounded bg-slate-950 px-2 py-1 font-mono text-2xs text-slate-100 whitespace-nowrap">
                llama-server -m model.gguf --ctx-size 8192
              </div>
            </div>

            {/* Footer: Privacy/Storage Note + Reset */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 text-3xs text-[var(--muted)]">
              <span>
                {storageBlocked
                  ? "⚠ 저장소 차단됨 — 현재 탭에서만 유지됩니다"
                  : "이 브라우저에만 저장 (공유 URL에는 미포함)"}
              </span>
              <button
                type="button"
                disabled={isDefault}
                onClick={resetPrefs}
                className="rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-2xs font-semibold text-[var(--text)] hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                화면 설정 초기화
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
