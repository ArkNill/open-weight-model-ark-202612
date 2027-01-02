# 2027-01 Open-Weight Model Ark (v4.2)

🇺🇸 **English (Current)** | 🇰🇷 [한국어 (README.md)](./README.md) · **License**: [MITNC-1.0 (Source-Available)](./LICENSE) · **Data Snapshot**: `2027-01-02` (`526` items · `417` runnable · `70.64 TB` · `OS ≈ 64.25 TiB`)

> A static-first archive of **526** open-weight AI models, adapters, and datasets paired with a **100% click-based** (zero browser probing) PC Hardware Matcher, Model Workbench, Roofline Performance Simulator, Side-by-Side VS Comparator, Interactive SVG Architecture Blueprints, **2D Architecture & Papers Atlas (`/atlas/`)**, **Safetensors Layer & Expert X-Ray (`/xray/`)**, and **LLM/Agent-ready static datasets**.

---

## 🚀 Human Quick Start

- **🏛️ ArkNill Unified Portal (Canonical Hub)**: [https://arknill.com/](https://arknill.com/)
- **🌐 Live Web Viewer (English UI)**: [https://arknill.com/ark/?lang=en](https://arknill.com/ark/?lang=en)
- **📐 Open-Weight Architecture & Papers Atlas (`/atlas/` · 42 families · 113 papers)**: [English (?lang=en)](https://arknill.com/atlas/?lang=en) · [Korean Default](https://arknill.com/atlas/)
- **🧬 Model Anatomy X-Ray (`/xray/` · 129 real safetensors layer/expert dissections)**: [English (?lang=en)](https://arknill.com/xray/?lang=en) · [Korean Default](https://arknill.com/xray/)
- **🇰🇷 Live Web Viewer (Korean Default)**: [https://arknill.com/ark/](https://arknill.com/ark/)
- **📥 Original Master Spreadsheet**: [OPEN-WEIGHT-MODEL-ARK-20270102.xlsx](./public/OPEN-WEIGHT-MODEL-ARK-20270102.xlsx)
- **🤝 Community & Contributions**: [CONTRIBUTING.md](./CONTRIBUTING.md) · [CONTRIBUTORS.md](./CONTRIBUTORS.md) · [Open a GitHub Issue](../../issues/new/choose)

### 9 Core Capabilities (v4.2)

1. **🌐 Full-Domain Catalog & 🏢 Organization Directory (`526` items · `70.64 TB / 64.25 TiB` · 6 modalities)**
   Top-level Ark storage summary (`TB`/`TiB`) with an always-visible selection capacity bar, normalized developer **By Organization tab (`#/orgs`)** preserving raw Hugging Face namespaces, covering `417` runnable models across frontier MoE/Dense/Diffusion LLMs, VLM/OCR, GUI/CUA, media/audio, 3D/world, and math/bio plus `13` LoRAs, `82` datasets, and `14` helpers.
2. **🛠️ 100% Click-Based PC & OS Matcher (`43` Presets + Apple Silicon `M1–M5` 4-Step Builder)**
   Match desktop/server GPUs, **NVIDIA DGX/RTX Spark, Jetson Thor, AMD Strix Halo**, and a dedicated **Apple Silicon M1–M5 builder (generation · GPU core bin · valid RAM · TB5 RDMA JACCL / TB4 EXO·RPC / 10GbE clustering)** alongside click-based **OS selection (Windows · Linux · macOS)**. Zero browser probing and zero third-party CDN requests.
3. **🔬 Model Workbench (`4` Scenarios · `22` Hardware-Squeeze, AMD-Native & Standard Engines · OS-Aware CLI)**
   Organizes **`Strata`, `Basalt`, `Project Maya`, `KTransformers`, `Infernix`, `TensorFold`, `Colibri`, `ik_llama.cpp`, `llama.cpp`, `KoboldCpp`, `ExLlamaV3`, `vLLM`, `SGLang`, `MLX`, and `ComfyUI`** plus 7 native AMD ROCm/HIP engines (**`Gufo`, `Halogen`, `hipfire`, `Crucible`, `Caldera`, `hipEngine`, `Radiance`**) by hardware-squeeze strategy with `Win Native` / `Win (WSL2)` / `Linux` / `macOS` badges, license notices, and OS-specific CLI output.
4. **⚡ Roofline Performance Simulator, Context Cliff & ⚖️ `2–4` Model VS Compare**
   Transparently estimates **Decode/Prefill (`tok/s`), TTFT, TPOT, VRAM/RAM/NVMe memory tiering, bottleneck diagnosis**, and **Context Cliff** KV growth across `512`–`256K` prompts, plus side-by-side comparison of **2–4 models** on identical hardware and I/O settings *(all performance numbers are physics-based Roofline estimates, not live benchmarks)*.
5. **📐 Interactive SVG Architecture Blueprints (`42` families) & 🗺️ Evolution Roadmap (`5` tracks)**
   Inspect layer topology, attention/MoE/diffusion/OCR/3D/world-model pipelines via interactive SVG diagrams, explore the 2024→2026 `5`-track architecture roadmap, and jump straight to upstream Hugging Face `config.json` files and technical reports.
6. **🤖 1-Click "Copy for LLM" Markdown & 📊 Real-Time Storage Calculator**
   Copy recommendations, workbench analyses, VS comparison tables, or basket summaries as clean structured Markdown (with active PC assumptions, official source links, estimate disclaimers, and license scope) directly to your local clipboard *(zero external API calls or auto-uploads)*. The storage basket displays both decimal `GB/TB` and OS binary `TiB`, with CSV/JSON export and URL deep-link sharing.
7. **📈 Community Real-World Benchmark References (ArcaLive AI Homelab ↗ · Link-Out / Corrections & Opt-Out Always Supported)**
   Alongside physics-based Roofline estimates, browse user-reported measurements (`20` pilot entries) linked directly to original **ArcaLive AI Homelab** posts (`https://arca.live/b/aihomelab/...`). Rights to original posts remain with their respective authors and are excluded from this repository's `MITNC-1.0` license. Corrections and opt-out/removal requests are accepted at any time via [GitHub Issues](../../issues/new/choose).
8. **📐 Open-Weight Architecture & Papers Atlas (`/atlas/` 7-Tab MPA · `42` 2D Diagrams · `417` Applied Models · Structure Graph · By Company · `5`-Track Roadmap · `113` Papers)**
   A dedicated MPA sub-page (`/atlas/`) featuring **2D SVG architecture diagrams** (`#/arch`), **24-mechanism matrix & 1:1 diff** (`#/matrix`), **full 417-model applied directory** (`#/models`), **structure similarity & verified lineage graph** (`#/graph`), **company architecture adoption** (`#/orgs`), **migrated 5-track evolution roadmap** (`#/roadmap`), and **model-first paper guides & 113-source library** (`#/papers`).
9. **🧬 Model Anatomy X-Ray (`/xray/` MPA · `138`-Model Directory · `129` Safetensors Layer/Expert Dissections & Surgery/Quant Simulator)**
   Visualizes byte breakdowns extracted from upstream Hugging Face `safetensors` headers and `config.json` across **129 dissected models (138-target directory)** covering attention/linear mixers, routed & shared MoE experts, Engram/PLE memory tables, MTP, and vision encoders via an interactive **Layer Strip SVG**, plus a **layer/expert surgery & mixed-precision quant simulator**, **2-model side-by-side comparison**, and **searchable 138-model directory**.

---

## 🤖 LLM & AI Agent Quick Start (v3.7–v4.0)

Consume static JSON/JSONL files and JSON Schemas directly with zero browser rendering and filter locally for minimal token overhead.
*(Automated tools and agents must review [MITNC-1.0](./LICENSE) Section 2 and `robots.txt` before accessing or ingesting data. Upstream model weights and datasets remain subject to their respective provider licenses.)*

### Static Endpoints (Canonical: `https://arknill.com/ark/`)

| Repository Path | Canonical Portal Public URL | Purpose & Size |
|---|---|---|
| [`llms.txt`](./llms.txt) | `https://arknill.com/ark/llms.txt` | LLM & agent entry index (scope, endpoints, license notice) |
| [`public/data/llms-delta.json`](./public/data/llms-delta.json) | `https://arknill.com/ark/data/llms-delta.json` | Incremental polling summary (`datasetSha256_12` · latest releases) |
| [`public/data/llms-lookup.json`](./public/data/llms-lookup.json) | `https://arknill.com/ark/data/llms-lookup.json` | O(1) slug/ID lookup map to JSONL line & X-Ray availability (526 items) |
| [`public/data/llms-catalog.jsonl`](./public/data/llms-catalog.jsonl) | `https://arknill.com/ark/data/llms-catalog.jsonl` | **526 lines (~180 KB)** line-delimited catalog JSONL for low-token local filtering |
| [`public/data/catalog.json`](./public/data/catalog.json) | `https://arknill.com/ark/data/catalog.json` | Complete 4-sheet catalog snapshot (notes, architecture refs, inference metadata) |
| [`public/data/catalog-index.json`](./public/data/catalog-index.json) | `https://arknill.com/ark/data/catalog-index.json` | Lightweight flattened index across all 526 items |
| [`public/data/taxonomy.json`](./public/data/taxonomy.json) | `https://arknill.com/ark/data/taxonomy.json` | 22 engines (incl. 7 AMD-native) · 9 spec decoders · 10 attention kernels · 42 blueprints · 5 roadmap tracks · 43 Roofline profiles |
| [`public/data/arch-atlas.json`](./public/data/arch-atlas.json) | `https://arknill.com/ark/data/arch-atlas.json` | Architecture & Papers Atlas (42 family 2D topologies · 24 mechanisms · 113 primary papers & reports) |
| [`public/data/structure-neighbors.v1.json`](./public/data/structure-neighbors.v1.json) | `https://arknill.com/ark/data/structure-neighbors.v1.json` | Structure similarity & verified lineage graph (47 lineages · gzip ≤ 50 KiB) |
| [`public/data/xray-index.json`](./public/data/xray-index.json) | `https://arknill.com/ark/data/xray-index.json` | Model Anatomy X-Ray index (138 targets · 129 real safetensors dissections + `data/xray/<slug>.json`) |
| [`public/data/xray-summary.jsonl`](./public/data/xray-summary.jsonl) | `https://arknill.com/ark/data/xray-summary.jsonl` | **129 lines** compact X-Ray summary JSONL for LLM/agent streaming |
| [`public/data/community-benchmarks.json`](./public/data/community-benchmarks.json) | `https://arknill.com/ark/data/community-benchmarks.json` | 20 pilot community benchmark references (ArcaLive AI Homelab ↗ link-out · corrections/opt-out supported) |
| [`public/data/manifest.json`](./public/data/manifest.json) | `https://arknill.com/ark/data/manifest.json` | Schema version, snapshot timestamp, summary counts, file byte sizes & SHA-256 digests |
| [`public/schemas/*.schema.json`](./schemas/catalog.schema.json) | `https://arknill.com/ark/schemas/catalog.schema.json`<br>`https://arknill.com/ark/schemas/taxonomy.schema.json`<br>`https://arknill.com/ark/schemas/arch-atlas.schema.json`<br>`https://arknill.com/ark/schemas/xray.schema.json`<br>`https://arknill.com/ark/schemas/community-benchmarks.schema.json`<br>`https://arknill.com/ark/schemas/llms-db.schema.json`<br>`https://arknill.com/ark/schemas/structure-neighbors.schema.json` | JSON Schema Draft 2020-12 public data contracts |
| [`public/LICENSE.txt`](./LICENSE) | `https://arknill.com/ark/LICENSE.txt` | Verbatim repository `MITNC-1.0` license text |

- **Backward-compatible data mirror**: Legacy GitHub Pages static data URLs (`https://arknill.github.io/open-weight-model-ark-202612/data/*`, `schemas/*`) remain served for existing scripts.
- **`llms-catalog.jsonl` row fields**: `id`, `slug`, `sheet`, `model`, `mod`, `orig_gb`, `prec`, `lic`, `link_url`, optional `released`, `inf` (including inference fields such as `inf.runnable` and `inf.role`).

### Copy-Paste `curl` + `jq` Example

Extract the first 10 runnable models (`inf.runnable == true`) with original weight size `<= 40 GB` as TSV:

```bash
curl -sSL https://arknill.com/ark/data/llms-catalog.jsonl \
  | jq -r 'select(.inf?.runnable? == true and .orig_gb <= 40) | [.id, .sheet, .mod, "\(.orig_gb)GB", .prec, .model, .lic, .link_url] | @tsv' \
  | head -n 10
```

### Copy-Paste 3-Line Python Example (Stdlib Only)

```python
import json, urllib.request
rows = [json.loads(l) for l in urllib.request.urlopen("https://arknill.com/ark/data/llms-catalog.jsonl") if l.strip()]
print([(r["id"], r["slug"], r["model"], r["orig_gb"], r["inf"]["role"], r["link_url"]) for r in rows if r.get("inf", {}).get("runnable") and r["orig_gb"] <= 40][:5])
```

---

## 📊 Original-Weight Summary by Sheet (`Decimal · 1 TB = 1,000 GB`)

```text
Sheet                              Items       Original (GB)     Original (TB)
------------------------------------------------------------------------------
1. General · Frontier MoE · Omni     380        58,593.11 GB          58.59 TB
2. Uncensored · Cyber LLM             51        11,498.82 GB          11.50 TB
3. Adapters · LoRA                    13            18.36 GB           0.02 TB
4. Datasets                           82           529.87 GB           0.53 TB
------------------------------------------------------------------------------
Total                                526        70,640.16 GB          70.64 TB
```

> Note: The decimal total of `70.64 TB` (HDD manufacturer SI convention) equals approximately **`64.25 TiB`** in binary OS units (`1 TiB = 1,024⁴ B`). The web storage basket automatically displays both units. (`2026-12-18` baseline 434 items + 92 items via independent `pipeline/catalog-additions.json` layer)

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
