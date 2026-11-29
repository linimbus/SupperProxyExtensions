import {
  STORAGE_KEY,
  getState,
  setState,
  normalizePattern,
  domainRuleKey,
  validateRulePattern,
  profileEndpoint,
} from './lib/store.js';
import {
  initI18n,
  applyTranslations,
  t,
  LANGUAGE_KEY,
} from './lib/i18n.js';

const ruleSetName = document.getElementById('ruleSetName');
const ruleSetSub = document.getElementById('ruleSetSub');
const notFoundCard = document.getElementById('notFoundCard');
const ruleSetCard = document.getElementById('ruleSetCard');
const setTarget = document.getElementById('setTarget');
const setTargetHint = document.getElementById('setTargetHint');
const disabledNote = document.getElementById('disabledNote');
const domainInput = document.getElementById('domainInput');
const addDomainButton = document.getElementById('addDomain');
const domainError = document.getElementById('domainError');
const domainFilter = document.getElementById('domainFilter');
const domainCount = document.getElementById('domainCount');
const domainList = document.getElementById('domainList');
const emptyDomains = document.getElementById('emptyDomains');
const emptyDomainsText = document.getElementById('emptyDomainsText');
const importButton = document.getElementById('importDomains');
const exportButton = document.getElementById('exportDomains');
const importFile = document.getElementById('importFile');
const toastEl = document.getElementById('toast');

let state = null;
let currentSetId = null;
let toastTimer = null;

/* ------------------------------------------------------------------ */

function showToast(message, isError = false) {
  toastEl.textContent = message;
  toastEl.classList.toggle('error', isError);
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

function currentSet() {
  if (!state) return null;
  return state.ruleSets.find((set) => set.id === currentSetId) || null;
}

function targetValue(target) {
  return target && target.mode === 'manual'
    ? `manual:${target.profileId}`
    : 'direct';
}

function manualTargetLabel(profile, index) {
  return `${t('proxy_number', { number: index + 1 })} · ${profile.name || profileEndpoint(profile) || t('common_unknown')}`;
}

function showError(message) {
  domainError.textContent = message || '';
  domainInput.classList.toggle('invalid', Boolean(message));
}

/* ------------------------------------------------------------------ */
/* 渲染                                                                */
/* ------------------------------------------------------------------ */

function render() {
  if (!state) return;
  const set = currentSet();

  if (!set) {
    ruleSetCard.hidden = true;
    notFoundCard.hidden = false;
    ruleSetName.textContent = t('rule_set_not_found_title');
    ruleSetSub.textContent = t('rule_set_not_found_desc');
    document.title = `${t('rule_set_not_found_title')} · SupperProxy`;
    return;
  }

  notFoundCard.hidden = true;
  ruleSetCard.hidden = false;
  ruleSetName.textContent = set.name;
  ruleSetSub.textContent = t('rule_set_sub', {
    count: set.domains.length,
    state: set.enabled
      ? t('rule_set_state_enabled')
      : t('rule_set_state_disabled'),
  });
  disabledNote.hidden = set.enabled;
  document.title = t('rule_set_doc_title', { name: set.name });

  renderTarget(set);
  renderDomains(set);
}

function renderTarget(set) {
  setTarget.textContent = '';
  setTargetHint.classList.remove('warn');

  const addOption = (value, text, disabled = false) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    option.disabled = disabled;
    setTarget.appendChild(option);
  };

  addOption('direct', t('common_direct'));
  addOption('system', t('common_system_unsupported'), true);

  const currentProfile =
    set.target.mode === 'manual'
      ? state.profiles.find((profile) => profile.id === set.target.profileId)
      : null;

  if (set.target.mode === 'manual' && !currentProfile) {
    addOption(
      `manual:${set.target.profileId}`,
      t('rules_target_missing')
    );
  }

  state.profiles.forEach((profile, index) => {
    addOption(`manual:${profile.id}`, manualTargetLabel(profile, index));
  });

  setTarget.value = targetValue(set.target);

  if (set.target.mode === 'manual' && !currentProfile) {
    setTargetHint.textContent = t('rule_set_target_missing_hint');
    setTargetHint.classList.add('warn');
  } else if (currentProfile) {
    setTargetHint.textContent = t('rule_set_target_using_hint', {
      name: currentProfile.name || t('common_unknown'),
    });
  } else {
    setTargetHint.textContent = t('rule_set_target_direct_hint');
  }
}

function createDomainRow(set, domain) {
  const row = document.createElement('div');
  row.className = 'rule-row';
  row.dataset.domain = domain;

  const pattern = document.createElement('code');
  pattern.className = 'rule-pattern';
  pattern.textContent = domain;
  pattern.title = domain;

  const actions = document.createElement('div');
  actions.className = 'rule-actions';

  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'icon-btn rule-edit';
  edit.title = t('common_edit');
  edit.setAttribute('aria-label', `${t('common_edit')} ${domain}`);
  edit.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/></svg>';
  edit.addEventListener('click', () => beginDomainEdit(row, set, domain));

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'icon-btn rule-delete';
  remove.title = t('common_delete');
  remove.setAttribute('aria-label', `${t('common_delete')} ${domain}`);
  remove.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>';
  remove.addEventListener('click', () => deleteDomain(set.id, domain));

  actions.appendChild(edit);
  actions.appendChild(remove);
  row.appendChild(pattern);
  row.appendChild(actions);
  return row;
}

function beginDomainEdit(row, set, domain) {
  row.textContent = '';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'rule-edit-input';
  input.value = domain;
  input.maxLength = 253;
  input.spellcheck = false;
  input.setAttribute('aria-label', `${t('common_edit')} ${domain}`);

  const actions = document.createElement('div');
  actions.className = 'rule-actions';

  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'btn small primary';
  save.textContent = t('common_save');

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn small ghost';
  cancel.textContent = t('common_cancel');

  const commit = () => saveDomainEdit(set.id, domain, input.value, input);
  const abort = () => {
    showError('');
    renderDomains(currentSet());
  };

  save.addEventListener('click', commit);
  cancel.addEventListener('click', abort);
  input.addEventListener('input', () => {
    input.classList.remove('invalid');
    if (domainError.textContent) showError('');
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      abort();
    }
  });

  actions.appendChild(save);
  actions.appendChild(cancel);
  row.appendChild(input);
  row.appendChild(actions);
  input.focus();
  input.select();
}

function renderDomains(set) {
  if (!set) return;

  const filter = domainFilter.value.trim().toLowerCase();
  const visible = filter
    ? set.domains.filter((domain) => domain.includes(filter))
    : set.domains;

  domainList.textContent = '';
  visible.forEach((domain) =>
    domainList.appendChild(createDomainRow(set, domain))
  );

  domainCount.textContent = filter
    ? t('rule_set_count_filtered', {
        visible: visible.length,
        total: set.domains.length,
      })
    : t('rule_set_count', { count: set.domains.length });

  if (visible.length) {
    emptyDomains.hidden = true;
  } else {
    emptyDomains.hidden = false;
    emptyDomainsText.textContent =
      filter && set.domains.length
        ? t('rule_set_empty_filtered')
        : t('rule_set_empty');
  }
}

/* ------------------------------------------------------------------ */
/* 操作                                                                */
/* ------------------------------------------------------------------ */

async function addDomain() {
  const set = currentSet();
  if (!state || !set) return;

  const pattern = normalizePattern(domainInput.value);
  const error = validateRulePattern(pattern);
  if (error) {
    showError(error);
    domainInput.focus();
    return;
  }

  const key = domainRuleKey(pattern);
  const owner = state.ruleSets.find((item) =>
    item.domains.some((domain) => domainRuleKey(domain) === key)
  );
  if (owner) {
    showError(
      owner.id === set.id
        ? t('rule_set_domain_current')
        : t('rule_set_domain_other', { name: owner.name })
    );
    domainInput.focus();
    return;
  }

  const ruleSets = state.ruleSets.map((item) =>
    item.id === set.id
      ? { ...item, domains: [...item.domains, pattern] }
      : item
  );
  state = await setState({ ...state, ruleSets });
  domainInput.value = '';
  showError('');
  render();
  domainInput.focus();
  showToast(t('rule_set_domain_added', { domain: pattern }));
}

async function saveDomainEdit(setId, oldDomain, value, input) {
  if (!state) return;

  const pattern = normalizePattern(value);
  const error = validateRulePattern(pattern);
  if (error) {
    input.classList.add('invalid');
    domainError.textContent = error;
    input.focus();
    return;
  }

  const key = domainRuleKey(pattern);
  const conflict = state.ruleSets.some((set) =>
    set.domains.some((domain) => {
      if (set.id === setId && domain === oldDomain) return false;
      return domainRuleKey(domain) === key;
    })
  );
  if (conflict) {
    input.classList.add('invalid');
    domainError.textContent = t('rule_set_domain_conflict');
    input.focus();
    return;
  }

  if (pattern === oldDomain) {
    showError('');
    renderDomains(currentSet());
    return;
  }

  const ruleSets = state.ruleSets.map((set) =>
    set.id === setId
      ? {
          ...set,
          domains: set.domains.map((domain) =>
            domain === oldDomain ? pattern : domain
          ),
        }
      : set
  );
  state = await setState({ ...state, ruleSets });
  showError('');
  render();
  showToast(t('rule_set_domain_updated'));
}

async function deleteDomain(setId, domain) {
  if (!state) return;
  const ruleSets = state.ruleSets.map((set) =>
    set.id === setId
      ? { ...set, domains: set.domains.filter((item) => item !== domain) }
      : set
  );
  state = await setState({ ...state, ruleSets });
  render();
  showToast(t('rule_set_domain_deleted', { domain }));
}

async function changeTarget(value) {
  const set = currentSet();
  if (!state || !set) return;

  let target;
  if (value === 'direct') target = { mode: 'direct' };
  else if (value.startsWith('manual:')) {
    target = { mode: 'manual', profileId: value.slice('manual:'.length) };
  } else {
    return;
  }

  if (targetValue(set.target) === value) return;

  const ruleSets = state.ruleSets.map((item) =>
    item.id === set.id ? { ...item, target } : item
  );
  state = await setState({ ...state, ruleSets });
  render();
  showToast(t('rule_set_target_updated'));
}

/* ------------------------------------------------------------------ */
/* 导入 / 导出                                                         */
/* ------------------------------------------------------------------ */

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

function fileStamp() {
  return new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')
    .replace('T', '-');
}

function safeFileName(name) {
  return String(name || 'rule-set')
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'rule-set';
}

function exportCurrentSet() {
  const set = currentSet();
  if (!state || !set) return;

  const payload = {
    app: 'SupperProxy',
    type: 'rule-set',
    schema: 1,
    exportedAt: new Date().toISOString(),
    name: set.name,
    enabled: set.enabled,
    target: exportTarget(set.target),
    domains: set.domains,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `supperproxy-ruleset-${safeFileName(set.name)}-${fileStamp()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);

  showToast(t('rule_set_exported', { name: set.name }));
}

function resolveImportedTarget(rawTarget) {
  if (!rawTarget || typeof rawTarget !== 'object') return null;
  if (rawTarget.mode === 'direct') return { mode: 'direct' };
  if (rawTarget.mode !== 'manual') return null;

  let profile = null;
  if (typeof rawTarget.profileId === 'string' && rawTarget.profileId) {
    profile =
      state.profiles.find((item) => item.id === rawTarget.profileId) || null;
  }
  const name =
    typeof rawTarget.profileName === 'string'
      ? rawTarget.profileName.trim()
      : '';
  if (!profile && name) {
    const lower = name.toLowerCase();
    profile =
      state.profiles.find((item) => item.name === name) ||
      state.profiles.find((item) => item.name.toLowerCase() === lower) ||
      null;
  }
  if (!profile && Number.isInteger(rawTarget.profileIndex)) {
    profile = state.profiles[rawTarget.profileIndex - 1] || null;
  }
  if (!profile) return null;
  return { mode: 'manual', profileId: profile.id };
}

async function importDomainsFromFile(file) {
  const set = currentSet();
  if (!state || !set || !file) return;

  if (file.size > 2 * 1024 * 1024) {
    showToast(t('rule_set_import_too_large'), true);
    return;
  }

  let data;
  try {
    data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
  } catch {
    showToast(t('rule_set_import_bad_json'), true);
    return;
  }

  let append = Array.isArray(data);
  let rawDomains = null;
  let rawTarget = null;
  let rawEnabled = null;

  if (append) {
    rawDomains = data;
  } else if (data && typeof data === 'object') {
    if (Array.isArray(data.ruleSets)) {
      const byName =
        data.ruleSets.find(
          (item) =>
            item &&
            typeof item.name === 'string' &&
            item.name.toLowerCase() === set.name.toLowerCase()
        ) || (data.ruleSets.length === 1 ? data.ruleSets[0] : null);
      if (!byName) {
        showToast(t('rule_set_import_no_match'), true);
        return;
      }
      rawDomains = byName.domains;
      rawTarget = byName.target;
      rawEnabled = byName.enabled;
    } else if (Array.isArray(data.domains)) {
      rawDomains = data.domains;
      rawTarget = data.target;
      rawEnabled = data.enabled;
    }
  }

  if (!Array.isArray(rawDomains)) {
    showToast(t('rule_set_import_no_domains_array'), true);
    return;
  }

  const used = new Set();
  state.ruleSets.forEach((item) => {
    if (item.id === set.id) return;
    item.domains.forEach((domain) => used.add(domainRuleKey(domain)));
  });

  const existing = new Set(
    append ? set.domains.map((domain) => domainRuleKey(domain)) : []
  );
  const patterns = [];
  let invalid = 0;
  let duplicate = 0;

  rawDomains.forEach((candidate) => {
    if (typeof candidate !== 'string') {
      invalid += 1;
      return;
    }
    const pattern = normalizePattern(candidate);
    if (!pattern || validateRulePattern(pattern)) {
      invalid += 1;
      return;
    }
    const key = domainRuleKey(pattern);
    if (used.has(key) || existing.has(key)) {
      duplicate += 1;
      return;
    }
    used.add(key);
    existing.add(key);
    patterns.push(pattern);
  });

  if (!patterns.length) {
    showToast(
      duplicate || invalid
        ? t('rule_set_import_none', { invalid, duplicate })
        : t('rule_set_import_empty_file'),
      true
    );
    return;
  }

  const target = resolveImportedTarget(rawTarget);
  const targetChanged =
    target && targetValue(target) !== targetValue(set.target);
  const parts = [
    append
      ? t('rule_set_import_confirm_append', {
          count: patterns.length,
          name: set.name,
        })
      : t('rule_set_import_confirm_replace', {
          count: patterns.length,
          total: set.domains.length,
          name: set.name,
        }),
  ];
  if (invalid) {
    parts.push(t('rule_set_import_skipped_invalid', { count: invalid }));
  }
  if (duplicate) {
    parts.push(t('rule_set_import_skipped_duplicate', { count: duplicate }));
  }
  const enabledChanged =
    typeof rawEnabled === 'boolean' && rawEnabled !== set.enabled;
  if (targetChanged) parts.push(t('rule_set_import_target_update'));
  if (enabledChanged) parts.push(t('rule_set_import_enabled_update'));
  parts.push(t('rule_set_import_confirm_suffix'));

  if (!window.confirm(parts.join('\n'))) return;

  const ruleSets = state.ruleSets.map((item) =>
    item.id === set.id
      ? {
          ...item,
          domains: append ? [...item.domains, ...patterns] : patterns,
          ...(target ? { target } : {}),
          ...(typeof rawEnabled === 'boolean' ? { enabled: rawEnabled } : {}),
        }
      : item
  );
  state = await setState({ ...state, ruleSets });
  render();
  showToast(
    append
      ? t('rule_set_imported_append', {
          count: patterns.length,
          name: set.name,
        })
      : t('rule_set_imported_replace', {
          count: patterns.length,
          name: set.name,
        })
  );
}

/* ------------------------------------------------------------------ */
/* 事件与启动                                                          */
/* ------------------------------------------------------------------ */

setTarget.addEventListener('change', () => changeTarget(setTarget.value));
addDomainButton.addEventListener('click', addDomain);
domainInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    addDomain();
  }
});
domainInput.addEventListener('input', () => {
  if (domainError.textContent) showError('');
});
domainFilter.addEventListener('input', () => {
  const set = currentSet();
  if (set) renderDomains(set);
});
exportButton.addEventListener('click', exportCurrentSet);
importButton.addEventListener('click', () => importFile.click());
importFile.addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  importDomainsFromFile(file).catch((error) => {
    showToast(error && error.message ? error.message : String(error), true);
  });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[LANGUAGE_KEY]) {
    location.reload();
    return;
  }
  if (!changes[STORAGE_KEY]) return;
  getState().then((next) => {
    state = next;
    render();
  });
});

async function init() {
  currentSetId = new URLSearchParams(location.search).get('id');
  await initI18n();
  applyTranslations();
  state = await getState();
  const version = chrome.runtime.getManifest().version;
  document.getElementById('appVersion').textContent = `SupperProxy v${version}`;
  render();
}

init().catch((error) => {
  showToast(error && error.message ? error.message : String(error), true);
});
