import {
  BadRequestException,
  Inject,
  Injectable,
  OnModuleDestroy,
} from '@nestjs/common';
import { Client } from 'cassandra-driver';
import { randomUUID } from 'node:crypto';
import {
  RecordActivityInputSchema,
  type ActivityActionType,
  type ActivityEvent,
} from '@handmade/shared-types';
import { loadEnvironment } from '../../config/environment.js';

export const CASSANDRA_ACTIVITY_STORE = Symbol('CASSANDRA_ACTIVITY_STORE');
export const CASSANDRA_KEYSPACE = 'handmade_activity';
export const CASSANDRA_ACTIVITY_TABLE = 'hoat_dong_nguoi_dung_theo_ngay';

export interface CassandraActivityStorePort {
  appendEvent(event: Omit<ActivityEvent, 'storageEngine'>): Promise<ActivityEvent>;
  queryByActorAndDate(query: {
    actorId: string;
    dayBucket?: string;
    actionType?: ActivityActionType;
    limit: number;
  }): Promise<ActivityEvent[]>;
}

@Injectable()
export class CassandraActivityStoreService
  implements CassandraActivityStorePort, OnModuleDestroy
{
  private client: Client | null = null;
  private schemaReady = false;
  private readonly memoryFallback: ActivityEvent[] = [];

  private async ensureClient(): Promise<Client | null> {
    if (this.client && this.schemaReady) {
      return this.client;
    }

    const env = loadEnvironment();
    const contactPoints = env.cassandraContactPoints ?? ['127.0.0.1:9042'];
    const localDataCenter = env.cassandraLocalDatacenter ?? 'datacenter1';

    try {
      const nextClient = new Client({
        contactPoints,
        localDataCenter,
        socketOptions: { connectTimeout: 2500, readTimeout: 2500 },
      });
      await nextClient.connect();

      await nextClient.execute(`
        CREATE KEYSPACE IF NOT EXISTS ${CASSANDRA_KEYSPACE}
        WITH replication = {'class': 'SimpleStrategy', 'replication_factor': 1}
      `);

      await nextClient.execute(`
        CREATE TABLE IF NOT EXISTS ${CASSANDRA_KEYSPACE}.${CASSANDRA_ACTIVITY_TABLE} (
          actor_id text,
          day_bucket text,
          occurred_at timestamp,
          event_id text,
          action_type text,
          product_slug text,
          search_query text,
          metadata_json text,
          PRIMARY KEY ((actor_id, day_bucket), occurred_at, event_id)
        ) WITH CLUSTERING ORDER BY (occurred_at DESC, event_id ASC)
      `);

      this.client = nextClient;
      this.schemaReady = true;
      return this.client;
    } catch {
      this.client = null;
      this.schemaReady = false;
      return null;
    }
  }

  async appendEvent(event: Omit<ActivityEvent, 'storageEngine'>): Promise<ActivityEvent> {
    const client = await this.ensureClient();
    if (client) {
      try {
        await client.execute(
          `INSERT INTO ${CASSANDRA_KEYSPACE}.${CASSANDRA_ACTIVITY_TABLE}
           (actor_id, day_bucket, occurred_at, event_id, action_type, product_slug, search_query, metadata_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            event.actorId,
            event.dayBucket,
            new Date(event.occurredAt),
            event.eventId,
            event.actionType,
            event.productSlug ?? null,
            event.searchQuery ?? null,
            JSON.stringify(event.metadata ?? {}),
          ],
          { prepare: true },
        );

        return {
          ...event,
          storageEngine: 'cassandra',
        };
      } catch {
        // fallback below
      }
    }

    const fallbackEvent: ActivityEvent = {
      ...event,
      storageEngine: 'memory-fallback',
    };
    this.memoryFallback.unshift(fallbackEvent);
    return fallbackEvent;
  }

  async queryByActorAndDate(query: {
    actorId: string;
    dayBucket?: string;
    actionType?: ActivityActionType;
    limit: number;
  }): Promise<ActivityEvent[]> {
    const dayBucket = query.dayBucket ?? new Date().toISOString().slice(0, 10);
    const client = await this.ensureClient();

    if (client) {
      try {
        const result = await client.execute(
          `SELECT actor_id, day_bucket, occurred_at, event_id, action_type, product_slug, search_query, metadata_json
           FROM ${CASSANDRA_KEYSPACE}.${CASSANDRA_ACTIVITY_TABLE}
           WHERE actor_id = ? AND day_bucket = ?
           LIMIT ?`,
          [query.actorId, dayBucket, query.limit],
          { prepare: true },
        );

        const mapped: ActivityEvent[] = result.rows.map((row) => ({
          actorId: String(row.get('actor_id')),
          dayBucket: String(row.get('day_bucket')),
          occurredAt: new Date(row.get('occurred_at') as Date).toISOString(),
          eventId: String(row.get('event_id')),
          actionType: row.get('action_type') as ActivityActionType,
          productSlug: row.get('product_slug') ? String(row.get('product_slug')) : undefined,
          searchQuery: row.get('search_query') ? String(row.get('search_query')) : undefined,
          metadata: row.get('metadata_json')
            ? (JSON.parse(String(row.get('metadata_json'))) as Record<string, string>)
            : {},
          storageEngine: 'cassandra',
        }));

        return query.actionType
          ? mapped.filter((item) => item.actionType === query.actionType)
          : mapped;
      } catch {
        // fallback below
      }
    }

    return this.memoryFallback
      .filter((item) => {
        if (item.actorId !== query.actorId) return false;
        if (query.dayBucket && item.dayBucket !== query.dayBucket) return false;
        if (query.actionType && item.actionType !== query.actionType) return false;
        return true;
      })
      .slice(0, query.limit);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.shutdown().catch(() => undefined);
    }
  }
}

@Injectable()
export class ActivityLogsService {
  constructor(
    @Inject(CASSANDRA_ACTIVITY_STORE)
    private readonly store: CassandraActivityStorePort,
  ) {}

  async recordActivity(rawInput: unknown): Promise<ActivityEvent> {
    const parsed = RecordActivityInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Dữ liệu activity log không hợp lệ',
      });
    }

    const now = new Date();
    const dayBucket = now.toISOString().slice(0, 10);

    return this.store.appendEvent({
      actorId: parsed.data.actorId,
      dayBucket,
      occurredAt: now.toISOString(),
      eventId: randomUUID(),
      actionType: parsed.data.actionType,
      productSlug: parsed.data.productSlug,
      searchQuery: parsed.data.searchQuery,
      metadata: parsed.data.metadata,
    });
  }

  async listUserActivity(query: {
    actorId: string;
    dayBucket?: string;
    actionType?: ActivityActionType;
    limit?: number;
  }): Promise<{ keyspace: string; table: string; items: ActivityEvent[] }> {
    const actorId = query.actorId?.trim();
    if (!actorId) {
      throw new BadRequestException('Thiếu actorId khi truy vấn Cassandra activity log');
    }

    const items = await this.store.queryByActorAndDate({
      actorId,
      dayBucket: query.dayBucket,
      actionType: query.actionType,
      limit: Math.min(100, Math.max(1, Number(query.limit ?? 25))),
    });

    return {
      keyspace: CASSANDRA_KEYSPACE,
      table: CASSANDRA_ACTIVITY_TABLE,
      items,
    };
  }
}
