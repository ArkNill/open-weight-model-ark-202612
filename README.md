# 2026-12 오픈웨이트 AI 모델 & 데이터셋 마스터 아카이브 (`434종` · 원본 가중치 기준)

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

- **인터랙티브 웹 뷰어 (모델 워크벤치 · 커스텀 엔진 시나리오 · 성능 시뮬레이터 · 아키텍처 설계도)**: [https://arknill.github.io/open-weight-model-ark-202612/](https://arknill.github.io/open-weight-model-ark-202612/)
- **원본 엑셀 다운로드**: [OPEN-WEIGHT-MODEL-ARK-20261218.xlsx](./public/OPEN-WEIGHT-MODEL-ARK-20261218.xlsx)
- **커뮤니티 기여 및 제보**: [CONTRIBUTING.md](./CONTRIBUTING.md) · [CONTRIBUTORS.md](./CONTRIBUTORS.md) · [신규 모델/정정/실측 제보하기](../../issues/new/choose)

## 주요 기능 (v2.1 전 도메인 확장 · 2026-12-18)
- **🌐 전 도메인 확장 (`434종` · 6개 모달리티)**: 12월 프런티어 MoE(`Mistral 5 NemoChonk` · `Amazon Ergo 1.1T` · `Command A+` · `Muse-Glimmer-30B`), **확산/Flow LLM(`DiffusionGemma` · `LLaDA 2.2` · `FLUNG-8B`)**, 차세대 전모달 RAG(`Qwen3-VL` · `EmbeddingGemma 2` · `WeMM-Embedding-Omni` · `BGE-M3`), **전용 OCR(`PaddleOCR-VL-1.8` · `DeepSeek-OCR-2` · `GLM-OCR` · `MinerU2.5-Pro` · `LightOnOCR-3`)**, **GUI/CUA 에이전트(`OpenCUA` · `Fara 1.5` · `Holo4` · `Sico-GUI`)**, **3D(`TRELLIS.2-4B` · `Hunyuan3D-2.1`)**, **비전 기하(`Depth-Anything-3` · `VGGT-1B` · `SAM 3` · `DINOv3`)**, **월드 모델(`Cosmos3-Super` · `Matrix-Game-4.0`)**, **VLA · 형식수학 · 바이오 과학(`DeepSeek-Math-V2` · `Leanstral-1.5` · `Evo 2` · `Boltz-2`)**까지 총망라했습니다.
- **🔬 모델 워크벤치 (4단계 시나리오 · 커스텀 추론 엔진)**: 모델을 선택하면 최상 풀VRAM 스펙뿐 아니라 **🔥 똥꼬쇼 최저 구동 컷(초저비트/RAM·NVMe 오프로드)** · **⚖️ 실용 하이브리드(4비트 하한)** · **🖥️ 내 현재 PC 맞춤** · **👑 최상 컨디션** 4가지 시나리오를 비교하고, **`Strata` · `Basalt` · `Project Maya` · `Infernix` · `TensorFold` · `Colibri` · `ik_llama.cpp` · `llama.cpp` · `vLLM` · `SGLang` · `ExLlamaV3` · `MLX` · `ComfyUI`** 등 커스텀·표준 엔진별 설정을 시뮬레이션할 수 있습니다.
- **⚡ 예상 퍼포먼스 시뮬레이터 (Roofline 물리 추정)**: 선택한 하드웨어·엔진·양자화·프롬프트 길이(`512`~`256K`)에 맞춰 **Decode (`tok/s`) · Prefill (`tok/s`) · TTFT (`ms/s`) · TPOT (`ms/tok`) · 메모리 계층 분배(VRAM/RAM/NVMe) · 병목 진단**을 투명한 공식과 함께 추정합니다.
- **🚀 투기적 디코딩 & 어텐션 선택기**: 모델·엔진별 호환 **투기적 디코딩(`Native MTP` · `DFlash2` · `DSpine` · `DSpark` · `DMTP` · `LiLiCorr` · `EAGLE-3` · `N-gram`)** 및 **어텐션 커널(`FA4` · `FA3` · `FA2` · `FlashMLA` · `FlashInfer` · `Chunked GDN / PV8` · `SageAttention`) + KV 정밀도**를 클릭으로 선택하면 성능 추정치와 CLI 실행 커맨드가 실시간 갱신됩니다.
- **📐 SVG 아키텍처 설계도 (41개 패밀리) & 🗺️ 2024→2026 진화 로드맵 (5개 트랙)**: 각 모델의 레이어·어텐션·MoE·확산·OCR·3D/월드 구조를 인터랙티브 SVG 설계도로 시각화하고, Hugging Face `config.json` 원문 및 공식 기술문서 링크를 제공합니다.
- **🛠️ 내 PC 맞춤 추천 (100% 마우스 클릭 · 하드웨어 자동 감지 없음)** & **📊 실시간 원본 보관 용량 계산기**: 43종 프리셋(데스크톱·서버·**NVIDIA DGX Spark 최대 8대 / RTX Spark / Jetson Thor · Apple Silicon Mac Thunderbolt 5 최대 4대 · AMD Strix Halo 등 UMA 디바이스 포함**)·세부 칩 클릭 매칭, 추천 조합 3종, CSV/JSON 내보내기, URL 공유를 지원합니다.

## 시트별 원본 가중치 요약 (`10진법 · 1 TB = 1,000 GB`)

```text
시트명                           종수       원본 용량 (GB)    원본 용량 (TB)
---------------------------------------------------------------------------
1. 일반·초대형 MoE·전 도메인     295종          40,753.64 GB          40.75 TB
2. 무검열·Cyber LLM               44종           9,619.86 GB           9.62 TB
3. 어댑터·LoRA                    13종              18.36 GB           0.02 TB
4. 데이터셋                       82종             529.87 GB           0.53 TB
---------------------------------------------------------------------------
전체 합계                        434종          50,921.73 GB          50.92 TB
```

## 용량 산정 및 약관 표기 기준
1. **원본 가중치 최우선**: 공식 BF16/FP16 원본 레포를 기준으로 집계했습니다. 공식 BF16이 없는 네이티브 FP8/MXFP4/INT4 모델(DeepSeek-V4*, Kimi-K3.1/K2.5, Mistral 5 NemoChonk, Amazon Ergo MXFP4, gpt-oss-120b/20b 등)은 공식 네이티브 원본을 채택했습니다.
2. **단일벌 정밀도 필터 & 복합 레포 표시**: 중복 포맷(`original/`·`metal/`·`consolidated`·`ONNX`·`.pt`·`.nemo`)은 제거해 단일벌 기준으로 계상했으며, 멀티 판본이 혼재된 복합 레포(`Vidu-S3` · `RWKV-7 G1` · `MMAudio` 등)와 원본 BF16 미공개 항목은 표와 웹뷰어에 명시했습니다.
3. **라이선스·게이트 정규화**: `cc-by-nc-4.0`/`sa` 비상업, 매출/MAU 제한 약관(Mistral 5 $1B · Chandra $2M · LFM $10M 등), 수동/자동 게이트(`gated:manual`/`auto`)를 일괄 정규화해 표기했습니다.

## 커뮤니티 참여 (소스 공개 · 기여 환영)
신규 모델 제보, 용량·스펙 정정, 실제 하드웨어 `tok/s` 실측 공유는 [GitHub Issues](../../issues/new/choose)에서 코딩 없이 바로 남길 수 있으며, UI·코어 엔진·검증 코드 PR은 `v3` 브랜치를 대상으로 받습니다. 외부 커뮤니티 피드백 제보자도 본인 GitHub 아이디 제공 시 메인테이너 수동 승인으로 [CONTRIBUTORS.md](./CONTRIBUTORS.md) 및 저장소 기여자 목록에 등재할 수 있습니다. 자세한 기준은 [CONTRIBUTING.md](./CONTRIBUTING.md)를 참고해 주세요.

## 라이선스

이 저장소의 코드·문서·웹 뷰어·편찬 데이터는 [MITNC-1.0](LICENSE) (MIT + No Claude, 소스 공개) 라이선스를 따릅니다. 수록된 각 오픈웨이트 모델 및 데이터셋의 원본 라이선스는 해당 제공처의 약관을 따릅니다.
