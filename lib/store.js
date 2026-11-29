/**
 * 数据模型与存储工具。
 * 背景页、弹窗、设置页共用这一份状态定义。
 */

export const STORAGE_KEY = 'state';
export const STATUS_KEY = 'runtimeStatus';

export const MODES = ['direct', 'system', 'manual', 'rules'];
export const PROTOCOLS = ['http', 'https', 'socks5'];

/** 默认的不走代理地址：本地地址 + 常见内网网段 */
export const DEFAULT_BYPASS = [
  '<local>',
  'localhost',
  '127.0.0.1',
  '[::1]',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '192.168.*.*',
].join('\n');

export const PROTOCOL_LABELS = {
  http: 'HTTP',
  https: 'HTTPS',
  socks5: 'SOCKS5',
};

export const MODE_LABELS = {
  direct: '直连',
  system: '系统代理',
  manual: '代理模式',
  rules: '规则模式',
};

export function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return 'p_' + crypto.randomUUID();
  }
  return 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Chrome 的 ProxyServer.host 需要不带方括号的 IPv6 地址 */
export function normalizeHost(host) {
  return String(host || '')
    .trim()
    .replace(/^\[([^\]]+)\]$/, '$1');
}

export function defaultProfile() {
  return {
    id: newId(),
    name: '',
    protocol: 'http',
    host: '',
    port: 8080,
    username: '',
    password: '',
    bypass: DEFAULT_BYPASS,
    tlsMin: '',
    updatedAt: Date.now(),
  };
}

export function defaultState() {
  return {
    version: 5,
    mode: 'system',
    activeProfileId: null,
    profiles: [],
    ruleSets: [],
    rulesDefaultTarget: { mode: 'direct' },
  };
}

/* ------------------------------------------------------------------ */
/* 域名规则集合                                                        */
/* ------------------------------------------------------------------ */

export function defaultRuleSet() {
  return {
    id: 'rs_' + newId().slice(2),
    name: '',
    target: { mode: 'direct' },
    domains: [],
  };
}

/** 统一规则的存储形式：小写、去掉首尾空白与结尾的点 */
export function normalizePattern(input) {
  return String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.+$/, '');
}

/** 返回错误信息；合法时返回空字符串 */
export function validateRulePattern(input) {
  const pattern = normalizePattern(input);
  if (!pattern) return '请填写域名，例如 *.google.com';
  if (pattern.length > 253) return '域名过长（最多 253 个字符）';
  if (pattern === '*') return '通配符 * 会匹配所有域名，请使用更具体的规则';
  if (pattern.startsWith('*') && !pattern.startsWith('*.')) {
    return '开头的通配符请写成 *.example.com';
  }
  if (!/^[a-z0-9.*_-]+$/.test(pattern)) {
    return '只支持字母、数字、点、连字符、下划线和通配符 *';
  }
  if (pattern.startsWith('.') || pattern.includes('..')) {
    return '域名格式不正确，请检查点的位置';
  }
  if (pattern.split('.').some((label) => !label)) {
    return '域名格式不正确，请检查是否有多余的点';
  }
  return '';
}

/**
 * 把域名规则转换为正则表达式源码，供扩展和 PAC 共用。
 *
 * - `*.example.com` 匹配 example.com 及其所有子域名
 * - `example.com`   匹配 example.com 及其所有子域名
 * - `*.google.*`    匹配 google.com、www.google.co.uk 等
 * - `ads*.example.com` 只在完整域名上做通配
 */
export function domainPatternToRegExpSource(input) {
  const pattern = normalizePattern(input);
  let prefix = '^';
  let body = pattern;

  if (pattern.startsWith('*.')) {
    prefix = '^(?:.*\\.)?';
    body = pattern.slice(2);
  } else if (!pattern.includes('*')) {
    // 裸域名默认同时匹配自身和子域名，符合常见代理规则习惯。
    prefix = '^(?:.*\\.)?';
  }

  const escaped = body
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return prefix + escaped + '$';
}

/** 规则精确度：非通配字符越多越优先 */
export function patternSpecificity(pattern) {
  return normalizePattern(pattern).replace(/\*/g, '').length;
}

/**
 * 语义去重键：
 * `google.com` 与 `*.google.com` 都表示同一个后缀规则，导入时视为重复。
 */
export function domainRuleKey(input) {
  const pattern = normalizePattern(input);
  if (!pattern.includes('*')) return 'suffix:' + pattern;
  if (pattern.startsWith('*.')) {
    const rest = pattern.slice(2);
    if (!rest.includes('*')) return 'suffix:' + rest;
  }
  return 'glob:' + pattern;
}

/** 判断主机名是否命中规则（用于测试与界面提示） */
export function matchDomainPattern(pattern, host) {
  const source = domainPatternToRegExpSource(pattern);
  let name = String(host || '').trim().toLowerCase();
  if (name.startsWith('[')) {
    const end = name.indexOf(']');
    name = end === -1 ? name.slice(1) : name.slice(1, end);
  } else {
    name = name.replace(/:\d+$/, '');
  }
  name = name.replace(/\.+$/, '');
  if (!name) return false;
  try {
    return new RegExp(source, 'i').test(name);
  } catch {
    return false;
  }
}

/**
 * 规则集合的去向：
 * - 直连
 * - 某个代理配置（按 id 绑定）
 *
 * PAC 无法按域名切换到“系统代理”，因此不存储 system 去向。
 */
export function normalizeRuleTarget(raw) {
  if (!raw || typeof raw !== 'object') return { mode: 'direct' };
  if (raw.mode === 'manual') {
    const profileId =
      typeof raw.profileId === 'string' ? raw.profileId.trim() : '';
    return profileId ? { mode: 'manual', profileId } : { mode: 'direct' };
  }
  return { mode: 'direct' };
}

export function findRuleSetByName(ruleSets, name) {
  const target = String(name || '').trim().toLowerCase();
  if (!target) return null;
  return ruleSets.find((set) => set.name.toLowerCase() === target) || null;
}

export function normalizeRuleSets(rawSets, { forceDisabled = false } = {}) {
  const seenNames = new Set();
  const seenDomains = new Set();
  const result = [];

  for (const raw of Array.isArray(rawSets) ? rawSets : []) {
    if (!raw || typeof raw !== 'object') continue;

    const baseName =
      String(raw.name || '').trim().slice(0, 40) || `规则集合 ${result.length + 1}`;
    let name = baseName;
    let suffix = 2;
    while (seenNames.has(name.toLowerCase())) {
      name = `${baseName} (${suffix})`;
      suffix += 1;
    }
    seenNames.add(name.toLowerCase());

    const domains = [];
    const localKeys = new Set();
    for (const candidate of Array.isArray(raw.domains) ? raw.domains : []) {
      if (typeof candidate !== 'string') continue;
      const pattern = normalizePattern(candidate);
      if (!pattern || validateRulePattern(pattern)) continue;
      const key = domainRuleKey(pattern);
      if (seenDomains.has(key) || localKeys.has(key)) continue;
      localKeys.add(key);
      seenDomains.add(key);
      domains.push(pattern);
    }

    result.push({
      id:
        typeof raw.id === 'string' && raw.id
          ? raw.id
          : 'rs_' + newId().slice(2),
      name,
      target: normalizeRuleTarget(raw.target),
      enabled: forceDisabled ? false : raw.enabled !== false,
      domains,
    });
  }

  return result;
}

/** 把旧版“域名 -> 配置”规则迁移为按配置分组的集合 */
export function migrateLegacyRules(legacyRules, profiles) {
  if (!legacyRules || !Array.isArray(legacyRules.items)) return [];

  const byProfile = new Map();
  const seenDomains = new Set();

  for (const item of legacyRules.items) {
    if (!item || typeof item !== 'object') continue;
    const pattern = normalizePattern(item.pattern);
    if (!pattern || validateRulePattern(pattern)) continue;
    const key = domainRuleKey(pattern);
    if (seenDomains.has(key)) continue;
    const profileId =
      typeof item.profileId === 'string' ? item.profileId : '';
    if (!profileId || !profiles.some((profile) => profile.id === profileId)) {
      continue;
    }
    seenDomains.add(key);
    if (!byProfile.has(profileId)) byProfile.set(profileId, []);
    byProfile.get(profileId).push(pattern);
  }

  return Array.from(byProfile.entries()).map(([profileId, domains], index) => {
    const profile = profiles.find((item) => item.id === profileId);
    return {
      id: 'rs_' + newId().slice(2),
      name: profile && profile.name ? `${profile.name} 规则` : `规则集合 ${index + 1}`,
      target: { mode: 'manual', profileId },
      domains,
    };
  });
}

export function normalizeProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const port = Number(raw.port);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    name: typeof raw.name === 'string' ? raw.name.trim() : '',
    protocol: PROTOCOLS.includes(raw.protocol) ? raw.protocol : 'http',
    host: typeof raw.host === 'string' ? raw.host.trim() : '',
    port: Number.isInteger(port) && port > 0 && port <= 65535 ? port : 8080,
    username: typeof raw.username === 'string' ? raw.username : '',
    password: typeof raw.password === 'string' ? raw.password : '',
    bypass: typeof raw.bypass === 'string' ? raw.bypass : DEFAULT_BYPASS,
    tlsMin: raw.tlsMin === '1.2' || raw.tlsMin === '1.3' ? raw.tlsMin : '',
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

export function normalizeState(raw) {
  const rawState = raw && typeof raw === 'object' ? raw : {};
  const state = { ...defaultState(), ...rawState };
  if (!MODES.includes(state.mode)) state.mode = 'system';
  if (!Array.isArray(state.profiles)) state.profiles = [];
  state.profiles = state.profiles.map(normalizeProfile).filter(Boolean);
  if (!state.profiles.some((p) => p.id === state.activeProfileId)) {
    state.activeProfileId = state.profiles.length ? state.profiles[0].id : null;
  }

  const legacyRules = state.rules;
  delete state.rules;

  delete state.rulesEnabled;

  const previousVersion = Number(rawState.version) || 1;
  const legacyGlobalEnabled =
    typeof rawState.rulesEnabled === 'boolean'
      ? rawState.rulesEnabled
      : legacyRules
        ? legacyRules.enabled !== false
        : true;

  if (Array.isArray(rawState.ruleSets)) {
    state.ruleSets = normalizeRuleSets(rawState.ruleSets, {
      forceDisabled: previousVersion < 5 && !legacyGlobalEnabled,
    });
  } else if (legacyRules && Array.isArray(legacyRules.items)) {
    state.ruleSets = normalizeRuleSets(
      migrateLegacyRules(legacyRules, state.profiles),
      { forceDisabled: !legacyGlobalEnabled }
    );
  } else {
    state.ruleSets = [];
  }

  // 未匹配去向：旧版本使用当前代理配置，升级后保持原行为。
  if (rawState.rulesDefaultTarget && typeof rawState.rulesDefaultTarget === 'object') {
    state.rulesDefaultTarget = normalizeRuleTarget(rawState.rulesDefaultTarget);
  } else if (previousVersion < 4 && state.activeProfileId) {
    state.rulesDefaultTarget = {
      mode: 'manual',
      profileId: state.activeProfileId,
    };
  }

  // 1.3 起规则只在「规则模式」生效；旧版手动模式 + 规则的配置自动切到规则模式。
  if (
    previousVersion < 3 &&
    state.mode === 'manual' &&
    state.ruleSets.some((set) => set.enabled && set.domains.length > 0)
  ) {
    state.mode = 'rules';
  }

  state.version = 5;
  return state;
}

export async function getState() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return normalizeState(stored[STORAGE_KEY]);
}

export async function setState(next) {
  const state = normalizeState(next);
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
  return state;
}

export async function getStatus() {
  const stored = await chrome.storage.local.get(STATUS_KEY);
  return stored[STATUS_KEY] || null;
}

export function activeProfile(state) {
  if (!state || !Array.isArray(state.profiles)) return null;
  return state.profiles.find((p) => p.id === state.activeProfileId) || null;
}

/** 将多行/逗号/分号分隔的文本转换为 bypassList 数组 */
export function parseBypass(text) {
  const seen = new Set();
  const result = [];
  String(text || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((item) => {
      if (!seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    });
  return result;
}

/** 校验配置，返回 { 字段: 错误信息 } */
export function validateProfile(profile) {
  const errors = {};
  if (!profile.name || !profile.name.trim()) {
    errors.name = '请填写配置名称';
  }
  const host = String(profile.host || '').trim();
  if (!host) {
    errors.host = '请填写代理服务器地址';
  } else if (/[\s/]/.test(host) || host.includes('://')) {
    errors.host = '只填写主机名或 IP，不要包含协议、端口或路径';
  } else if (!/^[A-Za-z0-9._:[\]-]+$/.test(host)) {
    errors.host = '服务器地址只支持 ASCII 主机名、IPv4 或 IPv6（中文域名请使用 Punycode）';
  }
  const port = Number(profile.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.port = '端口需为 1 - 65535 的整数';
  }
  if (profile.password && !profile.username) {
    errors.username = '填写密码时也需要填写用户名';
  }
  return errors;
}

export function profileEndpoint(profile) {
  if (!profile) return '';
  return `${profile.host || '未填写地址'}:${profile.port || ''}`.replace(/:$/, '');
}

export function describeRulesTarget(state, target) {
  if (target && target.mode === 'manual') {
    const profile = state.profiles.find((item) => item.id === target.profileId);
    return profile ? profile.name || '未命名配置' : '直连（原配置已删除）';
  }
  return '直连';
}

export function describeState(state, profile) {
  if (state.mode === 'direct') return '直连 · 所有流量不经过代理';
  if (state.mode === 'system') return '系统代理 · 跟随操作系统设置';

  const name = profile ? profile.name || profile.host : '';
  const endpoint = profile
    ? `${PROTOCOL_LABELS[profile.protocol]} ${profileEndpoint(profile)}`
    : '';

  if (state.mode === 'rules') {
    const setCount = state.ruleSets.filter(
      (set) => set.enabled && set.domains.length > 0
    ).length;
    const fallback = describeRulesTarget(state, state.rulesDefaultTarget);
    if (!setCount) return `规则模式 · 暂无启用集合（${fallback}）`;
    return `规则模式 · ${setCount} 个规则集合（未匹配：${fallback}）`;
  }

  if (!profile) return '代理模式 · 尚未选择配置';
  return `代理模式 · ${name}（${endpoint}）`;
}
