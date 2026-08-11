import type {
  InstagramMedia,
  InstagramPost,
  InstagramProfile,
  InstagramProfilePost,
  InstagramResolveResult,
} from "./types";
import {
  InstagramUrlError,
  parseInstagramTarget,
  postUrlFromShortcode,
  shortcodeToMediaId,
} from "./url";

export class InstagramFetchError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "InstagramFetchError";
    this.status = status;
  }
}

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
/** 인스타그램 웹앱이 사용하는 공개 App ID */
const IG_APP_ID = "936619743392459";
const TIMEOUT_MS = 15_000;

/**
 * 로그인 없이 열람 가능한 공개 게시물만 대상으로 한다.
 * 인스타그램이 비로그인 요청을 막는 경우를 대비해, 운영자가 자신의 세션 쿠키를
 * INSTAGRAM_SESSIONID 로 넣어두면 그 세션으로 조회한다. (선택 사항)
 */
function commonHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
    "Accept-Language": "en-US,en;q=0.9,ko;q=0.8",
    "X-IG-App-ID": IG_APP_ID,
    "Sec-Fetch-Site": "same-origin",
    ...extra,
  };

  const sessionId = process.env.INSTAGRAM_SESSIONID?.trim();
  if (sessionId) {
    headers["Cookie"] = `sessionid=${sessionId}`;
  }
  return headers;
}

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/* ------------------------------------------------------------------ */
/* JSON 안전 접근 헬퍼                                                  */
/* ------------------------------------------------------------------ */

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** "a.b.0.c" 경로로 중첩 값을 꺼낸다. 숫자 키는 배열 인덱스로 다룬다. */
function dig(source: unknown, path: string): unknown {
  let current: unknown = source;
  for (const key of path.split(".")) {
    if (Array.isArray(current)) {
      const index = Number(key);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
      continue;
    }
    const record = asRecord(current);
    if (!record) return undefined;
    current = record[key];
  }
  return current;
}

/** {width, url} 후보 목록에서 가장 큰 해상도를 고른다. */
function largestCandidate(
  candidates: unknown[],
  urlKey: string,
  widthKey: string,
  heightKey: string,
): { url: string; width: number; height: number } | null {
  let best: { url: string; width: number; height: number } | null = null;
  for (const raw of candidates) {
    const candidate = asRecord(raw);
    if (!candidate) continue;
    const url = asString(candidate[urlKey]);
    if (!url) continue;
    const width = asNumber(candidate[widthKey]) ?? 0;
    const height = asNumber(candidate[heightKey]) ?? 0;
    if (!best || width > best.width) {
      best = { url, width, height };
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* 파일명                                                              */
/* ------------------------------------------------------------------ */

function sanitizeFilePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 40) || "instagram";
}

function buildFilename(
  username: string | null,
  shortcode: string,
  index: number,
  total: number,
  type: InstagramMedia["type"],
): string {
  const owner = sanitizeFilePart(username ?? "instagram");
  const suffix = total > 1 ? `_${String(index + 1).padStart(2, "0")}` : "";
  const ext = type === "video" ? "mp4" : "jpg";
  return `${owner}_${sanitizeFilePart(shortcode)}${suffix}.${ext}`;
}

/* ------------------------------------------------------------------ */
/* 정규화 — GraphQL 응답 (shortcode_media / xdt_shortcode_media)         */
/* ------------------------------------------------------------------ */

function mediaFromGraphNode(
  node: JsonRecord,
  index: number,
  total: number,
  username: string | null,
  shortcode: string,
): InstagramMedia | null {
  const typename = asString(node.__typename) ?? "";
  const isVideo = node.is_video === true || typename.includes("Video");

  const displayResources = largestCandidate(
    asArray(node.display_resources),
    "src",
    "config_width",
    "config_height",
  );
  const thumbnailUrl = asString(node.display_url) ?? displayResources?.url ?? null;
  const videoUrl = asString(node.video_url);

  const url = isVideo ? videoUrl : (displayResources?.url ?? thumbnailUrl);
  if (!url || !thumbnailUrl) return null;

  const type: InstagramMedia["type"] = isVideo ? "video" : "image";
  return {
    id: `${shortcode}-${index}`,
    type,
    url,
    thumbnailUrl,
    width: asNumber(dig(node, "dimensions.width")) ?? displayResources?.width ?? 0,
    height: asNumber(dig(node, "dimensions.height")) ?? displayResources?.height ?? 0,
    filename: buildFilename(username, shortcode, index, total, type),
  };
}

function normalizeGraphMedia(root: JsonRecord): InstagramPost | null {
  const shortcode = asString(root.shortcode);
  if (!shortcode) return null;

  const username = asString(dig(root, "owner.username"));
  const caption = asString(dig(root, "edge_media_to_caption.edges.0.node.text"));

  const childEdges = asArray(dig(root, "edge_sidecar_to_children.edges"));
  const nodes = childEdges.length
    ? childEdges.map((edge) => asRecord(dig(edge, "node"))).filter((n): n is JsonRecord => !!n)
    : [root];

  const media = nodes
    .map((node, index) => mediaFromGraphNode(node, index, nodes.length, username, shortcode))
    .filter((item): item is InstagramMedia => item !== null);

  if (media.length === 0) return null;

  const takenAtSeconds = asNumber(root.taken_at_timestamp);
  return {
    kind: "post",
    shortcode,
    url: postUrlFromShortcode(shortcode),
    username,
    caption,
    takenAt: takenAtSeconds ? new Date(takenAtSeconds * 1000).toISOString() : null,
    isCarousel: childEdges.length > 0,
    media,
  };
}

/* ------------------------------------------------------------------ */
/* 정규화 — 비공개 웹 API v1 응답                                        */
/* ------------------------------------------------------------------ */

function mediaFromApiItem(
  item: JsonRecord,
  index: number,
  total: number,
  username: string | null,
  shortcode: string,
): InstagramMedia | null {
  const mediaType = asNumber(item.media_type);
  const isVideo = mediaType === 2 || asArray(item.video_versions).length > 0;

  const image = largestCandidate(
    asArray(dig(item, "image_versions2.candidates")),
    "url",
    "width",
    "height",
  );
  const video = largestCandidate(asArray(item.video_versions), "url", "width", "height");

  const thumbnailUrl = image?.url ?? null;
  const url = isVideo ? (video?.url ?? null) : (image?.url ?? null);
  if (!url || !thumbnailUrl) return null;

  const type: InstagramMedia["type"] = isVideo ? "video" : "image";
  // 영상은 커버 이미지가 아니라 영상 자체의 해상도를 표기한다.
  const dimensionSource = isVideo ? (video ?? image) : image;
  return {
    id: `${shortcode}-${index}`,
    type,
    url,
    thumbnailUrl,
    width: asNumber(item.original_width) ?? dimensionSource?.width ?? 0,
    height: asNumber(item.original_height) ?? dimensionSource?.height ?? 0,
    filename: buildFilename(username, shortcode, index, total, type),
  };
}

function normalizeApiMedia(root: JsonRecord, fallbackShortcode: string): InstagramPost | null {
  const shortcode = asString(root.code) ?? fallbackShortcode;
  const username = asString(dig(root, "user.username"));
  const caption = asString(dig(root, "caption.text"));

  const carousel = asArray(root.carousel_media)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => entry !== null);
  const items = carousel.length ? carousel : [root];

  const media = items
    .map((item, index) => mediaFromApiItem(item, index, items.length, username, shortcode))
    .filter((item): item is InstagramMedia => item !== null);

  if (media.length === 0) return null;

  const takenAt = asNumber(root.taken_at);
  return {
    kind: "post",
    shortcode,
    url: postUrlFromShortcode(shortcode),
    username,
    caption,
    takenAt: takenAt ? new Date(takenAt * 1000).toISOString() : null,
    isCarousel: carousel.length > 0,
    media,
  };
}

/* ------------------------------------------------------------------ */
/* 조회 전략                                                            */
/* ------------------------------------------------------------------ */

interface AttemptContext {
  statuses: number[];
}

/** 1순위: 웹앱이 쓰는 GraphQL 쿼리 */
async function fetchViaGraphql(
  shortcode: string,
  ctx: AttemptContext,
): Promise<InstagramPost | null> {
  const docIds = ["8845758582119845", "10015901848480474"];

  for (const docId of docIds) {
    const body = new URLSearchParams({
      doc_id: docId,
      server_timestamps: "true",
      variables: JSON.stringify({
        shortcode,
        fetch_tagged_user_count: null,
        hoisted_comment_id: null,
        hoisted_reply_id: null,
      }),
    });

    const response = await request("https://www.instagram.com/graphql/query", {
      method: "POST",
      headers: commonHeaders({
        "Content-Type": "application/x-www-form-urlencoded",
        "X-FB-Friendly-Name": "PolarisPostActionLoadPostQueryQuery",
        Referer: postUrlFromShortcode(shortcode),
      }),
      body,
    });
    ctx.statuses.push(response.status);
    if (!response.ok) continue;

    const json = (await response.json()) as unknown;
    const node =
      asRecord(dig(json, "data.xdt_shortcode_media")) ??
      asRecord(dig(json, "data.shortcode_media"));
    if (!node) continue;

    const post = normalizeGraphMedia(node);
    if (post) return post;
  }

  return null;
}

/** 2순위: media id 기반 웹 API */
async function fetchViaApiV1(
  shortcode: string,
  ctx: AttemptContext,
): Promise<InstagramPost | null> {
  const mediaId = shortcodeToMediaId(shortcode);
  if (!mediaId) return null;

  const response = await request(
    `https://www.instagram.com/api/v1/media/${mediaId}/info/`,
    {
      headers: commonHeaders({
        Accept: "*/*",
        Referer: postUrlFromShortcode(shortcode),
      }),
    },
  );
  ctx.statuses.push(response.status);
  if (!response.ok) return null;

  const json = (await response.json()) as unknown;
  const item = asRecord(asArray(dig(json, "items"))[0]);
  if (!item) return null;

  return normalizeApiMedia(item, shortcode);
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** 3순위: 임베드 페이지 HTML — 위 두 경로가 막혔을 때의 최후 수단 */
async function fetchViaEmbed(
  shortcode: string,
  ctx: AttemptContext,
): Promise<InstagramPost | null> {
  const response = await request(
    `https://www.instagram.com/p/${shortcode}/embed/captioned/`,
    {
      headers: commonHeaders({
        Accept: "text/html,application/xhtml+xml",
        "Sec-Fetch-Site": "none",
      }),
    },
  );
  ctx.statuses.push(response.status);
  if (!response.ok) return null;

  const html = await response.text();

  // 임베드 페이지에는 게시물 데이터가 JSON 문자열로 한 번 더 감싸여 들어있다.
  const contextMatch = html.match(/"contextJSON":"((?:\\.|[^"\\])*)"/);
  if (contextMatch) {
    try {
      const decoded = JSON.parse(`"${contextMatch[1]}"`) as string;
      const context = JSON.parse(decoded) as unknown;
      const node =
        asRecord(dig(context, "shortcode_media")) ??
        asRecord(dig(context, "graphql.shortcode_media"));
      if (node) {
        const post = normalizeGraphMedia(node);
        if (post) return post;
      }
    } catch {
      // 파싱 실패 시 아래 og:image 폴백으로 넘어간다.
    }
  }

  const ogImage = html.match(/property="og:image"\s+content="([^"]+)"/);
  if (!ogImage) return null;

  const username = html.match(/"owner":\s*\{[^}]*"username":\s*"([^"]+)"/)?.[1] ?? null;
  const imageUrl = decodeHtmlEntities(ogImage[1]);

  return {
    kind: "post",
    shortcode,
    url: postUrlFromShortcode(shortcode),
    username,
    caption: null,
    takenAt: null,
    isCarousel: false,
    media: [
      {
        id: `${shortcode}-0`,
        type: "image",
        url: imageUrl,
        thumbnailUrl: imageUrl,
        width: 0,
        height: 0,
        filename: buildFilename(username, shortcode, 0, 1, "image"),
      },
    ],
  };
}

function failureFromStatuses(statuses: number[]): InstagramFetchError {
  if (statuses.includes(404)) {
    return new InstagramFetchError(
      "게시물을 찾을 수 없습니다. 삭제되었거나 비공개 계정의 게시물일 수 있어요.",
      404,
    );
  }
  if (statuses.includes(429)) {
    return new InstagramFetchError(
      "인스타그램이 요청 횟수를 제한하고 있습니다. 잠시 후 다시 시도해 주세요.",
      429,
    );
  }
  if (statuses.some((status) => status === 401 || status === 403)) {
    return new InstagramFetchError(
      "인스타그램이 비로그인 조회를 거부했습니다. 공개 게시물인지 확인해 주세요.",
      403,
    );
  }
  return new InstagramFetchError(
    "인스타그램에서 게시물 정보를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.",
    502,
  );
}

export async function resolvePost(shortcode: string): Promise<InstagramPost> {
  const ctx: AttemptContext = { statuses: [] };
  const strategies = [fetchViaGraphql, fetchViaApiV1, fetchViaEmbed];

  for (const strategy of strategies) {
    try {
      const post = await strategy(shortcode, ctx);
      if (post) return post;
    } catch (error) {
      console.error(`[instagram] ${strategy.name} 실패:`, error);
    }
  }

  throw failureFromStatuses(ctx.statuses);
}

/* ------------------------------------------------------------------ */
/* 프로필                                                              */
/* ------------------------------------------------------------------ */

const PROFILE_POST_LIMIT = 24;

export async function resolveProfile(username: string): Promise<InstagramProfile> {
  const response = await request(
    `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
    {
      headers: commonHeaders({
        Accept: "*/*",
        Referer: `https://www.instagram.com/${username}/`,
      }),
    },
  );

  if (!response.ok) {
    throw failureFromStatuses([response.status]);
  }

  const json = (await response.json()) as unknown;
  const user = asRecord(dig(json, "data.user"));
  if (!user) {
    throw new InstagramFetchError("해당 계정을 찾을 수 없습니다.", 404);
  }

  const isPrivate = user.is_private === true;
  const edges = asArray(dig(user, "edge_owner_to_timeline_media.edges")).slice(
    0,
    PROFILE_POST_LIMIT,
  );

  const posts: InstagramProfilePost[] = [];
  for (const edge of edges) {
    const node = asRecord(dig(edge, "node"));
    if (!node) continue;
    const shortcode = asString(node.shortcode);
    const thumbnailUrl = asString(node.display_url) ?? asString(node.thumbnail_src);
    if (!shortcode || !thumbnailUrl) continue;

    posts.push({
      shortcode,
      url: postUrlFromShortcode(shortcode),
      thumbnailUrl,
      isVideo: node.is_video === true,
      isCarousel: asString(node.__typename) === "GraphSidecar",
      caption: asString(dig(node, "edge_media_to_caption.edges.0.node.text")),
    });
  }

  if (isPrivate && posts.length === 0) {
    throw new InstagramFetchError(
      "비공개 계정이라 게시물을 불러올 수 없습니다.",
      403,
    );
  }

  return {
    kind: "profile",
    username: asString(user.username) ?? username,
    fullName: asString(user.full_name),
    profilePicUrl: asString(user.profile_pic_url_hd) ?? asString(user.profile_pic_url),
    isPrivate,
    postCount: asNumber(dig(user, "edge_owner_to_timeline_media.count")),
    posts,
  };
}

/* ------------------------------------------------------------------ */
/* 진입점                                                              */
/* ------------------------------------------------------------------ */

/** /share/... 링크는 실제 게시물 주소로 리다이렉트된다. 한 번 따라가서 최종 주소를 얻는다. */
async function resolveShareUrl(shareUrl: string): Promise<string> {
  const response = await request(shareUrl, {
    method: "GET",
    redirect: "follow",
    headers: commonHeaders({ Accept: "text/html,application/xhtml+xml" }),
  });
  if (response.url && response.url !== shareUrl) return response.url;

  throw new InstagramFetchError(
    "공유 링크의 실제 주소를 찾지 못했습니다. 게시물을 열어 주소를 복사해 주세요.",
    422,
  );
}

export async function resolveInstagram(input: string): Promise<InstagramResolveResult> {
  let target = parseInstagramTarget(input);

  if (target.kind === "share") {
    const finalUrl = await resolveShareUrl(target.url);
    target = parseInstagramTarget(finalUrl);
    if (target.kind === "share") {
      throw new InstagramFetchError(
        "공유 링크를 게시물 주소로 변환하지 못했습니다.",
        422,
      );
    }
  }

  if (target.kind === "post") {
    return resolvePost(target.shortcode);
  }
  return resolveProfile(target.username);
}

export { InstagramUrlError };
