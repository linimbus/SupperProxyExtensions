import {
  STORAGE_KEY,
  STATUS_KEY,
  modeLabel,
  PROTOCOL_LABELS,
  DEFAULT_BYPASS,
  getState,
  setState,
  getStatus,
  normalizeState,
  activeProfile,
  defaultProfile,
  newId,
  normalizeProfile,
  normalizePattern,
  domainRuleKey,
  defaultRuleSet,
  findRuleSetByName,
  validateProfile,
  validateRulePattern,
  profileEndpoint,
  describeState,
} from './lib/store.js';
import {
  initI18n,
  applyTranslations,
  t,
  setLanguagePreference,
  getLanguagePreference,
  LANGUAGE_OPTIONS,
  LANGUAGE_KEY,
  formatDateTime,
} from './lib/i18n.js';

const form = document.getElementById('profileForm');
const dialog = document.getElementById('profileDialog');
const dialogTitle = document.getElementById('dialogTitle');
const profileList = document.getElementById('profileList');
const emptyProfiles = document.getElementById('emptyProfiles');
const modeCards = Array.from(document.querySelectorAll('.mode-card'));
const modeNote = document.getElementById('modeNote');
const languageSelect = document.getElementById('languageSelect');

const fields = {
  name: document.getElementById('profileName'),
  protocol: document.getElementById('protocol'),
  host: document.getElementById('host'),
  port: document.getElementById('port'),
  username: document.getElementById('username'),
  password: document.getElementById('password'),
  bypass: document.getElementById('bypass'),
  tlsMin: document.getElementById('tlsMin'),
};

const tlsBox = document.getElementById('tlsBox');
const togglePassword = document.getElementById('togglePassword');
const toastEl = document.getElementById('toast');

const rulesDefaultTargetSelect = document.getElementById('rulesDefaultTarget');
const rulesDefaultHint = document.getElementById('rulesDefaultHint');
const ruleSetList = document.getElementById('ruleSetList');
const emptyRuleSets = document.getElementById('emptyRuleSets');
const newRuleSetButton = document.getElementById('newRuleSet');
const newRuleSetEmptyButton = document.getElementById('newRuleSetEmpty');
const importRuleSetsButton = document.getElementById('importRuleSets');
const exportRuleSetsButton = document.getElementById('exportRuleSets');
const importRuleSetsFile = document.getElementById('importRuleSetsFile');
const importAllButton = document.getElementById('importAllConfig');
const exportAllButton = document.getElementById('exportAllConfig');
const importAllFile = document.getElementById('importAllFile');
const ruleSetDialog = document.getElementById('ruleSetDialog');
const ruleSetForm = document.getElementById('ruleSetForm');
const ruleSetDialogTitle = document.getElementById('ruleSetDialogTitle');
const ruleSetName = document.getElementById('ruleSetName');
const ruleSetNameError = document.getElementById('ruleSetNameError');

const headDot = document.getElementById('headDot');
const headStatus = document.getElementById('headStatus');
const statusMode = document.getElementById('statusMode');
const statusControl = document.getElementById('statusControl');
const statusMessage = document.getElementById('statusMessage');
const statusTime = document.getElementById('statusTime');
const statusHint = document.getElementById('statusHint');

const CONTROL_KEYS = {
  controlled_by_this_extension: 'status_controlled_by_this',
  controllable_by_this_extension: 'status_controllable',
  controlled_by_other_extensions: 'status_controlled_by_other',
  not_controllable: 'status_not_controllable',
};

let state = null;
let status = null;
let levelOfControl = null;
let editingId = null;
let pendingMode = null;
let editingRuleSetId = null;
let toastTimer = null;

/* ------------------------------------------------------------------ */
/* 工具                                                                */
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
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

function makeBadge(text, className, title) {
  const span = document.createElement('span');
  span.className = 'badge ' + className;
  span.textContent = text;
  if (title) span.title = title;
  return span;
}

/* ------------------------------------------------------------------ */
/* 渲染                                                                */
/* ------------------------------------------------------------------ */

function renderLanguageSelect() {
  languageSelect.textContent = '';
  LANGUAGE_OPTIONS.forEach((item) => {
    const option = document.createElement('option');
    option.value = item.code;
    option.textContent = t(item.labelKey);
    languageSelect.appendChild(option);
  });
  languageSelect.value = getLanguagePreference();
}

function render() {
  if (!state) return;
  const active = activeProfile(state);

  modeCards.forEach((card) => {
    const isActive = card.dataset.mode === state.mode;
    card.classList.toggle('active', isActive);
    card.setAttribute('aria-checked', String(isActive));
  });

  if (state.mode === 'manual' && !active) {
    modeNote.textContent = t('mode_note_manual_missing');
  } else if (state.mode === 'manual') {
    modeNote.textContent = t('mode_note_manual_using', {
      name: active.name || t('common_unknown'),
      protocol: PROTOCOL_LABELS[active.protocol],
      endpoint: profileEndpoint(active),
    });
  } else if (state.mode === 'rules') {
    const activeSets = state.ruleSets.filter(
      (set) => set.enabled && set.domains.length > 0
    ).length;
    const fallback = rulesFallbackText();
    const missingTarget =
      state.rulesDefaultTarget.mode === 'manual' &&
      !state.profiles.some(
        (profile) => profile.id === state.rulesDefaultTarget.profileId
      );

    if (missingTarget) {
      modeNote.textContent = t('mode_note_rules_missing_target');
    } else if (!activeSets) {
      modeNote.textContent = t('mode_note_rules_no_enabled', { fallback });
    } else {
      modeNote.textContent = t('mode_note_rules_using', {
        count: activeSets,
        fallback,
      });
    }
  } else if (state.mode === 'direct') {
    modeNote.textContent = t('mode_note_direct');
  } else {
    modeNote.textContent = t('mode_note_system');
  }

  renderProfiles();
  renderRules();
  renderStatus();
}

function renderProfiles() {
  profileList.textContent = '';

  state.profiles.forEach((profile) => {
    const card = document.createElement('div');
    card.className =
      'profile-card' + (profile.id === state.activeProfileId ? ' active' : '');
    card.dataset.id = profile.id;
    card.setAttribute('role', 'radio');
    card.setAttribute('tabindex', '0');
    card.setAttribute(
      'aria-checked',
      String(profile.id === state.activeProfileId)
    );

    const dot = document.createElement('span');
    dot.className = 'radio-dot';

    const info = document.createElement('div');
    info.className = 'profile-info';

    const title = document.createElement('div');
    title.className = 'profile-title';
    const name = document.createElement('span');
    name.className = 'profile-name';
    name.textContent = profile.name || t('common_unknown');
    title.appendChild(name);
    title.appendChild(makeBadge(PROTOCOL_LABELS[profile.protocol], 'protocol-' + profile.protocol));
    if (profile.username) title.appendChild(makeBadge(t('profile_badge_auth'), 'muted'));
    if (profile.protocol === 'https' && profile.tlsMin) {
      title.appendChild(
        makeBadge(t('profile_badge_tls', { version: profile.tlsMin }), 'muted', t('profile_tls_hint'))
      );
    }
    if (
      state.mode === 'rules' &&
      state.rulesDefaultTarget.mode === 'manual' &&
      state.rulesDefaultTarget.profileId === profile.id
    ) {
      title.appendChild(
        makeBadge(
          t('profile_badge_default'),
          'muted',
          t('profile_badge_default_title')
        )
      );
    }


    const meta = document.createElement('div');
    meta.className = 'profile-meta';
    const bypassCount = profile.bypass
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean).length;
    const parts = [
      profileEndpoint(profile),
      bypassCount
        ? t('profile_meta_bypass', { count: bypassCount })
        : t('profile_meta_no_bypass'),
      profile.username ? t('profile_meta_auth') : t('profile_meta_no_auth'),
    ];
    meta.textContent = parts.join(' · ');

    info.appendChild(title);
    info.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'profile-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn small ghost';
    editBtn.textContent = t('common_edit');
    editBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      openEditor(profile);
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn small danger';
    deleteBtn.textContent = t('common_delete');
    deleteBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      deleteProfile(profile.id);
    });

    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);

    card.appendChild(dot);
    card.appendChild(info);
    card.appendChild(actions);

    card.addEventListener('click', () => activateProfile(profile.id));
    card.addEventListener('keydown', (event) => {
      if (event.target !== card) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activateProfile(profile.id);
      }
    });

    profileList.appendChild(card);
  });

  const hasProfiles = state.profiles.length > 0;
  emptyProfiles.hidden = hasProfiles;
  profileList.hidden = !hasProfiles;
}

/* ------------------------------------------------------------------ */
/* 域名规则集合渲染                                                    */
/* ------------------------------------------------------------------ */

function targetValue(target) {
  return target && target.mode === 'manual'
    ? `manual:${target.profileId}`
    : 'direct';
}

function defaultRuleSetTarget() {
  const active = activeProfile(state);
  return active
    ? { mode: 'manual', profileId: active.id }
    : { mode: 'direct' };
}

function manualTargetLabel(profile, index) {
  return `${t('proxy_number', { number: index + 1 })} · ${profile.name || profileEndpoint(profile) || t('common_unknown')}`;
}

function ruleSetTargetText(set) {
  if (!set.target || set.target.mode !== 'manual') return t('common_direct');
  const index = state.profiles.findIndex(
    (profile) => profile.id === set.target.profileId
  );
  if (index < 0) return t('rules_target_missing');
  return manualTargetLabel(state.profiles[index], index);
}

function rulesFallbackName() {
  if (!state) return t('common_direct');
  const target = state.rulesDefaultTarget;
  if (!target || target.mode !== 'manual') return t('common_direct');
  const profile = state.profiles.find((item) => item.id === target.profileId);
  return profile
    ? profile.name || t('common_unknown')
    : t('state_target_deleted');
}

function rulesFallbackText() {
  const name = rulesFallbackName();
  return name === t('common_direct') || name === t('state_target_deleted')
    ? name
    : `“${name}”`;
}

function renderRulesDefaultTarget() {
  rulesDefaultTargetSelect.textContent = '';
  rulesDefaultHint.classList.remove('warn');

  const addOption = (value, text, disabled = false) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    option.disabled = disabled;
    rulesDefaultTargetSelect.appendChild(option);
  };

  addOption('direct', t('common_direct'));
  addOption('system', t('common_system_unsupported'), true);

  const target = state.rulesDefaultTarget;
  const currentProfile =
    target.mode === 'manual'
      ? state.profiles.find((profile) => profile.id === target.profileId)
      : null;

  if (target.mode === 'manual' && !currentProfile) {
    addOption(
      `manual:${target.profileId}`,
      t('rules_default_hint_missing')
    );
  }

  state.profiles.forEach((profile, index) => {
    addOption(`manual:${profile.id}`, manualTargetLabel(profile, index));
  });

  rulesDefaultTargetSelect.disabled = false;
  rulesDefaultTargetSelect.value = targetValue(target);

  if (target.mode === 'manual' && !currentProfile) {
    rulesDefaultHint.textContent = t('rules_default_hint_missing');
    rulesDefaultHint.classList.add('warn');
  } else if (currentProfile) {
    rulesDefaultHint.textContent = t('rules_default_hint_using', {
      name: currentProfile.name || t('common_unknown'),
    });
  } else {
    rulesDefaultHint.textContent = t('rules_default_hint_direct');
  }
}

async function changeRulesDefaultTarget(value) {
  if (!state) return;

  let target;
  if (value === 'direct') target = { mode: 'direct' };
  else if (value.startsWith('manual:')) {
    target = { mode: 'manual', profileId: value.slice('manual:'.length) };
  } else {
    return;
  }

  if (targetValue(state.rulesDefaultTarget) === value) return;

  state = await setState({ ...state, rulesDefaultTarget: target });
  render();
  showToast(t('rules_default_updated'));
}

function openRuleSetPage(id) {
  chrome.tabs.create({
    url: chrome.runtime.getURL(`rule-set.html?id=${encodeURIComponent(id)}`),
  });
}

function createRuleSetCard(set) {
  const card = document.createElement('div');
  card.className = 'ruleset-card' + (set.enabled ? '' : ' disabled');
  card.dataset.id = set.id;

  const main = document.createElement('div');
  main.className = 'ruleset-main';

  const title = document.createElement('div');
  title.className = 'ruleset-title';

  const name = document.createElement('span');
  name.className = 'ruleset-name';
  name.textContent = set.name;
  title.appendChild(name);
  title.appendChild(
    makeBadge(t('rules_domains_count', { count: set.domains.length }), 'muted')
  );
  const targetBadge = makeBadge(
    ruleSetTargetText(set),
    ruleSetTargetText(set).startsWith('⚠') ? 'warn' : 'muted'
  );
  title.appendChild(targetBadge);
  if (!set.enabled) title.appendChild(makeBadge(t('rules_disabled'), 'warn'));

  const meta = document.createElement('div');
  meta.className = 'ruleset-meta';
  meta.textContent = set.enabled
    ? t('rules_meta_enabled')
    : t('rules_meta_disabled');

  main.appendChild(title);
  main.appendChild(meta);

  const actions = document.createElement('div');
  actions.className = 'ruleset-actions';

  const toggleLabel = document.createElement('label');
  toggleLabel.className = 'switch switch-sm';
  toggleLabel.title = set.enabled
    ? t('rules_toggle_off')
    : t('rules_toggle_on');
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.checked = set.enabled;
  toggle.setAttribute(
    'aria-label',
    `${set.name} · ${t('rules_toggle')}`
  );
  toggle.addEventListener('change', () => {
    toggleRuleSet(set.id, toggle.checked);
  });
  const toggleText = document.createElement('span');
  toggleText.textContent = t('rules_toggle');
  toggleLabel.appendChild(toggle);
  toggleLabel.appendChild(toggleText);
  actions.appendChild(toggleLabel);

  const manage = document.createElement('button');
  manage.type = 'button';
  manage.className = 'btn small ghost';
  manage.textContent = t('rules_manage');
  manage.addEventListener('click', () => openRuleSetPage(set.id));
  actions.appendChild(manage);

  const rename = document.createElement('button');
  rename.type = 'button';
  rename.className = 'btn small ghost';
  rename.textContent = t('rules_rename');
  rename.addEventListener('click', () => openRuleSetDialog(set));
  actions.appendChild(rename);

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn small danger';
  remove.textContent = t('common_delete');
  remove.addEventListener('click', () => deleteRuleSet(set.id));
  actions.appendChild(remove);

  card.appendChild(main);
  card.appendChild(actions);
  return card;
}

function renderRuleSets() {
  ruleSetList.textContent = '';
  state.ruleSets.forEach((set) => {
    ruleSetList.appendChild(createRuleSetCard(set));
  });
  ruleSetList.hidden = state.ruleSets.length === 0;
  emptyRuleSets.hidden = state.ruleSets.length > 0;
}

function renderRules() {
  if (!state) return;
  renderRulesDefaultTarget();
  renderRuleSets();
}

function renderStatus() {
  if (!state) return;
  const active = activeProfile(state);
  const isError = status && status.ok === false;
  const levelWarning =
    levelOfControl === 'controlled_by_other_extensions'
      ? t('status_warning_other')
      : levelOfControl === 'not_controllable'
        ? t('status_warning_locked')
        : '';

  headDot.classList.remove('ok', 'warn', 'error');
  if (isError) headDot.classList.add('error');
  else if (levelWarning) headDot.classList.add('warn');
  else headDot.classList.add('ok');

  headStatus.textContent = isError
    ? status.message || t('status_apply_failed')
    : status && status.message
      ? status.message
      : describeState(state, active);

  if (state.mode === 'manual' && active) {
    statusMode.textContent = t('status_mode_manual', {
      name: active.name || t('common_unknown'),
    });
  } else if (state.mode === 'rules') {
    const enabledSets = state.ruleSets.filter(
      (set) => set.enabled && set.domains.length > 0
    ).length;
    statusMode.textContent = enabledSets
      ? t('status_mode_rules', { count: enabledSets })
      : t('status_mode_rules_none');
  } else {
    statusMode.textContent = modeLabel(state.mode);
  }

  statusControl.textContent = levelOfControl
    ? t(CONTROL_KEYS[levelOfControl] || 'common_unknown')
    : t('common_unknown');

  statusMessage.textContent = status && status.message ? status.message : '—';
  statusTime.textContent = status && status.at ? formatDateTime(status.at) : '—';

  const hint = isError ? status.message : levelWarning;
  statusHint.hidden = !hint;
  statusHint.textContent = hint || '';
}

/* ------------------------------------------------------------------ */
/* 操作                                                                */
/* ------------------------------------------------------------------ */

async function changeMode(mode) {
  if (!state || state.mode === mode) return;
  if (mode === 'manual' && state.profiles.length === 0) {
    pendingMode = mode;
    openEditor(null);
    showToast(t('popup_no_profiles'));
    return;
  }
  state = await setState({ ...state, mode });
  render();
  if (mode === 'rules' && !state.ruleSets.length) {
    showToast(t('mode_rules_switched_no_sets'));
  } else {
    showToast(t('mode_switched', { mode: modeLabel(mode) }));
  }
}

async function activateProfile(id) {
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
      ? t('profile_default_toast', { name: label })
      : t('profile_enabled_toast', { name: label })
  );
}

/* ------------------------------------------------------------------ */
/* 导入 / 导出                                                         */
/* ------------------------------------------------------------------ */

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_IMPORT_PROFILES = 500;

function profileKey(profile) {
  return JSON.stringify([
    (profile.name || '').trim().toLowerCase(),
    profile.protocol,
    (profile.host || '').toLowerCase(),
    Number(profile.port),
    profile.username || '',
    profile.password || '',
  ]);
}

function exportProfiles() {
  if (!state) return;
  if (!state.profiles.length) {
    showToast(t('profile_export_empty'), true);
    return;
  }

  const hasCredentials = state.profiles.some((p) => p.username || p.password);
  if (
    hasCredentials &&
    !window.confirm(
      t('profile_export_confirm_credentials')
    )
  ) {
    return;
  }

  const payload = {
    app: 'SupperProxy',
    schema: 1,
    exportedAt: new Date().toISOString(),
    profiles: state.profiles.map((p) => ({
      name: p.name,
      protocol: p.protocol,
      host: p.host,
      port: p.port,
      username: p.username,
      password: p.password,
      bypass: p.bypass,
      tlsMin: p.tlsMin,
    })),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')
    .replace('T', '-');
  const link = document.createElement('a');
  link.href = url;
  link.download = `supperproxy-profiles-${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);

  showToast(t('profile_exported', { count: state.profiles.length }));
}

async function importProfilesFromFile(file) {
  if (!state || !file) return;

  if (file.size > MAX_IMPORT_BYTES) {
    showToast(t('profile_import_too_large'), true);
    return;
  }

  let data;
  try {
    data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
  } catch {
    showToast(t('profile_import_bad_json'), true);
    return;
  }

  const list = Array.isArray(data)
    ? data
    : data && Array.isArray(data.profiles)
      ? data.profiles
      : null;

  if (!list) {
    showToast(t('profile_import_bad_format'), true);
    return;
  }
  if (list.length > MAX_IMPORT_PROFILES) {
    showToast(t('profile_import_too_many', { count: MAX_IMPORT_PROFILES }), true);
    return;
  }

  const existingKeys = new Set(state.profiles.map(profileKey));
  const imported = [];
  let skipped = 0;

  for (const raw of list) {
    if (!raw || typeof raw !== 'object') {
      skipped += 1;
      continue;
    }

    const port = Number(raw.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      skipped += 1;
      continue;
    }

    const profile = normalizeProfile(raw);
    if (!profile) {
      skipped += 1;
      continue;
    }

    // 导入时始终生成新 id，避免与现有配置冲突。
    profile.id = newId();
    profile.updatedAt = Date.now();
    if (!profile.name) {
      profile.name = t('imported_profile_name', {
        number: imported.length + 1,
      });
    }

    if (Object.keys(validateProfile(profile)).length) {
      skipped += 1;
      continue;
    }

    const key = profileKey(profile);
    if (existingKeys.has(key)) {
      skipped += 1;
      continue;
    }
    existingKeys.add(key);
    imported.push(profile);
  }

  if (!imported.length) {
    showToast(
      skipped
        ? t('profile_import_none', { count: skipped })
        : t('profile_import_empty'),
      true
    );
    return;
  }

  const summary = [
    t('profile_import_found', { count: imported.length }),
    skipped ? t('profile_import_skipped', { count: skipped }) : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (!window.confirm(t('profile_import_confirm', { summary }))) return;

  const next = { ...state, profiles: [...state.profiles, ...imported] };
  if (!next.activeProfileId) next.activeProfileId = imported[0].id;

  state = await setState(next);
  render();
  showToast(t('profile_imported', { count: imported.length }));
}

async function deleteProfile(id) {
  if (!state) return;
  const profile = state.profiles.find((p) => p.id === id);
  if (!profile) return;
  const label = profile.name || t('common_unknown');
  const boundSets = state.ruleSets.filter(
    (set) => set.target.mode === 'manual' && set.target.profileId === id
  ).length;
  const fallbackBound =
    state.rulesDefaultTarget.mode === 'manual' &&
    state.rulesDefaultTarget.profileId === id;

  const notes = [];
  if (boundSets) {
    notes.push(t('profile_delete_note_sets', { count: boundSets }));
  }
  if (fallbackBound) {
    notes.push(t('profile_delete_note_fallback'));
  }

  const message = notes.length
    ? t('profile_confirm_delete_with_notes', {
        name: label,
        notes: notes.join('\n'),
      })
    : t('profile_confirm_delete', { name: label });
  if (!window.confirm(message)) return;

  const profiles = state.profiles.filter((p) => p.id !== id);
  const next = { ...state, profiles };
  if (next.activeProfileId === id) {
    next.activeProfileId = profiles.length ? profiles[0].id : null;
  }
  if (!profiles.length && next.mode === 'manual') {
    next.mode = 'system';
  }

  next.ruleSets = next.ruleSets.map((set) => {
    if (set.target.mode === 'manual' && set.target.profileId === id) {
      return { ...set, target: { mode: 'direct' } };
    }
    return set;
  });

  if (fallbackBound) {
    const fallbackProfileId =
      next.activeProfileId || (profiles[0] ? profiles[0].id : null);
    next.rulesDefaultTarget = fallbackProfileId
      ? { mode: 'manual', profileId: fallbackProfileId }
      : { mode: 'direct' };
  }

  state = await setState(next);
  render();
  const extras = [];
  if (boundSets) {
    extras.push(t('profile_delete_extra_sets', { count: boundSets }));
  }
  if (fallbackBound) extras.push(t('profile_delete_extra_fallback'));
  showToast(
    extras.length
      ? t('profile_deleted_with_extras', {
          name: label,
          extras: extras.join(' · '),
        })
      : t('profile_deleted', { name: label })
  );
}

/* ------------------------------------------------------------------ */
/* 域名规则集合操作                                                    */
/* ------------------------------------------------------------------ */

function openRuleSetDialog(set = null) {
  if (!state) return;
  editingRuleSetId = set ? set.id : null;
  ruleSetDialogTitle.textContent = set
    ? t('rules_dialog_rename')
    : t('rules_dialog_new');
  ruleSetName.value = set ? set.name : '';
  ruleSetNameError.textContent = '';
  ruleSetName.classList.remove('invalid');
  ruleSetDialog.showModal();
  setTimeout(() => {
    ruleSetName.focus();
    ruleSetName.select();
  }, 40);
}

function validateRuleSetName(name, editingId) {
  if (!name) return t('rules_name_required');
  if (name.length > 40) return t('rules_name_too_long');
  const lower = name.toLowerCase();
  if (
    state.ruleSets.some(
      (set) => set.id !== editingId && set.name.toLowerCase() === lower
    )
  ) {
    return t('rules_name_duplicate');
  }
  return '';
}

async function saveRuleSet(event) {
  event.preventDefault();
  if (!state) return;

  const name = ruleSetName.value.trim();
  const error = validateRuleSetName(name, editingRuleSetId);
  if (error) {
    ruleSetNameError.textContent = error;
    ruleSetName.classList.add('invalid');
    ruleSetName.focus();
    return;
  }

  const wasEditing = Boolean(editingRuleSetId);
  let ruleSets;
  if (editingRuleSetId) {
    ruleSets = state.ruleSets.map((set) =>
      set.id === editingRuleSetId ? { ...set, name } : set
    );
  } else {
    ruleSets = [
      ...state.ruleSets,
      {
        ...defaultRuleSet(),
        name,
        target: defaultRuleSetTarget(),
        enabled: true,
      },
    ];
  }

  state = await setState({ ...state, ruleSets });
  render();
  ruleSetDialog.close();
  showToast(wasEditing ? t('rules_renamed') : t('rules_created'));
}

async function toggleRuleSet(id, enabled) {
  if (!state) return;
  const ruleSets = state.ruleSets.map((set) =>
    set.id === id ? { ...set, enabled } : set
  );
  state = await setState({ ...state, ruleSets });
  render();
  showToast(enabled ? t('rules_toggle_on') : t('rules_toggle_off'));
}

async function deleteRuleSet(id) {
  if (!state) return;
  const set = state.ruleSets.find((item) => item.id === id);
  if (!set) return;

  if (
    !window.confirm(
      t('rules_confirm_delete', {
        name: set.name,
        count: set.domains.length,
      })
    )
  ) {
    return;
  }

  const ruleSets = state.ruleSets.filter((item) => item.id !== id);
  state = await setState({ ...state, ruleSets });
  render();
  showToast(t('rules_deleted', { name: set.name }));
}

/* ------------------------------------------------------------------ */
/* 集合导入 / 导出 与 全量备份                                         */
/* ------------------------------------------------------------------ */

function fileStamp() {
  return new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')
    .replace('T', '-');
}

function downloadJson(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function exportTarget(target) {
  if (!target || target.mode !== 'manual') return { mode: 'direct' };
  const index = state.profiles.findIndex(
    (profile) => profile.id === target.profileId
  );
  const profile = index >= 0 ? state.profiles[index] : null;
  return {
    mode: 'manual',
    profileId: target.profileId,
    profileName: profile ? profile.name : '',
    profileIndex: index >= 0 ? index + 1 : null,
  };
}

function resolveImportedTarget(rawTarget, warnings) {
  const target = rawTarget && typeof rawTarget === 'object' ? rawTarget : {};

  if (target.mode === 'manual') {
    const wantedName =
      typeof target.profileName === 'string' ? target.profileName.trim() : '';
    let profile = null;
    let matched = false;

    if (typeof target.profileId === 'string' && target.profileId) {
      profile =
        state.profiles.find((item) => item.id === target.profileId) || null;
      matched = Boolean(profile);
    }
    if (!profile && wantedName) {
      const lower = wantedName.toLowerCase();
      profile =
        state.profiles.find((item) => item.name === wantedName) ||
        state.profiles.find((item) => item.name.toLowerCase() === lower) ||
        null;
      matched = Boolean(profile);
    }
    if (!profile && Number.isInteger(target.profileIndex)) {
      profile = state.profiles[target.profileIndex - 1] || null;
    }
    if (!profile) {
      profile = activeProfile(state) || state.profiles[0] || null;
    }

    if (!profile) {
      warnings.push(t('rules_target_no_profile'));
      return { mode: 'direct' };
    }
    if (!matched) {
      warnings.push(
        t('rules_target_fallback', {
          wanted: wantedName || t('common_unknown'),
          profile: profile.name || t('common_unknown'),
        })
      );
    }
    return { mode: 'manual', profileId: profile.id };
  }

  if (target.mode === 'system') {
    warnings.push(t('rules_target_system_unsupported'));
  }
  return { mode: 'direct' };
}

function parseImportedRuleSets(rawSets) {
  const warnings = [];
  const imported = [];
  const byName = new Map();
  const usedKeys = new Set();
  let invalidDomains = 0;
  let duplicateDomains = 0;

  rawSets.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return;

    let name = String(raw.name || '').trim().slice(0, 40);
    if (!name) name = t('imported_set_name', { number: index + 1 });
    const lower = name.toLowerCase();

    let entry = byName.get(lower);
    if (!entry) {
      entry = {
        name,
        target: resolveImportedTarget(raw.target, warnings),
        enabled: raw.enabled !== false,
        domains: [],
      };
      byName.set(lower, entry);
      imported.push(entry);
    }

    const domains = Array.isArray(raw.domains) ? raw.domains : [];
    domains.forEach((candidate) => {
      if (typeof candidate !== 'string') {
        invalidDomains += 1;
        return;
      }
      const pattern = normalizePattern(candidate);
      if (!pattern || validateRulePattern(pattern)) {
        invalidDomains += 1;
        return;
      }
      const key = domainRuleKey(pattern);
      if (usedKeys.has(key)) {
        duplicateDomains += 1;
        return;
      }
      usedKeys.add(key);
      entry.domains.push(pattern);
    });
  });

  return { imported, warnings, invalidDomains, duplicateDomains };
}

function exportRuleSets() {
  if (!state) return;
  if (!state.ruleSets.length) {
    showToast(t('rules_export_empty'), true);
    return;
  }

  downloadJson(`supperproxy-rulesets-${fileStamp()}.json`, {
    app: 'SupperProxy',
    type: 'rule-sets',
    schema: 1,
    exportedAt: new Date().toISOString(),
    ruleSets: state.ruleSets.map((set) => ({
      name: set.name,
      enabled: set.enabled,
      target: exportTarget(set.target),
      domains: set.domains,
    })),
  });

  showToast(t('rules_exported', { count: state.ruleSets.length }));
}

async function importRuleSetsFromFile(file) {
  if (!state || !file) return;

  if (file.size > 5 * 1024 * 1024) {
    showToast(t('backup_error_too_large'), true);
    return;
  }

  let data;
  try {
    data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
  } catch {
    showToast(t('profile_import_bad_json'), true);
    return;
  }

  let rawSets = null;
  if (Array.isArray(data)) {
    if (data.every((item) => item && typeof item === 'object')) {
      rawSets = data;
    } else {
      showToast(t('rules_import_domains_array'), true);
      return;
    }
  } else if (data && typeof data === 'object') {
    if (Array.isArray(data.ruleSets)) {
      rawSets = data.ruleSets;
    } else if (Array.isArray(data.domains)) {
      rawSets = [data];
    }
  }

  if (!rawSets) {
    showToast(t('rules_import_bad_format'), true);
    return;
  }
  if (rawSets.length > 100) {
    showToast(t('rules_import_too_many', { count: 100 }), true);
    return;
  }

  const result = parseImportedRuleSets(rawSets);
  if (!result.imported.length) {
    showToast(t('rules_import_none'), true);
    return;
  }

  const incomingNames = new Set(
    result.imported.map((set) => set.name.toLowerCase())
  );
  const usedKeys = new Set();
  state.ruleSets.forEach((set) => {
    if (incomingNames.has(set.name.toLowerCase())) return;
    set.domains.forEach((domain) => usedKeys.add(domainRuleKey(domain)));
  });

  const updates = new Map();
  let addedSets = 0;
  let updatedSets = 0;
  let addedDomains = 0;
  let skippedDomains = 0;

  result.imported.forEach((item) => {
    const lower = item.name.toLowerCase();
    const existing = findRuleSetByName(state.ruleSets, item.name);
    const domains = [];

    item.domains.forEach((pattern) => {
      const key = domainRuleKey(pattern);
      if (usedKeys.has(key)) {
        skippedDomains += 1;
        return;
      }
      usedKeys.add(key);
      domains.push(pattern);
    });

    const nextSet = existing
      ? {
          ...existing,
          name: item.name,
          enabled: item.enabled,
          target: item.target,
          domains:
            domains.length === 0 && item.domains.length > 0
              ? existing.domains
              : domains,
        }
      : {
          ...defaultRuleSet(),
          name: item.name,
          enabled: item.enabled,
          target: item.target,
          domains,
        };

    updates.set(lower, nextSet);
    if (existing) updatedSets += 1;
    else addedSets += 1;
    addedDomains += domains.length;
  });

  const summary = [
    t('rules_import_found', {
      total: result.imported.length,
      added: addedSets,
      updated: updatedSets,
    }),
    t('rules_import_domains', { count: addedDomains }),
    result.invalidDomains
      ? t('rules_import_skipped_invalid', { count: result.invalidDomains })
      : '',
    result.duplicateDomains
      ? t('rules_import_skipped_duplicate', { count: result.duplicateDomains })
      : '',
    skippedDomains
      ? t('rules_import_skipped_other', { count: skippedDomains })
      : '',
    result.warnings.length ? result.warnings.slice(0, 2).join('; ') : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (!window.confirm(t('rules_import_confirm', { summary }))) return;

  const ruleSets = [];
  const seen = new Set();
  state.ruleSets.forEach((set) => {
    const lower = set.name.toLowerCase();
    if (updates.has(lower)) {
      if (!seen.has(lower)) {
        ruleSets.push(updates.get(lower));
        seen.add(lower);
      }
    } else {
      ruleSets.push(set);
    }
  });
  updates.forEach((set, lower) => {
    if (!seen.has(lower)) ruleSets.push(set);
  });

  state = await setState({ ...state, ruleSets });
  render();
  showToast(t('rules_imported', { count: result.imported.length }));
}

async function exportAllConfig() {
  if (!state) return;

  const hasCredentials = state.profiles.some(
    (profile) => profile.username || profile.password
  );
  if (
    hasCredentials &&
    !window.confirm(
      t('backup_export_confirm')
    )
  ) {
    return;
  }

  downloadJson(`supperproxy-backup-${fileStamp()}.json`, {
    app: 'SupperProxy',
    type: 'full-backup',
    schema: 1,
    exportedAt: new Date().toISOString(),
    version: chrome.runtime.getManifest().version,
    state,
  });

  showToast(t('backup_exported'));
}

async function importAllConfig(file) {
  if (!state || !file) return;

  if (file.size > 5 * 1024 * 1024) {
    showToast(t('backup_error_too_large'), true);
    return;
  }

  let data;
  try {
    data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
  } catch {
    showToast(t('profile_import_bad_json'), true);
    return;
  }

  const rawState =
    data && typeof data === 'object' && data.state && typeof data.state === 'object'
      ? data.state
      : null;
  if (!rawState || typeof rawState !== 'object' || !Array.isArray(rawState.profiles)) {
    showToast(t('backup_error_format'), true);
    return;
  }

  if (
    !window.confirm(
      t('backup_import_confirm')
    )
  ) {
    return;
  }

  state = await setState(normalizeState(rawState));
  render();
  refreshControl().then(renderStatus);
  showToast(t('backup_imported'));
}

/* ------------------------------------------------------------------ */
/* 编辑器                                                              */
/* ------------------------------------------------------------------ */

function clearErrors() {
  form.querySelectorAll('[data-error-for]').forEach((el) => {
    el.textContent = '';
  });
  form.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
}

function showErrors(errors) {
  clearErrors();
  const map = {
    name: fields.name,
    host: fields.host,
    port: fields.port,
    username: fields.username,
  };
  Object.entries(errors).forEach(([key, message]) => {
    const errorEl = form.querySelector(`[data-error-for="${key}"]`);
    if (errorEl) errorEl.textContent = message;
    if (map[key]) map[key].classList.add('invalid');
  });
  const firstKey = Object.keys(errors)[0];
  if (firstKey && map[firstKey]) map[firstKey].focus();
}

function updateTlsVisibility() {
  tlsBox.hidden = fields.protocol.value !== 'https';
}

function resetPasswordReveal() {
  fields.password.type = 'password';
  togglePassword.textContent = t('profile_show');
}

function openEditor(profile) {
  editingId = profile ? profile.id : null;
  dialogTitle.textContent = profile
    ? t('profile_edit_title')
    : t('profile_new_title');
  form.reset();
  clearErrors();

  const draft = profile || {
    ...defaultProfile(),
    bypass: DEFAULT_BYPASS,
  };

  fields.name.value = draft.name || '';
  fields.protocol.value = draft.protocol || 'http';
  fields.host.value = draft.host || '';
  fields.port.value = draft.port || 8080;
  fields.username.value = draft.username || '';
  fields.password.value = draft.password || '';
  fields.bypass.value = draft.bypass ?? DEFAULT_BYPASS;
  fields.tlsMin.value = draft.tlsMin || '';

  updateTlsVisibility();
  resetPasswordReveal();

  dialog.showModal();
  setTimeout(() => fields.name.focus(), 40);
}

async function saveProfile(event) {
  event.preventDefault();
  if (!state) return;

  const existing = editingId
    ? state.profiles.find((p) => p.id === editingId)
    : null;

  const draft = {
    ...(existing || defaultProfile()),
    id: existing ? existing.id : newId(),
    name: fields.name.value.trim(),
    protocol: fields.protocol.value,
    host: fields.host.value.trim(),
    port: Number(fields.port.value),
    username: fields.username.value.trim(),
    password: fields.password.value,
    bypass: fields.bypass.value,
    tlsMin: fields.tlsMin.value,
    updatedAt: Date.now(),
  };

  const errors = validateProfile(draft);
  if (Object.keys(errors).length) {
    showErrors(errors);
    return;
  }

  const profiles = existing
    ? state.profiles.map((p) => (p.id === existing.id ? draft : p))
    : [...state.profiles, draft];

  const next = { ...state, profiles };
  if (!next.activeProfileId) next.activeProfileId = draft.id;
  if (pendingMode) {
    next.mode = pendingMode;
    pendingMode = null;
  }

  state = await setState(next);
  render();
  dialog.close();
  showToast(existing ? t('profile_updated') : t('profile_created'));
}

/* ------------------------------------------------------------------ */
/* 事件绑定                                                            */
/* ------------------------------------------------------------------ */

modeCards.forEach((card) => {
  card.addEventListener('click', () => changeMode(card.dataset.mode));
});

document.getElementById('addProfile').addEventListener('click', () => openEditor(null));
document.getElementById('addProfileEmpty').addEventListener('click', () => openEditor(null));
document.getElementById('closeDialog').addEventListener('click', () => dialog.close());
document.getElementById('cancelDialog').addEventListener('click', () => dialog.close());

document.getElementById('exportProfiles').addEventListener('click', exportProfiles);

const importFile = document.getElementById('importFile');
document.getElementById('importProfiles').addEventListener('click', () => {
  importFile.click();
});
importFile.addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  // 清空 value，允许连续导入同一个文件。
  event.target.value = '';
  importProfilesFromFile(file).catch((error) => {
    showToast(error && error.message ? error.message : String(error), true);
  });
});

exportRuleSetsButton.addEventListener('click', exportRuleSets);
importRuleSetsButton.addEventListener('click', () => importRuleSetsFile.click());
importRuleSetsFile.addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  importRuleSetsFromFile(file).catch((error) => {
    showToast(error && error.message ? error.message : String(error), true);
  });
});

exportAllButton.addEventListener('click', exportAllConfig);
importAllButton.addEventListener('click', () => importAllFile.click());
importAllFile.addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  importAllConfig(file).catch((error) => {
    showToast(error && error.message ? error.message : String(error), true);
  });
});

languageSelect.addEventListener('change', async () => {
  await setLanguagePreference(languageSelect.value);
  location.reload();
});

rulesDefaultTargetSelect.addEventListener('change', () => {
  changeRulesDefaultTarget(rulesDefaultTargetSelect.value);
});

newRuleSetButton.addEventListener('click', () => openRuleSetDialog());
newRuleSetEmptyButton.addEventListener('click', () => openRuleSetDialog());

ruleSetForm.addEventListener('submit', saveRuleSet);
ruleSetName.addEventListener('input', () => {
  ruleSetNameError.textContent = '';
  ruleSetName.classList.remove('invalid');
});
document.getElementById('closeRuleSetDialog').addEventListener('click', () => ruleSetDialog.close());
document.getElementById('cancelRuleSetDialog').addEventListener('click', () => ruleSetDialog.close());
ruleSetDialog.addEventListener('click', (event) => {
  if (event.target === ruleSetDialog) ruleSetDialog.close();
});
ruleSetDialog.addEventListener('close', () => {
  editingRuleSetId = null;
});

fields.protocol.addEventListener('change', updateTlsVisibility);

togglePassword.addEventListener('click', () => {
  const reveal = fields.password.type === 'password';
  fields.password.type = reveal ? 'text' : 'password';
  togglePassword.textContent = reveal ? t('profile_hide') : t('profile_show');
});

form.addEventListener('submit', saveProfile);

dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});

dialog.addEventListener('close', () => {
  pendingMode = null;
});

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

try {
  chrome.proxy.settings.onChange.addListener(() => {
    refreshControl().then(renderStatus);
  });
} catch {
  /* 某些版本不支持，忽略 */
}

window.addEventListener('focus', () => {
  refreshControl().then(renderStatus);
});

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */

async function refreshControl() {
  const details = await proxyGet();
  levelOfControl = details ? details.levelOfControl : null;
}

async function init() {
  await initI18n();
  applyTranslations();
  renderLanguageSelect();

  [state, status] = await Promise.all([getState(), getStatus()]);
  await refreshControl();
  render();

  if (location.hash === '#new' || location.hash === '#new-rules') {
    if (location.hash === '#new-rules') pendingMode = 'rules';
    history.replaceState(null, '', location.pathname);
    openEditor(null);
  }
}

init().catch((error) => {
  headStatus.textContent = error.message || String(error);
  headDot.classList.add('error');
});
