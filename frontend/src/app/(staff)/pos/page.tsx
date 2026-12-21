'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthResponseSchema, type AuthUser } from '@shabankyo/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch } from '@/lib/api-client';

export default function PosShellPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch('/api/v1/auth/me', { schema: AuthResponseSchema })
      .then((res) => {
        setUser(res.user);
      })
      .catch(() => {
        router.replace('/staff/login');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [router]);

  const handleLogout = async () => {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    router.replace('/staff/login');
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-linen flex items-center justify-center p-6 text-stone font-semibold">
        Checking staff session…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-linen flex flex-col">
      <header className="h-[56px] bg-ink text-white px-4 flex items-center gap-4">
        <div className="flex items-center gap-3">
          <BrandLogo className="w-8 h-8" inverted />
          <b className="tracking-[0.08em] text-[14px] uppercase">{user.tenantName} STAFF</b>
        </div>
        <nav className="flex gap-1 ml-2">
          <span className="h-[36px] px-3.5 inline-flex items-center rounded-[4px] bg-white text-ink text-[13px] font-semibold">
            Till
          </span>
          <Link
            href="/floor"
            className="h-[36px] px-3.5 inline-flex items-center rounded-[4px] text-[#D9D3C8] text-[13px] font-semibold hover:text-white"
          >
            Floor
          </Link>
          <span className="h-[36px] px-3.5 inline-flex items-center rounded-[4px] text-[#D9D3C8] text-[13px] font-semibold opacity-60">
            Kitchen (Phase 4)
          </span>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden sm:inline-block text-[12px] text-[#D9D3C8] mr-2">
            {user.name} · {user.role}
          </span>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="h-[36px] px-3.5 rounded-[4px] border border-[#4A4642] text-[13px] font-semibold text-[#D9D3C8] hover:border-white hover:text-white"
          >
            Sign out
          </button>
          <Link
            href="/"
            className="h-[36px] px-3.5 inline-flex items-center rounded-[4px] border border-[#4A4642] text-[13px] font-semibold text-[#D9D3C8] hover:border-white hover:text-white"
          >
            Exit to site
          </Link>
        </div>
      </header>

      <main className="flex-1 p-6 max-w-[1240px] w-full mx-auto">
        <div className="bg-white border border-line rounded-[4px] p-7">
          <span className="text-[12px] font-semibold tracking-[0.14em] uppercase text-crimson">
            Authenticated Staff Session
          </span>
          <h1 className="font-serif text-[28px] font-semibold mt-1">
            Welcome, {user.name}
          </h1>
          <p className="text-stone mt-2 text-[15px]">
            Signed in to <b>{user.tenantName}</b> (<code>{user.tenantSlug}</code>) with role{' '}
            <b>{user.role}</b>. Full POS till and Kitchen Display arrive in Phase 4.
          </p>
        </div>
      </main>
    </div>
  );
}
