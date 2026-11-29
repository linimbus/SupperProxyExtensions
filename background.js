/**
 * 背景服务：应用代理配置 + 处理代理认证。
 */
import {
  STORAGE_KEY,
  STATUS_KEY,
  getState,
  getStatus,
  activeProfile,
  parseBypass,
  describeState,
  normalizeHost,
} from './lib/store.js';
import { buildPacScript } from './lib/pac.js';
import { LANGUAGE_KEY, initI18n, t } from './lib/i18n.js';

const i18nReady = initI18n();

/* ------------------------------------------------------------------ */
/* chrome.proxy 回调封装（兼容不支持 Promise 的浏览器版本）            */
/* ------------------------------------------------------------------ */

function proxySet(value) {
  return new Promise((resolve, reject) => {
    chrome.proxy.settings.set({ value, scope: 'regular' }, () => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve();
    });
  });
}

function proxyGet() {
  return new Promise((resolve, reject) => {
    chrome.proxy.settings.get({ incognito: false }, (details) => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(details);
    });
  });
}

/* ------------------------------------------------------------------ */
/* 状态与徽标                                                          */
/* ------------------------------------------------------------------ */

async function writeStatus(patch) {
  const previous = (await getStatus()) || {};
  await chrome.storage.local.set({
    [STATUS_KEY]: { ...previous, ...patch, at: Date.now() },
  });
}

async function updateBadge(state, failed = false) {
  try {
    if (failed) {
      await chrome.action.setBadgeText({ text: '!' });
      await chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
      await chrome.action.setTitle({ title: t('bg_apply_failed_badge') });
      return;
    }
    const profile = activeProfile(state);
    const map = {
      direct: { text: 'D', color: '#64748b' },
      system: { text: 'S', color: '#0284c7' },
      manual: { text: 'P', color: '#16a34a' },
      rules: { text: 'R', color: '#7c3aed' },
    };
    const badge = map[state.mode] || map.system;
    await chrome.action.setBadgeText({ text: badge.text });
    await chrome.action.setBadgeBackgroundColor({ color: badge.color });
    await chrome.action.setTitle({
      title: 'SupperProxy · ' + describeState(state, profile),
    });
  } catch {
    /* 徽标失败不影响代理功能 */
  }
}

/* ------------------------------------------------------------------ */
/* 应用代理                                                            */
/* ------------------------------------------------------------------ */

function isValidProfile(profile) {
  if (!profile || !profile.host) return false;
  const port = Number(profile.port);
  return Number.isInteger(port) && port > 0 && port <= 65535;
}

function fixedProxyConfig(profile) {
  if (!profile) throw new Error(t('bg_no_profile'));
  if (!isValidProfile(profile)) {
    throw new Error(t('bg_invalid_endpoint'));
  }

  const bypassList = parseBypass(profile.bypass);
  return {
    mode: 'fixed_servers',
    rules: {
      // SOCKS5 只支持 singleProxy / fallbackProxy，统一使用 singleProxy。
      singleProxy: {
        scheme: profile.protocol,
        host: normalizeHost(profile.host),
        port: Number(profile.port),
      },
      ...(bypassList.length ? { bypassList } : {}),
    },
  };
}

/** 规则未匹配时的去向：直连，或某个代理配置 */
function resolveRulesFallback(state) {
  const target = state.rulesDefaultTarget;
  if (!target || target.mode !== 'manual') {
    return { mode: 'direct' };
  }

  const profile = state.profiles.find((item) => item.id === target.profileId);
  if (!profile) {
    throw new Error(t('bg_rules_fallback_deleted'));
  }
  if (!isValidProfile(profile)) {
    throw new Error(t('bg_rules_fallback_invalid'));
  }
  return { mode: 'manual', profile };
}

function buildProxyConfig(state) {
  if (state.mode === 'direct') return { mode: 'direct' };
  if (state.mode === 'system') return { mode: 'system' };

  if (state.mode === 'rules') {
    const fallback = resolveRulesFallback(state);
    const hasRules = state.ruleSets.some(
      (set) => set.enabled && set.domains.length > 0
    );

    if (hasRules) {
      return {
        mode: 'pac_script',
        pacScript: {
          data: buildPacScript(
            state,
            fallback.mode === 'manual' ? fallback.profile.id : 'direct'
          ),
          // PAC 不可用时不要静默回退到直连，避免流量泄漏。
          mandatory: true,
        },
      };
    }

    return fallback.mode === 'manual'
      ? fixedProxyConfig(fallback.profile)
      : { mode: 'direct' };
  }

  return fixedProxyConfig(activeProfile(state));
}

async function applyState(state) {
  try {
    const current = await proxyGet();
    if (current.levelOfControl === 'controlled_by_other_extensions') {
      throw new Error(t('bg_controlled_by_other'));
    }
    if (current.levelOfControl === 'not_controllable') {
      throw new Error(t('bg_not_controllable'));
    }

    const config = buildProxyConfig(state);
    await proxySet(config);

    const profile = activeProfile(state);
    await writeStatus({
      ok: true,
      mode: state.mode,
      message: describeState(state, profile),
      levelOfControl: 'controlled_by_this_extension',
    });
    await updateBadge(state);
  } catch (error) {
    await writeStatus({
      ok: false,
      mode: state.mode,
      message: error && error.message ? error.message : String(error),
    });
    await updateBadge(state, true);
  }
}

/** 串行执行，避免快速切换时后发先至 */
let applyQueue = Promise.resolve();
function queueApply(state) {
  applyQueue = applyQueue.then(() => applyState(state)).catch(() => {});
  return applyQueue;
}

/* ------------------------------------------------------------------ */
/* 事件绑定                                                            */
/* ------------------------------------------------------------------ */

chrome.runtime.onInstalled.addListener(async () => {
  await i18nReady;
  const state = await getState();
  // 首次安装时把默认状态落盘，便于设置页读取。
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
  await queueApply(state);
});

chrome.runtime.onStartup.addListener(async () => {
  await i18nReady;
  const state = await getState();
  await queueApply(state);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;

  if (changes[LANGUAGE_KEY]) {
    initI18n().then(async () => {
      const state = await getState();
      queueApply(state);
    });
  }

  if (!changes[STORAGE_KEY]) return;
  const next = changes[STORAGE_KEY].newValue;
  getState().then(async (state) => {
    await i18nReady;
    if (next) queueApply(state);
  });
});

function describeProxyError(error) {
  const raw = String(error || '');
  if (raw.includes('ERR_PROXY_CERTIFICATE_INVALID')) {
    return t('bg_proxy_error_cert');
  }
  if (raw.includes('ERR_PROXY_CONNECTION_FAILED')) {
    return t('bg_proxy_error_connection');
  }
  if (raw.includes('ERR_TUNNEL_CONNECTION_FAILED')) {
    return t('bg_proxy_error_tunnel');
  }
  if (raw.includes('ERR_PROXY_AUTH')) {
    return t('bg_proxy_error_auth');
  }
  return t('bg_proxy_error_generic', { error: raw || t('common_unknown') });
}

let lastProxyError = { message: '', at: 0 };

chrome.proxy.onProxyError.addListener(async (details) => {
  await i18nReady;
  const message = describeProxyError(details.error);
  const now = Date.now();
  // 同一个错误短时间内可能触发多次，做一下节流。
  if (message === lastProxyError.message && now - lastProxyError.at < 3000) {
    return;
  }
  lastProxyError = { message, at: now };

  writeStatus({ ok: false, message }).catch(() => {});
  try {
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
  } catch {
    /* 忽略 */
  }
});

/* ------------------------------------------------------------------ */
/* 代理认证（407）                                                     */
/* ------------------------------------------------------------------ */

const authAttempts = new Map();

async function resolveAuth(details) {
  if (!details.isProxy) return null;

  const state = await getState();
  if (state.mode !== 'manual' && state.mode !== 'rules') return null;

  const challenger = details.challenger || {};
  const challengerHost = challenger.host
    ? normalizeHost(challenger.host).toLowerCase()
    : '';
  const challengerPort = challenger.port ? Number(challenger.port) : 0;

  // 只响应我们自己配置的代理，避免把凭据交给其他代理。
  // 域名规则可能同时使用多个上游，因此按地址 + 端口在所有配置中查找。
  let candidates;
  if (challengerHost || challengerPort) {
    candidates = state.profiles.filter((profile) => {
      if (!profile.username || !profile.host) return false;
      const sameHost = challengerHost
        ? normalizeHost(profile.host).toLowerCase() === challengerHost
        : true;
      const samePort = challengerPort
        ? Number(profile.port) === challengerPort
        : true;
      return sameHost && samePort;
    });
  } else {
    const active = activeProfile(state);
    candidates = active ? [active] : [];
  }

  const active = activeProfile(state);
  const profile =
    (active && candidates.find((item) => item.id === active.id && item.username)) ||
    candidates.find((item) => item.username);
  if (!profile) return null;

  // 防止凭据错误时无限重试。
  const key = details.requestId || 'unknown';
  const attempts = (authAttempts.get(key) || 0) + 1;
  if (attempts > 3) {
    authAttempts.delete(key);
    return null;
  }
  if (authAttempts.size > 500) authAttempts.clear();
  authAttempts.set(key, attempts);

  return {
    authCredentials: {
      username: profile.username,
      password: profile.password,
    },
  };
}

chrome.webRequest.onAuthRequired.addListener(
  (details, callback) => {
    resolveAuth(details)
      .then((response) => callback(response || {}))
      .catch(() => callback({}));
  },
  { urls: ['<all_urls>'] },
  ['asyncBlocking']
);

/* ------------------------------------------------------------------ */
/* Service Worker 被唤醒时，确保代理设置仍然生效                       */
/* ------------------------------------------------------------------ */

(async function boot() {
  try {
    await i18nReady;
    const state = await getState();
    const current = await proxyGet();
    if (current.levelOfControl !== 'controlled_by_this_extension') {
      await queueApply(state);
    } else {
      await updateBadge(state);
    }
  } catch {
    /* 忽略启动阶段的错误，设置页会展示状态 */
  }
})();
