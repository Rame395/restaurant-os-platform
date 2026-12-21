'use client';

import { useEffect, useState } from 'react';
import { HealthResponseSchema, type HealthResponse } from '@shabankyo/shared';
import { apiFetch } from '@/lib/api-client';

interface HealthBadgeProps {
  initialHealth: HealthResponse | null;
  initialError?: string | null;
}

export function HealthBadge({ initialHealth, initialError = null }: HealthBadgeProps) {
  const [health, setHealth] = useState<HealthResponse | null>(initialHealth);
  const [error, setError] = useState<string | null>(initialError);
  const [checking, setChecking] = useState(false);

  const recheck = async () => {
    setChecking(true);
    setError(null);
    try {
      const res = await apiFetch('/api/v1/health', { schema: HealthResponseSchema });
      setHealth(res);
    } catch (err) {
      setHealth(null);
      setError(err instanceof Error ? err.message : 'Unable to reach backend API');
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (!initialHealth) {
      void recheck();
    }
  }, [initialHealth]);

  return (
    <div className="bg-white border border-line rounded-[4px] p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[12px] font-semibold tracking-[0.14em] uppercase text-crimson">
            Platform Health (Phase 1)
          </p>
          <h2 className="font-serif text-[22px] font-semibold mt-1">
            {health ? `Connected to ${health.tenant.name}` : 'Backend Connection Status'}
          </h2>
        </div>

        <button
          type="button"
          onClick={() => void recheck()}
          disabled={checking}
          className="h-[38px] px-4 rounded-[4px] border border-ink text-[14px] font-semibold hover:bg-ink hover:text-white transition-colors disabled:opacity-50"
        >
          {checking ? 'Checking…' : 'Check API'}
        </button>
      </div>

      {health ? (
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5 pt-5 border-t border-line text-[14px]">
          <div>
            <dt className="text-[11px] font-bold tracking-[0.12em] uppercase text-stone">API</dt>
            <dd className="font-semibold text-ok mt-1">OK ({health.service})</dd>
          </div>
          <div>
            <dt className="text-[11px] font-bold tracking-[0.12em] uppercase text-stone">Database</dt>
            <dd className="font-semibold text-ok mt-1">{health.db}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-bold tracking-[0.12em] uppercase text-stone">Tenant Slug</dt>
            <dd className="font-semibold mt-1">{health.tenant.slug}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-bold tracking-[0.12em] uppercase text-stone">Plan</dt>
            <dd className="font-semibold mt-1">{health.tenant.plan}</dd>
          </div>
        </dl>
      ) : (
        <p className="mt-4 text-[14px] font-medium text-crimson">
          {error || 'Waiting for backend response on port 4000…'}
        </p>
      )}
    </div>
  );
}
