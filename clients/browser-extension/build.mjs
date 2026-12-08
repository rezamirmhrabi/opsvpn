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
  name: '__MSG_appName__',
  version,
  description: '__MSG_appDesc__',
  default_locale: 'en',
  homepage_url: 'https://opsvpn.live',
  icons,
  action: { default_title: 'OpsVPN', default_popup: 'popup.html', default_icon: icons },
  // proxy/privacy: route traffic and stop leaks; webRequest: answer the node's proxy login;
  // identity: Google / Apple sign-in; notifications: disconnect alerts.
  permissions: ['proxy', 'storage', 'alarms', 'privacy', 'webRequest', 'notifications', 'identity'],
  host_permissions: ['<all_urls>'],
  // Pages may only run the extension's own scripts and talk to HTTPS endpoints.
  content_security_policy: {
    extension_pages: "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  },
};

const targets = {
  chrome: {
    ...base,
    permissions: [...base.permissions, 'webRequestAuthProvider'],
    background: { service_worker: 'background.js' },
    minimum_chrome_version: '120',
  },
  firefox: {
    ...base,
    permissions: [...base.permissions, 'webRequestBlocking'],
    background: { scripts: ['config.js', 'lib/validate.js', 'lib/vault.js', 'background.js'] },
    browser_specific_settings: {
      gecko: {
        id: 'vpn@opsvpn.live',
        strict_min_version: '128.0',
        data_collection_permissions: { required: ['authenticationInfo', 'browsingActivity'] },
      },
    },
  },
};

fs.mkdirSync(dist, { recursive: true });
for (const [name, manifest] of Object.entries(targets)) {
  const out = path.join(dist, name);
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(src, out, { recursive: true });
  // Round country flags (flag-icons, MIT), shared with the desktop apps.
  fs.cpSync(path.join(here, '../shared/flags'), path.join(out, 'icons/flags'), { recursive: true });
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const file = path.join(dist, `opsvpn-${name}-${version}.${name === 'firefox' ? 'xpi' : 'zip'}`);
  fs.rmSync(file, { force: true });
  execFileSync('zip', ['-qr', '-X', file, '.'], { cwd: out });
  console.log(`built ${path.relative(here, file)}  (unpacked: ${path.relative(here, out)})`);
}
