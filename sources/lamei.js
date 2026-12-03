import axios from 'axios';
import { load } from 'cheerio';
import iconv from 'iconv-lite';
import { URL } from 'url';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const ASSET_MEDIA_RE = /\.(?:m3u8|mp4|webm|flv|mkv)(?:[?#]|$)/i;
const ASSET_RE = /\.(?:css|js|json|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot)(?:[?#]|$)/i;
const CONTAINER_SELECTOR = 'article,li,.item,.card,.post,.video-item,.vodlist_item,.vodlist,.module-item,.module-card,.public-list-box,.stui-vodlist__box,.stui-vodlist__item,.rb-card,.card-link,.anime-item,.video-card,.drama-card,.list-item,.thumb,.media';
const NAV_TEXT_RE = /^(首页|分类|最新|热门|排行|排行榜|全部|更多|查看全部|上一页|下一页|登录|注册|搜索|标签|专题|频道|动漫|漫画|社区|短剧|视频|电影|剧集|综艺)$/i;
const NOISE_RE = /登录|注册|忘记密码|找回密码|发布页|下载APP|APP下载|商务合作|广告|友情链接|投稿|常见问题|隐私政策|服务条款|举报|客服|返回首页|上一页|下一页|导航|包养|嗨聊|求瓜|福利应用|合规声明|回家的路|加入我们|关于我们|联系我们|用户协议|版权声明|站点地图|\{\{|\}\}/i;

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
    .trim();
  return name.slice(0, 120);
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
  if (detailRegex(source).test(path)) return true;
  if (/\d{2,}/.test(path) && !/\/(?:category|channel|tag|type|label|search|find|site|new|hot|rank)\//i.test(path)) return true;
  return false;
}

function headersFor(url, source) {
  const referer = originOf(url) || originOf(source.base) || source.base;
  return {
    'User-Agent': source.ua || UA,
    Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
    Referer: `${referer}/`,
  };
}

function decodeBody(data, headers) {
  if (typeof data === 'string') return data;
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
  return data.toString('utf8');
}

async function fetchPage(url, source) {
  const target = absoluteUrl(url, source.base) || source.base;
  try {
    const response = await axios.get(target, {
      headers: headersFor(target, source),
      timeout: source.timeout || 15000,
      maxRedirects: 5,
      responseType: 'arraybuffer',
      transformResponse: [(data) => data],
      validateStatus: () => true,
    });
    const finalUrl = response.request?.res?.responseUrl || target;
    const html = decodeBody(response.data, response.headers || {});
    return { url: finalUrl, status: response.status || 0, html: html || '' };
  } catch {
    return { url: target, status: 0, html: '' };
  }
}

function textOf($, selector, limit = 2000) {
  return cleanText($(selector).first().text()).slice(0, limit);
}

function pickTitle($, fallback = '') {
  const candidates = [
    $('meta[property="og:title"]').attr('content'),
    $('meta[name="twitter:title"]').attr('content'),
    $('h1').first().text(),
    $('.detail-title,.video-title,.entry-title,.post-title,.title').first().text(),
    $('title').first().text(),
  ];
  for (const value of candidates) {
    const title = cleanText(value);
    if (title) return title.replace(/\s*[-_|｜].*$/, '').trim() || title;
  }
  return fallback;
}

const COVER_ATTRS = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-echo', 'data-url', 'data-img', 'data-image', 'data-cover', 'data-poster', 'data-banner', 'data-background-image', 'data-background', 'z-image-loader-url', 'img', 'poster', 'srcset', 'src', 'style'];
const BAD_COVER_RE = /(?:loading|placeholder|spacer|blank|transparent|1x1|social-default|default-image|no-image|nopic|no_pic|icon-black|icon-close|logo|navbar|search@|@3x|flags\/|avatar|favicon|close\.png|loading\.gif|\.svg(?:\?|$))/i;

function cssCover(value) {
  const match = String(value || '').match(/url\((['"]?)(.*?)\1\)/i);
  return match ? match[2] : '';
}

function coverFromNode($, node, pageUrl) {
  const $node = $(node);
  for (const attr of COVER_ATTRS) {
    let raw = $node.attr(attr);
    if (!raw) continue;
    if (attr === 'style') raw = cssCover(raw);
    if (attr === 'srcset') raw = String(raw).split(',')[0].trim().split(/\s+/)[0];
    raw = String(raw).replace(/\\u002F/gi, '/').replace(/\\\//g, '/').trim();
    const pic = absoluteUrl(raw, pageUrl);
    if (pic && !/^data:/i.test(pic) && !BAD_COVER_RE.test(pic)) return pic;
  }
  return '';
}

function extractNuxtCovers($) {
  const map = new Map();
  const raw = $('script#__NUXT_DATA__').html() || $('script[type="application/json"][data-nuxt-data]').html();
  if (!raw) return map;
  let data;
  try { data = JSON.parse(raw); } catch { return map; }
  const resolve = (value, depth = 0) => {
    if (depth > 3) return value;
    if (typeof value === 'number' && value >= 0 && value < data.length) return resolve(data[value], depth + 1);
    return value;
  };
  for (const item of data) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const title = resolve(item.title ?? item.name ?? item.dramaName ?? item.coverTitle);
    const cover = resolve(item.coverUrl ?? item.imageUrl ?? item.thumbUrl ?? item.thumbImageUrl ?? item.poster ?? item.cover);
    if (typeof title === 'string' && typeof cover === 'string' && /^https?:/i.test(cover) && !BAD_COVER_RE.test(cover)) {
      const key = normalizeName(title);
      if (key && !map.has(key)) map.set(key, cover);
    }
  }
  return map;
}

function extractJsonLdCover($, pageUrl) {
  let found = '';
  $('script[type="application/ld+json"]').each((_, el) => {
    if (found) return;
    try {
      const data = JSON.parse($(el).html() || '{}');
      const queue = [data];
      while (queue.length && !found) {
        const current = queue.shift();
        if (!current || typeof current !== 'object') continue;
        for (const key of ['thumbnailUrl', 'image', 'poster', 'cover']) {
          const value = current[key];
          if (typeof value === 'string') {
            const pic = absoluteUrl(value, pageUrl);
            if (pic && !/^data:/i.test(pic) && !BAD_COVER_RE.test(pic)) found = pic;
          } else if (value && typeof value === 'object') queue.push(value);
        }
      }
    } catch {}
  });
  return found;
}

function extractCover($, context, pageUrl, includeParents = false) {
  const scopes = [];
  if (context && context.length) {
    scopes.push(context);
    if (includeParents) {
      const parent = context.parent();
      if (parent.length) scopes.push(parent);
      const grand = parent.parent();
      if (grand.length) scopes.push(grand);
    }
  }
  for (const scope of scopes) {
    let pic = '';
    const nodes = scope.find('img,source,video,[data-banner],[data-background-image],[data-cover],[data-poster],[style]').addBack('img,source,video,[data-banner],[data-background-image],[data-cover],[data-poster],[style]');
    nodes.each((_, el) => {
      if (!pic) pic = coverFromNode($, el, pageUrl);
    });
    if (pic) return pic;
  }
  const jsonLd = extractJsonLdCover($, pageUrl);
  if (jsonLd) return jsonLd;
  const nuxtCovers = extractNuxtCovers($);
  if (context && context.length && nuxtCovers.size) {
    const name = normalizeName(context.text());
    if (name) {
      const exact = nuxtCovers.get(name);
      if (exact) return exact;
      for (const [key, cover] of nuxtCovers) {
        if (name.includes(key) || key.includes(name)) return cover;
      }
    }
  }
  return '';
}

function pickPic($, pageUrl) {
  const meta = $('meta[property="og:image"]').attr('content') || $('meta[name="twitter:image"]').attr('content');
  const metaPic = absoluteUrl(meta, pageUrl);
  if (metaPic && !/^data:/i.test(metaPic) && !BAD_COVER_RE.test(metaPic)) return metaPic;
  const jsonLd = extractJsonLdCover($, pageUrl);
  if (jsonLd) return jsonLd;
  const root = $('article,.post-card,.detail,.video-detail,.video-cover,.detail-content,#main,body').first();
  let cover = extractCover($, root, pageUrl);
  if (cover) return cover;
  $('img').each((_, el) => {
    if (cover) return;
    const pic = coverFromNode($, el, pageUrl);
    if (pic) cover = pic;
  });
  return cover || '';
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
    const name = cleanText($a.attr('title') || $a.text()).slice(0, 24);
    if (!name || name.length > 24 || NAV_TEXT_RE.test(name) === false && name.length > 16) return;
    if (isNoise(name, href) || looksLikeDetail(href, source)) return;
    let path = '';
    try {
      path = new URL(href).pathname;
    } catch {
      return;
    }
    if (!/(?:category|channel|tag|type|label|anime|manga|community|site|new|hot|rank|show|list|video)/i.test(path) && path !== '/') return;
    if (!found.has(href)) found.set(href, name);
  });
  const classes = [...found.entries()].map(([type_id, type_name]) => ({ type_id, type_name }));
  return classes.length ? classes : (source.fallbackClasses || [{ type_id: source.base, type_name: '全部' }]);
}

function candidateItems($, pageUrl, source) {
  const items = [];
  const seen = new Set();
  $('a[href]').each((index, el) => {
    const $a = $(el);
    const href = absoluteUrl($a.attr('href'), pageUrl);
    if (!href || !/^https?:/i.test(href) || !sameOrigin(href, source.base) || isAsset(href)) return;
    if (isNoise('', href)) return;
    const $container = $a.closest(CONTAINER_SELECTOR).first();
    const context = $container.length ? $container : $a.parent();
    if (context.find('a[href]').length > 8) return;
    const titleNode = context.find('h1,h2,h3,h4,.title,.post-card-title,.vcard__ct,.entry-title,.video-title,.card-title,.item-title').first();
    const rawText = cleanText($a.attr('title') || titleNode.text() || $a.find('img').attr('alt') || $a.text() || context.text());
    const name = normalizeName(rawText);
    if (!name || name.length < 1 || name.length > 120 || isNoise(name, href)) return;
    const detail = looksLikeDetail(href, source);
    const pic = extractCover($, context, pageUrl);
    let score = 0;
    if (detail) score += 7;
    if (pic) score += 3;
    if ($container.length) score += 2;
    if (/item|card|post|video|vod|list|movie|drama|module|thumb|box/i.test($container.attr('class') || '')) score += 3;
    if (NAV_TEXT_RE.test(name)) score -= 8;
    if (!detail && !pic) score -= 4;
    if (name.length > 60) score -= 2;
    if (/\/(?:category|channel|tag|type|label|search|find|site|new|hot|rank|login|register)\//i.test(href) && !detail) score -= 7;
    if (score < 4 || seen.has(href)) return;
    seen.add(href);
    const remark = cleanText(context.find('.remarks,.remark,.note,.duration,.meta,.episode,.card-remark,.status').first().text());
    items.push({ vod_id: href, vod_name: name, vod_pic: pic, vod_remarks: remark, _score: score, _index: index });
  });
  const nuxtCovers = extractNuxtCovers($);
  if (nuxtCovers.size) {
    for (const item of items) {
      if (item.vod_pic) continue;
      const title = normalizeName(item.vod_name);
      let hit = nuxtCovers.get(title);
      if (!hit) {
        for (const [key, cover] of nuxtCovers) {
          if (title.includes(key) || key.includes(title)) { hit = cover; break; }
        }
      }
      if (hit) item.vod_pic = hit;
    }
  }

  return items
    .sort((a, b) => b._score - a._score || a._index - b._index)
    .slice(0, 100)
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

function pageCount($, pageUrl, page, hasNext) {
  if (hasNext) return page + 1;
  let max = page;
  $('a[href]').each((_, el) => {
    const text = cleanText($(el).text());
    if (!/^\d+$/.test(text)) return;
    const href = absoluteUrl($(el).attr('href'), pageUrl);
    if (!href || !sameOrigin(href, pageUrl)) return;
    max = Math.max(max, Number.parseInt(text, 10) || page);
  });
  return max;
}

function findMediaValue(value, pageUrl, depth = 0) {
  if (depth > 5 || value == null) return '';
  if (typeof value === 'string') {
    const text = value.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').trim();
    if (!/(?:m3u8|mp4|manifest|playlist|master)/i.test(text)) return '';
    const url = absoluteUrl(text, pageUrl);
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
    const keys = ['video', 'main', 'streams', 'playURL', 'playUrl', 'videoUrl', 'video_url', 'contentUrl', 'streamUrl', 'manifest', 'url', 'src', 'hevc', 'source'];
    for (const key of keys) {
      if (!(key in value)) continue;
      const found = findMediaValue(value[key], pageUrl, depth + 1);
      if (found) return found;
    }
    for (const item of Object.values(value)) {
      const found = findMediaValue(item, pageUrl, depth + 1);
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

function extractConfigMedia($, pageUrl) {
  let found = '';
  $('[data-config]').each((_, el) => {
    if (found) return;
    try { found = findMediaValue(JSON.parse($(el).attr('data-config') || '{}'), pageUrl); } catch {}
  });
  return found;
}

function extractMacPlayerMedia(html, pageUrl) {
  const match = String(html || '').match(/var\s+player_data\s*=\s*(\{[\s\S]*?\})<\/script>/i);
  if (!match) return '';
  try {
    const data = JSON.parse(match[1]);
    let raw = String(data.url || '');
    if (!raw) return '';
    const decoded = Buffer.from(raw, 'base64').toString('utf8');
    if (decoded !== raw && /^%[0-9a-f]{2}/i.test(decoded)) raw = decodeURIComponent(decoded);
    else raw = decoded;
    return findMediaValue(raw, pageUrl);
  } catch {
    return '';
  }
}

async function resolveDynamicPlayback($, html, pageUrl, source) {
  const episode = String(html || '').match(/data-episode-id=["']([^"']+)/i)?.[1] || '';
  const videoId = String(html || '').match(/data-video-id=["']([^"']+)/i)?.[1] || '';
  if (!episode && !videoId) return null;
  try {
    const endpoint = episode
      ? new URL('/api/dm/anime/episodes/' + encodeURIComponent(episode) + '/playback', pageUrl).href
      : new URL('/api/videos/' + encodeURIComponent(videoId) + '/playback', pageUrl).href;
    const response = await axios.post(endpoint, {}, {
      headers: { ...headersFor(pageUrl, source), 'Content-Type': 'application/json' },
      timeout: source.timeout || 15000,
      validateStatus: () => true,
    });
    if (response.status < 200 || response.status >= 400) return null;
    const url = findMediaValue(response.data, pageUrl);
    if (!url) return null;
    const cdn = response.data?.data?.cdn || {};
    const header = cdn.authKey && cdn.authValue ? { [cdn.authKey]: cdn.authValue } : {};
    return { url, header };
  } catch {
    return null;
  }
}

function extractPlayLinks($, html, pageUrl) {
  const result = new Map();
  const add = (raw, label) => {
    const url = absoluteUrl(raw, pageUrl);
    if (!url || /^(?:javascript|data|blob):/i.test(url)) return;
    if (!isMedia(url) && !/^https?:/i.test(url)) return;
    if (!isMedia(url) && isAsset(url)) return;
    const key = url;
    if (!result.has(key)) result.set(key, normalizeName(label) || `第${result.size + 1}集`);
  };
  $('video[src],source[src]').each((_, el) => add($(el).attr('src'), '正片'));
  $('iframe[src]').each((_, el) => {
    const raw = $(el).attr('src');
    if (raw && !/广告|ads?|banner|popunder/i.test(raw)) add(raw, '线路');
  });
  $('a[href]').each((_, el) => {
    const href = absoluteUrl($(el).attr('href'), pageUrl);
    if (!href || !/^https?:/i.test(href) || (isAsset(href) && !isMedia(href))) return;
    const label = cleanText($(el).attr('title') || $(el).text());
    const isPlayHref = isMedia(href) || /\/(?:play|player|vodplay|watch|episode|video)\//i.test(href);
    if (!isPlayHref || (isNoise(label, href) && !isMedia(href))) return;
    if (/\/(?:category|channel|tag|type|label|search|find|site|new|hot|rank)\//i.test(href) && !isMedia(href)) return;
    add(href, label);
  });
  const plain = String(html || '').replace(/\\\//g, '/').match(/https?:\/\/[^\s"'<>]+?\.(?:m3u8|mp4)(?:\?[^\s"'<>]*)?/gi) || [];
  for (const url of plain) add(url, '直链');
  return [...result.entries()].map(([url, name]) => `${name}$${url}`).slice(0, 300);
}

function extractDirectMedia($, html, pageUrl) {
  const config = extractConfigMedia($, pageUrl) || extractJsonLdMedia($, pageUrl) || extractMacPlayerMedia(html, pageUrl);
  if (config) return config;
  const candidates = [];
  $('video[src],source[src]').each((_, el) => candidates.push($(el).attr('src')));
  $('iframe[src]').each((_, el) => candidates.push($(el).attr('src')));
  const text = String(html || '').replace(/\\\//g, '/');
  const matches = text.match(/(?:https?:)?\/\/[^\s"'<>]+?\.(?:m3u8|mp4)(?:\?[^\s"'<>]*)?|\/[^\s"'<>]+?\.(?:m3u8|mp4)(?:\?[^\s"'<>]*)?/gi) || [];
  candidates.push(...matches);
  for (const raw of candidates) {
    const url = absoluteUrl(raw, pageUrl);
    if (url && isMedia(url)) return url;
  }
  return '';
}

function extractEmbed($, html, pageUrl) {
  let embed = '';
  $('iframe[src]').each((_, el) => {
    if (embed) return;
    const url = absoluteUrl($(el).attr('src'), pageUrl);
    if (url && !/广告|ads?|banner|popunder/i.test(url)) embed = url;
  });
  if (embed) return embed;
  const text = String(html || '').replace(/\\\//g, '/');
  const match = text.match(/(?:https?:)?\/\/[^\s"'<>]+(?:\/embed\/|\/e\/|\/player\/)[^\s"'<>]*/i);
  return match ? absoluteUrl(match[0], pageUrl) : '';
}

function pathWithPage(url, page) {
  if (!page || page <= 1) return url;
  try {
    const u = new URL(url);
    if (u.searchParams.has('page')) {
      u.searchParams.set('page', String(page));
      return u.href;
    }
    if (/\/page\/\d+\/?$/i.test(u.pathname)) return u.href.replace(/\/page\/\d+\/?$/i, `/page/${page}/`);
    if (/-\d+\.html?$/i.test(u.pathname)) return u.href.replace(/-\d+(\.html?)$/i, `-${page}$1`);
    if (u.pathname.endsWith('/')) return `${u.href}page/${page}/`;
    return `${u.href}${u.href.includes('?') ? '&' : '?'}page=${page}`;
  } catch {
    return url;
  }
}

async function followPage(url, page, source) {
  let current = url;
  let last = null;
  for (let i = 1; i <= page; i += 1) {
    last = await fetchPage(current, source);
    if (!last.html) break;
    if (i < page) {
      const $ = load(last.html);
      const next = findNext($, last.url);
      if (!next) break;
      current = next;
    }
  }
  return last || { url: current, status: 0, html: '' };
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

function createGenericSpider(source) {
  const base = normalizeBase(source.base);
  const cfg = { ...source, base };

  async function init() {
    return {};
  }

  async function home() {
    const page = await fetchPage(base, cfg);
    const $ = load(page.html || '');
    const classes = extractClasses($, page.url || base, cfg);
    return { class: classes, filters: {}, list: [] };
  }

  async function category(reqIn) {
    const body = reqIn?.body || {};
    const page = Math.max(1, Number.parseInt(body.page, 10) || 1);
    const rawId = String(body.id || base).trim();
    const target = absoluteUrl(rawId, base) || base;
    const fetched = await followPage(target, page, cfg);
    const $ = load(fetched.html || '');
    const list = candidateItems($, fetched.url || target, cfg);
    const next = findNext($, fetched.url || target);
    const pagecount = pageCount($, fetched.url || target, page, !!next);
    return { page, pagecount, limit: 24, total: list.length, list };
  }

  async function detail(reqIn) {
    const body = reqIn?.body || {};
    const ids = Array.isArray(body.id) ? body.id : [body.id];
    const list = [];
    for (const value of ids.filter(Boolean)) {
      const id = absoluteUrl(value, base) || String(value);
      const fetched = await fetchPage(id, cfg);
      const $ = load(fetched.html || '');
      const playUrls = extractPlayLinks($, fetched.html || '', fetched.url || id);
      const fallback = `打开详情$${fetched.url || id}`;
      list.push({
        vod_id: id,
        vod_name: pickTitle($, id),
        vod_pic: pickPic($, fetched.url || id),
        vod_year: '',
        vod_area: '',
        vod_actor: '',
        vod_director: '',
        vod_content: pickDescription($),
        vod_remarks: '',
        vod_play_from: '默认',
        vod_play_url: (playUrls.length ? playUrls : [fallback]).join('#'),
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
    const $ = load(fetched.html || '');
    const direct = extractDirectMedia($, fetched.html || '', fetched.url || id);
    if (direct) return { parse: 0, url: direct, header: headersFor(fetched.url || id, cfg) };
    const dynamic = await resolveDynamicPlayback($, fetched.html || '', fetched.url || id, cfg);
    if (dynamic?.url) return { parse: 0, url: dynamic.url, header: { ...headersFor(fetched.url || id, cfg), ...(dynamic.header || {}) } };
    const embed = extractEmbed($, fetched.html || '', fetched.url || id);
    if (embed) {
      const embedded = await fetchPage(embed, cfg);
      const embedded$ = load(embedded.html || '');
      const embeddedDirect = extractDirectMedia(embedded$, embedded.html || '', embedded.url || embed);
      if (embeddedDirect) return { parse: 0, url: embeddedDirect, header: headersFor(embedded.url || embed, cfg) };
      const embeddedDynamic = await resolveDynamicPlayback(embedded$, embedded.html || '', embedded.url || embed, cfg);
      if (embeddedDynamic?.url) return { parse: 0, url: embeddedDynamic.url, header: { ...headersFor(embedded.url || embed, cfg), ...(embeddedDynamic.header || {}) } };
    }
    return { parse: 0, url: '', message: '未获取到可播放直链' };
  }

  async function search(reqIn) {
    const body = reqIn?.body || {};
    const wd = String(body.wd || '').trim();
    const page = Math.max(1, Number.parseInt(body.page, 10) || 1);
    if (!wd) return { page, pagecount: page, limit: 24, total: 0, list: [] };

    const candidates = searchCandidates(cfg, wd);
    for (const candidate of candidates) {
      const fetched = page > 1 ? await followPage(candidate, page, cfg) : await fetchPage(candidate, cfg);
      if (!fetched.html) continue;
      const $ = load(fetched.html);
      const list = candidateItems($, fetched.url || candidate, cfg);
      if (!meaningfulItems(list)) continue;
      const next = findNext($, fetched.url || candidate);
      return { page, pagecount: pageCount($, fetched.url || candidate, page, !!next), limit: 24, total: list.length, list };
    }
    return { page, pagecount: page, limit: 24, total: 0, list: [] };
  }

  async function check() {
    const result = await fetchPage(base, cfg);
    return result.status >= 200 && result.status < 500 && !!result.html;
  }

  return {
    meta: {
      key: cfg.key,
      name: cfg.name,
      type: 3,
      searchable: 1,
      quickSearch: 1,
      filterable: 1,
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
  "key": "cat_lamei",
  "name": "辣妹视频",
  "base": "https://www.wwwlameicom1.com/",
  "sourceFile": "辣妹小说.json",
  "detailPattern": "/(?:video|detail|drama)/",
  "searchPaths": [
    "/search?q={wd}"
  ],
  "fallbackClasses": [
    {
      "type_id": "https://www.wwwlameicom1.com/",
      "type_name": "全部"
    }
  ]
};

export default function createSpider() {
  return createGenericSpider(SOURCE);
}
