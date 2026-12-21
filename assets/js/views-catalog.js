/* Catalog Views: Tab 0 (Summary), Tab 1 (PC Recommender), Sheet Tabs 1~4, and Quick Modal */
(function () {
  const APP = window.ARK_APP;
  const {
    SHEETS, ALL_ROWS, ROW_BY_ID, LORA_ROWS,
    HW_PRESETS, PRESET_GROUPS, PLATFORMS, PLAT_BY_ID, VRAM_OPTS, GPU_CNT_OPTS, RAM_OPTS, CTX_OPTS, MODE_OPTS, DOMAIN_OPTS,
    state, getEval, getHwBudget, getArchFamily, activePresetId, buildRecommendedStacks, buildCommands,
    escHtml, fmtGB, fmtTB, fmtTiB, fmtMem, fmtRam, fmtCtx, fmtCtxK, modBadge, precBadge,
  } = APP;

  function roleLabel(inf) {
    const map = {
      llm_dense: "Dense LLM",
      llm_moe: "MoE LLM",
      llm_dllm: "확산/Flow LLM",
      vlm_ocr: "전용 OCR",
      vlm_gui: "GUI/CUA 에이전트",
      vla_robot: "로보틱스 VLA",
      math_prover: "수학/형식증명",
      bio_science: "과학/바이오",
      gen_3d: "3D 생성",
      vision_geo: "비전 기하/분할",
      world_model: "월드 모델",
      rag_embed: "RAG 임베딩",
      rag_rerank: "RAG 리랭커",
      img_dit: "이미지 DiT",
      vid_dit: "영상 DiT",
      vid_avatar: "아바타 영상",
      vid_sr: "초해상도 VSR",
      audio_asr: "음성 ASR",
      audio_tts: "음성 TTS",
      audio_music: "음악 생성",
      audio_sfx: "효과음",
      audio_omni: "옴니 음성",
      audio_s2s: "실시간 S2S",
    };
    return map[inf.role] || inf.role;
  }

  function fitPillHtml(ev) {
    const cls = ev.status === "full" ? "fit-full" : ev.status === "hybrid" ? "fit-hybrid" : ev.status === "over" ? "fit-over" : "fit-na";
    return `<span class="fit-pill ${cls}" title="${escHtml(ev.tip)}">${escHtml(ev.badge)}</span>`;
  }

  function memSummaryHtml(ev, budget) {
    if (ev.status === "na") return "-";
    if (ev.status === "over") return `<span style="color:var(--danger);font-weight:700;">~${ev.vramNeed.toFixed(0)}G 필요</span>`;
    if (budget.isUnified) return `통합 ~${ev.vramNeed.toFixed(1)}G`;
    if (budget.isCpuOnly) return `RAM ~${ev.ramNeed.toFixed(1)}G`;
    if (ev.ramNeed > 0.2) return `V ${ev.vramNeed.toFixed(1)}G + R ${ev.ramNeed.toFixed(1)}G`;
    return `VRAM ~${ev.vramNeed.toFixed(1)}G`;
  }

  /* Tab 0: Summary & Stats */
  function renderSummary() {
    const totGb = ALL_ROWS.reduce((a, r) => a + r.orig_gb, 0);
    const selRows = ALL_ROWS.filter(r => state.selected.has(r.id));
    const selGb = selRows.reduce((a, r) => a + r.orig_gb, 0);
    const budget = getHwBudget(state.hw);
    const cnts = APP.countRunnableForHw();

    const byMod = {};
    ALL_ROWS.forEach(r => {
      if (!byMod[r.mod]) byMod[r.mod] = { n: 0, gb: 0 };
      byMod[r.mod].n++; byMod[r.mod].gb += r.orig_gb;
    });
    const modBars = Object.entries(byMod).sort((a, b) => b[1].gb - a[1].gb).map(([m, v]) => `
      <div class="bar-row">
        <div class="bar-top"><span>${modBadge(m)} ${v.n}종</span><span>${fmtGB(v.gb)} GB (${fmtTB(v.gb)} TB · ${(v.gb / totGb * 100).toFixed(1)}%)</span></div>
        <div class="bar-bg"><div class="bar-fg" style="width:${Math.max(1.5, v.gb / totGb * 100).toFixed(1)}%"></div></div>
      </div>`).join("");

    const sheetBars = SHEETS.map(s => {
      const sgb = s.rows.reduce((a, r) => a + r.orig_gb, 0);
      return `
        <div class="bar-row">
          <div class="bar-top"><span>${s.icon} ${escHtml(s.label)} (${s.rows.length}종)</span><span>${fmtGB(sgb)} GB (${fmtTB(sgb)} TB · ${fmtTiB(sgb)} TiB · ${(sgb / totGb * 100).toFixed(1)}%)</span></div>
          <div class="bar-bg"><div class="bar-fg" style="width:${Math.max(1.5, sgb / totGb * 100).toFixed(1)}%"></div></div>
        </div>`;
    }).join("");

    const top10 = [...ALL_ROWS].sort((a, b) => b.orig_gb - a.orig_gb).slice(0, 10);
    const top10Rows = top10.map((r, i) => `
      <tr>
        <td class="num">${i + 1}</td>
        <td><span class="model-name">${escHtml(r.model)}</span></td>
        <td>${modBadge(r.mod)}</td>
        <td>${precBadge(r.prec, r.p_grp)}</td>
        <td class="num"><strong>${fmtGB(r.orig_gb)} GB</strong></td>
        <td class="center"><button class="btn btn-wb btn-xs" data-open-wb="${r.id}">🔬 분석</button></td>
      </tr>`).join("");

    return `
      <div class="feature-cards">
        <div class="feature-card">
          <h3>🔬 모델 워크벤치 (최저 똥꼬쇼 ~ 최상 시나리오)</h3>
          <p>모델을 고르면 <strong>Strata · Basalt · Project Maya · Infernix · TensorFold · ik_llama</strong> 기준 4단계 스펙(최저/실용/내 PC/최상)과 <strong>Prefill · Decode · TTFT</strong> 예상 성능, <strong>투기적 디코딩·어텐션 옵션</strong>, <strong>SVG 아키텍처 설계도</strong>를 한 곳에서 분석합니다.</p>
          <div class="fc-actions">
            <button class="btn btn-wb btn-sm" id="btnSummaryGoWb">🔬 모델 워크벤치 열기</button>
          </div>
        </div>
        <div class="feature-card">
          <h3>🛠️ 내 PC 맞춤 추천 (25종 프리셋 · 클릭식)</h3>
          <p>하드웨어 자동 스캔 없이 클릭만으로 <strong>${escHtml(budget.effectiveGpuLabel)}</strong> 기준 구동 가능 모델(<strong>${cnts.ok}/${cnts.total}종</strong>)과 추천 조합 3종을 즉시 찾습니다.</p>
          <div class="fc-actions">
            <button class="btn btn-accent btn-sm" id="btnGoRec">🛠️ 내 PC 맞춤 추천</button>
          </div>
        </div>
        <div class="feature-card">
          <h3>🗺️ 2024→2026 아키텍처 &amp; 엔진 진화 로드맵</h3>
          <p>GQA → SWA → MLA/DSA → GDN/Mamba-2/KDA 어텐션 계보와 Engram·Looped MoE·DFlash2/DSpine/DMTP·커스텀 엔진 생태계를 시각적으로 탐색합니다.</p>
          <div class="fc-actions">
            <button class="btn btn-outline btn-sm" id="btnSummaryGoMap">🗺️ 아키텍처 로드맵 보기</button>
          </div>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><div class="label">전체 공개 아카이브</div><div class="val">${ALL_ROWS.length}종</div><div class="sub">4개 시트 · 원본 가중치 실측</div></div>
        <div class="kpi"><div class="label">전체 원본 합계 (10진법)</div><div class="val">${fmtTB(totGb)} TB</div><div class="sub">${fmtGB(totGb)} GB · OS ≈ ${fmtTiB(totGb)} TiB (1 TB = 1,000 GB)</div></div>
        <div class="kpi"><div class="label">현재 체크 선택 합계</div><div class="val">${fmtTB(selGb)} TB</div><div class="sub">${selRows.length}종 선택 · ${fmtGB(selGb)} GB · OS ≈ ${fmtTiB(selGb)} TiB</div></div>
        <div class="kpi"><div class="label">내 PC 기준 구동 가능</div><div class="val">${cnts.ok} / ${cnts.total}종</div><div class="sub">풀상주 ${cnts.full} · 하이브리드 ${cnts.hybrid}</div></div>
      </div>

      <div class="card" style="padding:12px 16px;margin-bottom:16px;font-size:.82rem;line-height:1.55;color:var(--muted);">
        <strong style="color:var(--text);">💡 용량 단위 안내 (10진법 TB vs Windows/OS 표기 TiB):</strong>
        방주의 모든 원본 보관 용량은 HDD 제조사 스펙과 동일한 <strong>10진법(1 TB = 1,000 GB)</strong>입니다.
        예를 들어 <strong>24 TB HDD</strong>는 Windows 탐색기에서 2진법 환산치인 <strong>약 21.8 TB(21.83 TiB)</strong>로 표시되지만,
        다운로드한 모델 폴더도 똑같이 ~9.1% 작게 표시되므로 상단 계산기에는 <strong>HDD 스펙 그대로(예: 24 TB, 파일시스템 여유 고려 23~23.5 TB)</strong> 입력해 비교하시면 됩니다.
      </div>

      <div class="summary-grid">
        <div class="card"><h2>📁 시트별 원본 용량 분포</h2>${sheetBars}</div>
        <div class="card"><h2>🧩 모달리티별 원본 용량 분포</h2>${modBars}</div>
      </div>

      <div class="card">
        <h2>🏆 원본 가중치 용량 상위 10종 (바로 워크벤치로 시나리오·오프로드 분석)</h2>
        <div class="table-wrap" style="box-shadow:none;">
          <table>
            <thead><tr><th class="num">#</th><th>모델명</th><th>모달리티</th><th>원본 정밀도</th><th class="num">원본 용량</th><th class="center">워크벤치</th></tr></thead>
            <tbody>${top10Rows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* Tab 1: PC Recommender */
  function renderRecommender() {
    const hw = state.hw;
    const budget = getHwBudget(hw);
    const curPreset = activePresetId(hw);
    const cnts = APP.countRunnableForHw();
    const stacks = buildRecommendedStacks(hw);

    const presetSectionsHtml = PRESET_GROUPS.map(g => {
      const items = HW_PRESETS.filter(p => p.grp === g.id);
      return `
        <div class="preset-group-label">${g.label}</div>
        <div class="preset-grid">
          ${items.map(p => `
            <button class="preset-btn ${curPreset === p.id ? "active" : ""}" data-preset="${p.id}">
              <strong>${escHtml(p.label)}</strong>
              <span>${escHtml(p.sub)}</span>
            </button>
          `).join("")}
        </div>`;
    }).join("");

    const platChips = PLATFORMS.map(p => `<button class="chip ${hw.plat === p.id ? "active" : ""}" data-hw-plat="${p.id}">${escHtml(p.short)}</button>`).join("");
    const vramChips = VRAM_OPTS.map(v => `<button class="chip ${hw.vram === v ? "active" : ""}" data-hw-vram="${v}">${v}G</button>`).join("");
    const gpuCntChips = GPU_CNT_OPTS.map(n => `<button class="chip ${hw.gpus === n ? "active" : ""}" data-hw-gpus="${n}">${n}장</button>`).join("");
    const ramChips = RAM_OPTS.map(r => `<button class="chip ${hw.ram === r ? "active" : ""}" data-hw-ram="${r}">${fmtRam(r)}</button>`).join("");
    const ctxChips = CTX_OPTS.map(c => `<button class="chip ${hw.ctx === c.v ? "active" : ""}" data-hw-ctx="${c.v}">${c.label}</button>`).join("");
    const modeChips = MODE_OPTS.map(m => `<button class="chip ${hw.mode === m.id ? "active" : ""}" data-hw-mode="${m.id}">${m.label}</button>`).join("");
    const domChips = DOMAIN_OPTS.map(d => `<button class="chip ${state.recDomains.has(d.id) ? "active" : ""}" data-rec-dom="${d.id}">${d.label}</button>`).join("");

    const stacksHtml = stacks.map((st, idx) => `
      <div class="stack-card">
        <h3><span>${st.title}</span><span class="badge b-nat">${st.items.length}종</span></h3>
        <div class="tiny-meta">${escHtml(st.desc)}</div>
        ${st.items.length ? st.items.map(it => `
          <div class="stack-item">
            <div>
              <div class="s-role">${escHtml(it.roleName)}</div>
              <div class="s-name">${escHtml(it.r.model)}</div>
              <div class="s-meta">${escHtml(it.ev.quant)} · ${escHtml(it.ev.eng.primary)} · ${memSummaryHtml(it.ev, budget)}</div>
            </div>
            <button class="btn btn-wb btn-xs" data-open-wb="${it.r.id}">🔬 분석</button>
          </div>
        `).join("") : `<div class="tiny-meta" style="padding:12px 0;">현재 조건에 맞는 풀스택 조합이 없습니다.</div>`}
        <div class="stack-foot">
          <div class="tiny-meta">실행 ~${fmtMem(st.totRunGb)} · 보관 원본 ${fmtGB(st.totOrigGb)}G</div>
          <button class="btn btn-accent btn-xs" data-add-stack="${idx}" ${st.items.length ? "" : "disabled"}>+ 조합 일괄 담기</button>
        </div>
      </div>`).join("");

    const q = state.recSearch.trim().toLowerCase();
    const runnable = ALL_ROWS.filter(r => r.inf && r.inf.runnable).map(r => ({ r, ev: getEval(r) })).filter(({ r, ev }) => {
      if (state.recFit === "runnable" && ev.status === "over") return false;
      if (state.recFit === "full" && ev.status !== "full") return false;
      if (state.recFit === "hybrid" && ev.status !== "hybrid") return false;
      if (state.recFit === "over" && ev.status !== "over") return false;
      if (!state.recDomains.has("all")) {
        const ds = r.inf.domains || [];
        if (!ds.some(d => state.recDomains.has(d))) return false;
      }
      if (q) {
        const hay = `${r.model} ${r.cat} ${r.note} ${ev.quant} ${ev.eng.primary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    runnable.sort((a, b) => {
      if (state.recSort === "mem_asc") return (a.ev.vramNeed + a.ev.ramNeed) - (b.ev.vramNeed + b.ev.ramNeed);
      if (state.recSort === "mem_desc") return (b.ev.vramNeed + b.ev.ramNeed) - (a.ev.vramNeed + a.ev.ramNeed);
      if (state.recSort === "orig_desc") return b.r.orig_gb - a.r.orig_gb;
      return (b.ev.rankScore - a.ev.rankScore) || (b.r.inf.params_b - a.r.inf.params_b);
    });

    const rowsHtml = runnable.length ? runnable.map(({ r, ev }) => {
      const checked = state.selected.has(r.id);
      const arch = getArchFamily(r);
      const ctxCell = ev.ctxInfo
        ? (ev.ctxInfo.effCtxK > 0
          ? `<div style="font-weight:800;font-size:.79rem;color:${ev.ctxInfo.clamped ? "var(--warn)" : "var(--success)"};">${fmtCtxK(ev.ctxInfo.effCtxK)} (${ev.kvQuant})</div>
             <div class="tiny-meta">최대 ${fmtCtxK(ev.ctxInfo.maxQ8K)}(Q8)·${fmtCtxK(ev.ctxInfo.maxQ4K)}(Q4)</div>`
          : `<span style="color:var(--danger);font-size:.77rem;font-weight:700;">초과</span>`)
        : `<span class="tiny-meta">-</span>`;
      return `
        <tr class="${checked ? "selected" : ""}">
          <td class="center"><input type="checkbox" class="chk" data-id="${r.id}" ${checked ? "checked" : ""}></td>
          <td>
            <div class="model-name">${escHtml(r.model)}</div>
            <div class="tiny-meta">${roleLabel(r.inf)} ${arch ? `· ${escHtml(arch.attentionBadge)}` : ""} · 원본 ${fmtGB(r.orig_gb)}G</div>
          </td>
          <td>${fitPillHtml(ev)}</td>
          <td><div style="font-weight:700;font-size:.8rem;">${escHtml(ev.quant)}</div><div class="tiny-meta">${ev.wGb > 0 ? `실행 ~${fmtMem(ev.wGb)}` : ""}</div></td>
          <td>${ctxCell}</td>
          <td><div style="font-weight:700;font-size:.8rem;">${escHtml(ev.eng.primary)}</div><div class="tiny-meta">${escHtml(ev.eng.secondary)}</div></td>
          <td class="num" style="font-size:.79rem;font-weight:700;">${memSummaryHtml(ev, budget)}</td>
          <td class="center" style="white-space:nowrap;">
            <button class="btn btn-wb btn-xs" data-open-wb="${r.id}" title="시나리오·성능·투기적디코딩·설계도">🔬 분석</button>
            <button class="btn btn-outline btn-xs" data-cmd-id="${r.id}" title="빠른 커맨드 팝업">⚡</button>
          </td>
        </tr>`;
    }).join("") : `<tr><td colspan="8" class="empty">조건에 맞는 모델이 없습니다. 필터를 넓히거나 🔬 모델 워크벤치에서 극한(똥꼬쇼) 컷을 확인해 보세요.</td></tr>`;

    return `
      <div class="privacy-banner">
        <span>🔒 100% 마우스 클릭 선택식 — 브라우저 GPU/RAM 자동 감지·핑거프린팅 API를 전혀 사용하지 않으며, 선택한 스펙은 이 브라우저 로컬에만 저장됩니다.</span>
        <span style="white-space:nowrap;">구동 가능 <strong>${cnts.ok}/${cnts.total}종</strong> (🟢 풀 ${cnts.full} · 🟡 하이브리드 ${cnts.hybrid})</span>
      </div>

      <div class="card">
        <h2>🖥️ 1단계: 내 PC · 워크스테이션 스펙 클릭 선택</h2>
        ${presetSectionsHtml}
        <div class="chip-row"><span class="chip-label">GPU / 플랫폼</span>${platChips}</div>
        ${!budget.isUnified && !budget.isCpuOnly ? `<div class="chip-row"><span class="chip-label">GPU당 VRAM</span>${vramChips}</div><div class="chip-row"><span class="chip-label">GPU 개수</span>${gpuCntChips}</div>` : ""}
        <div class="chip-row"><span class="chip-label">${budget.isUnified ? "통합 메모리" : "시스템 RAM"}</span>${ramChips}</div>
        <div class="chip-row"><span class="chip-label">LLM 목표 문맥</span>${ctxChips}</div>
        <div class="chip-row"><span class="chip-label">추천 성향</span>${modeChips}</div>
        <div class="hw-summary-strip">
          <strong>현재 선택:</strong>
          <span class="badge b-nat">${escHtml(budget.effectiveGpuLabel)}</span>
          <span class="badge b-text">목표 문맥 ${fmtCtx(hw.ctx)}</span>
          <span class="tiny-meta">※ 각 모델의 <strong>🔬 분석</strong>을 누르면 똥꼬쇼 최저 컷·커스텀 엔진·예상 tok/s·TTFT·설계도를 볼 수 있습니다.</span>
        </div>
      </div>

      <div class="card" style="padding:12px 16px;">
        <div class="chip-row" style="margin:0;"><span class="chip-label">🎯 관심 용도</span>${domChips}</div>
      </div>

      <h2 style="margin:6px 0 10px;font-size:1rem;">✨ 2단계: 내 PC 맞춤 추천 조합 3종</h2>
      <div class="stack-grid">${stacksHtml}</div>

      <h2 style="margin:14px 0 8px;font-size:1rem;">📋 3단계: 전체 독립 구동 모델 맞춤 매칭표 (${runnable.length}종)</h2>
      <div class="controls">
        <input type="search" id="recSearchBox" placeholder="모델명, 양자화, 엔진(Strata/Basalt/vLLM/llama.cpp) 검색..." value="${escHtml(state.recSearch)}">
        <select id="recFitFilter">
          <option value="runnable" ${state.recFit === "runnable" ? "selected" : ""}>구동 가능 전체 (🟢+🟡)</option>
          <option value="full" ${state.recFit === "full" ? "selected" : ""}>🟢 풀 VRAM/통합만</option>
          <option value="hybrid" ${state.recFit === "hybrid" ? "selected" : ""}>🟡 하이브리드/오프로드만</option>
          <option value="all" ${state.recFit === "all" ? "selected" : ""}>전체 (🔴 포함)</option>
          <option value="over" ${state.recFit === "over" ? "selected" : ""}>🔴 스펙 초과만 (워크벤치 극한 컷 대상)</option>
        </select>
        <select id="recSortSel">
          <option value="rank" ${state.recSort === "rank" ? "selected" : ""}>추천 적합도순</option>
          <option value="mem_asc" ${state.recSort === "mem_asc" ? "selected" : ""}>요구 메모리 낮은순</option>
          <option value="mem_desc" ${state.recSort === "mem_desc" ? "selected" : ""}>요구 메모리 높은순</option>
          <option value="orig_desc" ${state.recSort === "orig_desc" ? "selected" : ""}>원본 용량 큰순</option>
        </select>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="center">담기</th>
              <th>모델명 · 아키텍처</th>
              <th>구동 판정</th>
              <th>추천 양자화</th>
              <th>사용 가능 컨텍스트</th>
              <th>추천 추론 엔진</th>
              <th class="num">예상 메모리</th>
              <th class="center">심층 분석 / 실행</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  /* Sheet Tabs 1~4 */
  function getFilteredRows(sheet) {
    const q = state.search.trim().toLowerCase();
    return sheet.rows.filter(r => {
      if (state.onlySelected && !state.selected.has(r.id)) return false;
      if (state.mod !== "전체" && r.mod !== state.mod) return false;
      if (state.cat !== "전체" && r.cat !== state.cat) return false;
      if (state.prec !== "전체" && r.p_grp !== state.prec) return false;
      if (state.fitFilter !== "all" && (sheet.key === "s1" || sheet.key === "s2")) {
        const ev = getEval(r);
        if (state.fitFilter === "runnable" && (ev.status === "over" || ev.status === "na")) return false;
        if (state.fitFilter === "full" && ev.status !== "full") return false;
        if (state.fitFilter === "hybrid" && ev.status !== "hybrid") return false;
      }
      if (q) {
        const hay = `${r.cat} ${r.model} ${r.mod} ${r.sub} ${r.link_txt} ${r.prec} ${r.lic} ${r.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderSheet(sheet) {
    const isDs = sheet.key === "s4";
    const showFit = sheet.key === "s1" || sheet.key === "s2";
    const budget = getHwBudget(state.hw);
    const cats = [...new Set(sheet.rows.map(r => r.cat))];
    const rows = getFilteredRows(sheet);

    rows.sort((a, b) => {
      let va = a[state.sortCol], vb = b[state.sortCol];
      if (state.sortCol === "no" || state.sortCol === "orig_gb") return state.sortDir === "asc" ? (va - vb) : (vb - va);
      return state.sortDir === "asc" ? String(va).localeCompare(String(vb), "ko") : String(vb).localeCompare(String(va), "ko");
    });

    const filteredGb = rows.reduce((acc, r) => acc + r.orig_gb, 0);
    const arrow = col => state.sortCol === col ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";

    const tbody = rows.length ? rows.map(r => {
      const checked = state.selected.has(r.id);
      const ev = showFit ? getEval(r) : null;
      const arch = showFit ? getArchFamily(r) : null;
      return `
        <tr class="${checked ? "selected" : ""}">
          <td class="center"><input type="checkbox" class="chk" data-id="${r.id}" ${checked ? "checked" : ""}></td>
          <td class="num">${r.no}</td>
          <td>${escHtml(r.cat)}</td>
          <td>
            <div class="model-name">${escHtml(r.model)}</div>
            ${arch ? `<div class="tiny-meta">${escHtml(arch.attentionBadge)}</div>` : ""}
          </td>
          <td>${modBadge(r.mod)}</td>
          ${showFit ? `<td>${fitPillHtml(ev)}<div class="tiny-meta">${ev.status !== "na" ? `${escHtml(ev.quant)} · ${escHtml(ev.eng.primary)}` : ""}</div></td>` : ""}
          <td class="num"><strong>${fmtGB(r.orig_gb, isDs)}</strong></td>
          <td>${precBadge(r.prec, r.p_grp)}</td>
          <td><a href="${escHtml(r.link_url)}" target="_blank" rel="noopener">${escHtml(r.link_txt)} ↗</a></td>
          <td class="note-cell">${escHtml(r.note)}</td>
          ${showFit ? `<td class="center" style="white-space:nowrap;">${r.inf && r.inf.runnable ? `<button class="btn btn-wb btn-xs" data-open-wb="${r.id}">🔬 분석</button> <button class="btn btn-outline btn-xs" data-cmd-id="${r.id}">⚡</button>` : `<span class="tiny-meta">보조</span>`}</td>` : ""}
        </tr>`;
    }).join("") : `<tr><td colspan="${showFit ? 11 : 9}" class="empty">조건에 맞는 항목이 없습니다.</td></tr>`;

    return `
      <div class="controls">
        <input type="search" id="searchBox" placeholder="모델명, 레포, 아키텍처, 라이선스 검색..." value="${escHtml(state.search)}">
        <select id="modFilter">
          <option value="전체">모달리티: 전체</option>
          ${["텍스트", "멀티모달", "음성", "이미지/영상", "3D/비전", "과학/바이오"].map(m => `<option value="${m}" ${state.mod === m ? "selected" : ""}>${m}</option>`).join("")}
        </select>
        <select id="catFilter">
          <option value="전체">카테고리: 전체</option>
          ${cats.map(c => `<option value="${escHtml(c)}" ${state.cat === c ? "selected" : ""}>${escHtml(c)}</option>`).join("")}
        </select>
        ${showFit ? `
          <select id="fitFilter">
            <option value="all" ${state.fitFilter === "all" ? "selected" : ""}>내 PC 판정: 전체</option>
            <option value="runnable" ${state.fitFilter === "runnable" ? "selected" : ""}>🟢+🟡 구동 가능만</option>
            <option value="full" ${state.fitFilter === "full" ? "selected" : ""}>🟢 풀VRAM/통합만</option>
            <option value="hybrid" ${state.fitFilter === "hybrid" ? "selected" : ""}>🟡 하이브리드만</option>
          </select>
        ` : ""}
        <button class="btn btn-outline btn-sm" id="btnSelectVisible">현재 필터 전체 담기 (${rows.length})</button>
        <button class="btn btn-outline btn-sm" id="btnUnselectVisible">현재 필터 해제</button>
        <span class="tiny-meta" style="margin-left:auto;">필터 결과 <strong>${rows.length}종</strong> · <strong>${fmtGB(filteredGb, isDs)} GB</strong></span>
      </div>
      ${showFit ? `<div class="tiny-meta" style="margin:-4px 0 8px 4px;">💡 내 PC 기준: <strong>${escHtml(budget.effectiveGpuLabel)}</strong> · <strong>🔬 분석</strong> 버튼을 누르면 최저 똥꼬쇼 스펙·성능 시뮬레이터·아키텍처 설계도가 열립니다.</div>` : ""}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="center">선택</th>
              <th class="sortable num" data-sort="no">No${arrow("no")}</th>
              <th class="sortable" data-sort="cat">카테고리${arrow("cat")}</th>
              <th class="sortable" data-sort="model">모델 / 항목명${arrow("model")}</th>
              <th>모달리티</th>
              ${showFit ? `<th>내 PC 적합도</th>` : ""}
              <th class="sortable num" data-sort="orig_gb">원본 용량 (GB)${arrow("orig_gb")}</th>
              <th>원본 정밀도</th>
              <th>HF 링크</th>
              <th>비고</th>
              ${showFit ? `<th class="center">워크벤치 / 실행</th>` : ""}
            </tr>
          </thead>
          <tbody>${tbody}</tbody>
        </table>
      </div>
    `;
  }

  /* Quick Execution Modal (compact preview + jump straight to Workbench) */
  function openCmdModal(id) {
    state.modalId = id;
    state.modalCmdIdx = 0;
    renderCmdModal();
    const el = document.getElementById("cmdModal");
    if (el) el.classList.add("open");
  }

  function closeCmdModal() {
    state.modalId = null;
    const el = document.getElementById("cmdModal");
    if (el) el.classList.remove("open");
  }

  function renderCmdModal() {
    const box = document.getElementById("cmdModalBox");
    if (!box || !state.modalId) return;
    const row = ROW_BY_ID[state.modalId];
    if (!row) return;
    const ev = getEval(row);
    const budget = getHwBudget(state.hw);
    const cmds = buildCommands(row, ev, state.hw);
    const activeCmd = cmds[state.modalCmdIdx] || cmds[0] || { name: "-", code: "" };
    const isSel = state.selected.has(row.id);

    const compatLoras = LORA_ROWS.filter(l => (l.inf && l.inf.bases ? l.inf.bases : []).includes(row.model));
    const loraHtml = compatLoras.length ? `
      <div style="margin-top:10px;padding:9px 11px;border-radius:9px;background:var(--surface-alt);border:1px solid var(--border);font-size:.8rem;">
        <strong>🧩 호환 가속/보정 LoRA (3번 탭):</strong>
        <ul class="info-list" style="margin-top:4px;">
          ${compatLoras.map(l => `<li><strong>${escHtml(l.model)}</strong> (${fmtGB(l.orig_gb)}G) — <a href="${escHtml(l.link_url)}" target="_blank" rel="noopener">${escHtml(l.link_txt)} ↗</a></li>`).join("")}
        </ul>
      </div>` : "";

    box.innerHTML = `
      <div class="modal-head">
        <div>
          <h3>${escHtml(row.model)}</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
            ${fitPillHtml(ev)}
            ${modBadge(row.mod)}
            ${precBadge(row.prec, row.p_grp)}
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn btn-wb btn-sm" id="btnModalOpenWb">🔬 워크벤치 심층 분석 (최저~최상 · 성능 · 설계도)</button>
          <button class="btn ${isSel ? "btn-outline" : "btn-accent"} btn-sm" id="btnModalToggleSel">${isSel ? "✅ 담김" : "+ 담기"}</button>
          <button class="btn btn-outline btn-sm" id="btnCloseModal">닫기 ✕</button>
        </div>
      </div>

      <table class="kv-table">
        <tr><th>내 PC 기준</th><td>${escHtml(budget.effectiveGpuLabel)} · 목표 문맥 ${fmtCtx(state.hw.ctx)}</td><th>원본 용량</th><td><strong>${fmtGB(row.orig_gb)} GB</strong></td></tr>
        <tr><th>추천 양자화</th><td><strong>${escHtml(ev.quant)}</strong></td><th>추천 엔진</th><td><strong>${escHtml(ev.eng.primary)}</strong> (${escHtml(ev.eng.secondary)})</td></tr>
        <tr><th>예상 메모리</th><td>${memSummaryHtml(ev, budget)}</td><th>판정 메모</th><td>${escHtml(ev.tip)}</td></tr>
      </table>

      <div style="font-weight:700;font-size:.84rem;margin-top:8px;">💻 빠른 실행 커맨드</div>
      <div class="cmd-tabs">
        ${cmds.map((c, i) => `<button class="cmd-tab ${i === state.modalCmdIdx ? "active" : ""}" data-cmd-idx="${i}">${escHtml(c.name)}</button>`).join("")}
      </div>
      <div class="code-wrap">
        <button class="btn btn-outline btn-xs copy-btn" id="btnCopyCmd">📋 복사</button>
        <pre class="code-box" id="cmdCodePre">${escHtml(activeCmd.code)}</pre>
      </div>
      ${loraHtml}
    `;

    document.getElementById("btnCloseModal").onclick = closeCmdModal;
    document.getElementById("btnModalOpenWb").onclick = () => {
      const id = row.id;
      closeCmdModal();
      APP.openWorkbenchForModel(id);
    };
    document.getElementById("btnModalToggleSel").onclick = () => {
      if (state.selected.has(row.id)) state.selected.delete(row.id);
      else state.selected.add(row.id);
      APP.saveSelections();
      APP.updateBasketBar();
      renderCmdModal();
      APP.render();
    };
    box.querySelectorAll("[data-cmd-idx]").forEach(btn => {
      btn.onclick = () => { state.modalCmdIdx = Number(btn.dataset.cmdIdx); renderCmdModal(); };
    });
    document.getElementById("btnCopyCmd").onclick = async () => {
      try { await navigator.clipboard.writeText(activeCmd.code); APP.showToast("실행 커맨드가 클립보드에 복사되었습니다!"); }
      catch { APP.showToast("복사에 실패했습니다. 수동으로 드래그해 복사하세요."); }
    };
  }

  Object.assign(APP, {
    roleLabel,
    fitPillHtml,
    memSummaryHtml,
    renderSummary,
    renderRecommender,
    getFilteredRows,
    renderSheet,
    openCmdModal,
    closeCmdModal,
    renderCmdModal,
  });
})();
