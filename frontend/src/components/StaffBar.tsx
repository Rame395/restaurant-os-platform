'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  hasAnyAdminPermission,
  PublicSettingsResponseSchema,
  resolveEffectivePermissions,
  type AuthUser,
  type FeatureFlags,
} from '@shabankyo/shared';
import { apiFetch } from '@/lib/api-client';
import { BrandLogo } from './BrandLogo';

interface StaffBarProps {
  user: AuthUser;
  featureFlags?: Partial<FeatureFlags>;
  rightSlot?: React.ReactNode;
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

export function StaffBar({ user, featureFlags: propFlags, rightSlot }: StaffBarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [fetchedFlags, setFetchedFlags] = useState<Partial<FeatureFlags> | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [acctOpen, setAcctOpen] = useState(false);
  const acctWrapRef = useRef<HTMLDivElement | null>(null);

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
    if (!acctOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (acctWrapRef.current && !acctWrapRef.current.contains(e.target as Node)) {
        setAcctOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAcctOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [acctOpen]);

  const flags = propFlags ?? fetchedFlags ?? {};

  const handleLogout = async () => {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    router.replace('/staff/login');
  };

  const perms =
    user.permissions && user.permissions.length > 0
      ? user.permissions
      : resolveEffectivePermissions(user.role);

  const links: Array<[string, string]> = [
    ...(perms.includes('POS_TILL') ? ([['/pos', 'Till']] as Array<[string, string]>) : []),
    ...(perms.includes('WAITER_PAD') && flags.waiterPad !== false
      ? ([['/waiter', 'Waiter']] as Array<[string, string]>)
      : []),
    ...(perms.includes('KITCHEN_KDS') && flags.kds !== false
      ? ([['/kitchen', 'Kitchen']] as Array<[string, string]>)
      : []),
    ...(perms.includes('PRINT_STATION') && flags.printStation !== false
      ? ([['/print-station', 'Print']] as Array<[string, string]>)
      : []),
    ...(perms.includes('FLOOR_BOOKINGS') ? ([['/floor', 'Floor']] as Array<[string, string]>) : []),
    ...(perms.includes('SALES_XREAD') ? ([['/sales', 'Sales']] as Array<[string, string]>) : []),
    ...(user.role === 'OWNER' || hasAnyAdminPermission(perms)
      ? ([['/admin', 'Admin']] as Array<[string, string]>)
      : []),
  ];

  return (
    <header className="staffbar">
      <BrandLogo className="w-8 h-8 shrink-0" inverted logoUrl={logoUrl} alt={user.tenantName} />
      <span className="staffbar-brand" title={user.tenantName}>
        {user.tenantName}
      </span>
      <nav aria-label="Staff workspaces">
        {links.map(([href, label]) => (
          <Link key={href} href={href} className={pathname === href ? 'active' : ''}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="sp">
        {rightSlot}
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
  );
}
