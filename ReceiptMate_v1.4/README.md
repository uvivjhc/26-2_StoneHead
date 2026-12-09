# ReceiptMate v1.4 — 한글 인식 정확도 개선 + CLOVA OCR

**Android Studio / Code on the Go용 Android 앱 프로젝트 소스**입니다. 설치용 APK는 아닙니다.
패키지명(`com.capstone.receiptnote`)과 DB 파일(`receiptmate_private.db`)은 v1.3과 같아서 기존 가계부 내역이 그대로 유지됩니다.

**목표:** 실제 영수증에서 **문자 정확도 90% 이상**, **필드별 정답률 90% 이상**.
목표 달성 여부는 아래 5장의 평가 도구로 **실제 영수증 데이터를 측정해야 확인됩니다.** 지금 포함된 테스트는 모두 인공 좌표 데이터라서 실측 정확도가 아닙니다.

---

## 1. v1.3 → v1.4 변경 요약

| 구분 | 변경 | 파일 |
|---|---|---|
| 해상도 | 긴 영수증을 겹치는 가로 띠로 나누고, 글자 줄 높이가 약 30px이 되도록 **확대한 뒤 띠별 OCR** (ML Kit 입력 가이드: 한·중·일 문자 약 24px 권장) | `TiledOcr.java` |
| 전처리 | **그림자 제거**(배경 나누기), **적응형 이진화**(흐린 감열지) 후보 추가 | `ReceiptImageEnhancer.java` |
| 투표 | 원본 / 확대 분할 / 그림자 제거 / 이진화 결과를 **행 단위로 정렬해 투표**. 상품명은 자모 유사도 × 신뢰도 기준, 숫자는 다수결 + `단가×수량=금액` 검증. 한 결과에서만 보인 행은 근거가 약하면 버림 | `receipt-parser.js` |
| 헤더·푸터 | `상품멍`, `단기`, `수랑`, `합게`처럼 **자모 하나가 틀린 라벨도 인식** (적어도 한 라벨은 정확히 읽혀야 함) | `hangul.js`, `receipt-parser.js` |
| 숫자 교정 | 숫자 열에서만 `O→0`, `l/I/\|→1`, `S→5`, `B→8`, `3.400→3,400` | `receipt-parser.js` |
| 사전 교정 | **사용자가 저장한 상품명**을 사전으로 학습해 비슷한 오인식을 자동 교정(3음절 이상, 유사도와 2순위 후보와의 차이 조건). 기본 상품어 사전도 포함 | `receipt-parser.js` |
| 신뢰도 | ML Kit 글자 신뢰도를 품목에 전달해 낮으면 "확인 필요" 표시 | `TiledOcr.java`, `receipt-parser.js` |
| 촬영 품질 | 라플라시안 분산으로 **흐린 사진 경고** + 다시 촬영 버튼 | `ReceiptImageEnhancer.sharpness`, `app.js` |
| CLOVA OCR | NAVER Cloud **CLOVA OCR 영수증 특화 모델** 연동, 기기 결과와 교차검증 | `ClovaService.java`, `clova-receipt.js` |
| 남은 횟수 알림 | CLOVA 호출 **전 확인창**(남은 횟수·차감 후 횟수·부족 경고), **완료/실패/한도 소진 알림창** | `app.js` |
| 평가 | 휴대폰에서 OCR 원본·CLOVA 응답·사용자 확정 정답을 저장하고 PC에서 정확도 계산 | `tools/evaluate-ocr.js` |
| 정리 | 별도 라틴 OCR 패스 제거(한국어 모델이 영문·숫자도 인식), 저장 후 해당 월 구매상품 화면으로 이동(지난달 영수증이 안 보이던 문제 수정) | `MainActivity.java`, `app.js` |

### 인식 흐름

```
사진 → 원근 보정 → ① 원본 전체 OCR (줄 높이 측정)
                 → ② 원본 확대 분할 OCR
                 → ③ 그림자 제거 확대 분할 OCR   (정밀 인식 ON)
                 → ④ 적응형 이진화 확대 분할 OCR (정밀 인식 ON)
        → 표 헤더/열 좌표로 각 결과 해석 → 행 단위 투표 → 숫자·사전 교정
        → 품질 판정(표 미발견, 확인 필요 품목, 합계 불일치, 상호/날짜 미인식)
              ├ 양호 → 결과 화면
              └ 불확실 → "CLOVA로 다시 인식할까요?" (남은 횟수 표시, 사용자 확인 후에만 전송)
```

## 2. CLOVA OCR 설정 (NAVER Cloud Platform)

1. NCP 콘솔 → **CLOVA OCR** → 도메인 생성에서 **Document OCR의 영수증(Receipt)** 도메인을 만듭니다.
2. 도메인의 **API Gateway 연동**에서 **Secret Key**를 생성하고 **APIGW Invoke URL**을 확인합니다.
3. 앱 → **더보기 → CLOVA OCR 설정**에 Invoke URL과 Secret Key를 입력하고, **월 사용 한도**를 요금제·예산에 맞게 정한 뒤 저장합니다.
4. 결과 화면의 **"CLOVA로 정밀 인식 · 남은 N회"** 버튼, 또는 기기 인식이 불확실할 때 자동으로 뜨는 확인창에서 사용합니다.

- 요청 형식: `POST {Invoke URL}`, 헤더 `X-OCR-SECRET`, 본문 `{"version":"V2","requestId","timestamp","images":[{"format":"jpg","name","data":base64}]}`
- 응답에서 `images[0].receipt.result`의 `storeInfo.name`, `paymentInfo.date`, `subResults[].items[]`(name/count/price.price/price.unitPrice), `totalPrice.price`를 사용합니다. 필드가 없어도 앱이 멈추지 않도록 방어적으로 읽습니다.
- **주의:** 이 응답 구조는 NCP 공식 문서 기준으로 작성했지만, 개발 환경에서 NCP 문서와 실제 API에 접속할 수 없어 **실제 호출로는 검증하지 못했습니다.** 첫 실사용 때 `정확도 평가 데이터 저장`을 켜 두면 `*.clova.json`에 원본 응답이 남으니, 형식이 다르면 `clova-receipt.js`의 `parse()`만 고치면 됩니다.

### 남은 횟수 알림은 어떻게 계산되나요?

CLOVA OCR 응답은 남은 호출 수를 알려주지 않습니다. 그래서 앱이 **이 기기에서 성공(HTTP 200)한 호출을 월별로 세어** `남은 횟수 = 월 한도 − 이번 달 사용`으로 보여줍니다.

- 호출 직전에 1회를 예약하고, 서버가 200으로 응답하지 않으면(연결 실패, 인증 오류 등) **되돌립니다.** 따라서 한도를 넘겨 호출할 수 없습니다.
- 남은 횟수가 `max(5회, 한도의 10%)` 이하면 빨간색 경고를 띄우고, 0회면 호출 대신 **한도 소진 알림창**을 띄웁니다.
- 매월 1일 자동 초기화(기기 시간 기준). 다른 기기나 서버에서 같은 키를 쓰면 숫자가 달라지므로, 설정의 **"이번 달 사용"** 값을 NCP 콘솔 값으로 맞출 수 있습니다.
- 실제 과금은 NCP 콘솔이 기준입니다.

### 보안

- Secret Key는 **Android Keystore(AES-256-GCM)** 로 암호화해 저장하고, WebView(JS)로는 넘기지 않습니다.
- 하지만 앱 안에 키를 넣는 방식은 캡스톤·개인 사용용입니다. **배포할 때는 중계 서버**(키를 서버가 붙여서 CLOVA로 전달)를 두고 Invoke URL에 중계 서버 주소를 넣으세요. Secret Key를 비워 두면 `X-OCR-SECRET` 헤더를 보내지 않습니다.
- CLOVA를 쓸 때만 영수증 이미지가 NAVER Cloud로 전송되며, 확인창에 매번 안내합니다. 기본 인식은 계속 기기에서만 처리합니다.

## 3. Android Studio 실행

1. `ReceiptMate_v1.4` 폴더를 Android Studio로 엽니다(`settings.gradle`이 보이는 폴더).
2. **Android SDK Platform 36**, JDK 17. Gradle은 **AGP 8.13.2 + Gradle 8.13**.
3. **Gradle Wrapper 포함**(`gradlew`, `gradlew.bat`, `gradle/wrapper/gradle-wrapper.jar`). Gradle을 따로 설치할 필요 없이 처음 실행할 때 Gradle 8.13을 자동으로 내려받습니다.
   - 명령줄 빌드: `./gradlew assembleDebug` (Windows: `gradlew.bat assembleDebug`) → `app/build/outputs/apk/debug/app-debug.apk`
   - Android Studio: Settings → Build Tools → Gradle → *Gradle Wrapper* 사용(기본값)
4. 실제 기기에서 Run. ML Kit 한국어 모델과 OpenCV는 처음 빌드할 때 내려받습니다.
5. 인터넷 권한(`INTERNET`)이 추가되었습니다(CLOVA 전용).

**Code on the Go:** 이전과 같이 압축 해제 → 프로젝트 폴더 열기 → Gradle Sync / Run.

## 4. 사용 방법

- 홈 → `스마트 촬영` 또는 `갤러리 등록` → (흐림 경고가 뜨면 다시 촬영) → 모서리 지정 → `상품 표의 위치를 찾아 OCR 분석`
- 결과 화면: `인식 방식`(예: `기기 OCR 4개 결과 투표`), 품목별 `※` 메모(숫자 보정, 사전 교정, 신뢰도 낮음 등)를 확인합니다.
- 필요하면 `CLOVA로 정밀 인식 · 남은 N회` → 확인창에서 남은 횟수 확인 → `인식 (1회 차감)`
- 저장하면 해당 월 구매상품 화면으로 이동하며, 저장한 상품명은 다음 인식부터 교정 사전에 쓰입니다.
- `더보기 → 정밀 인식`을 끄면 원본 + 확대 분할 2개 패스로 빨라집니다.

## 5. 정확도 측정 (목표 90% 확인 방법)

1. 앱 `더보기 → 정확도 평가 데이터 저장`을 켭니다.
2. 실제 영수증 **50~100장**(편의점, 마트, 식당, 카페, 긴 영수증, 흐린 영수증, 구김)을 인식합니다. 결과를 **영수증과 똑같이 고친 뒤 저장**하면 그 내용이 정답(`*.truth.json`)이 됩니다.
3. 휴대폰의 `Android/data/com.capstone.receiptnote/files/ocr-dumps/` 폴더를 PC로 복사합니다.
4. 실행:

```bash
node tools/evaluate-ocr.js <복사한 ocr-dumps 폴더> --target 0.9 --json report.json
```

출력 예(가상 예시 데이터 `tests/eval-sample`):

```
파이프라인    영수증  문자정확도  필드정답률  품목P   품목R   F1     CLOVA호출  판정
기기             2    67.9%      59.1%     100.0%  50.0%  66.7%       0     미달
CLOVA            1   100.0%     100.0%     100.0% 100.0% 100.0%       1     달성
하이브리드        2   100.0%     100.0%     100.0% 100.0% 100.0%       1     달성
```

- **문자 정확도** = 1 − (상품명·상호명의 글자 편집 거리 합 / 정답 글자 수). 빠진 품목은 전부 오류, 없는 품목을 만들어 내면 그 글자 수만큼 오류.
- **필드별 정답률** = 상호명·날짜·총액 + 품목마다 상품명·수량·단가·금액이 정확히 일치한 비율. 필드별 세부 수치도 출력합니다.
- **하이브리드** = 실제 앱 동작(기기 결과가 불확실할 때만 CLOVA). `CLOVA호출` 열로 비용을 함께 봅니다.
- 상품명 사전은 **leave-one-out**(그 영수증을 뺀 나머지 정답 상품명)으로 적용해 실제 사용 상황을 흉내 냅니다. `--no-dict`로 끌 수 있습니다.
- 기기 인식이 실패한 영수증 목록과 이유가 함께 나오므로, 어떤 유형을 개선할지 고를 수 있습니다.

### 실측 후 조정할 값

| 값 | 위치 | 기본 |
|---|---|---|
| 확대 목표 줄 높이 | `TiledOcr.TARGET_LINE_PX` | 30px |
| 흐림 경고 기준 | `MainActivity.BLUR_THRESHOLD` | 40 |
| 헤더 라벨 유사도 | `fuzzyRole` | 0.78 |
| 사전 교정 유사도 | `correctName` | 사용자 0.82 / 기본 0.86 |
| 낮은 신뢰도 기준 | `parseRow` | 0.55 |

## 6. 자동 테스트

```bash
for t in tests/*.test.js; do node "$t"; done
```

| 테스트 | 내용 |
|---|---|
| `table-parser`, `table-variations` | v1.3 표 인식 회귀 테스트(열 순서 4종, 2줄 헤더, 푸터 제외, 한 줄 통합 OCR) |
| `hangul-correction` | 자모 유사도, 흐린 헤더·푸터, 숫자 교정, 사전 교정, 신뢰도 |
| `fusion` | 서로 다른 곳이 틀린 3개 패스 → 투표로 정답 복원, 한 패스만의 유령 품목 제거 |
| `clova` | CLOVA 응답 변환, 기기 교차검증, 필드 누락 응답 |
| `clova-dialog` | 확인창의 남은 횟수, 완료·실패·한도 소진·미설정 알림창, 평가 데이터 저장 |
| `evaluate` | 평가 도구 지표 계산 |
| `webview-flow` | 인식 → 수정 → 저장 → 구매상품 화면 |

모든 테스트는 **인공 데이터**입니다. Java 코드는 실제 Android 프레임워크·OpenCV 클래스와 ML Kit 대체(stub) 클래스로 컴파일 검사만 했고, **실기기 빌드·실행과 실제 CLOVA 호출은 아직 하지 않았습니다.**

미리보기: `tests/clova-confirm-preview.png`, `tests/clova-complete-preview.png`, `tests/clova-result-preview.png`, `tests/clova-settings-preview.png`

## 7. 구성

```
app/src/main/java/com/capstone/receiptnote/
  MainActivity.java          촬영/갤러리/스캐너, 다중 패스 OCR, CLOVA 호출, 평가 데이터 저장
  TiledOcr.java              겹치는 띠 분할 + 확대 OCR, 좌표 복원, 중복 제거
  ReceiptImageEnhancer.java  자동 원근 보정, CLAHE, 그림자 제거, 적응형 이진화, 흐림 점수
  ClovaService.java          CLOVA 요청, 월 사용량·남은 횟수, 설정
  SecureStore.java           Secret Key 암호화(Android Keystore)
  ReceiptDatabase.java       거래·구매상품 SQLite (source: ocr / clova / manual)
app/src/main/assets/
  hangul.js                  자모 분해, 가중 편집 거리, 유사도, 사전 매칭
  receipt-parser.js          표 헤더/열 좌표, 숫자·사전 교정, 다중 패스 투표, 품질 판정
  clova-receipt.js           CLOVA 영수증 응답 변환 + 기기 결과 교차검증
  app.js / index.html / styles.css   화면, CLOVA 설정·알림창
tools/evaluate-ocr.js        정확도 평가
tests/                       자동 테스트, fixtures, eval-sample(가상)
```

## 참고 문서

- [ML Kit Text Recognition v2 (Android)](https://developers.google.com/ml-kit/vision/text-recognition/v2/android): 입력 이미지 가이드(문자 크기, 초점)
- [ML Kit `Text.Element`](https://developers.google.com/android/reference/com/google/mlkit/vision/text/Text.Element): 바운딩 박스, 신뢰도
- [NAVER Cloud CLOVA OCR](https://api.ncloud-docs.com/docs/ai-application-service-ocr): Document OCR(영수증) API
- [OpenCV `adaptiveThreshold`](https://docs.opencv.org/4.x/d7/d4d/tutorial_py_thresholding.html)
- 캡스톤 설계 문서: FR-003 구매정보 추출, FR-004 정보 수정, FR-006 가계부 저장, TBL-003 세부품목 테이블
