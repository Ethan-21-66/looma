import { SignIn } from '@clerk/nextjs';
import { Suspense } from 'react';
import { AuthShell, LOOMA_CLERK_APPEARANCE } from '@/components/auth/AuthShell';
import { sanitizeClerkRedirectUrl } from '@/lib/showcase/launch-intent';

async function SignInWithRedirect({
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
    <SignIn
      fallbackRedirectUrl={safeRedirect}
      appearance={LOOMA_CLERK_APPEARANCE}
    />
  );
}

export default function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string | string[] }>;
}) {
  return (
    <AuthShell
      eyebrow="LOOMA · ACCOUNT"
      title="Sign in to your console"
      subtitle="Sync threads, encrypted BYOK keys, and spend caps across sessions."
    >
      <Suspense
        fallback={
          <div className="h-96 w-full animate-pulse rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        }
      >
        <SignInWithRedirect searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
