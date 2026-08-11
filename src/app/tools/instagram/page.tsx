import type { Metadata } from "next";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import StarField from "@/components/dream/StarField";
import InstagramDownloader from "@/components/instagram/InstagramDownloader";

export const metadata: Metadata = {
  title: "인스타그램 사진·영상 저장",
  description:
    "인스타그램 게시물·릴스 링크를 넣으면 사진과 영상을 원본 화질로 저장할 수 있습니다. 여러 장(캐러셀)은 ZIP으로 한 번에 저장하세요.",
  keywords: [
    "인스타그램 다운로드",
    "인스타 사진 저장",
    "릴스 다운로드",
    "인스타 영상 저장",
    "인스타그램 저장",
  ],
  openGraph: {
    title: "인스타그램 사진·영상 저장 | 꿈그림",
    description:
      "게시물·릴스 링크만 넣으면 사진과 영상을 원본 화질로 저장합니다.",
    type: "website",
  },
};

export default function InstagramToolPage() {
  return (
    <div className="relative min-h-screen bg-surface-0">
      <StarField />
      <Header />

      <main className="relative z-10 mx-auto max-w-7xl px-5 sm:px-8 pt-28 sm:pt-36 pb-24">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <span className="inline-block rounded-full border border-white/[0.06] bg-surface-100/60 px-3.5 py-1.5 text-[11px] font-medium tracking-wide text-text-muted">
            무료 · 로그인 없이
          </span>
          <h1 className="mt-5 font-[family-name:var(--font-display)] text-[32px] sm:text-[44px] font-bold leading-tight text-text-primary">
            인스타그램 <span className="text-gradient">사진·영상 저장</span>
          </h1>
          <p className="mt-4 text-[14px] sm:text-[15px] leading-relaxed text-text-secondary">
            게시물이나 릴스 링크를 붙여넣으면 원본 화질 그대로 내려받을 수 있어요.
            여러 장으로 올린 게시물은 ZIP으로 한 번에 저장됩니다.
          </p>
        </div>

        <InstagramDownloader />
      </main>

      <Footer />
    </div>
  );
}
