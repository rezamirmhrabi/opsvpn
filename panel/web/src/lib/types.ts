export interface NodeInfo {
  id: string;
  name: string;
  url: string;
  countryCode: string;
  city: string;
  createdAt: string;
  tokenSet: boolean;
  ok?: boolean;
  error?: string;
}

export type UserStatus = 'active' | 'disabled' | 'expired';

export interface NodeUser {
  username: string;
  maxDevices: number;
  disabled: boolean;
  expiresAt: string | null;
  note: string;
  createdAt: string | null;
  status: UserStatus;
  online: number;
  devices: number;
  traffic30d: { up: number; down: number };
  lastSeen: string | null;
}

export interface MergedUser {
  username: string;
  nodes: Record<string, NodeUser>;
}

export interface Session {
  id: string;
  username: string;
  protocol: string;
  vpnIp: string | null;
  clientIp: string | null;
  since: string | null;
  up: number;
  down: number;
  device: string | null;
}

export interface Device {
  label: string;
  kind: 'app' | 'cli' | 'legacy';
  username: string | null;
  deviceId: string | null;
  ip: string;
  publicKey: string;
  endpoint: string | null;
  latestHandshake: string | null;
  active: boolean;
  up: number;
  down: number;
}

export interface DayTraffic {
  day: string;
  up: number;
  down: number;
  wireguard?: number;
  radius?: number;
}

export interface Overview {
  system: {
    hostname: string;
    domain: string;
    agentVersion: string;
    uptimeSec: number;
    cpus: number;
    cpuPercent: number | null;
    loadavg: number[];
    memory: { total: number; available: number };
    disk: { total: number; free: number } | null;
    network: { iface: string; rxBps: number; txBps: number } | null;
  };
  services: Record<string, string>;
  counts: {
    users: number;
    active: number;
    disabled: number;
    expired: number;
    expiringSoon: number;
    onlineUsers: number;
    sessions: number;
    devices: number;
    activeDevices: number;
  };
  protocols: Record<string, number>;
  traffic: { today: { up: number; down: number }; last30: { up: number; down: number }; series: DayTraffic[] };
  topUsers: { username: string; up: number; down: number }[];
}

export interface FanOut<T> {
  node: NodeInfo;
  ok: boolean;
  data?: T;
  error?: string;
}

export interface UserDetail extends Omit<NodeUser, 'devices'> {
  password: string;
  sessions: Session[];
  devices: Device[];
  series: DayTraffic[];
  history: { protocol: string; start: string | null; stop: string | null; clientIp: string | null; up: number; down: number }[];
}

export interface AuditEntry {
  time: string;
  admin: string;
  action: string;
  target?: string;
  ip: string;
  ok: boolean;
  detail?: string;
}
