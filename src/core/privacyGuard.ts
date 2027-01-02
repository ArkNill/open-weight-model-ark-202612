/* Zero-Leak, Zero-Hardware-Probing & Zero-3rd-Party-Asset Policy Guard (Verified in Vitest + CI) */

export interface GuardRule {
  id: string;
  pattern: RegExp;
}

export const FORBIDDEN_BROWSER_API_RULES: GuardRule[] = [
  { id: "webgl-debug-renderer", pattern: /WEBGL_debug_renderer_info/ },
  { id: "webgl-unmasked-renderer", pattern: /UNMASKED_RENDERER_WEBGL/ },
  { id: "navigator-gpu", pattern: /\bnavigator\s*(?:\.\s*gpu\b|\[\s*["'`]gpu["'`]\s*\])/ },
  { id: "navigator-device-memory", pattern: /\bnavigator\s*(?:\.\s*deviceMemory\b|\[\s*["'`]deviceMemory["'`]\s*\])/ },
  {
    id: "navigator-hw-concurrency",
    pattern: /\bnavigator\s*(?:\.\s*hardwareConcurrency\b|\[\s*["'`]hardwareConcurrency["'`]\s*\])/,
  },
  {
    id: "window-screen-metrics",
    pattern: /\b(?:window|globalThis|self)\s*(?:\.\s*screen\b|\[\s*["'`]screen["'`]\s*\])/,
  },
  { id: "device-pixel-ratio", pattern: /\bdevicePixelRatio\b/ },
  {
    id: "navigator-language",
    pattern: /\bnavigator\s*(?:\.\s*languages?\b|\[\s*["'`]languages?["'`]\s*\])/,
  },
  {
    id: "navigator-user-agent",
    pattern: /\bnavigator\s*(?:\.\s*userAgent(?:Data)?\b|\[\s*["'`]userAgent(?:Data)?["'`]\s*\])/,
  },
  {
    id: "navigator-connection",
    pattern: /\bnavigator\s*(?:\.\s*connection\b|\[\s*["'`]connection["'`]\s*\])/,
  },
  { id: "match-media-call", pattern: /\bmatchMedia\s*\(/ },
  {
    id: "match-media-prop",
    pattern: /\b(?:window|globalThis|self)\s*(?:\.\s*matchMedia\b|\[\s*["'`]matchMedia["'`]\s*\])/,
  },
  { id: "prefers-color-scheme", pattern: /prefers-color-scheme/i },
];

export const FORBIDDEN_ASSET_NETWORK_RULES: GuardRule[] = [
  { id: "css-external-import", pattern: /@import\s+(?:url\s*\(\s*)?["']?https?:\/\//i },
  { id: "css-external-url", pattern: /url\s*\(\s*["']?https?:\/\//i },
  {
    id: "html-external-link",
    pattern: /<link\b[^>]*rel\s*=\s*["'](?:stylesheet|preconnect|preload|dns-prefetch)["'][^>]*href\s*=\s*["']https?:\/\//i,
  },
  { id: "html-external-script", pattern: /<script\b[^>]*src\s*=\s*["']https?:\/\//i },
];

export const FORBIDDEN_PUBLIC_LEAK_RULES: GuardRule[] = [
  { id: "local-unix-home", pattern: /\/home\/[a-z0-9_.-]+\//i },
  { id: "local-macos-home", pattern: /\/Users\/[a-z0-9_.-]+\//i },
  { id: "local-win-home", pattern: /C:\\Users\\/i },
  { id: "cgnat-vpn-ip", pattern: /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/ },
  { id: "rfc1918-lan-ip", pattern: /\b192\.168\.\d{1,3}\.\d{1,3}\b/ },
  { id: "personal-cloud-drive", pattern: /https?:\/\/(?:drive\.google\.com|colab\.research\.google\.com)\//i },
  { id: "hf-token", pattern: /\bhf_[A-Za-z0-9]{20,}\b/ },
  { id: "github-token", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { id: "github-fine-grained-token", pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { id: "aws-access-key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: "google-api-key", pattern: /\bAIza[0-9A-Za-z\-_]{35}\b/ },
  { id: "openai-api-key", pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/ },
  { id: "private-key-pem", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

export function scanForbiddenApis(sourceText: string): string[] {
  return FORBIDDEN_BROWSER_API_RULES.filter((r) => r.pattern.test(sourceText)).map((r) => r.id);
}

export function scanForbiddenAssetRequests(assetText: string): string[] {
  return FORBIDDEN_ASSET_NETWORK_RULES.filter((r) => r.pattern.test(assetText)).map((r) => r.id);
}

export function scanPublicLeaks(text: string): string[] {
  return FORBIDDEN_PUBLIC_LEAK_RULES.filter((r) => r.pattern.test(text)).map((r) => r.id);
}
