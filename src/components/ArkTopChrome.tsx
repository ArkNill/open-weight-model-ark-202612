/* Unified 2-Row Top Chrome for Model Ark (/), Architecture Atlas (/atlas/), and Layer X-Ray (/xray/)
 * Option A Consolidated Spec (2026-12-29):
 *   - Returns Fragment: (1) Skip-to-main button, (2) normal-flow Row 1 <header>, (3) sibling sticky Row 2 <div>
 *   - Fixed 112rem max-width chrome shell across all 3 apps (0px horizontal shift on app switch)
 *   - Left-pinned [Ark | Atlas | X-Ray] switcher (exact same order & width on all 3 apps)
 *   - Right-pinned [Aa Display] [KO|EN] [Share] [Light/Dark] (compressed to [Aa] [⋯] under <48em)
 *   - Row 2 sticky 48px target; ResizeObserver syncs --dock-h (overlays render via portal outside dock)
 *   - Zero browser hardware/locale probing (100% click-based)
 *   - 3-Site Public Web Bridge active at Row 1 center (>=48em; in [⋯] popover under <48em)
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DisplayWidth } from "@core/displayPrefs";
import { buildSiteBridgeLinks, type ArkAppId, type CrossAppHrefs } from "@core/navLinks";
import type { Locale } from "@core/types";
import { DisplaySettings } from "./DisplaySettings";

export interface ChromeSectionItem {
  id: string;
  /** Full label used at >=68em and inside dropdown menus / aria-label */
  label: string;
  /** Shorter label used at 48em..68em */
  shortLabel?: string;
  /** Ultra-compact label used on the <48em mobile trigger button */
  compactLabel?: string;
  badge?: string;
  active: boolean;
  onSelect: () => void;
  /** Optional split-button submenu (e.g. Ark catalog sheet picker) */
  splitMenu?: {
    ariaLabel: string;
    open: boolean;
    onToggle: () => void;
    onClose: () => void;
    renderPanel: () => React.ReactNode;
  };
}

interface Props {
  appId: ArkAppId;
  /** Page H1 title (preserved as sr-only heading while Row 1 center hosts the 3-site bridge switcher) */
  title: string;
  locale: Locale;
  onLocaleChange: (next: Locale) => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  appHrefs: CrossAppHrefs;
  defaultWidth: DisplayWidth;
  displayOpen: boolean;
  onToggleDisplay: () => void;
  onCloseDisplay: () => void;
  /** Optional share handler. If it returns a string URL, ArkTopChrome copies it & announces status. */
  onShare: () => void;
  /** Optional manual copy fallback URL when clipboard API fails */
  shareFallbackUrl?: string | null;
  onDismissShareFallback?: () => void;
  /** Optional live-region status text (for Atlas/X-Ray share feedback) */
  statusMessage?: string | null;
  /** Main landmark element id for skip-to-content focus (never modifies window.location.hash) */
  mainId?: string;
  /** Section tabs for sticky Row 2. Omit/empty during loading/error states to keep Row 1 switcher visible alone. */
  sections?: ChromeSectionItem[];
  sectionsAriaLabel?: string;
  /** Optional extra content inside the <48em mobile section dropdown menu (e.g. Ark sheets + Engine/OS) */
  mobileSectionMenuExtra?: React.ReactNode;
  /** Optional right-side app-specific tools for Row 2 */
  contextActions?: React.ReactNode;
  /** Defer Row 2 wide labels until 78em (prevents dense 6-tab + 4-tool overlap at 68em..78em) */
  denseDock?: boolean;
  /** Called whenever any chrome internal menu opens, so parent can close other drawers (Basket/Catalog/etc.) */
  onBeforeOpenOverlay?: () => void;
  /** External trigger to close chrome internal menus (incremented when parent opens Basket/Palette/etc.) */
  closeOverlaysSignal?: number;
}

const APP_ITEMS: ReadonlyArray<{ id: ArkAppId; ko: string; en: string }> = [
  { id: "ark", ko: "방주", en: "Ark" },
  { id: "atlas", ko: "도감", en: "Atlas" },
  { id: "xray", ko: "해부도", en: "X-Ray" },
];

export const ArkTopChrome: React.FC<Props> = ({
  appId,
  title,
  locale,
  onLocaleChange,
  theme,
  onToggleTheme,
  appHrefs,
  defaultWidth,
  displayOpen,
  onToggleDisplay,
  onCloseDisplay,
  onShare,
  shareFallbackUrl,
  onDismissShareFallback,
  statusMessage,
  mainId = "ark-main-content",
  sections = [],
  sectionsAriaLabel,
  mobileSectionMenuExtra,
  contextActions,
  denseDock = false,
  onBeforeOpenOverlay,
  closeOverlaysSignal = 0,
}) => {
  const isEn = locale === "en";
  const [moreOpen, setMoreOpen] = useState(false);
  const [sectionMenuOpen, setSectionMenuOpen] = useState(false);

  const dockRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const morePanelRef = useRef<HTMLDivElement>(null);
  const secBtnRef = useRef<HTMLButtonElement>(null);
  const secPanelRef = useRef<HTMLDivElement>(null);
  const splitAnchorRef = useRef<HTMLDivElement>(null);
  const splitBtnRef = useRef<HTMLButtonElement>(null);
  const splitPanelRef = useRef<HTMLDivElement>(null);
  const shareBtnRef = useRef<HTMLButtonElement>(null);
  const shareFallbackRef = useRef<HTMLDivElement>(null);
  const shareInputRef = useRef<HTMLInputElement>(null);

  const [morePos, setMorePos] = useState<{ top: number; right: number }>({ top: 54, right: 8 });
  const [secPos, setSecPos] = useState<{ top: number; left: number }>({ top: 102, left: 8 });
  const [splitPos, setSplitPos] = useState<{ top: number; left: number }>({ top: 100, left: 16 });

  const wasMoreOpenRef = useRef(false);
  const wasSecOpenRef = useRef(false);
  const wasSplitOpenRef = useRef(false);
  const wasShareOpenRef = useRef(false);

  const activeSplitSection = sections.find((s) => s.splitMenu?.open) || null;
  const activeSection = sections.find((s) => s.active) || sections[0] || null;

  // Close internal menus whenever parent requests (e.g. Basket, Display, CommandPalette opened)
  useEffect(() => {
    if (closeOverlaysSignal > 0) {
      setMoreOpen(false);
      setSectionMenuOpen(false);
    }
  }, [closeOverlaysSignal]);

  // Also close internal menus when DisplaySettings opens
  useEffect(() => {
    if (displayOpen) {
      setMoreOpen(false);
      setSectionMenuOpen(false);
    }
  }, [displayOpen]);

  // Sync --dock-h via ResizeObserver on sticky Row 2 ONLY (overlays live in portal so height never inflates!)
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const root = document.documentElement;
    const el = dockRef.current;
    if (!el || sections.length === 0) {
      root.style.setProperty("--dock-h", "0px");
      return () => {
        root.style.removeProperty("--dock-h");
      };
    }
    const updateHeight = () => {
      const cs = window.getComputedStyle(el);
      if (cs.position !== "sticky" && cs.position !== "fixed") {
        root.style.setProperty("--dock-h", "0px");
      } else {
        const h = Math.round(el.getBoundingClientRect().height);
        if (h > 0) root.style.setProperty("--dock-h", `${h}px`);
      }
    };
    updateHeight();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateHeight);
      ro.observe(el);
    }
    window.addEventListener("resize", updateHeight);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", updateHeight);
    };
  }, [sections.length]);

  const positionMore = useCallback(() => {
    const rect = moreBtnRef.current?.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    if (rect) {
      setMorePos({
        top: Math.max(48, Math.round(rect.bottom + 6)),
        right: Math.max(8, Math.round(vw - rect.right)),
      });
    }
  }, []);

  const positionSec = useCallback(() => {
    const rect = secBtnRef.current?.getBoundingClientRect();
    if (rect) {
      setSecPos({
        top: Math.max(48, Math.round(rect.bottom + 6)),
        left: Math.max(8, Math.round(rect.left)),
      });
    }
  }, []);

  const positionSplit = useCallback(() => {
    const rect = splitAnchorRef.current?.getBoundingClientRect();
    if (rect) {
      setSplitPos({
        top: Math.max(48, Math.round(rect.bottom + 6)),
        left: Math.max(8, Math.round(rect.left)),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (moreOpen) positionMore();
  }, [moreOpen, positionMore]);

  useLayoutEffect(() => {
    if (sectionMenuOpen) positionSec();
  }, [sectionMenuOpen, positionSec]);

  useLayoutEffect(() => {
    if (activeSplitSection) positionSplit();
  }, [activeSplitSection, positionSplit]);

  // Move focus into opened portal overlays & restore focus to opener when closed
  const focusFirstIn = (el: HTMLElement | null) => {
    if (!el) return;
    requestAnimationFrame(() => {
      const target = Array.from(
        el.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).find((node) => node.offsetParent !== null);
      (target || el).focus();
    });
  };

  useEffect(() => {
    if (!wasMoreOpenRef.current && moreOpen) {
      focusFirstIn(morePanelRef.current);
    } else if (wasMoreOpenRef.current && !moreOpen) {
      moreBtnRef.current?.focus();
    }
    wasMoreOpenRef.current = moreOpen;
  }, [moreOpen]);

  useEffect(() => {
    if (!wasSecOpenRef.current && sectionMenuOpen) {
      focusFirstIn(secPanelRef.current);
    } else if (wasSecOpenRef.current && !sectionMenuOpen) {
      secBtnRef.current?.focus();
    }
    wasSecOpenRef.current = sectionMenuOpen;
  }, [sectionMenuOpen]);

  const splitOpen = Boolean(activeSplitSection?.splitMenu?.open);
  useEffect(() => {
    if (!wasSplitOpenRef.current && splitOpen) {
      focusFirstIn(splitPanelRef.current);
    } else if (wasSplitOpenRef.current && !splitOpen) {
      splitBtnRef.current?.focus();
    }
    wasSplitOpenRef.current = splitOpen;
  }, [splitOpen]);

  const shareOpen = Boolean(shareFallbackUrl);
  useEffect(() => {
    if (!wasShareOpenRef.current && shareOpen) {
      requestAnimationFrame(() => {
        shareInputRef.current?.focus();
        shareInputRef.current?.select();
      });
    } else if (wasShareOpenRef.current && !shareOpen) {
      if (shareBtnRef.current && shareBtnRef.current.offsetParent !== null) {
        shareBtnRef.current.focus();
      } else {
        moreBtnRef.current?.focus();
      }
    }
    wasShareOpenRef.current = shareOpen;
  }, [shareOpen]);

  // Outside-click + Escape topmost-layer + Tab focus containment for internal portal popovers
  useEffect(() => {
    if (!moreOpen && !sectionMenuOpen && !activeSplitSection && !shareFallbackUrl) return;
    const getTopPanel = (): HTMLElement | null => {
      if (shareFallbackUrl) return shareFallbackRef.current;
      if (moreOpen) return morePanelRef.current;
      if (sectionMenuOpen) return secPanelRef.current;
      if (activeSplitSection) return splitPanelRef.current;
      return null;
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (moreOpen && !moreBtnRef.current?.contains(target) && !morePanelRef.current?.contains(target)) {
        setMoreOpen(false);
      }
      if (sectionMenuOpen && !secBtnRef.current?.contains(target) && !secPanelRef.current?.contains(target)) {
        setSectionMenuOpen(false);
      }
      if (
        activeSplitSection?.splitMenu &&
        !splitAnchorRef.current?.contains(target) &&
        !splitPanelRef.current?.contains(target)
      ) {
        activeSplitSection.splitMenu.onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (shareFallbackUrl) {
          e.preventDefault();
          e.stopPropagation();
          onDismissShareFallback?.();
        } else if (moreOpen) {
          e.preventDefault();
          e.stopPropagation();
          setMoreOpen(false);
        } else if (sectionMenuOpen) {
          e.preventDefault();
          e.stopPropagation();
          setSectionMenuOpen(false);
        } else if (activeSplitSection?.splitMenu) {
          e.preventDefault();
          e.stopPropagation();
          activeSplitSection.splitMenu.onClose();
        }
        return;
      }
      if (e.key === "Tab") {
        const panel = getTopPanel();
        if (!panel) return;
        const focusables = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !panel.contains(active)) {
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
    const onResize = () => {
      if (moreOpen) positionMore();
      if (sectionMenuOpen) positionSec();
      if (activeSplitSection) positionSplit();
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, [moreOpen, sectionMenuOpen, activeSplitSection, shareFallbackUrl, onDismissShareFallback, positionMore, positionSec, positionSplit]);

  const handleSkipToMain = () => {
    const mainEl = document.getElementById(mainId);
    if (mainEl) {
      mainEl.focus();
      mainEl.scrollIntoView({ behavior: "auto", block: "start" });
    }
  };

  const baseUrl = import.meta.env.BASE_URL || "/";
  const siteBridgeLinks = buildSiteBridgeLinks(baseUrl, locale);

  const themeLabel =
    theme === "dark" ? (isEn ? "Light" : "라이트") : isEn ? "Dark" : "다크";
  const themeAria =
    theme === "dark"
      ? isEn
        ? "Switch to light theme"
        : "라이트 테마로 전환"
      : isEn
        ? "Switch to dark theme"
        : "다크 테마로 전환";

  const activeMobileLabel = activeSection?.compactLabel || activeSection?.shortLabel || activeSection?.label || (isEn ? "Menu" : "메뉴");
  const activeMobileAria = activeSection
    ? isEn
      ? `Current section: ${activeSection.label}. Open section menu`
      : `현재 섹션: ${activeSection.label}. 섹션 메뉴 열기`
    : isEn
      ? "Open section menu"
      : "섹션 메뉴 열기";

  const hasWideBridge = siteBridgeLinks.length > 3;
  const bridgeAriaLabel = hasWideBridge
    ? isEn
      ? "ArkNill portal switcher"
      : "ArkNill 포털 이동"
    : isEn
      ? "ArkNill 3-site switcher"
      : "ArkNill 3사이트 이동";

  return (
    <>
      {/* 0. Keyboard Skip Link (focuses <main tabIndex={-1}> without mutating hash router) */}
      <button type="button" onClick={handleSkipToMain} className="ark-skip-link">
        {isEn ? "Skip to main content" : "본문 바로가기"}
      </button>

      {/* 1. Normal-Flow Row 1: App Switcher + Public Web Bridge + Unified Utilities */}
      <header
        className={`border-b border-[var(--border)] bg-[var(--surface)]${
          hasWideBridge ? " ark-chrome-bridge-wide" : ""
        }`}
      >
        <div className="ark-chrome-shell ark-chrome-pad flex min-h-[50px] items-center justify-between gap-2 py-1">
          {/* Left-Pinned 3-App Switcher (Identical order & x-coordinates across Ark / Atlas / X-Ray) */}
          <nav
            aria-label={isEn ? "Model Ark apps" : "모델 방주 앱"}
            className="ark-chrome-app-nav overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface2)]/50"
          >
            {APP_ITEMS.map((item, idx) => {
              const isCurrent = item.id === appId;
              const target = appHrefs[item.id];
              return (
                <a
                  key={item.id}
                  href={target.href}
                  aria-current={isCurrent ? "page" : undefined}
                  title={isCurrent ? undefined : target.hint}
                  onClick={(e) => {
                    if (isCurrent && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                      e.preventDefault();
                    }
                  }}
                  className={`ark-chrome-focus ark-chrome-app-link inline-flex items-center justify-center truncate text-xs font-bold transition ${
                    idx > 0 ? "border-l border-[var(--border)]" : ""
                  } ${
                    isCurrent
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] shadow-[inset_0_-3px_0_var(--accent)]"
                      : "text-[var(--text)] hover:bg-[var(--surface2)]"
                  }`}
                >
                  <span className="truncate">{isEn ? item.en : item.ko}</span>
                </a>
              );
            })}
          </nav>

          {/* Page H1 preserved as sr-only for landmark/heading accessibility */}
          <h1 className="sr-only">{title}</h1>

          {/* Center Slot: Public Web Bridge (>=52em for 3 links, >=62em for 5 portal links; below threshold inside [⋯] menu) */}
          <nav
            aria-label={bridgeAriaLabel}
            className="ark-chrome-bridge-nav min-w-0 flex-1 items-center justify-center px-1"
          >
            <div className="inline-flex max-w-full items-center gap-0.5 overflow-hidden rounded-lg border border-[var(--border)]/80 bg-[var(--surface2)]/40 p-0.5 text-2xs font-semibold">
              {siteBridgeLinks.map((site) => (
                <a
                  key={site.id}
                  href={site.href}
                  aria-current={site.current ? "page" : undefined}
                  onClick={(e) => {
                    if (site.current && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                      e.preventDefault();
                    }
                  }}
                  className={`ark-chrome-focus ark-chrome-bridge-link inline-flex min-h-[30px] shrink-0 items-center whitespace-nowrap rounded-md py-0.5 transition ${
                    site.current
                      ? "bg-[var(--accent-soft)] font-bold text-[var(--accent)]"
                      : "text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
                  }`}
                >
                  <span>{site.label}</span>
                </a>
              ))}
            </div>
          </nav>

          {/* Right-Pinned Utilities: [Aa Display] [KO | EN] [Share] [Light/Dark] (or [Aa] [⋯] under <48em) */}
          <div className="flex shrink-0 items-center gap-1">
            <DisplaySettings
              open={displayOpen}
              onToggle={() => {
                if (!displayOpen) {
                  setMoreOpen(false);
                  setSectionMenuOpen(false);
                  onBeforeOpenOverlay?.();
                }
                onToggleDisplay();
              }}
              onClose={onCloseDisplay}
              align="right"
              defaultWidth={defaultWidth}
              appId={appId}
            />

            {/* >=52em (3 links) / >=62em (5 portal links) Direct Utilities */}
            <div className="ark-chrome-row1-mid-up items-center gap-1.5">
              <div
                role="group"
                aria-label={isEn ? "Switch language (Korean / English)" : "언어 전환 (한국어 / English)"}
                className="inline-flex overflow-hidden rounded-lg border border-[var(--border)] text-xs font-bold"
              >
                <button
                  type="button"
                  onClick={() => onLocaleChange("ko")}
                  aria-pressed={locale === "ko"}
                  className={`ark-chrome-focus min-h-[36px] px-2 py-1 transition ${
                    locale === "ko"
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface2)]"
                  }`}
                >
                  KO
                </button>
                <button
                  type="button"
                  onClick={() => onLocaleChange("en")}
                  aria-pressed={locale === "en"}
                  className={`ark-chrome-focus min-h-[36px] border-l border-[var(--border)] px-2 py-1 transition ${
                    locale === "en"
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface2)]"
                  }`}
                >
                  EN
                </button>
              </div>

              <button
                ref={shareBtnRef}
                type="button"
                onClick={onShare}
                className="ark-chrome-focus min-h-[36px] whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text)] hover:border-[var(--accent)] hover:bg-[var(--surface2)]"
              >
                {isEn ? "Share" : "공유"}
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={themeAria}
                className="ark-chrome-focus min-h-[36px] whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text)] hover:border-[var(--accent)] hover:bg-[var(--surface2)]"
              >
                {themeLabel}
              </button>
            </div>

            {/* Compact Overflow Button ([⋯]) below Row 1 inline bridge threshold */}
            <button
              ref={moreBtnRef}
              type="button"
              onClick={() => {
                setMoreOpen((v) => {
                  const next = !v;
                  if (next) {
                    setSectionMenuOpen(false);
                    onCloseDisplay();
                    onBeforeOpenOverlay?.();
                  }
                  return next;
                });
              }}
              aria-expanded={moreOpen}
              aria-controls="ark-chrome-more-menu"
              aria-haspopup="dialog"
              aria-label={isEn ? "Sites, Language, Share, Theme" : "사이트 이동, 언어, 공유, 테마"}
              className={`ark-chrome-focus ark-chrome-row1-narrow-only ark-chrome-icon-btn items-center justify-center rounded-lg border text-sm font-extrabold transition ${
                moreOpen
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)] hover:bg-[var(--surface2)]"
              }`}
            >
              ⋯
            </button>
          </div>
        </div>
      </header>

      {/* 2. Sibling Sticky Row 2 (48px target; never trapped inside <header>) */}
      {sections.length > 0 && (
        <div
          ref={dockRef}
          className="ark-sticky-dock sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xs"
        >
          <div
            className={`ark-chrome-shell ark-chrome-pad flex min-h-[48px] items-center justify-between gap-1.5 py-1${
              denseDock ? " ark-dock-xwide" : ""
            }`}
          >
            {/* Left: App Section Tabs (>=48em inline, <48em single disclosure trigger) */}
            <div className="flex min-w-0 flex-1 items-center gap-1">
              {/* <48em Mobile Section Trigger */}
              <button
                ref={secBtnRef}
                type="button"
                onClick={() => {
                  setSectionMenuOpen((v) => {
                    const next = !v;
                    if (next) {
                      setMoreOpen(false);
                      onCloseDisplay();
                      onBeforeOpenOverlay?.();
                    }
                    return next;
                  });
                }}
                aria-expanded={sectionMenuOpen}
                aria-controls="ark-chrome-section-menu"
                aria-haspopup="dialog"
                aria-label={activeMobileAria}
                className={`ark-chrome-focus ark-chrome-narrow-only ark-chrome-dock-btn min-w-0 max-w-full items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold transition ${
                  sectionMenuOpen
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]"
                }`}
              >
                <span className="truncate">{activeMobileLabel}</span>
                <span aria-hidden="true" className="shrink-0 text-3xs">
                  {sectionMenuOpen ? "▴" : "▾"}
                </span>
              </button>

              {/* >=48em Inline Section Navigation */}
              <nav
                aria-label={sectionsAriaLabel || (isEn ? "Section navigation" : "섹션 메뉴")}
                className="ark-chrome-mid-up min-w-0 items-center gap-1"
              >
                {sections.map((sec) => {
                  const hasSplit = Boolean(sec.splitMenu);
                  if (!hasSplit) {
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => {
                          if (!sec.active) sec.onSelect();
                        }}
                        aria-current={sec.active ? "page" : undefined}
                        className={`ark-chrome-focus inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-xs font-bold transition tabular-nums lg:px-2.5 ${
                          sec.active
                            ? "bg-[var(--accent)] text-[var(--on-accent)]"
                            : "text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--text)]"
                        }`}
                      >
                        <span className="ark-chrome-mid-only">{sec.shortLabel || sec.label}</span>
                        <span className="ark-chrome-wide-only">{sec.label}</span>
                        {sec.badge && (
                          <span
                            className={`rounded-full px-1.5 text-3xs ${
                              sec.active ? "bg-black/15" : "bg-[var(--surface2)] text-[var(--text)]"
                            }`}
                          >
                            {sec.badge}
                          </span>
                        )}
                      </button>
                    );
                  }

                  const split = sec.splitMenu!;
                  return (
                    <div key={sec.id} ref={splitAnchorRef} className="inline-flex shrink-0 items-center">
                      <button
                        type="button"
                        onClick={() => {
                          if (!sec.active) sec.onSelect();
                        }}
                        aria-current={sec.active ? "page" : undefined}
                        className={`ark-chrome-focus inline-flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-l-lg px-2 py-1 text-xs font-bold transition lg:px-2.5 ${
                          sec.active
                            ? "bg-[var(--accent)] text-[var(--on-accent)]"
                            : "text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--text)]"
                        }`}
                      >
                        <span className="ark-chrome-mid-only">{sec.shortLabel || sec.label}</span>
                        <span className="ark-chrome-wide-only">{sec.label}</span>
                      </button>
                      <button
                        ref={splitBtnRef}
                        type="button"
                        onClick={() => {
                          setMoreOpen(false);
                          setSectionMenuOpen(false);
                          onCloseDisplay();
                          split.onToggle();
                        }}
                        aria-expanded={split.open}
                        aria-controls="ark-chrome-split-menu"
                        aria-haspopup="dialog"
                        aria-label={split.ariaLabel}
                        className={`ark-chrome-focus inline-flex min-h-[34px] items-center rounded-r-lg px-1.5 py-1 text-xs font-bold transition ${
                          sec.active
                            ? "bg-[var(--accent)] text-[var(--on-accent)] opacity-90"
                            : "text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--text)]"
                        }`}
                      >
                        ▾
                      </button>
                    </div>
                  );
                })}
              </nav>
            </div>

            {/* Right: App-Specific Context Tools */}
            {contextActions && <div className="flex shrink-0 items-center gap-1">{contextActions}</div>}
          </div>
        </div>
      )}

      {/* Portal: <48em [⋯] Utilities Popover (3-Site Bridge -> KO|EN -> Share -> Theme) */}
      {moreOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={morePanelRef}
            id="ark-chrome-more-menu"
            role="dialog"
            aria-label={isEn ? "Sites, Language, Share, Theme" : "사이트 이동, 언어, 공유, 테마"}
            style={{
              position: "fixed",
              top: `${morePos.top}px`,
              right: `${morePos.right}px`,
              maxHeight: `calc(100dvh - ${morePos.top + 8}px)`,
            }}
            className="z-50 w-56 max-w-[calc(100vw-16px)] space-y-2 overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs shadow-2xl"
          >
            <nav aria-label={bridgeAriaLabel}>
              <div className="mb-1 text-3xs font-bold text-[var(--muted)]">
                {isEn ? "Sites" : "연결 사이트"}
              </div>
              <div className="space-y-1">
                {siteBridgeLinks.map((site) => (
                  <a
                    key={site.id}
                    href={site.href}
                    aria-current={site.current ? "page" : undefined}
                    onClick={(e) => {
                      if (site.current && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                        e.preventDefault();
                      }
                      setMoreOpen(false);
                    }}
                    className={`ark-chrome-focus flex min-h-[44px] w-full items-center justify-between rounded-lg border px-3 py-2 font-bold transition ${
                      site.current
                        ? "border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                    }`}
                  >
                    <span>{site.label}</span>
                    {site.current && (
                      <span className="text-3xs font-semibold">{isEn ? "Current" : "현재"}</span>
                    )}
                  </a>
                ))}
              </div>
            </nav>

            <div>
              <div className="mb-1 text-3xs font-bold text-[var(--muted)]">{isEn ? "Language" : "언어"}</div>
              <div
                role="group"
                aria-label={isEn ? "Switch language (Korean / English)" : "언어 전환 (한국어 / English)"}
                className="grid grid-cols-2 overflow-hidden rounded-lg border border-[var(--border)] font-bold"
              >
                <button
                  type="button"
                  onClick={() => {
                    onLocaleChange("ko");
                    setMoreOpen(false);
                  }}
                  aria-pressed={locale === "ko"}
                  className={`ark-chrome-focus min-h-[44px] py-1.5 transition ${
                    locale === "ko"
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                  }`}
                >
                  KO · 한국어
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onLocaleChange("en");
                    setMoreOpen(false);
                  }}
                  aria-pressed={locale === "en"}
                  className={`ark-chrome-focus min-h-[44px] border-l border-[var(--border)] py-1.5 transition ${
                    locale === "en"
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                  }`}
                >
                  EN · English
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onShare();
                setMoreOpen(false);
              }}
              className="ark-chrome-focus flex min-h-[44px] w-full items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-left font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              <span>{isEn ? "Share Current Link" : "현재 링크 공유 (복사)"}</span>
              <span aria-hidden="true">🔗</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleTheme();
                setMoreOpen(false);
              }}
              aria-label={themeAria}
              className="ark-chrome-focus flex min-h-[44px] w-full items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-left font-bold text-[var(--text)] hover:border-[var(--accent)]"
            >
              <span>{themeAria}</span>
              <span className="font-mono text-3xs text-[var(--muted)]">{themeLabel}</span>
            </button>
          </div>,
          document.body,
        )}

      {/* Portal: <48em Mobile Section Disclosure Menu */}
      {sectionMenuOpen &&
        sections.length > 0 &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={secPanelRef}
            id="ark-chrome-section-menu"
            role="dialog"
            aria-label={sectionsAriaLabel || (isEn ? "Sections" : "섹션 목록")}
            style={{
              position: "fixed",
              top: `${secPos.top}px`,
              left: `${Math.min(secPos.left, 8)}px`,
              right: "8px",
              maxHeight: `calc(100dvh - ${secPos.top + 12}px)`,
            }}
            className="z-50 max-w-sm space-y-2 overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs shadow-2xl"
          >
            <nav aria-label={sectionsAriaLabel || (isEn ? "Section list" : "섹션 목록")} className="grid grid-cols-2 gap-1.5">
              {sections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    if (!sec.active) sec.onSelect();
                    setSectionMenuOpen(false);
                  }}
                  aria-current={sec.active ? "page" : undefined}
                  className={`ark-chrome-focus flex min-h-[44px] items-center justify-between gap-1 rounded-lg border px-2.5 py-2 text-left leading-tight font-bold transition ${
                    sec.active
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)] hover:border-[var(--accent)]"
                  }`}
                >
                  <span className="min-w-0 break-keep whitespace-normal">{sec.label}</span>
                  {sec.badge && (
                    <span className="shrink-0 rounded-full bg-black/15 px-1.5 text-3xs">{sec.badge}</span>
                  )}
                </button>
              ))}
            </nav>
            {mobileSectionMenuExtra && (
              <div
                className="border-t border-[var(--border)] pt-2"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("button, a")) {
                    setSectionMenuOpen(false);
                  }
                }}
              >
                {mobileSectionMenuExtra}
              </div>
            )}
          </div>,
          document.body,
        )}

      {/* Portal: Desktop Split-Menu Panel (e.g. Ark Catalog Sheet Picker) */}
      {activeSplitSection?.splitMenu &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={splitPanelRef}
            id="ark-chrome-split-menu"
            role="dialog"
            aria-label={activeSplitSection.splitMenu.ariaLabel}
            style={{ position: "fixed", top: `${splitPos.top}px`, left: `${splitPos.left}px` }}
            className="z-50"
          >
            {activeSplitSection.splitMenu.renderPanel()}
          </div>,
          document.body,
        )}

      {/* Share Manual Copy Fallback (when Clipboard API is blocked/unavailable) */}
      {shareFallbackUrl &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={shareFallbackRef}
            role="dialog"
            aria-label={isEn ? "Copy share URL manually" : "공유 링크 직접 복사"}
            className="fixed bottom-4 left-2 right-2 z-50 mx-auto max-w-lg rounded-2xl border border-[var(--accent)] bg-[var(--surface)] p-3 text-xs shadow-2xl"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <strong className="text-[var(--text)]">
                {isEn ? "Copy link manually (clipboard unavailable)" : "클립보드 접근 불가 — 아래 링크를 직접 복사하세요"}
              </strong>
              <button
                type="button"
                onClick={onDismissShareFallback}
                className="ark-chrome-focus min-h-[44px] sm:min-h-[30px] rounded-md border border-[var(--border)] px-2.5 py-0.5 text-3xs font-bold hover:bg-[var(--surface2)]"
              >
                {isEn ? "Close" : "닫기"}
              </button>
            </div>
            <input
              ref={shareInputRef}
              type="text"
              readOnly
              value={shareFallbackUrl}
              onFocus={(e) => e.currentTarget.select()}
              aria-label={isEn ? "Shareable URL" : "공유 URL"}
              className="ark-chrome-focus w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1.5 font-mono text-2xs text-[var(--text)]"
            />
          </div>,
          document.body,
        )}

      {/* Optional Standalone Status Toast (used by Atlas / X-Ray) */}
      {statusMessage &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-4 z-50 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xl"
          >
            {statusMessage}
          </div>,
          document.body,
        )}
    </>
  );
};
