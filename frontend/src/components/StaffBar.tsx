'use client';

import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AuthResponseSchema,
  getDefaultLandingRoute,
  hasAnyAdminPermission,
  PublicSettingsResponseSchema,
  resolveEffectivePermissions,
  StaffListResponseSchema,
  type AuthUser,
  type FeatureFlags,
  type StaffMemberPublic,
  type StaffPermission,
  type StaffRole,
} from '@shabankyo/shared';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { BrandLogo } from './BrandLogo';

interface StaffBarProps {
  user: AuthUser;
  featureFlags?: Partial<FeatureFlags>;
  rightSlot?: React.ReactNode;
  stationMode?: boolean;
}

interface WorkspaceItem {
  href: string;
  label: string;
  description: string;
}

interface WorkspaceGroup {
  title: string;
  items: WorkspaceItem[];
}

function formatRoleLabel(role: string): string {
  const lower = role.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function getUserInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]!.charAt(0)}${parts[parts.length - 1]!.charAt(0)}`.toUpperCase();
}

function canAccessRoute(
  pathname: string,
  perms: readonly StaffPermission[],
  role: StaffRole,
): boolean {
  if (pathname.startsWith('/pos')) return perms.includes('POS_TILL');
  if (pathname.startsWith('/waiter')) return perms.includes('WAITER_PAD');
  if (pathname.startsWith('/kitchen')) return perms.includes('KITCHEN_KDS');
  if (pathname.startsWith('/print-station')) return perms.includes('PRINT_STATION');
  if (pathname.startsWith('/floor')) return perms.includes('FLOOR_BOOKINGS');
  if (pathname.startsWith('/sales')) return perms.includes('SALES_XREAD');
  if (pathname.startsWith('/admin')) return role === 'OWNER' || hasAnyAdminPermission(perms);
  return true;
}

export function StaffBar({
  user,
  featureFlags: propFlags,
  rightSlot,
  stationMode = false,
}: StaffBarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [fetchedFlags, setFetchedFlags] = useState<Partial<FeatureFlags> | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [wsOpen, setWsOpen] = useState(false);
  const [acctOpen, setAcctOpen] = useState(false);
  const wsWrapRef = useRef<HTMLDivElement | null>(null);
  const acctWrapRef = useRef<HTMLDivElement | null>(null);

  // Quick Switch Staff (PIN) modal state
  const [switchOpen, setSwitchOpen] = useState(false);
  const [staffList, setStaffList] = useState<StaffMemberPublic[]>([]);
  const [switchStaffId, setSwitchStaffId] = useState('');
  const [switchPin, setSwitchPin] = useState('');
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch('/api/v1/settings/public', { schema: PublicSettingsResponseSchema })
      .then((res) => {
        if (!active) return;
        if (!propFlags) setFetchedFlags(res.featureFlags);
        setLogoUrl(res.siteConfig?.logoUrl ?? null);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [propFlags]);

  useEffect(() => {
    if (!acctOpen && !wsOpen && !switchOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (acctOpen && acctWrapRef.current && !acctWrapRef.current.contains(target)) {
        setAcctOpen(false);
      }
      if (wsOpen && wsWrapRef.current && !wsWrapRef.current.contains(target)) {
        setWsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAcctOpen(false);
        setWsOpen(false);
        setSwitchOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [acctOpen, wsOpen, switchOpen]);

  useEffect(() => {
    if (!switchOpen || staffList.length > 0) return;
    let active = true;
    apiFetch('/api/v1/auth/staff', { schema: StaffListResponseSchema })
      .then((res) => {
        if (active) setStaffList(res.staff);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [switchOpen, staffList.length]);

  const flags = propFlags ?? fetchedFlags ?? {};

  const handleLogout = async () => {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    router.replace('/staff/login');
  };

  const openSwitchModal = () => {
    setAcctOpen(false);
    setWsOpen(false);
    setSwitchPin('');
    setSwitchError(null);
    setSwitchOpen(true);
  };

  const appendPinDigit = (digit: string) => {
    if (switchPin.length >= 8) return;
    setSwitchPin((prev) => prev + digit);
    setSwitchError(null);
  };

  const submitPinSwitch = async (e: FormEvent) => {
    e.preventDefault();
    setSwitchError(null);
    if (!/^\d{4,8}$/.test(switchPin)) {
      setSwitchError('Enter a 4 to 8 digit staff PIN.');
      return;
    }
    setSwitching(true);
    try {
      const res = await apiFetch('/api/v1/auth/pin', {
        method: 'POST',
        body: {
          ...(switchStaffId ? { staffId: switchStaffId } : {}),
          pin: switchPin,
        },
        schema: AuthResponseSchema,
      });
      const nextPerms =
        res.user.permissions && res.user.permissions.length > 0
          ? res.user.permissions
          : resolveEffectivePermissions(res.user.role);
      const targetRoute = canAccessRoute(pathname, nextPerms, res.user.role)
        ? pathname
        : getDefaultLandingRoute(nextPerms);
      window.location.assign(targetRoute);
    } catch (err) {
      setSwitchError(err instanceof ApiClientError ? err.message : 'Unable to switch staff PIN.');
    } finally {
      setSwitching(false);
    }
  };

  const perms =
    user.permissions && user.permissions.length > 0
      ? user.permissions
      : resolveEffectivePermissions(user.role);

  const groups: WorkspaceGroup[] = useMemo(() => {
    const serviceItems: WorkspaceItem[] = [
      ...(perms.includes('POS_TILL')
        ? [
            {
              href: '/pos',
              label: 'Till',
              description: 'Counter checkout, takeaway & drawer',
            },
          ]
        : []),
      ...(perms.includes('WAITER_PAD') && flags.waiterPad !== false
        ? [
            {
              href: '/waiter',
              label: 'Waiter',
              description: 'Handheld table orders & runner',
            },
          ]
        : []),
      ...(perms.includes('FLOOR_BOOKINGS')
        ? [
            {
              href: '/floor',
              label: 'Floor',
              description: 'Floor plan, bookings & seating',
            },
          ]
        : []),
    ];

    const kitchenItems: WorkspaceItem[] = [
      ...(perms.includes('KITCHEN_KDS') && flags.kds !== false
        ? [
            {
              href: '/kitchen',
              label: 'Kitchen',
              description: 'Live kitchen ticket display',
            },
          ]
        : []),
      ...(perms.includes('PRINT_STATION') && flags.printStation !== false
        ? [
            {
              href: '/print-station',
              label: 'Print',
              description: 'Thermal KOT / BOT queue',
            },
          ]
        : []),
    ];

    const managementItems: WorkspaceItem[] = [
      ...(perms.includes('SALES_XREAD')
        ? [
            {
              href: '/sales',
              label: 'Sales',
              description: 'Daily till summary & receipts',
            },
          ]
        : []),
      ...(user.role === 'OWNER' || hasAnyAdminPermission(perms)
        ? [
            {
              href: '/admin',
              label: 'Admin',
              description: 'Menu, tables, staff, theme & reports',
            },
          ]
        : []),
    ];

    return [
      { title: 'Service', items: serviceItems },
      { title: 'Kitchen & Print', items: kitchenItems },
      { title: 'Management', items: managementItems },
    ].filter((g) => g.items.length > 0);
  }, [perms, flags.waiterPad, flags.kds, flags.printStation, user.role]);

  const allWorkspaces = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const currentWorkspace =
    allWorkspaces.find((w) => pathname === w.href) ??
    allWorkspaces.find((w) => pathname.startsWith(w.href)) ??
    allWorkspaces[0];

  return (
    <>
      <header className={`staffbar${stationMode ? ' is-station' : ''}`}>
        <BrandLogo className="w-8 h-8 shrink-0" inverted logoUrl={logoUrl} alt={user.tenantName} />
        <span className="staffbar-brand" title={user.tenantName}>
          {user.tenantName}
        </span>

        {currentWorkspace && (
          <div className="staffbar-ws-wrap" ref={wsWrapRef}>
            {allWorkspaces.length > 1 ? (
              <>
                <button
                  type="button"
                  className={`staffbar-ws-btn${wsOpen ? ' is-open' : ''}`}
                  aria-expanded={wsOpen}
                  aria-haspopup="menu"
                  onClick={() => setWsOpen((v) => !v)}
                >
                  <span>{currentWorkspace.label}</span>
                  <span className="staffbar-acct-caret" aria-hidden="true">
                    ▾
                  </span>
                </button>
                {wsOpen && (
                  <div className="staffbar-ws-menu" role="menu" aria-label="Switch workspace">
                    {groups.map((group) => (
                      <div key={group.title} className="staffbar-ws-group">
                        <div className="staffbar-ws-group-lbl">{group.title}</div>
                        {group.items.map((item) => {
                          const active = pathname === item.href;
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              role="menuitem"
                              className={`staffbar-ws-item${active ? ' is-active' : ''}`}
                              onClick={() => setWsOpen(false)}
                            >
                              <span className="staffbar-ws-item-top">
                                <strong>{item.label}</strong>
                                {active && <span className="staffbar-ws-active-dot" aria-hidden="true" />}
                              </span>
                              <span className="staffbar-ws-item-desc">{item.description}</span>
                            </Link>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <span className="staffbar-ws-pill">{currentWorkspace.label}</span>
            )}
          </div>
        )}

        {!stationMode && (
          <nav className="staffbar-desktop-nav" aria-label="Staff workspaces">
            {groups.map((group, gi) => (
              <Fragment key={group.title}>
                {gi > 0 && <span className="staffbar-sep" aria-hidden="true" />}
                {group.items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={pathname === item.href ? 'active' : ''}
                  >
                    {item.label}
                  </Link>
                ))}
              </Fragment>
            ))}
          </nav>
        )}

        <div className="sp">
          {rightSlot}
          <button
            type="button"
            className="sbtn staffbar-switch-btn"
            onClick={openSwitchModal}
            title="Switch staff member with PIN"
            aria-label="Switch staff with PIN"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
            <span>Switch PIN</span>
          </button>
          <div className="staffbar-acct-wrap" ref={acctWrapRef}>
            <button
              type="button"
              className={`sbtn staffbar-acct-btn${acctOpen ? ' is-open' : ''}`}
              aria-expanded={acctOpen}
              aria-haspopup="menu"
              onClick={() => setAcctOpen((v) => !v)}
            >
              <span className="staffbar-acct-initials" aria-hidden="true">
                {getUserInitials(user.name)}
              </span>
              <span className="staffbar-acct-name">{user.name}</span>
              <span className="staffbar-acct-caret" aria-hidden="true">
                ▾
              </span>
            </button>
            {acctOpen && (
              <div className="staffbar-acct-menu" role="menu" aria-label="Account menu">
                <div className="staffbar-acct-meta">
                  <strong>{user.name}</strong>
                  <small>{formatRoleLabel(user.role)}</small>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="staffbar-acct-item"
                  onClick={openSwitchModal}
                >
                  Switch staff (PIN)
                </button>
                <Link
                  href="/"
                  role="menuitem"
                  className="staffbar-acct-item"
                  onClick={() => setAcctOpen(false)}
                >
                  Exit to site
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  className="staffbar-acct-item is-danger"
                  onClick={() => {
                    setAcctOpen(false);
                    void handleLogout();
                  }}
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {switchOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setSwitchOpen(false)} />
          <div
            className="modal pin-switch-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Switch staff with PIN"
          >
            <div className="ov-head">
              <h2>Switch Staff (PIN)</h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setSwitchOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <form onSubmit={(e) => void submitPinSwitch(e)} className="ov-body form">
              <p className="text-[12.5px] text-stone">
                Signed in as <strong className="text-ink">{user.name}</strong> (
                {formatRoleLabel(user.role)}). Enter a colleague&apos;s PIN to hand over this
                device.
              </p>

              <label className="field">
                <span>Staff member (optional)</span>
                <select
                  value={switchStaffId}
                  onChange={(e) => {
                    setSwitchStaffId(e.target.value);
                    setSwitchError(null);
                  }}
                >
                  <option value="">Anyone (PIN only)</option>
                  {staffList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.role})
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Staff PIN *</span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={switchPin}
                  onChange={(e) => {
                    setSwitchPin(e.target.value.replace(/\D/g, '').slice(0, 8));
                    setSwitchError(null);
                  }}
                  placeholder="Enter 4–8 digit PIN"
                  autoFocus
                />
              </label>

              <div className="pin-pad-grid" aria-label="PIN keypad">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    className="pin-pad-btn"
                    onClick={() => appendPinDigit(digit)}
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  className="pin-pad-btn is-muted"
                  onClick={() => {
                    setSwitchPin('');
                    setSwitchError(null);
                  }}
                >
                  Clear
                </button>
                <button
                  type="button"
                  className="pin-pad-btn"
                  onClick={() => appendPinDigit('0')}
                >
                  0
                </button>
                <button
                  type="button"
                  className="pin-pad-btn is-muted"
                  onClick={() => {
                    setSwitchPin((prev) => prev.slice(0, -1));
                    setSwitchError(null);
                  }}
                  aria-label="Backspace"
                >
                  ⌫
                </button>
              </div>

              {switchError && (
                <p className="text-[13px] font-medium text-crimson" role="alert">
                  {switchError}
                </p>
              )}

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  className="btn ghost flex-1"
                  onClick={() => setSwitchOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" disabled={switching} className="btn flex-1">
                  {switching ? 'Switching…' : 'Switch Staff'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
