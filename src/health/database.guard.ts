import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AppController } from '../app.controller';
import { DatabaseConnection } from './database-connection';
import { HealthController } from './health.controller';

@Injectable()
export class DatabaseGuard implements CanActivate {
  constructor(private readonly database: DatabaseConnection) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const controller = context.getClass();
    if (controller !== AppController && controller !== HealthController) {
      await this.database.connect();
    }
    return true;
  }
}
