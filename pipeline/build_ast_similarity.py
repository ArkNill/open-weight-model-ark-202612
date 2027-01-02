#!/usr/bin/env python3
"""build_ast_similarity.py — Offline static Python AST structural similarity analyzer (Tier 2).

Security & Licensing Boundaries:
  - Strictly static analysis via Python stdlib `ast.parse` ONLY.
  - NEVER imports, executes, evaluates, or loads remote model code (`trust_remote_code` forbidden).
  - Enforces per-file byte limit (2 MiB), AST node limit (150,000), and nesting depth guard (96).
  - Raw fetched `.py` source files live strictly in `--cache-dir` outside the public repository.
  - Published `pipeline/ast-code-metrics.json` stores ZERO third-party source lines: only public
    model identifiers, source repository URLs, pinned commit SHAs, file names, component role
    counts, and undirected similarity evidence.
  - Undirected `code_ast` edges NEVER auto-promote into curated directed `verifiedLineage`.

Methodology:
  1. Component-role extraction (`attention`, `moe_router`, `ffn`, `decoder_layer`, `norm_pos`,
     `model_backbone`) stripping docstrings, comments, type annotations, and logging calls.
  2. Scope-normalized AST representation: resolves import aliases, alpha-renames local variables,
     parameters, class names, and non-library attributes in binding order while preserving PyTorch/
     math call semantics, operators, numeric axes/constants, slices, and control flow.
  3. Dual complementary signals:
     - Background-IDF weighted AST subtree Merkle hashes (size 4..24 nodes).
     - Background-IDF weighted Winnowing fingerprints (k=7, w=5) over normalized AST preorder tokens.
  4. 3-way common-ancestor boilerplate subtraction against background reference templates
     (e.g., standard Llama/Qwen/DeepSeek/Gemma/Mistral/Mamba implementations) to quantify
     residual non-boilerplate overlap (`residualNovelScore`).
"""
from __future__ import annotations

import argparse
import ast
import hashlib
import json
import math
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DATA = REPO_ROOT / "public" / "data"
METRICS_OUT = REPO_ROOT / "pipeline" / "ast-code-metrics.json"

ALGORITHM_VERSION = "2.0.0"
CACHE_VERSION = 1

MAX_SOURCE_BYTES = 2 * 1024 * 1024
MAX_AST_NODES = 150_000
MAX_AST_DEPTH = 96

SUBTREE_MIN_NODES = 4
SUBTREE_MAX_NODES = 24
WINNOW_K = 7
WINNOW_W = 5

CODE_AST_MIN_SCORE = 0.28
TOP_K_PER_MODEL = 5
MAX_PEERS_PER_CODE_SHA = 2

# Role weights emphasize architectural mixers/routing/blocks and suppress norm/RoPE boilerplate.
ROLE_ORDER = (
    "attention",
    "moe_router",
    "decoder_layer",
    "ffn",
    "model_backbone",
    "norm_pos",
)
ROLE_WEIGHTS: dict[str, float] = {
    "attention": 0.30,
    "moe_router": 0.24,
    "decoder_layer": 0.22,
    "ffn": 0.14,
    "model_backbone": 0.08,
    "norm_pos": 0.02,
}

# Standard upstream transformers templates used for background IDF & 3-way ancestor subtraction.
BACKGROUND_TRANSFORMERS_MODELS: tuple[str, ...] = (
    "llama",
    "mistral",
    "mixtral",
    "qwen2",
    "qwen2_moe",
    "qwen3",
    "qwen3_moe",
    "gemma2",
    "gemma3",
    "deepseek_v3",
    "phi3",
    "mamba",
    "mamba2",
    "cohere2",
    "glm4_moe",
    "gpt_oss",
)

# Explicit aliases when config.json model_type maps to a differently named transformers directory.
MODEL_TYPE_DIR_ALIASES: dict[str, tuple[str, ...]] = {
    "gemma3_text": ("gemma3",),
    "gemma4_unified": ("gemma4",),
    "qwen3_5_text": ("qwen3_5",),
    "qwen3_5_moe_text": ("qwen3_5_moe",),
    "qwen4_exp": ("qwen4_moe", "qwen4"),
    "deepseek_v32": ("deepseek_v3", "deepseek_v32"),
    "deepseek_v41": ("deepseek_v4", "deepseek_v41"),
    "glm4_moe_lite": ("glm4_moe_lite", "glm4_moe"),
    "glm5_next": ("glm5_next", "glm_moe_dsa", "glm4_moe"),
    "cohere2_vision": ("cohere2_vision", "cohere2"),
    "ministral3": ("ministral3", "mistral3"),
    "hunyuan_image_3_moe": ("hunyuan_v1_moe",),
}

ALLOWED_FETCH_HOSTS = frozenset({"huggingface.co", "raw.githubusercontent.com", "api.github.com"})
USER_AGENT = "open-weight-model-ark-ast-analyzer/2.0 (static-ast-readonly)"

# Semantic PyTorch / math / builtin identifiers preserved during alpha-renaming.
PRESERVED_ATTRS = frozenset(
    {
        # Tensor shape / indexing / manipulation
        "shape",
        "size",
        "dim",
        "ndim",
        "dtype",
        "device",
        "view",
        "reshape",
        "transpose",
        "permute",
        "contiguous",
        "expand",
        "repeat",
        "repeat_interleave",
        "chunk",
        "split",
        "unbind",
        "cat",
        "concat",
        "stack",
        "squeeze",
        "unsqueeze",
        "flatten",
        "unflatten",
        "narrow",
        "select",
        "index_select",
        "gather",
        "scatter",
        "scatter_add",
        "scatter_add_",
        "index_add",
        "index_add_",
        "masked_fill",
        "masked_fill_",
        "where",
        "nonzero",
        "argsort",
        "sort",
        "topk",
        "bincount",
        "one_hot",
        "pad",
        "roll",
        "flip",
        "triu",
        "tril",
        "arange",
        "zeros",
        "zeros_like",
        "ones",
        "ones_like",
        "empty",
        "empty_like",
        "full",
        "full_like",
        "linspace",
        "eye",
        "tensor",
        "as_tensor",
        "clone",
        "detach",
        "to",
        "float",
        "half",
        "bfloat16",
        "long",
        "int",
        "bool",
        "type_as",
        # Math / activations / attention / linear algebra
        "matmul",
        "bmm",
        "mm",
        "einsum",
        "addmm",
        "linear",
        "conv1d",
        "conv2d",
        "embedding",
        "softmax",
        "log_softmax",
        "sigmoid",
        "silu",
        "gelu",
        "relu",
        "tanh",
        "softplus",
        "elu",
        "leaky_relu",
        "mish",
        "hardswish",
        "dropout",
        "layer_norm",
        "rms_norm",
        "group_norm",
        "batch_norm",
        "normalize",
        "scaled_dot_product_attention",
        "sdpa",
        "sum",
        "mean",
        "var",
        "std",
        "prod",
        "cumsum",
        "cumprod",
        "max",
        "min",
        "amax",
        "amin",
        "argmax",
        "argmin",
        "clamp",
        "clip",
        "abs",
        "neg",
        "exp",
        "expm1",
        "log",
        "log1p",
        "log2",
        "sqrt",
        "rsqrt",
        "pow",
        "sin",
        "cos",
        "tan",
        "atan2",
        "reciprocal",
        "floor",
        "ceil",
        "round",
        "isfinite",
        "isnan",
        "isinf",
        "all",
        "any",
        "outer",
        "inner",
        "kron",
        "einsum",
        "fft",
        "rfft",
        "irfft",
        # nn.Module primitives
        "Module",
        "ModuleList",
        "ModuleDict",
        "Sequential",
        "Parameter",
        "Linear",
        "Conv1d",
        "Conv2d",
        "Embedding",
        "LayerNorm",
        "RMSNorm",
        "Dropout",
        "SiLU",
        "GELU",
        "ReLU",
        "Identity",
        "register_buffer",
        "register_parameter",
        # Python builtins / containers
        "len",
        "range",
        "enumerate",
        "zip",
        "min",
        "max",
        "sum",
        "abs",
        "int",
        "float",
        "bool",
        "tuple",
        "list",
        "dict",
        "set",
        "getattr",
        "hasattr",
        "isinstance",
        "super",
        "append",
        "extend",
        "items",
        "keys",
        "values",
        "get",
        "update",
    }
)

PRESERVED_ROOT_MODULES = frozenset(
    {
        "torch",
        "nn",
        "F",
        "math",
        "einops",
        "triton",
        "fla",
        "causal_conv1d",
        "mamba_ssm",
        "flash_attn",
        "transformers",
    }
)

LOGGING_ROOTS = frozenset({"logger", "logging", "warnings"})

def _split_ident_tokens(name: str) -> list[str]:
    """Split CamelCase and snake_case identifiers into lowercase word tokens."""
    s = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1_\2", name)
    s = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", s)
    return [tok for tok in re.split(r"[^a-z0-9]+", s.lower()) if tok]


_NORM_POS_TOKENS = frozenset({"rmsnorm", "layernorm", "rotary", "rope", "yarn", "pos", "positional"})
_MOE_TOKENS = frozenset({"moe", "router", "expert", "experts", "gate", "switch", "sparse"})
_ATTN_TOKENS = frozenset(
    {
        "attn",
        "attention",
        "mla",
        "dsa",
        "gdn",
        "kda",
        "deltanet",
        "mamba",
        "mamba2",
        "ssm",
        "gla",
        "retnet",
        "indexer",
        "mixer",
        "sdpa",
    }
)
_FFN_TOKENS = frozenset({"mlp", "ffn", "feedforward", "swiglu", "geglu", "glu"})
_BACKBONE_TOKENS = frozenset({"pretrained", "model", "causal", "conditional", "mtp", "engram", "vision", "audio", "embed", "embedding"})


def _h64(text: str) -> int:
    return int.from_bytes(hashlib.blake2b(text.encode("utf-8"), digest_size=8).digest(), "big")


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _id_sort_key(row_id: str) -> tuple[int, int, str]:
    parts = row_id.split("_", 1)
    if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
        return (int(parts[0]), int(parts[1]), row_id)
    return (99, 999999, row_id)


def _validate_https_url(url: str) -> str:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_FETCH_HOSTS:
        raise ValueError(f"Disallowed URL host/scheme: {url!r}")
    return url


def _http_get_bytes(url: str, timeout: int = 30, extra_headers: dict[str, str] | None = None) -> bytes:
    _validate_https_url(url)
    headers = {"User-Agent": USER_AGENT}
    if extra_headers:
        headers.update(extra_headers)
    req = urllib.request.Request(url, headers=headers, method="GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = resp.read(MAX_SOURCE_BYTES + 1)
    if len(data) > MAX_SOURCE_BYTES:
        raise ValueError(f"Response exceeds {MAX_SOURCE_BYTES} byte safety cap: {url}")
    return data


def _extract_auto_map_targets(repo_id: str, commit_sha: str, auto_map: dict[str, Any]) -> list[tuple[str, str, str]]:
    """Return sorted unique (target_repo, target_rev, rel_py_path) from config.auto_map."""
    priority_keys = (
        "AutoModelForCausalLM",
        "AutoModelForImageTextToText",
        "AutoModelForMultimodalLM",
        "AutoModelForDecision",
        "AutoModelForSeq2SeqLM",
        "AutoModel",
    )
    found: list[tuple[str, str, str]] = []
    seen: set[tuple[str, str, str]] = set()
    ordered_vals: list[str] = []
    for k in priority_keys:
        v = auto_map.get(k)
        if isinstance(v, str):
            ordered_vals.append(v)
    for k, v in sorted(auto_map.items()):
        if k.startswith("AutoModel") and isinstance(v, str) and v not in ordered_vals:
            ordered_vals.append(v)

    for raw_val in ordered_vals:
        val = raw_val.strip()
        if not val or "." not in val:
            continue
        t_repo = repo_id
        t_rev = commit_sha or "main"
        mod_part = val
        if "--" in val:
            ext_repo, mod_part = val.split("--", 1)
            ext_repo = ext_repo.strip()
            if "/" in ext_repo and not ext_repo.startswith("."):
                t_repo = ext_repo
                t_rev = "main"
        module_name = mod_part.rsplit(".", 1)[0].strip().lstrip(".")
        if not re.fullmatch(r"[A-Za-z0-9_./-]+", module_name):
            continue
        rel_path = module_name.replace(".", "/") + ".py"
        if ".." in Path(rel_path).parts:
            continue
        key = (t_repo, t_rev, rel_path)
        if key not in seen:
            seen.add(key)
            found.append(key)
    return found


def _safe_parse_ast(source_text: str) -> ast.Module:
    raw_bytes = source_text.encode("utf-8", errors="replace")
    if len(raw_bytes) > MAX_SOURCE_BYTES:
        raise ValueError(f"Source exceeds {MAX_SOURCE_BYTES} bytes")
    tree = ast.parse(source_text, mode="exec", type_comments=False)
    node_count = 0
    stack: list[tuple[ast.AST, int]] = [(tree, 0)]
    while stack:
        node, depth = stack.pop()
        node_count += 1
        if node_count > MAX_AST_NODES:
            raise ValueError(f"AST node count exceeds {MAX_AST_NODES}")
        if depth > MAX_AST_DEPTH:
            raise ValueError(f"AST nesting depth exceeds {MAX_AST_DEPTH}")
        for child in ast.iter_child_nodes(node):
            stack.append((child, depth + 1))
    return tree


def _collect_import_aliases(tree: ast.Module) -> dict[str, str]:
    aliases: dict[str, str] = {}
    for node in tree.body:
        if isinstance(node, ast.Import):
            for alias in node.names:
                asname = alias.asname or alias.name.split(".")[0]
                aliases[asname] = alias.name
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            for alias in node.names:
                if alias.name == "*":
                    continue
                asname = alias.asname or alias.name
                aliases[asname] = f"{mod}.{alias.name}" if mod else alias.name
    return aliases


def _is_docstring_stmt(stmt: ast.stmt) -> bool:
    return (
        isinstance(stmt, ast.Expr)
        and isinstance(stmt.value, ast.Constant)
        and isinstance(stmt.value.value, str)
    )


def _is_logging_stmt(stmt: ast.stmt) -> bool:
    if not isinstance(stmt, ast.Expr) or not isinstance(stmt.value, ast.Call):
        return False
    fn = stmt.value.func
    if isinstance(fn, ast.Attribute) and isinstance(fn.value, ast.Name) and fn.value.id in LOGGING_ROOTS:
        return True
    return False


def _classify_component_role(node: ast.AST, name: str) -> str:
    """Classify a ClassDef or FunctionDef into one of 6 canonical structural roles."""
    # Structural AST cues (name-agnostic fallback for renamed classes/functions)
    attr_calls: set[str] = set()
    linear_count = 0
    for child in ast.walk(node):
        if isinstance(child, ast.Attribute):
            attr_calls.add(child.attr.lower())
        elif isinstance(child, ast.Name):
            if child.id in ("Linear", "Conv1d", "RMSNorm", "LayerNorm"):
                attr_calls.add(child.id.lower())
        if isinstance(child, ast.Call):
            fn = child.func
            if isinstance(fn, ast.Attribute) and fn.attr == "Linear":
                linear_count += 1
            elif isinstance(fn, ast.Name) and fn.id == "Linear":
                linear_count += 1

    toks = _split_ident_tokens(name)
    tok_set = set(toks)
    joined = "_".join(toks)

    # 1) Strong token-bounded name cues with suffix-aware precedence
    # (prevents model-name prefixes like Qwen4MoeAttention or Qwen4MoeMLP from being misclassified as moe_router)
    last_tok = toks[-1] if toks else ""
    tail2 = "_".join(toks[-2:]) if len(toks) >= 2 else last_tok

    if (
        ("norm" in tok_set and linear_count == 0)
        or bool(_NORM_POS_TOKENS & tok_set)
        or "rotate_half" in joined
        or "apply_rotary" in joined
    ):
        return "norm_pos"
    if (
        ("layer" in tok_set and bool({"decoder", "encoder", "transformer", "hybrid", "backbone"} & tok_set))
        or (len(toks) >= 2 and last_tok == "block" and not (_ATTN_TOKENS & tok_set) and "sparse" not in tok_set and "moe" != toks[-2])
    ):
        return "decoder_layer"
    if (
        bool({"causal", "conditional", "pretrained"} & tok_set)
        or "for_causal" in joined
        or "for_conditional" in joined
        or last_tok in ("model", "output", "cache")
    ):
        return "model_backbone"
    if bool(_ATTN_TOKENS & tok_set) or ("gated" in tok_set and "conv" in tok_set) or ("sliding" in tok_set and "window" in tok_set):
        return "attention"
    if (
        bool({"router", "expert", "experts", "switch", "sparse"} & tok_set)
        or last_tok in ("moe", "gate", "dispatcher")
        or tail2 in ("moe_block", "sparse_block")
    ):
        return "moe_router"
    if bool(_FFN_TOKENS & tok_set):
        return "ffn"
    if isinstance(node, ast.ClassDef):
        for b in node.bases:
            bname = b.id if isinstance(b, ast.Name) else (b.attr if isinstance(b, ast.Attribute) else "")
            if any(k in bname for k in ("PreTrainedModel", "ForCausalLM", "ForConditionalGeneration")):
                return "model_backbone"

    # 2) Name-agnostic structural cues (handles renamed / obfuscated components)
    if {"topk", "scatter_add", "scatter_add_", "bincount", "index_add", "index_add_"} & attr_calls:
        if {"softmax", "sigmoid"} & attr_calls:
            return "moe_router"
    if {"scaled_dot_product_attention", "sdpa", "flash_attn_func", "flash_attn_varlen_func"} & attr_calls:
        return "attention"
    if {"matmul", "einsum"} & attr_calls and "softmax" in attr_calls:
        return "attention"
    if {"conv1d", "softplus"} & attr_calls and {"cumsum", "einsum", "exp"} & attr_calls:
        return "attention"
    if "rsqrt" in attr_calls and "pow" in attr_calls and linear_count == 0:
        return "norm_pos"
    if {"cos", "sin"} <= attr_calls and linear_count == 0:
        return "norm_pos"
    if linear_count >= 2 and ({"silu", "gelu", "relu"} & attr_calls) and "softmax" not in attr_calls:
        return "ffn"
    if bool(_BACKBONE_TOKENS & tok_set):
        return "model_backbone"
    if isinstance(node, ast.ClassDef):
        if linear_count == 0 and any("layernorm" in a or "norm" in a for a in attr_calls):
            return "decoder_layer"
    return "model_backbone"


def _normalize_constant(val: Any) -> str:
    if val is None:
        return "C:None"
    if isinstance(val, bool):
        return f"C:{val}"
    if isinstance(val, int):
        if -8 <= val <= 16 or val in (32, 64, 128, 256, 512, 1024):
            return f"I:{val}"
        return "I:N"
    if isinstance(val, float):
        if val in (0.0, 0.5, 1.0, 2.0, -1.0):
            return f"F:{val}"
        return "F:N"
    if isinstance(val, str):
        return "S"
    return "C"


_LOCAL_SYM_RE = re.compile(r"\$(?:v|f)\d+")


def _canonicalize_subtree_expr(expr: str) -> str:
    """Re-index $vN and $fN ordinals locally within a subtree for 100% insertion/reorder shift invariance."""
    v_map: dict[str, str] = {}
    f_map: dict[str, str] = {}

    def _repl(m: re.Match[str]) -> str:
        tok = m.group(0)
        if tok.startswith("$v"):
            if tok not in v_map:
                v_map[tok] = f"$v{len(v_map)}"
            return v_map[tok]
        if tok not in f_map:
            f_map[tok] = f"$f{len(f_map)}"
        return f_map[tok]

    return _LOCAL_SYM_RE.sub(_repl, expr)


def _blind_token(tok: str) -> str:
    """Collapse variable/field ordinals to shift-invariant placeholders for Winnowing k-grams."""
    if tok.startswith("$v"):
        return "$v"
    if tok.startswith("$self.$f"):
        return "$self.$f"
    return tok


class _ScopeNormalizer:
    """Convert an AST component into shift-invariant subtree hashes + Winnowing preorder tokens."""

    def __init__(self, import_aliases: dict[str, str], component_name: str) -> None:
        self.import_aliases = import_aliases
        self.component_name = component_name
        self.self_attrs: dict[str, str] = {}
        self.scopes: list[dict[str, str]] = [{}]
        self.var_counter = 0

    def _bind_local(self, name: str) -> str:
        if name == "self":
            return "$self"
        if name == "cls":
            return "$cls"
        cur = self.scopes[-1]
        if name not in cur:
            cur[name] = f"$v{self.var_counter}"
            self.var_counter += 1
        return cur[name]

    def _resolve_name(self, name: str) -> str:
        if name == "self":
            return "$self"
        if name == "cls":
            return "$cls"
        if name == self.component_name:
            return "$Comp"
        for sc in reversed(self.scopes):
            if name in sc:
                return sc[name]
        if name in self.import_aliases:
            target = self.import_aliases[name]
            root = target.split(".")[0]
            if root in PRESERVED_ROOT_MODULES:
                return f"M:{target}"
            return "M:ext"
        if name in PRESERVED_ROOT_MODULES or name in PRESERVED_ATTRS:
            return f"B:{name}"
        return "$g"

    def _resolve_self_attr(self, attr: str) -> str:
        if attr in PRESERVED_ATTRS:
            return attr
        if attr not in self.self_attrs:
            self.self_attrs[attr] = f"$f{len(self.self_attrs)}"
        return self.self_attrs[attr]

    def normalize(self, node: ast.AST) -> tuple[str, int, list[int], list[str]]:
        """Return (expr_or_digest, subtree_size, subtree_hashes, shift_invariant_tokens)."""
        if isinstance(node, ast.ClassDef):
            self.scopes.append({})
            children_res: list[tuple[str, int, list[int], list[str]]] = []
            for idx, stmt in enumerate(node.body):
                if idx == 0 and _is_docstring_stmt(stmt):
                    continue
                if _is_logging_stmt(stmt):
                    continue
                if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Assign, ast.AnnAssign)):
                    children_res.append(self.normalize(stmt))
            self.scopes.pop()
            return self._combine("Class", children_res)

        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            prev_vc = self.var_counter
            if len(self.scopes) <= 2:
                self.var_counter = 0
            self.scopes.append({})
            arg_tokens: list[str] = []
            all_args = list(node.args.posonlyargs) + list(node.args.args) + list(node.args.kwonlyargs)
            for a in all_args:
                arg_tokens.append(self._bind_local(a.arg))
            if node.args.vararg:
                arg_tokens.append("*" + self._bind_local(node.args.vararg.arg))
            if node.args.kwarg:
                arg_tokens.append("**" + self._bind_local(node.args.kwarg.arg))
            fn_tag = "Fn:init" if node.name == "__init__" else ("Fn:fwd" if node.name == "forward" else "Fn")
            children_res = []
            for idx, stmt in enumerate(node.body):
                if idx == 0 and _is_docstring_stmt(stmt):
                    continue
                if _is_logging_stmt(stmt):
                    continue
                children_res.append(self.normalize(stmt))
            self.scopes.pop()
            if len(self.scopes) <= 2:
                self.var_counter = prev_vc
            head = f"{fn_tag}({len(arg_tokens)})"
            return self._combine(head, children_res)

        if isinstance(node, ast.Assign):
            rhs = self.normalize(node.value)
            lhs_list = [self._norm_target(t) for t in node.targets]
            return self._combine("Assign", lhs_list + [rhs])

        if isinstance(node, ast.AnnAssign):
            lhs = self._norm_target(node.target)
            if node.value is not None:
                return self._combine("Assign", [lhs, self.normalize(node.value)])
            return self._combine("AnnOnly", [lhs])

        if isinstance(node, ast.AugAssign):
            op = type(node.op).__name__
            return self._combine(f"Aug:{op}", [self._norm_target(node.target), self.normalize(node.value)])

        if isinstance(node, ast.Return):
            if node.value is None:
                return ("RetNone", 1, [], ["RetNone"])
            return self._combine("Ret", [self.normalize(node.value)])

        if isinstance(node, ast.Expr):
            return self._combine("Expr", [self.normalize(node.value)])

        if isinstance(node, ast.If):
            parts = [self.normalize(node.test)]
            parts.extend(self.normalize(s) for s in node.body if not _is_logging_stmt(s))
            if node.orelse:
                parts.extend(self.normalize(s) for s in node.orelse if not _is_logging_stmt(s))
            return self._combine("If", parts)

        if isinstance(node, (ast.For, ast.AsyncFor)):
            parts = [self._norm_target(node.target), self.normalize(node.iter)]
            parts.extend(self.normalize(s) for s in node.body if not _is_logging_stmt(s))
            return self._combine("For", parts)

        if isinstance(node, ast.While):
            parts = [self.normalize(node.test)]
            parts.extend(self.normalize(s) for s in node.body if not _is_logging_stmt(s))
            return self._combine("While", parts)

        if isinstance(node, (ast.With, ast.AsyncWith)):
            parts = [self.normalize(it.context_expr) for it in node.items]
            parts.extend(self.normalize(s) for s in node.body if not _is_logging_stmt(s))
            return self._combine("With", parts)

        if isinstance(node, ast.Call):
            parts = [self.normalize(node.func)]
            parts.extend(self.normalize(a) for a in node.args)
            for kw in sorted(node.keywords, key=lambda k: k.arg or ""):
                if kw.arg in ("dim", "axis", "keepdim", "dtype", "bias", "groups", "padding", "stride", "dilation", "is_causal", "dropout_p", "eps"):
                    parts.append(self._combine(f"KW:{kw.arg}", [self.normalize(kw.value)]))
                else:
                    parts.append(self._combine("KW", [self.normalize(kw.value)]))
            return self._combine("Call", parts)

        if isinstance(node, ast.Attribute):
            if isinstance(node.value, ast.Name) and node.value.id == "self":
                a_norm = self._resolve_self_attr(node.attr)
                tok = f"$self.{a_norm}"
                return (tok, 1, [], [_blind_token(tok)])
            base = self.normalize(node.value)
            attr_name = node.attr if node.attr in PRESERVED_ATTRS else "$attr"
            return self._combine(f"Attr:{attr_name}", [base])

        if isinstance(node, ast.Name):
            tok = self._resolve_name(node.id)
            return (tok, 1, [], [_blind_token(tok)])

        if isinstance(node, ast.Constant):
            tok = _normalize_constant(node.value)
            return (tok, 1, [], [tok])

        if isinstance(node, ast.BinOp):
            return self._combine(f"Bin:{type(node.op).__name__}", [self.normalize(node.left), self.normalize(node.right)])

        if isinstance(node, ast.UnaryOp):
            return self._combine(f"Un:{type(node.op).__name__}", [self.normalize(node.operand)])

        if isinstance(node, ast.BoolOp):
            return self._combine(f"Bool:{type(node.op).__name__}", [self.normalize(v) for v in node.values])

        if isinstance(node, ast.Compare):
            ops = ",".join(type(o).__name__ for o in node.ops)
            return self._combine(f"Cmp:{ops}", [self.normalize(node.left)] + [self.normalize(c) for c in node.comparators])

        if isinstance(node, ast.Subscript):
            return self._combine("Sub", [self.normalize(node.value), self.normalize(node.slice)])

        if isinstance(node, ast.Slice):
            parts = [
                self.normalize(node.lower) if node.lower is not None else ("Sl:None", 1, [], ["Sl:None"]),
                self.normalize(node.upper) if node.upper is not None else ("Sl:None", 1, [], ["Sl:None"]),
            ]
            if node.step is not None:
                parts.append(self.normalize(node.step))
            return self._combine("Slice", parts)

        if isinstance(node, ast.IfExp):
            return self._combine("IfExp", [self.normalize(node.test), self.normalize(node.body), self.normalize(node.orelse)])

        if isinstance(node, (ast.Tuple, ast.List)):
            kind = "Tup" if isinstance(node, ast.Tuple) else "Lst"
            return self._combine(kind, [self.normalize(e) for e in node.elts])

        if isinstance(node, ast.ListComp):
            self.scopes.append({})
            parts = []
            for g in node.generators:
                parts.append(self._norm_target(g.target))
                parts.append(self.normalize(g.iter))
                for cond in g.ifs:
                    parts.append(self.normalize(cond))
            parts.append(self.normalize(node.elt))
            self.scopes.pop()
            return self._combine("ListComp", parts)

        if isinstance(node, ast.Starred):
            return self._combine("Star", [self.normalize(node.value)])

        kind = type(node).__name__
        return (kind, 1, [], [kind])

    def _norm_target(self, target: ast.AST) -> tuple[str, int, list[int], list[str]]:
        if isinstance(target, ast.Name):
            tok = self._bind_local(target.id)
            return (tok, 1, [], [_blind_token(tok)])
        if isinstance(target, (ast.Tuple, ast.List)):
            return self._combine("Unpack", [self._norm_target(e) for e in target.elts])
        if isinstance(target, ast.Attribute) and isinstance(target.value, ast.Name) and target.value.id == "self":
            tok = f"$self.{self._resolve_self_attr(target.attr)}"
            return (tok, 1, [], [_blind_token(tok)])
        return self.normalize(target)

    def _combine(
        self, head: str, children: list[tuple[str, int, list[int], list[str]]]
    ) -> tuple[str, int, list[int], list[str]]:
        size = 1 + sum(c[1] for c in children)
        hashes: list[int] = []
        tokens: list[str] = [head]
        child_sigs: list[str] = []
        for sig, _, ch_hashes, ch_tokens in children:
            child_sigs.append(sig)
            hashes.extend(ch_hashes)
            tokens.extend(ch_tokens)
        expr = f"({head} {' '.join(child_sigs)})" if child_sigs else head
        if SUBTREE_MIN_NODES <= size <= SUBTREE_MAX_NODES:
            # Canonicalize variable/field IDs locally inside the subtree so insertion/reordering never shifts hashes
            canon_expr = _canonicalize_subtree_expr(expr)
            hashes.append(_h64(f"{size}:{canon_expr}"))
        # Keep raw expr up to SUBTREE_MAX_NODES so parent subtrees still see variable co-reference;
        # compress larger trees into fixed-width canonical digest to guarantee O(1) parent size.
        if size > SUBTREE_MAX_NODES:
            sig_out = f"H:{_h64(_canonicalize_subtree_expr(expr)):016x}"
        else:
            sig_out = expr
        return (sig_out, size, hashes, tokens)


def _winnow_tokens(tokens: list[str], k: int = WINNOW_K, w: int = WINNOW_W) -> set[int]:
    """Schleimer-Wilkerson-Aiken Winnowing over normalized AST preorder token k-grams."""
    n = len(tokens)
    if n < k:
        return {_h64("|".join(tokens))} if n >= 3 else set()
    shingles = [_h64("|".join(tokens[i : i + k])) for i in range(n - k + 1)]
    if len(shingles) <= w:
        return {min(shingles)}
    fingerprints: set[int] = set()
    last_min_pos = -1
    for start in range(len(shingles) - w + 1):
        best_val = shingles[start]
        best_pos = start
        for idx in range(start + 1, start + w):
            # Tie-break rightmost minimum for maximal shift invariance
            if shingles[idx] <= best_val:
                best_val = shingles[idx]
                best_pos = idx
        if best_pos != last_min_pos:
            fingerprints.add(best_val)
            last_min_pos = best_pos
    return fingerprints


def extract_file_ast_profile(source_text: str) -> dict[str, Any]:
    """Statically parse a Python modeling file into role-grouped AST subtree & Winnowing fingerprints."""
    tree = _safe_parse_ast(source_text)
    aliases = _collect_import_aliases(tree)

    role_subtrees: dict[str, set[int]] = {r: set() for r in ROLE_ORDER}
    role_winnow: dict[str, set[int]] = {r: set() for r in ROLE_ORDER}
    role_components: dict[str, list[tuple[set[int], set[int]]]] = {r: [] for r in ROLE_ORDER}
    role_counts: dict[str, int] = {r: 0 for r in ROLE_ORDER}
    total_components = 0

    for stmt in tree.body:
        if not isinstance(stmt, (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        body_non_doc = [s for i, s in enumerate(stmt.body) if not (i == 0 and _is_docstring_stmt(s))]
        if not body_non_doc:
            continue
        role = _classify_component_role(stmt, stmt.name)
        norm = _ScopeNormalizer(aliases, stmt.name)
        _, size, sub_hashes, tokens = norm.normalize(stmt)
        if size < SUBTREE_MIN_NODES:
            continue
        sub_set = set(sub_hashes)
        win_set = _winnow_tokens(tokens)
        role_counts[role] += 1
        total_components += 1
        role_subtrees[role].update(sub_set)
        role_winnow[role].update(win_set)
        if sub_set or win_set:
            role_components[role].append((sub_set, win_set))

    return {
        "totalComponents": total_components,
        "roleCounts": {r: c for r, c in role_counts.items() if c > 0},
        "roleSubtrees": role_subtrees,
        "roleWinnow": role_winnow,
        "roleComponents": role_components,
    }


def _build_idf_table(profiles_by_sha: dict[str, dict[str, Any]]) -> tuple[dict[int, float], dict[int, float], set[int]]:
    """Compute smooth IDF weights across deduplicated code artifacts (background + catalog)."""
    n_docs = max(1, len(profiles_by_sha))
    sub_df: Counter[int] = Counter()
    win_df: Counter[int] = Counter()
    bg_sub_df: Counter[int] = Counter()
    bg_docs = 0

    for prof in profiles_by_sha.values():
        all_sub: set[int] = set()
        all_win: set[int] = set()
        for r in ROLE_ORDER:
            if r == "norm_pos":
                continue
            all_sub.update(prof["roleSubtrees"].get(r, ()))
            all_win.update(prof["roleWinnow"].get(r, ()))
        for h in all_sub:
            sub_df[h] += 1
        for h in all_win:
            win_df[h] += 1
        if prof.get("isBackground"):
            bg_docs += 1
            for h in all_sub:
                bg_sub_df[h] += 1

    boilerplate_hashes: set[int] = set()
    if bg_docs >= 4:
        thresh = max(3, int(math.ceil(bg_docs * 0.40)))
        boilerplate_hashes = {h for h, c in bg_sub_df.items() if c >= thresh}

    sub_idf: dict[int, float] = {}
    for h, df in sub_df.items():
        w = math.log((n_docs + 1.0) / (df + 1.0)) + 0.1
        if h in boilerplate_hashes:
            w *= 0.15
        sub_idf[h] = w

    win_idf: dict[int, float] = {}
    for h, df in win_df.items():
        win_idf[h] = math.log((n_docs + 1.0) / (df + 1.0)) + 0.1

    return sub_idf, win_idf, boilerplate_hashes


def _weighted_set_jaccard(s1: set[int], s2: set[int], weights: dict[int, float]) -> float:
    if not s1 or not s2:
        return 0.0
    inter = s1 & s2
    if not inter:
        return 0.0
    w_inter = sum(weights.get(h, 1.0) for h in inter)
    w_union = sum(weights.get(h, 1.0) for h in (s1 | s2))
    return (w_inter / w_union) if w_union > 0.0 else 0.0


def _component_best_match(
    comps_a: list[tuple[set[int], set[int]]],
    comps_b: list[tuple[set[int], set[int]]],
    sub_idf: dict[int, float],
    win_idf: dict[int, float],
) -> tuple[float, float]:
    """Symmetric size-weighted best-match across components of the same role."""
    if not comps_a or not comps_b:
        return (0.0, 0.0)
    # Precompute component pairwise similarities (capped to top 16 largest components per role)
    ca = sorted(comps_a, key=lambda c: -len(c[0]))[:16]
    cb = sorted(comps_b, key=lambda c: -len(c[0]))[:16]
    sub_mat = [[_weighted_set_jaccard(sa, sb, sub_idf) for sb, _ in cb] for sa, _ in ca]
    win_mat = [[_weighted_set_jaccard(wa, wb, win_idf) for _, wb in cb] for _, wa in ca]

    def _dir_avg(mat: list[list[float]], weights: list[float]) -> float:
        tot_w = sum(weights)
        if tot_w <= 0.0:
            return 0.0
        return sum(weights[i] * max(mat[i]) for i in range(len(weights))) / tot_w

    wa_sz = [max(1.0, float(len(s))) for s, _ in ca]
    wb_sz = [max(1.0, float(len(s))) for s, _ in cb]
    sub_t = [[sub_mat[i][j] for i in range(len(ca))] for j in range(len(cb))]
    win_t = [[win_mat[i][j] for i in range(len(ca))] for j in range(len(cb))]
    s_sym = 0.5 * (_dir_avg(sub_mat, wa_sz) + _dir_avg(sub_t, wb_sz))
    w_sym = 0.5 * (_dir_avg(win_mat, wa_sz) + _dir_avg(win_t, wb_sz))
    return (s_sym, w_sym)


def compare_ast_profiles(
    prof_a: dict[str, Any],
    prof_b: dict[str, Any],
    sub_idf: dict[int, float],
    win_idf: dict[int, float],
    bg_templates: list[tuple[str, str, set[int]]],
    sha_a: str = "",
    sha_b: str = "",
) -> dict[str, Any]:
    """Compare two extracted AST profiles with role weighting and 3-way ancestor subtraction."""
    if sha_a and sha_a == sha_b:
        roles = [r for r in ROLE_ORDER if r != "norm_pos" and prof_a["roleSubtrees"].get(r)]
        return {
            "score": 1.0,
            "astSubtreeScore": 1.0,
            "winnowingScore": 1.0,
            "residualNovelScore": 1.0,
            "commonAncestor": None,
            "ancestorExplainedRatio": 0.0,
            "matchedRoles": roles,
            "divergedRoles": [],
            "roleScores": {r: 1.0 for r in roles},
        }

    total_w = 0.0
    acc_sub = 0.0
    acc_win = 0.0
    role_scores: dict[str, float] = {}
    matched_roles: list[str] = []
    diverged_roles: list[str] = []

    for r in ROLE_ORDER:
        sa = prof_a["roleSubtrees"].get(r, set())
        sb = prof_b["roleSubtrees"].get(r, set())
        wa = prof_a["roleWinnow"].get(r, set())
        wb = prof_b["roleWinnow"].get(r, set())
        if not sa and not sb:
            continue
        rw = ROLE_WEIGHTS[r]
        total_w += rw
        if not sa or not sb:
            role_scores[r] = 0.0
            if r != "norm_pos":
                diverged_roles.append(r)
            continue
        u_sub = _weighted_set_jaccard(sa, sb, sub_idf)
        u_win = _weighted_set_jaccard(wa, wb, win_idf)
        c_sub, c_win = _component_best_match(
            prof_a.get("roleComponents", {}).get(r, []),
            prof_b.get("roleComponents", {}).get(r, []),
            sub_idf,
            win_idf,
        )
        # Blend role-union Jaccard (global parity) with symmetric component best-match (resilient to extra Omni/legacy classes)
        s_sim = 0.55 * u_sub + 0.45 * c_sub
        w_sim = 0.55 * u_win + 0.45 * c_win
        r_sim = 0.60 * s_sim + 0.40 * w_sim
        acc_sub += rw * s_sim
        acc_win += rw * w_sim
        role_scores[r] = round(r_sim, 4)
        if r != "norm_pos":
            if r_sim >= 0.25:
                matched_roles.append(r)
            else:
                diverged_roles.append(r)

    if total_w <= 0.0:
        return {
            "score": 0.0,
            "astSubtreeScore": 0.0,
            "winnowingScore": 0.0,
            "residualNovelScore": 0.0,
            "commonAncestor": None,
            "ancestorExplainedRatio": 0.0,
            "matchedRoles": [],
            "divergedRoles": [],
            "roleScores": {},
        }

    ast_sub_score = acc_sub / total_w
    win_score = acc_win / total_w
    composite = 0.60 * ast_sub_score + 0.40 * win_score

    # 3-way common-ancestor boilerplate subtraction across core architectural roles (excl. norm_pos).
    # Normalized against the full union W(core_a | core_b) so residualNovelScore <= full_overlap always holds.
    core_a: set[int] = set()
    core_b: set[int] = set()
    for r in ROLE_ORDER:
        if r == "norm_pos":
            continue
        core_a.update(prof_a["roleSubtrees"].get(r, ()))
        core_b.update(prof_b["roleSubtrees"].get(r, ()))
    shared = core_a & core_b
    union_w = sum(sub_idf.get(h, 1.0) for h in (core_a | core_b))
    shared_w = sum(sub_idf.get(h, 1.0) for h in shared)

    best_anc_name: str | None = None
    best_anc_overlap_w = 0.0
    best_anc_set: set[int] = set()
    if shared_w > 0.0:
        for anc_name, anc_sha, anc_set in bg_templates:
            if anc_sha and (anc_sha == sha_a or anc_sha == sha_b):
                continue
            ov = shared & anc_set
            if not ov:
                continue
            ov_w = sum(sub_idf.get(h, 1.0) for h in ov)
            if ov_w > best_anc_overlap_w:
                best_anc_overlap_w = ov_w
                best_anc_name = anc_name
                best_anc_set = anc_set

    anc_ratio = (best_anc_overlap_w / shared_w) if shared_w > 0.0 else 0.0
    if anc_ratio >= 0.15 and best_anc_name is not None and union_w > 0.0:
        res_shared = shared - best_anc_set
        residual_novel = sum(sub_idf.get(h, 1.0) for h in res_shared) / union_w
        reported_anc: str | None = best_anc_name
    else:
        residual_novel = (shared_w / union_w) if union_w > 0.0 else 0.0
        reported_anc = None
        anc_ratio = 0.0

    # Combine role-weighted composite with ancestor-adjusted residual novelty
    final_score = 0.72 * composite + 0.28 * residual_novel
    return {
        "score": round(max(0.0, min(1.0, final_score)), 4),
        "astSubtreeScore": round(ast_sub_score, 4),
        "winnowingScore": round(win_score, 4),
        "residualNovelScore": round(residual_novel, 4),
        "commonAncestor": reported_anc,
        "ancestorExplainedRatio": round(anc_ratio, 4),
        "matchedRoles": matched_roles,
        "divergedRoles": diverged_roles,
        "roleScores": role_scores,
    }


def _fetch_transformers_head_and_models() -> tuple[str, dict[str, list[str]]]:
    """Pin current huggingface/transformers main commit SHA and list src/transformers/models/* dirs."""
    ref_raw = _http_get_bytes("https://api.github.com/repos/huggingface/transformers/git/ref/heads/main")
    ref_obj = json.loads(ref_raw.decode("utf-8"))
    sha = str(ref_obj["object"]["sha"])
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError(f"Unexpected transformers commit SHA: {sha!r}")

    # Single Git tree API call lists src/transformers/models/<dir>/modeling_*.py efficiently
    tree_raw = _http_get_bytes(
        f"https://api.github.com/repos/huggingface/transformers/git/trees/{sha}?recursive=1"
    )
    tree_obj = json.loads(tree_raw.decode("utf-8"))
    by_dir: dict[str, list[str]] = {}
    pat = re.compile(r"^src/transformers/models/([a-z0-9_]+)/(modeling_[a-z0-9_]+\.py)$")
    for item in tree_obj.get("tree") or []:
        p = str(item.get("path") or "")
        m = pat.match(p)
        if m:
            by_dir.setdefault(m.group(1), []).append(p)
    for k in by_dir:
        by_dir[k].sort()
    return sha, by_dir


def run_fetch(xray_cache_dir: Path, ast_cache_dir: Path, force: bool = False) -> int:
    """Read-only fetch of custom HF auto_map modeling_*.py & pinned upstream transformers modeling_*.py."""
    xray_dir = xray_cache_dir.expanduser().resolve()
    out_dir = ast_cache_dir.expanduser().resolve()
    custom_dir = out_dir / "custom"
    upstream_dir = out_dir / "upstream_transformers"
    custom_dir.mkdir(parents=True, exist_ok=True)
    upstream_dir.mkdir(parents=True, exist_ok=True)

    xidx = json.loads((PUBLIC_DATA / "xray-index.json").read_text(encoding="utf-8"))
    ok_slugs = {m["slug"]: m for m in (xidx.get("models") or []) if m.get("status") == "ok"}

    manifest: dict[str, Any] = {
        "cacheVersion": CACHE_VERSION,
        "fetchedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "transformersCommitSha": None,
        "models": {},
        "backgroundTemplates": {},
    }

    # 1) Pin huggingface/transformers commit & discover available modeling_*.py files
    print("[ast-fetch] Querying huggingface/transformers pinned commit and model tree...")
    tf_sha, tf_models = _fetch_transformers_head_and_models()
    manifest["transformersCommitSha"] = tf_sha
    print(f"[ast-fetch] Pinned huggingface/transformers@{tf_sha[:12]} ({len(tf_models)} model dirs)")

    needed_tf_dirs: set[str] = set(BACKGROUND_TRANSFORMERS_MODELS)
    custom_ok = 0
    custom_fail = 0
    upstream_mapped = 0
    unmapped = 0

    for slug, xmeta in sorted(ok_slugs.items()):
        xfile = xray_dir / f"{slug}.json"
        if not xfile.is_file():
            unmapped += 1
            continue
        xc = json.loads(xfile.read_text(encoding="utf-8"))
        cfg = xc.get("config") or {}
        repo_id = str(xc.get("repoId") or xmeta.get("repoId") or "")
        commit_sha = str(xc.get("commitSha") or "main")
        mt = str(cfg.get("model_type") or (cfg.get("text_config") or {}).get("model_type") or "").strip().lower()
        am = cfg.get("auto_map") or {}

        # Priority 1: Custom auto_map modeling_*.py from pinned HF repo revision
        am_targets = _extract_auto_map_targets(repo_id, commit_sha, am) if isinstance(am, dict) else []
        fetched_custom = False
        for t_repo, t_rev, rel_path in am_targets:
            safe_fname = re.sub(r"[^a-zA-Z0-9._-]", "_", f"{slug}__{Path(rel_path).name}")
            local_py = custom_dir / safe_fname
            raw_url = f"https://huggingface.co/{t_repo}/raw/{t_rev}/{rel_path}"
            blob_url = f"https://huggingface.co/{t_repo}/blob/{t_rev}/{rel_path}"
            try:
                if force or not local_py.is_file():
                    data = _http_get_bytes(raw_url)
                    local_py.write_bytes(data)
                else:
                    data = local_py.read_bytes()
                # Verify static AST parse succeeds before marking ok
                _safe_parse_ast(data.decode("utf-8", errors="replace"))
                manifest["models"][slug] = {
                    "id": xmeta["id"],
                    "slug": slug,
                    "repoId": t_repo,
                    "commitSha": t_rev,
                    "modelType": mt or None,
                    "provenance": "custom_auto_map",
                    "fileName": rel_path,
                    "sourceUrl": blob_url,
                    "cacheRelPath": f"custom/{safe_fname}",
                    "codeSha256": _sha256_bytes(data),
                    "byteSize": len(data),
                }
                custom_ok += 1
                fetched_custom = True
                break
            except Exception as exc:
                print(f"[ast-fetch] WARN custom {slug} ({raw_url}): {exc}", file=sys.stderr)
                custom_fail += 1

        if fetched_custom:
            continue

        # Priority 2: Upstream huggingface/transformers modeling_*.py by model_type
        candidates = [mt] + list(MODEL_TYPE_DIR_ALIASES.get(mt, ())) if mt else []
        matched_tf_dir: str | None = None
        for cand in candidates:
            if cand and cand in tf_models:
                matched_tf_dir = cand
                break

        if matched_tf_dir:
            needed_tf_dirs.add(matched_tf_dir)
            tf_paths = tf_models[matched_tf_dir]
            # Prefer modeling_<dir>.py exact name when multiple exist
            preferred = f"src/transformers/models/{matched_tf_dir}/modeling_{matched_tf_dir}.py"
            chosen_path = preferred if preferred in tf_paths else tf_paths[0]
            fname = Path(chosen_path).name
            manifest["models"][slug] = {
                "id": xmeta["id"],
                "slug": slug,
                "repoId": "huggingface/transformers",
                "commitSha": tf_sha,
                "modelType": mt or matched_tf_dir,
                "provenance": "upstream_transformers",
                "fileName": f"{matched_tf_dir}/{fname}",
                "sourceUrl": f"https://github.com/huggingface/transformers/blob/{tf_sha}/{chosen_path}",
                "cacheRelPath": f"upstream_transformers/{matched_tf_dir}__{fname}",
                "tfPath": chosen_path,
            }
            upstream_mapped += 1
        else:
            unmapped += 1

    # 2) Fetch all needed upstream transformers modeling_*.py files (deduplicated)
    tf_file_cache: dict[str, tuple[str, int]] = {}
    for tf_dir in sorted(needed_tf_dirs):
        tf_paths = tf_models.get(tf_dir)
        if not tf_paths:
            continue
        preferred = f"src/transformers/models/{tf_dir}/modeling_{tf_dir}.py"
        chosen_path = preferred if preferred in tf_paths else tf_paths[0]
        fname = Path(chosen_path).name
        rel_cache = f"upstream_transformers/{tf_dir}__{fname}"
        local_py = out_dir / rel_cache
        raw_url = f"https://raw.githubusercontent.com/huggingface/transformers/{tf_sha}/{chosen_path}"
        try:
            if force or not local_py.is_file():
                data = _http_get_bytes(raw_url)
                local_py.write_bytes(data)
            else:
                data = local_py.read_bytes()
            _safe_parse_ast(data.decode("utf-8", errors="replace"))
            sha_hex = _sha256_bytes(data)
            tf_file_cache[rel_cache] = (sha_hex, len(data))
            if tf_dir in BACKGROUND_TRANSFORMERS_MODELS:
                manifest["backgroundTemplates"][tf_dir] = {
                    "label": f"transformers/{tf_dir}/{fname}",
                    "commitSha": tf_sha,
                    "sourceUrl": f"https://github.com/huggingface/transformers/blob/{tf_sha}/{chosen_path}",
                    "cacheRelPath": rel_cache,
                    "codeSha256": sha_hex,
                    "byteSize": len(data),
                }
        except Exception as exc:
            print(f"[ast-fetch] WARN upstream {tf_dir} ({raw_url}): {exc}", file=sys.stderr)

    # Populate sha256/byteSize for upstream-mapped models; drop any whose upstream fetch failed
    for slug in list(manifest["models"].keys()):
        entry = manifest["models"][slug]
        if entry["provenance"] == "upstream_transformers":
            meta = tf_file_cache.get(entry["cacheRelPath"])
            if not meta:
                del manifest["models"][slug]
                upstream_mapped -= 1
                unmapped += 1
                continue
            entry["codeSha256"], entry["byteSize"] = meta
            entry.pop("tfPath", None)

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"[ast-fetch] DONE: custom_auto_map={custom_ok} (fail={custom_fail}), "
        f"upstream_transformers={upstream_mapped}, unmapped={unmapped}, "
        f"background_templates={len(manifest['backgroundTemplates'])}, "
        f"manifest={manifest_path}"
    )
    return 0


def build_ast_metrics_doc(ast_cache_dir: Path) -> dict[str, Any]:
    """Deterministically compute source-free AST similarity metrics from local offline cache."""
    cache_dir = ast_cache_dir.expanduser().resolve()
    manifest = json.loads((cache_dir / "manifest.json").read_text(encoding="utf-8"))
    xidx = json.loads((PUBLIC_DATA / "xray-index.json").read_text(encoding="utf-8"))
    x_by_slug = {m["slug"]: m for m in (xidx.get("models") or []) if m.get("status") == "ok"}

    profiles_by_sha: dict[str, dict[str, Any]] = {}
    bg_templates: list[tuple[str, str, set[int]]] = []

    # 1) Parse background reference templates
    for tf_dir, bg in sorted((manifest.get("backgroundTemplates") or {}).items()):
        py_path = cache_dir / bg["cacheRelPath"]
        if not py_path.is_file():
            raise FileNotFoundError(f"Missing cached background file: {py_path}")
        raw_bytes = py_path.read_bytes()
        sha = _sha256_bytes(raw_bytes)
        if sha != bg.get("codeSha256"):
            raise ValueError(f"Cache checksum mismatch for {py_path}")
        if sha not in profiles_by_sha:
            prof = extract_file_ast_profile(raw_bytes.decode("utf-8", errors="replace"))
            prof["isBackground"] = True
            profiles_by_sha[sha] = prof
        else:
            profiles_by_sha[sha]["isBackground"] = True
        core_set: set[int] = set()
        for r in ROLE_ORDER:
            if r != "norm_pos":
                core_set.update(profiles_by_sha[sha]["roleSubtrees"].get(r, ()))
        bg_templates.append((bg["label"], sha, core_set))

    # 2) Parse all catalog model code entries (skip helper drafters for graph similarity parity)
    model_entries: dict[str, dict[str, Any]] = {}
    for slug, entry in sorted((manifest.get("models") or {}).items()):
        xm = x_by_slug.get(slug)
        if not xm or xm.get("isHelper"):
            continue
        py_path = cache_dir / entry["cacheRelPath"]
        if not py_path.is_file():
            raise FileNotFoundError(f"Missing cached model file: {py_path}")
        raw_bytes = py_path.read_bytes()
        sha = _sha256_bytes(raw_bytes)
        if sha != entry.get("codeSha256"):
            raise ValueError(f"Cache checksum mismatch for {py_path}")
        if sha not in profiles_by_sha:
            prof = extract_file_ast_profile(raw_bytes.decode("utf-8", errors="replace"))
            prof["isBackground"] = entry["provenance"] == "upstream_transformers"
            profiles_by_sha[sha] = prof
        prof = profiles_by_sha[sha]
        if prof["totalComponents"] <= 0:
            continue
        model_entries[xm["id"]] = {
            "id": xm["id"],
            "slug": slug,
            "model": xm["model"],
            "family": xm.get("archFamily"),
            "provenance": entry["provenance"],
            "repoId": entry["repoId"],
            "commitSha": entry["commitSha"][:12],
            "fileName": entry["fileName"],
            "sourceUrl": entry["sourceUrl"],
            "codeSha12": sha[:12],
            "codeSha256": sha,
            "totalComponents": prof["totalComponents"],
            "roleCounts": prof["roleCounts"],
        }

    # 3) Compute background IDF weights across unique code artifacts
    sub_idf, win_idf, boilerplate_hashes = _build_idf_table(profiles_by_sha)

    # 4) Pairwise comparison (strictly excluding trivial same-upstream-file clones)
    model_ids = sorted(model_entries.keys())
    pair_cache: dict[tuple[str, str], dict[str, Any]] = {}
    adj: dict[str, list[tuple[float, str, dict[str, Any]]]] = {mid: [] for mid in model_ids}

    for i in range(len(model_ids)):
        id_a = model_ids[i]
        ma = model_entries[id_a]
        sha_a = ma["codeSha256"]
        for j in range(i + 1, len(model_ids)):
            id_b = model_ids[j]
            mb = model_entries[id_b]
            sha_b = mb["codeSha256"]
            # Do NOT emit trivial identical-file edges when both delegate to the exact same upstream transformers file
            if (
                sha_a == sha_b
                and ma["provenance"] == "upstream_transformers"
                and mb["provenance"] == "upstream_transformers"
            ):
                continue
            sha_pair = (sha_a, sha_b) if sha_a <= sha_b else (sha_b, sha_a)
            res = pair_cache.get(sha_pair)
            if res is None:
                res = compare_ast_profiles(
                    profiles_by_sha[sha_a],
                    profiles_by_sha[sha_b],
                    sub_idf,
                    win_idf,
                    bg_templates,
                    sha_a=sha_a,
                    sha_b=sha_b,
                )
                pair_cache[sha_pair] = res
            if res["score"] >= CODE_AST_MIN_SCORE:
                adj[id_a].append((res["score"], id_b, res))
                adj[id_b].append((res["score"], id_a, res))

    # Diversity-aware top-K selection per model (cap duplicates sharing the same target codeSha256)
    selected_pairs: dict[tuple[str, str], dict[str, Any]] = {}
    for mid, cands in adj.items():
        # Prefer higher score, then custom_auto_map over upstream clones, then flagship numeric catalog ID
        cands.sort(
            key=lambda t: (
                -t[0],
                0 if model_entries[t[1]]["provenance"] == "custom_auto_map" else 1,
                _id_sort_key(t[1]),
            )
        )
        per_sha_cnt: Counter[str] = Counter()
        picked = 0
        for sc, other, res in cands:
            o_sha = model_entries[other]["codeSha256"]
            if per_sha_cnt[o_sha] >= MAX_PEERS_PER_CODE_SHA:
                continue
            per_sha_cnt[o_sha] += 1
            pair = (mid, other) if mid < other else (other, mid)
            selected_pairs[pair] = res
            picked += 1
            if picked >= TOP_K_PER_MODEL:
                break

    # Build source-free output payload
    nodes_out: dict[str, dict[str, Any]] = {}
    for mid in model_ids:
        m = model_entries[mid]
        nodes_out[mid] = {
            "id": m["id"],
            "slug": m["slug"],
            "provenance": m["provenance"],
            "fileName": m["fileName"],
            "commitSha": m["commitSha"],
            "codeSha12": m["codeSha12"],
            "sourceUrl": m["sourceUrl"],
            "components": m["totalComponents"],
            "roleCounts": m["roleCounts"],
        }

    pairs_out: list[dict[str, Any]] = []
    for (id_a, id_b), res in sorted(selected_pairs.items(), key=lambda kv: (-kv[1]["score"], kv[0][0], kv[0][1])):
        ma = model_entries[id_a]
        mb = model_entries[id_b]
        if ma["provenance"] == "custom_auto_map" and mb["provenance"] == "custom_auto_map":
            code_basis = "custom_vs_custom"
        elif ma["provenance"] == "upstream_transformers" and mb["provenance"] == "upstream_transformers":
            code_basis = "upstream_vs_upstream"
        else:
            code_basis = "custom_vs_upstream"

        pairs_out.append(
            {
                "aId": id_a,
                "bId": id_b,
                "aSlug": ma["slug"],
                "bSlug": mb["slug"],
                "codeBasis": code_basis,
                "score": res["score"],
                "astSubtreeScore": res["astSubtreeScore"],
                "winnowingScore": res["winnowingScore"],
                "residualNovelScore": res["residualNovelScore"],
                "commonAncestor": res["commonAncestor"],
                "ancestorExplainedRatio": res["ancestorExplainedRatio"],
                "matchedRoles": res["matchedRoles"],
                "divergedRoles": res["divergedRoles"],
                "aCode": f"{ma['fileName']}@{ma['commitSha']}",
                "bCode": f"{mb['fileName']}@{mb['commitSha']}",
            }
        )

    custom_n = sum(1 for m in nodes_out.values() if m["provenance"] == "custom_auto_map")
    upstream_n = sum(1 for m in nodes_out.values() if m["provenance"] == "upstream_transformers")
    return {
        "schemaVersion": "1.0.0",
        "algorithmVersion": ALGORITHM_VERSION,
        "transformersCommitSha": str(manifest.get("transformersCommitSha") or "")[:12],
        "stats": {
            "analyzedModels": len(nodes_out),
            "customAutoMapModels": custom_n,
            "upstreamTransformersModels": upstream_n,
            "uniqueCodeArtifacts": len(profiles_by_sha),
            "backgroundTemplates": len(bg_templates),
            "boilerplateSubtreesDownweighted": len(boilerplate_hashes),
            "codeAstPairs": len(pairs_out),
        },
        "models": nodes_out,
        "pairs": pairs_out,
    }


def run_build(ast_cache_dir: Path, out_path: Path = METRICS_OUT) -> int:
    doc = build_ast_metrics_doc(ast_cache_dir)
    out_path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    st = doc["stats"]
    print(
        f"AST METRICS OK: {st['analyzedModels']} models "
        f"(custom={st['customAutoMapModels']}, upstream={st['upstreamTransformersModels']}) · "
        f"uniqueArtifacts={st['uniqueCodeArtifacts']} · bg={st['backgroundTemplates']} · "
        f"boilerplateDownweighted={st['boilerplateSubtreesDownweighted']} · "
        f"pairs={st['codeAstPairs']} -> {out_path}"
    )
    return 0


def run_verify_cache(ast_cache_dir: Path, out_path: Path = METRICS_OUT) -> int:
    rebuilt = build_ast_metrics_doc(ast_cache_dir)
    published = json.loads(out_path.read_text(encoding="utf-8"))
    if rebuilt != published:
        print("ERROR: ast-code-metrics.json does not match deterministic cache rebuild!", file=sys.stderr)
        return 1
    st = rebuilt["stats"]
    print(
        f"AST CACHE-PARITY OK: {st['analyzedModels']} models · "
        f"{st['codeAstPairs']} pairs · 100% deterministic match"
    )
    return 0


def run_self_test() -> int:
    """Synthetic invariance, negative-control, 3-way ancestor subtraction, and static-safety tests."""
    # 1) Static security: malicious top-level code MUST NEVER execute during parsing
    malicious = 'raise RuntimeError("MUST_NOT_EXECUTE")\n__import__("os").system("echo fail")\n'
    _safe_parse_ast(malicious)

    # 2) Size limit guard
    try:
        _safe_parse_ast("x = 1\n" * 400_000)
        raise AssertionError("Expected size/node guard failure")
    except ValueError:
        pass

    # 3) Positive invariance: class/var renaming + docstring removal + formatting changes
    base_attn = """
import torch
import torch.nn as nn
import torch.nn.functional as F

class AlphaRMSNorm(nn.Module):
    def __init__(self, dim, eps=1e-6):
        super().__init__()
        self.weight = nn.Parameter(torch.ones(dim))
        self.eps = eps
    def forward(self, x):
        v = x.float().pow(2).mean(-1, keepdim=True)
        return (x * torch.rsqrt(v + self.eps)).to(x.dtype) * self.weight

class AlphaLatentAttention(nn.Module):
    '''Multi-head latent attention with compressed KV projection.'''
    def __init__(self, hidden, latent_dim, heads):
        super().__init__()
        self.q_proj = nn.Linear(hidden, hidden, bias=False)
        self.kv_down = nn.Linear(hidden, latent_dim, bias=False)
        self.kv_up = nn.Linear(latent_dim, hidden * 2, bias=False)
        self.o_proj = nn.Linear(hidden, hidden, bias=False)
        self.heads = heads
    def forward(self, hidden_states, mask=None):
        bsz, seqlen, dim = hidden_states.shape
        q = self.q_proj(hidden_states).view(bsz, seqlen, self.heads, -1).transpose(1, 2)
        c_kv = self.kv_down(hidden_states)
        k, v = self.kv_up(c_kv).chunk(2, dim=-1)
        k = k.view(bsz, seqlen, self.heads, -1).transpose(1, 2)
        v = v.view(bsz, seqlen, self.heads, -1).transpose(1, 2)
        scores = torch.matmul(q, k.transpose(-2, -1)) / (k.shape[-1] ** 0.5)
        if mask is not None:
            scores = scores + mask
        probs = F.softmax(scores, dim=-1)
        out = torch.matmul(probs, v).transpose(1, 2).contiguous().view(bsz, seqlen, dim)
        return self.o_proj(out)

class AlphaMoERouter(nn.Module):
    def __init__(self, hidden, n_experts, top_k):
        super().__init__()
        self.gate = nn.Linear(hidden, n_experts, bias=False)
        self.top_k = top_k
    def forward(self, x):
        logits = self.gate(x)
        probs = F.softmax(logits, dim=-1)
        weights, indices = torch.topk(probs, self.top_k, dim=-1)
        weights = weights / weights.sum(dim=-1, keepdim=True)
        return weights, indices
"""
    renamed_attn = """
import torch as th
from torch import nn
from torch.nn import functional as fn

class BetaNormLayer(nn.Module):
    def __init__(self, d, epsilon=1e-6):
        super().__init__()
        self.scale = nn.Parameter(th.ones(d))
        self.epsilon = epsilon
    def forward(self, inp):
        var = inp.float().pow(2).mean(-1, keepdim=True)
        return (inp * th.rsqrt(var + self.epsilon)).to(inp.dtype) * self.scale

class BetaCompressedMixer(nn.Module):
    def __init__(self, d_model, d_lat, n_h):
        super().__init__()
        self.query_lin = nn.Linear(d_model, d_model, bias=False)
        self.compress_kv = nn.Linear(d_model, d_lat, bias=False)
        self.expand_kv = nn.Linear(d_lat, d_model * 2, bias=False)
        self.out_lin = nn.Linear(d_model, d_model, bias=False)
        self.n_h = n_h
    def forward(self, x_in, attn_mask=None):
        b, t, c = x_in.shape
        q_t = self.query_lin(x_in).view(b, t, self.n_h, -1).transpose(1, 2)
        lat = self.compress_kv(x_in)
        k_t, v_t = self.expand_kv(lat).chunk(2, dim=-1)
        k_t = k_t.view(b, t, self.n_h, -1).transpose(1, 2)
        v_t = v_t.view(b, t, self.n_h, -1).transpose(1, 2)
        att = th.matmul(q_t, k_t.transpose(-2, -1)) / (k_t.shape[-1] ** 0.5)
        if attn_mask is not None:
            att = att + attn_mask
        w = fn.softmax(att, dim=-1)
        y = th.matmul(w, v_t).transpose(1, 2).contiguous().view(b, t, c)
        return self.out_lin(y)

class BetaSparseDispatcher(nn.Module):
    def __init__(self, d_model, num_e, k_act):
        super().__init__()
        self.router_w = nn.Linear(d_model, num_e, bias=False)
        self.k_act = k_act
    def forward(self, h):
        sc = self.router_w(h)
        p = fn.softmax(sc, dim=-1)
        val, idx = th.topk(p, self.k_act, dim=-1)
        val = val / val.sum(dim=-1, keepdim=True)
        return val, idx
"""

    # 4) Negative control: shares ONLY identical RMSNorm boilerplate, completely different SSM + Dense MLP
    unrelated_ssm = """
import torch
import torch.nn as nn
import torch.nn.functional as F

class GammaRMSNorm(nn.Module):
    def __init__(self, dim, eps=1e-6):
        super().__init__()
        self.weight = nn.Parameter(torch.ones(dim))
        self.eps = eps
    def forward(self, x):
        v = x.float().pow(2).mean(-1, keepdim=True)
        return (x * torch.rsqrt(v + self.eps)).to(x.dtype) * self.weight

class GammaSSMBlock(nn.Module):
    def __init__(self, dim, state_dim):
        super().__init__()
        self.in_proj = nn.Linear(dim, dim * 2, bias=False)
        self.conv = nn.Conv1d(dim, dim, kernel_size=4, groups=dim, padding=3)
        self.dt_proj = nn.Linear(dim, dim, bias=True)
        self.out_proj = nn.Linear(dim, dim, bias=False)
    def forward(self, x):
        u, z = self.in_proj(x).chunk(2, dim=-1)
        u_c = self.conv(u.transpose(1, 2))[:, :, :x.shape[1]].transpose(1, 2)
        dt = F.softplus(self.dt_proj(F.silu(u_c)))
        state = torch.cumsum(dt * u_c, dim=1)
        return self.out_proj(state * F.silu(z))

class GammaDenseMLP(nn.Module):
    def __init__(self, dim, inter):
        super().__init__()
        self.up = nn.Linear(dim, inter, bias=False)
        self.gate = nn.Linear(dim, inter, bias=False)
        self.down = nn.Linear(inter, dim, bias=False)
    def forward(self, x):
        return self.down(F.silu(self.gate(x)) * self.up(x))
"""

    p_base = extract_file_ast_profile(base_attn)
    p_ren = extract_file_ast_profile(renamed_attn)
    p_neg = extract_file_ast_profile(unrelated_ssm)

    assert "attention" in p_base["roleCounts"] and "moe_router" in p_base["roleCounts"]
    assert "attention" in p_ren["roleCounts"] and "moe_router" in p_ren["roleCounts"]
    assert "attention" in p_neg["roleCounts"] and "ffn" in p_neg["roleCounts"]

    profs = {"a": p_base, "b": p_ren, "c": p_neg}
    sub_idf, win_idf, _ = _build_idf_table(profs)

    pos_res = compare_ast_profiles(p_base, p_ren, sub_idf, win_idf, [], sha_a="a", sha_b="b")
    neg_res = compare_ast_profiles(p_base, p_neg, sub_idf, win_idf, [], sha_a="a", sha_b="c")

    assert pos_res["score"] >= 0.90, f"Positive invariance too low: {pos_res}"
    assert neg_res["score"] <= 0.15, f"Negative control boilerplate leak too high: {neg_res}"
    assert "attention" in pos_res["matchedRoles"] and "moe_router" in pos_res["matchedRoles"]

    # 4b) Field-reorder & leading-statement insertion shift invariance test
    shifted_attn = renamed_attn.replace(
        "self.query_lin = nn.Linear(d_model, d_model, bias=False)",
        "self.extra_flag = True\n        self.layer_idx = 0\n        self.query_lin = nn.Linear(d_model, d_model, bias=False)",
    ).replace(
        "b, t, c = x_in.shape",
        "leading_scale = 1.0\n        b, t, c = x_in.shape",
    )
    p_shift = extract_file_ast_profile(shifted_attn)
    shift_res = compare_ast_profiles(p_base, p_shift, sub_idf, win_idf, [], sha_a="a", sha_b="d")
    assert shift_res["score"] >= 0.85, f"Field-reorder/insertion shift invariance too low: {shift_res}"

    # 5) 3-way ancestor subtraction test: if an ancestor template already contains base_attn, residual drops
    anc_core: set[int] = set()
    for r in ROLE_ORDER:
        if r != "norm_pos":
            anc_core.update(p_base["roleSubtrees"].get(r, ()))
    anc_res = compare_ast_profiles(
        p_base,
        p_ren,
        sub_idf,
        win_idf,
        [("transformers/mock_ancestor.py", "anc_sha", anc_core)],
        sha_a="a",
        sha_b="b",
    )
    assert anc_res["commonAncestor"] == "transformers/mock_ancestor.py"
    assert anc_res["ancestorExplainedRatio"] >= 0.90
    assert anc_res["residualNovelScore"] <= 0.05

    # 6) auto_map parser edge cases (cross-repo `--`, non-modeling_ module name like hunyuan.py)
    t1 = _extract_auto_map_targets("tencent/HunyuanImage-3.0", "abc123", {"AutoModel": "hunyuan.HunyuanImage3Model"})
    assert t1 == [("tencent/HunyuanImage-3.0", "abc123", "hunyuan.py")]
    t2 = _extract_auto_map_targets("org/Child", "abc123", {"AutoModelForCausalLM": "org/Base--modeling_base.BaseForCausalLM"})
    assert t2 == [("org/Base", "main", "modeling_base.py")]

    # 6b) Role suffix precedence guard: model prefix containing "Moe" must not override Attention/MLP roles
    prefix_code = """
import torch.nn as nn
class Qwen4MoeAttention(nn.Module):
    def forward(self, x): return x
class Qwen4MoeMLP(nn.Module):
    def forward(self, x): return x
class Qwen4MoeSparseMoeBlock(nn.Module):
    def forward(self, x): return x
class StableDiffcoderForCausalLM(nn.Module):
    def forward(self, x): return x
"""
    pt = ast.parse(prefix_code)
    assert _classify_component_role(pt.body[1], "Qwen4MoeAttention") == "attention"
    assert _classify_component_role(pt.body[2], "Qwen4MoeMLP") == "ffn"
    assert _classify_component_role(pt.body[3], "Qwen4MoeSparseMoeBlock") == "moe_router"
    assert _classify_component_role(pt.body[4], "StableDiffcoderForCausalLM") == "model_backbone"

    # 7) URL allowlist guard
    try:
        _validate_https_url("http://huggingface.co/a/b")
        raise AssertionError("Expected http scheme rejection")
    except ValueError:
        pass
    try:
        _validate_https_url("https://example.com/modeling.py")
        raise AssertionError("Expected disallowed host rejection")
    except ValueError:
        pass

    print(
        f"AST SELF-TEST PASS (9/9 suites: ZeroExec, SizeGuard, RenameInvariance={pos_res['score']:.3f}, "
        f"ShiftInvariance={shift_res['score']:.3f}, BoilerplateNegControl={neg_res['score']:.3f}, "
        f"3WayAncestorSub={anc_res['residualNovelScore']:.3f}, AutoMapCrossRepo, RolePrecedence, UrlAllowlist)"
    )
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Tier 2 static Python AST similarity analyzer for modeling_*.py")
    ap.add_argument("--self-test", action="store_true", help="Run synthetic invariance & security self-tests")
    ap.add_argument("--fetch", action="store_true", help="Fetch read-only modeling_*.py files to local cache")
    ap.add_argument("--build", action="store_true", help="Compute source-free AST metrics from local cache")
    ap.add_argument("--verify-cache", action="store_true", help="Verify published ast-code-metrics.json 1:1 against cache")
    ap.add_argument("--cache-dir", type=str, default="", help="Local AST code cache dir outside git repo")
    ap.add_argument("--xray-cache-dir", type=str, default="", help="Local X-Ray HF cache dir (required for --fetch)")
    ap.add_argument("--out", type=str, default=str(METRICS_OUT), help="Output path for source-free ast-code-metrics.json")
    ap.add_argument("--force", action="store_true", help="Refetch cached .py files")
    args = ap.parse_args()

    if args.self_test:
        return run_self_test()
    if not args.cache_dir:
        print("ERROR: --cache-dir is required for --fetch / --build / --verify-cache", file=sys.stderr)
        return 2
    cache_dir = Path(args.cache_dir)
    out_path = Path(args.out)
    if args.fetch:
        if not args.xray_cache_dir:
            print("ERROR: --xray-cache-dir is required for --fetch", file=sys.stderr)
            return 2
        rc = run_fetch(Path(args.xray_cache_dir), cache_dir, force=args.force)
        if rc != 0:
            return rc
    if args.build:
        return run_build(cache_dir, out_path=out_path)
    if args.verify_cache:
        return run_verify_cache(cache_dir, out_path=out_path)
    if not args.fetch and not args.build and not args.verify_cache:
        ap.print_help()
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
