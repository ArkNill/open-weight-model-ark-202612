import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  bumpClipboardReq,
  claimClipboardReq,
  isLatestClipboardReq,
  subscribeClipboardReq,
} from "@core/urlHistory";
import { useLocale } from "../i18n";

export interface CopyLlmButtonProps {
  buildMarkdown: () => string;
  onNotify?: (msg: string) => void;
  resetKey?: string;
  label?: string;
  className?: string;
  size?: "xs" | "sm";
  disabled?: boolean;
  title?: string;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0,
  );
}

export const CopyLlmButton: React.FC<CopyLlmButtonProps> = ({
  buildMarkdown,
  onNotify,
  resetKey,
  label,
  className,
  size = "sm",
  disabled = false,
  title,
}) => {
  const { locale, t } = useLocale();
  const [copied, setCopied] = useState(false);
  const [fallbackMd, setFallbackMd] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);
  const buildMarkdownRef = useRef(buildMarkdown);
  buildMarkdownRef.current = buildMarkdown;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const tRef = useRef(t);
  tRef.current = t;
  const titleId = useId();

  // Invalidate active clipboard promise on unmount & dismiss stale modal when another app surface starts a newer copy
  useEffect(() => {
    mountedRef.current = true;
    const unsub = subscribeClipboardReq((seq) => {
      if (seq !== reqIdRef.current) {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        setCopied(false);
        setFallbackMd(null);
      }
    });
    return () => {
      unsub();
      mountedRef.current = false;
      if (isLatestClipboardReq(reqIdRef.current)) bumpClipboardReq();
      reqIdRef.current = 0;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  // Invalidate this button's pending clipboard promise & stale manual modal whenever context/locale/disabled changes
  useEffect(() => {
    if (isLatestClipboardReq(reqIdRef.current)) bumpClipboardReq();
    reqIdRef.current = 0;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setCopied(false);
    setFallbackMd(null);
  }, [resetKey, locale, disabled]);

  const closeFallback = useCallback(() => {
    if (isLatestClipboardReq(reqIdRef.current)) bumpClipboardReq();
    reqIdRef.current = 0;
    setFallbackMd(null);
    const prev = prevFocusRef.current;
    prevFocusRef.current = null;
    if (prev && prev.isConnected) {
      prev.focus();
    } else {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (fallbackMd === null) return;
    const focusTimer = window.setTimeout(() => {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeFallback();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !dialogRef.current.contains(active)) {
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

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [fallbackMd, closeFallback]);

  const openFallback = useCallback((md: string) => {
    prevFocusRef.current =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : triggerRef.current;
    setFallbackMd(md);
    onNotifyRef.current?.(tRef.current("copyLlmManualTitle"));
  }, []);

  const handleClick = () => {
    if (disabled) return;
    const md = buildMarkdown();
    if (!md) return;
    const reqId = claimClipboardReq();
    reqIdRef.current = reqId;

    const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (clip && typeof clip.writeText === "function") {
      clip.writeText(md).then(
        () => {
          if (!mountedRef.current || reqId !== reqIdRef.current || !isLatestClipboardReq(reqId) || buildMarkdownRef.current() !== md) return;
          setFallbackMd(null);
          setCopied(true);
          if (timerRef.current !== null) window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(() => {
            if (mountedRef.current) setCopied(false);
            timerRef.current = null;
          }, 1800);
          onNotifyRef.current?.(tRef.current("copyLlmCopied"));
        },
        () => {
          if (!mountedRef.current || reqId !== reqIdRef.current || !isLatestClipboardReq(reqId) || buildMarkdownRef.current() !== md) return;
          openFallback(md);
        },
      );
    } else {
      openFallback(md);
    }
  };

  const sizeCls = size === "xs" ? "rounded-md px-2 py-1 text-2xs" : "rounded-lg px-2.5 py-1 text-xs";
  const stateCls = copied
    ? "border-[var(--ok)] bg-[var(--b-ok-bg)] text-[var(--b-ok-fg)]"
    : "border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)] hover:border-[var(--accent)]";
  const defaultTitle =
    locale === "en"
      ? "Copy current summary, metrics, and sources as LLM-ready Markdown locally (zero external requests; review MITNC-1.0 Sec. 2 & upstream terms)"
      : "현재 화면 요약·수치·근거를 LLM용 Markdown으로 로컬 복사합니다 (외부 전송 0건 · MITNC-1.0 제2조 및 원제공자 약관 확인)";
  const btnText = copied ? `✅ ${t("copied")}` : label || t("copyLlmBtn");

  const modal =
    fallbackMd !== null ? (
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-4"
        onClick={closeFallback}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div
          ref={dialogRef}
          className="flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-xs shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-start justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
            <div className="min-w-0">
              <h3 id={titleId} className="text-sm font-bold text-[var(--text)]">
                {t("copyLlmBtn")}
              </h3>
              <p className="mt-0.5 text-2xs text-[var(--muted)]">{t("copyLlmManualTitle")}</p>
            </div>
            <button
              type="button"
              onClick={closeFallback}
              className="shrink-0 rounded-md border border-[var(--border)] px-2 py-1 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface2)]"
              aria-label={t("copyLlmManualClose")}
            >
              ✕
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
            <p className="m-0 text-2xs text-[var(--muted)]">
              {locale === "en"
                ? "Local copy only (zero external requests). Check MITNC-1.0 Section 2 and upstream model terms before reuse."
                : "로컬 복사 전용 (외부 전송 0건) · 사용 도구 및 재배포 조건은 MITNC-1.0 제2조와 원제공자 약관을 확인하세요."}
            </p>
            <textarea
              ref={textareaRef}
              readOnly
              value={fallbackMd}
              rows={12}
              aria-label={t("copyLlmBtn")}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-2.5 font-mono text-2xs leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--surface2)]/60 px-4 py-2.5">
            <span className="font-mono text-2xs text-[var(--muted)] tabular-nums">
              {fallbackMd.length.toLocaleString()} {locale === "en" ? "chars" : "자"}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  textareaRef.current?.focus();
                  textareaRef.current?.select();
                }}
                className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-xs font-bold text-[var(--on-accent)] hover:opacity-90"
              >
                {t("copyLlmSelectAll")}
              </button>
              <button
                type="button"
                onClick={closeFallback}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text)] hover:border-[var(--accent)]"
              >
                {t("copyLlmManualClose")}
              </button>
            </div>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={handleClick}
        title={title || defaultTitle}
        className={`inline-flex items-center gap-1 border font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${sizeCls} ${stateCls}${className ? ` ${className}` : ""}`}
      >
        {btnText}
      </button>
      {modal && typeof document !== "undefined" ? createPortal(modal, document.body) : modal}
    </>
  );
};
