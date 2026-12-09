/*
 * OpsVPN popup. All state lives in the background; this page only renders it
 * and sends commands. DOM is built with textContent/createElement only (no
 * innerHTML), so nothing from the network can inject markup or script.
 */
/* global OPSVPN, I18n */
const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const $$ = (sel) => [...document.querySelectorAll(sel)];

let state = null;
let langApplied = null;
let formMode = 'signup';
let tab = 'home';
let locTab = 'all';
let sortBy = 'latency';
let busy = false;
let clock = null;

// ------------------------------------------------------------- helpers
async function send(type, payload) {
  const r = await api.runtime.sendMessage({ type, payload });
  if (!r) throw { key: 'err_generic' };
  if (!r.ok) throw r.error;
  return r.data;
}
const errText = (e) => (typeof e === 'string' ? e : e?.message || I18n.t(e?.key || 'err_generic', ...(e?.args || [])));
function showError(id, e) {
  const el = $(id);
  el.textContent = e ? errText(e) : '';
  el.classList.toggle('hidden', !e);
}

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}
const NS = 'http://www.w3.org/2000/svg';
function icon(paths, cls) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  if (cls) s.setAttribute('class', cls);
  for (const d of paths) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}
const ICONS = {
  bolt: ['M13 2L4 14h7l-1 8 9-12h-7z'],
  globe: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3 12h18', 'M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z'],
  star: ['M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  phone: ['M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5z', 'M11 18.5h2'],
  laptop: ['M5 5.5h14v10H5z', 'M2.5 18.5h19'],
  device: ['M4 5h16v11H4z', 'M9 20h6', 'M12 16v4'],
};
const PLATFORM = {
  android: ['Android', 'phone'], ios: ['iOS', 'phone'], windows: ['Windows', 'laptop'], macos: ['macOS', 'laptop'], linux: ['Linux', 'laptop'],
  chrome: ['Chrome', 'globe'], firefox: ['Firefox', 'globe'], edge: ['Edge', 'globe'],
};

function flagEl(cc) {
  const box = h('span', { class: 'flag' });
  if (/^[A-Z]{2}$/.test(cc || '')) {
    const img = h('img', { src: `icons/flags/${cc.toLowerCase()}.png`, alt: '' });
    img.addEventListener('error', () => img.replaceWith(icon(ICONS.globe)), { once: true });
    box.append(img);
  } else box.append(icon(ICONS.globe));
  return box;
}
function country(cc) {
  if (!cc) return '';
  try { return new Intl.DisplayNames([I18n.locale], { type: 'region' }).of(cc) || cc; } catch { return cc; }
}
const fmtDate = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat(I18n.locale, { dateStyle: 'medium' }).format(d) : '—';
};
const fmtDuration = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
};
const pingClass = (ms) => (ms == null ? '' : ms < 120 ? 'good' : ms < 250 ? 'ok' : 'bad');

function show(view) {
  for (const id of ['welcome', 'authform', 'app']) $(id).classList.toggle('hidden', id !== view);
}
function showTab(name) {
  tab = name;
  for (const t of ['home', 'locations', 'settings']) $(`tab-${t}`).classList.toggle('hidden', t !== name);
  $$('.tab-btn').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  if (name === 'locations') {
    renderList();
    send('ping').then(render, () => {});
  }
  if (name === 'settings' && state?.signedIn && (!state.me?.loadedAt || Date.now() - state.me.loadedAt > 5 * 60_000)) {
    send('account').then(render, () => {});
  }
}
function openPage(id) { $(id).classList.remove('hidden'); $('app').classList.add('hidden'); }
function closePages() { $$('.page').forEach((p) => p.classList.add('hidden')); $('app').classList.remove('hidden'); }

function confirmDialog(title, body, okLabel, danger) {
  return new Promise((resolve) => {
    $('dialog-title').textContent = title;
    $('dialog-body').textContent = body;
    $('dialog-ok').textContent = okLabel;
    $('dialog-ok').classList.toggle('danger', !!danger);
    $('dialog').classList.remove('hidden');
    const done = (v) => { $('dialog').classList.add('hidden'); $('dialog-ok').onclick = null; $('dialog-cancel').onclick = null; resolve(v); };
    $('dialog-ok').onclick = () => done(true);
    $('dialog-cancel').onclick = () => done(false);
    $('dialog-ok').focus();
  });
}

function applyTheme(pref) {
  const dark = pref === 'dark' || (pref !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(state?.settings?.theme));

// ------------------------------------------------------------- render
async function render(s) {
  state = s;
  applyTheme(s.settings.theme);
  if (langApplied !== s.settings.lang) {
    await I18n.use(s.settings.lang);
    langApplied = s.settings.lang;
    I18n.apply();
  }
  if (!s.signedIn) {
    if (!$('app').classList.contains('hidden') || ($('welcome').classList.contains('hidden') && $('authform').classList.contains('hidden'))) {
      closePages();
      show('welcome');
    }
    renderWelcome();
    return;
  }
  if ($('app').classList.contains('hidden') && $$('.page').every((p) => p.classList.contains('hidden'))) show('app');
  renderHome();
  renderList();
  renderSettings();
}

function renderWelcome() {
  const c = state.config;
  $('btn-google').classList.toggle('hidden', !c?.google?.enabled);
  $('btn-apple').classList.toggle('hidden', !c?.apple?.enabled);
  const days = c?.trialDays || 0;
  $('trial').classList.toggle('hidden', !(days > 0 && c?.signupEnabled));
  if (days > 0) $('trial').textContent = I18n.plural('trial_offer', days);
  if (state.lastError) showError('welcome-error', state.lastError);
}

function setForm(mode) {
  formMode = mode;
  const up = mode === 'signup';
  $('form-title').textContent = I18n.t(up ? 'create_account_title' : 'welcome_back');
  $('form-desc').textContent = I18n.t(up ? 'signup_desc' : 'signin_desc');
  $('form-submit').textContent = I18n.t(up ? 'create_account' : 'sign_in');
  $('form-switch-text').textContent = I18n.t(up ? 'have_account' : 'new_to_opsvpn');
  $('form-switch').textContent = I18n.t(up ? 'sign_in' : 'create_account');
  $('repeat-field').classList.toggle('hidden', !up);
  $('username-hint').classList.toggle('hidden', !up);
  $('password-hint').classList.toggle('hidden', !up);
  $('password').autocomplete = up ? 'new-password' : 'current-password';
  $('signup-closed').classList.toggle('hidden', !(up && state?.config && !state.config.signupEnabled));
  showError('form-error');
}

/** Best server the background would pick for "Optimal location". */
function predictBest(s) {
  const score = (x) => (s.pings[x.id] ?? 5000) + (x.load ?? 50) * 3;
  return [...s.servers].sort((a, b) => score(a) - score(b))[0];
}

function renderHome() {
  const s = state;
  const on = s.connected;
  const warn = on && !s.healthy;
  $('pill').textContent = I18n.t(busy ? 'status_connecting' : on ? (warn ? 'headline_failed' : 'status_protected') : 'status_unprotected');
  $('pill').className = `pill${busy ? ' warn' : on ? (warn ? ' bad' : ' on') : ''}`;
  $('orb').classList.toggle('on', on && !warn && !busy);
  $('orb').classList.toggle('warn', warn && !busy);
  $('orb').classList.toggle('busy', busy);
  $('power').disabled = busy;
  $('power').setAttribute('aria-label', I18n.t(on ? 'disconnect' : 'connect'));
  $('headline').textContent = I18n.t(busy ? 'headline_connecting' : on ? (warn ? 'headline_failed' : 'headline_protected') : 'headline_unprotected');
  const cur = s.current;
  $('subline').textContent = busy ? '' : on ? (warn ? errText(s.lastError || { key: 'err_proxy_unreachable' }) : [cur?.city || cur?.name, country(cur?.countryCode)].filter(Boolean).join(', ')) : I18n.t('ip_visible');
  $('hint').textContent = busy ? '' : I18n.t(on ? 'tap_disconnect' : 'tap_connect');

  const sel = on ? cur : s.selectedId === 'auto' ? null : s.servers.find((x) => x.id === s.selectedId);
  const flag = $('loc-flag');
  flag.replaceChildren();
  if (sel) {
    flag.replaceWith(Object.assign(flagEl(sel.countryCode), { id: 'loc-flag' }));
    $('loc-name').textContent = country(sel.countryCode) || sel.name;
    $('loc-sub').textContent = sel.city || sel.name;
  } else {
    const opt = h('span', { class: 'flag', id: 'loc-flag' }, icon(ICONS.bolt));
    opt.style.background = 'var(--plum)';
    opt.style.color = '#fff';
    flag.replaceWith(opt);
    $('loc-name').textContent = I18n.t('optimal_location');
    const best = predictBest(s);
    $('loc-sub').textContent = best ? I18n.t('fastest_for_you', best.city || country(best.countryCode)) : I18n.t('tap_see_servers');
  }

  $('stats').classList.toggle('hidden', !on);
  if (on && cur) {
    $('stat-ip').textContent = cur.publicIp || cur.domain;
    const ms = s.pings[cur.id];
    $('stat-ping').textContent = ms != null ? `${ms} ms` : '—';
  }
  clearInterval(clock);
  if (on && s.connectedAt) {
    const tick = () => { $('stat-time').textContent = fmtDuration(Date.now() - state.connectedAt); };
    tick();
    clock = setInterval(tick, 1000);
  }
  if (!on && !busy && s.lastError) showError('main-error', s.lastError);
  $$('[data-setting]').forEach((el) => { el.checked = !!s.settings[el.dataset.setting]; });
}

function renderList() {
  if (!state) return;
  const s = state;
  const q = $('search').value.trim().toLowerCase();
  $('sort').textContent = I18n.t(sortBy === 'latency' ? 'sort_latency' : 'sort_name');
  let items = s.servers.filter((x) => (locTab === 'fav' ? s.favorites.includes(x.id) : true));
  if (q) items = items.filter((x) => [x.name, x.city, country(x.countryCode), x.countryCode].some((v) => (v || '').toLowerCase().includes(q)));
  const collator = new Intl.Collator(I18n.locale);
  items.sort(sortBy === 'latency'
    ? (a, b) => (s.pings[a.id] ?? 1e9) - (s.pings[b.id] ?? 1e9) || collator.compare(country(a.countryCode), country(b.countryCode))
    : (a, b) => collator.compare(country(a.countryCode), country(b.countryCode)) || collator.compare(a.city, b.city));

  const rows = [];
  if (!q && locTab === 'all') {
    const best = predictBest(s);
    rows.push(h('li', { class: `optimal${s.selectedId === 'auto' ? ' sel' : ''}`, 'data-id': 'auto', tabindex: 0, role: 'button' },
      h('span', { class: 'flag' }, icon(ICONS.bolt)),
      h('span', { class: 'grow' }, h('strong', { text: I18n.t('optimal_location') }), h('small', { text: best ? I18n.t('fastest_for_you', best.city || country(best.countryCode)) : '' })),
      s.selectedId === 'auto' ? icon(ICONS.check, 'check') : null));
  }
  for (const x of items) {
    const ms = s.pings[x.id];
    const fav = s.favorites.includes(x.id);
    const star = h('button', { class: `star${fav ? ' on' : ''}`, type: 'button', title: I18n.t('favorite'), 'aria-label': I18n.t('favorite'), 'aria-pressed': String(fav) }, icon(ICONS.star));
    star.addEventListener('click', async (e) => {
      e.stopPropagation();
      render(await send('favorite', { id: x.id }));
    });
    rows.push(h('li', { class: s.selectedId === x.id ? 'sel' : '', 'data-id': x.id, tabindex: 0, role: 'button' },
      flagEl(x.countryCode),
      h('span', { class: 'grow' }, h('strong', { text: country(x.countryCode) || x.name }), h('small', { text: x.city || x.name })),
      h('span', { class: `ms ${pingClass(ms)}`, dir: 'ltr', text: ms != null ? `${ms} ms` : '' }),
      star));
  }
  if (!items.length && (q || locTab === 'fav')) {
    rows.push(h('li', { class: 'empty', text: q ? I18n.t('no_match', q) : I18n.t('favorites_empty') }));
  } else if (!items.length) {
    rows.push(h('li', { class: 'empty', text: I18n.t('loading_servers') }));
  }
  $('list').replaceChildren(...rows);
}

function providerLabel(p) {
  return I18n.t(p === 'google' ? 'provider_google' : p === 'apple' ? 'provider_apple' : 'provider_password');
}

function renderSettings() {
  const s = state;
  $('avatar').textContent = (s.username || '?').slice(0, 1).toUpperCase();
  $('acc-name').textContent = s.username;
  $('acc-provider').textContent = I18n.t('signed_in_with', providerLabel(s.provider));
  const me = s.me || {};
  const exp = me.expiresAt ? new Date(me.expiresAt) : null;
  const expired = exp && exp.getTime() < Date.now();
  $('acc-status').textContent = me.loadedAt ? I18n.t(expired ? 'expired' : 'active') : '';
  $('acc-status').className = `pill${me.loadedAt ? (expired ? ' bad' : ' on') : ' hidden'}`;
  $('acc-plan').textContent = !me.loadedAt ? I18n.t('loading') : !exp ? I18n.t('active_no_expiry') : I18n.t(expired ? 'expired_on' : 'active_till', fmtDate(me.expiresAt));
  $('acc-devices').textContent = Number.isInteger(me.maxDevices) ? I18n.plural('devices_count', me.maxDevices) : '—';
  $('acc-since').textContent = fmtDate(me.createdAt);
  $$('#theme-seg .seg-btn').forEach((b) => b.classList.toggle('on', b.dataset.themeVal === s.settings.theme));
  const lang = OPSVPN.LANGUAGES.find(([c]) => c === s.settings.lang);
  $('lang-summary').textContent = lang ? lang[1] : I18n.t('lang_system');
  const sites = s.settings.bypassSites;
  $('bypass-summary').textContent = sites.length ? sites.slice(0, 3).join(', ') + (sites.length > 3 ? '…' : '') : I18n.t('all_sites_vpn');
  $('version').textContent = I18n.t('version_line', s.version).replace('Android', s.firefox ? 'Firefox' : 'Chrome');
  renderLanguages();
}

function relTime(iso) {
  const t = Date.parse(iso || '');
  if (Number.isNaN(t)) return '';
  const sec = Math.round((t - Date.now()) / 1000);
  const steps = [[60, 'second'], [3600, 'minute'], [86400, 'hour'], [604800, 'day'], [2629800, 'week'], [31557600, 'month'], [Infinity, 'year']];
  const div = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2629800, year: 31557600 };
  const unit = steps.find(([lim]) => Math.abs(sec) < lim)[1];
  try { return new Intl.RelativeTimeFormat(I18n.locale, { numeric: 'auto' }).format(Math.round(sec / div[unit]), unit); } catch { return fmtDate(iso); }
}

function renderDevices(list) {
  $('device-list').replaceChildren(...list.map((d) => {
    const [platform, ic] = PLATFORM[d.platform] || ['', 'device'];
    const sub = [platform, d.lastSeen ? I18n.t('last_active', relTime(d.lastSeen)) : ''].filter(Boolean).join(' · ');
    const name = d.name || I18n.t('device_unknown');
    const end = d.current
      ? h('span', { class: 'pill on', text: I18n.t('this_device') })
      : h('button', { class: 'btn-text', type: 'button', text: I18n.t('remove_device'), onclick: (e) => removeDevice(d, name, e.currentTarget) });
    return h('li', {}, h('span', { class: 'dev-icon' }, icon(ICONS[ic])),
      h('span', { class: 'grow' }, h('strong', { text: name, dir: 'auto' }), sub ? h('small', { class: 'muted', text: sub }) : null), end);
  }));
  $('devices-empty').classList.toggle('hidden', list.some((d) => !d.current) || !list.length);
}

async function loadDevices() {
  showError('devices-error');
  $('device-list').replaceChildren(h('li', { class: 'muted small', text: I18n.t('loading') }));
  $('devices-empty').classList.add('hidden');
  try {
    renderDevices(await send('devices'));
  } catch (e) {
    $('device-list').replaceChildren();
    showError('devices-error', e);
    if (e?.key === 'err_device_removed') render(await send('state'));
  }
}

async function removeDevice(d, name, btn) {
  if (!(await confirmDialog(I18n.t('remove_device_q'), I18n.t('remove_device_desc', name), I18n.t('remove_device'), true))) return;
  btn.disabled = true;
  showError('devices-error');
  try {
    renderDevices(await send('removeDevice', { deviceId: d.deviceId }));
  } catch (e) {
    btn.disabled = false;
    showError('devices-error', e);
  }
}

function renderLanguages() {
  const cur = state.settings.lang;
  const opts = [['system', I18n.t('lang_system')], ...OPSVPN.LANGUAGES];
  $('lang-list').replaceChildren(...opts.map(([code, name]) => h('li', { class: code === cur ? 'sel' : '', 'data-lang': code, tabindex: 0, role: 'button' },
    h('span', { class: 'grow' }, h('strong', { text: name, dir: 'auto' })),
    code === cur ? icon(ICONS.check, 'check') : null)));
}

// ------------------------------------------------------------- events
$('btn-signup').onclick = () => { setForm('signup'); show('authform'); $('username').focus(); };
$('link-signin').onclick = (e) => { e.preventDefault(); setForm('signin'); show('authform'); $('username').focus(); };
$('form-switch').onclick = (e) => { e.preventDefault(); setForm(formMode === 'signup' ? 'signin' : 'signup'); };
$$('[data-back]').forEach((b) => { b.onclick = () => show(b.dataset.back); });

async function social(type, btn) {
  showError('welcome-error');
  btn.disabled = true;
  try {
    render(await send(type));
  } catch (e) {
    showError('welcome-error', e);
  } finally {
    btn.disabled = false;
  }
}
$('btn-google').onclick = () => social('google', $('btn-google'));
$('btn-apple').onclick = () => social('apple', $('btn-apple'));

$('form').onsubmit = async (e) => {
  e.preventDefault();
  const username = $('username').value.trim();
  const password = $('password').value;
  if (formMode === 'signup') {
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) return showError('form-error', { key: 'username_hint' });
    if (password.length < 8) return showError('form-error', { key: 'password_min' });
    if (password !== $('repeat').value) return showError('form-error', { key: 'passwords_mismatch' });
  } else if (!username || !password) return showError('form-error', { key: 'err_wrong_credentials' });
  $('form-submit').disabled = true;
  showError('form-error');
  try {
    const s = await send(formMode === 'signup' ? 'signUp' : 'signIn', { username, password });
    $('password').value = '';
    $('repeat').value = '';
    show('app');
    showTab('home');
    render(s);
  } catch (ex) {
    showError('form-error', ex);
  } finally {
    $('form-submit').disabled = false;
  }
};

async function ensureHostPermission() {
  // Firefox MV3 may grant host access only on request; Chrome grants it at install.
  if (!api.permissions?.contains) return true;
  const perm = { origins: ['<all_urls>'] };
  if (await api.permissions.contains(perm)) return true;
  try { return await api.permissions.request(perm); } catch { return false; }
}

async function run(type, payload) {
  showError('main-error');
  busy = true;
  renderHome();
  try {
    state = await send(type, payload);
  } catch (e) {
    showError('main-error', e);
    try { state = await send('state'); } catch { /* keep */ }
  } finally {
    busy = false;
    render(state);
  }
}

$('power').onclick = async () => {
  if (busy) return;
  if (state.connected) return run('disconnect');
  if (!(await ensureHostPermission())) return showError('main-error', { key: 'err_permission' });
  return run('connect', { selectedId: state.selectedId });
};
$('loc-btn').onclick = () => showTab('locations');
$$('.tab-btn').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });

$('search').oninput = renderList;
$('sort').onclick = () => { sortBy = sortBy === 'latency' ? 'name' : 'latency'; renderList(); };
$$('[data-loctab]').forEach((b) => {
  b.onclick = () => {
    locTab = b.dataset.loctab;
    $$('[data-loctab]').forEach((x) => x.classList.toggle('on', x === b));
    renderList();
  };
});
$('refresh').onclick = async () => {
  $('refresh').classList.add('spin');
  try { render(await send('refresh')); } catch { /* offline */ } finally { $('refresh').classList.remove('spin'); }
};
async function pickFromList(li) {
  if (!li || !li.dataset.id) return;
  showTab('home');
  if (state.connected) {
    if (!(await ensureHostPermission())) return showError('main-error', { key: 'err_permission' });
    return run('select', { selectedId: li.dataset.id });
  }
  render(await send('select', { selectedId: li.dataset.id }));
}
$('list').onclick = (e) => pickFromList(e.target.closest('li[data-id]'));
$('list').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickFromList(e.target.closest('li[data-id]')); } };

$$('[data-setting]').forEach((el) => {
  el.onchange = async () => render(await send('settings', { [el.dataset.setting]: el.checked }));
});
$$('#theme-seg .seg-btn').forEach((b) => { b.onclick = async () => render(await send('settings', { theme: b.dataset.themeVal })); });
$$('[data-open]').forEach((b) => {
  b.onclick = () => {
    if (b.dataset.open === 'page-bypass') $('bypass-text').value = state.settings.bypassSites.join(', ');
    openPage(b.dataset.open);
    if (b.dataset.open === 'page-devices') loadDevices();
  };
});
$$('[data-close]').forEach((b) => { b.onclick = closePages; });
$('lang-list').onclick = async (e) => {
  const li = e.target.closest('li[data-lang]');
  if (!li) return;
  render(await send('settings', { lang: li.dataset.lang }));
  closePages();
};
$('bypass-save').onclick = async () => {
  render(await send('settings', { bypassSites: $('bypass-text').value }));
  closePages();
};

const LINKS = { WEBSITE_URL: OPSVPN.WEBSITE_URL, HELP_URL: OPSVPN.HELP_URL, PRIVACY_URL: OPSVPN.PRIVACY_URL, SUPPORT_EMAIL: `mailto:${OPSVPN.SUPPORT_EMAIL}` };
$$('[data-href]').forEach((a) => { a.href = LINKS[a.dataset.href]; });

$('logout').onclick = async () => {
  if (!(await confirmDialog(I18n.t('log_out_q'), I18n.t('log_out_desc'), I18n.t('log_out')))) return;
  render(await send('signOut'));
  show('welcome');
};
$('delete').onclick = async () => {
  if (!(await confirmDialog(I18n.t('delete_q'), I18n.t('delete_desc'), I18n.t('delete'), true))) return;
  $('delete').disabled = true;
  try {
    render(await send('deleteAccount'));
    show('welcome');
  } catch (e) {
    await confirmDialog(I18n.t('delete_account'), errText(e), I18n.t('back'));
  } finally {
    $('delete').disabled = false;
  }
};
$('reset').onclick = async () => {
  if (!(await confirmDialog(I18n.t('reset_vpn_q'), I18n.t('reset_vpn_desc'), I18n.t('reset')))) return;
  render(await send('resetVpn'));
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('dialog').classList.contains('hidden')) $('dialog-cancel').click(); });

// ------------------------------------------------------------- start
(async () => {
  try {
    const s = await send('state');
    await render(s);
    if (!s.signedIn) send('config').then(render, () => {});
  } catch (e) {
    await I18n.use('system');
    I18n.apply();
    show('welcome');
    showError('welcome-error', e);
  }
})();
