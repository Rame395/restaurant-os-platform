'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { BrandLogo } from './BrandLogo';

interface PlatformAdminUser {
  id: string;
  email: string;
  name: string;
}

interface PlatformTenantRow {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  plan: 'STARTER' | 'PRO' | 'ENTERPRISE';
  status: 'ACTIVE' | 'SUSPENDED' | 'PROVISIONING';
  createdAt: string;
  domains: Array<{ id: string; hostname: string; isPrimary: boolean }>;
}

interface PlatformTenantsPayload {
  tenants: PlatformTenantRow[];
  metrics: {
    pool: { size: number; tenantIds: string[] };
    realtime: { activeSubscribers: number; totalBufferedEvents: number; redisConnected: boolean };
    http: { uptimeSec: number; totalRequests: number; totalErrors5xx: number };
  };
}

export function PlatformAdminClient() {
  const [admin, setAdmin] = useState<PlatformAdminUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [data, setData] = useState<PlatformTenantsPayload | null>(null);
  const [email, setEmail] = useState('platform@shabankyo.local');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadTenants = useCallback(async () => {
    const res = await apiFetch<PlatformTenantsPayload>('/api/v1/platform/tenants');
    setData(res);
  }, []);

  useEffect(() => {
    apiFetch<{ admin: PlatformAdminUser }>('/api/v1/platform/auth/me')
      .then(async (res) => {
        setAdmin(res.admin);
        await loadTenants();
      })
      .catch(() => {
        setAdmin(null);
      })
      .finally(() => setChecking(false));
  }, [loadTenants]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ admin: PlatformAdminUser }>('/api/v1/platform/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setAdmin(res.admin);
      setPassword('');
      await loadTenants();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Platform sign-in failed');
    }
  };

  const handleUpdateTenant = async (
    tenantId: string,
    patch: { status?: 'ACTIVE' | 'SUSPENDED'; plan?: 'STARTER' | 'PRO' | 'ENTERPRISE' },
  ) => {
    setBusyId(tenantId);
    setError(null);
    setFlash(null);
    try {
      const updated = await apiFetch<PlatformTenantRow>(`/api/v1/platform/tenants/${tenantId}`, {
        method: 'PATCH',
        body: patch,
      });
      setFlash(`Updated ${updated.name} (${updated.plan} · ${updated.status})`);
      await loadTenants();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update tenant');
    } finally {
      setBusyId(null);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-linen flex items-center justify-center p-6 text-stone font-semibold">
        Loading SaaS Control Plane…
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="min-h-screen bg-linen flex items-center justify-center p-6">
        <form
          onSubmit={(e) => void handleLogin(e)}
          className="panel form"
          style={{ width: 'min(440px, 100%)' }}
        >
          <div className="flex items-center gap-3 mb-2">
            <BrandLogo className="w-9 h-9" />
            <div>
              <h1 className="h3" style={{ marginBottom: 0 }}>
                Platform Super-Admin
              </h1>
              <p className="text-[12.5px] text-stone">Multi-tenant SaaS Control Plane</p>
            </div>
          </div>

          <label className="field">
            <span>Platform Admin Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              required
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {error && <p className="err">{error}</p>}

          <button type="submit" className="btn block">
            Sign in to Control Plane
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-linen flex flex-col">
      <header className="sbar">
        <div className="sbar-l">
          <BrandLogo className="w-7 h-7" inverted />
          <b>PLATFORM CONTROL PLANE</b>
          <span className="pill" style={{ background: '#2E2B28', color: '#D9D3C8', borderColor: '#4A4642' }}>
            {admin.email}
          </span>
        </div>
        <div className="sbar-r">
          <button type="button" className="sbtn" onClick={() => void loadTenants()}>
            Refresh
          </button>
          <button
            type="button"
            className="sbtn"
            onClick={async () => {
              await apiFetch('/api/v1/platform/auth/logout', { method: 'POST' });
              setAdmin(null);
              setData(null);
            }}
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="admin-wrap">
        {flash && (
          <div className="p-3.5 border border-ok bg-[#ECF5EE] text-ok rounded-[4px] font-semibold text-[13.5px]">
            {flash}
          </div>
        )}
        {error && (
          <div className="p-3.5 border border-crimson bg-white text-crimson rounded-[4px] font-semibold text-[13.5px]">
            {error}
          </div>
        )}

        {data && (
          <>
            <div className="stats">
              <div className="stat">
                <small>Registered Tenants</small>
                <b>{data.tenants.length}</b>
              </div>
              <div className="stat">
                <small>Cached Tenant DB Clients</small>
                <b>{data.metrics.pool.size}</b>
              </div>
              <div className="stat">
                <small>Active SSE Listeners</small>
                <b>{data.metrics.realtime.activeSubscribers}</b>
              </div>
              <div className="stat">
                <small>HTTP Requests (5xx)</small>
                <b>
                  {data.metrics.http.totalRequests} ({data.metrics.http.totalErrors5xx})
                </b>
              </div>
            </div>

            <div className="panel" style={{ overflowX: 'auto' }}>
              <h2 className="h3">Tenants &amp; SaaS Tier Enforcement</h2>
              <table className="hist">
                <thead>
                  <tr>
                    <th>Tenant</th>
                    <th>Slug / Domains</th>
                    <th>Plan</th>
                    <th>Status</th>
                    <th className="r">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tenants.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <b>{t.name}</b>
                        <small className="block text-stone text-[11.5px]">{t.id}</small>
                      </td>
                      <td>
                        <b>{t.slug}</b>
                        {t.domains.length > 0 && (
                          <small className="block text-stone text-[11.5px]">
                            {t.domains.map((d) => d.hostname).join(', ')}
                          </small>
                        )}
                      </td>
                      <td>
                        <select
                          className="inp"
                          aria-label={`Plan for ${t.slug}`}
                          disabled={busyId === t.id}
                          value={t.plan}
                          style={{ height: 34, width: 132 }}
                          onChange={(e) =>
                            void handleUpdateTenant(t.id, {
                              plan: e.target.value as PlatformTenantRow['plan'],
                            })
                          }
                        >
                          <option value="STARTER">STARTER</option>
                          <option value="PRO">PRO</option>
                          <option value="ENTERPRISE">ENTERPRISE</option>
                        </select>
                      </td>
                      <td>
                        <span className={`pill ${t.status === 'ACTIVE' ? 'paid' : 'unpaid'}`}>
                          {t.status}
                        </span>
                      </td>
                      <td className="r">
                        {t.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            className="mini"
                            disabled={busyId === t.id}
                            onClick={() => void handleUpdateTenant(t.id, { status: 'SUSPENDED' })}
                          >
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn sm"
                            disabled={busyId === t.id}
                            onClick={() => void handleUpdateTenant(t.id, { status: 'ACTIVE' })}
                          >
                            Activate
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
