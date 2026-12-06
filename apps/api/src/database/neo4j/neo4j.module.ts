import { Module } from '@nestjs/common';
import { Neo4jHealthAdapter } from './neo4j-health.adapter.js';

@Module({
  providers: [Neo4jHealthAdapter],
  exports: [Neo4jHealthAdapter],
})
export class Neo4jModule {}
