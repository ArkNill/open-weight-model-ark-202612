/* Live CLI Command Builder for 13 Inference Engines (Pure TS) */
import { fmtCtx, getHwBudget, getRepoId, isAudioRole, isLlmRole, sanitizeShellComment, sanitizeShellToken } from "./presets";
import type { CatalogRow, CliCommand, PerfResult, TaxonomyV3, WorkbenchConfig } from "./types";

function ggufTagFromQuant(qLabel: string, qId: string): string {
  const s = String(qLabel || qId || "");
  if (qId === "iq1_s" || s.includes("IQ1")) return "IQ1_S";
  if (qId === "iq2_xxs" || s.includes("IQ2_XXS")) return "IQ2_XXS";
  if (qId === "q2" || s.includes("Q2")) return "UD-Q2_K_XL";
  if (qId === "q3" || s.includes("Q3")) return "UD-Q3_K_XL";
  if (qId === "iq4" || s.includes("IQ4")) return "IQ4_XS";
  if (qId === "q4" || s.includes("Q4")) return "UD-Q4_K_XL";
  if (qId === "q5" || s.includes("Q5")) return "Q5_K_M";
  if (qId === "q6" || s.includes("Q6")) return "Q6_K";
  if (qId === "q8" || s.includes("Q8")) return "Q8_0";
  return "UD-Q4_K_XL";
}

export function buildSingleEngineCmd(
  engineId: string,
  row: CatalogRow,
  cfg: WorkbenchConfig,
  perf: PerfResult | null,
  tax: TaxonomyV3,
): string {
  const inf = row.inf;
  const hw = cfg.simHw;
  const budget = getHwBudget(hw);
  const repo = getRepoId(row);
  const slug = sanitizeShellToken(row.slug || row.model, "model");
  const safeModel = sanitizeShellComment(row.model);
  const safeQuantLabel = sanitizeShellComment(cfg.quant.label);
  const ctx = cfg.ctx || 32768;
  const gpus = hw.gpus || 1;
  const kv = cfg.kv || "Q8_0";
  const specId = cfg.specId || "none";
  const attnId = cfg.attnId || "auto";
  const ggufSpec = ggufTagFromQuant(cfg.quant.label, cfg.quant.id);
  const isOffload = Boolean(perf && (perf.ramOffloadGb > 0.2 || perf.ssdSpillGb > 0.2));
  const mmNote = inf.is_vlm ? "\n# ※ VLM 모델: 비전 입력 시 --mmproj <mmproj-BF16.gguf> 추가" : "";
  const arch = cfg.arch;

  if (engineId === "strata") {
    const strataKv = kv === "FP16" ? "fp16" : "int8";
    const specFlag =
      specId === "mtp" ? " --mtp" : specId === "dflash2" || specId === "dspark" ? ` --drafter ${specId}` : "";
    const backendNote =
      hw.plat === "amd_apu" || hw.plat === "amd_gpu"
        ? "# AMD 통합/GPU: Strata AppImage + hip-halo 백엔드 사용"
        : "# CUDA / Vulkan 백엔드 (ExpertCache + CPU Pool Doorbell)";
    return `# Strata — 대형 MoE 소비자 PC 오프로딩 엔진 (${safeQuantLabel} · ${fmtCtx(ctx)})
# 공식 레포: https://github.com/Niko1221/Strata
${backendNote}
# ※ 결정론적 비교·벤치 시 STRATA_PREFILL_CPU_SHARE=0 고정 권장
STRATA_PREFILL_CPU_SHARE=0 \\
strata serve \\
  --model ./${slug}-${ggufSpec}.strata \\
  --ctx-size ${ctx} \\
  --kv ${strataKv}${isOffload ? " \\\n  --pcie-frac auto" : ""}${specFlag} \\
  --port 8080 --host 127.0.0.1`;
  }

  if (engineId === "basalt") {
    const basaltKv = kv === "Q4_0" ? "k8v4" : kv === "FP16" ? "fp16" : kv.toLowerCase();
    const specFlag =
      specId === "dmtp"
        ? " \\\n  --drafter dmtp"
        : specId === "dflash2"
          ? " \\\n  --drafter dflash2"
          : specId === "dspark"
            ? " \\\n  --drafter dspark"
            : specId === "mtp"
              ? " \\\n  --mtp"
              : "";
    const pleFlag =
      arch && (arch.id === "qwen4_engram_moe" || arch.id === "qwen38_flash_next") ? " \\\n  --ple-io direct" : "";
    const resBudget = Math.max(6, Math.floor((budget.usableVram || 24) * 0.86));
    const isQwen4 = arch?.id === "qwen4_engram_moe" || row.model.toLowerCase().includes("qwen4");
    const qwen4KvNote = isQwen4
      ? "\n# ※ Qwen4 계열에서는 --kv q4_0 미허용 → int8 / k8v4 / k8v5 / nvfp4 사용"
      : "";
    return `# Basalt — NVIDIA Blackwell(sm_120) 전용 커널 + ExpertCache (${safeQuantLabel} · ${fmtCtx(ctx)})
# 공식 레포: https://github.com/jesdga95/basalt${qwen4KvNote}
# ※ 배치 병렬 시 RAM 보호를 위해 --ram-reserve-mib 지정 권장
basalt serve \\
  --model ./${slug}.basalt \\
  --ctx-size ${ctx} \\
  --kv ${basaltKv} \\
  --resident-budget-gib ${resBudget} \\
  --ram-reserve-mib 8192${pleFlag}${specFlag} \\
  --port 8080 --host 127.0.0.1`;
  }

  if (engineId === "maya") {
    const tpFlag = gpus > 1 ? ` \\\n  --tp ${gpus}` : "";
    const specFlag = specId === "mtp" ? " \\\n  --mtp" : specId === "dspark" ? " \\\n  --drafter dspark" : "";
    return `# Project Maya — 다중 GPU · EXL3 split128 · CPU/PCIe 듀얼 레인 오프로딩
# 공식 레포: https://github.com/mw00/project-maya
# ※ CPU↔GPU 비트 동일성이 필요하면 LANE_PARITY=1 설정
maya serve \\
  --model ./${slug}-${cfg.quant.id.includes("exl") ? "exl3" : ggufSpec} \\
  --ctx-size ${ctx}${tpFlag}${specFlag} \\
  --kv ${kv === "FP16" ? "fp16" : "q8"} \\
  --port 8080`;
  }

  if (engineId === "infernix") {
    const specFlag =
      specId === "dflash2" || specId === "dspine" ? " \\\n  --draft-model ./drafter-dflash2 --draft-tree-nodes auto" : "";
    const isQwen4 = arch?.id === "qwen4_engram_moe" || row.model.toLowerCase().includes("qwen4");
    const qwen4ReproNote = isQwen4
      ? "\n# ※ Qwen4 계열은 엄격한 prefix 불변성 필요 시 --reproducible 추가 권장"
      : "";
    return `# Infernix — 단일 Blackwell 초고처리량 커널 (Int8 PV8 · Chunked GDN · ReplaySSM)
# 공식 레포: https://github.com/Wallawalla47/Infernix${qwen4ReproNote}
infernix-server \\
  --model ./${slug}.ninfer \\
  --ctx-size ${ctx} \\
  --kv ${kv === "FP16" ? "bf16" : "fp8"} \\
  --reproducible${specFlag} \\
  --port 8080`;
  }

  if (engineId === "tensorfold") {
    const tpFlag = gpus > 1 ? ` \\\n  --tp ${gpus}` : "";
    const specFlag = specId === "dflash2" || specId === "dspine" ? " \\\n  --draft ./drafter-block" : "";
    return `# TensorFold — Zig 네이티브 풀상주/TP · 커널 계약 · 무손실 트리 드래프팅
# 공식 레포: https://github.com/ashhart/TensorFold
tensorfold serve \\
  --model ./${slug} \\
  --ctx-size ${ctx} \\
  --kv ${kv === "FP16" ? "bf16" : "fp8"}${tpFlag}${specFlag} \\
  --port 8080`;
  }

  if (engineId === "colibri") {
    const vkHint =
      hw.plat === "amd_apu" || hw.plat === "amd_gpu"
        ? "# AMD 통합메모리(Linux)에서는 Vulkan GTT 경로 권장\nCOLI_VK_TIER_SYNC=1 COLI_VK_TIER_BALANCE=0 \\\n"
        : "";
    return `# Colibri — Vulkan GTT / O_DIRECT NVMe 극한 절약형 MoE 스트리밍
# 공식 레포: https://github.com/JustVugg/colibri
${vkHint}colibri-server \\
  -m ./${slug}-${ggufSpec}.gguf \\
  --ctx-size ${ctx} \\
  --direct-io \\
  --port 8080`;
  }

  if (engineId === "ik_llama") {
    const kvFlags = kv === "FP16" ? "" : ` \\\n  -ctk ${kv.toLowerCase()} -ctv ${kv.toLowerCase()}`;
    const moeOffload = isOffload && inf.is_moe ? ` \\\n  -ot ".ffn_.*_exps.=CPU"` : "";
    const specFlag = specId === "mtp" ? ` \\\n  --spec-type draft-mtp --spec-draft-n-max ${isOffload ? 1 : 2}` : "";
    return `# ik_llama.cpp — 초대형 MoE 하이브리드 & 초저비트(IQ1/IQ2/IQ3) 최적화
# 공식 레포: https://github.com/ikawrakow/ik_llama.cpp
ik_llama-server \\
  -m ./${slug}-${ggufSpec}.gguf \\
  -c ${ctx} -ngl ${budget.isCpuOnly ? 0 : 99} -fa${kvFlags}${moeOffload}${specFlag} \\
  --threads $(nproc) --port 8080 --host 127.0.0.1${mmNote}`;
  }

  if (engineId === "llamacpp") {
    const kvFlags = kv === "FP16" ? "" : ` \\\n  --cache-type-k ${kv.toLowerCase()} --cache-type-v ${kv.toLowerCase()}`;
    const moeOffload = isOffload && inf.is_moe ? ` \\\n  -ot ".ffn_.*_exps.=CPU"` : "";
    const ngl = budget.isCpuOnly ? "0" : isOffload && !inf.is_moe ? "32" : "99";
    const splitFlag = !budget.isUnified && !budget.isCpuOnly && gpus > 1 ? " \\\n  --split-mode layer" : "";
    const umaClusterNote =
      hw.plat === "nvidia_uma" && gpus > 1
        ? `\n# ※ ${gpus}× DGX Spark 클러스터(최대 8노드): ConnectX-7 RDMA 환경에서 llama.cpp RPC 백엔드(--rpc <peer>:50052) 활용 가능`
        : hw.plat === "apple" && gpus > 1
          ? `\n# ※ ${gpus}× Mac Thunderbolt 5 클러스터(최대 4노드): llama.cpp RPC 백엔드(--rpc <peer>:50052) 또는 MLX JACCL 분산 권장`
          : "";
    let specFlag = "";
    if (specId === "mtp") specFlag = ` \\\n  --spec-type draft-mtp --spec-draft-n-max ${isOffload ? 1 : 2}`;
    else if (specId === "dflash2") specFlag = " \\\n  --spec-type draft-dflash2 -md ./drafter-dflash2.gguf";
    else if (specId === "dspark") specFlag = " \\\n  --spec-type draft-dspark -md ./drafter-dspark.gguf";
    else if (specId === "lilicorr") specFlag = " \\\n  --spec-type draft-lilicorr -md ./drafter-lilicorr.gguf";
    else if (specId === "eagle3") specFlag = " \\\n  -md ./small-draft-Q4_K_M.gguf --draft-max 6";
    else if (specId === "ngram") specFlag = " \\\n  --spec-type ngram-simple --draft-max 8";
    return `# llama.cpp OpenAI 호환 서버 (${cfg.quant.label} · ${fmtCtx(ctx)} · Spec: ${tax.specDecoders[specId]?.short || "OFF"})
# 공식 레포: https://github.com/ggml-org/llama.cpp${umaClusterNote}
llama-server \\
  -m ./${slug}-${ggufSpec}.gguf \\
  --ctx-size ${ctx} \\
  -ngl ${ngl} -fa on${kvFlags}${moeOffload}${splitFlag}${specFlag} \\
  --port 8080 --host 127.0.0.1${mmNote}`;
  }

  if (engineId === "vllm") {
    const qFlag =
      cfg.quant.fmt === "nvfp4" || cfg.quant.fmt === "nvfp4_only"
        ? " \\\n  --quantization modelopt_fp4"
        : cfg.quant.fmt === "fp8"
          ? " \\\n  --quantization fp8"
          : cfg.quant.fmt === "awq"
            ? " \\\n  --quantization awq_marlin"
            : "";
    const kvFlag = kv === "FP8" ? " \\\n  --kv-cache-dtype fp8" : "";
    const isNvUma = hw.plat === "nvidia_uma";
    const isWinSpark = Boolean(hw.profile && hw.profile.startsWith("rtx_spark"));
    const gpuMemUtil = isNvUma ? "0.85" : "0.90";
    const tpFlag = (!budget.isUnified || isNvUma) && !budget.isCpuOnly && gpus > 1 ? ` \\\n  --tensor-parallel-size ${gpus}` : "";
    const epFlag =
      (!budget.isUnified || isNvUma) && !budget.isCpuOnly && gpus >= 4 && inf.is_moe ? " \\\n  --enable-expert-parallel" : "";
    const umaNote = isNvUma
      ? isWinSpark
        ? "\n# ※ RTX Spark (Windows on ARM): vLLM은 WSL2 CUDA / NGC 컨테이너 환경 권장 (UMA OOM 방지용 0.85 상한)"
        : gpus >= 4
          ? `\n# ※ ${gpus}× DGX Spark 클러스터(최대 8노드): ConnectX-7 200Gb/s 스위치 + Ray/NCCL 분산 실행 (노드별 0.85 상한)`
          : gpus > 1
            ? "\n# ※ 2× DGX Spark 클러스터: ConnectX-7 200Gb/s DAC(RoCEv2) + Ray/NCCL 분산 실행 권장 (노드별 0.85 상한)"
            : "\n# ※ Blackwell UMA (GB10 sm_121 / Thor): 통합메모리 OS 보호를 위해 --gpu-memory-utilization 0.85 권장"
      : "";
    const attnEnv =
      attnId === "flashinfer"
        ? "VLLM_ATTENTION_BACKEND=FLASHINFER \\\n"
        : attnId === "flashmla"
          ? "VLLM_ATTENTION_BACKEND=FLASHMLA \\\n"
          : attnId === "fa3" || attnId === "fa4"
            ? "VLLM_ATTENTION_BACKEND=FLASH_ATTN \\\n"
            : "";
    let specFlag = "";
    if (specId === "mtp") specFlag = ` \\\n  --speculative-config '{"method":"mtp","num_speculative_tokens":2}'`;
    else if (specId === "dflash2" || specId === "dspine")
      specFlag = ` \\\n  --speculative-config '{"method":"dflash","model":"<DFLASH_OR_DSPINE_REPO>","num_speculative_tokens":15}'`;
    else if (specId === "dspark")
      specFlag = ` \\\n  --speculative-config '{"method":"dspark","model":"<DSPARK_REPO>","num_speculative_tokens":8}'`;
    else if (specId === "eagle3")
      specFlag = ` \\\n  --speculative-config '{"method":"eagle3","model":"<EAGLE3_REPO>","num_speculative_tokens":5}'`;
    else if (specId === "ngram")
      specFlag = ` \\\n  --speculative-config '{"method":"ngram","prompt_lookup_max":4,"num_speculative_tokens":5}'`;
    return `# vLLM 프로덕션 OpenAI API 서버 (${cfg.quant.label} · ${fmtCtx(ctx)})
# 공식 문서: https://docs.vllm.ai/${umaNote}
${attnEnv}vllm serve ${repo} \\
  --max-model-len ${ctx}${qFlag}${kvFlag}${tpFlag}${epFlag}${specFlag} \\
  --gpu-memory-utilization ${gpuMemUtil} \\
  --port 8000`;
  }

  if (engineId === "sglang") {
    const qFlag =
      cfg.quant.fmt === "nvfp4" || cfg.quant.fmt === "nvfp4_only"
        ? " \\\n  --quantization modelopt_fp4"
        : cfg.quant.fmt === "fp8"
          ? " \\\n  --quantization fp8"
          : cfg.quant.fmt === "awq"
            ? " \\\n  --quantization awq_marlin"
            : "";
    const kvFlag = kv === "FP8" ? " \\\n  --kv-cache-dtype fp8_e5m2" : "";
    const umaMemFlag = hw.plat === "nvidia_uma" ? " \\\n  --mem-fraction-static 0.82" : "";
    const tpFlag = gpus > 1 ? ` \\\n  --tp ${gpus}` : "";
    const epFlag = (!budget.isUnified || hw.plat === "nvidia_uma") && gpus >= 4 && inf.is_moe ? ` \\\n  --ep-size ${gpus}` : "";
    const attnFlag =
      attnId === "flashmla"
        ? " \\\n  --attention-backend flashmla"
        : attnId === "fa3" || attnId === "fa4"
          ? " \\\n  --attention-backend fa3"
          : attnId === "flashinfer"
            ? " \\\n  --attention-backend flashinfer"
            : "";
    const specFlag =
      specId === "mtp"
        ? " \\\n  --speculative-algorithm NEXTN --speculative-num-steps 2"
        : specId === "eagle3"
          ? " \\\n  --speculative-algorithm EAGLE3 --speculative-draft-model-path <EAGLE3_REPO>"
          : "";
    return `# SGLang RadixAttention 고처리량 서버 (${cfg.quant.label} · ${fmtCtx(ctx)})
# 공식 문서: https://docs.sglang.ai/
python3 -m sglang.launch_server \\
  --model-path ${repo} \\
  --context-length ${ctx}${qFlag}${kvFlag}${umaMemFlag}${tpFlag}${epFlag}${attnFlag}${specFlag} \\
  --port 30000 --host 127.0.0.1`;
  }

  if (engineId === "exl3") {
    const bpwTxt = cfg.quant.bpw ? `${cfg.quant.bpw.toFixed(1)}bpw` : "4.5bpw";
    return `# TabbyAPI (ExLlamaV3 · 16×16 트렐리스 ${bpwTxt})
# 공식 레포: https://github.com/turboderp-org/exllamav3
# config.yml 설정:
model:
  model_name: ${slug}-exl3-${bpwTxt}
  max_seq_len: ${ctx}
  cache_mode: ${kv === "FP16" ? "FP16" : kv === "Q4_0" ? "Q4" : "Q8"}
  autosplit: ${gpus > 1 ? "true" : "false"}`;
  }

  if (engineId === "mlx") {
    const bits = cfg.quant.bpw >= 7 ? "8bit" : cfg.quant.bpw >= 5.5 ? "6bit" : cfg.quant.bpw >= 3.5 ? "4bit" : "3bit";
    if (gpus > 1) {
      return `# Apple Silicon MLX 분산 클러스터 (${gpus}× Mac Thunderbolt 5 RDMA · ${cfg.quant.label})
# 공식 레포: https://github.com/ml-explore/mlx-lm
# ※ 최대 4노드 Thunderbolt 5 풀메시 + macOS Recovery에서 rdma_ctl enable 후 JACCL 백엔드 사용
mlx.launch \\
  --backend jaccl \\
  --hostfile ./tb5-hosts-${gpus}nodes.json \\
  -- ${inf.is_vlm ? "mlx_vlm.server" : "mlx_lm.server"} \\
  --model mlx-community/${slug}-${bits} \\
  --host 127.0.0.1 --port 8080`;
    }
    return `# Apple Silicon MLX 서버 (${cfg.quant.label})
# 공식 레포: https://github.com/ml-explore/mlx-lm
${inf.is_vlm ? "mlx_vlm.server" : "mlx_lm.server"} \\
  --model mlx-community/${slug}-${bits} \\
  --port 8080`;
  }

  if (engineId === "comfyui") {
    const isVid = inf.role === "vid_dit" || inf.role === "vid_avatar" || inf.role === "world_model";
    const vFlag =
      cfg.scenario.offloadMode === "hybrid" ? "--lowvram" : (budget.vramTotal || 24) >= 32 ? "--highvram" : "--normalvram";
    const attnFlag = attnId === "sage_attn" || attnId === "radial_sparse" ? " --use-sage-attention" : "";
    return `# ComfyUI 권장 실행 설정 (${safeModel} · ${safeQuantLabel})
# 공식 레포: https://github.com/comfyanonymous/ComfyUI
# HF 원본 레포: https://huggingface.co/${repo}
python main.py ${vFlag}${attnFlag} --listen 127.0.0.1 --port 8188

# 워크플로우 핵심 노드 팁:
# - DiT 로더: ${cfg.quant.label.includes("GGUF") ? "UnetLoaderGGUF (ComfyUI-GGUF)" : cfg.quant.label.includes("FP8") ? "UNETLoader (weight_dtype: fp8_e4m3fn)" : "UNETLoader (bf16 / nvfp4)"}
${(inf.te_gb || 0) > 0 ? "# - 텍스트 인코더: CPU/RAM 순차 오프로드 또는 GGUF Q4~Q8 로더 사용" : "# - 단일 통합 파이프라인 로드"}
${cfg.scenario.offloadMode === "hybrid" && isVid ? "# - 극한 메모리 절약: BlockSwap(15~20 blocks) + Tiled 3D VAE + TeaCache + 4~8스텝 Distill LoRA" : isVid ? "# - 고속 가속: SageAttention / Radial Sparse + TeaCache + 가속 LoRA(3번 탭)" : "# - Tiled VAE 활성화로 고해상도 OOM 방지"}`;
  }

  return `# ${safeModel} 로컬 실행
huggingface-cli download ${repo} --local-dir ./models/${slug}`;
}

export function buildWorkbenchCommands(
  row: CatalogRow,
  cfg: WorkbenchConfig,
  perf: PerfResult | null,
  tax: TaxonomyV3,
): CliCommand[] {
  const inf = row.inf;
  const cmds: CliCommand[] = [];
  const primaryEng = cfg.engineId;
  const engName = tax.engines[primaryEng]?.name || primaryEng;
  const hfHint =
    cfg.quantHf && !cfg.quantHf.isDirect ? `# 🔎 ${cfg.quant.label} 파생본 HF 검색: ${cfg.quantHf.url}\n` : "";

  cmds.push({
    id: primaryEng,
    engineId: primaryEng,
    kind: "cli",
    name: `선택 엔진: ${engName}`,
    code: hfHint + buildSingleEngineCmd(primaryEng, row, cfg, perf, tax),
  });

  if (isLlmRole(inf.role)) {
    const compat =
      cfg.quantCompatEngines.length > 0
        ? cfg.quantCompatEngines
        : cfg.arch?.customEngines || ["llamacpp", "vllm"];
    for (const eid of compat) {
      if (eid === primaryEng || cmds.length >= 4) continue;
      const e = tax.engines[eid];
      if (!e) continue;
      cmds.push({
        id: eid,
        engineId: eid,
        kind: "cli",
        name: `호환 대안: ${e.name}`,
        code: hfHint + buildSingleEngineCmd(eid, row, cfg, perf, tax),
      });
    }
  } else if (inf.role === "rag_embed" || inf.role === "rag_rerank") {
    const repo = getRepoId(row);
    const isRr = inf.role === "rag_rerank";
    cmds[0] = {
      id: "tei",
      engineId: "vllm",
      kind: "cli",
      name: "1순위: TEI / vLLM",
      code: `# Hugging Face Text Embeddings Inference (TEI) 또는 vLLM\ntext-embeddings-router --model-id ${repo} --port 8081 --dtype float16\n\n# 또는 vLLM\nvllm serve ${repo} --task ${isRr ? "score" : "embed"} --port 8081`,
    };
  } else if (isAudioRole(inf.role) && inf.role !== "audio_omni") {
    const repo = getRepoId(row);
    const slug = sanitizeShellToken(row.slug || row.model, "model");
    const safeModel = sanitizeShellComment(row.model);
    const roleHint =
      inf.role === "audio_asr"
        ? "음성 인식(ASR · faster-whisper / transformers pipeline)"
        : inf.role === "audio_tts" || inf.role === "audio_vc"
          ? "음성 합성(TTS/VC · 공식 Python 추론 스크립트)"
          : inf.role === "audio_music" || inf.role === "audio_sfx"
            ? "음악·효과음 생성(Diffusers / 공식 Audio CLI)"
            : "음성 대화(S2S · 공식 Python 서버)";
    cmds[0] = {
      id: "audio_hf",
      kind: "download",
      name: `1순위: Python / Audio (${inf.role.replace("audio_", "").toUpperCase()})`,
      code: `# ${safeModel} — ${roleHint}\nhuggingface-cli download ${repo} --local-dir ./models/${slug}\n# 모델별 공식 실행 파이프라인 참조: https://huggingface.co/${repo}`,
    };
  } else if (inf.role === "gen_3d" || inf.role === "vision_geo" || inf.role === "bio_science") {
    const repo = getRepoId(row);
    const slug = sanitizeShellToken(row.slug || row.model, "model");
    const safeModel = sanitizeShellComment(row.model);
    cmds[0] = {
      id: "python_hf",
      kind: "download",
      name:
        inf.role === "gen_3d"
          ? "1순위: Python / Diffusers 3D"
          : inf.role === "bio_science"
            ? "1순위: Python / Bio CLI"
            : "1순위: PyTorch / Transformers",
      code: `# ${safeModel} 공식 HF 체크포인트 다운로드 & 실행\nhuggingface-cli download ${repo} --local-dir ./models/${slug}\n# 상세 파이프라인은 모델 카드 참조: https://huggingface.co/${repo}`,
    };
  }
  return cmds;
}
