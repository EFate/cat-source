const item = {
  vod_id: 'legacy-1',
  vod_name: 'Legacy Fixture',
  vod_pic: '',
  vod_remarks: 'HD',
  vod_play_from: '默认',
  vod_play_url: '正片$https://example.com/legacy.m3u8',
};

export default function createSpider() {
  return {
    meta: { key: 'forge_legacy', name: 'Legacy Fixture', type: 3 },
    api(fastify) {
      fastify.post('/init', async () => ({}));
      fastify.post('/home', async () => ({ class: [], filters: {}, list: [item] }));
      fastify.post('/category', async (request) => ({
        page: Number(request.body.page ?? 1),
        pagecount: 1,
        limit: 20,
        total: 1,
        list: [item],
      }));
      fastify.post('/detail', async () => ({ list: [item] }));
      fastify.post('/play', async () => ({ parse: 0, url: 'https://example.com/legacy.m3u8' }));
      fastify.post('/search', async (request) => {
        const list = String(request.body.wd ?? '') ? [item] : [];
        return { page: 1, pagecount: 1, limit: 20, total: list.length, list };
      });
    },
    async check() {
      return true;
    },
  };
}
