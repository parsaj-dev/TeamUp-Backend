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

// --- Import ALL Entities ---
import { User } from './users/user.entity';
import { UserProfile } from './profiles/profile.entity';
import { Skill } from './skills/skill.entity';
import { Interest } from './interests/interest.entity';
import { WorkExperience } from './work-experiences/work-experience.entity';
import { Project } from './projects/project.entity';
import { ProjectMembership } from './projects/project-membership.entity';
import { Milestone } from './milestones/milestone.entity';
import { Task } from './tasks/task.entity';
import { Application } from './applications/application.entity';
import { Bookmark } from './bookmarks/bookmark.entity';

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
import { PortfolioProject } from './portfolio-projects/portfolio-project.entity';
import { PortfolioProjectModule } from './portfolio-projects/portfolio-project.module';
import { RecommendationsModule } from './recommendations/recommendations.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnvironment,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: httpLogging,
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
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
        entities: [
          // --- List ALL Entities Here ---
          User,
          UserProfile,
          Skill,
          Interest,
          WorkExperience,
          Project,
          ProjectMembership,
          Milestone,
          Task,
          Application,
          Bookmark,
          PortfolioProject,
        ],
        synchronize: configService.get<string>('NODE_ENV') !== 'production',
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
