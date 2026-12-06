export type DatabaseName = 'mongodb' | 'redis' | 'cassandra' | 'neo4j';

export type DatabaseStatus = 'up' | 'down' | 'not-configured';

export type DatabaseHealthReport = Record<DatabaseName, DatabaseStatus>;

export interface DatabaseHealthAdapter {
  readonly name: DatabaseName;
  check(): Promise<DatabaseStatus>;
}

export const DATABASE_HEALTH_ADAPTERS = Symbol('DATABASE_HEALTH_ADAPTERS');
