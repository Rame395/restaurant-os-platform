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

const PUBLIC_MOD_TOTAL = TENANT_MODULE_META.filter((m) => m.group === 'PUBLIC').length;
const OPS_MOD_TOTAL = TENANT_MODULE_META.filter((m) => m.group === 'OPERATIONS').length;

function getMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'RS';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0]!}${words[1]![0]!}`.toUpperCase();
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
  const enabledCount = TENANT_MODULE_META.filter((m) => flags[m.key]).length;

  return (
    <div className="p-4 bg-canvas border border-line rounded-[6px] grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-ink num">
          Modules &amp; pages · {enabledCount} / {TENANT_MODULE_META.length} active
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="mini"
            onClick={() => onChange({ ...PLATFORM_PLAN_PRESETS[plan] })}
          >
            Reset to {plan[0] + plan.slice(1).toLowerCase()}
          </button>
          <button type="button" className="mini" onClick={toggleAll}>
            {allEnabled ? 'Clear all' : 'Select all'}
          </button>
        </div>
      </div>

      <div>
        <div className="text-[12px] font-medium text-stone mb-2">
          Public website &amp; guest pages
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {publicMods.map((m) => {
            const on = flags[m.key];
            return (
              <label
                key={m.key}
                className={`flex items-start gap-2.5 p-3 rounded-[6px] border cursor-pointer select-none transition-colors ${
                  on
                    ? 'bg-white border-ink text-ink'
                    : 'bg-canvas border-line text-stone hover:border-ink/50'
                }`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggleOne(m.key)}
                  className="w-4 h-4 mt-0.5 accent-crimson shrink-0"
                />
                <span className="grid gap-0.5 min-w-0">
                  <span className="text-[13px] font-semibold leading-snug text-ink">
                    {m.label}
                  </span>
                  <span className="text-[11.5px] leading-snug text-stone">
                    {m.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      <div>
        <div className="text-[12px] font-medium text-stone mb-2">
          Staff &amp; operations
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {opsMods.map((m) => {
            const on = flags[m.key];
            return (
              <label
                key={m.key}
                className={`flex items-start gap-2.5 p-3 rounded-[6px] border cursor-pointer select-none transition-colors ${
                  on
                    ? 'bg-white border-ink text-ink'
                    : 'bg-canvas border-line text-stone hover:border-ink/50'
                }`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggleOne(m.key)}
                  className="w-4 h-4 mt-0.5 accent-crimson shrink-0"
                />
                <span className="grid gap-0.5 min-w-0">
                  <span className="text-[13px] font-semibold leading-snug text-ink">
                    {m.label}
                  </span>
                  <span className="text-[11.5px] leading-snug text-stone">
                    {m.description}
                  </span>
                </span>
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

  const handleQuickMapLocalDomain = async (tenant: PlatformTenantRow) => {
    const hostname = `${tenant.slug}.localhost`;
    setBusyId(tenant.id);
    setError(null);
    setFlash(null);
    try {
      await apiFetch<PlatformTenantRow>(`/api/v1/platform/tenants/${tenant.id}/domains`, {
        method: 'POST',
        body: { hostname, isPrimary: true },
      });
      setFlash(`Mapped ${hostname} to ${tenant.name}`);
      await loadTenants();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : `Could not map ${hostname}`);
    } finally {
      setBusyId(null);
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
      {/* Top control bar */}
      <header className="staffbar">
        <BrandLogo className="w-8 h-8 shrink-0" inverted />
        <b className="whitespace-nowrap font-semibold text-[15px]">Platform Console</b>
        <span className="hidden md:inline-flex items-center gap-1.5 text-[12px] text-[#D9D3C8] pl-1">
          <span
            className="w-2 h-2 rounded-full"
            style={{ background: data?.metrics.realtime.redisConnected ? '#4ADE80' : '#9E978E' }}
          />
          {data?.metrics.realtime.redisConnected ? 'Redis bus' : 'Single-node'}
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
            <span>+ Onboard restaurant</span>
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
          <div className="p-3.5 border border-ok bg-white text-ok rounded-[6px] font-medium text-[13.5px] flex items-center justify-between gap-2">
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
          <div className="p-3.5 border border-crimson bg-white text-crimson rounded-[6px] font-medium text-[13.5px] flex items-center justify-between gap-2">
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
            {/* Unified Metrics Strip */}
            <div className="bg-white border border-line rounded-[6px] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-line">
              <div className="p-5 grid gap-1">
                <span className="text-[12px] font-medium text-stone">Restaurants</span>
                <div className="font-serif text-[26px] font-semibold leading-tight text-ink num">
                  {tenantSummary.active}{' '}
                  <span className="text-[14px] font-sans font-normal text-stone">
                    of {data.tenants.length} active
                  </span>
                </div>
                <span
                  className={`text-[12px] font-medium ${
                    tenantSummary.suspended > 0 ? 'text-crimson' : 'text-ok'
                  }`}
                >
                  {tenantSummary.suspended > 0
                    ? `${tenantSummary.suspended} suspended`
                    : 'All operating normally'}
                </span>
              </div>

              <div className="p-5 grid gap-1">
                <span className="text-[12px] font-medium text-stone">Plan mix</span>
                <div className="font-serif text-[26px] font-semibold leading-tight text-ink num">
                  {tenantSummary.pro} Pro · {tenantSummary.enterprise} Ent
                </div>
                <span className="text-[12px] text-stone num">
                  {tenantSummary.starter} Starter plan
                </span>
              </div>

              <div className="p-5 grid gap-1">
                <span className="text-[12px] font-medium text-stone">Database pool</span>
                <div className="font-serif text-[26px] font-semibold leading-tight text-ink num">
                  {data.metrics.pool.size}
                </div>
                <span className="text-[12px] text-stone">Dedicated Postgres clients cached</span>
              </div>

              <div className="p-5 grid gap-1">
                <span className="text-[12px] font-medium text-stone">Realtime &amp; API</span>
                <div className="font-serif text-[26px] font-semibold leading-tight text-ink num">
                  {data.metrics.realtime.activeSubscribers} SSE · {data.metrics.http.totalRequests}{' '}
                  <span className="text-[14px] font-sans font-normal text-stone">req</span>
                </div>
                <span
                  className={`text-[12px] font-medium num ${
                    data.metrics.http.totalErrors5xx > 0 ? 'text-crimson' : 'text-ok'
                  }`}
                >
                  Up {formatUptime(data.metrics.http.uptimeSec)} ·{' '}
                  {data.metrics.http.totalErrors5xx} server 5xx errors
                </span>
              </div>
            </div>

            {/* Directory Header & Filters */}
            <div className="grid gap-4 pt-1">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <div className="flex items-baseline gap-2.5">
                    <h1 className="h3" style={{ marginBottom: 0 }}>
                      Registered restaurants
                    </h1>
                    <span className="text-[13px] font-mono text-stone num">
                      {filteredTenants.length}
                    </span>
                  </div>
                  <p className="text-[13px] text-stone mt-1">
                    Each restaurant runs on an isolated PostgreSQL database and routes by hostname
                    or slug
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className="inp"
                    style={{ width: 210, height: 36, fontSize: 13.5 }}
                    type="search"
                    placeholder="Search name, slug, domain"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    aria-label="Search tenants"
                  />
                  <div className="seg sm" style={{ width: 'auto' }}>
                    {(['ALL', 'ACTIVE', 'SUSPENDED'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={statusFilter === st ? 'active' : ''}
                        style={{ height: 36, padding: '0 12px', fontSize: 12.5 }}
                        onClick={() => setStatusFilter(st)}
                      >
                        {st === 'ALL' ? 'All' : st === 'ACTIVE' ? 'Active' : 'Suspended'}
                      </button>
                    ))}
                  </div>
                  <select
                    className="inp"
                    style={{ width: 124, height: 36, fontSize: 13 }}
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

              {/* Clean Tenant Card Stack */}
              {filteredTenants.length === 0 ? (
                <div className="bg-white border border-line rounded-[6px] p-10 text-center text-[14px] text-stone">
                  No restaurants match your current filters.
                </div>
              ) : (
                <div className="grid gap-3">
                  {filteredTenants.map((t) => {
                    const effectiveFlags =
                      t.featureFlags ??
                      data.planFeaturePresets?.[t.plan] ??
                      PLATFORM_PLAN_PRESETS[t.plan];
                    const isCustom = hasCustomModules(effectiveFlags, t.plan);
                    const launchOrigin = buildTenantOrigin(t);
                    const enabledTotal = TENANT_MODULE_META.filter(
                      (m) => effectiveFlags[m.key],
                    ).length;
                    const enabledPublic = TENANT_MODULE_META.filter(
                      (m) => m.group === 'PUBLIC' && effectiveFlags[m.key],
                    ).length;
                    const enabledOps = TENANT_MODULE_META.filter(
                      (m) => m.group === 'OPERATIONS' && effectiveFlags[m.key],
                    ).length;
                    const pct = Math.round((enabledTotal / TENANT_MODULE_META.length) * 100);
                    const primaryDomain =
                      t.domains.find((d) => d.isPrimary)?.hostname ??
                      t.domains[0]?.hostname ??
                      null;
                    const extraDomainsCount = Math.max(0, t.domains.length - 1);

                    const publicQuickLinks: Array<readonly [string, string]> = [
                      ...(effectiveFlags.publicSite ? ([['Site', '/']] as const) : []),
                      ['Menu', '/menu'],
                      ...(effectiveFlags.reservations
                        ? ([['Bookings', '/reservations']] as const)
                        : []),
                      ...(effectiveFlags.guestHub ? ([['Hub', '/hub']] as const) : []),
                    ];
                    const staffQuickLinks: Array<readonly [string, string]> = [
                      ['POS', '/pos'],
                      ...(effectiveFlags.waiterPad ? ([['Waiter', '/waiter']] as const) : []),
                      ...(effectiveFlags.kds ? ([['Kitchen', '/kitchen']] as const) : []),
                      ['Floor', '/floor'],
                      ...(effectiveFlags.printStation
                        ? ([['Print', '/print-station']] as const)
                        : []),
                      ['Sales', '/sales'],
                      ['Admin', '/admin'],
                    ];

                    return (
                      <article
                        key={t.id}
                        className="bg-white border border-line rounded-[6px] overflow-hidden"
                      >
                        {/* Top Row: Identity · Module Summary · Single-Line Controls */}
                        <div className="px-5 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                          {/* Identity */}
                          <div className="flex items-start gap-3.5 min-w-0 xl:w-[28%] shrink-0">
                            <div
                              className="w-10 h-10 rounded-[6px] bg-canvas border border-line flex items-center justify-center font-serif font-bold text-[14px] text-ink shrink-0"
                              title={t.id}
                            >
                              {getMonogram(t.name)}
                            </div>
                            <div className="min-w-0 grid gap-0.5">
                              <div className="flex items-center gap-2.5 flex-wrap">
                                <h2 className="text-[16px] font-semibold text-ink truncate">
                                  {t.name}
                                </h2>
                                <span
                                  className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${
                                    t.status === 'ACTIVE' ? 'text-ok' : 'text-res'
                                  }`}
                                >
                                  <span
                                    className="w-2 h-2 rounded-full"
                                    style={{
                                      background:
                                        t.status === 'ACTIVE' ? 'var(--ok)' : 'var(--res)',
                                    }}
                                  />
                                  {t.status === 'ACTIVE' ? 'Active' : 'Suspended'}
                                </span>
                              </div>
                              <div className="text-[12.5px] text-stone flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-crimson">@{t.slug}</span>
                                <span>·</span>
                                <span className="num">
                                  Added{' '}
                                  {new Date(t.createdAt).toLocaleDateString('en-GB', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric',
                                  })}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Compact Module Coverage Meter */}
                          <button
                            type="button"
                            onClick={() => void openModulesModal(t)}
                            className="text-left grid gap-1.5 xl:w-[20%] shrink-0 group"
                            title="Click to customize website pages & staff modules"
                          >
                            <div className="flex items-center justify-between gap-2 text-[12.5px]">
                              <span className="font-medium text-ink group-hover:text-crimson transition-colors num">
                                {enabledTotal} of {TENANT_MODULE_META.length} modules
                              </span>
                              {isCustom && (
                                <span className="px-1.5 py-0.5 rounded-[3px] bg-canvas border border-crimson text-crimson text-[10.5px] font-semibold">
                                  Custom
                                </span>
                              )}
                            </div>
                            <div className="h-[5px] w-full bg-linen rounded-[3px] overflow-hidden">
                              <div
                                className="h-full bg-ink transition-[width] duration-200"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="text-[11.5px] text-stone num">
                              Site {enabledPublic}/{PUBLIC_MOD_TOTAL} · Staff {enabledOps}/
                              {OPS_MOD_TOTAL}
                            </div>
                          </button>

                          {/* Action Controls */}
                          <div className="flex flex-wrap xl:flex-nowrap items-center gap-1.5 xl:justify-end shrink-0">
                            <select
                              className="inp"
                              aria-label={`Plan for ${t.slug}`}
                              disabled={busyId === t.id}
                              value={t.plan}
                              style={{ height: 34, width: 112, fontSize: 13 }}
                              onChange={(e) =>
                                void handleUpdateTenant(t.id, {
                                  plan: e.target.value as PlanTier,
                                })
                              }
                            >
                              <option value="STARTER">Starter</option>
                              <option value="PRO">Pro</option>
                              <option value="ENTERPRISE">Enterprise</option>
                            </select>

                            <button
                              type="button"
                              className="h-[34px] px-2.5 rounded-[4px] border border-line bg-white hover:border-ink text-[12.5px] font-medium text-ink transition-colors whitespace-nowrap"
                              onClick={() => void openModulesModal(t)}
                            >
                              Modules
                            </button>

                            <button
                              type="button"
                              className="h-[34px] px-2.5 rounded-[4px] border border-line bg-white hover:border-ink text-[12.5px] font-medium text-ink transition-colors num whitespace-nowrap"
                              onClick={() => {
                                setDomainError(null);
                                setNewHostname('');
                                setNewIsPrimary(false);
                                setDomainModalTenantId(t.id);
                              }}
                            >
                              Domains ({t.domains.length})
                            </button>

                            <button
                              type="button"
                              className="h-[34px] px-2.5 rounded-[4px] border border-line bg-white hover:border-ink text-[12.5px] font-medium text-ink transition-colors whitespace-nowrap"
                              onClick={() => void openResetOwnerModal(t)}
                            >
                              Reset owner
                            </button>

                            {t.status === 'ACTIVE' ? (
                              <button
                                type="button"
                                className="h-[34px] px-2.5 rounded-[4px] border border-crimson/50 bg-white hover:border-crimson text-[12.5px] font-medium text-crimson transition-colors whitespace-nowrap"
                                disabled={busyId === t.id}
                                onClick={() => setSuspendTarget(t)}
                              >
                                Suspend
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="h-[34px] px-3 rounded-[4px] bg-crimson hover:bg-crimson-d text-white text-[12.5px] font-medium transition-colors whitespace-nowrap"
                                disabled={busyId === t.id}
                                onClick={() =>
                                  void handleUpdateTenant(t.id, { status: 'ACTIVE' })
                                }
                              >
                                Activate
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Bottom Bar: Domain Routing + Grouped Public & Staff Quick Links */}
                        <div className="px-5 py-3 bg-canvas border-t border-line flex flex-col gap-2.5 text-[12.5px]">
                          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                            {primaryDomain ? (
                              <>
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ background: 'var(--ok)' }}
                                />
                                <span className="font-mono text-ink truncate">
                                  {primaryDomain}
                                </span>
                                {extraDomainsCount > 0 && (
                                  <span className="text-stone num">
                                    +{extraDomainsCount} more
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                <span className="text-stone">No domain mapped</span>
                                <button
                                  type="button"
                                  disabled={busyId === t.id}
                                  className="px-2.5 py-0.5 rounded-[4px] border border-crimson/50 bg-white hover:border-crimson text-[12px] font-medium text-crimson transition-colors disabled:opacity-50"
                                  onClick={() => void handleQuickMapLocalDomain(t)}
                                >
                                  Map {t.slug}.localhost
                                </button>
                                <button
                                  type="button"
                                  className="text-stone hover:text-ink font-medium underline"
                                  onClick={() => {
                                    setDomainError(null);
                                    setNewHostname('');
                                    setNewIsPrimary(false);
                                    setDomainModalTenantId(t.id);
                                  }}
                                >
                                  Custom domain…
                                </button>
                              </>
                            )}
                          </div>

                          {launchOrigin && (
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-line/70">
                              {publicQuickLinks.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[11px] font-medium text-stone mr-1">
                                    Public
                                  </span>
                                  {publicQuickLinks.map(([label, path]) => (
                                    <a
                                      key={path}
                                      href={`${launchOrigin}${path}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="px-2.5 py-1 rounded-[4px] bg-white border border-line hover:border-ink text-[12px] font-medium text-ink transition-colors whitespace-nowrap"
                                    >
                                      {label} ↗
                                    </a>
                                  ))}
                                </div>
                              )}
                              {publicQuickLinks.length > 0 && (
                                <span
                                  className="hidden sm:inline-block w-px h-4 bg-line"
                                  aria-hidden="true"
                                />
                              )}
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-medium text-stone mr-1">
                                  Staff
                                </span>
                                {staffQuickLinks.map(([label, path]) => (
                                  <a
                                    key={path}
                                    href={`${launchOrigin}${path}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2.5 py-1 rounded-[4px] bg-white border border-line hover:border-ink text-[12px] font-medium text-ink transition-colors whitespace-nowrap"
                                  >
                                    {label} ↗
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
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
          <div className="w-full max-w-[780px] max-h-[90vh] bg-white border border-line rounded-[8px] flex flex-col overflow-hidden">
            {/* Sticky Header */}
            <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-4 shrink-0 bg-white">
              <div>
                <h2 className="font-serif text-[20px] font-semibold text-ink">
                  Onboard a restaurant
                </h2>
                <p className="text-[13px] text-stone mt-0.5">
                  Provisions an isolated PostgreSQL database, runs migrations, and seeds initial
                  config
                </p>
              </div>
              <button
                type="button"
                className="w-8 h-8 rounded-[4px] border border-line bg-white hover:border-ink text-stone hover:text-ink flex items-center justify-center text-[16px] shrink-0 transition-colors"
                onClick={() => setOnboardOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            {/* Scrollable Body */}
            <form
              id="onboard-tenant-form"
              onSubmit={(e) => void handleCreateTenant(e)}
              className="flex-1 overflow-y-auto px-6 py-5 grid gap-6"
            >
              {onboardError && <p className="err">{onboardError}</p>}

              {/* Restaurant Identity */}
              <div className="grid gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="field">
                    <span>Restaurant name *</span>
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
                    <span>Tenant slug *</span>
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

                <label className="field">
                  <span>Primary hostname (optional)</span>
                  <input
                    placeholder={
                      onboardForm.slug
                        ? `${onboardForm.slug}.localhost or order.sakura.co.uk`
                        : 'sakura-kitchen.localhost'
                    }
                    value={onboardForm.domain}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({ ...prev, domain: e.target.value }))
                    }
                  />
                </label>
              </div>

              {/* Plan Preset Cards */}
              <div className="grid gap-2">
                <span className="text-[13px] font-semibold text-ink">SaaS plan preset</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        tier: 'STARTER' as PlanTier,
                        title: 'Starter',
                        desc: 'POS, KDS, bookings & core website',
                      },
                      {
                        tier: 'PRO' as PlanTier,
                        title: 'Pro',
                        desc: 'Online ordering, 360° floor, TV & guest hub',
                      },
                      {
                        tier: 'ENTERPRISE' as PlanTier,
                        title: 'Enterprise',
                        desc: 'Full platform including Stripe pay',
                      },
                    ] as const
                  ).map((item) => {
                    const selected = onboardForm.plan === item.tier;
                    const count = TENANT_MODULE_META.filter(
                      (m) => PLATFORM_PLAN_PRESETS[item.tier][m.key],
                    ).length;
                    return (
                      <button
                        key={item.tier}
                        type="button"
                        onClick={() => {
                          setOnboardForm((prev) => ({ ...prev, plan: item.tier }));
                          setOnboardFlags({ ...PLATFORM_PLAN_PRESETS[item.tier] });
                        }}
                        className={`text-left p-3.5 rounded-[6px] border grid gap-1 transition-colors ${
                          selected
                            ? 'bg-canvas border-ink text-ink'
                            : 'bg-white border-line text-stone hover:border-ink/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[14px] font-semibold text-ink">
                            {item.title}
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-stone num">
                            {selected && (
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ background: 'var(--crimson)' }}
                              />
                            )}
                            {count} modules
                          </span>
                        </div>
                        <span className="text-[12px] leading-snug text-stone">{item.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <ModulePicker
                plan={onboardForm.plan}
                flags={onboardFlags}
                onChange={setOnboardFlags}
              />

              {/* Starter Data & Owner Account */}
              <div className="grid gap-4">
                <label className="p-3.5 rounded-[6px] border border-line bg-canvas flex items-start gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={!onboardForm.minimal}
                    onChange={(e) =>
                      setOnboardForm((prev) => ({ ...prev, minimal: !e.target.checked }))
                    }
                    className="w-4 h-4 mt-0.5 accent-crimson shrink-0"
                  />
                  <span className="grid gap-0.5">
                    <span className="text-[13.5px] font-semibold text-ink">
                      Seed starter sample menu &amp; 12 dining tables
                    </span>
                    <span className="text-[12px] text-stone">
                      Recommended for new setups and demos so the menu and floor plan are ready
                      immediately
                    </span>
                  </span>
                </label>

                <div className="p-4 rounded-[6px] border border-line bg-white grid gap-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-ink">
                      Initial owner account
                    </span>
                    <span className="text-[12px] text-stone">
                      Optional in local dev · Required in production
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <label className="field">
                      <span>Owner name</span>
                      <input
                        placeholder="Alex Tanaka"
                        value={onboardForm.ownerName}
                        onChange={(e) =>
                          setOnboardForm((prev) => ({ ...prev, ownerName: e.target.value }))
                        }
                      />
                    </label>
                    <label className="field">
                      <span>Owner email</span>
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
                          setOnboardForm((prev) => ({
                            ...prev,
                            ownerPassword: e.target.value,
                          }))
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
              </div>
            </form>

            {/* Sticky Footer */}
            <div className="px-6 py-3.5 bg-canvas border-t border-line flex flex-wrap items-center justify-between gap-3 shrink-0">
              <span className="text-[12.5px] text-stone num">
                {onboardForm.plan[0] + onboardForm.plan.slice(1).toLowerCase()} preset ·{' '}
                {TENANT_MODULE_META.filter((m) => onboardFlags[m.key]).length}/
                {TENANT_MODULE_META.length} modules
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={onboardBusy}
                  onClick={() => setOnboardOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="onboard-tenant-form"
                  className="btn sm"
                  disabled={onboardBusy}
                >
                  {onboardBusy ? 'Provisioning Postgres DB…' : 'Create restaurant'}
                </button>
              </div>
            </div>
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
          <div className="w-full max-w-[760px] max-h-[90vh] bg-white border border-line rounded-[8px] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-4 shrink-0 bg-white">
              <div>
                <h2 className="font-serif text-[20px] font-semibold text-ink">
                  Modules &amp; pages · {modulesModalTenant.name}
                </h2>
                <p className="text-[13px] text-stone mt-0.5">
                  Enable only the website pages and operational tools this restaurant uses
                </p>
              </div>
              <button
                type="button"
                className="w-8 h-8 rounded-[4px] border border-line bg-white hover:border-ink text-stone hover:text-ink flex items-center justify-center text-[16px] shrink-0 transition-colors"
                onClick={() => setModulesModalTenant(null)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 grid gap-4">
              {modulesError && <p className="err">{modulesError}</p>}

              {modulesLoading ? (
                <p className="text-[13.5px] text-stone">Loading active modules…</p>
              ) : (
                <form
                  id="edit-modules-form"
                  onSubmit={(e) => void handleSaveModules(e)}
                  className="grid gap-4"
                >
                  <ModulePicker
                    plan={modulesModalTenant.plan}
                    flags={modulesForm}
                    onChange={setModulesForm}
                  />
                </form>
              )}
            </div>

            <div className="px-6 py-3.5 bg-canvas border-t border-line flex flex-wrap items-center justify-between gap-3 shrink-0">
              <span className="text-[12.5px] text-stone num">
                {TENANT_MODULE_META.filter((m) => modulesForm[m.key]).length} of{' '}
                {TENANT_MODULE_META.length} modules enabled
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={modulesBusy}
                  onClick={() => setModulesModalTenant(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="edit-modules-form"
                  className="btn sm"
                  disabled={modulesBusy || modulesLoading}
                >
                  {modulesBusy ? 'Saving…' : 'Save modules'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
