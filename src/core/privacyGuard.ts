/* Zero-Leak & Zero-Hardware-Probing Policy Guard (Verified in Vitest + CI) */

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
];

export const FORBIDDEN_PUBLIC_LEAK_RULES: GuardRule[] = [
  { id: "local-unix-home", pattern: /\/home\/[a-z0-9_.-]+\//i },
  { id: "local-macos-home", pattern: /\/Users\/[a-z0-9_.-]+\//i },
  { id: "local-win-home", pattern: /C:\\Users\\/i },
  { id: "cgnat-vpn-ip", pattern: /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/ },
  { id: "hf-token", pattern: /\bhf_[A-Za-z0-9]{20,}\b/ },
  { id: "github-token", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { id: "aws-access-key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: "private-key-pem", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

export function scanForbiddenApis(sourceText: string): string[] {
  return FORBIDDEN_BROWSER_API_RULES.filter((r) => r.pattern.test(sourceText)).map((r) => r.id);
}

export function scanPublicLeaks(text: string): string[] {
  return FORBIDDEN_PUBLIC_LEAK_RULES.filter((r) => r.pattern.test(text)).map((r) => r.id);
}
