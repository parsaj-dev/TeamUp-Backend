import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { DatabaseConnection } from './database-connection';
import { version } from '../../package.json';

@ApiTags('health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly database: DatabaseConnection,
    private readonly config: ConfigService,
  ) {}

  @Get()
  live() {
    return {
      status: 'ok',
      version,
      commitSha:
        this.config.get('COMMIT_SHA') ||
        this.config.get('VERCEL_GIT_COMMIT_SHA') ||
        null,
      uptime: process.uptime(),
    };
  }

  @Get('ready')
  async ready() {
    try {
      const database = await this.database.connect();
      await database.query('SELECT 1');
      return { status: 'ok', database: 'up' };
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    }
  }
}
