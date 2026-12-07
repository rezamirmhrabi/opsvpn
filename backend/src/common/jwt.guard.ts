import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DbService } from '../database/db.service';
import { jwtSecret } from './config';

export interface AuthUser {
  sub: string;
  username: string;
  maxDevices: number;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly db: DbService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authHeader = req.headers['authorization'];
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing Bearer token');
    }
    const token = authHeader.slice(7);
    let payload: AuthUser;
    try {
      payload = await this.jwt.verifyAsync<AuthUser>(token, { secret: jwtSecret() });
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    // Tokens live 30 days: re-check the account on every request so that
    // deactivated or expired users lose access immediately.
    const res = await this.db.query<{
      username: string;
      max_devices: number;
      is_active: boolean;
      expires_at: string | null;
    }>('SELECT username, max_devices, is_active, expires_at FROM users WHERE id = $1', [
      payload.sub,
    ]);
    const user = res.rows[0];
    if (
      !user ||
      !user.is_active ||
      (user.expires_at && new Date(user.expires_at).getTime() < Date.now())
    ) {
      throw new UnauthorizedException('Account is disabled or expired');
    }
    req.user = { sub: payload.sub, username: user.username, maxDevices: user.max_devices };
    return true;
  }
}
