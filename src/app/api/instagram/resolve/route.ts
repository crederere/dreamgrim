import { NextResponse } from "next/server";
import { z } from "zod";
import { InstagramFetchError, resolveInstagram } from "@/lib/instagram/scraper";
import { InstagramUrlError } from "@/lib/instagram/url";

export const dynamic = "force-dynamic";

const ResolveSchema = z.object({
  url: z
    .string()
    .min(1, "인스타그램 링크를 입력해 주세요")
    .max(500, "링크가 너무 깁니다"),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { url } = ResolveSchema.parse(body);

    const result = await resolveInstagram(url);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "입력값이 올바르지 않습니다" },
        { status: 400 },
      );
    }
    if (error instanceof InstagramUrlError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof InstagramFetchError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    console.error("[instagram] resolve 실패:", error);
    return NextResponse.json(
      { error: "게시물을 불러오는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 500 },
    );
  }
}
