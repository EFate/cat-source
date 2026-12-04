# CatSource Forge / cat-source

> 给 CatVod / CatPaw / MiraPlay 提供视频源的 Node.js + TypeScript 运行与开发框架。
> 仓库同时保留 20 个可用 JS 源，并生成 CatPaw 的 `index.js.md5` 导入包。

## 一句话

**CatSource Forge = 协议层 + 运行时 + 校验器 + 打包器 + CLI。**

它不是“输入网址自动生成猫源”的 Agent，而是 Agent、开发者和 CI 可以调用的稳定底座：

```text
影视站点
   ↓  编写 / 生成 Spider
SourceDefinition（原生契约）或 CatPaw { meta, api }（兼容契约）
   ↓
CatSource Forge Loader → Runtime → CatPaw HTTP Adapter
   ↓
CatVod / CatPaw / MiraPlay
```

## 快速开始

```bash
npm install
npm run typecheck
npm test
npm run build
npm run build:catpaw

npm run forge -- doctor
npm run forge -- list
npm run forge -- validate
npm run forge -- serve --port 3006
```

服务启动后：

- `GET /health`：健康检查
- `GET /check`：CatPaw 兼容检查
- `GET /sources`：源清单与动作列表
- `GET /config`：CatPaw 站点配置
- `GET /manifest`：可部署源清单
- `POST /spider/:key/:type/:action`：标准 CatPaw Spider API
- `POST /invoke/:key/:action`：调试用统一调用接口

示例：

```bash
curl -X POST http://127.0.0.1:3006/spider/cat_51shipin/3/search \
  -H "Content-Type: application/json" \
  -d "{\"wd\":\"测试\"}"
```

## 设计目标

1. **协议优先**：核心只认识 `SourceDefinition`，不把 Fastify 或某个客户端写进领域层。
2. **兼容旧源**：现有 CatPaw `{ meta, api }` 源无需改写，通过 Legacy Adapter 自动收集路由。
3. **可验证**：元数据、标准动作、重复 key、加载失败都能在 CI 中提前发现。
4. **可打包**：生成 CatPaw 可导入的 `index.js.md5`、运行时 bundle、配置 MD5 和清单。
5. **可替换基础设施**：HTTP、缓存、请求去重和日志都可单独替换。
6. **轻量运行时**：HTTP 服务使用 Node 内置 `http`，核心不依赖 Web 框架。

## 目录结构

```text
cat-source/
├── src/
│   ├── domain/             # 契约、错误、验证、清单类型
│   ├── config/             # forge.config.json 与配置解析
│   ├── infrastructure/     # HTTP、缓存、日志、并发门
│   ├── runtime/            # Loader、Registry、Runtime
│   ├── adapters/           # CatPaw Legacy Adapter、Manifest Builder
│   ├── server/             # Node HTTP Adapter
│   ├── cli/                # doctor/list/validate/serve/build/run/init
│   └── index.ts            # 公共 API
├── config/sources/         # 20 个启用站点的源配置（单一事实源）
├── catpaw/                 # CatPaw 设备运行时（Fastify start/stop）
├── release/catpaw/         # index.js / index.config.js / .md5 发布产物
├── sources/                # 由模板和配置生成的 CatPaw JS 源
├── examples/demo/          # 原生 TypeScript 源示例
├── tests/                  # Node Test Runner 测试
├── docs/                   # 架构与写源文档
├── templates/source/       # 新源模板
├── scripts/                # 安全清理等仓库脚本
└── forge.config.json       # 本项目默认配置
```

## 原生源契约

```ts
import { defineSource } from 'cat-source-forge';

export default defineSource({
  meta: { key: 'my_source', name: '我的视频源', type: 3 },
  handlers: {
    async home() {
      return { class: [], filters: {}, list: [] };
    },
    async category({ body }, ctx) {
      // ctx.http / ctx.cache / ctx.logger / ctx.signal 可选使用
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

标准动作：`init`、`home`、`homeVod`、`category`、`detail`、`play`、`search`。
详细说明见 [docs/AUTHORING.md](docs/AUTHORING.md)。

## 兼容现有 CatPaw 源

现有 `sources/*.js` 保持原样：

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

Forge 会：

1. 默认导入工厂函数；
2. 提供兼容的 `post/get/route` 收集器；
3. 把 `/home` 等路由转换成内部 handlers；
4. 提供 `req.server.config`、内存 Db 和 `messageToDart` 兼容壳；
5. 接入统一超时、日志、缓存、请求去重和 HTTP 路由。

## CLI

```bash
npm run forge -- doctor
npm run forge -- list --json
npm run forge -- validate
npm run forge -- serve --port 3006
npm run forge -- build --out .local/forge-dist --public-base https://example.com/cat-source --api-base https://api.example.com
npm run forge -- run examples/demo/source.ts --action search --body '{"wd":"forge"}'
npm run forge -- init my-source
```

`--public-base` 描述源文件 URL 前缀；`--api-base` 描述 CatPaw 调用的 HTTP API 前缀。`build` 产物：

```text
.local/forge-dist/
├── manifest.json         # 源文件、动作、URL
├── catpaw.config.json    # CatPaw 站点配置
└── summary.json          # 构建摘要
```

## 参考架构图

![CatPawOpen 参考架构](docs/catpawopen-reference-architecture.svg)

## 与 CatPawOpen 的关系

参考 CatPawOpen 的“运行源、开发源、打包给播放器”三件事，但本项目把耦合拆开：

| CatPawOpen | CatSource Forge |
|---|---|
| Spider 直接注册 Fastify 路由 | 领域契约 `SourceDefinition` |
| 内置运行时与 vendored runtime 双轨 | 核心 Runtime + 可替换 HTTP Adapter |
| 源、配置、router 手工同步 | Loader 自动发现 + Validator + Manifest Builder |
| 构建脚本与配置分散 | 单一 CLI 覆盖检查、运行、构建 |
| 设备运行时依赖固定 vendor | 先保证本地/HTTP 运行，再扩展设备产物 |

更完整的比较和请求生命周期见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 订阅分层与导入地址

所有视频源都按 `contentRating` 和 `genres` 分类，构建出四套独立订阅包，不再把所有内容混在一个入口里：

| Profile | 内容边界 | 运行时入口 | 配置入口 |
|---|---|---|---|
| `all` | 全量兼容包 | `release/catpaw/index.js.md5` | `release/catpaw/index.config.js.md5` |
| `r18` | 成人内容 | `release/r18/index.js.md5` | `release/r18/index.config.js.md5` |
| `general` | 非 R18 内容 | `release/general/index.js.md5` | `release/general/index.config.js.md5` |
| `anime` | 正常动漫子集 | `release/anime/index.js.md5` | `release/anime/index.config.js.md5` |

当前客户端优先使用 `index.js.md5`；`.ref-git/CatPawOpen` 的配置入口是 `index.config.js.md5`，两套文件都会生成并单独校验。示例文件：

- `catvod-r18.example.json`
- `catvod-general.example.json`
- `catvod-anime.example.json`
- `catvod-config.example.json`（全量兼容）

R18 统一入口：

```text
https://raw.githubusercontent.com/EFate/cat-source/main/release/r18/index.js.md5
```

动漫入口：

```text
https://raw.githubusercontent.com/EFate/cat-source/main/release/anime/index.js.md5
```

## 视频封面标准

列表、分类、搜索和详情返回的每个视频项必须有真实站点封面 `vod_pic`。解析顺序为：meta/JSON-LD 封面、卡片图片/懒加载属性、背景图、详情页封面；无法提取真实封面的条目会被丢弃，不使用默认占位图。当前启用 20 个源（19 个独立站点）；标准结构与运行时契约 20/20 通过。最近一次真实封面审计中，18/20 个源完成列表、详情和图片魔数校验并通过；Madou、AVBebe 因出口超时未完成采样。

架构与订阅分层说明见 [架构图](docs/subscription-profiles-architecture.svg) 和 [订阅说明](docs/SUBSCRIPTIONS.md)。

## 本次新增成人视频源

已生成并接入：

| 源 | 类型 | 首页结果 |
|---|---|---|
| 悠子短剧 | AI 成人短剧 | 66 分类 / 75 条 |
| 57吃瓜 | 吃瓜 + AI 成人短剧 | 48 条 |
| v91porn | 91 系视频 | 61 条 |
| AVDB | 日本成人视频 | 50 条 |
| MissAV | 综合成人视频 | 77 条 |
| Taiav | 成人影片合集 | 63 条 |
| Madou | 麻豆传媒 | 20 条 |
| 野果短剧 | AI 成人短剧 | 80 分类 / 99 条 |
| 7猫短剧 | 魔改短剧 | 67 条 |
| 红果黄剧 | AI 成人短剧 | 30 条 |
| Rou | 成人短视频 / 剧集 | 126 条 |

候选站点审计报告在 `config/candidates-report.json`。无 DNS、超时、403、纯下载落地页或无可解析视频目录的站点没有加入猫源包。可用 `npm run audit:sites` 重新探测。

## 开发命令

```bash
npm run dev        # tsx watch + serve
npm run forge      # 直接运行 TypeScript CLI
npm run build        # 编译 TypeScript 框架到 dist/
npm run build:catpaw # 生成 CatPaw runtime、config 和 md5
npm run release      # sources:generate + build:catpaw
npm run sources:check # 检查 sources 是否与模板/配置一致
npm run audit:sites    # 重新探测候选站点
npm run typecheck    # 严格类型检查
npm test             # 编译测试并运行 Node Test Runner
npm start            # 运行已构建 CLI
```

## 当前状态

- Node.js `>=20`
- TypeScript 严格模式
- 17 个自动化测试覆盖缓存、并发去重、Legacy Adapter、Manifest、HTTP 路由与 MD5 发布产物
- 现有 20 个 `sources/*.js` 已通过标准校验
- CatPaw 导入地址为 `release/catpaw/index.js.md5`
- 未创建 Git commit，未推送
