import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class DatabaseConnection {
  private initializing?: Promise<DataSource>;

  constructor(private readonly database: DataSource) {}

  async connect(): Promise<DataSource> {
    if (!this.initializing && !this.database.isInitialized) {
      this.initializing = this.database.initialize().finally(() => {
        this.initializing = undefined;
      });
    }
    try {
      return await (this.initializing ?? this.database);
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    }
  }
}
