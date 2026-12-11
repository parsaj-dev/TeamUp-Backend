import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { CACHE_STORE, CacheStore } from '../cache/cache.types';
import { DatabaseConnection } from './database-connection';
import { version } from '../../package.json';

@ApiTags('health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly database: DatabaseConnection,
    private readonly config: ConfigService,
    @Inject(CACHE_STORE) private readonly cache: CacheStore,
  ) {}

  @Get()
  live() {
    return {
      status: 'ok',
      version,
      commitSha:
        this.config.get<string>('COMMIT_SHA') ||
        this.config.get<string>('VERCEL_GIT_COMMIT_SHA') ||
        null,
      uptime: process.uptime(),
    };
  }

  @Get('ready')
  async ready() {
    try {
      const database = await this.database.connect();
      await database.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    }
    // Redis is an optimisation: when it is configured but down the API still
    // serves requests, so report "degraded" with 200 rather than 503.
    if (this.cache.kind === 'redis') {
      const redis = await this.cache.health();
      return {
        status: redis === 'up' ? 'ok' : 'degraded',
        database: 'up',
        redis,
      };
    }
    return { status: 'ok', database: 'up' };
  }
}
