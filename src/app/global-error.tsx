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
      <body className="flex min-h-screen flex-col items-center justify-center bg-[#0A0B0D] p-6 text-[#F3F2EE]">
        <div className="w-full max-w-md rounded-2xl border border-[rgba(243,242,238,0.12)] bg-[#111317] p-6 text-center shadow-lg">
          <h1 className="text-lg font-semibold">Something went wrong</h1>
          <p className="mt-2 text-sm text-[#C6C4BC]">
            An unexpected error occurred. The incident has been captured safely
            without exposing credentials.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-5 inline-flex h-9 items-center justify-center rounded-lg bg-[#FF5630] px-4 text-sm font-medium text-[#0A0B0D] hover:bg-[#FF6E4D]"
          >
            Reload Workspace
          </button>
        </div>
      </body>
    </html>
  );
}
