/** 프록시가 열어줄 수 있는 호스트 — 인스타그램 CDN으로만 제한한다 (SSRF 방지). */
const ALLOWED_HOST_SUFFIXES = ["cdninstagram.com", "fbcdn.net", "instagram.com"];

export function isAllowedMediaUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;

  const host = url.hostname.toLowerCase();
  return ALLOWED_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}

export type MediaProxyMode = "inline" | "download";

/** 미디어를 우리 서버를 거쳐 받도록 하는 주소 (핫링크 차단·CORS 회피용) */
export function mediaProxyUrl(
  mediaUrl: string,
  filename: string,
  mode: MediaProxyMode = "inline",
): string {
  const params = new URLSearchParams({ u: mediaUrl, name: filename, mode });
  return `/api/instagram/media?${params.toString()}`;
}
