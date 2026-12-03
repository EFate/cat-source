# CatSource Forge 架构

## 1. 参考项目的核心结构

CatPawOpen 的 Node 运行时可以拆成三个平面：

```text
源码开发平面
  Spider 源模块 → router 静态注册 → Fastify 运行时

构建分发平面
  index.config.js + vendored douer runtime
        → esbuild
        → dist/index.js + dist/index.config.js + .md5
        → GitHub Actions 强推 dist 分支

设备运行时平面
  CatVod / MiraPlay
        → POST /spider/{key}/{type}/{action}
        → Fastify handler
        → 远端站点 / 网盘 API
        → Node JsonDB / Dart message bridge
```

它的主要优点：

- 源文件结构统一，六个标准动作清晰。
- 一个 `/config` 路由可以把所有站点交给客户端。
- 构建和部署链路完整，客户端可以直接从 GitHub 拉取。
- vendored runtime 固定上游版本，降低设备端不确定性。

它的主要耦合：

- Spider 直接依赖 Fastify 路由 API。
- 源注册、配置和 router 列表需要手工同步。
- 本地运行时与 vendored runtime 是两套维护面。
- 设备端能力通过 `req.server.*` 注入，领域契约不独立。

参考架构图：

- [docs/catpawopen-reference-architecture.svg](catpawopen-reference-architecture.svg)
- [交互版架构图](../.archify/architecture-catpawopen-reference-20261203-134136/catpawopen-architecture.html)
- [CatPaw MD5 发布流程 SVG](catpaw-md5-workflow-direct.svg)
- [交互版发布流程](../.archify/workflow-catpaw-md5-20261203-144515/catpaw-md5-workflow.html)

## 2. 本项目的分层

```text
┌──────────────────────────────────────────────────────────┐
│ Interfaces                                               │
│  CLI: doctor/list/validate/serve/build/run/init           │
│  HTTP: /health /config /manifest /spider /invoke          │
└──────────────────────────────┬───────────────────────────┘
                               │
┌──────────────────────────────▼───────────────────────────┐
│ Application                                              │
│  SourceRuntime                                           │
│  ├─ SourceRegistry                                       │
│  ├─ RequestGate（并发限制 + inflight 去重）               │
│  ├─ 超时 / 错误归一化 / 上下文构造                         │
│  └─ check / dispose 生命周期                              │
└──────────────────────────────┬───────────────────────────┘
                               │
┌──────────────────────────────▼───────────────────────────┐
│ Domain                                                   │
│  SourceDefinition { meta, handlers, check?, dispose? }    │
│  SourceRequest / SourceContext / Source handlers          │
│  Validation rules / Manifest types / ForgeError           │
└──────────────────────────────┬───────────────────────────┘
                               │
┌──────────────────────────────▼───────────────────────────┐
│ Infrastructure & Adapters                                │
│  HttpClient / MemoryCache / Logger / RequestGate          │
│  LegacyRouteTable + CatPaw Adapter                        │
│  Manifest Builder / CatPaw Config Builder                 │
└──────────────────────────────────────────────────────────┘
```

依赖方向始终从外向内。领域层不引用 Fastify、Node HTTP、CLI 或具体客户端。

## 3. 请求生命周期

```text
CatVod / MiraPlay
  │
  │ POST /spider/{key}/{type}/{action}
  ▼
ForgeServer
  │ 解析 URL、查询参数、Headers、JSON Body
  ▼
SourceRuntime.invoke(key, action, options)
  │
  ├─ SourceRegistry.require(key)
  ├─ 选择 definition.handlers[action]
  ├─ 构造 SourceRequest
  ├─ 构造 SourceContext
  │    ├─ config
  │    ├─ logger
  │    ├─ cache
  │    ├─ http
  │    └─ AbortSignal
  ├─ RequestGate 去重 / 并发限制
  ├─ 超时竞速
  └─ 错误归一化为 ForgeError
  ▼
Source handler
  │
  ├─ ctx.http 请求目标站点
  ├─ ctx.cache 缓存半静态结果
  ├─ ctx.logger 记录源级日志
  └─ 返回 CatPaw 兼容 JSON
  ▼
ForgeServer
  │ application/json
  ▼
客户端
```

`/invoke/:key/:action` 额外返回调用信封：

```json
{
  "ok": true,
  "source": "cat_51shipin",
  "action": "search",
  "durationMs": 123,
  "data": {}
}
```

标准 `/spider` 路由返回原始 Spider 数据，避免破坏客户端兼容性。

## 4. 两种源格式

### 4.1 原生格式

```ts
export default defineSource({
  meta: { key: 'demo', name: 'Demo', type: 3 },
  handlers: {
    async home() {},
    async category() {},
    async detail() {},
    async play() {},
    async search() {},
  },
});
```

优点：

- 不依赖 Web 框架。
- 可以直接类型检查。
- 可以复用 `ctx.http/cache/logger/signal`。
- 可以在 CLI、HTTP Server、测试和未来设备运行时之间复用。

### 4.2 CatPaw Legacy 格式

```js
export default function createSpider() {
  return {
    meta: { key: 'demo', name: 'Demo', type: 3 },
    api(fastify) {
      fastify.post('/home', home);
      fastify.post('/category', category);
      fastify.post('/detail', detail);
      fastify.post('/play', play);
      fastify.post('/search', search);
    },
  };
}
```

`LegacyRouteTable` 只实现兼容所需的最小表面：

- `post(path, handler)`
- `get(path, handler)`
- `route({ method, url, handler })`
- `addHook()` 空实现

旧源拿到的 `req.server`：

- `config`：Forge 配置的只读对象
- `db`：进程内兼容 Db，支持 `getObjectDefault/push/delete`
- `messageToDart`：返回 `null` 的兼容函数
- `prefix`：空字符串
- `stop`：`false`

这样现有源可以先运行，再逐步迁移到原生契约。

## 5. 为什么拆 Loader、Registry、Runtime

- **Loader** 只负责发现文件和归一化导出格式。
- **Registry** 只负责 key 唯一性、查找和生命周期。
- **Runtime** 只负责请求调度、上下文、超时和错误边界。
- **Server** 只负责协议转换。
- **CLI** 只负责参数和输出。

这种拆分让未来增加以下能力时不需要改源文件：

- GitHub Actions 批量校验
- 本地 VS Code/Codex 调试
- 静态 manifest 生成
- 多站点聚合搜索
- 远程源注册中心
- 设备端或 Cloudflare Worker 适配器

## 6. 扩展点

### 增加工具调用

在 `SourceContext` 中增加新的基础设施接口，例如：

```ts
interface SourceContext {
  readonly browser?: SourceBrowser;
  readonly storage?: SourceStorage;
}
```

不要在 `SourceDefinition` 里放全局单例。

### 增加新的输出协议

新增 `src/server/*` 适配器：

- OpenAPI JSON
- MCP Tool Server
- Cloudflare Worker fetch handler
- CatPaw bundle adapter

保持 `SourceRuntime.invoke()` 不变。

### 增加缓存策略

实现 `SourceCache`：

- 进程内 TTL（当前默认）
- Redis
- Cloudflare KV
- 文件缓存

把实现注入 `SourceRuntime`，源只使用 `ctx.cache`。

## 7. 构建输入拆分

- `publicBaseUrl` 只用于源文件与发布产物的 URL 前缀。
- `apiBaseUrl` 只用于自建 HTTP 服务的 CatPaw API 前缀。
- 源文件可以托管在 GitHub Raw，API 仍然指向自己的 VPS/服务。

## 8. CatPaw MD5 发布链路

CatPaw 外部导入地址按引擎约定应当是 `index.js.md5`，不是裸 `index.js`。构建链路如下：

```text
config/sources/*.json
        │
        ▼
scripts/generate-sources.mjs
        │ 通过 templates/catpaw-generic-spider.js 生成
        ▼
sources/*.js
        │
        ▼
scripts/build-catpaw.mjs
        │ 生成 .local/catpaw-build/entry.js
        │ esbuild bundle
        ▼
release/catpaw/
├── index.js              # 设备运行时（CJS）
├── index.js.md5          # CatPaw 导入地址
├── index.config.js       # 站点配置
├── index.config.js.md5
├── manifest.json
        │
        ▼
catvod-config.example.json
        │
        ▼
CatPaw / MiraPlay 外部导入
```

关键点：

- 客户端先读取 `index.js.md5`，去掉 `.md5` 后拉取同目录 `index.js`。
- 同时按同目录约定读取 `index.config.js` 和 `index.config.js.md5`。
- `catvod-config.example.json` 的 `spider` 字段直接使用 MD5 地址，避免把裸 JS 当成猫源导入地址。

## 9. 页面解析补全

通用 Spider 模板主要修正三类内容：

### 9.1 分类发现

- 识别 `category/channel/clipcat/clips/label/tag/topic/rank/game` 等路径。
- 不再只扫描首页导航；配置了 `categoryPages` 的站点会额外抓取频道页合并分类。
- 91短视频配置：

```json
"categoryPages": ["/clips/", "/channel/15/"]
```

因此首页能解析出短剧、短视频、排行、随心看，以及 AI 短视频、素人自拍、混剪合集等子分类。

### 9.2 推荐与展开内容

- `home` 同时返回分类和页面中的推荐列表。
- 列表扫描不再限制在单一主列表，会收集同一个页面中的多个推荐区。
- 过滤搜索标签、分页数字、导航、页脚和分类链接，避免重复卡片。

### 9.3 搜索翻页

- `pageCount` 不再在存在“下一页”时简单返回 `page + 1`，会同时读取数字页码。
- `followPage` 优先直接跳到目标页码；找不到时再沿“下一页”顺序抓取。
- 支持 `/find/page/N/wd/{wd}/` 一类非标准分页路径。

### 9.4 详情播放

- 详情页优先读取 JSON-LD `contentUrl`、`video/source` 或播放器直链。
- 短剧详情只返回当前剧集的播放地址，不再把推荐区 m3u8 误当成剧集列表。
- 只有没有直链时才回退到播放链接列表。

## 10. 当前边界

- 已有 31 个 JS 源由配置和统一模板生成。
- 91短视频已验证分类、首页推荐、短视频列表、搜索第 2 页和短视频直链。
- CatPaw 设备 bundle 已生成到 `release/catpaw/`，导入地址使用 `index.js.md5`。
- 其他站点仍使用通用启发式解析，站点改版时需要补充对应配置或专项解析器。
- 未实现远程源市场、账户系统或自动 AI 写源。
- `messageToDart` 与设备端持久化仍是兼容层，不等同于完整客户端运行时。
