import { z } from 'zod';

export const DatabaseStatusSchema = z.enum(['up', 'down', 'not-configured']);
export const ReadinessSchema = z.object({
  status: z.enum(['ready', 'unavailable']),
  databases: z.object({ mongodb: DatabaseStatusSchema, redis: DatabaseStatusSchema,
    cassandra: DatabaseStatusSchema, neo4j: DatabaseStatusSchema }),
  timestamp: z.string().datetime(),
});
export type Readiness = z.infer<typeof ReadinessSchema>;

export const RequestLogSchema = z.object({
  requestId: z.string().uuid(),
  userId: z.string().optional(),
  orderCode: z.string().optional(),
  method: z.string(), path: z.string(),
  statusCode: z.number().int(), durationMs: z.number().nonnegative(),
});
export type RequestLog = z.infer<typeof RequestLogSchema>;
