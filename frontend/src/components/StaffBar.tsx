'use client';

import { useEffect, useState } from 'react';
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

export function StaffBar({ user, featureFlags: propFlags, rightSlot }: StaffBarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [fetchedFlags, setFetchedFlags] = useState<Partial<FeatureFlags> | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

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
      <BrandLogo className="w-8 h-8" inverted logoUrl={logoUrl} alt={user.tenantName} />
      <b className="uppercase">{user.tenantName} STAFF</b>
      <nav>
        {links.map(([href, label]) => (
          <Link key={href} href={href} className={pathname === href ? 'active' : ''}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="sp">
        {rightSlot}
        <span className="hidden lg:inline-flex items-center text-[12px] text-[#D9D3C8] px-2">
          {user.name} · {user.role}
        </span>
        <button type="button" className="sbtn" onClick={() => void handleLogout()}>
          <span>Sign out</span>
        </button>
        <Link className="sbtn" href="/">
          <span>Exit to site</span>
        </Link>
      </div>
    </header>
  );
}
