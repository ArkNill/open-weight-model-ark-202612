# 2026-12 Open-Weight Model Ark (v3.8)

🇺🇸 **English (Current)** | 🇰🇷 [한국어 (README.md)](./README.md) · **License**: [MITNC-1.0 (Source-Available)](./LICENSE) · **Data Snapshot**: `2026-12-18` (`434` items · `327` runnable · `50.92 TB`)

> A static-first archive of **434** open-weight AI models, adapters, and datasets paired with a **100% click-based** (zero browser probing) PC Hardware Matcher, Model Workbench, Roofline Performance Simulator, Side-by-Side VS Comparator, Interactive SVG Architecture Blueprints, and **LLM/Agent-ready static datasets**.

---

## 🚀 Human Quick Start

- **🌐 Live Web Viewer (English UI)**: [https://arknill.github.io/open-weight-model-ark-202612/?lang=en](https://arknill.github.io/open-weight-model-ark-202612/?lang=en)
- **🇰🇷 Live Web Viewer (Korean Default)**: [https://arknill.github.io/open-weight-model-ark-202612/](https://arknill.github.io/open-weight-model-ark-202612/)
- **📥 Original Master Spreadsheet**: [OPEN-WEIGHT-MODEL-ARK-20261218.xlsx](./public/OPEN-WEIGHT-MODEL-ARK-20261218.xlsx)
- **🤝 Community & Contributions**: [CONTRIBUTING.md](./CONTRIBUTING.md) · [CONTRIBUTORS.md](./CONTRIBUTORS.md) · [Open a GitHub Issue](../../issues/new/choose)

### 7 Core Capabilities (v3.8)

1. **🌐 Full-Domain Open-Weight Catalog (`434` cataloged · `327` runnable · 6 modalities)**
   Covers frontier MoE/Dense LLMs (`Mistral 5 NemoChonk`, `Amazon Ergo 1.1T`, `Command A+`), diffusion/flow LLMs (`DiffusionGemma`, `LLaDA 2.2`, `FLUNG-8B`), omni VLM/RAG & dedicated OCR (`PaddleOCR-VL-1.8`, `DeepSeek-OCR-2`, `MinerU2.5-Pro`), GUI/CUA agents (`OpenCUA`, `Fara 1.5`), image/video/audio generation, 3D/vision geometry/world models (`TRELLIS.2-4B`, `Cosmos3-Super`), and formal math/bio science (`DeepSeek-Math-V2`, `Boltz-2`), alongside adapters/LoRAs (`13`), datasets (`82`), and draft helpers (`12`).
2. **🛠️ 100% Click-Based PC & Cluster Matcher (`43` PC/UMA & cluster presets)**
   Match your hardware purely by clicking — spanning desktop/server GPUs, **NVIDIA DGX Spark (up to 8 nodes), RTX Spark, Jetson Thor, Apple Silicon Mac (Thunderbolt 5 up to 4 nodes), and AMD Strix Halo** UMA systems. Zero browser hardware/display/language probing APIs and zero third-party CDN asset requests.
3. **🔬 Model Workbench (`4` Scenarios · `13` Custom & Standard Engines)**
   Compare **Minimum Offload Cut (ultra-low-bit / RAM·NVMe offload)**, **Practical Hybrid (4-bit floor)**, **My Current PC**, and **Best Full-VRAM** scenarios across **`Strata`, `Basalt`, `Project Maya`, `Infernix`, `TensorFold`, `Colibri`, `ik_llama.cpp`, `llama.cpp`, `vLLM`, `SGLang`, `ExLlamaV3`, `MLX`, and `ComfyUI`**, complete with `9` speculative decoders, `10` attention kernels, KV precision toggles, and local-bound (`127.0.0.1`) CLI command snippets.
4. **⚡ Roofline Performance Simulator, Context Cliff & ⚖️ `2–4` Model VS Compare**
   Transparently estimates **Decode/Prefill (`tok/s`), TTFT, TPOT, VRAM/RAM/NVMe memory tiering, bottleneck diagnosis**, and **Context Cliff** KV growth across `512`–`256K` prompts, plus side-by-side comparison of **2–4 models** on identical hardware and I/O settings *(all performance numbers are physics-based Roofline estimates, not live benchmarks)*.
5. **📐 Interactive SVG Architecture Blueprints (`41` families) & 🗺️ Evolution Roadmap (`5` tracks)**
   Inspect layer topology, attention/MoE/diffusion/OCR/3D/world-model pipelines via interactive SVG diagrams, explore the 2024→2026 `5`-track architecture roadmap, and jump straight to upstream Hugging Face `config.json` files and technical reports.
6. **🤖 1-Click "Copy for LLM" Markdown & 📊 Real-Time Storage Calculator**
   Copy recommendations, workbench analyses, VS comparison tables, or basket summaries as clean structured Markdown (with active PC assumptions, official source links, estimate disclaimers, and license scope) directly to your local clipboard *(zero external API calls or auto-uploads)*. The storage basket displays both decimal `GB/TB` and OS binary `TiB`, with CSV/JSON export and URL deep-link sharing.
7. **📈 Community Real-World Benchmark References (ArcaLive AI Homelab ↗ · Link-Out / Corrections & Opt-Out Always Supported)**
   Alongside physics-based Roofline estimates, browse user-reported measurements (`20` pilot entries) linked directly to original **ArcaLive AI Homelab** posts (`https://arca.live/b/aihomelab/...`). Rights to original posts remain with their respective authors and are excluded from this repository's `MITNC-1.0` license. Corrections and opt-out/removal requests are accepted at any time via [GitHub Issues](../../issues/new/choose).

---

## 🤖 LLM & AI Agent Quick Start (v3.7–v3.8)

Consume static JSON/JSONL files and JSON Schemas directly with zero browser rendering and filter locally for minimal token overhead.
*(Automated tools and agents must review [MITNC-1.0](./LICENSE) Section 2 and `robots.txt` before accessing or ingesting data. Upstream model weights and datasets remain subject to their respective provider licenses.)*

### Static Endpoints

| Repository Path | GitHub Pages Public URL | Purpose & Size |
|---|---|---|
| [`llms.txt`](./llms.txt) | `https://arknill.github.io/open-weight-model-ark-202612/llms.txt` | LLM & agent entry index (scope, endpoints, license notice) |
| [`public/data/llms-catalog.jsonl`](./public/data/llms-catalog.jsonl) | `https://arknill.github.io/open-weight-model-ark-202612/data/llms-catalog.jsonl` | **434 lines (~100 KB)** line-delimited catalog JSONL for low-token local filtering |
| [`public/data/catalog.json`](./public/data/catalog.json) | `https://arknill.github.io/open-weight-model-ark-202612/data/catalog.json` | Complete 4-sheet catalog snapshot (notes, architecture refs, inference metadata) |
| [`public/data/catalog-index.json`](./public/data/catalog-index.json) | `https://arknill.github.io/open-weight-model-ark-202612/data/catalog-index.json` | Lightweight flattened index across all 434 items |
| [`public/data/taxonomy.json`](./public/data/taxonomy.json) | `https://arknill.github.io/open-weight-model-ark-202612/data/taxonomy.json` | 13 engines · 9 spec decoders · 10 attention kernels · 41 blueprints · 5 roadmap tracks · 43 Roofline profiles |
| [`public/data/community-benchmarks.json`](./public/data/community-benchmarks.json) | `https://arknill.github.io/open-weight-model-ark-202612/data/community-benchmarks.json` | 20 pilot community benchmark references (ArcaLive AI Homelab ↗ link-out · corrections/opt-out supported) |
| [`public/data/manifest.json`](./public/data/manifest.json) | `https://arknill.github.io/open-weight-model-ark-202612/data/manifest.json` | Schema version, snapshot timestamp, summary counts, file byte sizes & SHA-256 digests |
| [`public/schemas/*.schema.json`](./schemas/catalog.schema.json) | `https://arknill.github.io/open-weight-model-ark-202612/schemas/catalog.schema.json`<br>`https://arknill.github.io/open-weight-model-ark-202612/schemas/taxonomy.schema.json`<br>`https://arknill.github.io/open-weight-model-ark-202612/schemas/community-benchmarks.schema.json` | JSON Schema Draft 2020-12 public data contracts |
| [`public/LICENSE.txt`](./LICENSE) | `https://arknill.github.io/open-weight-model-ark-202612/LICENSE.txt` | Verbatim repository `MITNC-1.0` license text |

- **`llms-catalog.jsonl` row fields**: `id`, `slug`, `sheet`, `model`, `mod`, `orig_gb`, `prec`, `lic`, `link_url`, `inf` (including inference fields such as `inf.runnable` and `inf.role`).

### Copy-Paste `curl` + `jq` Example

Extract the first 10 runnable models (`inf.runnable == true`) with original weight size `<= 40 GB` as TSV:

```bash
curl -sSL https://arknill.github.io/open-weight-model-ark-202612/data/llms-catalog.jsonl \
  | jq -r 'select(.inf?.runnable? == true and .orig_gb <= 40) | [.id, .sheet, .mod, "\(.orig_gb)GB", .prec, .model, .lic, .link_url] | @tsv' \
  | head -n 10
```

### Copy-Paste 3-Line Python Example (Stdlib Only)

```python
import json, urllib.request
rows = [json.loads(l) for l in urllib.request.urlopen("https://arknill.github.io/open-weight-model-ark-202612/data/llms-catalog.jsonl") if l.strip()]
print([(r["id"], r["slug"], r["model"], r["orig_gb"], r["inf"]["role"], r["link_url"]) for r in rows if r.get("inf", {}).get("runnable") and r["orig_gb"] <= 40][:5])
```

---

## 📊 Original-Weight Summary by Sheet (`Decimal · 1 TB = 1,000 GB`)

```text
Sheet                              Items       Original (GB)     Original (TB)
------------------------------------------------------------------------------
1. General · Frontier MoE · Omni     295        40,753.64 GB          40.75 TB
2. Uncensored · Cyber LLM             44         9,619.86 GB           9.62 TB
3. Adapters · LoRA                    13            18.36 GB           0.02 TB
4. Datasets                           82           529.87 GB           0.53 TB
------------------------------------------------------------------------------
Total                                434        50,921.73 GB          50.92 TB
```

> Note: The decimal total of `50.92 TB` (HDD manufacturer SI convention) equals approximately **`46.31 TiB`** in binary OS units (`1 TiB = 1,024⁴ B`). The web storage basket automatically displays both units.

## 📐 Original-Weight Sizing & License Normalization Policy

1. **Original Weights First (`Decimal · 1 GB = 10⁹ B`)**: Official BF16/FP16 repositories are measured first. Where no official BF16 release exists, official native FP8/MXFP4/INT4 releases (`DeepSeek-V4*`, `Kimi-K3.1/K2.5`, `Mistral 5 NemoChonk`, `Amazon Ergo MXFP4`, `gpt-oss-120b/20b`, etc.) are adopted.
2. **Single-Set Precision Filtering & Compound Repo Disclosure**: Duplicate weight formats (`original/`, `metal/`, `consolidated`, `ONNX`, `.pt`, `.nemo`) are excluded so each entry reflects a single canonical set. Multi-variant compound repositories (`Vidu-S3`, `RWKV-7 G1`, `MMAudio`, etc.) and entries with unreleased BF16 originals are explicitly flagged in the tables and viewer.
3. **License & Gate Normalization**: Non-commercial clauses (`cc-by-nc-4.0`/`sa`), revenue/MAU threshold licenses (`Mistral 5` $1B, `Chandra` $2M, `LFM` $10M, etc.), and access gates (`gated:manual` / `gated:auto`) are normalized consistently. Always verify upstream terms before redistribution or deployment.

---

## 💻 Local Development & Validation

Requires Node.js 22+, `pnpm` 10+, and Python 3 (standard library only):

```bash
pnpm install --frozen-lockfile
pnpm dev             # Start local Vite dev server
pnpm data:validate   # Validate public catalog integrity, schemas & leak rules (Python 3)
pnpm typecheck       # Strict TypeScript check (tsc --noEmit)
pnpm test            # Vitest core regression & zero-probing/zero-leak gates
pnpm build           # Production static bundle build (dist/)
```

---

## 🤝 Community Contributions & Manual Contributor Credit

- **No-Code Reports ([GitHub Issues](../../issues/new/choose))**: Use the structured Issue Forms to submit new models/datasets, metadata or sizing corrections, real-world `tok/s` benchmarks, or general UI/translation feedback.
- **Code PRs**: Target the **`v3`** branch for UI, inference engine, or validation PRs. Pull requests run read-only verification CI only; live GitHub Pages deployment occurs solely when maintainers merge into `main`.
- **Manual Contributor Credit**: Community members who share bug reports, suggestions, metadata fixes, or benchmark measurements outside PRs can also be credited in [CONTRIBUTORS.md](./CONTRIBUTORS.md) and the repository contributors graph via maintainer manual approval when they provide their GitHub handle and consent. See [CONTRIBUTING.md](./CONTRIBUTING.md) for details.

## 📄 License

This repository's code, documentation, web viewer, and compiled catalog data are licensed under **[MITNC-1.0](./LICENSE)** (MIT + No Claude, source-available). Upstream open-weight models and datasets retain their respective provider licenses. External community benchmark posts linked from `public/data/community-benchmarks.json` remain the property of their respective authors and are excluded from `MITNC-1.0`.
