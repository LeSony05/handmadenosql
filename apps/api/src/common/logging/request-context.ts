import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { RequestLog } from '@handmade/shared-types';

export interface RequestContext { requestId: string; userId?: string; orderCode?: string }
export const requestContext = new AsyncLocalStorage<RequestContext>();
export function setRequestUser(userId: string) { const context = requestContext.getStore(); if (context) context.userId = userId; }
export function setRequestOrder(orderCode: string) { const context = requestContext.getStore(); if (context) context.orderCode = orderCode; }

export function requestLogMiddleware(request: { headers: Record<string, unknown>; method: string; path: string },
  response: { setHeader(name: string, value: string): void; statusCode: number; on(event: string, listener: () => void): void },
  next: () => void) {
  const candidate = request.headers['x-request-id'];
  const requestId = typeof candidate === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate)
    ? candidate : randomUUID();
  const safePath = request.path.replace(/\/(password|authorization|token|vnp_SecureHash)\/[^/]+/gi, '/$1/[Filtered]');
  const match = safePath.match(/^\/api\/v1\/orders\/(ML-[A-Za-z0-9-]{3,80})(?:\/|$)/);
  const context: RequestContext = { requestId, orderCode: match?.[1] };
  const started = performance.now();
  response.setHeader('x-request-id', requestId);
  requestContext.run(context, () => {
    response.on('finish', () => {
      const log: RequestLog = { requestId, userId: context.userId, orderCode: context.orderCode,
        method: request.method, path: safePath, statusCode: response.statusCode,
        durationMs: Math.round((performance.now() - started) * 100) / 100 };
      process.stdout.write(`${JSON.stringify(log)}\n`);
    });
    next();
  });
}
