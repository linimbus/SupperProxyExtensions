/**
 * 生成按域名规则集合分流的 PAC 脚本。
 *
 * chrome.proxy 的 fixed_servers 只能指定一个上游代理，按域名分流
 * 必须使用 PAC；这里把集合中的域名预编译成后缀表 / 正则，并内置
 * 每个去向（直连或某个代理配置）的 bypass 判断。
 */
import { t } from './i18n.js';
import {
  parseBypass,
  domainPatternToRegExpSource,
  patternSpecificity,
  normalizeHost,
} from './store.js';

const DIRECT_TARGET = 'direct';

function pacProxyString(profile) {
  const host = normalizeHost(profile.host);
  const hostPart = host.includes(':') ? `[${host}]` : host;
  const scheme = { http: 'PROXY', https: 'HTTPS', socks5: 'SOCKS5' }[
    profile.protocol
  ];
  return `${scheme || 'PROXY'} ${hostPart}:${Number(profile.port)}`;
}

function isValidEndpoint(profile) {
  const port = Number(profile.port);
  return (
    Boolean(profile.host) && Number.isInteger(port) && port > 0 && port <= 65535
  );
}

/** PAC 只接受 ASCII，确保配置里的非 ASCII 字符被转义 */
function asciiJson(value) {
  return JSON.stringify(value).replace(/[\x7f-\uffff]/g, (ch) => {
    return '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0');
  });
}

export function buildPacScript(state, defaultTarget = 'direct') {
  const byId = new Map(state.profiles.map((profile) => [profile.id, profile]));

  if (defaultTarget !== DIRECT_TARGET) {
    const profile = byId.get(defaultTarget);
    if (!profile || !isValidEndpoint(profile)) {
      throw new Error(t('bg_pac_default_invalid'));
    }
  }

  const usedTargets = new Set([defaultTarget]);
  const exact = {};
  const globs = [];

  for (const set of state.ruleSets) {
    if (!set.enabled || !set.domains.length) continue;

    let targetId = DIRECT_TARGET;
    if (set.target.mode === 'manual') {
      const profile = byId.get(set.target.profileId);
      // 绑定的配置已被删除或无效时，跳过该集合，域名回落到默认配置。
      if (!profile || !isValidEndpoint(profile)) continue;
      targetId = profile.id;
    }
    usedTargets.add(targetId);

    for (const pattern of set.domains) {
      const score = patternSpecificity(pattern);
      let suffix = null;

      if (pattern.startsWith('*.')) {
        const rest = pattern.slice(2);
        if (!rest.includes('*')) suffix = rest;
      } else if (!pattern.includes('*')) {
        suffix = pattern;
      }

      if (suffix) {
        const previous = exact[suffix];
        if (!previous || score > previous.s) {
          exact[suffix] = { t: targetId, s: score };
        }
      } else {
        globs.push({
          re: domainPatternToRegExpSource(pattern),
          t: targetId,
          s: score,
        });
      }
    }
  }

  globs.sort((a, b) => b.s - a.s);

  const targets = {
    [DIRECT_TARGET]: { proxy: 'DIRECT', bypass: [] },
  };
  usedTargets.forEach((id) => {
    if (id === DIRECT_TARGET) return;
    const profile = byId.get(id);
    if (!profile || !isValidEndpoint(profile)) return;
    targets[id] = {
      proxy: pacProxyString(profile),
      bypass: parseBypass(profile.bypass).map((entry) =>
        entry.replace(/^\[([^\]]+)\]$/, '$1')
      ),
    };
  });

  const config = {
    defaultTarget,
    exact,
    globs,
    targets,
  };

  return `var CONFIG = ${asciiJson(config)};
var EXACT = CONFIG.exact;
var GLOBS = CONFIG.globs;
var TARGETS = CONFIG.targets;

for (var r = 0; r < GLOBS.length; r++) {
  GLOBS[r].rx = new RegExp(GLOBS[r].re, 'i');
}

function maskFromBits(bits) {
  var mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return [
    (mask >>> 24) & 255,
    (mask >>> 16) & 255,
    (mask >>> 8) & 255,
    mask & 255
  ].join('.');
}

function isBypassed(host, list) {
  for (var i = 0; i < list.length; i++) {
    var item = String(list[i] || '').toLowerCase();
    if (!item) continue;

    if (item === '<local>') {
      if (isPlainHostName(host)) return true;
      continue;
    }

    if (item.indexOf('/') !== -1) {
      var parts = item.split('/');
      var bits = parseInt(parts[1], 10);
      if (parts.length === 2 && bits >= 0 && bits <= 32) {
        if (isInNet(host, parts[0], maskFromBits(bits))) return true;
      }
      continue;
    }

    if (item.indexOf('*') !== -1) {
      if (shExpMatch(host, item)) return true;
      if (item.indexOf('*.') === 0 && host === item.substring(2)) return true;
      continue;
    }

    if (host === item || dnsDomainIs(host, '.' + item)) return true;
  }
  return false;
}

function FindProxyForURL(url, host) {
  host = String(host || '').toLowerCase();
  if (host.charAt(0) === '[' && host.charAt(host.length - 1) === ']') {
    host = host.substring(1, host.length - 1);
  }

  var best = null;
  var bestScore = -1;

  // Check suffix table: a.b.example.com -> a.b.example.com / b.example.com / example.com
  var labels = host.split('.');
  for (var i = 0; i < labels.length; i++) {
    var entry = EXACT[labels.slice(i).join('.')];
    if (entry && entry.s > bestScore) {
      best = entry;
      bestScore = entry.s;
    }
  }

  // Then test wildcard rules; GLOBS is sorted by specificity.
  for (var g = 0; g < GLOBS.length; g++) {
    if (GLOBS[g].s > bestScore && GLOBS[g].rx.test(host)) {
      best = GLOBS[g];
      bestScore = GLOBS[g].s;
      break;
    }
  }

  var target = TARGETS[best ? best.t : CONFIG.defaultTarget];
  if (!target) return 'DIRECT';
  if (target.proxy === 'DIRECT') return 'DIRECT';
  if (isBypassed(host, target.bypass)) return 'DIRECT';
  return target.proxy;
}`;
}
