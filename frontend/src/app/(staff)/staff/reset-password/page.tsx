'use client';

import { Suspense, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ResetPasswordResponseSchema } from '@shabankyo/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch, ApiClientError } from '@/lib/api-client';

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token')?.trim() ?? '';

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    email: string;
    updatedPassword: boolean;
    updatedPin: boolean;
  } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError('Missing reset token. Please request a fresh reset link from the login page.');
      return;
    }

    if (!newPassword && !newPin.trim()) {
      setError('Enter a new password, a new PIN, or both.');
      return;
    }

    if (newPassword && newPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    if (newPassword && newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (newPin.trim() && !/^\d{4,8}$/.test(newPin.trim())) {
      setError('PIN must be 4 to 8 numeric digits.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/v1/auth/reset-password', {
        method: 'POST',
        body: {
          token,
          ...(newPassword ? { newPassword } : {}),
          ...(newPin.trim() ? { newPin: newPin.trim() } : {}),
        },
        schema: ResetPasswordResponseSchema,
      });
      setDone({
        email: res.email,
        updatedPassword: res.updatedPassword,
        updatedPin: res.updatedPin,
      });
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to reset credentials — please request a fresh link.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-linen flex flex-col">
      <header className="h-[56px] bg-ink text-white px-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <BrandLogo className="w-8 h-8" inverted />
          <b className="tracking-[0.08em] text-[14px]">SHABANKYO STAFF</b>
        </div>
        <Link
          href="/staff/login"
          className="h-[36px] px-3.5 inline-flex items-center rounded-[4px] border border-[#4A4642] text-[13px] font-semibold text-[#D9D3C8] hover:border-white hover:text-white"
        >
          Back to Sign in
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-[440px] bg-white border border-line rounded-[4px] p-7">
          <span className="text-[12px] font-semibold tracking-[0.14em] uppercase text-crimson">
            Account Recovery
          </span>
          <h1 className="font-serif text-[28px] font-semibold mt-1 mb-4">Reset Password / PIN</h1>

          {done ? (
            <div className="grid gap-4">
              <div className="p-4 rounded-[4px] border border-ok bg-canvas text-[14px] grid gap-1.5">
                <b className="text-ok">Credentials updated for {done.email}</b>
                <p className="text-stone">
                  Updated:{' '}
                  {[
                    done.updatedPassword ? 'Password' : null,
                    done.updatedPin ? 'Staff PIN' : null,
                  ]
                    .filter(Boolean)
                    .join(' & ')}
                  . All previous staff sessions have been signed out.
                </p>
              </div>
              <Link
                href="/staff/login"
                className="h-[46px] rounded-[4px] bg-crimson border border-crimson text-white font-semibold text-[15px] hover:bg-crimson-d inline-flex items-center justify-center"
              >
                Sign in with new credentials
              </Link>
            </div>
          ) : !token ? (
            <div className="grid gap-4">
              <p className="text-crimson text-[14px] font-medium">
                This reset link is incomplete or missing a token.
              </p>
              <Link
                href="/staff/login"
                className="h-[44px] rounded-[4px] border border-line bg-canvas text-ink font-semibold text-[14px] inline-flex items-center justify-center hover:border-ink"
              >
                Request a new reset link
              </Link>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-4">
              <p className="text-[13.5px] text-stone">
                Set a new password, a new 4–8 digit PIN, or both.
              </p>

              <label className="grid gap-1.5 text-[13px] font-semibold">
                <span>New Password (optional, min 8 characters)</span>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Leave blank to keep current password"
                  className="h-[46px] px-3.5 border border-line rounded-[4px] bg-white font-normal text-[15px]"
                />
              </label>

              {newPassword.length > 0 && (
                <label className="grid gap-1.5 text-[13px] font-semibold">
                  <span>Confirm New Password</span>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="h-[46px] px-3.5 border border-line rounded-[4px] bg-white font-normal text-[15px]"
                  />
                </label>
              )}

              <label className="grid gap-1.5 text-[13px] font-semibold">
                <span>New Staff PIN (optional, 4–8 digits)</span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="Leave blank to keep current PIN"
                    className="flex-1 h-[46px] px-3.5 border border-line rounded-[4px] bg-white font-normal text-[15px]"
                  />
                  <button
                    type="button"
                    onClick={() => setNewPin(String(Math.floor(1000 + Math.random() * 9000)))}
                    className="px-3.5 h-[46px] border border-line rounded-[4px] bg-canvas text-[13px] font-semibold hover:border-ink"
                  >
                    Random
                  </button>
                </div>
              </label>

              {error && <p className="text-crimson text-[14px] font-medium">{error}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="h-[46px] rounded-[4px] bg-crimson border border-crimson text-white font-semibold text-[15px] hover:bg-crimson-d disabled:opacity-50"
              >
                {submitting ? 'Updating credentials…' : 'Save New Credentials'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

export default function StaffResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-linen flex items-center justify-center p-6 text-stone">
          Loading recovery page…
        </div>
      }
    >
      <ResetPasswordInner />
    </Suspense>
  );
}
