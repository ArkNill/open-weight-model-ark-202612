import React, { useEffect, useRef, useState } from "react";
import {
  DISPLAY_DENSITY_OPTIONS,
  DISPLAY_FONT_OPTIONS,
  DISPLAY_MONO_FONT_OPTIONS,
  DISPLAY_SIZE_OPTIONS,
  DISPLAY_WIDTH_OPTIONS,
  type DisplayPrefs,
} from "@core/displayPrefs";
import { useDisplayPrefs } from "../display/useDisplayPrefs";
import { useLocale } from "../i18n";

interface Props {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}

export const DisplaySettings: React.FC<Props> = ({ open, onToggle, onClose }) => {
  const { locale, t } = useLocale();
  const { prefs, isDefault, storageBlocked, updatePrefs, resetPrefs } = useDisplayPrefs();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const [openSnapshot, setOpenSnapshot] = useState<DisplayPrefs | null>(() => (open ? { ...prefs } : null));

  // Close on outside pointer click or Escape key
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  // Capture prefs snapshot on false -> true transition, and restore focus on true -> false
  useEffect(() => {
    if (!wasOpenRef.current && open) {
      setOpenSnapshot({ ...prefs });
    } else if (wasOpenRef.current && !open) {
      triggerRef.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open, prefs]);

  const changedSinceOpen = Boolean(openSnapshot && JSON.stringify(prefs) !== JSON.stringify(openSnapshot));

  const activeSummary =
    isDefault
      ? null
      : [
          prefs.size !== "auto"
            ? prefs.size === "base"
              ? "+0px"
              : prefs.size === "lg"
                ? "+3px"
                : "+4px"
            : null,
          prefs.width !== "focused"
            ? prefs.width === "auto"
              ? locale === "en"
                ? "Wide"
                : "와이드"
              : locale === "en"
                ? "Max"
                : "꽉 차게"
            : null,
          prefs.density === "compact" ? (locale === "en" ? "Compact" : "조밀") : null,
          prefs.font === "pretendard" ? "Pretendard" : null,
          prefs.monoFont === "jetbrains" ? "JB Mono" : null,
        ]
          .filter(Boolean)
          .join("·");

  const sizeBadgeLabel =
    locale === "en"
      ? prefs.size === "auto"
        ? "Auto (+1.5/+2/+3px)"
        : prefs.size === "base"
          ? "+0px (Base 12px)"
          : prefs.size === "lg"
            ? "+3px (Body 15px)"
            : "+4px (Body 16px)"
      : prefs.size === "auto"
        ? "자동 (+1.5/+2/+3px)"
        : prefs.size === "base"
          ? "+0px (기본 12px)"
          : prefs.size === "lg"
            ? "+3px (본문 15px)"
            : "+4px (본문 16px)";

  const getSizeCopy = (id: (typeof DISPLAY_SIZE_OPTIONS)[number]["id"], fallbackLabel: string, fallbackHint: string) => {
    if (locale === "ko") return { label: fallbackLabel, hint: fallbackHint };
    switch (id) {
      case "auto":
        return { label: "Auto", hint: "Mobile +1.5 · Desktop +2 · QHD/4K +3px" };
      case "base":
        return { label: t("displayFontBase"), hint: "Compact base density (12px)" };
      case "lg":
        return { label: "Large", hint: "Fixed larger text (15px body)" };
      case "xl":
        return { label: "XL", hint: "Extra large text (16px body)" };
    }
  };

  const getWidthCopy = (id: (typeof DISPLAY_WIDTH_OPTIONS)[number]["id"], fallbackLabel: string, fallbackHint: string) => {
    if (locale === "ko") {
      return {
        label: fallbackLabel,
        hint: id === "auto" ? "1792px·우측패널" : id === "wide" ? "2208px·우측패널" : fallbackHint,
        title:
          id === "auto"
            ? "최대 1792px · 1500px+ 초광폭 화면에서 우측 상세 패널 표시"
            : id === "wide"
              ? "최대 2208px · 1500px+ 초광폭 화면에서 우측 상세 패널 표시"
              : fallbackHint,
      };
    }
    switch (id) {
      case "focused":
        return { label: "Focused", hint: "Default · 1280px", title: "Default focused width (1280px)" };
      case "auto":
        return {
          label: "Wide",
          hint: "1792px · Side panel",
          title: "Up to 1792px · Enables right detail panel on 1500px+ viewports",
        };
      case "wide":
        return {
          label: "Max",
          hint: "2208px · Side panel",
          title: "Up to 2208px · Enables right detail panel on 1500px+ viewports",
        };
    }
  };

  const getDensityCopy = (
    id: (typeof DISPLAY_DENSITY_OPTIONS)[number]["id"],
    fallbackLabel: string,
    fallbackHint: string,
  ) => {
    if (locale === "ko") return { label: fallbackLabel, hint: fallbackHint };
    return id === "standard"
      ? { label: t("displayDensityStd"), hint: "Default cell padding" }
      : { label: t("displayDensityCompact"), hint: "Fit more rows" };
  };

  const getFontCopy = (id: (typeof DISPLAY_FONT_OPTIONS)[number]["id"], fallbackLabel: string) => {
    if (locale === "ko") {
      return {
        label: fallbackLabel,
        hint: id === "system" ? "0 KB · 즉시 표시" : "한글·숫자 균형",
      };
    }
    return id === "system"
      ? { label: t("displayFontSystem"), hint: "0 KB · Instant render" }
      : { label: "Pretendard", hint: "Balanced CJK & numerals" };
  };

  const getMonoFontCopy = (
    id: (typeof DISPLAY_MONO_FONT_OPTIONS)[number]["id"],
    fallbackLabel: string,
    fallbackHint: string,
  ) => {
    if (locale === "ko") return { label: fallbackLabel, hint: fallbackHint };
    return id === "system"
      ? { label: t("displayMonoSystem"), hint: "0 KB · OS default" }
      : { label: "JetBrains Mono", hint: "~35 KB · Crisp numbers & CLI" };
  };

  return (
    <div ref={wrapRef} className="relative inline-flex shrink-0 items-center">
      <button
        ref={triggerRef}
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls="ark-display-popover"
        aria-haspopup="dialog"
        className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg border px-3 py-1 text-xs font-bold transition ${
          open
            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
            : !isDefault
              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--accent)]/55 bg-[var(--accent-soft)]/70 text-[var(--accent)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
        }`}
        title={t("displaySubtitle")}
      >
        <span>{locale === "en" ? `Aa ${t("displayBtn")}` : "Aa 화면 최적화"}</span>
        {activeSummary ? (
          <span className={`hidden font-mono text-3xs sm:inline ${open ? "opacity-90" : ""}`}>({activeSummary})</span>
        ) : null}
      </button>

      {open && (
        <div
          id="ark-display-popover"
          role="dialog"
          aria-label={t("displayTitle")}
          className="fixed left-2 right-2 top-12 z-50 mx-auto flex max-h-[calc(100dvh-3.75rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-xs shadow-2xl lg:absolute lg:left-0 lg:right-auto lg:top-full lg:mt-1.5 lg:mx-0 lg:w-[404px] lg:max-w-[calc(100vw-1rem)] lg:max-h-[calc(100dvh-4.25rem)]"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
            <div>
              <strong className="text-sm">{t("displayTitle")}</strong>
              <p className="break-keep text-2xs text-[var(--muted)]">{t("displaySubtitle")}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[28px] rounded-lg border border-[var(--border)] px-2 py-0.5 text-xs font-semibold hover:bg-[var(--surface2)]"
              aria-label={t("close")}
            >
              ✕
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3.5 py-2.5">
            {/* 1. Font Scale (Auto via CSS media + manual click options; zero JS screen probing) */}
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-1 text-xs font-bold text-[var(--text)]">
                {t("displayFontSize")}{" "}
                <span className="font-normal text-2xs text-[var(--muted)]">
                  {locale === "en" ? "(text scale only · layout preserved)" : "(글자만 확대 · 도크·여백 보존)"}
                </span>
              </legend>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {DISPLAY_SIZE_OPTIONS.map((opt) => {
                  const active = prefs.size === opt.id;
                  const copy = getSizeCopy(opt.id, opt.label, opt.hint);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updatePrefs({ size: opt.id })}
                      className={`min-h-[38px] rounded-lg border px-1.5 py-1 text-center transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                      }`}
                      title={copy.hint}
                    >
                      <div className="font-bold">{copy.label}</div>
                      <div className={`font-mono text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>{opt.pct}</div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* 2. Container Width */}
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-1 text-xs font-bold text-[var(--text)]">{t("displayWidth")}</legend>
              <div className="grid grid-cols-3 gap-1.5">
                {DISPLAY_WIDTH_OPTIONS.map((opt) => {
                  const active = prefs.width === opt.id;
                  const copy = getWidthCopy(opt.id, opt.label, opt.hint);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updatePrefs({ width: opt.id })}
                      title={copy.title}
                      className={`min-h-[38px] rounded-lg border px-1.5 py-1 text-center transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                      }`}
                    >
                      <div className="font-bold">{copy.label}</div>
                      <div className={`break-keep text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>{copy.hint}</div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* 3. Table Row Density */}
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-1 text-xs font-bold text-[var(--text)]">
                {t("displayDensity")}{" "}
                <span className="font-normal text-2xs text-[var(--muted)]">
                  {locale === "en" ? "(table cell padding only)" : "(셀 세로 여백만 조절)"}
                </span>
              </legend>
              <div className="grid grid-cols-2 gap-1.5">
                {DISPLAY_DENSITY_OPTIONS.map((opt) => {
                  const active = prefs.density === opt.id;
                  const copy = getDensityCopy(opt.id, opt.label, opt.hint);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updatePrefs({ density: opt.id })}
                      className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-left transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                      }`}
                    >
                      <div className="font-bold">{copy.label}</div>
                      <div className={`text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>{copy.hint}</div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* 4. One-Click Font Selector (Self-hosted opt-in, zero 3rd-party requests) */}
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-1 text-xs font-bold text-[var(--text)]">
                {t("displayFontFace")}{" "}
                <span className="font-normal text-2xs text-[var(--muted)]">
                  {locale === "en" ? "(zero 3rd-party requests)" : "(외부 제3자 요청 0건)"}
                </span>
              </legend>
              <div className="grid grid-cols-2 gap-1.5">
                {DISPLAY_FONT_OPTIONS.map((opt) => {
                  const active = prefs.font === opt.id;
                  const copy = getFontCopy(opt.id, opt.label);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updatePrefs({ font: opt.id })}
                      className={`min-h-[38px] rounded-lg border px-2.5 py-1 text-left transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                      }`}
                    >
                      <div className="font-bold">{copy.label}</div>
                      <div className={`text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>{copy.hint}</div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* 5. Monospace Font Selector (Same-origin opt-in JetBrains Mono) */}
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-1 text-xs font-bold text-[var(--text)]">
                {t("displayMonoFont")}{" "}
                <span className="font-normal text-2xs text-[var(--muted)]">
                  {locale === "en" ? "(no ligatures · same-origin)" : "(리거처 해제 · 동일 출처)"}
                </span>
              </legend>
              <div className="grid grid-cols-2 gap-1.5">
                {DISPLAY_MONO_FONT_OPTIONS.map((opt) => {
                  const active = prefs.monoFont === opt.id;
                  const copy = getMonoFontCopy(opt.id, opt.label, opt.hint);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updatePrefs({ monoFont: opt.id })}
                      className={`min-h-[38px] rounded-lg border px-2.5 py-1 text-left transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                      }`}
                    >
                      <div className="font-bold">{copy.label}</div>
                      <div className={`text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>{copy.hint}</div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* 6. Live Numeric + Text + CLI Preview Box */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)]/70 p-2">
              <div className="mb-1 flex items-center justify-between gap-2 text-3xs text-[var(--muted)]">
                <span className="whitespace-nowrap font-bold">{locale === "en" ? "Live Preview" : "표시 예시"}</span>
                <span className="truncate font-mono">{sizeBadgeLabel}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                <strong className="text-[var(--text)]">Qwen4-35B-A3B</strong>
                <span className="font-mono text-[var(--accent)]">24.0 GB</span>
                <span className="font-mono">128K</span>
                <span className="font-mono text-[var(--ok)]">42.8 tok/s</span>
              </div>
              <div className="mt-0.5 text-2xs text-[var(--muted)]">
                {locale === "en"
                  ? "Tabular numerals · Typography & license notice legibility"
                  : "한글 받침 가독성 · 라이선스 조건 보존 확인"}
              </div>
              <div className="mt-1 overflow-x-auto rounded bg-slate-950 px-2 py-1 font-mono text-2xs text-slate-100 whitespace-pre-wrap break-words">
                llama-server -m model.gguf -c 8192
              </div>
            </div>
          </div>

          {/* Sticky Footer: Privacy/Storage Note + Revert-to-Open + Reset */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-3xs text-[var(--muted)]">
            <span className="min-w-0 truncate">
              {storageBlocked
                ? locale === "en"
                  ? "⚠ Storage blocked — current tab only"
                  : "⚠ 저장소 차단됨 — 현재 탭만 유지"
                : locale === "en"
                  ? "Saved locally in this browser (excluded from URL)"
                  : "이 브라우저에만 저장 (URL 미포함)"}
            </span>
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              {changedSinceOpen && openSnapshot && (
                <button
                  type="button"
                  onClick={() =>
                    updatePrefs({
                      size: openSnapshot.size,
                      width: openSnapshot.width,
                      density: openSnapshot.density,
                      font: openSnapshot.font,
                      monoFont: openSnapshot.monoFont,
                    })
                  }
                  className="whitespace-nowrap rounded-md border border-[var(--accent)]/60 bg-[var(--accent-soft)] px-2 py-1 text-2xs font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
                >
                  {locale === "en" ? "Revert" : "열기 전으로"}
                </button>
              )}
              <button
                type="button"
                disabled={isDefault}
                onClick={resetPrefs}
                className="whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-2xs font-semibold text-[var(--text)] hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("displayReset")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
