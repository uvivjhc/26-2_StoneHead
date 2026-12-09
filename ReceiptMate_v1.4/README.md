# ReceiptMate v1.3 — 상품 표 열 좌표 기반 한국어 OCR

**Android Studio / Code on the Go용 Android 앱 프로젝트 소스**입니다. 설치용 APK는 아닙니다.

기존 ReceiptMate v1.2에서 발생할 수 있었던 **영수증의 아무 위치에서나 한글을 추출해 구매상품으로 잘못 등록하는 현상**을 해결하기 위해, 구매품목의 추출 조건을 전면 강화했습니다. 앱 패키지명(`com.capstone.receiptnote`)과 이전 SQLite 파일명(`receiptmate_private.db`) 및 주요 화면 구성을 유지하는 **호환 프로젝트 재구성본**입니다.

> 현재 작업 환경에는 앞서 전달한 v1.2 ZIP 원본이 자동 연결되지 않았습니다. 동일한 패키지명과 기존 대화에서 확인된 데이터 구조를 기준으로 새로운 전체 프로젝트를 구성했습니다. 따라서 이전 ZIP의 정확한 코드 한 줄 한 줄을 수정한 패치가 아니라, 요구 기능을 통합한 재구성 버전입니다.

## 1. 사용자가 요청한 핵심 변경

**이전:** OCR 텍스트 전체에서 품목처럼 보이는 문자열과 금액을 찾는 방식 → 매장 주소, 안내, 포인트, 할인, 합계 아래 문구가 섞일 가능성.

**개선 후 (Fail closed):**

1. ML Kit의 `Text.Element`마다 **인식한 글자, 바운딩 박스 X·Y·W·H, 기울기(각도)**를 함께 가져옵니다.
2. 비슷한 Y위치에 있는 요소를 하나의 행으로 그룹화합니다. 기울어진 이미지에서는 라인 각도를 보정하여 행을 맞춥니다.
3. `상품명(또는 품명)` + `금액(또는 합계)` + `단가 또는 수량`이 함께 존재하는 **상품 표 헤더**를 찾습니다. 헤더가 1~2줄로 인식되어도 복원합니다.
4. **헤더 라벨의 X 중심 좌표**로 열 사이 경계선을 계산합니다. `상품명-단가-수량-금액`, `상품명-수량-단가-금액`처럼 순서가 바뀌어도 처리합니다.
5. 헤더 **아래의 행**만 품목으로 인식하며 `합계/총액/결제금액/부가세/카드결제/사업자번호` 같은 결제 관련 푸터를 만나면 추출을 **중지**합니다.
6. 각 행에서 상품명과 숫자 열을 조합해 **상품명·단가·수량·상품별 금액**을 추출합니다. 할인·쿠폰·승인번호·포인트는 제외합니다.
7. 단가 또는 수량을 인식하지 못했거나 `단가 × 수량 ≠ 상품별 금액`인 경우 사용자에게 검토 경고를 표시합니다.
8. **표 헤더를 찾지 못하면 0개 품목을 반환**합니다. 이를 임의의 문장으로 대체하지 않고, 재촬영 또는 수동 입력을 안내합니다.
9. 확인 화면에서 각 상품을 수정한 뒤 **가계부에 저장**하면 `expenses` 거래 및 정규화된 `receipt_items` 품목 테이블에 함께 저장합니다.

### 출력 예시 (가상 OCR 테스트)

| 상품명 | 단가 | 수량 | 상품 금액 |
|---|---:|---:|---:|
| 삼각김밥 | 1,700원 | 2 | 3,400원 |
| 바나나우유 | 1,800원 | 1 | 1,800원 |

상품명·단가·수량·금액이 **각각 실제 표의 같은 행에 위치한 경우에만** 위 결과를 구성합니다. 저장 완료 후 **구매상품** 화면에 개별 품목을 표시합니다.

## 2. OCR과 이미지 보정

- **ML Kit Korean Text Recognition v2** (`text-recognition-korean:16.0.1`) — 한국어 모델을 앱에 포함하며, 자체 학습은 하지 않습니다.
- **ML Kit Document Scanner** (`play-services-mlkit-document-scanner:16.0.0`) — 촬영 시 문서 감지·자동 자르기·원근 보정. Google Play 서비스 구성요소 최초 다운로드가 필요할 수 있습니다.
- **OpenCV Android** (`org.opencv:opencv:4.14.0`) — 기본 카메라/갤러리 사진의 문서 테두리 자동 감지·원근 보정 및 CLAHE 명암 개선. 실패하면 원본 이미지를 사용합니다.
- **수동 네 모서리 보정** — 자동 인식이 불확실한 사진은 영수증 네 모서리를 직접 이동해 `Matrix.setPolyToPoly`로 펼쳐 OCR에 전달합니다.
- **두 인식 후보 비교** — 한국어 원본과 명암 보정 결과를 각각 구조화하고 표 인식 품질이 높은 결과를 선택합니다.

평면 기울어짐/사다리꼴 왜곡은 보정 가능하지만, 구겨져 곡면이 된 영수증이나 글자가 사라진 영역은 완전히 복원할 수 없습니다. 인식 정확도(%)는 실제 표본 테스트 전에는 알 수 없습니다.

## 3. Android Studio 실행

1. ZIP을 압축 해제합니다. `ReceiptMate_ColumnOCR_v1_3` 안에 `settings.gradle`이 보이게 합니다.
2. Android Studio → `Open` → `ReceiptMate_ColumnOCR_v1_3` 폴더 선택.
3. **Android SDK Platform 36**, JDK 17을 설정합니다.
4. Gradle 설정은 **Android Gradle Plugin 8.13.2 + Gradle 8.13**입니다. 최초 Gradle Sync에서는 인터넷과 Google Maven/Maven Central 접근이 필요합니다.
5. **주의: `gradle-wrapper.jar`를 포함하지 못했습니다.** Gradle CLI가 있는 경우 프로젝트 루트에서 `gradle wrapper --gradle-version 8.13`을 실행해 공식 wrapper JAR과 스크립트를 생성하세요. 또는 Android Studio에서 지원하는 로컬 Gradle 8.13 배포를 지정해 동기화할 수 있습니다.
6. `app` 구성을 선택하고 실제 기기에서 Run으로 실행하세요. APK는 빌드 성공 시 `app/build/outputs/apk/debug/app-debug.apk`에 생성됩니다.

### Code on the Go

도구 설치와 Gradle CLI가 준비된 Code on the Go에서 프로젝트 폴더를 열어 Gradle Sync / Run을 사용하세요. OpenCV AAR 및 ML Kit 의존성을 처음 다운로드할 때 인터넷이 필요합니다.

### GitHub Actions 빌드

GitHub 저장소 루트에 프로젝트 전체를 업로드한 다음 `Actions → Android debug APK → Run workflow`로 원격 빌드를 실행할 수 있는 워크플로를 포함했습니다. 이 워크플로 자체는 실제 실행 검증하지 못했습니다.

## 4. 기능 확인

- 홈 → `스마트 촬영` 또는 `갤러리 등록` → 모서리 지정 → `상품 표의 위치를 찾아 OCR 분석`
- 결과 확인 → `찾아낸 상품 표 열 위치 확인`에서 **각 열 X좌표 표시** → 구매상품 수정 및 검토 체크 → 가계부 저장
- 저장 후 `구매상품` 화면에서 상품명, 단가, 수량, 금액을 다시 확인하고 원본 거래를 수정할 수 있습니다.
- 기존 `expenses` DB 기록은 보존하고, **DB v1 → v2** 마이그레이션에서 기존 `items_json` 품목을 `receipt_items`에 복사합니다. 테이블 구조를 대체하면서 이전 기록을 초기화하지 않습니다.

## 5. 자동 테스트

```bash
node tests/table-parser.test.js
node tests/table-variations.test.js
node tests/webview-flow.test.js
```

위 테스트는 ML Kit의 **좌표 형태를 모사한 인공 데이터**에 대한 규칙 파서·프런트엔드 검사입니다. 실제 영수증 이미지로 OCR 정확도를 실측한 결과가 아니며, 실제 Android SDK/Gradle 빌드와 스마트폰 촬영 테스트는 이 환경에서 실행하지 못했습니다.

### 테스트해야 할 영수증 종류

- 편의점, 마트, 식당, 카페 영수증 각 10~25장
- 상품명이 줄바꿈된 영수증, 열 순서가 다른 영수증
- 할인 및 품목별 금액 차이가 있는 영수증
- 사선 촬영, 빛 반사, 구김, 흐린 인쇄, 긴 영수증
- 자동 검출된 헤더와 사용자 수정 후 저장 품목을 비교

실제 영수증 최소 50~100장으로 상품명/수량/단가/금액 **필드별 정확도**와 구매상품 **precision / recall / F1**을 별도로 측정하세요.

## 6. 구성

```
app/src/main/java/com/capstone/receiptnote/
  MainActivity.java           카메라/갤러리/문서 스캔, ML Kit 위치/텍스트 데이터 전달
  ReceiptImageEnhancer.java   OpenCV 사각형 자동 보정, CLAHE
  ReceiptDatabase.java        거래·구매상품 SQLite CRUD, v1→v2 마이그레이션
app/src/main/assets/
  index.html                  WebView 로컬 UI
  styles.css                  보라색 모바일 대시보드 디자인
  app.js                      OCR 확인/수정·가계부/상품 조회
  receipt-parser.js           **상품 표 헤더/열 X좌표/행 Y좌표/푸터 범위 필터**
```

## 기술 근거

- [Google ML Kit Text Recognition v2](https://developers.google.com/ml-kit/vision/text-recognition/v2/android?hl=ko)
- [Google ML Kit Text.Element bounding boxes](https://developers.google.com/android/reference/com/google/mlkit/vision/text/Text.Element)
- [Google ML Kit Document Scanner](https://developers.google.com/ml-kit/vision/doc-scanner/android)
- [OpenCV Maven Central](https://central.sonatype.com/artifact/org.opencv/opencv/4.14.0)
- 사용자 캡스톤 설계 문서: FR-003 구매정보 추출, FR-004 정보 수정, FR-006 가계부 저장 및 TBL-003 세부품목 테이블
