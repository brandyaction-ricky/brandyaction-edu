# [DEV] 에듀 관리자 화면 사용성 QA — 화면 명세 v1.1 (2026-12-16)

- [확인] 1차 기준 dc141aa1 위에서 관리자 화면을 추가 검수했다. 코드와 로컬 합성 자료를 사용했다. [프로젝트 QA 기록](https://brandyaction-os.vercel.app/knowledge/doc/fd9bf02c-5049-4a91-860e-37c53e738e4f)
- [결정] 담당자가 상품을 찾고 고치다가 실수로 편집창을 닫거나 기수를 바꿔도 입력을 잃지 않게 한다. 관련 작업은 목록에서 바로 열고 원래 위치로 돌아갈 수 있게 한다.

## 화면 변경

| ID | 작업 | 파일과 행 | 동작 규칙 | 발견 |
|---|---|---|---|---|
| S1 | 상품 선택과 수정 | app/ui/final/admin-editors.tsx:381 · app/ui/final/product-editor.css:260 | 중복 이동 버튼을 없애고 신규 상품에만 안내를 남긴다. 탭이 여러 줄로 배치돼도 화살표와 Home·End가 동작한다. | 01 |
| S2 | 편집창 닫기 | app/ui/platform.tsx:1299 · features/admin-ui/components/use-unsaved-warning.ts:5 | Esc와 닫기 버튼, 일반 링크 이동 때 변경 폐기를 확인한다. 취소하면 입력을 유지한다. 회원의 별도 저장 도구는 프로필의 수정으로 계산하지 않는다. | 03 |
| S3 | 기수별 안내·발송 준비 | app/ui/purchase-onboarding-admin.tsx:61 · app/ui/purchase-buyer-delivery.tsx:36 · app/ui/purchase-onboarding.css:159 | 안내 및 공지 초안을 모두 확인한다. 처리 중에는 기수를 바꾸지 않는다. 조회 오류에는 재조회만 제공한다. | 02 |
| S4 | 기수·미션 도구 | app/ui/final/admin-catalog.tsx:708 · app/ui/admin-workflows.tsx:183 · app/ui/ad-control-settings.tsx:20 | 일정·광고·학습 개방·퀴즈 도구를 목록과 연결한다. 불완전한 광고 응답에 재확인 방법을 안내한다. | 04 |
| S5 | 작은 화면 제어 | features/admin-ui/styles/admin-system.css:1118 · app/ui/final/usability.module.css:97 | 미션·진단·기간·캠페인 버튼을 여러 줄로 배치한다. | 05 |

지킬 것은 기존 권한·저장 경계·발송 확인·실수 방지용 일괄 처리 단계다. 입력을 브라우저 영구 저장소에 기록하지 않는다. 브라우저 강제 종료 시 자동 복구는 제공하지 않는다.

## 합격 기준과 재현

- 관리자 홈과 공통 메뉴 28개에서 기본 화면과 탭·펼침 상태 34개를 1280×900, 390×844, 320×844로 비교한다. 문서 가로 넘침이 없어야 하고 본문에 표시된 활성 버튼·탭·링크·펼침 영역은 반올림한 폭과 높이가 모두 44px 이상이어야 한다. 내부에 가로 스크롤이 있는 표는 따로 기록한다.
- 상품명 수정 후 각 탭과 키보드로 이동하고 링크 이탈을 취소한다. 모의 저장 뒤 목록에서 다시 열어 입력값을 확인한다.
- 편집창 9종에서 Esc 취소 시 입력이 남고 폐기 후 재열면 원래 값이 보인다. 수정하지 않은 창은 즉시 닫힌다. 기수 변경 취소 시 안내와 발송 초안이 유지된다. 조회 재시도는 저장이나 발송을 시작하지 않는다.
- 기수 도구와 미션 퀴즈를 한 번씩 눌러 이동하고 목록으로 돌아간다. 잘못된 광고 응답에도 목록이 살아 있어야 한다.
- 로컬 Playwright에서 tests/browser/admin-deep-flows.spec.ts, admin-catalog-navigation.spec.ts, product-sale.spec.ts, purchase-onboarding.spec.ts를 실행한다. 실제 운영 자료를 사용하지 않는다.

## 검토할 결정

| 구분 | 대상 | 확인할 일 |
|---|---|---|
| D1 | 배포 담당자 | 공유 범위와 미리보기 연결을 확인한 후 원격 검사 및 보호 DEV 검수 |
| C1 | 독립 검토자 | 실제 권한별 메뉴와 별도 경로, 실기기 사용성, 대표 수치 확인 |
