/* Dynamic SVG Architecture Blueprint Schematic & 2024->2026 Interactive Evolution Roadmap */
(function () {
  const APP = window.ARK_APP;
  const { TAX, ROW_BY_NAME, ALL_ROWS, escHtml } = APP;

  const STAGE_COLORS = {
    input:  { fill: "#eff6ff", stroke: "#3b82f6", text: "#1e3a8a", badge: "INPUT" },
    memory: { fill: "#f5f3ff", stroke: "#8b5cf6", text: "#4c1d95", badge: "O(1) MEM" },
    mixer:  { fill: "#ecfeff", stroke: "#06b6d4", text: "#155e75", badge: "LINEAR/SSM" },
    attn:   { fill: "#fefce8", stroke: "#eab308", text: "#713f12", badge: "ATTENTION" },
    loop:   { fill: "#fff7ed", stroke: "#f97316", text: "#7c2d12", badge: "3× LOOP" },
    moe:    { fill: "#fdf2f8", stroke: "#ec4899", text: "#831843", badge: "SPARSE MoE" },
    dense:  { fill: "#f0fdf4", stroke: "#22c55e", text: "#14532d", badge: "DENSE FFN" },
    head:   { fill: "#f1f5f9", stroke: "#64748b", text: "#0f172a", badge: "HEAD / SPEC" },
  };

  function stageImpactExplain(stage, arch) {
    switch (stage.kind) {
      case "memory":
        return `<strong>메모리/오프로드 영향:</strong> ${escHtml(stage.title)}는 토큰당 극소수 행만 O(1) 조회하므로 호스트 RAM이나 NVMe Direct I/O에 배치해도 대역폭 병목이 훨씬 완만합니다.`;
      case "mixer":
        return `<strong>KV 캐시 &amp; 프리필 영향:</strong> 선형/SSM 재귀 믹서(${escHtml(stage.title)})는 컨텍스트가 길어져도 고정 크기 상태만 유지해 O(L) 프리필과 초저 KV 캐시를 달성합니다.`;
      case "attn":
        return `<strong>어텐션 &amp; 문맥 회상:</strong> ${escHtml(stage.title)} 단계가 장거리 문맥 회상과 KV 캐시 크기를 결정합니다. (${escHtml(arch.kvNote)})`;
      case "loop":
        return `<strong>순환 깊이 증폭:</strong> 물리 가중치를 3회 반복 재사용해 디스크/VRAM 용량은 컴팩트하게 유지하면서 48층 깊이의 추론력을 확보합니다. 루프 코어를 VRAM에 최우선 상주하세요.`;
      case "moe":
        return `<strong>MoE 라우팅 &amp; 오프로드 핵심:</strong> 전체 파라미터 대비 활성 파라미터 비율이 작아, 핫(Hot) 전문가를 VRAM ExpertCache에 두고 나머지를 RAM 오프로드하는 Strata/Basalt/Maya/ik_llama 방식에 최적입니다.`;
      case "dense":
        return `<strong>밀집 연산 블록:</strong> 모든 파라미터가 매 토큰 활성화됩니다. 풀 VRAM 상주 시 최고 효율이며, NVFP4/FP8/EXL3/Q4 양자화와 블록 드래프팅(DFlash2/DSpine) 조합 효과가 큽니다.`;
      case "head":
        return `<strong>출력 &amp; 투기적 디코딩:</strong> ${escHtml(stage.sub)} 경로를 통해 메모리 대역폭 병목(Decode)을 1.4~3.0×까지 돌파할 수 있습니다.`;
      default:
        return `<strong>입력 파이프라인:</strong> ${escHtml(stage.sub)} — VLM/멀티모달 모델의 경우 비전 인코더(mmproj) 약 1~3GB가 VRAM에 추가 상주합니다.`;
    }
  }

  function renderArchBlueprintSvg(row, arch, activeIdx = 0) {
    if (!arch || !arch.stages || !arch.stages.length) {
      return `<div class="empty">이 항목은 독립 아키텍처 다이어그램 대상이 아닙니다.</div>`;
    }
    const stages = arch.stages;
    const boxW = 168;
    const boxH = 88;
    const gap = 30;
    const padX = 20;
    const padY = 26;
    const totalW = padX * 2 + stages.length * boxW + (stages.length - 1) * gap;
    const hasLoop = stages.some(s => s.kind === "loop");
    const totalH = padY * 2 + boxH + (hasLoop ? 34 : 14);

    const nodesSvg = stages.map((st, idx) => {
      const x = padX + idx * (boxW + gap);
      const y = padY;
      const c = STAGE_COLORS[st.kind] || STAGE_COLORS.head;
      const isAct = idx === activeIdx;
      const strokeW = isAct ? 3.2 : 1.8;
      const arrow = idx < stages.length - 1
        ? `<line x1="${x + boxW + 2}" y1="${y + boxH / 2}" x2="${x + boxW + gap - 4}" y2="${y + boxH / 2}" stroke="#64748b" stroke-width="2" marker-end="url(#arkArrow)"/>`
        : "";
      const loopArc = st.kind === "loop"
        ? `<path d="M ${x + boxW - 22} ${y + boxH} C ${x + boxW - 22} ${y + boxH + 26}, ${x + 22} ${y + boxH + 26}, ${x + 22} ${y + boxH + 2}" fill="none" stroke="#f97316" stroke-width="2.2" stroke-dasharray="4 3" marker-end="url(#arkArrowLoop)"/>
           <text x="${x + boxW / 2}" y="${y + boxH + 29}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#ea580c">×3 Loop Recurrence</text>`
        : "";
      // Wrap subtitle into 2 lines max
      const subStr = String(st.sub || "");
      const cut = subStr.length > 26 ? subStr.slice(0, 26) : subStr;
      const sub2 = subStr.length > 26 ? subStr.slice(26, 52) + (subStr.length > 52 ? "…" : "") : "";

      return `
        <g class="bp-stage-node" data-stage-idx="${idx}" style="cursor:pointer;">
          <rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="11" fill="${c.fill}" stroke="${c.stroke}" stroke-width="${strokeW}"/>
          ${isAct ? `<rect x="${x - 3}" y="${y - 3}" width="${boxW + 6}" height="${boxH + 6}" rx="13" fill="none" stroke="${c.stroke}" stroke-width="1.5" opacity="0.45"/>` : ""}
          <rect x="${x + 9}" y="${y + 8}" width="78" height="16" rx="8" fill="${c.stroke}"/>
          <text x="${x + 48}" y="${y + 19}" text-anchor="middle" font-size="9" font-weight="800" fill="#ffffff">${escHtml(c.badge)}</text>
          <text x="${x + 10}" y="${y + 42}" font-size="11.5" font-weight="800" fill="${c.text}">${escHtml(st.title.slice(0, 19))}</text>
          <text x="${x + 10}" y="${y + 59}" font-size="9.5" fill="#334155">${escHtml(cut)}</text>
          ${sub2 ? `<text x="${x + 10}" y="${y + 73}" font-size="9.5" fill="#334155">${escHtml(sub2)}</text>` : ""}
        </g>
        ${arrow}
        ${loopArc}
      `;
    }).join("");

    const svg = `
      <svg viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" role="img" aria-label="${escHtml(row.model)} 아키텍처 설계도">
        <defs>
          <marker id="arkArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b"/>
          </marker>
          <marker id="arkArrowLoop" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#f97316"/>
          </marker>
        </defs>
        ${nodesSvg}
      </svg>
    `;

    const curStage = stages[activeIdx] || stages[0];
    return `
      <div class="bp-svg-wrap">${svg}</div>
      <div class="bp-stage-detail">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
          <strong>🔎 선택 블록 [${activeIdx + 1}/${stages.length}]: ${escHtml(curStage.title)}</strong>
          <span class="tiny-meta">위 설계도에서 각 블록을 클릭하면 추론·메모리 영향을 확인할 수 있습니다</span>
        </div>
        <div>${stageImpactExplain(curStage, arch)}</div>
      </div>
    `;
  }

  function renderRoadmapView() {
    const tracks = TAX.roadmap || [];
    const engines = Object.values(TAX.engines || {});

    const tracksHtml = tracks.map(tr => `
      <section class="rm-track">
        <h2 style="margin:0 0 4px;">${escHtml(tr.title)}</h2>
        <div class="tiny-meta">${escHtml(tr.sub)}</div>
        <div class="rm-nodes">
          ${tr.nodes.map(nd => {
            const matchedRows = [];
            (nd.sampleModels || []).forEach(name => {
              if (ROW_BY_NAME[name]) matchedRows.push(ROW_BY_NAME[name]);
            });
            // Also count total archive models in these families
            const famSet = new Set(nd.families || []);
            const famCount = ALL_ROWS.filter(r => r.arch && famSet.has(r.arch.family)).length;
            return `
              <div class="rm-node">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <span class="rm-era">${escHtml(nd.era)}</span>
                  ${famCount > 0 ? `<span class="tiny-meta">아카이브 ${famCount}종</span>` : ""}
                </div>
                <h4>${escHtml(nd.title)}</h4>
                <p>${escHtml(nd.desc)}</p>
                <div class="rm-models">
                  ${matchedRows.map(r => `<button class="rm-model-chip" data-open-wb="${r.id}" title="워크벤치에서 설계도·시나리오 열기">🔬 ${escHtml(r.model.replace(" (+M3.1-Flash)", "").replace(" Instruct", ""))}</button>`).join("")}
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </section>
    `).join("");

    const engTableHtml = `
      <section class="card">
        <h2>⚙️ 2026 오픈웨이트 추론 엔진 생태계 비교 (공식 저장소 링크)</h2>
        <p class="tiny-meta" style="margin:0 0 10px;">vLLM·llama.cpp 범용 엔진을 넘어, 초대형 MoE 오프로딩·Blackwell W4A4·EXL3·NVMe 스트리밍을 담당하는 2026 커스텀 엔진 생태계 요약입니다.</p>
        <div class="table-wrap" style="box-shadow:none;">
          <table>
            <thead>
              <tr>
                <th>엔진</th>
                <th>분류</th>
                <th>지원 포맷 · 최저 비트</th>
                <th>오프로드 · NVMe</th>
                <th>지원 투기적 디코딩</th>
                <th>핵심 특징 &amp; 주의점</th>
              </tr>
            </thead>
            <tbody>
              ${engines.map(e => `
                <tr>
                  <td><a href="${escHtml(e.url)}" target="_blank" rel="noopener"><strong>${escHtml(e.name)} ↗</strong></a></td>
                  <td><span class="badge ${e.group === "custom_moe" ? "b-custom" : e.group === "gguf" ? "b-nat" : "b-bf16"}">${escHtml(e.groupLabel)}</span></td>
                  <td style="font-size:.77rem;">${escHtml(e.formats.join(" · "))}<div class="tiny-meta">최저 ~${e.minBpw} bpw</div></td>
                  <td class="center" style="font-size:.77rem;">${e.supportsOffload ? (e.expertCache ? "✅ ExpertCache" : "✅ RAM 오프로드") : "풀VRAM/TP"}<div class="tiny-meta">${e.supportsNvme ? "NVMe 스트리밍 지원" : "-"}</div></td>
                  <td style="font-size:.76rem;">${e.specMethods.filter(s => s !== "none").map(s => TAX.specDecoders[s]?.short || s).join(", ") || "-"}</td>
                  <td class="note-cell">${escHtml(e.tagline)}<div style="margin-top:2px;color:var(--warn);">${escHtml(e.caveat)}</div></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;

    return `
      <div class="card">
        <h2>🗺️ 2024 → 2026 오픈웨이트 아키텍처 &amp; 추론 엔진 진화 로드맵</h2>
        <p class="tiny-meta" style="margin:0;">어텐션(GQA→SWA→MLA→GDN/Mamba-2/KDA), MoE/조건부 메모리(Engram·Looped), 투기적 디코딩(MTP→DFlash2→DSpine/DSpark/DMTP), 커스텀 엔진(Strata/Basalt/Maya/Infernix/TensorFold)의 계보를 한눈에 보고, 각 모델 칩을 클릭해 바로 <strong>🔬 모델 워크벤치</strong>에서 설계도와 예상 성능을 확인할 수 있습니다.</p>
      </div>
      ${tracksHtml}
      ${engTableHtml}
    `;
  }

  Object.assign(APP, {
    renderArchBlueprintSvg,
    renderRoadmapView,
  });
})();
