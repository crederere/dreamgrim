import { NextResponse } from "next/server";
import { z } from "zod";
import { isAllowedMediaUrl } from "@/lib/instagram/cdn";
import { createZip, type ZipEntry } from "@/lib/instagram/zip";

export const dynamic = "force-dynamic";

const MAX_ITEMS = 30;
const MAX_TOTAL_BYTES = 300 * 1024 * 1024;
const CONCURRENCY = 3;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const ZipSchema = z.object({
  filename: z.string().max(80).optional(),
  items: z
    .array(
      z.object({
        url: z.string().min(1),
        filename: z.string().min(1).max(120),
      }),
    )
    .min(1, "다운로드할 미디어가 없습니다")
    .max(MAX_ITEMS, `한 번에 최대 ${MAX_ITEMS}개까지 묶을 수 있습니다`),
});

function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  let counter = 2;
  let candidate = `${base}_${counter}${ext}`;
  while (used.has(candidate)) {
    counter += 1;
    candidate = `${base}_${counter}${ext}`;
  }
  used.add(candidate);
  return candidate;
}

async function downloadOne(url: string): Promise<Uint8Array> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "*/*",
      Referer: "https://www.instagram.com/",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) {
    throw new Error(`미디어 응답 오류 (${response.status})`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/** 게시물의 모든 사진·영상을 하나의 ZIP으로 묶어 돌려준다. */
export async function POST(request: Request) {
  let parsed: z.infer<typeof ZipSchema>;
  try {
    parsed = ZipSchema.parse(await request.json());
  } catch (error) {
    const message =
      error instanceof z.ZodError
        ? (error.issues[0]?.message ?? "입력값이 올바르지 않습니다")
        : "입력값이 올바르지 않습니다";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  if (parsed.items.some((item) => !isAllowedMediaUrl(item.url))) {
    return NextResponse.json(
      { error: "허용되지 않은 미디어 주소가 포함되어 있습니다." },
      { status: 400 },
    );
  }

  const entries: ZipEntry[] = new Array(parsed.items.length);
  const usedNames = new Set<string>();
  let totalBytes = 0;

  try {
    for (let start = 0; start < parsed.items.length; start += CONCURRENCY) {
      const chunk = parsed.items.slice(start, start + CONCURRENCY);
      const downloaded = await Promise.all(chunk.map((item) => downloadOne(item.url)));

      downloaded.forEach((data, offset) => {
        totalBytes += data.length;
        entries[start + offset] = {
          name: uniqueName(parsed.items[start + offset].filename, usedNames),
          data,
        };
      });

      if (totalBytes > MAX_TOTAL_BYTES) {
        return NextResponse.json(
          { error: "전체 용량이 너무 큽니다. 파일을 하나씩 저장해 주세요." },
          { status: 413 },
        );
      }
    }
  } catch (error) {
    console.error("[instagram] ZIP 생성 실패:", error);
    return NextResponse.json(
      { error: "파일을 모두 받지 못했습니다. 다시 시도해 주세요." },
      { status: 502 },
    );
  }

  const zip = createZip(entries);
  const zipName = (parsed.filename ?? "instagram").replace(/[^A-Za-z0-9._-]/g, "_");

  return new NextResponse(zip.slice().buffer as ArrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(zip.length),
      "Content-Disposition": `attachment; filename="${zipName}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
