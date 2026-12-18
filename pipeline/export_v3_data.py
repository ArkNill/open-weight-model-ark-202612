#!/usr/bin/env python3
"""export_v3_data.py — Public Data Pipeline (v2 JS bundle -> Schema-validated v3 split JSON).

Usage:
  python3 -I -B pipeline/export_v3_data.py --src-dir <v2_public_release_dir>
  python3 -I -B pipeline/export_v3_data.py --validate-only
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import json
import os
import re
import shutil
import sys
from collections import Counter
from pathlib import Path

KST = dt.timezone(dt.timedelta(hours=9))
REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PUBLIC = REPO_ROOT / "public"
OUT_DATA = OUT_PUBLIC / "data"

ALLOWED_MODS = {"3D/비전", "과학/바이오", "멀티모달", "음성", "이미지/영상", "텍스트"}
ALLOWED_PGRP = {"bf16", "compound", "dataset", "native", "unreleased"}

LEAK_PATTERNS = [
    r"/home/[a-z0-9_.-]+/",
    r"/Users/[a-z0-9_.-]+/",
    r"C:\\Users\\",
    r"D10_ARCHIVE",
    r"ModelArk_20261210",
    r"civitai_token",
    r"\bNSFW\b",
    r"한국\s*모델\s*제외",
    r"내부\s*연구\s*전용",
    r"\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b",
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
    for pat in LEAK_PATTERNS:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            hits.append(f"{label}: matched /{pat}/ -> {m.group(0)!r}")
    return hits


def write_json(path: Path, obj: object) -> tuple[int, int, str]:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    path.write_bytes(raw)
    gz = gzip.compress(raw, compresslevel=9)
    return len(raw), len(gz), hashlib.sha256(raw).hexdigest()[:12]


def validate_existing() -> int:
    cat_path = OUT_DATA / "catalog.json"
    tax_path = OUT_DATA / "taxonomy.json"
    if not cat_path.exists() or not tax_path.exists():
        print("ERROR: public/data/{catalog,taxonomy}.json missing", file=sys.stderr)
        return 1
    cat_raw = cat_path.read_text(encoding="utf-8")
    tax_raw = tax_path.read_text(encoding="utf-8")
    cat = json.loads(cat_raw)
    tax = json.loads(tax_raw)
    leaks = validate_leaks("catalog.json", cat_raw) + validate_leaks("taxonomy.json", tax_raw)
    if leaks:
        for e in leaks:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1
    rows = [r for s in cat["sheets"] for r in s["rows"]]
    fams = set(tax["archFamilies"].keys())
    bad = [r["id"] for r in rows if (r.get("arch") or {}).get("family") not in (None, *fams)]
    if bad:
        print(f"ERROR: dangling arch families: {bad[:10]}", file=sys.stderr)
        return 1
    print(f"VALIDATE v3 OK: {len(rows)} items · {len(fams)} arch families · leaks=0")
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
