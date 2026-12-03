# cat-source

面向 CatPawOpen / 猫源兼容运行时的真实视频源仓库。

每个视频源都是一个可独立导入的 JS Spider，固定默认导出：

```js
export default function createSpider() {
  return {
    meta: { key: '唯一key', name: '显示名', type: 3 },
    api: async (fastify) => { /* /init /home /category /detail /play /search */ },
  };
}
```

## 目录结构

```text
cat-source/
├── README.md
├── .gitignore
└── sources/
    ├── 51shipin.js
    ├── 91dongman.js
    ├── 91short_video.js
    └── ...
```

- `sources/`：唯一需要同步的真实视频源目录。
- `.local/`：本地归档、构建产物、ZIP、文档副本，全部不进入 Git。
- 隐藏文件夹（`.` 开头）统一不进入版本库。
- 不提交 `node_modules/`、构建目录、压缩包或临时文件。

## 直接 Raw 导入

把下面的地址替换为对应文件即可：

```text
https://raw.githubusercontent.com/EFate/cat-source/main/sources/51shipin.js
```

例如：

- `https://raw.githubusercontent.com/EFate/cat-source/main/sources/91dongman.js`
- `https://raw.githubusercontent.com/EFate/cat-source/main/sources/huangguo.js`
- `https://raw.githubusercontent.com/EFate/cat-source/main/sources/mrds.js`

## 视频源清单

| 显示名 | 文件 | Raw 导入地址 |
|---|---|---|
| 51视频网 | `sources/51shipin.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/51shipin.js` |
| 91动漫 | `sources/91dongman.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/91dongman.js` |
| 91短视频 | `sources/91short_video.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/91short_video.js` |
| 91热爆 | `sources/91rebao.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/91rebao.js` |
| 91short | `sources/91short.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/91short.js` |
| 橙果短剧 | `sources/chengguo.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/chengguo.js` |
| 第一动漫 | `sources/diyidm.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/diyidm.js` |
| 花都动漫 | `sources/huadu.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/huadu.js` |
| 黄果短剧 | `sources/huangguo.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/huangguo.js` |
| 黄区 | `sources/huangqu.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/huangqu.js` |
| 黄色仓库 | `sources/huangcang.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/huangcang.js` |
| 辣妹视频 | `sources/lamei.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/lamei.js` |
| 荔枝短剧 | `sources/lizhi.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/lizhi.js` |
| 每日大赛 | `sources/mrds.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/mrds.js` |
| 网果短剧 | `sources/wangguo.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/wangguo.js` |
| 优质粉嫩鲍 | `sources/youzhi_fennen.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/youzhi_fennen.js` |
| 尤爱视频 | `sources/youai.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/youai.js` |
| OmoFun动漫 | `sources/omofun.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/omofun.js` |
| Qinav | `sources/qinav.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/qinav.js` |
| xanimu | `sources/xanimu.js` | `https://raw.githubusercontent.com/EFate/cat-source/main/sources/xanimu.js` |

> `91短视频` 与 `91short` 指向同一站点 `91short.tv`，但保留两个独立 key 和两个可导入文件。

## 新增源规则

1. 只把真实源文件放到 `sources/`。
2. 文件名使用稳定、可读的 ASCII 短名，例如 `chengguo.js`。
3. `meta.key` 必须全仓库唯一。
4. 保持默认导出工厂函数，不在仓库中提交构建产物。
5. 临时测试、截图、ZIP、文档副本放到 `.local/`，不要放入 `sources/`。
