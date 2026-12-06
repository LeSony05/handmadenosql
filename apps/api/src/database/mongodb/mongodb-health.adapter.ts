import { Injectable, Optional } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import type { DatabaseHealthAdapter, DatabaseStatus } from '../database-health.types.js';

@Injectable()
export class MongodbHealthAdapter implements DatabaseHealthAdapter {
  readonly name = 'mongodb' as const;

  constructor(
    @Optional()
    @InjectConnection()
    private readonly connection?: Connection,
  ) {}

  async check(): Promise<DatabaseStatus> {
    if (!this.connection) {
      return 'not-configured';
    }
    try {
      if (this.connection.readyState !== 1 || !this.connection.db) {
        return 'down';
      }
      const ping = await this.connection.db.admin().ping();
      return ping?.ok === 1 ? 'up' : 'down';
    } catch {
      return 'down';
    }
  }
}
