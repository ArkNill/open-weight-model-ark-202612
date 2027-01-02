#!/usr/bin/env python3
"""export_v3_data.py — Public Data Pipeline (v2 JS bundle -> Schema-validated v3 split JSON & LLM artifacts).

Usage:
  python3 -I -B pipeline/export_v3_data.py --src-dir <v2_public_release_dir>
  python3 -I -B pipeline/export_v3_data.py --build-derived
  python3 -I -B pipeline/export_v3_data.py --validate-only
"""
from __future__ import annotations

import argparse
import datetime as dt
from decimal import Decimal
import gzip
import hashlib
import importlib.util
import json
import math
import os
import re
import shutil
import sys
import urllib.parse
import zipfile
from collections import Counter
from pathlib import Path

KST = dt.timezone(dt.timedelta(hours=9))
REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PUBLIC = REPO_ROOT / "public"
OUT_DIST = REPO_ROOT / "dist"
OUT_DATA = OUT_PUBLIC / "data"
SCHEMAS_DIR = REPO_ROOT / "schemas"
PUBLIC_SCHEMAS_DIR = OUT_PUBLIC / "schemas"

PORTAL_ORIGIN = "https://arknill.com"
PAGES_BASE = f"{PORTAL_ORIGIN}/ark"
ATLAS_URL = f"{PORTAL_ORIGIN}/atlas/"
XRAY_URL = f"{PORTAL_ORIGIN}/xray/"
REPO_URL = "https://github.com/ArkNill/open-weight-model-ark-202612"
MAX_LLMS_TXT_BYTES = 2048

ALLOWED_MODS = {"3D/비전", "과학/바이오", "멀티모달", "음성", "이미지/영상", "텍스트"}
ALLOWED_PGRP = {"bf16", "compound", "dataset", "native", "unreleased"}
ALLOWED_PLATFORMS = {"blackwell", "ada", "ampere", "nvidia_uma", "apple", "amd_gpu", "amd_apu", "cpu"}
ALLOWED_OS = {"windows", "linux", "macos"}
ALLOWED_WIN_MODES = {"native", "wsl2", "none"}
ALLOWED_SQUEEZE_TIERS = {
    "extreme_offload",
    "gpu_squeeze",
    "hybrid_standard",
    "full_vram",
    "apple_uma",
    "media_squeeze",
}
ALLOWED_ROLES = {
    "audio_asr", "audio_music", "audio_omni", "audio_s2s", "audio_sep", "audio_sfx", "audio_tts", "audio_vc",
    "bio_science", "dataset", "gen_3d", "helper", "img_dit",
    "llm_dense", "llm_dllm", "llm_moe", "lora", "math_prover",
    "rag_embed", "rag_rerank", "vid_avatar", "vid_dit", "vid_sr",
    "vision_geo", "vla_robot", "vlm_gui", "vlm_ocr", "world_model",
}
REQUIRED_SHEETS = ("s1", "s2", "s3", "s4")
SYNC_SCHEMAS = (
    "catalog.schema.json",
    "taxonomy.schema.json",
    "community-benchmarks.schema.json",
    "arch-atlas.schema.json",
    "xray.schema.json",
    "llms-catalog-record.schema.json",
    "xray-summary-record.schema.json",
    "manifest.schema.json",
    "llms-db.schema.json",
    "structure-neighbors.schema.json",
)
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9._-]*$")
RELEASED_RE = re.compile(r"^20[12][0-9]-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?\Z")
XLSX_NAME_RE = re.compile(r"^OPEN-WEIGHT-MODEL-ARK-[0-9]{8}\.xlsx$")
CTRL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")

ALLOWED_CATALOG_HOSTS = {
    "huggingface.co",
    "github.com",
    "arxiv.org",
    "modelscope.cn",
}
ALLOWED_TAXONOMY_HOSTS = ALLOWED_CATALOG_HOSTS | {
    "ai.google.dev",
    "ai.meta.com",
    "docs.sglang.ai",
    "docs.vllm.ai",
    "mistral.ai",
    "qwen.ai",
    "www.liquid.ai",
}
ALLOWED_LLMS_HOSTS = {
    "arknill.com",
    "arknill.github.io",
    "github.com",
}
ALLOWED_COMMUNITY_HOSTS = {"arca.live"}
ALLOWED_ATLAS_HOSTS = ALLOWED_TAXONOMY_HOSTS
ATLAS_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
ATLAS_ARXIV_RE = re.compile(r"^[0-9]{4}\.[0-9]{4,5}$")
ATLAS_CATEGORIES = {"attention", "linear_ssm", "moe_memory", "depth_residual", "decoding", "multimodal"}
ATLAS_PAPER_KINDS = {"foundational", "model_report", "kernel_system", "analysis"}
ATLAS_NODE_KINDS = {"input", "memory", "mixer", "attn", "residual", "moe", "dense", "head"}
ATLAS_GROUPS = {"hybrid_linear", "mla_sparse", "swa_global", "frontier_alt", "media_audio", "frontier_science"}
COMMUNITY_PATH_RE = re.compile(r"^/b/aihomelab/\d+$")
COMMUNITY_POST_ID_RE = re.compile(r"^\d+$")
COMMUNITY_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

LEAK_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("local-unix-home", re.compile(r"/home/[a-z0-9_.-]+/", re.I)),
    ("local-macos-home", re.compile(r"/Users/[a-z0-9_.-]+/", re.I)),
    ("local-win-home", re.compile(r"C:\\Users\\", re.I)),
    ("cgnat-vpn-ip", re.compile(r"\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b")),
    ("rfc1918-lan-ip", re.compile(r"\b192\.168\.\d{1,3}\.\d{1,3}\b")),
    ("personal-cloud-drive", re.compile(r"https?://(?:drive\.google\.com|colab\.research\.google\.com)/", re.I)),
    ("hf-token", re.compile(r"\bhf_[A-Za-z0-9]{20,}\b")),
    ("github-token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b")),
    ("github-fine-grained-token", re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b")),
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z\-_]{35}\b")),
    ("openai-api-key", re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b")),
    ("private-key-pem", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
]

DIST_PROBING_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("webgl-debug-renderer", re.compile(r"WEBGL_debug_renderer_info")),
    ("webgl-unmasked-renderer", re.compile(r"UNMASKED_RENDERER_WEBGL")),
    ("navigator-gpu", re.compile(r"\bnavigator\s*(?:\.\s*gpu\b|\[\s*[\"'\x60]gpu[\"'\x60]\s*\])")),
    ("navigator-device-memory", re.compile(r"\bnavigator\s*(?:\.\s*deviceMemory\b|\[\s*[\"'\x60]deviceMemory[\"'\x60]\s*\])")),
    ("navigator-hw-concurrency", re.compile(r"\bnavigator\s*(?:\.\s*hardwareConcurrency\b|\[\s*[\"'\x60]hardwareConcurrency[\"'\x60]\s*\])")),
    ("window-screen-metrics", re.compile(r"\b(?:window|globalThis|self)\s*(?:\.\s*screen\b|\[\s*[\"'\x60]screen[\"'\x60]\s*\])")),
    ("device-pixel-ratio", re.compile(r"\bdevicePixelRatio\b")),
    ("navigator-language", re.compile(r"\bnavigator\s*(?:\.\s*languages?\b|\[\s*[\"'\x60]languages?[\"'\x60]\s*\])")),
    ("navigator-user-agent", re.compile(r"\bnavigator\s*(?:\.\s*userAgent(?:Data)?\b|\[\s*[\"'\x60]userAgent(?:Data)?[\"'\x60]\s*\])")),
    ("navigator-connection", re.compile(r"\bnavigator\s*(?:\.\s*connection\b|\[\s*[\"'\x60]connection[\"'\x60]\s*\])")),
    ("match-media-call", re.compile(r"\bmatchMedia\s*\(")),
    ("match-media-prop", re.compile(r"\b(?:window|globalThis|self)\s*(?:\.\s*matchMedia\b|\[\s*[\"'\x60]matchMedia[\"'\x60]\s*\])")),
    ("prefers-color-scheme", re.compile(r"prefers-color-scheme", re.I)),
    ("prefers-reduced-motion", re.compile(r"prefers-reduced-motion", re.I)),
    ("css-external-import", re.compile(r"@import\s+(?:url\s*\(\s*)?[\"']?https?://", re.I)),
    ("css-external-url", re.compile(r"url\s*\(\s*[\"']?https?://", re.I)),
    ("html-external-link", re.compile(r"<link\b[^>]*rel\s*=\s*[\"'](?:stylesheet|preconnect|preload|dns-prefetch)[\"'][^>]*href\s*=\s*[\"']https?://", re.I)),
    ("html-external-script", re.compile(r"<script\b[^>]*src\s*=\s*[\"']https?://", re.I)),
]
CSS_REDUCED_MOTION_REDUCE_RE = re.compile(r"@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)", re.I)
REACT_VENDOR_CHUNK_RE = re.compile(r"^assets/react-vendor-[A-Za-z0-9_-]+\.js$")
REACT_VENDOR_ALLOW_COUNTS: dict[str, int] = {
    "device-pixel-ratio": 2,
    "navigator-connection": 2,
    "match-media-call": 1,
}


def _reject_json_constant(token: str) -> object:
    raise ValueError(f"non-standard JSON constant not allowed: {token!r}")


def _no_dup_object_pairs_hook(pairs: list[tuple[str, object]]) -> dict[str, object]:
    out: dict[str, object] = {}
    for k, v in pairs:
        if k in out:
            raise ValueError(f"duplicate JSON key: {k!r}")
        out[k] = v
    return out


def load_window_json(js_path: Path, var_name: str) -> dict:
    raw = js_path.read_text(encoding="utf-8")
    prefix = f"window.{var_name}"
    idx = raw.find(prefix)
    if idx < 0:
        raise ValueError(f"{prefix} not found in {js_path}")
    eq = raw.index("=", idx)
    body = raw[eq + 1 :].strip()
    if body.endswith(";"):
        body = body[:-1].strip()
    data = json.loads(body, object_pairs_hook=_no_dup_object_pairs_hook, parse_constant=_reject_json_constant)
    if not isinstance(data, dict):
        raise ValueError(f"{prefix} in {js_path} is not a JSON object")
    return data


def make_slug(text: str, used: set[str]) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "item"
    s = s[:64].strip("-")
    cand = s
    n = 2
    while cand in used:
        cand = f"{s}-{n}"
        n += 1
    used.add(cand)
    return cand


def validate_leaks(label: str, text: str) -> list[str]:
    hits = []
    for rule_id, pat in LEAK_RULES:
        if pat.search(text):
            hits.append(f"{label}: matched leak rule '{rule_id}'")
    return hits


def validate_repo_source_hygiene() -> list[str]:
    """Scan repository source, pipeline, workflows, HTML, and top-level docs for leaks and unsafe external links."""
    errs: list[str] = []
    scan_dirs = ("src", "pipeline", ".github", "atlas", "xray")
    scan_files = (
        "index.html",
        "vite.config.ts",
        "vitest.config.ts",
        "package.json",
        "README.md",
        "README.en.md",
        "CONTRIBUTING.md",
        "CONTRIBUTORS.md",
        "public/boot.js",
    )
    text_exts = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".html", ".css", ".yml", ".yaml", ".md", ".json"}
    leak_fixture_files = {"src/core/__tests__/core.test.ts"}
    anchor_tag_re = re.compile(r"<a\b[^>]*>", re.S)

    candidates: list[Path] = []
    for rel in scan_files:
        p = REPO_ROOT / rel
        if p.is_file():
            candidates.append(p)
    for d in scan_dirs:
        base = REPO_ROOT / d
        if not base.is_dir():
            continue
        for p in sorted(base.rglob("*")):
            if p.is_file() and p.suffix.lower() in text_exts:
                candidates.append(p)

    for p in candidates:
        rel = p.relative_to(REPO_ROOT).as_posix()
        txt = p.read_text(encoding="utf-8", errors="replace")
        if rel not in leak_fixture_files:
            scan_txt = txt
            if rel == "CONTRIBUTING.md":
                # Allow the explicit documentation placeholder path examples
                scan_txt = scan_txt.replace("`/home/...`", "").replace("`C:\\Users\\...`", "")
            errs.extend(validate_leaks(rel, scan_txt))
        if p.suffix.lower() in {".tsx", ".jsx", ".html"}:
            for m in anchor_tag_re.finditer(txt):
                tag = m.group(0)
                if 'target="_blank"' in tag or "target='_blank'" in tag:
                    if "noopener" not in tag or "noreferrer" not in tag:
                        lineno = txt[: m.start()].count("\n") + 1
                        errs.append(f"{rel}:{lineno}: target=\"_blank\" link missing rel=\"noopener noreferrer\"")
    return errs


def load_json_strict(path: Path) -> tuple[str, object]:
    raw = path.read_text(encoding="utf-8")
    obj = json.loads(raw, object_pairs_hook=_no_dup_object_pairs_hook, parse_constant=_reject_json_constant)
    return raw, obj


def build_catalog_index_row(sheet_key: str, r: dict) -> dict:
    inf = r.get("inf") or {}
    fam = (r.get("arch") or {}).get("family")
    return {
        "id": r["id"],
        "slug": r["slug"],
        "sheet": sheet_key,
        "no": r["no"],
        "cat": r["cat"],
        "model": r["model"],
        "mod": r["mod"],
        "sub": r["sub"],
        "orig_gb": r["orig_gb"],
        "prec": r["prec"],
        "p_grp": r["p_grp"],
        "lic": r["lic"],
        "runnable": bool(inf.get("runnable")),
        "role": inf.get("role", ""),
        "domains": inf.get("domains", []),
        "params_b": inf.get("params_b", 0),
        "active_b": inf.get("active_b", 0),
        "is_moe": bool(inf.get("is_moe")),
        "max_ctx_k": inf.get("max_ctx_k", 0),
        **({"native_ctx_k": inf["native_ctx_k"]} if _is_nonneg_int(inf.get("native_ctx_k"), min_val=1) else {}),
        "family": fam,
        **({"released": r["released"]} if isinstance(r.get("released"), str) and r["released"] else {}),
    }


def _is_valid_released_date(val: object) -> bool:
    if not isinstance(val, str) or not RELEASED_RE.match(val):
        return False
    if len(val) == 10:
        try:
            dt.date.fromisoformat(val)
        except ValueError:
            return False
    return True


def _is_nonempty_str(v: object) -> bool:
    return isinstance(v, str) and len(v) > 0


def _is_finite_num(v: object, min_val: float | None = None, exclusive_min: float | None = None) -> bool:
    if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v):
        return False
    if min_val is not None and v < min_val:
        return False
    if exclusive_min is not None and v <= exclusive_min:
        return False
    return True


def _is_nonneg_int(v: object, min_val: int = 0) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v >= min_val


def _is_str_list(v: object, min_items: int = 0, nonempty_items: bool = False) -> bool:
    if not isinstance(v, list) or len(v) < min_items:
        return False
    for item in v:
        if not isinstance(item, str):
            return False
        if nonempty_items and not item:
            return False
    return True


def _validate_url(url: str, allowed_hosts: set[str]) -> str | None:
    if not isinstance(url, str) or not url.startswith("https://"):
        return "must start with https://"
    if CTRL_CHAR_RE.search(url):
        return "contains control characters"
    parsed = urllib.parse.urlparse(url)
    host = (parsed.netloc or "").lower()
    if host not in allowed_hosts:
        return f"host {host!r} not in allowlist"
    return None


def _file_meta(raw: bytes, include_gzip: bool = True) -> dict[str, object]:
    sha = hashlib.sha256(raw).hexdigest()[:12]
    if include_gzip:
        gz = gzip.compress(raw, compresslevel=9, mtime=0)
        return {"bytes": len(raw), "gzipBytes": len(gz), "sha256_12": sha}
    return {"bytes": len(raw), "sha256_12": sha}


def write_json(path: Path, obj: object) -> tuple[int, int, str]:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    path.write_bytes(raw)
    gz = gzip.compress(raw, compresslevel=9, mtime=0)
    return len(raw), len(gz), hashlib.sha256(raw).hexdigest()[:12]


def build_llms_catalog_record(sheet_key: str, row: dict) -> dict[str, object]:
    inf = row.get("inf") or {}
    inf_summary: dict[str, object] = {
        "runnable": bool(inf.get("runnable")),
        "role": str(inf.get("role") or ""),
    }
    for num_key in ("params_b", "active_b", "max_ctx_k", "native_ctx_k"):
        val = inf.get(num_key)
        if _is_finite_num(val, exclusive_min=0):
            inf_summary[num_key] = val
    if inf.get("is_moe") is True:
        inf_summary["is_moe"] = True
    rec: dict[str, object] = {
        "id": row["id"],
        "slug": row["slug"],
        "sheet": sheet_key,
        "model": row["model"],
        "mod": row["mod"],
        "orig_gb": row["orig_gb"],
        "prec": row["prec"],
        "lic": row["lic"],
        "link_url": row["link_url"],
    }
    if isinstance(row.get("released"), str) and row["released"]:
        rec["released"] = row["released"]
    rec["inf"] = inf_summary
    return rec


def render_llms_catalog_jsonl(cat: dict) -> str:
    lines: list[str] = []
    for sh in cat.get("sheets") or []:
        skey = sh["key"]
        for row in sh.get("rows") or []:
            rec = build_llms_catalog_record(skey, row)
            lines.append(json.dumps(rec, ensure_ascii=False, separators=(",", ":")))
    return "\n".join(lines) + "\n"


def render_llms_txt(
    cat: dict,
    tax: dict,
    cb: dict | None = None,
    atlas: dict | None = None,
    xray: dict | None = None,
) -> str:
    stats = cat.get("stats") or {}
    total_items = int(stats.get("totalItems", 0))
    runnable_items = int(stats.get("runnableItems", 0))
    total_gb = float(stats.get("totalOrigGb", 0.0))
    total_tb = total_gb / 1000.0
    engines_n = len(tax.get("engines") or {})
    fams_n = len(tax.get("archFamilies") or {})
    hw_n = len(tax.get("hwRoofline") or {})
    cb_n = len((cb or {}).get("entries") or [])
    atlas_p = len((atlas or {}).get("papers") or [])
    xray_n = int(((xray or {}).get("stats") or {}).get("dissected", 0))

    lines = [
        "# Open-Weight Model Ark (2026-12)",
        "",
        f"> Static archive & workbench: {total_items} items ({runnable_items} runnable; {total_tb:.2f} TB, click-only, zero probing).",
        f"License: MITNC-1.0 ({PAGES_BASE}/LICENSE.txt). Robots: {PAGES_BASE}/robots.txt (Anthropic disallowed).",
        "",
        "## Endpoints",
        f"- Apps: {PAGES_BASE}/ · {ATLAS_URL} · {XRAY_URL} · Portal: {PORTAL_ORIGIN}/ · Repo: {REPO_URL}",
        f"- LLM DB: {PAGES_BASE}/data/llms-delta.json · {PAGES_BASE}/data/llms-lookup.json",
        f"- JSONL({total_items}/{xray_n}): {PAGES_BASE}/data/llms-catalog.jsonl · {PAGES_BASE}/data/xray-summary.jsonl",
        f"- Graph/XRay: {PAGES_BASE}/data/structure-neighbors.v1.json · {PAGES_BASE}/data/xray-index.json",
        f"- Core: {PAGES_BASE}/data/catalog.json · {PAGES_BASE}/data/catalog-index.json · {PAGES_BASE}/data/taxonomy.json",
        f"- Atlas/Bench/Manifest: {PAGES_BASE}/data/arch-atlas.json · {PAGES_BASE}/data/community-benchmarks.json · {PAGES_BASE}/data/manifest.json",
        f"- Schemas: {PAGES_BASE}/schemas/catalog.schema.json · {PAGES_BASE}/schemas/taxonomy.schema.json · {PAGES_BASE}/schemas/llms-db.schema.json",
        "",
        "## Usage",
        "- Poll llms-delta.json first; route slugs via llms-lookup.json; fetch JSONL or data/xray/{slug}.json.",
        "",
    ]
    return "\n".join(lines)


def _load_structure_graph_module():
    mod_path = Path(__file__).resolve().parent / "build_structure_graph.py"
    spec = importlib.util.spec_from_file_location("_ark_build_structure_graph", mod_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load {mod_path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _compute_dataset_sha12() -> str:
    h = hashlib.sha256()
    for name in ("catalog.json", "xray-index.json", "arch-atlas.json", "taxonomy.json"):
        h.update((OUT_DATA / name).read_bytes())
    return h.hexdigest()[:12]


def build_llms_delta_and_lookup(
    cat: dict,
    cb: dict,
    atlas: dict,
    xray: dict,
) -> tuple[dict[str, object], dict[str, object]]:
    dataset_sha = _compute_dataset_sha12()
    xray_ok_slugs = {
        str(m.get("slug"))
        for m in (xray.get("models") or [])
        if isinstance(m, dict) and m.get("status") == "ok" and isinstance(m.get("slug"), str)
    }

    by_slug: dict[str, list[object]] = {}
    id_to_slug: dict[str, str] = {}
    dated_rows: list[tuple[str, float, str, dict[str, object]]] = []
    latest_ymd = ""

    line_no = 0
    for sh in cat.get("sheets") or []:
        skey = str(sh["key"])
        for row in sh.get("rows") or []:
            line_no += 1
            rid = str(row["id"])
            slug = str(row["slug"])
            inf = row.get("inf") or {}
            arch = row.get("arch") or {}
            fam = arch.get("family") if isinstance(arch, dict) else None
            rel = row.get("released") if isinstance(row.get("released"), str) and row.get("released") else None
            has_xray = 1 if slug in xray_ok_slugs else 0
            params_b = inf.get("params_b") if _is_finite_num(inf.get("params_b"), exclusive_min=0) else None
            active_b = inf.get("active_b") if _is_finite_num(inf.get("active_b"), exclusive_min=0) else None
            orig_gb = row["orig_gb"]

            by_slug[slug] = [
                rid,
                skey,
                line_no,
                fam if isinstance(fam, str) else None,
                str(inf.get("role") or ""),
                has_xray,
                rel,
                params_b,
                active_b,
                orig_gb,
            ]
            id_to_slug[rid] = slug

            if rel and len(rel) == 10:
                if rel > latest_ymd:
                    latest_ymd = rel
                dated_rows.append(
                    (
                        rel,
                        float(params_b or 0.0),
                        rid,
                        {
                            "id": rid,
                            "slug": slug,
                            "sheet": skey,
                            "model": str(row["model"]),
                            "released": rel,
                            "params_b": params_b,
                            "active_b": active_b,
                            "orig_gb": orig_gb,
                            "family": fam if isinstance(fam, str) else None,
                            "hasXray": bool(has_xray),
                        },
                    )
                )

    recent_days = 30
    recent_items: list[dict[str, object]] = []
    if latest_ymd:
        latest_d = dt.date.fromisoformat(latest_ymd)
        cutoff = (latest_d - dt.timedelta(days=recent_days)).isoformat()
        dated_rows.sort(key=lambda t: (t[0], t[1], t[2]), reverse=True)
        recent_items = [item for rel, _, _, item in dated_rows if rel >= cutoff]

    stats = cat.get("stats") or {}
    xstats = xray.get("stats") or {}
    delta_doc: dict[str, object] = {
        "schemaVersion": "1.0.0",
        "kind": "llms_delta",
        "generatedAt": str(cat.get("generatedAt") or ""),
        "datasetSha256_12": dataset_sha,
        "latestReleased": latest_ymd or "2026-12-01",
        "counts": {
            "totalItems": int(stats.get("totalItems", 0)),
            "runnableItems": int(stats.get("runnableItems", 0)),
            "totalOrigGb": float(stats.get("totalOrigGb", 0.0)),
            "xrayTargeted": int(xstats.get("totalTargeted", 0)),
            "xrayDissected": int(xstats.get("dissected", 0)),
            "archFamilies": len(atlas.get("families") or []),
            "papers": len(atlas.get("papers") or []),
            "communityBenchmarks": len(cb.get("entries") or []),
        },
        "recentWindowDays": recent_days,
        "recent": recent_items,
        "endpoints": {
            "delta": "data/llms-delta.json",
            "lookup": "data/llms-lookup.json",
            "catalogJsonl": "data/llms-catalog.jsonl",
            "xrayJsonl": "data/xray-summary.jsonl",
            "structureNeighbors": "data/structure-neighbors.v1.json",
            "manifest": "data/manifest.json",
            "sheets": {k: f"data/sheets/{k}.json" for k in REQUIRED_SHEETS},
            "xrayDetailTemplate": "data/xray/{slug}.json",
            "schemas": [f"schemas/{name}" for name in SYNC_SCHEMAS],
        },
    }
    lookup_doc: dict[str, object] = {
        "schemaVersion": "1.0.0",
        "kind": "llms_lookup",
        "generatedAt": str(cat.get("generatedAt") or ""),
        "datasetSha256_12": dataset_sha,
        "columns": ["id", "sheet", "jsonlLine", "family", "role", "hasXray", "released", "paramsB", "activeB", "origGb"],
        "bySlug": by_slug,
        "idToSlug": id_to_slug,
    }
    return delta_doc, lookup_doc


def _validate_taxonomy_stdlib(tax: dict) -> list[str]:
    errs: list[str] = []
    if tax.get("schemaVersion") != "3.0.0":
        errs.append(f"taxonomy.json: schemaVersion must be '3.0.0', got {tax.get('schemaVersion')!r}")
    if not _is_nonempty_str(tax.get("generatedAt")):
        errs.append("taxonomy.json: generatedAt must be a non-empty string")

    engines = tax.get("engines")
    spec_decoders = tax.get("specDecoders")
    attn_kernels = tax.get("attentionKernels")
    arch_families = tax.get("archFamilies")
    roadmap = tax.get("roadmap")
    hw_roofline = tax.get("hwRoofline")

    for name, sec in (
        ("engines", engines),
        ("specDecoders", spec_decoders),
        ("attentionKernels", attn_kernels),
        ("archFamilies", arch_families),
        ("hwRoofline", hw_roofline),
    ):
        if not isinstance(sec, dict) or len(sec) == 0:
            errs.append(f"taxonomy.json: {name} must be a non-empty object")
    if not isinstance(roadmap, list) or len(roadmap) == 0:
        errs.append("taxonomy.json: roadmap must be a non-empty array")
    if errs:
        return errs

    assert isinstance(engines, dict)
    assert isinstance(spec_decoders, dict)
    assert isinstance(attn_kernels, dict)
    assert isinstance(arch_families, dict)
    assert isinstance(roadmap, list)
    assert isinstance(hw_roofline, dict)

    eng_ids = set(engines.keys())
    spec_ids = set(spec_decoders.keys())
    attn_ids = set(attn_kernels.keys())
    fam_ids = set(arch_families.keys())

    # 1) engines
    for eid, eng in engines.items():
        if not isinstance(eng, dict):
            errs.append(f"taxonomy.engines.{eid}: must be an object")
            continue
        if eng.get("id") != eid:
            errs.append(f"taxonomy.engines.{eid}: id mismatch ({eng.get('id')!r})")
        for sk in ("name", "group", "groupLabel", "tagline"):
            if not _is_nonempty_str(eng.get(sk)):
                errs.append(f"taxonomy.engines.{eid}.{sk}: must be a non-empty string")
        if not isinstance(eng.get("caveat"), str):
            errs.append(f"taxonomy.engines.{eid}.caveat: must be a string")
        u_err = _validate_url(eng.get("url", ""), ALLOWED_TAXONOMY_HOSTS)
        if u_err:
            errs.append(f"taxonomy.engines.{eid}.url: {u_err}")
        plats = eng.get("platforms")
        if not _is_str_list(plats, min_items=1, nonempty_items=True) or not set(plats).issubset(ALLOWED_PLATFORMS):
            errs.append(f"taxonomy.engines.{eid}.platforms: invalid platform list {plats!r}")
        os_list = eng.get("os")
        if not _is_str_list(os_list, min_items=1, nonempty_items=True) or not set(os_list).issubset(ALLOWED_OS):
            errs.append(f"taxonomy.engines.{eid}.os: invalid OS list {os_list!r}")
        if eng.get("winMode") not in ALLOWED_WIN_MODES:
            errs.append(f"taxonomy.engines.{eid}.winMode: invalid value {eng.get('winMode')!r}")
        if eng.get("squeezeTier") not in ALLOWED_SQUEEZE_TIERS:
            errs.append(f"taxonomy.engines.{eid}.squeezeTier: invalid value {eng.get('squeezeTier')!r}")
        if not _is_str_list(eng.get("squeezeWeapons"), min_items=1, nonempty_items=True):
            errs.append(f"taxonomy.engines.{eid}.squeezeWeapons: must be non-empty string list")
        if not _is_nonempty_str(eng.get("squeezeNote")):
            errs.append(f"taxonomy.engines.{eid}.squeezeNote: must be a non-empty string")
        if "guiWrappers" in eng and not _is_str_list(eng.get("guiWrappers"), nonempty_items=True):
            errs.append(f"taxonomy.engines.{eid}.guiWrappers: must be string list")
        if "license" in eng and not _is_nonempty_str(eng.get("license")):
            errs.append(f"taxonomy.engines.{eid}.license: must be non-empty string")
        if "statusNote" in eng and not _is_nonempty_str(eng.get("statusNote")):
            errs.append(f"taxonomy.engines.{eid}.statusNote: must be non-empty string")
        if not _is_str_list(eng.get("formats"), min_items=1, nonempty_items=True):
            errs.append(f"taxonomy.engines.{eid}.formats: must be a non-empty string list")
        if not _is_finite_num(eng.get("minBpw"), min_val=0):
            errs.append(f"taxonomy.engines.{eid}.minBpw: must be finite number >= 0")
        for bk in ("supportsOffload", "supportsNvme", "expertCache"):
            if not isinstance(eng.get(bk), bool):
                errs.append(f"taxonomy.engines.{eid}.{bk}: must be boolean")
        sm = eng.get("specMethods")
        if not _is_str_list(sm, nonempty_items=True) or not set(sm).issubset(spec_ids):
            errs.append(f"taxonomy.engines.{eid}.specMethods: invalid or dangling spec decoder refs")
        ak = eng.get("attnKernels")
        if not _is_str_list(ak, nonempty_items=True) or not set(ak).issubset(attn_ids):
            errs.append(f"taxonomy.engines.{eid}.attnKernels: invalid or dangling attention kernel refs")
        if not _is_str_list(eng.get("kvTypes"), nonempty_items=True):
            errs.append(f"taxonomy.engines.{eid}.kvTypes: must be string list")

    # 2) specDecoders
    for sid, sd in spec_decoders.items():
        if not isinstance(sd, dict):
            errs.append(f"taxonomy.specDecoders.{sid}: must be an object")
            continue
        if sd.get("id") != sid:
            errs.append(f"taxonomy.specDecoders.{sid}: id mismatch ({sd.get('id')!r})")
        for sk in ("name", "short"):
            if not _is_nonempty_str(sd.get(sk)):
                errs.append(f"taxonomy.specDecoders.{sid}.{sk}: must be a non-empty string")
        for sk in ("malRange", "desc", "caveat"):
            if not isinstance(sd.get(sk), str):
                errs.append(f"taxonomy.specDecoders.{sid}.{sk}: must be a string")
        for rk in ("speedupGpu", "speedupHybrid"):
            rng = sd.get(rk)
            if (
                not isinstance(rng, list)
                or len(rng) != 2
                or not _is_finite_num(rng[0], exclusive_min=0)
                or not _is_finite_num(rng[1], exclusive_min=0)
                or rng[0] > rng[1]
            ):
                errs.append(f"taxonomy.specDecoders.{sid}.{rk}: must be [min, max] positive numbers with min <= max")
        if not _is_finite_num(sd.get("vramAddGb"), min_val=0):
            errs.append(f"taxonomy.specDecoders.{sid}.vramAddGb: must be finite number >= 0")
        purl = sd.get("paperUrl")
        if not isinstance(purl, str):
            errs.append(f"taxonomy.specDecoders.{sid}.paperUrl: must be a string")
        elif purl != "":
            u_err = _validate_url(purl, ALLOWED_TAXONOMY_HOSTS)
            if u_err:
                errs.append(f"taxonomy.specDecoders.{sid}.paperUrl: {u_err}")

    # 3) attentionKernels
    for kid, ak in attn_kernels.items():
        if not isinstance(ak, dict):
            errs.append(f"taxonomy.attentionKernels.{kid}: must be an object")
            continue
        if ak.get("id") != kid:
            errs.append(f"taxonomy.attentionKernels.{kid}: id mismatch ({ak.get('id')!r})")
        for sk in ("name", "short"):
            if not _is_nonempty_str(ak.get(sk)):
                errs.append(f"taxonomy.attentionKernels.{kid}.{sk}: must be a non-empty string")
        for sk in ("desc", "caveat"):
            if not isinstance(ak.get(sk), str):
                errs.append(f"taxonomy.attentionKernels.{kid}.{sk}: must be a string")
        plats = ak.get("platforms")
        if not _is_str_list(plats, min_items=1, nonempty_items=True) or not set(plats).issubset(ALLOWED_PLATFORMS):
            errs.append(f"taxonomy.attentionKernels.{kid}.platforms: invalid platform list")
        for mk in ("prefillMult", "decodeMult"):
            if not _is_finite_num(ak.get(mk), exclusive_min=0):
                errs.append(f"taxonomy.attentionKernels.{kid}.{mk}: must be finite number > 0")

    # 4) archFamilies
    for fid, fam in arch_families.items():
        if not isinstance(fam, dict):
            errs.append(f"taxonomy.archFamilies.{fid}: must be an object")
            continue
        if fam.get("id") != fid:
            errs.append(f"taxonomy.archFamilies.{fid}: id mismatch ({fam.get('id')!r})")
        for sk in ("name", "shortTag"):
            if not _is_nonempty_str(fam.get(sk)):
                errs.append(f"taxonomy.archFamilies.{fid}.{sk}: must be a non-empty string")
        for sk in (
            "era", "attentionType", "attentionBadge", "ffnType",
            "kvScaling", "attnComplexity", "hybridRatio", "summary", "kvNote", "perfNote",
        ):
            if not isinstance(fam.get(sk), str):
                errs.append(f"taxonomy.archFamilies.{fid}.{sk}: must be a string")
        if not _is_str_list(fam.get("specialModules")):
            errs.append(f"taxonomy.archFamilies.{fid}.specialModules: must be string list")
        sp = fam.get("specSupport")
        if not _is_str_list(sp, min_items=1, nonempty_items=True) or not set(sp).issubset(spec_ids):
            errs.append(f"taxonomy.archFamilies.{fid}.specSupport: invalid or dangling spec refs")
        if fam.get("recommendedSpec") not in spec_ids:
            errs.append(f"taxonomy.archFamilies.{fid}.recommendedSpec: dangling ref {fam.get('recommendedSpec')!r}")
        ak_list = fam.get("attnKernels")
        if not _is_str_list(ak_list, min_items=1, nonempty_items=True) or not set(ak_list).issubset(attn_ids):
            errs.append(f"taxonomy.archFamilies.{fid}.attnKernels: invalid or dangling kernel refs")
        if fam.get("recommendedAttn") not in attn_ids:
            errs.append(f"taxonomy.archFamilies.{fid}.recommendedAttn: dangling ref {fam.get('recommendedAttn')!r}")
        ce = fam.get("customEngines")
        if not _is_str_list(ce, nonempty_items=True) or not set(ce).issubset(eng_ids):
            errs.append(f"taxonomy.archFamilies.{fid}.customEngines: invalid or dangling engine refs")
        stages = fam.get("stages")
        if not isinstance(stages, list) or len(stages) == 0:
            errs.append(f"taxonomy.archFamilies.{fid}.stages: must be non-empty list")
        else:
            for i, st in enumerate(stages):
                if (
                    not isinstance(st, dict)
                    or not _is_nonempty_str(st.get("kind"))
                    or not _is_nonempty_str(st.get("title"))
                    or not isinstance(st.get("sub"), str)
                ):
                    errs.append(f"taxonomy.archFamilies.{fid}.stages[{i}]: invalid archStage")
        docs = fam.get("docs")
        if not isinstance(docs, list):
            errs.append(f"taxonomy.archFamilies.{fid}.docs: must be list")
        else:
            for i, doc in enumerate(docs):
                if not isinstance(doc, dict) or not _is_nonempty_str(doc.get("label")):
                    errs.append(f"taxonomy.archFamilies.{fid}.docs[{i}]: invalid archDoc label")
                    continue
                u_err = _validate_url(doc.get("url", ""), ALLOWED_TAXONOMY_HOSTS)
                if u_err:
                    errs.append(f"taxonomy.archFamilies.{fid}.docs[{i}].url: {u_err}")

    # 5) roadmap
    for ti, track in enumerate(roadmap):
        if not isinstance(track, dict):
            errs.append(f"taxonomy.roadmap[{ti}]: must be an object")
            continue
        for sk in ("id", "title"):
            if not _is_nonempty_str(track.get(sk)):
                errs.append(f"taxonomy.roadmap[{ti}].{sk}: must be a non-empty string")
        if not isinstance(track.get("sub"), str):
            errs.append(f"taxonomy.roadmap[{ti}].sub: must be a string")
        nodes = track.get("nodes")
        if not isinstance(nodes, list) or len(nodes) == 0:
            errs.append(f"taxonomy.roadmap[{ti}].nodes: must be non-empty list")
            continue
        for ni, node in enumerate(nodes):
            if not isinstance(node, dict):
                errs.append(f"taxonomy.roadmap[{ti}].nodes[{ni}]: must be an object")
                continue
            for sk in ("era", "title"):
                if not _is_nonempty_str(node.get(sk)):
                    errs.append(f"taxonomy.roadmap[{ti}].nodes[{ni}].{sk}: must be a non-empty string")
            if not isinstance(node.get("desc"), str):
                errs.append(f"taxonomy.roadmap[{ti}].nodes[{ni}].desc: must be a string")
            nfams = node.get("families")
            if not _is_str_list(nfams, min_items=1, nonempty_items=True) or not set(nfams).issubset(fam_ids):
                errs.append(f"taxonomy.roadmap[{ti}].nodes[{ni}].families: invalid or dangling archFamily refs")
            if not _is_str_list(node.get("sampleModels"), nonempty_items=True):
                errs.append(f"taxonomy.roadmap[{ti}].nodes[{ni}].sampleModels: must be string list")

    # 6) hwRoofline
    hw_num_fields = ("vramBw", "fp16Tf", "fp8Tf", "fp4Tf", "ramBw", "pcieBw", "nvmeBw")
    for pid, prof in hw_roofline.items():
        if not isinstance(prof, dict):
            errs.append(f"taxonomy.hwRoofline.{pid}: must be an object")
            continue
        for nf in hw_num_fields:
            if not _is_finite_num(prof.get(nf), min_val=0):
                errs.append(f"taxonomy.hwRoofline.{pid}.{nf}: missing or invalid numeric value {prof.get(nf)!r}")
        if not _is_nonempty_str(prof.get("chipLabel")):
            errs.append(f"taxonomy.hwRoofline.{pid}.chipLabel: must be a non-empty string")

    return errs


def _validate_community_benchmarks_stdlib(
    cb: dict,
    catalog_by_id: dict[str, dict],
    engines: set[str],
    hw_roofline: set[str],
) -> list[str]:
    errs: list[str] = []
    if not isinstance(cb, dict):
        return ["community-benchmarks.json: root must be an object"]

    expected_root_keys = {"schemaVersion", "generatedAt", "source", "entries"}
    extra_root = sorted(set(cb.keys()) - expected_root_keys)
    if extra_root:
        errs.append(f"community-benchmarks.json: unexpected root keys {extra_root}")

    if cb.get("schemaVersion") != "1.0.0":
        errs.append(f"community-benchmarks.json: schemaVersion must be '1.0.0', got {cb.get('schemaVersion')!r}")
    gen_at = cb.get("generatedAt")
    if not _is_nonempty_str(gen_at) or CTRL_CHAR_RE.search(gen_at):
        errs.append("community-benchmarks.json: generatedAt must be a non-empty string without control chars")

    src = cb.get("source")
    expected_src_keys = {"community", "communityKo", "baseUrl", "attribution", "attributionKo", "optOutUrl"}
    if not isinstance(src, dict):
        errs.append("community-benchmarks.json: source must be an object")
    else:
        extra_src = sorted(set(src.keys()) - expected_src_keys)
        if extra_src:
            errs.append(f"community-benchmarks.json: unexpected source keys {extra_src}")
        for sk in ("community", "communityKo", "attribution", "attributionKo"):
            sv = src.get(sk)
            if not _is_nonempty_str(sv) or CTRL_CHAR_RE.search(sv):
                errs.append(f"community-benchmarks.json: source.{sk} must be a non-empty string without control chars")
        base_url = src.get("baseUrl")
        bu_err = _validate_url(base_url if isinstance(base_url, str) else "", ALLOWED_COMMUNITY_HOSTS)
        if bu_err:
            errs.append(f"community-benchmarks.json: source.baseUrl {bu_err}")
        elif isinstance(base_url, str):
            bp = urllib.parse.urlparse(base_url)
            if bp.path != "/b/aihomelab" or bp.params or bp.query or bp.fragment:
                errs.append(f"community-benchmarks.json: source.baseUrl must be https://arca.live/b/aihomelab, got {base_url!r}")
        opt_url = src.get("optOutUrl")
        ou_err = _validate_url(opt_url if isinstance(opt_url, str) else "", {"github.com"})
        if ou_err:
            errs.append(f"community-benchmarks.json: source.optOutUrl {ou_err}")
        elif isinstance(opt_url, str) and not opt_url.startswith(f"{REPO_URL}/issues"):
            errs.append(f"community-benchmarks.json: source.optOutUrl must point to {REPO_URL}/issues*")

    entries = cb.get("entries")
    if not isinstance(entries, list):
        errs.append("community-benchmarks.json: entries must be an array")
        return errs

    expected_entry_keys = {
        "id",
        "postId",
        "sourceUrl",
        "modelId",
        "modelSlug",
        "hwPresetId",
        "hwLabel",
        "engineId",
        "quant",
        "decodeTps",
        "prefillTps",
        "contextK",
        "measuredDate",
        "summaryKo",
        "summaryEn",
    }
    seen_ids: set[str] = set()
    for i, ent in enumerate(entries):
        if not isinstance(ent, dict):
            errs.append(f"community-benchmarks.entries[{i}]: must be an object")
            continue
        eid = ent.get("id")
        tag = f"community-benchmarks.entries[{i}]({eid!r})"
        missing_k = sorted(expected_entry_keys - set(ent.keys()))
        extra_k = sorted(set(ent.keys()) - expected_entry_keys)
        if missing_k:
            errs.append(f"{tag}: missing keys {missing_k}")
        if extra_k:
            errs.append(f"{tag}: unexpected keys {extra_k}")

        if not isinstance(eid, str) or not SLUG_RE.match(eid) or CTRL_CHAR_RE.search(eid):
            errs.append(f"{tag}: invalid id {eid!r}")
        elif eid in seen_ids:
            errs.append(f"{tag}: duplicate id {eid!r}")
        else:
            seen_ids.add(eid)

        post_id = ent.get("postId")
        if not isinstance(post_id, str) or not COMMUNITY_POST_ID_RE.match(post_id):
            errs.append(f"{tag}: postId must match ^\\d+$, got {post_id!r}")

        src_url = ent.get("sourceUrl")
        su_err = _validate_url(src_url if isinstance(src_url, str) else "", ALLOWED_COMMUNITY_HOSTS)
        if su_err:
            errs.append(f"{tag}: sourceUrl {su_err}")
        elif isinstance(src_url, str):
            sp = urllib.parse.urlparse(src_url)
            if sp.netloc != "arca.live" or not COMMUNITY_PATH_RE.match(sp.path) or sp.params or sp.query or sp.fragment:
                errs.append(f"{tag}: sourceUrl path must match ^/b/aihomelab/\\d+$, got {src_url!r}")
            elif isinstance(post_id, str) and sp.path != f"/b/aihomelab/{post_id}":
                errs.append(f"{tag}: sourceUrl {src_url!r} does not match postId {post_id!r}")

        mid = ent.get("modelId")
        mslug = ent.get("modelSlug")
        if not _is_nonempty_str(mid) or mid not in catalog_by_id:
            errs.append(f"{tag}: modelId {mid!r} not found in catalog.json")
        else:
            cat_row = catalog_by_id[mid]
            if (cat_row.get("inf") or {}).get("runnable") is not True:
                errs.append(f"{tag}: modelId {mid!r} is not runnable in catalog.json")
            if mslug != cat_row.get("slug"):
                errs.append(f"{tag}: modelSlug {mslug!r} != catalog slug {cat_row.get('slug')!r}")

        hw_pid = ent.get("hwPresetId")
        if hw_pid is not None:
            if not _is_nonempty_str(hw_pid) or hw_pid not in hw_roofline:
                errs.append(f"{tag}: hwPresetId {hw_pid!r} not found in taxonomy.hwRoofline")

        hw_label = ent.get("hwLabel")
        if not _is_nonempty_str(hw_label) or len(hw_label) > 48 or CTRL_CHAR_RE.search(hw_label):
            errs.append(f"{tag}: hwLabel must be non-empty string <= 48 chars without control chars")

        eng_id = ent.get("engineId")
        if not _is_nonempty_str(eng_id) or eng_id not in engines:
            errs.append(f"{tag}: engineId {eng_id!r} not found in taxonomy.engines")

        quant = ent.get("quant")
        if not _is_nonempty_str(quant) or len(quant) > 32 or CTRL_CHAR_RE.search(quant):
            errs.append(f"{tag}: quant must be non-empty string <= 32 chars without control chars")

        for nk in ("decodeTps", "prefillTps", "contextK"):
            nv = ent.get(nk)
            if nv is not None and not _is_finite_num(nv, exclusive_min=0):
                errs.append(f"{tag}: {nk} must be null or finite number > 0, got {nv!r}")

        mdate = ent.get("measuredDate")
        if not isinstance(mdate, str) or not COMMUNITY_DATE_RE.match(mdate):
            errs.append(f"{tag}: measuredDate must match YYYY-MM-DD, got {mdate!r}")
        else:
            try:
                dt.date.fromisoformat(mdate)
            except ValueError:
                errs.append(f"{tag}: measuredDate is not a valid calendar date: {mdate!r}")

        for sk in ("summaryKo", "summaryEn"):
            sv = ent.get(sk)
            if not _is_nonempty_str(sv) or len(sv) > 80 or CTRL_CHAR_RE.search(sv):
                errs.append(f"{tag}: {sk} must be non-empty string <= 80 chars without control chars")

    return errs


def _validate_arch_atlas_stdlib(atlas: dict, tax_fams: set[str]) -> list[str]:
    errs: list[str] = []
    if not isinstance(atlas, dict):
        return ["arch-atlas.json: root must be an object"]
    if atlas.get("schemaVersion") != "1.0.0":
        errs.append(f"arch-atlas.json: schemaVersion must be '1.0.0', got {atlas.get('schemaVersion')!r}")
    if not _is_nonempty_str(atlas.get("generatedAt")):
        errs.append("arch-atlas.json: generatedAt must be a non-empty string")

    papers = atlas.get("papers")
    mechs = atlas.get("mechanisms")
    fams = atlas.get("families")
    if not isinstance(papers, list) or len(papers) < 20:
        errs.append("arch-atlas.json: papers must be a list with >= 20 entries")
    if not isinstance(mechs, list) or len(mechs) < 10:
        errs.append("arch-atlas.json: mechanisms must be a list with >= 10 entries")
    if not isinstance(fams, list) or len(fams) < len(tax_fams):
        errs.append("arch-atlas.json: families must cover all taxonomy archFamilies")
    if errs:
        return errs

    assert isinstance(papers, list) and isinstance(mechs, list) and isinstance(fams, list)

    paper_ids: set[str] = set()
    for i, p in enumerate(papers):
        if not isinstance(p, dict):
            errs.append(f"arch-atlas.papers[{i}]: must be object")
            continue
        pid = p.get("id")
        if not isinstance(pid, str) or not ATLAS_ID_RE.match(pid):
            errs.append(f"arch-atlas.papers[{i}]: invalid id {pid!r}")
        elif pid in paper_ids:
            errs.append(f"arch-atlas.papers[{i}]: duplicate id {pid!r}")
        else:
            paper_ids.add(pid)
        if p.get("category") not in ATLAS_CATEGORIES:
            errs.append(f"arch-atlas.papers.{pid}: invalid category {p.get('category')!r}")
        if p.get("kind") not in ATLAS_PAPER_KINDS:
            errs.append(f"arch-atlas.papers.{pid}: invalid kind {p.get('kind')!r}")
        yr = p.get("year")
        if not _is_nonneg_int(yr, min_val=2015) or yr > 2030:
            errs.append(f"arch-atlas.papers.{pid}: invalid year {yr!r}")
        ax = p.get("arxivId")
        if ax is not None and (not isinstance(ax, str) or not ATLAS_ARXIV_RE.match(ax)):
            errs.append(f"arch-atlas.papers.{pid}: invalid arxivId {ax!r}")
        u_err = _validate_url(p.get("url", ""), ALLOWED_ATLAS_HOSTS)
        if u_err:
            errs.append(f"arch-atlas.papers.{pid}.url: {u_err}")
        if p.get("codeUrl") is not None:
            cu_err = _validate_url(p.get("codeUrl", ""), ALLOWED_ATLAS_HOSTS)
            if cu_err:
                errs.append(f"arch-atlas.papers.{pid}.codeUrl: {cu_err}")
        for sk in ("title", "shortTitle", "org", "summaryKo", "summaryEn", "keyInsightKo", "keyInsightEn"):
            if not _is_nonempty_str(p.get(sk)):
                errs.append(f"arch-atlas.papers.{pid}.{sk}: must be non-empty string")

    mech_ids: set[str] = set()
    for i, m in enumerate(mechs):
        if not isinstance(m, dict):
            errs.append(f"arch-atlas.mechanisms[{i}]: must be object")
            continue
        mid = m.get("id")
        if not isinstance(mid, str) or not ATLAS_ID_RE.match(mid):
            errs.append(f"arch-atlas.mechanisms[{i}]: invalid id {mid!r}")
        elif mid in mech_ids:
            errs.append(f"arch-atlas.mechanisms[{i}]: duplicate id {mid!r}")
        else:
            mech_ids.add(mid)
        if m.get("category") not in ATLAS_CATEGORIES:
            errs.append(f"arch-atlas.mechanisms.{mid}: invalid category")
        pids = m.get("paperIds")
        if not _is_str_list(pids, min_items=1, nonempty_items=True) or not set(pids).issubset(paper_ids):
            errs.append(f"arch-atlas.mechanisms.{mid}.paperIds: invalid or dangling refs")

    seen_fams: set[str] = set()
    for i, f in enumerate(fams):
        if not isinstance(f, dict):
            errs.append(f"arch-atlas.families[{i}]: must be object")
            continue
        fid = f.get("familyId")
        if not isinstance(fid, str) or fid not in tax_fams:
            errs.append(f"arch-atlas.families[{i}]: unknown familyId {fid!r}")
            continue
        if fid in seen_fams:
            errs.append(f"arch-atlas.families[{i}]: duplicate familyId {fid!r}")
        seen_fams.add(fid)
        if f.get("group") not in ATLAS_GROUPS:
            errs.append(f"arch-atlas.families.{fid}: invalid group {f.get('group')!r}")
        mids = f.get("mechanismIds")
        if not _is_str_list(mids, min_items=1, nonempty_items=True) or not set(mids).issubset(mech_ids):
            errs.append(f"arch-atlas.families.{fid}.mechanismIds: invalid or dangling refs")
        if "partialMechanismIds" in f:
            pmids = f.get("partialMechanismIds")
            if not _is_str_list(pmids, nonempty_items=True) or (isinstance(mids, list) and not set(pmids).issubset(set(mids))):
                errs.append(f"arch-atlas.families.{fid}.partialMechanismIds: invalid or not subset of mechanismIds")
        pids = f.get("paperIds")
        if not _is_str_list(pids, min_items=1, nonempty_items=True) or not set(pids).issubset(paper_ids):
            errs.append(f"arch-atlas.families.{fid}.paperIds: invalid or dangling refs")
        rel = f.get("relatedFamilyIds")
        if not _is_str_list(rel, nonempty_items=True) or not set(rel).issubset(tax_fams) or fid in (rel or []):
            errs.append(f"arch-atlas.families.{fid}.relatedFamilyIds: invalid or self-referencing")
        diag = f.get("diagram")
        if not isinstance(diag, dict) or not isinstance(diag.get("nodes"), list) or not isinstance(diag.get("edges"), list):
            errs.append(f"arch-atlas.families.{fid}.diagram: invalid diagram structure")
            continue
        nids: set[str] = set()
        for n in diag["nodes"]:
            if not isinstance(n, dict) or not isinstance(n.get("id"), str) or n.get("kind") not in ATLAS_NODE_KINDS:
                errs.append(f"arch-atlas.families.{fid}.diagram: invalid node")
                continue
            if n["id"] in nids:
                errs.append(f"arch-atlas.families.{fid}.diagram: duplicate node {n['id']!r}")
            nids.add(n["id"])
            if n.get("mechanismId") and n["mechanismId"] not in mech_ids:
                errs.append(f"arch-atlas.families.{fid}.{n['id']}: dangling mechanismId {n['mechanismId']!r}")
            for npid in n.get("paperIds") or []:
                if npid not in paper_ids:
                    errs.append(f"arch-atlas.families.{fid}.{n['id']}: dangling paperId {npid!r}")
        for e in diag["edges"]:
            if not isinstance(e, dict) or e.get("from") not in nids or e.get("to") not in nids:
                errs.append(f"arch-atlas.families.{fid}.diagram: dangling edge {e!r}")

    missing_fams = sorted(tax_fams - seen_fams)
    if missing_fams:
        errs.append(f"arch-atlas.json: missing taxonomy families {missing_fams}")

    return errs


def _run_jsonschema_if_available(
    cat: dict, tax: dict, cb: dict | None = None, atlas: dict | None = None
) -> list[str]:
    try:
        from jsonschema import Draft202012Validator  # type: ignore
    except ImportError:
        return []
    errs: list[str] = []
    targets: list[tuple[str, dict]] = [("catalog.schema.json", cat), ("taxonomy.schema.json", tax)]
    if cb is not None:
        targets.append(("community-benchmarks.schema.json", cb))
    if atlas is not None:
        targets.append(("arch-atlas.schema.json", atlas))
    for name, data in targets:
        sp = SCHEMAS_DIR / name
        if not sp.exists():
            errs.append(f"schema missing: {sp.name}")
            continue
        schema = json.loads(sp.read_text(encoding="utf-8"))
        Draft202012Validator.check_schema(schema)
        for err in Draft202012Validator(schema).iter_errors(data):
            loc = "/".join(str(p) for p in err.path) or "<root>"
            errs.append(f"{name}@{loc}: {err.message}")
            if len(errs) >= 20:
                return errs
    return errs


def build_derived_artifacts() -> int:
    source_paths = [
        OUT_DATA / "catalog.json",
        OUT_DATA / "taxonomy.json",
        OUT_DATA / "catalog-index.json",
        OUT_DATA / "community-benchmarks.json",
        OUT_DATA / "arch-atlas.json",
        OUT_DATA / "xray-index.json",
        OUT_DATA / "xray-summary.jsonl",
        *(OUT_DATA / "sheets" / f"{k}.json" for k in REQUIRED_SHEETS),
        *(SCHEMAS_DIR / name for name in SYNC_SCHEMAS),
        REPO_ROOT / "LICENSE",
    ]
    missing = [str(p.relative_to(REPO_ROOT)) for p in source_paths if not p.exists()]
    if missing:
        print(f"ERROR: missing source files for --build-derived: {missing}", file=sys.stderr)
        return 1

    _, cat = load_json_strict(OUT_DATA / "catalog.json")
    _, tax = load_json_strict(OUT_DATA / "taxonomy.json")
    _, cb = load_json_strict(OUT_DATA / "community-benchmarks.json")
    _, atlas = load_json_strict(OUT_DATA / "arch-atlas.json")
    _, xray = load_json_strict(OUT_DATA / "xray-index.json")
    assert isinstance(cat, dict) and isinstance(tax, dict) and isinstance(cb, dict) and isinstance(atlas, dict) and isinstance(xray, dict)

    # 1) Generate llms.txt & public/llms.txt (byte-identical, < 2 KB, UTF-8 LF)
    llms_txt = render_llms_txt(cat, tax, cb, atlas, xray)
    llms_bytes = llms_txt.encode("utf-8")
    if len(llms_bytes) >= MAX_LLMS_TXT_BYTES:
        print(f"ERROR: llms.txt exceeds {MAX_LLMS_TXT_BYTES} bytes ({len(llms_bytes)} bytes)", file=sys.stderr)
        return 1
    leaks = validate_leaks("llms.txt", llms_txt)
    if leaks:
        for e in leaks:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1
    (REPO_ROOT / "llms.txt").write_bytes(llms_bytes)
    (OUT_PUBLIC / "llms.txt").write_bytes(llms_bytes)

    # 2) Generate public/data/llms-catalog.jsonl (434 compact JSON lines, UTF-8 LF)
    jsonl_text = render_llms_catalog_jsonl(cat)
    leaks = validate_leaks("public/data/llms-catalog.jsonl", jsonl_text)
    if leaks:
        for e in leaks:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1
    jsonl_path = OUT_DATA / "llms-catalog.jsonl"
    jsonl_bytes = jsonl_text.encode("utf-8")
    jsonl_path.write_bytes(jsonl_bytes)

    # 2b) Build offline structure-neighbors.v1.json (strictly separated verifiedLineage vs measuredSimilarity)
    sg_mod = _load_structure_graph_module()
    sg_mod.build_and_write(OUT_DATA / "structure-neighbors.v1.json")

    # 2c) Generate LLM Online DB incremental delta & compact lookup indices
    delta_doc, lookup_doc = build_llms_delta_and_lookup(cat, cb, atlas, xray)
    for fname, obj in (("llms-delta.json", delta_doc), ("llms-lookup.json", lookup_doc)):
        txt = json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n"
        leaks = validate_leaks(f"public/data/{fname}", txt)
        if leaks:
            for e in leaks:
                print(f"ERROR: {e}", file=sys.stderr)
            return 1
        (OUT_DATA / fname).write_bytes(txt.encode("utf-8"))

    # 3) Sync public/schemas/*.schema.json and public/LICENSE.txt
    PUBLIC_SCHEMAS_DIR.mkdir(parents=True, exist_ok=True)
    for name in SYNC_SCHEMAS:
        shutil.copyfile(SCHEMAS_DIR / name, PUBLIC_SCHEMAS_DIR / name)
    shutil.copyfile(REPO_ROOT / "LICENSE", OUT_PUBLIC / "LICENSE.txt")

    # 4) Rebuild public/data/manifest.json deterministically from current public files
    files_meta: dict[str, dict[str, object]] = {}
    gzip_targets = [
        "data/catalog.json",
        "data/catalog-index.json",
        "data/taxonomy.json",
        "data/community-benchmarks.json",
        "data/arch-atlas.json",
        "data/xray-index.json",
        "data/xray-summary.jsonl",
        "data/llms-catalog.jsonl",
        "data/llms-delta.json",
        "data/llms-lookup.json",
        "data/structure-neighbors.v1.json",
        *(f"data/sheets/{k}.json" for k in REQUIRED_SHEETS),
    ]
    for rel in gzip_targets:
        files_meta[rel] = _file_meta((OUT_PUBLIC / rel).read_bytes(), include_gzip=True)

    xlsx_name = cat.get("xlsxName")
    if isinstance(xlsx_name, str) and (OUT_PUBLIC / xlsx_name).exists():
        files_meta[xlsx_name] = _file_meta((OUT_PUBLIC / xlsx_name).read_bytes(), include_gzip=False)

    plain_targets = [
        "llms.txt",
        *(f"schemas/{name}" for name in SYNC_SCHEMAS),
        "LICENSE.txt",
    ]
    for rel in plain_targets:
        files_meta[rel] = _file_meta((OUT_PUBLIC / rel).read_bytes(), include_gzip=False)

    # Include exact byte size & sha256_12 for EVERY dissected public/data/xray/*.json in manifest.json!
    xray_dir = OUT_DATA / "xray"
    if xray_dir.exists():
        for xfp in sorted(xray_dir.glob("*.json")):
            rel = f"data/xray/{xfp.name}"
            files_meta[rel] = _file_meta(xfp.read_bytes(), include_gzip=False)

    manifest = {
        "schemaVersion": "3.0.0",
        "generatedAt": cat.get("generatedAt", ""),
        "stats": cat["stats"],
        "taxonomyCounts": {
            "engines": len(tax["engines"]),
            "specDecoders": len(tax["specDecoders"]),
            "attentionKernels": len(tax["attentionKernels"]),
            "archFamilies": len(tax["archFamilies"]),
            "roadmapTracks": len(tax["roadmap"]),
            "hwRoofline": len(tax["hwRoofline"]),
        },
        "files": files_meta,
    }
    write_json(OUT_DATA / "manifest.json", manifest)

    print(
        f"DERIVED OK: llms.txt ({len(llms_bytes)} B) · llms-catalog.jsonl "
        f"({len(jsonl_bytes):,} B, {len(jsonl_text.splitlines())} rows) · "
        f"schemas & LICENSE synced · manifest updated"
    )
    return validate_existing()


XRAY_SHARED_FIELDS = (
    "id",
    "slug",
    "model",
    "repoId",
    "repoUrl",
    "cat",
    "archFamily",
    "modelType",
    "architectures",
    "isMoe",
    "isVlm",
    "hasAudio",
    "isHelper",
    "isComplete",
    "directTensors",
    "propagatedTensors",
    "unprobedTensors",
    "unprobedByRole",
    "shardOverflowCount",
    "configuredLayers",
    "routerSlots",
    "paramsB",
    "activeB",
    "origGb",
    "prec",
    "lic",
    "released",
    "status",
    "statusNote",
    "commitSha",
    "probedAt",
    "headerCoverage",
    "totalShards",
    "probedShards",
    "totalTensors",
    "totalBytes",
    "repoSafetensorsBytes",
    "byteBalancePct",
    "numLayers",
    "denseLayers",
    "moeLayers",
    "mtpLayers",
    "hiddenSize",
    "vocabSize",
    "tieWordEmbeddings",
    "numExperts",
    "numActiveExperts",
    "numSharedExperts",
    "firstKDense",
    "expertLayout",
    "mixerKinds",
    "quantProfile",
    "roleBytes",
    "scaleBytes",
    "detailPath",
)

ISO_TS_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$")


def _is_valid_iso_ts(val: object) -> bool:
    if not isinstance(val, str) or not ISO_TS_RE.match(val):
        return False
    try:
        dt.datetime.fromisoformat(val.replace("Z", "+00:00"))
        return True
    except ValueError:
        return False


def _strict_json_eq(a: object, b: object) -> bool:
    """Strict equality that distinguishes bool vs int, None vs missing, and recurses lists/dicts."""
    if isinstance(a, bool) or isinstance(b, bool):
        return type(a) is type(b) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return type(a) is type(b) and a == b
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_strict_json_eq(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return set(a.keys()) == set(b.keys()) and all(_strict_json_eq(a[k], b[k]) for k in a)
    return type(a) is type(b) and a == b


def _extract_catalog_repo_id(row: dict) -> str | None:
    url = str(row.get("link_url") or "")
    m = re.match(r"^https://huggingface\.co/([^/\s]+/[^/\s?#]+)", url)
    if m:
        return m.group(1)
    txt = str(row.get("link_txt") or "").strip()
    if re.match(r"^[^/\s]+/[^/\s]+$", txt):
        return txt
    return None


XRAY_LAYER_ROLE_KEYS = (
    "attn",
    "linear_mixer",
    "router",
    "shared_expert",
    "routed_expert",
    "dense_ffn",
    "memory_table",
    "norm",
    "other",
)

XRAY_LLM_TARGET_CATS = {
    "공식 LLM",
    "초대형 MoE (T1)",
    "초대형 MoE (T2)",
    "확산 LLM",
    "수학/과학",
}

XRAY_EXCLUDED_CATS = {"RAG"}
XRAY_EXCLUDED_ROLES = {
    "rag",
    "rag_embed",
    "rag_rerank",
}

SAFETENSORS_DTYPE_BITS: dict[str, int] = {
    "BOOL": 8,
    "U8": 8,
    "I8": 8,
    "F8_E4M3": 8,
    "F8_E5M2": 8,
    "F8_E8M0": 8,
    "F4": 4,
    "U4": 4,
    "I4": 4,
    "U16": 16,
    "I16": 16,
    "F16": 16,
    "BF16": 16,
    "U32": 32,
    "I32": 32,
    "F32": 32,
    "U64": 64,
    "I64": 64,
    "F64": 64,
    "C64": 64,
}


def _select_expected_xray_targets(catalog_obj: dict) -> list[dict]:
    s1 = None
    for s in catalog_obj.get("sheets") or []:
        if isinstance(s, dict) and s.get("key") == "s1":
            s1 = s.get("rows") or []
            break
    if not s1:
        return []
    targets: list[dict] = []
    seen: set[str] = set()
    for r in s1:
        if not isinstance(r, dict):
            continue
        inf = r.get("inf") or {}
        role = str(inf.get("role") or "").strip().lower()
        cat = str(r.get("cat") or "").strip()
        if cat in XRAY_EXCLUDED_CATS or role in XRAY_EXCLUDED_ROLES or role.startswith("rag_"):
            continue
        if bool(inf.get("is_moe")) or cat in XRAY_LLM_TARGET_CATS:
            rid = str(r.get("id") or "")
            if rid and rid not in seen:
                seen.add(rid)
                targets.append(r)
    return targets


def _expected_dominant_quant(qbytes: dict[str, int]) -> str:
    if not qbytes:
        return "UNKNOWN"
    tot = sum(qbytes.values())
    if tot <= 0:
        return "UNKNOWN"
    top_q, top_b = max(qbytes.items(), key=lambda kv: kv[1])
    return top_q if (top_b / tot) >= 0.88 else "MIXED"


def _is_valid_raw_dtype_quant_pair(raw_dtype: object, quant: object, tensor_kind: object) -> bool:
    if not isinstance(raw_dtype, str) or not isinstance(quant, str):
        return False
    if raw_dtype == "UNPROBED":
        return quant == "UNPROBED"
    if raw_dtype not in SAFETENSORS_DTYPE_BITS:
        return False
    if tensor_kind != "weight":
        return quant == raw_dtype
    if raw_dtype in ("F8_E4M3", "F8_E5M2"):
        return quant in ("FP8", "MXFP8")
    if raw_dtype == "I8":
        return quant in ("INT8", "FP4", "MXFP4")
    if raw_dtype == "U8":
        return quant in ("U8", "TERNARY_1.58", "MXFP4", "FP4", "INT4")
    if raw_dtype == "I32":
        return quant in ("I32", "INT4")
    return quant == raw_dtype


def _is_valid_header_source(hsrc: object, layer_idx: int, valid_layer_indices: set[int]) -> bool:
    if not isinstance(hsrc, str):
        return False
    if hsrc in ("probed", "unprobed", "partial_direct", "partial_probed", "partial_propagated", "propagated", "propagated_multi"):
        return True
    m = re.match(r"^propagated_from_L(\d+)$", hsrc)
    if not m:
        return False
    src_idx = int(m.group(1))
    return src_idx in valid_layer_indices and src_idx != layer_idx


def _expected_group_bytes_per_tensor(raw_dtype: object, shape: object) -> int | None:
    if not isinstance(raw_dtype, str) or raw_dtype not in SAFETENSORS_DTYPE_BITS:
        return None
    if not isinstance(shape, list) or not all(isinstance(d, int) and not isinstance(d, bool) and d >= 0 for d in shape):
        return None
    bits = SAFETENSORS_DTYPE_BITS[raw_dtype]
    numel = math.prod(shape) if shape else 1
    return (numel * bits + 7) // 8 if bits < 8 else numel * (bits // 8)


def validate_xray_bundle(
    *,
    cat_by_slug: dict[str, dict],
    xray_idx_obj: object,
    xray_jsonl_text: str,
    detail_by_slug: dict[str, object],
    catalog_obj: dict | None = None,
    taxonomy_obj: dict | None = None,
    xschema: dict | None = None,
    leak_scanner=None,
) -> list[str]:
    """Strict cross-file X-Ray integrity validator (catalog parity, index<->detail<->JSONL parity, strict types & independent group recomputation)."""
    errors: list[str] = []
    if not isinstance(xray_idx_obj, dict):
        return ["xray-index.json: root must be an object"]

    if not _is_valid_iso_ts(xray_idx_obj.get("generatedAt")):
        errors.append(f"xray-index.json: invalid ISO-8601 generatedAt ({xray_idx_obj.get('generatedAt')!r})")

    try:
        from jsonschema import Draft202012Validator as _XrayValidator
    except Exception:
        _XrayValidator = None
    if _XrayValidator is not None and isinstance(xschema, dict):
        for xerr in _XrayValidator(xschema).iter_errors(xray_idx_obj):
            loc = "/".join(str(p) for p in xerr.path) or "<root>"
            errors.append(f"xray-index.json@{loc}: {xerr.message}")
            if len(errors) >= 30:
                break

    xj_by_slug: dict[str, dict[str, object]] = {}
    xj_slugs: list[str] = []
    try:
        xj_lines = [ln for ln in xray_jsonl_text.splitlines() if ln.strip()]
        for li, ln in enumerate(xj_lines, start=1):
            rec = json.loads(ln, object_pairs_hook=_no_dup_object_pairs_hook, parse_constant=_reject_json_constant)
            if not isinstance(rec, dict) or not _is_nonempty_str(rec.get("slug")):
                errors.append(f"xray-summary.jsonl line {li}: invalid object")
                break
            sl = str(rec["slug"])
            if sl in xj_by_slug:
                errors.append(f"xray-summary.jsonl line {li}: duplicate slug {sl}")
            xj_slugs.append(sl)
            xj_by_slug[sl] = rec
            if leak_scanner is not None:
                errors.extend(leak_scanner(f"xray-summary.jsonl:{li}", rec))
    except Exception as exc:
        errors.append(f"xray-summary.jsonl parse error: {exc}")

    raw_models = xray_idx_obj.get("models")
    if not isinstance(raw_models, list):
        errors.append("xray-index.json: models must be an array")
        return errors
    all_xray_models = [m for m in raw_models if isinstance(m, dict)]
    if len(all_xray_models) != len(raw_models):
        errors.append("xray-index.json: non-object item in models")

    all_xray_slugs = [str(m.get("slug") or "") for m in all_xray_models]
    if len(all_xray_slugs) != len(set(all_xray_slugs)):
        errors.append("xray-index.json: duplicate model slugs detected")
    all_xray_ids = [str(m.get("id") or "") for m in all_xray_models]
    if len(all_xray_ids) != len(set(all_xray_ids)):
        errors.append("xray-index.json: duplicate model ids detected")

    # Bidirectional catalog target set parity (rejects dropping skipped/gated rows from xray-index!)
    if isinstance(catalog_obj, dict):
        expected_targets = _select_expected_xray_targets(catalog_obj)
        exp_target_slugs = {str(r.get("slug") or "") for r in expected_targets}
        obs_target_slugs = set(all_xray_slugs)
        if obs_target_slugs != exp_target_slugs:
            errors.append(
                f"xray-index.json: target set mismatch with catalog selection "
                f"(missing={sorted(exp_target_slugs - obs_target_slugs)[:5]}, extra={sorted(obs_target_slugs - exp_target_slugs)[:5]})"
            )

    # Catalog id <-> slug <-> repoId + source-copied fields 1:1 parity across ALL targeted models
    for m in all_xray_models:
        sl = str(m.get("slug") or "")
        cat_row = cat_by_slug.get(sl)
        if not cat_row:
            errors.append(f"xray-index.json[{sl}]: slug not found in catalog.json")
            continue
        if m.get("id") != cat_row.get("id"):
            errors.append(f"xray-index.json[{sl}]: id {m.get('id')!r} != catalog id {cat_row.get('id')!r}")
        if m.get("model") != cat_row.get("model"):
            errors.append(f"xray-index.json[{sl}]: model {m.get('model')!r} != catalog model {cat_row.get('model')!r}")
        if m.get("lic") != str(cat_row.get("lic") or ""):
            errors.append(f"xray-index.json[{sl}]: lic {m.get('lic')!r} != catalog lic {str(cat_row.get('lic') or '')!r}")
        exp_rel = cat_row.get("released") if isinstance(cat_row.get("released"), str) and cat_row.get("released").strip() else None
        if "released" not in m or m.get("released") != exp_rel:
            errors.append(f"xray-index.json[{sl}]: released {m.get('released')!r} != catalog released {exp_rel!r}")
        elif m.get("released") is not None and not _is_valid_released_date(m.get("released")):
            errors.append(f"xray-index.json[{sl}]: invalid released date {m.get('released')!r}")
        if m.get("cat") != (cat_row.get("cat") or ""):
            errors.append(f"xray-index.json[{sl}]: cat {m.get('cat')!r} != catalog cat {(cat_row.get('cat') or '')!r}")
        if m.get("prec") != str(cat_row.get("prec") or ""):
            errors.append(f"xray-index.json[{sl}]: prec {m.get('prec')!r} != catalog prec {str(cat_row.get('prec') or '')!r}")
        exp_orig_gb = float(cat_row.get("orig_gb") or 0.0)
        if not _is_finite_num(m.get("origGb"), min_val=0) or abs(float(m.get("origGb")) - exp_orig_gb) > 1e-6:
            errors.append(f"xray-index.json[{sl}]: origGb {m.get('origGb')!r} != catalog orig_gb {exp_orig_gb!r}")
        cat_inf = cat_row.get("inf") if isinstance(cat_row.get("inf"), dict) else {}
        for xk, ck in (("paramsB", "params_b"), ("activeB", "active_b")):
            raw_v = cat_inf.get(ck)
            mv = m.get(xk)
            if raw_v in (None, 0, 0.0):
                if mv is not None and (not _is_finite_num(mv, min_val=0) or abs(float(mv)) > 1e-6):
                    errors.append(f"xray-index.json[{sl}]: {xk} {mv!r} != catalog inf.{ck} {raw_v!r}")
            else:
                exp_num = float(raw_v)
                if not _is_finite_num(mv, min_val=0) or abs(float(mv) - exp_num) > 1e-6:
                    errors.append(f"xray-index.json[{sl}]: {xk} {mv!r} != catalog inf.{ck} {exp_num!r}")
        exp_arch_fam = (cat_row.get("arch") or {}).get("family") if isinstance(cat_row.get("arch"), dict) else None
        if m.get("archFamily") != exp_arch_fam:
            errors.append(f"xray-index.json[{sl}]: archFamily {m.get('archFamily')!r} != catalog arch.family {exp_arch_fam!r}")
        exp_repo = _extract_catalog_repo_id(cat_row)
        if exp_repo and m.get("repoId") != exp_repo:
            errors.append(f"xray-index.json[{sl}]: repoId {m.get('repoId')!r} != catalog repoId {exp_repo!r}")
        if exp_repo and m.get("repoUrl") != f"https://huggingface.co/{exp_repo}":
            errors.append(f"xray-index.json[{sl}]: repoUrl {m.get('repoUrl')!r} != expected https://huggingface.co/{exp_repo}")
        if m.get("probedAt") is not None and not _is_valid_iso_ts(m.get("probedAt")):
            errors.append(f"xray-index.json[{sl}]: invalid ISO-8601 probedAt ({m.get('probedAt')!r})")
        if m.get("status") == "ok" and not _is_nonempty_str(m.get("commitSha")):
            errors.append(f"xray-index.json[{sl}]: commitSha must be non-empty when status=ok")

    ok_xray = [m for m in all_xray_models if m.get("status") == "ok"]
    mtp_capable_families: set[str] = set()
    if isinstance(taxonomy_obj, dict) and isinstance(taxonomy_obj.get("archFamilies"), dict):
        for _fid, _fobj in taxonomy_obj["archFamilies"].items():
            if isinstance(_fobj, dict) and isinstance(_fobj.get("specSupport"), list) and "mtp" in _fobj["specSupport"]:
                mtp_capable_families.add(str(_fid))
    for xm in ok_xray:
        if xm.get("isHelper") is True:
            continue
        sl_m = str(xm.get("slug") or "")
        crow_m = cat_by_slug.get(sl_m)
        if not isinstance(crow_m, dict):
            continue
        cinf_m = crow_m.get("inf") if isinstance(crow_m.get("inf"), dict) else {}
        cfam_m = (crow_m.get("arch") or {}).get("family") if isinstance(crow_m.get("arch"), dict) else None
        mtp_cnt = xm.get("mtpLayers")
        has_mtp_val = cinf_m.get("has_mtp")
        if mtp_cnt == 0 and isinstance(cfam_m, str) and cfam_m in mtp_capable_families and has_mtp_val is not False:
            errors.append(
                f"catalog.json[{crow_m.get('id')}/{sl_m}]: X-Ray confirms mtpLayers=0 in MTP-capable family "
                f"{cfam_m!r}, so inf.has_mtp must be false (got {has_mtp_val!r})"
            )
        elif isinstance(mtp_cnt, int) and not isinstance(mtp_cnt, bool) and mtp_cnt > 0 and has_mtp_val is False:
            errors.append(
                f"catalog.json[{crow_m.get('id')}/{sl_m}]: X-Ray confirms mtpLayers={mtp_cnt} > 0, "
                f"contradicting inf.has_mtp=False"
            )
        # Cross-check catalog inf.is_moe against X-Ray observed moeLayers > 0 (both standard Python and python3 -S)
        cat_is_moe = cinf_m.get("is_moe")
        moe_layers_cnt = xm.get("moeLayers")
        if isinstance(moe_layers_cnt, int) and not isinstance(moe_layers_cnt, bool):
            xray_has_moe = moe_layers_cnt > 0
            if not isinstance(cat_is_moe, bool):
                if xray_has_moe:
                    errors.append(
                        f"catalog.json[{crow_m.get('id')}/{sl_m}]: missing/non-bool inf.is_moe={cat_is_moe!r} "
                        f"while X-Ray confirms moeLayers={moe_layers_cnt} > 0"
                    )
            elif cat_is_moe != xray_has_moe:
                errors.append(
                    f"catalog.json[{crow_m.get('id')}/{sl_m}]: inf.is_moe={cat_is_moe} contradicts X-Ray moeLayers={moe_layers_cnt}"
                )
    xstats = xray_idx_obj.get("stats") or {}
    if not isinstance(xstats, dict):
        errors.append("xray-index.json: stats must be an object")
    else:
        exp_stats = {
            "totalTargeted": len(all_xray_models),
            "dissected": len(ok_xray),
            "moeCount": sum(1 for m in ok_xray if m.get("isMoe") is True),
            "denseCount": sum(1 for m in ok_xray if m.get("isMoe") is False),
            "skippedCount": len(all_xray_models) - len(ok_xray),
            "allShardsCount": sum(1 for m in ok_xray if m.get("headerCoverage") == "all_shards"),
            "repShardsCount": sum(1 for m in ok_xray if m.get("headerCoverage") == "representative_shards"),
            "configOnlyCount": sum(1 for m in all_xray_models if m.get("headerCoverage") == "config_only"),
        }
        for sk, sv in exp_stats.items():
            if not _strict_json_eq(xstats.get(sk), sv):
                errors.append(f"xray-index.json: stats.{sk} mismatch ({xstats.get(sk)!r} != {sv!r})")

    ok_slug_set = {str(m["slug"]) for m in ok_xray}
    if not ok_xray:
        errors.append("xray-index.json: zero dissected models")
    if len(xj_slugs) != len(ok_slug_set) or set(xj_slugs) != ok_slug_set:
        errors.append(f"xray-summary.jsonl slugs count/set mismatch with dissected xray-index models ({len(xj_slugs)} vs {len(ok_slug_set)})")
    disk_slug_set = set(detail_by_slug.keys())
    if disk_slug_set != ok_slug_set:
        errors.append(f"public/data/xray/*.json mismatch with ok slugs: extra={sorted(disk_slug_set - ok_slug_set)[:5]} missing={sorted(ok_slug_set - disk_slug_set)[:5]}")

    for xm in ok_xray:
        sl = str(xm.get("slug"))
        jrec = xj_by_slug.get(sl)
        if isinstance(jrec, dict):
            tot_b_x = max(1, int(xm.get("totalBytes") or 0))
            rb_x = xm.get("roleBytes") or {}
            exp_core = round(tot_b_x / 1e9, 2) if xm.get("isHelper") else round(
                (tot_b_x - int(rb_x.get("routed_expert") or 0) - int(rb_x.get("memory_table") or 0) - int(rb_x.get("vision") or 0) - int(rb_x.get("audio") or 0) - int(rb_x.get("mtp") or 0)) / 1e9,
                2,
            )
            exp_prun = 0.0 if xm.get("isHelper") else round(
                (int(rb_x.get("vision") or 0) + int(rb_x.get("audio") or 0) + int(rb_x.get("mtp") or 0)) / 1e9,
                2,
            )
            acc_routed_pct = round((int(rb_x.get("routed_expert") or 0) / tot_b_x) * 100.0, 1)
            has_prop_x = int(xm.get("propagatedTensors") or 0) > 0
            is_all_shards_direct_x = (
                not has_prop_x
                and xm.get("isComplete") is True
                and xm.get("headerCoverage") == "all_shards"
            )
            if xm.get("isComplete") is True:
                acc_basis_x = "all_shards_direct" if is_all_shards_direct_x else "rep_shards_propagated_complete"
            else:
                acc_basis_x = "rep_shards_propagated_partial" if has_prop_x else "direct_partial"
            expected_j_fields = {
                "id": xm.get("id"),
                "slug": sl,
                "model": xm.get("model"),
                "repoId": xm.get("repoId"),
                "upstreamLicense": xm.get("lic"),
                "released": xm.get("released"),
                "archFamily": xm.get("archFamily"),
                "isMoe": xm.get("isMoe"),
                "isHelper": xm.get("isHelper"),
                "isComplete": xm.get("isComplete"),
                "directTensors": xm.get("directTensors"),
                "propagatedTensors": xm.get("propagatedTensors"),
                "unprobedTensors": xm.get("unprobedTensors"),
                "unprobedByRole": xm.get("unprobedByRole"),
                "byteBalancePct": xm.get("byteBalancePct"),
                "accountingBasis": acc_basis_x,
                "layers": xm.get("numLayers"),
                "denseLayers": xm.get("denseLayers"),
                "moeLayers": xm.get("moeLayers"),
                "mtpLayers": xm.get("mtpLayers"),
                "experts": xm.get("numExperts"),
                "activeExperts": xm.get("numActiveExperts"),
                "sharedExperts": xm.get("numSharedExperts"),
                "expertLayout": xm.get("expertLayout"),
                "mixers": xm.get("mixerKinds"),
                "primaryQuant": (xm.get("quantProfile") or {}).get("primary"),
                "mixedPrecision": (xm.get("quantProfile") or {}).get("isMixedPrecision"),
                "dtypes": (xm.get("quantProfile") or {}).get("dtypes"),
                "totalGb": round(int(xm.get("totalBytes") or 0) / 1e9, 2),
                "routedExpertPct": acc_routed_pct if xm.get("isComplete") is True else None,
                "accountedRoutedExpertPct": acc_routed_pct,
                "measuredRoutedExpertPct": acc_routed_pct if is_all_shards_direct_x else None,
                "memoryTableGb": round(int(rb_x.get("memory_table") or 0) / 1e9, 2),
                "coreNonExpertGb": exp_core,
                "prunableAuxGb": exp_prun,
                "headerCoverage": xm.get("headerCoverage"),
                "detailUrl": f"{PAGES_BASE}/data/xray/{sl}.json",
            }
            missing_jk = sorted(set(expected_j_fields.keys()) - set(jrec.keys()))
            extra_jk = sorted(set(jrec.keys()) - set(expected_j_fields.keys()))
            if missing_jk or extra_jk:
                errors.append(f"xray-summary.jsonl[{sl}]: key set mismatch (missing={missing_jk}, extra={extra_jk})")
            else:
                for jk, jv in expected_j_fields.items():
                    if not _strict_json_eq(jrec[jk], jv):
                        errors.append(f"xray-summary.jsonl[{sl}].{jk}: {jrec[jk]!r} ({type(jrec[jk]).__name__}) != {jv!r} ({type(jv).__name__})")
                        break

        if sl not in detail_by_slug:
            continue
        xobj = detail_by_slug[sl]
        fname = f"{sl}.json"
        if not isinstance(xobj, dict):
            errors.append(f"{fname}: detail JSON root must be an object, got {type(xobj).__name__}")
            continue
        if not _is_valid_iso_ts(xobj.get("generatedAt")):
            errors.append(f"{fname}: invalid ISO-8601 generatedAt ({xobj.get('generatedAt')!r})")
        if not _is_nonempty_str(xobj.get("commitSha")):
            errors.append(f"{fname}: commitSha must be non-empty")

        # Strict index <-> detail parity on ALL shared fields (including roleBytes, numLayers, unprobedByRole, etc.)
        for sk in XRAY_SHARED_FIELDS:
            if sk not in xobj or sk not in xm or not _strict_json_eq(xobj.get(sk), xm.get(sk)):
                errors.append(f"{fname}.{sk}: mismatch with xray-index.json ({xobj.get(sk)!r} != {xm.get(sk)!r})")
                break

        rb_obj = xobj.get("roleBytes")
        rp_obj = xobj.get("roleParams")
        if not isinstance(rb_obj, dict) or not isinstance(rp_obj, dict) or not rp_obj:
            errors.append(f"{fname}: roleBytes and roleParams must be non-empty objects")
            continue
        unp_by_role = xobj.get("unprobedByRole") if isinstance(xobj.get("unprobedByRole"), dict) else {}
        exp_is_vlm = int(rb_obj.get("vision") or 0) > 0 or int(unp_by_role.get("vision") or 0) > 0
        if xobj.get("isVlm") is not exp_is_vlm:
            errors.append(f"{fname}: isVlm ({xobj.get('isVlm')!r}) != real vision presence ({exp_is_vlm!r})")
        exp_is_moe = int(xobj.get("moeLayers") or 0) > 0
        if xobj.get("isMoe") is not exp_is_moe:
            errors.append(f"{fname}: isMoe ({xobj.get('isMoe')!r}) != (moeLayers > 0) ({exp_is_moe!r})")
        if not exp_is_moe:
            if xobj.get("expertLayout") != "none":
                errors.append(f"{fname}: isMoe=False requires expertLayout='none', got {xobj.get('expertLayout')!r}")
            for mf in ("numExperts", "numActiveExperts", "numSharedExperts", "firstKDense", "routerSlots"):
                if xobj.get(mf) is not None:
                    errors.append(f"{fname}: isMoe=False requires {mf}=None, got {xobj.get(mf)!r}")
        rb_sum = sum(int(v or 0) for v in rb_obj.values())
        if rb_sum != int(xobj.get("totalBytes") or 0):
            errors.append(f"{fname}: roleBytes sum {rb_sum} != totalBytes {xobj.get('totalBytes')}")
        rp_sum = sum(int(v or 0) for v in rp_obj.values())
        if rp_sum != int(xobj.get("totalParamsExtracted") or 0):
            errors.append(f"{fname}: roleParams sum {rp_sum} != totalParamsExtracted {xobj.get('totalParamsExtracted')}")

        layers_list = xobj.get("layers")
        aux_list = xobj.get("auxBlocks")
        mtp_list = xobj.get("mtpBlocks")
        profs = xobj.get("layerProfiles")
        if not (isinstance(layers_list, list) and isinstance(aux_list, list) and isinstance(mtp_list, list) and isinstance(profs, dict)):
            errors.append(f"{fname}: layers/auxBlocks/mtpBlocks/layerProfiles invalid types")
            continue

        if len(layers_list) != xobj.get("numLayers"):
            errors.append(f"{fname}: len(layers)={len(layers_list)} != numLayers={xobj.get('numLayers')}")
        if len(mtp_list) != xobj.get("mtpLayers"):
            errors.append(f"{fname}: len(mtpBlocks)={len(mtp_list)} != mtpLayers={xobj.get('mtpLayers')}")
        ffn_counts = {"dense": 0, "moe": 0, "none": 0}
        invalid_ffn = False
        for li_idx, lay_item in enumerate(layers_list):
            fk = lay_item.get("ffnKind") if isinstance(lay_item, dict) else None
            if not isinstance(fk, str) or fk not in ffn_counts:
                errors.append(f"{fname}: layers[{li_idx}].ffnKind invalid or missing ({fk!r})")
                invalid_ffn = True
                break
            ffn_counts[fk] += 1
        if not invalid_ffn:
            if ffn_counts["dense"] != xobj.get("denseLayers"):
                errors.append(f"{fname}: denseLayers mismatch with layers ({ffn_counts['dense']} != {xobj.get('denseLayers')})")
            if ffn_counts["moe"] != xobj.get("moeLayers"):
                errors.append(f"{fname}: moeLayers mismatch with layers ({ffn_counts['moe']} != {xobj.get('moeLayers')})")
            if ffn_counts["dense"] + ffn_counts["moe"] + ffn_counts["none"] != len(layers_list):
                errors.append(f"{fname}: layer ffnKind sum mismatch with len(layers)")

        re_role_bytes: dict[str, int] = {k: 0 for k in rb_obj}
        re_role_params: dict[str, int] = {k: 0 for k in rp_obj}
        re_unprobed_by_role: dict[str, int] = {}
        re_quant_bytes: dict[str, int] = {}
        re_all_dtypes: set[str] = set()
        re_router_dtypes: set[str] = set()
        re_expert_dtypes: set[str] = set()
        re_attn_dtypes: set[str] = set()
        re_total_tensors = 0
        re_unprobed_tensors = 0
        re_scale_bytes = 0
        probed_layer_tensors_min = 0
        prop_only_layer_tensors_min = 0
        valid_layer_indices = {
            lay.get("index")
            for lay in layers_list
            if isinstance(lay, dict) and _is_nonneg_int(lay.get("index"), min_val=0)
        }
        grp_err = False

        prev_lidx = -1
        for lay in layers_list:
            if not isinstance(lay, dict):
                errors.append(f"{fname}: non-object layer entry")
                grp_err = True
                break
            lidx_val = lay.get("index")
            if not _is_nonneg_int(lidx_val, min_val=0) or lidx_val <= prev_lidx:
                errors.append(f"{fname}: layer index {lidx_val!r} is not strictly increasing after {prev_lidx}")
                grp_err = True
                break
            prev_lidx = lidx_val
            pid = lay.get("profileId")
            if pid not in profs or not isinstance(profs[pid], list):
                errors.append(f"{fname}: dangling profileId {pid}")
                grp_err = True
                break
            lay_tcnt = 0
            lay_bytes = 0
            lay_scale = 0
            lay_unprobed = 0
            lay_rbytes: dict[str, int] = {k: 0 for k in XRAY_LAYER_ROLE_KEYS}
            lay_qbytes: dict[str, int] = {}
            lay_dtypes: set[str] = set()
            for g in profs[pid]:
                cnt = g.get("count")
                bpt = g.get("bytesPerTensor")
                tb = g.get("totalBytes")
                pr = g.get("params")
                rk = str(g.get("role") or "")
                rd = g.get("rawDtype")
                qk_val = g.get("quant")
                tkind = g.get("tensorKind")
                if (
                    not _is_nonneg_int(cnt, min_val=1)
                    or not _is_nonneg_int(bpt, min_val=0)
                    or not _is_nonneg_int(tb, min_val=0)
                    or not _is_nonneg_int(pr, min_val=0)
                    or tb != cnt * bpt
                    or rk not in re_role_bytes
                ):
                    errors.append(f"{fname}: invalid group in {pid} ({g.get('template')})")
                    grp_err = True
                    break
                if not _is_valid_raw_dtype_quant_pair(rd, qk_val, tkind):
                    errors.append(f"{fname}: incompatible rawDtype={rd!r} / quant={qk_val!r} (kind={tkind!r}) in {pid} ({g.get('template')})")
                    grp_err = True
                    break
                if rd == "UNPROBED":
                    if bpt != 0 or tb != 0 or pr != 0:
                        errors.append(f"{fname}: UNPROBED group in {pid} must have 0 bytes/params ({g.get('template')})")
                        grp_err = True
                        break
                else:
                    exp_bpt = _expected_group_bytes_per_tensor(rd, g.get("shape"))
                    if exp_bpt is None or bpt != exp_bpt:
                        errors.append(f"{fname}: group {g.get('template')} in {pid} shape*dtype width {exp_bpt} != bytesPerTensor {bpt}")
                        grp_err = True
                        break
                    if (tkind in ("buffer", "quant_aux") or g.get("isScale")) and pr != 0:
                        errors.append(f"{fname}: non-weight group {g.get('template')} in {pid} has non-zero params={pr}")
                        grp_err = True
                        break
                re_role_bytes[rk] += tb
                re_role_params[rk] += pr
                re_total_tensors += cnt
                lay_tcnt += cnt
                lay_bytes += tb
                if rk in lay_rbytes:
                    lay_rbytes[rk] += tb
                if g.get("isScale"):
                    re_scale_bytes += tb
                    lay_scale += tb
                if rd == "UNPROBED":
                    re_unprobed_tensors += cnt
                    lay_unprobed += cnt
                    re_unprobed_by_role[rk] = re_unprobed_by_role.get(rk, 0) + cnt
                elif (not g.get("isScale")) and tkind == "weight":
                    qk = str(qk_val or "")
                    re_quant_bytes[qk] = re_quant_bytes.get(qk, 0) + tb
                    lay_qbytes[qk] = lay_qbytes.get(qk, 0) + tb
                    re_all_dtypes.add(qk)
                    lay_dtypes.add(qk)
                    if rk == "router":
                        re_router_dtypes.add(qk)
                    elif rk == "routed_expert":
                        re_expert_dtypes.add(qk)
                    elif rk in ("attn", "linear_mixer"):
                        re_attn_dtypes.add(qk)
            if grp_err:
                break
            if lay.get("tensorCount") != lay_tcnt or lay.get("totalBytes") != lay_bytes or lay.get("scaleBytes") != lay_scale or lay.get("unprobedCount", 0) != lay_unprobed:
                errors.append(f"{fname}: layer L{lidx_val} totals mismatch expanded profile {pid}")
                grp_err = True
                break
            exp_lay_dom = _expected_dominant_quant(lay_qbytes)
            if lay.get("dominantQuant") != exp_lay_dom:
                errors.append(f"{fname}: layer L{lidx_val} dominantQuant {lay.get('dominantQuant')!r} != {exp_lay_dom!r}")
                grp_err = True
                break
            if not _strict_json_eq(lay.get("dtypes"), sorted(lay_dtypes)):
                errors.append(f"{fname}: layer L{lidx_val} dtypes {lay.get('dtypes')!r} != {sorted(lay_dtypes)!r}")
                grp_err = True
                break
            hsrc = lay.get("headerSource")
            if not _is_valid_header_source(hsrc, lidx_val, valid_layer_indices):
                errors.append(f"{fname}: layer L{lidx_val} invalid headerSource {hsrc!r}")
                grp_err = True
                break
            if xobj.get("headerCoverage") == "all_shards" and hsrc != "probed":
                errors.append(f"{fname}: all_shards model cannot have layer L{lidx_val} headerSource={hsrc!r}")
                grp_err = True
                break
            if hsrc == "probed":
                if lay_unprobed > 0:
                    errors.append(f"{fname}: layer L{lidx_val} headerSource=probed contradicts unprobedCount={lay_unprobed}")
                    grp_err = True
                    break
                probed_layer_tensors_min += lay_tcnt
            elif hsrc == "unprobed":
                if lay_tcnt <= 0 or lay_unprobed != lay_tcnt:
                    errors.append(f"{fname}: layer L{lidx_val} headerSource=unprobed requires all tensors unprobed ({lay_unprobed}/{lay_tcnt})")
                    grp_err = True
                    break
            elif hsrc == "partial_direct":
                if lay_unprobed <= 0 or lay_unprobed >= lay_tcnt:
                    errors.append(f"{fname}: layer L{lidx_val} partial_direct requires 0 < unprobedCount < tensorCount ({lay_unprobed}/{lay_tcnt})")
                    grp_err = True
                    break
                probed_layer_tensors_min += (lay_tcnt - lay_unprobed)
            elif hsrc == "partial_probed":
                if lay_tcnt - lay_unprobed < 2:
                    errors.append(f"{fname}: layer L{lidx_val} partial_probed requires >= 2 non-unprobed tensors (direct + propagated)")
                    grp_err = True
                    break
                probed_layer_tensors_min += 1
                prop_only_layer_tensors_min += 1
            elif hsrc == "partial_propagated":
                if lay_unprobed <= 0 or lay_unprobed >= lay_tcnt:
                    errors.append(f"{fname}: layer L{lidx_val} partial_propagated requires 0 < unprobedCount < tensorCount ({lay_unprobed}/{lay_tcnt})")
                    grp_err = True
                    break
                prop_only_layer_tensors_min += (lay_tcnt - lay_unprobed)
            elif isinstance(hsrc, str) and hsrc.startswith("propagated"):
                if lay_unprobed > 0:
                    errors.append(f"{fname}: layer L{lidx_val} headerSource={hsrc} contradicts unprobedCount={lay_unprobed}")
                    grp_err = True
                    break
                prop_only_layer_tensors_min += lay_tcnt
            lay_rb_obj = lay.get("roleBytes")
            if not isinstance(lay_rb_obj, dict) or set(lay_rb_obj.keys()) != set(XRAY_LAYER_ROLE_KEYS):
                errors.append(f"{fname}: layer L{lidx_val} roleBytes key set mismatch ({sorted(lay_rb_obj.keys()) if isinstance(lay_rb_obj, dict) else None})")
                grp_err = True
                break
            for lrk in XRAY_LAYER_ROLE_KEYS:
                if not _strict_json_eq(lay_rb_obj.get(lrk), lay_rbytes[lrk]):
                    errors.append(f"{fname}: layer L{lidx_val} roleBytes[{lrk}] mismatch ({lay_rbytes[lrk]} != {lay_rb_obj.get(lrk)!r})")
                    grp_err = True
                    break
            if grp_err:
                break

        if not grp_err:
            for blk in aux_list + mtp_list:
                if not isinstance(blk, dict):
                    errors.append(f"{fname}: non-object aux/mtp block")
                    grp_err = True
                    break
                blk_tcnt = 0
                blk_bytes = 0
                blk_scale = 0
                blk_unprobed = 0
                blk_qbytes: dict[str, int] = {}
                blk_dtypes: set[str] = set()
                for g in blk.get("tensorGroups") or []:
                    cnt = g.get("count")
                    bpt = g.get("bytesPerTensor")
                    tb = g.get("totalBytes")
                    pr = g.get("params")
                    rk = str(g.get("role") or "")
                    rd = g.get("rawDtype")
                    qk_val = g.get("quant")
                    tkind = g.get("tensorKind")
                    if (
                        not _is_nonneg_int(cnt, min_val=1)
                        or not _is_nonneg_int(bpt, min_val=0)
                        or not _is_nonneg_int(tb, min_val=0)
                        or not _is_nonneg_int(pr, min_val=0)
                        or tb != cnt * bpt
                        or rk not in re_role_bytes
                    ):
                        errors.append(f"{fname}: invalid aux/mtp group ({g.get('template')})")
                        grp_err = True
                        break
                    if not _is_valid_raw_dtype_quant_pair(rd, qk_val, tkind):
                        errors.append(f"{fname}: incompatible aux/mtp rawDtype={rd!r} / quant={qk_val!r} ({g.get('template')})")
                        grp_err = True
                        break
                    if rd == "UNPROBED":
                        if bpt != 0 or tb != 0 or pr != 0:
                            errors.append(f"{fname}: UNPROBED aux/mtp group must have 0 bytes/params ({g.get('template')})")
                            grp_err = True
                            break
                    else:
                        exp_bpt = _expected_group_bytes_per_tensor(rd, g.get("shape"))
                        if exp_bpt is None or bpt != exp_bpt:
                            errors.append(f"{fname}: aux/mtp group {g.get('template')} shape*dtype width {exp_bpt} != bytesPerTensor {bpt}")
                            grp_err = True
                            break
                        if (tkind in ("buffer", "quant_aux") or g.get("isScale")) and pr != 0:
                            errors.append(f"{fname}: non-weight aux/mtp group {g.get('template')} has non-zero params={pr}")
                            grp_err = True
                            break
                    re_role_bytes[rk] += tb
                    re_role_params[rk] += pr
                    re_total_tensors += cnt
                    blk_tcnt += cnt
                    blk_bytes += tb
                    if g.get("isScale"):
                        re_scale_bytes += tb
                        blk_scale += tb
                    if rd == "UNPROBED":
                        re_unprobed_tensors += cnt
                        blk_unprobed += cnt
                        re_unprobed_by_role[rk] = re_unprobed_by_role.get(rk, 0) + cnt
                    elif (not g.get("isScale")) and tkind == "weight":
                        qk = str(qk_val or "")
                        re_quant_bytes[qk] = re_quant_bytes.get(qk, 0) + tb
                        blk_qbytes[qk] = blk_qbytes.get(qk, 0) + tb
                        re_all_dtypes.add(qk)
                        blk_dtypes.add(qk)
                        if rk == "router":
                            re_router_dtypes.add(qk)
                        elif rk == "routed_expert":
                            re_expert_dtypes.add(qk)
                        elif rk in ("attn", "linear_mixer"):
                            re_attn_dtypes.add(qk)
                if grp_err:
                    break
                if blk.get("tensorCount") != blk_tcnt or blk.get("totalBytes") != blk_bytes or blk.get("scaleBytes") != blk_scale or blk.get("unprobedCount", 0) != blk_unprobed:
                    errors.append(f"{fname}: aux/mtp block totals mismatch tensorGroups")
                    grp_err = True
                    break
                exp_blk_dom = _expected_dominant_quant(blk_qbytes)
                if blk.get("dominantQuant") != exp_blk_dom:
                    errors.append(f"{fname}: aux/mtp block dominantQuant {blk.get('dominantQuant')!r} != {exp_blk_dom!r}")
                    grp_err = True
                    break
                if not _strict_json_eq(blk.get("dtypes"), sorted(blk_dtypes)):
                    errors.append(f"{fname}: aux/mtp block dtypes {blk.get('dtypes')!r} != {sorted(blk_dtypes)!r}")
                    grp_err = True
                    break

        if not grp_err:
            if re_total_tensors != xobj.get("totalTensors"):
                errors.append(f"{fname}: expanded tensor count {re_total_tensors} != totalTensors {xobj.get('totalTensors')}")
            if re_unprobed_tensors != xobj.get("unprobedTensors"):
                errors.append(f"{fname}: expanded UNPROBED count {re_unprobed_tensors} != unprobedTensors {xobj.get('unprobedTensors')}")
            d_cnt = xobj.get("directTensors")
            p_cnt = xobj.get("propagatedTensors")
            u_cnt = xobj.get("unprobedTensors")
            if not (_is_nonneg_int(d_cnt) and _is_nonneg_int(p_cnt) and _is_nonneg_int(u_cnt)) or (d_cnt + p_cnt + u_cnt) != re_total_tensors:
                errors.append(f"{fname}: direct({d_cnt})+propagated({p_cnt})+unprobed({u_cnt}) != expanded totalTensors({re_total_tensors})")
            else:
                if probed_layer_tensors_min > d_cnt:
                    errors.append(f"{fname}: probed layers tensor sum {probed_layer_tensors_min} > directTensors {d_cnt}")
                if prop_only_layer_tensors_min > p_cnt:
                    errors.append(f"{fname}: propagated-only layers tensor sum {prop_only_layer_tensors_min} > propagatedTensors {p_cnt}")
            if not _strict_json_eq(xobj.get("unprobedByRole"), {k: v for k, v in sorted(re_unprobed_by_role.items()) if v > 0}):
                errors.append(f"{fname}: unprobedByRole mismatch ({xobj.get('unprobedByRole')!r} != {re_unprobed_by_role!r})")
            if not _strict_json_eq(xobj.get("quantBytes"), re_quant_bytes):
                errors.append(f"{fname}: quantBytes mismatch ({xobj.get('quantBytes')!r} != {re_quant_bytes!r})")
            exp_primary_q = _expected_dominant_quant(re_quant_bytes)
            qp_obj = xobj.get("quantProfile") or {}
            if qp_obj.get("primary") != exp_primary_q:
                errors.append(f"{fname}: quantProfile.primary {qp_obj.get('primary')!r} != {exp_primary_q!r}")
            if not _strict_json_eq(qp_obj.get("dtypes"), sorted(re_all_dtypes)):
                errors.append(f"{fname}: quantProfile.dtypes {qp_obj.get('dtypes')!r} != {sorted(re_all_dtypes)!r}")
            if not _strict_json_eq(qp_obj.get("isMixedPrecision"), len(re_all_dtypes) > 1):
                errors.append(f"{fname}: quantProfile.isMixedPrecision {qp_obj.get('isMixedPrecision')!r} != {len(re_all_dtypes) > 1!r}")
            if not _strict_json_eq(qp_obj.get("routerDtypes"), sorted(re_router_dtypes)):
                errors.append(f"{fname}: quantProfile.routerDtypes {qp_obj.get('routerDtypes')!r} != {sorted(re_router_dtypes)!r}")
            if not _strict_json_eq(qp_obj.get("expertDtypes"), sorted(re_expert_dtypes)):
                errors.append(f"{fname}: quantProfile.expertDtypes {qp_obj.get('expertDtypes')!r} != {sorted(re_expert_dtypes)!r}")
            if not _strict_json_eq(qp_obj.get("attnDtypes"), sorted(re_attn_dtypes)):
                errors.append(f"{fname}: quantProfile.attnDtypes {qp_obj.get('attnDtypes')!r} != {sorted(re_attn_dtypes)!r}")
            if re_scale_bytes != xobj.get("scaleBytes"):
                errors.append(f"{fname}: expanded scaleBytes {re_scale_bytes} != scaleBytes {xobj.get('scaleBytes')}")
            for rk, exp_v in rb_obj.items():
                if re_role_bytes.get(rk, 0) != exp_v or xm.get("roleBytes", {}).get(rk) != exp_v:
                    errors.append(f"{fname}: roleBytes[{rk}] mismatch (re={re_role_bytes.get(rk)}, det={exp_v}, idx={xm.get('roleBytes', {}).get(rk)})")
                    break
            for rk, exp_p in rp_obj.items():
                if re_role_params.get(rk, 0) != exp_p:
                    errors.append(f"{fname}: roleParams[{rk}] {re_role_params.get(rk)} != {exp_p}")
                    break

            t_sh = xobj.get("totalShards")
            p_sh = xobj.get("probedShards")
            hcov = xobj.get("headerCoverage")
            if hcov not in ("all_shards", "representative_shards"):
                errors.append(f"{fname}: status=ok model must have all_shards or representative_shards, got {hcov!r}")
            miss_wm_cnt = xobj.get("missingWeightMapKeysCount")
            extra_hdr_cnt = xobj.get("extraHeaderKeysCount")
            if not _is_nonneg_int(miss_wm_cnt) or not _is_nonneg_int(extra_hdr_cnt):
                errors.append(f"{fname}: missingWeightMapKeysCount and extraHeaderKeysCount are required non-negative ints")
            else:
                if miss_wm_cnt != (p_cnt + u_cnt):
                    errors.append(f"{fname}: missingWeightMapKeysCount {miss_wm_cnt!r} != propagated+unprobed ({p_cnt + u_cnt})")
                if hcov == "all_shards":
                    if not (
                        _is_nonneg_int(t_sh, min_val=1)
                        and p_sh == t_sh
                        and p_cnt == 0
                        and u_cnt == 0
                        and d_cnt == re_total_tensors
                        and miss_wm_cnt == 0
                        and extra_hdr_cnt == 0
                    ):
                        errors.append(
                            f"{fname}: all_shards contradicts shards/counts "
                            f"(probed={p_sh}/{t_sh}, d={d_cnt}, p={p_cnt}, u={u_cnt}, miss={miss_wm_cnt}, extra={extra_hdr_cnt})"
                        )
                elif hcov == "representative_shards":
                    if not (_is_nonneg_int(t_sh, min_val=1) and _is_nonneg_int(p_sh, min_val=1) and p_sh <= t_sh):
                        errors.append(f"{fname}: representative_shards invalid shard counts ({p_sh}/{t_sh})")

            repo_st_b = int(xobj.get("repoSafetensorsBytes") or 0)
            tot_b = int(xobj.get("totalBytes") or 0)
            exp_bal = round((tot_b / repo_st_b) * 100.0, 2) if (repo_st_b > 0 and tot_b > 0) else None
            stored_bal = xobj.get("byteBalancePct")
            if exp_bal is None:
                if stored_bal is not None:
                    errors.append(f"{fname}: repoSafetensorsBytes={repo_st_b} contradicts byteBalancePct={stored_bal!r}")
            else:
                if stored_bal is None or abs(float(stored_bal) - exp_bal) > 0.011:
                    errors.append(f"{fname}: byteBalancePct {stored_bal} != recomputed {exp_bal}")
            overflow_cnt = int(xobj.get("shardOverflowCount") or 0)
            extra_int = int(extra_hdr_cnt) if _is_nonneg_int(extra_hdr_cnt) else 1
            min_hdr_room = 8 * max(1, int(t_sh) if _is_nonneg_int(t_sh, min_val=1) else 1)
            within_physical_cap = (repo_st_b > 0) and (tot_b + min_hdr_room <= repo_st_b) and (stored_bal is not None and float(stored_bal) <= 100.0)
            exp_complete = bool(
                re_unprobed_tensors == 0
                and overflow_cnt == 0
                and extra_int == 0
                and within_physical_cap
                and (
                    hcov == "all_shards"
                    or (
                        hcov == "representative_shards"
                        and exp_bal is not None
                        and 98.5 <= exp_bal <= 100.0
                        and (_is_nonneg_int(t_sh, min_val=1) and _is_nonneg_int(p_sh, min_val=1) and p_sh < t_sh)
                    )
                )
            )
            if not _strict_json_eq(xobj.get("isComplete"), exp_complete):
                errors.append(f"{fname}: isComplete={xobj.get('isComplete')!r} contradicts independent recomputation ({exp_complete!r})")

    return errors


def validate_existing() -> int:
    required_json_files = [
        OUT_DATA / "catalog.json",
        OUT_DATA / "taxonomy.json",
        OUT_DATA / "catalog-index.json",
        OUT_DATA / "community-benchmarks.json",
        OUT_DATA / "arch-atlas.json",
        OUT_DATA / "xray-index.json",
        OUT_DATA / "llms-delta.json",
        OUT_DATA / "llms-lookup.json",
        OUT_DATA / "structure-neighbors.v1.json",
        OUT_DATA / "manifest.json",
        *(OUT_DATA / "sheets" / f"{k}.json" for k in REQUIRED_SHEETS),
    ]
    required_extra_files = [
        REPO_ROOT / "llms.txt",
        OUT_PUBLIC / "llms.txt",
        OUT_DATA / "llms-catalog.jsonl",
        OUT_DATA / "xray-summary.jsonl",
        REPO_ROOT / "LICENSE",
        OUT_PUBLIC / "LICENSE.txt",
        REPO_ROOT / "robots.txt",
        OUT_PUBLIC / "robots.txt",
        *(SCHEMAS_DIR / name for name in SYNC_SCHEMAS),
        *(PUBLIC_SCHEMAS_DIR / name for name in SYNC_SCHEMAS),
    ]
    missing = [str(p.relative_to(REPO_ROOT)) for p in [*required_json_files, *required_extra_files] if not p.exists()]
    if missing:
        print(f"ERROR: missing public data/derived files: {missing}", file=sys.stderr)
        return 1

    errors: list[str] = []
    # Explicitly ensure llms-full.txt is not generated
    for forbidden_full in (REPO_ROOT / "llms-full.txt", OUT_PUBLIC / "llms-full.txt"):
        if forbidden_full.exists():
            errors.append(f"forbidden file present: {forbidden_full.relative_to(REPO_ROOT)}")

    loaded: dict[str, object] = {}
    for p in required_json_files:
        rel = str(p.relative_to(REPO_ROOT))
        try:
            raw, obj = load_json_strict(p)
        except Exception as exc:
            errors.append(f"{rel}: JSON parse error ({exc})")
            continue
        loaded[rel] = obj
        errors.extend(validate_leaks(rel, raw))

    if errors:
        for e in errors[:25]:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1

    cat = loaded["public/data/catalog.json"]
    tax = loaded["public/data/taxonomy.json"]
    idx = loaded["public/data/catalog-index.json"]
    cb = loaded["public/data/community-benchmarks.json"]
    atlas = loaded["public/data/arch-atlas.json"]
    manifest = loaded["public/data/manifest.json"]
    assert (
        isinstance(cat, dict)
        and isinstance(tax, dict)
        and isinstance(idx, dict)
        and isinstance(cb, dict)
        and isinstance(atlas, dict)
        and isinstance(manifest, dict)
    )

    # Built-in stdlib taxonomy & arch-atlas schema validation (always runs, even without jsonschema)
    errors.extend(_validate_taxonomy_stdlib(tax))
    errors.extend(_validate_arch_atlas_stdlib(atlas, set((tax.get("archFamilies") or {}).keys())))
    atlas_raw = (OUT_DATA / "arch-atlas.json").read_text(encoding="utf-8")
    for u in re.findall(r"https?://[^\s\"<>]+", atlas_raw):
        u_err = _validate_url(u, ALLOWED_ATLAS_HOSTS)
        if u_err:
            errors.append(f"arch-atlas.json URL {u_err}: {u}")
    # Optional Draft 2020-12 jsonschema check when installed
    errors.extend(_run_jsonschema_if_available(cat, tax, cb, atlas))

    # Built-in stdlib catalog root & row schema validation
    if cat.get("schemaVersion") != "3.0.0":
        errors.append(f"catalog.json: schemaVersion must be '3.0.0', got {cat.get('schemaVersion')!r}")
    if not _is_nonempty_str(cat.get("generatedAt")):
        errors.append("catalog.json: generatedAt must be a non-empty string")
    xlsx_name = cat.get("xlsxName")
    if not isinstance(xlsx_name, str) or not XLSX_NAME_RE.match(xlsx_name):
        errors.append(f"catalog.json: invalid xlsxName {xlsx_name!r}")

    sheets = cat.get("sheets")
    if not isinstance(sheets, list) or [s.get("key") if isinstance(s, dict) else None for s in sheets] != list(REQUIRED_SHEETS):
        errors.append(f"catalog.json: sheet keys must be {list(REQUIRED_SHEETS)}")
        sheets = []

    fams = set((tax.get("archFamilies") or {}).keys())
    seen_ids: set[str] = set()
    seen_slugs: set[str] = set()
    mod_counts: Counter[str] = Counter()
    sheet_counts: dict[str, int] = {}
    total_gb_dec = Decimal("0")
    total_items = 0
    runnable_items = 0
    expected_row_keys: list[tuple[str, str, str]] = []
    sheet_row_map: dict[str, list[dict]] = {}
    catalog_by_id: dict[str, dict] = {}

    for sh in sheets:
        if not isinstance(sh, dict):
            errors.append("catalog.json: sheet entry is not an object")
            continue
        skey = str(sh.get("key", ""))
        for hk in ("name", "label", "icon", "desc"):
            if not isinstance(sh.get(hk), str):
                errors.append(f"catalog.json: sheet {skey} invalid header field {hk}")
        srows = sh.get("rows")
        if not isinstance(srows, list):
            errors.append(f"catalog.json: sheet {skey} rows must be an array")
            continue
        sheet_counts[skey] = len(srows)
        sheet_row_map[skey] = srows
        seen_no: set[int] = set()
        for r in srows:
            if not isinstance(r, dict):
                errors.append(f"catalog.json: non-object row in sheet {skey}")
                continue
            total_items += 1
            rid = r.get("id")
            slug = r.get("slug")
            no = r.get("no")
            if not isinstance(rid, str) or not rid or CTRL_CHAR_RE.search(rid):
                errors.append(f"invalid id: {rid!r}")
            elif rid in seen_ids:
                errors.append(f"duplicate id: {rid!r}")
            else:
                seen_ids.add(rid)
                catalog_by_id[rid] = r

            if not isinstance(slug, str) or not SLUG_RE.match(slug):
                errors.append(f"{rid}: invalid slug {slug!r}")
            elif slug in seen_slugs:
                errors.append(f"{rid}: duplicate slug {slug!r}")
            else:
                seen_slugs.add(slug)

            expected_row_keys.append((str(rid), str(slug), skey))

            if not _is_nonneg_int(no, min_val=1) or no in seen_no:
                errors.append(f"{rid}: invalid or duplicate sheet no {no!r}")
            else:
                seen_no.add(no)

            for txt_field in ("model", "link_txt", "cat", "sub"):
                val = r.get(txt_field)
                if not isinstance(val, str) or CTRL_CHAR_RE.search(val):
                    errors.append(f"{rid}: invalid {txt_field}")
            if not _is_nonempty_str(r.get("model")):
                errors.append(f"{rid}: model must be non-empty")
            for str_field in ("prec", "lic", "note"):
                if not isinstance(r.get(str_field), str):
                    errors.append(f"{rid}: missing or invalid {str_field}")
            if "released" in r:
                if not _is_valid_released_date(r["released"]):
                    errors.append(f"{rid}: invalid released date {r.get('released')!r}")

            if r.get("mod") not in ALLOWED_MODS:
                errors.append(f"{rid}: invalid mod {r.get('mod')!r}")
            else:
                mod_counts[r["mod"]] += 1

            if r.get("p_grp") not in ALLOWED_PGRP:
                errors.append(f"{rid}: invalid p_grp {r.get('p_grp')!r}")

            gb = r.get("orig_gb")
            if not _is_finite_num(gb, min_val=0):
                errors.append(f"{rid}: invalid orig_gb {gb!r}")
            else:
                total_gb_dec += Decimal(str(gb))

            url_err = _validate_url(r.get("link_url", ""), ALLOWED_CATALOG_HOSTS)
            if url_err:
                errors.append(f"{rid}: link_url {url_err}")

            inf = r.get("inf")
            if not isinstance(inf, dict):
                errors.append(f"{rid}: inf must be an object")
            else:
                if not isinstance(inf.get("runnable"), bool):
                    errors.append(f"{rid}: inf.runnable must be boolean")
                if inf.get("role") not in ALLOWED_ROLES:
                    errors.append(f"{rid}: inf.role invalid {inf.get('role')!r}")
                nat_gb = inf.get("native_gb")
                if nat_gb is not None and not _is_finite_num(nat_gb, min_val=0):
                    errors.append(f"{rid}: invalid native_gb {nat_gb!r}")
                for opt_num in ("params_b", "active_b", "bf16_eq_gb", "te_gb", "mmproj_gb"):
                    if opt_num in inf and inf[opt_num] is not None and not _is_finite_num(inf[opt_num], min_val=0):
                        errors.append(f"{rid}: invalid inf.{opt_num} {inf[opt_num]!r}")
                for opt_int in ("kv_mb", "tier"):
                    if opt_int in inf and inf[opt_int] is not None and not _is_nonneg_int(inf[opt_int], min_val=0):
                        errors.append(f"{rid}: invalid inf.{opt_int} {inf[opt_int]!r}")
                if "max_ctx_k" in inf and not _is_nonneg_int(inf.get("max_ctx_k"), min_val=0):
                    errors.append(f"{rid}: invalid inf.max_ctx_k {inf.get('max_ctx_k')!r} (must be non-negative integer)")
                if "native_ctx_k" in inf:
                    nck = inf.get("native_ctx_k")
                    mck = inf.get("max_ctx_k")
                    if not _is_nonneg_int(nck, min_val=1):
                        errors.append(f"{rid}: invalid inf.native_ctx_k {nck!r} (must be integer >= 1)")
                    elif not _is_nonneg_int(mck, min_val=1):
                        errors.append(f"{rid}: inf.native_ctx_k ({nck}) requires positive integer inf.max_ctx_k (got {mck!r})")
                    elif nck >= mck:
                        errors.append(f"{rid}: inf.native_ctx_k ({nck}) must be strictly less than inf.max_ctx_k ({mck})")
                for opt_bool in ("is_moe", "is_vlm", "has_mtp"):
                    if opt_bool in inf and not isinstance(inf[opt_bool], bool):
                        errors.append(f"{rid}: invalid inf.{opt_bool} {inf[opt_bool]!r}")
                fq = inf.get("fixed_quant")
                if fq is not None:
                    if (
                        not isinstance(fq, dict)
                        or not isinstance(fq.get("arch"), str)
                        or not isinstance(fq.get("fmt"), str)
                        or not _is_finite_num(fq.get("gb"), min_val=0)
                        or not isinstance(fq.get("label"), str)
                    ):
                        errors.append(f"{rid}: invalid inf.fixed_quant")
                if inf.get("runnable") is True:
                    runnable_items += 1

            arch = r.get("arch")
            if not isinstance(arch, dict):
                errors.append(f"{rid}: arch must be an object")
            else:
                fam = arch.get("family")
                if fam is not None and fam not in fams:
                    errors.append(f"{rid}: dangling arch family {fam!r}")
                if "mechanisms" in arch:
                    amechs = arch.get("mechanisms")
                    atlas_mids = {m.get("id") for m in (atlas.get("mechanisms") or []) if isinstance(m, dict)}
                    if not _is_str_list(amechs, nonempty_items=True) or (atlas_mids and not set(amechs).issubset(atlas_mids)):
                        errors.append(f"{rid}: invalid or dangling arch.mechanisms {amechs!r}")

    # Independent stats consistency check
    stats = cat.get("stats") or {}
    if stats.get("totalItems") != total_items:
        errors.append(f"stats.totalItems mismatch: {stats.get('totalItems')} != {total_items}")
    if stats.get("runnableItems") != runnable_items:
        errors.append(f"stats.runnableItems mismatch: {stats.get('runnableItems')} != {runnable_items}")
    if stats.get("sheetCounts") != sheet_counts:
        errors.append(f"stats.sheetCounts mismatch: {stats.get('sheetCounts')} != {sheet_counts}")
    if stats.get("modalityCounts") != dict(sorted(mod_counts.items())):
        errors.append("stats.modalityCounts mismatch")
    recomputed_gb = float(round(total_gb_dec, 2))
    if not _is_finite_num(stats.get("totalOrigGb"), min_val=0) or abs(float(stats.get("totalOrigGb", -1)) - recomputed_gb) > 0.02:
        errors.append(f"stats.totalOrigGb mismatch: {stats.get('totalOrigGb')} != {recomputed_gb}")

    # Cross-check catalog-index.json rows (count + exact ID/slug/sheet parity)
    if idx.get("schemaVersion") != "3.0.0":
        errors.append(f"catalog-index.json: invalid schemaVersion {idx.get('schemaVersion')!r}")
    if idx.get("stats") != stats:
        errors.append("catalog-index.json: stats mismatch with catalog.json")
    idx_rows = idx.get("rows")
    if not isinstance(idx_rows, list) or len(idx_rows) != total_items:
        errors.append(f"catalog-index.json rows mismatch: {len(idx_rows) if isinstance(idx_rows, list) else None} != {total_items}")
    else:
        idx_keys = [(str(r.get("id")), str(r.get("slug")), str(r.get("sheet"))) for r in idx_rows if isinstance(r, dict)]
        if idx_keys != expected_row_keys:
            errors.append("catalog-index.json: row (id, slug, sheet) sequence mismatch with catalog.json")
        else:
            for ir in idx_rows:
                crow = catalog_by_id.get(str(ir.get("id")))
                if crow is not None:
                    expected_ir = build_catalog_index_row(str(ir.get("sheet")), crow)
                    if not _strict_json_eq(ir, expected_ir):
                        errors.append(f"catalog-index.json[{ir.get('id')}]: projected index row mismatch with catalog.json")
                        break

    # Cross-check sheets/s1..s4.json (count + exact ID/slug/row parity)
    for sh in sheets:
        skey = sh["key"]
        sh_obj = loaded.get(f"public/data/sheets/{skey}.json")
        if not isinstance(sh_obj, dict):
            errors.append(f"sheets/{skey}.json: not an object")
            continue
        if sh_obj.get("schemaVersion") != "3.0.0" or sh_obj.get("key") != skey:
            errors.append(f"sheets/{skey}.json: schemaVersion/key mismatch")
        sh_rows = sh_obj.get("rows")
        cat_rows = sheet_row_map.get(skey, [])
        if not isinstance(sh_rows, list) or len(sh_rows) != len(cat_rows):
            errors.append(f"sheets/{skey}.json: row count mismatch ({len(sh_rows) if isinstance(sh_rows, list) else None} != {len(cat_rows)})")
        else:
            sh_id_slug = [(r.get("id"), r.get("slug")) for r in sh_rows if isinstance(r, dict)]
            cat_id_slug = [(r.get("id"), r.get("slug")) for r in cat_rows]
            if sh_id_slug != cat_id_slug:
                errors.append(f"sheets/{skey}.json: row (id, slug) mismatch with catalog.json")
            elif not _strict_json_eq(sh_rows, cat_rows):
                errors.append(f"sheets/{skey}.json: row payload diverged from catalog.json")

    # Built-in stdlib community-benchmarks validation & global URL host check
    errors.extend(
        _validate_community_benchmarks_stdlib(
            cb,
            catalog_by_id,
            set((tax.get("engines") or {}).keys()),
            set((tax.get("hwRoofline") or {}).keys()),
        )
    )
    cb_raw = (OUT_DATA / "community-benchmarks.json").read_text(encoding="utf-8")
    for u in re.findall(r"https?://[^\s\"<>]+", cb_raw):
        u_err = _validate_url(u, ALLOWED_COMMUNITY_HOSTS | {"github.com"})
        if u_err:
            errors.append(f"community-benchmarks.json URL {u_err}: {u}")
    cb_count = len(cb.get("entries") or []) if isinstance(cb.get("entries"), list) else 0

    # Check taxonomy URLs globally
    tax_raw = (OUT_DATA / "taxonomy.json").read_text(encoding="utf-8")
    for u in re.findall(r"https?://[^\s\"<>]+", tax_raw):
        u_err = _validate_url(u, ALLOWED_TAXONOMY_HOSTS)
        if u_err:
            errors.append(f"taxonomy.json URL {u_err}: {u}")

    # Validate llms.txt == public/llms.txt, size < 2048, LF-only, leaks=0, absolute URLs
    root_llms_b = (REPO_ROOT / "llms.txt").read_bytes()
    pub_llms_b = (OUT_PUBLIC / "llms.txt").read_bytes()
    if root_llms_b != pub_llms_b:
        errors.append("llms.txt and public/llms.txt bytes do not match")
    if len(root_llms_b) == 0 or len(root_llms_b) >= MAX_LLMS_TXT_BYTES:
        errors.append(f"llms.txt size must be in (0, {MAX_LLMS_TXT_BYTES}) bytes, got {len(root_llms_b)}")
    if b"\r" in root_llms_b:
        errors.append("llms.txt must use LF line endings only")
    try:
        llms_text = root_llms_b.decode("utf-8")
        errors.extend(validate_leaks("llms.txt", llms_text))
        required_urls = [
            f"{PAGES_BASE}/",
            ATLAS_URL,
            XRAY_URL,
            f"{PORTAL_ORIGIN}/",
            REPO_URL,
            f"{PAGES_BASE}/LICENSE.txt",
            f"{PAGES_BASE}/robots.txt",
            f"{PAGES_BASE}/data/llms-catalog.jsonl",
            f"{PAGES_BASE}/data/llms-delta.json",
            f"{PAGES_BASE}/data/llms-lookup.json",
            f"{PAGES_BASE}/data/xray-summary.jsonl",
            f"{PAGES_BASE}/data/structure-neighbors.v1.json",
            f"{PAGES_BASE}/data/catalog.json",
            f"{PAGES_BASE}/data/catalog-index.json",
            f"{PAGES_BASE}/data/taxonomy.json",
            f"{PAGES_BASE}/data/arch-atlas.json",
            f"{PAGES_BASE}/data/community-benchmarks.json",
            f"{PAGES_BASE}/data/manifest.json",
            f"{PAGES_BASE}/schemas/catalog.schema.json",
            f"{PAGES_BASE}/schemas/taxonomy.schema.json",
        ]
        for req_u in required_urls:
            if req_u not in llms_text:
                errors.append(f"llms.txt missing required absolute URL: {req_u}")
        for u in re.findall(r"https?://[^\s)\"<>]+", llms_text):
            u_clean = u.rstrip(".,;")
            u_err = _validate_url(u_clean, ALLOWED_LLMS_HOSTS)
            if u_err:
                errors.append(f"llms.txt URL {u_err}: {u_clean}")
    except UnicodeDecodeError as exc:
        errors.append(f"llms.txt UTF-8 decode error: {exc}")

    # Validate public/data/llms-catalog.jsonl
    jsonl_path = OUT_DATA / "llms-catalog.jsonl"
    jsonl_b = jsonl_path.read_bytes()
    if b"\r" in jsonl_b:
        errors.append("public/data/llms-catalog.jsonl must use LF line endings only")
    try:
        jsonl_text = jsonl_b.decode("utf-8")
        errors.extend(validate_leaks("public/data/llms-catalog.jsonl", jsonl_text))
        jsonl_lines = [ln for ln in jsonl_text.splitlines() if ln.strip()]
        if len(jsonl_lines) != total_items:
            errors.append(f"llms-catalog.jsonl line count mismatch: {len(jsonl_lines)} != {total_items}")
        else:
            jsonl_keys: list[tuple[str, str, str]] = []
            req_jsonl_fields = ("id", "slug", "sheet", "model", "mod", "orig_gb", "prec", "lic", "link_url", "inf")
            for li, ln in enumerate(jsonl_lines, start=1):
                try:
                    rec = json.loads(ln, object_pairs_hook=_no_dup_object_pairs_hook, parse_constant=_reject_json_constant)
                except Exception as exc:
                    errors.append(f"llms-catalog.jsonl line {li}: JSON parse error ({exc})")
                    break
                if not isinstance(rec, dict):
                    errors.append(f"llms-catalog.jsonl line {li}: not a JSON object")
                    break
                missing_f = [k for k in req_jsonl_fields if k not in rec]
                if missing_f:
                    errors.append(f"llms-catalog.jsonl line {li}: missing fields {missing_f}")
                    break
                r_inf = rec.get("inf")
                if not isinstance(r_inf, dict) or not isinstance(r_inf.get("runnable"), bool) or r_inf.get("role") not in ALLOWED_ROLES:
                    errors.append(f"llms-catalog.jsonl line {li}: invalid inf summary")
                    break
                if "released" in rec and not _is_valid_released_date(rec["released"]):
                    errors.append(f"llms-catalog.jsonl line {li}: invalid released date {rec.get('released')!r}")
                    break
                crow = catalog_by_id.get(str(rec["id"]))
                if crow is not None:
                    expected_rec = build_llms_catalog_record(str(rec["sheet"]), crow)
                    if not _strict_json_eq(rec, expected_rec):
                        errors.append(f"llms-catalog.jsonl line {li} ({rec['id']}): projected record mismatch with catalog.json")
                        break
                jsonl_keys.append((str(rec["id"]), str(rec["slug"]), str(rec["sheet"])))
            if len(jsonl_keys) == total_items and jsonl_keys != expected_row_keys:
                errors.append("llms-catalog.jsonl: row (id, slug, sheet) sequence mismatch with catalog.json")
    except UnicodeDecodeError as exc:
        errors.append(f"llms-catalog.jsonl UTF-8 decode error: {exc}")

    # Strict validation of xray-summary.jsonl & every public/data/xray/*.json
    def _scan_decoded_json_leaks(label: str, obj: object) -> list[str]:
        found: list[str] = []
        stack = [obj]
        while stack:
            cur = stack.pop()
            if isinstance(cur, str):
                found.extend(validate_leaks(label, cur))
            elif isinstance(cur, dict):
                for dk, dv in cur.items():
                    if isinstance(dk, str):
                        found.extend(validate_leaks(label, dk))
                    stack.append(dv)
            elif isinstance(cur, list):
                stack.extend(cur)
        return found

    xray_jsonl_b = (OUT_DATA / "xray-summary.jsonl").read_bytes()
    if b"\r" in xray_jsonl_b:
        errors.append("public/data/xray-summary.jsonl must use LF line endings only")
    xray_jsonl_text = ""
    try:
        xray_jsonl_text = xray_jsonl_b.decode("utf-8")
        errors.extend(validate_leaks("public/data/xray-summary.jsonl", xray_jsonl_text))
    except Exception as exc:
        errors.append(f"xray-summary.jsonl UTF-8 decode error: {exc}")

    xray_dir = OUT_DATA / "xray"
    xray_idx_obj = loaded.get("public/data/xray-index.json")
    detail_by_slug: dict[str, object] = {}
    if xray_dir.exists():
        for xfp in sorted(xray_dir.glob("*.json")):
            try:
                xraw, xobj = load_json_strict(xfp)
                errors.extend(validate_leaks(f"public/data/xray/{xfp.name}", xraw))
                errors.extend(_scan_decoded_json_leaks(f"public/data/xray/{xfp.name}", xobj))
                detail_by_slug[xfp.stem] = xobj
            except Exception as exc:
                errors.append(f"public/data/xray/{xfp.name}: JSON parse error ({exc})")

    if isinstance(xray_idx_obj, dict):
        errors.extend(_scan_decoded_json_leaks("public/data/xray-index.json", xray_idx_obj))
    else:
        errors.append("xray-index.json: root must be an object")

    cat_by_slug: dict[str, dict] = {}
    for _r in catalog_by_id.values():
        if isinstance(_r, dict) and isinstance(_r.get("slug"), str):
            cat_by_slug[_r["slug"]] = _r
    xschema_obj = None
    if (SCHEMAS_DIR / "xray.schema.json").exists():
        try:
            xschema_obj = json.loads((SCHEMAS_DIR / "xray.schema.json").read_text(encoding="utf-8"))
        except Exception:
            xschema_obj = None
    errors.extend(
        validate_xray_bundle(
            cat_by_slug=cat_by_slug,
            xray_idx_obj=xray_idx_obj,
            xray_jsonl_text=xray_jsonl_text,
            detail_by_slug=detail_by_slug,
            catalog_obj=cat,
            taxonomy_obj=tax,
            xschema=xschema_obj,
            leak_scanner=_scan_decoded_json_leaks,
        )
    )

    # Validate llms-delta.json, llms-lookup.json & structure-neighbors.v1.json
    llms_delta_obj = loaded.get("public/data/llms-delta.json")
    llms_lookup_obj = loaded.get("public/data/llms-lookup.json")
    sg_obj = loaded.get("public/data/structure-neighbors.v1.json")
    if isinstance(xray_idx_obj, dict):
        exp_delta, exp_lookup = build_llms_delta_and_lookup(cat, cb, atlas, xray_idx_obj)
        if not _strict_json_eq(llms_delta_obj, exp_delta):
            errors.append("llms-delta.json: out of sync with catalog/xray/atlas/taxonomy")
        if not _strict_json_eq(llms_lookup_obj, exp_lookup):
            errors.append("llms-lookup.json: out of sync with catalog/xray/jsonl sequence")
    try:
        sg_mod = _load_structure_graph_module()
        if isinstance(sg_obj, dict):
            errors.extend(sg_mod.validate_structure_neighbors(sg_obj, catalog_by_id))
            sg_gz = len(gzip.compress((OUT_DATA / "structure-neighbors.v1.json").read_bytes(), compresslevel=9))
            if sg_gz > sg_mod.MAX_GZIP_BYTES:
                errors.append(f"structure-neighbors.v1.json gzip {sg_gz} B > {sg_mod.MAX_GZIP_BYTES} B")
        else:
            errors.append("structure-neighbors.v1.json: root must be an object")
    except Exception as exc:
        errors.append(f"structure-neighbors.v1.json validator error: {exc}")

    # Validate synced copies: schemas, LICENSE.txt, robots.txt
    for sname in SYNC_SCHEMAS:
        src_sp = SCHEMAS_DIR / sname
        pub_sp = PUBLIC_SCHEMAS_DIR / sname
        src_b = src_sp.read_bytes()
        pub_b = pub_sp.read_bytes()
        if src_b != pub_b:
            errors.append(f"public/schemas/{sname} does not match schemas/{sname}")
        try:
            sraw, sobj = load_json_strict(src_sp)
            if not isinstance(sobj, dict):
                errors.append(f"schemas/{sname}: root must be an object")
            errors.extend(validate_leaks(f"schemas/{sname}", sraw))
        except Exception as exc:
            errors.append(f"schemas/{sname}: JSON parse error ({exc})")

    lic_root_b = (REPO_ROOT / "LICENSE").read_bytes()
    lic_pub_b = (OUT_PUBLIC / "LICENSE.txt").read_bytes()
    if lic_root_b != lic_pub_b:
        errors.append("public/LICENSE.txt does not match LICENSE")
    errors.extend(validate_leaks("LICENSE", lic_root_b.decode("utf-8", errors="replace")))

    rob_root_b = (REPO_ROOT / "robots.txt").read_bytes()
    rob_pub_b = (OUT_PUBLIC / "robots.txt").read_bytes()
    if rob_root_b != rob_pub_b:
        errors.append("robots.txt and public/robots.txt do not match")
    errors.extend(validate_leaks("robots.txt", rob_root_b.decode("utf-8", errors="replace")))

    # Validate manifest.json stats, taxonomyCounts, required files & exact bytes/sha256_12
    if manifest.get("schemaVersion") != "3.0.0":
        errors.append(f"manifest.json: invalid schemaVersion {manifest.get('schemaVersion')!r}")
    if manifest.get("stats") != stats:
        errors.append("manifest.json: stats mismatch with catalog.json")
    expected_tax_counts = {
        "engines": len(tax.get("engines") or {}),
        "specDecoders": len(tax.get("specDecoders") or {}),
        "attentionKernels": len(tax.get("attentionKernels") or {}),
        "archFamilies": len(tax.get("archFamilies") or {}),
        "roadmapTracks": len(tax.get("roadmap") or []),
        "hwRoofline": len(tax.get("hwRoofline") or {}),
    }
    if manifest.get("taxonomyCounts") != expected_tax_counts:
        errors.append(f"manifest.json: taxonomyCounts mismatch: {manifest.get('taxonomyCounts')} != {expected_tax_counts}")

    manifest_files = manifest.get("files")
    if not isinstance(manifest_files, dict):
        errors.append("manifest.json: files must be an object")
    else:
        required_manifest_keys = {
            "data/catalog.json",
            "data/catalog-index.json",
            "data/taxonomy.json",
            "data/community-benchmarks.json",
            "data/arch-atlas.json",
            "data/xray-index.json",
            "data/xray-summary.jsonl",
            "data/llms-catalog.jsonl",
            "data/llms-delta.json",
            "data/llms-lookup.json",
            "data/structure-neighbors.v1.json",
            *(f"data/sheets/{k}.json" for k in REQUIRED_SHEETS),
            "llms.txt",
            *(f"schemas/{name}" for name in SYNC_SCHEMAS),
            "LICENSE.txt",
            *([f"data/xray/{p.name}" for p in sorted(xray_dir.glob("*.json"))] if xray_dir.exists() else []),
        }
        missing_mk = sorted(required_manifest_keys - set(manifest_files.keys()))
        if missing_mk:
            errors.append(f"manifest.json: missing required file entries {missing_mk}")
        pub_root_res = OUT_PUBLIC.resolve()
        for rel, meta in manifest_files.items():
            if not isinstance(meta, dict):
                errors.append(f"manifest.json: invalid meta for {rel}")
                continue
            fp = (OUT_PUBLIC / rel).resolve()
            if not fp.is_relative_to(pub_root_res):
                errors.append(f"manifest.json path escapes public/: {rel}")
                continue
            if not fp.exists():
                errors.append(f"manifest.json references missing file: public/{rel}")
                continue
            raw_b = fp.read_bytes()
            if len(raw_b) != meta.get("bytes"):
                errors.append(f"manifest.json bytes mismatch on {rel}: {len(raw_b)} != {meta.get('bytes')}")
            sha = hashlib.sha256(raw_b).hexdigest()[:12]
            if sha != meta.get("sha256_12"):
                errors.append(f"manifest.json sha256_12 mismatch on {rel}: {sha} != {meta.get('sha256_12')}")

    # Ensure CNAME is never committed under public/ (custom domain belongs to the portal repo)
    if (OUT_PUBLIC / "CNAME").exists():
        errors.append("public/CNAME is forbidden in this repository")

    # Scan public XLSX archive XML/.rels entries for leaks & path containment
    if isinstance(xlsx_name, str) and XLSX_NAME_RE.match(xlsx_name):
        xlsx_path = (OUT_PUBLIC / xlsx_name).resolve()
        if not xlsx_path.is_relative_to(OUT_PUBLIC.resolve()):
            errors.append(f"xlsxName escapes public/: {xlsx_name!r}")
        elif not xlsx_path.is_file():
            errors.append(f"public/{xlsx_name} is missing")
        else:
            try:
                with zipfile.ZipFile(xlsx_path, "r") as zf:
                    scanned_xml = 0
                    for name in zf.namelist():
                        if name.lower().endswith((".xml", ".rels")):
                            scanned_xml += 1
                            ztxt = zf.read(name).decode("utf-8", errors="replace")
                            errors.extend(validate_leaks(f"public/{xlsx_name}:{name}", ztxt))
                    if scanned_xml == 0:
                        errors.append(f"public/{xlsx_name}: no .xml/.rels members found")
            except Exception as exc:
                errors.append(f"public/{xlsx_name}: zip read error ({exc})")

    # Scan repository source, pipeline, workflows, HTML entrypoints, and docs for leaks & target="_blank" hygiene
    errors.extend(validate_repo_source_hygiene())

    if errors:
        for e in errors[:25]:
            print(f"ERROR: {e}", file=sys.stderr)
        if len(errors) > 25:
            print(f"... and {len(errors) - 25} more errors", file=sys.stderr)
        return 1

    atlas_papers_n = len(atlas.get("papers") or []) if isinstance(atlas.get("papers"), list) else 0
    print(
        f"VALIDATE v3 OK: {total_items} items ({runnable_items} runnable) · "
        f"{recomputed_gb:,.2f} GB · {len(fams)} arch families · "
        f"atlas={atlas_papers_n} papers · community={cb_count} · llms.txt={len(root_llms_b)}B · jsonl={len(jsonl_b):,}B · "
        f"schemas/LICENSE/robots synced · manifest verified · leaks=0"
    )
    return 0


def validate_dist(dist_dir: Path | None = None) -> int:
    """Validate built dist/ allowlist, zero leaks, zero forbidden probing APIs, and zero forbidden artifacts."""
    root = (dist_dir or OUT_DIST).expanduser().resolve()
    if not root.is_dir():
        print(f"ERROR: dist directory missing: {root}", file=sys.stderr)
        return 1

    pub_res = OUT_PUBLIC.resolve()
    expected_public = {
        p.relative_to(pub_res).as_posix()
        for p in pub_res.rglob("*")
        if p.is_file() and p.name != "CNAME" and not p.name.endswith(".map") and p.name != "llms-full.txt"
    }
    required_html = {"index.html", "atlas/index.html", "xray/index.html"}
    errors: list[str] = []
    dist_files: list[tuple[str, Path]] = []

    for p in sorted(root.rglob("*")):
        if p.is_symlink():
            errors.append(f"dist symlink forbidden: {p.relative_to(root)}")
            continue
        if not p.is_file():
            continue
        rel = p.relative_to(root).as_posix()
        dist_files.append((rel, p))
        if rel == "CNAME" or rel.endswith(".map") or rel == "llms-full.txt" or p.name.startswith(".env"):
            errors.append(f"dist forbidden artifact: {rel}")
            continue
        is_allowed_asset = rel.startswith("assets/") and p.suffix in {".js", ".css"}
        if rel not in expected_public and rel not in required_html and rel != ".nojekyll" and not is_allowed_asset:
            errors.append(f"dist unexpected file outside allowlist: {rel}")

    dist_rel_set = {rel for rel, _ in dist_files}
    missing_req = sorted((expected_public | required_html) - dist_rel_set)
    if missing_req:
        errors.append(f"dist missing required files ({len(missing_req)}): {missing_req[:10]}")

    pub_llms = OUT_PUBLIC / "llms.txt"
    dist_llms = root / "llms.txt"
    if pub_llms.is_file() and dist_llms.is_file():
        db = dist_llms.read_bytes()
        if db != pub_llms.read_bytes() or len(db) >= MAX_LLMS_TXT_BYTES:
            errors.append(f"dist/llms.txt mismatch or exceeds {MAX_LLMS_TXT_BYTES} B")

    text_exts = {".html", ".js", ".mjs", ".css", ".svg", ".json", ".jsonl", ".txt", ".xml"}
    probe_exts = {".html", ".js", ".mjs", ".css", ".svg"}
    csp_meta_re = re.compile(
        r"""<meta\b[^>]*http-equiv\s*=\s*["']Content-Security-Policy["'][^>]*content\s*=\s*(["'])(.*?)\1""",
        re.I,
    )
    svg_unsafe_re = re.compile(
        r"""<script\b|<foreignObject\b|<(?:animate|set)\b|on[a-z]+\s*=|javascript\s*:|(?:xlink:)?href\s*=\s*["']https?://""",
        re.I,
    )
    for rel, p in dist_files:
        ext = p.suffix.lower()
        if ext == ".xlsx":
            try:
                with zipfile.ZipFile(p, "r") as zf:
                    for name in zf.namelist():
                        if name.lower().endswith((".xml", ".rels")):
                            errors.extend(validate_leaks(f"dist/{rel}:{name}", zf.read(name).decode("utf-8", errors="replace")))
            except Exception as exc:
                errors.append(f"dist/{rel}: zip read error ({exc})")
            continue
        if ext not in text_exts:
            continue
        txt = p.read_text(encoding="utf-8", errors="replace")
        errors.extend(validate_leaks(f"dist/{rel}", txt))
        if rel in required_html:
            if "__ARK_" in txt:
                errors.append(f"dist/{rel}: unreplaced __ARK_ template placeholder")
            m_csp = csp_meta_re.search(txt)
            if not m_csp:
                errors.append(f"dist/{rel}: missing Content-Security-Policy meta tag")
            else:
                pol = m_csp.group(2).lower()
                if "unsafe-eval" in pol:
                    errors.append(f"dist/{rel}: CSP allows unsafe-eval")
                if "object-src 'none'" not in pol:
                    errors.append(f"dist/{rel}: CSP missing object-src 'none'")
        if ext == ".svg" and svg_unsafe_re.search(txt):
            errors.append(f"dist/{rel}: unsafe SVG markup or external href")
        if ext in probe_exts:
            is_react_vendor = bool(REACT_VENDOR_CHUNK_RE.match(rel))
            for rule_id, pat in DIST_PROBING_RULES:
                scan_txt = CSS_REDUCED_MOTION_REDUCE_RE.sub("", txt) if (rule_id == "prefers-reduced-motion" and ext == ".css") else txt
                hits = len(pat.findall(scan_txt))
                if hits == 0:
                    continue
                allow_max = REACT_VENDOR_ALLOW_COUNTS.get(rule_id, 0) if is_react_vendor else 0
                if hits > allow_max:
                    errors.append(f"dist/{rel}: forbidden probing/asset pattern '{rule_id}' (hits={hits}, max={allow_max})")

    if errors:
        for e in errors[:25]:
            print(f"ERROR: {e}", file=sys.stderr)
        if len(errors) > 25:
            print(f"... and {len(errors) - 25} more errors", file=sys.stderr)
        return 1

    print(f"VALIDATE DIST OK: {len(dist_files)} files · allowlist verified · probing=0 (vendor carveout bounded) · leaks=0")
    return 0


def apply_catalog_additions(additions_path: Path | None = None) -> int:
    add_path = additions_path or (REPO_ROOT / "pipeline" / "catalog-additions.json")
    cat_path = OUT_DATA / "catalog.json"
    tax_path = OUT_DATA / "taxonomy.json"
    if not add_path.exists():
        print(f"ERROR: additions file not found: {add_path}", file=sys.stderr)
        return 1
    if not cat_path.exists() or not tax_path.exists():
        print("ERROR: existing public/data/catalog.json and taxonomy.json are required", file=sys.stderr)
        return 1

    _, add_doc = load_json_strict(add_path)
    _, cat = load_json_strict(cat_path)
    _, tax = load_json_strict(tax_path)
    assert isinstance(add_doc, dict) and isinstance(cat, dict) and isinstance(tax, dict)

    additions = add_doc.get("additions")
    if not isinstance(additions, list):
        print("ERROR: catalog-additions.json 'additions' must be a list", file=sys.stderr)
        return 1

    sheets_by_key: dict[str, dict] = {sh["key"]: sh for sh in cat.get("sheets") or []}
    used_slugs: set[str] = set()
    existing_by_id: dict[str, tuple[str, int, dict]] = {}
    for sh in cat.get("sheets") or []:
        skey = sh["key"]
        for i, r in enumerate(sh.get("rows") or []):
            existing_by_id[r["id"]] = (skey, i, r)
            if isinstance(r.get("slug"), str):
                used_slugs.add(r["slug"])

    errors: list[str] = []
    upserted = 0
    for idx_i, item in enumerate(additions):
        if not isinstance(item, dict):
            errors.append(f"additions[{idx_i}]: must be an object")
            continue
        skey = item.get("sheet")
        row = item.get("row")
        if skey not in sheets_by_key or not isinstance(row, dict):
            errors.append(f"additions[{idx_i}]: invalid sheet {skey!r} or row")
            continue
        rid = row.get("id")
        if not _is_nonempty_str(rid):
            errors.append(f"additions[{idx_i}]: missing row.id")
            continue
        if row.get("mod") not in ALLOWED_MODS:
            errors.append(f"additions[{idx_i}] ({rid}): invalid mod {row.get('mod')!r}")
            continue
        if row.get("p_grp") not in ALLOWED_PGRP:
            errors.append(f"additions[{idx_i}] ({rid}): invalid p_grp {row.get('p_grp')!r}")
            continue
        if "released" in row and not _is_valid_released_date(row["released"]):
            errors.append(f"additions[{idx_i}] ({rid}): invalid released date {row.get('released')!r}")
            continue
        sh_rows = sheets_by_key[skey]["rows"]
        if rid in existing_by_id:
            old_skey, old_pos, old_row = existing_by_id[rid]
            if old_skey != skey:
                errors.append(f"additions[{idx_i}] ({rid}): sheet mismatch {skey} != {old_skey}")
                continue
            slug = row.get("slug") or old_row.get("slug") or make_slug(row.get("model") or rid, used_slugs)
            new_row = {**row, "slug": slug}
            sh_rows[old_pos] = new_row
            existing_by_id[rid] = (skey, old_pos, new_row)
        else:
            slug = row.get("slug") or make_slug(row.get("model") or rid, used_slugs)
            used_slugs.add(slug)
            new_row = {**row, "slug": slug}
            sh_rows.append(new_row)
            existing_by_id[rid] = (skey, len(sh_rows) - 1, new_row)
        upserted += 1

    if errors:
        for e in errors[:25]:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1

    now_iso = dt.datetime.now(KST).strftime("%Y-%m-%dT%H:%M:%S+09:00")
    sheet_counts: dict[str, int] = {}
    mod_counts: Counter[str] = Counter()
    total_gb_dec = Decimal("0")
    total_items = 0
    runnable_items = 0
    index_rows = []
    arch_fams = set((tax.get("archFamilies") or {}).keys())

    for sh in cat["sheets"]:
        skey = sh["key"]
        rows = sh["rows"]
        sheet_counts[skey] = len(rows)
        for r in rows:
            total_items += 1
            total_gb_dec += Decimal(str(r.get("orig_gb") or 0))
            mod_counts[r["mod"]] += 1
            inf = r.get("inf") or {}
            if inf.get("runnable"):
                runnable_items += 1
            fam = (r.get("arch") or {}).get("family")
            if fam and fam not in arch_fams:
                errors.append(f"dangling arch family {fam!r} on {r['id']}")
            index_rows.append(build_catalog_index_row(skey, r))

    total_gb = float(round(total_gb_dec, 2))
    cat["generatedAt"] = now_iso
    cat["stats"] = {
        "totalItems": total_items,
        "runnableItems": runnable_items,
        "totalOrigGb": total_gb,
        "sheetCounts": sheet_counts,
        "modalityCounts": dict(sorted(mod_counts.items())),
    }
    catalog_index_v3 = {
        "schemaVersion": "3.0.0",
        "generatedAt": now_iso,
        "xlsxName": cat["xlsxName"],
        "stats": cat["stats"],
        "sheets": [{k: s[k] for k in ("key", "name", "label", "icon", "desc")} for s in cat["sheets"]],
        "rows": index_rows,
    }

    leaks = validate_leaks("catalog.json", json.dumps(cat, ensure_ascii=False))
    if errors or leaks:
        for e in errors + leaks:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1

    write_json(OUT_DATA / "catalog.json", cat)
    write_json(OUT_DATA / "catalog-index.json", catalog_index_v3)
    for sh in cat["sheets"]:
        write_json(OUT_DATA / "sheets" / f"{sh['key']}.json", {"schemaVersion": "3.0.0", **sh})

    print(
        f"ADDITIONS APPLIED OK: {upserted} upserted -> {total_items} items ({runnable_items} runnable) · "
        f"{total_gb:,.2f} GB · leaks=0"
    )
    return build_derived_artifacts()


def main() -> int:
    ap = argparse.ArgumentParser(description="Export & validate v3 split JSON data and derived LLM artifacts")
    ap.add_argument("--src-dir", default=os.environ.get("ARK_V2_PUBLIC_DIR", ""), help="Source v2 public-release directory")
    ap.add_argument("--apply-additions", action="store_true", help="Idempotently apply pipeline/catalog-additions.json onto public/data/catalog.json and rebuild derived artifacts")
    ap.add_argument("--build-derived", action="store_true", help="Build llms.txt, llms-catalog.jsonl, public schemas/LICENSE & update manifest.json from existing public/data")
    ap.add_argument("--validate-only", action="store_true", help="Validate existing public/data/*.json and derived artifacts without writing")
    ap.add_argument("--check-dist", action="store_true", help="Validate built dist/ allowlist, zero leaks, and zero forbidden probing APIs")
    args = ap.parse_args()

    if args.validate_only and args.check_dist:
        rc = validate_existing()
        return rc if rc != 0 else validate_dist()
    if args.validate_only:
        return validate_existing()
    if args.check_dist:
        return validate_dist()
    if args.apply_additions:
        return apply_catalog_additions()
    if args.build_derived:
        return build_derived_artifacts()
    if not args.src_dir:
        return validate_existing()

    src_public = Path(args.src_dir).expanduser().resolve()
    cat_src = load_window_json(src_public / "data" / "catalog.js", "ARK_DATA")
    tax_src = load_window_json(src_public / "data" / "taxonomy.js", "ARK_TAXONOMY")

    now_iso = dt.datetime.now(KST).strftime("%Y-%m-%dT%H:%M:%S+09:00")
    used_slugs: set[str] = set()
    sheet_counts: dict[str, int] = {}
    mod_counts: Counter[str] = Counter()
    total_gb_dec = Decimal("0")
    total_items = 0
    runnable_items = 0
    sheets_v3 = []
    index_rows = []
    errors: list[str] = []

    for sh in cat_src["sheets"]:
        skey = sh["key"]
        rows_v3 = []
        for r in sh["rows"]:
            if r.get("mod") not in ALLOWED_MODS:
                errors.append(f"invalid mod on {r.get('id')}: {r.get('mod')}")
            if r.get("p_grp") not in ALLOWED_PGRP:
                errors.append(f"invalid p_grp on {r.get('id')}: {r.get('p_grp')}")
            slug = make_slug(r.get("model") or r.get("id"), used_slugs)
            row_v3 = {**r, "slug": slug}
            rows_v3.append(row_v3)
            total_items += 1
            total_gb_dec += Decimal(str(r.get("orig_gb") or 0))
            mod_counts[r["mod"]] += 1
            inf = r.get("inf") or {}
            if inf.get("runnable"):
                runnable_items += 1
            index_rows.append(
                {
                    "id": r["id"],
                    "slug": slug,
                    "sheet": skey,
                    "no": r["no"],
                    "cat": r["cat"],
                    "model": r["model"],
                    "mod": r["mod"],
                    "sub": r["sub"],
                    "orig_gb": r["orig_gb"],
                    "prec": r["prec"],
                    "p_grp": r["p_grp"],
                    "lic": r["lic"],
                    "runnable": bool(inf.get("runnable")),
                    "role": inf.get("role", ""),
                    "domains": inf.get("domains", []),
                    "params_b": inf.get("params_b", 0),
                    "active_b": inf.get("active_b", 0),
                    "is_moe": bool(inf.get("is_moe")),
                    "max_ctx_k": inf.get("max_ctx_k", 0),
                    "family": (r.get("arch") or {}).get("family"),
                }
            )
        sheet_counts[skey] = len(rows_v3)
        sheets_v3.append({k: sh[k] for k in ("key", "name", "label", "icon", "desc")} | {"rows": rows_v3})

    total_gb = float(round(total_gb_dec, 2))
    catalog_v3 = {
        "schemaVersion": "3.0.0",
        "generatedAt": now_iso,
        "xlsxName": cat_src["xlsxName"],
        "stats": {
            "totalItems": total_items,
            "runnableItems": runnable_items,
            "totalOrigGb": total_gb,
            "sheetCounts": sheet_counts,
            "modalityCounts": dict(sorted(mod_counts.items())),
        },
        "sheets": sheets_v3,
    }
    taxonomy_v3 = {**tax_src, "schemaVersion": "3.0.0", "generatedAt": now_iso}
    catalog_index_v3 = {
        "schemaVersion": "3.0.0",
        "generatedAt": now_iso,
        "xlsxName": cat_src["xlsxName"],
        "stats": catalog_v3["stats"],
        "sheets": [{k: s[k] for k in ("key", "name", "label", "icon", "desc")} for s in sheets_v3],
        "rows": index_rows,
    }

    arch_fams = set(taxonomy_v3["archFamilies"].keys())
    for sh in sheets_v3:
        for r in sh["rows"]:
            fam = (r.get("arch") or {}).get("family")
            if fam and fam not in arch_fams:
                errors.append(f"dangling arch family {fam!r} on {r['id']}")

    leaks = validate_leaks("catalog.json", json.dumps(catalog_v3, ensure_ascii=False)) + validate_leaks(
        "taxonomy.json", json.dumps(taxonomy_v3, ensure_ascii=False)
    )
    if errors or leaks:
        for e in errors + leaks:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1

    OUT_PUBLIC.mkdir(parents=True, exist_ok=True)
    for rel, obj in [
        ("data/catalog.json", catalog_v3),
        ("data/catalog-index.json", catalog_index_v3),
        ("data/taxonomy.json", taxonomy_v3),
    ]:
        write_json(OUT_PUBLIC / rel, obj)
    for sh in sheets_v3:
        rel = f"data/sheets/{sh['key']}.json"
        write_json(OUT_PUBLIC / rel, {"schemaVersion": "3.0.0", **sh})

    xlsx_cand = str(cat_src.get("xlsxName") or "")
    if not XLSX_NAME_RE.match(xlsx_cand):
        print(f"ERROR: invalid xlsxName {xlsx_cand!r}", file=sys.stderr)
        return 1
    xlsx_src = (src_public / xlsx_cand).resolve()
    xlsx_dst = (OUT_PUBLIC / xlsx_cand).resolve()
    if not xlsx_src.is_relative_to(src_public) or not xlsx_dst.is_relative_to(OUT_PUBLIC.resolve()):
        print(f"ERROR: xlsx path escapes root: {xlsx_cand!r}", file=sys.stderr)
        return 1
    if xlsx_src.exists():
        shutil.copy2(xlsx_src, xlsx_dst)

    print(f"EXPORT v3 OK: {total_items} items ({runnable_items} runnable) · {total_gb:,.2f} GB · leaks=0")
    return build_derived_artifacts()


if __name__ == "__main__":
    raise SystemExit(main())
