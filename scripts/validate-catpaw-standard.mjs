import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, '..');
const configDir = path.join(root, 'config', 'sources');
const sourceDir = path.join(root, 'sources');
const emitJson = process.argv.includes('--json');
const showHelp = process.argv.includes('--help') || process.argv.includes('-h');
const requiredRoutes = ['/init', '/home', '/category', '/detail', '/play', '/search'];
const validRatings = new Set(['r18', 'general']);
const validGenres = new Set(['video', 'short-drama', 'anime']);
const allowedBareImports = new Set(['axios', 'cheerio', 'iconv-lite', 'url']);
const nodeBuiltins = new Set(['url', 'crypto', 'http', 'https', 'http2', 'stream', 'zlib', 'buffer', 'util']);
const templatePath = path.join(root, 'templates', 'catpaw-generic-spider.js');
const templateText = fs.readFileSync(templatePath, 'utf8');

if (showHelp) {
  console.log('Usage: node scripts/validate-catpaw-standard.mjs [--json]');
  console.log('Validates CatPaw video sources from config/sources and sources.');
  process.exit(0);
}

function relativeToRoot(filePath) {
  return path.relative(root, filePath).split(path.sep).join('/');
}

function createResult(configFile) {
  return {
    config: relativeToRoot(path.join(configDir, configFile)),
    source: relativeToRoot(path.join(sourceDir, `${path.basename(configFile, '.json')}.js`)),
    configFile,
    sourceFile: `${path.basename(configFile, '.json')}.js`,
    key: '',
    name: '',
    ok: false,
    checks: {
      config: false,
      contentRating: false,
      genres: false,
      sourceFile: false,
      generatedSourceSync: false,
      imports: false,
      defaultExport: false,
      factory: false,
      meta: false,
      routes: false,
      checkFunction: false,
      uniqueKey: false,
    },
    errors: [],
    warnings: [],
  };
}

function addError(result, code, message) {
  result.errors.push({ code, message });
}

function checkConfigFields(config, result) {
  if (typeof config.key !== 'string' || !/^[A-Za-z0-9_-]+$/.test(config.key)) {
    addError(result, 'CONFIG_KEY_INVALID', 'config.key 只能包含字母、数字、下划线和短横线');
  }
  if (typeof config.name !== 'string' || !config.name.trim()) {
    addError(result, 'CONFIG_NAME_INVALID', 'config.name 必须是非空字符串');
  }
  if (typeof config.base !== 'string' || !/^https?:\/\//i.test(config.base)) {
    addError(result, 'CONFIG_BASE_INVALID', 'config.base 必须是 http(s) URL');
  }
  if (validRatings.has(config.contentRating)) {
    result.checks.contentRating = true;
  } else {
    addError(result, 'CONFIG_CONTENT_RATING_INVALID', 'config.contentRating 必须是 r18 或 general');
  }

  if (Array.isArray(config.genres)
    && config.genres.length > 0
    && config.genres.every((genre) => validGenres.has(genre))) {
    result.checks.genres = true;
  } else {
    addError(result, 'CONFIG_GENRES_INVALID', `config.genres 只能包含 ${[...validGenres].join(', ')}`);
  }
}

function extractEmbeddedSource(sourceText) {
  const marker = 'const SOURCE = ';
  const markerIndex = sourceText.indexOf(marker);
  if (markerIndex < 0) {
    throw new Error('未找到 const SOURCE 定义');
  }

  const start = sourceText.indexOf('{', markerIndex + marker.length);
  if (start < 0) {
    throw new Error('const SOURCE 后没有 JSON 对象');
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < sourceText.length; index += 1) {
    const char = sourceText[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        const literal = sourceText.slice(start, index + 1);
        return JSON.parse(literal);
      }
    }
  }

  throw new Error('const SOURCE 对象未闭合');
}

function createFakeFastify(routes) {
  const record = (method, rawUrl, handler) => {
    const normalizedMethod = String(method || '').toUpperCase();
    const rawPath = String(rawUrl || '');
    const normalizedPath = rawPath && !rawPath.startsWith('/') ? `/${rawPath}` : rawPath;
    if (normalizedMethod && normalizedPath) {
      routes.set(`${normalizedMethod} ${normalizedPath}`, { method: normalizedMethod, path: normalizedPath, handler });
    }
  };

  const fakeFastify = {
    post(url, handler) {
      record('POST', url, handler);
      return fakeFastify;
    },
    get(url, handler) {
      record('GET', url, handler);
      return fakeFastify;
    },
    route(definition) {
      const methods = Array.isArray(definition?.method) ? definition.method : [definition?.method];
      for (const method of methods) {
        record(method, definition?.url || definition?.path, definition?.handler);
      }
      return fakeFastify;
    },
  };

  return fakeFastify;
}

function checkMeta(config, spider, result) {
  const meta = spider?.meta;
  if (!meta || typeof meta !== 'object') {
    addError(result, 'META_MISSING', '工厂返回值缺少 meta 对象');
    return false;
  }

  let valid = true;
  if (typeof meta.key !== 'string' || !/^[A-Za-z0-9_-]+$/.test(meta.key)) {
    addError(result, 'META_KEY_INVALID', 'meta.key 必须只包含字母、数字、下划线和短横线');
    valid = false;
  } else {
    result.key = meta.key.trim();
    if (meta.key !== config.key) {
      addError(result, 'META_KEY_CONFIG_MISMATCH', `meta.key (${meta.key}) 与 config.key (${config.key || ''}) 不一致`);
      valid = false;
    }
  }

  if (typeof meta.name !== 'string' || !meta.name.trim()) {
    addError(result, 'META_NAME_INVALID', 'meta.name 必须是非空字符串');
    valid = false;
  } else {
    result.name = meta.name.trim();
    if (meta.name !== config.name) {
      addError(result, 'META_NAME_CONFIG_MISMATCH', `meta.name (${meta.name}) 与 config.name (${config.name || ''}) 不一致`);
      valid = false;
    }
  }

  if (meta.type !== 3) {
    addError(result, 'META_TYPE_INVALID', `meta.type 必须为数字 3，当前为 ${JSON.stringify(meta.type)}`);
    valid = false;
  }

  return valid;
}

function checkImports(sourceText, result) {
  const imports = [...sourceText.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
  const invalid = imports.filter((specifier) => {
    if (specifier.startsWith('node:')) return !nodeBuiltins.has(specifier.slice(5));
    if (specifier.startsWith('.') || specifier.startsWith('/')) return true;
    return !allowedBareImports.has(specifier) && !nodeBuiltins.has(specifier);
  });
  if (/\brequire\s*\(/.test(sourceText)) {
    addError(result, 'SOURCE_REQUIRE_FORBIDDEN', '上传源不能使用 require()');
  }
  if (/\bimport\s*\(/.test(sourceText)) {
    addError(result, 'SOURCE_DYNAMIC_IMPORT_FORBIDDEN', '上传源不能使用动态 import()');
  }
  if (invalid.length > 0) {
    addError(result, 'SOURCE_IMPORT_NOT_ALLOWED', `存在白名单外依赖: ${[...new Set(invalid)].join(', ')}`);
  }
  result.checks.imports = invalid.length === 0 && !/\brequire\s*\(/.test(sourceText) && !/\bimport\s*\(/.test(sourceText);
}
async function validateSource(configFile, result, importSequence, keyOwners) {
  const configPath = path.join(configDir, configFile);
  const sourceName = `${path.basename(configFile, '.json')}.js`;
  const sourcePath = path.join(sourceDir, sourceName);
  let config;

  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    result.checks.config = true;
    result.key = typeof config.key === 'string' ? config.key : '';
    result.name = typeof config.name === 'string' ? config.name : '';
  } catch (error) {
    addError(result, 'CONFIG_READ_FAILED', `读取配置失败: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }

  checkConfigFields(config, result);

  if (!fs.existsSync(sourcePath)) {
    addError(result, 'SOURCE_MISSING', `缺少生成文件 ${relativeToRoot(sourcePath)}`);
    return;
  }
  result.checks.sourceFile = true;

  const sourceText = fs.readFileSync(sourcePath, 'utf8');
  try {
    const embeddedConfig = extractEmbeddedSource(sourceText);
    if (!isDeepStrictEqual(embeddedConfig, config)) {
      addError(result, 'SOURCE_CONFIG_OUT_OF_SYNC', '生成文件内嵌 SOURCE 与 config/sources 配置不一致');
    }
    const expectedSource = templateText.replace('__SOURCE_CONFIG__', JSON.stringify(config, null, 2));
    if (sourceText !== expectedSource) {
      addError(result, 'SOURCE_TEMPLATE_OUT_OF_SYNC', '生成文件与 templates/catpaw-generic-spider.js 不一致，请运行 sources:generate');
    } else {
      result.checks.generatedSourceSync = true;
    }
  } catch (error) {
    addError(result, 'SOURCE_CONFIG_PARSE_FAILED', `解析生成文件内嵌 SOURCE 失败: ${error instanceof Error ? error.message : String(error)}`);
  }
  checkImports(sourceText, result);

  let module;
  try {
    const moduleUrl = `${pathToFileURL(sourcePath).href}?catpaw-standard=${Date.now()}-${importSequence}`;
    module = await import(moduleUrl);
  } catch (error) {
    addError(result, 'SOURCE_IMPORT_FAILED', `动态 import 失败: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }

  if (typeof module.default !== 'function') {
    addError(result, 'DEFAULT_EXPORT_NOT_FUNCTION', '默认导出必须是函数');
    return;
  }
  result.checks.defaultExport = true;

  let spider;
  try {
    spider = await module.default();
  } catch (error) {
    addError(result, 'FACTORY_FAILED', `调用默认工厂失败: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }

  if (!spider || typeof spider !== 'object') {
    addError(result, 'FACTORY_RESULT_INVALID', '默认工厂必须返回 Spider 对象');
    return;
  }
  result.checks.factory = true;
  result.checks.meta = checkMeta(config, spider, result);
  if (spider.check !== undefined && typeof spider.check !== 'function') {
    addError(result, 'CHECK_NOT_FUNCTION', 'Spider.check 必须是函数');
  } else {
    result.checks.checkFunction = true;
  }

  if (typeof spider.api !== 'function') {
    addError(result, 'API_NOT_FUNCTION', 'Spider.api 必须是函数');
  } else {
    const routes = new Map();
    try {
      await spider.api(createFakeFastify(routes));
      const missingRoutes = requiredRoutes.filter((route) => !routes.has(`POST ${route}`));
      const invalidHandlers = requiredRoutes.filter((route) => {
        const entry = routes.get(`POST ${route}`);
        return entry && typeof entry.handler !== 'function';
      });

      if (missingRoutes.length > 0) {
        addError(result, 'POST_ROUTES_MISSING', `缺少必需 POST 路由: ${missingRoutes.join(', ')}`);
      }
      if (invalidHandlers.length > 0) {
        addError(result, 'POST_ROUTE_HANDLER_INVALID', `POST 路由处理器不是函数: ${invalidHandlers.join(', ')}`);
      }
      result.checks.routes = missingRoutes.length === 0 && invalidHandlers.length === 0;
    } catch (error) {
      addError(result, 'API_REGISTRATION_FAILED', `Spider.api 注册路由失败: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (result.key) {
    if (!keyOwners.has(result.key)) keyOwners.set(result.key, []);
    keyOwners.get(result.key).push(result);
  }
}

function finalizeUniqueKeys(keyOwners) {
  for (const [key, owners] of keyOwners) {
    if (owners.length === 1) {
      owners[0].checks.uniqueKey = true;
      continue;
    }

    const files = owners.map((owner) => owner.configFile).join(', ');
    for (const owner of owners) {
      addError(owner, 'META_KEY_DUPLICATE', `meta.key "${key}" 重复: ${files}`);
    }
  }
}

async function main() {
  const globalErrors = [];

  if (!fs.existsSync(configDir)) {
    globalErrors.push({ code: 'CONFIG_DIR_MISSING', message: `缺少目录 ${relativeToRoot(configDir)}` });
  }
  if (!fs.existsSync(sourceDir)) {
    globalErrors.push({ code: 'SOURCE_DIR_MISSING', message: `缺少目录 ${relativeToRoot(sourceDir)}` });
  }

  const configFiles = fs.existsSync(configDir)
    ? fs.readdirSync(configDir).filter((name) => name.endsWith('.json')).sort((left, right) => left.localeCompare(right))
    : [];
  const sourceFiles = fs.existsSync(sourceDir)
    ? fs.readdirSync(sourceDir).filter((name) => name.endsWith('.js')).sort((left, right) => left.localeCompare(right))
    : [];

  if (configFiles.length === 0) {
    globalErrors.push({ code: 'NO_CONFIGS', message: 'config/sources 中没有 JSON 配置' });
  }

  const configBases = new Set(configFiles.map((name) => path.basename(name, '.json')));
  for (const sourceFile of sourceFiles) {
    const base = path.basename(sourceFile, '.js');
    if (!configBases.has(base)) {
      globalErrors.push({ code: 'ORPHAN_SOURCE', message: `生成文件 sources/${sourceFile} 没有对应配置文件` });
    }
  }

  const results = configFiles.map(createResult);
  const keyOwners = new Map();
  for (let index = 0; index < configFiles.length; index += 1) {
    await validateSource(configFiles[index], results[index], index, keyOwners);
  }
  finalizeUniqueKeys(keyOwners);

  for (const result of results) {
    result.ok = result.errors.length === 0;
  }

  const passed = results.filter((result) => result.ok).length;
  const failed = results.length - passed;
  const report = {
    ok: failed === 0 && globalErrors.length === 0,
    summary: {
      configs: configFiles.length,
      sources: sourceFiles.length,
      passed,
      failed,
      globalErrors: globalErrors.length,
    },
    results,
    globalErrors,
  };

  if (emitJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const result of results) {
      const identity = [result.key, result.name].filter(Boolean).join(' / ');
      console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.config} -> ${result.source}${identity ? ` [${identity}]` : ''}`);
      for (const error of result.errors) {
        console.log(`  - [${error.code}] ${error.message}`);
      }
    }
    for (const error of globalErrors) {
      console.log(`GLOBAL [${error.code}] ${error.message}`);
    }
    console.log(`CatPaw standard: ${passed}/${results.length} passed; failed=${failed}; globalErrors=${globalErrors.length}`);
  }

  process.exitCode = report.ok ? 0 : 1;
}

main().catch((error) => {
  const message = error instanceof Error ? error.stack || error.message : String(error);
  if (emitJson) {
    console.log(JSON.stringify({ ok: false, fatalError: message }, null, 2));
  } else {
    console.error(`FATAL ${message}`);
  }
  process.exitCode = 1;
});