export const HELP = `CatSource Forge

Usage:
  cat-source-forge <command> [options]

Commands:
  doctor                         Check runtime and source layout
  list                           Load and list discovered sources
  validate                       Validate source contracts
  serve                          Start the CatPaw-compatible HTTP runtime
  build                          Generate manifest and CatPaw config
  run <source-file>              Invoke one source action locally
  init [directory]                Scaffold a native source project

Common options:
  --sources <dir>                Override source directory
  --config <file>                Override forge.config.json
  --json                         JSON output for doctor/list/validate

Serve options:
  --host <host>                  Bind host
  --port <port>                  Bind port (0 = random)
  --public-base <url>            Public URL used in generated config

Build options:
  --out <dir>                    Output directory (default .local/forge-dist)
  --public-base <url>            Source file URL prefix
  --api-base <url>               CatPaw API base URL

Run options:
  --action <name>                Action name (default home)
  --body <json>                  JSON request body

Examples:
  npm run forge -- validate
  npm run forge -- serve --port 3006
  npm run forge -- run examples/demo/source.ts --action search --body '{"wd":"demo"}'
  npm run forge -- build --public-base https://example.com/cat-source
`;

