import {
  Body,
  Controller,
  Delete,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsIn, IsString, Matches } from 'class-validator';
import { AuthUser, JwtAuthGuard } from '../common/jwt.guard';
import { DevicesService } from './devices.service';

class RegisterWireGuardDto {
  @IsString()
  serverId!: string;

  @IsString()
  deviceId!: string;

  @IsString()
  deviceName!: string;

  @IsIn(['android', 'ios', 'windows'])
  platform!: 'android' | 'ios' | 'windows';

  @IsString()
  @Matches(/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/, {
    message: 'Invalid Curve25519 WireGuard publicKey',
  })
  publicKey!: string;
}

@Controller('devices')
@UseGuards(JwtAuthGuard)
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post('wireguard/register')
  registerWireGuard(
    @Req() req: { user: AuthUser },
    @Body() dto: RegisterWireGuardDto,
  ) {
    return this.devices.registerWireGuardDevice(req.user, dto);
  }

  @Delete('wireguard/:serverId/:deviceId')
  revokeWireGuard(
    @Req() req: { user: AuthUser },
    @Param('serverId') serverId: string,
    @Param('deviceId') deviceId: string,
  ) {
    return this.devices.revokeWireGuardDevice(req.user, serverId, deviceId);
  }
}
