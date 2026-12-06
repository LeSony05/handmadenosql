import { createHash } from 'node:crypto';

export function loginRateKey(ip: string, email: string, namespace = 'live'): string {
  return `ratelimit:login:v2:${namespace}:${createHash('sha256').update(`${ip}:${email.trim().toLowerCase()}`).digest('hex')}`;
}
