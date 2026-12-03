const SPIDER_PREFIX = '/spider';

export function createRouter(sources) {
  return async function router(fastify) {
    for (const spider of sources) {
      const path = `${SPIDER_PREFIX}/${spider.meta.key}/${spider.meta.type}`;
      await fastify.register(spider.api, { prefix: path });
      fastify.log.info({ path }, 'Register spider');
    }

    fastify.get('/check', async () => ({ run: !fastify.stop }));

    fastify.get('/config', async () => {
      const config = {
        video: { sites: [] },
        read: { sites: [] },
        comic: { sites: [] },
        music: { sites: [] },
        pan: { sites: [] },
        color: fastify.config?.color || [],
      };

      for (const spider of sources) {
        const meta = spider.meta;
        const site = {
          ...meta,
          api: `${SPIDER_PREFIX}/${meta.key}/${meta.type}`,
          key: `nodejs_${meta.key}`,
          searchable: Number(meta.searchable ?? 1),
          quickSearch: Number(meta.quickSearch ?? 1),
          filterable: Number(meta.filterable ?? 1),
        };
        if (meta.type < 10) config.video.sites.push(site);
        else if (meta.type < 20) config.read.sites.push(site);
        else if (meta.type < 30) config.comic.sites.push(site);
        else if (meta.type < 40) config.music.sites.push(site);
        else if (meta.type < 50) config.pan.sites.push(site);
        else config.video.sites.push(site);
      }

      return config;
    });
  };
}
