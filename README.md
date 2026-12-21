# 2026-12 오픈웨이트 AI 모델 방주 (Open-Weight Model Ark · v3.8)

🇰🇷 **한국어 (현재)** | 🇺🇸 [English (README.en.md)](./README.en.md) · **라이선스**: [MITNC-1.0 (Source-Available)](./LICENSE) · **데이터 스냅샷**: `2026-12-18` (`434종` · `327종` 구동 가능 · `50.92 TB`)

> 오픈웨이트 AI 모델·어댑터·데이터셋 **434종**의 원본 가중치 아카이브와, **100% 클릭식**(브라우저 자동 감지 0%) PC 맞춤 추천 · 모델 워크벤치 · Roofline 성능 시뮬레이터 · VS 비교 · SVG 아키텍처 설계도 · **LLM/에이전트 정적 데이터셋**을 제공하는 정적 웹앱입니다.

---

## 🚀 사람용 빠른 시작 (Human Quick Start)

- **🌐 라이브 웹 뷰어 (한국어 기본)**: [https://arknill.github.io/open-weight-model-ark-202612/](https://arknill.github.io/open-weight-model-ark-202612/)
- **🇺🇸 영문 UI 바로 열기**: [https://arknill.github.io/open-weight-model-ark-202612/?lang=en](https://arknill.github.io/open-weight-model-ark-202612/?lang=en)
- **📥 원본 엑셀 다운로드**: [OPEN-WEIGHT-MODEL-ARK-20261218.xlsx](./public/OPEN-WEIGHT-MODEL-ARK-20261218.xlsx)
- **🤝 커뮤니티 참여 및 제보**: [CONTRIBUTING.md](./CONTRIBUTING.md) · [CONTRIBUTORS.md](./CONTRIBUTORS.md) · [GitHub Issues 제보하기](../../issues/new/choose)

### 핵심 기능 7가지 (v3.8)

1. **🌐 전 도메인 카탈로그 (`434종` 수록 · `327종` 구동 가능 · 6개 모달리티)**
   프런티어 MoE/Dense LLM(`Mistral 5 NemoChonk` · `Amazon Ergo 1.1T` · `Command A+`), 확산/Flow LLM(`DiffusionGemma` · `LLaDA 2.2` · `FLUNG-8B`), 전모달 VLM·RAG·전용 OCR(`PaddleOCR-VL-1.8` · `DeepSeek-OCR-2` · `MinerU2.5-Pro`), GUI/CUA 에이전트(`OpenCUA` · `Fara 1.5`), 이미지·영상·음성, 3D·비전 기하·월드 모델(`TRELLIS.2-4B` · `Cosmos3-Super`), 형식수학·바이오(`DeepSeek-Math-V2` · `Boltz-2`)와 어댑터/LoRA(`13종`)·데이터셋(`82종`)·보조 드래프터(`12종`)를 통합 수록했습니다.
2. **🛠️ 100% 클릭식 PC 맞춤 추천 (`43종` PC/UMA·클러스터 프리셋)**
   데스크톱·서버 GPU부터 **NVIDIA DGX Spark(최대 8대) · RTX Spark · Jetson Thor · Apple Silicon Mac(Thunderbolt 5 최대 4대) · AMD Strix Halo** 등 통합 메모리(UMA) 및 멀티 노드 클러스터까지 마우스 클릭만으로 매칭합니다. 브라우저 하드웨어·화면·언어 자동 감지 API와 외부 CDN 요청을 일절 사용하지 않습니다.
3. **🔬 모델 워크벤치 (`4단계` 시나리오 · `13종` 커스텀·표준 엔진)**
   **최저 구동 컷(초저비트/RAM·NVMe 오프로드)** · **실용 하이브리드(4비트 하한)** · **내 현재 PC 맞춤** · **최상 컨디션** 4가지 시나리오를 비교하고, **`Strata` · `Basalt` · `Project Maya` · `Infernix` · `TensorFold` · `Colibri` · `ik_llama.cpp` · `llama.cpp` · `vLLM` · `SGLang` · `ExLlamaV3` · `MLX` · `ComfyUI`** 13종 엔진과 투기적 디코딩(`9종`) · 어텐션 커널(`10종`) · KV 정밀도 조합 및 로컬(`127.0.0.1`) 실행 예시 CLI를 실시간 생성합니다.
4. **⚡ Roofline 성능 시뮬레이터 · 문맥 절벽(Context Cliff) & ⚖️ `2~4종` VS 비교**
   하드웨어·엔진·양자화·프롬프트 길이(`512`~`256K`)에 따른 **Decode/Prefill (`tok/s`) · TTFT · TPOT · VRAM/RAM/NVMe 메모리 분배 · 병목 진단**과 컨텍스트 증가에 따른 KV 급증(문맥 절벽)을 물리 모델로 추정하고, **2~4종 모델**을 동일 PC·입출력 조건에서 나란히 VS 비교합니다 *(모든 성능 수치는 Roofline 물리 추정치이며 실측값이 아닙니다)*.
5. **📐 SVG 아키텍처 설계도 (`41종` 패밀리) & 🗺️ 진화 로드맵 (`5개` 트랙)**
   레이어·어텐션·MoE·확산·OCR·3D/월드 구조를 인터랙티브 SVG 설계도로 시각화하고, 2024→2026 `5개` 트랙 진화 로드맵과 Hugging Face `config.json` 및 공식 기술문서 링크를 제공합니다.
6. **🤖 「LLM용 복사」 1-클릭 Markdown & 📊 실시간 원본 용량 계산기**
   추천 결과·워크벤치 분석·VS 비교표·보관함 현황을 현재 PC 조건·공식 출처·추정치 고지·라이선스 범위가 포함된 깔끔한 Markdown으로 로컬 클립보드에 1-클릭 복사합니다 *(외부 API 호출·자동 전송 없음)*. 보관함은 10진법 `GB/TB`와 OS 표기용 `TiB` 병기, CSV/JSON 내보내기, URL 딥링크 공유를 지원합니다.
7. **📈 커뮤니티 실측 벤치마크 참조 (아카라이브 AI 홈랩 ↗ · 원글 링크 아웃 / 정정·옵트아웃 상시 지원)**
   Roofline 물리 추정치와 구분되는 **아카라이브 AI 홈랩 채널** 이용자 공개 실측 기록(`파일럿 20건`)을 원글 링크 아웃(`https://arca.live/b/aihomelab/...`)으로 연결해 참고할 수 있습니다. 원글의 권리는 각 작성자에게 귀속되며 본 저장소의 `MITNC-1.0` 적용 대상이 아닙니다. 수치 정정 및 게시 제외(옵트아웃) 요청은 [GitHub Issues](../../issues/new/choose)로 상시 접수·반영합니다.

---

## 🤖 LLM / AI 에이전트용 빠른 시작 (v3.7–v3.8)

브라우저 렌더링 없이 정적 JSON/JSONL·스키마를 직접 읽고 로컬에서 필터링할 수 있습니다.
*(자동화 도구·에이전트는 접근·수집 전 [MITNC-1.0](./LICENSE) 제2조 및 `robots.txt` 정책을 확인해 주세요. 개별 모델·데이터셋은 원제공자 약관을 따릅니다.)*

### 정적 엔드포인트 목록

| 파일 / 저장소 경로 | GitHub Pages 공개 URL | 용도 및 규모 |
|---|---|---|
| [`llms.txt`](./llms.txt) | `https://arknill.github.io/open-weight-model-ark-202612/llms.txt` | LLM·에이전트 진입 인덱스 (범위·엔드포인트·권리 고지) |
| [`public/data/llms-catalog.jsonl`](./public/data/llms-catalog.jsonl) | `https://arknill.github.io/open-weight-model-ark-202612/data/llms-catalog.jsonl` | **434행 (~100 KB)** 줄 단위 카탈로그 JSONL (로컬 필터링·저토큰 스트리밍) |
| [`public/data/catalog.json`](./public/data/catalog.json) | `https://arknill.github.io/open-weight-model-ark-202612/data/catalog.json` | 4개 시트 전체 원본 스냅샷 (비고·아키텍처·추론 메타 포함) |
| [`public/data/catalog-index.json`](./public/data/catalog-index.json) | `https://arknill.github.io/open-weight-model-ark-202612/data/catalog-index.json` | 경량 검색·필터용 평탄화 인덱스 (434행) |
| [`public/data/taxonomy.json`](./public/data/taxonomy.json) | `https://arknill.github.io/open-weight-model-ark-202612/data/taxonomy.json` | 엔진 13 · 투기 디코딩 9 · 어텐션 10 · 설계도 41 · 로드맵 5 · Roofline 43 |
| [`public/data/community-benchmarks.json`](./public/data/community-benchmarks.json) | `https://arknill.github.io/open-weight-model-ark-202612/data/community-benchmarks.json` | 커뮤니티 실측 벤치마크 참조 파일럿 20건 (아카라이브 AI 홈랩 ↗ 원글 링크 아웃 · 정정/옵트아웃 상시 지원) |
| [`public/data/manifest.json`](./public/data/manifest.json) | `https://arknill.github.io/open-weight-model-ark-202612/data/manifest.json` | 스키마 버전 · 스냅샷 시각 · 통계 · 파일 바이트/SHA-256 해시 |
| [`public/schemas/*.schema.json`](./schemas/catalog.schema.json) | `https://arknill.github.io/open-weight-model-ark-202612/schemas/catalog.schema.json`<br>`https://arknill.github.io/open-weight-model-ark-202612/schemas/taxonomy.schema.json`<br>`https://arknill.github.io/open-weight-model-ark-202612/schemas/community-benchmarks.schema.json` | JSON Schema Draft 2020-12 공개 데이터 계약 |
| [`public/LICENSE.txt`](./LICENSE) | `https://arknill.github.io/open-weight-model-ark-202612/LICENSE.txt` | 저장소 `MITNC-1.0` 라이선스 원문 사본 |

- **`llms-catalog.jsonl` 행 필드**: `id`, `slug`, `sheet`, `model`, `mod`, `orig_gb`, `prec`, `lic`, `link_url`, `inf` (`inf.runnable`, `inf.role` 등 추론 메타 포함)

### 바로 실행하는 `curl` + `jq` 예제

구동 가능(`inf.runnable == true`)하면서 원본 용량이 `40 GB` 이하인 상위 10개 항목을 TSV로 추출합니다:

```bash
curl -sSL https://arknill.github.io/open-weight-model-ark-202612/data/llms-catalog.jsonl \
  | jq -r 'select(.inf?.runnable? == true and .orig_gb <= 40) | [.id, .sheet, .mod, "\(.orig_gb)GB", .prec, .model, .lic, .link_url] | @tsv' \
  | head -n 10
```

### 바로 실행하는 Python 3줄 예제 (표준 라이브러리 전용)

```python
import json, urllib.request
rows = [json.loads(l) for l in urllib.request.urlopen("https://arknill.github.io/open-weight-model-ark-202612/data/llms-catalog.jsonl") if l.strip()]
print([(r["id"], r["slug"], r["model"], r["orig_gb"], r["inf"]["role"], r["link_url"]) for r in rows if r.get("inf", {}).get("runnable") and r["orig_gb"] <= 40][:5])
```

---

## 📊 시트별 원본 가중치 요약 (`10진법 · 1 TB = 1,000 GB`)

```text
시트명                            종수        원본 용량 (GB)    원본 용량 (TB)
------------------------------------------------------------------------------
1. 일반·초대형 MoE·전 도메인     295종          40,753.64 GB          40.75 TB
2. 무검열·Cyber LLM               44종           9,619.86 GB           9.62 TB
3. 어댑터·LoRA                    13종              18.36 GB           0.02 TB
4. 데이터셋                       82종             529.87 GB           0.53 TB
------------------------------------------------------------------------------
전체 합계                        434종          50,921.73 GB          50.92 TB
```

> 참고: 전체 합계 `50.92 TB`(10진법 · HDD 제조사 기준)는 Windows/OS 2진법 표기 기준 약 **`46.31 TiB`**(`1 TiB = 1,024⁴ B`)이며, 웹 뷰어 보관함에서 두 단위를 함께 표시합니다.

## 📐 용량 산정 및 라이선스 정규화 기준

1. **원본 가중치 최우선 (`10진법 · 1 GB = 10⁹ B`)**: 공식 BF16/FP16 원본 레포를 기준으로 집계했습니다. 공식 BF16이 없는 네이티브 FP8/MXFP4/INT4 모델(`DeepSeek-V4*`, `Kimi-K3.1/K2.5`, `Mistral 5 NemoChonk`, `Amazon Ergo MXFP4`, `gpt-oss-120b/20b` 등)은 공식 네이티브 원본을 채택했습니다.
2. **단일벌 정밀도 필터 & 복합 레포 표시**: 중복 포맷(`original/` · `metal/` · `consolidated` · `ONNX` · `.pt` · `.nemo`)은 제거해 단일벌 기준으로 계상했으며, 멀티 판본이 혼재된 복합 레포(`Vidu-S3` · `RWKV-7 G1` · `MMAudio` 등)와 원본 BF16 미공개 항목은 표와 웹 뷰어에 명시했습니다.
3. **라이선스·게이트 정규화**: `cc-by-nc-4.0`/`sa` 비상업, 매출/MAU 제한 약관(`Mistral 5` $1B · `Chandra` $2M · `LFM` $10M 등), 수동/자동 게이트(`gated:manual`/`auto`)를 일괄 정규화해 표기했습니다.

---

## 💻 로컬 개발 및 검증

Node.js 22+, `pnpm` 10+, Python 3(표준 라이브러리 전용) 환경에서 아래 명령으로 실행·검증할 수 있습니다.

```bash
pnpm install --frozen-lockfile
pnpm dev             # Vite 로컬 개발 서버 실행
pnpm data:validate   # 공개 카탈로그 무결성·스키마·누출 스캔 (Python 3)
pnpm typecheck       # TypeScript 엄격 타입체크 (tsc --noEmit)
pnpm test            # Vitest 코어 회귀 · 프라이버시/누출 게이트 테스트
pnpm build           # 프로덕션 정적 번들 빌드 (dist/)
```

---

## 🤝 커뮤니티 참여 및 기여자 등재

- **코딩 없이 제보하기 ([GitHub Issues](../../issues/new/choose))**: 신규 모델·데이터셋 제보, 용량·스펙·링크 정정, 실측 `tok/s` 공유, 일반 피드백·UI/번역 제보 양식을 제공합니다.
- **코드 PR**: UI·추론 엔진·검증 코드 PR은 **`v3` 브랜치**를 대상으로 받습니다. PR 단계에서는 읽기 전용 검증 CI만 실행되며, 라이브 배포는 메인테이너 검수 후 `main` 병합 시에만 수행됩니다.
- **기여자 등재**: 외부 커뮤니티 피드백 제보자도 본인 GitHub 아이디 제공 및 동의 시 메인테이너 수동 승인으로 [CONTRIBUTORS.md](./CONTRIBUTORS.md)와 저장소 기여자 목록에 등재할 수 있습니다. 자세한 절차는 [CONTRIBUTING.md](./CONTRIBUTING.md)를 참고해 주세요.

## 📄 라이선스

이 저장소의 코드·문서·웹 뷰어·편찬 데이터는 **[MITNC-1.0](./LICENSE)** (MIT + No Claude, 소스 공개) 라이선스를 따르며, 수록된 각 오픈웨이트 모델 및 데이터셋의 원본 가중치·데이터는 해당 제공처의 약관을 따릅니다. 또한 `public/data/community-benchmarks.json`에서 원글 링크로 참조하는 외부 커뮤니티 실측 게시글의 권리는 각 원작성자에게 귀속되며 `MITNC-1.0` 적용 대상이 아닙니다.
