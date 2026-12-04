import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

type Json = Record<string, unknown>;
type RouteHandler = (request: { body?: Json }) => Promise<Json>;
type Spider = {
  meta: Json;
  api: (fastify: { post(path: string, handler: RouteHandler): void }) => Promise<void>;
  check: () => Promise<boolean>;
};

function listen(server: http.Server): Promise<string> {
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (typeof address === 'object' && address) resolve(`http://127.0.0.1:${address.port}`);
      else reject(new Error('missing server address'));
    });
  });
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

function html(request: http.IncomingMessage, response: http.ServerResponse, body: string, status = 200): void {
  response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(body);
}

async function loadFixtureSpider(base: string): Promise<Spider> {
  const template = fs.readFileSync(path.resolve('templates/catpaw-generic-spider.js'), 'utf8');
  const config = {
    key: 'fixture_cover',
    name: 'Fixture Cover',
    base: `${base}/`,
    detailPattern: '/detail/\\d+',
    searchPaths: ['/search?q={wd}'],
    pageSize: 2,
    homeLimit: 10,
    coverFromDetail: true,
    coverConcurrency: 2,
    contentRating: 'general',
    genres: ['video'],
  };
  const generatedPath = path.resolve('.test-dist', `cover-fixture-${Date.now()}.mjs`);
  fs.writeFileSync(generatedPath, template.replace('__SOURCE_CONFIG__', JSON.stringify(config)), 'utf8');
  const module = (await import(`${pathToFileURL(generatedPath).href}?t=${Date.now()}`)) as { default: () => Spider };
  return module.default();
}

test('generic spider keeps real covers, drops missing covers and honors detail scope', async () => {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url || '/', 'http://fixture');
    if (url.pathname === '/') {
      html(request, response, `<!doctype html><main>
        <article><a href="/detail/1"><img data-src="/covers/1.jpg" alt="视频一"></a><h2>视频一</h2></article>
        <article><a href="/detail/2"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" alt="视频二"></a><h2>视频二</h2></article>
        <article><a href="/detail/3"><h2>视频三</h2></a></article>
        <script type="application/json">{"title":"视频三","detail_route":"/detail/3","cover":{"url":"data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==","fallback_url":"/covers/3.jpg"}}</script>
      </main>`);
      return;
    }
    if (url.pathname === '/detail/1') {
      html(request, response, '<title>视频一</title><meta property="og:image" content="/covers/1.jpg"><video src="/media/1.m3u8"></video>');
      return;
    }
    if (url.pathname === '/detail/2') {
      html(request, response, '<title>视频二</title><main><p>没有封面，也没有播放地址</p></main>');
      return;
    }
    if (url.pathname === '/detail/3') {
      html(request, response, '<title>视频三</title><main><img src="/covers/3.jpg"><a href="/play/3">播放</a></main>');
      return;
    }
    if (url.pathname === '/play/3') {
      html(request, response, '<title>播放三</title><video src="/media/3.m3u8"></video>');
      return;
    }
    if (url.pathname === '/search') {
      const page = Number(url.searchParams.get('page') || '1');
      html(request, response, `<main><article><a href="/detail/${page}"><img data-src="/covers/${page}.jpg" alt="搜索${page}"></a></article></main>`);
      return;
    }
    if (url.pathname.startsWith('/covers/') || url.pathname.startsWith('/media/')) {
      response.writeHead(200, { 'Content-Type': 'image/jpeg' });
      response.end(Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43]));
      return;
    }
    html(request, response, '<title>404</title>', 404);
  });
  const base = await listen(server);
  try {
    const spider = await loadFixtureSpider(base);
    const routes = new Map<string, RouteHandler>();
    await spider.api({ post(route, handler) { routes.set(route, handler); } });
    const invoke = async (route: string, body: Json = {}) => {
      const handler = routes.get(route);
      assert.ok(handler, `route ${route} missing`);
      return handler({ body });
    };
    const home = await invoke('/home');
    assert.deepEqual((home.list as Json[]).map((item) => item.vod_pic), [`${base}/covers/1.jpg`, `${base}/covers/3.jpg`]);
    const detailMissing = await invoke('/detail', { id: `${base}/detail/2` });
    assert.deepEqual(detailMissing.list, []);
    const searchPage2 = await invoke('/search', { wd: '测试', page: 2 });
    assert.equal(searchPage2.page, 2);
    assert.equal((searchPage2.list as Json[])[0]?.vod_pic, `${base}/covers/2.jpg`);
    assert.equal(await spider.check(), true);
  } finally {
    await close(server);
  }
});