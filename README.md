# 2027-01 오픈웨이트 AI 모델 방주 (Open-Weight Model Ark · v4.2)

🇰🇷 **한국어 (현재)** | 🇺🇸 [English (README.en.md)](./README.en.md) · **라이선스**: [MITNC-1.0 (Source-Available)](./LICENSE) · **데이터 스냅샷**: `2027-01-02` (`526종` · `417종` 구동 가능 · `70.64 TB` · `OS ≈ 64.25 TiB`)

> 오픈웨이트 AI 모델·어댑터·데이터셋 **526종**의 원본 가중치 아카이브와, **100% 클릭식**(브라우저 자동 감지 0%) PC 맞춤 추천 · 모델 워크벤치 · Roofline 성능 시뮬레이터 · VS 비교 · SVG 아키텍처 설계도 · **2D 아키텍처·논문 도감 (`/atlas/`)** · **실물 레이어·전문가 내부 해부도 (`/xray/`)** · **LLM/에이전트 정적 데이터셋**을 제공하는 정적 웹앱입니다.

---

## 🚀 사람용 빠른 시작 (Human Quick Start)

- **🏛️ ArkNill 통합 포털 (정본 허브)**: [https://arknill.com/](https://arknill.com/)
- **🌐 라이브 웹 뷰어 (한국어 기본)**: [https://arknill.com/ark/](https://arknill.com/ark/)
- **📐 오픈웨이트 아키텍처·논문 도감 (`/atlas/` · 42 패밀리 · 113편 논문)**: [https://arknill.com/atlas/](https://arknill.com/atlas/)
- **🧬 모델 내부 해부도 (`/xray/` · 129종 실물 safetensors 레이어·전문가 X-Ray)**: [https://arknill.com/xray/](https://arknill.com/xray/)
- **🇺🇸 영문 UI 바로 열기**: [메인 방주 (?lang=en)](https://arknill.com/ark/?lang=en) · [아키텍처 도감 (?lang=en)](https://arknill.com/atlas/?lang=en) · [모델 해부도 (?lang=en)](https://arknill.com/xray/?lang=en)
- **📥 원본 엑셀 다운로드**: [OPEN-WEIGHT-MODEL-ARK-20270102.xlsx](./public/OPEN-WEIGHT-MODEL-ARK-20270102.xlsx)
- **🤝 커뮤니티 참여 및 제보**: [CONTRIBUTING.md](./CONTRIBUTING.md) · [CONTRIBUTORS.md](./CONTRIBUTORS.md) · [GitHub Issues 제보하기](../../issues/new/choose)

### 핵심 기능 9가지 (v4.2)

1. **🌐 전 도메인 카탈로그 & 🏢 회사별 분류 (`526종` · `70.64 TB / 64.25 TiB` · 6개 모달리티)**
   요약 최상단 전체 용량(`TB`/`TiB`) 및 상시 선택 보관함 용량 바, 정규화 개발사 기준 **회사별 리스트 탭(`#/orgs`)**과 원본 HF 계정 검색을 제공하며 프런티어 MoE/Dense LLM·확산 LLM·VLM/OCR·GUI/CUA·이미지/영상/음성·3D/월드·형식수학/바이오(`417종` 구동) + LoRA(`13종`)·데이터셋(`82종`)·보조(`14종`)를 통합 수록했습니다.
2. **🛠️ 100% 클릭식 PC·OS 맞춤 추천 (`43종` 프리셋 + Apple Silicon `M1~M5` 4단 빌더)**
   데스크톱·서버 GPU, **NVIDIA DGX/RTX Spark · Jetson Thor · AMD Strix Halo**에 더해 **Apple Silicon M1~M5 세대 · GPU 코어 비닝 · 유효 RAM · 클러스터링(TB5 RDMA JACCL / TB4 EXO·RPC / 10GbE)** 세부 빌더와 **OS 클릭 선택(Windows · Linux · macOS)**을 지원합니다. 브라우저 자동 감지 API와 외부 CDN 요청을 일절 사용하지 않습니다.
3. **🔬 모델 워크벤치 (`4단계` 시나리오 · `22종` 극한 쥐어짜기·AMD 네이티브·표준 엔진 · OS별 CLI)**
   **극한 오프로드(VRAM+RAM+NVMe)** · **GPU 초압축** · **범용 GGUF·GUI** · **풀VRAM** · **Apple UMA** · **미디어 DiT** 6티어로 직관화한 **`Strata` · `Basalt` · `Project Maya` · `KTransformers` · `Infernix` · `TensorFold` · `Colibri` · `ik_llama.cpp` · `llama.cpp` · `KoboldCpp` · `ExLlamaV3` · `vLLM` · `SGLang` · `MLX` · `ComfyUI`** 15종에 더해, AMD ROCm/HIP 네이티브 7종(**`Gufo` · `Halogen` · `hipfire` · `Crucible` · `Caldera` · `hipEngine` · `Radiance`**)까지 총 22종 엔진의 `Win 네이티브` / `Win (WSL2)` / `Linux` / `macOS` 호환 배지·라이선스 고지와 OS 맞춤 CLI를 실시간 생성합니다.
4. **⚡ Roofline 성능 시뮬레이터 · 문맥 절벽(Context Cliff) & ⚖️ `2~4종` VS 비교**
   하드웨어·엔진·양자화·프롬프트 길이(`512`~`256K`)에 따른 **Decode/Prefill (`tok/s`) · TTFT · TPOT · VRAM/RAM/NVMe 메모리 분배 · 병목 진단**과 컨텍스트 증가에 따른 KV 급증(문맥 절벽)을 물리 모델로 추정하고, **2~4종 모델**을 동일 PC·입출력 조건에서 나란히 VS 비교합니다 *(모든 성능 수치는 Roofline 물리 추정치이며 실측값이 아닙니다)*.
5. **📐 SVG 아키텍처 설계도 (`42종` 패밀리) & 🗺️ 진화 로드맵 (`5개` 트랙)**
   레이어·어텐션·MoE·확산·OCR·3D/월드 구조를 인터랙티브 SVG 설계도로 시각화하고, 2024→2026 `5개` 트랙 진화 로드맵과 Hugging Face `config.json` 및 공식 기술문서 링크를 제공합니다.
6. **🤖 「LLM용 복사」 1-클릭 Markdown & 📊 실시간 원본 용량 계산기**
   추천 결과·워크벤치 분석·VS 비교표·보관함 현황을 현재 PC 조건·공식 출처·추정치 고지·라이선스 범위가 포함된 깔끔한 Markdown으로 로컬 클립보드에 1-클릭 복사합니다 *(외부 API 호출·자동 전송 없음)*. 보관함은 10진법 `GB/TB`와 OS 표기용 `TiB` 병기, CSV/JSON 내보내기, URL 딥링크 공유를 지원합니다.
7. **📈 커뮤니티 실측 벤치마크 참조 (아카라이브 AI 홈랩 ↗ · 원글 링크 아웃 / 정정·옵트아웃 상시 지원)**
   Roofline 물리 추정치와 구분되는 **아카라이브 AI 홈랩 채널** 이용자 공개 실측 기록(`파일럿 20건`)을 원글 링크 아웃(`https://arca.live/b/aihomelab/...`)으로 연결해 참고할 수 있습니다. 원글의 권리는 각 작성자에게 귀속되며 본 저장소의 `MITNC-1.0` 적용 대상이 아닙니다. 수치 정정 및 게시 제외(옵트아웃) 요청은 [GitHub Issues](../../issues/new/choose)로 상시 접수·반영합니다.
8. **📐 오픈웨이트 아키텍처·논문 도감 (`/atlas/` 7탭 MPA · `42종` 2D 구조도 · `417종` 적용 모델 · 구조 그래프 · 회사별 · `5트랙` 로드맵 · `113편` 논문)**
   별도 서브페이지(`/atlas/`)에서 **2D SVG 구조도**(`#/arch`), **24기법 매트릭스 & 1:1 Diff**(`#/matrix`), **아키텍처 적용 모델 417종 전수 리스트**(`#/models`), **구조 유사도·계보 그래프**(`#/graph`), **회사별 채택 아키텍처**(`#/orgs`), **방주에서 이관된 5개 진화 트랙 로드맵**(`#/roadmap`), **모델별 가이드 & 113편 논문 도서관**(`#/papers`)을 제공합니다.
9. **🧬 모델 내부 해부도 (`/xray/` MPA · `138종` 디렉토리 · `129종` safetensors 레이어·전문가 X-Ray & 수술·양자화 시뮬레이터)**
   실제 Hugging Face `safetensors` 헤더와 `config.json`에서 추출한 **129종 모델(전체 디렉토리 138종)**의 층별 텐서·어텐션/선형 믹서·MoE 라우티드/공유 전문가·Engram/PLE 메모리표·MTP·비전 인코더 바이트 비중을 인터랙티브 **레이어 스트립 SVG**로 시각화하고, **층 프루닝 · 전문가 가지치기 · 혼합정밀 양자화 수술 시뮬레이터**, **2모델 구조 비교**, **138종 전체 디렉토리**를 제공합니다.

---

## 🤖 LLM / AI 에이전트용 빠른 시작 (v3.7–v4.0)

브라우저 렌더링 없이 정적 JSON/JSONL·스키마를 직접 읽고 로컬에서 필터링할 수 있습니다.
*(자동화 도구·에이전트는 접근·수집 전 [MITNC-1.0](./LICENSE) 제2조 및 `robots.txt` 정책을 확인해 주세요. 개별 모델·데이터셋은 원제공자 약관을 따릅니다.)*

### 정적 엔드포인트 목록 (정본: `https://arknill.com/ark/`)

| 파일 / 저장소 경로 | 포털 정본 공개 URL | 용도 및 규모 |
|---|---|---|
| [`llms.txt`](./llms.txt) | `https://arknill.com/ark/llms.txt` | LLM·에이전트 진입 인덱스 (범위·엔드포인트·권리 고지) |
| [`public/data/llms-delta.json`](./public/data/llms-delta.json) | `https://arknill.com/ark/data/llms-delta.json` | 증분 폴링용 경량 스냅샷 요약 (`datasetSha256_12` · 최신 릴리스) |
| [`public/data/llms-lookup.json`](./public/data/llms-lookup.json) | `https://arknill.com/ark/data/llms-lookup.json` | 슬러그/ID → JSONL 행·X-Ray 유무 O(1) 라우팅 맵 (526행) |
| [`public/data/llms-catalog.jsonl`](./public/data/llms-catalog.jsonl) | `https://arknill.com/ark/data/llms-catalog.jsonl` | **526행 (~180 KB)** 줄 단위 카탈로그 JSONL (로컬 필터링·저토큰 스트리밍) |
| [`public/data/catalog.json`](./public/data/catalog.json) | `https://arknill.com/ark/data/catalog.json` | 4개 시트 전체 원본 스냅샷 (비고·아키텍처·추론 메타 포함) |
| [`public/data/catalog-index.json`](./public/data/catalog-index.json) | `https://arknill.com/ark/data/catalog-index.json` | 경량 검색·필터용 평탄화 인덱스 (526행) |
| [`public/data/taxonomy.json`](./public/data/taxonomy.json) | `https://arknill.com/ark/data/taxonomy.json` | 엔진 22(AMD 네이티브 7 포함) · 투기 디코딩 9 · 어텐션 10 · 설계도 42 · 로드맵 5 · Roofline 43 |
| [`public/data/arch-atlas.json`](./public/data/arch-atlas.json) | `https://arknill.com/ark/data/arch-atlas.json` | 아키텍처·논문 도감 (42개 패밀리 2D 토폴로지 · 24개 메커니즘 · 113편 1차 논문/리포트) |
| [`public/data/structure-neighbors.v1.json`](./public/data/structure-neighbors.v1.json) | `https://arknill.com/ark/data/structure-neighbors.v1.json` | 구조 유사도·공식 검증 계보 그래프 (47계보 · gzip ≤ 50 KiB) |
| [`public/data/xray-index.json`](./public/data/xray-index.json) | `https://arknill.com/ark/data/xray-index.json` | 모델 내부 해부도 인덱스 (138종 대상 · 129종 실물 safetensors 분해 요약 + `data/xray/<slug>.json`) |
| [`public/data/xray-summary.jsonl`](./public/data/xray-summary.jsonl) | `https://arknill.com/ark/data/xray-summary.jsonl` | **129행** 실물 해부도 경량 JSONL 요약 (LLM·에이전트 스트리밍용) |
| [`public/data/community-benchmarks.json`](./public/data/community-benchmarks.json) | `https://arknill.com/ark/data/community-benchmarks.json` | 커뮤니티 실측 벤치마크 참조 파일럿 20건 (아카라이브 AI 홈랩 ↗ 원글 링크 아웃 · 정정/옵트아웃 상시 지원) |
| [`public/data/manifest.json`](./public/data/manifest.json) | `https://arknill.com/ark/data/manifest.json` | 스키마 버전 · 스냅샷 시각 · 통계 · 파일 바이트/SHA-256 해시 |
| [`public/schemas/*.schema.json`](./schemas/catalog.schema.json) | `https://arknill.com/ark/schemas/catalog.schema.json`<br>`https://arknill.com/ark/schemas/taxonomy.schema.json`<br>`https://arknill.com/ark/schemas/arch-atlas.schema.json`<br>`https://arknill.com/ark/schemas/xray.schema.json`<br>`https://arknill.com/ark/schemas/community-benchmarks.schema.json`<br>`https://arknill.com/ark/schemas/llms-db.schema.json`<br>`https://arknill.com/ark/schemas/structure-neighbors.schema.json` | JSON Schema Draft 2020-12 공개 데이터 계약 |
| [`public/LICENSE.txt`](./LICENSE) | `https://arknill.com/ark/LICENSE.txt` | 저장소 `MITNC-1.0` 라이선스 원문 사본 |

- **하위 호환 데이터 미러**: 기존 GitHub Pages 정적 데이터 경로(`https://arknill.github.io/open-weight-model-ark-202612/data/*`, `schemas/*`)도 계속 유지됩니다.
- **`llms-catalog.jsonl` 행 필드**: `id`, `slug`, `sheet`, `model`, `mod`, `orig_gb`, `prec`, `lic`, `link_url`, 선택 `released`, `inf` (`inf.runnable`, `inf.role` 등 추론 메타 포함)

### 바로 실행하는 `curl` + `jq` 예제

구동 가능(`inf.runnable == true`)하면서 원본 용량이 `40 GB` 이하인 상위 10개 항목을 TSV로 추출합니다:

```bash
curl -sSL https://arknill.com/ark/data/llms-catalog.jsonl \
  | jq -r 'select(.inf?.runnable? == true and .orig_gb <= 40) | [.id, .sheet, .mod, "\(.orig_gb)GB", .prec, .model, .lic, .link_url] | @tsv' \
  | head -n 10
```

### 바로 실행하는 Python 3줄 예제 (표준 라이브러리 전용)

```python
import json, urllib.request
rows = [json.loads(l) for l in urllib.request.urlopen("https://arknill.com/ark/data/llms-catalog.jsonl") if l.strip()]
print([(r["id"], r["slug"], r["model"], r["orig_gb"], r["inf"]["role"], r["link_url"]) for r in rows if r.get("inf", {}).get("runnable") and r["orig_gb"] <= 40][:5])
```

---

## 📊 시트별 원본 가중치 요약 (`10진법 · 1 TB = 1,000 GB`)

```text
시트명                            종수        원본 용량 (GB)    원본 용량 (TB)
------------------------------------------------------------------------------
1. 일반·초대형 MoE·전 도메인     380종          58,593.11 GB          58.59 TB
2. 무검열·Cyber LLM               51종          11,498.82 GB          11.50 TB
3. 어댑터·LoRA                    13종              18.36 GB           0.02 TB
4. 데이터셋                       82종             529.87 GB           0.53 TB
------------------------------------------------------------------------------
전체 합계                        526종          70,640.16 GB          70.64 TB
```

> 참고: 전체 합계 `70.64 TB`(10진법 · HDD 제조사 기준)는 Windows/OS 2진법 표기 기준 약 **`64.25 TiB`**(`1 TiB = 1,024⁴ B`)이며, 웹 뷰어 보관함에서 두 단위를 함께 표시합니다. (`2026-12-18` 엑셀 기준선 434종 + 독립 증분 레이어 `pipeline/catalog-additions.json` 92종 합산)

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
