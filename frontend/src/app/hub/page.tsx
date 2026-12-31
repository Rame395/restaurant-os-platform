import { Suspense } from 'react';
import type { Metadata } from 'next';
import { GuestHubClient } from '@/components/GuestHubClient';

export const metadata: Metadata = {
  title: 'Guest Hub',
  robots: {
    index: false,
    follow: false,
  },
};

export default function GuestHubPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-linen flex items-center justify-center p-6">
          <div className="bg-white border border-line rounded-[16px] p-6 w-full max-w-[440px] text-center">
            <p className="text-[14px] text-stone font-semibold">Loading guest hub…</p>
          </div>
        </div>
      }
    >
      <GuestHubClient />
    </Suspense>
  );
}
