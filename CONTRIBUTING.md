# 기여 가이드 (CONTRIBUTING)

**Open-Weight Model Ark (`open-weight-model-ark-202612`)**는 **소스 공개 · 커뮤니티 기여 환영 (`MITNC-1.0`)** 프로젝트입니다.
코딩이나 Git을 몰라도 GitHub Issue 양식으로 신규 모델·오류 정정·실측 `tok/s`를 제보할 수 있으며, 개발자는 `v3` 브랜치를 대상으로 UI·추론 엔진·검증 코드 PR을 보낼 수 있습니다.

---

## 1. 참여 방법

### A. 코딩 없이 제보하기 (GitHub Issues · 권장)
아래 3종 Issue 양식을 이용해 주세요. 메인테이너가 검증 후 카탈로그와 뷰어에 반영합니다.

1. **[신규 모델·데이터셋 제보](../../issues/new?template=01-new-model.yml)** — 공식 Hugging Face 링크, 정밀도, 용량·약관 정보
2. **[용량·스펙·링크 정정 제보](../../issues/new?template=02-fix-metadata.yml)** — 오기재된 `orig_gb`, 라이선스, gated 상태, 최대 문맥 길이 등 정정
3. **[실측 tok/s · 구동 호환성 제보](../../issues/new?template=03-benchmark-report.yml)** — 실제 GPU/RAM/엔진 환경에서의 Prefill·Decode 실측치와 설정 공유

### B. 코드 · UI · 테스트 PR (`v3` 브랜치 대상)
- PR이 열리면 읽기 전용 CI(`.github/workflows/ci.yml`)가 자동 검증만 수행하며, **PR 단계에서는 라이브 배포가 절대 실행되지 않습니다.**
- 메인테이너가 PR을 검수해 `main` 브랜치에 병합·푸시할 때(또는 수동 `workflow_dispatch` 실행 시)에만 `.github/workflows/deploy.yml`이 검증·빌드 후 GitHub Pages에 자동 반영합니다.
- PR을 열기 전 로컬에서 아래 4개 검증이 모두 0오류로 통과해야 합니다:

```bash
pnpm install --frozen-lockfile
pnpm data:validate
pnpm typecheck
pnpm test
pnpm build
```

> **참고 (데이터 직접 PR)**: 현재 카탈로그 스냅샷(`public/data/*.json`)의 대규모 편집은 병합 충돌을 막기 위해 Issue 제보 후 일괄 반영하는 방식을 우선합니다. 추후 편집용 원천 스키마 분리 단계에서 데이터 직접 PR을 개방할 예정입니다.

### C. 외부 커뮤니티 피드백 기반 기여자 등재 (메인테이너 수동 승인)
- GitHub PR을 열기 어려운 환경(외부 커뮤니티 피드백·버그 제보·기능 제안·실측 공유 등)에서도 **제보자 본인이 직접 GitHub 아이디를 제공해 등재에 동의**한 경우, 메인테이너 검토 후 [CONTRIBUTORS.md](./CONTRIBUTORS.md)와 저장소 Contributors 목록에 함께 등재할 수 있습니다.
- 등재는 메인테이너가 GitHub Actions의 **`Credit Contributor (수동 승인)`** 워크플로우로 실제 GitHub 계정을 확인한 뒤 `CONTRIBUTORS.md` 업데이트 커밋의 Author로 기록하는 방식으로 운영합니다(실제 코드 수정 커밋은 메인테이너 명의로 분리 유지).
- 등재 내용 수정이나 삭제를 원하시면 GitHub Issue로 알려주세요. 확인 즉시 [CONTRIBUTORS.md](./CONTRIBUTORS.md)에서 제거합니다 *(Git 버전 관리 특성상 과거 커밋 기록 자체는 저장소 이력에 남을 수 있습니다)*.

---

## 2. 반드시 지켜야 할 4가지 원칙

1. **용량 산정은 10진법 실측 (`1 GB = 10⁹ B`, `1 TB = 1,000 GB`)**
   - HDD 제조사 스펙과 동일한 10진법 기준으로 집계합니다(웹 UI에는 Windows/OS 표기용 `TiB`를 자동 병기).
   - 공식 `BF16/FP16` 원본을 최우선으로 하되, 공식 네이티브 `FP8`/`MXFP4`/`INT4` 모델은 공식 네이티브 원본을 채택합니다.
   - 중복 포맷(`original/`, `metal/`, `consolidated`, `ONNX`, `.pt`, `.nemo` 등)은 제외하고 **단일벌 기준**으로 계상합니다.
2. **목록 등재와 PC 추천 활성화(`runnable`) 2단계 분리**
   - 신규 모델 제보는 공개 출처(`https://huggingface.co/...`)와 단일벌 용량만 확인되어도 목록 등재가 가능합니다.
   - PC 맞춤 추천·워크벤치 활성화(`runnable: true`)는 파라미터 수, KV 캐시, 최대 문맥 길이 등 추론 메타데이터 검증 후 별도로 승격합니다.
3. **100% 클릭식 · 브라우저 하드웨어 자동 감지 영구 금지**
   - `WEBGL_debug_renderer_info`, `navigator.gpu`, `navigator.deviceMemory`, `navigator.hardwareConcurrency` 등 하드웨어 자동 스캔 API(점 표기·대괄호 표기 모두 포함)는 절대 도입하지 않습니다. CI 테스트에서 자동 차단됩니다.
4. **공개 전용 경계 & 안전한 CLI 생성**
   - 개인 로컬 경로(`/home/...`, `C:\Users\...`), 토큰/자격증명, 사설/VPN IP, 출처 불명의 비공식 미러 링크는 허용하지 않습니다.
   - 생성되는 실행 예시 명령은 `127.0.0.1` 로컬 바인딩을 기본으로 유지합니다.

---

## 3. 라이선스 및 기여 조건

- 이 저장소의 코드·문서·웹 뷰어·편찬 데이터는 **[MITNC-1.0 (MIT + No Claude)](LICENSE)** 라이선스를 따릅니다.
- `MITNC-1.0`은 제2조(특정 당사자 제외 조항)를 포함하므로 OSI 표준 오픈소스 라이선스가 아닌 **소스 공개(Source-Available) 라이선스**입니다.
- 본 저장소에 Issue·PR로 기여물을 제출하시면, 해당 기여물이 저장소의 `MITNC-1.0` 라이선스로 함께 배포됨에 동의하는 것으로 간주합니다. 수록된 각 오픈웨이트 모델·데이터셋의 원본 가중치 라이선스는 해당 제공처의 약관을 따릅니다.
