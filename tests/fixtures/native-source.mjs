const item = {
  vod_id: 'native-1',
  vod_name: 'Native Fixture',
  vod_pic: '',
  vod_remarks: 'HD',
  vod_play_from: '默认',
  vod_play_url: '正片$https://example.com/native.m3u8',
};

export default {
  meta: { key: 'forge_native', name: 'Native Fixture', type: 3 },
  handlers: {
    async init() {
      return {};
    },
    async home() {
      return { class: [{ type_id: 'all', type_name: '全部' }], filters: {}, list: [item] };
    },
    async category({ body }) {
      return { page: Number(body.page ?? 1), pagecount: 1, limit: 20, total: 1, list: [item] };
    },
    async detail() {
      return { list: [item] };
    },
    async play() {
      return { parse: 0, url: 'https://example.com/native.m3u8' };
    },
    async search({ body }) {
      const list = String(body.wd ?? '') ? [item] : [];
      return { page: 1, pagecount: 1, limit: 20, total: list.length, list };
    },
  },
};
