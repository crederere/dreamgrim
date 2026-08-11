"use client";

/* eslint-disable @next/next/no-img-element -- 인스타그램 CDN 이미지는 프록시로 그대로 전달한다 */

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  ClipboardPaste,
  Download,
  Film,
  ImageIcon,
  Layers,
  Link2,
  Loader2,
  Package,
} from "lucide-react";
import { mediaProxyUrl } from "@/lib/instagram/cdn";
import type {
  InstagramMedia,
  InstagramPost,
  InstagramProfile,
  InstagramResolveResult,
} from "@/lib/instagram/types";

const EXAMPLE = "https://www.instagram.com/p/XXXXXXXXXXX/";

function triggerBrowserDownload(href: string, filename: string) {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function MediaCard({ media, index }: { media: InstagramMedia; index: number }) {
  const previewSrc = mediaProxyUrl(media.thumbnailUrl, media.filename, "inline");
  const isVideo = media.type === "video";

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: index * 0.05, ease: [0.22, 1, 0.36, 1] }}
      className="glass rounded-2xl overflow-hidden flex flex-col"
    >
      <div className="relative bg-surface-100 aspect-square flex items-center justify-center">
        {isVideo ? (
          <video
            controls
            playsInline
            preload="metadata"
            poster={previewSrc}
            src={mediaProxyUrl(media.url, media.filename, "inline")}
            className="w-full h-full object-contain"
          />
        ) : (
          <img
            src={previewSrc}
            alt={`인스타그램 미디어 ${index + 1}`}
            loading="lazy"
            className="w-full h-full object-cover"
          />
        )}

        <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-surface-0/80 backdrop-blur px-2.5 py-1 text-[11px] font-medium text-text-secondary">
          {isVideo ? <Film className="w-3 h-3" /> : <ImageIcon className="w-3 h-3" />}
          {isVideo ? "영상" : "사진"}
        </span>
      </div>

      <div className="flex items-center justify-between gap-3 p-3.5">
        <span className="text-[11px] text-text-muted tabular-nums">
          {media.width && media.height ? `${media.width} × ${media.height}` : "원본 화질"}
        </span>
        <button
          onClick={() =>
            triggerBrowserDownload(
              mediaProxyUrl(media.url, media.filename, "download"),
              media.filename,
            )
          }
          className="inline-flex items-center gap-1.5 rounded-full bg-primary-600/90 hover:bg-primary-500 px-3.5 py-1.5 text-[12px] font-semibold text-white transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          저장
        </button>
      </div>
    </motion.div>
  );
}

export default function InstagramDownloader() {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [post, setPost] = useState<InstagramPost | null>(null);
  const [profile, setProfile] = useState<InstagramProfile | null>(null);

  async function resolve(url: string, options: { keepProfile?: boolean } = {}) {
    const trimmed = url.trim();
    if (!trimmed) {
      setError("인스타그램 링크를 입력해 주세요.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/instagram/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = (await response.json()) as InstagramResolveResult | { error: string };

      if (!response.ok || !("kind" in data)) {
        throw new Error(
          "error" in data ? data.error : "게시물을 불러오지 못했습니다.",
        );
      }

      if (data.kind === "post") {
        setPost(data);
        if (!options.keepProfile) setProfile(null);
      } else {
        setProfile(data);
        setPost(null);
        if (data.posts.length === 0) {
          setError("이 계정에서 불러올 수 있는 게시물이 없습니다.");
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "게시물을 불러오지 못했습니다.");
      setPost(null);
    } finally {
      setLoading(false);
    }
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setInput(text);
        await resolve(text);
      }
    } catch {
      setError("클립보드를 읽지 못했습니다. 링크를 직접 붙여넣어 주세요.");
    }
  }

  async function downloadAllAsZip(target: InstagramPost) {
    setZipping(true);
    setError(null);
    try {
      const response = await fetch("/api/instagram/zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: `${target.username ?? "instagram"}_${target.shortcode}`,
          items: target.media.map((media) => ({
            url: media.url,
            filename: media.filename,
          })),
        }),
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "ZIP을 만들지 못했습니다.");
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      triggerBrowserDownload(
        objectUrl,
        `${target.username ?? "instagram"}_${target.shortcode}.zip`,
      );
      // 브라우저가 저장을 시작할 시간을 준 뒤 정리한다.
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ZIP을 만들지 못했습니다.");
    } finally {
      setZipping(false);
    }
  }

  const busy = loading || zipping;

  return (
    <div className="w-full max-w-5xl mx-auto">
      {/* 입력 */}
      <div className="glass-strong rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Link2 className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !busy) resolve(input);
              }}
              placeholder={EXAMPLE}
              spellCheck={false}
              className="w-full rounded-2xl bg-surface-100/80 border border-white/[0.06] focus:border-primary-500/50 outline-none pl-11 pr-4 py-3.5 text-[14px] text-text-primary placeholder:text-text-muted/70 transition-colors"
            />
          </div>

          <div className="flex gap-2">
            <button
              onClick={pasteFromClipboard}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-2xl bg-surface-200/80 hover:bg-surface-300/80 disabled:opacity-50 px-4 py-3.5 text-[13px] font-medium text-text-secondary transition-colors"
            >
              <ClipboardPaste className="w-4 h-4" />
              붙여넣기
            </button>
            <button
              onClick={() => resolve(input)}
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary-600 hover:bg-primary-500 disabled:opacity-60 px-6 py-3.5 text-[13px] font-semibold text-white transition-colors min-w-[110px]"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              불러오기
            </button>
          </div>
        </div>

        <p className="mt-3 text-[12px] leading-relaxed text-text-muted">
          게시물·릴스 링크를 넣으면 사진과 영상을 원본 화질로 저장할 수 있어요. 프로필 주소나
          @아이디를 넣으면 최근 게시물 목록에서 골라 저장합니다.
        </p>
      </div>

      {/* 오류 */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-fortune-low/20 bg-fortune-low/[0.07] px-4 py-3.5"
          >
            <AlertCircle className="w-4 h-4 text-fortune-low shrink-0 mt-0.5" />
            <p className="text-[13px] leading-relaxed text-text-secondary">{error}</p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 프로필 결과 */}
      {profile && !post && (
        <section className="mt-8">
          <div className="flex items-center gap-4">
            {profile.profilePicUrl && (
              <img
                src={mediaProxyUrl(profile.profilePicUrl, `${profile.username}.jpg`, "inline")}
                alt={profile.username}
                className="w-14 h-14 rounded-full object-cover border border-white/10"
              />
            )}
            <div>
              <p className="text-[15px] font-semibold text-text-primary">
                @{profile.username}
              </p>
              <p className="text-[12px] text-text-muted">
                {profile.fullName ? `${profile.fullName} · ` : ""}
                게시물 {profile.postCount?.toLocaleString("ko-KR") ?? profile.posts.length}개
              </p>
            </div>
          </div>

          <p className="mt-6 mb-3 text-[13px] text-text-secondary">
            저장할 게시물을 선택하세요.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {profile.posts.map((item) => (
              <button
                key={item.shortcode}
                onClick={() => resolve(item.url, { keepProfile: true })}
                disabled={busy}
                className="group relative aspect-square rounded-2xl overflow-hidden border border-white/[0.06] hover:border-primary-500/40 transition-colors disabled:opacity-60"
              >
                <img
                  src={mediaProxyUrl(item.thumbnailUrl, `${item.shortcode}.jpg`, "inline")}
                  alt={item.caption ?? item.shortcode}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500"
                />
                <span className="absolute top-2 right-2 text-text-primary/90 drop-shadow">
                  {item.isCarousel ? (
                    <Layers className="w-4 h-4" />
                  ) : item.isVideo ? (
                    <Film className="w-4 h-4" />
                  ) : null}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 게시물 결과 */}
      {post && (
        <section className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              {profile && (
                <button
                  onClick={() => setPost(null)}
                  className="mb-2 inline-flex items-center gap-1.5 text-[12px] text-text-muted hover:text-text-primary transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />@{profile.username} 목록으로
                </button>
              )}
              <p className="text-[15px] font-semibold text-text-primary">
                {post.username ? `@${post.username}` : "인스타그램 게시물"}
              </p>
              <p className="text-[12px] text-text-muted">
                사진·영상 {post.media.length}개
                {formatDate(post.takenAt) ? ` · ${formatDate(post.takenAt)}` : ""}
              </p>
            </div>

            {post.media.length > 1 && (
              <button
                onClick={() => downloadAllAsZip(post)}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-full bg-gold-500/90 hover:bg-gold-400 disabled:opacity-60 px-5 py-2.5 text-[13px] font-semibold text-surface-0 transition-colors"
              >
                {zipping ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Package className="w-4 h-4" />
                )}
                전체 저장 (ZIP)
              </button>
            )}
          </div>

          {post.caption && (
            <p className="mt-4 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-2xl bg-surface-100/60 px-4 py-3 text-[13px] leading-relaxed text-text-secondary">
              {post.caption}
            </p>
          )}

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {post.media.map((media, index) => (
              <MediaCard key={media.id} media={media} index={index} />
            ))}
          </div>
        </section>
      )}

      <p className="mt-10 text-center text-[11px] leading-relaxed text-text-muted/80">
        공개 게시물만 불러올 수 있습니다. 내려받은 사진·영상의 저작권은 원저작자에게 있으니
        개인적인 용도로만 사용해 주세요.
      </p>
    </div>
  );
}
