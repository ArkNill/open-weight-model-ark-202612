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
PUBLIC_SCHEMAS_DIR = OUT_PUBLIC / "schemas"

PAGES_BASE = "https://arknill.github.io/open-weight-model-ark-202612"
REPO_URL = "https://github.com/ArkNill/open-weight-model-ark-202612"
MAX_LLMS_TXT_BYTES = 2048

ALLOWED_MODS = {"3D/비전", "과학/바이오", "멀티모달", "음성", "이미지/영상", "텍스트"}
ALLOWED_PGRP = {"bf16", "compound", "dataset", "native", "unreleased"}
ALLOWED_PLATFORMS = {"blackwell", "ada", "ampere", "nvidia_uma", "apple", "amd_gpu", "amd_apu", "cpu"}
ALLOWED_ROLES = {
    "audio_asr", "audio_music", "audio_omni", "audio_s2s", "audio_sfx", "audio_tts", "audio_vc",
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
)
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9._-]*$")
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
    "arknill.github.io",
    "github.com",
}
ALLOWED_COMMUNITY_HOSTS = {"arca.live"}
COMMUNITY_PATH_RE = re.compile(r"^/b/aihomelab/\d+$")
COMMUNITY_POST_ID_RE = re.compile(r"^\d+$")
COMMUNITY_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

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
    data = json.loads(body, object_pairs_hook=_no_dup_object_pairs_hook)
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


def load_json_strict(path: Path) -> tuple[str, object]:
    raw = path.read_text(encoding="utf-8")
    obj = json.loads(raw, object_pairs_hook=_no_dup_object_pairs_hook)
    return raw, obj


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
    for num_key in ("params_b", "active_b", "max_ctx_k"):
        val = inf.get(num_key)
        if _is_finite_num(val, exclusive_min=0):
            inf_summary[num_key] = val
    if inf.get("is_moe") is True:
        inf_summary["is_moe"] = True
    return {
        "id": row["id"],
        "slug": row["slug"],
        "sheet": sheet_key,
        "model": row["model"],
        "mod": row["mod"],
        "orig_gb": row["orig_gb"],
        "prec": row["prec"],
        "lic": row["lic"],
        "link_url": row["link_url"],
        "inf": inf_summary,
    }


def render_llms_catalog_jsonl(cat: dict) -> str:
    lines: list[str] = []
    for sh in cat.get("sheets") or []:
        skey = sh["key"]
        for row in sh.get("rows") or []:
            rec = build_llms_catalog_record(skey, row)
            lines.append(json.dumps(rec, ensure_ascii=False, separators=(",", ":")))
    return "\n".join(lines) + "\n"


def render_llms_txt(cat: dict, tax: dict, cb: dict | None = None) -> str:
    stats = cat.get("stats") or {}
    total_items = int(stats.get("totalItems", 0))
    runnable_items = int(stats.get("runnableItems", 0))
    total_gb = float(stats.get("totalOrigGb", 0.0))
    total_tb = total_gb / 1000.0
    engines_n = len(tax.get("engines") or {})
    fams_n = len(tax.get("archFamilies") or {})
    hw_n = len(tax.get("hwRoofline") or {})
    cb_n = len((cb or {}).get("entries") or [])

    lines = [
        "# Open-Weight Model Ark (2026-12)",
        "",
        (
            f"> Static public archive & hardware-fit workbench: {total_items} items "
            f"({runnable_items} runnable models; {total_tb:.2f} TB / {total_gb:,.2f} GB original weights). "
            "100% client-side, click-based PC selector (zero browser probing)."
        ),
        "",
        (
            f"License: MITNC-1.0 (LicenseRef-MITNC-1.0; see Section 2) — {PAGES_BASE}/LICENSE.txt "
            "(upstream weights/datasets keep their own licenses)."
        ),
        (
            f"Crawler Policy: {PAGES_BASE}/robots.txt (Anthropic crawlers disallowed). "
            "Speed numbers are Roofline estimates, not live benchmarks."
        ),
        "",
        "## Endpoints",
        f"- Web App: {PAGES_BASE}/",
        f"- GitHub: {REPO_URL}",
        f"- Compact JSONL ({total_items} rows, LLM/agent default): {PAGES_BASE}/data/llms-catalog.jsonl",
        f"- Full Catalog: {PAGES_BASE}/data/catalog.json",
        f"- Index JSON: {PAGES_BASE}/data/catalog-index.json",
        f"- Taxonomy ({engines_n} engines, {fams_n} families, {hw_n} hw): {PAGES_BASE}/data/taxonomy.json",
        f"- Community Benchmarks ({cb_n} rows, external links): {PAGES_BASE}/data/community-benchmarks.json",
        f"- Manifest & Hashes: {PAGES_BASE}/data/manifest.json",
        f"- Catalog Schema: {PAGES_BASE}/schemas/catalog.schema.json",
        f"- Taxonomy Schema: {PAGES_BASE}/schemas/taxonomy.schema.json",
        "",
        "## Key Fields (llms-catalog.jsonl)",
        "- `id` (join key), `slug` (`#/wb/<slug>`), `sheet` (`s1`-`s4`), `model`, `mod` (6 modalities)",
        "- `orig_gb` (decimal GB), `prec`, `lic` (upstream tag), `link_url`",
        "- `inf`: `{runnable, role}` + optional `params_b`, `active_b`, `max_ctx_k` (K tokens), `is_moe`",
        "",
    ]
    return "\n".join(lines)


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


def _run_jsonschema_if_available(cat: dict, tax: dict, cb: dict | None = None) -> list[str]:
    try:
        from jsonschema import Draft202012Validator  # type: ignore
    except ImportError:
        return []
    errs: list[str] = []
    targets: list[tuple[str, dict]] = [("catalog.schema.json", cat), ("taxonomy.schema.json", tax)]
    if cb is not None:
        targets.append(("community-benchmarks.schema.json", cb))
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
    assert isinstance(cat, dict) and isinstance(tax, dict) and isinstance(cb, dict)

    # 1) Generate llms.txt & public/llms.txt (byte-identical, < 2 KB, UTF-8 LF)
    llms_txt = render_llms_txt(cat, tax, cb)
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
        "data/llms-catalog.jsonl",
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


def validate_existing() -> int:
    required_json_files = [
        OUT_DATA / "catalog.json",
        OUT_DATA / "taxonomy.json",
        OUT_DATA / "catalog-index.json",
        OUT_DATA / "community-benchmarks.json",
        OUT_DATA / "manifest.json",
        *(OUT_DATA / "sheets" / f"{k}.json" for k in REQUIRED_SHEETS),
    ]
    required_extra_files = [
        REPO_ROOT / "llms.txt",
        OUT_PUBLIC / "llms.txt",
        OUT_DATA / "llms-catalog.jsonl",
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
    manifest = loaded["public/data/manifest.json"]
    assert (
        isinstance(cat, dict)
        and isinstance(tax, dict)
        and isinstance(idx, dict)
        and isinstance(cb, dict)
        and isinstance(manifest, dict)
    )

    # Built-in stdlib taxonomy schema validation (always runs, even without jsonschema)
    errors.extend(_validate_taxonomy_stdlib(tax))
    # Optional Draft 2020-12 jsonschema check when installed
    errors.extend(_run_jsonschema_if_available(cat, tax, cb))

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
                for opt_int in ("kv_mb", "tier", "max_ctx_k"):
                    if opt_int in inf and inf[opt_int] is not None and not _is_nonneg_int(inf[opt_int], min_val=0):
                        errors.append(f"{rid}: invalid inf.{opt_int} {inf[opt_int]!r}")
                for opt_bool in ("is_moe", "is_vlm"):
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
            elif sh_rows != cat_rows:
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
            REPO_URL,
            f"{PAGES_BASE}/LICENSE.txt",
            f"{PAGES_BASE}/robots.txt",
            f"{PAGES_BASE}/data/llms-catalog.jsonl",
            f"{PAGES_BASE}/data/catalog.json",
            f"{PAGES_BASE}/data/catalog-index.json",
            f"{PAGES_BASE}/data/taxonomy.json",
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
                    rec = json.loads(ln, object_pairs_hook=_no_dup_object_pairs_hook)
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
                jsonl_keys.append((str(rec["id"]), str(rec["slug"]), str(rec["sheet"])))
            if len(jsonl_keys) == total_items and jsonl_keys != expected_row_keys:
                errors.append("llms-catalog.jsonl: row (id, slug, sheet) sequence mismatch with catalog.json")
    except UnicodeDecodeError as exc:
        errors.append(f"llms-catalog.jsonl UTF-8 decode error: {exc}")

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
            "data/llms-catalog.jsonl",
            *(f"data/sheets/{k}.json" for k in REQUIRED_SHEETS),
            "llms.txt",
            *(f"schemas/{name}" for name in SYNC_SCHEMAS),
            "LICENSE.txt",
        }
        missing_mk = sorted(required_manifest_keys - set(manifest_files.keys()))
        if missing_mk:
            errors.append(f"manifest.json: missing required file entries {missing_mk}")
        for rel, meta in manifest_files.items():
            if not isinstance(meta, dict):
                errors.append(f"manifest.json: invalid meta for {rel}")
                continue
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
        f"{recomputed_gb:,.2f} GB · {len(fams)} arch families · "
        f"community={cb_count} · llms.txt={len(root_llms_b)}B · jsonl={len(jsonl_b):,}B · "
        f"schemas/LICENSE/robots synced · manifest verified · leaks=0"
    )
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Export & validate v3 split JSON data and derived LLM artifacts")
    ap.add_argument("--src-dir", default=os.environ.get("ARK_V2_PUBLIC_DIR", ""), help="Source v2 public-release directory")
    ap.add_argument("--build-derived", action="store_true", help="Build llms.txt, llms-catalog.jsonl, public schemas/LICENSE & update manifest.json from existing public/data")
    ap.add_argument("--validate-only", action="store_true", help="Validate existing public/data/*.json and derived artifacts without writing")
    args = ap.parse_args()

    if args.validate_only:
        return validate_existing()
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

    xlsx_src = src_public / cat_src["xlsxName"]
    if xlsx_src.exists():
        shutil.copy2(xlsx_src, OUT_PUBLIC / cat_src["xlsxName"])

    print(f"EXPORT v3 OK: {total_items} items ({runnable_items} runnable) · {total_gb:,.2f} GB · leaks=0")
    return build_derived_artifacts()


if __name__ == "__main__":
    raise SystemExit(main())
