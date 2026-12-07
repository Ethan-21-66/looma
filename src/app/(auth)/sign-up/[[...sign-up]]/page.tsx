import { SignUp } from '@clerk/nextjs';
import { Suspense } from 'react';
import { AuthShell, LOOMA_CLERK_APPEARANCE } from '@/components/auth/AuthShell';
import { sanitizeClerkRedirectUrl } from '@/lib/showcase/launch-intent';

async function SignUpWithRedirect({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string | string[] }>;
}) {
  const params = await searchParams;
  const raw = Array.isArray(params.redirect_url)
    ? params.redirect_url[0]
    : params.redirect_url;
  const safeRedirect = sanitizeClerkRedirectUrl(raw, '/workspace');

  return (
    <SignUp
      fallbackRedirectUrl={safeRedirect}
      appearance={LOOMA_CLERK_APPEARANCE}
    />
  );
}

export default function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string | string[] }>;
}) {
  return (
    <AuthShell
      eyebrow="LOOMA · CREATE ACCOUNT"
      title="Open your Looma console"
      subtitle="Bring your own provider keys, set hard spend caps, and keep your threads under strict RLS."
    >
      <Suspense
        fallback={
          <div className="h-96 w-full animate-pulse rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        }
      >
        <SignUpWithRedirect searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
