#!/usr/bin/env python3
"""Replace GitHub Pages HTML entrypoints with Strict-CSP portal redirect stubs.

Used ONLY during GitHub Pages deployment when the canonical portal (https://arknill.com)
is live and synchronized. Never invoked during portal-hoisted builds.
Preserves all static data/, schemas/, llms.txt, robots.txt, LICENSE.txt, and .xlsx files
for backward-compatible curl/LLM/script consumption.
"""
from __future__ import annotations

import argparse
import html
import re
import sys
import tempfile
from pathlib import Path

PORTAL_ORIGIN = "https://arknill.com"
DEFAULT_BASE_PATH = "/open-weight-model-ark-202612/"

STRICT_REDIRECT_CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "base-uri 'none'; form-action 'none'; object-src 'none'"
)

REDIRECT_TARGETS: tuple[tuple[str, str, str, str], ...] = (
    (
        "index.html",
        "/ark/",
        "Open-Weight Model Ark — Redirecting to arknill.com/ark/",
        "오픈웨이트 모델 방주 (arknill.com/ark/)",
    ),
    (
        "atlas/index.html",
        "/atlas/",
        "Open-Weight Architecture & Papers Atlas — Redirecting to arknill.com/atlas/",
        "오픈웨이트 아키텍처 · 논문 도감 (arknill.com/atlas/)",
    ),
    (
        "xray/index.html",
        "/xray/",
        "Open-Weight Model Layer & Expert X-Ray — Redirecting to arknill.com/xray/",
        "오픈웨이트 모델 해부도 X-Ray (arknill.com/xray/)",
    ),
)

PORTAL_REDIRECT_JS = """/* Strict-CSP query & hash preserving redirect to canonical portal origin. */
(function () {
  var meta = document.querySelector('meta[name="ark-redirect-target"]');
  if (!meta) return;
  var target = (meta.getAttribute("content") || "").trim();
  if (!/^https:\\/\\/arknill\\.com\\/[a-z0-9/_-]*\\/$/.test(target)) return;
  var dest = target + (window.location.search || "") + (window.location.hash || "");
  window.location.replace(dest);
})();
"""


def _norm_base_path(raw: str) -> str:
    s = raw.strip() or "/"
    if not s.startswith("/"):
        s = "/" + s
    if not s.endswith("/"):
        s += "/"
    return s


def render_redirect_html(target_url: str, title_en: str, label_ko: str, script_src: str) -> str:
    esc_target = html.escape(target_url, quote=True)
    esc_title = html.escape(title_en, quote=False)
    esc_ko = html.escape(label_ko, quote=False)
    esc_src = html.escape(script_src, quote=True)
    return (
        "<!doctype html>\n"
        '<html lang="en">\n'
        "  <head>\n"
        '    <meta charset="UTF-8" />\n'
        '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n'
        f'    <meta http-equiv="Content-Security-Policy" content="{STRICT_REDIRECT_CSP}" />\n'
        '    <meta name="robots" content="noindex, follow" />\n'
        f"    <title>{esc_title}</title>\n"
        f'    <link rel="canonical" href="{esc_target}" />\n'
        f'    <meta name="ark-redirect-target" content="{esc_target}" />\n'
        f'    <meta http-equiv="refresh" content="0; url={esc_target}" />\n'
        f'    <script src="{esc_src}"></script>\n'
        "    <style>\n"
        "      body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; display: grid; place-items: center; min-height: 100vh; padding: 1.5rem; }\n"
        "      main { max-width: 34rem; border: 1px solid #1e293b; border-radius: 1rem; background: #111827; padding: 1.5rem; line-height: 1.6; }\n"
        "      h1 { margin: 0 0 0.75rem; font-size: 1.15rem; }\n"
        "      a { color: #38bdf8; font-weight: 600; word-break: break-all; }\n"
        "      p { margin: 0.5rem 0; color: #cbd5e1; font-size: 0.95rem; }\n"
        "    </style>\n"
        "  </head>\n"
        "  <body>\n"
        "    <main>\n"
        f"      <h1>{esc_ko}</h1>\n"
        f'      <p>Moving to the canonical ArkNill Portal: <a href="{esc_target}">{esc_target}</a></p>\n'
        f'      <p>정본 포털 주소로 자동 이동 중입니다. 자동으로 이동하지 않으면 위 링크를 클릭해 주세요.</p>\n'
        "    </main>\n"
        "  </body>\n"
        "</html>\n"
    )


def apply_portal_redirect(dist_dir: Path, portal_origin: str = PORTAL_ORIGIN, base_path: str = DEFAULT_BASE_PATH) -> int:
    root = dist_dir.expanduser().resolve()
    if not root.is_dir():
        print(f"ERROR: dist directory not found: {root}", file=sys.stderr)
        return 1
    origin = portal_origin.strip().rstrip("/")
    if not re.fullmatch(r"https://[a-z0-9.-]+", origin):
        print(f"ERROR: invalid portal origin: {origin!r}", file=sys.stderr)
        return 1
    norm_base = _norm_base_path(base_path)
    assets_dir = root / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    script_path = assets_dir / "portal-redirect.js"
    script_path.write_text(PORTAL_REDIRECT_JS, encoding="utf-8", newline="\n")
    script_src = f"{norm_base}assets/portal-redirect.js"

    for rel_html, target_path, title_en, label_ko in REDIRECT_TARGETS:
        out_html = root / rel_html
        if not out_html.parent.is_dir():
            print(f"ERROR: missing entrypoint directory for {rel_html}", file=sys.stderr)
            return 1
        target_url = f"{origin}{target_path}"
        out_html.write_text(
            render_redirect_html(target_url, title_en, label_ko, script_src),
            encoding="utf-8",
            newline="\n",
        )

    print(
        f"PORTAL REDIRECT APPLIED: {len(REDIRECT_TARGETS)} HTML entrypoints -> {origin}/{{ark,atlas,xray}}/ "
        f"(script={script_src}; data/ and schemas/ preserved)"
    )
    return 0


def run_self_test() -> int:
    with tempfile.TemporaryDirectory() as td:
        d = Path(td)
        (d / "atlas").mkdir()
        (d / "xray").mkdir()
        (d / "data").mkdir()
        (d / "data" / "catalog.json").write_text('{"ok":true}\n', encoding="utf-8")
        for rel in ("index.html", "atlas/index.html", "xray/index.html"):
            (d / rel).write_text("<html></html>\n", encoding="utf-8")

        rc = apply_portal_redirect(d)
        assert rc == 0
        assert (d / "data" / "catalog.json").read_text(encoding="utf-8") == '{"ok":true}\n'
        js_txt = (d / "assets" / "portal-redirect.js").read_text(encoding="utf-8")
        assert "navigator" not in js_txt
        assert "window.location.replace" in js_txt
        assert "window.location.search" in js_txt and "window.location.hash" in js_txt

        for rel, target_path, _, _ in REDIRECT_TARGETS:
            txt = (d / rel).read_text(encoding="utf-8")
            assert f'href="https://arknill.com{target_path}"' in txt
            assert f'content="https://arknill.com{target_path}"' in txt
            assert "script-src 'self'" in txt and "unsafe-eval" not in txt and "object-src 'none'" in txt
            assert 'name="robots" content="noindex, follow"' in txt
            assert 'src="/open-weight-model-ark-202612/assets/portal-redirect.js"' in txt

    print("PORTAL REDIRECT SELF-TEST PASS (3 entrypoints + Strict CSP + data/ preserved + zero probing)")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Apply Strict-CSP portal redirect stubs to GitHub Pages dist/")
    ap.add_argument("--dist", type=str, default="dist", help="Target dist directory")
    ap.add_argument("--portal-origin", type=str, default=PORTAL_ORIGIN, help="Canonical portal origin")
    ap.add_argument("--base-path", type=str, default=DEFAULT_BASE_PATH, help="GitHub Pages base path")
    ap.add_argument("--self-test", action="store_true", help="Run offline self-test")
    args = ap.parse_args()
    if args.self_test:
        return run_self_test()
    return apply_portal_redirect(Path(args.dist), portal_origin=args.portal_origin, base_path=args.base_path)


if __name__ == "__main__":
    raise SystemExit(main())
