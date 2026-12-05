import { SignIn } from '@clerk/nextjs';
import { Suspense } from 'react';

export default function SignInPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <Suspense
        fallback={
          <div className="h-96 w-full max-w-md animate-pulse rounded-xl border bg-card" />
        }
      >
        <SignIn fallbackRedirectUrl="/workspace" />
      </Suspense>
    </main>
  );
}
