import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getMockDbSnapshot,
  resetMockDbForTests,
} from '@/lib/db/queries';

const mockVerifyWebhook = vi.fn();

vi.mock('@clerk/nextjs/webhooks', () => ({
  verifyWebhook: (...args: unknown[]) => mockVerifyWebhook(...args),
}));

import { POST } from '../route';

describe('POST /api/webhooks/clerk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDbForTests();
    process.env.SUPABASE_MOCK_MODE = 'true';
  });

  it('returns 400 when webhook signature verification fails', async () => {
    mockVerifyWebhook.mockRejectedValueOnce(new Error('Invalid signature'));

    const req = new NextRequest('http://localhost:3000/api/webhooks/clerk', {
      method: 'POST',
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it('upserts profile and creates General workspace idempotently on user.created', async () => {
    mockVerifyWebhook.mockResolvedValue({
      type: 'user.created',
      data: {
        id: 'user_123',
        email_addresses: [{ email_address: 'ada@example.com' }],
        first_name: 'Ada',
        last_name: 'Lovelace',
        image_url: 'https://example.com/ada.png',
      },
    });

    const req1 = new NextRequest('http://localhost:3000/api/webhooks/clerk', {
      method: 'POST',
      body: '{}',
    });
    const res1 = await POST(req1);
    expect(res1.status).toBe(200);

    // Retry delivery should not duplicate the General workspace
    const req2 = new NextRequest('http://localhost:3000/api/webhooks/clerk', {
      method: 'POST',
      body: '{}',
    });
    const res2 = await POST(req2);
    expect(res2.status).toBe(200);

    const snapshot = getMockDbSnapshot();
    expect(snapshot.profiles).toHaveLength(1);
    expect(snapshot.profiles[0]).toMatchObject({
      id: 'user_123',
      email: 'ada@example.com',
      full_name: 'Ada Lovelace',
    });
    expect(snapshot.workspaces).toHaveLength(1);
    expect(snapshot.workspaces[0]).toMatchObject({
      user_id: 'user_123',
      name: 'General',
    });
  });

  it('updates profile on user.updated and deletes on user.deleted', async () => {
    mockVerifyWebhook.mockResolvedValueOnce({
      type: 'user.created',
      data: {
        id: 'user_456',
        email_addresses: [{ email_address: 'grace@example.com' }],
        first_name: 'Grace',
        last_name: 'Hopper',
        image_url: null,
      },
    });
    await POST(
      new NextRequest('http://localhost:3000/api/webhooks/clerk', {
        method: 'POST',
        body: '{}',
      })
    );

    mockVerifyWebhook.mockResolvedValueOnce({
      type: 'user.updated',
      data: {
        id: 'user_456',
        email_addresses: [{ email_address: 'admiral@example.com' }],
        first_name: 'Grace',
        last_name: 'Hopper',
        image_url: 'https://example.com/grace.png',
      },
    });
    const updateRes = await POST(
      new NextRequest('http://localhost:3000/api/webhooks/clerk', {
        method: 'POST',
        body: '{}',
      })
    );
    expect(updateRes.status).toBe(200);
    expect(getMockDbSnapshot().profiles[0]?.email).toBe('admiral@example.com');

    mockVerifyWebhook.mockResolvedValueOnce({
      type: 'user.deleted',
      data: { id: 'user_456', deleted: true },
    });
    const deleteRes = await POST(
      new NextRequest('http://localhost:3000/api/webhooks/clerk', {
        method: 'POST',
        body: '{}',
      })
    );
    expect(deleteRes.status).toBe(200);
    expect(getMockDbSnapshot().profiles).toHaveLength(0);
    expect(getMockDbSnapshot().workspaces).toHaveLength(0);
  });
});
