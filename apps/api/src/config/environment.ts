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
  corsAllowedOrigins: string[];
  jwtSecret?: string;
  resendApiKey?: string;
  emailFrom?: string;
  emailProvider: 'console' | 'smtp' | 'resend';
  smtpHost?: string;
  smtpPort: number;
  smtpUser?: string;
  smtpPass?: string;
  webPublicUrl: string;
  enableNosqlLab: boolean;
  adminEmail?: string;
  adminPassword?: string;
  vnpayEnv: 'sandbox' | 'production';
  vnpayApiUrl: string;
  vnpayQueryUrl: string;
  vnpayTmnCode?: string;
  vnpayHashSecret?: string;
  vnpayReturnUrl?: string;
  storageDriver: 'local' | 's3';
  storageLocalDir: string;
  storagePublicUrl: string;
  s3Endpoint?: string;
  s3Region: string;
  s3Bucket?: string;
  s3AccessKeyId?: string;
  s3SecretAccessKey?: string;
  ghnEnabled: boolean;
  ghnBaseUrl: string;
  ghnToken?: string;
  ghnShopId?: number;
  ghnWebhookToken?: string;
  sentryDsn?: string;
  requireExtendedDatabases: boolean;
  backupS3Endpoint?: string;
  backupS3Region: string;
  backupS3Bucket?: string;
  backupS3AccessKeyId?: string;
  backupS3SecretAccessKey?: string;
  backupEncryptionKey?: string;
  nextPublicSentryDsn?: string;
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
    corsAllowedOrigins: (env.CORS_ALLOWED_ORIGINS ?? (env.NODE_ENV === 'production' ? '' : 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001')).split(',').map((origin) => origin.trim()).filter(Boolean),
    jwtSecret: env.JWT_SECRET,
    resendApiKey: env.RESEND_API_KEY,
    emailFrom: env.EMAIL_FROM,
    emailProvider: env.EMAIL_PROVIDER === 'smtp' ? 'smtp' : env.EMAIL_PROVIDER === 'resend' ? 'resend' : 'console',
    smtpHost: env.SMTP_HOST,
    smtpPort: Number(env.SMTP_PORT ?? 587),
    smtpUser: env.SMTP_USER,
    smtpPass: env.SMTP_PASS,
    webPublicUrl: env.WEB_PUBLIC_URL ?? 'http://localhost:3000',
    enableNosqlLab: env.ENABLE_NOSQL_LAB === 'true',
    adminEmail: env.ADMIN_EMAIL,
    adminPassword: env.ADMIN_PASSWORD,
    vnpayEnv: env.VNPAY_ENV === 'production' ? 'production' : 'sandbox',
    vnpayApiUrl: env.VNPAY_API_URL ?? 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
    vnpayQueryUrl: env.VNPAY_QUERY_URL ?? 'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',
    vnpayTmnCode: env.VNPAY_TMN_CODE,
    vnpayHashSecret: env.VNPAY_HASH_SECRET,
    vnpayReturnUrl: env.VNPAY_RETURN_URL,
    storageDriver: env.STORAGE_DRIVER === 's3' ? 's3' : 'local',
    storageLocalDir: env.STORAGE_LOCAL_DIR ?? './uploads',
    storagePublicUrl: env.STORAGE_PUBLIC_URL ?? 'http://127.0.0.1:4000/api/v1/uploads/local',
    s3Endpoint: env.S3_ENDPOINT,
    s3Region: env.S3_REGION ?? 'auto',
    s3Bucket: env.S3_BUCKET,
    s3AccessKeyId: env.S3_ACCESS_KEY_ID,
    s3SecretAccessKey: env.S3_SECRET_ACCESS_KEY,
    ghnEnabled: env.GHN_ENABLED === 'true',
    ghnBaseUrl: env.GHN_BASE_URL ?? 'https://dev-online-gateway.ghn.vn/shiip/public-api',
    ghnToken: env.GHN_TOKEN,
    ghnShopId: env.GHN_SHOP_ID ? Number(env.GHN_SHOP_ID) : undefined,
    ghnWebhookToken: env.GHN_WEBHOOK_TOKEN,
    sentryDsn: env.SENTRY_DSN,
    requireExtendedDatabases: env.REQUIRE_EXTENDED_DATABASES === 'true',
    backupS3Endpoint: env.BACKUP_S3_ENDPOINT,
    backupS3Region: env.BACKUP_S3_REGION ?? 'auto',
    backupS3Bucket: env.BACKUP_S3_BUCKET,
    backupS3AccessKeyId: env.BACKUP_S3_ACCESS_KEY_ID,
    backupS3SecretAccessKey: env.BACKUP_S3_SECRET_ACCESS_KEY,
    backupEncryptionKey: env.BACKUP_ENCRYPTION_KEY,
    nextPublicSentryDsn: env.NEXT_PUBLIC_SENTRY_DSN,
  };
}
