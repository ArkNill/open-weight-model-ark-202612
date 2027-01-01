## 변경 요약
- 무엇을, 왜 변경했는지 2~3줄로 요약해 주세요.

## 변경 유형
- [ ] UI / UX 개선 (`src/views/`, `src/components/`)
- [ ] 코어 추론·성능·CLI·단위 로직 (`src/core/`)
- [ ] 테스트 / 검증 파이프라인 (`src/core/__tests__/`, `pipeline/`, `schemas/`)
- [ ] 문서 / 이슈 템플릿 (`README.md`, `CONTRIBUTING.md`, `.github/`)

## 검증 체크리스트
- [ ] `pnpm data:validate` 통과 (`leaks=0`)
- [ ] `pnpm typecheck` 통과 (`0 errors`)
- [ ] `pnpm test` 통과 (Vitest 전수 PASS)
- [ ] `pnpm build` 통과
- [ ] 브라우저 하드웨어 자동 감지 API(`WEBGL_debug_renderer_info`, `navigator.gpu`, `deviceMemory`, `hardwareConcurrency`)를 사용하지 않았습니다.
- [ ] 개인 경로·토큰·사설 IP·비공식 악성 링크가 포함되지 않았습니다.
- [ ] 본 기여물이 저장소의 `MITNC-1.0` 라이선스로 배포됨에 동의합니다.
