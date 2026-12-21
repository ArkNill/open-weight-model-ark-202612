/* Global State, Hardware Presets (100% mouse-click, zero hardware probing), and Utilities */
(function () {
  const DATA = window.ARK_DATA || { sheets: [] };
  const TAX = window.ARK_TAXONOMY || {};

  const SHEETS = DATA.sheets || [];
  const ALL_ROWS = SHEETS.flatMap(s => s.rows.map(r => ({ ...r, sheetKey: s.key, sheetLabel: s.label })));
  const ROW_BY_ID = Object.fromEntries(ALL_ROWS.map(r => [r.id, r]));
  const ROW_BY_NAME = Object.fromEntries(ALL_ROWS.map(r => [r.model, r]));
  const LORA_ROWS = (SHEETS.find(s => s.key === "s3")?.rows || []);

  const STORAGE_KEY = "open_weight_ark_sel_v1";
  const THEME_KEY = "open_weight_ark_theme_v1";
  const HW_KEY = "open_weight_ark_hw_v1";
  const WB_KEY = "open_weight_ark_wb_v2";

  const HW_PRESETS = [
    // Tier 1: 데스크톱 · 컨슈머
    { id: "rtx12", grp: "desktop", label: "RTX 3060/4070 12G", sub: "12G · RAM 32G", hw: { plat: "ada", vram: 12, gpus: 1, ram: 32, ctx: 16384, mode: "balanced" } },
    { id: "rtx16", grp: "desktop", label: "RTX 4060 Ti 16G", sub: "16G · RAM 32G", hw: { plat: "ada", vram: 16, gpus: 1, ram: 32, ctx: 32768, mode: "balanced" } },
    { id: "rtx24", grp: "desktop", label: "RTX 3090/4090 24G", sub: "24G · RAM 64G", hw: { plat: "ada", vram: 24, gpus: 1, ram: 64, ctx: 32768, mode: "balanced" } },
    { id: "rtx5090", grp: "desktop", label: "RTX 5090 32G", sub: "Blackwell · RAM 128G", hw: { plat: "blackwell", vram: 32, gpus: 1, ram: 128, ctx: 32768, mode: "balanced" } },
    { id: "dual48", grp: "desktop", label: "2×3090/4090 (48G)", sub: "24G×2 · RAM 128G", hw: { plat: "ampere", vram: 24, gpus: 2, ram: 128, ctx: 32768, mode: "balanced" } },
    { id: "dual64", grp: "desktop", label: "2×5090 (64G)", sub: "Blackwell×2 · RAM 256G", hw: { plat: "blackwell", vram: 32, gpus: 2, ram: 256, ctx: 65536, mode: "balanced" } },
    { id: "quad96", grp: "desktop", label: "4×3090/4090 (96G)", sub: "24G×4 · RAM 256G", hw: { plat: "ampere", vram: 24, gpus: 4, ram: 256, ctx: 65536, mode: "balanced" } },
    { id: "quad5090", grp: "desktop", label: "4×5090 (128G)", sub: "Blackwell×4 · RAM 512G", hw: { plat: "blackwell", vram: 32, gpus: 4, ram: 512, ctx: 65536, mode: "balanced" } },
    // Tier 2: 워크스테이션 · 4·8-way · 풀뱅 서버
    { id: "pro96", grp: "server", label: "RTX PRO 6000 96G", sub: "Blackwell 96G · RAM 256G", hw: { plat: "blackwell", vram: 96, gpus: 1, ram: 256, ctx: 65536, mode: "balanced" } },
    { id: "a100x2", grp: "server", label: "2×A100 80G (160G)", sub: "80G×2 · RAM 512G", hw: { plat: "ampere", vram: 80, gpus: 2, ram: 512, ctx: 65536, mode: "balanced" } },
    { id: "pro96x2", grp: "server", label: "2×PRO 6000 (192G)", sub: "Blackwell×2 · RAM 512G", hw: { plat: "blackwell", vram: 96, gpus: 2, ram: 512, ctx: 65536, mode: "balanced" } },
    { id: "a100x4", grp: "server", label: "4×A100 80G (320G)", sub: "80G×4 · RAM 512G", hw: { plat: "ampere", vram: 80, gpus: 4, ram: 512, ctx: 65536, mode: "balanced" } },
    { id: "a100x4_1t", grp: "server", label: "4×A100 80G + 풀뱅 1TB", sub: "320G VRAM · RAM 1TB", hw: { plat: "ampere", vram: 80, gpus: 4, ram: 1024, ctx: 65536, mode: "balanced" } },
    { id: "pro96x4", grp: "server", label: "4×PRO 6000 (384G)", sub: "Blackwell×4 · 풀뱅 1TB", hw: { plat: "blackwell", vram: 96, gpus: 4, ram: 1024, ctx: 131072, mode: "balanced" } },
    { id: "h100x8", grp: "server", label: "8×A100/H100 (640G)", sub: "80G×8 · 풀뱅 1.5TB", hw: { plat: "ada", vram: 80, gpus: 8, ram: 1536, ctx: 131072, mode: "balanced" } },
    { id: "h200x8", grp: "server", label: "8×H200/B200 (1.1TB+)", sub: "141G×8 · 풀뱅 2TB", hw: { plat: "blackwell", vram: 141, gpus: 8, ram: 2048, ctx: 131072, mode: "balanced" } },
    { id: "epyc_5090", grp: "server", label: "5090 32G + 풀뱅 1TB", sub: "초대형 MoE 오프로드", hw: { plat: "blackwell", vram: 32, gpus: 1, ram: 1024, ctx: 65536, mode: "quality" } },
    { id: "epyc_cpu2t", grp: "server", label: "EPYC 풀뱅 2TB (CPU)", sub: "무GPU 초거대 MoE 서버", hw: { plat: "cpu", vram: 0, gpus: 1, ram: 2048, ctx: 32768, mode: "balanced" } },
    // Tier 3: 통합 메모리 · CPU
    { id: "mac36", grp: "unified", label: "Mac 36G", sub: "Apple 통합 · MLX", hw: { plat: "apple", vram: 36, gpus: 1, ram: 36, ctx: 32768, mode: "balanced" } },
    { id: "mac64", grp: "unified", label: "Mac 64G", sub: "Apple 통합 · MLX", hw: { plat: "apple", vram: 64, gpus: 1, ram: 64, ctx: 32768, mode: "balanced" } },
    { id: "mac128", grp: "unified", label: "Mac 128G", sub: "Apple 통합 · MLX", hw: { plat: "apple", vram: 128, gpus: 1, ram: 128, ctx: 65536, mode: "balanced" } },
    { id: "mac192", grp: "unified", label: "Mac 192G", sub: "Studio 통합 · MLX", hw: { plat: "apple", vram: 192, gpus: 1, ram: 192, ctx: 65536, mode: "balanced" } },
    { id: "mac512", grp: "unified", label: "Mac 512G", sub: "Ultra 통합 · 초대형MoE", hw: { plat: "apple", vram: 512, gpus: 1, ram: 512, ctx: 65536, mode: "balanced" } },
    { id: "strix128", grp: "unified", label: "Strix Halo 128G", sub: "AMD 통합 · Vulkan/ROCm", hw: { plat: "amd_apu", vram: 128, gpus: 1, ram: 128, ctx: 32768, mode: "balanced" } },
    { id: "cpu128", grp: "unified", label: "CPU + RAM 128G", sub: "GPU 없음 · 오프로드", hw: { plat: "cpu", vram: 0, gpus: 1, ram: 128, ctx: 16384, mode: "balanced" } },
  ];

  const PRESET_GROUPS = [
    { id: "desktop", label: "🖥️ 데스크톱·컨슈머" },
    { id: "server", label: "🏢 4·8-way · 풀뱅 서버" },
    { id: "unified", label: "🍎 통합메모리 · CPU" },
  ];

  const PLATFORMS = [
    { id: "blackwell", label: "NVIDIA 50xx / PRO 6000 / B200 (Blackwell)", short: "NVIDIA Blackwell (FP4/FP8)", unified: false, cpuOnly: false },
    { id: "ada", label: "NVIDIA 40xx / H100·H200 (Ada·Hopper)", short: "NVIDIA Ada/Hopper (FP8)", unified: false, cpuOnly: false },
    { id: "ampere", label: "NVIDIA 30xx / A100 (Ampere)", short: "NVIDIA Ampere/A100 (BF16)", unified: false, cpuOnly: false },
    { id: "apple", label: "Apple Silicon (통합 · MLX)", short: "Apple Silicon (MLX)", unified: true, cpuOnly: false },
    { id: "amd_gpu", label: "AMD GPU / MI300X (ROCm·Vulkan)", short: "AMD GPU (ROCm/Vulkan)", unified: false, cpuOnly: false },
    { id: "amd_apu", label: "AMD APU 통합 (Strix Halo)", short: "AMD 통합 APU", unified: true, cpuOnly: false },
    { id: "cpu", label: "CPU + 풀뱅 RAM 전용 (EPYC/Xeon)", short: "CPU + RAM 전용", unified: false, cpuOnly: true },
  ];
  const PLAT_BY_ID = Object.fromEntries(PLATFORMS.map(p => [p.id, p]));

  const VRAM_OPTS = [8, 12, 16, 24, 32, 48, 80, 96, 141, 192];
  const GPU_CNT_OPTS = [1, 2, 4, 8];
  const RAM_OPTS = [16, 32, 36, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048, 3072];
  const CTX_OPTS = [
    { v: 8192, label: "8K (가벼움)" },
    { v: 16384, label: "16K" },
    { v: 32768, label: "32K (표준)" },
    { v: 65536, label: "64K (코딩/장문)" },
    { v: 131072, label: "128K (에이전트)" },
    { v: 262144, label: "256K (대용량)" },
    { v: 524288, label: "512K (워크스테이션)" },
    { v: 1048576, label: "1M (초장문)" },
  ];
  const PROMPT_LEN_OPTS = [
    { v: 512, label: "512" },
    { v: 2048, label: "2K" },
    { v: 8192, label: "8K" },
    { v: 32768, label: "32K" },
    { v: 65536, label: "64K" },
    { v: 131072, label: "128K" },
    { v: 262144, label: "256K" },
  ];
  const MODE_OPTS = [
    { id: "balanced", label: "⚖️ 균형 (권장)" },
    { id: "speed", label: "⚡ 풀VRAM 고속" },
    { id: "quality", label: "🧠 최대 품질·오프로드" },
  ];
  const DOMAIN_OPTS = [
    { id: "all", label: "전체" },
    { id: "general", label: "🧠 범용·VLM·확산" },
    { id: "coding", label: "💻 코딩·에이전트" },
    { id: "uncensored", label: "🔓 무검열·RP" },
    { id: "cyber", label: "🛡️ 보안·Cyber" },
    { id: "rag", label: "🔎 RAG" },
    { id: "ocr", label: "📄 전용 OCR" },
    { id: "gui", label: "🖱️ GUI·CUA" },
    { id: "image", label: "🎨 이미지" },
    { id: "video", label: "🎬 영상" },
    { id: "3d", label: "🧊 3D·비전·월드" },
    { id: "audio", label: "🎙️ 음성·음악" },
    { id: "science", label: "🧬 수학·과학·VLA" },
  ];

  const LLM_ROLES = new Set(["llm_dense", "llm_moe", "llm_dllm", "vlm_ocr", "vlm_gui", "vla_robot", "math_prover"]);
  const MEDIA_ROLES = new Set(["img_dit", "vid_dit", "vid_avatar", "vid_sr", "world_model"]);
  function isLlmRole(role) { return LLM_ROLES.has(role); }
  function isMediaRole(role) { return MEDIA_ROLES.has(role); }

  const DEFAULT_HW = { plat: "ada", vram: 24, gpus: 1, ram: 64, ctx: 32768, mode: "balanced" };
  const DEFAULT_WB_MODEL = (ROW_BY_NAME["Qwen3.8-Flash-Next"] || ROW_BY_NAME["Qwen4-35B-A3B"] || ALL_ROWS[0])?.id || "1_4";

  const state = {
    tab: "summary",
    selected: new Set(),
    search: "",
    mod: "전체",
    cat: "전체",
    prec: "전체",
    fitFilter: "all",
    onlySelected: false,
    sortCol: "no",
    sortDir: "asc",
    targetTb: 30,
    hw: { ...DEFAULT_HW },
    recDomains: new Set(["all"]),
    recFit: "runnable",
    recSort: "rank",
    recSearch: "",
    // Workbench state
    wbModelId: DEFAULT_WB_MODEL,
    wbSubTab: "scenarios", // scenarios | perf | options | blueprint
    wbScenario: "my_rig",  // extreme | sweet | my_rig | optimal
    wbEngine: null,        // override or null (follow scenario)
    wbQuantId: null,       // override or null (follow scenario)
    wbKv: null,            // override or null
    wbSpec: null,          // override or null (follow arch recommended / none)
    wbAttn: "auto",        // attention kernel id
    wbPromptLen: 8192,     // prompt tokens for TTFT/Prefill
    wbActiveStage: 0,      // active SVG stage index in blueprint
    wbCmdIdx: 0,
    // Quick Modal state
    modalId: null,
    modalCmdIdx: 0,
  };

  function initState() {
    try {
      const savedHw = JSON.parse(localStorage.getItem(HW_KEY) || "null");
      if (savedHw && PLAT_BY_ID[savedHw.plat]) state.hw = { ...DEFAULT_HW, ...savedHw };
    } catch {}
    try {
      const savedWb = JSON.parse(localStorage.getItem(WB_KEY) || "null");
      if (savedWb && savedWb.wbModelId && ROW_BY_ID[savedWb.wbModelId]) {
        state.wbModelId = savedWb.wbModelId;
      }
    } catch {}
    const h = (typeof location !== "undefined" ? location.hash : "") || "";
    const mSel = h.match(/sel=([0-9_,]+)/);
    const mWb = h.match(/wb=([0-9_]+)/);
    if (mWb && ROW_BY_ID[mWb[1]]) {
      state.wbModelId = mWb[1];
      state.tab = "workbench";
    }
    if (mSel) {
      mSel[1].split(",").filter(id => ROW_BY_ID[id]).forEach(id => state.selected.add(id));
      saveSelections();
      return;
    }
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      saved.filter(id => ROW_BY_ID[id]).forEach(id => state.selected.add(id));
    } catch {}
  }

  function saveSelections() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...state.selected])); } catch {}
  }
  function saveHw() {
    try { localStorage.setItem(HW_KEY, JSON.stringify(state.hw)); } catch {}
  }
  function saveWb() {
    try { localStorage.setItem(WB_KEY, JSON.stringify({ wbModelId: state.wbModelId })); } catch {}
  }

  function fmtGB(v, isDs) {
    if (v === null || v === undefined || Number.isNaN(v)) return "-";
    if (isDs && v < 1) return v.toFixed(3);
    if (v >= 1000) return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return v.toFixed(2);
  }
  const DECIMAL_TB_TO_TIB = 1e12 / Math.pow(1024, 4);
  const DECIMAL_GB_TO_TIB = 1e9 / Math.pow(1024, 4);
  function fmtTB(gb) { return (gb / 1000).toFixed(2); }
  function fmtTiB(gb) { return (gb * DECIMAL_GB_TO_TIB).toFixed(2); }
  function fmtTbAsTiB(tb) { return (tb * DECIMAL_TB_TO_TIB).toFixed(2); }
  function fmtMem(gb) {
    if (gb >= 1000) return `${(gb / 1024).toFixed(2)} TB`;
    return `${gb.toFixed(1)} GB`;
  }
  function fmtRam(gb) {
    if (gb >= 1024) {
      const tb = gb / 1024;
      return `${Number.isInteger(tb) ? tb : tb.toFixed(1)} TB`;
    }
    return `${gb}G`;
  }
  function fmtCtxK(k) {
    if (!k || k <= 0) return "0K";
    if (k >= 1024) return `${(k / 1024).toFixed(k % 1024 === 0 ? 0 : 1)}M`;
    return `${Math.round(k)}K`;
  }
  function fmtCtx(c) { return fmtCtxK(Math.round(c / 1024)); }
  function fmtNum(v, dec = 1) {
    if (v === null || v === undefined || !Number.isFinite(v)) return "-";
    if (v >= 1000) return Math.round(v).toLocaleString("en-US");
    if (v >= 100) return v.toFixed(0);
    return v.toFixed(dec);
  }
  function fmtSecMs(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return "-";
    if (sec < 1) return `${Math.round(sec * 1000)} ms`;
    if (sec < 60) return `${sec.toFixed(2)} 초`;
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}분 ${s}초`;
  }
  function escHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  }
  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2300);
  }

  function modBadge(m) {
    const cls = m === "텍스트" ? "b-text"
      : m === "멀티모달" ? "b-mm"
      : m === "음성" ? "b-audio"
      : m === "3D/비전" ? "b-3d"
      : m === "과학/바이오" ? "b-sci"
      : "b-img";
    return `<span class="badge ${cls}">${escHtml(m)}</span>`;
  }
  function precBadge(p, grp) {
    const cls = grp === "bf16" ? "b-bf16"
      : grp === "native" ? "b-nat"
      : (grp === "unreleased" || grp === "private" || grp === "compound") ? "b-priv"
      : "b-data";
    return `<span class="badge ${cls}">${escHtml(p)}</span>`;
  }

  function activePresetId(hw) {
    for (const p of HW_PRESETS) {
      const h = p.hw;
      if (h.plat === hw.plat && h.gpus === hw.gpus && h.ram === hw.ram) {
        if (PLAT_BY_ID[hw.plat].unified || PLAT_BY_ID[hw.plat].cpuOnly || h.vram === hw.vram) return p.id;
      }
    }
    return null;
  }

  function getHwBudget(hw) {
    const p = PLAT_BY_ID[hw.plat] || PLAT_BY_ID.ada;
    const isUnified = p.unified;
    const isCpuOnly = p.cpuOnly;
    const ramTotal = hw.ram;
    const vramTotal = isCpuOnly ? 0 : (isUnified ? Math.round(ramTotal * (hw.plat === "apple" ? 0.78 : 0.80)) : hw.vram * hw.gpus);
    const osReserve = isUnified ? Math.max(4, ramTotal * 0.14) : Math.max(4, Math.min(24, ramTotal * 0.08));
    const vramReserve = isCpuOnly ? 0 : (isUnified ? Math.max(3, vramTotal * 0.06) : Math.max(1.2, hw.gpus * 1.1));
    const usableVram = Math.max(0, vramTotal - vramReserve);
    const usableRam = Math.max(0, ramTotal - osReserve);
    const usableTotal = isUnified ? usableVram : (usableVram + usableRam);
    return {
      plat: p,
      isUnified,
      isCpuOnly,
      vramTotal,
      ramTotal,
      usableVram,
      usableRam,
      usableTotal,
      effectiveGpuLabel: isCpuOnly
        ? `CPU + RAM ${fmtRam(ramTotal)}`
        : isUnified
        ? `${p.short} · 통합 ${fmtRam(ramTotal)} (GPU 할당 ~${usableVram.toFixed(0)}G)`
        : `${p.short} · ${hw.gpus > 1 ? hw.gpus + "×" : ""}${hw.vram}G (${vramTotal}G VRAM) + RAM ${fmtRam(ramTotal)}`,
    };
  }

  function getRepoId(row) {
    const t = (row.link_txt || "").trim();
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(t)) return t;
    const m = (row.link_url || "").match(/huggingface\.co\/([^/?#]+\/[^/?#]+)/);
    return m ? m[1] : "<HF_ORG/MODEL_REPO>";
  }

  function getArchFamily(row) {
    const famId = row && row.arch && row.arch.family;
    return (famId && TAX.archFamilies && TAX.archFamilies[famId]) ? TAX.archFamilies[famId] : null;
  }

  function resetWorkbenchOverridesForModel(modelId) {
    state.wbModelId = modelId;
    state.wbScenario = "my_rig";
    state.wbEngine = null;
    state.wbQuantId = null;
    state.wbKv = null;
    state.wbSpec = null;
    state.wbAttn = "auto";
    state.wbActiveStage = 0;
    state.wbCmdIdx = 0;
    const row = ROW_BY_ID[modelId];
    if (row && row.inf && row.inf.max_ctx_k) {
      const cap = row.inf.max_ctx_k * 1024;
      if (state.wbPromptLen > cap) state.wbPromptLen = Math.min(8192, cap);
    }
    saveWb();
  }

  window.ARK_APP = {
    DATA,
    TAX,
    SHEETS,
    ALL_ROWS,
    ROW_BY_ID,
    ROW_BY_NAME,
    LORA_ROWS,
    HW_PRESETS,
    PRESET_GROUPS,
    PLATFORMS,
    PLAT_BY_ID,
    VRAM_OPTS,
    GPU_CNT_OPTS,
    RAM_OPTS,
    CTX_OPTS,
    PROMPT_LEN_OPTS,
    MODE_OPTS,
    DOMAIN_OPTS,
    DEFAULT_HW,
    STORAGE_KEY,
    THEME_KEY,
    HW_KEY,
    state,
    initState,
    saveSelections,
    saveHw,
    saveWb,
    fmtGB,
    fmtTB,
    fmtTiB,
    fmtTbAsTiB,
    fmtMem,
    fmtRam,
    fmtCtxK,
    fmtCtx,
    fmtNum,
    fmtSecMs,
    escHtml,
    showToast,
    modBadge,
    precBadge,
    isLlmRole,
    isMediaRole,
    activePresetId,
    getHwBudget,
    getRepoId,
    getArchFamily,
    resetWorkbenchOverridesForModel,
  };
})();
