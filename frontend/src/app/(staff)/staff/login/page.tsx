'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AuthResponseSchema,
  ForgotPasswordResponseSchema,
  getDefaultLandingRoute,
  PublicSettingsResponseSchema,
  resolveEffectivePermissions,
  StaffListResponseSchema,
  type StaffMemberPublic,
} from '@shabankyo/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch, ApiClientError } from '@/lib/api-client';

export default function StaffLoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'pin' | 'email' | 'forgot'>('pin');
  const [staffList, setStaffList] = useState<StaffMemberPublic[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);
  const [devResetUrl, setDevResetUrl] = useState<string | null>(null);
  const [tenantName, setTenantName] = useState('Staff Portal');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch('/api/v1/settings/public', { schema: PublicSettingsResponseSchema })
      .then((s) => {
        if (s.name) setTenantName(s.name);
      })
      .catch(() => null);

    apiFetch('/api/v1/auth/staff', { schema: StaffListResponseSchema })
      .then((res) => {
        setStaffList(res.staff);
      })
      .catch(() => {
        // Staff list is optional; PIN still works without selecting a user
      });
  }, []);

  const submitPin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{4,8}$/.test(pin)) {
      setError('Enter a 4 to 8 digit staff PIN.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/v1/auth/pin', {
        method: 'POST',
        body: {
          ...(selectedStaffId ? { staffId: selectedStaffId } : {}),
          pin,
        },
        schema: AuthResponseSchema,
      });
      const perms =
        res.user.permissions && res.user.permissions.length > 0
          ? res.user.permissions
          : resolveEffectivePermissions(res.user.role);
      router.push(getDefaultLandingRoute(perms));
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to reach API server — ensure backend is running on port 4000.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const submitEmail = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/v1/auth/login', {
        method: 'POST',
        body: { email, password },
        schema: AuthResponseSchema,
      });
      const perms =
        res.user.permissions && res.user.permissions.length > 0
          ? res.user.permissions
          : resolveEffectivePermissions(res.user.role);
      router.push(getDefaultLandingRoute(perms));
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to reach API server — ensure backend is running on port 4000.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const submitForgot = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setForgotMessage(null);
    setDevResetUrl(null);
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        body: { email: forgotEmail.trim() },
        schema: ForgotPasswordResponseSchema,
      });
      setForgotMessage(res.message);
      if (res.devResetUrl) {
        setDevResetUrl(res.devResetUrl);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to reach API server — ensure backend is running on port 4000.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const appendDigit = (digit: string) => {
    if (pin.length < 8) {
      setPin((prev) => prev + digit);
      setError(null);
    }
  };

  return (
    <div className="min-h-screen bg-linen flex flex-col">
      <header className="h-[56px] bg-ink text-white px-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <BrandLogo className="w-8 h-8" inverted />
          <b className="tracking-[0.08em] text-[14px] uppercase">{tenantName} STAFF</b>
        </div>
        <Link
          href="/"
          className="h-[36px] px-3.5 inline-flex items-center rounded-[4px] border border-[#4A4642] text-[13px] font-semibold text-[#D9D3C8] hover:border-white hover:text-white"
        >
          Exit to site
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-[440px] bg-white border border-line rounded-[4px] p-7">
          <span className="text-[12px] font-semibold tracking-[0.14em] uppercase text-crimson">
            Staff Portal
          </span>
          <h1 className="font-serif text-[30px] font-semibold mt-1 mb-5">Sign in</h1>

          <div className="flex border border-line rounded-[4px] overflow-hidden mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('pin');
                setError(null);
              }}
              className={`flex-1 h-[42px] text-[14px] font-semibold border-r border-line ${
                mode === 'pin' ? 'bg-ink text-white' : 'bg-white text-stone'
              }`}
            >
              Staff PIN
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('email');
                setError(null);
              }}
              className={`flex-1 h-[42px] text-[14px] font-semibold ${
                mode === 'email' ? 'bg-ink text-white' : 'bg-white text-stone'
              }`}
            >
              Email &amp; Password
            </button>
          </div>

          {mode === 'pin' ? (
            <form onSubmit={(e) => void submitPin(e)} className="grid gap-4">
              {staffList.length > 0 && (
                <label className="grid gap-1.5 text-[13px] font-semibold">
                  <span>Staff member</span>
                  <select
                    value={selectedStaffId}
                    onChange={(e) => setSelectedStaffId(e.target.value)}
                    className="h-[46px] px-3.5 border border-line rounded-[4px] bg-white font-normal text-[15px]"
                  >
                    <option value="">Match any active staff PIN</option>
                    {staffList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.role})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="grid gap-1.5 text-[13px] font-semibold">
                <span>PIN</span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="Enter 4–8 digit PIN"
                  className="h-[46px] px-3.5 border border-line rounded-[4px] bg-white font-semibold tracking-[0.25em] text-[18px] text-center"
                />
              </label>

              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Back'].map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      if (key === 'Clear') setPin('');
                      else if (key === 'Back') setPin((p) => p.slice(0, -1));
                      else appendDigit(key);
                    }}
                    className="h-[48px] border border-line rounded-[4px] bg-canvas font-semibold text-[16px] hover:border-ink active:bg-linen"
                  >
                    {key}
                  </button>
                ))}
              </div>

              {error && <p className="text-crimson text-[14px] font-medium">{error}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="h-[46px] rounded-[4px] bg-crimson border border-crimson text-white font-semibold text-[15px] hover:bg-crimson-d disabled:opacity-50"
              >
                {submitting ? 'Signing in…' : 'Enter Staff Portal'}
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError(null);
                    setForgotMessage(null);
                    setDevResetUrl(null);
                  }}
                  className="text-[13px] font-semibold text-stone hover:text-crimson underline"
                >
                  Forgot PIN or password?
                </button>
              </div>
            </form>
          ) : mode === 'email' ? (
            <form onSubmit={(e) => void submitEmail(e)} className="grid gap-4">
              <label className="grid gap-1.5 text-[13px] font-semibold">
                <span>Email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@shabankyo.local"
                  className="h-[46px] px-3.5 border border-line rounded-[4px] bg-white font-normal text-[15px]"
                />
              </label>

              <label className="grid gap-1.5 text-[13px] font-semibold">
                <span>Password</span>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-[46px] px-3.5 border border-line rounded-[4px] bg-white font-normal text-[15px]"
                />
              </label>

              {error && <p className="text-crimson text-[14px] font-medium">{error}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="h-[46px] rounded-[4px] bg-crimson border border-crimson text-white font-semibold text-[15px] hover:bg-crimson-d disabled:opacity-50"
              >
                {submitting ? 'Signing in…' : 'Sign in'}
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setForgotEmail(email);
                    setError(null);
                    setForgotMessage(null);
                    setDevResetUrl(null);
                  }}
                  className="text-[13px] font-semibold text-stone hover:text-crimson underline"
                >
                  Forgot PIN or password?
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void submitForgot(e)} className="grid gap-4">
              <p className="text-[13.5px] text-stone leading-relaxed">
                Enter your staff email address. We will send a single-use 15-minute link so you can
                set a new password and/or PIN.
              </p>

              <label className="grid gap-1.5 text-[13px] font-semibold">
                <span>Staff Email</span>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="owner@shabankyo.local"
                  className="h-[46px] px-3.5 border border-line rounded-[4px] bg-white font-normal text-[15px]"
                />
              </label>

              {error && <p className="text-crimson text-[14px] font-medium">{error}</p>}

              {forgotMessage && (
                <div className="p-3 rounded-[4px] border border-ok bg-canvas text-[13.5px] text-ink grid gap-2">
                  <p className="font-semibold text-ok">{forgotMessage}</p>
                  {devResetUrl && (
                    <div className="pt-1 border-t border-line grid gap-1">
                      <span className="text-[12px] font-semibold text-stone">
                        Dev preview (Resend email not configured):
                      </span>
                      <a
                        href={devResetUrl}
                        className="font-mono text-[12.5px] text-crimson underline break-all"
                      >
                        {devResetUrl}
                      </a>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="h-[46px] rounded-[4px] bg-crimson border border-crimson text-white font-semibold text-[15px] hover:bg-crimson-d disabled:opacity-50"
              >
                {submitting ? 'Sending reset link…' : 'Send Reset Link'}
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('pin');
                    setError(null);
                  }}
                  className="text-[13px] font-semibold text-stone hover:text-ink underline"
                >
                  Back to Staff Sign in
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
