import { Injectable, NotFoundException } from '@nestjs/common';
import { DbService } from '../database/db.service';
import {
  AgentClientService,
  ServerNodeRow,
} from '../agent-client/agent-client.service';

@Injectable()
export class ServersService {
  constructor(
    private readonly db: DbService,
    private readonly agentClient: AgentClientService,
  ) {}

  async getNodeOrThrow(id: string): Promise<ServerNodeRow> {
    const res = await this.db.query<ServerNodeRow>(
      'SELECT * FROM servers WHERE id = $1 AND is_active = TRUE LIMIT 1',
      [id],
    );
    const node = res.rows[0];
    if (!node) throw new NotFoundException(`Server '${id}' not found`);
    return node;
  }

  async listPublicServers() {
    const res = await this.db.query<ServerNodeRow>(
      'SELECT * FROM servers WHERE is_active = TRUE ORDER BY country_code, city',
    );
    return Promise.all(
      res.rows.map(async (s) => {
        let load = 15;
        try {
          const health = await this.agentClient.getHealth(s);
          load = Math.min(100, Math.round((health.wgPeers + health.radiusOnline) * 2 + health.load1m * 10));
        } catch {
          load = 0;
        }
        return {
          id: s.id,
          name: s.name,
          countryCode: s.country_code,
          city: s.city,
          domain: s.domain,
          publicIp: s.public_ip,
          protocols: s.protocols,
          dns: s.dns_ip,
          load,
          endpoints: {
            wireguard: { port: s.wg_port },
            ikev2: { remoteId: s.domain, ports: [500, 4500] },
            openvpn: { udpPort: s.ovpn_udp_port, tcpPort: s.ovpn_tcp_port },
            openconnect: { port: s.ocserv_port },
          },
        };
      }),
    );
  }

  async getIkev2Profile(id: string) {
    const node = await this.getNodeOrThrow(id);
    return {
      serverId: node.id,
      serverAddress: node.domain,
      remoteId: node.domain,
      authMethod: 'EAP-MSCHAPv2',
      dns: node.dns_ip,
    };
  }

  async getOpenVpnProfile(id: string, transport: 'udp' | 'tcp') {
    const node = await this.getNodeOrThrow(id);
    return this.agentClient.getOpenVpnProfile(node, transport);
  }

  async getOpenConnectProfile(id: string) {
    const node = await this.getNodeOrThrow(id);
    return {
      serverId: node.id,
      serverUrl: `https://${node.domain}:${node.ocserv_port}`,
      port: node.ocserv_port,
      protocol: 'anyconnect',
      dns: node.dns_ip,
    };
  }

  async upsertServer(input: {
    id: string;
    name: string;
    countryCode: string;
    city: string;
    domain: string;
    publicIp: string;
    agentUrl: string;
    agentSecret: string;
    dnsIp?: string;
    wgPort?: number;
    ovpnUdpPort?: number;
    ovpnTcpPort?: number;
    ocservPort?: number;
    protocols?: string[];
  }) {
    await this.db.query(
      `INSERT INTO servers (
        id, name, country_code, city, domain, public_ip, agent_url, agent_secret,
        dns_ip, wg_port, ovpn_udp_port, ovpn_tcp_port, ocserv_port, protocols
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        country_code = EXCLUDED.country_code,
        city = EXCLUDED.city,
        domain = EXCLUDED.domain,
        public_ip = EXCLUDED.public_ip,
        agent_url = EXCLUDED.agent_url,
        agent_secret = EXCLUDED.agent_secret,
        dns_ip = EXCLUDED.dns_ip,
        wg_port = EXCLUDED.wg_port,
        ovpn_udp_port = EXCLUDED.ovpn_udp_port,
        ovpn_tcp_port = EXCLUDED.ovpn_tcp_port,
        ocserv_port = EXCLUDED.ocserv_port,
        protocols = EXCLUDED.protocols,
        is_active = TRUE`,
      [
        input.id,
        input.name,
        input.countryCode,
        input.city,
        input.domain,
        input.publicIp,
        input.agentUrl,
        input.agentSecret,
        input.dnsIp ?? '10.99.0.1',
        input.wgPort ?? 51820,
        input.ovpnUdpPort ?? 1194,
        input.ovpnTcpPort ?? 8443,
        input.ocservPort ?? 443,
        JSON.stringify(
          input.protocols ?? ['wireguard', 'ikev2', 'openvpn', 'openconnect'],
        ),
      ],
    );
    return { saved: true, id: input.id };
  }
}
