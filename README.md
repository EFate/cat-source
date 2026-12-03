# cat-source

CatPawOpen / 猫源兼容的综合视频订阅仓库。

## 综合订阅链接

只导入这一条链接即可：

```text
https://raw.githubusercontent.com/EFate/cat-source/main/sources/subscription.json
```

`subscription.json` 是一个聚合订阅文件，内部包含：

- `customSpiders.enabled: true`
- `customSpiders.urls`：20 个真实 JS 源地址
- `urls`：同样的 20 个源地址，兼容只读取 `urls` 的客户端
- `sources`：带 `key`、`name`、`type`、`raw URL` 的源清单

其中 `91短视频` 和 `91short` 都指向 `91short.tv`，但保留两个独立 key，因此文件数为 20、独立站点数为 19。

## 目录结构

```text
cat-source/
├── README.md
├── .gitignore
└── sources/
    ├── subscription.json
    ├── 51shipin.js
    ├── 91dongman.js
    ├── 91short_video.js
    ├── 91short.js
    └── ...
```

- `sources/subscription.json`：综合订阅入口。
- `sources/*.js`：被综合订阅引用的真实视频源。
- `.local/`：本地归档、构建产物、ZIP、文档副本，全部不进入 Git。
- 所有 `.` 开头的文件夹均忽略。

## 其他导入方式

如果客户端支持单源导入，可直接使用：

```text
https://raw.githubusercontent.com/EFate/cat-source/main/sources/51shipin.js
https://raw.githubusercontent.com/EFate/cat-source/main/sources/91dongman.js
https://raw.githubusercontent.com/EFate/cat-source/main/sources/chengguo.js
```

## 源文件规范

每个 `sources/*.js` 均只默认导出工厂函数：

```js
export default function createSpider() {
  return {
    meta: { key: '唯一key', name: '显示名', type: 3 },
    api: async (fastify) => {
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

新增或更新视频源时，同时更新 `sources/subscription.json` 的 `sources`、`urls` 和 `customSpiders.urls` 三处清单。
