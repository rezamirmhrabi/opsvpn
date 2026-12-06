import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { IsArray, IsInt, IsOptional, IsString } from 'class-validator';
import { JwtAuthGuard } from '../common/jwt.guard';
import { ServersService } from './servers.service';

class UpsertServerDto {
  @IsString() id!: string;
  @IsString() name!: string;
  @IsString() countryCode!: string;
  @IsString() city!: string;
  @IsString() domain!: string;
  @IsString() publicIp!: string;
  @IsString() agentUrl!: string;
  @IsString() agentSecret!: string;
  @IsOptional() @IsString() dnsIp?: string;
  @IsOptional() @IsInt() wgPort?: number;
  @IsOptional() @IsInt() ovpnUdpPort?: number;
  @IsOptional() @IsInt() ovpnTcpPort?: number;
  @IsOptional() @IsInt() ocservPort?: number;
  @IsOptional() @IsArray() protocols?: string[];
}

@Controller('servers')
export class ServersController {
  constructor(private readonly servers: ServersService) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  list() {
    return this.servers.listPublicServers();
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/profiles/ikev2')
  getIkev2(@Param('id') id: string) {
    return this.servers.getIkev2Profile(id);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/profiles/openvpn')
  getOpenVpn(
    @Param('id') id: string,
    @Query('transport') transport: string = 'udp',
  ) {
    return this.servers.getOpenVpnProfile(
      id,
      transport === 'tcp' ? 'tcp' : 'udp',
    );
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/profiles/openconnect')
  getOpenConnect(@Param('id') id: string) {
    return this.servers.getOpenConnectProfile(id);
  }

  @Post('admin')
  upsert(
    @Headers('x-admin-api-key') adminKey: string | undefined,
    @Body() dto: UpsertServerDto,
  ) {
    const expected = process.env.ADMIN_API_KEY || 'replace-with-admin-api-key';
    if (!adminKey || adminKey !== expected) {
      throw new UnauthorizedException('Invalid admin API key');
    }
    return this.servers.upsertServer(dto);
  }
}
