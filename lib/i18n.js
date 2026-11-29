/**
 * 运行时多语言：默认跟随浏览器语言，也可由用户指定。
 * 文案存放在 _locales/<folder>/messages.json，与 Manifest 本地化共用。
 */
export const LANGUAGE_KEY = 'language';

export const LANGUAGE_OPTIONS = [
  { code: 'auto', labelKey: 'language_auto' },
  { code: 'en', labelKey: 'language_en' },
  { code: 'de', labelKey: 'language_de' },
  { code: 'fr', labelKey: 'language_fr' },
  { code: 'ja', labelKey: 'language_ja' },
  { code: 'ko', labelKey: 'language_ko' },
  { code: 'zh-CN', labelKey: 'language_zh_cn' },
  { code: 'zh-TW', labelKey: 'language_zh_tw' },
  { code: 'ru', labelKey: 'language_ru' },
];

const FOLDERS = {
  en: 'en',
  de: 'de',
  fr: 'fr',
  ja: 'ja',
  ko: 'ko',
  ru: 'ru',
  'zh-CN': 'zh_CN',
  'zh-TW': 'zh_TW',
};

const messageCache = new Map();
let currentLocale = 'en';
let currentPreference = 'auto';
let messages = {};
let fallbackMessages = {};
let initialized = false;

export function detectLanguage(code) {
  const raw = String(code || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');
  if (!raw) return 'en';
  if (raw.startsWith('zh')) {
    return /(hant|tw|hk|mo)/.test(raw) ? 'zh-TW' : 'zh-CN';
  }
  if (raw.startsWith('de')) return 'de';
  if (raw.startsWith('fr')) return 'fr';
  if (raw.startsWith('ja')) return 'ja';
  if (raw.startsWith('ko')) return 'ko';
  if (raw.startsWith('ru')) return 'ru';
  return 'en';
}

export function browserLanguage() {
  try {
    if (typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage) {
      return chrome.i18n.getUILanguage();
    }
  } catch {
    /* 忽略 */
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en';
}

export function resolveLanguage(preference) {
  if (!preference || preference === 'auto') {
    return detectLanguage(browserLanguage());
  }
  return detectLanguage(preference);
}

function localeUrl(locale) {
  const folder = FOLDERS[locale] || FOLDERS.en;
  return chrome.runtime.getURL(`_locales/${folder}/messages.json`);
}

async function loadMessages(locale) {
  if (messageCache.has(locale)) return messageCache.get(locale);
  const promise = (async () => {
    try {
      const response = await fetch(localeUrl(locale));
      if (!response.ok) return {};
      return await response.json();
    } catch {
      return {};
    }
  })();
  messageCache.set(locale, promise);
  return promise;
}

export async function initI18n() {
  let stored = {};
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      stored = await chrome.storage.local.get(LANGUAGE_KEY);
    }
  } catch {
    /* 忽略 */
  }

  const supported = new Set(LANGUAGE_OPTIONS.map((item) => item.code));
  currentPreference = supported.has(stored[LANGUAGE_KEY])
    ? stored[LANGUAGE_KEY]
    : 'auto';
  currentLocale = resolveLanguage(currentPreference);

  fallbackMessages = await loadMessages('en');
  messages =
    currentLocale === 'en'
      ? fallbackMessages
      : await loadMessages(currentLocale);

  initialized = true;
  return currentLocale;
}

export function getLanguage() {
  return currentLocale;
}

export function getLanguagePreference() {
  return currentPreference;
}

export async function setLanguagePreference(preference) {
  const value = preference || 'auto';
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [LANGUAGE_KEY]: value });
  }
  await initI18n();
  return currentLocale;
}

export function t(key, vars) {
  const entry =
    (messages && messages[key]) || (fallbackMessages && fallbackMessages[key]);
  let text = entry && typeof entry.message === 'string' ? entry.message : key;
  if (vars && typeof vars === 'object') {
    text = text.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => {
      return Object.prototype.hasOwnProperty.call(vars, name)
        ? String(vars[name])
        : match;
    });
  }
  return text;
}

export function applyTranslations(root = document) {
  if (!root) return;

  document.documentElement.lang = currentLocale;

  root.querySelectorAll('[data-i18n]').forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-html]').forEach((element) => {
    element.innerHTML = t(element.dataset.i18nHtml);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((element) => {
    element.setAttribute('placeholder', t(element.dataset.i18nPlaceholder));
  });
  root.querySelectorAll('[data-i18n-title]').forEach((element) => {
    element.setAttribute('title', t(element.dataset.i18nTitle));
  });
  root.querySelectorAll('[data-i18n-aria-label]').forEach((element) => {
    element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
  });

  const titleKey = document.documentElement.dataset.i18nDocTitle;
  if (titleKey) document.title = t(titleKey);
}

export function formatDateTime(timestamp) {
  if (!timestamp) return '—';
  try {
    return new Date(timestamp).toLocaleString(currentLocale, {
      hour12: false,
    });
  } catch {
    return '—';
  }
}

export function isI18nReady() {
  return initialized;
}
