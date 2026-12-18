/* Dedicated 4-Panel Model Workbench View:
   1. Scenarios (Extreme Squeeze -> Sweet -> My Rig -> Optimal) & Custom Engines
   2. Roofline Performance Simulator (Prefill, Decode, TTFT, TPOT, Memory Breakdown)
   3. Speculative Decoding & Attention Backend Options + Live CLI Builder
   4. SVG Architecture Blueprint & Verified Official Docs Links
*/
(function () {
  const APP = window.ARK_APP;
  const {
    TAX, ALL_ROWS, ROW_BY_ID, ROW_BY_NAME, HW_PRESETS, PROMPT_LEN_OPTS, CTX_OPTS,
    state, getHwBudget, getArchFamily, resolveWorkbenchConfig, buildQuantMatrix, estimatePerformance,
    buildWorkbenchCommands, renderArchBlueprintSvg,
    escHtml, fmtGB, fmtMem, fmtRam, fmtCtx, fmtCtxK, fmtNum, fmtSecMs, modBadge, precBadge,
    activePresetId, isLlmRole,
  } = APP;

  const FEATURED_WB_MODELS = [
    "Mistral 5 Flash (NemoChonk-Flash)",
    "Amazon Ergo (1.1T-A55B)",
    "Google DiffusionGemma 26B-A4B",
    "Qwen3.8-Flash-Next",
    "Qwen4-35B-A3B",
    "DeepSeek-V4.1-Flash-1214",
    "GLM-5.3",
    "Inkling-2-Mini",
    "Meta Muse-Glimmer-30B",
    "DeepSeek-OCR-2",
    "XLang OpenCUA-32B",
    "Microsoft TRELLIS.2-4B",
    "NVIDIA Cosmos3-Super (64B)",
    "DeepSeek-Math-V2",
    "Wan 2.2 I2V 14B",
  ];

  function renderWorkbench() {
    const runnableRows = ALL_ROWS.filter(r => r.inf && r.inf.runnable);
    let row = ROW_BY_ID[state.wbModelId];
    if (!row || !row.inf || !row.inf.runnable) {
      row = runnableRows[0];
      state.wbModelId = row.id;
    }

    const cfg = resolveWorkbenchConfig(row, state.hw, state);
    if (!cfg) return `<div class="empty">분석 가능한 모델을 선택해 주세요.</div>`;

    const perf = estimatePerformance(row, cfg);
    const arch = cfg.arch;
    const budget = getHwBudget(state.hw);
    const curPid = activePresetId(state.hw);
    const isSel = state.selected.has(row.id);

    // Group runnable models for clean optgroup dropdown
    const groups = {};
    runnableRows.forEach(r => {
      const g = `${r.sheetKey === "s2" ? "2. " : "1. "}${r.cat}`;
      (groups[g] = groups[g] || []).push(r);
    });
    const optGroupsHtml = Object.entries(groups).map(([g, list]) => `
      <optgroup label="${escHtml(g)}">
        ${list.map(r => `<option value="${r.id}" ${r.id === row.id ? "selected" : ""}>${escHtml(r.model)} (${fmtGB(r.orig_gb)} GB${r.inf.is_moe ? ` · ${r.inf.params_b}B-A${r.inf.active_b}B` : ""})</option>`).join("")}
      </optgroup>
    `).join("");

    const quickPillsHtml = FEATURED_WB_MODELS
      .map(n => ROW_BY_NAME[n])
      .filter(Boolean)
      .map(r => `<button class="chip ${r.id === row.id ? "active" : ""}" data-wb-pick="${r.id}">${escHtml(r.model.replace(" Instruct", "").replace(" (+M3.1-Flash)", ""))}</button>`)
      .join("");

    const presetOptionsHtml = HW_PRESETS.map(p => `<option value="${p.id}" ${p.id === curPid ? "selected" : ""}>${escHtml(p.label)} (${escHtml(p.sub)})</option>`).join("");

    // Compact live perf ribbon visible across ALL subtabs so every click gives instant feedback!
    const qBadge = cfg.quantQuality ? `<span class="badge ${cfg.quantQuality.cls}">${escHtml(cfg.quantQuality.badge)}</span>` : "";
    const perfRibbonHtml = perf.kind === "llm" ? `
      <div class="hw-summary-strip" style="margin-top:8px;padding-top:8px;">
        <span class="badge b-ok">⚡ Decode ${fmtNum(perf.decodeTps)} tok/s</span>
        <span class="badge b-nat">🚀 Prefill ${fmtNum(perf.prefillTps, 0)} tok/s</span>
        <span class="badge b-warn">⏱️ TTFT ${fmtSecMs(perf.ttftSec)} (${fmtCtx(perf.promptLen)} 입력)</span>
        <span class="badge b-custom">⚙️ ${escHtml(cfg.engine.name)} · ${escHtml(cfg.quant.label)}</span>
        ${qBadge}
        <span class="badge ${perf.bottleneck.cls}">${escHtml(perf.bottleneck.label)}</span>
      </div>
    ` : perf.kind === "media" ? `
      <div class="hw-summary-strip" style="margin-top:8px;padding-top:8px;">
        <span class="badge b-ok">⏱️ 예상 생성 ${fmtSecMs(perf.totalSec)} (${perf.steps}스텝)</span>
        <span class="badge b-nat">⚙️ ${escHtml(cfg.engine.name)} · ${escHtml(cfg.quant.label)}</span>
        ${qBadge}
        <span class="badge ${perf.bottleneck.cls}">${escHtml(perf.bottleneck.label)}</span>
      </div>
    ` : `
      <div class="hw-summary-strip" style="margin-top:8px;padding-top:8px;">
        <span class="badge b-ok">${perf.kind === "rag" ? `⚡ ${fmtNum(perf.docsPerSec, 0)} 청크/초` : `🎙️ RTF ${perf.rtf.toFixed(2)}×`}</span>
        <span class="badge b-nat">⚙️ ${escHtml(cfg.engine.name)} · ${escHtml(cfg.quant.label)}</span>
        ${qBadge}
      </div>
    `;

    // Build active subtab content
    let subHtml = "";
    if (state.wbSubTab === "scenarios") subHtml = renderSubScenarios(row, cfg, perf);
    else if (state.wbSubTab === "quants") subHtml = renderSubQuants(row, cfg, perf);
    else if (state.wbSubTab === "perf") subHtml = renderSubPerf(row, cfg, perf);
    else if (state.wbSubTab === "options") subHtml = renderSubOptions(row, cfg, perf);
    else subHtml = renderSubBlueprint(row, cfg, arch);

    const subTabs = [
      { id: "scenarios", label: "① 시나리오 (최저~최상 · 엔진)" },
      { id: "quants", label: `② 양자화별 전체 비교 (${cfg.allCands.length}종)` },
      { id: "perf", label: "③ 예상 퍼포먼스 (Prefill·Decode·TTFT)" },
      { id: "options", label: "④ 투기적 디코딩 · 어텐션 & CLI" },
      { id: "blueprint", label: "⑤ 아키텍처 설계도 & 공식 문서" },
    ];

    return `
      <section class="wb-header-card">
        <div class="wb-picker-row">
          <div class="wb-picker-left">
            <label for="wbModelSelect" style="font-weight:800;font-size:.86rem;">🔬 분석 모델</label>
            <select id="wbModelSelect" class="wb-select">${optGroupsHtml}</select>
            ${modBadge(row.mod)}
            ${precBadge(row.prec, row.p_grp)}
            ${arch ? `<span class="badge b-custom">${escHtml(arch.attentionBadge)}</span>` : ""}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button class="btn ${isSel ? "btn-outline" : "btn-accent"} btn-sm" id="btnWbToggleSel">${isSel ? "✅ 장바구니 담김" : "+ 장바구니 담기"}</button>
            <a class="btn btn-outline btn-sm" href="${escHtml(row.link_url)}" target="_blank" rel="noopener">HF 원문 ↗</a>
          </div>
        </div>

        <div class="wb-quick-pills">
          <span class="tiny-meta" style="font-weight:800;">주요 모델 빠른 전환:</span>
          ${quickPillsHtml}
        </div>

        <div class="wb-rig-bar">
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
            <strong>🖥️ 내 PC 기준:</strong>
            <select id="wbPresetQuick" class="wb-select" style="min-width:210px;padding:5px 8px;font-size:.79rem;">
              <option value="">커스텀 (${escHtml(budget.effectiveGpuLabel)})</option>
              ${presetOptionsHtml}
            </select>
            <button class="btn btn-outline btn-xs" id="btnGoHwSetup">세부 스펙 수정 →</button>
          </div>
          <span class="tiny-meta">원본 <strong>${fmtGB(row.orig_gb)} GB</strong> · 파라미터 ${row.inf.is_moe ? `<strong>${row.inf.params_b}B (활성 ${row.inf.active_b}B)</strong>` : `<strong>${row.inf.params_b}B</strong>`} · 최대 문맥 <strong>${row.inf.max_ctx_k ? fmtCtxK(row.inf.max_ctx_k) : "-"}</strong></span>
        </div>

        ${perfRibbonHtml}
      </section>

      <nav class="wb-subnav" aria-label="워크벤치 세부 패널">
        ${subTabs.map(t => `<button class="wb-subbtn ${state.wbSubTab === t.id ? "active" : ""}" data-wb-sub="${t.id}">${t.label}</button>`).join("")}
      </nav>

      ${subHtml}
    `;
  }

  /* Sub-panel 1: 4 Scenarios (Extreme Squeeze -> Sweet -> My Rig -> Optimal) + Custom Engines */
  function renderSubScenarios(row, cfg, perf) {
    const inf = row.inf;
    const arch = cfg.arch;
    const isLlm = isLlmRole(inf.role);

    const cardsHtml = cfg.scenarios.map(sc => {
      const active = sc.id === cfg.scenario.id;
      const engName = TAX.engines[sc.engineId]?.name || sc.engineId;
      // Preview expected decode speed for each scenario card!
      const tmpCfg = resolveWorkbenchConfig(row, state.hw, {
        wbScenario: sc.id, wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: "auto", wbPromptLen: state.wbPromptLen,
      });
      const tmpPerf = tmpCfg ? estimatePerformance(row, tmpCfg) : null;
      const speedBadge = tmpPerf && tmpPerf.kind === "llm"
        ? `⚡ ~${fmtNum(tmpPerf.decodeTps)} tok/s · TTFT ${fmtSecMs(tmpPerf.ttftSec)}`
        : tmpPerf && tmpPerf.kind === "media"
        ? `⏱️ ~${fmtSecMs(tmpPerf.totalSec)} (${tmpPerf.steps}스텝)`
        : "";
      return `
        <div class="sc-card ${sc.css} ${active ? "active" : ""}" data-wb-sc="${sc.id}">
          <div class="sc-top">
            <div class="sc-title">${sc.icon} ${escHtml(sc.title)}</div>
            <span class="sc-tag ${sc.tagCls}">${escHtml(sc.tag)}</span>
          </div>
          <div class="sc-spec-line">
            <span class="sc-pill">엔진: ${escHtml(engName)}</span>
            <span class="sc-pill">${escHtml(sc.quantLabel)}</span>
            <span class="sc-pill">가중치 ~${fmtMem(sc.wGb)}</span>
          </div>
          <div class="sc-spec-line">
            <span class="sc-pill">VRAM ${sc.vramReq > 0 ? sc.vramReq.toFixed(0) + "G" : "CPU"}</span>
            <span class="sc-pill">RAM ${fmtRam(Math.max(16, Math.round(sc.ramReq || 32)))}</span>
            ${sc.nvmeSpillGb > 0 ? `<span class="sc-pill" style="color:var(--danger);">NVMe +${sc.nvmeSpillGb.toFixed(0)}G</span>` : ""}
            ${sc.ctx > 0 ? `<span class="sc-pill">문맥 ${fmtCtx(sc.ctx)} · KV ${escHtml(sc.kv)}</span>` : ""}
          </div>
          ${speedBadge ? `<div style="font-size:.78rem;font-weight:800;color:var(--primary-2);">${speedBadge}</div>` : ""}
          <p class="sc-desc">${escHtml(sc.desc)}</p>
          ${sc.warn ? `<div class="sc-warn">${escHtml(sc.warn)}</div>` : ""}
        </div>
      `;
    }).join("");

    // What-If Manual Override Tuning Bar
    const supportedEngineIds = (arch && arch.customEngines && arch.customEngines.length)
      ? arch.customEngines
      : Object.keys(TAX.engines || {});
    const allEngineObjs = supportedEngineIds.map(id => TAX.engines[id]).filter(Boolean);

    const quantOptionsHtml = isLlm
      ? cfg.allCands.map(c => `<option value="${c.id}" ${c.id === cfg.quant.id ? "selected" : ""}>${escHtml(c.label)} (~${fmtMem(c.wGb)} · ${c.bpw}bpw)</option>`).join("")
      : `<option value="${escHtml(cfg.quant.id)}" selected>${escHtml(cfg.quant.label)} (~${fmtMem(cfg.quant.wGb)})</option>`;

    const kvOpts = (cfg.engine && cfg.engine.kvTypes) ? cfg.engine.kvTypes : ["FP16", "FP8", "Q8_0", "Q4_0"];
    const kvOptionsHtml = kvOpts.map(k => `<option value="${k}" ${k === cfg.kv ? "selected" : ""}>${k}</option>`).join("");

    const engCardsHtml = allEngineObjs.map(e => {
      const platOk = e.platforms.includes(cfg.simHw.plat);
      const isAct = e.id === cfg.engineId;
      return `
        <div class="eng-card ${isAct ? "active" : ""} ${platOk ? "" : "plat-mismatch"}" data-wb-eng="${e.id}">
          <div class="opt-top">
            <span class="opt-title">${escHtml(e.name)}</span>
            <span class="badge ${e.group === "custom_moe" ? "b-custom" : e.group === "gguf" ? "b-nat" : "b-bf16"}">${escHtml(e.groupLabel)}</span>
          </div>
          <p class="opt-desc">${escHtml(e.tagline)}</p>
          <div class="opt-meta">
            <span>최저 ~${e.minBpw}bpw</span>
            <span>· ${e.expertCache ? "ExpertCache" : (e.supportsOffload ? "RAM 오프로드" : "풀VRAM/TP")}</span>
            ${e.supportsNvme ? "<span>· NVMe</span>" : ""}
            ${platOk ? "" : `<span style="color:var(--danger);">· 현재 플랫폼 비권장</span>`}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:4px;">
            <span class="tiny-meta">${isAct ? "✅ 현재 선택됨" : "클릭해 시뮬레이션 적용"}</span>
            <a href="${escHtml(e.url)}" target="_blank" rel="noopener" class="tiny-meta" onclick="event.stopPropagation()">공식 레포 ↗</a>
          </div>
        </div>
      `;
    }).join("");

    return `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <div>
            <h2 style="margin:0;">🎯 모델별 4단계 구동 시나리오 (똥꼬쇼 최저 컷 ↔ 내 PC 맞춤 ↔ 최상 컨디션)</h2>
            <div class="tiny-meta">카드를 클릭하면 해당 시나리오 기준으로 예상 퍼포먼스(②)·옵션/커맨드(③)가 즉시 전환됩니다. 현재 시뮬레이션 대상: <strong>${escHtml(cfg.simLabel)}</strong></div>
          </div>
          <button class="btn btn-outline btn-xs" id="btnResetWbOverrides">시나리오 기본값 복원</button>
        </div>
        <div class="scenario-grid">${cardsHtml}</div>
      </div>

      <div class="tune-panel">
        <h3 style="margin:0 0 8px;">🎚️ 자유 시나리오 튜닝 (What-If 조합 실험)</h3>
        <div class="tune-grid">
          <div class="tune-field">
            <label for="wbSelEngine">추론 엔진</label>
            <select id="wbSelEngine">
              ${allEngineObjs.map(e => `<option value="${e.id}" ${e.id === cfg.engineId ? "selected" : ""}>${escHtml(e.name)} (${escHtml(e.groupLabel)})</option>`).join("")}
            </select>
          </div>
          <div class="tune-field">
            <label for="wbSelQuant">양자화 · 비트폭 (bpw)</label>
            <select id="wbSelQuant">${quantOptionsHtml}</select>
          </div>
          ${isLlm ? `
          <div class="tune-field">
            <label for="wbSelKv">KV 캐시 정밀도</label>
            <select id="wbSelKv">${kvOptionsHtml}</select>
          </div>
          <div class="tune-field">
            <label for="wbSelPrompt">TTFT 측정 프롬프트 길이</label>
            <select id="wbSelPrompt">
              ${PROMPT_LEN_OPTS.map(o => `<option value="${o.v}" ${o.v === cfg.promptLen ? "selected" : ""}>${o.label} 토큰</option>`).join("")}
            </select>
          </div>
          ` : ""}
        </div>
      </div>

      <div class="card">
        <h2>⚙️ 이 모델과 호환되는 커스텀 · 표준 추론 엔진 (${allEngineObjs.length}종)</h2>
        <div class="tiny-meta">vLLM/llama.cpp 외 <strong>Strata · Basalt · Project Maya · Infernix · TensorFold · Colibri · ik_llama.cpp</strong>를 클릭해 즉시 비교할 수 있습니다.</div>
        <div class="eng-grid">${engCardsHtml}</div>
      </div>
    `;
  }

  /* Shared compact Quantization Quick-Switch Chip Bar for Perf & Options panels */
  function renderQuantChipStrip(cfg) {
    if (!cfg.allCands || !cfg.allCands.length) return "";
    return `
      <div class="card" style="padding:10px 14px;">
        <div class="chip-row" style="margin:0;">
          <span class="chip-label">📦 양자화 빠른 전환</span>
          ${cfg.allCands.map(c => `<button class="chip ${c.id === cfg.quant.id ? "active" : ""}" data-wb-quant="${escHtml(c.id)}" title="${escHtml(c.label)} (~${fmtMem(c.wGb)} · ${c.bpw}bpw)">${escHtml(c.label.split(" (")[0])} (${fmtMem(c.wGb)})</button>`).join("")}
          ${cfg.quantHf ? `<a class="btn btn-outline btn-xs" style="margin-left:auto;" href="${escHtml(cfg.quantHf.url)}" target="_blank" rel="noopener">🤗 ${escHtml(cfg.quantHf.label)}</a>` : ""}
        </div>
        ${cfg.quantWarn ? `<div class="ctx-warn-box" style="margin:8px 0 0;padding:6px 10px;">⚠️ ${escHtml(cfg.quantWarn)}</div>` : ""}
      </div>
    `;
  }

  /* Sub-panel 2 (NEW): Full Per-Quantization Matrix (Engines, Context, Roofline Perf, Spec/Attn, Quality, HF Link) */
  function renderSubQuants(row, cfg, perf) {
    const inf = row.inf;
    const isLlm = isLlmRole(inf.role);
    const budget = getHwBudget(state.hw);
    const matrix = buildQuantMatrix(row, state.hw, state);

    const compatEngChips = (cfg.quantCompatEngines || []).map(eid => {
      const e = TAX.engines && TAX.engines[eid];
      if (!e) return "";
      const isAct = eid === cfg.engineId;
      const platOk = e.platforms.includes(cfg.simHw.plat);
      return `<button class="chip ${isAct ? "active" : ""} ${platOk ? "" : "disabled"}" data-wb-eng="${eid}" title="${escHtml(e.tagline)}">${escHtml(e.name)}${platOk ? "" : " (타 플랫폼)"}</button>`;
    }).join("");

    const rowsHtml = matrix.map(item => {
      const c = item.cand;
      const isCur = c.id === cfg.quant.id;
      const p = item.perf;
      const fitCls = item.fitStatus === "full" ? "fit-full" : (item.fitStatus === "hybrid" || item.fitStatus === "nvme") ? "fit-hybrid" : "fit-over";
      const ctxCell = isLlm && item.ctxCap
        ? (item.ctxCap.maxQ4K >= 4
          ? `<div style="font-weight:700;font-size:.78rem;">FP16 ${fmtCtxK(item.ctxCap.maxFp16K)} · Q8 ${fmtCtxK(item.ctxCap.maxQ8K)}</div>
             <div class="tiny-meta">Q4 최대 ${fmtCtxK(item.ctxCap.maxQ4K)}</div>`
          : `<span class="ctx-no" style="font-size:.76rem;">${item.fitStatus === "nvme" ? "NVMe 8K 체험" : "초과"}</span>`)
        : `<span class="tiny-meta">-</span>`;

      const perfCell = (item.fitStatus === "blocked" || item.fitStatus === "over")
        ? `<span class="tiny-meta" style="color:var(--danger);font-weight:700;">${item.fitStatus === "blocked" ? "플랫폼 미지원" : "풀VRAM 전용 (용량 초과)"}</span>`
        : p && p.kind === "llm"
        ? `<div><strong>${fmtNum(p.decodeTps)} tok/s</strong> <span class="tiny-meta">(${fmtNum(p.decodeRange[0])}~${fmtNum(p.decodeRange[1])})</span></div>
           <div class="tiny-meta">Prefill ${fmtNum(p.prefillTps, 0)} · TTFT ${fmtSecMs(p.ttftSec)}</div>`
        : p && p.kind === "media"
        ? `<div><strong>${fmtSecMs(p.totalSec)}</strong> <span class="tiny-meta">(${p.steps}스텝)</span></div>`
        : p && p.kind === "rag"
        ? `<div><strong>${fmtNum(p.docsPerSec, 0)} docs/s</strong></div>`
        : p && p.kind === "audio"
        ? `<div><strong>RTF ${p.rtf.toFixed(2)}×</strong></div>`
        : "-";

      const engNames = item.compatEngines.slice(0, 3).map(id => TAX.engines[id]?.name || id).join(", ") + (item.compatEngines.length > 3 ? ` +${item.compatEngines.length - 3}` : "");
      const specSummary = item.compatSpecs.length
        ? item.compatSpecs.slice(0, 3).map(s => TAX.specDecoders[s]?.short || s).join("·")
        : "OFF/N-gram";

      return `
        <tr class="${isCur ? "ctx-cur" : ""}" style="cursor:pointer;" data-wb-quant="${escHtml(c.id)}" data-wb-quant-rig="1">
          <td>
            <div style="font-weight:800;">${escHtml(c.label)}${isCur ? " ◀" : ""}</div>
            <div class="tiny-meta">~${c.bpw} bpw ${item.hwWarn ? `· <span style="color:var(--warn);">주의</span>` : ""}</div>
          </td>
          <td><span class="badge ${item.quality.cls}">${escHtml(item.quality.short)}</span></td>
          <td class="num"><strong>${fmtMem(c.wGb)}</strong></td>
          <td><span class="fit-pill ${fitCls}">${escHtml(item.fitLabel)}</span></td>
          ${isLlm ? `<td>${ctxCell}</td>` : ""}
          <td>${perfCell}</td>
          <td>
            <div style="font-weight:700;font-size:.77rem;">${escHtml(engNames)}</div>
            <div class="tiny-meta">Spec: ${escHtml(specSummary)}</div>
          </td>
          <td class="center">
            <a class="btn btn-outline btn-xs" href="${escHtml(item.hf.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${item.hf.isDirect ? "원본 ↗" : "검색 ↗"}</a>
          </td>
        </tr>
      `;
    }).join("");

    return `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px;">
          <div>
            <h2 style="margin:0 0 4px;">📦 선택 양자화 요약: ${escHtml(cfg.quant.label)} (~${fmtMem(cfg.quant.wGb)} · ${cfg.quant.bpw} bpw)</h2>
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
              <span class="badge ${cfg.quantQuality.cls}">${escHtml(cfg.quantQuality.badge)}</span>
              <span class="tiny-meta">${escHtml(cfg.quantQuality.note)}</span>
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <a class="btn btn-outline btn-sm" href="${escHtml(cfg.quantHf.url)}" target="_blank" rel="noopener">🤗 ${escHtml(cfg.quantHf.label)}</a>
            <button class="btn btn-outline btn-sm" data-wb-jump-sub="perf">③ 성능 상세 →</button>
            <button class="btn btn-wb btn-sm" data-wb-jump-sub="options">④ 투기적 디코딩·CLI →</button>
          </div>
        </div>

        <div class="chip-row" style="margin-top:10px;">
          <span class="chip-label">⚙️ 호환 추론 엔진</span>
          ${compatEngChips}
        </div>
        ${cfg.quantWarn ? `<div class="ctx-warn-box" style="margin-top:8px;">⚠️ ${escHtml(cfg.quantWarn)}</div>` : ""}
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <div>
            <h2 style="margin:0;">📊 전 양자화 비교 매트릭스 (${matrix.length}종 · 내 PC: ${escHtml(budget.effectiveGpuLabel)})</h2>
            <div class="tiny-meta">원하는 양자화 행을 클릭하면 <strong>호환 엔진 · 허용 투기적 디코딩/어텐션/KV · Roofline 성능 · 실행 CLI</strong>가 해당 양자화 기준으로 일괄 연동됩니다. (${fmtCtx(cfg.promptLen)} 입력 기준)</div>
          </div>
        </div>
        <div class="table-wrap" style="box-shadow:none;">
          <table>
            <thead>
              <tr>
                <th>양자화 · 비트폭</th>
                <th>품질 등급</th>
                <th class="num">실행 용량</th>
                <th>내 PC 판정</th>
                ${isLlm ? `<th>최대 컨텍스트</th>` : ""}
                <th>예상 성능 (Roofline)</th>
                <th>호환 엔진 · Spec</th>
                <th class="center">HF 포맷</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <div class="tiny-meta" style="margin-top:8px;">※ 공식 원본/네이티브(BF16/FP8/MXFP4)는 실측 바이트를, 커뮤니티 파생 양자화(GGUF/EXL3/NVFP4/MLX/Strata)는 bpw 기반 추정 용량과 실시간 HF 검색 링크를 제공합니다.</div>
      </div>
    `;
  }

  /* Sub-panel 3: Roofline Performance Simulator (Prefill, Decode, TTFT, TPOT, Memory Breakdown) */
  function renderSubPerf(row, cfg, perf) {
    const isLlm = perf.kind === "llm";
    const totalMemUsed = (perf.vramWeightGb || 0) + (perf.vramKvGb || 0) + (perf.vramSpecGb || 0) + (perf.ramOffloadGb || 0) + (perf.ssdSpillGb || 0);
    const pct = v => totalMemUsed > 0 ? Math.max(0, (v / totalMemUsed) * 100).toFixed(1) : "0";

    const memBarHtml = `
      <div class="card">
        <h3>📊 메모리 계층 분배 (총 활성 적재 ~${fmtMem(totalMemUsed)})</h3>
        <div class="tiny-meta">시뮬레이션 장비: <strong>${escHtml(cfg.simLabel)}</strong> · 엔진: <strong>${escHtml(cfg.engine.name)}</strong> · 양자화: <strong>${escHtml(cfg.quant.label)}</strong></div>
        <div class="mem-stack-wrap">
          <div class="mem-stack-bar">
            <div class="mem-seg seg-vram-w" style="width:${pct(perf.vramWeightGb)}%" title="VRAM 가중치 ${fmtMem(perf.vramWeightGb)}"></div>
            <div class="mem-seg seg-vram-kv" style="width:${pct(perf.vramKvGb)}%" title="VRAM KV/활성 ${fmtMem(perf.vramKvGb)}"></div>
            <div class="mem-seg seg-vram-spec" style="width:${pct(perf.vramSpecGb)}%" title="드래프터 VRAM ${fmtMem(perf.vramSpecGb)}"></div>
            <div class="mem-seg seg-ram" style="width:${pct(perf.ramOffloadGb)}%" title="RAM 오프로드 ${fmtMem(perf.ramOffloadGb)}"></div>
            <div class="mem-seg seg-ssd" style="width:${pct(perf.ssdSpillGb)}%" title="NVMe 스트리밍 ${fmtMem(perf.ssdSpillGb)}"></div>
          </div>
          <div class="mem-legend">
            <span><i class="dot seg-vram-w"></i>VRAM 가중치: <strong>${fmtMem(perf.vramWeightGb)}</strong></span>
            <span><i class="dot seg-vram-kv"></i>VRAM KV/활성: <strong>${fmtMem(perf.vramKvGb)}</strong></span>
            ${perf.vramSpecGb > 0 ? `<span><i class="dot seg-vram-spec"></i>드래프터: <strong>${fmtMem(perf.vramSpecGb)}</strong></span>` : ""}
            ${perf.ramOffloadGb > 0 ? `<span><i class="dot seg-ram"></i>RAM 오프로드: <strong>${fmtMem(perf.ramOffloadGb)}</strong></span>` : ""}
            ${perf.ssdSpillGb > 0 ? `<span><i class="dot seg-ssd"></i>NVMe 스트리밍: <strong>${fmtMem(perf.ssdSpillGb)}</strong></span>` : ""}
          </div>
        </div>
        <div class="bottleneck-box">
          <div>
            <span class="badge ${perf.bottleneck.cls}">${escHtml(perf.bottleneck.label)}</span>
            <div style="margin-top:4px;font-size:.81rem;">${escHtml(perf.bottleneck.detail)}</div>
          </div>
        </div>
        <details class="formula-box">
          <summary>📐 Roofline 물리 추정 공식 및 가정 보기 (투명성 고지)</summary>
          <ul class="info-list">
            ${(perf.formulaNotes || []).map(n => `<li>${escHtml(n)}</li>`).join("")}
          </ul>
        </details>
      </div>
    `;

    if (isLlm) {
      // Compare all 4 scenarios side-by-side!
      const compRows = cfg.scenarios.map(sc => {
        const scCfg = resolveWorkbenchConfig(row, state.hw, {
          wbScenario: sc.id, wbEngine: null, wbQuantId: null, wbKv: null, wbSpec: null, wbAttn: "auto", wbPromptLen: cfg.promptLen,
        });
        const scPerf = scCfg ? estimatePerformance(row, scCfg) : null;
        if (!scPerf || scPerf.kind !== "llm") return "";
        const isCur = sc.id === cfg.scenario.id;
        return `
          <tr class="${isCur ? "ctx-cur" : ""}" style="cursor:pointer;" data-wb-sc="${sc.id}">
            <td><strong>${sc.icon} ${escHtml(sc.title)}</strong>${isCur ? " ◀" : ""}</td>
            <td>${escHtml(scCfg.engine.name)}</td>
            <td>${escHtml(scCfg.quant.label)}</td>
            <td class="num"><strong>${fmtNum(scPerf.decodeTps)} tok/s</strong><div class="tiny-meta">${fmtNum(scPerf.decodeRange[0])}~${fmtNum(scPerf.decodeRange[1])}</div></td>
            <td class="num">${fmtNum(scPerf.prefillTps, 0)} tok/s</td>
            <td class="num"><strong>${fmtSecMs(scPerf.ttftSec)}</strong></td>
            <td class="num">${fmtNum(scPerf.tpotMs, 1)} ms</td>
            <td style="font-size:.75rem;">${escHtml(scPerf.bottleneck.label)}</td>
          </tr>
        `;
      }).join("");

      const maxK = (row.inf.max_ctx_k || 128) * 1024;
      const promptChips = PROMPT_LEN_OPTS
        .filter(o => o.v <= maxK)
        .map(o => `<button class="chip ${o.v === cfg.promptLen ? "active" : ""}" data-wb-prompt="${o.v}">${o.label}</button>`)
        .join("");

      return `
        ${renderQuantChipStrip(cfg)}
        <div class="card" style="padding:12px 16px;">
          <div class="chip-row" style="margin:0;">
            <span class="chip-label">📝 입력 프롬프트 길이</span>
            ${promptChips}
            <span class="tiny-meta" style="margin-left:auto;">※ 물리 모델(대역폭·FLOPS Roofline) 기반 추정치이며 실측이 아닙니다</span>
          </div>
        </div>

        <div class="perf-kpi-grid">
          <div class="perf-kpi k-decode">
            <div class="pk-label">⚡ DECODE 생성 속도 (추정)</div>
            <div class="pk-val">${fmtNum(perf.decodeTps)} <span style="font-size:.88rem;font-weight:700;">tok/s</span></div>
            <div class="pk-range">범위 ${fmtNum(perf.decodeRange[0])} ~ ${fmtNum(perf.decodeRange[1])} tok/s ${perf.specMid > 1.01 ? `(Spec ${perf.specMid.toFixed(2)}× 포함)` : "(순정 AR)"}</div>
          </div>
          <div class="perf-kpi k-prefill">
            <div class="pk-label">🚀 PREFILL 처리 속도 (추정)</div>
            <div class="pk-val">${fmtNum(perf.prefillTps, 0)} <span style="font-size:.88rem;font-weight:700;">tok/s</span></div>
            <div class="pk-range">범위 ${fmtNum(perf.prefillRange[0], 0)} ~ ${fmtNum(perf.prefillRange[1], 0)} tok/s (${cfg.arch ? cfg.arch.attnComplexity : "GQA"})</div>
          </div>
          <div class="perf-kpi k-ttft">
            <div class="pk-label">⏱️ TTFT 첫 토큰 지연 (${fmtCtx(perf.promptLen)} 입력)</div>
            <div class="pk-val">${fmtSecMs(perf.ttftSec)}</div>
            <div class="pk-range">범위 ${fmtSecMs(perf.ttftRange[0])} ~ ${fmtSecMs(perf.ttftRange[1])}</div>
          </div>
          <div class="perf-kpi k-tpot">
            <div class="pk-label">🔁 TPOT / ITL (토큰당 지연)</div>
            <div class="pk-val">${fmtNum(perf.tpotMs, 1)} <span style="font-size:.88rem;font-weight:700;">ms/tok</span></div>
            <div class="pk-range">1,000 토큰 생성 소요: 약 ${fmtSecMs(1000 / Math.max(0.1, perf.decodeTps))}</div>
          </div>
        </div>

        ${memBarHtml}

        <div class="card">
          <h3>⚖️ 시나리오 4단계 예상 퍼포먼스 한눈에 비교 (${fmtCtx(cfg.promptLen)} 프롬프트 기준)</h3>
          <div class="tiny-meta" style="margin-bottom:8px;">행을 클릭하면 해당 시나리오로 즉시 전환됩니다.</div>
          <div class="table-wrap" style="box-shadow:none;">
            <table>
              <thead>
                <tr>
                  <th>시나리오</th>
                  <th>엔진</th>
                  <th>양자화</th>
                  <th class="num">Decode</th>
                  <th class="num">Prefill</th>
                  <th class="num">TTFT</th>
                  <th class="num">TPOT</th>
                  <th>주요 병목</th>
                </tr>
              </thead>
              <tbody>${compRows}</tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (perf.kind === "media") {
      return `
        ${renderQuantChipStrip(cfg)}
        <div class="perf-kpi-grid">
          <div class="perf-kpi k-decode">
            <div class="pk-label">⏱️ 예상 총 생성 시간 (${perf.isVid ? "5초 720p 클립" : "1024px 이미지"})</div>
            <div class="pk-val">${fmtSecMs(perf.totalSec)}</div>
            <div class="pk-range">범위 ${fmtSecMs(perf.totalRange[0])} ~ ${fmtSecMs(perf.totalRange[1])}</div>
          </div>
          <div class="perf-kpi k-prefill">
            <div class="pk-label">🔁 스텝당 소요 시간</div>
            <div class="pk-val">${fmtSecMs(perf.secPerStep)}</div>
            <div class="pk-range">기준 ${perf.steps} 스텝 (Distill/Turbo LoRA로 단축 가능)</div>
          </div>
          <div class="perf-kpi k-ttft">
            <div class="pk-label">🧠 피크 VRAM 사용</div>
            <div class="pk-val">${fmtMem(perf.vramWeightGb + perf.vramKvGb)}</div>
            <div class="pk-range">본체 ${fmtMem(perf.vramWeightGb)} + 활성/VAE ${fmtMem(perf.vramKvGb)}</div>
          </div>
        </div>
        ${memBarHtml}
      `;
    }

    return `
      ${renderQuantChipStrip(cfg)}
      <div class="perf-kpi-grid">
        <div class="perf-kpi k-decode">
          <div class="pk-label">${perf.kind === "rag" ? "⚡ 예상 배치 처리량 (512t 청크)" : "🎙️ 예상 실시간 배수 (RTF)"}</div>
          <div class="pk-val">${perf.kind === "rag" ? `${fmtNum(perf.docsPerSec, 0)} docs/s` : `${perf.rtf.toFixed(2)}×`}</div>
          <div class="pk-range">${perf.kind === "rag" ? `평균 지연 ~${perf.latencyMs.toFixed(1)} ms` : "1.0× 미만이면 실시간보다 빠름"}</div>
        </div>
      </div>
      ${memBarHtml}
    `;
  }

  /* Sub-panel 3: Speculative Decoding & Attention Options + Live CLI Command Builder */
  function renderSubOptions(row, cfg, perf) {
    const arch = cfg.arch;
    const eng = cfg.engine;
    const archSpecs = new Set((arch && arch.specSupport) || ["none"]);
    const engSpecs = new Set((eng && eng.specMethods) || ["none"]);
    const archAttns = new Set((arch && arch.attnKernels) || ["auto", "fa2"]);
    const engAttns = new Set((eng && eng.attnKernels) || ["auto", "fa2"]);

    const specCardsHtml = Object.values(TAX.specDecoders || {}).map(sp => {
      const modelOk = archSpecs.has(sp.id);
      const engOk = engSpecs.has(sp.id);
      const isAct = cfg.specId === sp.id;
      const statusBadge = sp.id === "none"
        ? `<span class="badge b-data">기본</span>`
        : (modelOk && engOk)
        ? `<span class="badge b-ok">✅ 모델+엔진 호환</span>`
        : modelOk
        ? `<span class="badge b-warn">⚠️ 모델 지원 (${escHtml(eng.name)} 미지원)</span>`
        : `<span class="badge b-data">모델 미지원</span>`;

      const disabled = !modelOk && sp.id !== "none";
      return `
        <div class="opt-card ${isAct ? "active" : ""} ${disabled ? "unsupported" : ""}" data-wb-spec="${sp.id}" data-disabled="${disabled ? "1" : "0"}">
          <div class="opt-top">
            <span class="opt-title">${escHtml(sp.name)}</span>
            ${statusBadge}
          </div>
          <p class="opt-desc">${escHtml(sp.desc)}</p>
          <div class="opt-meta">
            <span>MAL: ${escHtml(sp.malRange)}</span>
            <span>· GPU ${sp.speedupGpu[0].toFixed(1)}~${sp.speedupGpu[1].toFixed(1)}×</span>
            <span>· +${sp.vramAddGb.toFixed(1)}G VRAM</span>
          </div>
          ${sp.caveat ? `<div class="tiny-meta" style="color:var(--warn);">⚠ ${escHtml(sp.caveat)}</div>` : ""}
          ${sp.paperUrl ? `<div style="margin-top:auto;"><a href="${escHtml(sp.paperUrl)}" target="_blank" rel="noopener" class="tiny-meta" onclick="event.stopPropagation()">공식 논문/문서 ↗</a></div>` : ""}
        </div>
      `;
    }).join("");

    const attnCardsHtml = Object.values(TAX.attentionKernels || {}).filter(ak => archAttns.has(ak.id) || ak.id === "auto").map(ak => {
      const platOk = ak.platforms.includes(cfg.simHw.plat);
      const engOk = engAttns.has(ak.id) || ak.id === "auto";
      const isAct = cfg.attnId === ak.id;
      return `
        <div class="opt-card ${isAct ? "active" : ""} ${platOk ? "" : "unsupported"}" data-wb-attn="${ak.id}" data-disabled="${platOk ? "0" : "1"}">
          <div class="opt-top">
            <span class="opt-title">${escHtml(ak.name)}</span>
            <span class="badge ${platOk && engOk ? "b-ok" : platOk ? "b-warn" : "b-err"}">${platOk && engOk ? "✅ 최적" : platOk ? "대안 엔진용" : "플랫폼 미지원"}</span>
          </div>
          <p class="opt-desc">${escHtml(ak.desc)}</p>
          <div class="opt-meta">
            <span>Prefill ${ak.prefillMult.toFixed(2)}×</span>
            <span>· Decode ${ak.decodeMult.toFixed(2)}×</span>
          </div>
          ${ak.caveat ? `<div class="tiny-meta">${escHtml(ak.caveat)}</div>` : ""}
        </div>
      `;
    }).join("");

    const cmds = buildWorkbenchCommands(row, cfg, perf);
    const activeCmd = cmds[state.wbCmdIdx] || cmds[0] || { name: "-", code: "" };

    return `
      ${renderQuantChipStrip(cfg)}
      <div class="card">
        <h2>🚀 투기적 디코딩 (Speculative Decoding) 선택 옵션</h2>
        <div class="tiny-meta">선택 시 <strong>③ 예상 퍼포먼스(Decode tok/s)</strong>와 아래 <strong>실행 CLI 커맨드</strong>에 실시간 반영됩니다. 현재 조합: <strong>${escHtml(cfg.quant.label)}</strong> · <strong>${escHtml(eng.name)}</strong></div>
        <div class="opt-grid">${specCardsHtml}</div>
      </div>

      <div class="card">
        <h2>🧠 어텐션 커널 &amp; KV 캐시 백엔드 선택</h2>
        <div class="tiny-meta">
          모델 고유 어텐션 구조: <strong>${escHtml(arch ? arch.attentionType : "표준 GQA")}</strong>
          ${arch && arch.kvNote ? ` · ${escHtml(arch.kvNote)}` : ""}
        </div>
        <div class="opt-grid">${attnCardsHtml}</div>
        ${isLlmRole(row.inf.role) ? `
          <div class="chip-row">
            <span class="chip-label">📦 KV 정밀도</span>
            ${(eng.kvTypes || ["FP16", "Q8_0", "Q4_0"]).map(k => `<button class="chip ${cfg.kv === k ? "active" : ""}" data-wb-kv="${k}">${k}</button>`).join("")}
            <span class="tiny-meta">${eng.caveat ? `⚠ ${escHtml(eng.caveat)}` : ""}</span>
          </div>
        ` : ""}
      </div>

      <div class="card">
        <h2>💻 선택 옵션 반영 실행 커맨드 (${escHtml(cfg.scenario.title)} · ${escHtml(eng.name)})</h2>
        <div class="cmd-tabs">
          ${cmds.map((c, i) => `<button class="cmd-tab ${i === state.wbCmdIdx ? "active" : ""}" data-wb-cmd-idx="${i}">${escHtml(c.name)}</button>`).join("")}
        </div>
        <div class="code-wrap">
          <button class="btn btn-outline btn-xs copy-btn" id="btnWbCopyCmd">📋 복사</button>
          <pre class="code-box" id="wbCmdCode">${escHtml(activeCmd.code)}</pre>
        </div>
      </div>
    `;
  }

  /* Sub-panel 4: SVG Architecture Blueprint & Verified Official Docs Links */
  function renderSubBlueprint(row, cfg, arch) {
    const inf = row.inf;
    const hfBase = (row.link_url || "").replace(/\/+$/, "");
    const isHf = hfBase.includes("huggingface.co/");
    const configUrl = isHf ? `${hfBase}/blob/main/config.json` : "";
    const filesUrl = isHf ? `${hfBase}/tree/main` : "";
    const eng = cfg.engine;

    const specs = [
      { k: "아키텍처 패밀리", v: arch ? arch.name : "-" },
      { k: "어텐션 메커니즘", v: arch ? arch.attentionType : "-" },
      { k: "FFN / MoE 구성", v: (row.arch && row.arch.experts) || (arch ? arch.ffnType : "-") },
      { k: "레이어 구성 / 비율", v: `${(row.arch && row.arch.layers) || "-"} · ${arch ? arch.hybridRatio : "-"}` },
      { k: "어텐션 복잡도", v: arch ? arch.attnComplexity : "-" },
      { k: "파라미터 (총 / 활성)", v: inf.is_moe ? `${inf.params_b}B 총 / ${inf.active_b}B 활성` : `${inf.params_b || "-"}B` },
      { k: "최대 네이티브 컨텍스트", v: inf.max_ctx_k ? fmtCtxK(inf.max_ctx_k) : "비대화형 / 미디어" },
      { k: "1K 토큰당 기본 KV (FP16)", v: inf.kv_mb ? `${inf.kv_mb} MB / 1K` : "해당 없음" },
    ];

    const docLinks = [];
    if (hfBase) docLinks.push({ label: "🤗 Hugging Face 모델 카드", url: hfBase });
    if (configUrl) docLinks.push({ label: "🧾 config.json 원문 직접 보기", url: configUrl });
    if (filesUrl) docLinks.push({ label: "📂 가중치 파일 트리", url: filesUrl });
    if (arch && arch.docs) arch.docs.forEach(d => docLinks.push({ label: `📘 ${d.label}`, url: d.url }));
    if (eng && eng.url) docLinks.push({ label: `⚙️ ${eng.name} 공식 저장소`, url: eng.url });

    return `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div>
            <h2 style="margin:0;">📐 아키텍처 블록 설계도 — ${escHtml(row.model)}</h2>
            <div class="tiny-meta">${arch ? escHtml(arch.summary) : ""}</div>
          </div>
          <button class="btn btn-outline btn-sm" id="btnJumpRoadmap">🗺️ 전체 2024→2026 로드맵 보기</button>
        </div>

        ${renderArchBlueprintSvg(row, arch, state.wbActiveStage)}

        ${arch && arch.specialModules && arch.specialModules.length ? `
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
            <strong style="font-size:.8rem;">핵심 기술 모듈:</strong>
            ${arch.specialModules.map(m => `<span class="badge b-custom">${escHtml(m)}</span>`).join("")}
          </div>
        ` : ""}

        <div class="spec-kv-grid">
          ${specs.map(s => `<div class="spec-kv-item"><div class="sk-k">${escHtml(s.k)}</div><div class="sk-v">${escHtml(s.v)}</div></div>`).join("")}
        </div>

        ${arch ? `
          <div class="ctx-ok-box" style="margin-top:10px;">
            <div><strong>💡 KV 캐시 특성:</strong> ${escHtml(arch.kvNote)}</div>
            <div style="margin-top:4px;"><strong>⚡ 추론·오프로딩 팁:</strong> ${escHtml(arch.perfNote)}</div>
          </div>
        ` : ""}
      </div>

      <div class="card">
        <h2>📚 공식 문서 · config.json · 논문 · 엔진 원문 링크</h2>
        <div class="tiny-meta">모델의 정확한 레이어 수·어텐션 헤드·전문가 라우팅 구성은 <code>config.json</code> 원문과 공식 기술 문서를 직접 확인하실 수 있습니다.</div>
        <div class="docs-links">
          ${docLinks.map(d => `<a class="doc-link-btn" href="${escHtml(d.url)}" target="_blank" rel="noopener">${escHtml(d.label)} ↗</a>`).join("")}
        </div>
      </div>
    `;
  }

  Object.assign(APP, {
    renderWorkbench,
  });
})();
