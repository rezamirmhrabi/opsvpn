import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DbService } from './database/db.service';
import { AgentClientService } from './agent-client/agent-client.service';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { ServersController } from './servers/servers.controller';
import { ServersService } from './servers/servers.service';
import { DevicesController } from './devices/devices.controller';
import { DevicesService } from './devices/devices.service';
import { JwtAuthGuard } from './common/jwt.guard';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController, ServersController, DevicesController],
  providers: [
    DbService,
    AgentClientService,
    JwtAuthGuard,
    AuthService,
    ServersService,
    DevicesService,
  ],
})
export class AppModule {}
