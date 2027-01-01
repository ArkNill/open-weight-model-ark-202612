#!/usr/bin/env python3
"""build_xray_data.py — Extract & build real-weight Layer & Expert X-Ray metadata.

Strictly public, unauthenticated Hugging Face metadata only:
  1. /api/models/<repo> (commit SHA, file list, sizes, safetensors summary)
  2. config.json
  3. model.safetensors.index.json + strict 2-step HTTP Range safetensors headers
     (Range 0-7 -> validate 206 + Content-Range + header_len -> Range 8..7+N)

Zero credentials or private paths are ever read or emitted into public/data/.

Usage:
  python3 -I -B pipeline/build_xray_data.py --self-test
  python3 -I -B pipeline/build_xray_data.py --fetch --cache-dir <dir> [--limit N] [--force]
  python3 -I -B pipeline/build_xray_data.py --patch-unprobed --cache-dir <dir>
  python3 -I -B pipeline/build_xray_data.py --build --cache-dir <dir>
"""
from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import json
import math
import re
import shutil
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

KST = dt.timezone(dt.timedelta(hours=9))
REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DATA = REPO_ROOT / "public" / "data"
CATALOG_PATH = PUBLIC_DATA / "catalog.json"
XRAY_INDEX_OUT = PUBLIC_DATA / "xray-index.json"
XRAY_JSONL_OUT = PUBLIC_DATA / "xray-summary.jsonl"
XRAY_DETAIL_DIR = PUBLIC_DATA / "xray"
SCHEMA_SRC = REPO_ROOT / "schemas" / "xray.schema.json"
SCHEMA_PUBLIC = REPO_ROOT / "public" / "schemas" / "xray.schema.json"

USER_AGENT = "OpenWeightModelArk-XRay/1.1 (+https://arknill.github.io/open-weight-model-ark-202612/)"
MAX_FULL_SHARDS = 48
MAX_REP_SHARDS = 28
MAX_HEADER_BYTES = 64 * 1024 * 1024

LLM_TARGET_CATS = {
    "공식 LLM",
    "초대형 MoE (T1)",
    "초대형 MoE (T2)",
    "확산 LLM",
    "수학/과학",
}

EXCLUDED_TARGET_CATS = {"RAG"}
RELEASED_RE = re.compile(r"^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?\Z")

ROLE_KEYS = (
    "embed",
    "lm_head",
    "norm",
    "attn",
    "linear_mixer",
    "router",
    "shared_expert",
    "routed_expert",
    "dense_ffn",
    "memory_table",
    "mtp",
    "vision",
    "audio",
    "other",
)

# Known safetensors storage dtypes -> exact storage width in bits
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

# Unambiguous quantization auxiliary tensors (never standalone trainable weights)
STRICT_QUANT_AUX_RE = re.compile(
    r"(?:^|\.)("
    r"weight_scale(?:_inv|_2)?|"
    r"input_scale|output_scale|act_scale|activation_scale|"
    r"weight_global_scale|input_global_scale|"
    r"k_scale|v_scale|q_scale|kv_scale|"
    r"qscale_weight|qscale_act|"
    r"scale_inv|scales|qzeros|zeros|g_idx|"
    r".*_(?:scales|scale_inv|weight_scale|input_scale|act_scale|activation_scale|scale_2|global_scale|proj_scale|qscale_weight|qscale_act|amax|outer_scale_denominator)|"
    r".*\.(?:scales|scale_inv|weight_scale(?:_inv)?|qscale_weight|qscale_act|amax|outer_scale_denominator)"
    r")$",
    re.IGNORECASE,
)

# Bare ".scale" is ambiguous (e.g., Gemma 4 BF16 router.scale is trainable weight, DeepSeek F8_E8M0 *.scale is quant scale!)
BARE_SCALE_RE = re.compile(r"(?:^|\.)scale$", re.IGNORECASE)

# Non-parameter integer/metadata buffers (counted in bytes, 0 trainable params, excluded from mixedPrecision)
BUFFER_RE = re.compile(
    r"(?:^|\.)("
    r"weight_shape|offsets|vocab_sizes|multipliers|tid2eid|"
    r"inv_freq|position_ids|num_batches_tracked|rotary_emb\.inv_freq|"
    r"hash_table|prime_table|ngram_offsets|table_offsets|"
    r"(?:[a-z0-9_]*_)?lookup_table|(?:[a-z0-9_]*_)?model_proto"
    r")$",
    re.IGNORECASE,
)

# Layer index extraction across diverse model naming schemes
LAYER_RE_LIST = [
    re.compile(r"(?:^|\.)layers\.(\d+)\."),
    re.compile(r"(?:^|\.)(?:blocks|h|decoder\.layers|transformer\.h|backbone\.layers|transformer\.layers)\.(\d+)\."),
    re.compile(r"(?:^|\.)(?:mtp|nextn|mtp_dspark)\.(?:layers\.)?(\d+)\."),
]

# IMPORTANT: Group 1 captures leading dot or start-of-string so substitution NEVER eats the dot!
EXPERT_IDX_RE = re.compile(
    r"(^|\.)(experts|routed_experts|switch_mlp\.experts|moe_experts)\.(\d+)\."
)
SHARD_IDX_RE = re.compile(r"(^|\.)shard_(\d+)(?=\.|$)")


def now_iso() -> str:
    return dt.datetime.now(KST).isoformat(timespec="seconds")


SAFE_HF_REPO_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*$")
SAFE_HF_SHA_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
SAFE_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9._-]*$")
ALLOWED_HF_HOSTS = {
    "huggingface.co",
    "hf.co",
}
ALLOWED_HF_HOST_SUFFIXES = (
    ".huggingface.co",
    ".hf.co",
    ".xethub.hf.co",
)


def _is_allowed_hf_url(url: str) -> bool:
    p = urllib.parse.urlsplit(url)
    if p.scheme != "https" or not p.hostname or p.username or p.password:
        return False
    host = p.hostname.lower().rstrip(".")
    return host in ALLOWED_HF_HOSTS or any(host.endswith(suf) for suf in ALLOWED_HF_HOST_SUFFIXES)


class _SafeHfRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        resolved = urllib.parse.urljoin(req.full_url, str(newurl))
        if not _is_allowed_hf_url(resolved):
            raise urllib.error.URLError(f"Blocked redirect to disallowed host: {resolved}")
        return super().redirect_request(req, fp, code, msg, headers, resolved)


_SAFE_HF_OPENER = urllib.request.build_opener(_SafeHfRedirectHandler())


def _safe_hf_repo_id(repo_id: str | None) -> str | None:
    if not repo_id or not isinstance(repo_id, str):
        return None
    s = repo_id.strip()
    if not SAFE_HF_REPO_RE.match(s) or ".." in s.split("/"):
        return None
    return s


def _safe_hf_sha(sha: str | None) -> str:
    s = str(sha or "main").strip()
    if not SAFE_HF_SHA_RE.match(s) or ".." in s:
        raise ValueError(f"Invalid HF revision sha: {sha!r}")
    return s


def _safe_hf_relpath(filename: str) -> str:
    if not isinstance(filename, str) or not filename or filename.startswith("/") or "\\" in filename:
        raise ValueError(f"Invalid HF relative path: {filename!r}")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in filename):
        raise ValueError(f"Control character in HF relative path: {filename!r}")
    parts = filename.split("/")
    if any(part in ("", ".", "..") for part in parts):
        raise ValueError(f"Path traversal segment in HF relative path: {filename!r}")
    return filename


def _safe_slug_json_path(base_dir: Path, slug: str) -> Path:
    s = str(slug or "").strip()
    if not SAFE_SLUG_RE.match(s) or ".." in s:
        raise ValueError(f"Invalid slug for JSON path: {slug!r}")
    base_res = base_dir.expanduser().resolve()
    cand = (base_res / f"{s}.json").resolve()
    if not cand.is_relative_to(base_res):
        raise ValueError(f"Path escapes target directory: {cand}")
    return cand


def extract_repo_id(row: dict[str, Any]) -> str | None:
    url = str(row.get("link_url") or "")
    m = re.match(r"^https://huggingface\.co/([^/\s]+/[^/\s?#]+)", url)
    if m:
        return _safe_hf_repo_id(m.group(1))
    txt = str(row.get("link_txt") or "").strip()
    return _safe_hf_repo_id(txt)


def _normalize_released(val: Any) -> str | None:
    if not isinstance(val, str):
        return None
    s = val.strip()
    if not s:
        return None
    m = RELEASED_RE.match(s)
    if not m:
        return None
    year = int(m.group(1))
    if m.group(2) is not None:
        month = int(m.group(2))
        if not (1 <= month <= 12):
            return None
        if m.group(3) is not None:
            day = int(m.group(3))
            try:
                dt.date(year, month, day)
            except ValueError:
                return None
    return s


def select_target_rows(catalog: dict[str, Any]) -> list[dict[str, Any]]:
    s1 = None
    for s in catalog.get("sheets", []):
        if s.get("key") == "s1":
            s1 = s.get("rows", [])
            break
    if not s1:
        return []
    targets: list[dict[str, Any]] = []
    seen: set[str] = set()
    for r in s1:
        inf = r.get("inf") or {}
        role = str(inf.get("role") or "").strip().lower()
        cat = str(r.get("cat") or "").strip()
        # contract guard: exclude RAG embedding/rerank models (incl. RAG MoE 1_197, 1_203)
        # even when inf.is_moe=True so the 110-target X-Ray scope (103 dissected + 7 skipped) stays intact.
        if cat in EXCLUDED_TARGET_CATS or role == "rag" or role.startswith("rag_"):
            continue
        if bool(inf.get("is_moe")) or cat in LLM_TARGET_CATS:
            rid = str(r.get("id") or "")
            if rid and rid not in seen:
                seen.add(rid)
                targets.append(r)
    return targets


#
# Strict 2-Step HTTP Range Helpers (Zero Weight Payload Read!)
#


def _parse_content_range(hdr_val: str | None, require_total: bool = False) -> tuple[int, int, int | None] | None:
    if not hdr_val:
        return None
    m = re.match(r"^bytes\s+(\d+)-(\d+)/(\d+|\*)$", hdr_val.strip(), re.IGNORECASE)
    if not m:
        return None
    start, end = int(m.group(1)), int(m.group(2))
    total = int(m.group(3)) if m.group(3) != "*" else None
    if require_total and total is None:
        return None
    if start > end:
        return None
    if total is not None and total <= end:
        return None
    return start, end, total


def _http_get(
    url: str,
    headers: dict[str, str] | None = None,
    timeout: int = 25,
    max_bytes: int | None = None,
    require_206_range: tuple[int, int] | None = None,
) -> tuple[int, bytes, dict[str, str]]:
    if not _is_allowed_hf_url(url):
        return 400, b"", {}
    req_headers = {"User-Agent": USER_AGENT}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers, method="GET")
    for attempt in range(3):
        try:
            with _SAFE_HF_OPENER.open(req, timeout=timeout) as resp:
                status = int(resp.status)
                resp_headers = {k.lower(): v for k, v in resp.headers.items()}
                if require_206_range is not None:
                    req_start, req_end = require_206_range
                    expected_len = req_end - req_start + 1
                    if status != 206:
                        # Server ignored Range header (e.g. returned 200 full file) — abort immediately!
                        return 416, b"", resp_headers
                    cr = _parse_content_range(resp_headers.get("content-range"), require_total=True)
                    if cr is None or cr[0] != req_start or cr[1] != req_end:
                        return 416, b"", resp_headers
                    cl_hdr = resp_headers.get("content-length")
                    if cl_hdr is not None and (not cl_hdr.strip().isdigit() or int(cl_hdr.strip()) != expected_len):
                        return 416, b"", resp_headers
                    # Read strictly bounded expected_len bytes (never over-read into weight payload!)
                    data = resp.read(expected_len)
                    if len(data) != expected_len:
                        return 416, b"", resp_headers
                    return 206, data, resp_headers
                if max_bytes is not None:
                    data = resp.read(max_bytes + 1)
                    if len(data) > max_bytes:
                        return 413, b"", resp_headers
                else:
                    data = resp.read()
                return status, data, resp_headers
        except urllib.error.HTTPError as exc:
            code = int(exc.code)
            if code in (429, 500, 502, 503, 504) and attempt < 2:
                retry_after = exc.headers.get("Retry-After")
                wait_s = float(retry_after) if retry_after and retry_after.isdigit() else (1.5 * (attempt + 1))
                time.sleep(min(wait_s, 10.0))
                continue
            return code, b"", {k.lower(): v for k, v in (exc.headers.items() if exc.headers else [])}
        except (urllib.error.URLError, TimeoutError, OSError):
            if attempt < 2:
                time.sleep(1.5 * (attempt + 1))
                continue
            return 0, b"", {}
    return 0, b"", {}


def _http_get_json(url: str, timeout: int = 25) -> tuple[int, Any]:
    code, body, _ = _http_get(url, {"Accept": "application/json"}, timeout=timeout, max_bytes=32 * 1024 * 1024)
    if code != 200 or not body:
        return code, None
    try:
        return code, json.loads(body.decode("utf-8"))
    except Exception:
        return code, None


def fetch_safetensors_header(repo_id: str, commit_sha: str, filename: str) -> tuple[int, dict[str, Any] | None]:
    """Strict 2-step HF safetensors header read: Range 0-7 -> validate -> Range 8..(7+N).

    Never downloads weight bytes; aborts immediately if server returns 200 or mismatched Content-Range.
    """
    safe_repo = _safe_hf_repo_id(repo_id)
    if not safe_repo:
        return 400, None
    try:
        safe_sha = _safe_hf_sha(commit_sha)
        safe_file = _safe_hf_relpath(filename)
    except ValueError:
        return 400, None
    encoded_path = urllib.parse.quote(safe_file, safe="/")
    url = f"https://huggingface.co/{safe_repo}/resolve/{safe_sha}/{encoded_path}"

    # Step 1: exact 8-byte header length prefix
    code1, len_bytes, hdr1 = _http_get(
        url,
        {"Range": "bytes=0-7"},
        timeout=25,
        require_206_range=(0, 7),
    )
    if code1 != 206 or len(len_bytes) != 8:
        return code1, None
    cr1 = _parse_content_range(hdr1.get("content-range"), require_total=True)
    if cr1 is None or cr1[2] is None:
        return 416, None
    total1 = cr1[2]
    header_len = struct.unpack("<Q", len_bytes)[0]
    if header_len == 0 or header_len > MAX_HEADER_BYTES:
        return 422, None

    # Step 2: exact JSON metadata header bytes [8.. 7 + header_len]
    end_pos = 7 + header_len
    if end_pos >= total1:
        return 422, None
    code2, raw_hdr, hdr2 = _http_get(
        url,
        {"Range": f"bytes=8-{end_pos}"},
        timeout=35,
        require_206_range=(8, end_pos),
    )
    if code2 != 206 or len(raw_hdr) != header_len:
        return code2, None
    cr2 = _parse_content_range(hdr2.get("content-range"), require_total=True)
    if cr2 is None or cr2[2] is None or cr2[2] != total1:
        return 416, None

    try:
        parsed = json.loads(raw_hdr.decode("utf-8"))
        if not isinstance(parsed, dict):
            return 422, None
        return 200, parsed
    except Exception:
        return 422, None


def _pick_index_and_shards(siblings: list[dict[str, Any]]) -> tuple[str | None, list[str], dict[str, int]]:
    file_sizes: dict[str, int] = {}
    for s in siblings:
        rf = str(s.get("rfilename") or "")
        sz = int(s.get("size") or 0)
        if rf:
            file_sizes[rf] = sz

    index_candidates = [
        f for f in file_sizes
        if f.endswith(".safetensors.index.json") and not f.startswith("original/") and not f.startswith("metal/")
    ]
    index_file = None
    if index_candidates:
        def _idx_rank(name: str) -> tuple[int, int, str]:
            depth = name.count("/")
            is_model = 0 if name.endswith("model.safetensors.index.json") else 1
            return (depth, is_model, name)
        index_candidates.sort(key=_idx_rank)
        index_file = index_candidates[0]

    all_st = [
        f for f in file_sizes
        if f.endswith(".safetensors") and not f.startswith("original/") and not f.startswith("metal/")
    ]
    root_st = [f for f in all_st if "/" not in f]
    shards = sorted(root_st if root_st else all_st)
    return index_file, shards, file_sizes


def _get_text_config(cfg: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(cfg, dict):
        return {}
    # Support nested text_config / llm_config / thinker_config.text_config
    for key in ("text_config", "llm_config"):
        sub = cfg.get(key)
        if isinstance(sub, dict) and any(
            k in sub for k in ("num_hidden_layers", "hidden_size", "num_local_experts", "n_routed_experts", "n_layers")
        ):
            merged = dict(cfg)
            merged.update(sub)
            return merged
    thinker = cfg.get("thinker_config")
    if isinstance(thinker, dict):
        sub = thinker.get("text_config")
        if isinstance(sub, dict):
            merged = dict(cfg)
            merged.update(thinker)
            merged.update(sub)
            return merged
    return cfg


def _extract_layer_index(tensor_name: str, num_hidden_layers: int | None) -> tuple[str, int | None]:
    """Isolate non-backbone component prefixes BEFORE extracting backbone layer indices."""
    low = tensor_name.lower()

    # 1. Vision / image / VAE components (incl. bare vision.*, visual_model.*, MiniCPM vpm/resampler)
    if re.search(
        r"(?:^|\.)(vision|visual|visual_model|vision_tower|vision_model|vision_encoder|vision_embedder|vision_aligner|"
        r"image_encoder|image_embed|img_processor|aligner|vae|vit_large_projector|"
        r"multi_modal_projector|mm_projector|vision_projector|visual_projector|"
        r"vit|patch_embed|merger|image_newline|image_start|image_end|embed_vision|vpm|resampler)(?:\.|$)",
        low,
    ):
        return "vision", None

    # 2. Audio / speech / ASR components (incl. Nemotron asr_encoder, Zonos3 wave/refcomp/depth/ctc, MiniCPM apm/tts)
    if re.search(
        r"(?:^|\.)(audio|audio_tower|audio_encoder|audio_model|audio_projector|audio_embed|audio_projection_layer|"
        r"asr_encoder|perception|speech_encoder|speech_tokenizer|talker|code2wav|conformer|embed_audio|apm|tts|"
        r"wave_encoder|refcomp_transformer|refcomp_projection|depth_decoder|depth_queries|ctc_timestamp)(?:\.|$)",
        low,
    ):
        return "audio", None

    # 3. Explicit MTP / speculative drafter prefix (incl. Mistral mtp_dspark.backbone.layers.N, NemoChonk mtp_layers/mtp_linear/mtp_norm, Ling dspark)
    m_mtp = re.search(
        r"(?:^|\.)(mtp|mtp_dspark|nextn|speculative|dspark|mtp_layers)\.(?:backbone\.)?(?:layers\.)?(\d+)\.",
        low,
    )
    if m_mtp:
        return "mtp", int(m_mtp.group(2))
    if re.search(r"(?:^|\.)(mtp|mtp_dspark|nextn|dspark|mtp_layers|mtp_linear|mtp_norm[a-z0-9_]*)(?:\.|$)", low):
        return "mtp", 0

    # 3b.: Auxiliary DFly module paths (e.g. Hy4.1 model.dfly_layers.logit_correction.hidden_norm) must stay in "other", never leak into LM Head
    if re.search(r"(?:^|\.)dfly_layers(?:\.|$)", low):
        return "other", None

    # 4. Backbone transformer / hybrid layer
    for rx in LAYER_RE_LIST[:2]:
        m = rx.search(tensor_name)
        if m:
            idx = int(m.group(1))
            if num_hidden_layers is not None and idx >= num_hidden_layers:
                return "mtp", idx - num_hidden_layers
            return "layer", idx

    # 5. Global O(1) lookup embedding tables outside numbered layers (pure lookup tables only!)
    if re.search(
        r"(?:^|\.)(embed_tokens_per_layer|oe_embed_tokens\d*|ngram_embedding|ple_embedding)(?:\.|$)",
        low,
    ):
        return "memory_table", None

    # 6. Per-layer projection / norm helpers outside layers (linear compute, NOT lookup table!)
    if re.search(r"(?:^|\.)(per_layer_model_projection|per_layer_projection_norm)(?:\.|$)", low):
        return "embedding", None

    # 7. Token embeddings (incl. Nemotron backbone.embeddings & River-1 token_embed)
    if re.search(
        r"(?:^|\.)(embed_tokens|embeddings|embed_table|embed|token_embed|wte|word_embeddings|tok_embeddings|shared\.weight)(?:\.|$)",
        low,
    ):
        return "embedding", None

    # 8. Output head / final norm / hyper-connection mixer / attn_res (incl. Inkling unembed, Zonos3 text_lm_head, River-1 output_proj)
    if re.search(
        r"(?:^|\.)(lm_head|text_lm_head|unembed|output_head|output_proj|diffusion_output_layer|diffusion_markov_head|output|classifier|head|"
        r"norm|ln_f|final_layernorm|norm_f|hidden_norm|hyper_connection_mixer|attn_res)(?:\.|$)",
        low,
    ):
        return "head", None

    return "other", None


def _collapse_tensor_template(tname: str, collapse_block_layers: bool = False) -> str:
    """Collapse experts.0..N -> experts.{E} and shard_0..N -> shard_{S} while PRESERVING dots!"""
    s = EXPERT_IDX_RE.sub(r"\1\2.{E}.", tname)
    s = SHARD_IDX_RE.sub(r"\1shard_{S}", s)
    if collapse_block_layers:
        s = re.sub(
            r"(\.(?:layers|blocks|resblocks|encoder_layers|decoder_layers|h|up|down|mid)\.)\d+(\.)",
            r"\1{B}\2",
            s,
        )
        s = re.sub(r"^(layers|blocks|h)\.\d+\.", r"\1.{B}.", s)
    return s


def _normalize_layer_template(tname: str, lidx: int) -> str:
    """Replace ONLY this layer's index with {L} so identical layers share one lossless profile."""
    s = _collapse_tensor_template(tname)
    s = re.sub(
        rf"((?:^|\.)(?:layers|blocks|h|decoder\.layers|transformer\.h|backbone\.layers|transformer\.layers)\.)({lidx})(\.)",
        r"\1{L}\3",
        s,
        count=1,
    )
    return s


def _strip_layer_prefix(tname: str) -> str:
    s = re.sub(r"^(?:model\.)?(?:language_model\.)?(?:model\.)?(?:llm\.)?(?:backbone\.)?", "", tname)
    s = re.sub(r"^(?:layers|blocks|h|decoder\.layers|transformer\.h|backbone\.layers|transformer\.layers)\.\d+\.", "", s)
    return s


def _select_representative_shards(
    weight_map: dict[str, str],
    shards: list[str],
    cfg: dict[str, Any] | None,
) -> tuple[list[str], str]:
    if len(shards) <= MAX_FULL_SHARDS:
        return list(shards), "all_shards"

    tcfg = _get_text_config(cfg)
    n_layers = tcfg.get("num_hidden_layers") or tcfg.get("n_layers")
    n_layers_int = int(n_layers) if isinstance(n_layers, int) else None

    layer_shards: dict[int, set[str]] = defaultdict(set)
    layer_sig: dict[int, set[str]] = defaultdict(set)
    suffix_first_shard: dict[str, str] = {}
    special_shards: dict[str, list[str]] = defaultdict(list)

    for tname, sh in weight_map.items():
        blk, lidx = _extract_layer_index(tname, n_layers_int)
        norm_suffix = _collapse_tensor_template(tname)
        norm_suffix = re.sub(r"\.\d+\.", ".*.", norm_suffix)
        norm_suffix = re.sub(r"\d+(?=\.|$)", "*", norm_suffix)
        suffix_first_shard.setdefault(norm_suffix, sh)
        if blk == "layer" and lidx is not None:
            layer_shards[lidx].add(sh)
            sig = _collapse_tensor_template(_strip_layer_prefix(tname))
            layer_sig[lidx].add(sig)
        else:
            if sh not in special_shards[blk]:
                special_shards[blk].append(sh)

    chosen: list[str] = []
    chosen_set: set[str] = set()

    def add_shard(sh: str) -> None:
        if sh and sh not in chosen_set:
            chosen_set.add(sh)
            chosen.append(sh)

    for blk in ("embedding", "head", "memory_table", "mtp", "vision", "audio"):
        for sh in special_shards.get(blk, [])[:2]:
            add_shard(sh)

    seen_sigs: set[frozenset[str]] = set()
    rep_layers: list[int] = []
    sorted_layers = sorted(layer_shards.keys())
    if sorted_layers:
        for lidx in sorted_layers:
            fsig = frozenset(layer_sig[lidx])
            if fsig not in seen_sigs:
                seen_sigs.add(fsig)
                rep_layers.append(lidx)
        for anchor in (sorted_layers[0], sorted_layers[len(sorted_layers) // 2], sorted_layers[-1]):
            if anchor not in rep_layers:
                rep_layers.append(anchor)

    layer_types = tcfg.get("layer_types")
    if isinstance(layer_types, list):
        seen_lt: set[str] = set()
        for idx, lt in enumerate(layer_types):
            lts = str(lt)
            if lts not in seen_lt and idx in layer_shards:
                seen_lt.add(lts)
                if idx not in rep_layers:
                    rep_layers.append(idx)

    for lidx in rep_layers:
        shs = sorted(layer_shards[lidx])
        if shs:
            add_shard(shs[0])
            if len(shs) > 1 and len(chosen) < MAX_REP_SHARDS:
                add_shard(shs[len(shs) // 2])
            if len(shs) > 2 and len(chosen) < MAX_REP_SHARDS:
                add_shard(shs[-1])
        if len(chosen) >= MAX_REP_SHARDS:
            break

    for sh in suffix_first_shard.values():
        add_shard(sh)
        if len(chosen) >= MAX_REP_SHARDS + 10:
            break

    if shards:
        add_shard(shards[0])
        add_shard(shards[-1])

    return chosen[: MAX_REP_SHARDS + 12], "representative_shards"


def fetch_one_repo(row: dict[str, Any], cache_dir: Path, force: bool = False) -> dict[str, Any]:
    slug = str(row["slug"])
    repo_id = extract_repo_id(row)
    out_path = _safe_slug_json_path(cache_dir, slug)
    if out_path.exists() and not force:
        try:
            existing = json.loads(out_path.read_text(encoding="utf-8"))
            if existing.get("cacheVersion") in (1, 2) and existing.get("repoId") == repo_id:
                sh_cnt = len(existing.get("shards") or [])
                hdr_cnt = len(existing.get("headers") or {})
                if not (existing.get("status") == "ok" and sh_cnt <= MAX_FULL_SHARDS and hdr_cnt < sh_cnt):
                    return existing
        except Exception:
            pass

    rec: dict[str, Any] = {
        "cacheVersion": 2,
        "headerReadMode": "strict_2step_range_206",
        "id": row["id"],
        "slug": slug,
        "model": row["model"],
        "repoId": repo_id,
        "probedAt": now_iso(),
        "status": "error",
        "statusNote": None,
        "commitSha": None,
        "gated": False,
        "apiSafetensors": None,
        "config": None,
        "indexFile": None,
        "weightMap": None,
        "shards": [],
        "shardSizes": {},
        "headerCoverage": "none",
        "headers": {},
    }
    if not repo_id:
        rec["statusNote"] = "No Hugging Face repo ID"
        out_path.write_text(json.dumps(rec, ensure_ascii=False), encoding="utf-8")
        return rec

    api_url = f"https://huggingface.co/api/models/{repo_id}?blobs=true"
    code, api_data = _http_get_json(api_url, timeout=25)
    if code in (401, 403):
        rec["status"] = "gated"
        rec["gated"] = True
        rec["statusNote"] = f"HTTP {code} (gated or private repo)"
        out_path.write_text(json.dumps(rec, ensure_ascii=False), encoding="utf-8")
        return rec
    if code != 200 or not isinstance(api_data, dict):
        rec["status"] = "error"
        rec["statusNote"] = f"HF API HTTP {code}"
        out_path.write_text(json.dumps(rec, ensure_ascii=False), encoding="utf-8")
        return rec

    sha = _safe_hf_sha(str(api_data.get("sha") or "main"))
    rec["commitSha"] = sha
    rec["gated"] = bool(api_data.get("gated"))
    if isinstance(api_data.get("safetensors"), dict):
        rec["apiSafetensors"] = api_data["safetensors"]

    siblings = api_data.get("siblings") or []
    index_file, shards, file_sizes = _pick_index_and_shards(siblings)
    if index_file is not None:
        index_file = _safe_hf_relpath(index_file)
    shards = [_safe_hf_relpath(sh) for sh in shards]
    rec["indexFile"] = index_file
    rec["shards"] = shards
    rec["shardSizes"] = {sh: file_sizes.get(sh, 0) for sh in shards}
    gguf_files = [f for f in file_sizes if f.endswith(".gguf")]

    cfg_candidates = [f for f in ("config.json", "params.json", "model_index.json") if f in file_sizes]
    cfg_file = _safe_hf_relpath(cfg_candidates[0] if cfg_candidates else "config.json")
    cfg_url = f"https://huggingface.co/{repo_id}/resolve/{sha}/{cfg_file}"
    cfg_code, cfg_data = _http_get_json(cfg_url, timeout=25)
    if cfg_code in (401, 403):
        rec["status"] = "gated"
        rec["gated"] = True
        rec["statusNote"] = f"Gated repo (config HTTP {cfg_code})"
        out_path.write_text(json.dumps(rec, ensure_ascii=False), encoding="utf-8")
        return rec
    if cfg_code == 200 and isinstance(cfg_data, dict):
        rec["config"] = cfg_data

    if not shards:
        if gguf_files:
            rec["status"] = "gguf_only"
            rec["statusNote"] = f"GGUF-only repository ({len(gguf_files)} .gguf files)"
        else:
            rec["status"] = "non_safetensors"
            rec["statusNote"] = "No .safetensors files in repo root"
        rec["headerCoverage"] = "config_only" if rec["config"] else "none"
        out_path.write_text(json.dumps(rec, ensure_ascii=False), encoding="utf-8")
        return rec

    weight_map: dict[str, str] = {}
    if index_file:
        idx_url = f"https://huggingface.co/{repo_id}/resolve/{sha}/{urllib.parse.quote(index_file, safe='/')}"
        idx_code, idx_data = _http_get_json(idx_url, timeout=35)
        if idx_code == 200 and isinstance(idx_data, dict) and isinstance(idx_data.get("weight_map"), dict):
            raw_wm = idx_data["weight_map"]
            idx_dir = str(Path(index_file).parent)
            weight_map = {}
            for k, v in raw_wm.items():
                if not isinstance(k, str) or not isinstance(v, str):
                    continue
                rel_shard = f"{idx_dir}/{v}" if (idx_dir and idx_dir != "." and "/" not in v) else v
                weight_map[k] = _safe_hf_relpath(rel_shard)
            rec["weightMap"] = weight_map
            wm_shards = sorted(set(weight_map.values()))
            if wm_shards:
                shards = wm_shards
                rec["shards"] = shards
                rec["shardSizes"] = {sh: file_sizes.get(sh, 0) for sh in shards}

    if weight_map:
        probe_shards, _ = _select_representative_shards(weight_map, shards, rec["config"])
    else:
        if len(shards) <= MAX_FULL_SHARDS:
            probe_shards = list(shards)
        else:
            step = max(1, len(shards) // MAX_REP_SHARDS)
            probe_shards = sorted(set([shards[0], shards[-1]] + shards[::step][:MAX_REP_SHARDS]))

    headers: dict[str, dict[str, Any]] = {}
    first_auth_fail = False
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futs = {pool.submit(fetch_safetensors_header, repo_id, sha, sh): sh for sh in probe_shards}
        for fut in concurrent.futures.as_completed(futs):
            sh = futs[fut]
            hcode, hdata = fut.result()
            if hcode in (401, 403):
                first_auth_fail = True
            elif hcode == 200 and isinstance(hdata, dict):
                headers[sh] = {k: v for k, v in hdata.items() if k != "__metadata__"}

    if not headers and first_auth_fail:
        rec["status"] = "gated"
        rec["gated"] = True
        rec["statusNote"] = "Gated safetensors download (HTTP 401/403)"
        rec["headerCoverage"] = "config_only" if rec["config"] else "none"
    elif not headers:
        # Strict contract: status=="ok" requires at least 1 valid safetensors header!
        rec["status"] = "error"
        rec["headerCoverage"] = "config_only" if rec["config"] else "none"
        rec["statusNote"] = "Safetensors headers unavailable; config.json only"
    else:
        valid_headers = {
            sh: hdr
            for sh, hdr in headers.items()
            if isinstance(hdr, dict) and any(isinstance(v, dict) and "data_offsets" in v for v in hdr.values())
        }
        rec["status"] = "ok" if valid_headers else "error"
        rec["headers"] = valid_headers
        rec["shardReadModes"] = {sh: "strict_2step_range_206" for sh in valid_headers}
        # Strict: all_shards ONLY if EVERY expected shard succeeded with valid tensor payloads!
        if len(shards) > 0 and set(valid_headers.keys()) == set(shards):
            rec["headerCoverage"] = "all_shards"
        elif valid_headers:
            rec["headerCoverage"] = "representative_shards"
        else:
            rec["headerCoverage"] = "config_only" if rec["config"] else "none"

    out_path.write_text(json.dumps(rec, ensure_ascii=False), encoding="utf-8")
    return rec


#
# Offline Dissection & Classification Engine (--build)
#


def _detect_tensor_kind(
    tname: str,
    raw_dtype: str,
    qcfg: dict[str, Any] | None,
    tcfg: dict[str, Any],
) -> str:
    """Return 'weight' | 'quant_aux' | 'buffer'."""
    low = tname.lower()
    if BUFFER_RE.search(low):
        return "buffer"
    if raw_dtype in ("I64", "U64", "BOOL") and not re.search(r"embed|weight$", low):
        return "buffer"
    if raw_dtype == "I64":
        # I64 tensors in HF LLM checkpoints are index/offset/multiplier metadata buffers, never trainable matmul weights
        return "buffer"
    if STRICT_QUANT_AUX_RE.search(low):
        return "quant_aux"
    if BARE_SCALE_RE.search(low):
        # F8_E8M0 is ALWAYS a microscaling exponent.
        if raw_dtype == "F8_E8M0":
            return "quant_aux"
        # Trainable norm / residual / router / l2_clip scales (e.g. Amazon Ergo F32 residual/expert_output_norm.scale, Gemma 4 router.scale) are ALWAYS weights!
        if re.search(r"(?:norm|residual|router|l2_clip|input_hidden_states_scale)", low):
            return "weight"
        has_quant = bool(qcfg) or bool(tcfg.get("expert_dtype")) or bool(tcfg.get("quantization"))
        if has_quant and raw_dtype in ("F32", "U8", "I8", "F8_E4M3", "F8_E5M2"):
            return "quant_aux"
    return "weight"


def classify_tensor(
    tname: str,
    block: str,
    layer_idx: int | None,
    layer_has_moe: bool,
    shape: list[int],
    tensor_kind: str,
) -> str:
    """Return functional role key."""
    low = tname.lower()

    if block == "vision":
        return "vision"
    if block == "audio":
        return "audio"
    if block == "mtp":
        return "mtp"
    if block == "memory_table":
        return "memory_table"
    if block == "embedding":
        return "embed"
    if block == "head":
        if re.search(r"(?:^|\.)(norm|ln_f|final_layernorm|norm_f|hidden_norm|hyper_connection_mixer|attn_res)(?:\.|$)", low):
            return "norm"
        return "lm_head"

    if block == "layer":
        # Split O(1) lookup tables vs linear projections inside Engram/PLE modules!
        if re.search(r"(?:^|\.)(engram|engram_layer|ple|ple_embedding)(?:\.|$)", low):
            if re.search(r"(?:^|\.)(embed|embedding|ngram_embedding|multi_head_embedding|embed_tokens_per_layer|table)(?:\.|$)", low):
                return "memory_table"
            if re.search(r"norm", low):
                return "norm"
            return "linear_mixer"
        if re.search(r"(?:^|\.)(embed_tokens_per_layer|ngram_embedding)(?:\.|$)", low):
            return "memory_table"
        if re.search(r"(?:^|\.)(per_layer_input_gate|per_layer_projection)(?:\.|$)", low):
            return "linear_mixer"

        # MoE router / gate (incl. Mistral layers.{L}.gate.weight, NemoChonk router_biases, Amazon Ergo feed_forward.gate_kernel)
        if (
            re.search(
                r"(?:^|\.)(router|gate_router|gate_kernel|block_sparse_moe\.gate|moe\.gate|mlp\.gate|"
                r"feed_forward\.gate|feed_forward\.router|ffn\.gate|mixer\.gate|shared_expert_gate|"
                r"mlp\.shared_expert_gate|e_score_correction_bias|router_bias(?:es)?|gate\.e_score_correction_bias)"
                r"(?:\.|$)",
                low,
            )
            and not re.search(r"gate_proj|gate_up_proj|experts\.", low)
        ) or re.search(r"(?:^|\.)layers\.\d+\.gate\.(?:weight|bias)$", low):
            return "router"

        # Norms BEFORE shared_expert / routed_expert (so shared_expert_output_norm, expert_output_norm, routed_expert_norm stay norm!)
        if re.search(
            r"(?:^|\.)([a-z0-9_]*layernorm[a-z0-9_]*|[a-z0-9_]*rmsnorm[a-z0-9_]*|"
            r"[a-z0-9_]*hyper_connection[a-z0-9_]*|attention_connection|ffn_connection|attn_res|"
            r"input_norm|post_attention_norm|pre_feedforward_norm|post_feedforward_norm|"
            r"attention_norm|mlp_norm|operator_norm|post_ffn_norm|ff_norm|enorm|hnorm|"
            r"residual_norm|output_norm|expert_output_norm|shared_expert_output_norm|routed_expert_norm|shortcut_moe_pre_norm|"
            r"post_attention_residual|post_ffn_residual|"
            r"q_norm|k_norm|q_a_layernorm|kv_a_layernorm|attn_norm|ffn_norm|norm\d*|ln_\d+)(?:\.|$)",
            low,
        ):
            return "norm"

        # Shared experts (incl. StepFun share_expert, Amazon Ergo shared_*_proj, River-1 shared.N.w_*; shared_mlp ONLY on MoE layers!)
        if (
            re.search(r"(?:^|\.)(shared_experts?|share_experts?|shared_ffn|shared_(?:up|down|gate|gate_up)_proj)(?:\.|$)", low)
            or re.search(r"(?:^|\.)shared\.\d+\.w_(?:down|gate|up)$", low)
            or (layer_has_moe and re.search(r"(?:^|\.)shared_mlp(?:\.|$)", low))
        ):
            return "shared_expert"

        # Routed experts (split or fused, incl. StepFun.moe.*, Amazon Ergo 3D feed_forward.*, NemoChonk, River-1 expert_mlp, MAGI-2 moe_mlp)
        if (
            re.search(r"(?:^|\.)(experts|routed_experts|switch_mlp|moe_experts|block_sparse_moe\.experts|routed_expert_(?:up|down)_proj|expert_mlp|moe_mlp)(?:\.|$)", low)
            or re.search(r"(?:^|\.)moe\.(?:gate_proj|up_proj|down_proj|gate_up_proj|w1|w2|w3)", low)
            or (
                layer_has_moe
                and re.search(r"(?:^|\.)feed_forward\.(?:gate_proj|up_proj|down_proj|gate_up_proj)", low)
                and (len(shape) >= 3 or tensor_kind == "quant_aux" or len(shape) == 0)
            )
        ):
            return "routed_expert"

        # Nemotron-H / Dory pure-FFN layers stored under mixer.{up,down,gate}_proj
        if re.search(r"(?:^|\.)mixer\.(?:gate_proj|up_proj|down_proj|gate_up_proj)", low):
            return "dense_ffn"

        # Linear Attention / DeltaNet / KDA / Mamba / SSM / ShortConv / Flow mod
        if re.search(
            r"(?:^|\.)(linear_attn|mamba|ssm|short_conv|spatial_conv|conv1d|conv|attn_sconv|mlp_sconv|"
            r"attention_conv|mlp_conv|mod1|mod2|gdn|kda|delta_net|gla|rwkv|time_mix|a_log|dt_bias|"
            r"mixer\.(?:in_proj|out_proj|conv1d|x_proj|dt_proj|a_log|d|z_proj|a_proj|b_proj))(?:\.|$)",
            low,
        ):
            return "linear_mixer"

        # Attention (GQA / MHA / MLA / DSA Indexer / Mistral wq/wkv_a_with_mqa / Molmo att_proj)
        if re.search(
            r"(?:^|\.)(self_attn|attn|attention|indexer|mla|wqkv|att_proj|attn_out|"
            r"q_proj|k_proj|v_proj|o_proj|q_a_proj|q_b_proj|kv_a_proj|kv_b_proj|qkv_proj|"
            r"wkv_a_with_mqa|wkv_b|c_attn|c_proj|wq|wk|wv|wo)(?:\.|$)",
            low,
        ):
            return "attn"

        # Dense FFN (incl. LongCat mlps.{0,1}, Molmo ff_proj/ff_out, Boltz transition, Granite Switch shared_mlp)
        if re.search(
            r"(?:^|\.)(mlp|mlps|shared_mlp|feed_forward|ffn|block_sparse_moe|channel_mix|ff_proj|ff_out|transition|transition_s)(?:\.|$)",
            low,
        ):
            return "dense_ffn"

        if re.search(r"layer_scalar|hc_|mhc|residual|eh_proj", low):
            return "norm"

    return "other"


def infer_effective_quant_and_pack(
    tname: str,
    role: str,
    raw_dtype: str,
    tensor_kind: str,
    qcfg: dict[str, Any] | None,
    tcfg: dict[str, Any],
    all_cfg: dict[str, Any] | None,
    has_e8m0_companion: bool,
    cfg_dump: str | None = None,
) -> tuple[str, int]:
    """Return (effective_quant_label, pack_factor_per_element)."""
    if tensor_kind != "weight":
        return raw_dtype, 1

    low = tname.lower()
    qm = str((qcfg or {}).get("quant_method") or "").lower()
    if cfg_dump is None:
        cfg_dump = json.dumps(all_cfg or {}, ensure_ascii=False).lower()
    expert_dtype = str(tcfg.get("expert_dtype") or (qcfg or {}).get("expert_dtype") or "").lower()
    moe_cfg = tcfg.get("moe") if isinstance(tcfg.get("moe"), dict) else {}
    experts_fake_quant = str(moe_cfg.get("experts_fake_quant") or "").lower()

    # FP8 / MXFP8
    if raw_dtype in ("F8_E4M3", "F8_E5M2"):
        if has_e8m0_companion or "mxfp8" in qm or "ue8m0" in cfg_dump:
            return "MXFP8", 1
        return "FP8", 1

    # DeepSeek V4 Pro / V4.1 Flash / V4 Flash store FP4 experts packed 2-per-byte in I8 with E8M0 scales!
    if raw_dtype == "I8":
        if (
            expert_dtype in ("fp4", "mxfp4", "nvfp4")
            or (role in ("routed_expert", "shared_expert") and has_e8m0_companion)
            or ("fp4" in cfg_dump and has_e8m0_companion)
        ):
            return ("MXFP4" if has_e8m0_companion else "FP4"), 2
        return "INT8", 1

    # U8 packed formats: BitNet 1.58-bit (4 per U8), MXFP4/FP4/INT4 (2 per U8)
    if raw_dtype == "U8":
        if qm == "bitnet" or str(tcfg.get("model_type") or "").lower() == "bitnet":
            if low.endswith(".weight") and role in ("attn", "linear_mixer", "dense_ffn", "routed_expert", "shared_expert"):
                return "TERNARY_1.58", 4
        if (
            "mxfp4" in qm
            or "mxfp4" in experts_fake_quant
            or "_blocks" in low
            or has_e8m0_companion
            or ("mxfp4" in cfg_dump and role in ("routed_expert", "shared_expert", "dense_ffn", "attn"))
        ):
            return "MXFP4", 2
        if "fp4" in qm or "nvfp4" in qm or "fp4" in experts_fake_quant or ("fp4" in cfg_dump and role == "routed_expert"):
            return "FP4", 2
        if "int4" in qm or "awq" in qm or "gptq" in qm or "packed" in low or "qweight" in low:
            return "INT4", 2
        return "U8", 1

    # I32 packed INT4 (Kimi K2.5 / AWQ / GPTQ / compressed-tensors) — weight_shape already filtered as buffer!
    if raw_dtype == "I32":
        if "packed" in low or "qweight" in low or any(k in qm for k in ("gptq", "awq", "compressed", "int4")):
            return "INT4", 8
        return "I32", 1

    return raw_dtype, 1


def infer_effective_params(shape: list[int], bsize: int, raw_dtype: str, tensor_kind: str, pack_factor: int) -> int:
    if tensor_kind != "weight" or raw_dtype == "UNPROBED":
        return 0
    if not shape:
        # True 0-D scalar weight has bsize > 0; unprobed placeholder has bsize == 0!
        return 1 if bsize > 0 else 0
    elems = 1
    for d in shape:
        elems *= int(d)
    return elems * pack_factor


def _infer_mixer_kind(layer_idx: int, layer_tensors: list[str], tcfg: dict[str, Any]) -> str:
    """Priority-ordered mixer classifier (Kimi KDA, Qwen GDN, Mistral MLA+DSA, GLM shared indexer, Hy SWA)."""
    low_all = " ".join(layer_tensors).lower()

    # 1. Explicit linear_attn_config (: auto-detect 0-based e.g. GLM-5.3-Flash vs 1-based e.g. Kimi-K3.1-Pro!)
    lac = tcfg.get("linear_attn_config")
    lac_is_zero = False
    if isinstance(lac, dict):
        kda_layers = lac.get("kda_layers")
        full_layers = lac.get("full_attn_layers")
        all_lac = [x for x in (kda_layers or []) if isinstance(x, int)] + [
            x for x in (full_layers or []) if isinstance(x, int)
        ]
        lac_is_zero = bool(all_lac and min(all_lac) == 0)
        lac_idx = layer_idx if lac_is_zero else (layer_idx + 1)
        if isinstance(kda_layers, list) and lac_idx in kda_layers:
            return "linear_kda"
        # Do NOT early-return on full_attn_layers: allow MLA / DSA / indexer classification below to run!

    # 2. Explicit config layer_types / layers_block_type / hybrid_layer_pattern / hybrid_override_pattern
    layer_types = tcfg.get("layer_types") or tcfg.get("layers_block_type")
    cfg_lt = None
    if isinstance(layer_types, list) and 0 <= layer_idx < len(layer_types):
        cfg_lt = str(layer_types[layer_idx]).lower()

    hop = tcfg.get("hybrid_override_pattern") or tcfg.get("hybrid_layer_pattern")
    hop_ch = hop[layer_idx] if isinstance(hop, str) and 0 <= layer_idx < len(hop) else None

    # Explicit dsa_config.dsa_layers (e.g. Kimi-K3.1-Pro 1-based 24 DSA layers)
    dsa_cfg = tcfg.get("dsa_config")
    in_dsa_cfg = False
    if isinstance(dsa_cfg, dict) and isinstance(dsa_cfg.get("dsa_layers"), list):
        dsa_l = [x for x in dsa_cfg["dsa_layers"] if isinstance(x, int)]
        if dsa_l:
            dsa_is_zero = (0 in dsa_l) or lac_is_zero
            dsa_idx = layer_idx if dsa_is_zero else (layer_idx + 1)
            in_dsa_cfg = dsa_idx in dsa_l

    has_mla = any(k in low_all for k in ("q_a_proj", "kv_a_proj", "wkv_a_with_mqa", "wkv_b", "wo_a")) or (
        ".attn.w_c" in low_all
        and (bool(tcfg.get("global_mla_projected")) or tcfg.get("global_mla_latent_dim") is not None)
    )
    has_dsa = "indexer" in low_all or "sparse_indexer" in low_all or in_dsa_cfg
    has_linear_attn = "linear_attn" in low_all or "gdn" in low_all or "delta_net" in low_all
    # Gated DeltaProduct (GDP, e.g. Mistral 5 NemoChonk) uses attention.decay.A_log + w_beta/w_decay + q/k/v_conv1d
    is_gdp = (
        isinstance(tcfg.get("gdp"), dict)
        and any(k in low_all for k in ("w_beta", "w_decay", "q_conv1d", "k_conv1d", "v_conv1d"))
    ) or ("w_beta" in low_all and "w_decay" in low_all and "q_conv1d" in low_all)
    # KDA layers in Ling 3.2/3.3 (bailing_hybrid) expose kda_safe_gate/kda_lower_bound + A_log + f_proj/b_proj + q/k/v_conv1d
    has_kda = (
        "kda" in low_all
        or (
            "a_log" in low_all
            and ("f_proj" in low_all or "b_proj" in low_all)
            and (
                "q_conv1d" in low_all
                or "k_conv1d" in low_all
                or bool(tcfg.get("kda_safe_gate"))
                or tcfg.get("kda_lower_bound") is not None
            )
        )
    )
    has_d_param = any(k.lower().endswith(".d") for k in layer_tensors)
    # Nemotron-H Mamba layers labeled layers_block_type="linear_attention" carry use_mamba_kernels + mixer._fp32_params.{A_log,D,dt_bias}
    is_mamba_kernel_layer = (
        (tcfg.get("model_type") == "nemotron_h" or tcfg.get("use_mamba_kernels") is True)
        and "a_log" in low_all
        and has_d_param
        and "conv1d" in low_all
        and not has_linear_attn
        and not has_kda
        and not is_gdp
    )
    # IMPORTANT: Only treat A_log as Mamba when NOT inside linear_attn/KDA/GDP!
    has_mamba = (
        (
            "mamba" in low_all
            or ".ssm." in low_all
            or is_mamba_kernel_layer
            or (hop_ch == "M" and not is_gdp and not has_kda and not has_linear_attn)
        )
        or ("a_log" in low_all and not has_linear_attn and not has_kda and not is_gdp)
    )
    has_conv = "short_conv" in low_all or ".conv.in_proj" in low_all or (cfg_lt is not None and "conv" in cfg_lt)
    has_attn = any(
        k in low_all
        for k in ("self_attn", ".attn.", ".attention.", "q_proj", "qkv_proj", "att_proj", "wq.weight", "wkv_a_with_mqa")
    ) or hop_ch == "*"

    if cfg_lt:
        if "linear" in cfg_lt or "deltanet" in cfg_lt or "gdn" in cfg_lt:
            if is_mamba_kernel_layer:
                return "mamba"
            return "linear_kda" if has_kda else "linear_gdn"
        if "mamba" in cfg_lt or "ssm" in cfg_lt:
            return "mamba"
        if "conv" in cfg_lt:
            return "conv"
        if "sliding" in cfg_lt or "local" in cfg_lt:
            return "swa_attn"
        if "indexed" in cfg_lt or "sparse" in cfg_lt or "dsa" in cfg_lt:
            return "mla_dsa" if has_mla else "sparse_attn"
        if "full" in cfg_lt or "global" in cfg_lt:
            if has_mla and has_dsa:
                return "mla_dsa"
            if has_mla:
                return "mla"
            return "sparse_attn" if has_dsa else "full_attn"

    if has_mla and has_dsa:
        return "mla_dsa"
    if has_dsa and has_attn:
        return "sparse_attn"
    if has_mla:
        return "mla"
    if has_kda:
        return "linear_kda"
    if is_gdp:
        return "linear_gdn"
    if has_linear_attn:
        return "linear_kda" if has_kda else "linear_gdn"
    if has_mamba and has_attn:
        return "hybrid_attn_ssm"
    if has_mamba:
        return "mamba"
    if has_conv:
        return "conv"
    if has_attn:
        # Explicit 0-based local sliding-window layer list (e.g. Inkling-2-Mini 20/24, Inkling-2-Small 40/48)
        local_ids = tcfg.get("local_layer_ids")
        if isinstance(local_ids, list) and layer_idx in local_ids:
            return "swa_attn"
        swp = (
            tcfg.get("sliding_window_pattern")
            or tcfg.get("full_attention_interval")
            or tcfg.get("global_attention_every_n_layers")
            or tcfg.get("global_every")
        )
        sw = tcfg.get("sliding_window") or tcfg.get("local_attention_window")
        if isinstance(swp, int) and swp > 1 and sw:
            final_global = (
                bool(tcfg.get("final_layer_global"))
                and isinstance(tcfg.get("num_hidden_layers"), int)
                and layer_idx == tcfg["num_hidden_layers"] - 1
            )
            if not final_global and (layer_idx + 1) % swp != 0:
                return "swa_attn"
        # Compressor-only layers without MLA/DSA indexer keys (e.g. ERNIE 5.5 37 compressed layers) are distinct from MLA+DSA
        if "compressor" in low_all:
            return "compressed_attn"
        return "full_attn"
    return "none"


def _infer_expert_info(
    layer_entries: list[tuple[str, dict[str, Any]]],
    tcfg: dict[str, Any],
    qcfg: dict[str, Any] | None,
) -> tuple[str, int, str]:
    """Return (ffn_kind, num_experts_in_layer, expert_layout) — fixes Amazon Ergo 3D & GPT-OSS 4D!"""
    split_indices: set[int] = set()
    fused_3d_experts: list[int] = []
    fused_4d_experts: list[int] = []
    fused_2d_flag = False
    has_dense = False
    has_expert_tensor = False

    has_router_or_shared = any(
        re.search(
            r"(?:^|\.)(gate_kernel|router_bias|e_score_correction_bias|shared_experts?|share_experts?|shared_ffn|shared_(?:up|down|gate|gate_up)_proj)(?:\.|$)",
            tn.lower(),
        )
        for tn, _ in layer_entries
    )

    for tname, meta in layer_entries:
        low = tname.lower()
        raw_dt = str(meta.get("dtype") or "")
        tkind = _detect_tensor_kind(tname, raw_dt, qcfg, tcfg)
        if tkind != "weight":
            continue
        m_exp = EXPERT_IDX_RE.search(tname)
        if m_exp:
            split_indices.add(int(m_exp.group(3)))
            has_expert_tensor = True
            continue
        shape = meta.get("shape") or []
        is_explicit_exp = (
            (re.search(r"(?:^|\.)(experts|routed_experts|switch_mlp|expert_mlp|moe_mlp)(?:\.|$)", low) and "shared_expert" not in low and "router" not in low)
            or re.search(r"(?:^|\.)moe\.(?:gate_proj|up_proj|down_proj|gate_up_proj|w1|w2|w3)", low)
            # Amazon Ergo: layers.L.feed_forward.{down,up,gate}_proj with 3D shape [256, H, I] (or UNPROBED with MoE router/shared keys ->)
            or (
                re.search(r"(?:^|\.)feed_forward\.(?:gate_proj|up_proj|down_proj|gate_up_proj)", low)
                and (len(shape) >= 3 or (raw_dt == "UNPROBED" and has_router_or_shared))
            )
        )
        if is_explicit_exp:
            has_expert_tensor = True
            if len(shape) == 4:
                fused_4d_experts.append(int(shape[0]))
            elif len(shape) == 3:
                fused_3d_experts.append(int(shape[0]))
            elif len(shape) == 2:
                fused_2d_flag = True
            continue
        if (
            re.search(r"(?:^|\.)(mlp|mlps\.\d+|mlp\.\d+|feed_forward|ffn|mixer)\.(gate_proj|up_proj|down_proj|gate_up_proj|up|down|gate|w1|w2|w3|fc1|fc2|wi|wo)(?:\.|$)", low)
            or re.search(r"(?:^|\.)(?:mlp|mlps|feed_forward|ffn)\.\d+\.(?:weight|weight_packed|bias)$", low)
            or re.search(r"(?:^|\.)(ff_proj|ff_out|transition|transition_s|shared_mlp)(?:\.|$)", low)
        ):
            has_dense = True

    if split_indices:
        return "moe", max(split_indices) + 1, "split"
    if fused_4d_experts:
        return "moe", max(fused_4d_experts), "fused_4d"
    if fused_3d_experts:
        return "moe", max(fused_3d_experts), "fused_3d"
    if has_expert_tensor:
        moe_cfg = tcfg.get("moe") if isinstance(tcfg.get("moe"), dict) else (tcfg.get("moe_config") if isinstance(tcfg.get("moe_config"), dict) else {})
        cfg_e = (
            tcfg.get("num_local_experts")
            or tcfg.get("n_routed_experts")
            or tcfg.get("num_experts")
            or tcfg.get("moe_num_experts")
            or moe_cfg.get("num_experts")
            or 0
        )
        return "moe", int(cfg_e or 0), ("fused_2d" if fused_2d_flag else "fused_3d")
    if has_dense:
        return "dense", 0, "none"
    return "none", 0, "none"


def _dominant_quant(quant_bytes: dict[str, int]) -> str:
    if not quant_bytes:
        return "UNKNOWN"
    total = sum(quant_bytes.values())
    if total <= 0:
        return "UNKNOWN"
    top_q, top_b = max(quant_bytes.items(), key=lambda kv: kv[1])
    if top_b / total >= 0.88:
        return top_q
    return "MIXED"


def _extract_config_specs(cfg: dict[str, Any] | None) -> dict[str, Any]:
    tcfg = _get_text_config(cfg)
    moe_cfg = tcfg.get("moe") if isinstance(tcfg.get("moe"), dict) else {}
    mtp_cfg = tcfg.get("mtp") if isinstance(tcfg.get("mtp"), dict) else {}
    qcfg = (
        tcfg.get("quantization_config")
        or tcfg.get("quantization")
        or (cfg.get("quantization_config") if isinstance(cfg, dict) else None)
    )
    num_layers = tcfg.get("num_hidden_layers") or tcfg.get("n_layers") or tcfg.get("n_layer") or tcfg.get("num_layers")
    hidden_size = tcfg.get("hidden_size") or tcfg.get("dim") or tcfg.get("d_model") or tcfg.get("n_embd")
    vocab_size = tcfg.get("vocab_size")
    num_heads = tcfg.get("num_attention_heads") or tcfg.get("n_heads") or tcfg.get("n_head")
    num_kv_heads = tcfg.get("num_key_value_heads") or tcfg.get("n_kv_heads")

    # Read explicit QK/V/global head dims; only compute hidden // heads when exact and no explicit MLA dims
    qk_head_dim = tcfg.get("qk_head_dim")
    if qk_head_dim is None and isinstance(tcfg.get("qk_nope_head_dim"), int) and isinstance(tcfg.get("qk_rope_head_dim"), int):
        qk_head_dim = int(tcfg["qk_nope_head_dim"]) + int(tcfg["qk_rope_head_dim"])
    v_head_dim = tcfg.get("v_head_dim")
    global_head_dim = tcfg.get("global_head_dim")
    head_dim = tcfg.get("head_dim")
    if head_dim is None and qk_head_dim is not None:
        head_dim = qk_head_dim
    elif (
        head_dim is None
        and isinstance(hidden_size, int)
        and isinstance(num_heads, int)
        and num_heads > 0
        and hidden_size % num_heads == 0
    ):
        head_dim = hidden_size // num_heads

    num_experts = (
        tcfg.get("num_local_experts")
        or tcfg.get("n_routed_experts")
        or tcfg.get("num_experts")
        or tcfg.get("moe_num_experts")
        or moe_cfg.get("num_experts")
    )
    # NEVER read generic generation `top_k`! Read ONLY explicit MoE routing keys (int OR homogeneous per-layer list!)
    def _coerce_routing_int(val: Any) -> int | None:
        if isinstance(val, int) and not isinstance(val, bool) and val > 0:
            return int(val)
        if isinstance(val, list):
            pos = [int(x) for x in val if isinstance(x, int) and not isinstance(x, bool) and x > 0]
            if pos:
                uniq = set(pos)
                if len(uniq) == 1:
                    return next(iter(uniq))
                return max(pos)
        return None

    active_experts_raw = (
        tcfg.get("num_experts_per_tok")
        or tcfg.get("num_experts_per_token")
        or tcfg.get("moe_top_k")
        or tcfg.get("moe_topk")
        or tcfg.get("moe_k")
        or tcfg.get("top_k_experts")
        or moe_cfg.get("num_experts_per_tok")
        or moe_cfg.get("top_k")
    )
    active_experts = _coerce_routing_int(active_experts_raw)
    active_experts_per_layer = (
        [int(x) if isinstance(x, int) and x > 0 else None for x in active_experts_raw]
        if isinstance(active_experts_raw, list)
        else None
    )
    shared_experts_raw = (
        tcfg.get("n_shared_experts")
        or tcfg.get("num_shared_experts")
        or tcfg.get("num_shared_expert")
        or moe_cfg.get("n_shared_experts")
    )
    shared_experts = _coerce_routing_int(shared_experts_raw)
    if shared_experts is None and (tcfg.get("shared_expert_intermediate_size") or tcfg.get("moe_shared_expert_intermediate_size")):
        shared_experts = 1

    # Capture mixed-layer hybrid MLA / compression / sparse indexer specs (ERNIE-5.5, DeepSeek V4, Mistral, GLM)
    hybrid_attn_summary: str | None = None
    if tcfg.get("hybrid_mla_attention"):
        h_q = tcfg.get("hybrid_mla_num_attention_heads")
        h_qk = (
            (int(tcfg["hybrid_mla_qk_nope_head_dim"]) + int(tcfg["hybrid_mla_qk_rope_head_dim"]))
            if isinstance(tcfg.get("hybrid_mla_qk_nope_head_dim"), int) and isinstance(tcfg.get("hybrid_mla_qk_rope_head_dim"), int)
            else None
        )
        h_v = tcfg.get("hybrid_mla_v_head_dim")
        h_kv_r = tcfg.get("hybrid_mla_kv_lora_rank")
        hybrid_attn_summary = f"{tcfg['hybrid_mla_attention']}({h_q or '?'}h · qk{h_qk or '?'}/v{h_v or '?'} · kvR={h_kv_r or '?'})"
    elif isinstance(tcfg.get("linear_key_head_dim"), int) and isinstance(tcfg.get("linear_value_head_dim"), int):
        hybrid_attn_summary = f"linear({tcfg.get('linear_num_key_heads') or '?'}k/{tcfg.get('linear_num_value_heads') or '?'}v · d={tcfg['linear_key_head_dim']}/{tcfg['linear_value_head_dim']})"

    def _compress_layer_run_schedule(seq: list[Any], backbone_limit: int | None) -> str:
        def _fmt_runs(items: list[Any], offset: int, prefix: str) -> str:
            if not items:
                return ""
            runs: list[tuple[int, int, str]] = []
            for idx_rel, val in enumerate(items):
                idx_abs = offset + idx_rel
                sval = str(val)
                if runs and runs[-1][2] == sval and runs[-1][1] == idx_abs - 1:
                    runs[-1] = (runs[-1][0], idx_abs, sval)
                else:
                    runs.append((idx_abs, idx_abs, sval))
            return ", ".join(
                f"{prefix}{a}:{v}" if a == b else f"{prefix}{a}-{b}:{v}"
                for a, b, v in runs
            )

        if backbone_limit is not None and 0 < backbone_limit < len(seq):
            bb_part = _fmt_runs(seq[:backbone_limit], 0, "L")
            ex_part = _fmt_runs(seq[backbone_limit:], backbone_limit, "E")
            return f"{bb_part} | extra[{backbone_limit}-{len(seq) - 1}]: {ex_part}"
        return _fmt_runs(seq, 0, "L")

    num_layers_int = int(num_layers) if isinstance(num_layers, int) and not isinstance(num_layers, bool) else None
    compress_ratios_raw = tcfg.get("compress_ratios")
    compress_ratios_by_layer = (
        [int(x) for x in compress_ratios_raw if isinstance(x, int) and not isinstance(x, bool)]
        if isinstance(compress_ratios_raw, list)
        else []
    )
    compress_ratios_uniq = sorted(set(compress_ratios_by_layer))
    compress_ratios_schedule: str | None = None
    compress_ratios_backbone_count: int | None = None
    if compress_ratios_by_layer:
        compress_ratios_backbone_count = (
            min(num_layers_int, len(compress_ratios_by_layer))
            if num_layers_int is not None and num_layers_int > 0
            else len(compress_ratios_by_layer)
        )
        compress_ratios_schedule = _compress_layer_run_schedule(compress_ratios_by_layer, num_layers_int)

    indexer_summary: str | None = None
    indexer_types_by_layer: list[str] = []
    indexer_types_schedule: str | None = None
    indexer_types_backbone_count: int | None = None
    if tcfg.get("index_n_heads") or tcfg.get("indexer_types"):
        parts_idx = []
        if tcfg.get("indexer_types"):
            itypes = tcfg["indexer_types"]
            if isinstance(itypes, list):
                indexer_types_by_layer = [str(x) for x in itypes]
                indexer_types_backbone_count = (
                    min(num_layers_int, len(indexer_types_by_layer))
                    if num_layers_int is not None and num_layers_int > 0
                    else len(indexer_types_by_layer)
                )
                indexer_types_schedule = _compress_layer_run_schedule(indexer_types_by_layer, num_layers_int)
                ic = Counter(indexer_types_by_layer)
                parts_idx.append(" / ".join(f"{cnt}×{k}" for k, cnt in ic.most_common()))
            else:
                parts_idx.append(str(itypes))
        if tcfg.get("index_n_heads"):
            parts_idx.append(f"{tcfg['index_n_heads']}h×d{tcfg.get('index_head_dim') or '?'}")
        if tcfg.get("index_topk"):
            parts_idx.append(f"top{tcfg['index_topk']}")
        indexer_summary = " ".join(parts_idx)
    first_k_dense = tcfg.get("first_k_dense_replace")
    if first_k_dense is None:
        first_k_dense = moe_cfg.get("first_k_dense_replace")
    mtp_layers = (
        tcfg.get("num_nextn_predict_layers")
        or tcfg.get("mtp_num_hidden_layers")
        or tcfg.get("mtp_num_layers")
        or mtp_cfg.get("n_layers")
    )
    kv_lora_rank = tcfg.get("kv_lora_rank")
    q_lora_rank = tcfg.get("q_lora_rank")
    sliding_window = tcfg.get("sliding_window") or tcfg.get("local_attention_window")
    tie_emb = tcfg.get("tie_word_embeddings")
    zero_experts = tcfg.get("zero_expert_num")
    model_type = (cfg or {}).get("model_type") if isinstance(cfg, dict) else None
    architectures = (cfg or {}).get("architectures") if isinstance(cfg, dict) else []
    if not isinstance(architectures, list):
        architectures = []

    qmethod = None
    if isinstance(qcfg, dict):
        qmethod = qcfg.get("quant_method") or qcfg.get("qformat_weight")
        if not qmethod and isinstance(qcfg.get("config_groups"), dict):
            g0 = next(iter(qcfg["config_groups"].values()), None)
            if isinstance(g0, dict) and g0.get("format"):
                qmethod = g0["format"]

    return {
        "modelType": str(model_type) if model_type else None,
        "architectures": [str(a) for a in architectures],
        "numLayers": int(num_layers) if isinstance(num_layers, int) else None,
        "hiddenSize": int(hidden_size) if isinstance(hidden_size, int) else None,
        "vocabSize": int(vocab_size) if isinstance(vocab_size, int) else None,
        "numAttnHeads": int(num_heads) if isinstance(num_heads, int) else None,
        "numKvHeads": int(num_kv_heads) if isinstance(num_kv_heads, int) else None,
        "headDim": int(head_dim) if isinstance(head_dim, int) else None,
        "qkHeadDim": int(qk_head_dim) if isinstance(qk_head_dim, int) else None,
        "vHeadDim": int(v_head_dim) if isinstance(v_head_dim, int) else None,
        "globalHeadDim": int(global_head_dim) if isinstance(global_head_dim, int) else None,
        "numExperts": int(num_experts) if isinstance(num_experts, int) else None,
        "numActiveExperts": int(active_experts) if isinstance(active_experts, int) else None,
        "activeExpertsPerLayer": active_experts_per_layer,
        "numSharedExperts": int(shared_experts) if isinstance(shared_experts, int) else None,
        "hybridAttnSummary": hybrid_attn_summary,
        "indexerSummary": indexer_summary,
        "indexerTypesByLayer": indexer_types_by_layer,
        "indexerTypesBackboneCount": indexer_types_backbone_count,
        "indexerTypesSchedule": indexer_types_schedule,
        "compressRatios": compress_ratios_uniq,
        "compressRatiosByLayer": compress_ratios_by_layer,
        "compressRatiosBackboneCount": compress_ratios_backbone_count,
        "compressRatiosSchedule": compress_ratios_schedule,
        "zeroExperts": int(zero_experts) if isinstance(zero_experts, int) else 0,
        "firstKDense": int(first_k_dense) if isinstance(first_k_dense, int) else None,
        "cfgMtpLayers": int(mtp_layers) if isinstance(mtp_layers, int) else None,
        "kvLoraRank": int(kv_lora_rank) if isinstance(kv_lora_rank, int) else None,
        "qLoraRank": int(q_lora_rank) if isinstance(q_lora_rank, int) else None,
        "slidingWindow": int(sliding_window) if isinstance(sliding_window, int) else None,
        "tieWordEmbeddings": bool(tie_emb) if isinstance(tie_emb, bool) else None,
        "quantConfig": qcfg if isinstance(qcfg, dict) else None,
        "quantMethod": str(qmethod) if qmethod else None,
        "textConfig": tcfg,
    }


_PROP_CONFLICT = object()


def _normalize_nonlayer_key(tname: str) -> str:
    """Dot-delimited numeric index normalization ONLY (never merges fc1/fc2 or oe_embed_tokens0/1!)."""
    return re.sub(r"(?<=\.)\d+(?=\.|$)", "*", _collapse_tensor_template(tname))


def _propagate_unprobed_tensors(
    probed_tensors: dict[str, dict[str, Any]],
    weight_map: dict[str, str] | None,
    shard_sizes: dict[str, int],
    headers: dict[str, dict[str, Any]],
    tcfg: dict[str, Any],
    n_hidden: int | None,
    rejected_shards: set[str] | None = None,
    all_shards_fetched: bool = False,
) -> tuple[dict[str, dict[str, Any]], int, set[str]]:
    """Shared deterministic propagation with conflict refusal + probed-shard guard + per-shard capacity guard."""
    all_tensors: dict[str, dict[str, Any]] = dict(probed_tensors)
    overflow_shards: set[str] = set()
    rejected = rejected_shards or set()
    if not weight_map or set(weight_map.keys()).issubset(probed_tensors.keys()):
        return all_tensors, 0, overflow_shards

    compress_ratios = tcfg.get("compress_ratios") if isinstance(tcfg.get("compress_ratios"), list) else None

    wm_layer_sigs: dict[int, set[str]] = defaultdict(set)
    wm_layer_tensors: dict[int, list[str]] = defaultdict(list)
    for tname in weight_map:
        blk, lidx = _extract_layer_index(tname, n_hidden)
        if blk == "layer" and lidx is not None:
            wm_layer_tensors[lidx].append(tname)
            wm_layer_sigs[lidx].add(_collapse_tensor_template(_strip_layer_prefix(tname)))
            if compress_ratios is not None and 0 <= lidx < len(compress_ratios):
                wm_layer_sigs[lidx].add(f"__cr={compress_ratios[lidx]}")

    def _meta_sig(m: dict[str, Any]) -> tuple[tuple[int, ...], str, int]:
        return (tuple(int(x) for x in m["shape"]), str(m["dtype"]), int(m["bytes"]))

    # Record per-signature and global suffix metadata WITH exact per-suffix source layer (fixes !)
    layer_template_meta: dict[str, Any] = {}
    layer_template_src: dict[str, int | None] = {}
    probed_sig_suffix_meta: dict[frozenset[str], dict[str, Any]] = defaultdict(dict)
    probed_sig_suffix_src: dict[frozenset[str], dict[str, int | None]] = defaultdict(dict)

    for tname in sorted(probed_tensors.keys()):
        meta = probed_tensors[tname]
        blk, lidx = _extract_layer_index(tname, n_hidden)
        if blk == "layer" and lidx is not None:
            suffix = _collapse_tensor_template(_strip_layer_prefix(tname))
            existing = layer_template_meta.get(suffix)
            if existing is None:
                layer_template_meta[suffix] = meta
                layer_template_src[suffix] = lidx
            elif existing is not _PROP_CONFLICT and _meta_sig(existing) != _meta_sig(meta):
                layer_template_meta[suffix] = _PROP_CONFLICT
                layer_template_src[suffix] = None

    for lidx in sorted(wm_layer_tensors.keys()):
        sig = frozenset(wm_layer_sigs[lidx])
        smap = probed_sig_suffix_meta[sig]
        ssrc = probed_sig_suffix_src[sig]
        for tn in wm_layer_tensors[lidx]:
            if tn not in probed_tensors:
                continue
            meta = probed_tensors[tn]
            suffix = _collapse_tensor_template(_strip_layer_prefix(tn))
            existing = smap.get(suffix)
            if existing is None:
                smap[suffix] = meta
                ssrc[suffix] = lidx
            elif existing is not _PROP_CONFLICT and _meta_sig(existing) != _meta_sig(meta):
                smap[suffix] = _PROP_CONFLICT
                ssrc[suffix] = None

    probed_nonlayer_norm: dict[str, Any] = {}
    for ptn in sorted(probed_tensors.keys()):
        pmeta = probed_tensors[ptn]
        pblk, _ = _extract_layer_index(ptn, n_hidden)
        if pblk != "layer":
            nk = _normalize_nonlayer_key(ptn)
            existing = probed_nonlayer_norm.get(nk)
            if existing is None:
                probed_nonlayer_norm[nk] = pmeta
            elif existing is not _PROP_CONFLICT and _meta_sig(existing) != _meta_sig(pmeta):
                probed_nonlayer_norm[nk] = _PROP_CONFLICT

    for tname, sh in weight_map.items():
        if tname in all_tensors:
            continue
        blk, lidx = _extract_layer_index(tname, n_hidden)
        ref: Any = None
        ref_layer: int | None = None
        # NEVER resurrect a key missing from an already-read shard, a rejected/corrupted shard, or when all shards were fetched!
        if sh in headers or sh in rejected or all_shards_fetched:
            ref = _PROP_CONFLICT
        # Variable-sized prime-hashed Engram/OE lookup tables differ per layer — NEVER propagate unprobed ones!
        elif re.search(r"engram.*embed|multi_head_embedding|oe_embed_tokens", tname, re.I):
            ref = _PROP_CONFLICT
        elif blk == "layer" and lidx is not None:
            suffix = _collapse_tensor_template(_strip_layer_prefix(tname))
            sig = frozenset(wm_layer_sigs[lidx])
            smap = probed_sig_suffix_meta.get(sig) or {}
            ssrc = probed_sig_suffix_src.get(sig) or {}
            if suffix in smap:
                ref = smap[suffix]
                if isinstance(ref, dict):
                    ref_layer = ssrc.get(suffix)
            else:
                ref = layer_template_meta.get(suffix)
                if isinstance(ref, dict):
                    ref_layer = layer_template_src.get(suffix)
        else:
            nk = _normalize_nonlayer_key(tname)
            ref = probed_nonlayer_norm.get(nk)
            if ref is None:
                m_sub = re.sub(r"^.*?(?:mtp|nextn|mtp_dspark|mtp_layers)\.(?:layers\.)?\d+\.", "", tname)
                cand = layer_template_meta.get(_collapse_tensor_template(m_sub))
                if isinstance(cand, dict):
                    ref = cand

        if isinstance(ref, dict):
            all_tensors[tname] = {
                "shape": list(ref["shape"]),
                "dtype": ref["dtype"],
                "bytes": int(ref["bytes"]),
                "shard": sh,
                "probed": False,
                "propagatedFromLayer": ref_layer,
            }
        else:
            all_tensors[tname] = {
                "shape": [],
                "dtype": "UNPROBED",
                "bytes": 0,
                "shard": sh,
                "probed": False,
            }

    # Strict per-shard physical capacity guard on ALL unprobed shards!
    by_shard: dict[str, list[str]] = defaultdict(list)
    for tn, meta in all_tensors.items():
        sh = str(meta.get("shard") or "")
        if sh:
            by_shard[sh].append(tn)

    for sh, tnames in by_shard.items():
        if sh in headers:
            continue
        actual_sz = int(shard_sizes.get(sh) or 0)
        if actual_sz <= 0:
            continue
        sh_payload = sum(int(all_tensors[tn]["bytes"]) for tn in tnames)
        # Unprobed safetensors shard also requires >= 8 B header length prefix room
        if sh_payload + 8 > actual_sz:
            overflow_shards.add(sh)
            for tn in tnames:
                if not all_tensors[tn].get("probed"):
                    all_tensors[tn] = {
                        "shape": [],
                        "dtype": "UNPROBED",
                        "bytes": 0,
                        "shard": sh,
                        "probed": False,
                    }

    return all_tensors, len(overflow_shards), overflow_shards


def _find_missing_shards_for_unprobed(raw: dict[str, Any]) -> list[str]:
    """Identify exact unprobed shards causing UNPROBED keys or shard byte overflows using dissect_model's exact propagation."""
    weight_map: dict[str, str] = raw.get("weightMap") or {}
    headers: dict[str, dict[str, Any]] = raw.get("headers") or {}
    shard_sizes: dict[str, int] = raw.get("shardSizes") or {}
    cfg = raw.get("config")
    tcfg = _get_text_config(cfg)
    n_hidden = tcfg.get("num_hidden_layers") or tcfg.get("n_layers")
    n_hidden_int = int(n_hidden) if isinstance(n_hidden, int) else None
    if not weight_map:
        return []

    probed_tensors: dict[str, dict[str, Any]] = {}
    for sh in sorted(headers.keys()):
        hdr = headers[sh]
        if not isinstance(hdr, dict):
            continue
        for tname, tinfo in hdr.items():
            if not isinstance(tinfo, dict) or "data_offsets" not in tinfo:
                continue
            offs = tinfo["data_offsets"]
            bsize = max(0, int(offs[1]) - int(offs[0]))
            if tname not in probed_tensors or weight_map.get(tname) == sh:
                probed_tensors[tname] = {
                    "shape": list(tinfo.get("shape") or []),
                    "dtype": str(tinfo.get("dtype") or "UNKNOWN"),
                    "bytes": bsize,
                    "shard": sh,
                    "probed": True,
                }

    all_tensors, _, overflow_shards = _propagate_unprobed_tensors(
        probed_tensors, weight_map, shard_sizes, headers, tcfg, n_hidden_int
    )
    missing: set[str] = set(overflow_shards)
    for tn, meta in all_tensors.items():
        if meta.get("dtype") == "UNPROBED":
            sh = str(meta.get("shard") or "")
            if sh and sh not in headers:
                missing.add(sh)
    return sorted(missing)


def dissect_model(row: dict[str, Any], raw: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Transform cached raw HF data into (index_entry, detail_doc_or_None)."""
    inf = row.get("inf") or {}
    arch = row.get("arch") or {}
    arch_family = arch.get("family") if isinstance(arch, dict) else None
    repo_id = raw.get("repoId") or extract_repo_id(row) or ""
    repo_url = f"https://huggingface.co/{repo_id}" if repo_id else str(row.get("link_url") or "")
    cfg = raw.get("config")
    specs = _extract_config_specs(cfg)
    tcfg = specs["textConfig"]
    qcfg = specs["quantConfig"]

    status = str(raw.get("status") or "error")
    headers: dict[str, dict[str, Any]] = raw.get("headers") or {}
    weight_map: dict[str, str] | None = raw.get("weightMap")
    shards: list[str] = raw.get("shards") or []
    shard_sizes: dict[str, int] = raw.get("shardSizes") or {}
    repo_st_bytes = sum(int(v or 0) for v in shard_sizes.values())

    # Strict header validation: require known storage dtype, exact shape*width == offset_len, no offset overlaps, <= shard size!
    def _is_valid_tensor_info(tinfo: Any) -> bool:
        if not isinstance(tinfo, dict):
            return False
        dtype = tinfo.get("dtype")
        shape = tinfo.get("shape")
        offs = tinfo.get("data_offsets")
        if not isinstance(dtype, str) or dtype not in SAFETENSORS_DTYPE_BITS:
            return False
        if not isinstance(shape, list) or not all(isinstance(d, int) and not isinstance(d, bool) and d >= 0 for d in shape):
            return False
        if not isinstance(offs, list) or len(offs) != 2:
            return False
        if not (
            isinstance(offs[0], int)
            and not isinstance(offs[0], bool)
            and isinstance(offs[1], int)
            and not isinstance(offs[1], bool)
            and 0 <= offs[0] <= offs[1]
        ):
            return False
        bits = SAFETENSORS_DTYPE_BITS[dtype]
        numel = math.prod(shape) if shape else 1
        expected_bytes = (numel * bits + 7) // 8 if bits < 8 else numel * (bits // 8)
        if (offs[1] - offs[0]) != expected_bytes:
            return False
        return True

    valid_headers: dict[str, dict[str, Any]] = {}
    rejected_shards: set[str] = set()
    for sh, hdr in headers.items():
        if not isinstance(hdr, dict):
            rejected_shards.add(sh)
            continue
        raw_entries = {k: v for k, v in hdr.items() if k != "__metadata__"}
        if not raw_entries:
            rejected_shards.add(sh)
            continue
        if any(not _is_valid_tensor_info(v) for v in raw_entries.values()):
            rejected_shards.add(sh)
            continue
        sh_sz = int(shard_sizes.get(sh) or 0)
        if sh_sz > 0 and any(int(v["data_offsets"][1]) > sh_sz for v in raw_entries.values()):
            rejected_shards.add(sh)
            continue
        # Require contiguous byte ranges starting at 0, zero overlaps/gaps, and >= 8 B header room!
        intervals = sorted(
            (int(v["data_offsets"][0]), int(v["data_offsets"][1]))
            for v in raw_entries.values()
            if int(v["data_offsets"][1]) > int(v["data_offsets"][0])
        )
        if intervals:
            if intervals[0][0] != 0:
                rejected_shards.add(sh)
                continue
            if any(a[1] != b[0] for a, b in zip(intervals, intervals[1:])):
                rejected_shards.add(sh)
                continue
            if sh_sz > 0 and intervals[-1][1] + 8 > sh_sz:
                rejected_shards.add(sh)
                continue
        valid_headers[sh] = raw_entries

    if not valid_headers:
        computed_coverage = "config_only" if cfg else "none"
    elif len(shards) > 0 and set(valid_headers.keys()) == set(shards):
        computed_coverage = "all_shards"
    else:
        computed_coverage = "representative_shards"

    base_entry: dict[str, Any] = {
        "id": row["id"],
        "slug": row["slug"],
        "model": row["model"],
        "repoId": repo_id,
        "repoUrl": repo_url,
        "cat": row.get("cat") or "",
        "archFamily": arch_family,
        "modelType": specs["modelType"],
        "architectures": specs["architectures"],
        "isMoe": bool(inf.get("is_moe")),
        "isVlm": bool(inf.get("is_vlm")) or (row.get("mod") == "멀티모달"),
        "hasAudio": row.get("mod") == "음성",
        "isHelper": not bool(inf.get("runnable", True)),
        "isComplete": False,
        "directTensors": 0,
        "propagatedTensors": 0,
        "unprobedTensors": 0,
        "unprobedByRole": {},
        "shardOverflowCount": 0,
        "configuredLayers": specs["numLayers"],
        "routerSlots": None,
        "paramsB": inf.get("params_b"),
        "activeB": inf.get("active_b"),
        "origGb": float(row.get("orig_gb") or 0.0),
        "prec": str(row.get("prec") or ""),
        "lic": str(row.get("lic") or ""),
        "released": _normalize_released(row.get("released")),
        "status": status if valid_headers else ("error" if status == "ok" else status),
        "statusNote": raw.get("statusNote"),
        "commitSha": raw.get("commitSha"),
        "probedAt": raw.get("probedAt"),
        "headerCoverage": computed_coverage,
        "totalShards": len(shards),
        "probedShards": len(valid_headers),
        "totalTensors": 0,
        "totalBytes": 0,
        "repoSafetensorsBytes": repo_st_bytes,
        "byteBalancePct": None,
        "numLayers": 0,
        "denseLayers": 0,
        "moeLayers": 0,
        "mtpLayers": specs["cfgMtpLayers"] or 0,
        "hiddenSize": specs["hiddenSize"],
        "vocabSize": specs["vocabSize"],
        "tieWordEmbeddings": specs["tieWordEmbeddings"],
        "numExperts": specs["numExperts"] if bool(inf.get("is_moe")) else None,
        "numActiveExperts": specs["numActiveExperts"] if bool(inf.get("is_moe")) else None,
        "numSharedExperts": specs["numSharedExperts"] if bool(inf.get("is_moe")) else None,
        "firstKDense": specs["firstKDense"] if bool(inf.get("is_moe")) else None,
        "expertLayout": "none",
        "mixerKinds": [],
        "quantProfile": {
            "primary": "UNKNOWN",
            "method": specs["quantMethod"],
            "dtypes": [],
            "isMixedPrecision": False,
            "routerDtypes": [],
            "expertDtypes": [],
            "attnDtypes": [],
        },
        "roleBytes": {k: 0 for k in ROLE_KEYS},
        "scaleBytes": 0,
        "detailPath": None,
    }

    if base_entry["status"] != "ok" or not valid_headers:
        return base_entry, None

    # Deterministic shard merge (: track duplicates & shard-position mismatches separately from key loss/extras!)
    probed_tensors: dict[str, dict[str, Any]] = {}
    duplicate_keys_skipped = 0
    misplaced_shard_keys_count = 0
    for sh in sorted(valid_headers.keys()):
        hdr = valid_headers[sh]
        for tname, tinfo in hdr.items():
            if not isinstance(tinfo, dict) or "data_offsets" not in tinfo:
                continue
            offs = tinfo["data_offsets"]
            bsize = max(0, int(offs[1]) - int(offs[0]))
            if weight_map and tname in weight_map and weight_map[tname] != sh:
                misplaced_shard_keys_count += 1
            if tname in probed_tensors:
                duplicate_keys_skipped += 1
                # Prefer the shard explicitly designated by weight_map
                if weight_map and weight_map.get(tname) == sh:
                    probed_tensors[tname] = {
                        "shape": list(tinfo.get("shape") or []),
                        "dtype": str(tinfo.get("dtype") or "UNKNOWN"),
                        "bytes": bsize,
                        "shard": sh,
                        "probed": True,
                    }
                continue
            probed_tensors[tname] = {
                "shape": list(tinfo.get("shape") or []),
                "dtype": str(tinfo.get("dtype") or "UNKNOWN"),
                "bytes": bsize,
                "shard": sh,
                "probed": True,
            }

    # Exact key-set difference against weight_map (missing & extra keys tracked separately from Step dup / Goedel shard mismatch!)
    missing_wm_keys_count = 0
    extra_header_keys_count = 0
    if weight_map:
        wm_keys = set(weight_map.keys())
        probed_keys = set(probed_tensors.keys())
        missing_wm_keys_count = len(wm_keys - probed_keys)
        extra_header_keys_count = len(probed_keys - wm_keys)
        if computed_coverage == "all_shards" and (missing_wm_keys_count > 0 or extra_header_keys_count > 0):
            computed_coverage = "representative_shards"
            base_entry["headerCoverage"] = computed_coverage

    n_hidden = specs["numLayers"]
    all_shards_fetched = bool(len(shards) > 0 and set(valid_headers.keys()) == set(shards))
    all_tensors, shard_overflow_count, _ = _propagate_unprobed_tensors(
        probed_tensors,
        weight_map,
        shard_sizes,
        valid_headers,
        tcfg,
        n_hidden,
        rejected_shards=rejected_shards,
        all_shards_fetched=all_shards_fetched,
    )

    # Pre-index E8M0 scale companions per parent stem (critical for DeepSeek I8->MXFP4 & NemoChonk U8->MXFP4!)
    e8m0_stems: set[str] = set()
    for tname, meta in all_tensors.items():
        if meta["dtype"] == "F8_E8M0":
            stem = re.sub(r"(?:\.(?:scale|scales|weight_scale|weight_scale_inv)|_scales|_proj_scale)$", "", tname, flags=re.I)
            e8m0_stems.add(stem)

    def has_e8m0_for(tname: str) -> bool:
        stem = re.sub(r"(?:\.(?:weight|weight_packed)|_blocks)$", "", tname, flags=re.I)
        return stem in e8m0_stems

    # Bucket tensors by isolated component & layer index
    layer_buckets: dict[int, list[tuple[str, dict[str, Any]]]] = defaultdict(list)
    mtp_buckets: dict[int, list[tuple[str, dict[str, Any]]]] = defaultdict(list)
    aux_buckets: dict[str, list[tuple[str, dict[str, Any]]]] = defaultdict(list)
    unprobed_count = 0

    raw_layer_entries: list[tuple[str, dict[str, Any], int]] = []
    for tname, meta in all_tensors.items():
        if meta["dtype"] == "UNPROBED":
            unprobed_count += 1
        blk, lidx = _extract_layer_index(tname, n_hidden)
        if blk == "layer" and lidx is not None:
            raw_layer_entries.append((tname, meta, lidx))
        elif blk == "mtp":
            mtp_buckets[lidx or 0].append((tname, meta))
        else:
            aux_buckets[blk].append((tname, meta))

    # Isolate primary backbone stack when multi-stack models (e.g. Boltz-2 with 7 distinct
    # submodule `.layers.0.` stacks) collide on the same layer indices, routing secondary stacks to aux_buckets.
    def _layer_stack_prefix(name: str) -> str:
        for rx in LAYER_RE_LIST[:2]:
            m = rx.search(name)
            if m:
                return name[: m.start(1)].rstrip(".")
        return ""

    prefix_indices: dict[str, set[int]] = defaultdict(set)
    prefix_bytes: dict[str, int] = defaultdict(int)
    for tname, meta, lidx in raw_layer_entries:
        sp = _layer_stack_prefix(tname)
        prefix_indices[sp].add(lidx)
        prefix_bytes[sp] += int(meta.get("bytes") or 0)

    primary_stack_prefix: str | None = None
    if len(prefix_indices) > 1:
        # Check if multiple distinct stack prefixes actually collide on at least one layer index
        seen_idx: set[int] = set()
        has_collision = False
        for idxs in prefix_indices.values():
            if seen_idx & idxs:
                has_collision = True
                break
            seen_idx |= idxs
        if has_collision:
            primary_stack_prefix = max(
                prefix_indices.keys(),
                key=lambda p: (len(prefix_indices[p]), prefix_bytes[p], -len(p), p),
            )

    for tname, meta, lidx in raw_layer_entries:
        if primary_stack_prefix is not None and _layer_stack_prefix(tname) != primary_stack_prefix:
            aux_buckets["other"].append((tname, meta))
        else:
            layer_buckets[lidx].append((tname, meta))

    role_bytes: dict[str, int] = {k: 0 for k in ROLE_KEYS}
    role_params: dict[str, int] = {k: 0 for k in ROLE_KEYS}
    unprobed_by_role: dict[str, int] = defaultdict(int)
    quant_bytes: dict[str, int] = defaultdict(int)
    all_dtypes: set[str] = set()
    router_dtypes: set[str] = set()
    expert_dtypes: set[str] = set()
    attn_dtypes: set[str] = set()
    scale_bytes_total = 0
    total_bytes = 0
    total_params = 0
    observed_router_slots: list[int] = []
    cfg_dump = json.dumps(cfg or {}, ensure_ascii=False).lower()

    def summarize_tensor_group(
        entries: list[tuple[str, dict[str, Any]]],
        block: str,
        layer_idx: int | None,
        layer_has_moe: bool,
    ) -> tuple[list[dict[str, Any]], dict[str, int], dict[str, int], set[str], int]:
        nonlocal scale_bytes_total, total_bytes, total_params
        grouped: dict[tuple[str, str, str, bool, tuple[int, ...], str, str], dict[str, Any]] = {}
        local_role_bytes: dict[str, int] = defaultdict(int)
        local_quant_bytes: dict[str, int] = defaultdict(int)
        local_dtypes: set[str] = set()
        local_scale_bytes = 0

        for tname, meta in entries:
            raw_dtype = str(meta["dtype"])
            shape = list(meta["shape"])
            bsize = int(meta["bytes"])
            tkind = _detect_tensor_kind(tname, raw_dtype, qcfg, tcfg)
            is_scale = tkind == "quant_aux"
            role = classify_tensor(tname, block, layer_idx, layer_has_moe, shape, tkind)
            eff_q, pack_factor = infer_effective_quant_and_pack(
                tname, role, raw_dtype, tkind, qcfg, tcfg, cfg, has_e8m0_for(tname), cfg_dump=cfg_dump
            )
            params = infer_effective_params(shape, bsize, raw_dtype, tkind, pack_factor)

            if role == "router" and tkind == "weight" and len(shape) == 2:
                # Only inspect final router output projection (allow router_mlp.out_proj, exclude fc1/fc2/down_proj & shared_expert_gate!)
                tl = tname.lower()
                if (
                    re.search(r"(?:^|\.)(?:gate|router|out_proj|gate_kernel|gate_router)(?:\.weight)?$", tl)
                    and not re.search(r"router_mlp\.(?:fc1|fc2|norm)|down_proj|up_proj|fc1|fc2|shared_expert_gate", tl)
                ):
                    slots = shape[1] if "gate_kernel" in tl else shape[0]
                    if slots > 1:
                        observed_router_slots.append(int(slots))

            role_bytes[role] += bsize
            role_params[role] += params
            local_role_bytes[role] += bsize
            total_bytes += bsize
            total_params += params
            if raw_dtype == "UNPROBED":
                unprobed_by_role[role] += 1

            if is_scale:
                scale_bytes_total += bsize
                local_scale_bytes += bsize
            elif tkind == "weight" and raw_dtype != "UNPROBED":
                all_dtypes.add(eff_q)
                local_dtypes.add(eff_q)
                quant_bytes[eff_q] += bsize
                local_quant_bytes[eff_q] += bsize
                if role == "router":
                    router_dtypes.add(eff_q)
                elif role == "routed_expert":
                    expert_dtypes.add(eff_q)
                elif role in ("attn", "linear_mixer"):
                    attn_dtypes.add(eff_q)

            if block == "layer" and layer_idx is not None:
                tmpl = _normalize_layer_template(tname, layer_idx)
            elif block in ("vision", "audio", "other"):
                tmpl = _collapse_tensor_template(tname, collapse_block_layers=True)
            else:
                tmpl = _collapse_tensor_template(tname)

            gkey = (tmpl, role, tkind, is_scale, tuple(shape), raw_dtype, eff_q)
            if gkey not in grouped:
                grouped[gkey] = {
                    "template": tmpl,
                    "role": role,
                    "tensorKind": tkind,
                    "isScale": is_scale,
                    "count": 0,
                    "shape": shape,
                    "rawDtype": raw_dtype,
                    "quant": eff_q,
                    "bytesPerTensor": bsize,
                    "totalBytes": 0,
                    "params": 0,
                }
            g = grouped[gkey]
            g["count"] += 1
            g["totalBytes"] += bsize
            g["params"] += params

        groups = sorted(grouped.values(), key=lambda x: (-x["totalBytes"], x["template"]))
        return groups, dict(local_role_bytes), dict(local_quant_bytes), local_dtypes, local_scale_bytes

    layers_out: list[dict[str, Any]] = []
    layer_profiles: dict[str, list[dict[str, Any]]] = {}
    profile_key_to_id: dict[str, str] = {}
    layout_counter: Counter[str] = Counter()
    mixer_kinds_seen: list[str] = []
    observed_experts: list[int] = []
    dense_layers = 0
    moe_layers = 0
    first_k_dense_obs = 0
    saw_moe = False

    for lidx in sorted(layer_buckets.keys()):
        entries = layer_buckets[lidx]
        ffn_kind, n_exp, exp_layout = _infer_expert_info(entries, tcfg, qcfg)
        mixer_kind = _infer_mixer_kind(lidx, [t for t, _ in entries], tcfg)
        if mixer_kind != "none" and mixer_kind not in mixer_kinds_seen:
            mixer_kinds_seen.append(mixer_kind)

        is_moe_layer = ffn_kind == "moe"
        if is_moe_layer:
            moe_layers += 1
            saw_moe = True
            if n_exp > 0:
                observed_experts.append(n_exp)
            if exp_layout != "none":
                layout_counter[exp_layout] += 1
        elif ffn_kind == "dense":
            dense_layers += 1
            if not saw_moe:
                first_k_dense_obs += 1

        groups, l_rbytes, l_qbytes, l_dtypes, l_sbytes = summarize_tensor_group(
            entries, "layer", lidx, is_moe_layer
        )

        has_shared = l_rbytes.get("shared_expert", 0) > 0 or any(g["role"] == "shared_expert" for g in groups)
        # Detect memory_table presence even when tensors are UNPROBED (0 B)!
        has_memory_table = l_rbytes.get("memory_table", 0) > 0 or any(g["role"] == "memory_table" for g in groups)
        has_router_bias = any("e_score_correction_bias" in tn.lower() or "router_bias" in tn.lower() for tn, _ in entries)
        probed_cnt = sum(1 for _, m in entries if m.get("probed"))
        unprobed_in_layer = sum(1 for _, m in entries if m.get("dtype") == "UNPROBED")
        prop_cnt = sum(1 for _, m in entries if not m.get("probed") and m.get("dtype") != "UNPROBED")
        prop_layers = {m.get("propagatedFromLayer") for _, m in entries if not m.get("probed") and m.get("dtype") != "UNPROBED"}
        if probed_cnt == len(entries):
            hdr_src = "probed"
        elif unprobed_in_layer == len(entries) and len(entries) > 0:
            hdr_src = "unprobed"
        elif probed_cnt > 0 and prop_cnt > 0:
            hdr_src = "partial_probed"
        elif probed_cnt > 0 and unprobed_in_layer > 0:
            hdr_src = "partial_direct"
        elif prop_cnt > 0 and unprobed_in_layer > 0:
            hdr_src = "partial_propagated"
        elif len(prop_layers) == 1 and next(iter(prop_layers)) is not None:
            # Only emit propagated_from_L* when EVERY propagated tensor in this layer came from that single layer!
            hdr_src = f"propagated_from_L{next(iter(prop_layers))}"
        elif len(prop_layers) > 1:
            hdr_src = "propagated_multi"
        else:
            hdr_src = "propagated"

        sens = "standard" if is_moe_layer else "high"
        pkey = json.dumps(groups, separators=(",", ":"), sort_keys=True)
        if pkey not in profile_key_to_id:
            pid = f"P{len(layer_profiles)}"
            profile_key_to_id[pkey] = pid
            layer_profiles[pid] = groups
        else:
            pid = profile_key_to_id[pkey]

        layer_shards_sorted = sorted({str(m.get("shard") or "") for _, m in entries if m.get("shard")})

        layer_active_k = specs["numActiveExperts"]
        if specs.get("activeExpertsPerLayer") and 0 <= lidx < len(specs["activeExpertsPerLayer"]):
            layer_active_k = specs["activeExpertsPerLayer"][lidx]

        layers_out.append({
            "index": lidx,
            "mixerKind": mixer_kind,
            "ffnKind": ffn_kind,
            "expertLayout": exp_layout,
            "numExperts": n_exp if is_moe_layer else 0,
            # keep unknown Top-K as None (null in JSON), NEVER fake 0!
            "numActiveExperts": layer_active_k if is_moe_layer else None,
            "hasSharedExpert": has_shared,
            "hasMemoryTable": has_memory_table,
            "hasRouterBias": has_router_bias,
            "totalBytes": sum(l_rbytes.values()),
            "scaleBytes": l_sbytes,
            "roleBytes": {
                "attn": l_rbytes.get("attn", 0),
                "linear_mixer": l_rbytes.get("linear_mixer", 0),
                "router": l_rbytes.get("router", 0),
                "shared_expert": l_rbytes.get("shared_expert", 0),
                "routed_expert": l_rbytes.get("routed_expert", 0),
                "dense_ffn": l_rbytes.get("dense_ffn", 0),
                "memory_table": l_rbytes.get("memory_table", 0),
                "norm": l_rbytes.get("norm", 0),
                "other": l_rbytes.get("other", 0),
            },
            "dominantQuant": _dominant_quant(l_qbytes),
            "dtypes": sorted(l_dtypes),
            "sensitivity": sens,
            "headerSource": hdr_src,
            "tensorCount": len(entries),
            "unprobedCount": unprobed_in_layer,
            "shardCount": len(layer_shards_sorted),
            "sampleShard": layer_shards_sorted[0] if layer_shards_sorted else "",
            "profileId": pid,
        })

    if moe_layers > 0:
        for lay in layers_out:
            if lay["ffnKind"] == "dense":
                lay["sensitivity"] = "high"

    is_helper = bool(base_entry["isHelper"] or (len(layers_out) == 0 and len(mtp_buckets) > 0))

    aux_blocks: list[dict[str, Any]] = []
    for bkey in ("embedding", "head", "memory_table", "vision", "audio", "other"):
        entries = aux_buckets.get(bkey) or []
        if not entries:
            continue
        groups, b_rbytes, b_qbytes, b_dtypes, b_sbytes = summarize_tensor_group(entries, bkey, None, False)
        aux_blocks.append({
            "block": bkey,
            "totalBytes": sum(b_rbytes.values()),
            "scaleBytes": b_sbytes,
            "tensorCount": len(entries),
            "unprobedCount": sum(1 for _, m in entries if m.get("dtype") == "UNPROBED"),
            "dominantQuant": _dominant_quant(b_qbytes),
            "dtypes": sorted(b_dtypes),
            "prunable": (not is_helper) and (bkey in ("vision", "audio")),
            "tensorGroups": groups,
        })

    mtp_out: list[dict[str, Any]] = []
    for midx in sorted(mtp_buckets.keys()):
        entries = mtp_buckets[midx]
        groups, m_rbytes, m_qbytes, m_dtypes, m_sbytes = summarize_tensor_group(entries, "mtp", midx, False)
        mtp_out.append({
            "index": midx,
            "totalBytes": sum(m_rbytes.values()),
            "scaleBytes": m_sbytes,
            "tensorCount": len(entries),
            "unprobedCount": sum(1 for _, m in entries if m.get("dtype") == "UNPROBED"),
            "dominantQuant": _dominant_quant(m_qbytes),
            "dtypes": sorted(m_dtypes),
            "tensorGroups": groups,
        })
    is_helper = bool(is_helper or (len(layers_out) == 0 and len(mtp_out) > 0))
    if is_helper:
        for ab in aux_blocks:
            ab["prunable"] = False

    if len(layout_counter) == 0:
        overall_layout = "none"
    elif len(layout_counter) == 1:
        overall_layout = next(iter(layout_counter.keys()))
    else:
        overall_layout = "mixed"

    # Scan ALL unique layerProfiles for real 2D+ LoRA target linear modules (.weight /.weight_packed ONLY!)
    lora_attn_targets: set[str] = set()
    lora_mlp_targets: set[str] = set()
    sample_layer_prefix = "model.layers."
    for groups in layer_profiles.values():
        for g in groups:
            if g.get("tensorKind") != "weight" or g["isScale"]:
                continue
            if len(g.get("shape") or []) < 2:
                continue
            t = g["template"]
            m_pref = re.match(r"^((?:[a-zA-Z0-9_]+\.)*(?:layers|blocks|h)\.)", t)
            if m_pref and sample_layer_prefix == "model.layers.":
                sample_layer_prefix = m_pref.group(1)
            if not t.endswith((".weight", ".weight_packed")):
                continue
            leaf = t.rsplit(".", 2)[-2]
            if re.search(r"(?:norm|bias|scale|blocks|embed|amax|denominator)$", leaf, re.I):
                continue
            if g["role"] in ("attn", "linear_mixer") and re.search(r"proj|wq|wk|wv|wo|qkv|att_proj|attn_out", leaf, re.I):
                lora_attn_targets.add(leaf)
            elif g["role"] in ("dense_ffn", "shared_expert", "routed_expert") and re.search(r"proj|w1|w2|w3|w13|fc1|fc2|ff_proj|ff_out", leaf, re.I):
                lora_mlp_targets.add(leaf)

    balance_pct = None
    if repo_st_bytes > 0 and total_bytes > 0:
        balance_pct = round((total_bytes / repo_st_bytes) * 100.0, 2)

    # Align isMoe strictly with actual observed routed MoE layers (e.g. Granite Switch LoRA has 0 routed experts!)
    # When isMoe=False on a dissected model, clear all 5 MoE-specific fields to None so config values never leak.
    final_is_moe = bool(moe_layers > 0)
    if final_is_moe:
        final_num_experts = max(observed_experts) if observed_experts else specs["numExperts"]
        final_active_experts = specs["numActiveExperts"]
        final_router_slots = max(observed_router_slots) if observed_router_slots else (
            (final_num_experts + specs["zeroExperts"]) if (final_num_experts and specs["zeroExperts"]) else final_num_experts
        )
        final_first_k = first_k_dense_obs if first_k_dense_obs > 0 else specs["firstKDense"]
        final_shared = specs["numSharedExperts"]
        if final_shared is None and role_bytes["shared_expert"] > 0:
            final_shared = 1
    else:
        final_num_experts = None
        final_active_experts = None
        final_router_slots = None
        final_first_k = None
        final_shared = None

    direct_tensors = sum(1 for m in all_tensors.values() if m.get("probed"))
    propagated_tensors = max(0, len(all_tensors) - direct_tensors - unprobed_count)
    unprobed_by_role_clean = {k: int(v) for k, v in sorted(unprobed_by_role.items()) if v > 0}
    # For dissected ok models, align isVlm strictly with real-weight vision tensors (observed or unprobed).
    final_is_vlm = bool(role_bytes["vision"] > 0 or unprobed_by_role_clean.get("vision", 0) > 0)
    all_expected_shards = set(shards) | set(headers.keys()) | set((weight_map or {}).values())
    has_unknown_shard_size = (not all_expected_shards) or any(int(shard_sizes.get(sh) or 0) <= 0 for sh in all_expected_shards)
    min_header_room = 8 * max(1, len(shards) if shards else len(all_expected_shards))
    within_physical_cap = (repo_st_bytes > 0) and (not has_unknown_shard_size) and (total_bytes + min_header_room <= repo_st_bytes)
    is_complete = bool(
        unprobed_count == 0
        and shard_overflow_count == 0
        and extra_header_keys_count == 0
        and len(rejected_shards) == 0
        and within_physical_cap
        and (
            computed_coverage == "all_shards"
            or (
                balance_pct is not None
                and 98.5 <= balance_pct <= 100.0
                and (len(shards) == 0 or len(valid_headers) < len(shards))
            )
        )
    )

    quant_profile = {
        "primary": _dominant_quant(quant_bytes),
        "method": specs["quantMethod"],
        "dtypes": sorted(all_dtypes),
        "isMixedPrecision": len(all_dtypes) > 1,
        "routerDtypes": sorted(router_dtypes),
        "expertDtypes": sorted(expert_dtypes),
        "attnDtypes": sorted(attn_dtypes),
    }

    base_entry.update({
        "isMoe": final_is_moe,
        "isVlm": final_is_vlm,
        "hasAudio": bool(base_entry["hasAudio"] or role_bytes["audio"] > 0),
        "isHelper": is_helper,
        "isComplete": is_complete,
        "directTensors": direct_tensors,
        "propagatedTensors": propagated_tensors,
        "unprobedTensors": unprobed_count,
        "unprobedByRole": unprobed_by_role_clean,
        "shardOverflowCount": shard_overflow_count,
        "routerSlots": final_router_slots,
        "totalTensors": len(all_tensors),
        "totalBytes": total_bytes,
        "byteBalancePct": balance_pct,
        "numLayers": len(layers_out),
        "denseLayers": dense_layers,
        "moeLayers": moe_layers,
        "mtpLayers": len(mtp_out),
        "numExperts": final_num_experts,
        "numActiveExperts": final_active_experts,
        "numSharedExperts": final_shared,
        "firstKDense": final_first_k,
        "expertLayout": overall_layout,
        "mixerKinds": mixer_kinds_seen,
        "quantProfile": quant_profile,
        "roleBytes": role_bytes,
        "scaleBytes": scale_bytes_total,
        "detailPath": f"data/xray/{row['slug']}.json",
    })

    # Distinguish actual sparse/indexed backbone layers vs raw full-length config indexer_types slots
    indexer_summary_final = specs["indexerSummary"]
    actual_idx_layers = sum(1 for l in layers_out if l["mixerKind"] in ("mla_dsa", "sparse_attn"))
    itypes_raw = specs["indexerTypesByLayer"]
    cfg_idx_slots = specs["indexerTypesBackboneCount"] or len(itypes_raw)
    if indexer_summary_final and itypes_raw and actual_idx_layers > 0 and cfg_idx_slots > actual_idx_layers:
        raw_prefix = " / ".join(f"{cnt}×{k}" for k, cnt in Counter(itypes_raw).most_common())
        tail = indexer_summary_final[len(raw_prefix):].strip() if indexer_summary_final.startswith(raw_prefix) else ""
        tail_str = f" · {tail}" if tail else ""
        indexer_summary_final = f"{actual_idx_layers} active / {cfg_idx_slots} cfg ({raw_prefix}){tail_str}"

    detail_doc: dict[str, Any] = {
        "schemaVersion": "1.0.0",
        "generatedAt": now_iso(),
        **base_entry,
        "configSummary": {
            "numAttnHeads": specs["numAttnHeads"],
            "numKvHeads": specs["numKvHeads"],
            "headDim": specs["headDim"],
            "qkHeadDim": specs["qkHeadDim"],
            "vHeadDim": specs["vHeadDim"],
            "globalHeadDim": specs["globalHeadDim"],
            "kvLoraRank": specs["kvLoraRank"],
            "qLoraRank": specs["qLoraRank"],
            "slidingWindow": specs["slidingWindow"],
            "tieWordEmbeddings": specs["tieWordEmbeddings"],
            "quantMethod": specs["quantMethod"],
            "zeroExperts": specs["zeroExperts"],
            "hybridAttnSummary": specs["hybridAttnSummary"],
            "indexerSummary": indexer_summary_final,
            "indexerTypesByLayer": specs["indexerTypesByLayer"],
            "indexerTypesBackboneCount": specs["indexerTypesBackboneCount"],
            "indexerTypesSchedule": specs["indexerTypesSchedule"],
            "compressRatios": specs["compressRatios"],
            "compressRatiosByLayer": specs["compressRatiosByLayer"],
            "compressRatiosBackboneCount": specs["compressRatiosBackboneCount"],
            "compressRatiosSchedule": specs["compressRatiosSchedule"],
        },
        "duplicateKeysSkipped": duplicate_keys_skipped,
        "misplacedShardKeysCount": misplaced_shard_keys_count,
        "missingWeightMapKeysCount": missing_wm_keys_count,
        "extraHeaderKeysCount": extra_header_keys_count,
        "totalParamsExtracted": total_params,
        "roleParams": role_params,
        "quantBytes": dict(quant_bytes),
        "layerPrefix": sample_layer_prefix,
        "loraTargets": {
            "attn": sorted(lora_attn_targets),
            "mlp": sorted(lora_mlp_targets),
        },
        "layerProfiles": layer_profiles,
        "layers": layers_out,
        "mtpBlocks": mtp_out,
        "auxBlocks": aux_blocks,
    }
    return base_entry, detail_doc


def run_patch_unprobed(cache_dir: Path) -> int:
    """Fetch ONLY missing representative shards (strict 2-step Range) for models with UNPROBED keys or shard overrun."""
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    targets = select_target_rows(catalog)
    patched = 0
    for row in targets:
        slug = str(row["slug"])
        cpath = _safe_slug_json_path(cache_dir, slug)
        if not cpath.exists():
            continue
        raw = json.loads(cpath.read_text(encoding="utf-8"))
        if raw.get("status") != "ok":
            continue
        missing = _find_missing_shards_for_unprobed(raw)
        if not missing:
            continue
        repo_id = _safe_hf_repo_id(raw.get("repoId"))
        if not repo_id:
            continue
        sha = _safe_hf_sha(raw.get("commitSha") or "main")
        headers = raw.setdefault("headers", {})
        added = 0
        shard_modes = raw.setdefault("shardReadModes", {})
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            futs = {pool.submit(fetch_safetensors_header, repo_id, sha, sh): sh for sh in missing}
            for fut in concurrent.futures.as_completed(futs):
                sh = futs[fut]
                code, hdata = fut.result()
                if code == 200 and isinstance(hdata, dict):
                    clean_h = {k: v for k, v in hdata.items() if k != "__metadata__"}
                    if any(isinstance(v, dict) and "data_offsets" in v for v in clean_h.values()):
                        headers[sh] = clean_h
                        shard_modes[sh] = "strict_2step_range_206"
                        added += 1
        if len(raw.get("shards") or []) > 0 and set(headers.keys()) == set(raw.get("shards") or []):
            raw["headerCoverage"] = "all_shards"
        cpath.write_text(json.dumps(raw, ensure_ascii=False), encoding="utf-8")
        patched += 1
        print(f"[patch-unprobed] {slug}: requested={len(missing)} added={added} (now {len(headers)}/{len(raw.get('shards') or [])})", flush=True)
    print(f"[patch-done] patched_models={patched}")
    return 0


def _build_jsonl_record(idx_entry: dict[str, Any]) -> dict[str, Any]:
    slug = str(idx_entry["slug"])
    tot_b = max(1, int(idx_entry["totalBytes"]))
    rb = idx_entry["roleBytes"]
    # Helper / speculative drafter checkpoints have 0 prunable aux and full core size!
    if idx_entry["isHelper"]:
        core_gb = round(tot_b / 1e9, 2)
        prunable_aux_gb = 0.0
    else:
        core_gb = round(
            (tot_b - rb["routed_expert"] - rb["memory_table"] - rb["vision"] - rb["audio"] - rb["mtp"]) / 1e9,
            2,
        )
        prunable_aux_gb = round((rb["vision"] + rb["audio"] + rb["mtp"]) / 1e9, 2)
    has_prop = int(idx_entry["propagatedTensors"]) > 0
    is_all_shards_direct = (
        not has_prop
        and bool(idx_entry["isComplete"])
        and idx_entry["headerCoverage"] == "all_shards"
    )
    if idx_entry["isComplete"]:
        accounting_basis = (
            "all_shards_direct" if is_all_shards_direct else "rep_shards_propagated_complete"
        )
    else:
        accounting_basis = "rep_shards_propagated_partial" if has_prop else "direct_partial"
    acc_routed_pct = round((rb["routed_expert"] / tot_b) * 100.0, 1)
    return {
        "id": idx_entry["id"],
        "slug": slug,
        "model": idx_entry["model"],
        "repoId": idx_entry["repoId"],
        "upstreamLicense": idx_entry["lic"],
        "released": idx_entry.get("released"),
        "archFamily": idx_entry["archFamily"],
        "isMoe": idx_entry["isMoe"],
        "isHelper": idx_entry["isHelper"],
        "isComplete": idx_entry["isComplete"],
        "directTensors": idx_entry["directTensors"],
        "propagatedTensors": idx_entry["propagatedTensors"],
        "unprobedTensors": idx_entry["unprobedTensors"],
        "unprobedByRole": idx_entry["unprobedByRole"],
        "byteBalancePct": idx_entry["byteBalancePct"],
        "accountingBasis": accounting_basis,
        "layers": idx_entry["numLayers"],
        "denseLayers": idx_entry["denseLayers"],
        "moeLayers": idx_entry["moeLayers"],
        "mtpLayers": idx_entry["mtpLayers"],
        "experts": idx_entry["numExperts"],
        "activeExperts": idx_entry["numActiveExperts"],
        "sharedExperts": idx_entry["numSharedExperts"],
        "expertLayout": idx_entry["expertLayout"],
        "mixers": idx_entry["mixerKinds"],
        "primaryQuant": idx_entry["quantProfile"]["primary"],
        "mixedPrecision": idx_entry["quantProfile"]["isMixedPrecision"],
        "dtypes": idx_entry["quantProfile"]["dtypes"],
        "totalGb": round(idx_entry["totalBytes"] / 1e9, 2),
        "routedExpertPct": acc_routed_pct if idx_entry["isComplete"] else None,
        "accountedRoutedExpertPct": acc_routed_pct,
        "measuredRoutedExpertPct": acc_routed_pct if is_all_shards_direct else None,
        "memoryTableGb": round(rb["memory_table"] / 1e9, 2),
        "coreNonExpertGb": core_gb,
        "prunableAuxGb": prunable_aux_gb,
        "headerCoverage": idx_entry["headerCoverage"],
        "detailUrl": f"https://arknill.github.io/open-weight-model-ark-202612/data/xray/{slug}.json",
    }


def run_build(cache_dir: Path, out_dir: Path | None = None) -> int:
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    targets = select_target_rows(catalog)
    target_out_dir = out_dir.expanduser().resolve() if out_dir is not None else PUBLIC_DATA
    index_out = target_out_dir / "xray-index.json"
    jsonl_out = target_out_dir / "xray-summary.jsonl"
    detail_dir = target_out_dir / "xray"
    detail_dir.mkdir(parents=True, exist_ok=True)

    models_index: list[dict[str, Any]] = []
    jsonl_lines: list[str] = []
    ok_slugs: set[str] = set()
    stats = {
        "totalTargeted": len(targets),
        "dissected": 0,
        "moeCount": 0,
        "denseCount": 0,
        "skippedCount": 0,
        "allShardsCount": 0,
        "repShardsCount": 0,
        "configOnlyCount": 0,
    }

    for row in targets:
        slug = str(row["slug"])
        cpath = _safe_slug_json_path(cache_dir, slug)
        if not cpath.exists():
            # Strict missing-cache guard: never silently drop a targeted row when cache is missing
            missing_entry, _ = dissect_model(row, {"status": "error", "statusNote": "Cache file missing", "headers": {}, "shards": []})
            models_index.append(missing_entry)
            stats["skippedCount"] += 1
            continue
        raw = json.loads(cpath.read_text(encoding="utf-8"))
        idx_entry, detail_doc = dissect_model(row, raw)
        models_index.append(idx_entry)

        if detail_doc is not None and idx_entry["status"] == "ok":
            ok_slugs.add(slug)
            stats["dissected"] += 1
            if idx_entry["isMoe"]:
                stats["moeCount"] += 1
            else:
                stats["denseCount"] += 1
            cov = idx_entry["headerCoverage"]
            if cov == "all_shards":
                stats["allShardsCount"] += 1
            elif cov == "representative_shards":
                stats["repShardsCount"] += 1
            elif cov == "config_only":
                stats["configOnlyCount"] += 1

            detail_out = _safe_slug_json_path(detail_dir, slug)
            detail_out.write_text(
                json.dumps(detail_doc, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )
            jsonl_rec = _build_jsonl_record(idx_entry)
            jsonl_lines.append(json.dumps(jsonl_rec, ensure_ascii=False, separators=(",", ":")))
        else:
            stats["skippedCount"] += 1
            if idx_entry["headerCoverage"] == "config_only":
                stats["configOnlyCount"] += 1

    # Strict cleanup: remove any detail JSON not in current ok_slugs
    for old in detail_dir.glob("*.json"):
        if old.stem not in ok_slugs:
            old.unlink()

    index_payload = {
        "schemaVersion": "1.0.0",
        "generatedAt": now_iso(),
        "stats": stats,
        "models": models_index,
    }
    index_out.write_text(json.dumps(index_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    jsonl_out.write_text("\n".join(jsonl_lines) + ("\n" if jsonl_lines else ""), encoding="utf-8")

    if target_out_dir == PUBLIC_DATA.resolve() and SCHEMA_SRC.exists():
        SCHEMA_PUBLIC.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(SCHEMA_SRC, SCHEMA_PUBLIC)

    print(
        f"[build] dissected={stats['dissected']}/{stats['totalTargeted']} "
        f"(MoE={stats['moeCount']}, Dense={stats['denseCount']}, skipped={stats['skippedCount']}, "
        f"all_shards={stats['allShardsCount']}, rep_shards={stats['repShardsCount']})"
    )
    return 0


def run_verify_cache(cache_dir: Path, out_dir: Path | None = None) -> int:
    """Deterministically rebuild from offline HF cache in memory and verify 1:1 parity (excl. generatedAt) against published xray* output."""
    target_out_dir = out_dir.expanduser().resolve() if out_dir is not None else PUBLIC_DATA
    index_out = target_out_dir / "xray-index.json"
    jsonl_out = target_out_dir / "xray-summary.jsonl"
    detail_dir = target_out_dir / "xray"
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    targets = select_target_rows(catalog)
    exp_models: list[dict[str, Any]] = []
    exp_details: dict[str, dict[str, Any]] = {}
    exp_jsonl: list[str] = []
    exp_stats = {
        "totalTargeted": len(targets),
        "dissected": 0,
        "moeCount": 0,
        "denseCount": 0,
        "skippedCount": 0,
        "allShardsCount": 0,
        "repShardsCount": 0,
        "configOnlyCount": 0,
    }
    for row in targets:
        slug = row["slug"]
        cf = _safe_slug_json_path(cache_dir, slug)
        if not cf.exists():
            print(f"ERROR: cache file missing for {slug}: {cf}", file=sys.stderr)
            return 1
        raw = json.loads(cf.read_text(encoding="utf-8"))
        idx_entry, detail_doc = dissect_model(row, raw)
        exp_models.append(idx_entry)
        if detail_doc is not None and idx_entry["status"] == "ok":
            exp_stats["dissected"] += 1
            exp_details[slug] = detail_doc
            exp_stats["moeCount" if idx_entry["isMoe"] else "denseCount"] += 1
            cov = idx_entry["headerCoverage"]
            if cov == "all_shards":
                exp_stats["allShardsCount"] += 1
            elif cov == "representative_shards":
                exp_stats["repShardsCount"] += 1
            elif cov == "config_only":
                exp_stats["configOnlyCount"] += 1
            exp_jsonl.append(json.dumps(_build_jsonl_record(idx_entry), ensure_ascii=False, separators=(",", ":")))
        else:
            exp_stats["skippedCount"] += 1
            if idx_entry["headerCoverage"] == "config_only":
                exp_stats["configOnlyCount"] += 1

    errors: list[str] = []
    pub_idx = json.loads(index_out.read_text(encoding="utf-8"))
    if pub_idx.get("stats") != exp_stats:
        errors.append("xray-index.json stats mismatch vs cache rebuild")
    if pub_idx.get("models") != exp_models:
        errors.append("xray-index.json models mismatch vs cache rebuild")
    pub_jsonl = jsonl_out.read_text(encoding="utf-8")
    exp_jsonl_txt = "\n".join(exp_jsonl) + ("\n" if exp_jsonl else "")
    if pub_jsonl != exp_jsonl_txt:
        errors.append("xray-summary.jsonl byte mismatch vs cache rebuild")
    disk_slugs = {p.stem for p in detail_dir.glob("*.json")}
    if disk_slugs != set(exp_details.keys()):
        errors.append(f"detail JSON slug set mismatch: disk={len(disk_slugs)} vs cache={len(exp_details)}")
    for slug, exp_doc in exp_details.items():
        p = _safe_slug_json_path(detail_dir, slug)
        if not p.exists():
            errors.append(f"missing detail JSON {slug}.json")
            continue
        pub_doc = json.loads(p.read_text(encoding="utf-8"))
        pub_cmp = {k: v for k, v in pub_doc.items() if k != "generatedAt"}
        exp_cmp = {k: v for k, v in exp_doc.items() if k != "generatedAt"}
        if pub_cmp != exp_cmp:
            errors.append(f"detail JSON {slug}.json differs from deterministic cache rebuild")
            if len(errors) >= 10:
                break

    if errors:
        for e in errors:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1
    print(f"CACHE-PARITY OK: {len(exp_models)} targeted · {len(exp_details)} dissected · index/detail/jsonl 100% deterministic match")
    return 0


def run_fetch(cache_dir: Path, limit: int | None = None, force: bool = False) -> int:
    cache_dir.mkdir(parents=True, exist_ok=True)
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    targets = select_target_rows(catalog)
    if limit is not None:
        targets = targets[:limit]

    ok = gated = skipped = err = 0
    for idx, row in enumerate(targets, 1):
        rec = fetch_one_repo(row, cache_dir, force=force)
        st = rec["status"]
        if st == "ok":
            ok += 1
        elif st == "gated":
            gated += 1
        elif st in ("gguf_only", "non_safetensors"):
            skipped += 1
        else:
            err += 1
        print(
            f"[{idx:3d}/{len(targets)}] {st:<15} {rec['headerCoverage']:<21} "
            f"sh={len(rec.get('headers') or {}):2d}/{len(rec.get('shards') or []):3d}  "
            f"{row['slug']} ({rec.get('repoId')}) {rec.get('statusNote') or ''}",
            flush=True,
        )
        time.sleep(0.15)

    print(f"[fetch-done] total={len(targets)} ok={ok} gated={gated} non_st/gguf={skipped} err={err}")
    return 1 if err > 0 else 0


#
# Expanded Offline Self-Test Suite (Covers....!)
#


def run_self_test() -> int:
    # Test 1: DeepSeek V4 I8->MXFP4 (2x pack!) + Split dot preservation + Engram lookup vs wkv projection + vision isolation
    fake_row = {
        "id": "1_999",
        "slug": "test-ds-v4",
        "model": "Test-DS-V4",
        "cat": "초대형 MoE (T1)",
        "mod": "멀티모달",
        "orig_gb": 100.0,
        "prec": "FP8/FP4",
        "lic": "mit",
        "link_url": "https://huggingface.co/testorg/Test-DS-V4",
        "inf": {"runnable": True, "is_moe": True, "params_b": 100, "active_b": 10},
        "arch": {"family": "deepseek_v4_mla_dsa"},
    }
    fake_raw = {
        "status": "ok",
        "repoId": "testorg/Test-DS-V4",
        "commitSha": "abc1234",
        "probedAt": now_iso(),
        "shards": ["model-00001-of-00001.safetensors"],
        "shardSizes": {"model-00001-of-00001.safetensors": 100000},
        "config": {
            "model_type": "deepseek_v4",
            "num_hidden_layers": 2,
            "hidden_size": 64,
            "expert_dtype": "fp4",
            "n_routed_experts": 2,
            "num_experts_per_tok": 1,
            "n_shared_experts": 1,
            "compress_ratios": [0, 2, 1],
            "indexer_types": ["full", "shared"],
            "quantization_config": {"quant_method": "fp8"},
        },
        "headers": {
            "model-00001-of-00001.safetensors": {
                "vision.blocks.0.attn.qkv.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [0, 8192]},
                "layers.0.attn.wkv.weight": {"dtype": "F8_E4M3", "shape": [64, 64], "data_offsets": [8192, 12288]},
                "layers.0.ffn.gate.weight": {"dtype": "BF16", "shape": [2, 64], "data_offsets": [12288, 12544]},
                "layers.0.ffn.experts.0.w1.weight": {"dtype": "I8", "shape": [64, 32], "data_offsets": [12544, 14592]},
                "layers.0.ffn.experts.0.w1.scale": {"dtype": "F8_E8M0", "shape": [64, 2], "data_offsets": [14592, 14720]},
                "layers.0.ffn.experts.1.w1.weight": {"dtype": "I8", "shape": [64, 32], "data_offsets": [14720, 16768]},
                "layers.0.ffn.experts.1.w1.scale": {"dtype": "F8_E8M0", "shape": [64, 2], "data_offsets": [16768, 16896]},
                "layers.1.engram.embed.weight": {"dtype": "F8_E4M3", "shape": [128, 64], "data_offsets": [16896, 25088]},
                "layers.1.engram.embed.scale": {"dtype": "F8_E8M0", "shape": [128, 2], "data_offsets": [25088, 25344]},
                "layers.1.engram.wkv.weight": {"dtype": "F8_E4M3", "shape": [32, 64], "data_offsets": [25344, 27392]},
                "layers.1.ffn.experts.0.w1.weight": {"dtype": "I8", "shape": [64, 32], "data_offsets": [27392, 29440]},
                "layers.1.ffn.experts.1.w1.weight": {"dtype": "I8", "shape": [64, 32], "data_offsets": [29440, 31488]},
            }
        },
    }
    idx, det = dissect_model(fake_row, fake_raw)
    assert det is not None
    # 4 experts * 64 * 32 * 2 (FP4 in I8!) = 16384 logical params!
    assert det["roleParams"]["routed_expert"] == 4 * 64 * 32 * 2, det["roleParams"]
    # Split dot preserved!
    l0_tmpls = [g["template"] for g in det["layerProfiles"][det["layers"][0]["profileId"]]]
    assert "layers.{L}.ffn.experts.{E}.w1.weight" in l0_tmpls, l0_tmpls
    # vision.blocks.0 stayed in vision, NOT layer 0; engram.wkv went to linear_mixer, NOT memory_table!
    assert idx["roleBytes"]["vision"] == 8192
    assert idx["roleBytes"]["memory_table"] == 8192 + 256
    assert idx["roleBytes"]["linear_mixer"] == 2048
    # Full ordered compress_ratios (including extra index beyond backbone) and indexer_types preserved!
    assert det["configSummary"]["compressRatiosByLayer"] == [0, 2, 1]
    assert det["configSummary"]["compressRatiosBackboneCount"] == 2
    assert "extra[2-2]: E2:1" in (det["configSummary"]["compressRatiosSchedule"] or "")
    assert det["configSummary"]["indexerTypesByLayer"] == ["full", "shared"]
    assert det["configSummary"]["indexerTypesSchedule"] == "L0:full, L1:shared"

    # Test 2: Gemma 4 BF16 router.scale (trainable weight, NOT scale!), BitNet 4x pack, Amazon Ergo 3D MoE, Kimi num_experts_per_token vs top_k=50
    gemma_raw = {
        "status": "ok",
        "repoId": "google/gemma-test",
        "commitSha": "111",
        "shards": ["model.safetensors"],
        "shardSizes": {"model.safetensors": 50000},
        "config": {"num_hidden_layers": 1, "top_k": 50, "num_experts_per_token": 8, "num_experts": 16},
        "headers": {
            "model.safetensors": {
                "model.layers.0.router.scale": {"dtype": "BF16", "shape": [64], "data_offsets": [0, 128]},
                "model.layers.0.feed_forward.down_proj": {"dtype": "U8", "shape": [16, 64, 32], "data_offsets": [128, 32896]},
                "model.layers.0.feed_forward.down_proj_scale": {"dtype": "U8", "shape": [16, 64, 1], "data_offsets": [32896, 33920]},
                "model.layers.0.feed_forward.down_proj_activation_scale": {"dtype": "BF16", "shape": [16], "data_offsets": [33920, 33952]},
                "model.layers.0.feed_forward.gate_kernel": {"dtype": "BF16", "shape": [64, 16], "data_offsets": [33952, 36000]},
            }
        },
    }
    idx2, det2 = dissect_model(fake_row, gemma_raw)
    assert det2 is not None
    assert idx2["numActiveExperts"] == 8, f"must ignore generation top_k=50, got {idx2['numActiveExperts']}"
    assert idx2["moeLayers"] == 1 and idx2["expertLayout"] == "fused_3d"
    assert det2["roleParams"]["router"] == 64 + 64 * 16, det2["roleParams"]
    # *_proj_activation_scale must be classified as quant_aux (1024 + 32 = 1056)!
    assert idx2["scaleBytes"] == 1056, idx2["scaleBytes"]

    # Test 3: Content-Range parser strictness (: require numeric total when require_total=True!)
    assert _parse_content_range("bytes 0-7/1000", require_total=True) == (0, 7, 1000)
    assert _parse_content_range("bytes 8-127/*") == (8, 127, None)
    assert _parse_content_range("bytes 8-127/*", require_total=True) is None
    assert _parse_content_range("bytes 0-1000/1000", require_total=True) is None
    assert _parse_content_range("invalid") is None

    # Test 4: Partial shard failure cannot claim all_shards
    part_raw = dict(gemma_raw)
    part_raw["shards"] = ["s1.safetensors", "s2.safetensors"]
    part_raw["headers"] = {"s1.safetensors": gemma_raw["headers"]["model.safetensors"]}
    idx3, _ = dissect_model(fake_row, part_raw)
    assert idx3["headerCoverage"] == "representative_shards", idx3["headerCoverage"]

    # Test 5: Strict header width, unknown dtype, overlap, and weightMap key-diff checks!
    bad_width = {
        "status": "ok",
        "repoId": "test/bad",
        "commitSha": "111",
        "shards": ["s1.safetensors"],
        "shardSizes": {"s1.safetensors": 1024},
        "config": {"num_hidden_layers": 1},
        "headers": {"s1.safetensors": {"model.layers.0.q.weight": {"dtype": "BF16", "shape": [4, 4], "data_offsets": [0, 1]}}},
    }
    assert dissect_model(fake_row, bad_width)[0]["status"] == "error"

    bad_dtype = dict(bad_width, headers={"s1.safetensors": {"model.layers.0.q.weight": {"dtype": "BOGUS", "shape": [4, 4], "data_offsets": [0, 32]}}})
    assert dissect_model(fake_row, bad_dtype)[0]["status"] == "error"

    bad_overlap = dict(bad_width, headers={"s1.safetensors": {
        "model.layers.0.q.weight": {"dtype": "BF16", "shape": [4, 4], "data_offsets": [0, 32]},
        "model.layers.0.k.weight": {"dtype": "BF16", "shape": [4, 4], "data_offsets": [0, 32]},
    }})
    assert dissect_model(fake_row, bad_overlap)[0]["status"] == "error"

    # Same cardinality {q,k} vs {q,v} must mark k UNPROBED, extra=1, and block isComplete!
    diff_keys = {
        "status": "ok",
        "repoId": "test/diff",
        "commitSha": "111",
        "shards": ["s1.safetensors", "s2.safetensors"],
        "shardSizes": {"s1.safetensors": 16512, "s2.safetensors": 16512},
        "weightMap": {"model.layers.0.self_attn.q_proj.weight": "s1.safetensors", "model.layers.0.self_attn.k_proj.weight": "s2.safetensors"},
        "config": {"num_hidden_layers": 1},
        "headers": {
            "s1.safetensors": {"model.layers.0.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [0, 16384]}},
            "s2.safetensors": {"model.layers.0.self_attn.v_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [0, 16384]}},
        },
    }
    idx_dk, det_dk = dissect_model(fake_row, diff_keys)
    assert idx_dk["isComplete"] is False and idx_dk["unprobedTensors"] == 1 and idx_dk["headerCoverage"] == "representative_shards", idx_dk
    assert det_dk is not None and det_dk["missingWeightMapKeysCount"] == 1 and det_dk["extraHeaderKeysCount"] == 1

    # Extra key {q,k,v} vs weightMap {q,k} must block all_shards & isComplete!
    extra_keys = {
        "status": "ok",
        "repoId": "test/extra",
        "commitSha": "111",
        "shards": ["s1.safetensors", "s2.safetensors"],
        "shardSizes": {"s1.safetensors": 33024, "s2.safetensors": 33024},
        "weightMap": {"model.layers.0.self_attn.q_proj.weight": "s1.safetensors", "model.layers.0.self_attn.k_proj.weight": "s2.safetensors"},
        "config": {"num_hidden_layers": 1},
        "headers": {
            "s1.safetensors": {"model.layers.0.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [0, 16384]}},
            "s2.safetensors": {
                "model.layers.0.self_attn.k_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [0, 16384]},
                "model.layers.0.self_attn.v_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [16384, 32768]},
            },
        },
    }
    idx_ek, det_ek = dissect_model(fake_row, extra_keys)
    assert idx_ek["isComplete"] is False and idx_ek["headerCoverage"] == "representative_shards", idx_ek
    assert det_ek is not None and det_ek["extraHeaderKeysCount"] == 1

    # Gap between tensors, non-zero start, or zero header room must reject shard!
    bad_gap = dict(bad_width, shardSizes={"s1.safetensors": 16512}, headers={"s1.safetensors": {
        "model.layers.0.q.weight": {"dtype": "BF16", "shape": [4096], "data_offsets": [0, 8192]},
        "model.layers.0.k.weight": {"dtype": "BF16", "shape": [4096], "data_offsets": [8193, 16385]},
    }})
    assert dissect_model(fake_row, bad_gap)[0]["status"] == "error"

    bad_start = dict(bad_width, shardSizes={"s1.safetensors": 16512}, headers={"s1.safetensors": {
        "model.layers.0.q.weight": {"dtype": "BF16", "shape": [4096], "data_offsets": [1, 8193]},
    }})
    assert dissect_model(fake_row, bad_start)[0]["status"] == "error"

    bad_no_hdr = dict(bad_width, shardSizes={"s1.safetensors": 8192}, headers={"s1.safetensors": {
        "model.layers.0.q.weight": {"dtype": "BF16", "shape": [4096], "data_offsets": [0, 8192]},
    }})
    assert dissect_model(fake_row, bad_no_hdr)[0]["status"] == "error"

    # Missing key in an already-probed shard must NEVER be resurrected via propagation!
    missing_in_probed = {
        "status": "ok",
        "repoId": "test/missing-probed",
        "commitSha": "111",
        "shards": ["s1.safetensors", "s2.safetensors"],
        "shardSizes": {"s1.safetensors": 160, "s2.safetensors": 16512},
        "weightMap": {
            "model.layers.0.self_attn.q_proj.weight": "s1.safetensors",
            "model.layers.0.self_attn.k_proj.weight": "s2.safetensors",
            "model.layers.1.self_attn.q_proj.weight": "s2.safetensors",
        },
        "config": {"num_hidden_layers": 2},
        "headers": {
            "s1.safetensors": {"model.layers.0.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [4, 4], "data_offsets": [0, 32]}},
            "s2.safetensors": {"model.layers.0.self_attn.k_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [0, 16384]}},
        },
    }
    idx_mip, det_mip = dissect_model(fake_row, missing_in_probed)
    assert idx_mip["isComplete"] is False and idx_mip["propagatedTensors"] == 0 and idx_mip["unprobedTensors"] == 1, idx_mip
    assert det_mip is not None and det_mip["missingWeightMapKeysCount"] == 1
    assert det_mip["layers"][0]["headerSource"] == "probed"
    assert det_mip["layers"][1]["headerSource"] == "unprobed"

    # Per-layer headerSource must distinguish partial_direct (direct>0, prop=0, unprobed>0) even when ANOTHER layer propagated!
    mixed_layer_partial = {
        "status": "ok",
        "repoId": "test/mixed-partial-direct",
        "commitSha": "222",
        "shards": ["s1.safetensors", "s2.safetensors", "s3.safetensors"],
        "shardSizes": {"s1.safetensors": 16512, "s2.safetensors": 16512, "s3.safetensors": 16512},
        "weightMap": {
            "model.layers.0.self_attn.q_proj.weight": "s1.safetensors",
            "model.layers.0.self_attn.k_proj.weight": "s1.safetensors",
            "model.layers.1.self_attn.q_proj.weight": "s2.safetensors",
            "model.layers.1.self_attn.k_proj.weight": "s2.safetensors",
            "model.layers.2.self_attn.q_proj.weight": "s3.safetensors",
            "model.layers.2.self_attn.k_proj.weight": "s2.safetensors",
        },
        "config": {"num_hidden_layers": 3},
        "headers": {
            "s1.safetensors": {
                "model.layers.0.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [0, 8192]},
                "model.layers.0.self_attn.k_proj.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [8192, 16384]},
            },
            "s2.safetensors": {
                # L1 q_proj probed, L1 k_proj missing in probed shard -> unprobed; L2 k_proj missing -> unprobed
                "model.layers.1.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [0, 8192]},
            },
            # s3 unprobed -> L2 q_proj gets propagated from L0!
        },
    }
    idx_mlp, det_mlp = dissect_model(fake_row, mixed_layer_partial)
    assert idx_mlp["propagatedTensors"] == 1 and idx_mlp["unprobedTensors"] == 2, idx_mlp
    assert det_mlp is not None
    assert det_mlp["layers"][0]["headerSource"] == "probed", det_mlp["layers"][0]
    assert det_mlp["layers"][1]["headerSource"] == "partial_direct", det_mlp["layers"][1]
    assert det_mlp["layers"][2]["headerSource"] == "partial_propagated", det_mlp["layers"][2]

    # Unprobed shard with < 8 B header room must overflow & block isComplete; zero repo_st_bytes cannot be complete!
    unprobed_tight = {
        "status": "ok",
        "repoId": "test/tight-unprobed",
        "commitSha": "111",
        "shards": ["s1.safetensors", "s2.safetensors"],
        "shardSizes": {"s1.safetensors": 16512, "s2.safetensors": 16384 + 7},
        "weightMap": {
            "model.layers.0.self_attn.q_proj.weight": "s1.safetensors",
            "model.layers.1.self_attn.q_proj.weight": "s2.safetensors",
        },
        "config": {"num_hidden_layers": 2},
        "headers": {
            "s1.safetensors": {"model.layers.0.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [0, 16384]}},
        },
    }
    idx_ut, _ = dissect_model(fake_row, unprobed_tight)
    assert idx_ut["isComplete"] is False and idx_ut["shardOverflowCount"] == 1 and idx_ut["unprobedTensors"] == 1, idx_ut

    zero_sz = dict(gemma_raw, shardSizes={"model.safetensors": 0})
    idx_zs, _ = dissect_model(fake_row, zero_sz)
    assert idx_zs["isComplete"] is False and idx_zs["byteBalancePct"] is None, idx_zs

    # Multi-shard with a single shard size=0 (observed or unprobed) must NOT be marked complete!
    multi_zero_obs = {
        "status": "ok",
        "repoId": "test/multi-zero-obs",
        "commitSha": "111",
        "shards": ["s1.safetensors", "s2.safetensors"],
        "shardSizes": {"s1.safetensors": 16512, "s2.safetensors": 0},
        "weightMap": {
            "model.layers.0.self_attn.q_proj.weight": "s1.safetensors",
            "model.layers.0.self_attn.k_proj.weight": "s2.safetensors",
        },
        "config": {"num_hidden_layers": 1},
        "headers": {
            "s1.safetensors": {"model.layers.0.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [0, 16384]}},
            "s2.safetensors": {"model.layers.0.self_attn.k_proj.weight": {"dtype": "BF16", "shape": [4], "data_offsets": [0, 8]}},
        },
    }
    idx_mzo, _ = dissect_model(fake_row, multi_zero_obs)
    assert idx_mzo["isComplete"] is False, idx_mzo

    multi_zero_unprobed = {
        "status": "ok",
        "repoId": "test/multi-zero-unprobed",
        "commitSha": "111",
        "shards": ["s1.safetensors", "s2.safetensors"],
        "shardSizes": {"s1.safetensors": 16512},
        "weightMap": {
            "model.layers.0.self_attn.q_proj.weight": "s1.safetensors",
            "model.layers.1.self_attn.q_proj.weight": "s2.safetensors",
        },
        "config": {"num_hidden_layers": 2},
        "headers": {
            "s1.safetensors": {"model.layers.0.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [0, 16384]}},
        },
    }
    idx_mzu, _ = dissect_model(fake_row, multi_zero_unprobed)
    assert idx_mzu["isComplete"] is False, idx_mzu

    # Ergo-style MoE layer overflowing to UNPROBED must preserve ffnKind='moe', hasSharedExpert=True & routed_expert role!
    ergo_overflow = {
        "status": "ok",
        "repoId": "test/ergo-fixture",
        "commitSha": "111",
        "shards": ["s1.safetensors", "s2.safetensors"],
        "shardSizes": {"s1.safetensors": 65536, "s2.safetensors": 100},
        "weightMap": {
            "layers.0.feed_forward.down_proj": "s1.safetensors",
            "layers.0.feed_forward.up_proj": "s1.safetensors",
            "layers.0.feed_forward.gate_kernel": "s1.safetensors",
            "layers.0.feed_forward.router_bias": "s1.safetensors",
            "layers.0.feed_forward.shared_experts.down_proj": "s1.safetensors",
            "layers.1.feed_forward.down_proj": "s2.safetensors",
            "layers.1.feed_forward.up_proj": "s2.safetensors",
            "layers.1.feed_forward.gate_kernel": "s2.safetensors",
            "layers.1.feed_forward.router_bias": "s2.safetensors",
            "layers.1.feed_forward.shared_experts.down_proj": "s2.safetensors",
        },
        "config": {"num_hidden_layers": 2, "num_experts": 16},
        "headers": {
            "s1.safetensors": {
                "layers.0.feed_forward.down_proj": {"dtype": "U8", "shape": [16, 4, 8], "data_offsets": [0, 512]},
                "layers.0.feed_forward.up_proj": {"dtype": "U8", "shape": [16, 4, 8], "data_offsets": [512, 1024]},
                "layers.0.feed_forward.gate_kernel": {"dtype": "BF16", "shape": [8, 16], "data_offsets": [1024, 1280]},
                "layers.0.feed_forward.router_bias": {"dtype": "BF16", "shape": [16], "data_offsets": [1280, 1312]},
                "layers.0.feed_forward.shared_experts.down_proj": {"dtype": "BF16", "shape": [8, 8], "data_offsets": [1312, 1440]},
            },
        },
    }
    overflow_idx, overflow_detail = dissect_model(fake_row, ergo_overflow)
    assert overflow_idx["isComplete"] is False and overflow_idx["moeLayers"] == 2 and overflow_idx["denseLayers"] == 0, overflow_idx
    assert overflow_idx["unprobedByRole"].get("routed_expert") == 2 and overflow_idx["unprobedByRole"].get("dense_ffn", 0) == 0, overflow_idx
    assert overflow_detail is not None and overflow_detail["layers"][1]["ffnKind"] == "moe" and overflow_detail["layers"][1]["hasSharedExpert"] is True, overflow_detail["layers"][1]

    # Goedel-style shard mismatch & Step-style duplicate keys with identical unique key set remain complete!
    misplaced_ok = {
        "status": "ok",
        "repoId": "test/goedel",
        "commitSha": "111",
        "shards": ["s1.safetensors", "s2.safetensors"],
        "shardSizes": {"s1.safetensors": 16512, "s2.safetensors": 16512},
        "weightMap": {"model.layers.0.self_attn.q_proj.weight": "s2.safetensors", "model.layers.0.self_attn.k_proj.weight": "s1.safetensors"},
        "config": {"num_hidden_layers": 1},
        "headers": {
            "s1.safetensors": {"model.layers.0.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [0, 16384]}},
            "s2.safetensors": {"model.layers.0.self_attn.k_proj.weight": {"dtype": "BF16", "shape": [8192], "data_offsets": [0, 16384]}},
        },
    }
    idx_mp, det_mp = dissect_model(fake_row, misplaced_ok)
    assert idx_mp["isComplete"] is True and idx_mp["headerCoverage"] == "all_shards", idx_mp
    assert det_mp is not None and det_mp["misplacedShardKeysCount"] == 2 and det_mp["missingWeightMapKeysCount"] == 0 and det_mp["extraHeaderKeysCount"] == 0

    # Test 6: Sequential numeric MLP weights (`mlp.\d+.weight`, e.g. bfl-flung-8b) -> dense FFN!
    flung_row = dict(fake_row, id="1_165", slug="test-flung-8b", model="Test-Flung-8B", cat="확산 LLM", mod="텍스트", released="2026-12-10", inf={"runnable": True, "is_moe": False, "is_vlm": False, "params_b": 8})
    flung_raw = {
        "status": "ok",
        "repoId": "testorg/flung-8b",
        "commitSha": "flung123",
        "shards": ["model.safetensors"],
        "shardSizes": {"model.safetensors": 100000},
        "config": {"num_hidden_layers": 2, "hidden_size": 64},
        "headers": {
            "model.safetensors": {
                "blocks.0.attn.qkv.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [0, 8192]},
                "blocks.0.attn.proj.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [8192, 16384]},
                "blocks.0.mlp.0.weight": {"dtype": "BF16", "shape": [128, 64], "data_offsets": [16384, 32768]},
                "blocks.0.mlp.2.weight": {"dtype": "BF16", "shape": [64, 128], "data_offsets": [32768, 49152]},
                "blocks.1.attn.qkv.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [49152, 57344]},
                "blocks.1.mlp.0.weight_packed": {"dtype": "U8", "shape": [128, 32], "data_offsets": [57344, 61440]},
                "blocks.1.mlp.2.bias": {"dtype": "BF16", "shape": [64], "data_offsets": [61440, 61568]},
            }
        },
    }
    idx_fl, det_fl = dissect_model(flung_row, flung_raw)
    assert det_fl is not None
    assert idx_fl["numLayers"] == 2 and idx_fl["denseLayers"] == 2 and idx_fl["moeLayers"] == 0, idx_fl
    assert all(l["ffnKind"] == "dense" for l in det_fl["layers"]), det_fl["layers"]
    assert idx_fl["roleBytes"]["dense_ffn"] > 0 and idx_fl["released"] == "2026-12-10", idx_fl

    # Test 7: Real-weight isVlm parity (observed OR unprobed vision), !isMoe 5-field cleanup, and released normalization!
    vlm_false_row = dict(fake_row, id="1_27", slug="test-text-only-vlm-flag", mod="멀티모달", released="2026-04", inf={"runnable": True, "is_moe": False, "is_vlm": True, "params_b": 10})
    vlm_false_raw = {
        "status": "ok",
        "repoId": "testorg/no-vis-dense",
        "commitSha": "novis123",
        "shards": ["model.safetensors"],
        "shardSizes": {"model.safetensors": 100000},
        "config": {
            "num_hidden_layers": 1,
            "num_experts": 512,
            "num_experts_per_tok": 8,
            "n_shared_experts": 1,
            "first_k_dense_replace": 4,
        },
        "headers": {
            "model.safetensors": {
                "model.layers.0.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [0, 8192]},
                "model.layers.0.mlp.up_proj.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [8192, 16384]},
            }
        },
    }
    idx_vf, det_vf = dissect_model(vlm_false_row, vlm_false_raw)
    assert det_vf is not None
    assert idx_vf["isVlm"] is False, f"expected isVlm=False when 0 vision tensors, got {idx_vf['isVlm']}"
    assert idx_vf["isMoe"] is False, idx_vf
    for k5 in ("numExperts", "numActiveExperts", "numSharedExperts", "firstKDense", "routerSlots"):
        assert idx_vf[k5] is None and det_vf[k5] is None, f"expected {k5}=None when isMoe=False, got {idx_vf[k5]}"
    assert idx_vf["released"] == "2026-04" and det_vf["released"] == "2026-04"
    assert _build_jsonl_record(idx_vf)["released"] == "2026-04"

    # Unprobed vision tensor still marks isVlm=True; absent/invalid released -> None
    unp_vis_row = dict(vlm_false_row, released="invalid-date")
    unp_vis_raw = {
        "status": "ok",
        "repoId": "testorg/unp-vis",
        "commitSha": "unpvis1",
        "shards": ["s1.safetensors", "s2.safetensors"],
        "shardSizes": {"s1.safetensors": 16512, "s2.safetensors": 16512},
        "weightMap": {
            "model.layers.0.self_attn.q_proj.weight": "s1.safetensors",
            "vision_tower.patch_embed.weight": "s2.safetensors",
        },
        "config": {"num_hidden_layers": 1},
        "headers": {
            "s1.safetensors": {"model.layers.0.self_attn.q_proj.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [0, 8192]}},
        },
    }
    idx_uv, _ = dissect_model(unp_vis_row, unp_vis_raw)
    assert idx_uv["isVlm"] is True and idx_uv["unprobedByRole"].get("vision") == 1, idx_uv
    assert idx_uv["released"] is None

    # Test 8: 110-target contract & RAG MoE exclusion (rag_embed / rag_rerank / rag / cat=RAG)!
    synth_cat = {
        "sheets": [
            {
                "key": "s1",
                "rows": [
                    {"id": "1_a", "slug": "llm-dense", "cat": "공식 LLM", "inf": {"role": "llm_dense", "is_moe": False}},
                    {"id": "1_b", "slug": "audio-moe", "cat": "음성/S2S", "inf": {"role": "audio_omni", "is_moe": True}},
                    {"id": "1_197", "slug": "rag-moe-embed", "cat": "RAG", "inf": {"role": "rag_embed", "is_moe": True}},
                    {"id": "1_203", "slug": "rag-moe-nomic", "cat": "RAG", "inf": {"role": "rag_embed", "is_moe": True}},
                    {"id": "1_r1", "slug": "rag-rerank-moe", "cat": "RAG", "inf": {"role": "rag_rerank", "is_moe": True}},
                    {"id": "1_r2", "slug": "rag-role-literal", "cat": "공식 LLM", "inf": {"role": "rag", "is_moe": True}},
                ],
            }
        ]
    }
    synth_ids = [r["id"] for r in select_target_rows(synth_cat)]
    assert synth_ids == ["1_a", "1_b"], f"RAG MoE leaked into targets: {synth_ids}"
    if CATALOG_PATH.exists():
        live_cat = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
        base_targets = select_target_rows(live_cat)
        assert len(base_targets) == 138, f"Expected 138 X-Ray targets, got {len(base_targets)}"
        # Simulate parallel catalog update setting is_moe=True on 1_197 and 1_203
        for sh in live_cat.get("sheets", []):
            if sh.get("key") == "s1":
                for r in sh.get("rows", []):
                    if r.get("id") in ("1_197", "1_203"):
                        r.setdefault("inf", {})["is_moe"] = True
        mut_targets = select_target_rows(live_cat)
        assert [r["id"] for r in mut_targets] == [r["id"] for r in base_targets], "RAG MoE broke 138-target contract!"

    # Test 9: Multi-stack submodule collision (Boltz-2 pattern) isolates primary stack
    # into layers[] and preserves secondary stacks in auxBlocks without dropping bytes/tensors!
    ms_row = {
        "id": "1_ms",
        "slug": "test-multistack",
        "model": "Test MultiStack Bio",
        "cat": "수학/과학",
        "orig_gb": 0.1,
        "prec": "BF16",
        "lic": "mit",
        "released": "2026-06-01",
        "inf": {"is_moe": False, "is_vlm": False, "params_b": 0.5, "active_b": 0.5, "role": "bio_science"},
        "arch": {"family": "bio_genomics_struct"},
    }
    ms_headers = {}
    off = 0
    for i in range(4):
        ms_headers[f"core.pairformer_module.layers.{i}.attn.q_proj.weight"] = {"dtype": "BF16", "shape": [16, 16], "data_offsets": [off, off + 512]}
        off += 512
        ms_headers[f"core.pairformer_module.layers.{i}.mlp.up_proj.weight"] = {"dtype": "BF16", "shape": [16, 16], "data_offsets": [off, off + 512]}
        off += 512
    for i in range(2):
        ms_headers[f"core.token_transformer.layers.{i}.attn.q_proj.weight"] = {"dtype": "BF16", "shape": [16, 16], "data_offsets": [off, off + 512]}
        off += 512
    ms_raw = {
        "status": "ok",
        "repoId": "testorg/multistack",
        "commitSha": "ms123",
        "shards": ["model.safetensors"],
        "shardSizes": {"model.safetensors": off + 256},
        "weightMap": {k: "model.safetensors" for k in ms_headers},
        "config": {},
        "headers": {"model.safetensors": ms_headers},
    }
    idx_ms, det_ms = dissect_model(ms_row, ms_raw)
    assert det_ms is not None
    assert idx_ms["numLayers"] == 4, idx_ms
    assert det_ms["layers"][0]["tensorCount"] == 2, f"Secondary stack leaked into L0: {det_ms['layers'][0]}"
    assert idx_ms["totalBytes"] == off and idx_ms["totalTensors"] == 10, idx_ms

    # Test 10: Explicit text_config.local_layer_ids classifies SWA vs Full Attn accurately!
    assert _infer_mixer_kind(0, ["model.layers.0.attn.q_proj.weight"], {"local_layer_ids": [0, 1, 2], "sliding_window_size": 1024}) == "swa_attn"
    assert _infer_mixer_kind(5, ["model.layers.5.attn.q_proj.weight"], {"local_layer_ids": [0, 1, 2], "sliding_window_size": 1024}) == "full_attn"

    # Test 11: 0-based GLM linear_attn_config & 1-based Kimi dsa_config.dsa_layers
    glm_lac = {"linear_attn_config": {"kda_layers": [0, 1, 2, 4], "full_attn_layers": [3]}, "layer_types": ["linear_attention", "linear_attention", "linear_attention", "deepseek_sparse_attention", "linear_attention"]}
    assert _infer_mixer_kind(2, ["model.layers.2.self_attn.k_conv1d.weight"], glm_lac) == "linear_kda"
    assert _infer_mixer_kind(3, ["model.layers.3.self_attn.kv_a_proj_with_mqa.weight", "model.layers.3.self_attn.indexer.wk.weight"], glm_lac) == "mla_dsa"
    assert _infer_mixer_kind(4, ["model.layers.4.self_attn.f_a_proj.weight"], glm_lac) == "linear_kda"
    kimi_lac = {"linear_attn_config": {"kda_layers": [1, 2, 3], "full_attn_layers": [4]}, "dsa_config": {"dsa_layers": [4], "index_topk": 2048}}
    assert _infer_mixer_kind(2, ["language_model.model.layers.2.self_attn.f_a_proj.weight"], kimi_lac) == "linear_kda"
    assert _infer_mixer_kind(3, ["language_model.model.layers.3.self_attn.kv_a_proj_with_mqa.weight"], kimi_lac) == "mla_dsa"

    # Test 12: Mistral-Large-4 mtp_dspark.backbone.layers.{0,1,2} splits into 3 MTP layers
    assert _extract_layer_index("mtp_dspark.backbone.layers.0.attention.wo.weight", 72) == ("mtp", 0)
    assert _extract_layer_index("mtp_dspark.backbone.layers.1.attention.wo.weight", 72) == ("mtp", 1)
    assert _extract_layer_index("mtp_dspark.backbone.layers.2.attention.wo.weight", 72) == ("mtp", 2)
    assert _extract_layer_index("mtp_dspark.autoregressive_head.output.weight", 72) == ("mtp", 0)

    # Test 13: Hy4.1 model.dfly_layers.logit_correction.hidden_norm stays in "other", not "head"
    assert _extract_layer_index("model.dfly_layers.logit_correction.hidden_norm.weight", 42) == ("other", None)
    assert _extract_layer_index("model.dfly_layers.0.input_layernorm.weight", 42) == ("other", None)
    assert _extract_layer_index("model.norm.weight", 42) == ("head", None)

    # Test 14: NemoChonk DSA!=MLA & GDP=linear_gdn, Ling 3.2/3.3=linear_kda, Transcribe=mamba vs Dory=linear_gdn
    assert _infer_mixer_kind(5, ["layers.5.attention.wk.weight", "layers.5.attention.wv.weight", "layers.5.attention.indexer.wk.weight"], {"dsa": {"topk": 2048}, "kv_lora_rank": None}) == "sparse_attn"
    assert _infer_mixer_kind(0, ["layers.0.attention.decay.A_log", "layers.0.attention.w_beta.weight", "layers.0.attention.w_decay.weight", "layers.0.attention.q_conv1d.weight"], {"gdp": {"n_qk_heads": 40}, "hybrid_layer_pattern": "M-M-M*"}) == "linear_gdn"
    assert _infer_mixer_kind(0, ["model.layers.0.attention.A_log", "model.layers.0.attention.f_proj.weight", "model.layers.0.attention.q_conv1d.weight"], {"kda_safe_gate": True, "kda_lower_bound": -5}) == "linear_kda"
    assert _infer_mixer_kind(7, ["model.layers.7.attention.kv_a_proj_with_mqa.weight", "model.layers.7.attention.indexer.wk.weight"], {"kda_safe_gate": True, "kda_lower_bound": -5}) == "mla_dsa"
    assert _infer_mixer_kind(0, ["llm.model.layers.0.mixer._fp32_params.A_log", "llm.model.layers.0.mixer._fp32_params.D", "llm.model.layers.0.mixer.conv1d.weight"], {"model_type": "nemotron_h", "use_mamba_kernels": True, "layers_block_type": ["linear_attention"]}) == "mamba"
    assert _infer_mixer_kind(0, ["model.layers.0.mixer.in_proj.weight", "model.layers.0.mixer.A_log"], {"model_type": "nemotron_dory", "layers_block_type": ["linear_attention"]}) == "linear_gdn"

    # Test 15: Raw indexer_types slots vs actual sparse/MLA+DSA backbone count distinction
    glm_indexer_headers = {
        "model.embed_tokens.weight": {"dtype": "BF16", "shape": [1000, 64], "data_offsets": [0, 128000]},
        "model.layers.0.self_attn.k_conv1d.weight": {"dtype": "BF16", "shape": [64, 4], "data_offsets": [128000, 128512]},
        "model.layers.1.self_attn.kv_a_proj_with_mqa.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [128512, 136704]},
        "model.layers.1.self_attn.indexer.wk.weight": {"dtype": "BF16", "shape": [64, 64], "data_offsets": [136704, 144896]},
        "lm_head.weight": {"dtype": "BF16", "shape": [1000, 64], "data_offsets": [144896, 272896]},
    }
    idx_row = {"id": "t_idx", "slug": "t-idx", "model": "GLM-Indexer-Fixture", "cat": "공식 LLM", "prec": "BF16", "lic": "MIT", "orig_gb": 1.0, "inf": {"is_moe": False, "is_vlm": False}, "arch": {"family": "glm53_hybrid_mhc"}}
    idx_raw = {
        "status": "ok",
        "repoId": "test/idx-fixture",
        "headerCoverage": "all_shards",
        "totalShards": 1,
        "probedShards": 1,
        "config": {
            "num_hidden_layers": 2,
            "hidden_size": 64,
            "linear_attn_config": {"kda_layers": [0], "full_attn_layers": [1]},
            "indexer_types": ["full", "full"],
            "index_n_heads": 32,
            "index_head_dim": 128,
            "index_topk": 2048,
        },
        "headers": {"model.safetensors": glm_indexer_headers},
    }
    _, det_idx = dissect_model(idx_row, idx_raw)
    assert det_idx is not None
    assert det_idx["configSummary"]["indexerSummary"] == "1 active / 2 cfg (2×full) · 32h×d128 top2048", det_idx["configSummary"]

    # Test 16: ERNIE compressor-only layer != mla_dsa; MLA+indexer layer == mla_dsa
    assert _infer_mixer_kind(0, ["model.layers.0.self_attn.core_attention.compressor.linear_wkv.weight", "model.layers.0.self_attn.q_proj.weight"], {}) == "compressed_attn"
    assert _infer_mixer_kind(7, ["model.layers.7.self_attn.kv_a_proj_with_mqa.weight", "model.layers.7.self_attn.core_attention.indexer.wk.weight"], {}) == "mla_dsa"

    # Test 17: Hybrid local SWA + projected global MLA (global_every + final_layer_global + attn.w_c)
    r1_cfg = {"num_hidden_layers": 62, "global_every": 4, "final_layer_global": True, "sliding_window": 2048, "global_mla_projected": True, "global_mla_latent_dim": 512}
    assert _infer_mixer_kind(0, ["layers.0.attn.w_q", "layers.0.attn.w_k", "layers.0.attn.w_v"], r1_cfg) == "swa_attn"
    assert _infer_mixer_kind(3, ["layers.3.attn.w_q", "layers.3.attn.w_c", "layers.3.attn.w_k"], r1_cfg) == "mla"
    assert _infer_mixer_kind(61, ["layers.61.attn.w_q", "layers.61.attn.w_c", "layers.61.attn.w_k"], r1_cfg) == "mla"

    print("SELF-TEST PASS (17/17 suites: DS-V4-Hybrid, Ergo+Gemma-PLE, Range-206, Coverage-Guard, Missing-Cache-Guard, MLP-Idx, VLM/MoE/Released, 110-Target-Scope, MultiStack, LocalLayerIds, GLM-Kimi-DSA, DSpark-Backbone, DFly-Other, Mixers, IndexerActiveVsCfg, CompressorVsMLA, HybridSwaGlobalMla)")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Build Open-Weight Model X-Ray dataset")
    ap.add_argument("--self-test", action="store_true", help="Run offline classifier unit tests")
    ap.add_argument("--fetch", action="store_true", help="Fetch public HF config/index/safetensors headers to cache")
    ap.add_argument("--patch-unprobed", action="store_true", help="Fetch ONLY missing shards for partial models")
    ap.add_argument("--build", action="store_true", help="Build public/data/xray* from cache (fully offline)")
    ap.add_argument("--verify-cache", action="store_true", help="Verify published public/data/xray* matches deterministic cache rebuild 1:1 (excl. generatedAt)")
    ap.add_argument("--cache-dir", type=str, default="", help="Local cache dir outside git repo")
    ap.add_argument("--out-dir", type=str, default="", help="Optional output dir for --build / --verify-cache (defaults to public/data)")
    ap.add_argument("--limit", type=int, default=None, help="Limit fetch count for smoke testing")
    ap.add_argument("--force", action="store_true", help="Refetch cached entries")
    args = ap.parse_args()

    if args.self_test:
        return run_self_test()
    if not args.cache_dir:
        print("ERROR: --cache-dir is required for --fetch / --patch-unprobed / --build / --verify-cache", file=sys.stderr)
        return 2
    cache_dir = Path(args.cache_dir).expanduser().resolve()
    out_dir = Path(args.out_dir).expanduser().resolve() if args.out_dir else None
    if args.fetch:
        rc = run_fetch(cache_dir, limit=args.limit, force=args.force)
        if rc != 0:
            return rc
    if args.patch_unprobed:
        rc = run_patch_unprobed(cache_dir)
        if rc != 0:
            return rc
    if args.build:
        return run_build(cache_dir, out_dir=out_dir)
    if args.verify_cache:
        return run_verify_cache(cache_dir, out_dir=out_dir)
    if not args.fetch and not args.patch_unprobed and not args.build and not args.verify_cache:
        ap.print_help()
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
