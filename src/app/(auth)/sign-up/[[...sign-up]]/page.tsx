import { SignUp } from '@clerk/nextjs';
import { Suspense } from 'react';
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

  return <SignUp fallbackRedirectUrl={safeRedirect} />;
}

export default function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string | string[] }>;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <Suspense
        fallback={
          <div className="h-96 w-full max-w-md animate-pulse rounded-xl border bg-card" />
        }
      >
        <SignUpWithRedirect searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
