import type { ParsedArgs } from '../args.js';
import { getNumber, getString } from '../args.js';
import { assertProjectHealthy, createRuntime, loadProject } from '../project.js';
import { ForgeServer } from '../../server/http-server.js';

export async function serveCommand(args: ParsedArgs, cwd: string): Promise<void> {
  const project = await loadProject({
    cwd,
    sourcesDir: getString(args, 'sources'),
    configPath: getString(args, 'config'),
  });
  assertProjectHealthy(project);

  const runtime = createRuntime(project);
  const server = new ForgeServer(runtime, {
    host: getString(args, 'host') ?? project.config.host,
    port: getNumber(args, 'port') ?? project.config.port,
    publicBaseUrl: getString(args, 'public-base') ?? project.config.publicBaseUrl,
    rootDir: cwd,
    name: project.config.name,
    version: project.config.version,
  });
  const address = await server.listen();
  console.log(`CatSource Forge listening on ${address.url}`);
  console.log(`Config: ${address.url}/config`);
  console.log(`Sources: ${project.loaded.length}`);

  let closing = false;
  const shutdown = async () => {
    if (closing) {
      return;
    }
    closing = true;
    await server.close();
    await runtime.dispose();
  };

  process.once('SIGINT', () => {
    void shutdown().then(() => process.exit(0));
  });
  process.once('SIGTERM', () => {
    void shutdown().then(() => process.exit(0));
  });
}
