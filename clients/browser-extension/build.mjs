// Builds the OpsVPN browser extension for each browser from src/:
//   node build.mjs            → dist/opsvpn-chrome-<v>.zip  (Chrome, Edge, Brave, Opera)
//                               dist/opsvpn-firefox-<v>.xpi (Firefox)
// No dependencies; uses the system `zip`.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const here = path.dirname(new URL(import.meta.url).pathname);
const src = path.join(here, 'src');
const dist = path.join(here, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));
const version = pkg.version;

const icons = { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' };
const base = {
  manifest_version: 3,
  name: 'OpsVPN',
  version,
  description: 'Encrypt your browsing with OpsVPN: one tap, servers worldwide, WebRTC leak protection.',
  homepage_url: 'https://opsvpn.live',
  icons,
  action: { default_title: 'OpsVPN', default_popup: 'popup.html', default_icon: icons },
  permissions: ['proxy', 'storage', 'alarms', 'privacy', 'webRequest'],
  host_permissions: ['<all_urls>'],
};

const targets = {
  chrome: {
    ...base,
    permissions: [...base.permissions, 'webRequestAuthProvider'],
    background: { service_worker: 'background.js' },
    minimum_chrome_version: '108',
  },
  firefox: {
    ...base,
    permissions: [...base.permissions, 'webRequestBlocking'],
    background: { scripts: ['config.js', 'background.js'] },
    browser_specific_settings: { gecko: { id: 'vpn@opsvpn.live', strict_min_version: '115.0' } },
  },
};

fs.mkdirSync(dist, { recursive: true });
for (const [name, manifest] of Object.entries(targets)) {
  const out = path.join(dist, name);
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(src, out, { recursive: true });
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const file = path.join(dist, `opsvpn-${name}-${version}.${name === 'firefox' ? 'xpi' : 'zip'}`);
  fs.rmSync(file, { force: true });
  execFileSync('zip', ['-qr', '-X', file, '.'], { cwd: out });
  console.log(`built ${path.relative(here, file)}  (unpacked: ${path.relative(here, out)})`);
}
