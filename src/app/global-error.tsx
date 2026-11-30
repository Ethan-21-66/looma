'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en" className="dark">
      <body className="flex min-h-screen flex-col items-center justify-center bg-[#0e1015] p-6 text-[#f1f5f9]">
        <div className="w-full max-w-md rounded-2xl border border-[#252936] bg-[#171a21] p-6 text-center shadow-lg">
          <h1 className="text-lg font-semibold">Something went wrong</h1>
          <p className="mt-2 text-sm text-[#94a3b8]">
            An unexpected error occurred. The incident has been captured safely
            without exposing credentials.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-5 inline-flex h-9 items-center justify-center rounded-lg bg-[#6366f1] px-4 text-sm font-medium text-white hover:bg-[#5558e6]"
          >
            Reload Workspace
          </button>
        </div>
      </body>
    </html>
  );
}
