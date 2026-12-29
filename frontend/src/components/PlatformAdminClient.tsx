'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  PLATFORM_PLAN_PRESETS,
  TENANT_MODULE_META,
  type FeatureFlags,
  type TenantModuleKey,
} from '@shabankyo/shared';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { BrandLogo } from './BrandLogo';

interface PlatformAdminUser {
  id: string;
  email: string;
  name: string;
}

type PlanTier = 'STARTER' | 'PRO' | 'ENTERPRISE';
type TenantStatus = 'ACTIVE' | 'SUSPENDED' | 'PROVISIONING';

interface PlatformFeaturePreset {
  kds: boolean;
  hallScreen: boolean;
  onlineOrdering: boolean;
  reservations: boolean;
  stripe: boolean;
  threeHero: boolean;
  floor360: boolean;
  guestHub: boolean;
}

interface PlatformTenantRow {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  plan: PlanTier;
  status: TenantStatus;
  featureFlags?: FeatureFlags;
  createdAt: string;
  domains: Array<{ id: string; hostname: string; isPrimary: boolean }>;
}

interface PlatformTenantOwnerRow {
  id: string;
  name: string;
  email: string;
  active: boolean;
  lastLoginAt: string | null;
}

interface PlatformTenantsPayload {
  tenants: PlatformTenantRow[];
  planFeaturePresets?: Record<PlanTier, FeatureFlags>;
  metrics: {
    pool: { size: number; tenantIds: string[] };
    realtime: { activeSubscribers: number; totalBufferedEvents: number; redisConnected: boolean };
    http: { uptimeSec: number; totalRequests: number; totalErrors5xx: number };
  };
}

function formatUptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 41);
}

function hasCustomModules(flags: FeatureFlags | undefined, plan: PlanTier): boolean {
  if (!flags) return false;
  const preset = PLATFORM_PLAN_PRESETS[plan];
  return TENANT_MODULE_META.some((m) => flags[m.key] !== preset[m.key]);
}

function ModulePicker({
  plan,
  flags,
  onChange,
}: {
  plan: PlanTier;
  flags: FeatureFlags;
  onChange: (next: FeatureFlags) => void;
}) {
  const allEnabled = TENANT_MODULE_META.every((m) => flags[m.key]);
  const toggleAll = () => {
    const nextVal = !allEnabled;
    const copy = { ...flags };
    for (const m of TENANT_MODULE_META) {
      copy[m.key] = nextVal;
    }
    onChange(copy);
  };
  const toggleOne = (key: TenantModuleKey) => {
    onChange({ ...flags, [key]: !flags[key] });
  };
  const publicMods = TENANT_MODULE_META.filter((m) => m.group === 'PUBLIC');
  const opsMods = TENANT_MODULE_META.filter((m) => m.group === 'OPERATIONS');

  return (
    <div className="p-3 bg-canvas border border-line rounded-[4px] grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-bold uppercase tracking-[0.08em] text-stone">
          Allowed Modules &amp; Pages ({TENANT_MODULE_META.filter((m) => flags[m.key]).length}/
          {TENANT_MODULE_META.length})
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="mini"
            onClick={() => onChange({ ...PLATFORM_PLAN_PRESETS[plan] })}
          >
            Reset to {plan}
          </button>
          <button type="button" className="mini" onClick={toggleAll}>
            {allEnabled ? 'Clear All' : 'Select All'}
          </button>
        </div>
      </div>

      <div>
        <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone mb-1.5">
          Public Website &amp; Guest Pages
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
          {publicMods.map((m) => {
            const on = flags[m.key];
            return (
              <label
                key={m.key}
                title={m.description}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-[4px] border text-[12.5px] font-semibold cursor-pointer select-none transition-colors ${
                  on
                    ? 'bg-ink border-ink text-white'
                    : 'bg-white border-line text-ink hover:border-ink'
                }`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggleOne(m.key)}
                  className="w-3.5 h-3.5 accent-crimson shrink-0"
                />
                <span className="truncate">{m.label}</span>
              </label>
            );
          })}
        </div>
      </div>

      <div>
        <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone mb-1.5">
          Staff &amp; Operations
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
          {opsMods.map((m) => {
            const on = flags[m.key];
            return (
              <label
                key={m.key}
                title={m.description}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-[4px] border text-[12.5px] font-semibold cursor-pointer select-none transition-colors ${
                  on
                    ? 'bg-ink border-ink text-white'
                    : 'bg-white border-line text-ink hover:border-ink'
                }`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggleOne(m.key)}
                  className="w-3.5 h-3.5 accent-crimson shrink-0"
                />
                <span className="truncate">{m.label}</span>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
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
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [searchQ, setSearchQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'SUSPENDED'>('ALL');
  const [planFilter, setPlanFilter] = useState<'ALL' | PlanTier>('ALL');

  // Client origin metadata for quick-launch links
  const [portSuffix, setPortSuffix] = useState('');
  const [protocol, setProtocol] = useState('http:');

  // Modals
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [onboardBusy, setOnboardBusy] = useState(false);
  const [onboardError, setOnboardError] = useState<string | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [onboardForm, setOnboardForm] = useState({
    name: '',
    slug: '',
    domain: '',
    plan: 'PRO' as PlanTier,
    minimal: false,
    ownerName: '',
    ownerEmail: '',
    ownerPassword: '',
    ownerPin: '',
  });

  const [onboardFlags, setOnboardFlags] = useState<FeatureFlags>({ ...PLATFORM_PLAN_PRESETS.PRO });

  const [modulesModalTenant, setModulesModalTenant] = useState<PlatformTenantRow | null>(null);
  const [modulesForm, setModulesForm] = useState<FeatureFlags>({ ...PLATFORM_PLAN_PRESETS.PRO });
  const [modulesLoading, setModulesLoading] = useState(false);
  const [modulesBusy, setModulesBusy] = useState(false);
  const [modulesError, setModulesError] = useState<string | null>(null);

  const [domainModalTenantId, setDomainModalTenantId] = useState<string | null>(null);
  const [newHostname, setNewHostname] = useState('');
  const [newIsPrimary, setNewIsPrimary] = useState(false);
  const [domainBusy, setDomainBusy] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);

  const [suspendTarget, setSuspendTarget] = useState<PlatformTenantRow | null>(null);

  const [resetOwnerTenant, setResetOwnerTenant] = useState<PlatformTenantRow | null>(null);
  const [tenantOwners, setTenantOwners] = useState<PlatformTenantOwnerRow[]>([]);
  const [ownersLoading, setOwnersLoading] = useState(false);
  const [resetOwnerId, setResetOwnerId] = useState('');
  const [resetOwnerMode, setResetOwnerMode] = useState<'SEND_LINK' | 'SET_DIRECT'>('SET_DIRECT');
  const [resetOwnerPassword, setResetOwnerPassword] = useState('');
  const [resetOwnerPin, setResetOwnerPin] = useState('');
  const [resetOwnerBusy, setResetOwnerBusy] = useState(false);
  const [resetOwnerError, setResetOwnerError] = useState<string | null>(null);
  const [resetOwnerDevUrl, setResetOwnerDevUrl] = useState<string | null>(null);

  const loadTenants = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await apiFetch<PlatformTenantsPayload>('/api/v1/platform/tenants');
      setData(res);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setProtocol(window.location.protocol);
      setPortSuffix(window.location.port ? `:${window.location.port}` : '');
    }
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
    patch: { status?: 'ACTIVE' | 'SUSPENDED'; plan?: PlanTier },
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

  const handleCreateTenant = async (e: FormEvent) => {
    e.preventDefault();
    setOnboardError(null);
    setOnboardBusy(true);
    try {
      const created = await apiFetch<PlatformTenantRow>('/api/v1/platform/tenants', {
        method: 'POST',
        body: {
          name: onboardForm.name.trim(),
          slug: onboardForm.slug.trim().toLowerCase(),
          ...(onboardForm.domain.trim() ? { domain: onboardForm.domain.trim() } : {}),
          plan: onboardForm.plan,
          featureFlags: onboardFlags,
          minimal: onboardForm.minimal,
          ...(onboardForm.ownerName.trim() ? { ownerName: onboardForm.ownerName.trim() } : {}),
          ...(onboardForm.ownerEmail.trim()
            ? { ownerEmail: onboardForm.ownerEmail.trim() }
            : {}),
          ...(onboardForm.ownerPassword ? { ownerPassword: onboardForm.ownerPassword } : {}),
          ...(onboardForm.ownerPin.trim() ? { ownerPin: onboardForm.ownerPin.trim() } : {}),
        },
      });
      setOnboardOpen(false);
      setSlugTouched(false);
      setOnboardForm({
        name: '',
        slug: '',
        domain: '',
        plan: 'PRO',
        minimal: false,
        ownerName: '',
        ownerEmail: '',
        ownerPassword: '',
        ownerPin: '',
      });
      setOnboardFlags({ ...PLATFORM_PLAN_PRESETS.PRO });
      setFlash(`Provisioned "${created.name}" (database & seed complete)`);
      await loadTenants();
    } catch (err) {
      setOnboardError(
        err instanceof ApiClientError ? err.message : 'Failed to provision restaurant database',
      );
    } finally {
      setOnboardBusy(false);
    }
  };

  const domainModalTenant = useMemo(
    () => data?.tenants.find((t) => t.id === domainModalTenantId) ?? null,
    [data, domainModalTenantId],
  );

  const handleAddDomain = async (e: FormEvent) => {
    e.preventDefault();
    if (!domainModalTenant) return;
    setDomainError(null);
    setDomainBusy(true);
    try {
      await apiFetch<PlatformTenantRow>(
        `/api/v1/platform/tenants/${domainModalTenant.id}/domains`,
        {
          method: 'POST',
          body: { hostname: newHostname.trim(), isPrimary: newIsPrimary },
        },
      );
      setNewHostname('');
      setNewIsPrimary(false);
      setFlash(`Added domain to ${domainModalTenant.name}`);
      await loadTenants();
    } catch (err) {
      setDomainError(err instanceof ApiClientError ? err.message : 'Could not add domain');
    } finally {
      setDomainBusy(false);
    }
  };

  const handleRemoveDomain = async (tenantId: string, domainId: string) => {
    setDomainError(null);
    setDomainBusy(true);
    try {
      await apiFetch<PlatformTenantRow>(
        `/api/v1/platform/tenants/${tenantId}/domains/${domainId}`,
        { method: 'DELETE' },
      );
      setFlash('Removed domain mapping');
      await loadTenants();
    } catch (err) {
      setDomainError(err instanceof ApiClientError ? err.message : 'Could not remove domain');
    } finally {
      setDomainBusy(false);
    }
  };

  const openModulesModal = async (tenant: PlatformTenantRow) => {
    setModulesModalTenant(tenant);
    setModulesForm(tenant.featureFlags ?? { ...PLATFORM_PLAN_PRESETS[tenant.plan] });
    setModulesError(null);
    setModulesLoading(true);
    try {
      const res = await apiFetch<{ featureFlags: FeatureFlags }>(
        `/api/v1/platform/tenants/${tenant.id}/modules`,
      );
      setModulesForm(res.featureFlags);
    } catch (err) {
      setModulesError(
        err instanceof ApiClientError ? err.message : 'Could not load restaurant modules',
      );
    } finally {
      setModulesLoading(false);
    }
  };

  const handleSaveModules = async (e: FormEvent) => {
    e.preventDefault();
    if (!modulesModalTenant) return;
    setModulesError(null);
    setModulesBusy(true);
    try {
      await apiFetch(`/api/v1/platform/tenants/${modulesModalTenant.id}/modules`, {
        method: 'PUT',
        body: modulesForm,
      });
      setFlash(`Updated active modules for ${modulesModalTenant.name}`);
      setModulesModalTenant(null);
      await loadTenants();
    } catch (err) {
      setModulesError(
        err instanceof ApiClientError ? err.message : 'Could not save restaurant modules',
      );
    } finally {
      setModulesBusy(false);
    }
  };

  const openResetOwnerModal = async (tenant: PlatformTenantRow) => {
    setResetOwnerTenant(tenant);
    setTenantOwners([]);
    setResetOwnerId('');
    setResetOwnerMode('SET_DIRECT');
    setResetOwnerPassword('');
    setResetOwnerPin('');
    setResetOwnerError(null);
    setResetOwnerDevUrl(null);
    setOwnersLoading(true);
    try {
      const res = await apiFetch<{ owners: PlatformTenantOwnerRow[] }>(
        `/api/v1/platform/tenants/${tenant.id}/owners`,
      );
      setTenantOwners(res.owners);
      if (res.owners[0]) {
        setResetOwnerId(res.owners[0].id);
      }
    } catch (err) {
      setResetOwnerError(
        err instanceof ApiClientError ? err.message : 'Could not load restaurant owners',
      );
    } finally {
      setOwnersLoading(false);
    }
  };

  const handleResetOwnerSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetOwnerTenant) return;
    setResetOwnerError(null);
    setResetOwnerDevUrl(null);

    if (resetOwnerMode === 'SET_DIRECT' && !resetOwnerPassword && !resetOwnerPin.trim()) {
      setResetOwnerError('Enter a new password, a new PIN, or both.');
      return;
    }

    setResetOwnerBusy(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        mode: 'SEND_LINK' | 'SET_DIRECT';
        ownerEmail: string;
        updatedPassword?: boolean;
        updatedPin?: boolean;
        devResetUrl?: string;
      }>(`/api/v1/platform/tenants/${resetOwnerTenant.id}/reset-owner`, {
        method: 'POST',
        body: {
          ...(resetOwnerId ? { staffId: resetOwnerId } : {}),
          mode: resetOwnerMode,
          ...(resetOwnerMode === 'SET_DIRECT' && resetOwnerPassword
            ? { newPassword: resetOwnerPassword }
            : {}),
          ...(resetOwnerMode === 'SET_DIRECT' && resetOwnerPin.trim()
            ? { newPin: resetOwnerPin.trim() }
            : {}),
        },
      });

      if (res.mode === 'SEND_LINK') {
        setFlash(`Sent 15-minute reset link for ${res.ownerEmail} (${resetOwnerTenant.name})`);
        if (res.devResetUrl) {
          setResetOwnerDevUrl(res.devResetUrl);
        } else {
          setResetOwnerTenant(null);
        }
      } else {
        setFlash(`Updated credentials for ${res.ownerEmail} (${resetOwnerTenant.name})`);
        setResetOwnerTenant(null);
      }
    } catch (err) {
      setResetOwnerError(
        err instanceof ApiClientError ? err.message : 'Failed to reset owner credentials',
      );
    } finally {
      setResetOwnerBusy(false);
    }
  };

  const filteredTenants = useMemo(() => {
    if (!data) return [];
    const q = searchQ.trim().toLowerCase();
    return data.tenants.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (planFilter !== 'ALL' && t.plan !== planFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        (t.domain?.toLowerCase().includes(q) ?? false) ||
        t.domains.some((d) => d.hostname.toLowerCase().includes(q))
      );
    });
  }, [data, searchQ, statusFilter, planFilter]);

  const tenantSummary = useMemo(() => {
    const rows = data?.tenants ?? [];
    return {
      active: rows.filter((r) => r.status === 'ACTIVE').length,
      suspended: rows.filter((r) => r.status === 'SUSPENDED').length,
      starter: rows.filter((r) => r.plan === 'STARTER').length,
      pro: rows.filter((r) => r.plan === 'PRO').length,
      enterprise: rows.filter((r) => r.plan === 'ENTERPRISE').length,
    };
  }, [data]);

  const buildTenantOrigin = (t: PlatformTenantRow): string | null => {
    const primary = t.domains.find((d) => d.isPrimary)?.hostname ?? t.domain;
    if (!primary) return null;
    if (primary.includes('localhost')) {
      return `${protocol}//${primary}${portSuffix}`;
    }
    return `https://${primary}`;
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
        <div className="w-full max-w-[440px]">
          <form
            onSubmit={(e) => void handleLogin(e)}
            className="panel form border-t-4 border-t-crimson"
          >
            <div className="flex items-center gap-3 pb-3 border-b border-line">
              <BrandLogo className="w-10 h-10 shrink-0" />
              <div>
                <h1 className="h3" style={{ marginBottom: 2 }}>
                  Platform Control Plane
                </h1>
                <p className="text-[13px] text-stone">
                  Multi-restaurant SaaS Super-Admin
                </p>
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

            <div className="pt-2 border-t border-line flex items-center justify-between text-[12.5px] text-stone">
              <span>Database-per-tenant SaaS</span>
              <Link href="/" className="underline text-ink font-semibold">
                Back to website
              </Link>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-linen flex flex-col">
      {/* Uses .staffbar / .sbtn / .sp from globals.css */}
      <header className="staffbar">
        <BrandLogo className="w-8 h-8 shrink-0" inverted />
        <b className="uppercase whitespace-nowrap">PLATFORM CONTROL PLANE</b>
        <span
          className="hidden md:inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] font-bold uppercase tracking-[0.06em]"
          style={{
            background: '#2E2B28',
            color: '#D9D3C8',
            border: '1px solid #4A4642',
          }}
        >
          {data?.metrics.realtime.redisConnected ? 'Redis Bus' : 'Single-Node Bus'}
        </span>

        <div className="sp">
          <button
            type="button"
            className="sbtn"
            style={{ background: 'var(--crimson)', borderColor: 'var(--crimson)', color: '#fff' }}
            onClick={() => {
              setOnboardError(null);
              setOnboardOpen(true);
            }}
          >
            <span>+ Onboard Restaurant</span>
          </button>
          <button
            type="button"
            className="sbtn"
            disabled={refreshing}
            onClick={() => void loadTenants()}
          >
            <span>{refreshing ? 'Syncing…' : 'Refresh'}</span>
          </button>
          <span className="hidden lg:inline-flex items-center text-[12px] text-[#D9D3C8] px-2">
            {admin.email}
          </span>
          <button
            type="button"
            className="sbtn"
            onClick={async () => {
              await apiFetch('/api/v1/platform/auth/logout', { method: 'POST' });
              setAdmin(null);
              setData(null);
            }}
          >
            <span>Sign out</span>
          </button>
          <Link className="sbtn" href="/">
            <span>Exit to site</span>
          </Link>
        </div>
      </header>

      <main className="admin-wrap">
        {flash && (
          <div className="p-3.5 border border-ok bg-white text-ok rounded-[4px] font-semibold text-[13.5px] flex items-center justify-between gap-2">
            <span>{flash}</span>
            <button
              type="button"
              className="mini"
              onClick={() => setFlash(null)}
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        )}
        {error && (
          <div className="p-3.5 border border-crimson bg-white text-crimson rounded-[4px] font-semibold text-[13.5px] flex items-center justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              className="mini"
              onClick={() => setError(null)}
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        )}

        {data && (
          <>
            {/* KPI Summary Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="panel" style={{ padding: 18 }}>
                <small className="text-[11px] font-bold uppercase tracking-[0.12em] text-stone block">
                  Restaurants
                </small>
                <div className="font-serif text-[28px] leading-tight text-ink mt-1">
                  {tenantSummary.active}{' '}
                  <span className="text-[14px] font-sans text-stone font-semibold">
                    / {data.tenants.length} active
                  </span>
                </div>
                {tenantSummary.suspended > 0 && (
                  <p className="text-[12px] text-crimson font-semibold mt-1">
                    {tenantSummary.suspended} suspended
                  </p>
                )}
              </div>

              <div className="panel" style={{ padding: 18 }}>
                <small className="text-[11px] font-bold uppercase tracking-[0.12em] text-stone block">
                  SaaS Tiers
                </small>
                <div className="font-serif text-[22px] leading-tight text-ink mt-1.5">
                  {tenantSummary.pro} Pro · {tenantSummary.enterprise} Ent
                </div>
                <p className="text-[12px] text-stone mt-1">{tenantSummary.starter} Starter</p>
              </div>

              <div className="panel" style={{ padding: 18 }}>
                <small className="text-[11px] font-bold uppercase tracking-[0.12em] text-stone block">
                  Tenant DB Pool
                </small>
                <div className="font-serif text-[28px] leading-tight text-ink mt-1">
                  {data.metrics.pool.size}
                </div>
                <p className="text-[12px] text-stone mt-1">Dedicated Postgres clients cached</p>
              </div>

              <div className="panel" style={{ padding: 18 }}>
                <small className="text-[11px] font-bold uppercase tracking-[0.12em] text-stone block">
                  Realtime &amp; Uptime
                </small>
                <div className="font-serif text-[28px] leading-tight text-ink mt-1">
                  {data.metrics.realtime.activeSubscribers}{' '}
                  <span className="text-[14px] font-sans text-stone font-semibold">SSE</span>
                </div>
                <p className="text-[12px] text-stone mt-1">
                  API up {formatUptime(data.metrics.http.uptimeSec)}
                </p>
              </div>

              <div className="panel" style={{ padding: 18 }}>
                <small className="text-[11px] font-bold uppercase tracking-[0.12em] text-stone block">
                  API Requests
                </small>
                <div className="font-serif text-[28px] leading-tight text-ink mt-1">
                  {data.metrics.http.totalRequests}
                </div>
                <p
                  className={`text-[12px] font-semibold mt-1 ${
                    data.metrics.http.totalErrors5xx > 0 ? 'text-crimson' : 'text-ok'
                  }`}
                >
                  {data.metrics.http.totalErrors5xx} server 5xx errors
                </p>
              </div>
            </div>

            {/* Tenants Directory */}
            <div className="panel grid gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="h3" style={{ marginBottom: 2 }}>
                    Registered Restaurants ({filteredTenants.length})
                  </h1>
                  <p className="text-[13px] text-stone">
                    Each restaurant runs on an isolated PostgreSQL database and routes by hostname or slug.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className="inp"
                    style={{ width: 220, height: 38 }}
                    type="search"
                    placeholder="Search name, slug, domain…"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    aria-label="Search tenants"
                  />
                  <select
                    className="inp"
                    style={{ width: 128, height: 38 }}
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'SUSPENDED')
                    }
                    aria-label="Filter by status"
                  >
                    <option value="ALL">All statuses</option>
                    <option value="ACTIVE">Active only</option>
                    <option value="SUSPENDED">Suspended</option>
                  </select>
                  <select
                    className="inp"
                    style={{ width: 128, height: 38 }}
                    value={planFilter}
                    onChange={(e) => setPlanFilter(e.target.value as 'ALL' | PlanTier)}
                    aria-label="Filter by plan"
                  >
                    <option value="ALL">All plans</option>
                    <option value="STARTER">Starter</option>
                    <option value="PRO">Pro</option>
                    <option value="ENTERPRISE">Enterprise</option>
                  </select>
                </div>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table className="hist">
                  <thead>
                    <tr>
                      <th>Restaurant</th>
                      <th>Domains &amp; Quick Open</th>
                      <th>SaaS Tier &amp; Included Modules</th>
                      <th>Status</th>
                      <th className="r">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTenants.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="tk-empty">
                          No restaurants match your current filters.
                        </td>
                      </tr>
                    ) : (
                      filteredTenants.map((t) => {
                        const effectiveFlags =
                          t.featureFlags ??
                          data.planFeaturePresets?.[t.plan] ??
                          PLATFORM_PLAN_PRESETS[t.plan];
                        const isCustom = hasCustomModules(effectiveFlags, t.plan);
                        const launchOrigin = buildTenantOrigin(t);
                        return (
                          <tr key={t.id}>
                            <td style={{ verticalAlign: 'top' }}>
                              <div className="font-bold text-[15px] text-ink">{t.name}</div>
                              <div className="text-[12.5px] font-mono text-crimson font-semibold mt-0.5">
                                @{t.slug}
                              </div>
                              <div className="text-[11px] text-stone mt-1 flex items-center gap-1.5">
                                <span>
                                  Added{' '}
                                  {new Date(t.createdAt).toLocaleDateString('en-GB', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric',
                                  })}
                                </span>
                                <span>·</span>
                                <span title={t.id} className="font-mono">
                                  {t.id.slice(0, 10)}…
                                </span>
                              </div>
                            </td>

                            <td style={{ verticalAlign: 'top' }}>
                              {t.domains.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5 mb-2">
                                  {t.domains.map((d) => (
                                    <span
                                      key={d.id}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-canvas border border-line text-[12px] font-mono text-ink"
                                    >
                                      {d.hostname}
                                      {d.isPrimary && (
                                        <span className="text-[10px] font-sans font-bold text-ok uppercase">
                                          Primary
                                        </span>
                                      )}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <div className="text-[12px] text-stone mb-2">
                                  No custom hostname mapped yet
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-1.5">
                                {launchOrigin ? (
                                  <>
                                    {(
                                      [
                                        ['Site', '/'],
                                        ['Admin', '/admin'],
                                        ['POS', '/pos'],
                                        ['Hub', '/hub'],
                                      ] as const
                                    ).map(([label, path]) => (
                                      <a
                                        key={label}
                                        href={`${launchOrigin}${path}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="mini"
                                      >
                                        {label} ↗
                                      </a>
                                    ))}
                                  </>
                                ) : (
                                  <span className="text-[11.5px] text-stone">
                                    Map a domain (e.g. <code>{t.slug}.localhost</code>) to open directly
                                  </span>
                                )}
                              </div>
                            </td>

                            <td style={{ verticalAlign: 'top' }}>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <select
                                  className="inp"
                                  aria-label={`Plan for ${t.slug}`}
                                  disabled={busyId === t.id}
                                  value={t.plan}
                                  style={{ height: 34, width: 144 }}
                                  onChange={(e) =>
                                    void handleUpdateTenant(t.id, {
                                      plan: e.target.value as PlanTier,
                                    })
                                  }
                                >
                                  <option value="STARTER">STARTER</option>
                                  <option value="PRO">PRO</option>
                                  <option value="ENTERPRISE">ENTERPRISE</option>
                                </select>
                                {isCustom && (
                                  <span className="px-1.5 py-0.5 rounded-[3px] bg-crimson text-white text-[10px] font-bold uppercase tracking-[0.06em]">
                                    Custom
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1 mt-2">
                                {TENANT_MODULE_META.filter((m) => effectiveFlags[m.key]).map((m) => (
                                  <span
                                    key={m.key}
                                    className="px-1.5 py-0.5 rounded-[3px] bg-linen border border-line text-[10.5px] font-bold text-ink"
                                  >
                                    {m.shortLabel}
                                  </span>
                                ))}
                              </div>
                            </td>

                            <td style={{ verticalAlign: 'top' }}>
                              <span
                                className={`pill ${t.status === 'ACTIVE' ? 'paid' : 'unpaid'}`}
                              >
                                {t.status}
                              </span>
                            </td>

                            <td className="r" style={{ verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  className="mini"
                                  onClick={() => void openModulesModal(t)}
                                >
                                  Modules
                                </button>
                                <button
                                  type="button"
                                  className="mini"
                                  onClick={() => void openResetOwnerModal(t)}
                                >
                                  Reset Owner
                                </button>
                                <button
                                  type="button"
                                  className="mini"
                                  onClick={() => {
                                    setDomainError(null);
                                    setNewHostname('');
                                    setNewIsPrimary(false);
                                    setDomainModalTenantId(t.id);
                                  }}
                                >
                                  Domains ({t.domains.length})
                                </button>
                                {t.status === 'ACTIVE' ? (
                                  <button
                                    type="button"
                                    className="mini"
                                    style={{ color: 'var(--crimson)', borderColor: 'var(--crimson)' }}
                                    disabled={busyId === t.id}
                                    onClick={() => setSuspendTarget(t)}
                                  >
                                    Suspend
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn sm"
                                    disabled={busyId === t.id}
                                    onClick={() =>
                                      void handleUpdateTenant(t.id, { status: 'ACTIVE' })
                                    }
                                  >
                                    Activate
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </main>

      {/* Modal 1: Onboard New Restaurant */}
      {onboardOpen && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Onboard New Restaurant"
        >
          <div className="panel w-full max-w-[540px] max-h-[92vh] overflow-y-auto grid gap-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <h2 className="h3" style={{ marginBottom: 2 }}>
                  Onboard New Restaurant
                </h2>
                <p className="text-[12.5px] text-stone">
                  Creates a dedicated PostgreSQL database, runs migrations, and seeds initial config.
                </p>
              </div>
              <button
                type="button"
                className="mini"
                onClick={() => setOnboardOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            {onboardError && <p className="err">{onboardError}</p>}

            <form onSubmit={(e) => void handleCreateTenant(e)} className="form">
              <div className="grid2">
                <label className="field">
                  <span>Restaurant Name *</span>
                  <input
                    required
                    minLength={2}
                    placeholder="e.g. Sakura Kitchen"
                    value={onboardForm.name}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setOnboardForm((prev) => ({
                        ...prev,
                        name: nextName,
                        slug: slugTouched ? prev.slug : slugifyName(nextName),
                      }));
                    }}
                  />
                </label>

                <label className="field">
                  <span>Tenant Slug *</span>
                  <input
                    required
                    pattern="[a-z0-9][a-z0-9-]{1,40}"
                    placeholder="sakura-kitchen"
                    value={onboardForm.slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setOnboardForm((prev) => ({
                        ...prev,
                        slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                      }));
                    }}
                  />
                </label>
              </div>

              <div className="grid2">
                <label className="field">
                  <span>Primary Hostname (optional)</span>
                  <input
                    placeholder={
                      onboardForm.slug ? `${onboardForm.slug}.localhost` : 'sakura.localhost'
                    }
                    value={onboardForm.domain}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({ ...prev, domain: e.target.value }))
                    }
                  />
                </label>

                <label className="field">
                  <span>SaaS Plan Preset</span>
                  <select
                    value={onboardForm.plan}
                    onChange={(e) => {
                      const nextPlan = e.target.value as PlanTier;
                      setOnboardForm((prev) => ({
                        ...prev,
                        plan: nextPlan,
                      }));
                      setOnboardFlags({ ...PLATFORM_PLAN_PRESETS[nextPlan] });
                    }}
                  >
                    <option value="STARTER">STARTER (KDS + Bookings)</option>
                    <option value="PRO">PRO (+ Online, Hall TV, 360°, Guest Hub)</option>
                    <option value="ENTERPRISE">ENTERPRISE (All modules + Stripe)</option>
                  </select>
                </label>
              </div>

              <ModulePicker
                plan={onboardForm.plan}
                flags={onboardFlags}
                onChange={setOnboardFlags}
              />

              <label className="flex items-center gap-2 text-[13.5px] font-semibold">
                <input
                  type="checkbox"
                  checked={!onboardForm.minimal}
                  onChange={(e) =>
                    setOnboardForm((prev) => ({ ...prev, minimal: !e.target.checked }))
                  }
                />
                Seed starter sample menu &amp; 12 dining tables (recommended for demos)
              </label>

              <div className="p-3 bg-canvas border border-line rounded-[4px] grid gap-2.5">
                <div className="text-[12px] font-bold uppercase tracking-[0.08em] text-stone">
                  Initial Owner Account (Required in production; optional in local dev)
                </div>
                <div className="grid2">
                  <label className="field">
                    <span>Owner Name</span>
                    <input
                      placeholder="Alex Tanaka"
                      value={onboardForm.ownerName}
                      onChange={(e) =>
                        setOnboardForm((prev) => ({ ...prev, ownerName: e.target.value }))
                      }
                    />
                  </label>
                  <label className="field">
                    <span>Owner Email</span>
                    <input
                      type="email"
                      placeholder="owner@sakura.co.uk"
                      value={onboardForm.ownerEmail}
                      onChange={(e) =>
                        setOnboardForm((prev) => ({ ...prev, ownerEmail: e.target.value }))
                      }
                    />
                  </label>
                  <label className="field">
                    <span>Password (min 10 chars)</span>
                    <input
                      type="password"
                      minLength={10}
                      placeholder="••••••••••"
                      value={onboardForm.ownerPassword}
                      onChange={(e) =>
                        setOnboardForm((prev) => ({ ...prev, ownerPassword: e.target.value }))
                      }
                    />
                  </label>
                  <label className="field">
                    <span>POS PIN (4–8 digits)</span>
                    <input
                      pattern="\d{4,8}"
                      placeholder="1111"
                      value={onboardForm.ownerPin}
                      onChange={(e) =>
                        setOnboardForm((prev) => ({ ...prev, ownerPin: e.target.value }))
                      }
                    />
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={onboardBusy}
                  onClick={() => setOnboardOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn" disabled={onboardBusy}>
                  {onboardBusy ? 'Provisioning Postgres DB…' : 'Create Restaurant & Database'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Manage Domains */}
      {domainModalTenant && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Manage Restaurant Domains"
        >
          <div className="panel w-full max-w-[480px] grid gap-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <h2 className="h3" style={{ marginBottom: 2 }}>
                  Domains · {domainModalTenant.name}
                </h2>
                <p className="text-[12.5px] text-stone">
                  Matched via <code>Host</code> / <code>X-Tenant-Host</code> header.
                </p>
              </div>
              <button
                type="button"
                className="mini"
                onClick={() => setDomainModalTenantId(null)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            {domainError && <p className="err">{domainError}</p>}

            <div className="grid gap-2">
              {domainModalTenant.domains.length === 0 ? (
                <p className="text-[13px] text-stone">
                  No domains mapped yet. Add a custom domain or <code>{domainModalTenant.slug}.localhost</code> for local multi-tenant testing.
                </p>
              ) : (
                domainModalTenant.domains.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-[4px] border border-line bg-canvas"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[13px] font-bold text-ink truncate">
                        {d.hostname}
                      </span>
                      {d.isPrimary && <span className="pill paid">Primary</span>}
                    </div>
                    <button
                      type="button"
                      className="mini"
                      disabled={domainBusy}
                      onClick={() => void handleRemoveDomain(domainModalTenant.id, d.id)}
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={(e) => void handleAddDomain(e)} className="grid gap-3 pt-2 border-t border-line">
              <label className="field">
                <span>Add Hostname</span>
                <input
                  required
                  placeholder={`${domainModalTenant.slug}.localhost`}
                  value={newHostname}
                  onChange={(e) => setNewHostname(e.target.value)}
                />
              </label>
              <label className="flex items-center gap-2 text-[13px] font-semibold">
                <input
                  type="checkbox"
                  checked={newIsPrimary}
                  onChange={(e) => setNewIsPrimary(e.target.checked)}
                />
                Set as primary domain
              </label>
              <p className="text-[11.5px] text-stone">
                Local dev note: include any <code>http://*.localhost{portSuffix}</code> origin in{' '}
                <code>backend/.env</code> <code>CORS_ORIGIN</code> to sign in on that subdomain.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setDomainModalTenantId(null)}
                >
                  Done
                </button>
                <button type="submit" className="btn dark" disabled={domainBusy}>
                  {domainBusy ? 'Saving…' : 'Add Domain'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Confirm Suspend */}
      {suspendTarget && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Restaurant Suspension"
        >
          <div className="panel w-full max-w-[440px] grid gap-4">
            <h2 className="h3" style={{ marginBottom: 0 }}>
              Suspend {suspendTarget.name}?
            </h2>
            <p className="text-[13.5px] text-stone">
              Suspending <b>@{suspendTarget.slug}</b> immediately evicts its cached PostgreSQL
              connection pool and blocks all public, POS, KDS, and Guest Hub traffic until
              reactivated. No data is deleted.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn ghost"
                onClick={() => setSuspendTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                disabled={busyId === suspendTarget.id}
                onClick={async () => {
                  const target = suspendTarget;
                  setSuspendTarget(null);
                  await handleUpdateTenant(target.id, { status: 'SUSPENDED' });
                }}
              >
                Confirm Suspend
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal 4: Reset Restaurant Owner Credentials */}
      {resetOwnerTenant && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Reset Restaurant Owner Credentials"
        >
          <div className="panel w-full max-w-[480px] grid gap-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <h2 className="h3" style={{ marginBottom: 2 }}>
                  Reset Owner · {resetOwnerTenant.name}
                </h2>
                <p className="text-[12.5px] text-stone">
                  Recover access when the restaurant owner forgets both password and PIN.
                </p>
              </div>
              <button
                type="button"
                className="mini"
                onClick={() => setResetOwnerTenant(null)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            {resetOwnerError && <p className="err">{resetOwnerError}</p>}

            {resetOwnerDevUrl && (
              <div className="p-3 bg-canvas border border-line rounded-[4px] grid gap-1.5 text-[12.5px]">
                <b className="text-ok">Dev Mode Reset Link (Resend key not configured):</b>
                <a
                  href={resetOwnerDevUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-crimson underline break-all"
                >
                  {resetOwnerDevUrl}
                </a>
              </div>
            )}

            {ownersLoading ? (
              <p className="text-[13.5px] text-stone">Loading owner accounts…</p>
            ) : tenantOwners.length === 0 ? (
              <p className="err">No OWNER account exists in this tenant database.</p>
            ) : (
              <form onSubmit={(e) => void handleResetOwnerSubmit(e)} className="grid gap-3.5">
                <label className="field">
                  <span>Owner Account</span>
                  <select
                    value={resetOwnerId}
                    onChange={(e) => setResetOwnerId(e.target.value)}
                  >
                    {tenantOwners.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} ({o.email}){o.active ? '' : ' [INACTIVE]'}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex border border-line rounded-[4px] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setResetOwnerMode('SET_DIRECT');
                      setResetOwnerError(null);
                    }}
                    className={`flex-1 h-[38px] text-[13px] font-semibold border-r border-line ${
                      resetOwnerMode === 'SET_DIRECT' ? 'bg-ink text-white' : 'bg-white text-stone'
                    }`}
                  >
                    Set Password / PIN Directly
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetOwnerMode('SEND_LINK');
                      setResetOwnerError(null);
                    }}
                    className={`flex-1 h-[38px] text-[13px] font-semibold ${
                      resetOwnerMode === 'SEND_LINK' ? 'bg-ink text-white' : 'bg-white text-stone'
                    }`}
                  >
                    Send 15-min Reset Email
                  </button>
                </div>

                {resetOwnerMode === 'SET_DIRECT' ? (
                  <div className="grid gap-3">
                    <label className="field">
                      <span>New Password (optional, min 8 chars)</span>
                      <input
                        type="password"
                        minLength={8}
                        placeholder="Leave blank to keep existing password"
                        value={resetOwnerPassword}
                        onChange={(e) => setResetOwnerPassword(e.target.value)}
                      />
                    </label>

                    <label className="field">
                      <span>New PIN (optional, 4–8 digits)</span>
                      <div className="flex gap-2">
                        <input
                          pattern="\d{4,8}"
                          inputMode="numeric"
                          placeholder="Leave blank to keep existing PIN"
                          value={resetOwnerPin}
                          onChange={(e) =>
                            setResetOwnerPin(e.target.value.replace(/\D/g, '').slice(0, 8))
                          }
                        />
                        <button
                          type="button"
                          className="mini shrink-0"
                          onClick={() =>
                            setResetOwnerPin(String(Math.floor(1000 + Math.random() * 9000)))
                          }
                        >
                          Random
                        </button>
                      </div>
                    </label>
                  </div>
                ) : (
                  <p className="text-[13px] text-stone">
                    Generates a single-use 15-minute reset link and emails it to the selected
                    owner address via Resend (or shows it here in dev mode).
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-line">
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={resetOwnerBusy}
                    onClick={() => setResetOwnerTenant(null)}
                  >
                    Close
                  </button>
                  <button type="submit" className="btn" disabled={resetOwnerBusy}>
                    {resetOwnerBusy
                      ? 'Working…'
                      : resetOwnerMode === 'SET_DIRECT'
                        ? 'Save Owner Credentials'
                        : 'Send Reset Link'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal 5: Edit Restaurant Modules */}
      {modulesModalTenant && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Restaurant Modules"
        >
          <div className="panel w-full max-w-[660px] max-h-[92vh] overflow-y-auto grid gap-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <h2 className="h3" style={{ marginBottom: 2 }}>
                  Modules &amp; Pages · {modulesModalTenant.name}
                </h2>
                <p className="text-[12.5px] text-stone">
                  Tick only the website pages and operational tools this restaurant uses.
                </p>
              </div>
              <button
                type="button"
                className="mini"
                onClick={() => setModulesModalTenant(null)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            {modulesError && <p className="err">{modulesError}</p>}

            {modulesLoading ? (
              <p className="text-[13.5px] text-stone">Loading active modules…</p>
            ) : (
              <form onSubmit={(e) => void handleSaveModules(e)} className="grid gap-4">
                <ModulePicker
                  plan={modulesModalTenant.plan}
                  flags={modulesForm}
                  onChange={setModulesForm}
                />

                <div className="flex justify-end gap-2 pt-2 border-t border-line">
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={modulesBusy}
                    onClick={() => setModulesModalTenant(null)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn" disabled={modulesBusy}>
                    {modulesBusy ? 'Saving modules…' : 'Save Modules'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
