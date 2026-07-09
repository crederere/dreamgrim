# 무신사 상품 스크래퍼 (Cafe24 이관용)

무신사 상품 페이지에서 **상품명 · 옵션 · 브랜드 · 가격 · 썸네일 이미지 · 상세페이지 이미지**를
한 번에 긁어서 파일로 저장합니다.

- 상품명에서 **"발매트 증정"** 문구는 자동으로 제거됩니다.
- 상세페이지의 **"발매트 증정" 배너 이미지**는 순번을 지정해 제외할 수 있습니다.

> ⚠️ 무신사는 봇 차단이 있어서 **본인 PC(집/사무실 인터넷)** 에서 실행하는 것을 권장합니다.
> 서버/클라우드 IP는 차단될 수 있습니다.

---

## 1. 준비 (최초 1회)

Node.js 18 이상이 설치되어 있어야 합니다. ([nodejs.org](https://nodejs.org) 에서 설치)

```bash
cd tools/musinsa-scraper
npm install
npx playwright install chromium
```

`--stitch`(상세 이미지 한 장으로 병합) 기능을 쓰려면 추가로:

```bash
npm install sharp
```

---

## 2. 실행

```bash
node scrape.mjs https://www.musinsa.com/products/5182989
```

상품번호만 넣어도 됩니다:

```bash
node scrape.mjs 5182989
```

---

## 3. 결과물

`output/5182989/` 폴더에 저장됩니다.

```
output/5182989/
├─ product.json          ← 모든 정보 (상품명/옵션/가격/이미지 목록)
├─ product_name.txt      ← 정리된 상품명 ("발매트 증정" 제거됨)
├─ options.txt           ← 옵션 목록
├─ thumbnails/           ← 썸네일 이미지 전부
├─ detail/               ← 상세페이지 이미지 전부 (순서대로 번호)
│  └─ _preview.html      ← 상세 이미지 미리보기 (발매트 증정 배너 확인용)
└─ _debug/               ← 원본 API 응답 등 (문제 생기면 확인)
```

---

## 4. 상세페이지에서 "발매트 증정" 배너 빼기

"발매트 증정"은 상세페이지에서는 **이미지 배너**라서 자동으로 골라내기 어렵습니다.
대신 미리보기로 순번을 확인한 뒤 제외하면 됩니다.

1. `output/5182989/detail/_preview.html` 을 브라우저로 엽니다.
2. 발매트 증정 배너로 보이는 이미지의 **#번호**를 확인합니다. (예: #5, #6)
3. 그 번호를 빼고 다시 실행합니다:

```bash
node scrape.mjs 5182989 --exclude 5,6
```

제외된 이미지는 파일명에 `_EXCLUDED` 가 붙고, 병합/최종 결과에서 빠집니다.

---

## 5. 옵션들

| 옵션 | 설명 |
|------|------|
| `--exclude 3,4` | 상세 이미지 중 제외할 순번 (1부터 시작) |
| `--stitch` | 상세 이미지를 세로로 이어붙여 `detail_merged.jpg` 한 장 생성 (sharp 필요) |
| `--headed` | 브라우저 창을 띄워 실행 (디버깅용) |
| `--out <폴더>` | 출력 폴더 지정 (기본 `./output`) |

예 (발매트 배너 제외 + 한 장으로 병합):

```bash
node scrape.mjs 5182989 --exclude 5,6 --stitch
```

---

## 6. Cafe24 등록 시

- **상품명**: `product_name.txt` 내용 그대로 사용
- **옵션**: `options.txt` 참고해서 Cafe24 옵션 설정
- **대표이미지**: `thumbnails/` 안의 이미지 사용
- **상세설명**: `detail/` 이미지들을 순서대로 에디터에 넣거나, `--stitch` 로 만든
  `detail_merged.jpg` 한 장을 업로드

---

## 문제 해결

- **이미지가 0개 / 상품명이 안 나올 때**: 무신사가 페이지 구조를 바꿨을 수 있습니다.
  `_debug/api_responses.json`(가로챈 원본 데이터)과 `_debug/dom_images.json` 을
  확인하면 필요한 데이터가 그 안에 들어있습니다.
- **차단(빈 페이지)**: `--headed` 로 실행해 직접 확인하거나, 다른 네트워크에서 시도하세요.
