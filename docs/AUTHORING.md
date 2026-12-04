# 写源指南

## 1. 原生源最小结构

```ts
import { defineSource } from 'cat-source-forge';

export default defineSource({
  meta: {
    key: 'my_source',
    name: '我的视频源',
    type: 3,
    searchable: 1,
    quickSearch: 1,
    filterable: 1,
  },
  handlers: {
    async init() {
      return {};
    },
    async home() {
      return { class: [], filters: {}, list: [] };
    },
    async category({ body }) {
      return { page: Number(body.page ?? 1), pagecount: 1, limit: 20, total: 0, list: [] };
    },
    async detail({ body }) {
      return { list: [] };
    },
    async play({ body }) {
      return { parse: 0, url: String(body.id ?? '') };
    },
    async search({ body }) {
      return { page: 1, pagecount: 1, limit: 20, total: 0, list: [] };
    },
  },
});
```

## 2. 标准动作

| 动作 | 输入 | 输出 |
|---|---|---|
| `init` | `{}` | `{}` 或初始化结果 |
| `home` | `{}` | `{ class, filters?, list? }` |
| `homeVod` | `{}` | `{ list }` |
| `category` | `{ id, page, filters? }` | `{ page, pagecount, limit, total, list }` |
| `detail` | `{ id }` | `{ list: Vod[] }` |
| `play` | `{ flag, id }` | `{ parse, url, header? }` |
| `search` | `{ wd, page, quick? }` | `{ page, pagecount, limit, total, list }` |

`home`、`category`、`detail`、`play`、`search` 是校验器当前要求的五个标准动作。`init` 缺失只会产生 warning。

## 3. Handler 签名

```ts
async function handler(request, context) {
  const { body, query, headers, params } = request;
  const { meta, config, logger, cache, http, signal } = context;
  return {};
}
```

### request

- `body`: JSON object，已归一化为 `{}` 或对象。
- `query`: URL 查询参数。
- `headers`: 请求头。
- `params`: 路径参数。

### context

- `meta`: 当前源元数据。
- `config`: `forge.config.json` 加环境变量后的只读配置。
- `logger`: 源级 logger。
- `cache`: TTL 缓存接口。
- `http`: 带超时、重试和 JSON 解析的 HTTP 客户端。
- `signal`: 当前调用超时信号。

## 4. 使用 HTTP 与缓存

```ts
async function search({ body }, ctx) {
  const wd = String(body.wd ?? '').trim();
  const page = Math.max(1, Number(body.page ?? 1));
  const key = `search:${wd}:${page}`;
  const cached = ctx.cache.get(key);
  if (cached) {
    return cached;
  }

  const html = await ctx.http.getText(`https://example.com/search?q=${encodeURIComponent(wd)}&page=${page}`, {
    signal: ctx.signal,
  });
  const result = {
    page,
    pagecount: 1,
    limit: 20,
    total: 0,
    list: [],
    // 在这里解析 html
  };
  ctx.cache.set(key, result, 30_000);
  return result;
}
```

## 5. 列表与详情字段

列表项常用：

```ts
{
  vod_id: 'id',
  vod_name: '名称',
  vod_pic: 'https://...',
  vod_remarks: 'HD',
}
```

详情项常用：

```ts
{
  ...listItem,
  vod_year: '2026',
  vod_area: '中国大陆',
  vod_actor: '演员',
  vod_director: '导演',
  vod_content: '简介',
  vod_play_from: '默认$$$备用',
  vod_play_url: '正片$id1#第2集$id2$$$正片$id3',
}
```

- 多线路：`vod_play_from` 与 `vod_play_url` 都用 `$$$` 分隔。
- 单线路多集：`vod_play_url` 内部用 `#` 分隔。
- 每集格式：`集名$播放 id`。
- `/play` 返回 `parse: 0` 表示直链；返回 `parse: 1` 表示交给客户端解析/嗅探。

## 6. Legacy 源

现有 CatPaw 源可以直接放在 `sources/`：

```js
export default function createSpider() {
  return {
    meta: { key: 'demo', name: 'Demo', type: 3 },
    api(fastify) {
      fastify.post('/init', init);
      fastify.post('/home', home);
      fastify.post('/category', category);
      fastify.post('/detail', detail);
      fastify.post('/play', play);
      fastify.post('/search', search);
    },
  };
}
```

框架会为旧源创建：

- 兼容的 `post/get/route` 路由收集器
- `req.server.config`
- `req.server.db`
- `req.server.messageToDart`
- 统一的超时和错误处理

建议新源优先使用原生 `handlers`；Legacy 源用于兼容已有代码。

## 7. 批量源的配置与生成

现在的 20 个通用源不再手工维护整份 JS。每个站点在 `config/sources/<name>.json` 中维护：

```json
{
  "key": "cat_91short_video",
  "name": "91短视频",
  "base": "https://91short.tv/",
  "sourceFile": "91短视频-视频源.json",
  "detailPattern": "(?:/detail/|/watchclip/)\\d+/?$",
  "searchPaths": ["/find/wd/{wd}/"],
  "categoryPages": ["/clips/", "/channel/15/"]
}
```

然后运行：

```bash
npm run sources:generate
npm run sources:check
```

`scripts/generate-sources.mjs` 会把配置注入 `templates/catpaw-generic-spider.js`，生成 `sources/*.js`。这样修复分类、翻页、详情播放等通用逻辑时，只改模板，再统一生成 20 个单文件源。

可选配置：

- `categoryPages`：额外抓取分类页，合并侧栏/频道/子分类。
- `detailPattern`：详情链接正则。
- `searchPaths`：搜索 URL 模板。
- `fallbackClasses`：分类发现失败时的兜底分类。

## 8. 校验与调试

```bash
npm run forge -- validate
npm run forge -- list
npm run sources:check
npm run forge -- run examples/demo/source.ts --action search --body '{"wd":"forge"}'
npm run forge -- serve --port 3006
```

校验器会检查：

- `meta.key` 只能包含字母、数字、下划线、短横线。
- `meta.name` 与 `meta.type` 必填。
- 至少有一个 handler。
- 标准动作是否齐全。
- 加载失败与重复 key。

## 8. 推荐目录

```text
my-source/
├── source.ts
├── forge.config.json
├── README.md
└── fixtures/
    ├── home.html
    └── search.json
```

复杂源可以拆成：

```text
src/
├── source.ts        # 只负责注册 handlers
├── client.ts        # 站点 HTTP / 签名 / Cookie
├── parser.ts        # HTML / JSON 解析
├── mapper.ts        # 响应字段归一化
└── types.ts         # 站点私有类型
```
