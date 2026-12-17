# 2026-12 오픈웨이트 AI 모델 & 데이터셋 마스터 아카이브 (`279종` · 원본 가중치 기준)

- **인터랙티브 웹 뷰어 (멀티탭 · 필터 · 실시간 용량 합산)**: [https://arknill.github.io/open-weight-model-ark-202612/](https://arknill.github.io/open-weight-model-ark-202612/)
- **원본 엑셀 다운로드**: [OPEN-WEIGHT-MODEL-ARK-20261217.xlsx](./OPEN-WEIGHT-MODEL-ARK-20261217.xlsx)

## 시트별 원본 가중치 요약 (`10진법 · 1 TB = 1,000 GB`)

```text
시트명                           종수       원본 용량 (GB)    원본 용량 (TB)
---------------------------------------------------------------------------
1. 일반·초대형 MoE·미디어        149종          26,598.99 GB          26.60 TB
2. 무검열·Cyber LLM               35종           8,602.97 GB           8.60 TB
3. 어댑터·LoRA                    13종              18.36 GB           0.02 TB
4. 데이터셋                       82종             529.87 GB           0.53 TB
---------------------------------------------------------------------------
전체 합계                        279종          35,750.19 GB          35.75 TB
```

## 용량 산정 기준
1. **원본 가중치 최우선**: 공식 BF16/FP16 원본 레포를 기준으로 집계했습니다(FP8/MXFP8 병존 시 비고에 병기). 공식 BF16이 없는 네이티브 FP8/MXFP4 모델(DeepSeek-V4*, Kimi-K3.1-Pro, Mistral-Large-4 등)은 공식 네이티브 원본을 채택했습니다.
2. **멀티컴포넌트 단일 풀셋**: 이미지·영상·음성 모델은 중복 양자화(INT8/FP8/FP4/ONNX/bin)·optimizer·중복 파생을 제거하고 단일 BF16/FP16 자급 풀셋(본체 + 필수 TE/VAE)만 계상했습니다.
3. **원본 미공개 구분**: 무검열·Cyber LLM 중 BF16이 미공개(GGUF/NVFP4 전용)인 모델은 레포 내 최고화질 단일벌 1개만 계상하고 표에 명시했습니다.
4. **제외 항목**: 한국 모델 14종(EXAONE·K-EXAONE·A.X·Solar·Raon·KURE·Supertone·Kanana 등) 및 NSFW 전용 모델은 별도 분리 정책에 따라 제외했습니다.

## GitHub Pages로 1분 만에 띄우기
1. GitHub에 새 Public 저장소를 만듭니다 (예: `open-weight-model-ark-202612`).
2. 이 폴더의 `index.html`, `OPEN-WEIGHT-MODEL-ARK-20261217.xlsx`, `README.md` 3개 파일을 업로드(또는 `git push`)합니다.
3. 저장소 상단 **Settings → Pages → Build and deployment → Source: `Deploy from a branch` → Branch: `main` / `/ (root)` → Save**.
4. 약 30초 뒤 생성되는 `https://arknill.github.io/open-weight-model-ark-202612/` 링크를 아카라이브 등에 공유하면 됩니다.
*(Hugging Face Static Space에도 `index.html`과 `OPEN-WEIGHT-MODEL-ARK-20261217.xlsx` 2개 파일만 올리면 동일하게 동작합니다.)*
