import * as Sentry from '@sentry/nextjs';
import { resolveSentryDsn, scrubSentryEvent } from '@/lib/security/sentry-scrub';

const dsn = resolveSentryDsn();

Sentry.init({
  dsn: dsn ?? undefined,
  enabled: Boolean(dsn),
  tracesSampleRate: 0.2,
  beforeSend: (event) => scrubSentryEvent(event),
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
