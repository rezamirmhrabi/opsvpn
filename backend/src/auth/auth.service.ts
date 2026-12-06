import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { DbService } from '../database/db.service';
import {
  AgentClientService,
  ServerNodeRow,
} from '../agent-client/agent-client.service';

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  radius_password: string;
  max_devices: number;
  is_active: boolean;
  expires_at: string | null;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DbService,
    private readonly jwt: JwtService,
    private readonly agentClient: AgentClientService,
  ) {}

  private signTokens(user: Pick<UserRow, 'id' | 'username' | 'max_devices'>) {
    const payload = {
      sub: user.id,
      username: user.username,
      maxDevices: user.max_devices,
    };
    const accessToken = this.jwt.sign(payload, {
      secret: process.env.JWT_SECRET || 'replace-with-strong-jwt-secret',
      expiresIn: '30d',
    });
    const refreshToken = this.jwt.sign(payload, {
      secret:
        process.env.JWT_REFRESH_SECRET || 'replace-with-strong-refresh-secret',
      expiresIn: '30d',
    });
    const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
    return { accessToken, refreshToken, expiresAt };
  }

  async login(username: string, password: string) {
    const res = await this.db.query<UserRow>(
      'SELECT * FROM users WHERE username = $1 LIMIT 1',
      [username],
    );
    let user = res.rows[0];

    // If the user was created directly via `opsvpn-user add` on a Linux VPS,
    // verify against active VPS FreeRADIUS databases and import them transparently.
    if (!user) {
      const nodes = await this.db.query<ServerNodeRow>(
        'SELECT * FROM servers WHERE is_active = TRUE',
      );
      for (const node of nodes.rows) {
        try {
          const verified = await this.agentClient.verifyRadiusUser(node, {
            username,
            password,
          });
          if (verified.valid) {
            const id = crypto.randomUUID();
            const hash = await bcrypt.hash(password, 10);
            await this.db.query(
              `INSERT INTO users (id, username, password_hash, radius_password, max_devices)
               VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT (username) DO NOTHING`,
              [id, username, hash, password, verified.maxDevices],
            );
            const imported = await this.db.query<UserRow>(
              'SELECT * FROM users WHERE username = $1 LIMIT 1',
              [username],
            );
            user = imported.rows[0];
            break;
          }
        } catch {
          // Try next active node
        }
      }
    }

    if (!user || !user.is_active) {
      throw new UnauthorizedException('Invalid credentials');
    }
    if (user.expires_at && new Date(user.expires_at).getTime() < Date.now()) {
      throw new UnauthorizedException('Subscription expired');
    }
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      throw new UnauthorizedException('Invalid credentials');
    }
    return {
      ...this.signTokens(user),
      user: {
        id: user.id,
        username: user.username,
        maxDevices: user.max_devices,
        // Returned after authenticated login so native IKEv2/OpenVPN/OpenConnect
        // engines on-device can authenticate directly with FreeRADIUS.
        vpnPassword: user.radius_password,
      },
    };
  }

  async refresh(refreshToken: string) {
    try {
      const decoded = await this.jwt.verifyAsync<{ sub: string }>(refreshToken, {
        secret:
          process.env.JWT_REFRESH_SECRET || 'replace-with-strong-refresh-secret',
      });
      const res = await this.db.query<UserRow>(
        'SELECT * FROM users WHERE id = $1 AND is_active = TRUE LIMIT 1',
        [decoded.sub],
      );
      const user = res.rows[0];
      if (!user) throw new UnauthorizedException();
      if (user.expires_at && new Date(user.expires_at).getTime() < Date.now()) {
        throw new UnauthorizedException('Subscription expired');
      }
      return {
        ...this.signTokens(user),
        user: {
          id: user.id,
          username: user.username,
          maxDevices: user.max_devices,
          vpnPassword: user.radius_password,
        },
      };
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  async getProfile(userId: string) {
    const res = await this.db.query<UserRow>(
      'SELECT id, username, max_devices, is_active, expires_at FROM users WHERE id = $1',
      [userId],
    );
    const user = res.rows[0];
    if (!user) throw new NotFoundException('User not found');
    return {
      id: user.id,
      username: user.username,
      maxDevices: user.max_devices,
      isActive: user.is_active,
      expiresAt: user.expires_at,
    };
  }

  async createUserAndSyncRadius(
    username: string,
    password: string,
    maxDevices: number,
  ) {
    const id = crypto.randomUUID();
    const hash = await bcrypt.hash(password, 10);
    await this.db.query(
      `INSERT INTO users (id, username, password_hash, radius_password, max_devices)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (username) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           radius_password = EXCLUDED.radius_password,
           max_devices = EXCLUDED.max_devices,
           is_active = TRUE`,
      [id, username, hash, password, maxDevices],
    );

    const nodes = await this.db.query<ServerNodeRow>(
      'SELECT * FROM servers WHERE is_active = TRUE',
    );
    const syncResults = await Promise.allSettled(
      nodes.rows.map((node) =>
        this.agentClient.syncRadiusUser(node, { username, password, maxDevices }),
      ),
    );
    return {
      username,
      maxDevices,
      syncedNodes: syncResults.filter((r) => r.status === 'fulfilled').length,
      totalNodes: nodes.rows.length,
    };
  }
}
