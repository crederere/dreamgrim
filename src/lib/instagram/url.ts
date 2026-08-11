/**
 * 인스타그램 링크 파싱 유틸.
 * 게시물(/p/), 릴스(/reel/, /reels/), IGTV(/tv/), 공유 링크(/share/), 프로필(/username/)을 구분한다.
 */

export type InstagramTarget =
  | { kind: "post"; shortcode: string }
  | { kind: "profile"; username: string }
  /** /share/... 형태의 리다이렉트 링크 — 실제 주소를 한 번 따라가야 한다 */
  | { kind: "share"; url: string };

export class InstagramUrlError extends Error {}

const POST_SEGMENTS = new Set(["p", "reel", "reels", "tv"]);

/** 프로필 이름으로 오해하면 안 되는 인스타그램 예약 경로 */
const RESERVED_SEGMENTS = new Set([
  "p",
  "reel",
  "reels",
  "tv",
  "share",
  "stories",
  "s",
  "explore",
  "accounts",
  "direct",
  "tags",
  "locations",
  "about",
  "developer",
  "legal",
  "challenge",
  "api",
  "graphql",
  "web",
  "oauth",
  "emails",
  "session",
  "sessions",
  "privacy",
  "terms",
  "download",
  "your_activity",
  "favorites",
  "lite",
]);

const SHORTCODE_RE = /^[A-Za-z0-9_-]{5,30}$/;
const USERNAME_RE = /^[A-Za-z0-9._]{1,30}$/;

function toUrl(raw: string): URL {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    return new URL(withScheme);
  } catch {
    throw new InstagramUrlError("올바른 인스타그램 주소가 아닙니다.");
  }
}

function isInstagramHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return host === "instagram.com" || host.endsWith(".instagram.com") || host === "instagr.am";
}

export function parseInstagramTarget(input: string): InstagramTarget {
  const raw = input.trim();
  if (!raw) {
    throw new InstagramUrlError("인스타그램 링크를 입력해 주세요.");
  }

  // @아이디 형태로 프로필을 바로 지정할 수 있게 허용
  if (raw.startsWith("@")) {
    const username = raw.slice(1).replace(/\/+$/, "");
    if (!USERNAME_RE.test(username)) {
      throw new InstagramUrlError("올바른 인스타그램 아이디가 아닙니다.");
    }
    return { kind: "profile", username: username.toLowerCase() };
  }

  const url = toUrl(raw);
  if (!isInstagramHost(url.hostname)) {
    throw new InstagramUrlError("인스타그램(instagram.com) 링크만 사용할 수 있습니다.");
  }

  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length === 0) {
    throw new InstagramUrlError(
      "게시물·릴스 주소 또는 프로필 주소를 넣어주세요. (예: instagram.com/p/XXXXXXX)",
    );
  }

  const [first, second, third] = segments;

  if (first === "share") {
    return { kind: "share", url: url.toString() };
  }

  if (first === "stories") {
    throw new InstagramUrlError("스토리는 로그인이 필요해 지원하지 않습니다.");
  }

  // /p/{code}, /reel/{code}, /tv/{code}
  if (POST_SEGMENTS.has(first)) {
    if (!second || !SHORTCODE_RE.test(second)) {
      throw new InstagramUrlError("게시물 주소에서 게시물 ID를 찾지 못했습니다.");
    }
    return { kind: "post", shortcode: second };
  }

  // /{username}/p/{code}, /{username}/reel/{code}
  if (second && POST_SEGMENTS.has(second)) {
    if (!third || !SHORTCODE_RE.test(third)) {
      throw new InstagramUrlError("게시물 주소에서 게시물 ID를 찾지 못했습니다.");
    }
    return { kind: "post", shortcode: third };
  }

  if (RESERVED_SEGMENTS.has(first) || !USERNAME_RE.test(first)) {
    throw new InstagramUrlError("지원하지 않는 형태의 인스타그램 주소입니다.");
  }

  return { kind: "profile", username: first.toLowerCase() };
}

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** 게시물 shortcode를 내부 media id(숫자 문자열)로 변환한다. */
export function shortcodeToMediaId(shortcode: string): string | null {
  let id = 0n;
  for (const char of shortcode.slice(0, 11)) {
    const index = BASE64_ALPHABET.indexOf(char);
    if (index < 0) return null;
    id = id * 64n + BigInt(index);
  }
  return id > 0n ? id.toString() : null;
}

export function postUrlFromShortcode(shortcode: string): string {
  return `https://www.instagram.com/p/${shortcode}/`;
}
