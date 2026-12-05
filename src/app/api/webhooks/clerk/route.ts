import { verifyWebhook } from '@clerk/nextjs/webhooks';
import type { NextRequest } from 'next/server';
import { getOrCreateRequestId, jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import {
  deleteProfileById,
  upsertProfileAndDefaultWorkspace,
} from '@/lib/db/queries';
import { logger } from '@/lib/telemetry/logger';

export async function POST(req: NextRequest) {
  const requestId = getOrCreateRequestId(req);

  let evt;
  try {
    evt = await verifyWebhook(req);
  } catch (err) {
    logger.warn('clerk.webhook_verification_failed', {
      requestId,
      route: '/api/webhooks/clerk',
      reason: err instanceof Error ? err.message : 'Verification failed',
    });
    return withRequestIdHeader(
      new Response('Verification failed', { status: 400 }),
      requestId
    );
  }

  try {
    if (evt.type === 'user.created' || evt.type === 'user.updated') {
      const { id, email_addresses, first_name, last_name, image_url } =
        evt.data;
      const email =
        email_addresses[0]?.email_address ?? `${id}@clerk.local`;
      const fullName =
        [first_name, last_name].filter(Boolean).join(' ').trim() || null;

      await upsertProfileAndDefaultWorkspace(
        {
          id,
          email,
          fullName,
          avatarUrl: image_url ?? null,
        },
        { ensureDefaultWorkspace: evt.type === 'user.created' }
      );
      logger.info('clerk.webhook_processed', {
        requestId,
        route: '/api/webhooks/clerk',
        eventType: evt.type,
        userId: id,
      });
    } else if (evt.type === 'user.deleted' && evt.data.id) {
      await deleteProfileById(evt.data.id);
      logger.info('clerk.webhook_user_deleted', {
        requestId,
        route: '/api/webhooks/clerk',
        eventType: evt.type,
        userId: evt.data.id,
      });
    }

    return withRequestIdHeader(new Response('OK', { status: 200 }), requestId);
  } catch (err) {
    logger.error('clerk.webhook_processing_failed', {
      requestId,
      route: '/api/webhooks/clerk',
      eventType: evt.type,
      reason: err instanceof Error ? err.message : 'Webhook processing failed',
    });
    return jsonErrorResponse({
      code: 'UPSTREAM_5XX',
      message: 'Webhook processing failed',
      retryable: true,
      status: 500,
      requestId,
    });
  }
}
