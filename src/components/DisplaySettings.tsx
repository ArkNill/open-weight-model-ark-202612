import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DISPLAY_DENSITY_OPTIONS,
  DISPLAY_FONT_OPTIONS,
  DISPLAY_MONO_FONT_OPTIONS,
  DISPLAY_SIZE_OPTIONS,
  DISPLAY_WIDTH_CHOICES,
  type DisplayWidth,
  type DisplayWidthChoice,
} from "@core/displayPrefs";
import type { ArkAppId } from "@core/navLinks";
import { useDisplayPrefs, type DisplayPrefsSnapshot } from "../display/useDisplayPrefs";
import { useLocale } from "../i18n";

interface Props {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  align?: "left" | "right";
  defaultWidth?: DisplayWidth;
  appId?: ArkAppId;
}

function handleRadioGroupKeyDown<T extends string>(
  e: React.KeyboardEvent<HTMLButtonElement>,
  options: ReadonlyArray<{ id: T }>,
  current: T,
  onSelect: (next: T) => void,
): void {
  const idx = options.findIndex((o) => o.id === current);
  if (idx < 0) return;
  let nextIdx = -1;
  if (e.key === "ArrowRight" || e.key === "ArrowDown") {
    nextIdx = (idx + 1) % options.length;
  } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
    nextIdx = (idx - 1 + options.length) % options.length;
  } else if (e.key === "Home") {
    nextIdx = 0;
  } else if (e.key === "End") {
    nextIdx = options.length - 1;
  }
  if (nextIdx >= 0) {
    e.preventDefault();
    onSelect(options[nextIdx].id);
    const group = e.currentTarget.closest('[role="radiogroup"]');
    const radios = group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    radios?.[nextIdx]?.focus();
  }
}

export const DisplaySettings: React.FC<Props> = ({
  open,
  onToggle,
  onClose,
  align = "right",
  defaultWidth,
  appId = "ark",
}) => {
  const { locale, t } = useLocale();
  const isEn = locale === "en";
  const {
    prefs,
    storedPrefs,
    widthChoice,
    appDefaultWidth,
    hasSavedPrefs,
    isDefault,
    storageBlocked,
    updatePrefs,
    restoreSnapshot,
    resetPrefs,
  } = useDisplayPrefs({ defaultWidth });

  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);
  const [openSnapshot, setOpenSnapshot] = useState<DisplayPrefsSnapshot | null>(() =>
    open ? { stored: { ...storedPrefs }, hasSavedPrefs } : null,
  );
  const [anchorPos, setAnchorPos] = useState<{ top: number; right: number; left: number; isNarrow: boolean }>({
    top: 56,
    right: 8,
    left: 8,
    isNarrow: false,
  });

  const recomputePos = useCallback(() => {
    if (typeof window === "undefined") return;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const isNarrow = vw < 768;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect || isNarrow) {
      const top = rect ? Math.min(Math.max(48, Math.round(rect.bottom + 6)), 120) : 56;
      setAnchorPos({ top, right: 8, left: 8, isNarrow: true });
      return;
    }
    const top = Math.max(48, Math.round(rect.bottom + 6));
    const right = Math.max(8, Math.round(vw - rect.right));
    const left = Math.max(8, Math.round(rect.left));
    setAnchorPos({ top, right, left, isNarrow: false });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    recomputePos();
  }, [open, recomputePos]);

  useEffect(() => {
    if (!open) return;
    const onResizeOrScroll = () => recomputePos();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === "Tab" && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]):not([tabindex="-1"]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !panelRef.current.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
    };
  }, [open, onClose, recomputePos]);

  // Capture stored snapshot + saved-key presence on false -> true, move focus inside panel, restore trigger focus on close
  useEffect(() => {
    if (!wasOpenRef.current && open) {
      setOpenSnapshot({ stored: { ...storedPrefs }, hasSavedPrefs });
      requestAnimationFrame(() => {
        const first = panelRef.current?.querySelector<HTMLElement>(
          'button:not([disabled]):not([tabindex="-1"]), [tabindex="0"]',
        );
        (first || panelRef.current)?.focus();
      });
    } else if (wasOpenRef.current && !open) {
      triggerRef.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open, storedPrefs, hasSavedPrefs]);

  const changedSinceOpen = Boolean(
    openSnapshot &&
      (openSnapshot.hasSavedPrefs !== hasSavedPrefs ||
        JSON.stringify(storedPrefs) !== JSON.stringify(openSnapshot.stored)),
  );

  const activeSummary = isDefault
    ? null
    : [
        storedPrefs.size !== "auto"
          ? storedPrefs.size === "base"
            ? "+0px"
            : storedPrefs.size === "lg"
              ? "+3px"
              : "+4px"
          : null,
        storedPrefs.width !== undefined
          ? storedPrefs.width === "focused"
            ? isEn
              ? "1280px"
              : "집중"
            : storedPrefs.width === "auto"
              ? isEn
                ? "1792px"
                : "와이드"
              : isEn
                ? "2208px"
                : "꽉 차게"
          : null,
        storedPrefs.density === "compact" ? (isEn ? "Compact" : "조밀") : null,
        storedPrefs.font === "pretendard" ? "Pretendard" : null,
        storedPrefs.monoFont === "jetbrains" ? "JB Mono" : null,
      ]
        .filter(Boolean)
        .join(" · ");

  const sizeBadgeLabel = isEn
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
    if (!isEn) return { label: fallbackLabel, hint: fallbackHint };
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

  const getWidthCopy = (id: DisplayWidthChoice) => {
    const appDefPx = appDefaultWidth === "focused" ? "1280px" : "1792px";
    if (!isEn) {
      switch (id) {
        case "inherit":
          return {
            label: "앱별 기본",
            hint: `현재 ${appDefPx}`,
            title: "방주 1280px · 도감/해부도 1792px 기본 폭 상속 (타 앱에 영향 없음)",
          };
        case "focused":
          return {
            label: "집중",
            hint: "1280px",
            title: "모든 앱 본문을 최대 1280px로 통일",
          };
        case "auto":
          return {
            label: "와이드",
            hint: "1792px",
            title:
              appId === "ark"
                ? "모든 앱 본문을 최대 1792px로 통일 · 방주 1500px+ 화면에서 우측 상세 패널 표시"
                : "모든 앱 본문을 최대 1792px로 통일",
          };
        case "wide":
          return {
            label: "꽉 차게",
            hint: "2208px",
            title:
              appId === "ark"
                ? "모든 앱 본문을 최대 2208px로 통일 · 방주 1500px+ 화면에서 우측 상세 패널 표시"
                : "모든 앱 본문을 최대 2208px로 통일",
          };
      }
    }
    switch (id) {
      case "inherit":
        return {
          label: "App Default",
          hint: `Now ${appDefPx}`,
          title: "Inherit each app's default body width (Ark 1280px · Atlas/X-Ray 1792px)",
        };
      case "focused":
        return {
          label: "Focused",
          hint: "1280px",
          title: "Apply 1280px max body width across all apps",
        };
      case "auto":
        return {
          label: "Wide",
          hint: "1792px",
          title:
            appId === "ark"
              ? "Apply 1792px max body width · Enables right detail panel on 1500px+ viewports in Ark"
              : "Apply 1792px max body width across all apps",
        };
      case "wide":
        return {
          label: "Max",
          hint: "2208px",
          title:
            appId === "ark"
              ? "Apply 2208px max body width · Enables right detail panel on 1500px+ viewports in Ark"
              : "Apply 2208px max body width across all apps",
        };
    }
  };

  const getDensityCopy = (
    id: (typeof DISPLAY_DENSITY_OPTIONS)[number]["id"],
    fallbackLabel: string,
    fallbackHint: string,
  ) => {
    if (!isEn) return { label: fallbackLabel, hint: fallbackHint };
    return id === "standard"
      ? { label: t("displayDensityStd"), hint: "Default cell padding" }
      : { label: t("displayDensityCompact"), hint: "Fit more rows" };
  };

  const getFontCopy = (id: (typeof DISPLAY_FONT_OPTIONS)[number]["id"], fallbackLabel: string) => {
    if (!isEn) {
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
    if (!isEn) return { label: fallbackLabel, hint: fallbackHint };
    return id === "system"
      ? { label: t("displayMonoSystem"), hint: "0 KB · OS default" }
      : { label: "JetBrains Mono", hint: "~35 KB · Crisp numbers & CLI" };
  };

  const popoverStyle: React.CSSProperties = anchorPos.isNarrow
    ? {
        position: "fixed",
        top: `${anchorPos.top}px`,
        left: "8px",
        right: "8px",
        maxHeight: `calc(100dvh - ${anchorPos.top + 12}px)`,
      }
    : {
        position: "fixed",
        top: `${anchorPos.top}px`,
        ...(align === "right" ? { right: `${anchorPos.right}px` } : { left: `${anchorPos.left}px` }),
        width: "412px",
        maxWidth: "calc(100vw - 16px)",
        maxHeight: `calc(100dvh - ${anchorPos.top + 12}px)`,
      };

  const panelNode = open ? (
    <div
      ref={panelRef}
      id="ark-display-popover"
      role="dialog"
      aria-label={t("displayTitle")}
      style={popoverStyle}
      className="z-50 mx-auto flex max-w-sm flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-xs shadow-2xl md:mx-0 md:max-w-none"
    >
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <strong className="text-sm">{t("displayTitle")}</strong>
            {activeSummary && (
              <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-3xs font-bold text-[var(--accent)]">
                {activeSummary}
              </span>
            )}
          </div>
          <p className="mt-0.5 break-keep text-2xs text-[var(--muted)]">{t("displaySubtitle")}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ark-chrome-focus min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] shrink-0 rounded-lg border border-[var(--border)] px-2 py-0.5 text-xs font-semibold hover:bg-[var(--surface2)]"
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
              {isEn ? "(text scale only · layout preserved)" : "(글자만 확대 · 도크·여백 보존)"}
            </span>
          </legend>
          <div role="radiogroup" aria-label={t("displayFontSize")} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {DISPLAY_SIZE_OPTIONS.map((opt) => {
              const active = storedPrefs.size === opt.id;
              const copy = getSizeCopy(opt.id, opt.label, opt.hint);
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => updatePrefs({ size: opt.id })}
                  onKeyDown={(e) =>
                    handleRadioGroupKeyDown(e, DISPLAY_SIZE_OPTIONS, storedPrefs.size, (id) =>
                      updatePrefs({ size: id }),
                    )
                  }
                  className={`ark-chrome-focus min-h-[40px] rounded-lg border px-1.5 py-1 text-center transition ${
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

        {/* 2. Body Width (4-stage: App Default inherit + 3 explicit cross-app widths; top chrome stays 112rem) */}
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1 text-xs font-bold text-[var(--text)]">
            {t("displayWidth")}{" "}
            <span className="font-normal text-2xs text-[var(--muted)]">
              {isEn ? "(body canvas only · top bar stays aligned)" : "(본문 영역만 조절 · 상단 바 고정)"}
            </span>
          </legend>
          <div role="radiogroup" aria-label={t("displayWidth")} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {DISPLAY_WIDTH_CHOICES.map((opt) => {
              const active = widthChoice === opt.id;
              const copy = getWidthCopy(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => updatePrefs({ width: opt.id })}
                  onKeyDown={(e) =>
                    handleRadioGroupKeyDown(e, DISPLAY_WIDTH_CHOICES, widthChoice, (id) =>
                      updatePrefs({ width: id }),
                    )
                  }
                  title={copy.title}
                  className={`ark-chrome-focus min-h-[42px] min-w-0 rounded-lg border px-1.5 py-1 text-center transition ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)] hover:border-[var(--accent)]"
                  }`}
                >
                  <div className="truncate font-bold">{copy.label}</div>
                  <div className={`truncate font-mono text-3xs ${active ? "opacity-90" : "text-[var(--muted)]"}`}>
                    {copy.hint}
                  </div>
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
              {isEn ? "(table cell padding only)" : "(셀 세로 여백만 조절)"}
            </span>
          </legend>
          <div role="radiogroup" aria-label={t("displayDensity")} className="grid grid-cols-2 gap-1.5">
            {DISPLAY_DENSITY_OPTIONS.map((opt) => {
              const active = storedPrefs.density === opt.id;
              const copy = getDensityCopy(opt.id, opt.label, opt.hint);
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => updatePrefs({ density: opt.id })}
                  onKeyDown={(e) =>
                    handleRadioGroupKeyDown(e, DISPLAY_DENSITY_OPTIONS, storedPrefs.density, (id) =>
                      updatePrefs({ density: id }),
                    )
                  }
                  className={`ark-chrome-focus min-h-[38px] rounded-lg border px-2.5 py-1 text-left transition ${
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

        {/* 4. One-Click Font Selector */}
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1 text-xs font-bold text-[var(--text)]">
            {t("displayFontFace")}{" "}
            <span className="font-normal text-2xs text-[var(--muted)]">
              {isEn ? "(zero 3rd-party requests)" : "(외부 제3자 요청 0건)"}
            </span>
          </legend>
          <div role="radiogroup" aria-label={t("displayFontFace")} className="grid grid-cols-2 gap-1.5">
            {DISPLAY_FONT_OPTIONS.map((opt) => {
              const active = storedPrefs.font === opt.id;
              const copy = getFontCopy(opt.id, opt.label);
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => updatePrefs({ font: opt.id })}
                  onKeyDown={(e) =>
                    handleRadioGroupKeyDown(e, DISPLAY_FONT_OPTIONS, storedPrefs.font, (id) =>
                      updatePrefs({ font: id }),
                    )
                  }
                  className={`ark-chrome-focus min-h-[38px] rounded-lg border px-2.5 py-1 text-left transition ${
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

        {/* 5. Monospace Font Selector */}
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1 text-xs font-bold text-[var(--text)]">
            {t("displayMonoFont")}{" "}
            <span className="font-normal text-2xs text-[var(--muted)]">
              {isEn ? "(no ligatures · same-origin)" : "(리거처 해제 · 동일 출처)"}
            </span>
          </legend>
          <div role="radiogroup" aria-label={t("displayMonoFont")} className="grid grid-cols-2 gap-1.5">
            {DISPLAY_MONO_FONT_OPTIONS.map((opt) => {
              const active = storedPrefs.monoFont === opt.id;
              const copy = getMonoFontCopy(opt.id, opt.label, opt.hint);
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => updatePrefs({ monoFont: opt.id })}
                  onKeyDown={(e) =>
                    handleRadioGroupKeyDown(e, DISPLAY_MONO_FONT_OPTIONS, storedPrefs.monoFont, (id) =>
                      updatePrefs({ monoFont: id }),
                    )
                  }
                  className={`ark-chrome-focus min-h-[38px] rounded-lg border px-2.5 py-1 text-left transition ${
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
            <span className="whitespace-nowrap font-bold">{isEn ? "Live Preview" : "표시 예시"}</span>
            <span className="truncate font-mono">{sizeBadgeLabel}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
            <strong className="text-[var(--text)]">Qwen4-35B-A3B</strong>
            <span className="font-mono text-[var(--accent)]">24.0 GB</span>
            <span className="font-mono">128K</span>
            <span className="font-mono text-[var(--ok)]">42.8 tok/s</span>
          </div>
          <div className="mt-0.5 text-2xs text-[var(--muted)]">
            {isEn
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
            ? isEn
              ? "⚠ Storage blocked — current tab only"
              : "⚠ 저장소 차단됨 — 현재 탭만 유지"
            : isEn
              ? "Saved locally in this browser (excluded from URL)"
              : "이 브라우저에만 저장 (URL 미포함)"}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {changedSinceOpen && openSnapshot && (
            <button
              type="button"
              onClick={() => restoreSnapshot(openSnapshot)}
              className="ark-chrome-focus min-h-[44px] sm:min-h-[30px] whitespace-nowrap rounded-md border border-[var(--accent)]/60 bg-[var(--accent-soft)] px-2.5 py-1 text-2xs font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
            >
              {isEn ? "Revert" : "열기 전으로"}
            </button>
          )}
          <button
            type="button"
            disabled={isDefault}
            onClick={resetPrefs}
            className="ark-chrome-focus min-h-[44px] sm:min-h-[30px] whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-2xs font-semibold text-[var(--text)] hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t("displayReset")}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div ref={wrapRef} className="relative inline-flex shrink-0 items-center">
      <button
        ref={triggerRef}
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls="ark-display-popover"
        aria-haspopup="dialog"
        aria-label={
          activeSummary
            ? isEn
              ? `Display settings (${activeSummary})`
              : `화면 설정 (${activeSummary})`
            : isEn
              ? "Display settings"
              : "화면 설정"
        }
        className={`ark-chrome-focus ark-chrome-icon-btn inline-flex items-center justify-center gap-1 rounded-lg border text-xs font-semibold transition whitespace-nowrap ${
          open
            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
            : !isDefault
              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)] hover:bg-[var(--surface2)]"
        }`}
        title={activeSummary ? `${t("displaySubtitle")} (${activeSummary})` : t("displaySubtitle")}
      >
        <span>Aa</span>
        <span className="ark-chrome-mid-up">{isEn ? "Display" : "화면"}</span>
        {!isDefault && (
          <span
            aria-hidden="true"
            className={`inline-block h-1.5 w-1.5 rounded-full ${open ? "bg-[var(--on-accent)]" : "bg-[var(--accent)]"}`}
          />
        )}
      </button>

      {panelNode && typeof document !== "undefined" ? createPortal(panelNode, document.body) : null}
    </div>
  );
};
