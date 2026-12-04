import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_RELATIVE_PATH = path.join('config', 'profiles.json');
const SUPPORTED_OPERATORS = new Set(['eq', 'neq', 'in', 'contains', 'exists']);

let activeProfileSet;

function fail(message) {
  throw new Error(`[profiles] ${message}`);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) {
    return value;
  }

  for (const child of Object.values(value)) {
    deepFreeze(child);
  }

  return Object.freeze(value);
}

function normalizeCondition(condition, location) {
  if (!isPlainObject(condition)) {
    fail(`${location} 必须是对象`);
  }

  const combinatorKeys = ['all', 'any', 'none'].filter((key) => key in condition);
  const hasLeafFields = 'field' in condition || 'op' in condition || 'value' in condition;

  if (combinatorKeys.length > 0) {
    const unknownKeys = Object.keys(condition).filter(
      (key) => !['all', 'any', 'none'].includes(key),
    );
    if (unknownKeys.length > 0) {
      fail(`${location} 包含未知条件字段: ${unknownKeys.join(', ')}`);
    }

    const normalized = {};
    for (const key of combinatorKeys) {
      if (!Array.isArray(condition[key])) {
        fail(`${location}.${key} 必须是条件数组`);
      }
      normalized[key] = condition[key].map((child, index) =>
        normalizeCondition(child, `${location}.${key}[${index}]`),
      );
    }
    return normalized;
  }

  if (!hasLeafFields) {
    if (Object.keys(condition).length === 0) {
      return {};
    }
    fail(`${location} 必须包含 field/op/value 或 all/any/none`);
  }

  const allowedKeys = new Set(['field', 'op', 'value']);
  const unknownKeys = Object.keys(condition).filter((key) => !allowedKeys.has(key));
  if (unknownKeys.length > 0) {
    fail(`${location} 包含未知条件字段: ${unknownKeys.join(', ')}`);
  }

  if (typeof condition.field !== 'string' || condition.field.trim() === '') {
    fail(`${location}.field 必须是非空字符串`);
  }
  if (typeof condition.op !== 'string' || !SUPPORTED_OPERATORS.has(condition.op)) {
    fail(`${location}.op 必须是 ${[...SUPPORTED_OPERATORS].join(', ')} 之一`);
  }

  if (condition.op === 'exists') {
    return { field: condition.field, op: condition.op };
  }
  if (!('value' in condition)) {
    fail(`${location}.value 是 ${condition.op} 操作符的必需字段`);
  }
  if (condition.op === 'in' && !Array.isArray(condition.value)) {
    fail(`${location}.value 在 in 操作符下必须是数组`);
  }

  return {
    field: condition.field,
    op: condition.op,
    value: condition.value,
  };
}

function normalizeSlug(value, location) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]*$/i.test(value)) {
    fail(`${location} 必须只包含字母、数字和短横线`);
  }
  return value;
}

function normalizeProfile(profile, name, location) {
  if (!isPlainObject(profile)) {
    fail(`${location} 必须是对象`);
  }

  const allowedKeys = new Set(['label', 'description', 'match', 'outputDir', 'contentBoundary', 'legacy']);
  const unknownKeys = Object.keys(profile).filter((key) => !allowedKeys.has(key));
  if (unknownKeys.length > 0) {
    fail(`${location} 包含未知字段: ${unknownKeys.join(', ')}`);
  }
  if (profile.label !== undefined && typeof profile.label !== 'string') {
    fail(`${location}.label 必须是字符串`);
  }
  if (profile.description !== undefined && typeof profile.description !== 'string') {
    fail(`${location}.description 必须是字符串`);
  }
  if (profile.contentBoundary !== undefined && typeof profile.contentBoundary !== 'string') {
    fail(`${location}.contentBoundary 必须是字符串`);
  }
  if (profile.legacy !== undefined && typeof profile.legacy !== 'boolean') {
    fail(`${location}.legacy 必须是布尔值`);
  }

  return {
    ...profile,
    key: name,
    label: profile.label ?? name,
    description: profile.description ?? '',
    outputDir: normalizeSlug(profile.outputDir ?? name, `${location}.outputDir`),
    contentBoundary: profile.contentBoundary ?? '',
    legacy: profile.legacy === true,
    match: normalizeCondition(profile.match ?? {}, `${location}.match`),
  };
}

function normalizeProfileSet(document, sourcePath) {
  if (!isPlainObject(document)) {
    fail(`${sourcePath} 根节点必须是对象`);
  }

  const allowedKeys = new Set(['version', 'defaultProfile', 'profiles']);
  const unknownKeys = Object.keys(document).filter((key) => !allowedKeys.has(key));
  if (unknownKeys.length > 0) {
    fail(`${sourcePath} 包含未知字段: ${unknownKeys.join(', ')}`);
  }
  if (!Number.isInteger(document.version) || document.version < 1) {
    fail(`${sourcePath}.version 必须是正整数`);
  }
  if (!isPlainObject(document.profiles)) {
    fail(`${sourcePath}.profiles 必须是对象`);
  }

  const profileEntries = Object.entries(document.profiles);
  if (profileEntries.length === 0) {
    fail(`${sourcePath}.profiles 至少需要一个订阅`);
  }

  const profiles = {};
  const outputDirs = new Map();
  for (const [name, profile] of profileEntries) {
    if (name.trim() === '') {
      fail(`${sourcePath} 存在空订阅名称`);
    }
    normalizeSlug(name, `${sourcePath}.profiles 的订阅名`);
    const normalized = normalizeProfile(profile, name, `${sourcePath}.profiles.${name}`);
    if (outputDirs.has(normalized.outputDir)) {
      fail(`${sourcePath} 的订阅目录 ${normalized.outputDir} 重复: ${outputDirs.get(normalized.outputDir)} / ${name}`);
    }
    outputDirs.set(normalized.outputDir, name);
    profiles[name] = normalized;
  }

  const defaultProfile = document.defaultProfile;
  if (typeof defaultProfile !== 'string' || !(defaultProfile in profiles)) {
    fail(`${sourcePath}.defaultProfile 必须引用已存在的订阅`);
  }
  if (profiles[defaultProfile].legacy) {
    fail(`${sourcePath}.defaultProfile 不能指向兼容订阅 ${defaultProfile}`);
  }

  return deepFreeze({
    version: document.version,
    defaultProfile,
    profiles,
  });
}

function readPath(value, fieldPath) {
  return fieldPath.split('.').reduce((current, part) => {
    if (current === null || current === undefined) {
      return undefined;
    }
    return current[part];
  }, value);
}

function evaluateCondition(site, condition) {
  const hasCombinator = 'all' in condition || 'any' in condition || 'none' in condition;

  if (hasCombinator) {
    if (condition.all && !condition.all.every((child) => evaluateCondition(site, child))) {
      return false;
    }
    if (condition.any && condition.any.length > 0) {
      if (!condition.any.some((child) => evaluateCondition(site, child))) {
        return false;
      }
    }
    if (condition.none && condition.none.some((child) => evaluateCondition(site, child))) {
      return false;
    }
    return true;
  }

  if (!('field' in condition)) {
    return true;
  }

  const actual = readPath(site, condition.field);
  switch (condition.op) {
    case 'eq':
      return actual === condition.value;
    case 'neq':
      return actual !== condition.value;
    case 'in':
      return condition.value.includes(actual);
    case 'contains':
      if (Array.isArray(actual)) {
        return actual.includes(condition.value);
      }
      if (actual instanceof Set) {
        return actual.has(condition.value);
      }
      if (typeof actual === 'string') {
        return actual.includes(condition.value);
      }
      return false;
    case 'exists':
      return actual !== undefined && actual !== null;
    default:
      return false;
  }
}

function resolveProfile(profile) {
  if (profile === undefined || profile === null || profile === '') {
    if (!activeProfileSet) {
      loadProfiles(MODULE_ROOT);
    }
    return activeProfileSet.profiles[activeProfileSet.defaultProfile];
  }

  if (typeof profile === 'string') {
    if (!activeProfileSet) {
      loadProfiles(MODULE_ROOT);
    }
    const resolved = activeProfileSet.profiles[profile];
    if (!resolved) {
      fail(`未知订阅: ${profile}`);
    }
    return resolved;
  }

  if (isPlainObject(profile) && isPlainObject(profile.match)) {
    return profile;
  }

  fail('profile 必须是订阅名称，或 loadProfiles(root) 返回的订阅对象');
}

/**
 * 从指定项目根目录读取并校验 config/profiles.json。
 *
 * @param {string} [root] 项目根目录，默认为本模块上一级目录
 * @returns {{ version: number, defaultProfile: string, profiles: Record<string, object> }}
 */
export function loadProfiles(root = MODULE_ROOT) {
  if (typeof root !== 'string' || root.trim() === '') {
    fail('root 必须是非空字符串');
  }

  const sourcePath = path.join(path.resolve(root), CONFIG_RELATIVE_PATH);
  let document;
  try {
    document = JSON.parse(fs.readFileSync(sourcePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    fail(`读取 ${sourcePath} 失败: ${error instanceof Error ? error.message : String(error)}`);
  }

  activeProfileSet = normalizeProfileSet(document, sourcePath);
  return activeProfileSet;
}

/**
 * 判断单个站点是否匹配订阅。
 *
 * @param {object} site 站点配置
 * @param {string|object} [profile] 订阅名称或订阅对象
 * @returns {boolean}
 */
export function matchesProfile(site, profile) {
  if (!isPlainObject(site)) {
    fail('site 必须是对象');
  }

  return evaluateCondition(site, resolveProfile(profile).match);
}

/**
 * 按订阅筛选站点，保持原始顺序和对象身份。
 *
 * @param {object[]} sites 站点配置数组
 * @param {string|object} [profile] 订阅名称或订阅对象
 * @returns {object[]}
 */
export function selectSites(sites, profile) {
  if (!Array.isArray(sites)) {
    fail('sites 必须是数组');
  }

  const resolved = resolveProfile(profile);
  return sites.filter((site) => matchesProfile(site, resolved));
}