import * as Sentry from '@sentry/node';
import { loadEnvironment } from '../../config/environment.js';

function scrub(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, /password|authorization|token|securehash|cookie|secret/i.test(key) ? '[Filtered]' : scrub(item)]));
  if (typeof value === 'string') return value.replace(/(password|authorization|token|vnp_SecureHash)\s*[:=]\s*[^\s,;]+/gi, '$1=[Filtered]');
  return value;
}
export function initApiSentry() {
  const dsn = loadEnvironment().sentryDsn;
  if (!dsn || Sentry.getClient()) return;
  Sentry.init({ dsn, environment: process.env.NODE_ENV, dataCollection: { userInfo: false, cookies: false,
    httpHeaders: { request: false, response: false }, httpBodies: [], urlQueryParams: false,
    databaseQueryData: false }, tracesSampleRate: 0,
    beforeSend(event) {
      delete event.request;
      delete event.user;
      return scrub(event) as typeof event;
    } });
}
