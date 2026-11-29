import {
  STORAGE_KEY,
  STATUS_KEY,
  modeLabel,
  getState,
  setState,
  getStatus,
  activeProfile,
  profileEndpoint,
  PROTOCOL_LABELS,
} from './lib/store.js';
import {
  initI18n,
  applyTranslations,
  t,
  LANGUAGE_KEY,
} from './lib/i18n.js';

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
    brandSub.textContent = t('popup_brand_manual', {
      name: active.name || t('common_unknown'),
    });
  } else if (state.mode === 'rules') {
    const ruleSets = state.ruleSets.filter(
      (set) => set.enabled && set.domains.length > 0
    ).length;
    brandSub.textContent = ruleSets
      ? t('popup_brand_rules', { count: ruleSets })
      : t('popup_brand_rules_none');
  } else {
    brandSub.textContent = modeLabel(state.mode);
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
    name.textContent = profile.name || t('common_unknown');
    top.appendChild(name);
    top.appendChild(badgeFor(profile));
    if (
      state.mode === 'rules' &&
      state.rulesDefaultTarget.mode === 'manual' &&
      state.rulesDefaultTarget.profileId === profile.id
    ) {
      const defaultBadge = document.createElement('span');
      defaultBadge.className = 'badge muted';
      defaultBadge.title = t('popup_default_badge_title');
      defaultBadge.textContent = t('popup_default_badge');
      top.appendChild(defaultBadge);
    }

    const meta = document.createElement('span');
    meta.className = 'profile-meta';
    const auth = profile.username ? ` · ${t('popup_auth')}` : '';
    const tls =
      profile.protocol === 'https' && profile.tlsMin
        ? ` · ${t('popup_tls', { version: profile.tlsMin })}`
        : '';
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
  profileCount.textContent = hasProfiles ? String(state.profiles.length) : '';

  renderStatus();
}

function renderStatus() {
  const active = activeProfile(state);
  const warning =
    levelOfControl === 'controlled_by_other_extensions'
      ? t('popup_warning_other')
      : levelOfControl === 'not_controllable'
        ? t('popup_warning_locked')
        : '';
  controlWarning.hidden = !warning;
  controlWarning.textContent = warning;

  statusDot.classList.remove('ok', 'warn', 'error');
  footStatus.classList.remove('error');

  if (status && status.ok === false) {
    statusDot.classList.add('error');
    footStatus.classList.add('error');
    footStatus.textContent = status.message || t('popup_failed');
    footStatus.title = status.message || '';
    return;
  }

  if (warning) {
    statusDot.classList.add('warn');
    footStatus.textContent = t('popup_not_controlled');
    footStatus.title = warning;
    return;
  }

  statusDot.classList.add('ok');
  if (state.mode === 'manual' && active) {
    footStatus.textContent = t('popup_foot_manual', {
      name: active.name || t('common_unknown'),
    });
  } else if (state.mode === 'rules') {
    const ruleSets = state.ruleSets.filter(
      (set) => set.enabled && set.domains.length > 0
    ).length;
    footStatus.textContent = ruleSets
      ? t('popup_foot_rules', { count: ruleSets })
      : t('popup_foot_rules_none');
  } else if (state.mode === 'system') {
    footStatus.textContent = t('popup_foot_system');
  } else {
    footStatus.textContent = t('popup_foot_direct');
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
  const label = profile ? profile.name || t('common_unknown') : '';
  showToast(
    keepRules
      ? t('popup_default_set', { name: label })
      : t('popup_switched', { name: label })
  );
}

async function changeMode(mode) {
  if (!state || state.mode === mode) return;
  if (mode === 'manual' && state.profiles.length === 0) {
    showToast(t('popup_no_profiles'));
    openOptions('#new');
    return;
  }
  state = await setState({ ...state, mode });
  render();
  if (
    mode === 'rules' &&
    !state.ruleSets.some((set) => set.enabled && set.domains.length > 0)
  ) {
    showToast(t('popup_rules_no_sets'));
  }
}

/* ------------------------------------------------------------------ */

async function load() {
  await initI18n();
  applyTranslations();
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
  if (changes[LANGUAGE_KEY]) {
    location.reload();
    return;
  }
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
  brandSub.textContent = t('popup_load_failed');
  footStatus.textContent = error.message || String(error);
  footStatus.classList.add('error');
});
