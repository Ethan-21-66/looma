import { verifyWebhook } from '@clerk/nextjs/webhooks';
import type { NextRequest } from 'next/server';
import {
  deleteProfileById,
  upsertProfileAndDefaultWorkspace,
} from '@/lib/db/queries';

export async function POST(req: NextRequest) {
  let evt;
  try {
    evt = await verifyWebhook(req);
  } catch (err) {
    console.error('Clerk webhook verification failed:', err);
    return new Response('Verification failed', { status: 400 });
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
    } else if (evt.type === 'user.deleted' && evt.data.id) {
      await deleteProfileById(evt.data.id);
    }

    return new Response('OK', { status: 200 });
  } catch (err) {
    console.error('Clerk webhook processing failed:', err);
    return new Response('Webhook processing failed', { status: 500 });
  }
}
