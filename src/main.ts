import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';

// NestFactory is created here (not in bootstrap.ts) because Vercel's NestJS
// detection looks for the entry file that imports @nestjs/core.
async function bootstrap() {
  const app = configureApp(
    await NestFactory.create<NestExpressApplication>(AppModule, {
      bufferLogs: true,
    }),
  );
  const port = Number(app.get(ConfigService).get('PORT') ?? 3000);
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
