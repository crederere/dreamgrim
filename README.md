This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## 인스타그램 사진·영상 저장 (`/tools/instagram`)

공개 게시물 링크를 넣으면 사진·영상을 원본 화질로 내려받는 도구입니다.

- **지원 링크**: 게시물(`/p/…`), 릴스(`/reel/…`, `/reels/…`), IGTV(`/tv/…`), 공유 링크(`/share/…`),
  프로필(`instagram.com/아이디` 또는 `@아이디` → 최근 게시물 24개 중 선택). 스토리는 로그인이 필요해 미지원.
- **여러 장 게시물(캐러셀)**은 각각 저장하거나 `전체 저장 (ZIP)`으로 한 번에 받습니다.

### API

| 라우트 | 설명 |
| --- | --- |
| `POST /api/instagram/resolve` | `{ url }` → 게시물 메타데이터 + 미디어 목록, 또는 프로필의 최근 게시물 목록 |
| `GET /api/instagram/media?u=…&name=…&mode=inline\|download` | 인스타그램 CDN 미디어 프록시 (Range 지원, `download`면 파일로 저장) |
| `POST /api/instagram/zip` | `{ items: [{ url, filename }] }` → 무압축 ZIP (최대 30개 / 300MB) |

`u`로 넘어오는 주소는 `*.cdninstagram.com`, `*.fbcdn.net`, `*.instagram.com`만 허용합니다(SSRF 방지).

### 동작 방식과 한계

게시물 조회는 세 가지 경로를 순서대로 시도합니다: 웹 GraphQL 쿼리 → media id 기반 웹 API →
임베드 페이지 파싱. 인스타그램이 비로그인 조회 정책을 바꾸면 세 경로 모두 막힐 수 있으며,
그때는 사용자에게 이유가 담긴 오류 메시지가 표시됩니다.

세 경로가 모두 막힐 때를 대비해, 운영자 계정의 세션 쿠키를 환경변수로 넣으면 그 세션으로 조회합니다(선택 사항).

```bash
INSTAGRAM_SESSIONID=... # 인스타그램 로그인 후 sessionid 쿠키 값
```

내려받은 사진·영상의 저작권은 원저작자에게 있습니다. 공개 게시물만 대상으로 하며,
개인적 용도 외 사용은 인스타그램 이용약관·저작권법에 저촉될 수 있습니다.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
