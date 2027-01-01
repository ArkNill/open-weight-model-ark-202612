/* 100% Click-Based React Locale Context (Zero browser locale probing) */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DEFAULT_LOCALE, STORAGE_LANG_KEY, normalizeLocale } from "@core/i18n";
import { safeReplaceState } from "@core/urlHistory";
import type { Locale } from "@core/types";
import { en } from "./en";
import { ko, type UiKey } from "./ko";

const DICTS: Record<Locale, Record<UiKey, string>> = { ko, en };

export function translate(locale: Locale, key: UiKey, vars?: Record<string, string | number>): string {
  const dict = DICTS[locale] || ko;
  let text = dict[key] ?? ko[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

/** Read initial locale strictly from URL (?lang=en|ko) -> localStorage -> "ko" (ZERO browser language probing) */
export function readInitialLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  try {
    const urlLang = normalizeLocale(new URLSearchParams(window.location.search).get("lang"));
    if (urlLang) return urlLang;
  } catch {
    /* ignore */
  }
  try {
    const stored = normalizeLocale(localStorage.getItem(STORAGE_LANG_KEY));
    if (stored) return stored;
  } catch {
    /* ignore */
  }
  return DEFAULT_LOCALE;
}

export function syncUrlLangParam(next: Locale): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("theme");
    url.searchParams.set("lang", next);
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    const curUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== curUrl) {
      safeReplaceState(window.history.state, "", nextUrl);
    }
  } catch {
    /* ignore */
  }
}

export interface LocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: (key: UiKey, vars?: Record<string, string | number>) => string;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  toggleLocale: () => {},
  t: (key, vars) => translate(DEFAULT_LOCALE, key, vars),
});

export const LocaleProvider: React.FC<{
  children: React.ReactNode;
  docTitleOverride?: Record<Locale, string>;
}> = ({ children, docTitleOverride }) => {
  const [locale, setLocaleState] = useState<Locale>(() => readInitialLocale());

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(STORAGE_LANG_KEY, next);
    } catch {
      /* ignore */
    }
    syncUrlLangParam(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(locale === "ko" ? "en" : "ko");
  }, [locale, setLocale]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = locale;
    document.title = docTitleOverride ? docTitleOverride[locale] : translate(locale, "docTitle");
  }, [locale, docTitleOverride]);

  // Listen to popstate in case user navigates back/forward across ?lang=ko|en URLs
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPop = () => {
      setLocaleState(readInitialLocale());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale,
      t: (key, vars) => translate(locale, key, vars),
    }),
    [locale, setLocale, toggleLocale],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
};

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}

export type { UiKey };
