'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { AuthUser } from '@shabankyo/shared';
import { apiFetch } from '@/lib/api-client';
import { BrandLogo } from './BrandLogo';

interface StaffBarProps {
  user: AuthUser;
  rightSlot?: React.ReactNode;
}

export function StaffBar({ user, rightSlot }: StaffBarProps) {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = async () => {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    router.replace('/staff/login');
  };

  const canViewSales = user.role !== 'KITCHEN';
  const links: Array<[string, string]> = [
    ['/pos', 'Till'],
    ['/waiter', 'Waiter'],
    ['/kitchen', 'Kitchen'],
    ['/print-station', 'Print'],
    ['/floor', 'Floor'],
    ...(canViewSales ? ([['/sales', 'Sales']] as Array<[string, string]>) : []),
    ...(user.role === 'OWNER' || user.role === 'MANAGER' ? ([['/admin', 'Admin']] as Array<[string, string]>) : []),
  ];

  return (
    <header className="staffbar">
      <BrandLogo className="w-8 h-8" inverted />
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
