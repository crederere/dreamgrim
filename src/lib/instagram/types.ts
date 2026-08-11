export type InstagramMediaType = "image" | "video";

export interface InstagramMedia {
  /** 캐러셀 내 순번 기반의 안정적인 키 */
  id: string;
  type: InstagramMediaType;
  /** 원본(최고 화질) 파일 주소 — CDN 직링크 */
  url: string;
  /** 미리보기용 이미지 주소 (영상은 커버 이미지) */
  thumbnailUrl: string;
  width: number;
  height: number;
  /** 저장될 파일명 (확장자 포함) */
  filename: string;
}

export interface InstagramPost {
  kind: "post";
  shortcode: string;
  url: string;
  username: string | null;
  caption: string | null;
  /** 게시 시각 (ISO 8601) */
  takenAt: string | null;
  isCarousel: boolean;
  media: InstagramMedia[];
}

export interface InstagramProfilePost {
  shortcode: string;
  url: string;
  thumbnailUrl: string;
  isVideo: boolean;
  isCarousel: boolean;
  caption: string | null;
}

export interface InstagramProfile {
  kind: "profile";
  username: string;
  fullName: string | null;
  profilePicUrl: string | null;
  isPrivate: boolean;
  postCount: number | null;
  posts: InstagramProfilePost[];
}

export type InstagramResolveResult = InstagramPost | InstagramProfile;
