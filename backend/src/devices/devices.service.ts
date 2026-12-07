import { ForbiddenException, Injectable } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { DbService } from '../database/db.service';
import { AgentClientService } from '../agent-client/agent-client.service';
import { ServersService } from '../servers/servers.service';
import { AuthUser } from '../common/jwt.guard';

@Injectable()
export class DevicesService {
  constructor(
    private readonly db: DbService,
    private readonly servers: ServersService,
    private readonly agentClient: AgentClientService,
  ) {}

  async registerWireGuardDevice(
    user: AuthUser,
    dto: {
      serverId: string;
      deviceId: string;
      deviceName: string;
      platform: 'android' | 'ios' | 'windows';
      publicKey: string;
    },
  ) {
    const node = await this.servers.getNodeOrThrow(dto.serverId);

    // Count distinct devices for this user across nodes (excluding current deviceId)
    const countRes = await this.db.query<{ cnt: number }>(
      `SELECT COUNT(DISTINCT device_id)::int AS cnt
       FROM wg_devices
       WHERE user_id = $1 AND device_id <> $2`,
      [user.sub, dto.deviceId],
    );
    const activeOtherDevices = countRes.rows[0]?.cnt ?? 0;
    if (activeOtherDevices >= user.maxDevices) {
      throw new ForbiddenException(
        `Device limit (${user.maxDevices}) reached. Remove an old device first.`,
      );
    }

    const peerConfig = await this.agentClient.registerWgPeer(node, {
      username: user.username,
      deviceId: dto.deviceId,
      publicKey: dto.publicKey,
    });

    await this.db.query(
      `INSERT INTO wg_devices (id, user_id, server_id, device_id, device_name, platform, public_key, assigned_ip)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (user_id, server_id, device_id) DO UPDATE SET
         device_name = EXCLUDED.device_name,
         platform = EXCLUDED.platform,
         public_key = EXCLUDED.public_key,
         assigned_ip = EXCLUDED.assigned_ip`,
      [
        crypto.randomUUID(),
        user.sub,
        dto.serverId,
        dto.deviceId,
        dto.deviceName,
        dto.platform,
        dto.publicKey,
        peerConfig.assignedIp,
      ],
    );

    return peerConfig;
  }

  async revokeWireGuardDevice(
    user: AuthUser,
    serverId: string,
    deviceId: string,
  ) {
    const node = await this.servers.getNodeOrThrow(serverId);
    await this.agentClient.removeWgPeer(node, user.username, deviceId);
    await this.db.query(
      'DELETE FROM wg_devices WHERE user_id = $1 AND server_id = $2 AND device_id = $3',
      [user.sub, serverId, deviceId],
    );
    return { revoked: true };
  }
}
