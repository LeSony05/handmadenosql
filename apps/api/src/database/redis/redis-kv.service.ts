import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';
import { randomUUID } from 'node:crypto';
import { loadEnvironment } from '../../config/environment.js';

export const REDIS_KV_STORE = Symbol('REDIS_KV_STORE');

export interface RedisKeyValueStorePort {
  incrementWindow?(key: string, ttlSeconds: number): Promise<{ count: number; retryAfter: number }>;
  getJson<T>(key: string): Promise<{ data: T; ttlSeconds: number } | null>;
  setJson(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  listKeys(prefix: string): Promise<Array<{ key: string; ttlSeconds: number }>>;
  zincrby?(key: string, increment: number, member: string): Promise<number>;
  zrevrangeWithScores?(
    key: string,
    limit: number,
  ): Promise<Array<{ member: string; score: number }>>;
  initCounterIfMissing?(
    key: string,
    initialValue: number,
    ttlSeconds: number,
  ): Promise<{ value: number; ttlSeconds: number }>;
  decrIfPositive?(
    key: string,
  ): Promise<{ ok: boolean; remaining: number; ttlSeconds: number }>;
}

@Injectable()
export class RedisKeyValueService implements RedisKeyValueStorePort, OnModuleDestroy {
  private client: RedisClientType | null = null;
  private readonly fallbackMap = new Map<
    string,
    { raw: string; expiresAtMs: number; ttlSeconds: number }
  >();
  private readonly fallbackZsets = new Map<string, Map<string, number>>();
  private readonly fallbackCounters = new Map<
    string,
    { value: number; expiresAtMs: number }
  >();
  private readonly fallbackLocks = new Map<string, { token: string; expiresAtMs: number }>();

  async acquireLock(key: string, ttlSeconds: number): Promise<string | null> {
    const token = randomUUID();
    const client = await this.getClient();
    if (client) {
      try { return await client.set(key, token, { NX: true, EX: ttlSeconds }) === 'OK' ? token : null; }
      catch { if (process.env.NODE_ENV === 'production') throw new Error('Redis lock unavailable'); }
    }
    if (process.env.NODE_ENV === 'production') throw new Error('Redis lock unavailable');
    const old = this.fallbackLocks.get(key);
    if (old && old.expiresAtMs > Date.now()) return null;
    this.fallbackLocks.set(key, { token, expiresAtMs: Date.now() + ttlSeconds * 1000 });
    return token;
  }

  async releaseLock(key: string, token: string): Promise<void> {
    const client = await this.getClient();
    if (client) {
      try {
        await client.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end", { keys: [key], arguments: [token] });
        return;
      } catch { if (process.env.NODE_ENV === 'production') throw new Error('Redis lock unavailable'); }
    }
    if (this.fallbackLocks.get(key)?.token === token) this.fallbackLocks.delete(key);
  }

  async incrementWindow(key: string, ttlSeconds: number): Promise<{ count: number; retryAfter: number }> {
    const client = await this.getClient();
    if (client) {
      try {
        const result = await client.eval(
          "local count=redis.call('INCR',KEYS[1]); if count==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return {count,redis.call('TTL',KEYS[1])}",
          { keys: [key], arguments: [String(ttlSeconds)] },
        ) as number[];
        return { count: Number(result[0]), retryAfter: Math.max(1, Number(result[1])) };
      } catch {
        if (process.env.NODE_ENV === 'production') throw new Error('Redis rate limiter unavailable');
      }
    }
    if (process.env.NODE_ENV === 'production') throw new Error('Redis rate limiter unavailable');
    const current = this.fallbackCounters.get(key);
    const now = Date.now();
    if (!current || current.expiresAtMs <= now) {
      this.fallbackCounters.set(key, { value: 1, expiresAtMs: now + ttlSeconds * 1000 });
      return { count: 1, retryAfter: ttlSeconds };
    }
    current.value++;
    return { count: current.value, retryAfter: Math.max(1, Math.ceil((current.expiresAtMs - now) / 1000)) };
  }

  private async getClient(): Promise<RedisClientType | null> {
    const { redisUrl } = loadEnvironment();
    const url = redisUrl ?? 'redis://127.0.0.1:6379';

    if (this.client?.isOpen) {
      return this.client;
    }

    try {
      const nextClient = createClient({
        url,
        socket: { connectTimeout: 1500, reconnectStrategy: false },
      }) as RedisClientType;
      nextClient.on('error', () => undefined);
      await nextClient.connect();
      this.client = nextClient;
      return this.client;
    } catch {
      this.client = null;
      return null;
    }
  }

  async getJson<T>(key: string): Promise<{ data: T; ttlSeconds: number } | null> {
    const client = await this.getClient();
    if (client) {
      try {
        const [raw, ttl] = await Promise.all([client.get(key), client.ttl(key)]);
        if (!raw) return null;
        return {
          data: JSON.parse(raw) as T,
          ttlSeconds: ttl > 0 ? ttl : 0,
        };
      } catch {
        // fallback below
      }
    }

    const entry = this.fallbackMap.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAtMs) {
      this.fallbackMap.delete(key);
      return null;
    }
    const remaining = Math.max(1, Math.ceil((entry.expiresAtMs - Date.now()) / 1000));
    return { data: JSON.parse(entry.raw) as T, ttlSeconds: remaining };
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const raw = JSON.stringify(value);
    const client = await this.getClient();
    if (client) {
      try {
        await client.set(key, raw, { EX: ttlSeconds });
        return;
      } catch {
        // fallback below
      }
    }

    this.fallbackMap.set(key, {
      raw,
      ttlSeconds,
      expiresAtMs: Date.now() + ttlSeconds * 1000,
    });
  }

  async del(key: string): Promise<void> {
    const client = await this.getClient();
    if (client) {
      try {
        await client.del(key);
      } catch {
        // ignore
      }
    }
    this.fallbackMap.delete(key);
  }

  async listKeys(prefix: string): Promise<Array<{ key: string; ttlSeconds: number }>> {
    const client = await this.getClient();
    if (client) {
      try {
        const keys = await client.keys(`${prefix}*`);
        const entries = await Promise.all(
          keys.map(async (key) => ({
            key,
            ttlSeconds: Math.max(0, await client.ttl(key)),
          })),
        );
        return entries;
      } catch {
        // fallback below
      }
    }

    return Array.from(this.fallbackMap.entries())
      .filter(([key, entry]) => key.startsWith(prefix) && Date.now() <= entry.expiresAtMs)
      .map(([key, entry]) => ({
        key,
        ttlSeconds: Math.max(1, Math.ceil((entry.expiresAtMs - Date.now()) / 1000)),
      }));
  }

  async zincrby(key: string, increment: number, member: string): Promise<number> {
    const client = await this.getClient();
    if (client) {
      try {
        const next = await client.zIncrBy(key, increment, member);
        return Number(next);
      } catch {
        // fallback below
      }
    }
    let zset = this.fallbackZsets.get(key);
    if (!zset) {
      zset = new Map<string, number>();
      this.fallbackZsets.set(key, zset);
    }
    const nextScore = (zset.get(member) ?? 0) + increment;
    zset.set(member, nextScore);
    return nextScore;
  }

  async zrevrangeWithScores(
    key: string,
    limit: number,
  ): Promise<Array<{ member: string; score: number }>> {
    const client = await this.getClient();
    if (client) {
      try {
        const rows = await client.zRangeWithScores(key, 0, Math.max(0, limit - 1), {
          REV: true,
        });
        return rows.map((row) => ({ member: row.value, score: Number(row.score) }));
      } catch {
        // fallback below
      }
    }
    const zset = this.fallbackZsets.get(key);
    if (!zset) return [];
    return Array.from(zset.entries())
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  async initCounterIfMissing(
    key: string,
    initialValue: number,
    ttlSeconds: number,
  ): Promise<{ value: number; ttlSeconds: number }> {
    const client = await this.getClient();
    if (client) {
      try {
        await client.set(key, String(initialValue), { NX: true, EX: ttlSeconds });
        const [raw, ttl] = await Promise.all([client.get(key), client.ttl(key)]);
        return {
          value: Math.max(0, Number(raw ?? initialValue)),
          ttlSeconds: ttl > 0 ? ttl : ttlSeconds,
        };
      } catch {
        // fallback below
      }
    }
    const existing = this.fallbackCounters.get(key);
    if (existing && Date.now() <= existing.expiresAtMs) {
      return {
        value: Math.max(0, existing.value),
        ttlSeconds: Math.max(1, Math.ceil((existing.expiresAtMs - Date.now()) / 1000)),
      };
    }
    const expiresAtMs = Date.now() + ttlSeconds * 1000;
    this.fallbackCounters.set(key, { value: initialValue, expiresAtMs });
    return { value: initialValue, ttlSeconds };
  }

  async decrIfPositive(
    key: string,
  ): Promise<{ ok: boolean; remaining: number; ttlSeconds: number }> {
    const client = await this.getClient();
    if (client) {
      try {
        const next = await client.decr(key);
        const ttl = await client.ttl(key);
        if (next < 0) {
          await client.incr(key);
          return { ok: false, remaining: 0, ttlSeconds: ttl > 0 ? ttl : 0 };
        }
        return { ok: true, remaining: next, ttlSeconds: ttl > 0 ? ttl : 0 };
      } catch {
        // fallback below
      }
    }
    const existing = this.fallbackCounters.get(key);
    if (!existing || Date.now() > existing.expiresAtMs || existing.value <= 0) {
      return { ok: false, remaining: 0, ttlSeconds: 0 };
    }
    existing.value -= 1;
    return {
      ok: true,
      remaining: existing.value,
      ttlSeconds: Math.max(1, Math.ceil((existing.expiresAtMs - Date.now()) / 1000)),
    };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client?.isOpen) {
      await this.client.disconnect().catch(() => undefined);
    }
  }
}
