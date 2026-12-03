import { defineSource } from 'cat-source-forge';

export default defineSource({
  meta: { key: 'my_source', name: '我的视频源', type: 3 },
  handlers: {
    async init() {
      return {};
    },
    async home() {
      return { class: [{ type_id: 'all', type_name: '全部' }], filters: {}, list: [] };
    },
    async category({ body }) {
      return { page: Number(body.page ?? 1), pagecount: 1, limit: 20, total: 0, list: [] };
    },
    async detail({ body }) {
      return { list: [{ vod_id: body.id, vod_name: '示例', vod_play_from: '默认', vod_play_url: '' }] };
    },
    async play({ body }) {
      return { parse: 0, url: String(body.id ?? '') };
    },
    async search() {
      return { page: 1, pagecount: 1, limit: 20, total: 0, list: [] };
    },
  },
});
