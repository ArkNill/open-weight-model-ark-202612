#!/usr/bin/env python3
"""build_structure_graph.py — Offline deterministic generator for public/data/structure-neighbors.v1.json.

Strictly separates:
  1. verifiedLineage (directed edges): curated ONLY from verified official primary sources
     (never auto-promoted from similarity scores).
  2. measuredSimilarity (undirected edges): deterministic offline analysis of public static
     X-Ray detail JSONs and source-free static AST metrics, split into:
     - exact_shape: unscaled weight dimension-ratio 3-layer multiset Jaccard on all_shards main models only
       (propagated representative_shards models are strictly excluded from exact_shape).
     - code_ast: Tier 2 static Python AST subtree + Winnowing + 3-way boilerplate-adjusted similarity
       over modeling_*.py files (from pipeline/ast-code-metrics.json; zero third-party code redistributed).
     - topology_dist: normalized mixer/FFN/config structural distribution cosine similarity with explicit
       observed coverage disclosures.

Zero network calls, zero HF cache dependency (uses public/data/* and pipeline/ast-code-metrics.json only),
100% reproducible in CI.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import sys
from collections import Counter
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DATA = REPO_ROOT / "public" / "data"
OUT_PATH = OUT_DATA / "structure-neighbors.v1.json"
AST_METRICS_PATH = REPO_ROOT / "pipeline" / "ast-code-metrics.json"

ALGORITHM_VERSION = "2.0.0"
MAX_GZIP_BYTES = 50 * 1024
TOP_K_PER_SCOPE = 5
EXACT_MIN_SCORE = 0.05
TOPOLOGY_MIN_SCORE = 0.78

MIXER_ORDER = (
    "full_attn",
    "swa_attn",
    "mla",
    "mla_dsa",
    "sparse_attn",
    "linear_gdn",
    "linear_kda",
    "mamba",
    "conv",
    "compressed_attn",
)

# Curated directed lineage edges verified strictly against official model cards / technical reports.
# Automated similarity scores NEVER populate or promote entries in this list.
VERIFIED_LINEAGE_CURATED: tuple[dict[str, str], ...] = (
    {
        "parentId": "1_5",
        "childId": "1_310",
        "relation": "fine_tuned_from",
        "sourceUrl": "https://huggingface.co/WaltonFuture/Qwen3.8-27B-Riemann-8K",
        "locator": "Official HF model card & arXiv:2612.32252 (Qwen3.8-27B Lean 4 base)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_4",
        "childId": "1_345",
        "relation": "fine_tuned_from",
        "sourceUrl": "https://huggingface.co/inclusionAI/Agent-Venus-35BA3B",
        "locator": "Official HF model card (Qwen4-35B-A3B base)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_4",
        "childId": "1_358",
        "relation": "merged_from",
        "sourceUrl": "https://huggingface.co/inclusionAI/Uni-Merge-Qwen4-35B-A3B-General-10in1",
        "locator": "Official HF model card (10-in-1 training-free merge on Qwen4-35B-A3B)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_10",
        "childId": "1_348",
        "relation": "fine_tuned_from",
        "sourceUrl": "https://huggingface.co/HuggingFaceSwarms/SmolSwarm-9B",
        "locator": "Official HF model card (Qwen3.5-9B base)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_160",
        "childId": "1_357",
        "relation": "fine_tuned_from",
        "sourceUrl": "https://huggingface.co/OpenMOSS-Team/ETA-RL-27B",
        "locator": "Official HF model card (Qwen3.5-27B 64-layer backbone)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_4",
        "childId": "2_8",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/OBLITERATUS/Qwen4-35B-A3B-OBLITERATED",
        "locator": "Official HF repo card (Qwen4-35B-A3B abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_4",
        "childId": "2_9",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/dealignai/Qwen4-35B-A3B-UNCENSORED-GGUF",
        "locator": "Official HF repo card (Qwen4-35B-A3B uncensored GGUF derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_4",
        "childId": "2_10",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/catonooka/Qwen4-35B-A3B-Heretic-Abliterated",
        "locator": "Official HF repo card (Qwen4-35B-A3B BF16 abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_296",
        "childId": "2_48",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/OBLITERATUS/Ling-3.3-flash-OBLITERATED",
        "locator": "Official HF repo card (InclusionAI/Ling-3.3-flash derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_302",
        "childId": "2_49",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/Kujirachan/Hy4.1-flash-GSQ-RCO-CHiPS-Abliterated-GGUF",
        "locator": "Official HF repo card (tencent/Hy4.1-flash GGUF derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_302",
        "childId": "2_50",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/orcarouter/Hy4.1-flash-abliterated-GGUF",
        "locator": "Official HF repo card (tencent/Hy4.1-flash GGUF derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_330",
        "childId": "2_51",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/AtomicChat/MiniCPM-o-5_5-Uncensored-GGUF",
        "locator": "Official HF repo card (openbmb/MiniCPM-o-5_5 GGUF derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_5",
        "childId": "2_1",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/orcarouter/Qwen3.8-27B-Uncensored",
        "locator": "Official HF repo card (Qwen3.8-27B uncensored derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_5",
        "childId": "2_2",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/huihui-ai/Huihui-Qwen3.8-27B-abliterated",
        "locator": "Official HF repo card (Qwen3.8-27B abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_5",
        "childId": "2_11",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/OBLITERATUS/Qwen3.8-27B-OBLITERATED",
        "locator": "Official HF repo card (Qwen3.8-27B abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_5",
        "childId": "2_34",
        "relation": "fine_tuned_from",
        "sourceUrl": "https://huggingface.co/xtools-at/Qwensploit-V2-27B-CyberSecurity-Qwen3.8",
        "locator": "Official HF repo card (Qwen3.8-27B cybersecurity fine-tune)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_1",
        "childId": "2_3",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/llmfan46/gemma-4-31B-it-uncensored-heretic-v1",
        "locator": "Official HF repo card (google/gemma-4-31B-it heretic derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_1",
        "childId": "2_12",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/coder3101/gemma-4-31B-it-heretic",
        "locator": "Official HF repo card (google/gemma-4-31B-it heretic derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_1",
        "childId": "2_13",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/huihui-ai/Huihui-gemma-4-31B-it-abliterated-v2",
        "locator": "Official HF repo card (google/gemma-4-31B-it abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_7",
        "childId": "2_4",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/Youssofal/Qwen3.6-27B-Abliterated-Heretic-Uncensored-BF16",
        "locator": "Official HF repo card (Qwen3.6-27B BF16 heretic derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_160",
        "childId": "2_5",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/llmfan46/Qwen3.5-27B-ultra-uncensored-heretic-v1",
        "locator": "Official HF repo card (Qwen3.5-27B heretic derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_2",
        "childId": "2_6",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/culturerevolt/gemma-4-12b-heretic-abliterated",
        "locator": "Official HF repo card (google/gemma-4-12B-it heretic derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_2",
        "childId": "2_15",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/OBLITERATUS/Gemma-4-12B-OBLITERATED",
        "locator": "Official HF repo card (google/gemma-4-12B-it abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_3",
        "childId": "2_7",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/llmfan46/gemma-4-E4B-it-ultra-uncensored-heretic",
        "locator": "Official HF repo card (google/gemma-4-E4B-it heretic derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_3",
        "childId": "1_352",
        "relation": "fine_tuned_from",
        "sourceUrl": "https://huggingface.co/google/medgemma-2-E4B-it",
        "locator": "Official Google MedGemma 2 card (Gemma 4 E4B medical fine-tune)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_153",
        "childId": "2_14",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/huihui-ai/Huihui-gemma-4-26B-A4B-it-abliterated",
        "locator": "Official HF repo card (google/gemma-4-26B-A4B-it abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_153",
        "childId": "1_351",
        "relation": "fine_tuned_from",
        "sourceUrl": "https://huggingface.co/google/medgemma-2-26B-A4B-it",
        "locator": "Official Google MedGemma 2 card (Gemma 4 26B-A4B medical fine-tune)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_16",
        "childId": "2_20",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/dealignai/DeepSeek-V4.1-Flash-1214-UNCENSORED",
        "locator": "Official HF repo card (DeepSeek-V4.1-Flash-1214 uncensored derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_18",
        "childId": "2_21",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/dealignai/GLM-5.3-UNCENSORED-FP8",
        "locator": "Official HF repo card (GLM-5.3 FP8 uncensored derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_18",
        "childId": "2_30",
        "relation": "fine_tuned_from",
        "sourceUrl": "https://huggingface.co/dealignai/GLM-5.3-CYBERSECURITY-FP8",
        "locator": "Official HF repo card (GLM-5.3 cybersecurity fine-tune)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_19",
        "childId": "2_22",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/dealignai/GLM-5.3-Flash-UNCENSORED-FP8",
        "locator": "Official HF repo card (GLM-5.3-Flash FP8 uncensored derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_20",
        "childId": "2_23",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/OBLITERATUS/Kimi-K3.1-Pro-OBLITERATED",
        "locator": "Official HF repo card (Kimi-K3.1-Pro abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_20",
        "childId": "2_31",
        "relation": "fine_tuned_from",
        "sourceUrl": "https://huggingface.co/dealignai/Kimi-K3.1-Pro-CYBER-JANGT",
        "locator": "Official HF repo card (Kimi-K3.1-Pro cybersecurity fine-tune)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_25",
        "childId": "2_24",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/ressl/MiniMax-M3-uncensored",
        "locator": "Official HF repo card (MiniMax-M3 uncensored derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_24",
        "childId": "2_25",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/dealignai/MiMo-V2.6-Flash-RL-UNCENSORED",
        "locator": "Official HF repo card (MiMo-V2.6-Flash-RL uncensored derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_12",
        "childId": "2_26",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/armin1/Nemotron-3.5-Super-VL-120B-A12B-NVFP4-abliterated",
        "locator": "Official HF repo card (Nemotron 3.5 Super VL 120B abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_155",
        "childId": "2_27",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/OpenYourMind/OpenYourMind-NVIDIA-Nemotron-3-Ultra-550B-A55B-abliterated-uncensored",
        "locator": "Official HF repo card (Nemotron-3 Ultra 550B abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_21",
        "childId": "2_28",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/huihui-ai/Huihui-Mistral-Large-4-1T-A52B-abliterated-GGUF",
        "locator": "Official HF repo card (Mistral-Large-4 1T-A52B abliterated GGUF derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_26",
        "childId": "2_29",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/orcarouter/Qwen3.8-Flash-Next-Uncensored",
        "locator": "Official HF repo card (Qwen3.8-Flash-Next uncensored derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_4",
        "childId": "2_35",
        "relation": "fine_tuned_from",
        "sourceUrl": "https://huggingface.co/devsecllm/Qwen4-35B-A3B-Cybersecurity-GB10-NVFP4",
        "locator": "Official HF repo card (Qwen4-35B-A3B cybersecurity fine-tune)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_151",
        "childId": "2_36",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/OBLITERATUS/NemoChonk-Nano-95B-A7B-OBLITERATED",
        "locator": "Official HF repo card (Mistral 5 Nano / NemoChonk-Nano abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_150",
        "childId": "2_37",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/OBLITERATUS/NemoChonk-Flash-422B-A24B-OBLITERATED",
        "locator": "Official HF repo card (Mistral 5 Flash / NemoChonk-Flash abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_152",
        "childId": "2_41",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/dealignai/Ergo-UNCENSORED-JANGHT3.0",
        "locator": "Official HF repo card (Amazon Ergo 1.1T uncensored derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_14",
        "childId": "2_42",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/huihui-ai/Huihui-Inkling-2-Mini-abliterated",
        "locator": "Official HF repo card (Inkling-2-Mini abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_300",
        "childId": "2_45",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/OpenUncensored/Muse-Glimmer-1.5-30B-Uncensored",
        "locator": "Official HF repo card (Muse-Glimmer-1.5-30B uncensored derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_298",
        "childId": "2_46",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/OBLITERATUS/GLM-5.4-OBLITERATED",
        "locator": "Official HF repo card (Z.ai GLM-5.4 abliterated derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
    {
        "parentId": "1_303",
        "childId": "2_47",
        "relation": "abliterated_from",
        "sourceUrl": "https://huggingface.co/Kujirachan/NVIDIA-Nemotron-Labs-Dory2.0-4B-CHiPS-Abliterated-GGUF",
        "locator": "Official HF repo card (NVIDIA Nemotron-Labs Dory2.0-4B abliterated GGUF derivative)",
        "evidenceBasis": "official_declaration",
        "checkedAt": "2027-01-02",
    },
)


def _sha12(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:12]


def _extract_exact_layer_sigs(det: dict[str, Any]) -> list[tuple[tuple[tuple[float, ...], int], ...]]:
    """Build name-agnostic per-layer unscaled weight shape-ratio signatures."""
    hidden = det.get("hiddenSize")
    if not isinstance(hidden, int) or hidden <= 0:
        return []
    profiles = det.get("layerProfiles") or {}
    layers = det.get("layers") or []
    sigs: list[tuple[tuple[tuple[float, ...], int], ...]] = []
    for layer in layers:
        pid = layer.get("profileId")
        groups = profiles.get(pid) or []
        counter: Counter[tuple[float, ...]] = Counter()
        for grp in groups:
            if grp.get("tensorKind") != "weight" or grp.get("isScale") is True:
                continue
            if grp.get("rawDtype") == "UNPROBED":
                continue
            shape = grp.get("shape") or []
            if not isinstance(shape, list) or not shape:
                continue
            ratios = tuple(round(float(d) / float(hidden), 3) for d in shape if isinstance(d, (int, float)))
            if not ratios:
                continue
            cnt = int(grp.get("count") or 1)
            counter[ratios] += cnt
        sigs.append(tuple(sorted(counter.items())))
    return sigs


def _layer_trigram_multiset(sigs: list[Any]) -> Counter[tuple[Any, ...]]:
    n = len(sigs)
    if n == 0:
        return Counter()
    if n < 3:
        return Counter((s,) for s in sigs)
    return Counter((sigs[i], sigs[i + 1], sigs[i + 2]) for i in range(n - 2))


def _weighted_jaccard(c1: Counter[Any], c2: Counter[Any]) -> float:
    if not c1 or not c2:
        return 0.0
    inter = 0
    union = 0
    keys = set(c1.keys()) | set(c2.keys())
    for k in keys:
        a = c1.get(k, 0)
        b = c2.get(k, 0)
        inter += min(a, b)
        union += max(a, b)
    return round(inter / union, 4) if union > 0 else 0.0


def _build_topology_vector(det: dict[str, Any]) -> list[float]:
    """Normalized structural distribution vector from observed mixer/FFN ratios and config geometry."""
    layers = det.get("layers") or []
    n_layers = max(1, len(layers))
    mixer_counts = Counter(str(l.get("mixerKind") or "none") for l in layers)
    ffn_counts = Counter(str(l.get("ffnKind") or "none") for l in layers)

    # Mixer ratios (weighted strongly to keep attention/SSM/MLA families separated)
    vec: list[float] = [2.2 * (mixer_counts.get(mk, 0) / n_layers) for mk in MIXER_ORDER]
    # FFN ratios
    vec.append(1.6 * (ffn_counts.get("moe", 0) / n_layers))
    vec.append(1.6 * (ffn_counts.get("dense", 0) / n_layers))
    vec.append(1.0 * (ffn_counts.get("none", 0) / n_layers))
    # Structural flags & normalized log-geometry
    hidden = det.get("hiddenSize") or 0
    vec.append(0.8 * min(1.0, math.log2(max(2, n_layers)) / 7.0))
    vec.append(0.8 * (min(1.0, math.log2(max(64, hidden)) / 14.0) if hidden > 0 else 0.0))
    vec.append(1.0 if det.get("isMoe") else 0.0)
    vec.append(0.5 if det.get("isVlm") else 0.0)
    mem_bytes = (det.get("roleBytes") or {}).get("memory_table", 0) or 0
    vec.append(1.0 if mem_bytes > 0 else 0.0)
    cs = det.get("configSummary") or {}
    qh = cs.get("numAttnHeads")
    kvh = cs.get("numKvHeads")
    if isinstance(qh, int) and isinstance(kvh, int) and qh > 0 and kvh > 0:
        vec.append(0.6 * min(1.0, math.log2(max(1.0, qh / kvh)) / 4.0))
    else:
        vec.append(0.0)
    num_exp = det.get("numExperts") or 0
    act_exp = det.get("numActiveExperts") or 0
    if isinstance(num_exp, int) and num_exp > 0 and isinstance(act_exp, int) and act_exp > 0:
        vec.append(0.7 * min(1.0, math.log2(max(1.0, num_exp / act_exp)) / 7.0))
    else:
        vec.append(0.0)
    return vec


def _cosine_sim(v1: list[float], v2: list[float]) -> float:
    dot = sum(a * b for a, b in zip(v1, v2))
    n1 = math.sqrt(sum(a * a for a in v1))
    n2 = math.sqrt(sum(b * b for b in v2))
    if n1 <= 0 or n2 <= 0:
        return 0.0
    return round(max(0.0, min(1.0, dot / (n1 * n2))), 4)


def _describe_differences(a_det: dict[str, Any], b_det: dict[str, Any]) -> list[str]:
    diffs: list[str] = []
    if a_det.get("numLayers") != b_det.get("numLayers"):
        diffs.append(f"layers: {a_det.get('numLayers')} vs {b_det.get('numLayers')}")
    if a_det.get("hiddenSize") != b_det.get("hiddenSize"):
        diffs.append(f"hidden: {a_det.get('hiddenSize')} vs {b_det.get('hiddenSize')}")
    if (a_det.get("mtpLayers") or 0) != (b_det.get("mtpLayers") or 0):
        diffs.append(f"MTP: {a_det.get('mtpLayers') or 0} vs {b_det.get('mtpLayers') or 0}")
    if (a_det.get("numExperts") or 0) != (b_det.get("numExperts") or 0):
        diffs.append(
            f"experts: {a_det.get('numExperts') or 'Dense'} vs {b_det.get('numExperts') or 'Dense'}"
        )
    if a_det.get("archFamily") != b_det.get("archFamily"):
        diffs.append(f"family: {a_det.get('archFamily') or '-'} vs {b_det.get('archFamily') or '-'}")
    if bool(a_det.get("isVlm")) != bool(b_det.get("isVlm")):
        diffs.append(f"VLM: {'yes' if a_det.get('isVlm') else 'no'} vs {'yes' if b_det.get('isVlm') else 'no'}")
    if a_det.get("lic") != b_det.get("lic"):
        diffs.append("upstream license differs")
    return diffs[:5]


def _describe_shared(a_det: dict[str, Any], b_det: dict[str, Any], scope: str) -> str:
    mix_a = set(a_det.get("mixerKinds") or [])
    mix_b = set(b_det.get("mixerKinds") or [])
    common_mix = sorted(mix_a & mix_b)
    mix_str = "+".join(common_mix) if common_mix else "mixed"
    if scope == "exact_shape":
        return f"3-layer weight shape-ratio match ({mix_str}, {a_det.get('numLayers')}L/{b_det.get('numLayers')}L)"
    ffn = "MoE" if (a_det.get("isMoe") and b_det.get("isMoe")) else ("Dense" if (not a_det.get("isMoe") and not b_det.get("isMoe")) else "MoE/Dense")
    return f"mixer/FFN/config topology ({mix_str}, {ffn})"


def build_structure_neighbors_doc() -> dict[str, Any]:
    cat_path = OUT_DATA / "catalog.json"
    atlas_path = OUT_DATA / "arch-atlas.json"
    xidx_path = OUT_DATA / "xray-index.json"
    xray_dir = OUT_DATA / "xray"

    cat = json.loads(cat_path.read_text(encoding="utf-8"))
    xidx = json.loads(xidx_path.read_text(encoding="utf-8"))
    ast_doc: dict[str, Any] = (
        json.loads(AST_METRICS_PATH.read_text(encoding="utf-8")) if AST_METRICS_PATH.is_file() else {}
    )
    ast_models: dict[str, dict[str, Any]] = ast_doc.get("models") or {}
    cat_by_id: dict[str, dict[str, Any]] = {
        r["id"]: r for sh in cat.get("sheets") or [] for r in sh.get("rows") or []
    }

    details: dict[str, dict[str, Any]] = {}
    nodes: list[dict[str, Any]] = []
    exact_multisets: dict[str, Counter[Any]] = {}
    topo_vectors: dict[str, list[float]] = {}

    for m in xidx.get("models") or []:
        if m.get("status") != "ok":
            continue
        slug = m["slug"]
        det_path = xray_dir / f"{slug}.json"
        if not det_path.is_file():
            continue
        det = json.loads(det_path.read_text(encoding="utf-8"))
        details[m["id"]] = det

        total_t = int(m.get("totalTensors") or 0)
        direct_t = int(m.get("directTensors") or 0)
        direct_pct = round((direct_t / total_t) * 100.0, 2) if total_t > 0 else 0.0
        cov = str(m.get("headerCoverage") or "none")
        is_helper = bool(m.get("isHelper"))
        hidden = m.get("hiddenSize")
        nlayers = int(m.get("numLayers") or 0)

        excl: str | None = None
        if is_helper:
            excl = "helper_drafter"
        elif cov != "all_shards":
            excl = "representative_shards_only"
        elif not isinstance(hidden, int) or hidden <= 0:
            excl = "no_hidden_size"
        elif nlayers <= 0:
            excl = "no_backbone_layers"

        exact_ok = excl is None
        am = ast_models.get(m["id"])
        code_meta = (
            {
                "provenance": str(am["provenance"]),
                "fileName": str(am["fileName"]),
                "commitSha": str(am["commitSha"]),
                "sourceUrl": str(am["sourceUrl"]),
                "components": int(am["components"]),
            }
            if isinstance(am, dict)
            else None
        )
        nodes.append(
            {
                "id": m["id"],
                "slug": slug,
                "model": m["model"],
                "family": m.get("archFamily"),
                "headerCoverage": cov,
                "isComplete": bool(m.get("isComplete")),
                "isHelper": is_helper,
                "isMoe": bool(m.get("isMoe")),
                "numLayers": nlayers,
                "hiddenSize": hidden if isinstance(hidden, int) else None,
                "directPct": direct_pct,
                "exactEligible": exact_ok,
                "excludedReason": excl,
                "mixers": list(m.get("mixerKinds") or []),
                "codeMeta": code_meta,
            }
        )
        if exact_ok:
            exact_multisets[m["id"]] = _layer_trigram_multiset(_extract_exact_layer_sigs(det))
        if not is_helper and nlayers > 0 and cov in ("all_shards", "representative_shards"):
            topo_vectors[m["id"]] = _build_topology_vector(det)

    nodes.sort(key=lambda x: (x["id"], x["slug"]))
    node_by_id = {n["id"]: n for n in nodes}

    # Layer 1: exact_shape top-k undirected pairs (all_shards main models only)
    exact_ids = sorted(exact_multisets.keys())
    exact_adj: dict[str, list[tuple[float, str]]] = {nid: [] for nid in exact_ids}
    for i in range(len(exact_ids)):
        id_a = exact_ids[i]
        ms_a = exact_multisets[id_a]
        for j in range(i + 1, len(exact_ids)):
            id_b = exact_ids[j]
            sc = _weighted_jaccard(ms_a, exact_multisets[id_b])
            if sc >= EXACT_MIN_SCORE:
                exact_adj[id_a].append((sc, id_b))
                exact_adj[id_b].append((sc, id_a))

    exact_pairs: dict[tuple[str, str], float] = {}
    for nid, cand in exact_adj.items():
        cand.sort(key=lambda t: (-t[0], t[1]))
        for sc, other in cand[:TOP_K_PER_SCOPE]:
            pair = (nid, other) if nid < other else (other, nid)
            exact_pairs[pair] = sc

    # Layer 2: topology_dist top-k undirected pairs (all_shards & representative_shards main models)
    topo_ids = sorted(topo_vectors.keys())
    topo_adj: dict[str, list[tuple[float, str]]] = {nid: [] for nid in topo_ids}
    for i in range(len(topo_ids)):
        id_a = topo_ids[i]
        va = topo_vectors[id_a]
        for j in range(i + 1, len(topo_ids)):
            id_b = topo_ids[j]
            sc = _cosine_sim(va, topo_vectors[id_b])
            if sc >= TOPOLOGY_MIN_SCORE:
                topo_adj[id_a].append((sc, id_b))
                topo_adj[id_b].append((sc, id_a))

    topo_pairs: dict[tuple[str, str], float] = {}
    for nid, cand in topo_adj.items():
        cand.sort(key=lambda t: (-t[0], t[1]))
        for sc, other in cand[:TOP_K_PER_SCOPE]:
            pair = (nid, other) if nid < other else (other, nid)
            topo_pairs[pair] = sc

    measured_edges: list[dict[str, Any]] = []
    for scope, pair_map in (("exact_shape", exact_pairs), ("topology_dist", topo_pairs)):
        for (id_a, id_b), sc in sorted(pair_map.items(), key=lambda kv: (-kv[1], kv[0][0], kv[0][1])):
            na = node_by_id[id_a]
            nb = node_by_id[id_b]
            da = details[id_a]
            db = details[id_b]
            measured_edges.append(
                {
                    "edgeKind": "measured_similarity",
                    "aId": id_a,
                    "bId": id_b,
                    "aSlug": na["slug"],
                    "bSlug": nb["slug"],
                    "scope": scope,
                    "score": sc,
                    "observedCoverage": {
                        "aCoverage": na["headerCoverage"],
                        "bCoverage": nb["headerCoverage"],
                        "aDirectPct": na["directPct"],
                        "bDirectPct": nb["directPct"],
                    },
                    "sharedSummary": _describe_shared(da, db, scope),
                    "differences": _describe_differences(da, db),
                }
            )

    # Layer 2.5 (Tier 2): static modeling_*.py AST similarity (undirected, source-free metrics)
    code_ast_count = 0
    basis_labels = {
        "custom_vs_custom": "custom vs custom",
        "custom_vs_upstream": "custom vs transformers",
        "upstream_vs_upstream": "transformers cross-impl",
    }
    for apair in ast_doc.get("pairs") or []:
        id_a = str(apair.get("aId") or "")
        id_b = str(apair.get("bId") or "")
        if not id_a or not id_b or id_a == id_b:
            continue
        if id_a > id_b:
            id_a, id_b = id_b, id_a
        na = node_by_id.get(id_a)
        nb = node_by_id.get(id_b)
        da = details.get(id_a)
        db = details.get(id_b)
        if not na or not nb or not da or not db:
            continue
        if na["headerCoverage"] not in ("all_shards", "representative_shards") or nb["headerCoverage"] not in ("all_shards", "representative_shards"):
            continue
        matched_roles = list(apair.get("matchedRoles") or [])
        diverged_roles = list(apair.get("divergedRoles") or [])
        basis = str(apair.get("codeBasis") or "upstream_vs_upstream")
        anc = apair.get("commonAncestor")
        anc_ratio = float(apair.get("ancestorExplainedRatio") or 0.0)
        roles_str = ", ".join(matched_roles) if matched_roles else "structural"
        summary = f"modeling_*.py AST ({roles_str}; {basis_labels.get(basis, basis)})"
        code_diffs: list[str] = []
        if diverged_roles:
            code_diffs.append(f"AST diverges: {', '.join(diverged_roles)}")
        if anc and anc_ratio >= 0.15:
            code_diffs.append(f"3-way template: {anc} ({int(round(anc_ratio * 100))}%)")
        for d in _describe_differences(da, db):
            if len(code_diffs) >= 5:
                break
            code_diffs.append(d)
        measured_edges.append(
            {
                "edgeKind": "measured_similarity",
                "aId": id_a,
                "bId": id_b,
                "aSlug": na["slug"],
                "bSlug": nb["slug"],
                "scope": "code_ast",
                "score": float(apair["score"]),
                "observedCoverage": {
                    "aCoverage": na["headerCoverage"],
                    "bCoverage": nb["headerCoverage"],
                    "aDirectPct": na["directPct"],
                    "bDirectPct": nb["directPct"],
                },
                "sharedSummary": summary,
                "differences": code_diffs[:5],
                "codeEvidence": {
                    "codeBasis": basis,
                    "astSubtreeScore": float(apair["astSubtreeScore"]),
                    "winnowingScore": float(apair["winnowingScore"]),
                    "residualNovelScore": float(apair["residualNovelScore"]),
                    "commonAncestor": str(anc) if anc else None,
                    "ancestorExplainedRatio": anc_ratio,
                    "matchedRoles": matched_roles,
                    "divergedRoles": diverged_roles,
                    "aCode": str(apair["aCode"]),
                    "bCode": str(apair["bCode"]),
                },
            }
        )
        code_ast_count += 1

    # Curated Verified Lineage (strictly official declarations; validated against live catalog IDs)
    verified_edges: list[dict[str, Any]] = []
    for raw_e in VERIFIED_LINEAGE_CURATED:
        pid = raw_e["parentId"]
        cid = raw_e["childId"]
        prow = cat_by_id.get(pid)
        crow = cat_by_id.get(cid)
        if not prow or not crow or pid == cid:
            continue
        verified_edges.append(
            {
                "edgeKind": "verified_lineage",
                "parentId": pid,
                "childId": cid,
                "parentSlug": prow["slug"],
                "childSlug": crow["slug"],
                "relation": raw_e["relation"],
                "sourceUrl": raw_e["sourceUrl"],
                "locator": raw_e["locator"],
                "evidenceBasis": raw_e["evidenceBasis"],
                "checkedAt": raw_e["checkedAt"],
                "reviewStatus": "verified",
            }
        )

    input_digests: dict[str, str] = {
        "catalog.json": _sha12(cat_path),
        "arch-atlas.json": _sha12(atlas_path),
        "xray-index.json": _sha12(xidx_path),
    }
    if AST_METRICS_PATH.is_file():
        input_digests["ast-code-metrics.json"] = _sha12(AST_METRICS_PATH)

    code_analyzed_nodes = sum(1 for n in nodes if n.get("codeMeta") is not None)
    return {
        "schemaVersion": "1.0.0",
        "algorithmVersion": ALGORITHM_VERSION,
        "generatedAt": str(cat.get("generatedAt") or ""),
        "inputDigests": input_digests,
        "stats": {
            "totalNodes": len(nodes),
            "exactEligibleNodes": len(exact_ids),
            "exactPairs": len(exact_pairs),
            "topologyPairs": len(topo_pairs),
            "codeAnalyzedNodes": code_analyzed_nodes,
            "codeAstPairs": code_ast_count,
            "verifiedLineageEdges": len(verified_edges),
        },
        "nodes": nodes,
        "verifiedLineage": verified_edges,
        "measuredSimilarity": measured_edges,
    }


def validate_structure_neighbors(doc: dict[str, Any], catalog_by_id: dict[str, dict[str, Any]]) -> list[str]:
    errors: list[str] = []
    if not isinstance(doc, dict):
        return ["structure-neighbors.v1.json: root must be an object"]
    if doc.get("schemaVersion") != "1.0.0":
        errors.append(f"structure-neighbors.v1.json: invalid schemaVersion {doc.get('schemaVersion')!r}")
    nodes = doc.get("nodes")
    v_edges = doc.get("verifiedLineage")
    m_edges = doc.get("measuredSimilarity")
    if not isinstance(nodes, list) or not isinstance(v_edges, list) or not isinstance(m_edges, list):
        return ["structure-neighbors.v1.json: nodes/verifiedLineage/measuredSimilarity must be arrays"]

    node_by_id: dict[str, dict[str, Any]] = {}
    for n in nodes:
        nid = n.get("id")
        if nid not in catalog_by_id:
            errors.append(f"structure-neighbors: unknown node id {nid!r}")
            continue
        if nid in node_by_id:
            errors.append(f"structure-neighbors: duplicate node id {nid!r}")
        cm = n.get("codeMeta")
        if cm is not None:
            if not isinstance(cm, dict) or not str(cm.get("sourceUrl") or "").startswith("https://"):
                errors.append(f"structure-neighbors: invalid codeMeta on node {nid!r}")
        node_by_id[nid] = n

    # Check Verified Lineage: directed, valid IDs, https sourceUrl, no self-loops, DAG (acyclic)
    adj: dict[str, list[str]] = {}
    seen_v: set[tuple[str, str, str]] = set()
    for e in v_edges:
        if e.get("edgeKind") != "verified_lineage" or e.get("reviewStatus") != "verified":
            errors.append(f"structure-neighbors: invalid verifiedLineage edgeKind/status {e!r}")
            continue
        pid, cid = e.get("parentId"), e.get("childId")
        if pid == cid:
            errors.append(f"structure-neighbors: verifiedLineage self-loop {pid}")
        if pid not in catalog_by_id or cid not in catalog_by_id:
            errors.append(f"structure-neighbors: verifiedLineage unknown id {pid}->{cid}")
        url = str(e.get("sourceUrl") or "")
        if not url.startswith("https://"):
            errors.append(f"structure-neighbors: verifiedLineage non-https sourceUrl {url!r}")
        key = (str(pid), str(cid), str(e.get("relation")))
        if key in seen_v:
            errors.append(f"structure-neighbors: duplicate verifiedLineage edge {key}")
        seen_v.add(key)
        adj.setdefault(str(pid), []).append(str(cid))

    # Cycle detection (Kahn / DFS) on directed lineage graph
    color: dict[str, int] = {}

    def _has_cycle(u: str) -> bool:
        color[u] = 1
        for nxt in adj.get(u, []):
            st = color.get(nxt, 0)
            if st == 1 or (st == 0 and _has_cycle(nxt)):
                return True
        color[u] = 2
        return False

    for start in list(adj.keys()):
        if color.get(start, 0) == 0 and _has_cycle(start):
            errors.append(f"structure-neighbors: cycle detected in verifiedLineage at {start}")
            break

    # Check Measured Similarity: strictly undirected (aId < bId), no direction fields, no propagated models in exact_shape
    seen_m: set[tuple[str, str, str]] = set()
    for e in m_edges:
        if e.get("edgeKind") != "measured_similarity":
            errors.append(f"structure-neighbors: invalid measuredSimilarity edgeKind {e.get('edgeKind')!r}")
            continue
        for bad_dir in ("parentId", "childId", "direction", "relation"):
            if bad_dir in e:
                errors.append(f"structure-neighbors: forbidden direction field {bad_dir!r} in measuredSimilarity")
        aid, bid, scope = str(e.get("aId") or ""), str(e.get("bId") or ""), str(e.get("scope") or "")
        if not aid or not bid or aid >= bid:
            errors.append(f"structure-neighbors: measuredSimilarity pair must satisfy aId < bId ({aid!r}, {bid!r})")
        if aid not in node_by_id or bid not in node_by_id:
            errors.append(f"structure-neighbors: measuredSimilarity references unknown node ({aid}, {bid})")
        if scope == "exact_shape":
            cov = e.get("observedCoverage") or {}
            if cov.get("aCoverage") != "all_shards" or cov.get("bCoverage") != "all_shards":
                errors.append(f"structure-neighbors: exact_shape edge includes non-all_shards model ({aid}, {bid})")
        if scope == "code_ast":
            ce = e.get("codeEvidence")
            if not isinstance(ce, dict):
                errors.append(f"structure-neighbors: code_ast edge missing codeEvidence ({aid}, {bid})")
            else:
                if ce.get("codeBasis") not in ("custom_vs_custom", "custom_vs_upstream", "upstream_vs_upstream"):
                    errors.append(f"structure-neighbors: invalid codeBasis on ({aid}, {bid})")
                for sc_k in ("astSubtreeScore", "winnowingScore", "residualNovelScore", "ancestorExplainedRatio"):
                    sv = ce.get(sc_k)
                    if not isinstance(sv, (int, float)) or not (0.0 <= float(sv) <= 1.0):
                        errors.append(f"structure-neighbors: invalid {sc_k} on ({aid}, {bid})")
        elif "codeEvidence" in e:
            errors.append(f"structure-neighbors: unexpected codeEvidence on non-code_ast edge ({aid}, {bid})")
        mkey = (aid, bid, scope)
        if mkey in seen_m:
            errors.append(f"structure-neighbors: duplicate measuredSimilarity pair {mkey}")
        seen_m.add(mkey)

    return errors


def build_and_write(out_path: Path = OUT_PATH) -> dict[str, Any]:
    doc = build_structure_neighbors_doc()
    raw = (json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    gz_len = len(gzip.compress(raw, compresslevel=9))
    if gz_len > MAX_GZIP_BYTES:
        raise RuntimeError(f"structure-neighbors.v1.json gzip {gz_len} B exceeds budget {MAX_GZIP_BYTES} B")
    out_path.write_bytes(raw)
    print(
        f"STRUCTURE GRAPH OK: {doc['stats']['totalNodes']} nodes "
        f"(exactEligible={doc['stats']['exactEligibleNodes']}, codeAnalyzed={doc['stats']['codeAnalyzedNodes']}) · "
        f"exact={doc['stats']['exactPairs']} · codeAst={doc['stats']['codeAstPairs']} · "
        f"topology={doc['stats']['topologyPairs']} · "
        f"verifiedLineage={doc['stats']['verifiedLineageEdges']} · "
        f"raw={len(raw):,} B · gzip={gz_len:,} B (<= {MAX_GZIP_BYTES:,} B)"
    )
    return doc


def main() -> int:
    ap = argparse.ArgumentParser(description="Build & validate structure-neighbors.v1.json offline")
    ap.add_argument("--validate-only", action="store_true", help="Validate existing output only")
    args = ap.parse_args()
    cat = json.loads((OUT_DATA / "catalog.json").read_text(encoding="utf-8"))
    cat_by_id = {r["id"]: r for sh in cat.get("sheets") or [] for r in sh.get("rows") or []}
    if args.validate_only:
        doc = json.loads(OUT_PATH.read_text(encoding="utf-8"))
        errs = validate_structure_neighbors(doc, cat_by_id)
        if errs:
            for e in errs[:25]:
                print(f"ERROR: {e}", file=sys.stderr)
            return 1
        print(f"STRUCTURE GRAPH VALIDATE OK: {doc['stats']}")
        return 0
    doc = build_and_write(OUT_PATH)
    errs = validate_structure_neighbors(doc, cat_by_id)
    if errs:
        for e in errs[:25]:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
