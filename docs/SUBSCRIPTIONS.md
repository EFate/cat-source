# CatSource 订阅包说明

CatSource 将源按内容边界拆成四套独立订阅。四套订阅共用同一套生成、校验、打包和运行时，但最终产物必须完全分开，不能互相借用 `index.js`、配置或 MD5。

## 1. Profile 定义

| Profile | 目录 | 内容边界 | 说明 |
| --- | --- | --- | --- |
| `all` | `release/catpaw/` | 全部已启用源 | 聚合包，包含 R18 与一般向内容，仅用于全量场景 |
| `r18` | `release/r18/` | `contentRating = r18` | R18 成人源统一入口，不再和一般向源混装 |
| `general` | `release/general/` | `contentRating = general` | 一般向内容入口，必须排除全部 R18 源 |
| `anime` | `release/anime/` | `contentRating = general` 且 `genres` 包含 `anime` | 一般向动漫子集，同时属于 `general`，不是 `all` 的动漫总表 |

`genres` 当前可包含 `video`、`short-drama`、`anime`。内容分级和类型来自源配置；打包前必须先完成分类，再决定源进入哪一套订阅。

## 2. 独立发布目录

每套 Profile 都必须独立生成以下文件：

```text
release/
├── catpaw/  # all profile
│   ├── index.js
│   ├── index.js.md5
│   ├── index.config.js
│   ├── index.config.js.md5
│   └── manifest.json
├── r18/
│   ├── index.js
│   ├── index.js.md5
│   ├── index.config.js
│   ├── index.config.js.md5
│   └── manifest.json
├── general/
│   ├── index.js
│   ├── index.js.md5
│   ├── index.config.js
│   ├── index.config.js.md5
│   └── manifest.json
└── anime/
    ├── index.js
    ├── index.js.md5
    ├── index.config.js
    ├── index.config.js.md5
    └── manifest.json
```

各文件职责：

- `index.js`：该 Profile 对应的 CatPaw 运行时 bundle，只包含该订阅选中的源。
- `index.js.md5`：`index.js` 原始字节的 MD5，是本项目当前客户端兼容的订阅入口。
- `index.config.js`：该 Profile 对应的站点配置。
- `index.config.js.md5`：`index.config.js` 原始字节的 MD5，是 `.ref-git/CatPawOpen` README 使用的配置入口。
- `manifest.json`：记录 Profile、版本、生成时间、源数量、入口 URL 和文件摘要等信息，便于校验与排查。

`index.js.md5` 与 `index.config.js.md5` 必须同时保留。前者用于当前 CatVod/CatPaw 兼容链路，后者用于 `.ref-git/CatPawOpen` 的配置导入链路；两者不是互相替代关系。客户端会按同目录约定继续读取对应的 `index.js` 和 `index.config.js`，因此每套 Profile 的五个文件必须放在同一目录中。

## 3. URL 模板

公共前缀：

```text
https://raw.githubusercontent.com/EFate/cat-source/main
```

Profile 运行时入口：

```text
https://raw.githubusercontent.com/EFate/cat-source/main/release/{profile}/index.js.md5
```

Profile 配置入口：

```text
https://raw.githubusercontent.com/EFate/cat-source/main/release/{profile}/index.config.js.md5
```

其中 `{profile}` 只能是：

- `all`
- `r18`
- `general`
- `anime`

四套订阅的具体地址：

| Profile | 当前客户端兼容入口 | CatPawOpen 配置入口 |
| --- | --- | --- |
| `all` | `https://raw.githubusercontent.com/EFate/cat-source/main/release/catpaw/index.js.md5` | `https://raw.githubusercontent.com/EFate/cat-source/main/release/catpaw/index.config.js.md5` |
| `r18` | `https://raw.githubusercontent.com/EFate/cat-source/main/release/r18/index.js.md5` | `https://raw.githubusercontent.com/EFate/cat-source/main/release/r18/index.config.js.md5` |
| `general` | `https://raw.githubusercontent.com/EFate/cat-source/main/release/general/index.js.md5` | `https://raw.githubusercontent.com/EFate/cat-source/main/release/general/index.config.js.md5` |
| `anime` | `https://raw.githubusercontent.com/EFate/cat-source/main/release/anime/index.js.md5` | `https://raw.githubusercontent.com/EFate/cat-source/main/release/anime/index.config.js.md5` |

不要导入裸 `index.js` 或裸 `index.config.js`，订阅字段必须指向对应的 `.md5` 文件。

## 4. 导入 JSON 示例

### 4.1 当前客户端兼容入口

以 `general` 为例：

```json
{
  "spider": "https://raw.githubusercontent.com/EFate/cat-source/main/release/general/index.js.md5"
}
```

R18 使用独立入口：

```json
{
  "spider": "https://raw.githubusercontent.com/EFate/cat-source/main/release/r18/index.js.md5"
}
```

动漫使用一般向动漫入口：

```json
{
  "spider": "https://raw.githubusercontent.com/EFate/cat-source/main/release/anime/index.js.md5"
}
```

全量聚合入口：

```json
{
  "spider": "https://raw.githubusercontent.com/EFate/cat-source/main/release/catpaw/index.js.md5"
}
```

### 4.2 CatPawOpen 配置入口

与 `.ref-git/CatPawOpen` README 对齐时，`spider` 指向 `index.config.js.md5`。以 `general` 为例：

```json
{
  "spider": "https://raw.githubusercontent.com/EFate/cat-source/main/release/general/index.config.js.md5"
}
```

R18 同样使用自己的配置入口：

```json
{
  "spider": "https://raw.githubusercontent.com/EFate/cat-source/main/release/r18/index.config.js.md5"
}
```

两种入口都要求同一 Profile 目录中的 `index.js`、`index.config.js` 及两份 MD5 同时存在。

## 5. 内容边界与不混源原则

1. **按源分级，不按页面或单条视频临时分级。** `contentRating` 和 `genres` 必须在源配置中明确声明，不能因为首页当前内容看起来正常就把 R18 源放进 `general`。
2. **`general` 不得出现任何 R18 源。** 只要源的 `contentRating = r18`，就必须从 `general` 和 `anime` 中排除。
3. **`anime` 是 `general` 的子集。** `anime` 只能收录 `contentRating = general` 且 `genres` 包含 `anime` 的源；R18 动漫只能进入 `r18` 和 `all`。
4. **`r18` 是默认订阅，`all` 只做全量聚合。** `all` 可以同时包含 R18 与一般向源，但不能作为一般向用户或动漫订阅的默认入口。
5. **四套 Profile 独立选源、独立 bundle、独立 MD5、独立 manifest。** 不能把 `general` 的配置复制到 `anime` 目录，也不能让 `anime` 在运行时回退到 `all` 或 `r18`。
6. **禁止用共享文件填充订阅。** 每套 Profile 的源清单在打包阶段固定，产物中不能出现属于其他 Profile 的源。
7. **分类不明确时默认不进入一般向订阅。** 无法确认内容分级或类型的新源先保持在待审核范围，不加入 `general` 或 `anime`。
8. **源配置变化后必须重新生成受影响的 Profile。** 内容分级、类型、站点地址或源文件任一变化，都要重新计算该 Profile 的 bundle 和两份 MD5。

## 6. 打包校验清单

每次发布前至少确认：

- 四个目录均存在，且每个目录都有五个必需文件。
- `index.js.md5` 与 `index.js` 的 MD5 一致。
- `index.config.js.md5` 与 `index.config.js` 的 MD5 一致。
- `general` 和 `anime` 中不存在 `contentRating = r18` 的源。
- `anime` 中的每个源同时满足 `contentRating = general` 和 `genres contains anime`。
- `all`、`r18`、`general`、`anime` 的 `manifest.json` 中 Profile 名称、源数量和入口 URL 与目录一致。
- 每套 Profile 都通过同一套 CatPaw 猫源标准校验，不能因为订阅不同而放松工厂函数、路由、返回结构、播放错误或封面要求。
