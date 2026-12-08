# 26-2_StoneHead
2026 2학기 캡스톤 디자인 용
영수증 인식 가계부 자동 작성 앱
실행방법
#code on the go
압축해제 > codeonthegoprojects 복사
>codeonthego 실행 > open> 프로젝트 클릭

#android studio

## 변경 이력
### v1.1.0 — 한글 인식 개선 (네이버 CLOVA OCR 적용)
- OCR 엔진을 Google ML Kit(온디바이스)에서 **네이버 클라우드 CLOVA OCR (General OCR V2)** 로 교체
- 빌드 전 `ReceiptMate_CodeOnTheGo/clova.properties.example`을 `clova.properties`로 복사하고
  `CLOVA_OCR_INVOKE_URL`, `CLOVA_OCR_SECRET` 값을 입력해야 OCR이 동작함 (Secret Key는 깃허브에 올리지 말 것)
- 인터넷 연결 필요 (`INTERNET` 권한 추가), 정밀 인식 사용 시 영수증 1장당 API 2회 호출
