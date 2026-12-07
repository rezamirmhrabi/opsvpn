import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool, QueryResultRow } from 'pg';
import { requireEnv } from '../common/config';

@Injectable()
export class DbService implements OnModuleInit, OnModuleDestroy {
  readonly pool: Pool;

  constructor() {
    this.pool = new Pool({
      connectionString: requireEnv('DATABASE_URL'),
    });
  }

  async onModuleInit() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        radius_password TEXT NOT NULL,
        max_devices INT NOT NULL DEFAULT 5,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS servers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        country_code TEXT NOT NULL,
        city TEXT NOT NULL,
        domain TEXT NOT NULL,
        public_ip TEXT NOT NULL,
        agent_url TEXT NOT NULL,
        agent_secret TEXT NOT NULL,
        dns_ip TEXT NOT NULL DEFAULT '10.99.0.1',
        wg_port INT NOT NULL DEFAULT 51820,
        ovpn_udp_port INT NOT NULL DEFAULT 1194,
        ovpn_tcp_port INT NOT NULL DEFAULT 8443,
        ocserv_port INT NOT NULL DEFAULT 443,
        protocols JSONB NOT NULL DEFAULT '["wireguard","ikev2","openvpn","openconnect"]'::jsonb,
        is_active BOOLEAN NOT NULL DEFAULT TRUE
      );

      CREATE TABLE IF NOT EXISTS wg_devices (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        device_id TEXT NOT NULL,
        device_name TEXT NOT NULL,
        platform TEXT NOT NULL,
        public_key TEXT NOT NULL,
        assigned_ip TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, server_id, device_id)
      );
    `);

    // Seed the first node only when an agent secret is configured; a node row
    // with a placeholder secret would let anyone who guesses it act as the backend.
    if (!process.env.SEED_PRIMARY_AGENT_SECRET) return;
    const existing = await this.pool.query<{ cnt: number }>(
      'SELECT COUNT(*)::int AS cnt FROM servers',
    );
    if ((existing.rows[0]?.cnt ?? 0) === 0) {
      const domain = process.env.SEED_PRIMARY_DOMAIN || 'opsvpn.tech';
      await this.pool.query(
        `INSERT INTO servers (
          id, name, country_code, city, domain, public_ip, agent_url, agent_secret,
          dns_ip, wg_port, ovpn_udp_port, ovpn_tcp_port, ocserv_port, protocols
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
        ON CONFLICT (id) DO NOTHING`,
        [
          'de1',
          'Germany - Frankfurt',
          'DE',
          'Frankfurt',
          domain,
          process.env.SEED_PRIMARY_IP || '0.0.0.0',
          process.env.SEED_PRIMARY_AGENT_URL || 'http://127.0.0.1:9443',
          process.env.SEED_PRIMARY_AGENT_SECRET,
          '10.99.0.1',
          51820,
          1194,
          8443,
          443,
          JSON.stringify(['wireguard', 'ikev2', 'openvpn', 'openconnect']),
        ],
      );
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ) {
    return this.pool.query<T>(text, params);
  }
}
