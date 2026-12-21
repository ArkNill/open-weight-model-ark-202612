#!/usr/bin/env python3
"""export_v3_data.py — Public Data Pipeline (v2 JS bundle -> Schema-validated v3 split JSON).

Usage:
  python3 -I -B pipeline/export_v3_data.py --src-dir <v2_public_release_dir>
  python3 -I -B pipeline/export_v3_data.py --validate-only
"""
from __future__ import annotations

import argparse
import datetime as dt
from decimal import Decimal
import gzip
import hashlib
import json
import math
import os
import re
import shutil
import sys
import urllib.parse
from collections import Counter
from pathlib import Path

KST = dt.timezone(dt.timedelta(hours=9))
REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PUBLIC = REPO_ROOT / "public"
OUT_DATA = OUT_PUBLIC / "data"
SCHEMAS_DIR = REPO_ROOT / "schemas"

ALLOWED_MODS = {"3D/비전", "과학/바이오", "멀티모달", "음성", "이미지/영상", "텍스트"}
ALLOWED_PGRP = {"bf16", "compound", "dataset", "native", "unreleased"}
REQUIRED_SHEETS = ("s1", "s2", "s3", "s4")
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9._-]*$")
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

LEAK_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("local-unix-home", re.compile(r"/home/[a-z0-9_.-]+/", re.I)),
    ("local-macos-home", re.compile(r"/Users/[a-z0-9_.-]+/", re.I)),
    ("local-win-home", re.compile(r"C:\\Users\\", re.I)),
    ("cgnat-vpn-ip", re.compile(r"\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b")),
    ("hf-token", re.compile(r"\bhf_[A-Za-z0-9]{20,}\b")),
    ("github-token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b")),
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("private-key-pem", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
]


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
    return json.loads(body)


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


def _no_dup_object_pairs_hook(pairs: list[tuple[str, object]]) -> dict[str, object]:
    out: dict[str, object] = {}
    for k, v in pairs:
        if k in out:
            raise ValueError(f"duplicate JSON key: {k!r}")
        out[k] = v
    return out


def load_json_strict(path: Path) -> tuple[str, object]:
    raw = path.read_text(encoding="utf-8")
    obj = json.loads(raw, object_pairs_hook=_no_dup_object_pairs_hook)
    return raw, obj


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


def _run_jsonschema_if_available(cat: dict, tax: dict) -> list[str]:
    try:
        from jsonschema import Draft202012Validator  # type: ignore
    except ImportError:
        return []
    errs: list[str] = []
    for name, data in (("catalog.schema.json", cat), ("taxonomy.schema.json", tax)):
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


def write_json(path: Path, obj: object) -> tuple[int, int, str]:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    path.write_bytes(raw)
    gz = gzip.compress(raw, compresslevel=9)
    return len(raw), len(gz), hashlib.sha256(raw).hexdigest()[:12]


def validate_existing() -> int:
    required_files = [
        OUT_DATA / "catalog.json",
        OUT_DATA / "taxonomy.json",
        OUT_DATA / "catalog-index.json",
        OUT_DATA / "manifest.json",
        *(OUT_DATA / "sheets" / f"{k}.json" for k in REQUIRED_SHEETS),
    ]
    missing = [str(p.relative_to(REPO_ROOT)) for p in required_files if not p.exists()]
    if missing:
        print(f"ERROR: missing public data files: {missing}", file=sys.stderr)
        return 1

    errors: list[str] = []
    loaded: dict[str, object] = {}
    for p in required_files:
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
    manifest = loaded["public/data/manifest.json"]
    assert isinstance(cat, dict) and isinstance(tax, dict) and isinstance(idx, dict) and isinstance(manifest, dict)

    errors.extend(_run_jsonschema_if_available(cat, tax))

    sheets = cat.get("sheets") or []
    sheet_keys = [s.get("key") for s in sheets]
    if sheet_keys != list(REQUIRED_SHEETS):
        errors.append(f"catalog.json: sheet keys must be {list(REQUIRED_SHEETS)}, got {sheet_keys}")

    fams = set((tax.get("archFamilies") or {}).keys())
    seen_ids: set[str] = set()
    seen_slugs: set[str] = set()
    mod_counts: Counter[str] = Counter()
    sheet_counts: dict[str, int] = {}
    total_gb_dec = Decimal("0")
    total_items = 0
    runnable_items = 0

    for sh in sheets:
        skey = sh.get("key", "")
        srows = sh.get("rows") or []
        sheet_counts[skey] = len(srows)
        seen_no: set[int] = set()
        for r in srows:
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

            if not isinstance(slug, str) or not SLUG_RE.match(slug):
                errors.append(f"{rid}: invalid slug {slug!r}")
            elif slug in seen_slugs:
                errors.append(f"{rid}: duplicate slug {slug!r}")
            else:
                seen_slugs.add(slug)

            if not isinstance(no, int) or no < 1 or no in seen_no:
                errors.append(f"{rid}: invalid or duplicate sheet no {no!r}")
            else:
                seen_no.add(no)

            for txt_field in ("model", "link_txt", "cat", "sub"):
                val = r.get(txt_field)
                if not isinstance(val, str) or CTRL_CHAR_RE.search(val):
                    errors.append(f"{rid}: invalid {txt_field}")

            if r.get("mod") not in ALLOWED_MODS:
                errors.append(f"{rid}: invalid mod {r.get('mod')!r}")
            else:
                mod_counts[r["mod"]] += 1

            if r.get("p_grp") not in ALLOWED_PGRP:
                errors.append(f"{rid}: invalid p_grp {r.get('p_grp')!r}")

            gb = r.get("orig_gb")
            if not isinstance(gb, (int, float)) or isinstance(gb, bool) or not math.isfinite(gb) or gb < 0:
                errors.append(f"{rid}: invalid orig_gb {gb!r}")
            else:
                total_gb_dec += Decimal(str(gb))

            url_err = _validate_url(r.get("link_url", ""), ALLOWED_CATALOG_HOSTS)
            if url_err:
                errors.append(f"{rid}: link_url {url_err}")

            inf = r.get("inf") or {}
            nat_gb = inf.get("native_gb")
            if nat_gb is not None and (
                not isinstance(nat_gb, (int, float)) or isinstance(nat_gb, bool) or not math.isfinite(nat_gb) or nat_gb < 0
            ):
                errors.append(f"{rid}: invalid native_gb {nat_gb!r}")
            if inf.get("runnable"):
                runnable_items += 1

            fam = (r.get("arch") or {}).get("family")
            if fam is not None and fam not in fams:
                errors.append(f"{rid}: dangling arch family {fam!r}")

    # Independent stats consistency check
    stats = cat.get("stats") or {}
    if stats.get("totalItems") != total_items:
        errors.append(f"stats.totalItems mismatch: {stats.get('totalItems')} != {total_items}")
    if stats.get("runnableItems") != runnable_items:
        errors.append(f"stats.runnableItems mismatch: {stats.get('runnableItems')} != {runnable_items}")
    if stats.get("sheetCounts") != sheet_counts:
        errors.append(f"stats.sheetCounts mismatch: {stats.get('sheetCounts')} != {sheet_counts}")
    if stats.get("modalityCounts") != dict(sorted(mod_counts.items())):
        errors.append(f"stats.modalityCounts mismatch")
    recomputed_gb = float(round(total_gb_dec, 2))
    if abs(float(stats.get("totalOrigGb", -1)) - recomputed_gb) > 0.02:
        errors.append(f"stats.totalOrigGb mismatch: {stats.get('totalOrigGb')} != {recomputed_gb}")

    # Cross-check index row count
    if len(idx.get("rows") or []) != total_items:
        errors.append(f"catalog-index.json rows mismatch: {len(idx.get('rows') or [])} != {total_items}")

    # Check taxonomy URLs
    tax_raw = (OUT_DATA / "taxonomy.json").read_text(encoding="utf-8")
    for u in re.findall(r"https?://[^\s\"<>]+", tax_raw):
        u_err = _validate_url(u, ALLOWED_TAXONOMY_HOSTS)
        if u_err:
            errors.append(f"taxonomy.json URL {u_err}: {u}")

    # Verify manifest file sizes & sha256_12
    for rel, meta in (manifest.get("files") or {}).items():
        fp = OUT_PUBLIC / rel
        if not fp.exists():
            errors.append(f"manifest.json references missing file: public/{rel}")
            continue
        raw_b = fp.read_bytes()
        if len(raw_b) != meta.get("bytes"):
            errors.append(f"manifest.json bytes mismatch on {rel}: {len(raw_b)} != {meta.get('bytes')}")
        sha = hashlib.sha256(raw_b).hexdigest()[:12]
        if sha != meta.get("sha256_12"):
            errors.append(f"manifest.json sha256_12 mismatch on {rel}: {sha} != {meta.get('sha256_12')}")

    if errors:
        for e in errors[:25]:
            print(f"ERROR: {e}", file=sys.stderr)
        if len(errors) > 25:
            print(f"... and {len(errors) - 25} more errors", file=sys.stderr)
        return 1

    print(
        f"VALIDATE v3 OK: {total_items} items ({runnable_items} runnable) · "
        f"{recomputed_gb:,.2f} GB · {len(fams)} arch families · manifest verified · leaks=0"
    )
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Export & validate v3 split JSON data")
    ap.add_argument("--src-dir", default=os.environ.get("ARK_V2_PUBLIC_DIR", ""), help="Source v2 public-release directory")
    ap.add_argument("--validate-only", action="store_true", help="Validate existing public/data/*.json without re-exporting")
    args = ap.parse_args()

    if args.validate_only or not args.src_dir:
        return validate_existing()

    src_public = Path(args.src_dir).expanduser().resolve()
    cat_src = load_window_json(src_public / "data" / "catalog.js", "ARK_DATA")
    tax_src = load_window_json(src_public / "data" / "taxonomy.js", "ARK_TAXONOMY")

    now_iso = dt.datetime.now(KST).strftime("%Y-%m-%dT%H:%M:%S+09:00")
    used_slugs: set[str] = set()
    sheet_counts: dict[str, int] = {}
    mod_counts: Counter[str] = Counter()
    total_gb = 0.0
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
            total_gb += float(r.get("orig_gb") or 0.0)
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

    catalog_v3 = {
        "schemaVersion": "3.0.0",
        "generatedAt": now_iso,
        "xlsxName": cat_src["xlsxName"],
        "stats": {
            "totalItems": total_items,
            "runnableItems": runnable_items,
            "totalOrigGb": round(total_gb, 2),
            "sheetCounts": sheet_counts,
            "modalityCounts": dict(sorted(mod_counts.items())),
        },
        "sheets": sheets_v3,
    }
    taxonomy_v3 = {"schemaVersion": "3.0.0", "generatedAt": now_iso, **tax_src}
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
    files_meta = {}
    for rel, obj in [
        ("data/catalog.json", catalog_v3),
        ("data/catalog-index.json", catalog_index_v3),
        ("data/taxonomy.json", taxonomy_v3),
    ]:
        raw_b, gz_b, sha = write_json(OUT_PUBLIC / rel, obj)
        files_meta[rel] = {"bytes": raw_b, "gzipBytes": gz_b, "sha256_12": sha}
    for sh in sheets_v3:
        rel = f"data/sheets/{sh['key']}.json"
        raw_b, gz_b, sha = write_json(OUT_PUBLIC / rel, {"schemaVersion": "3.0.0", **sh})
        files_meta[rel] = {"bytes": raw_b, "gzipBytes": gz_b, "sha256_12": sha}

    xlsx_src = src_public / cat_src["xlsxName"]
    if xlsx_src.exists():
        shutil.copy2(xlsx_src, OUT_PUBLIC / cat_src["xlsxName"])
        xbytes = xlsx_src.read_bytes()
        files_meta[cat_src["xlsxName"]] = {"bytes": len(xbytes), "sha256_12": hashlib.sha256(xbytes).hexdigest()[:12]}

    manifest = {
        "schemaVersion": "3.0.0",
        "generatedAt": now_iso,
        "stats": catalog_v3["stats"],
        "taxonomyCounts": {
            "engines": len(taxonomy_v3["engines"]),
            "specDecoders": len(taxonomy_v3["specDecoders"]),
            "attentionKernels": len(taxonomy_v3["attentionKernels"]),
            "archFamilies": len(taxonomy_v3["archFamilies"]),
            "roadmapTracks": len(taxonomy_v3["roadmap"]),
            "hwRoofline": len(taxonomy_v3["hwRoofline"]),
        },
        "files": files_meta,
    }
    write_json(OUT_DATA / "manifest.json", manifest)
    print(f"EXPORT v3 OK: {total_items} items ({runnable_items} runnable) · {total_gb:,.2f} GB · leaks=0")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
