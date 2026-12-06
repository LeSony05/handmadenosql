import * as Sentry from '@sentry/nextjs';

if (process.env.NEXT_PUBLIC_SENTRY_DSN) Sentry.init({ dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV, dataCollection: { userInfo: false, cookies: false,
    httpHeaders: { request: false, response: false }, httpBodies: [], urlQueryParams: false,
    databaseQueryData: false }, tracesSampleRate: 0,
  beforeSend(event) { delete event.request; delete event.user; return event; } });

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
