import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import axios from 'axios';
import { load } from 'cheerio';

const root = path.resolve(process.cwd());
const candidatesPath = path.join(root, 'config', 'candidates.json');
const outPath = path.join(root, 'config', 'candidates-report.json');
const candidates = JSON.parse(fs.readFileSync(candidatesPath, 'utf8'));
const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
const httpsAgent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });
const httpAgent = new http.Agent({ keepAlive: true });
const CATEGORY_RE = /(?:category|channel|clipcat|clips|tag|label|topic|collection|series|type|sort|genre|rank|game|short|anime|drama|vodtype|show|list)/i;
const DETAIL_RE = /(?:detail|video|videos|vod|watch|play|archives?|post|anime|drama|clip)/i;

async function probe(item) {
  const started = Date.now();
  try {
    const response = await axios.get(item.base, {
      headers: { 'User-Agent': ua, Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6' },
      timeout: 15000,
      maxRedirects: 5,
      responseType: 'text',
      validateStatus: () => true,
      httpsAgent,
      httpAgent,
    });
    const html = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
    const finalUrl = response.request?.res?.responseUrl || item.base;
    const $ = load(html);
    const origin = (() => { try { return new URL(finalUrl).origin; } catch { return ''; } })();
    const details = new Map();
    const categories = new Map();
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href') || '';
      let url;
      try { url = new URL(href, finalUrl); } catch { return; }
      if (!/^https?:/i.test(url.href) || url.origin !== origin) return;
      if (/\.(?:css|js|json|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot)(?:[?#]|$)/i.test(url.pathname)) return;
      const text = ($(el).text() || $(el).attr('title') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (CATEGORY_RE.test(url.pathname)) {
        if (text && !/^\d+$/.test(text) && !categories.has(url.pathname)) categories.set(url.pathname, text);
        return;
      }
      if (DETAIL_RE.test(url.pathname) || /\d{2,}/.test(url.pathname)) {
        if (!details.has(url.pathname)) details.set(url.pathname, text);
      }
    });
    const forms = [];
    $('form').each((_, el) => {
      const action = $(el).attr('action') || '';
      const inputs = [];
      $(el).find('input').each((__, input) => inputs.push({ name: $(input).attr('name') || '', type: $(input).attr('type') || '' }));
      if (/search|find|keyword/i.test(action) || inputs.some((x) => /wd|q|keyword|search/i.test(x.name))) forms.push({ action, inputs });
    });
    return {
      name: item.name,
      base: item.base,
      finalUrl,
      status: response.status,
      title: $('title').first().text().replace(/\s+/g, ' ').trim(),
      htmlBytes: Buffer.byteLength(html),
      detailCount: details.size,
      categoryCount: categories.size,
      sampleDetails: [...details.entries()].slice(0, 8).map(([pathname, text]) => ({ pathname, text })),
      sampleCategories: [...categories.entries()].slice(0, 12).map(([pathname, text]) => ({ pathname, text })),
      searchForms: forms,
      ms: Date.now() - started,
    };
  } catch (error) {
    return { name: item.name, base: item.base, status: 0, error: error.message, ms: Date.now() - started };
  }
}

const results = [];
const queue = [...candidates];
async function worker() {
  while (queue.length) {
    const item = queue.shift();
    if (!item) return;
    const result = await probe(item);
    results.push(result);
    console.log(`${String(result.status).padEnd(4)} details=${String(result.detailCount ?? 0).padEnd(4)} cats=${String(result.categoryCount ?? 0).padEnd(3)} ${item.name} ${result.finalUrl || result.base}`);
  }
}
await Promise.all(Array.from({ length: 5 }, () => worker()));
results.sort((a, b) => candidates.findIndex((x) => x.name === a.name) - candidates.findIndex((x) => x.name === b.name));
fs.writeFileSync(outPath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
console.log(`report: ${outPath}`);
