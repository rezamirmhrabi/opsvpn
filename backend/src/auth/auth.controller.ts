import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { AuthService } from './auth.service';
import { AuthUser, JwtAuthGuard } from '../common/jwt.guard';

class LoginDto {
  @IsString()
  username!: string;

  @IsString()
  password!: string;
}

class RefreshDto {
  @IsString()
  refreshToken!: string;
}

class CreateUserDto {
  @IsString()
  @MinLength(2)
  username!: string;

  @IsString()
  @MinLength(6)
  password!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxDevices?: number;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.username, dto.password);
  }

  @Post('refresh')
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Req() req: { user: AuthUser }) {
    return this.auth.getProfile(req.user.sub);
  }

  /** Admin endpoint to create a user and sync credentials to all active VPS FreeRADIUS DBs. */
  @Post('admin/users')
  createUser(
    @Headers('x-admin-api-key') adminKey: string | undefined,
    @Body() dto: CreateUserDto,
  ) {
    const expected = process.env.ADMIN_API_KEY || 'replace-with-admin-api-key';
    if (!adminKey || adminKey !== expected) {
      throw new UnauthorizedException('Invalid admin API key');
    }
    return this.auth.createUserAndSyncRadius(
      dto.username,
      dto.password,
      dto.maxDevices ?? 5,
    );
  }
}
