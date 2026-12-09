/* Popup translations: same strings as the Android app (clients/i18n). */
/* global OPSVPN */
// eslint-disable-next-line no-unused-vars
const I18n = (() => {
  const api = globalThis.browser ?? globalThis.chrome;
  let lang = 'en';
  let dict = {};
  let fallback = {};

  const codes = () => OPSVPN.LANGUAGES.map(([c]) => c);
  function resolve(pref) {
    if (pref && pref !== 'system' && codes().includes(pref)) return pref;
    const ui = (api.i18n?.getUILanguage?.() || navigator.language || 'en').toLowerCase();
    const base = ui.split(/[-_]/)[0];
    if (base === 'in') return 'id';
    return codes().includes(base) ? base : 'en';
  }
  const load = async (l) => (await fetch(api.runtime.getURL(`i18n/${l}.json`))).json();

  /** Android-style placeholders: %1$s, %2$d. */
  const format = (s, args) => String(s).replace(/%(\d)\$[sd]/g, (_, i) => {
    const v = args[Number(i) - 1];
    return typeof v === 'number' ? v.toLocaleString(locale()) : String(v ?? '');
  });
  // Darija has no CLDR data of its own in browsers; Moroccan Arabic formats dates and numbers.
  const locale = () => (lang === 'zh' ? 'zh-CN' : lang === 'ary' ? 'ar-MA' : lang);

  return {
    async use(pref) {
      const next = resolve(pref);
      if (!Object.keys(fallback).length) fallback = await load('en');
      dict = next === 'en' ? fallback : await load(next).catch(() => fallback);
      lang = next;
      document.documentElement.lang = lang === 'ary' ? 'ary' : locale();
      document.documentElement.dir = OPSVPN.RTL.includes(lang) ? 'rtl' : 'ltr';
      return lang;
    },
    get lang() { return lang; },
    get locale() { return locale(); },
    t(key, ...args) {
      const s = dict[key] ?? fallback[key];
      return typeof s === 'string' ? format(s, args) : key;
    },
    plural(key, n, ...args) {
      const forms = dict[key] ?? fallback[key];
      if (!forms || typeof forms !== 'object') return String(n);
      const cat = new Intl.PluralRules(locale()).select(n);
      return format(forms[cat] ?? forms.other, [n, ...args]);
    },
    /** Fills [data-i18n], [data-i18n-ph] and [data-i18n-title] under root. */
    apply(root = document) {
      root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = this.t(el.dataset.i18n); });
      root.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = this.t(el.dataset.i18nPh); });
      root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = this.t(el.dataset.i18nTitle); el.setAttribute('aria-label', el.title); });
    },
  };
})();
