import { NextResponse } from "next/server";
import { isAllowedMediaUrl } from "@/lib/instagram/cdn";

export const dynamic = "force-dynamic";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/** 브라우저가 저장할 파일명 — 한글 등 비ASCII는 RFC 5987 형식을 함께 넣는다. */
function contentDisposition(filename: string, mode: "inline" | "download"): string {
  const safe = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const disposition = mode === "download" ? "attachment" : "inline";
  return `${disposition}; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * 인스타그램 CDN 미디어를 우리 서버를 거쳐 전달한다.
 * - CDN이 브라우저 직접 다운로드(리퍼러/CORS)를 막는 문제를 우회
 * - Content-Disposition을 붙여 파일로 저장되게 함
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const target = searchParams.get("u");
  const mode = searchParams.get("mode") === "download" ? "download" : "inline";
  const filename = (searchParams.get("name") ?? "instagram-media").slice(0, 120);

  if (!target || !isAllowedMediaUrl(target)) {
    return NextResponse.json(
      { error: "허용되지 않은 미디어 주소입니다." },
      { status: 400 },
    );
  }

  const rangeHeader = request.headers.get("range");

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "*/*",
        Referer: "https://www.instagram.com/",
        ...(rangeHeader ? { Range: rangeHeader } : {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    console.error("[instagram] 미디어 프록시 실패:", error);
    return NextResponse.json(
      { error: "미디어를 가져오지 못했습니다. 링크가 만료되었을 수 있어요." },
      { status: 502 },
    );
  }

  if (!upstream.ok || !upstream.body) {
    return NextResponse.json(
      { error: "미디어를 가져오지 못했습니다. 다시 불러온 뒤 시도해 주세요." },
      { status: upstream.status === 404 ? 404 : 502 },
    );
  }

  const headers = new Headers({
    "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
    "Content-Disposition": contentDisposition(filename, mode),
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes",
  });

  const contentLength = upstream.headers.get("content-length");
  if (contentLength) headers.set("Content-Length", contentLength);
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) headers.set("Content-Range", contentRange);

  return new NextResponse(upstream.body, {
    status: upstream.status === 206 ? 206 : 200,
    headers,
  });
}
