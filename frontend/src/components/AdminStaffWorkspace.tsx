'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ALL_STAFF_PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  type AdminStaffListResponse,
  type AdminStaffView,
  type StaffPermission,
  type StaffRole,
} from '@shabankyo/shared';
import { apiFetch } from '@/lib/api-client';

interface AdminStaffWorkspaceProps {
  staffData: AdminStaffListResponse;
  onReload: () => Promise<void>;
  onFlash: (msg: string) => void;
  onFail: (err: unknown) => void;
}

type StaffFilterMode = 'all' | 'active' | 'admin' | 'floor';

const ROLE_PRESETS: ReadonlyArray<{
  role: StaffRole;
  label: string;
  summary: string;
}> = [
  { role: 'WAITER', label: 'Waiter', summary: 'Table orders & food runner' },
  { role: 'KITCHEN', label: 'Kitchen / Chef', summary: 'Kitchen screen & tickets' },
  { role: 'CASHIER', label: 'Cashier', summary: 'Counter till & daily sales' },
  { role: 'MANAGER', label: 'Manager', summary: 'Full service & back-office' },
  { role: 'OWNER', label: 'Owner', summary: 'Unrestricted owner access' },
];

const OPS_ITEMS: ReadonlyArray<{
  key: StaffPermission;
  label: string;
  description: string;
}> = [
  {
    key: 'POS_TILL',
    label: 'Counter Till (POS)',
    description: 'Take counter orders & accept payments',
  },
  {
    key: 'WAITER_PAD',
    label: 'Waiter Handheld',
    description: 'Take table orders & mark food served',
  },
  {
    key: 'KITCHEN_KDS',
    label: 'Kitchen Screen',
    description: 'View incoming orders & mark dishes ready',
  },
  {
    key: 'PRINT_STATION',
    label: 'Printer Queue',
    description: 'Manage & reprint kitchen paper tickets',
  },
  {
    key: 'FLOOR_BOOKINGS',
    label: 'Floor & Bookings',
    description: 'Seat walk-ins, bookings & waitlist',
  },
  {
    key: 'SALES_XREAD',
    label: 'Daily Sales',
    description: 'View today’s till totals & receipts',
  },
];

const ADMIN_ITEMS: ReadonlyArray<{
  key: StaffPermission;
  label: string;
  description: string;
}> = [
  {
    key: 'ADMIN_MENU',
    label: 'Menu & Sold-Out (86)',
    description: 'Add dishes, prices, combos & sold-out',
  },
  {
    key: 'ADMIN_TABLES_HOURS',
    label: 'Tables & Hours',
    description: 'Edit floor plan, tables & opening times',
  },
  {
    key: 'ADMIN_PROMOS_OFFERS',
    label: 'Promos & Deals',
    description: 'Create discount codes & offers',
  },
  {
    key: 'ADMIN_REPORTS_FEEDBACK',
    label: 'Reports & Reviews',
    description: 'Revenue reports, feedback & audit log',
  },
  {
    key: 'ADMIN_STAFF',
    label: 'Staff & PINs',
    description: 'Add staff, reset PINs & change access',
  },
  {
    key: 'ADMIN_SETTINGS',
    label: 'Website & Settings',
    description: 'Website design, QR stands & printers',
  },
];

const OPS_MAP = new Map(OPS_ITEMS.map((item) => [item.key, item]));
const ADMIN_MAP = new Map(ADMIN_ITEMS.map((item) => [item.key, item]));
const ADMIN_KEYS = ADMIN_ITEMS.map((item) => item.key);

function generateRandomPin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]!.charAt(0)}${parts[parts.length - 1]!.charAt(0)}`.toUpperCase();
}

function formatRoleName(role: StaffRole): string {
  return ROLE_PRESETS.find((r) => r.role === role)?.label ?? role;
}

function matchesRoleDefaults(role: StaffRole, perms: readonly StaffPermission[]): boolean {
  if (role === 'OWNER') return true;
  const def = ROLE_DEFAULT_PERMISSIONS[role];
  const left = [...new Set(perms)].sort();
  const right = [...new Set(def)].sort();
  if (left.length !== right.length) return false;
  return left.every((val, i) => val === right[i]);
}

interface DrawerFormState {
  mode: 'create' | 'edit';
  staffId: string | null;
  name: string;
  email: string;
  role: StaffRole;
  active: boolean;
  password: string;
  pin: string;
  permissions: StaffPermission[];
  hasCustomPermissions: boolean;
}

function createEmptyForm(): DrawerFormState {
  return {
    mode: 'create',
    staffId: null,
    name: '',
    email: '',
    role: 'WAITER',
    active: true,
    password: '',
    pin: '',
    permissions: [...ROLE_DEFAULT_PERMISSIONS.WAITER],
    hasCustomPermissions: false,
  };
}

export function AdminStaffWorkspace({
  staffData,
  onReload,
  onFlash,
  onFail,
}: AdminStaffWorkspaceProps) {
  const [filterMode, setFilterMode] = useState<StaffFilterMode>('all');
  const [searchQ, setSearchQ] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | StaffRole>('ALL');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [form, setForm] = useState<DrawerFormState>(createEmptyForm);
  const [showPassword, setShowPassword] = useState(false);
  const [customAdminOpen, setCustomAdminOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, saving]);

  const stats = useMemo(() => {
    let active = 0;
    let withAdmin = 0;
    let floorOnly = 0;
    for (const s of staffData.staff) {
      if (s.active) active += 1;
      const effective = s.role === 'OWNER' ? ALL_STAFF_PERMISSIONS : s.permissions;
      const hasAdmin = s.role === 'OWNER' || effective.some((p) => p.startsWith('ADMIN_'));
      if (hasAdmin) withAdmin += 1;
      else floorOnly += 1;
    }
    return {
      total: staffData.staff.length,
      active,
      withAdmin,
      floorOnly,
    };
  }, [staffData.staff]);

  const visibleStaff = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return staffData.staff.filter((s) => {
      const effective = s.role === 'OWNER' ? ALL_STAFF_PERMISSIONS : s.permissions;
      const hasAdmin = s.role === 'OWNER' || effective.some((p) => p.startsWith('ADMIN_'));
      if (filterMode === 'active' && !s.active) return false;
      if (filterMode === 'admin' && !hasAdmin) return false;
      if (filterMode === 'floor' && hasAdmin) return false;
      if (roleFilter !== 'ALL' && s.role !== roleFilter) return false;
      if (q) {
        const hit =
          s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [staffData.staff, filterMode, roleFilter, searchQ]);

  const openCreateDrawer = () => {
    setForm(createEmptyForm());
    setShowPassword(false);
    setCustomAdminOpen(false);
    setDrawerOpen(true);
  };

  const openEditDrawer = (s: AdminStaffView) => {
    const effective = s.role === 'OWNER' ? [...ALL_STAFF_PERMISSIONS] : [...s.permissions];
    const adminCount = effective.filter((p) => p.startsWith('ADMIN_')).length;
    setForm({
      mode: 'edit',
      staffId: s.id,
      name: s.name,
      email: s.email,
      role: s.role,
      active: s.active,
      password: '',
      pin: '',
      permissions: effective,
      hasCustomPermissions: s.hasCustomPermissions,
    });
    setShowPassword(false);
    setCustomAdminOpen(adminCount > 0 && adminCount < ADMIN_KEYS.length);
    setDrawerOpen(true);
  };

  const isOwner = form.role === 'OWNER';
  const effectivePerms = isOwner ? [...ALL_STAFF_PERMISSIONS] : form.permissions;
  const opsSelected = effectivePerms.filter((p) => !p.startsWith('ADMIN_'));
  const adminSelected = effectivePerms.filter((p) => p.startsWith('ADMIN_'));

  const adminMode: 'none' | 'some' | 'all' = isOwner
    ? 'all'
    : customAdminOpen || (adminSelected.length > 0 && adminSelected.length < ADMIN_KEYS.length)
      ? 'some'
      : adminSelected.length === ADMIN_KEYS.length
        ? 'all'
        : 'none';

  const applyPermissions = (nextRole: StaffRole, nextPerms: StaffPermission[]) => {
    const isCustom = !matchesRoleDefaults(nextRole, nextPerms);
    setForm((f) => ({
      ...f,
      role: nextRole,
      permissions: nextPerms,
      hasCustomPermissions: isCustom,
    }));
  };

  const handleSelectRole = (nextRole: StaffRole) => {
    setCustomAdminOpen(false);
    setForm((f) => ({
      ...f,
      role: nextRole,
      permissions: [...ROLE_DEFAULT_PERMISSIONS[nextRole]],
      hasCustomPermissions: false,
    }));
  };

  const handleSelectAdminMode = (mode: 'none' | 'some' | 'all') => {
    if (isOwner) return;
    if (mode === 'none') {
      setCustomAdminOpen(false);
      applyPermissions(form.role, opsSelected);
    } else if (mode === 'some') {
      setCustomAdminOpen(true);
    } else {
      setCustomAdminOpen(false);
      applyPermissions(form.role, [...opsSelected, ...ADMIN_KEYS]);
    }
  };

  const handleTogglePerm = (key: StaffPermission) => {
    if (isOwner) return;
    const exists = effectivePerms.includes(key);
    const next = exists
      ? effectivePerms.filter((p) => p !== key)
      : [...effectivePerms, key];
    applyPermissions(form.role, next);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (form.mode === 'create') {
        await apiFetch('/api/v1/admin/staff', {
          method: 'POST',
          body: {
            name: form.name.trim(),
            email: form.email.trim(),
            role: form.role,
            password: form.password,
            pin: form.pin,
            permissions: form.permissions,
            hasCustomPermissions: form.hasCustomPermissions,
            active: true,
          },
        });
        onFlash(`Added staff account for ${form.name.trim()}`);
      } else if (form.staffId) {
        await apiFetch(`/api/v1/admin/staff/${form.staffId}`, {
          method: 'PUT',
          body: {
            name: form.name.trim(),
            email: form.email.trim(),
            role: form.role,
            active: form.active,
            permissions: form.permissions,
            hasCustomPermissions: form.hasCustomPermissions,
            ...(form.password.trim() ? { password: form.password.trim() } : {}),
            ...(form.pin.trim() ? { pin: form.pin.trim() } : {}),
          },
        });
        onFlash(`Updated "${form.name.trim()}" (active sessions refreshed)`);
      }
      setDrawerOpen(false);
      await onReload();
    } catch (err) {
      onFail(err);
    } finally {
      setSaving(false);
    }
  };

  const footerAdminSummary =
    adminMode === 'all'
      ? 'Full Admin'
      : adminMode === 'none'
        ? 'No Admin'
        : `Admin (${adminSelected.length}/${ADMIN_KEYS.length})`;

  return (
    <div className="grid gap-5">
      {/* Top KPI Summary Strip */}
      <div className="admin-kpi-strip" aria-label="Staff overview">
        <button
          type="button"
          className={`admin-kpi-card${filterMode === 'all' ? ' active' : ''}`}
          onClick={() => setFilterMode('all')}
        >
          <small>Total staff</small>
          <b>{stats.total}</b>
        </button>
        <button
          type="button"
          className={`admin-kpi-card${filterMode === 'active' ? ' active' : ''}`}
          onClick={() => setFilterMode('active')}
        >
          <small>Active accounts</small>
          <b style={{ color: '#15803D' }}>{stats.active}</b>
        </button>
        <button
          type="button"
          className={`admin-kpi-card${filterMode === 'admin' ? ' active' : ''}`}
          onClick={() => setFilterMode('admin')}
        >
          <small>Admin access</small>
          <b>{stats.withAdmin}</b>
        </button>
        <button
          type="button"
          className={`admin-kpi-card${filterMode === 'floor' ? ' active' : ''}`}
          onClick={() => setFilterMode('floor')}
        >
          <small>Service &amp; kitchen only</small>
          <b>{stats.floorOnly}</b>
        </button>
      </div>

      {/* Main Directory Card */}
      <div className="panel grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="h3" style={{ marginBottom: 2 }}>
              Staff Directory ({visibleStaff.length})
            </h2>
            <p className="text-[13px] text-stone">
              Choose which screens and Admin features each person can access when signing in with
              their PIN or email.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              className="inp"
              style={{ width: 220, height: 36 }}
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search name or email…"
              aria-label="Search staff"
            />
            <select
              className="inp"
              style={{ width: 148, height: 36 }}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'ALL' | StaffRole)}
              aria-label="Filter by role"
            >
              <option value="ALL">All roles</option>
              {ROLE_PRESETS.map((r) => (
                <option key={r.role} value={r.role}>
                  {r.label}
                </option>
              ))}
            </select>
            <button type="button" className="btn sm" onClick={openCreateDrawer}>
              + Add Staff Member
            </button>
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="hist">
            <thead>
              <tr>
                <th>Staff member</th>
                <th>Role</th>
                <th>Daily screens</th>
                <th>Admin access</th>
                <th>Status</th>
                <th className="r">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleStaff.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center text-stone py-8">
                    No staff members match the current filter.
                  </td>
                </tr>
              ) : (
                visibleStaff.map((s) => {
                  const effective =
                    s.role === 'OWNER' ? ALL_STAFF_PERMISSIONS : s.permissions;
                  const opsLabels = effective
                    .map((p) => OPS_MAP.get(p)?.label)
                    .filter((x): x is string => Boolean(x));
                  const adminLabels = effective
                    .map((p) => ADMIN_MAP.get(p)?.label)
                    .filter((x): x is string => Boolean(x));
                  const adminCount =
                    s.role === 'OWNER' ? ADMIN_KEYS.length : adminLabels.length;

                  return (
                    <tr key={s.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <span className="stf-avatar" aria-hidden="true">
                            {getInitials(s.name)}
                          </span>
                          <div className="min-w-0">
                            <b className="block text-[13.5px] text-ink leading-tight">
                              {s.name}
                            </b>
                            <span className="block text-[12px] text-stone truncate">
                              {s.email}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="font-semibold text-[13px] text-ink">
                          {formatRoleName(s.role)}
                        </span>
                        {s.hasCustomPermissions && (
                          <small className="block text-[11px] text-stone">
                            Custom access
                          </small>
                        )}
                      </td>
                      <td>
                        {opsLabels.length === OPS_ITEMS.length ? (
                          <span className="stf-badge is-ops">All 6 screens</span>
                        ) : opsLabels.length === 0 ? (
                          <span className="text-[12px] text-stone">None</span>
                        ) : (
                          <div className="flex flex-wrap gap-1 max-w-[260px]">
                            {opsLabels.slice(0, 3).map((label) => (
                              <span key={label} className="stf-badge is-ops">
                                {label}
                              </span>
                            ))}
                            {opsLabels.length > 3 && (
                              <span
                                className="stf-badge is-ops"
                                title={opsLabels.slice(3).join(', ')}
                              >
                                +{opsLabels.length - 3} more
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td>
                        {adminCount === 0 ? (
                          <span className="stf-badge is-none">No Admin</span>
                        ) : adminCount === ADMIN_KEYS.length ? (
                          <span className="stf-badge is-full">Full Admin</span>
                        ) : (
                          <span
                            className="stf-badge is-partial"
                            title={adminLabels.join(', ')}
                          >
                            Some Features ({adminCount}/{ADMIN_KEYS.length})
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`pill ${s.active ? 'paid' : 'unpaid'}`}>
                          {s.active ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </td>
                      <td className="r" style={{ whiteSpace: 'nowrap' }}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            className="mini"
                            onClick={() => openEditDrawer(s)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="mini"
                            disabled={busyId === s.id}
                            onClick={async () => {
                              setBusyId(s.id);
                              try {
                                await apiFetch(`/api/v1/admin/staff/${s.id}/revoke-sessions`, {
                                  method: 'POST',
                                });
                                onFlash(`Signed out active sessions for ${s.name}`);
                              } catch (err) {
                                onFail(err);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            Sign Out
                          </button>
                          <button
                            type="button"
                            className="mini"
                            disabled={busyId === s.id}
                            onClick={async () => {
                              setBusyId(s.id);
                              try {
                                await apiFetch(`/api/v1/admin/staff/${s.id}`, {
                                  method: 'PUT',
                                  body: { active: !s.active },
                                });
                                onFlash(
                                  `${s.name} ${!s.active ? 'enabled' : 'disabled'}`,
                                );
                                await onReload();
                              } catch (err) {
                                onFail(err);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            {s.active ? 'Disable' : 'Enable'}
                          </button>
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

      {/* Add / Edit Staff Slide-Over Drawer */}
      {drawerOpen && (
        <div className="admin-drawer-ov" onClick={() => !saving && setDrawerOpen(false)}>
          <form
            className="admin-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={
              form.mode === 'create' ? 'Add staff member' : `Edit ${form.name}`
            }
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmit}
          >
            <div className="admin-drawer-head">
              <div>
                <h2 className="h3" style={{ marginBottom: 2 }}>
                  {form.mode === 'create'
                    ? 'Add staff member'
                    : `Edit ${form.name || 'staff member'}`}
                </h2>
                <p className="text-[12.5px] text-stone">
                  {form.mode === 'create'
                    ? 'Set their PIN, role, and exactly which screens or Admin tools they can open.'
                    : 'Leave PIN or Password empty to keep their current login unchanged.'}
                </p>
              </div>
              <button
                type="button"
                className="xbtn"
                onClick={() => !saving && setDrawerOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="admin-drawer-body">
              {/* 1. Profile & Sign-In */}
              <section className="grid gap-3">
                <span className="text-[12px] font-bold uppercase tracking-[0.04em] text-stone">
                  1. Profile &amp; Sign-In
                </span>

                <div className="grid2">
                  <label className="field">
                    <span>Full Name *</span>
                    <input
                      required
                      autoComplete="off"
                      placeholder="e.g. Sita Gurung"
                      value={form.name}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, name: e.target.value }))
                      }
                    />
                  </label>
                  <label className="field">
                    <span>Email Address *</span>
                    <input
                      type="email"
                      required
                      autoComplete="off"
                      placeholder="name@restaurant.co.uk"
                      value={form.email}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, email: e.target.value }))
                      }
                    />
                  </label>
                </div>

                <div className="grid2">
                  <label className="field">
                    <span>
                      Quick PIN (4–8 digits){form.mode === 'create' ? ' *' : ''}
                    </span>
                    <div className="flex gap-1.5">
                      <input
                        required={form.mode === 'create'}
                        pattern="\d{4,8}"
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder={
                          form.mode === 'edit' ? 'Leave blank to keep' : 'e.g. 4821'
                        }
                        value={form.pin}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            pin: e.target.value.replace(/\D/g, '').slice(0, 8),
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="mini shrink-0"
                        onClick={() =>
                          setForm((f) => ({ ...f, pin: generateRandomPin() }))
                        }
                      >
                        Generate
                      </button>
                    </div>
                  </label>

                  <label className="field">
                    <span>
                      Password{form.mode === 'create' ? ' (min 8 chars) *' : ''}
                    </span>
                    <div className="flex gap-1.5">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required={form.mode === 'create'}
                        minLength={8}
                        autoComplete="new-password"
                        placeholder={
                          form.mode === 'edit'
                            ? 'Leave blank to keep'
                            : 'Min 8 characters'
                        }
                        value={form.password}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, password: e.target.value }))
                        }
                      />
                      <button
                        type="button"
                        className="mini shrink-0"
                        onClick={() => setShowPassword((v) => !v)}
                      >
                        {showPassword ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </label>
                </div>

                {form.mode === 'edit' && (
                  <label className="field">
                    <span>Account Status</span>
                    <select
                      value={form.active ? 'active' : 'disabled'}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          active: e.target.value === 'active',
                        }))
                      }
                    >
                      <option value="active">Active (can sign in)</option>
                      <option value="disabled">Disabled (blocked from signing in)</option>
                    </select>
                  </label>
                )}
              </section>

              {/* 2. Role Preset */}
              <section className="pt-3 border-t border-line grid gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-bold uppercase tracking-[0.04em] text-stone">
                    2. Choose Role Preset
                  </span>
                  <span className="text-[11.5px] text-stone">
                    Sets sensible starting access
                  </span>
                </div>

                <div className="stf-role-grid">
                  {ROLE_PRESETS.map((preset) => {
                    const active = form.role === preset.role;
                    return (
                      <button
                        key={preset.role}
                        type="button"
                        className={`stf-role-card${active ? ' active' : ''}`}
                        onClick={() => handleSelectRole(preset.role)}
                      >
                        <span className="stf-role-card-head">
                          <span>{preset.label}</span>
                          {active && <span aria-hidden="true">✓</span>}
                        </span>
                        <small>{preset.summary}</small>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 3. Daily Operations */}
              <section className="pt-3 border-t border-line grid gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[12px] font-bold uppercase tracking-[0.04em] text-stone">
                      3. What Screens Can They Use?
                    </span>
                    <span className="block text-[12px] text-stone">
                      {opsSelected.length} of {OPS_ITEMS.length} daily screens enabled
                    </span>
                  </div>
                  {!isOwner && form.hasCustomPermissions && (
                    <button
                      type="button"
                      className="mini"
                      onClick={() => handleSelectRole(form.role)}
                    >
                      Reset to {formatRoleName(form.role)}
                    </button>
                  )}
                </div>

                <div className="stf-perm-grid">
                  {OPS_ITEMS.map((item) => {
                    const enabled = effectivePerms.includes(item.key);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        disabled={isOwner}
                        className={`stf-perm-card${enabled ? ' active' : ''}`}
                        onClick={() => handleTogglePerm(item.key)}
                      >
                        <span className="stf-perm-meta">
                          <strong>{item.label}</strong>
                          <span>{item.description}</span>
                        </span>
                        <span
                          className={`stf-toggle${enabled ? ' on' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 4. Back-Office / Admin Access */}
              <section className="pt-3 border-t border-line grid gap-2.5">
                <div>
                  <span className="text-[12px] font-bold uppercase tracking-[0.04em] text-stone">
                    4. Back-Office / Admin Access
                  </span>
                  <span className="block text-[12px] text-stone">
                    Decide whether this staff member sees none, some, or all Admin tools.
                  </span>
                </div>

                {isOwner ? (
                  <p className="text-[12.5px] text-ink bg-canvas border border-line rounded-[8px] px-3 py-2.5">
                    Account Owners always keep full access to all daily screens and all 6 Admin
                    sections.
                  </p>
                ) : (
                  <>
                    <div
                      className="stf-admin-mode-grid"
                      role="radiogroup"
                      aria-label="Back-office Admin access"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={adminMode === 'none'}
                        className={`stf-admin-mode-card${adminMode === 'none' ? ' active' : ''}`}
                        onClick={() => handleSelectAdminMode('none')}
                      >
                        <strong>No Admin</strong>
                        <span>Hidden &amp; blocked</span>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={adminMode === 'some'}
                        className={`stf-admin-mode-card${adminMode === 'some' ? ' active' : ''}`}
                        onClick={() => handleSelectAdminMode('some')}
                      >
                        <strong>Some Features</strong>
                        <span>Pick tools below</span>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={adminMode === 'all'}
                        className={`stf-admin-mode-card${adminMode === 'all' ? ' active' : ''}`}
                        onClick={() => handleSelectAdminMode('all')}
                      >
                        <strong>Full Admin</strong>
                        <span>All 6 sections</span>
                      </button>
                    </div>

                    {adminMode === 'none' && (
                      <p className="text-[12px] text-stone bg-canvas border border-line rounded-[8px] px-3 py-2.5">
                        Cannot open Admin settings, menu editor, staff PINs, or financial reports.
                      </p>
                    )}

                    {adminMode === 'all' && (
                      <p className="text-[12px] text-ink bg-canvas border border-line rounded-[8px] px-3 py-2.5">
                        Can access all {ADMIN_KEYS.length} back-office Admin sections (Menu, Tables,
                        Promos, Reports, Staff &amp; Settings).
                      </p>
                    )}

                    {adminMode === 'some' && (
                      <div className="grid gap-2">
                        <p className="text-[12px] text-stone">
                          Pick only the Admin sections this staff member should manage:
                        </p>
                        <div className="stf-perm-grid">
                          {ADMIN_ITEMS.map((item) => {
                            const enabled = effectivePerms.includes(item.key);
                            return (
                              <button
                                key={item.key}
                                type="button"
                                role="switch"
                                aria-checked={enabled}
                                className={`stf-perm-card${enabled ? ' active' : ''}`}
                                onClick={() => handleTogglePerm(item.key)}
                              >
                                <span className="stf-perm-meta">
                                  <strong>{item.label}</strong>
                                  <span>{item.description}</span>
                                </span>
                                <span
                                  className={`stf-toggle${enabled ? ' on' : ''}`}
                                  aria-hidden="true"
                                />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>
            </div>

            <div className="admin-drawer-foot" style={{ justifyContent: 'space-between' }}>
              <span className="text-[12px] font-medium text-stone">
                {formatRoleName(form.role)} · {opsSelected.length} screens · {footerAdminSummary}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={saving}
                  onClick={() => setDrawerOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn sm" disabled={saving}>
                  {saving
                    ? 'Saving…'
                    : form.mode === 'create'
                      ? 'Create Staff Account'
                      : 'Save Changes'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
