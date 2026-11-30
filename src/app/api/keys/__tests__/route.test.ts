import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getDecryptedUserApiKey,
  resetMockDbForTests,
} from '@/lib/db/queries';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import { DELETE, GET, POST } from '../route';

describe('/api/keys BYOK Vault', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDbForTests();
    process.env.SUPABASE_MOCK_MODE = 'true';
    process.env.BYOK_ENCRYPTION_SECRET =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    mockAuth.mockResolvedValue({ userId: 'user-byok-1' });
  });

  it('encrypts, lists masked hints, decrypts for router, and deletes keys', async () => {
    const saveRes = await POST(
      new Request('http://localhost:3000/api/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'gemini',
          apiKey: 'AIzaSyRealSecretKeyForTesting9876',
        }),
      })
    );
    expect(saveRes.status).toBe(201);
    const savedBody = await saveRes.json();
    expect(savedBody.key.keyHint).toBe('...9876');

    const listRes = await GET();
    const listBody = await listRes.json();
    expect(listBody.keys).toHaveLength(1);
    expect(listBody.keys[0].keyHint).toBe('...9876');

    const decrypted = await getDecryptedUserApiKey('user-byok-1', 'gemini');
    expect(decrypted).toBe('AIzaSyRealSecretKeyForTesting9876');

    const delRes = await DELETE(
      new Request('http://localhost:3000/api/keys?provider=gemini', {
        method: 'DELETE',
      })
    );
    expect(delRes.status).toBe(200);
    expect(await getDecryptedUserApiKey('user-byok-1', 'gemini')).toBeNull();
  });
});
