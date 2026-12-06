import { Module } from '@nestjs/common';
import { CassandraHealthAdapter } from './cassandra-health.adapter.js';

@Module({
  providers: [CassandraHealthAdapter],
  exports: [CassandraHealthAdapter],
})
export class CassandraModule {}
