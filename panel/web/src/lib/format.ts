const numFmt = new Intl.NumberFormat('en-US');
const numFmt1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export const num = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? '—' : numFmt.format(n));
export const num1 = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? '—' : numFmt1.format(n));

export function bytes(n: number | null | undefined): string {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${numFmt1.format(i >= 2 ? Math.round(v * 10) / 10 : Math.round(v))} ${units[i]}`;
}

/** Compact unit for chart axes. */
export function bytesShort(n: number): string {
  if (!n) return '0';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : Math.round(v * 10) / 10} ${units[i]}`;
}

export function bitrate(bytesPerSec: number): string {
  const bits = bytesPerSec * 8;
  if (bits < 1000) return `${num(Math.round(bits))} b/s`;
  if (bits < 1e6) return `${num1(bits / 1e3)} Kb/s`;
  if (bits < 1e9) return `${num1(bits / 1e6)} Mb/s`;
  return `${num1(bits / 1e9)} Gb/s`;
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
const dateShortFmt = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export const date = (iso: string | null | undefined) => (iso ? dateFmt.format(new Date(iso)) : '—');
export const dateShort = (iso: string) => dateShortFmt.format(new Date(iso));
export const dateTime = (iso: string | null | undefined) => (iso ? dateTimeFmt.format(new Date(iso)) : '—');

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function ago(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return 'Just now';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  if (abs < 86400 * 365) return rtf.format(Math.round(diff / (86400 * 30)), 'month');
  return rtf.format(Math.round(diff / (86400 * 365)), 'year');
}

export function duration(sec: number): string {
  if (sec < 60) return `${Math.max(0, Math.round(sec))}s`;
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d${h ? ` ${h}h` : ''}`;
  if (h) return `${h}h${m ? ` ${m}m` : ''}`;
  return `${m}m`;
}

export function daysLeft(iso: string | null): number | null {
  if (!iso) return null;
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86400_000);
}

export function flag(cc: string | undefined): string {
  if (!cc || !/^[A-Za-z]{2}$/.test(cc)) return '🌐';
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

export const PROTOCOLS: Record<string, { label: string; color: string }> = {
  wireguard: { label: 'WireGuard', color: '#7B4A6A' },
  ikev2: { label: 'IKEv2', color: '#E27A9F' },
  openvpn: { label: 'OpenVPN', color: '#F59E0B' },
  openconnect: { label: 'Cisco', color: '#10B981' },
  other: { label: 'Other', color: '#94A3B8' },
};

export function randomUsername(): string {
  const words = ['sky', 'nova', 'luna', 'atlas', 'echo', 'pixel', 'orbit', 'zen', 'ember', 'aria'];
  const w = words[Math.floor(Math.random() * words.length)];
  return `${w}${Math.floor(1000 + Math.random() * 9000)}`;
}

export function randomPassword(len = 12): string {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (x) => a[x % a.length]).join('');
}

export function toDateInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function fromDateInput(v: string): string | null {
  if (!v) return null;
  return new Date(`${v}T23:59:59`).toISOString();
}

export function addDays(base: string | null, days: number): string {
  const start = base && new Date(base).getTime() > Date.now() ? new Date(base) : new Date();
  start.setDate(start.getDate() + days);
  start.setHours(23, 59, 59, 0);
  return start.toISOString();
}
