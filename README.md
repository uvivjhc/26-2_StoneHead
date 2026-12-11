# 26-2_StoneHead
2026 2학기 캡스톤 디자인 용
영수증 인식 가계부 자동 작성 앱
실행방법
#code on the go
압축해제 > codeonthegoprojects 복사
>codeonthego 실행 > open> 프로젝트 클릭

#android studio

## 버전
- `ReceiptMate_v1.4/` (최신): 한글 인식 정확도 개선(확대 분할·다중 패스 투표·자모 교정) + CLOVA OCR 연동 및 남은 횟수 알림. 자세한 내용은 `ReceiptMate_v1.4/README.md`
- `ReceiptMate_v1.4.zip`: 위 폴더의 압축본 (AGP 8.13.2 + Gradle 8.13 Wrapper 포함, Android Studio 권장)
- `ReceiptMate_CodeOnTheGo.zip`: **v1.4와 같은 앱 소스**를 Code on the Go 기본 툴체인(AGP 9.3.1 + Gradle 9.6.1)에 맞춘 압축본. 압축을 풀면 `ReceiptMate_CodeOnTheGo` 폴더가 생깁니다.
  CLOVA OCR 키는 앱의 **더보기 → CLOVA OCR 설정**에서 입력합니다(빌드 전 설정 파일 불필요).

## 변경 이력
- v1.4.0: 확대 분할 OCR, 다중 패스 투표, 자모 교정, CLOVA 영수증 OCR 연동(남은 횟수 알림), 정확도 평가 도구
- v1.1.0: CLOVA General OCR로 엔진 교체 시도 (v1.4의 기기 OCR + CLOVA 영수증 OCR 방식으로 대체됨)
