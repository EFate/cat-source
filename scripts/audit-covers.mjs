import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import axios from 'axios';

const root = path.resolve(process.cwd());
const configDir = path.join(root, 'config', 'sources');
const templatePath = path.join(root, 'templates', 'catpaw-generic-spider.js');
const defaultReportPath = path.join(root, 'config', 'cover-audit-report.json');
const reportPath = path.resolve(root, String(process.env.COVER_REPORT || defaultReportPath));
const template = fs.readFileSync(templatePath, 'utf8');
const filters = process.argv.slice(2).filter((value) => !value.startsWith('-')).map((value) => value.toLowerCase());
const proxyRaw = String(process.env.CAT_SOURCE_PROXY || '').trim();
const proxy = parseProxy(proxyRaw);
const proxyLabel = proxy ? `${proxy.protocol}//${proxy.host}:${proxy.port}` : '';

const defaultUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const imageAccept = 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8';
const placeholderRe = /(?:cover[-_/]?placeholder|placeholder|default[-_/]?(?:cover|image|pic)|blank|transparent|spacer|loading|px\.(?:gif|png))/i;

const callTimeoutMs = envNumber('COVER_CALL_TIMEOUT_MS', 45000, 1000);
const imageTimeoutMs = envNumber('COVER_IMAGE_TIMEOUT_MS', 15000, 1000);
const sourceConcurrency = envInteger('COVER_SOURCE_CONCURRENCY', 5, 1);
const categoryLimit = envInteger('COVER_CATEGORY_LIMIT', 2, 0);
const detailLimit = envInteger('COVER_DETAIL_LIMIT', 3, 1);
const imageSampleLimit = envInteger('COVER_IMAGE_SAMPLE_LIMIT', 2, 0);
const minCoverage = envRatio('COVER_MIN_COVERAGE', 1);
const minReachability = envRatio('COVER_MIN_REACHABILITY', 1);
const userAgent = String(process.env.COVER_USER_AGENT || '').trim() || defaultUa;

const startedAt = new Date();
const tempDir = fs.mkdtempSync(path.join(root, '.local', 'cover-audit-'));
let results = [];
let fatalError = '';

function envNumber(name, fallback, min) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= min ? value : fallback;
}

function envInteger(name, fallback, min) {
  const value = Number.parseInt(process.env[name], 10);
  return Number.isFinite(value) && value >= min ? value : fallback;
}

function envRatio(name, fallback) {
  const value = Number(process.env[name]);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function parseProxy(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  const normalized = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`;
  try {
    const url = new URL(normalized);
    if (!/^https?:$/i.test(url.protocol) || !url.hostname) return null;
    const config = {
      host: url.hostname,
      port: Number(url.port) || (url.protocol === 'https:' ? 443 : 80),
      protocol: url.protocol,
    };
    if (url.username || url.password) {
      config.auth = {
        username: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
      };
    }
    return config;
  } catch {
    return null;
  }
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timeout after ${ms}ms`)), ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function ratio(numerator, denominator) {
  return denominator > 0 ? Number((numerator / denominator).toFixed(4)) : 0;
}

function text(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

function absoluteUrl(raw, base) {
  const value = text(raw).replace(/\\\//g, '/');
  if (!value) return '';
  try {
    return new URL(value, base).href;
  } catch {
    return '';
  }
}

function originOf(value) {
  try {
    return new URL(value).origin;
  } catch {
    return '';
  }
}

function coverValue(value) {
  if (Array.isArray(value)) return coverValue(value.find((item) => text(item)));
  if (value && typeof value === 'object') {
    for (const key of ['url', 'src', 'href', 'content', 'fallback_url', 'fallbackUrl']) {
      const candidate = text(value[key]);
      if (candidate && !/^data:/i.test(candidate)) return candidate;
    }
    return '';
  }
  return text(value);
}

function inspectCover(value, base) {
  const raw = coverValue(value);
  if (!raw) return { raw: '', normalized: '', nonEmpty: false, usable: false, reason: 'empty' };
  const normalized = absoluteUrl(raw, base);
  if (!normalized) {
    return { raw, normalized: raw, nonEmpty: true, usable: false, reason: 'invalid-url' };
  }
  if (/^data:/i.test(normalized)) {
    return { raw, normalized, nonEmpty: true, usable: false, reason: 'inline-image' };
  }
  if (!/^https?:/i.test(normalized)) {
    return { raw, normalized, nonEmpty: true, usable: false, reason: 'unsupported-protocol' };
  }
  if (placeholderRe.test(normalized)) {
    return { raw, normalized, nonEmpty: true, usable: false, reason: 'placeholder' };
  }
  return { raw, normalized, nonEmpty: true, usable: true, reason: '' };
}

function itemKey(item) {
  return text(item?.vod_id) || `${text(item?.vod_name)}\u0000${text(item?.vod_pic)}`;
}

function addItems(target, list, origin) {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const key = itemKey(item);
    if (!key) continue;
    const previous = target.get(key);
    if (!previous) {
      target.set(key, { ...item, _origin: origin });
      continue;
    }
    if (!coverValue(previous.vod_pic) && coverValue(item.vod_pic)) previous.vod_pic = item.vod_pic;
    if (!text(previous.vod_name) && text(item.vod_name)) previous.vod_name = item.vod_name;
  }
}

function coverageBlock(items, base) {
  const details = items.map((item) => ({
    id: text(item?.vod_id),
    name: text(item?.vod_name).slice(0, 120),
    ...inspectCover(item?.vod_pic, base),
  }));
  const nonEmptyCovers = details.filter((item) => item.nonEmpty).length;
  const usableCovers = details.filter((item) => item.usable).length;
  return {
    samples: details.length,
    nonEmptyCovers,
    usableCovers,
    coverage: ratio(nonEmptyCovers, details.length),
    usableCoverage: ratio(usableCovers, details.length),
    missing: details.filter((item) => !item.nonEmpty).slice(0, 20).map(({ id, name }) => ({ id, name })),
    invalid: details.filter((item) => item.nonEmpty && !item.usable).slice(0, 20).map(({ id, name, raw, reason }) => ({ id, name, url: raw, reason })),
    _items: details,
  };
}

function publicCoverage(block) {
  const { _items, ...rest } = block;
  return rest;
}

function destroyResponse(response) {
  const stream = response?.data;
  if (stream && typeof stream.destroy === 'function') {
    try {
      stream.on?.('error', () => {});
      stream.destroy();
    } catch {}
  }
}

function imageHeaders(source, referer) {
  return {
    'User-Agent': source.ua || userAgent,
    Accept: imageAccept,
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
    Referer: referer,
    ...(source.headers || {}),
    ...(source.imageHeaders || {}),
    ...(source.coverHeaders || {}),
  };
}

function transportModes(source) {
  const sourceProxy = parseProxy(source.proxy || proxyRaw);
  if (!sourceProxy) return [{ name: 'direct', value: false }];
  const preferProxy = source.proxyFirst == null && proxyRaw ? true : Boolean(source.proxyFirst);
  return preferProxy
    ? [{ name: 'proxy', value: sourceProxy }, { name: 'direct', value: false }]
    : [{ name: 'direct', value: false }, { name: 'proxy', value: sourceProxy }];
}

function referersFor(source, imageUrl) {
  const candidates = [
    text(source.coverReferer || source.imageReferer),
    text(source.base),
    originOf(imageUrl) ? `${originOf(imageUrl)}/` : '',
  ]
    .map((value) => absoluteUrl(value, source.base) || value)
    .filter(Boolean);
  return [...new Set(candidates)];
}

function sniffImage(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value || []);
  if (bytes.length < 12) return '';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  const head6 = bytes.subarray(0, 6).toString('ascii');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'image/gif';
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (bytes.subarray(4, 12).toString('ascii').includes('ftyp') && /avif|avis/.test(bytes.subarray(8, 32).toString('ascii'))) return 'image/avif';
  return '';
}

async function probeImage(url, source, kind) {
  const inspected = inspectCover(url, source.base);
  const imageUrl = inspected.normalized;
  if (!inspected.usable) {
    return { url, kind, ok: false, status: 0, contentType: '', finalUrl: imageUrl, transport: '', referer: '', reason: inspected.reason, attempts: [] };
  }
  const attempts = [];
  for (const transport of transportModes(source)) {
    for (const referer of referersFor(source, imageUrl)) {
      const attempt = { transport: transport.name, referer, status: 0, contentType: '', error: '' };
      try {
        const response = await axios.get(imageUrl, {
          headers: imageHeaders(source, referer),
          timeout: imageTimeoutMs,
          maxRedirects: 5,
          maxContentLength: 2 * 1024 * 1024,
          responseType: 'arraybuffer',
          validateStatus: () => true,
          proxy: transport.value,
        });
        const status = Number(response.status) || 0;
        const contentType = text(response.headers?.['content-type']).toLowerCase().split(';')[0].trim();
        const payload = Buffer.from(response.data || []);
        const magic = sniffImage(payload);
        const finalUrl = response.request?.res?.responseUrl || imageUrl;
        const declaredMatches = !contentType || contentType === 'application/octet-stream' || contentType === magic || (contentType === 'image/jpg' && magic === 'image/jpeg');
        const okayStatus = status >= 200 && status < 300 && status !== 204;
        const ok = okayStatus && payload.length > 16 && Boolean(magic);
        attempt.status = status;
        attempt.contentType = contentType;
        attempt.magic = magic;
        attempt.bytes = payload.length;
        attempt.finalUrl = finalUrl;
        attempts.push(attempt);
        if (ok) {
          return { url, kind, ok: true, status, contentType, magic, bytes: payload.length, finalUrl, transport: transport.name, referer, attempts };
        }
        attempt.error = !okayStatus ? 'http-' + status : !magic ? 'magic-mismatch' : payload.length <= 16 ? 'too-small' : declaredMatches ? '' : 'content-type-mismatch-allowed';
      } catch (error) {
        attempt.error = error instanceof Error ? error.message : String(error);
        attempts.push(attempt);
      }
    }
  }
  return { url, kind, ok: false, status: 0, contentType: '', finalUrl: imageUrl, transport: '', referer: '', attempts };
}

async function mapLimit(items, limit, worker) {
  const output = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      output[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return output;
}

async function loadSource(config, index) {
  const injected = { ...config };
  if (proxyRaw && injected.proxyFirst == null) injected.proxyFirst = true;
  const safeKey = text(config.key || path.basename(config.file, '.json')).replace(/[^a-z0-9_-]+/gi, '_');
  const file = path.join(tempDir, `${String(index).padStart(3, '0')}-${safeKey || 'source'}.js`);
  fs.writeFileSync(file, template.replace('__SOURCE_CONFIG__', JSON.stringify(injected, null, 2)), 'utf8');
  const mod = await import(`${pathToFileURL(file).href}?audit=${Date.now()}-${index}`);
  const spider = await mod.default();
  const routes = new Map();
  const fastify = {
    post(route, handler) { routes.set(route, handler); },
    get(route, handler) { routes.set(route, handler); },
    route(definition) { routes.set(definition.url || definition.path, definition.handler); },
  };
  await spider.api(fastify);
  return { spider, routes, injected };
}

function invoke(routes, route, body = {}) {
  const handler = routes.get(route);
  if (typeof handler !== 'function') throw new Error(`route ${route} is missing`);
  return withTimeout(Promise.resolve().then(() => handler({ body })), callTimeoutMs, route);
}

function classesOf(home) {
  const seen = new Set();
  const classes = [];
  for (const item of Array.isArray(home?.class) ? home.class : []) {
    const id = text(item?.type_id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    classes.push({ id, name: text(item?.type_name) });
  }
  return classes;
}

async function auditSource(configFile, index) {
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  const result = {
    configFile: path.basename(configFile),
    key: text(config.key),
    name: text(config.name),
    base: text(config.base),
    ok: false,
    home: { classes: 0, list: 0 },
    category: [],
    list: null,
    detail: null,
    imageProbe: { checked: 0, reachable: 0, unreachable: 0, reachability: 0, failedUrls: [] },
    errors: [],
    warnings: [],
    conclusion: 'fail',
    reasons: [],
    ms: 0,
  };
  const started = Date.now();
  const listMap = new Map();
  let routes = null;

  try {
    ({ routes } = await loadSource(config, index));
  } catch (error) {
    result.errors.push(`load: ${error instanceof Error ? error.message : String(error)}`);
    result.ms = Date.now() - started;
    result.reasons.push('source-load-failed');
    return result;
  }

  try {
    const home = await invoke(routes, '/home');
    result.home = { classes: classesOf(home).length, list: Array.isArray(home?.list) ? home.list.length : 0 };
    addItems(listMap, home?.list, 'home');
    const classes = classesOf(home);
    if (!classes.length) result.warnings.push('home has no category classes');
    const ids = (classes.length ? classes : [{ id: config.base, name: '默认首页' }]).slice(0, categoryLimit);
    for (const category of ids) {
      try {
        const response = await invoke(routes, '/category', { id: category.id, page: 1 });
        const count = Array.isArray(response?.list) ? response.list.length : 0;
        result.category.push({ id: category.id, name: category.name, list: count, page: response?.page ?? 1, pagecount: response?.pagecount ?? 1 });
        addItems(listMap, response?.list, `category:${category.name || category.id}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result.category.push({ id: category.id, name: category.name, list: 0, error: message });
        result.errors.push(`category ${category.name || category.id}: ${message}`);
      }
    }
  } catch (error) {
    result.errors.push(`home: ${error instanceof Error ? error.message : String(error)}`);
  }

  const listItems = [...listMap.values()];
  result.list = coverageBlock(listItems, config.base);
  if (!result.list.samples) result.errors.push('home/category returned no list items');

  const detailItems = [];
  const detailRequests = listItems.slice(0, detailLimit);
  for (const item of detailRequests) {
    try {
      const response = await invoke(routes, '/detail', { id: item.vod_id });
      const vod = Array.isArray(response?.list) ? response.list[0] : null;
      if (!vod) {
        result.errors.push(`detail ${text(item.vod_id)}: empty response`);
        continue;
      }
      detailItems.push({ ...vod, vod_id: vod.vod_id || item.vod_id, vod_name: vod.vod_name || item.vod_name });
    } catch (error) {
      result.errors.push(`detail ${text(item.vod_id)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  result.detail = coverageBlock(detailItems, config.base);
  if (!result.detail.samples) result.errors.push('no detail item was sampled successfully');

  const samples = [];
  const sampleUrls = new Set();
  let listSampleCount = 0;
  for (const item of result.list._items) {
    if (!item.usable || sampleUrls.has(item.normalized) || listSampleCount >= imageSampleLimit) continue;
    sampleUrls.add(item.normalized);
    samples.push({ url: item.raw, kind: 'list' });
    listSampleCount += 1;
  }
  let detailSampleCount = 0;
  for (const item of result.detail._items) {
    if (!item.usable || sampleUrls.has(item.normalized) || detailSampleCount >= imageSampleLimit) continue;
    sampleUrls.add(item.normalized);
    samples.push({ url: item.raw, kind: 'detail' });
    detailSampleCount += 1;
  }

  if (samples.length) {
    const probes = await mapLimit(samples, 3, (sample) => probeImage(sample.url, config, sample.kind));
    const failedUrls = probes.filter((item) => !item.ok).map((item) => ({
      url: item.url,
      kind: item.kind,
      status: item.status,
      finalUrl: item.finalUrl,
      error: item.attempts.at(-1)?.error || 'unreachable',
      attempts: item.attempts.map(({ transport, referer, status, contentType, error }) => ({ transport, referer, status, contentType, error })),
    }));
    result.imageProbe = {
      checked: probes.length,
      reachable: probes.filter((item) => item.ok).length,
      unreachable: failedUrls.length,
      reachability: ratio(probes.filter((item) => item.ok).length, probes.length),
      failedUrls,
      samples: probes.map((item) => ({ url: item.url, kind: item.kind, ok: item.ok, status: item.status, contentType: item.contentType, transport: item.transport, referer: item.referer })),
    };
  } else {
    result.warnings.push('no usable cover URL available for image reachability sampling');
  }

  const coverageOk =
    result.list.samples > 0 &&
    result.detail.samples > 0 &&
    result.list.coverage >= minCoverage &&
    result.list.usableCoverage >= minCoverage &&
    result.detail.coverage >= minCoverage &&
    result.detail.usableCoverage >= minCoverage;
  const reachabilityOk = result.imageProbe.checked > 0 && result.imageProbe.reachability >= minReachability;
  if (!coverageOk) result.reasons.push('cover-coverage-below-threshold');
  if (!reachabilityOk) result.reasons.push('image-reachability-below-threshold');
  if (result.errors.length) result.reasons.push('runtime-errors');
  result.ok = coverageOk && reachabilityOk && result.errors.length === 0;
  result.conclusion = result.ok ? 'pass' : 'fail';
  result.list = publicCoverage(result.list);
  result.detail = publicCoverage(result.detail);
  result.ms = Date.now() - started;
  return result;
}

function selected(name, config) {
  if (!filters.length) return true;
  const candidates = [path.basename(name, '.json'), name, config.key, config.name].map((value) => text(value).toLowerCase());
  return filters.some((filter) => candidates.includes(filter));
}

function aggregate(rows) {
  const listSamples = rows.reduce((sum, item) => sum + (item.list?.samples || 0), 0);
  const listNonEmpty = rows.reduce((sum, item) => sum + (item.list?.nonEmptyCovers || 0), 0);
  const listUsable = rows.reduce((sum, item) => sum + (item.list?.usableCovers || 0), 0);
  const detailSamples = rows.reduce((sum, item) => sum + (item.detail?.samples || 0), 0);
  const detailNonEmpty = rows.reduce((sum, item) => sum + (item.detail?.nonEmptyCovers || 0), 0);
  const detailUsable = rows.reduce((sum, item) => sum + (item.detail?.usableCovers || 0), 0);
  const imageChecked = rows.reduce((sum, item) => sum + (item.imageProbe?.checked || 0), 0);
  const imageReachable = rows.reduce((sum, item) => sum + (item.imageProbe?.reachable || 0), 0);
  return {
    sources: rows.length,
    passedSources: rows.filter((item) => item.ok).length,
    failedSources: rows.filter((item) => !item.ok).length,
    list: {
      samples: listSamples,
      nonEmptyCovers: listNonEmpty,
      usableCovers: listUsable,
      coverage: ratio(listNonEmpty, listSamples),
      usableCoverage: ratio(listUsable, listSamples),
    },
    detail: {
      samples: detailSamples,
      nonEmptyCovers: detailNonEmpty,
      usableCovers: detailUsable,
      coverage: ratio(detailNonEmpty, detailSamples),
      usableCoverage: ratio(detailUsable, detailSamples),
    },
    imageReachability: {
      checked: imageChecked,
      reachable: imageReachable,
      unreachable: imageChecked - imageReachable,
      reachability: ratio(imageReachable, imageChecked),
    },
    failedUrls: rows.flatMap((item) => (item.imageProbe?.failedUrls || []).map((failure) => ({ source: item.key, name: item.name, ...failure }))),
  };
}

function cleanupTempDir() {
  const target = path.resolve(tempDir);
  const base = path.resolve(root, '.local');
  if (target.startsWith(`${base}${path.sep}`) && path.basename(target).startsWith('cover-audit-')) {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

try {
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  const files = fs.readdirSync(configDir).filter((name) => name.endsWith('.json')).sort();
  const jobs = files
    .map((name) => ({ name, file: path.join(configDir, name), config: JSON.parse(fs.readFileSync(path.join(configDir, name), 'utf8')) }))
    .filter((job) => selected(job.name, job.config));

  results = await mapLimit(jobs, sourceConcurrency, async (job, index) => {
    const result = await auditSource(job.file, index);
    console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.name || result.configFile} list=${result.list?.nonEmptyCovers || 0}/${result.list?.samples || 0} detail=${result.detail?.nonEmptyCovers || 0}/${result.detail?.samples || 0} image=${result.imageProbe.reachable}/${result.imageProbe.checked}`);
    return result;
  });
} catch (error) {
  fatalError = error instanceof Error ? error.stack || error.message : String(error);
} finally {
  cleanupTempDir();
}

const summary = aggregate(results);
const allSourcesPassed = results.length > 0 && summary.failedSources === 0;
const overallCoverageOk =
  summary.list.samples > 0 &&
  summary.detail.samples > 0 &&
  summary.list.coverage >= minCoverage &&
  summary.list.usableCoverage >= minCoverage &&
  summary.detail.coverage >= minCoverage &&
  summary.detail.usableCoverage >= minCoverage;
const overallReachabilityOk = summary.imageReachability.checked > 0 && summary.imageReachability.reachability >= minReachability;
const passed = !fatalError && allSourcesPassed && overallCoverageOk && overallReachabilityOk;

const reasons = [];
if (fatalError) reasons.push('fatal-error');
if (!results.length) reasons.push('no-source-selected');
if (summary.failedSources) reasons.push(`${summary.failedSources} source(s) failed cover audit`);
if (!overallCoverageOk) reasons.push(`cover coverage below ${(minCoverage * 100).toFixed(1)}%`);
if (!overallReachabilityOk) reasons.push(`image reachability below ${(minReachability * 100).toFixed(1)}%`);

const report = {
  generatedAt: new Date().toISOString(),
  startedAt: startedAt.toISOString(),
  durationMs: Date.now() - startedAt.getTime(),
  projectRoot: root,
  reportPath,
  conclusion: passed ? 'pass' : 'fail',
  message: passed
    ? `全部 ${results.length} 个源封面覆盖与图片可达性达到阈值`
    : `封面审计未通过：${summary.failedSources}/${results.length} 个源未达标`,
  thresholds: {
    minCoverage,
    minReachability,
  },
  settings: {
    filters,
    sourceConcurrency,
    categoryLimit,
    detailLimit,
    imageSampleLimit,
    callTimeoutMs,
    imageTimeoutMs,
    proxyConfigured: Boolean(proxyRaw),
    proxy: proxyLabel,
    userAgent,
    reportPath,
  },
  summary,
  reasons,
  fatalError,
  sources: results,
};

fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log('');
console.log(`封面审计: ${summary.passedSources}/${summary.sources} 源通过; list=${(summary.list.coverage * 100).toFixed(1)}% (${summary.list.nonEmptyCovers}/${summary.list.samples}); detail=${(summary.detail.coverage * 100).toFixed(1)}% (${summary.detail.nonEmptyCovers}/${summary.detail.samples}); image=${(summary.imageReachability.reachability * 100).toFixed(1)}% (${summary.imageReachability.reachable}/${summary.imageReachability.checked})`);
console.log(`结论: ${report.message}`);
console.log(`报告: ${reportPath}`);
if (!passed) process.exitCode = 1;

