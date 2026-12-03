import fs from 'node:fs';
import { load } from 'cheerio';

const candidates = JSON.parse(fs.readFileSync('config/candidates.json', 'utf8'));
const headers = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
};
const concurrency = 6;
const results = [];
let cursor = 0;

async function probe(site, index) {
  const started = Date.now();
  try {
    const response = await fetch(site.base, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
    const text = await response.text();
    const $ = load(text);
    const title = ($('meta[property="og:title"]').attr('content') || $('title').first().text() || '').trim();
    const description = ($('meta[name="description"]').attr('content') || $('meta[property="og:description"]').attr('content') || '').trim();
    const nav = [];
    const seen = new Set();
    $('a[href]').each((_, el) => {
      const a = $(el);
      const href = a.attr('href') || '';
      const name = (a.attr('title') || a.text() || '').replace(/\s+/g, ' ').trim();
      if (!href || !name || name.length > 30 || seen.has(href)) return;
      if (!/(category|channel|clipcat|clips|label|tag|topic|rank|game|type|show|list)/i.test(href)) return;
      seen.add(href);
      nav.push({ name, href });
    });
    const details = [];
    $('a[href]').each((_, el) => {
      const a = $(el);
      const href = a.attr('href') || '';
      if (!href || details.some((item) => item.href === href)) return;
      if (!/(detail|watch|video|vodplay|play|article|archives|anime|drama|post)/i.test(href) && !/\/\d{3,}\/?$/.test(href)) return;
      const name = (a.attr('title') || a.find('img').attr('alt') || a.text() || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (name) details.push({ name, href });
    });
    const categories = new Set(nav.map((item) => item.href));
    const hasSearch = $('form').toArray().some((el) => /search|find|wd|keyword|q=/i.test($(el).html() || ''));
    const videoSignals = (text.match(/m3u8|mp4|player|playback|vod_play|episode/gi) || []).length;
    results[index] = {
      name: site.name,
      base: site.base,
      finalUrl: response.url,
      status: response.status,
      ok: response.ok,
      title,
      description: description.slice(0, 160),
      bytes: Buffer.byteLength(text),
      navCount: categories.size,
      detailCount: details.length,
      hasSearch,
      videoSignals,
      validCandidate: response.ok && text.length > 800 && (details.length > 0 || categories.size > 0 || videoSignals > 0),
      nav: nav.slice(0, 12),
      details: details.slice(0, 8),
      durationMs: Date.now() - started,
    };
  } catch (error) {
    results[index] = {
      name: site.name,
      base: site.base,
      ok: false,
      validCandidate: false,
      error: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - started,
    };
  }
}

await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (cursor < candidates.length) {
      const index = cursor++;
      await probe(candidates[index], index);
    }
  }),
);

fs.writeFileSync('.local/site-probe-report.json', `${JSON.stringify(results, null, 2)}\n`, 'utf8');
for (const result of results) {
  console.log(
    `${result.ok ? 'OK  ' : 'FAIL'} ${String(result.status || '').padEnd(3)} ${result.name.padEnd(12)} nav=${String(result.navCount || 0).padEnd(2)} detail=${String(result.detailCount || 0).padEnd(2)} search=${result.hasSearch ? 'Y' : 'N'} ${result.title || result.error || ''}`,
  );
}
console.log(`\nvalid candidates: ${results.filter((item) => item.validCandidate).length}/${results.length}`);
