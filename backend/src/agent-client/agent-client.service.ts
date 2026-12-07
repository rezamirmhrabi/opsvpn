import { Injectable, BadGatewayException } from '@nestjs/common';

export interface ServerNodeRow {
  id: string;
  name: string;
  country_code: string;
  city: string;
  domain: string;
  public_ip: string;
  agent_url: string;
  agent_secret: string;
  dns_ip: string;
  wg_port: number;
  ovpn_udp_port: number;
  ovpn_tcp_port: number;
  ocserv_port: number;
  protocols: string[];
}

export interface AgentWgPeerResponse {
  label: string;
  assignedIp: string;
  serverPublicKey: string;
  presharedKey: string;
  endpoint: string;
  dns: string;
  allowedIps: string[];
  mtu: number;
  persistentKeepalive: number;
}

@Injectable()
export class AgentClientService {
  async request<T>(
    node: Pick<ServerNodeRow, 'agent_url' | 'agent_secret'>,
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const url = `${node.agent_url.replace(/\/+$/, '')}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        // A dead node must not hang API requests (e.g. the server list).
        signal: AbortSignal.timeout(8000),
        headers: {
          'Content-Type': 'application/json',
          'X-OpsVPN-Agent-Secret': node.agent_secret,
          ...(init.headers || {}),
        },
      });
    } catch (err) {
      throw new BadGatewayException(
        `Node agent unreachable: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new BadGatewayException(
        `Node agent error (${res.status}): ${detail || res.statusText}`,
      );
    }
    return (await res.json()) as T;
  }

  registerWgPeer(
    node: ServerNodeRow,
    payload: { username: string; deviceId: string; publicKey: string },
  ) {
    return this.request<AgentWgPeerResponse>(node, '/agent/v1/wireguard/peers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  removeWgPeer(node: ServerNodeRow, username: string, deviceId: string) {
    return this.request<{ removed: boolean }>(
      node,
      `/agent/v1/wireguard/peers/${encodeURIComponent(username)}/${encodeURIComponent(deviceId)}`,
      { method: 'DELETE' },
    );
  }

  getOpenVpnProfile(node: ServerNodeRow, transport: 'udp' | 'tcp') {
    return this.request<{
      transport: string;
      port: number;
      dns: string;
      ovpnProfile: string;
    }>(node, `/agent/v1/openvpn/profile/${transport}`);
  }

  syncRadiusUser(
    node: ServerNodeRow,
    payload: { username: string; password: string; maxDevices: number },
  ) {
    return this.request<{ synced: boolean }>(node, '/agent/v1/radius/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  verifyRadiusUser(
    node: ServerNodeRow,
    payload: { username: string; password: string },
  ) {
    return this.request<{ valid: boolean; maxDevices: number }>(
      node,
      '/agent/v1/radius/verify',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  }

  getHealth(node: ServerNodeRow) {
    return this.request<{
      status: string;
      wgPeers: number;
      radiusOnline: number;
      load1m: number;
    }>(node, '/agent/v1/health');
  }
}
