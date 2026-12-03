import axios from 'axios';
import fastify from 'fastify';
import { createRouter } from './router.js';

export function createCatPawRuntime(sources) {
  let server = null;

  async function start(config = {}) {
    const factory = typeof globalThis.catServerFactory === 'function' ? globalThis.catServerFactory : undefined;
    const options = {
      forceCloseConnections: true,
      logger: !!(process.env.NODE_ENV !== 'development'),
      maxParamLength: 10240,
    };
    if (factory) options.serverFactory = factory;

    server = fastify(options);
    server.messageToDart = async (data, inReq) => {
      try {
        if (!data.prefix) data.prefix = inReq?.server?.prefix || '';
        const port = typeof globalThis.catDartServerPort === 'function' ? globalThis.catDartServerPort() : 0;
        if (!port) return null;
        return (await axios.post(`http://127.0.0.1:${port}/msg`, data)).data;
      } catch {
        return null;
      }
    };
    server.address = function () {
      const result = this.server.address();
      if (result && typeof result === 'object') {
        result.url = `http://${result.address}:${result.port}`;
        result.dynamic = 'js2p://_WEB_';
      }
      return result;
    };
    server.addHook('onError', async (_request, _reply, error) => {
      console.error(error);
      if (!error.statusCode) error.statusCode = 500;
      return error;
    });
    server.stop = false;
    server.config = config || {};
    await server.register(createRouter(sources));
    await server.listen({ port: Number(process.env.DEV_HTTP_PORT) || 0, host: '127.0.0.1' });
    return server;
  }

  async function stop() {
    if (!server) return;
    server.stop = true;
    await server.close();
    server = null;
  }

  return { start, stop };
}
