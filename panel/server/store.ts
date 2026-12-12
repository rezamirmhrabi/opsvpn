import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface Admin {
  username: string;
  passwordHash: string;
  totpSecret: string | null;
  createdAt: string;
}

export interface NodeConfig {
  id: string;
  name: string;
  url: string; // https://vpn.example.com:9444
  token: string;
  countryCode: string;
  city: string;
  createdAt: string;
}

/** An end-user account created from the app (self sign-up or Google / Apple). */
export interface AppAccount {
  username: string; // the VPN username on every node
  provider: 'password' | 'google' | 'apple';
  subject: string | null; // provider user id ("sub"), null for password accounts
  email: string | null;
  /** true once the address was confirmed with a code (website sign-up), or came from Google / Apple. */
  emailVerified?: boolean;
  createdAt: string;
}

/** Outgoing mail (verification and password-reset codes). */
export interface EmailSettings {
  /** How mail is sent: the Resend API (an API key) or any SMTP server. */
  provider: 'resend' | 'smtp';
  /** Resend API key (re_…). Never sent back to the browser. */
  resendKey: string;
  host: string;
  port: number;
  security: 'ssl' | 'starttls' | 'none';
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
  /** Website sign-up needs the emailed code (only when email is set up). */
  requireVerification: boolean;
}

export const DEFAULT_EMAIL: EmailSettings = {
  provider: 'resend',
  resendKey: '',
  host: '',
  port: 587,
  security: 'starttls',
  user: '',
  pass: '',
  fromEmail: '',
  fromName: 'OpsVPN',
  requireVerification: true,
};

export interface SignupSettings {
  enabled: boolean;
  trialDays: number; // 0 = no expiry
  maxDevices: number;
  googleClientIds: string[]; // OAuth client IDs accepted as the ID token audience
  appleClientIds: string[]; // Apple Services ID (web/Android) and iOS bundle ID
  publicUrl: string; // https://opsvpn.live, used for the Apple redirect URI
}

export const DEFAULT_SIGNUP: SignupSettings = {
  enabled: false,
  trialDays: 3,
  maxDevices: 2,
  googleClientIds: [],
  appleClientIds: [],
  publicUrl: '',
};

/** A plan shown on the website's pricing section. */
export interface Plan {
  id: string;
  name: string; // "Monthly", "Family" …
  days: number; // length of the plan: 30, 90, 365 …
  devices: number;
  price: number;
  oldPrice: number | null; // shown struck through when higher than price
  currency: string; // "$", "€", "USDT", "Toman" …
  currencyAfter: boolean; // "15 USDT" instead of "$15"
  badge: string; // "Most popular", "Best value" … empty = none
  featured: boolean; // highlighted card
  features: string[]; // extra lines under the price
  buyUrl: string; // empty = the site's main "buy" link
  active: boolean; // hidden from the website when false
}

/** Links and contact details shown on the website. */
export interface SiteSettings {
  buyUrl: string;
  telegram: string;
  email: string;
  downloads: { android: string; ios: string; windows: string; macos: string; chrome: string; firefox: string };
  /** Store pages; the website shows each store's badge and greys it out until its link is set. */
  stores: StoreLinks;
}

export interface StoreLinks {
  googlePlay: string;
  appStore: string;
  chromeStore: string;
  firefoxStore: string;
  edgeStore: string;
}

/** The host each store link must point to (checked when the links are saved). */
export const STORE_HOSTS: Record<keyof StoreLinks, string[]> = {
  googlePlay: ['play.google.com'],
  appStore: ['apps.apple.com'],
  chromeStore: ['chromewebstore.google.com', 'chrome.google.com'],
  firefoxStore: ['addons.mozilla.org'],
  edgeStore: ['microsoftedge.microsoft.com'],
};

export type Platform = keyof SiteSettings['downloads'];
export const PLATFORMS: Platform[] = ['android', 'ios', 'windows', 'macos', 'chrome', 'firefox'];

/** An app file uploaded in the panel, served from DATA_DIR/downloads/<platform>/. */
export interface AppFile {
  name: string; // original file name, e.g. OpsVPN-1.4.0.apk
  size: number;
  sha256: string;
  version: string;
  uploadedAt: string;
}

export const DEFAULT_SITE: SiteSettings = {
  buyUrl: '',
  telegram: '',
  email: 'support@opsvpn.live',
  downloads: { android: '', ios: '', windows: '', macos: '', chrome: '', firefox: '' },
  stores: { googlePlay: '', appStore: '', chromeStore: '', firefoxStore: '', edgeStore: '' },
};

export const DEFAULT_PLANS: Plan[] = [
  { id: 'm1', name: 'Monthly', days: 30, devices: 2, price: 3.99, oldPrice: null, currency: '$', currencyAfter: false, badge: '', featured: false, features: [], buyUrl: '', active: true },
  { id: 'm3', name: 'Quarterly', days: 90, devices: 3, price: 9.99, oldPrice: 11.97, currency: '$', currencyAfter: false, badge: 'Most popular', featured: true, features: [], buyUrl: '', active: true },
  { id: 'm12', name: 'Yearly', days: 365, devices: 5, price: 29.99, oldPrice: 47.88, currency: '$', currencyAfter: false, badge: 'Best value', featured: false, features: [], buyUrl: '', active: true },
];

interface Data {
  admins: Admin[];
  nodes: NodeConfig[];
  accounts: AppAccount[];
  signup: SignupSettings;
  plans: Plan[];
  site: SiteSettings;
  /** HMAC key for customer-portal sign-in cookies (created on first start). */
  portalKey?: string;
  files?: Partial<Record<Platform, AppFile>>;
  email?: EmailSettings;
}

/** Small JSON file store (atomic writes, 0600). The panel holds little data. */
export class Store {
  private data: Data;
  private readonly file: string;

  constructor(readonly dir: string) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = path.join(dir, 'data.json');
    this.data = fs.existsSync(this.file)
      ? { admins: [], nodes: [], accounts: [], ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }
      : { admins: [], nodes: [], accounts: [], signup: { ...DEFAULT_SIGNUP } };
    this.data.signup = { ...DEFAULT_SIGNUP, ...(this.data.signup || {}) };
    if (!Array.isArray(this.data.plans)) this.data.plans = DEFAULT_PLANS.map((p) => ({ ...p, features: [...p.features] }));
    const site: Partial<SiteSettings> = this.data.site || {};
    this.data.site = { ...DEFAULT_SITE, ...site, downloads: { ...DEFAULT_SITE.downloads, ...(site.downloads || {}) }, stores: { ...DEFAULT_SITE.stores, ...(site.stores || {}) } };
    // Older versions shipped a placeholder Telegram link (not a real account): clear it.
    const PLACEHOLDER = 'https://t.me/opsvpn';
    if (this.data.site.buyUrl === PLACEHOLDER) this.data.site.buyUrl = '';
    if (this.data.site.telegram === PLACEHOLDER) this.data.site.telegram = '';
    for (const p of this.data.plans) if (p.buyUrl === PLACEHOLDER) p.buyUrl = '';
    if (!this.data.portalKey) {
      this.data.portalKey = crypto.randomBytes(32).toString('base64url');
      if (fs.existsSync(this.file)) this.save();
    }
  }

  get files(): Readonly<Partial<Record<Platform, AppFile>>> {
    return this.data.files || {};
  }
  setFile(platform: Platform, file: AppFile | null) {
    const files = { ...(this.data.files || {}) };
    if (file) files[platform] = file;
    else delete files[platform];
    this.data.files = files;
    this.save();
  }

  get portalKey(): string {
    return this.data.portalKey!;
  }

  private save() {
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  get admins(): readonly Admin[] {
    return this.data.admins;
  }
  findAdmin(username: string) {
    return this.data.admins.find((a) => a.username === username);
  }
  upsertAdmin(admin: Admin) {
    this.data.admins = [...this.data.admins.filter((a) => a.username !== admin.username), admin];
    this.save();
  }
  deleteAdmin(username: string) {
    this.data.admins = this.data.admins.filter((a) => a.username !== username);
    this.save();
  }

  get nodes(): readonly NodeConfig[] {
    return this.data.nodes;
  }
  findNode(id: string) {
    return this.data.nodes.find((n) => n.id === id);
  }
  addNode(input: Omit<NodeConfig, 'id' | 'createdAt'>): NodeConfig {
    const node: NodeConfig = { ...input, id: crypto.randomUUID().slice(0, 8), createdAt: new Date().toISOString() };
    this.data.nodes.push(node);
    this.save();
    return node;
  }
  updateNode(id: string, patch: Partial<Omit<NodeConfig, 'id' | 'createdAt'>>) {
    const node = this.findNode(id);
    if (!node) return undefined;
    Object.assign(node, patch);
    this.save();
    return node;
  }
  deleteNode(id: string) {
    this.data.nodes = this.data.nodes.filter((n) => n.id !== id);
    this.save();
  }

  get signup(): Readonly<SignupSettings> {
    return this.data.signup;
  }
  setSignup(patch: Partial<SignupSettings>) {
    this.data.signup = { ...this.data.signup, ...patch };
    this.save();
    return this.data.signup;
  }

  get plans(): readonly Plan[] {
    return this.data.plans;
  }
  setPlans(plans: Plan[]) {
    this.data.plans = plans;
    this.save();
  }

  get site(): Readonly<SiteSettings> {
    return this.data.site;
  }
  setSite(site: SiteSettings) {
    this.data.site = site;
    this.save();
  }

  get accounts(): readonly AppAccount[] {
    return this.data.accounts;
  }
  findAccountBySubject(provider: AppAccount['provider'], subject: string) {
    return this.data.accounts.find((a) => a.provider === provider && a.subject === subject);
  }
  findAccount(username: string) {
    return this.data.accounts.find((a) => a.username === username);
  }
  findAccountByEmail(email: string) {
    const e = email.trim().toLowerCase();
    return e ? this.data.accounts.find((a) => a.email?.toLowerCase() === e) : undefined;
  }
  updateAccount(username: string, patch: Partial<AppAccount>) {
    const a = this.data.accounts.find((x) => x.username === username);
    if (!a) return;
    Object.assign(a, patch);
    this.save();
  }

  get email(): Readonly<EmailSettings> {
    const saved: Partial<EmailSettings> = this.data.email || {};
    // Panels set up before Resend support keep using their SMTP server.
    const provider = saved.provider ?? (saved.host ? 'smtp' : 'resend');
    return { ...DEFAULT_EMAIL, ...saved, provider };
  }
  setEmail(settings: EmailSettings) {
    this.data.email = settings;
    this.save();
  }
  addAccount(account: AppAccount) {
    this.data.accounts.push(account);
    this.save();
  }
  deleteAccount(username: string) {
    this.data.accounts = this.data.accounts.filter((a) => a.username !== username);
    this.save();
  }
}

/** Append-only audit log (JSON lines), rotated at 5 MB. */
export class AuditLog {
  private readonly file: string;
  constructor(dir: string) {
    this.file = path.join(dir, 'audit.log');
  }
  write(entry: { admin: string; action: string; target?: string; ip: string; ok: boolean; detail?: string }) {
    try {
      if (fs.existsSync(this.file) && fs.statSync(this.file).size > 5 * 1024 * 1024) {
        fs.renameSync(this.file, `${this.file}.1`);
      }
      fs.appendFileSync(this.file, JSON.stringify({ time: new Date().toISOString(), ...entry }) + '\n', {
        mode: 0o600,
      });
    } catch {
      // never fail a request because of the audit log
    }
  }
  read(limit: number) {
    try {
      const lines = fs.readFileSync(this.file, 'utf8').trim().split('\n').filter(Boolean);
      return lines.slice(-limit).reverse().map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  }
}
