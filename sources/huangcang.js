import axios from 'axios';
import { load } from 'cheerio';
import iconv from 'iconv-lite';
import { URL } from 'url';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const ASSET_MEDIA_RE = /\.(?:m3u8|mp4|webm|flv|mkv)(?:[?#]|$)/i;
const ASSET_RE = /\.(?:css|js|json|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot)(?:[?#]|$)/i;
const CONTAINER_SELECTOR = 'article,li,.item,.card,.post,.video-item,.video-elem,.vodlist_item,.vodlist,.module-item,.module-card,.public-list-box,.stui-vodlist__box,.stui-vodlist__item,.rb-card,.card-link,.anime-item,.video-card,.drama-card,.list-item,.thumb,.media,.scard,.studio-drama-card,.studio-clip-card,.clip-card,.short-card,.episode-card,.poster-card,.hero-card,.feed-slide,.video-block,.thumb-block,.entry-card,.media-item,.drama-item,.play-item,.post-card,.hero-slide,.catalogue-card,.home-drama-card';
const CATEGORY_PATH_RE = /(?:category|channel|clipcat|clips|tag|label|topic|collection|series|type|sort|genre|rank|game|short|vodtype|show|list|studio|classification|cat|more|moviesets|melonshort|theater|browse)(?:[/?#]|$)/i;
const CATEGORY_CONTAINER_SELECTOR = 'nav,header,aside,.topnav,.m-nav,.sidebar,.side-nav,.menu,.studio-mobile-nav,.studio-category-grid,.channel-nav,.category-nav,.label-nav,.filter-nav,[class*="category"],[class*="channel"],[class*="sidebar"],[class*="nav"],.nav-scroll';
const EXACT_NAV_RE = /^(首页|返回首页|登录|注册|搜索|更多|查看全部|全部|上一页|下一页|尾页|末页|关于我们|联系我们|用户协议|隐私政策|APP下载|下载APP|官方公告|最新地址|官方电报|官方推特|加入我们|商务合作|友情链接|站点地图|返回顶部)$/i;
const NAV_TEXT_RE = /^(首页|分类|最新|热门|排行|排行榜|全部|更多|查看全部|上一页|下一页|登录|注册|搜索|标签|专题|频道|动漫|漫画|社区|短剧|视频|电影|剧集|综艺)$/i;
const NOISE_RE = /登录|注册|忘记密码|找回密码|发布页|下载APP|APP下载|商务合作|广告|友情链接|投稿|常见问题|隐私政策|服务条款|举报|客服|返回首页|上一页|下一页|导航|包养|嗨聊|求瓜|福利应用|合规声明|回家的路|加入我们|关于我们|联系我们|用户协议|版权声明|站点地图|官方QQ群|官方电报|官方推特|官方公告|最新地址|\{\{|\}\}/i;

function cleanText(value) {
  let text = String(value == null ? '' : value).replace(/<[^>]*>/g, ' ');
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(parseInt(num, 10)));
  return text.replace(/\s+/g, ' ').trim();
}

function normalizeName(value) {
  let name = cleanText(value);
  if (!name) return '';
  const quoted = name.match(/《([^》]{1,120})》/);
  if (quoted) return quoted[1].trim();
  name = name
    .replace(/^\s*(?:更新中|更新至|已更新至|全\s*\d+\s*集|HD|超清|正片|第\s*\d+\s*[集话])\s*[:：]?\s*/i, '')
    .replace(/\s*(?:立即播放|在线播放|查看详情|详情|播放)\s*$/i, '')
    .replace(/\s*(?:海报|封面|图片|海報|封面圖)\s*$/i, '')
    .trim();
  return name.slice(0, 120);
}

function decodeUriSafe(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}
function normalizeBase(value) {
  const raw = String(value || '').trim();
  try {
    const url = new URL(raw);
    return url.href;
  } catch {
    return raw;
  }
}

function absoluteUrl(raw, base) {
  const value = cleanText(raw).replace(/\\\//g, '/');
  if (!value) return '';
  if (/^(?:magnet|ed2k|thunder|blob|data):/i.test(value)) return value;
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

function sameOrigin(url, base) {
  const a = originOf(url);
  const b = originOf(base);
  if (!a || !b) return false;
  const normalize = (value) => {
    try {
      const parsed = new URL(value);
      return `${parsed.protocol}//${parsed.hostname.replace(/^www\./i, '')}${parsed.port ? `:${parsed.port}` : ''}`;
    } catch {
      return value.toLowerCase();
    }
  };
  return normalize(a) === normalize(b);
}

function isNoise(text, href) {
  const joined = `${text || ''} ${href || ''}`;
  if (!joined.trim()) return true;
  if (NOISE_RE.test(joined)) return true;
  if (/\/login|\/register|\/signin|\/signup|\/user|\/account/i.test(href || '')) return true;
  return false;
}

function isAsset(url) {
  return ASSET_RE.test(String(url || ''));
}

function isMedia(url) {
  return ASSET_MEDIA_RE.test(String(url || '')) || /\/hls\/|\/stream\//i.test(String(url || ''));
}

function detailRegex(source) {
  try {
    return new RegExp(source.detailPattern || '(?:video|videos|detail|article|archives?|post|anime|drama|vod|watch|movie|mv|voddetail)', 'i');
  } catch {
    return /(?:video|videos|detail|article|archives?|post|anime|drama|vod|watch|movie|mv|voddetail)/i;
  }
}

function looksLikeDetail(url, source) {
  const u = String(url || '');
  if (!/^https?:/i.test(u) || isAsset(u)) return false;
  let path = '';
  try {
    path = new URL(u).pathname;
  } catch {
    path = u;
  }
  if (CATEGORY_PATH_RE.test(path)) return false;
  if (detailRegex(source).test(path)) return true;
  if (/\d{2,}/.test(path) && !/\/(?:category|channel|tag|type|label|search|find|site|new|hot|rank|clipcat|clips|game)\//i.test(path)) return true;
  return false;
}

function proxyFor(source) {
  const raw = String(source.proxy || process.env.CAT_SOURCE_PROXY || '').trim();
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return { host: url.hostname, port: Number(url.port) || (url.protocol === 'https:' ? 443 : 80), protocol: url.protocol };
  } catch {
    return undefined;
  }
}

function headersFor(url, source) {
  const referer = originOf(url) || originOf(source.base) || source.base;
  return {
    'User-Agent': source.ua || UA,
    Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
    Referer: `${referer}/`,
    ...(source.headers || {}),
  };
}

function unwrapStringBody(value) {
  const text = String(value || '');
  const trimmed = text.trim();
  if (trimmed.length > 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed;
    } catch {}
  }
  return text;
}

function decodeBody(data, headers) {
  if (typeof data === 'string') return unwrapStringBody(data);
  if (!Buffer.isBuffer(data)) {
    try {
      return JSON.stringify(data);
    } catch {
      return String(data || '');
    }
  }
  const contentType = String(headers?.['content-type'] || headers?.['Content-Type'] || '').toLowerCase();
  let charset = (contentType.match(/charset=([a-z0-9_-]+)/i) || [])[1] || '';
  if (!charset) {
    const head = data.subarray(0, 4096).toString('latin1');
    charset = (head.match(/charset\s*=\s*["']?([a-z0-9_-]+)/i) || [])[1] || '';
  }
  if (charset && !/^utf-?8$/i.test(charset) && iconv.encodingExists(charset)) {
    try {
      return iconv.decode(data, charset);
    } catch {
      // fall through
    }
  }
  return unwrapStringBody(data.toString('utf8'));
}

async function fetchPage(url, source) {
  const target = absoluteUrl(url, source.base) || source.base;
  const proxy = proxyFor(source);
  const modes = proxy ? (source.proxyFirst ? [proxy, undefined] : [undefined, proxy]) : [undefined];
  for (const mode of modes) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await axios.get(target, {
          headers: headersFor(target, source),
          timeout: source.timeout || 15000,
          maxRedirects: 5,
          responseType: 'arraybuffer',
          transformResponse: [(data) => data],
          validateStatus: () => true,
          proxy: mode,
        });
        const finalUrl = response.request?.res?.responseUrl || target;
        const html = decodeBody(response.data, response.headers || {});
        if (html && response.status >= 200 && response.status < 400) return { url: finalUrl, status: response.status || 0, html };
        if (response.status >= 400) break;
      } catch {
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, source.retryDelay || 250));
      }
    }
  }
  return { url: target, status: 0, html: '' };
}
function textOf($, selector, limit = 2000) {
  return cleanText($(selector).first().text()).slice(0, limit);
}

function pickTitle($, fallback = '') {
  let jsonTitle = '';
  const jsonNames = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    if (jsonTitle) return;
    try {
      const data = JSON.parse($(el).html() || '{}');
      const queue = Array.isArray(data) ? [...data] : [data];
      while (queue.length && !jsonTitle) {
        const value = queue.shift();
        if (!value || typeof value !== 'object') continue;
        const headline = cleanText(value.headline);
        if (headline) jsonTitle = headline;
        const type = Array.isArray(value['@type']) ? value['@type'].join(' ') : String(value['@type'] || '');
        const name = cleanText(value.name);
        if (name && !/Organization|WebSite|ImageObject|BreadcrumbList|ListItem/i.test(type)) jsonNames.push(name);
        queue.push(...Object.values(value).filter((item) => item && typeof item === 'object'));
      }
    } catch {}
  });
  if (!jsonTitle && jsonNames.length) jsonTitle = jsonNames.find((name) => name.length > 8) || '';
  const candidates = [
    jsonTitle,
    $('meta[property="og:title"]').attr('content'),
    $('meta[name="twitter:title"]').attr('content'),
    $('h1').first().text(),
    $('.detail-title,.video-title,.entry-title,.post-title,.title').first().text(),
    $('title').first().text(),
  ];
  for (const value of candidates) {
    const title = cleanText(value).replace(/\s+(?:[-–|｜])\s+[^–|｜]{1,60}$/, '').trim();
    if (title && title.length > 2) return title;
  }
  return fallback;
}

function findImageCandidates(value, pageUrl, out = [], depth = 0) {
  if (depth > 8 || value == null) return out;
  if (typeof value === 'string') {
    const url = absoluteUrl(decodeEmbeddedText(value), pageUrl);
    if (url && !/\.(?:css|js|json|map|ico|woff2?|ttf|eot)(?:[?#]|$)/i.test(url)) out.push(url);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) findImageCandidates(item, pageUrl, out, depth + 1);
    return out;
  }
  if (typeof value === 'object') {
    for (const key of ['image', 'thumbnail', 'thumbnailUrl', 'poster', 'cover', 'coverUrl', 'imageUrl', 'pic', 'vod_pic', 'contentUrl', 'url', 'src', 'fallback_url', 'fallbackUrl']) {
      if (key in value) findImageCandidates(value[key], pageUrl, out, depth + 1);
    }
  }
  return out;
}

function findImageValue(value, pageUrl) {
  return pickBestCover(findImageCandidates(value, pageUrl));
}

function pickImageNode($, node, pageUrl) {
  const alt = cleanText(node.attr('alt') || '');
  if (EXACT_NAV_RE.test(alt) || NAV_TEXT_RE.test(alt)) return '';
  const attrs = [
    'data-srcset', 'srcset', 'data-lazy-srcset',
    'z-image-loader-url', 'z-bg-loader-url', 'x-bg-loader-url', 'data-bg-loader-url',
    'data-original', 'data-original-src', 'data-src', 'data-lazy-src', 'data-lazy',
    'data-echo', 'data-actualsrc', 'data-banner', 'data-cover', 'data-thumb', 'data-image',
    'data-poster', 'poster', 'data-bg', 'src',
  ];
  for (const name of attrs) {
    let raw = node.attr(name);
    if (!raw) continue;
    if (name === 'data-bg') {
      const match = String(raw).match(/url\((['"]?)([^'")]+)\1\)/i);
      raw = match ? match[2] : raw;
    }
    const parts = /srcset/i.test(name)
      ? String(raw).split(',').map((part) => part.trim().split(/\s+/)[0]).filter(Boolean)
      : [raw];
    for (const part of parts) {
      if (!part || /^data:/i.test(part)) continue;
      const pic = absoluteUrl(part, pageUrl);
      if (!pic) continue;
      try { if (new URL(pic).pathname === '/') continue; } catch {}
      if (isLikelyCoverImage(pic)) return pic;
    }
  }
  return '';
}

function isLikelyCoverImage(value) {
  if (!value || /^data:/i.test(value) || /\.svg(?:[?#]|$)/i.test(value) || /%3csvg|%3Csvg|<svg|R0lGOD|base64,/i.test(value)) return false;
  return !/(?:placeholder|loading|default|blank|px\.gif|transparent|spacer|avatar(?:-default)?|logo|favicon|emoji|flag(?:_|[-/])|icon(?:-|[/.]|$)|button|sprite|social-default|cover-placeholder|list_count|schema\.org|shortcut|figma|\/shared\/|\/themes?\/|\/assets\/|\/comments?\/)/i.test(value);
}

function coverScore(value) {
  if (!isLikelyCoverImage(value)) return -100;
  if (/(?:^|[/_.-])(?:banner|advert|ads?|nav|header|footer|share|sprite)(?:[/_.-]|$)/i.test(value)) return -100;
  let score = 0;
  if (/\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i.test(value)) score += 2;
  if (/(?:cover|poster|thumb|vod_pic)/i.test(value)) score += 8;
  if (/(?:image|upload|uploads|storage|media|pic|photo)/i.test(value)) score += 2;
  if (/^https?:/i.test(value)) score += 1;
  return score;
}

function pickBestCover(candidates) {
  const unique = [...new Set(candidates.filter(Boolean))];
  if (!unique.length) return '';
  const ranked = unique.map((url) => ({ url, score: coverScore(url) })).filter((item) => item.score > 0);
  ranked.sort((left, right) => right.score - left.score);
  return ranked[0]?.url || '';
}

function coverFromScripts($, scope, pageUrl) {
  const candidates = [];
  scope.find('script').each((_, el) => {
    const source = decodeEmbeddedText($(el).html() || '');
    for (const match of source.matchAll(/(?:loadBannerDirect|banner|cover|poster|thumb)[\s\S]{0,160}?["']((?:https?:)?\/\/[^"']+?\.(?:jpe?g|png|webp|gif|avif)(?:\?[^"']*)?|(?:\/|\.{1,2}\/)[^"']+?\.(?:jpe?g|png|webp|gif|avif)(?:\?[^"']*)?)["']/gi)) {
      candidates.push(absoluteUrl(match[1], pageUrl));
    }
  });
  return pickBestCover(candidates);
}

function buildStructuredCoverMap($, pageUrl) {
  const map = new Map();
  const visit = (value, depth = 0) => {
    if (depth > 10 || value == null) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (typeof value !== 'object') return;
    const cover = pickBestCover([
      ...findImageCandidates(value.cover, pageUrl),
      ...findImageCandidates(value.coverUrl, pageUrl),
      ...findImageCandidates(value.fallback_url, pageUrl),
      ...findImageCandidates(value.fallbackUrl, pageUrl),
      ...findImageCandidates(value.image, pageUrl),
      ...findImageCandidates(value.imageUrl, pageUrl),
      ...findImageCandidates(value.thumbnail, pageUrl),
      ...findImageCandidates(value.thumbnailUrl, pageUrl),
      ...findImageCandidates(value.poster, pageUrl),
      ...findImageCandidates(value.pic, pageUrl),
      ...findImageCandidates(value.vod_pic, pageUrl),
    ]);
    if (cover) {
      for (const key of [value.title, value.name, value.slug, value.id, value.url, value.route, value.detail_route, value.detailRoute, value.play_route, value.playRoute]) {
        if (typeof key !== 'string' || !key.trim()) continue;
        const normalized = key.trim();
        map.set(normalized, cover);
        try {
          const parsed = new URL(normalized, pageUrl);
          map.set(parsed.pathname, cover);
          map.set(parsed.pathname.replace(/\/+$/, ''), cover);
        } catch {}
      }
    }
    for (const item of Object.values(value)) visit(item, depth + 1);
  };
  for (const selector of ['script[type="application/ld+json"]', 'script[type="application/json"]', 'script#__NUXT_DATA__', 'script#__NEXT_DATA__']) {
    $(selector).each((_, el) => {
      try { visit(JSON.parse($(el).html() || '{}')); } catch {}
    });
  }
  return map;
}

function pickPic($, pageUrl, source = {}) {
  const accept = (value) => (isLikelyCoverImage(value) ? value : '');
  for (const selector of source.picSelectors || []) {
    const nodes = $(selector).slice(0, 12);
    for (let index = 0; index < nodes.length; index += 1) {
      const pic = pickImageNode($, nodes.eq(index), pageUrl);
      if (accept(pic)) return pic;
    }
  }
  const metas = [
    'meta[property="og:image"]',
    'meta[property="og:image:secure_url"]',
    'meta[itemprop="thumbnailUrl"]',
    'meta[name="twitter:image"]',
    'meta[name="twitter:image:src"]',
    'link[rel="image_src"]',
  ];
  for (const selector of metas) {
    const raw = $(selector).first().attr('content') || $(selector).first().attr('href');
    const pic = absoluteUrl(raw, pageUrl);
    if (accept(pic)) return pic;
  }
  let jsonImage = '';
  $('script[type="application/ld+json"]').each((_, el) => {
    if (jsonImage) return;
    try { jsonImage = findImageValue(JSON.parse($(el).html() || '{}'), pageUrl); } catch {}
  });
  if (accept(jsonImage)) return jsonImage;

  const scopes = [
    source.detailScope,
    'article',
    'main',
    '.detail',
    '.video-detail',
    '.entry-content',
    '.post-content',
    '.vod-info',
    '.player-info',
    '.content',
  ].filter(Boolean);
  const seen = new Set();
  for (const scope of scopes) {
    const $scope = $(scope).first();
    if (!$scope.length) continue;
    const candidates = [];
    $scope.find('img,[style*="background-image"],[data-bg]').slice(0, 40).each((_, node) => {
      const $node = $(node);
      if ($node.closest('header,nav,aside,footer').length) return;
      const pic = pickImageNode($, $node, pageUrl);
      if (pic && !seen.has(pic)) {
        seen.add(pic);
        candidates.push(pic);
      }
    });
    const scoped = pickBestCover(candidates);
    if (accept(scoped)) return scoped;
  }

  const selectors = [
    '.poster img,.detail img,.video-cover img,.cover img,.post-thumb img,.thumb img,.vodlist_thumb img,article img',
    'img',
  ];
  for (const selector of selectors) {
    const nodes = $(selector).slice(0, 30);
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes.eq(index);
      if (node.closest('header,nav,aside,footer').length) continue;
      const pic = pickImageNode($, node, pageUrl);
      if (accept(pic)) return pic;
    }
  }
  const styleNode = $('[style*="background-image"]').first();
  const style = styleNode.attr('style') || '';
  const match = style.match(/url\((['"]?)([^'")]+)\1\)/i);
  const stylePic = match ? absoluteUrl(match[2], pageUrl) : '';
  if (accept(stylePic)) return stylePic;
  return accept(coverFromScripts($, $.root(), pageUrl));
}
function pickDescription($) {
  const candidates = [
    $('meta[name="description"]').attr('content'),
    $('meta[property="og:description"]').attr('content'),
    $('.content,.description,.desc,.detail-content,.vod_content,.entry-content,.post-content,article').first().text(),
  ];
  for (const value of candidates) {
    const text = cleanText(value);
    if (text.length > 10) return text.slice(0, 5000);
  }
  return '';
}

function extractClasses($, pageUrl, source) {
  const found = new Map();
  $('a[href]').each((_, el) => {
    const $a = $(el);
    const href = absoluteUrl($a.attr('href'), pageUrl);
    if (!href || !sameOrigin(href, source.base) || isAsset(href)) return;
    const name = cleanText($a.attr('title') || $a.attr('aria-label') || $a.text())
      .replace(/[↗›»→\s]+$/g, '')
      .trim()
      .slice(0, 32);
    if (!name || name.length > 32 || /^\d+$/.test(name) || EXACT_NAV_RE.test(name)) return;
    if (isNoise(name, href) || looksLikeDetail(href, source)) return;
    let path = '';
    try {
      path = new URL(href).pathname;
    } catch {
      return;
    }
    if (!path || path === '/' || !CATEGORY_PATH_RE.test(path)) return;
    if (/\/(?:find|search|login|register|user|account|play|watch|detail|watchclip)(?:\/|$)/i.test(path)) return;
    const $scope = $a.closest(CATEGORY_CONTAINER_SELECTOR);
    if (!$scope.length && name.length > 12) return;
    const key = href.replace(/#.*$/, '');
    if (!found.has(key)) found.set(key, name);
  });
  const classes = [...found.entries()].map(([type_id, type_name]) => ({ type_id, type_name }));
  return classes.length ? classes : (source.fallbackClasses || [{ type_id: source.base, type_name: '全部' }]);
}

function candidateItems($, pageUrl, source) {
  const found = new Map();
  const structuredCovers = buildStructuredCoverMap($, pageUrl);
  $('a[href]').each((index, el) => {
    const $a = $(el);
    const href = absoluteUrl($a.attr('href'), pageUrl);
    if (!href || !/^https?:/i.test(href) || !sameOrigin(href, source.base) || isAsset(href)) return;
    if (isNoise('', href) || $a.closest('nav,header,footer').length) return;
    let path = '';
    try { path = new URL(href).pathname; } catch { return; }
    if (CATEGORY_PATH_RE.test(path) || /^\/(?:find|search|api)\//i.test(path) || /^\/api\.php/i.test(path)) return;
    const nestedContainer = $a.find(CONTAINER_SELECTOR).first();
    const $container = nestedContainer.length ? nestedContainer : $a.closest(CONTAINER_SELECTOR).first();
    let context = $container.length ? $container : (/card|group|item|video|post|thumb|scard|drama|hero|feed/i.test($a.attr('class') || '') ? $a : $a.parent());
    if (context.find('a[href]').length > 30) context = $a;
    if (context.find('a[href]').length > 30) return;
    const titleNode = context.find('h1,h2,h3,h4,h5,h6,.title,.entry-title,.video-title,.card-title,.item-title,.card-name,.scard-name,.hg-drama-card__title,.hero-title').first();
    const image = context.find('img').first();
    const raws = [titleNode.text(), image.attr('alt'), $a.attr('title'), $a.text(), context.find('.title,.name,.drama-name,.card-name,.item-title,.video-title').first().text()];
    let name = '';
    for (const raw of raws.map(cleanText).filter(Boolean)) {
      const candidate = normalizeName(raw);
      if (!candidate || /^\d+$/.test(candidate) || /^\d{1,2}:\d{2}(?::\d{2})?\s*(?:高清)?$/i.test(candidate)) continue;
      if (candidate.length > name.length) name = candidate;
    }
    if (!name || name.length > 120 || isNoise(name, href)) return;
    const detail = source.detailPattern ? (detailRegex(source).test(href) || detailRegex(source).test(path)) : looksLikeDetail(href, source);
    if (source.detailPattern && !detail) return;
    const segments = path.split('/').filter(Boolean);
    if (!detail && segments.length <= 1) return;
    const picCandidates = [];
    picCandidates.push(pickImageNode($, context, pageUrl));
    context.find('img').slice(0, 12).each((_, node) => picCandidates.push(pickImageNode($, $(node), pageUrl)));
    $a.find('img').slice(0, 6).each((_, node) => picCandidates.push(pickImageNode($, $(node), pageUrl)));
    picCandidates.push(pickImageNode($, $a, pageUrl));
    context.find('[style*="background-image"],[data-bg]').slice(0, 8).each((_, node) => {
      const $node = $(node);
      const style = $node.attr('style') || $node.attr('data-bg') || '';
      const match = style.match(/url\((['"]?)([^'")]+)\1\)/i) || style.match(/^(https?:\/\/.+)$/i);
      if (match) picCandidates.push(absoluteUrl(match[2] || match[1], pageUrl));
    });
    context.find('[z-bg-loader-url],[x-bg-loader-url],[data-bg-loader-url],[data-banner],[data-cover]').slice(0, 8).each((_, node) => picCandidates.push(pickImageNode($, $(node), pageUrl)));
    picCandidates.push(coverFromScripts($, context, pageUrl));
    const pic = pickBestCover(picCandidates);
    let finalPic = pic;
    if (!finalPic) {
      for (const key of [name, ...path.split('/').filter(Boolean).slice(-3)]) {
        const candidate = structuredCovers.get(key) || structuredCovers.get(decodeUriSafe(key));
        if (candidate) { finalPic = candidate; break; }
      }
    }
    if (!finalPic && !source.coverFromDetail) return;
    let score = 0;
    if (detail) score += 8;
    if (pic) score += 3;
    if ($container.length) score += 2;
    if (titleNode.length) score += 2;
    if ($container.is('article') || /item|card|post|video|vod|list|movie|drama|module|thumb|box|scard|poster|hero|feed|entry|media|play/i.test($container.attr('class') || '')) score += 3;
    if (NAV_TEXT_RE.test(name)) score -= 8;
    if (/^(?:播放|查看|详情|更多|立即播放|立即观看|预览中|查看详情)$/i.test(name)) score -= 8;
    if (!detail && !pic) score -= 5;
    if (name.length > 80) score -= 1;
    if (score < 4) return;
    const canonical = href.replace(/#.*$/, '');
    const item = {
      vod_id: canonical,
      vod_name: name,
      vod_pic: finalPic || '',
      vod_remarks: cleanText(context.find('.remarks,.remark,.note,.duration,.meta,.episode,.card-remark,.status,.scard-dur,.video-duration,.duration-text').first().text()),
      _score: score,
      _index: index,
    };
    const previous = found.get(canonical);
    if (!previous || score > previous._score || (name.length > previous.vod_name.length && !/^\d/.test(name))) {
      if (previous && previous.vod_pic && !item.vod_pic) item.vod_pic = previous.vod_pic;
      if (previous && previous.vod_remarks && !item.vod_remarks) item.vod_remarks = previous.vod_remarks;
      found.set(canonical, item);
    } else {
      if (!previous.vod_pic && item.vod_pic) previous.vod_pic = item.vod_pic;
      if (!previous.vod_remarks && item.vod_remarks) previous.vod_remarks = item.vod_remarks;
    }
  });
  return [...found.values()]
    .sort((a, b) => b._score - a._score || a._index - b._index)
    .slice(0, 240)
    .map(({ _score, _index, ...item }) => item);
}

function findNext($, pageUrl) {
  let next = '';
  $('a[href]').each((_, el) => {
    if (next) return;
    const $a = $(el);
    const text = cleanText($a.text());
    const rel = String($a.attr('rel') || '');
    if (!/下一页|下页|next|»|›|→/i.test(`${text} ${rel}`)) return;
    const href = absoluteUrl($a.attr('href'), pageUrl);
    if (href && !isAsset(href) && !/^javascript:/i.test(href)) next = href;
  });
  return next;
}

function findPageLink($, pageUrl, page) {
  let found = '';
  $('a[href]').each((_, el) => {
    if (found) return;
    const $a = $(el);
    const text = cleanText($a.text());
    const dataPage = Number.parseInt(String($a.attr('data-page') || ''), 10);
    const ariaPage = Number.parseInt((String($a.attr('aria-label') || '').match(/(?:第\s*)?(\d+)\s*页?/) || [])[1] || '', 10);
    const textPage = /^\d+$/.test(text) ? Number.parseInt(text, 10) : NaN;
    if (textPage !== page && dataPage !== page && ariaPage !== page) return;
    const href = absoluteUrl($a.attr('href'), pageUrl);
    if (href && !isAsset(href) && !/^javascript:/i.test(href)) found = href;
  });
  return found;
}

function pageCount($, pageUrl, page, hasNext) {
  let max = page;
  $('a[href]').each((_, el) => {
    const $a = $(el);
    const text = cleanText($a.text());
    const dataPage = Number.parseInt(String($a.attr('data-page') || ''), 10);
    const href = absoluteUrl($a.attr('href'), pageUrl);
    let candidate = 0;
    if (/^\d+$/.test(text)) candidate = Number.parseInt(text, 10);
    else if (Number.isInteger(dataPage)) candidate = dataPage;
    if (!candidate && href) {
      const match = href.match(/[?&]page=(\d+)|\/page\/(\d+)/i);
      if (match) candidate = Number.parseInt(match[1] || match[2], 10);
    }
    if (candidate > max) max = candidate;
  });
  if (hasNext && max === page) max = page + 1;
  return Math.min(Math.max(max, page), 999);
}

function findMediaValue(value, pageUrl, depth = 0) {
  if (depth > 5 || value == null) return '';
  if (typeof value === 'string') {
    const raw = value.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').trim();
    if (!/(?:m3u8|mp4|manifest|playlist|master)/i.test(raw)) return '';
    const url = absoluteUrl(raw, pageUrl);
    return url && isMedia(url) ? url : '';
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findMediaValue(item, pageUrl, depth + 1);
      if (found) return found;
    }
    return '';
  }
  if (typeof value === 'object') {
    for (const key of ['contentUrl', 'video', 'main', 'streams', 'playURL', 'playUrl', 'videoUrl', 'video_url', 'streamUrl', 'manifest', 'url', 'src']) {
      if (key in value) {
        const found = findMediaValue(value[key], pageUrl, depth + 1);
        if (found) return found;
      }
    }
    for (const item of Object.values(value)) {
      const found = findMediaValue(item, pageUrl, depth + 1);
      if (found) return found;
    }
  }
  return '';
}

function decodeEmbeddedText(value) {
  return String(value || '')
    .replace(/&quot;/gi, '"')
    .replace(/&#x2F;/gi, '/')
    .replace(/&#x3A;/gi, ':')
    .replace(/&#x2E;/gi, '.')
    .replace(/&amp;/gi, '&')
    .replace(/\\u002F/gi, '/')
    .replace(/\\u003A/gi, ':')
    .replace(/\\u002E/gi, '.')
    .replace(/\\\//g, '/');
}

function findPlayUrl(value, pageUrl, depth = 0) {
  if (depth > 6 || value == null) return '';
  if (typeof value === 'string') {
    const url = absoluteUrl(decodeEmbeddedText(value).trim(), pageUrl);
    if (!url || isMedia(url) || isAsset(url) || /^data:/i.test(url)) return '';
    return /\/(?:play|player|watch|embed|e|vodplay)\/|video_key=|\/detail\//i.test(url) ? url : '';
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findPlayUrl(item, pageUrl, depth + 1);
      if (found) return found;
    }
    return '';
  }
  if (typeof value === 'object') {
    for (const key of ['embedUrl', 'watchUrl', 'playUrl', 'videoUrl', 'urlTemplate', 'url', 'target']) {
      if (key in value) {
        const found = findPlayUrl(value[key], pageUrl, depth + 1);
        if (found) return found;
      }
    }
    for (const item of Object.values(value)) {
      const found = findPlayUrl(item, pageUrl, depth + 1);
      if (found) return found;
    }
  }
  return '';
}

function extractJsonLdMedia($, pageUrl) {
  let found = '';
  $('script[type="application/ld+json"]').each((_, el) => {
    if (found) return;
    try { found = findMediaValue(JSON.parse($(el).html() || '{}'), pageUrl); } catch {}
  });
  return found;
}

function extractJsonLdPlay($, pageUrl) {
  let found = '';
  $('script[type="application/ld+json"]').each((_, el) => {
    if (found) return;
    try { found = findPlayUrl(JSON.parse($(el).html() || '{}'), pageUrl); } catch {}
  });
  return found;
}

function extractPlayLinks($, html, pageUrl) {
  const result = new Map();
  const add = (raw, label) => {
    const url = absoluteUrl(decodeEmbeddedText(raw), pageUrl);
    if (!url || /^(?:javascript|data|blob):/i.test(url)) return;
    if (!isMedia(url) && !/^https?:/i.test(url)) return;
    if (!isMedia(url) && isAsset(url)) return;
    if (!result.has(url)) result.set(url, normalizeName(label) || `第${result.size + 1}集`);
  };
  $('video[src],source[src]').each((_, el) => add($(el).attr('src'), '正片'));
  $('video[data-src],source[data-src]').each((_, el) => add($(el).attr('data-src'), '正片'));
  $('iframe[src]').each((_, el) => {
    const raw = $(el).attr('src');
    if (raw && !/广告|ads?|advert|doubleclick|googlesyndication|whitetrafsa|shukriya|banner|popunder|creative\./i.test(raw)) add(raw, '线路');
  });
  const playlist = $('.playlist,.play-list,.episode-list,.episodes,.vodplay,.vod-play,.play-source,.playlist-item,.episode-item,.stui-content__playlist,.module-play-list,.playlist-content,.detail-episodes').first();
  const anchors = playlist.length ? playlist.find('a[href]') : $('a[href]');
  anchors.each((_, el) => {
    const $a = $(el);
    const href = absoluteUrl($a.attr('href'), pageUrl);
    if (!href || !/^https?:/i.test(href) || (isAsset(href) && !isMedia(href))) return;
    if (!/\/(?:play|player|vodplay|watch|episode|detail)\//i.test(href) && !isMedia(href) && !/video_key=/i.test(href)) return;
    if (!playlist.length && $a.closest('.scard,.card,.feed,.related,.recommend,.studio-latest-section,.studio-clips-section').length) return;
    const label = cleanText($a.attr('title') || $a.text());
    if (isNoise(label, href) && !isMedia(href)) return;
    add(href, label);
  });
  const primary = extractJsonLdMedia($, pageUrl);
  if (primary) add(primary, '正片');
  const jsonPlay = extractJsonLdPlay($, pageUrl);
  if (jsonPlay) add(jsonPlay, '线路');
  return [...result.entries()].map(([url, name]) => name + '$' + url).slice(0, 300);
}

function extractPlayerScriptMedia(html, pageUrl) {
  const text = decodeEmbeddedText(html);
  const token = (text.match(/var\s+token\s*=\s*['"]([^'"]+)/i) || [])[1] || '';
  const candidates = [];
  for (const pattern of [
    /var\s+m3u8\s*=\s*['"]([^'"]+)/i,
    /(?:url|src|video)\s*:\s*['"]([^'"]+?(?:\.m3u8|\.mp4)[^'"]*)/i,
  ]) {
    const match = text.match(pattern);
    if (match && match[1]) candidates.push(match[1]);
  }
  for (const match of text.matchAll(/(?:https?:)?\/\/[^\s"'<>]+?\.(?:m3u8|mp4)(?:\?[^\s"'<>]*)?/gi)) candidates.push(match[0]);
  for (let raw of candidates) {
    raw = String(raw || '').replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
    if (!raw) continue;
    if (token && !raw.includes('token=') && !/^https?:/i.test(raw)) raw += (raw.includes('?') ? '&' : '?') + 'token=' + token;
    const url = absoluteUrl(raw, pageUrl);
    if (url && isMedia(url)) return url;
  }
  return '';
}

function extractDirectMedia($, html, pageUrl) {
  const candidates = [];
  $('video,source').each((_, el) => {
    const $el = $(el);
    for (const attr of ['src', 'data-src', 'data-url', 'data-video', 'data-play', 'data-file', 'data-m3u8']) {
      const value = $el.attr(attr);
      if (value && !/^javascript:/i.test(value)) candidates.push(value);
    }
  });
  $('meta[property="og:video"],meta[property="og:video:url"],meta[name="twitter:player:stream"]').each((_, el) => {
    const value = $(el).attr('content');
    if (value) candidates.push(value);
  });
  $('[data-src],[data-url],[data-video],[data-play],[data-file],[data-m3u8]').slice(0, 120).each((_, el) => {
    const $el = $(el);
    for (const attr of ['data-src', 'data-url', 'data-video', 'data-play', 'data-file', 'data-m3u8']) {
      const value = $el.attr(attr);
      if (value && !/^javascript:/i.test(value)) candidates.push(value);
    }
  });
  const jsonLd = extractJsonLdMedia($, pageUrl);
  if (jsonLd) return jsonLd;
  const scriptMedia = extractPlayerScriptMedia(html, pageUrl);
  if (scriptMedia) return scriptMedia;
  const text = String(html || '').replace(/\\\//g, '/');
  const matches = text.match(/https?:\/\/[^\s"'<>]+?\.(?:m3u8|mp4)(?:\?[^\s"'<>]*)?/gi) || [];
  candidates.push(...matches);
  for (const raw of candidates) {
    const value = String(raw || '').replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
    const url = absoluteUrl(value, pageUrl);
    if (url && isMedia(url)) return url;
  }
  return '';
}

function extractEmbed($, html, pageUrl) {
  let embed = '';
  $('meta[property="og:video"],meta[property="og:video:secure_url"],meta[property="og:video:url"],meta[name="twitter:player"]').each((_, el) => {
    if (embed) return;
    const url = absoluteUrl($(el).attr('content'), pageUrl);
    if (url && !isAsset(url) && !/广告|ads?|advert|doubleclick|googlesyndication|whitetrafsa|shukriya|banner|popunder|creative\./i.test(url)) embed = url;
  });
  if (embed) return embed;
  $('iframe[src]').each((_, el) => {
    if (embed) return;
    const url = absoluteUrl($(el).attr('src'), pageUrl);
    if (url && !isAsset(url) && !/广告|ads?|advert|doubleclick|googlesyndication|whitetrafsa|shukriya|banner|popunder|creative\./i.test(url)) embed = url;
  });
  if (embed) return embed;
  $('iframe[data-src],iframe[data-lazy-src]').each((_, el) => {
    if (embed) return;
    const url = absoluteUrl($(el).attr('data-src') || $(el).attr('data-lazy-src'), pageUrl);
    if (url && !isAsset(url) && !/广告|ads?|advert|doubleclick|googlesyndication|whitetrafsa|shukriya|banner|popunder|creative\./i.test(url)) embed = url;
  });
  if (embed) return embed;
  const text = decodeEmbeddedText(html);
  const match = text.match(/(?:https?:)?\/\/[^\s"'<>]+(?:\/embed\/|\/e\/|\/player\/)[^\s"'<>]*/i);
  if (!match) return '';
  const matched = absoluteUrl(match[0], pageUrl);
  return matched && !isAsset(matched) ? matched : '';
}

function isPlayPage(url) {
  return /\/(?:play|player|watch|embed|vodplay|e)\//i.test(String(url || ''));
}

function isBadDetailPage($, finalUrl, source) {
  const title = cleanText($('title').first().text());
  if (/(?:404|not\s+found|页面不存在|访问出错|出错了|首页)/i.test(title)) return true;
  if (source.detailPattern) {
    try { return !detailRegex(source).test(new URL(finalUrl).pathname); } catch {}
  }
  return false;
}

function pathWithPage(url, page) {
  if (!page || page <= 1) return url;
  try {
    const u = new URL(url);
    if (u.searchParams.has('page')) {
      u.searchParams.set('page', String(page));
      return u.href;
    }
    const findMatch = u.pathname.match(/^\/find\/wd\/([^/]+)\/?$/);
    if (findMatch) return `${u.origin}/find/page/${page}/wd/${findMatch[1]}/`;
    if (/\/page\/\d+\/?$/i.test(u.pathname)) return u.href.replace(/\/page\/\d+\/?$/i, `/page/${page}/`);
    if (/-\d+\.html?$/i.test(u.pathname)) return u.href.replace(/-\d+(\.html?)$/i, `-${page}$1`);
    if (u.pathname.endsWith('/')) return `${u.href}page/${page}/`;
    return `${u.href}${u.href.includes('?') ? '&' : '?'}page=${page}`;
  } catch {
    return url;
  }
}

async function followPage(url, page, source) {
  const first = await fetchPage(url, source);
  const firstUrl = first.url || url;
  if (!first.html || page <= 1) return { ...first, reachedPage: 1 };
  const first$ = load(first.html);
  const direct = findPageLink(first$, firstUrl, page) || pathWithPage(firstUrl, page);
  if (direct && direct !== firstUrl) {
    const jumped = await fetchPage(direct, source);
    if (jumped.html) return { ...jumped, reachedPage: page };
  }
  let current = firstUrl;
  let last = first;
  let reachedPage = 1;
  for (let i = 2; i <= page; i += 1) {
    const $ = load(last.html);
    const next = findNext($, last.url || current);
    if (!next) break;
    current = next;
    last = await fetchPage(current, source);
    if (!last.html) break;
    reachedPage = i;
  }
  return { ...last, reachedPage };
}

function searchCandidates(source, wd) {
  const encoded = encodeURIComponent(wd);
  const values = [];
  for (const path of source.searchPaths || []) values.push(path.replace(/\{wd\}/g, encoded));
  values.push(
    `/find/wd/${encoded}/`,
    `/search/${encoded}/`,
    `/search/${encoded}.html`,
    `/search?wd=${encoded}`,
    `/search?q=${encoded}`,
    `/search?keyword=${encoded}`,
    `/?s=${encoded}`,
    `/index.php/vod/search.html?wd=${encoded}`,
    `/vod/search.html?wd=${encoded}`,
    `/vodsearch/-------------.html?wd=${encoded}`,
    `/index.php?m=vod-search&wd=${encoded}`,
  );
  const seen = new Set();
  return values
    .map((path) => absoluteUrl(path, source.base))
    .filter((url) => url && !seen.has(url) && (seen.add(url), true));
}

function meaningfulItems(items) {
  return Array.isArray(items) && items.length > 0;
}

function mergeClasses(primary, extra) {
  const map = new Map(primary.map((item) => [item.type_id, item]));
  for (const item of extra) {
    if (item && item.type_id && item.type_name && !map.has(item.type_id)) map.set(item.type_id, item);
  }
  return [...map.values()];
}

function mergeItems(primary, extra) {
  const map = new Map(primary.map((item) => [item.vod_id, item]));
  for (const item of extra) {
    if (item && item.vod_id && !map.has(item.vod_id)) map.set(item.vod_id, item);
  }
  return [...map.values()];
}

function createGenericSpider(source) {
  const base = normalizeBase(source.base);
  const cfg = { ...source, base };
  const coverCache = new Map();

  function rememberCovers(list) {
    for (const item of list || []) {
      if (!item?.vod_id || !item.vod_pic) continue;
      coverCache.delete(item.vod_id);
      coverCache.set(item.vod_id, item.vod_pic);
    }
    while (coverCache.size > 2000) coverCache.delete(coverCache.keys().next().value);
    return list;
  }

  async function hydrateCovers(list) {
    if (!Array.isArray(list) || list.length === 0) return [];
    const need = list.filter((item) => item && item.vod_id && !item.vod_pic);
    if (cfg.coverFromDetail !== false && need.length) {
      let cursor = 0;
      const workers = Array.from({ length: Math.min(cfg.coverConcurrency || 4, need.length) }, async () => {
        while (cursor < need.length) {
          const item = need[cursor++];
          const cached = coverCache.get(item.vod_id);
          if (cached) {
            item.vod_pic = cached;
            continue;
          }
          const page = await fetchPage(item.vod_id, cfg);
          if (!page.html) continue;
          const $ = load(page.html);
          const pic = pickPic($, page.url || item.vod_id, cfg);
          if (pic) item.vod_pic = pic;
        }
      });
      await Promise.all(workers);
    }
    return rememberCovers(list.filter((item) => item?.vod_id && item.vod_pic));
  }

  async function init() {
    return {};
  }

  async function home() {
    const page = await fetchPage(base, cfg);
    const $ = load(page.html || '');
    let classes = mergeClasses(cfg.extraClasses || [], extractClasses($, page.url || base, cfg));
    for (const path of cfg.categoryPages || []) {
      const extra = await fetchPage(path, cfg);
      if (!extra.html) continue;
      const extra$ = load(extra.html);
      classes = mergeClasses(classes, extractClasses(extra$, extra.url || absoluteUrl(path, base) || base, cfg));
    }
    let list = candidateItems($, page.url || base, cfg);
    for (const path of cfg.homePages || []) {
      const extra = await fetchPage(path, cfg);
      if (!extra.html) continue;
      const extra$ = load(extra.html);
      classes = mergeClasses(classes, extractClasses(extra$, extra.url || absoluteUrl(path, base) || base, cfg));
      list = mergeItems(list, candidateItems(extra$, extra.url || absoluteUrl(path, base) || base, cfg));
    }
    list = list.slice(0, Math.max(1, Number.parseInt(cfg.homeLimit, 10) || 36));
    list = await hydrateCovers(list);
    return { class: classes.slice(0, 80), filters: cfg.filters && typeof cfg.filters === 'object' ? cfg.filters : {}, list };
  }

  async function category(reqIn) {
    const body = reqIn?.body || {};
    const page = Math.max(1, Number.parseInt(body.page, 10) || 1);
    const rawId = String(body.id || base).trim();
    const target = absoluteUrl(rawId, base) || base;
    const fetched = await followPage(target, page, cfg);
    if (!fetched.html || fetched.reachedPage < page) return { page, pagecount: page, limit: 24, total: 0, list: [] };
    const $ = load(fetched.html || '');
    let list = candidateItems($, fetched.url || target, cfg);
    const limit = Math.max(1, Number.parseInt(cfg.pageSize, 10) || 24);
    list = list.slice(0, limit);
    list = await hydrateCovers(list);
    const next = findNext($, fetched.url || target);
    const pagecount = pageCount($, fetched.url || target, page, !!next);
    return { page, pagecount, limit, total: Math.max(list.length, pagecount * limit), list: rememberCovers(list) };
  }

  async function detail(reqIn) {
    const body = reqIn?.body || {};
    const ids = Array.isArray(body.id) ? body.id : [body.id];
    const list = [];
    for (const value of ids.filter(Boolean)) {
      const id = absoluteUrl(value, base) || String(value);
      const fetched = await fetchPage(id, cfg);
      if (!fetched.html || fetched.status < 200 || fetched.status >= 400) continue;
      const $ = load(fetched.html || '');
      if (isBadDetailPage($, fetched.url || id, cfg)) continue;
      const direct = extractDirectMedia($, fetched.html || '', fetched.url || id);
      const embed = direct ? '' : extractEmbed($, fetched.html || '', fetched.url || id);
      const playUrls = direct ? ['正片$' + direct] : extractPlayLinks($, fetched.html || '', fetched.url || id);
      const jsonPlay = embed || (playUrls.length === 0 ? extractJsonLdPlay($, fetched.url || id) : '');
      if (jsonPlay && !playUrls.some((entry) => entry.endsWith('$' + jsonPlay))) playUrls.push('线路$' + jsonPlay);
      const cover = pickPic($, fetched.url || id, cfg) || coverCache.get(id) || '';
      const title = pickTitle($, id);
      if (!cover || !title) continue;
      const playUrl = playUrls.length > 0 ? playUrls.join('#') : '正片$' + id;
      list.push({
        vod_id: id,
        vod_name: title,
        vod_pic: cover,
        vod_year: '',
        vod_area: '',
        vod_actor: '',
        vod_director: '',
        vod_content: pickDescription($),
        vod_remarks: '',
        vod_play_from: '默认',
        vod_play_url: playUrl,
      });
    }
    return { list };
  }

  async function play(reqIn) {
    const body = reqIn?.body || {};
    const id = String(body.id || '').trim();
    if (!id) return { parse: 0, url: '' };
    if (isMedia(id)) return { parse: 0, url: id, header: headersFor(id, cfg) };
    const fetched = await fetchPage(id, cfg);
    if (!fetched.html || fetched.status < 200 || fetched.status >= 400) return { parse: 0, url: '', message: '播放页不可访问' };
    const $ = load(fetched.html || '');
    const direct = extractDirectMedia($, fetched.html || '', fetched.url || id);
    if (direct) return { parse: 0, url: direct, header: headersFor(fetched.url || id, cfg) };
    const embed = extractEmbed($, fetched.html || '', fetched.url || id);
    if (embed) {
      const embedded = await fetchPage(embed, cfg);
      if (embedded.html) {
        const embedded$ = load(embedded.html);
        const embeddedDirect = extractDirectMedia(embedded$, embedded.html, embedded.url || embed);
        if (embeddedDirect) return { parse: 0, url: embeddedDirect, header: headersFor(embedded.url || embed, cfg) };
      }
      return { parse: 1, url: embed, header: headersFor(fetched.url || id, cfg) };
    }
    if (isPlayPage(fetched.url || id)) return { parse: 1, url: fetched.url || id, header: headersFor(fetched.url || id, cfg), message: '播放页需要客户端嗅探' };
    return { parse: 0, url: '', message: '未提取到播放地址' };
  }

  async function search(reqIn) {
    const body = reqIn?.body || {};
    const wd = String(body.wd || '').trim();
    const page = Math.max(1, Number.parseInt(body.page, 10) || 1);
    if (!wd) return { page, pagecount: page, limit: 24, total: 0, list: [] };

    const candidates = searchCandidates(cfg, wd);
    for (const candidate of candidates) {
      const fetched = await followPage(candidate, page, cfg);
      if (!fetched.html || fetched.reachedPage < page) continue;
      const $ = load(fetched.html);
      let list = candidateItems($, fetched.url || candidate, cfg);
      if (!meaningfulItems(list)) continue;
      const limit = Math.max(1, Number.parseInt(cfg.pageSize, 10) || 24);
      list = list.slice(0, limit);
      list = await hydrateCovers(list);
      if (!meaningfulItems(list)) continue;
      const next = findNext($, fetched.url || candidate);
      const pagecount = pageCount($, fetched.url || candidate, page, !!next);
      return { page, pagecount, limit, total: Math.max(list.length, pagecount * limit), list: rememberCovers(list) };
    }
    return { page, pagecount: page, limit: 24, total: 0, list: [] };
  }

  async function check() {
    const result = await fetchPage(base, cfg);
    return result.status >= 200 && result.status < 400 && !!result.html;
  }

  return {
    meta: {
      key: cfg.key,
      name: cfg.name,
      type: 3,
      searchable: cfg.searchable === false ? 0 : 1,
      quickSearch: cfg.quickSearch === true ? 1 : 0,
      filterable: cfg.filters && typeof cfg.filters === 'object' && Object.keys(cfg.filters).length > 0 ? 1 : 0,
    },
    api: async (fastify) => {
      fastify.post('/init', init);
      fastify.post('/home', home);
      fastify.post('/category', category);
      fastify.post('/detail', detail);
      fastify.post('/play', play);
      fastify.post('/search', search);
    },
    check,
  };
}

const SOURCE = {
  "key": "cat_huangcang",
  "name": "黄色仓库",
  "base": "https://333.9946hsck.cc/",
  "sourceFile": "黄色仓库-视频源.json",
  "detailPattern": "/v5/\\d+-\\d+-\\d+\\.html$",
  "searchPaths": [
    "/vodsearch/-------------.html?wd={wd}"
  ],
  "categoryPages": [
    "/"
  ],
  "extraClasses": [
    {
      "type_id": "https://333.9946hsck.cc/",
      "type_name": "最新"
    },
    {
      "type_id": "https://333.9946hsck.cc/vodtype/1.html",
      "type_name": "日韩AV"
    },
    {
      "type_id": "https://333.9946hsck.cc/vodtype/15.html",
      "type_name": "国产视频"
    },
    {
      "type_id": "https://333.9946hsck.cc/vodtype/4.html",
      "type_name": "成人动漫"
    }
  ],
  "contentRating": "r18",
  "genres": [
    "video"
  ],
  "picSelectors": [
    "a.stui-vodlist__thumb[href^=\"/v5/\"][data-original]",
    ".stui-content__thumb img[data-original]"
  ],
  "detailScope": "main,.stui-content,article"
};

export default function createSpider() {
  return createGenericSpider(SOURCE);
}
