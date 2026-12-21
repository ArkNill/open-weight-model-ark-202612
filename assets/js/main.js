/* Application Entrypoint: Routing, Event Binding, Basket Bar, Export, Theme */
(function () {
  const APP = window.ARK_APP;
  const {
    SHEETS, ALL_ROWS, ROW_BY_ID, HW_PRESETS, PLAT_BY_ID, THEME_KEY,
    state, initState, saveSelections, saveHw, saveWb, getEval, countRunnableForHw,
    buildRecommendedStacks, resetWorkbenchOverridesForModel,
    fmtGB, fmtTB, fmtTiB, fmtTbAsTiB, fmtCtxK, escHtml, showToast,
  } = APP;

  function openWorkbenchForModel(modelId, subTab) {
    if (modelId && ROW_BY_ID[modelId]) {
      resetWorkbenchOverridesForModel(modelId);
    }
    if (subTab) state.wbSubTab = subTab;
    state.tab = "workbench";
    render();
    if (typeof window !== "undefined" && window.scrollTo) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateBasketBar() {
    const selRows = ALL_ROWS.filter(r => state.selected.has(r.id));
    const selGb = selRows.reduce((a, r) => a + r.orig_gb, 0);
    const selTb = selGb / 1000;
    const target = Math.max(1, Number(state.targetTb) || 30);
    const pct = (selTb / target) * 100;

    const sumEl = document.getElementById("selSummary");
    if (sumEl) sumEl.textContent = `✅ 선택 ${selRows.length}종 · ${fmtGB(selGb)} GB (${selTb.toFixed(2)} TB · OS ≈ ${fmtTiB(selGb)} TiB)`;
    const tibHintEl = document.getElementById("targetTibHint");
    if (tibHintEl) tibHintEl.textContent = `(OS ≈ ${fmtTbAsTiB(target)} TiB)`;
    const pctEl = document.getElementById("budgetPct");
    if (pctEl) pctEl.textContent = `${pct.toFixed(1)}%`;
    const bar = document.getElementById("budgetBar");
    if (bar) {
      bar.style.width = `${Math.min(100, pct).toFixed(1)}%`;
      bar.className = "progress-fill" + (pct > 100 ? " over" : pct > 85 ? " warn" : "");
    }
    const onlyBtn = document.getElementById("btnOnlySelGlobal");
    if (onlyBtn) onlyBtn.textContent = state.onlySelected ? "전체 항목 보기" : "체크 항목만 보기";
  }

  function renderTabs() {
    const bar = document.getElementById("tabsBar");
    if (!bar) return;
    const cnts = countRunnableForHw();
    const sheetShort = {
      s1: "1. 일반·MoE·미디어",
      s2: "2. 무검열·Cyber",
      s3: "3. 어댑터·LoRA",
      s4: "4. 데이터셋",
    };
    const primaryTabs = [
      { key: "summary", label: "📊 0. 요약", count: `${ALL_ROWS.length}`, cls: "" },
      { key: "rec", label: "🛠️ 내 PC 맞춤 추천", count: `${cnts.ok}종`, cls: "tab-rec" },
      { key: "workbench", label: "🔬 모델 워크벤치", count: `${cnts.total}종`, cls: "tab-wb" },
      { key: "roadmap", label: "🗺️ 아키텍처 로드맵", count: "2024→2026", cls: "tab-map" },
    ];
    const sheetTabs = SHEETS.map(s => ({
      key: s.key,
      label: `${s.icon} ${sheetShort[s.key] || s.label}`,
      count: `${s.rows.length}`,
      cls: "",
    }));
    const mkBtn = t => `
      <button class="tab-btn ${t.cls} ${state.tab === t.key ? "active" : ""}" data-tab="${t.key}">
        <span>${escHtml(t.label)}</span><span class="tab-cnt">${escHtml(t.count)}</span>
      </button>`;

    bar.innerHTML = `
      <div class="tab-group">${primaryTabs.map(mkBtn).join("")}</div>
      <span class="tab-sep" aria-hidden="true"></span>
      <div class="tab-group">${sheetTabs.map(mkBtn).join("")}</div>
    `;

    bar.querySelectorAll(".tab-btn").forEach(btn => {
      btn.onclick = () => {
        state.tab = btn.dataset.tab;
        state.cat = "전체";
        state.fitFilter = "all";
        state.sortCol = "no";
        state.sortDir = "asc";
        render();
      };
    });
  }

  function bindGlobalEvents(main) {
    // Common checkboxes & workbench/modal launchers across all views
    main.querySelectorAll(".chk").forEach(cb => {
      cb.onchange = () => {
        if (cb.checked) state.selected.add(cb.dataset.id);
        else state.selected.delete(cb.dataset.id);
        saveSelections();
        updateBasketBar();
        const tr = cb.closest("tr");
        if (tr) tr.classList.toggle("selected", cb.checked);
      };
    });
    main.querySelectorAll("[data-open-wb]").forEach(btn => {
      btn.onclick = () => openWorkbenchForModel(btn.dataset.openWb);
    });
    main.querySelectorAll("[data-cmd-id]").forEach(btn => {
      btn.onclick = () => APP.openCmdModal(btn.dataset.cmdId);
    });
  }

  function render() {
    renderTabs();
    const main = document.getElementById("appMain");
    if (!main) return;

    if (state.tab === "summary") {
      main.innerHTML = APP.renderSummary();
      const b1 = document.getElementById("btnSummaryGoWb");
      if (b1) b1.onclick = () => { state.tab = "workbench"; render(); };
      const b2 = document.getElementById("btnGoRec");
      if (b2) b2.onclick = () => { state.tab = "rec"; render(); };
      const b3 = document.getElementById("btnSummaryGoMap");
      if (b3) b3.onclick = () => { state.tab = "roadmap"; render(); };
      bindGlobalEvents(main);
      updateBasketBar();
      return;
    }

    if (state.tab === "roadmap") {
      main.innerHTML = APP.renderRoadmapView();
      bindGlobalEvents(main);
      updateBasketBar();
      return;
    }

    if (state.tab === "workbench") {
      main.innerHTML = APP.renderWorkbench();
      bindWorkbenchEvents(main);
      bindGlobalEvents(main);
      updateBasketBar();
      return;
    }

    if (state.tab === "rec") {
      main.innerHTML = APP.renderRecommender();
      bindRecommenderEvents(main);
      bindGlobalEvents(main);
      updateBasketBar();
      return;
    }

    const sheet = SHEETS.find(s => s.key === state.tab) || SHEETS[0];
    main.innerHTML = APP.renderSheet(sheet);
    bindSheetEvents(main, sheet);
    bindGlobalEvents(main);
    updateBasketBar();
  }

  function bindWorkbenchEvents(main) {
    const selModel = document.getElementById("wbModelSelect");
    if (selModel) selModel.onchange = () => { resetWorkbenchOverridesForModel(selModel.value); render(); };

    main.querySelectorAll("[data-wb-pick]").forEach(btn => {
      btn.onclick = () => { resetWorkbenchOverridesForModel(btn.dataset.wbPick); render(); };
    });

    const toggleSel = document.getElementById("btnWbToggleSel");
    if (toggleSel) toggleSel.onclick = () => {
      if (state.selected.has(state.wbModelId)) state.selected.delete(state.wbModelId);
      else state.selected.add(state.wbModelId);
      saveSelections();
      render();
    };

    const presetQuick = document.getElementById("wbPresetQuick");
    if (presetQuick) presetQuick.onchange = () => {
      const p = HW_PRESETS.find(x => x.id === presetQuick.value);
      if (p) {
        state.hw = { ...p.hw };
        saveHw();
        state.wbEngine = null; state.wbQuantId = null; state.wbKv = null;
        render();
      }
    };

    const goHw = document.getElementById("btnGoHwSetup");
    if (goHw) goHw.onclick = () => { state.tab = "rec"; render(); };

    main.querySelectorAll("[data-wb-sub]").forEach(btn => {
      btn.onclick = () => { state.wbSubTab = btn.dataset.wbSub; render(); };
    });

    main.querySelectorAll("[data-wb-sc]").forEach(card => {
      card.onclick = () => {
        state.wbScenario = card.dataset.wbSc;
        state.wbEngine = null;
        state.wbQuantId = null;
        state.wbKv = null;
        state.wbSpec = null;
        state.wbAttn = "auto";
        state.wbCmdIdx = 0;
        render();
      };
    });

    const resetBtn = document.getElementById("btnResetWbOverrides");
    if (resetBtn) resetBtn.onclick = () => {
      state.wbEngine = null; state.wbQuantId = null; state.wbKv = null; state.wbSpec = null; state.wbAttn = "auto"; state.wbCmdIdx = 0;
      render();
    };

    const selEng = document.getElementById("wbSelEngine");
    if (selEng) selEng.onchange = () => { state.wbEngine = selEng.value; state.wbCmdIdx = 0; render(); };
    const selQuant = document.getElementById("wbSelQuant");
    if (selQuant) selQuant.onchange = () => {
      state.wbQuantId = selQuant.value;
      state.wbEngine = null;
      state.wbKv = null;
      state.wbCmdIdx = 0;
      render();
    };
    const selKv = document.getElementById("wbSelKv");
    if (selKv) selKv.onchange = () => { state.wbKv = selKv.value; render(); };
    const selPrompt = document.getElementById("wbSelPrompt");
    if (selPrompt) selPrompt.onchange = () => { state.wbPromptLen = Number(selPrompt.value); render(); };

    main.querySelectorAll("[data-wb-quant]").forEach(el => {
      el.onclick = () => {
        state.wbQuantId = el.dataset.wbQuant;
        if (el.dataset.wbQuantRig === "1") state.wbScenario = "my_rig";
        state.wbEngine = null;
        state.wbKv = null;
        state.wbCmdIdx = 0;
        render();
      };
    });
    main.querySelectorAll("[data-wb-jump-sub]").forEach(btn => {
      btn.onclick = () => { state.wbSubTab = btn.dataset.wbJumpSub; render(); };
    });
    main.querySelectorAll("[data-wb-eng]").forEach(card => {
      card.onclick = () => { state.wbEngine = card.dataset.wbEng; state.wbCmdIdx = 0; render(); };
    });
    main.querySelectorAll("[data-wb-prompt]").forEach(btn => {
      btn.onclick = () => { state.wbPromptLen = Number(btn.dataset.wbPrompt); render(); };
    });
    main.querySelectorAll("[data-wb-spec]").forEach(card => {
      card.onclick = () => {
        if (card.dataset.disabled === "1") return;
        state.wbSpec = card.dataset.wbSpec;
        render();
      };
    });
    main.querySelectorAll("[data-wb-attn]").forEach(card => {
      card.onclick = () => {
        if (card.dataset.disabled === "1") return;
        state.wbAttn = card.dataset.wbAttn;
        render();
      };
    });
    main.querySelectorAll("[data-wb-kv]").forEach(btn => {
      btn.onclick = () => { state.wbKv = btn.dataset.wbKv; render(); };
    });
    main.querySelectorAll("[data-wb-cmd-idx]").forEach(btn => {
      btn.onclick = () => { state.wbCmdIdx = Number(btn.dataset.wbCmdIdx); render(); };
    });
    const copyCmd = document.getElementById("btnWbCopyCmd");
    if (copyCmd) copyCmd.onclick = async () => {
      const codeEl = document.getElementById("wbCmdCode");
      try { await navigator.clipboard.writeText(codeEl ? codeEl.textContent : ""); showToast("실행 커맨드가 복사되었습니다!"); }
      catch { showToast("복사에 실패했습니다."); }
    };
    main.querySelectorAll("[data-stage-idx]").forEach(g => {
      g.onclick = () => { state.wbActiveStage = Number(g.dataset.stageIdx); render(); };
    });
    const jumpRm = document.getElementById("btnJumpRoadmap");
    if (jumpRm) jumpRm.onclick = () => { state.tab = "roadmap"; render(); };
  }

  function bindRecommenderEvents(main) {
    main.querySelectorAll("[data-preset]").forEach(btn => {
      btn.onclick = () => {
        const p = HW_PRESETS.find(x => x.id === btn.dataset.preset);
        if (p) { state.hw = { ...p.hw }; saveHw(); render(); }
      };
    });
    main.querySelectorAll("[data-hw-plat]").forEach(btn => {
      btn.onclick = () => {
        const np = btn.dataset.hwPlat;
        state.hw.plat = np;
        if (PLAT_BY_ID[np].unified) { state.hw.gpus = 1; if (state.hw.ram < 36) state.hw.ram = 64; state.hw.vram = state.hw.ram; }
        else if (PLAT_BY_ID[np].cpuOnly) { state.hw.gpus = 1; state.hw.vram = 0; if (state.hw.ram < 64) state.hw.ram = 128; }
        else { if (state.hw.vram === 0 || state.hw.vram > 192) state.hw.vram = 24; }
        saveHw(); render();
      };
    });
    main.querySelectorAll("[data-hw-vram]").forEach(btn => { btn.onclick = () => { state.hw.vram = Number(btn.dataset.hwVram); saveHw(); render(); }; });
    main.querySelectorAll("[data-hw-gpus]").forEach(btn => { btn.onclick = () => { state.hw.gpus = Number(btn.dataset.hwGpus); saveHw(); render(); }; });
    main.querySelectorAll("[data-hw-ram]").forEach(btn => {
      btn.onclick = () => {
        state.hw.ram = Number(btn.dataset.hwRam);
        if (PLAT_BY_ID[state.hw.plat].unified) state.hw.vram = state.hw.ram;
        saveHw(); render();
      };
    });
    main.querySelectorAll("[data-hw-ctx]").forEach(btn => { btn.onclick = () => { state.hw.ctx = Number(btn.dataset.hwCtx); saveHw(); render(); }; });
    main.querySelectorAll("[data-hw-mode]").forEach(btn => { btn.onclick = () => { state.hw.mode = btn.dataset.hwMode; saveHw(); render(); }; });
    main.querySelectorAll("[data-rec-dom]").forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.recDom;
        if (id === "all") { state.recDomains = new Set(["all"]); }
        else {
          state.recDomains.delete("all");
          if (state.recDomains.has(id)) state.recDomains.delete(id);
          else state.recDomains.add(id);
          if (state.recDomains.size === 0) state.recDomains.add("all");
        }
        render();
      };
    });
    main.querySelectorAll("[data-add-stack]").forEach(btn => {
      btn.onclick = () => {
        const st = buildRecommendedStacks(state.hw)[Number(btn.dataset.addStack)];
        if (!st) return;
        st.items.forEach(it => state.selected.add(it.r.id));
        saveSelections(); updateBasketBar(); render();
        showToast(`${st.title} (${st.items.length}종)을 장바구니에 담았습니다!`);
      };
    });
    const rsb = document.getElementById("recSearchBox");
    if (rsb) rsb.oninput = () => { state.recSearch = rsb.value; render(); const el = document.getElementById("recSearchBox"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } };
    const rff = document.getElementById("recFitFilter");
    if (rff) rff.onchange = () => { state.recFit = rff.value; render(); };
    const rss = document.getElementById("recSortSel");
    if (rss) rss.onchange = () => { state.recSort = rss.value; render(); };
  }

  function bindSheetEvents(main, sheet) {
    const sb = document.getElementById("searchBox");
    if (sb) sb.oninput = () => { state.search = sb.value; render(); const el = document.getElementById("searchBox"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } };
    const mf = document.getElementById("modFilter");
    if (mf) mf.onchange = () => { state.mod = mf.value; render(); };
    const cf = document.getElementById("catFilter");
    if (cf) cf.onchange = () => { state.cat = cf.value; render(); };
    const ff = document.getElementById("fitFilter");
    if (ff) ff.onchange = () => { state.fitFilter = ff.value; render(); };

    const selVis = document.getElementById("btnSelectVisible");
    if (selVis) selVis.onclick = () => { APP.getFilteredRows(sheet).forEach(r => state.selected.add(r.id)); saveSelections(); render(); showToast("현재 필터 항목을 모두 담았습니다."); };
    const unselVis = document.getElementById("btnUnselectVisible");
    if (unselVis) unselVis.onclick = () => { APP.getFilteredRows(sheet).forEach(r => state.selected.delete(r.id)); saveSelections(); render(); showToast("현재 필터 항목 선택을 해제했습니다."); };

    main.querySelectorAll("th.sortable").forEach(th => {
      th.onclick = () => {
        const col = th.dataset.sort;
        if (state.sortCol === col) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
        else { state.sortCol = col; state.sortDir = col === "orig_gb" ? "desc" : "asc"; }
        render();
      };
    });
  }

  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    const btn = document.getElementById("btnTheme");
    if (btn) btn.textContent = t === "dark" ? "☀️ 라이트모드" : "🌙 다크모드";
    try { localStorage.setItem(THEME_KEY, t); } catch {}
  }

  function bootstrap() {
    initState();

    const targetInput = document.getElementById("targetTb");
    if (targetInput) targetInput.oninput = e => { state.targetTb = Number(e.target.value) || 30; updateBasketBar(); };

    const onlyBtn = document.getElementById("btnOnlySelGlobal");
    if (onlyBtn) onlyBtn.onclick = () => { state.onlySelected = !state.onlySelected; render(); };

    const clearBtn = document.getElementById("btnClearSel");
    if (clearBtn) clearBtn.onclick = () => { state.selected.clear(); saveSelections(); render(); showToast("선택 항목을 초기화했습니다."); };

    const csvBtn = document.getElementById("btnExportCsv");
    if (csvBtn) csvBtn.onclick = () => {
      const selRows = ALL_ROWS.filter(r => state.selected.has(r.id));
      if (!selRows.length) { showToast("먼저 체크박스로 항목을 선택해 주세요."); return; }
      const header = ["시트", "카테고리", "모델명", "모달리티", "원본용량(GB)", "원본정밀도", "추천양자화", "최대컨텍스트", "추천엔진", "HF링크"];
      const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const lines = [header.map(esc).join(",")].concat(selRows.map(r => {
        const ev = getEval(r);
        const ctxStr = ev.ctxInfo && ev.ctxInfo.effCtxK > 0 ? `${fmtCtxK(ev.ctxInfo.effCtxK)} (${ev.kvQuant})` : "-";
        return [r.sheetLabel, r.cat, r.model, r.mod, r.orig_gb, r.prec, ev.quant, ctxStr, ev.eng.primary, r.link_url].map(esc).join(",");
      }));
      const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `open-weight-model-ark-selected-${selRows.length}.csv`;
      a.click();
      showToast(`선택 ${selRows.length}종 CSV를 내려받았습니다.`);
    };

    const shareBtn = document.getElementById("btnShareUrl");
    if (shareBtn) shareBtn.onclick = async () => {
      const parts = [];
      if (state.selected.size > 0) parts.push(`sel=${[...state.selected].join(",")}`);
      if (state.tab === "workbench" && state.wbModelId) parts.push(`wb=${state.wbModelId}`);
      if (!parts.length) { showToast("선택한 모델이 없거나 워크벤치 모델이 지정되지 않았습니다."); return; }
      const url = `${location.origin}${location.pathname}#${parts.join("&")}`;
      try { await navigator.clipboard.writeText(url); showToast("공유 URL이 클립보드에 복사되었습니다!"); }
      catch { location.hash = parts.join("&"); showToast("주소창에 공유 URL이 반영되었습니다."); }
    };

    const themeBtn = document.getElementById("btnTheme");
    if (themeBtn) themeBtn.onclick = () => applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");

    const modalEl = document.getElementById("cmdModal");
    if (modalEl) modalEl.onclick = e => { if (e.target === modalEl) APP.closeCmdModal(); };
    document.addEventListener("keydown", e => { if (e.key === "Escape" && state.modalId) APP.closeCmdModal(); });

    const savedTheme = (() => { try { return localStorage.getItem(THEME_KEY); } catch { return null; } })();
    applyTheme(savedTheme || (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));

    render();
  }

  Object.assign(APP, {
    openWorkbenchForModel,
    updateBasketBar,
    renderTabs,
    render,
    applyTheme,
    bootstrap,
  });

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootstrap);
    else bootstrap();
  }
})();
