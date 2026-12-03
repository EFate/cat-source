import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const configDir = path.join(root, 'config', 'sources');
const templatePath = path.join(root, 'templates', 'catpaw-generic-spider.js');
const template = fs.readFileSync(templatePath, 'utf8');
const outDir = path.join(root, '.local', 'smoke');
fs.mkdirSync(outDir, { recursive: true });
const only = process.argv.slice(2).filter((x) => !x.startsWith('-'));

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label + ' timeout')), ms)),
  ]);
}

async function loadSource(configFile) {
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  const file = path.join(outDir, config.key + '.js');
  fs.writeFileSync(file, template.replace('__SOURCE_CONFIG__', JSON.stringify(config, null, 2)), 'utf8');
  const mod = await import(pathToFileURL(file).href + '?smoke=' + Date.now());
  const spider = await mod.default();
  const routes = new Map();
  const fastify = {
    post(route, handler) { routes.set(route, handler); },
    get(route, handler) { routes.set(route, handler); },
    route(def) { routes.set(def.url || def.path, def.handler); },
  };
  await spider.api(fastify);
  return { config, spider, routes };
}

const results = [];
for (const name of fs.readdirSync(configDir).filter((x) => x.endsWith('.json')).sort()) {
  const key = path.basename(name, '.json');
  if (only.length && !only.some((x) => key === x || name === x)) continue;
  const configPath = path.join(configDir, name);
  const started = Date.now();
  const result = { key, name: '', ok: false, warnings: [], errors: [], ms: 0 };
  try {
    const { config, spider, routes } = await loadSource(configPath);
    result.name = config.name;
    const invoke = (route, body = {}) => withTimeout(routes.get(route)({ body }), 60000, route);
    const home = await invoke('/home');
    result.home = { classes: home.class?.length || 0, list: home.list?.length || 0 };
    let list = home.list || [];
    let categoryId = home.class?.[0]?.type_id || config.base;
    if (home.class?.length) {
      const category = await invoke('/category', { id: categoryId, page: 1 });
      result.category = { id: categoryId, page: category.page, pagecount: category.pagecount, list: category.list?.length || 0 };
      if (category.list?.length) list = category.list;
      else result.warnings.push('category empty');
    } else result.warnings.push('home has no classes');
    if (!list.length) throw new Error('no list item for detail');
    const first = list[0];
    const detail = await invoke('/detail', { id: first.vod_id });
    const vod = detail.list?.[0];
    result.detail = { list: detail.list?.length || 0, name: vod?.vod_name || '', playFrom: vod?.vod_play_from || '' };
    if (!vod) throw new Error('detail empty');
    const entries = String(vod.vod_play_url || '').split('#');
    const playId = entries[0]?.split('$')[1] || '';
    if (!playId) throw new Error('detail has no play id');
    const play = await invoke('/play', { flag: '默认', id: playId });
    result.play = { parse: play.parse, url: String(play.url || '').slice(0, 300), hasHeader: !!play.header };
    if (play.parse !== 0 && play.parse !== 1) result.warnings.push('play parse is not 0/1');
    if (!play.url) result.warnings.push('play url empty');
    const search = await invoke('/search', { wd: '熟女', page: 1 });
    result.search = { page: search.page, pagecount: search.pagecount, list: search.list?.length || 0 };
    if (!search.list?.length) result.warnings.push('search empty');
    result.ok = !!(result.home.list || result.category?.list) && !!result.detail.name && !!result.play.url;
  } catch (error) {
    result.errors.push(error instanceof Error ? error.message : String(error));
  }
  result.ms = Date.now() - started;
  results.push(result);
  console.log(JSON.stringify(result));
}
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(results, null, 2) + '\n', 'utf8');
const failed = results.filter((x) => !x.ok);
console.log(`smoke: ${results.length - failed.length}/${results.length} ok; failed=${failed.map((x) => x.key).join(',') || 'none'}`);
if (failed.length) process.exitCode = 1;
