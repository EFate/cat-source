import { defineSource } from '../../src/index.js';

const DEMO = {
  vod_id: 'demo-1',
  vod_name: 'Forge Demo',
  vod_pic: 'https://example.com/demo.jpg',
  vod_remarks: 'HD',
  vod_content: 'A dependency-free demo source for CatSource Forge.',
  vod_play_from: '默认',
  vod_play_url: '正片$https://example.com/demo.m3u8',
};

export default defineSource({
  meta: {
    key: 'forge_demo',
    name: 'Forge Demo',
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
      return {
        class: [
          { type_id: 'demo', type_name: '演示分类' },
          { type_id: 'short', type_name: '短剧' },
        ],
        filters: {},
        list: [DEMO],
      };
    },
    async category({ body }) {
      const page = Math.max(1, Number(body.page ?? 1));
      return { page, pagecount: 1, limit: 20, total: 1, list: [DEMO] };
    },
    async detail({ body }) {
      return { list: [{ ...DEMO, vod_id: String(body.id ?? DEMO.vod_id) }] };
    },
    async play({ body }) {
      return { parse: 0, url: String(body.id ?? 'https://example.com/demo.m3u8') };
    },
    async search({ body }) {
      const keyword = String(body.wd ?? '').trim();
      const list = !keyword || DEMO.vod_name.toLowerCase().includes(keyword.toLowerCase()) ? [DEMO] : [];
      return { page: 1, pagecount: 1, limit: 20, total: list.length, list };
    },
  },
});
