'use client';

import { useEffect } from 'react';
import Link from 'next/link';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Unhandled application error:', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
      <div className="max-w-[460px] w-full bg-white border border-line rounded-[6px] p-7 flex flex-col gap-4">
        <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-crimson">
          Temporary interruption
        </span>
        <h1 className="font-serif text-[28px] leading-tight font-semibold text-ink m-0">
          Something went wrong
        </h1>
        <p className="text-[14px] text-stone m-0">
          Please try again. If the issue persists, refresh the page or return to the home screen.
        </p>
        {error.digest && (
          <p className="text-[12px] text-stone font-mono m-0">Reference: {error.digest}</p>
        )}
        <div className="flex flex-wrap gap-3 pt-2">
          <button type="button" className="btn" onClick={() => reset()}>
            Try again
          </button>
          <Link href="/" className="btn ghost">
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
