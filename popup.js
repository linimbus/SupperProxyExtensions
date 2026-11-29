import {
  STORAGE_KEY,
  STATUS_KEY,
  MODE_LABELS,
  getState,
  setState,
  getStatus,
  activeProfile,
  profileEndpoint,
  PROTOCOL_LABELS,
} from './lib/store.js';

const modeButtons = Array.from(document.querySelectorAll('.mode-btn'));
const profileList = document.getElementById('profileList');
const emptyState = document.getElementById('emptyState');
const profileCount = document.getElementById('profileCount');
const brandSub = document.getElementById('brandSub');
const footStatus = document.getElementById('footStatus');
const statusDot = document.getElementById('statusDot');
const controlWarning = document.getElementById('controlWarning');
const toastEl = document.getElementById('toast');

let state = null;
let status = null;
let levelOfControl = null;
let toastTimer = null;

/* ------------------------------------------------------------------ */

function proxyGet() {
  return new Promise((resolve) => {
    chrome.proxy.settings.get({ incognito: false }, (details) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(details);
    });
  });
}

function showToast(message, isError = false) {
  toastEl.textContent = message;
  toastEl.classList.toggle('error', isError);
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function openOptions(hash = '') {
  const url = chrome.runtime.getURL('options.html' + hash);
  chrome.tabs.create({ url });
}

function badgeFor(profile) {
  const span = document.createElement('span');
  span.className = 'badge protocol-' + profile.protocol;
  span.textContent = PROTOCOL_LABELS[profile.protocol];
  return span;
}

function render() {
  if (!state) return;
  const active = activeProfile(state);

  modeButtons.forEach((btn) => {
    const isActive = btn.dataset.mode === state.mode;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-checked', String(isActive));
  });

  if (state.mode === 'manual' && active) {
    brandSub.textContent = `代理模式 · ${active.name || '未命名配置'}`;
  } else if (state.mode === 'rules') {
    const ruleSets = state.ruleSets.filter(
      (set) => set.enabled && set.domains.length > 0
    ).length;
    brandSub.textContent = ruleSets
      ? `规则模式 · ${ruleSets} 个规则集合`
      : '规则模式 · 暂无启用集合';
  } else {
    brandSub.textContent = MODE_LABELS[state.mode];
  }

  profileList.textContent = '';
  state.profiles.forEach((profile) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'profile-item' + (profile.id === state.activeProfileId ? ' active' : '');
    item.dataset.id = profile.id;
    item.setAttribute('role', 'radio');
    item.setAttribute(
      'aria-checked',
      String(profile.id === state.activeProfileId)
    );

    const dot = document.createElement('span');
    dot.className = 'radio-dot';

    const body = document.createElement('span');
    body.className = 'profile-body';

    const top = document.createElement('span');
    top.className = 'profile-top';
    const name = document.createElement('span');
    name.className = 'profile-name';
    name.textContent = profile.name || '未命名配置';
    top.appendChild(name);
    top.appendChild(badgeFor(profile));
    if (
      state.mode === 'rules' &&
      state.rulesDefaultTarget.mode === 'manual' &&
      state.rulesDefaultTarget.profileId === profile.id
    ) {
      const defaultBadge = document.createElement('span');
      defaultBadge.className = 'badge muted';
      defaultBadge.title = '规则未匹配时使用此配置';
      defaultBadge.textContent = '默认';
      top.appendChild(defaultBadge);
    }

    const meta = document.createElement('span');
    meta.className = 'profile-meta';
    const auth = profile.username ? ' · 已设置认证' : '';
    const tls = profile.protocol === 'https' && profile.tlsMin ? ` · TLS ${profile.tlsMin}` : '';
    meta.textContent = `${profileEndpoint(profile)}${auth}${tls}`;

    body.appendChild(top);
    body.appendChild(meta);
    item.appendChild(dot);
    item.appendChild(body);

    item.addEventListener('click', () => selectProfile(profile.id));
    profileList.appendChild(item);
  });

  const hasProfiles = state.profiles.length > 0;
  emptyState.hidden = hasProfiles;
  profileCount.textContent = hasProfiles ? `${state.profiles.length} 个` : '';

  renderStatus();
}

function renderStatus() {
  const active = activeProfile(state);
  const warning =
    levelOfControl === 'controlled_by_other_extensions'
      ? '代理设置当前被其他扩展接管，本扩展的切换可能不会生效。'
      : levelOfControl === 'not_controllable'
        ? '代理设置被系统策略锁定，本扩展无法修改。'
        : '';
  controlWarning.hidden = !warning;
  controlWarning.textContent = warning;

  statusDot.classList.remove('ok', 'warn', 'error');
  footStatus.classList.remove('error');

  if (status && status.ok === false) {
    statusDot.classList.add('error');
    footStatus.classList.add('error');
    footStatus.textContent = status.message || '代理应用失败';
    footStatus.title = status.message || '';
    return;
  }

  if (warning) {
    statusDot.classList.add('warn');
    footStatus.textContent = '代理未完全接管';
    footStatus.title = warning;
    return;
  }

  statusDot.classList.add('ok');
  if (state.mode === 'manual' && active) {
    footStatus.textContent = `已生效 · ${active.name || '未命名配置'}`;
  } else if (state.mode === 'rules') {
    const ruleSets = state.ruleSets.filter(
      (set) => set.enabled && set.domains.length > 0
    ).length;
    footStatus.textContent = ruleSets
      ? `已生效 · 规则模式（${ruleSets} 个集合）`
      : '已生效 · 规则模式';
  } else if (state.mode === 'system') {
    footStatus.textContent = '已生效 · 跟随系统设置';
  } else {
    footStatus.textContent = '已生效 · 直连';
  }
  footStatus.title = status && status.message ? status.message : footStatus.textContent;
}

/* ------------------------------------------------------------------ */

async function selectProfile(id) {
  if (!state) return;
  const keepRules = state.mode === 'rules';
  const isRulesFallback =
    keepRules &&
    state.rulesDefaultTarget.mode === 'manual' &&
    state.rulesDefaultTarget.profileId === id;

  if (
    (state.mode === 'manual' || keepRules) &&
    state.activeProfileId === id &&
    (!keepRules || isRulesFallback)
  ) {
    return;
  }

  state = await setState({
    ...state,
    mode: keepRules ? 'rules' : 'manual',
    activeProfileId: id,
    ...(keepRules
      ? { rulesDefaultTarget: { mode: 'manual', profileId: id } }
      : {}),
  });
  render();
  const profile = activeProfile(state);
  const label = profile ? profile.name || '未命名配置' : '';
  showToast(
    keepRules
      ? `已将「${label}」设为未匹配时的去向`
      : `已切换到「${label}」`
  );
}

async function changeMode(mode) {
  if (!state || state.mode === mode) return;
  if (mode === 'manual' && state.profiles.length === 0) {
    showToast('请先新建一个代理配置');
    openOptions('#new');
    return;
  }
  state = await setState({ ...state, mode });
  render();
  if (
    mode === 'rules' &&
    !state.ruleSets.some((set) => set.enabled && set.domains.length > 0)
  ) {
    showToast('已切换到规则模式（暂无启用的集合）');
  }
}

/* ------------------------------------------------------------------ */

async function load() {
  [state, status] = await Promise.all([getState(), getStatus()]);
  const details = await proxyGet();
  levelOfControl = details ? details.levelOfControl : null;
  render();
}

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => changeMode(btn.dataset.mode));
});

document.getElementById('openOptions').addEventListener('click', () => openOptions());
document.getElementById('manage').addEventListener('click', () => openOptions());
document.getElementById('addProfile').addEventListener('click', () => openOptions('#new'));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_KEY]) {
    getState().then((next) => {
      state = next;
      render();
    });
  }
  if (changes[STATUS_KEY]) {
    getStatus().then((next) => {
      status = next;
      renderStatus();
    });
  }
});

load().catch((error) => {
  brandSub.textContent = '读取失败';
  footStatus.textContent = error.message || String(error);
  footStatus.classList.add('error');
});
