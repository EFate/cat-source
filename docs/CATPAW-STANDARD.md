# CatPaw 猫源标准清单

> 适用范围：通过 `js.js` 上传或随 `index.js.md5` 分发的单文件 JavaScript 视频源。
>
> 权威来源：`.ref-git/CatPawOpen/nodejs/docs/js-spider.md`。
>
> 本项目落点：`templates/catpaw-generic-spider.js`、`sources/*.js`、`catpaw/router.js`、`scripts/validate-catpaw-standard.mjs`。
>
> 最后审计：2026-12-03。本文区分“CatPaw 协议硬约束”和“本项目发布门禁”。前者来自参考项目；后者用于保证生成物、封面和发布包一致。

## 0. 结论

- CatPaw 协议层已经明确：单文件 ESM、默认导出工厂函数、`meta.key/name/type=3`、六个 POST 路由、白名单依赖和固定返回结构。
- 本项目当前模板已经覆盖这些主契约，并加入了封面兜底、播放页判断和标准校验脚本。
- 当前工作树的**生成物没有达到发布门禁**：`npm run sources:check` 报告 39 个生成文件过期；标准校验为 0/39 通过；另有 5 个没有配置文件的孤儿 `sources/*.js`；发布清单仍是 31 个源，而当前 `config/sources` 有 39 个配置。
- 因而，后续发布前必须以 `config/sources/*.json` 为唯一事实源重新生成、校验、审计封面并重建 `release/catpaw`，不能直接把现有旧生成物当作最终合规产物。

## 1. 文件与导出契约

### 1.1 必须是 ESM 单文件

每个源文件必须以 `.js` 形式独立分发，并且只通过默认导出暴露一个工厂函数：

```js
export default function createSpider(name, config) {
  return {
    meta: {
      key: 'demo_key',
      name: '示例源',
      type: 3,
    },
    api: async (fastify) => {
      fastify.post('/init', init);
      fastify.post('/home', home);
      fastify.post('/category', category);
      fastify.post('/detail', detail);
      fastify.post('/play', play);
      fastify.post('/search', search);
    },
    check: async () => true,
  };
}
```

硬性要求：

- 必须有且只依赖默认导出的函数；函数名可以不同。
- 工厂可以同步返回对象，也可以返回 `Promise<对象>`。
- `api` 必须是函数，并负责注册当前 Spider 的相对路由。
- 不允许 `module.exports = ...`、`exports.default = ...`。
- 不允许只提供具名导出。
- 不允许把旧式 `export default { meta, api }` 作为新源格式。
- 不允许导入 `./helper.js` 之类的本地辅助文件；上传源应单文件化。

### 1.2 工厂参数只作兜底

`name` 和 `config` 由 `JSFactory` 传入。它们可以用于上传配置兜底，但真实站点逻辑不能依赖它们覆盖 `meta` 或站点解析规则。

## 2. `meta` 字段

| 字段 | 类型 | 要求 |
|---|---|---|
| `meta.key` | `string` | 非空、稳定、唯一；只允许字母、数字、下划线、短横线；必须与对应 `config.key` 一致 |
| `meta.name` | `string` | 非空，作为客户端显示名 |
| `meta.type` | `number` | 点播源必须严格为数字 `3`，不能是字符串 `"3"` |
| `meta.searchable` | `number` | 可选，项目统一使用 `1` 或 `0` |
| `meta.quickSearch` | `number` | 可选，项目统一使用 `1` 或 `0` |
| `meta.filterable` | `number` | 可选，项目统一使用 `1` 或 `0` |

项目约定：

- 生成源统一使用 `cat_` 前缀，例如 `cat_91short`。
- 同一 key 不得在启用源中重复。
- 修改 key 等于破坏客户端收藏、配置和历史记录，不能随意变更。

## 3. 六个必需 POST 路由

`api(fastify)` 必须注册以下六个相对路径，且处理器都必须是函数：

| 路由 | 请求体 | 返回结构 |
|---|---|---|
| `/init` | `req.body` 通常不用 | 通常 `{}` 或轻量初始化结果 |
| `/home` | `req.body` 通常不用 | `{ class, filters?, list? }` |
| `/category` | `{ id, page, filter?, filters?, extend?, ext? }` | `{ page, pagecount, limit, total, list }` |
| `/detail` | `{ id }`，允许单个 id 或 id 数组 | `{ list: [Vod] }` |
| `/play` | `{ flag, id }` | `{ parse, url, header? }` |
| `/search` | `{ wd, page, quick? }` | `{ page, pagecount, limit, total, list }` |

路由路径必须相对当前 Spider 前缀，例如只能写 `/home`，不能写 `/spider/demo_key/3/home`。

可选路由：

| 路由 | 用途 |
|---|---|
| `/homeVod` | 首页推荐列表，返回 `{ list }` |
| `/proxy/...` | 当前 Spider 私有图片、m3u8 或网盘代理 |
| 其它管理路由 | 确实需要时才添加，仍必须使用相对路径 |

## 4. 返回结构

### 4.1 `/init`

```json
{}
```

`/init` 只做必要初始化。不得在初始化阶段执行全站抓取。

### 4.2 `/home`

```json
{
  "class": [
    { "type_id": "movie", "type_name": "电影" }
  ],
  "filters": {},
  "list": []
}
```

要求：

- `class` 必须是数组；每个分类至少包含 `type_id` 和 `type_name`。
- `filters` 可选；若提供，建议按 `type_id` 分组。
- `list` 可选；若提供，列表项必须遵守 `Vod` 字段规则。
- `home` 返回的列表项也必须带非空 `vod_pic`。

### 4.3 `/category` 与 `/search`

```json
{
  "page": 1,
  "pagecount": 3,
  "limit": 24,
  "total": 72,
  "list": [
    {
      "vod_id": "https://example.com/detail/1",
      "vod_name": "示例视频",
      "vod_pic": "https://example.com/cover/1.jpg",
      "vod_remarks": "更新至第 3 集"
    }
  ]
}
```

要求：

- `page` 必须是正整数，缺省或非法值要归一化为 `1`。
- `pagecount` 必须是数字，不能小于当前页。
- `limit`、`total` 必须是数字。
- 空搜索也要返回完整结构，不能只返回 `[]` 或 `{ list: [] }`。
- 列表项至少包含 `vod_id`、`vod_name`、`vod_pic`、`vod_remarks`。
- `vod_pic` 必须非空，详见第 7 节。

### 4.4 `/detail`

```json
{
  "list": [
    {
      "vod_id": "https://example.com/detail/1",
      "vod_name": "示例视频",
      "vod_pic": "https://example.com/cover/1.jpg",
      "vod_remarks": "全 12 集",
      "vod_content": "简介",
      "vod_year": "2026",
      "vod_area": "中国大陆",
      "vod_actor": "演员",
      "vod_director": "导演",
      "vod_play_from": "默认",
      "vod_play_url": "正片$https://cdn.example.com/video.mp4"
    }
  ]
}
```

要求：

- 顶层必须是 `{ list: Vod[] }`。
- 详情项必须继承列表项字段，并补齐简介、年份、地区、演员、导演、线路和播放地址。
- 详情中的 `vod_pic` 同样必须非空。
- 只有真正有播放信息时，才允许把详情标记为可播放；不能把推荐区地址冒充详情播放地址。

### 4.5 `/play`

```json
{
  "parse": 0,
  "url": "https://cdn.example.com/video.mp4",
  "header": {
    "Referer": "https://example.com/",
    "User-Agent": "Mozilla/5.0 ..."
  }
}
```

要求：

- `parse` 只能是 `0` 或 `1`。
- `url` 必须是字符串。
- `header` 可选，但必须是键值字符串对象。
- 提取失败必须明确返回空地址和错误信息；不能伪装成可播放成功结果。

## 5. 依赖白名单

设备 bundle 不会提供任意第三方包或项目内部模块。静态 `import ... from '...'` 才会被 loader 改写；`require(...)` 和动态 `import(...)` 不能作为源依赖机制。

### 5.1 Node 内置模块

允许使用 Node 内置模块，例如：

```js
import { URL } from 'url';
import crypto from 'crypto';
import { Readable } from 'node:stream';
```

全局对象 `URL`、`URLSearchParams`、`Buffer` 可直接使用。

### 5.2 裸包名白名单

| 包名 | 常用写法 |
|---|---|
| `axios` | `import axios from 'axios';` |
| `cheerio` | `import { load } from 'cheerio';` |
| `crypto-js` | `import CryptoJS from 'crypto-js';` |
| `iconv-lite` | `import iconv from 'iconv-lite';` |
| `http2` | `import http2 from 'http2';` |
| `jpeg-js` | `import jpeg from 'jpeg-js';` |
| `qs` | `import qs from 'qs';` |
| `crypto` | `import crypto from 'crypto';` |

未列入白名单的包不得导入，包括 `qrcode`、`lru-cache`、`playwright` 等。

### 5.3 项目内部模块白名单

| 模块 | 允许写法 |
|---|---|
| `util/req.js` | `import req, { getSharedAgents } from '../../util/req.js';` |
| `util/htmlParser.js` | `import { jsoup, jsonpath, urljoin } from '../../util/htmlParser.js';` |
| `util/home-cache.js` | `import { getHomeCache, setHomeCache, buildHomeCacheKey, HOME_CACHE_TTL } from '../../util/home-cache.js';` |
| `util/pan.js` | `import { init, detail, play, proxy, getPanInfos } from '../../util/pan.js';` |
| `util/concurrency-limiter.js` | `import { withConcurrencyControl, withInflightDedup, buildRequestKey } from '../../util/concurrency-limiter.js';` |
| `util/misc.js` | `import { delay, jsonParse, stripHtmlTag, fixUrl, IOS_UA } from '../../util/misc.js';` |
| `util/lru-cache.js` | `import LRUCache from '../../util/lru-cache.js';` |
| `core/runtime-context.js` | `import { getPans, getPanName, getPanEnabled } from '../../core/runtime-context.js';` |

规则：

- 只允许静态导入。
- 不允许未列出项目模块。
- 不允许 `import './local-helper.js'` 这类本地副作用导入。
- 新增依赖必须先加入 `JS_IMPORT_REGISTRY` 并重新打包运行时。

## 6. 播放线路与分隔符

### 6.1 多线路

`vod_play_from` 用 `$$$` 分隔线路名；`vod_play_url` 同样用 `$$$` 分隔对应线路。

```text
vod_play_from: 默认$$$备用
vod_play_url: 正片$id-1#第2集$id-2$$$正片$id-3
```

硬性要求：

- 两边 `$$$` 分段数量必须一致。
- 不允许空的线路段。
- 线路顺序必须一一对应，不能把 A 线路名称配到 B 线路地址。

### 6.2 单线路多集

同一线路内用 `#` 分隔集数；每一项使用第一条 `$` 分隔“集名”和“播放 id”。

```text
正片$id-1#第2集$id-2#第3集$id-3
```

要求：

- 集名和播放 id 都不能为空。
- 不能使用空 `#` 段。
- 建议集名可读，播放 id 保持可逆或可直接定位播放页。

## 7. `parse` 语义

| 值 | 含义 | 使用条件 |
|---|---|---|
| `0` | `url` 是播放器可直接播放的地址 | 拿到 m3u8、mp4、可播放直链或可直连播放 API |
| `1` | 交给客户端嗅探或解析 | 只有确认客户端会嗅探/解析时才使用 |

硬性要求：

- 能拿到直链时必须返回 `parse: 0`。
- `parse: 1` 只表示“交给客户端处理”，不等于解析成功。
- 客户端不支持嗅探时，不能把 `parse: 1` 当作完成结果。
- 既没有直链也没有有效播放页时，应返回空地址和明确错误信息，不能返回虚假可播放 URL。

## 8. `check` 检查

### 8.1 源内 `check`

Spider 对象上的 `check` 是可选的主协议能力，但本项目生成源必须提供：

```js
async function check() {
  const response = await fetchPage(base, cfg);
  return response.status >= 200 && response.status < 400 && Boolean(response.html);
}
```

要求：

- 只做轻量探活，建议只请求首页或专用健康接口。
- 返回 `true`/`false`。
- 不得在 `check` 中抓取大量分类、详情或视频。
- 失败要收敛，不应把临时异常扩大成进程崩溃。
- `true` 应表示站点当前可用；把 `4xx` 当成功会掩盖失效站点。

### 8.2 服务路由

本项目运行时另外提供：

- `GET /check`：运行时存活检查，返回 `{ run: true }`。
- `GET /sources/:key/check`：执行指定源的 `check()`，返回 `{ ok, source }`。

这两个 HTTP 检查与源内 `check()` 是不同的层级：前者检查服务/源状态，后者检查站点可达性。

## 9. 封面 `vod_pic` 硬性规则

无论首页、分类、搜索还是详情，任何返回给客户端的 `Vod` 都必须满足：

- `vod_pic` 是字符串。
- `vod_pic` 非空。
- 优先返回真实海报或封面 URL。
- 优先使用绝对 `http`/`https` URL；相对地址必须在解析阶段转成绝对地址。
- 不允许 `data:`、空字符串、`null`、`undefined`。
- 真实封面完全提取失败时，才允许使用项目 `coverFallback` 或 `DEFAULT_COVER` 占位图。
- 占位图只能保证“有图可显示”，不能算真实封面抓取成功；封面审计应区分“非空”和“真实可访问”。

建议的验收链路：

```text
列表/搜索/首页 -> vod_pic 非空 -> 图片可请求 -> 详情 vod_pic 非空
```

## 10. 当前项目审计结果

以下结果是本次对工作树的静态/脚本审计快照，不代表已完成逐站点动态抓取。

| 检查项 | 结果 | 证据或说明 |
|---|---|---|
| 默认导出工厂 | 通过（44/44 个生成文件） | 均存在 `export default function createSpider()` |
| `meta.type=3` | 通过（44/44） | 生成文件均包含数字 `3` |
| 六个 POST 路由 | 通过（44/44） | 均注册 `/init`、`/home`、`/category`、`/detail`、`/play`、`/search` |
| `check` 能力 | 通过（44/44 有实现） | 但旧模板的 `<500` 判定偏宽，见下行 |
| `check` 语义 | 需修正 | 当前模板把 4xx 且有 HTML 的响应判为可用，建议收紧到 2xx/3xx |
| 依赖白名单 | 通过 | 生成源仅导入 `axios`、`cheerio`、`iconv-lite`、`url` |
| `meta.key` 唯一性 | 通过（44/44 唯一） | 44 个生成文件 key 无重复 |
| 返回结构 | 静态通过 | `home/category/detail/play/search` 外层结构符合参考契约 |
| 线路分隔符 | 静态通过 | 模板使用 `#` 组集数；单线路场景可合法输出 |
| `parse 0/1` | 模板通过、生成物待重建 | 当前模板已区分直链、嵌入页和失败；生成物仍可能与模板不同 |
| `vod_pic` 非空 | 模板通过、生成物失败 | 当前模板有 `DEFAULT_COVER` 兜底；现有生成源仍是旧版本，列表仍可产生空封面 |
| 配置与生成物同步 | 失败 | `npm run sources:check`：39 个文件过期 |
| 标准校验 | 失败 | `node scripts/validate-catpaw-standard.mjs`：0/39 通过 |
| 孤儿生成文件 | 失败（5 个） | `diyidm.js`、`huangqu.js`、`lamei.js`、`taiav.js`、`youai.js` 没有对应配置 |
| 发布包覆盖全部源 | 失败 | `release/catpaw/manifest.json` 仍为 31 个源，当前配置为 39 个 |

审计结论：

1. 参考项目要求的工厂、`meta`、六路由、依赖和数据结构，在当前模板设计上基本齐全。
2. 当前生成物和发布包是旧产物，不能据此宣称“所有视频源已经符合标准”。
3. 封面是当前最明确的阻断项：模板已加入非空兜底，但必须重新生成 `sources/*.js` 并重建发布包，才能让最终源获得同样的 `vod_pic` 保障。
4. `check()` 的 4xx 宽松判定应作为下一轮修复项，避免失效站点被误报为在线。

## 11. 发布前验收清单

- [ ] `config/sources/*.json` 与 `sources/*.js` 一一对应，无孤儿文件。
- [ ] `npm run sources:check` 无过期文件。
- [ ] `node scripts/validate-catpaw-standard.mjs` 全部通过。
- [ ] 每个源默认导出工厂函数，`meta.key` 与配置一致且唯一。
- [ ] 每个源 `meta.type === 3`。
- [ ] 每个源注册六个 POST 路由，处理器均为函数。
- [ ] 所有依赖均在白名单内，无 `require`、动态导入和本地 helper 导入。
- [ ] `home/category/detail/play/search` 返回结构符合本文。
- [ ] `vod_play_from` 与 `vod_play_url` 的 `$$$` 段数一致。
- [ ] 单线路多集使用 `#`，每集均为 `集名$播放id`。
- [ ] 直链返回 `parse: 0`，嗅探/解析链接才返回 `parse: 1`。
- [ ] 每个列表项和详情项 `vod_pic` 非空；真实封面优先，占位图兜底。
- [ ] `check()` 只做轻量探活，且不会把 4xx 误判为在线。
- [ ] `npm run build:catpaw` 后 `release/catpaw` 覆盖全部启用源。
- [ ] `index.js.md5` 与 `index.js`、`index.config.js.md5` 与 `index.config.js` 校验一致。
- [ ] 最终执行 `npm test`，并保留封面审计报告。

## 12. 不合格即阻断

出现以下任一情况，不应发布猫源包：

- 默认导出不是函数。
- 使用 CommonJS 或直接导出对象。
- `meta.type` 不是数字 `3`。
- 缺少六个必需 POST 路由中的任意一个。
- 导入白名单之外的包或项目模块。
- `category/search` 返回结构缺字段。
- `vod_play_from` 与 `vod_play_url` 分隔段不匹配。
- 把 `parse: 1` 当作已经解析成功。
- 任意列表项或详情项 `vod_pic` 为空。
- `sources:check` 或标准校验失败。
- 生成物存在孤儿文件，或发布包源数量与启用配置不一致。