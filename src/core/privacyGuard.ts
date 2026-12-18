/* Zero-Leak & Zero-Hardware-Probing Policy Guard (Verified in Vitest + CI) */

export const FORBIDDEN_BROWSER_APIS = [
  "WEBGL_debug_renderer_info",
  "navigator.gpu",
  "navigator.deviceMemory",
  "navigator.hardwareConcurrency",
  "UNMASKED_RENDERER_WEBGL",
] as const;

export const FORBIDDEN_PUBLIC_LEAK_PATTERNS: RegExp[] = [
  /\/home\/[a-z0-9_.-]+\//i,
  /\/Users\/[a-z0-9_.-]+\//i,
  /C:\\Users\\/i,
  /D10_ARCHIVE/i,
  /ModelArk_20261210/i,
  /civitai_token/i,
  /\bNSFW\b/i,
  /한국\s*모델\s*제외/i,
  /내부\s*연구\s*전용/i,
  /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/,
];

export function scanForbiddenApis(sourceText: string): string[] {
  return FORBIDDEN_BROWSER_APIS.filter((api) => sourceText.includes(api));
}

export function scanPublicLeaks(text: string): string[] {
  const hits: string[] = [];
  for (const pat of FORBIDDEN_PUBLIC_LEAK_PATTERNS) {
    const m = text.match(pat);
    if (m) hits.push(`${pat} -> ${m[0]}`);
  }
  return hits;
}
