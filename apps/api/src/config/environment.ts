export interface ApiEnvironment {
  port: number;
  mongodbUri: string;
  mongodbTestDatabase: string;
  redisUrl?: string;
  cassandraContactPoints?: string[];
  cassandraLocalDatacenter?: string;
  neo4jUri?: string;
  neo4jUsername?: string;
  neo4jPassword?: string;
}

export function loadEnvironment(env: NodeJS.ProcessEnv = process.env): ApiEnvironment {
  const mongoPort = env.MONGODB_PORT ?? '27018';
  const mongoUser = env.MONGODB_ROOT_USERNAME ?? 'handmade_admin';
  const mongoPass = env.MONGODB_ROOT_PASSWORD ?? 'handmade_dev_password';
  const mongoDb = env.MONGODB_DATABASE ?? 'handmade';

  const defaultMongoUri = `mongodb://${mongoUser}:${mongoPass}@127.0.0.1:${mongoPort}/${mongoDb}?authSource=admin`;
  const contactPointsRaw = env.CASSANDRA_CONTACT_POINTS?.trim();
  const contactPoints = contactPointsRaw
    ? contactPointsRaw.split(',').map((item) => item.trim()).filter(Boolean)
    : undefined;

  return {
    port: Number(env.PORT ?? env.API_PORT ?? 4000),
    mongodbUri: env.MONGODB_URI ?? defaultMongoUri,
    mongodbTestDatabase: env.MONGODB_TEST_DATABASE ?? 'handmade_test',
    redisUrl: env.REDIS_URL,
    cassandraContactPoints: contactPoints,
    cassandraLocalDatacenter: env.CASSANDRA_LOCAL_DATACENTER ?? env.CASSANDRA_DATACENTER,
    neo4jUri: env.NEO4J_URI,
    neo4jUsername: env.NEO4J_USERNAME,
    neo4jPassword: env.NEO4J_PASSWORD,
  };
}
