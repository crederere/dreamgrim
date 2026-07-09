#!/usr/bin/env node
/**
 * 무신사 상품 스크래퍼 (Cafe24 이관용)
 * -------------------------------------------------
 * 무신사 상품 페이지에서 다음을 긁어옵니다.
 *   - 상품명 (상품명에서 "발매트 증정" 문구 자동 제거)
 *   - 옵션 (색상/사이즈 등)
 *   - 브랜드 / 가격
 *   - 썸네일 이미지 전부 다운로드
 *   - 상세페이지 이미지 전부 다운로드
 *
 * 무신사는 봇 차단이 있어서 실제 브라우저(Playwright)로 페이지를 열고,
 * 페이지가 스스로 호출하는 내부 API 응답(JSON)을 가로채서 데이터를 확보합니다.
 * 어떤 선택자가 바뀌어도 견고하게 동작하도록, 가로챈 원본 API 응답과
 * 페이지의 모든 이미지 정보를 _debug 폴더에 함께 저장합니다.
 *
 * 사용법:
 *   node scrape.mjs <상품URL 또는 상품번호> [옵션]
 *
 * 옵션:
 *   --exclude 3,4      상세 이미지 중 제외할 순번(발매트 증정 배너 등). 1부터 시작.
 *   --stitch           상세 이미지를 세로로 이어붙여 한 장의 긴 이미지로 생성 (sharp 필요)
 *   --headed           브라우저 창을 띄워서 실행 (디버깅용)
 *   --out <dir>        출력 폴더 (기본: ./output)
 *
 * 예:
 *   node scrape.mjs https://www.musinsa.com/products/5182989
 *   node scrape.mjs 5182989 --exclude 5,6 --stitch
 */

import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------- 인자 파싱 ----------
const argv = process.argv.slice(2);
if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
  console.log(`사용법: node scrape.mjs <상품URL 또는 상품번호> [--exclude 3,4] [--stitch] [--headed] [--out <dir>]`);
  process.exit(0);
}

function getFlag(name) {
  const i = argv.indexOf(name);
  if (i === -1) return undefined;
  return argv[i + 1];
}

const target = argv[0];
const goodsNo = (target.match(/(\d{4,})/) || [])[1];
if (!goodsNo) {
  console.error('상품번호를 찾을 수 없습니다. URL 또는 숫자 상품번호를 넣어주세요.');
  process.exit(1);
}
const productUrl = /^https?:\/\//.test(target)
  ? target
  : `https://www.musinsa.com/products/${goodsNo}`;

const excludeSet = new Set(
  (getFlag('--exclude') || '')
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => !Number.isNaN(n))
);
const doStitch = argv.includes('--stitch');
const headed = argv.includes('--headed');
const outRoot = getFlag('--out') || path.join(__dirname, 'output');
const outDir = path.join(outRoot, String(goodsNo));
const thumbDir = path.join(outDir, 'thumbnails');
const detailDir = path.join(outDir, 'detail');
const debugDir = path.join(outDir, '_debug');
for (const d of [outDir, thumbDir, detailDir, debugDir]) fs.mkdirSync(d, { recursive: true });

// ---------- 유틸 ----------

// 상품명/텍스트에서 "발매트 증정" 관련 문구 제거
function stripBalmae(text) {
  if (!text) return text;
  let t = String(text);
  // 대괄호/소괄호로 감싸진 "... 발매트 ... 증정 ..." 통째로 제거
  t = t.replace(/[\[\(【]\s*[^\]\)】]*발\s*매트[^\]\)】]*증정[^\]\)】]*[\]\)】]/g, ' ');
  t = t.replace(/[\[\(【]\s*발\s*매트\s*증정\s*[\]\)】]/g, ' ');
  // "발매트 증정 이벤트", "발매트증정" 등 맨텍스트 제거 (뒤따르는 이벤트/사은품 단어 포함)
  t = t.replace(/발\s*매트\s*증정(\s*이벤트)?(\s*사은품)?/g, ' ');
  // 남은 연결기호(+, /, -, |, · , 쉼표) 정리
  t = t.replace(/\s*[+/|·・,]\s*(?=$|[+/|·・,])/g, ' ');
  t = t.replace(/^\s*[+/|·・,\-]\s*/, '').replace(/\s*[+/|·・,\-]\s*$/, '');
  t = t.replace(/\s{2,}/g, ' ').trim();
  return t;
}

function sanitizeFilename(name) {
  return String(name).replace(/[\/\\:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120);
}

function extFromUrl(u) {
  const m = String(u).split('?')[0].match(/\.(jpg|jpeg|png|gif|webp|bmp)$/i);
  return m ? m[1].toLowerCase() : 'jpg';
}

// 재귀적으로 객체 안에서 이미지 URL로 보이는 문자열을 전부 수집
function collectImageUrlsFromJson(obj, acc = new Set()) {
  if (obj == null) return acc;
  if (typeof obj === 'string') {
    const re = /https?:\/\/[^\s"'<>\\]+\.(?:jpg|jpeg|png|gif|webp)(?:\?[^\s"'<>\\]*)?/gi;
    const m = obj.match(re);
    if (m) m.forEach((u) => acc.add(u));
    return acc;
  }
  if (Array.isArray(obj)) {
    obj.forEach((v) => collectImageUrlsFromJson(v, acc));
    return acc;
  }
  if (typeof obj === 'object') {
    for (const v of Object.values(obj)) collectImageUrlsFromJson(v, acc);
  }
  return acc;
}

// 상대경로 이미지 URL 정규화
function normalizeImg(u) {
  if (!u) return null;
  u = u.trim();
  if (u.startsWith('//')) return 'https:' + u;
  if (u.startsWith('/')) return 'https://image.msscdn.net' + u;
  return u;
}

// 다운로드 (브라우저 컨텍스트 사용 → 쿠키/헤더 포함, 봇차단 우회)
async function downloadWithContext(context, url, dest) {
  try {
    const res = await context.request.get(url, { timeout: 60000 });
    if (!res.ok()) return { ok: false, status: res.status() };
    const buf = await res.body();
    fs.writeFileSync(dest, buf);
    return { ok: true, bytes: buf.length };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ---------- 메인 ----------
(async () => {
  console.log(`\n▶ 상품번호: ${goodsNo}`);
  console.log(`▶ URL: ${productUrl}`);
  console.log(`▶ 출력폴더: ${outDir}\n`);

  const browser = await chromium.launch({ headless: !headed });
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 900 },
    locale: 'ko-KR',
  });
  const page = await context.newPage();

  // 페이지가 호출하는 모든 JSON API 응답 가로채기
  const apiResponses = [];
  page.on('response', async (response) => {
    try {
      const url = response.url();
      const ct = (response.headers()['content-type'] || '').toLowerCase();
      if (!/musinsa|msscdn/.test(url)) return;
      if (!ct.includes('json')) return;
      const body = await response.json();
      apiResponses.push({ url, body });
    } catch {
      /* JSON 파싱 실패 무시 */
    }
  });

  console.log('⏳ 페이지 로딩 중...');
  await page.goto(productUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
  // 상세 이미지는 스크롤 시 지연 로딩되므로 끝까지 스크롤
  await autoScroll(page);
  await page.waitForTimeout(2500);

  // ----- 가로챈 API 원본 저장 -----
  fs.writeFileSync(
    path.join(debugDir, 'api_responses.json'),
    JSON.stringify(apiResponses, null, 2)
  );

  // ----- 메인 상품 JSON 찾기 (goodsNo/goodsNm 포함) -----
  let goodsData = null;
  for (const r of apiResponses) {
    const b = r.body;
    const d = b?.data ?? b;
    if (d && (d.goodsNo || d.goodsNm || d.goodsName)) {
      goodsData = d;
      break;
    }
  }

  // ----- 상품명 -----
  let rawName =
    goodsData?.goodsNm ||
    goodsData?.goodsName ||
    (await page.$eval('meta[property="og:title"]', (el) => el.content).catch(() => null)) ||
    (await page.title().catch(() => null)) ||
    '';
  rawName = rawName.replace(/\s*\|\s*무신사.*$/, '').trim();
  const cleanName = stripBalmae(rawName);

  // ----- 브랜드/가격 -----
  const brand =
    goodsData?.brandInfo?.brandName ||
    goodsData?.brand ||
    goodsData?.brandName ||
    (await page.$eval('meta[property="product:brand"]', (el) => el.content).catch(() => null)) ||
    '';
  const price =
    goodsData?.goodsPrice?.salePrice ??
    goodsData?.salePrice ??
    goodsData?.price ??
    goodsData?.goodsPrice?.normalPrice ??
    null;

  // ----- 옵션 추출 -----
  const options = extractOptions(apiResponses, goodsData);

  // ----- 이미지 URL 수집 -----
  // 1) API JSON 안의 모든 이미지
  const jsonImgs = collectImageUrlsFromJson(apiResponses);
  // 2) DOM의 모든 img (컨테이너 정보 포함)
  const domImgs = await page.$$eval('img', (imgs) =>
    imgs.map((im) => {
      const r = im.getBoundingClientRect();
      let container = '';
      let p = im.parentElement;
      for (let i = 0; i < 6 && p; i++) {
        container += ` ${p.id || ''} ${p.className || ''}`;
        p = p.parentElement;
      }
      return {
        src: im.currentSrc || im.src || im.getAttribute('data-src') || '',
        width: Math.round(r.width),
        height: Math.round(r.height),
        container: container.toLowerCase(),
      };
    })
  );
  fs.writeFileSync(path.join(debugDir, 'dom_images.json'), JSON.stringify(domImgs, null, 2));

  // ----- 썸네일 vs 상세 이미지 분류 -----
  // 썸네일: goodsData.goodsImages / og:image / 갤러리(작은 정사각형 다수)
  const thumbUrls = new Set();
  const ogImage = await page.$eval('meta[property="og:image"]', (el) => el.content).catch(() => null);
  if (ogImage) thumbUrls.add(normalizeImg(ogImage));

  // goodsData 안의 상품 이미지 배열
  const imgArrays = [
    goodsData?.goodsImages,
    goodsData?.thumbnailImages,
    goodsData?.images,
    goodsData?.goodsImageList,
  ].filter(Boolean);
  for (const arr of imgArrays) {
    for (const it of arr) {
      const u = normalizeImg(it.imageUrl || it.url || it.image || it.thumbnailImageUrl || it);
      if (u) thumbUrls.add(u);
    }
  }
  if (goodsData?.thumbnailImageUrl) thumbUrls.add(normalizeImg(goodsData.thumbnailImageUrl));

  // 상세 이미지: URL에 detail/goods_detail/prd_detail 이 들어가거나,
  //             DOM에서 폭이 넓고(>=600) 컨테이너에 detail/goods 관련 키워드가 있는 이미지
  const detailUrls = [];
  const detailSeen = new Set();
  const addDetail = (u) => {
    const n = normalizeImg(u);
    if (n && !detailSeen.has(n)) {
      detailSeen.add(n);
      detailUrls.push(n);
    }
  };

  // JSON에 담긴 상세 컨텐츠 HTML이 있으면 그 안의 img 순서대로
  const detailHtml =
    goodsData?.goodsContents ||
    goodsData?.contents ||
    goodsData?.goodsDetail ||
    (findDetailHtml(apiResponses));
  if (detailHtml && typeof detailHtml === 'string') {
    const re = /<img[^>]+(?:src|data-src)=["']([^"']+)["']/gi;
    let m;
    while ((m = re.exec(detailHtml))) addDetail(m[1]);
    fs.writeFileSync(path.join(debugDir, 'detail_content.html'), detailHtml);
  }

  // DOM 기반 상세 이미지 (위 HTML에서 못 잡았을 때 보강)
  for (const im of domImgs) {
    const src = im.src || '';
    if (!src || src.startsWith('data:')) continue;
    const isDetailByUrl = /(detail|goods_detail|prd_detail|\/goods\/|editor)/i.test(src);
    const isDetailByDom = im.width >= 600 && /(detail|goods|contents|editor|description)/.test(im.container);
    if (isDetailByUrl || isDetailByDom) addDetail(src);
  }

  // 상세로 잡힌 것 중 썸네일과 중복되는 건 제거
  for (const t of thumbUrls) {
    const i = detailUrls.indexOf(t);
    if (i !== -1) detailUrls.splice(i, 1);
  }

  // 상세 URL이 하나도 없으면, JSON에서 모은 큰 이미지들을 후보로
  if (detailUrls.length === 0) {
    for (const u of jsonImgs) {
      if (/(detail|goods_detail|prd_detail)/i.test(u)) addDetail(u);
    }
  }

  // ----- 다운로드 -----
  console.log(`\n⬇  썸네일 다운로드 (${thumbUrls.size}개)...`);
  const thumbFiles = [];
  let ti = 0;
  for (const u of thumbUrls) {
    ti++;
    const fn = `thumb_${String(ti).padStart(2, '0')}.${extFromUrl(u)}`;
    const r = await downloadWithContext(context, u, path.join(thumbDir, fn));
    console.log(`   ${r.ok ? '✅' : '❌'} ${fn}  ${u}`);
    if (r.ok) thumbFiles.push({ file: `thumbnails/${fn}`, url: u });
  }

  console.log(`\n⬇  상세 이미지 다운로드 (${detailUrls.length}개)...`);
  const detailFiles = [];
  let di = 0;
  for (const u of detailUrls) {
    di++;
    const excluded = excludeSet.has(di);
    const fn = `detail_${String(di).padStart(2, '0')}${excluded ? '_EXCLUDED' : ''}.${extFromUrl(u)}`;
    const r = await downloadWithContext(context, u, path.join(detailDir, fn));
    const tag = excluded ? '🚫(제외)' : r.ok ? '✅' : '❌';
    console.log(`   ${tag} [${di}] ${fn}  ${u}`);
    if (r.ok) detailFiles.push({ index: di, file: `detail/${fn}`, url: u, excluded });
  }

  // ----- 상세 미리보기 HTML (발매트 증정 배너 찾아 --exclude 지정용) -----
  writePreview(detailDir, detailFiles);

  // ----- 결과 메타 저장 -----
  const meta = {
    goodsNo,
    productUrl,
    productName_original: rawName,
    productName_cleaned: cleanName,
    brand,
    price,
    options,
    thumbnails: thumbFiles,
    detailImages: detailFiles,
    excludedIndexes: [...excludeSet],
    scrapedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(outDir, 'product.json'), JSON.stringify(meta, null, 2));
  fs.writeFileSync(path.join(outDir, 'product_name.txt'), cleanName + '\n');
  fs.writeFileSync(
    path.join(outDir, 'options.txt'),
    (options.length ? options.map((o) => `- ${o}`).join('\n') : '(옵션 정보 없음 — _debug/api_responses.json 확인)') + '\n'
  );

  // ----- 상세 이미지 세로 병합 (옵션) -----
  if (doStitch) {
    await stitchDetail(detailFiles, detailDir, outDir);
  }

  await browser.close();

  // ----- 요약 출력 -----
  console.log('\n──────────── 완료 ────────────');
  console.log(`상품명(원본) : ${rawName}`);
  console.log(`상품명(정리) : ${cleanName}`);
  console.log(`브랜드       : ${brand || '(미확인)'}`);
  console.log(`가격         : ${price ?? '(미확인)'}`);
  console.log(`옵션 (${options.length}) : ${options.join(' / ') || '(미확인)'}`);
  console.log(`썸네일       : ${thumbFiles.length}개`);
  console.log(`상세이미지   : ${detailFiles.length}개`);
  console.log(`\n📂 결과: ${outDir}`);
  console.log(`   - product.json        (모든 정보)`);
  console.log(`   - product_name.txt    (정리된 상품명)`);
  console.log(`   - options.txt         (옵션)`);
  console.log(`   - thumbnails/         (썸네일 이미지)`);
  console.log(`   - detail/             (상세 이미지)`);
  console.log(`   - detail/_preview.html (상세 이미지 미리보기 — 발매트 증정 배너 확인용)`);
  console.log('\n👉 상세 이미지 중 "발매트 증정" 배너가 있으면 _preview.html 에서 순번(번호)을 확인한 뒤');
  console.log(`   node scrape.mjs ${goodsNo} --exclude <번호들>  로 다시 실행하면 해당 이미지는 제외됩니다.`);
  console.log('   (예: --exclude 5,6)\n');
})().catch((e) => {
  console.error('\n💥 오류:', e);
  process.exit(1);
});

// ---------- 보조 함수 ----------

async function autoScroll(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      let total = 0;
      const step = 600;
      const timer = setInterval(() => {
        window.scrollBy(0, step);
        total += step;
        if (total >= document.body.scrollHeight + 2000) {
          clearInterval(timer);
          window.scrollTo(0, 0);
          resolve();
        }
      }, 150);
    });
  });
}

// 옵션 추출: 캡처된 JSON에서 옵션 구조를 찾아 문자열 배열로
function extractOptions(apiResponses, goodsData) {
  const found = new Set();

  const pushVal = (v) => {
    if (v == null) return;
    const s = String(v).trim();
    if (s && s.length <= 60) found.add(s);
  };

  // 흔한 옵션 배열 키
  const optionKeys = ['optionItems', 'options', 'optionList', 'goodsOptions', 'optionValues', 'items'];

  const scan = (obj, depth = 0) => {
    if (obj == null || depth > 6) return;
    if (Array.isArray(obj)) {
      // 옵션 배열처럼 보이는가? (각 원소가 name/optionNm/value 등을 가짐)
      const looksOption =
        obj.length > 0 &&
        obj.every(
          (it) =>
            it && typeof it === 'object' &&
            (it.optionValue || it.optionNm || it.optionName || it.name || it.value || it.text || it.colorName || it.sizeName)
        );
      if (looksOption) {
        for (const it of obj) {
          pushVal(it.optionValue || it.optionNm || it.optionName || it.name || it.value || it.text || it.colorName || it.sizeName);
        }
      }
      obj.forEach((v) => scan(v, depth + 1));
      return;
    }
    if (typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) {
        if (optionKeys.includes(k) && Array.isArray(v)) {
          for (const it of v) {
            if (it && typeof it === 'object') {
              pushVal(it.optionValue || it.optionNm || it.optionName || it.name || it.value || it.text || it.colorName || it.sizeName);
            } else pushVal(it);
          }
        }
        scan(v, depth + 1);
      }
    }
  };

  if (goodsData) scan(goodsData);
  for (const r of apiResponses) scan(r.body);

  return [...found];
}

// 상세 컨텐츠 HTML을 캡처된 JSON 어딘가에서 탐색
function findDetailHtml(apiResponses) {
  let best = null;
  const visit = (obj) => {
    if (obj == null) return;
    if (typeof obj === 'string') {
      if (/<img/i.test(obj) && obj.length > (best?.length || 0)) best = obj;
      return;
    }
    if (Array.isArray(obj)) return obj.forEach(visit);
    if (typeof obj === 'object') return Object.values(obj).forEach(visit);
  };
  for (const r of apiResponses) visit(r.body);
  return best;
}

function writePreview(detailDir, detailFiles) {
  const rows = detailFiles
    .map(
      (d) => `
    <div class="item ${d.excluded ? 'excluded' : ''}">
      <div class="idx">#${d.index} ${d.excluded ? '🚫 제외됨' : ''}</div>
      <img src="${path.basename(d.file)}" loading="lazy" />
    </div>`
    )
    .join('\n');
  const html = `<!doctype html><meta charset="utf-8">
<title>상세 이미지 미리보기</title>
<style>
  body{font-family:sans-serif;background:#f4f4f4;margin:0;padding:20px}
  h1{font-size:18px}
  .hint{color:#555;margin-bottom:20px}
  .item{background:#fff;margin:0 auto 16px;max-width:780px;box-shadow:0 1px 4px rgba(0,0,0,.1);border-radius:8px;overflow:hidden}
  .item.excluded{outline:3px solid #e11;opacity:.5}
  .idx{padding:8px 12px;font-weight:bold;background:#222;color:#fff}
  .item img{display:block;width:100%}
</style>
<h1>상세 이미지 미리보기 (${detailFiles.length}장)</h1>
<p class="hint">"발매트 증정" 배너로 보이는 이미지의 <b>#번호</b>를 확인한 뒤,<br>
<code>node scrape.mjs &lt;상품번호&gt; --exclude 번호,번호</code> 로 다시 실행하면 제외됩니다.</p>
${rows}
`;
  fs.writeFileSync(path.join(detailDir, '_preview.html'), html);
}

// 상세 이미지 세로 병합 (sharp 있으면)
async function stitchDetail(detailFiles, detailDir, outDir) {
  const included = detailFiles.filter((d) => !d.excluded);
  if (included.length === 0) return;
  let sharp;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    console.log('\n⚠  --stitch 는 sharp 패키지가 필요합니다.  npm install sharp  후 다시 시도하세요.');
    return;
  }
  console.log('\n🧵 상세 이미지 세로 병합 중...');
  const metas = [];
  for (const d of included) {
    const p = path.join(outDir, d.file);
    const m = await sharp(p).metadata();
    metas.push({ path: p, width: m.width, height: m.height });
  }
  const targetW = Math.max(...metas.map((m) => m.width));
  const resized = [];
  let totalH = 0;
  for (const m of metas) {
    const h = Math.round((m.height * targetW) / m.width);
    const buf = await sharp(m.path).resize(targetW, h).toBuffer();
    resized.push({ buf, top: totalH });
    totalH += h;
  }
  await sharp({ create: { width: targetW, height: totalH, channels: 3, background: '#fff' } })
    .composite(resized.map((r) => ({ input: r.buf, top: r.top, left: 0 })))
    .jpeg({ quality: 90 })
    .toFile(path.join(outDir, 'detail_merged.jpg'));
  console.log(`   ✅ detail_merged.jpg (${targetW}x${totalH})`);
}
