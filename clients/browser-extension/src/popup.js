/* global OPSVPN */
const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
let state = null;
let mode = 'signin';

const send = async (type, payload) => {
  const r = await api.runtime.sendMessage({ type, payload });
  if (!r) throw new Error('No response');
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const flag = (cc) => {
  const c = (cc || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map((x) => 0x1f1e6 + x.charCodeAt(0) - 65)) : '🌐';
};
const country = (cc) => {
  try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc.toUpperCase()); } catch { return cc; }
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const show = (id) => ['auth', 'main', 'locations'].forEach((v) => $(v).classList.toggle('hidden', v !== id));
const err = (id, msg) => { $(id).textContent = msg || ''; $(id).classList.toggle('hidden', !msg); };

// --------------------------------------------------------------- auth
function setMode(m) {
  mode = m;
  const up = m === 'signup';
  $('auth-title').textContent = up ? 'Create your account' : 'Welcome back';
  $('auth-sub').textContent = up ? 'Pick a username and password. It works on every OpsVPN app.' : 'Sign in with your OpsVPN account.';
  $('auth-submit').textContent = up ? 'Create account' : 'Sign in';
  $('repeat').classList.toggle('hidden', !up);
  $('password').autocomplete = up ? 'new-password' : 'current-password';
  $('switch-text').textContent = up ? 'Already have an account?' : 'New to OpsVPN?';
  $('switch-link').textContent = up ? 'Sign in' : 'Create account';
  err('auth-error');
}
$('switch-link').onclick = (e) => { e.preventDefault(); setMode(mode === 'signin' ? 'signup' : 'signin'); };

$('auth-form').onsubmit = async (e) => {
  e.preventDefault();
  const username = $('username').value.trim();
  const password = $('password').value;
  if (mode === 'signup') {
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) return err('auth-error', 'Username: 3–32 characters, letters, digits and . _ -');
    if (password.length < 8) return err('auth-error', 'Password must be at least 8 characters');
    if (password !== $('repeat').value) return err('auth-error', 'Passwords do not match');
  }
  $('auth-submit').disabled = true;
  err('auth-error');
  try {
    render(await send(mode === 'signup' ? 'signUp' : 'signIn', { username, password }));
    $('password').value = '';
    $('repeat').value = '';
  } catch (ex) {
    err('auth-error', ex.message);
  } finally {
    $('auth-submit').disabled = false;
  }
};

// --------------------------------------------------------------- main
function serverLabel(s) {
  if (!s) return { name: 'Fastest location', sub: 'Auto', flag: '⚡' };
  return { name: s.city || s.name, sub: country(s.countryCode || ''), flag: flag(s.countryCode) };
}

function render(s) {
  state = s;
  if (!s.signedIn) {
    show('auth');
    return;
  }
  if ($('locations').classList.contains('hidden')) show('main');
  const on = s.connected;
  $('pill').textContent = on ? 'Protected' : 'Not protected';
  $('pill').classList.toggle('on', on);
  $('orb').classList.toggle('on', on);
  $('headline').textContent = on ? 'You are protected' : 'You are not protected';
  $('subline').textContent = on ? `Browsing through ${serverLabel(s.current).name}` : 'Browser traffic is not encrypted';
  $('hint').textContent = on ? 'Tap to disconnect' : 'Tap to connect';
  const sel = on ? s.current : s.selectedId === 'auto' ? null : s.servers.find((x) => x.id === s.selectedId);
  const l = serverLabel(sel);
  $('loc-flag').textContent = l.flag;
  $('loc-name').textContent = l.name;
  $('loc-sub').textContent = s.selectedId === 'auto' && !on ? 'Auto · lowest load' : l.sub;
  $('webrtc').checked = s.blockWebRtc;
  $('lan').checked = s.bypassLan;
  $('who').textContent = `Signed in as ${s.username}`;
  renderList();
}

async function ensureHostPermission() {
  // Firefox MV3 may grant host access only on request; Chrome grants it at install.
  if (!api.permissions?.contains) return true;
  const perm = { origins: ['<all_urls>'] };
  if (await api.permissions.contains(perm)) return true;
  return api.permissions.request(perm);
}

$('power').onclick = async () => {
  err('main-error');
  const wasOn = state?.connected;
  if (!wasOn && !(await ensureHostPermission())) return err('main-error', 'OpsVPN needs access to all sites to route your browsing.');
  $('orb').classList.add('busy');
  try {
    render(await send(wasOn ? 'disconnect' : 'connect', { selectedId: state.selectedId }));
  } catch (ex) {
    err('main-error', ex.message);
  } finally {
    $('orb').classList.remove('busy');
  }
};
$('webrtc').onchange = async (e) => render(await send('options', { blockWebRtc: e.target.checked }));
$('lan').onchange = async (e) => render(await send('options', { bypassLan: e.target.checked }));
$('signout').onclick = async (e) => { e.preventDefault(); render(await send('signOut')); setMode('signin'); };

// ---------------------------------------------------------- locations
$('loc-btn').onclick = () => { show('locations'); $('search').value = ''; renderList(); $('search').focus(); };
$('back').onclick = () => show('main');
$('search').oninput = renderList;
$('refresh').onclick = async () => render(await send('refresh'));

function bars(load) {
  const lvl = load == null ? 0 : load < 40 ? 4 : load < 60 ? 3 : load < 80 ? 2 : 1;
  return `<span class="bars">${[1, 2, 3, 4].map((i) => `<i class="${i <= lvl ? 'f' : ''}" style="height:${i * 25}%"></i>`).join('')}</span>`;
}

function renderList() {
  if (!state) return;
  const q = $('search').value.trim().toLowerCase();
  const items = state.servers.filter((s) => !q || [s.name, s.city, country(s.countryCode || ''), s.countryCode].some((v) => (v || '').toLowerCase().includes(q)));
  const optimal = q ? '' : `<li data-id="auto" class="optimal ${state.selectedId === 'auto' ? 'sel' : ''}"><span class="flag">⚡</span><span class="grow"><strong>Optimal location</strong><small>Least busy server</small></span></li>`;
  $('list').innerHTML = optimal + items.map((s) => `
    <li data-id="${esc(s.id)}" class="${state.selectedId === s.id ? 'sel' : ''}">
      <span class="flag">${flag(s.countryCode)}</span>
      <span class="grow"><strong>${esc(country(s.countryCode || ''))}</strong><small>${esc(s.city || s.name)}</small></span>
      ${bars(s.load)}
    </li>`).join('') + (items.length ? '' : '<li class="muted">No locations match</li>');
}
$('list').onclick = async (e) => {
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  render(await send('select', { selectedId: li.dataset.id }));
  show('main');
};

send('state').then(render, (e) => { show('auth'); err('auth-error', e.message); });
