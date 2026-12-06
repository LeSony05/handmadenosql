import { Module } from '@nestjs/common';
import { CassandraHealthAdapter } from '../database/cassandra/cassandra-health.adapter.js';
import { CassandraModule } from '../database/cassandra/cassandra.module.js';
import { DatabaseHealthService } from '../database/database-health.service.js';
import { DATABASE_HEALTH_ADAPTERS } from '../database/database-health.types.js';
import { MongodbHealthAdapter } from '../database/mongodb/mongodb-health.adapter.js';
import { Neo4jHealthAdapter } from '../database/neo4j/neo4j-health.adapter.js';
import { Neo4jModule } from '../database/neo4j/neo4j.module.js';
import { RedisHealthAdapter } from '../database/redis/redis-health.adapter.js';
import { RedisModule } from '../database/redis/redis.module.js';
import { HealthController } from './health.controller.js';

@Module({
  imports: [RedisModule, CassandraModule, Neo4jModule],
  controllers: [HealthController],
  providers: [
    MongodbHealthAdapter,
    {
      provide: DATABASE_HEALTH_ADAPTERS,
      useFactory: (
        mongodb: MongodbHealthAdapter,
        redis: RedisHealthAdapter,
        cassandra: CassandraHealthAdapter,
        neo4j: Neo4jHealthAdapter,
      ) => [mongodb, redis, cassandra, neo4j],
      inject: [
        MongodbHealthAdapter,
        RedisHealthAdapter,
        CassandraHealthAdapter,
        Neo4jHealthAdapter,
      ],
    },
    DatabaseHealthService,
  ],
  exports: [DatabaseHealthService],
})
export class HealthModule {}
