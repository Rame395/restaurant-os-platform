'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PrintQueueResponseSchema } from '@shabankyo/shared';
import { apiFetch } from '@/lib/api-client';
import { connectRealtimeStream } from '@/lib/realtime';

const STALE_PRINT_THRESHOLD_MS = 45_000;

export function PrintQueueAlertBanner() {
  const [staleCount, setStaleCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);

  const checkQueue = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/print/jobs', {
        schema: PrintQueueResponseSchema,
      });
      const now = Date.now();
      const stale = res.jobs.filter(
        (j) => j.status === 'PENDING' && now - Date.parse(j.createdAt) >= STALE_PRINT_THRESHOLD_MS,
      ).length;
      setStaleCount(stale);
      setFailedCount(res.failedCount);
    } catch {
      // Ignore if current role lacks print queue permission
    }
  }, []);

  useEffect(() => {
    let active = true;
    void checkQueue();

    const cleanup = connectRealtimeStream(['print'], {
      onEvent: () => {
        if (active) void checkQueue();
      },
    });

    const timer = window.setInterval(() => {
      if (active) void checkQueue();
    }, 20_000);

    return () => {
      active = false;
      cleanup();
      window.clearInterval(timer);
    };
  }, [checkQueue]);

  if (staleCount === 0 && failedCount === 0) return null;

  return (
    <div
      className="bg-crimson text-white px-4 py-2 text-[13px] font-bold flex flex-wrap items-center justify-between gap-3"
      role="alert"
    >
      <span>
        Counter printer attention: {staleCount} slip(s) waiting &gt; 45s
        {failedCount > 0 ? ` · ${failedCount} failed` : ''}. Check thermal paper / power.
      </span>
      <Link
        href="/print-station"
        className="h-[28px] px-3 rounded-[4px] bg-white text-crimson text-[12px] font-bold inline-flex items-center"
      >
        Open Print Station →
      </Link>
    </div>
  );
}
