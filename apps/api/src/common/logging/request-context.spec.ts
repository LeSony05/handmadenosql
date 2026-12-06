import { describe, expect, it, vi } from 'vitest';
import { requestLogMiddleware, requestContext, setRequestOrder, setRequestUser } from './request-context.js';

describe('request logging', () => {
  it('adds a request id and logs safe structured fields with async context', () => {
    const lines: string[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => { lines.push(String(chunk)); return true; });
    try {
      const listeners = new Map<string, () => void>();
      const headers: Record<string, string> = {};
      requestLogMiddleware({ headers: { 'x-request-id': 'bad-id', authorization: 'Bearer hidden' },
        method: 'POST', path: '/api/v1/auth/token/sensitive-value' },
      { statusCode: 201, setHeader(name, value) { headers[name] = value; },
        on(event, listener) { listeners.set(event, listener); } },
      () => { expect(requestContext.getStore()?.requestId).toBe(headers['x-request-id']);
        setRequestUser('user-1'); setRequestOrder('ML-123'); listeners.get('finish')?.(); });
      const log = JSON.parse(lines[0] ?? '{}');
      expect(log).toMatchObject({ requestId: headers['x-request-id'], userId: 'user-1',
        orderCode: 'ML-123', method: 'POST', path: '/api/v1/auth/token/[Filtered]', statusCode: 201 });
      expect(lines.join('')).not.toContain('sensitive-value');
      expect(lines.join('')).not.toContain('Bearer hidden');
    } finally { write.mockRestore(); }
  });
});
