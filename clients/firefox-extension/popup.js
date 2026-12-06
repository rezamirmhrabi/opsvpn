function countryCodeToFlag(code) {
  const clean = (code || '').trim().toUpperCase();
  if (clean.length !== 2) return '\uD83C\uDF10';
  return String.fromCodePoint(
    0x1f1e6 + (clean.charCodeAt(0) - 65),
    0x1f1e6 + (clean.charCodeAt(1) - 65)
  );
}

const el = {
  statusPill: document.getElementById('status-pill'),
  orbRing: document.getElementById('orb-ring'),
  connectBtn: document.getElementById('connect-btn'),
  connectLabel: document.getElementById('connect-label'),
  errorBox: document.getElementById('error-box'),
  serverSelect: document.getElementById('server-select'),
  usernameInput: document.getElementById('username-input'),
  passwordInput: document.getElementById('password-input'),
  bypassLan: document.getElementById('bypass-lan')
};

let currentState = null;

function showError(msg) {
  if (!msg) {
    el.errorBox.textContent = '';
    el.errorBox.classList.add('hidden');
  } else {
    el.errorBox.textContent = msg;
    el.errorBox.classList.remove('hidden');
  }
}

function render(state) {
  currentState = state;
  el.usernameInput.value = state.username || '';
  el.passwordInput.value = state.password || '';
  el.bypassLan.checked = state.bypassLan !== false;

  const servers = Array.isArray(state.servers) && state.servers.length > 0
    ? state.servers
    : OPSVPN_CONFIG.BUILTIN_SERVERS;

  const autoOpt = `<option value="auto" ${state.selectedServerId === 'auto' ? 'selected' : ''}>\u26A1 Auto (Fastest Server)</option>`;
  const serverOpts = servers
    .map((s) => {
      const flag = countryCodeToFlag(s.countryCode);
      const selected = state.selectedServerId === s.id ? 'selected' : '';
      return `<option value="${s.id}" ${selected}>${flag} ${s.name}</option>`;
    })
    .join('');

  el.serverSelect.innerHTML = autoOpt + serverOpts;

  if (state.connected) {
    const flag = countryCodeToFlag(state.countryCode);
    el.statusPill.textContent = `PROTECTED \u2022 ${flag} ${state.serverName || 'OpsVPN'}`;
    el.statusPill.className = 'pill pill-on';
    el.orbRing.classList.add('connected');
    el.connectLabel.textContent = 'DISCONNECT';
  } else {
    el.statusPill.textContent = 'NOT PROTECTED';
    el.statusPill.className = 'pill pill-off';
    el.orbRing.classList.remove('connected');
    el.connectLabel.textContent = 'CONNECT';
  }
}

el.connectBtn.addEventListener('click', async () => {
  showError('');
  if (currentState && currentState.connected) {
    const next = await browser.runtime.sendMessage({ type: 'DISCONNECT' });
    render(next);
    return;
  }

  const username = el.usernameInput.value.trim();
  const password = el.passwordInput.value;

  if (!username || !password) {
    showError('Please enter your username and password.');
    return;
  }

  el.connectBtn.disabled = true;
  el.connectLabel.textContent = 'CONNECTING...';
  try {
    const next = await browser.runtime.sendMessage({
      type: 'CONNECT',
      payload: {
        selectedServerId: el.serverSelect.value || 'auto',
        username,
        password,
        bypassLan: el.bypassLan.checked
      }
    });
    render(next);
  } catch (err) {
    showError(err.message || 'Connection failed');
    el.connectLabel.textContent = 'CONNECT';
  } finally {
    el.connectBtn.disabled = false;
  }
});

browser.runtime.sendMessage({ type: 'GET_STATE' }).then(render);
