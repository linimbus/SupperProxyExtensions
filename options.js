import {
  STORAGE_KEY,
  STATUS_KEY,
  MODE_LABELS,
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

const form = document.getElementById('profileForm');
const dialog = document.getElementById('profileDialog');
const dialogTitle = document.getElementById('dialogTitle');
const profileList = document.getElementById('profileList');
const emptyProfiles = document.getElementById('emptyProfiles');
const modeCards = Array.from(document.querySelectorAll('.mode-card'));
const modeNote = document.getElementById('modeNote');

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

const CONTROL_LABELS = {
  controlled_by_this_extension: '本扩展已接管',
  controllable_by_this_extension: '未被接管',
  controlled_by_other_extensions: '被其他扩展接管',
  not_controllable: '被系统策略锁定',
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

function formatTime(timestamp) {
  if (!timestamp) return '—';
  try {
    return new Date(timestamp).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return '—';
  }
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

function render() {
  if (!state) return;
  const active = activeProfile(state);

  modeCards.forEach((card) => {
    const isActive = card.dataset.mode === state.mode;
    card.classList.toggle('active', isActive);
    card.setAttribute('aria-checked', String(isActive));
  });

  if (state.mode === 'manual' && !active) {
    modeNote.textContent = '代理模式还没有可用配置，请先新建一个。';
  } else if (state.mode === 'manual') {
    modeNote.textContent = `当前使用：${active.name || '未命名配置'}（${PROTOCOL_LABELS[active.protocol]} ${profileEndpoint(active)}）`;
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
      modeNote.textContent = '规则未匹配去向绑定的代理配置已删除，请重新选择。';
    } else if (!activeSets) {
      modeNote.textContent = `规则模式下还没有启用的集合，所有流量使用${fallback}。`;
    } else {
      modeNote.textContent = `规则模式：按 ${activeSets} 个集合分流，未匹配时使用${fallback}。`;
    }
  } else if (state.mode === 'direct') {
    modeNote.textContent = '直连模式下，浏览器不会使用任何代理。';
  } else {
    modeNote.textContent = '系统代理模式下，浏览器使用操作系统配置的代理。';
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
    name.textContent = profile.name || '未命名配置';
    title.appendChild(name);
    title.appendChild(makeBadge(PROTOCOL_LABELS[profile.protocol], 'protocol-' + profile.protocol));
    if (profile.username) title.appendChild(makeBadge('认证', 'muted'));
    if (profile.protocol === 'https' && profile.tlsMin) {
      title.appendChild(
        makeBadge(`TLS ${profile.tlsMin}`, 'muted', '该选项需配合本地代理助手生效')
      );
    }
    if (
      state.mode === 'rules' &&
      state.rulesDefaultTarget.mode === 'manual' &&
      state.rulesDefaultTarget.profileId === profile.id
    ) {
      title.appendChild(makeBadge('默认', 'muted', '规则未匹配时使用此配置'));
    }


    const meta = document.createElement('div');
    meta.className = 'profile-meta';
    const bypassCount = profile.bypass
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean).length;
    const parts = [
      profileEndpoint(profile),
      bypassCount ? `${bypassCount} 条绕过规则` : '无绕过规则',
      profile.username ? '代理认证' : '无认证',
    ];
    meta.textContent = parts.join(' · ');

    info.appendChild(title);
    info.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'profile-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn small ghost';
    editBtn.textContent = '编辑';
    editBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      openEditor(profile);
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn small danger';
    deleteBtn.textContent = '删除';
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
  return `代理 ${index + 1} · ${profile.name || profileEndpoint(profile) || '未命名配置'}`;
}

function ruleSetTargetText(set) {
  if (!set.target || set.target.mode !== 'manual') return '直连';
  const index = state.profiles.findIndex(
    (profile) => profile.id === set.target.profileId
  );
  if (index < 0) return '⚠ 配置已删除';
  return manualTargetLabel(state.profiles[index], index);
}

function rulesFallbackName() {
  if (!state) return '直连';
  const target = state.rulesDefaultTarget;
  if (!target || target.mode !== 'manual') return '直连';
  const profile = state.profiles.find((item) => item.id === target.profileId);
  return profile ? profile.name || '未命名配置' : '直连（原配置已删除）';
}

function rulesFallbackText() {
  const name = rulesFallbackName();
  return name === '直连' || name.startsWith('直连（')
    ? name
    : `「${name}」`;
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

  addOption('direct', '直连');
  addOption('system', '系统代理（PAC 不支持按域名切换）', true);

  const target = state.rulesDefaultTarget;
  const currentProfile =
    target.mode === 'manual'
      ? state.profiles.find((profile) => profile.id === target.profileId)
      : null;

  if (target.mode === 'manual' && !currentProfile) {
    addOption(
      `manual:${target.profileId}`,
      '⚠ 原绑定的配置已删除，请重新选择'
    );
  }

  state.profiles.forEach((profile, index) => {
    addOption(`manual:${profile.id}`, manualTargetLabel(profile, index));
  });

  rulesDefaultTargetSelect.disabled = false;
  rulesDefaultTargetSelect.value = targetValue(target);

  if (target.mode === 'manual' && !currentProfile) {
    rulesDefaultHint.textContent =
      '未匹配去向绑定的代理配置已不存在，请重新选择。';
    rulesDefaultHint.classList.add('warn');
  } else if (currentProfile) {
    rulesDefaultHint.textContent = `未命中任何集合的域名使用「${currentProfile.name || '未命名配置'}」。`;
  } else {
    rulesDefaultHint.textContent = '未命中任何集合的域名直接连接。';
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
  showToast('已更新未匹配时的去向');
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
    makeBadge(`${set.domains.length} 个域名`, 'muted')
  );
  const targetBadge = makeBadge(
    ruleSetTargetText(set),
    ruleSetTargetText(set).startsWith('⚠') ? 'warn' : 'muted'
  );
  title.appendChild(targetBadge);
  if (!set.enabled) title.appendChild(makeBadge('已停用', 'warn'));

  const meta = document.createElement('div');
  meta.className = 'ruleset-meta';
  meta.textContent = set.enabled
    ? '参与规则模式分流'
    : '当前不参与规则模式分流';

  main.appendChild(title);
  main.appendChild(meta);

  const actions = document.createElement('div');
  actions.className = 'ruleset-actions';

  const toggleLabel = document.createElement('label');
  toggleLabel.className = 'switch switch-sm';
  toggleLabel.title = set.enabled ? '停用该集合' : '启用该集合';
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.checked = set.enabled;
  toggle.setAttribute('aria-label', `${set.name} 启用状态`);
  toggle.addEventListener('change', () => {
    toggleRuleSet(set.id, toggle.checked);
  });
  const toggleText = document.createElement('span');
  toggleText.textContent = '启用';
  toggleLabel.appendChild(toggle);
  toggleLabel.appendChild(toggleText);
  actions.appendChild(toggleLabel);

  const manage = document.createElement('button');
  manage.type = 'button';
  manage.className = 'btn small ghost';
  manage.textContent = '管理域名';
  manage.addEventListener('click', () => openRuleSetPage(set.id));
  actions.appendChild(manage);

  const rename = document.createElement('button');
  rename.type = 'button';
  rename.className = 'btn small ghost';
  rename.textContent = '重命名';
  rename.addEventListener('click', () => openRuleSetDialog(set));
  actions.appendChild(rename);

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn small danger';
  remove.textContent = '删除';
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
      ? '代理设置被其他扩展接管，本扩展的切换可能不会生效。'
      : levelOfControl === 'not_controllable'
        ? '代理设置被系统策略锁定，本扩展无法修改。'
        : '';

  headDot.classList.remove('ok', 'warn', 'error');
  if (isError) headDot.classList.add('error');
  else if (levelWarning) headDot.classList.add('warn');
  else headDot.classList.add('ok');

  headStatus.textContent = isError
    ? status.message || '代理应用失败'
    : status && status.message
      ? status.message
      : describeState(state, active);

  if (state.mode === 'manual' && active) {
    statusMode.textContent = `代理模式 · ${active.name || '未命名配置'}`;
  } else if (state.mode === 'rules') {
    const enabledSets = state.ruleSets.filter(
      (set) => set.enabled && set.domains.length > 0
    ).length;
    statusMode.textContent = enabledSets
      ? `规则模式 · ${enabledSets} 个集合`
      : '规则模式';
  } else {
    statusMode.textContent = MODE_LABELS[state.mode];
  }

  statusControl.textContent = levelOfControl
    ? CONTROL_LABELS[levelOfControl] || levelOfControl
    : '未知';

  statusMessage.textContent = status && status.message ? status.message : '—';
  statusTime.textContent = status && status.at ? formatTime(status.at) : '—';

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
    showToast('请先创建一个代理配置');
    return;
  }
  state = await setState({ ...state, mode });
  render();
  if (mode === 'rules' && !state.ruleSets.length) {
    showToast('已切换到规则模式（暂无规则集合）');
  } else {
    showToast(`已切换到${MODE_LABELS[mode]}`);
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
  const label = profile ? profile.name || '未命名配置' : '';
  showToast(
    keepRules
      ? `已将「${label}」设为未匹配时的去向`
      : `已启用「${label}」`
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
    showToast('没有可导出的配置', true);
    return;
  }

  const hasCredentials = state.profiles.some((p) => p.username || p.password);
  if (
    hasCredentials &&
    !window.confirm(
      '导出文件将包含代理用户名和密码（明文），请妥善保管。\n\n确定继续导出吗？'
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

  showToast(`已导出 ${state.profiles.length} 个配置`);
}

async function importProfilesFromFile(file) {
  if (!state || !file) return;

  if (file.size > MAX_IMPORT_BYTES) {
    showToast('文件过大，最大支持 2 MB', true);
    return;
  }

  let data;
  try {
    data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
  } catch {
    showToast('JSON 解析失败，请检查文件内容', true);
    return;
  }

  const list = Array.isArray(data)
    ? data
    : data && Array.isArray(data.profiles)
      ? data.profiles
      : null;

  if (!list) {
    showToast('文件格式不正确：缺少 profiles 数组', true);
    return;
  }
  if (list.length > MAX_IMPORT_PROFILES) {
    showToast(`单次最多导入 ${MAX_IMPORT_PROFILES} 个配置`, true);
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
    if (!profile.name) profile.name = `导入配置 ${imported.length + 1}`;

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
      skipped ? `没有可导入的配置（跳过 ${skipped} 项）` : '文件中没有配置',
      true
    );
    return;
  }

  const message = [
    `找到 ${imported.length} 个可导入配置。`,
    skipped ? `已跳过 ${skipped} 个无效或重复项。` : '',
    '',
    '导入后会追加到现有配置列表，确定继续吗？',
  ]
    .filter(Boolean)
    .join('\n');

  if (!window.confirm(message)) return;

  const next = { ...state, profiles: [...state.profiles, ...imported] };
  if (!next.activeProfileId) next.activeProfileId = imported[0].id;

  state = await setState(next);
  render();
  showToast(`已导入 ${imported.length} 个配置`);
}

async function deleteProfile(id) {
  if (!state) return;
  const profile = state.profiles.find((p) => p.id === id);
  if (!profile) return;
  const label = profile.name || '未命名配置';
  const boundSets = state.ruleSets.filter(
    (set) => set.target.mode === 'manual' && set.target.profileId === id
  ).length;
  const fallbackBound =
    state.rulesDefaultTarget.mode === 'manual' &&
    state.rulesDefaultTarget.profileId === id;

  const notes = [];
  if (boundSets) {
    notes.push(`有 ${boundSets} 个规则集合绑定该配置，删除后这些集合将改为「直连」。`);
  }
  if (fallbackBound) {
    notes.push('规则未匹配时的去向也使用该配置，删除后会自动改为其他配置或直连。');
  }

  const message = notes.length
    ? `确定删除配置「${label}」吗？\n\n${notes.join('\n')}`
    : `确定删除配置「${label}」吗？此操作不可撤销。`;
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
  if (boundSets) extras.push(`${boundSets} 个规则集合已改为直连`);
  if (fallbackBound) extras.push('未匹配去向已更新');
  showToast(
    extras.length
      ? `已删除「${label}」，${extras.join('，')}`
      : `已删除「${label}」`
  );
}

/* ------------------------------------------------------------------ */
/* 域名规则集合操作                                                    */
/* ------------------------------------------------------------------ */

function openRuleSetDialog(set = null) {
  if (!state) return;
  editingRuleSetId = set ? set.id : null;
  ruleSetDialogTitle.textContent = set ? '重命名规则集合' : '新建规则集合';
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
  if (!name) return '请填写集合名称';
  if (name.length > 40) return '名称最多 40 个字符';
  const lower = name.toLowerCase();
  if (
    state.ruleSets.some(
      (set) => set.id !== editingId && set.name.toLowerCase() === lower
    )
  ) {
    return '已有同名规则集合';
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
  showToast(wasEditing ? '集合已重命名' : '规则集合已创建');
}

async function toggleRuleSet(id, enabled) {
  if (!state) return;
  const ruleSets = state.ruleSets.map((set) =>
    set.id === id ? { ...set, enabled } : set
  );
  state = await setState({ ...state, ruleSets });
  render();
  showToast(enabled ? '集合已启用' : '集合已停用');
}

async function deleteRuleSet(id) {
  if (!state) return;
  const set = state.ruleSets.find((item) => item.id === id);
  if (!set) return;

  if (
    !window.confirm(
      `确定删除规则集合「${set.name}」及其 ${set.domains.length} 个域名吗？此操作不可撤销。`
    )
  ) {
    return;
  }

  const ruleSets = state.ruleSets.filter((item) => item.id !== id);
  state = await setState({ ...state, ruleSets });
  render();
  showToast(`已删除集合「${set.name}」`);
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
      warnings.push('没有可用的代理配置，已改为直连');
      return { mode: 'direct' };
    }
    if (!matched) {
      warnings.push(
        `配置「${wantedName || '原配置'}」未找到，已绑定到「${
          profile.name || '未命名配置'
        }」`
      );
    }
    return { mode: 'manual', profileId: profile.id };
  }

  if (target.mode === 'system') {
    warnings.push('PAC 无法按域名切换到系统代理，已改为直连');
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
    if (!name) name = `导入集合 ${index + 1}`;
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
    showToast('没有可导出的规则集合', true);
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

  showToast(`已导出 ${state.ruleSets.length} 个规则集合`);
}

async function importRuleSetsFromFile(file) {
  if (!state || !file) return;

  if (file.size > 5 * 1024 * 1024) {
    showToast('文件过大，最大支持 5 MB', true);
    return;
  }

  let data;
  try {
    data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
  } catch {
    showToast('JSON 解析失败，请检查文件内容', true);
    return;
  }

  let rawSets = null;
  if (Array.isArray(data)) {
    if (data.every((item) => item && typeof item === 'object')) {
      rawSets = data;
    } else {
      showToast('域名数组请在集合独立页面中导入', true);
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
    showToast('文件格式不正确：缺少 ruleSets 数组', true);
    return;
  }
  if (rawSets.length > 100) {
    showToast('单次最多导入 100 个集合', true);
    return;
  }

  const result = parseImportedRuleSets(rawSets);
  if (!result.imported.length) {
    showToast('文件中没有可导入的规则集合', true);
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

  const message = [
    `找到 ${result.imported.length} 个集合（新增 ${addedSets}，更新 ${updatedSets}）。`,
    `可导入 ${addedDomains} 个域名。`,
    result.invalidDomains ? `跳过 ${result.invalidDomains} 个格式无效域名。` : '',
    result.duplicateDomains ? `跳过 ${result.duplicateDomains} 个文件内重复域名。` : '',
    skippedDomains ? `跳过 ${skippedDomains} 个与其他集合重复的域名。` : '',
    result.warnings.length ? result.warnings.slice(0, 2).join('；') + '。' : '',
    '同名集合会替换域名、去向和启用状态。确定导入吗？',
  ]
    .filter(Boolean)
    .join('\n');

  if (!window.confirm(message)) return;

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
  showToast(`已导入 ${result.imported.length} 个集合`);
}

async function exportAllConfig() {
  if (!state) return;

  const hasCredentials = state.profiles.some(
    (profile) => profile.username || profile.password
  );
  if (
    hasCredentials &&
    !window.confirm(
      '导出文件包含代理用户名和密码（明文），请妥善保管。\n\n确定继续导出全部配置吗？'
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

  showToast('已导出全部配置');
}

async function importAllConfig(file) {
  if (!state || !file) return;

  if (file.size > 5 * 1024 * 1024) {
    showToast('文件过大，最大支持 5 MB', true);
    return;
  }

  let data;
  try {
    data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
  } catch {
    showToast('JSON 解析失败，请检查文件内容', true);
    return;
  }

  const rawState =
    data && typeof data === 'object' && data.state && typeof data.state === 'object'
      ? data.state
      : null;
  if (!rawState || typeof rawState !== 'object' || !Array.isArray(rawState.profiles)) {
    showToast('备份文件格式不正确：请选择「导出全部配置」生成的文件', true);
    return;
  }

  if (
    !window.confirm(
      '导入会覆盖当前全部配置，包括代理配置、工作模式、规则集合和未匹配去向。\n\n确定继续吗？'
    )
  ) {
    return;
  }

  state = await setState(normalizeState(rawState));
  render();
  refreshControl().then(renderStatus);
  showToast('已导入全部配置');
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
  togglePassword.textContent = '显示';
}

function openEditor(profile) {
  editingId = profile ? profile.id : null;
  dialogTitle.textContent = profile ? '编辑配置' : '新建配置';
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
  showToast(existing ? '配置已更新' : '配置已创建');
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
  togglePassword.textContent = reveal ? '隐藏' : '显示';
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
