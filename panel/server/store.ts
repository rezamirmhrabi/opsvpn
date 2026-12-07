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

interface Data {
  admins: Admin[];
  nodes: NodeConfig[];
}

/** Small JSON file store (atomic writes, 0600). The panel holds little data. */
export class Store {
  private data: Data;
  private readonly file: string;

  constructor(readonly dir: string) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = path.join(dir, 'data.json');
    this.data = fs.existsSync(this.file)
      ? { admins: [], nodes: [], ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }
      : { admins: [], nodes: [] };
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
