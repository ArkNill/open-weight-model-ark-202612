/* Pure Recency & Release-Date Sorting Utilities (Zero DOM/React coupling) */
import type { CatalogRow } from "./types";

const SHEET_ORDER: Record<string, number> = { s1: 0, s2: 1, s3: 2, s4: 3 };

/** Normalize YYYY-MM-DD / YYYY-MM into a lexicographically comparable 10-char key. */
export function normalizeReleaseKey(released?: string | null): string {
  if (!released) return "";
  const s = released.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-00`;
  return "";
}

/** Descending release comparator: newer dates first, undated entries last. */
export function compareReleaseDesc(a?: string | null, b?: string | null): number {
  const ka = normalizeReleaseKey(a);
  const kb = normalizeReleaseKey(b);
  if (ka === kb) return 0;
  if (!ka) return 1;
  if (!kb) return -1;
  return kb.localeCompare(ka);
}

/** Deterministic latest-first catalog row comparator (preserves # order when both rows are undated). */
export function compareRowsByLatest(a: CatalogRow, b: CatalogRow): number {
  const ka = normalizeReleaseKey(a.released);
  const kb = normalizeReleaseKey(b.released);
  if (ka !== kb) {
    if (!ka) return 1;
    if (!kb) return -1;
    return kb.localeCompare(ka);
  }
  if (!ka && !kb) {
    const sa = SHEET_ORDER[a.sheetKey || "s1"] ?? 9;
    const sb = SHEET_ORDER[b.sheetKey || "s1"] ?? 9;
    if (sa !== sb) return sa - sb;
    return a.no - b.no;
  }
  const pa = a.inf?.params_b || 0;
  const pb = b.inf?.params_b || 0;
  if (pb !== pa) return pb - pa;
  if (b.orig_gb !== a.orig_gb) return b.orig_gb - a.orig_gb;
  return a.no - b.no;
}

/** Compact display badge for release dates (e.g. "2026-12-24" -> "26.12.24", "2026-04" -> "26.04"). */
export function formatReleaseBadge(released?: string | null): string {
  if (!released) return "";
  const m = released.trim().match(/^20(\d{2})-(\d{2})(?:-(\d{2}))?$/);
  if (!m) return released.trim();
  return m[3] ? `${m[1]}.${m[2]}.${m[3]}` : `${m[1]}.${m[2]}`;
}
