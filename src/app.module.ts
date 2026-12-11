import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { validateEnvironment } from './config/environment';
import { httpLogging } from './config/http-logging';
import { DatabaseConnection } from './health/database-connection';
import { DatabaseGuard } from './health/database.guard';
import { HealthController } from './health/health.controller';
import { AppController } from './app.controller';
import { AppService } from './app.service';

import type Redis from 'ioredis';
import { CacheModule } from './cache/cache.module';
import { REDIS_CLIENT } from './cache/cache.types';
import { RedisThrottlerStorage } from './cache/redis-throttler.storage';
import { entities } from './database/entities';

// --- Import ALL Feature Modules ---
import { AuthModule } from './auth/auth.module';
import { UserModule } from './users/user.module';
import { ProfileModule } from './profiles/profile.module';
import { SkillModule } from './skills/skill.module';
import { InterestModule } from './interests/interest.module';
import { WorkExperienceModule } from './work-experiences/work-experience.module';
import { ProjectModule } from './projects/project.module';
import { MilestoneModule } from './milestones/milestone.module';
import { TaskModule } from './tasks/task.module';
import { ApplicationModule } from './applications/application.module';
import { BookmarkModule } from './bookmarks/bookmark.module';
import { PortfolioProjectModule } from './portfolio-projects/portfolio-project.module';
import { RecommendationsModule } from './recommendations/recommendations.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Tests set every variable themselves and must never pick up a developer's .env.
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      validate: validateEnvironment,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: httpLogging,
    }),
    CacheModule,
    ThrottlerModule.forRootAsync({
      imports: [CacheModule],
      inject: [ConfigService, REDIS_CLIENT],
      useFactory: (config: ConfigService, redis: Redis | null) => ({
        throttlers: [
          {
            ttl: config.get<number>('THROTTLE_TTL_MS') ?? 60_000,
            limit: config.get<number>('THROTTLE_LIMIT') ?? 120,
          },
        ],
        ...(redis && { storage: new RedisThrottlerStorage(redis) }),
      }),
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule], // Import ConfigModule here as well
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.getOrThrow<string>('DB_HOST'),
        port: configService.getOrThrow<number>('DB_PORT'),
        username: configService.getOrThrow<string>('DB_USERNAME'),
        password: configService.getOrThrow<string>('DB_PASSWORD'),
        database: configService.getOrThrow<string>('DB_DATABASE'),
        ssl: configService.getOrThrow<boolean>('DB_SSL'),
        poolSize: 3,
        connectTimeoutMS: 2_000,
        extra: { query_timeout: 3_000 },
        manualInitialization: true,
        entities,
        synchronize: false,
        logging: false,
      }),
      inject: [ConfigService], // Inject ConfigService into the factory
    }),
    // --- Import ALL Feature Modules ---
    AuthModule,
    UserModule,
    ProfileModule,
    SkillModule,
    InterestModule,
    WorkExperienceModule,
    ProjectModule,
    MilestoneModule,
    TaskModule,
    ApplicationModule,
    BookmarkModule,
    PortfolioProjectModule,
    RecommendationsModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    DatabaseConnection,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: DatabaseGuard },
  ],
})
export class AppModule {}
