'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  HubMemberPassSchema,
  PublicHubResponseSchema,
  HubFeedbackResponseSchema,
  formatMoney,
  type FeedbackCategory,
  type HubFeedbackResponse,
  type HubMemberPass,
  type PublicHubResponse,
} from '@shabankyo/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { CallStaffSheet } from '@/components/CallStaffSheet';
import { QrCodeSvg } from '@/components/QrCodeSvg';
import { SudokuMiniGame } from '@/components/SudokuMiniGame';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/env';

const STORAGE_CODE_KEY = 'sbk_hub_member_code_v1';
const STORAGE_SKIPPED_KEY = 'sbk_hub_gate_dismissed_v1';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const FEEDBACK_CATEGORIES: Array<{ value: FeedbackCategory; label: string }> = [
  { value: 'FOOD', label: 'Food & Drink' },
  { value: 'SERVICE', label: 'Service' },
  { value: 'AMBIENCE', label: 'Atmosphere' },
  { value: 'IDEA', label: 'Suggestion' },
  { value: 'OTHER', label: 'Other' },
];

type HubSheet = 'none' | 'welcome' | 'pass' | 'wifi' | 'sudoku' | 'feedback';

function buildWifiQrString(ssid: string, password: string, security: 'WPA' | 'WEP' | 'nopass'): string {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
  if (security === 'nopass' || !password) {
    return `WIFI:T:nopass;S:${esc(ssid)};;`;
  }
  return `WIFI:T:${security};S:${esc(ssid)};P:${esc(password)};;`;
}

export function GuestHubClient() {
  const searchParams = useSearchParams();
  const tableParam = searchParams.get('table');
  const sigParam = searchParams.get('sig');
  const tableNumber = tableParam && /^\d+$/.test(tableParam) ? Number(tableParam) : null;

  const [hub, setHub] = useState<PublicHubResponse | null>(null);
  const [pass, setPass] = useState<HubMemberPass | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<HubSheet>('none');
  const [callStaffOpen, setCallStaffOpen] = useState(false);

  // Welcome / Enrollment form state
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [bMonth, setBMonth] = useState('');
  const [bDay, setBDay] = useState('');
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);

  // Wi-Fi copy feedback
  const [wifiCopied, setWifiCopied] = useState(false);
  const [refreshingPass, setRefreshingPass] = useState(false);

  // Suggestion box state
  const [fbRating, setFbRating] = useState<number>(5);
  const [fbCategory, setFbCategory] = useState<FeedbackCategory>('FOOD');
  const [fbMessage, setFbMessage] = useState('');
  const [fbName, setFbName] = useState('');
  const [fbEmail, setFbEmail] = useState('');
  const [fbSubmitting, setFbSubmitting] = useState(false);
  const [fbError, setFbError] = useState<string | null>(null);
  const [fbResult, setFbResult] = useState<HubFeedbackResponse | null>(null);

  const loadPassByCode = useCallback(async (code: string) => {
    try {
      const latest = await apiFetch(`/api/v1/hub/pass/${encodeURIComponent(code)}`, {
        schema: HubMemberPassSchema,
      });
      setPass(latest);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_CODE_KEY, latest.memberCode);
      }
      return latest;
    } catch {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(STORAGE_CODE_KEY);
      }
      setPass(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const data = await apiFetch('/api/v1/hub/public', {
          schema: PublicHubResponseSchema,
        });
        if (!active) return;
        setHub(data);

        let existingPass: HubMemberPass | null = null;
        if (typeof window !== 'undefined') {
          const savedCode = window.localStorage.getItem(STORAGE_CODE_KEY);
          if (savedCode) {
            existingPass = await loadPassByCode(savedCode);
          }
          const skipped = window.sessionStorage.getItem(STORAGE_SKIPPED_KEY) === '1';
          if (data.enabled && data.config.loyaltyEnabled && !existingPass && !skipped) {
            setSheet('welcome');
          }
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load Guest Hub');
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [loadPassByCode]);

  const menuHref = useMemo(() => {
    if (!tableNumber) return '/menu';
    const qs = new URLSearchParams({ table: String(tableNumber) });
    if (sigParam) qs.set('sig', sigParam);
    return `/menu?${qs.toString()}`;
  }, [tableNumber, sigParam]);

  const handleEnroll = async (e: FormEvent) => {
    e.preventDefault();
    setEnrollError(null);
    setEnrolling(true);
    try {
      const created = await apiFetch('/api/v1/hub/enroll', {
        method: 'POST',
        body: {
          name: nameInput.trim(),
          email: emailInput.trim(),
          birthdayMonth: bMonth ? Number(bMonth) : null,
          birthdayDay: bDay ? Number(bDay) : null,
          marketingConsent,
        },
        schema: HubMemberPassSchema,
      });
      setPass(created);
      setFbName((prev) => prev || created.firstName);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_CODE_KEY, created.memberCode);
      }
      setSheet(hub?.wifiConfigured ? 'wifi' : 'none');
    } catch (err) {
      setEnrollError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Could not complete sign-up',
      );
    } finally {
      setEnrolling(false);
    }
  };

  const handleJustWifi = () => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(STORAGE_SKIPPED_KEY, '1');
    }
    setSheet(hub?.wifiConfigured ? 'wifi' : 'none');
  };

  const handleRefreshPass = async () => {
    if (!pass) return;
    setRefreshingPass(true);
    await loadPassByCode(pass.memberCode);
    setRefreshingPass(false);
  };

  const handleCopyWifiPassword = async () => {
    if (!hub?.config.wifiPassword) return;
    try {
      await navigator.clipboard.writeText(hub.config.wifiPassword);
      setWifiCopied(true);
      window.setTimeout(() => setWifiCopied(false), 2500);
    } catch {
      setWifiCopied(false);
    }
  };

  const handleFeedbackSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFbError(null);
    setFbSubmitting(true);
    try {
      const res = await apiFetch('/api/v1/hub/feedback', {
        method: 'POST',
        body: {
          rating: fbRating,
          category: fbCategory,
          message: fbMessage.trim(),
          guestName: (fbName || pass?.firstName || '').trim() || null,
          guestEmail: fbEmail.trim() || null,
          tableNumber,
        },
        schema: HubFeedbackResponseSchema,
      });
      setFbResult(res);
      setFbMessage('');
    } catch (err) {
      setFbError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Failed to submit feedback',
      );
    } finally {
      setFbSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <div className="bg-white border border-line rounded-[4px] p-6 w-full max-w-[420px] text-center">
          <p className="text-[14px] text-stone font-semibold">Loading guest hub…</p>
        </div>
      </div>
    );
  }

  if (error || !hub) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <div className="bg-white border border-line rounded-[4px] p-6 w-full max-w-[420px] text-center grid gap-3">
          <h1 className="font-serif text-[22px] text-ink">Guest Hub Unavailable</h1>
          <p className="text-[14px] text-stone">{error ?? 'Please try again shortly.'}</p>
          <Link href="/" className="btn w-full justify-center">
            Return to website
          </Link>
        </div>
      </div>
    );
  }

  if (!hub.enabled) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <div className="bg-white border border-line rounded-[4px] p-6 w-full max-w-[420px] text-center grid gap-3">
          <BrandLogo className="w-12 h-12 mx-auto" />
          <h1 className="font-serif text-[24px] text-ink">{hub.settings.name}</h1>
          <p className="text-[14px] text-stone">{hub.settings.tagline}</p>
          <div className="grid gap-2 pt-2">
            <Link href={menuHref} className="btn w-full justify-center">
              View Menu &amp; Order
            </Link>
            <Link href="/reservations" className="btn ghost w-full justify-center">
              Book a Table
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { settings, config } = hub;
  const stampsTarget = config.stampsTarget;
  const currentStamps = pass?.stamps ?? 0;
  const stampSlots = Array.from({ length: stampsTarget }, (_, i) => i < currentStamps);
  const sym = settings.currencySymbol;
  const mobileConfigUrl = `${getPublicApiUrl()}/api/v1/hub/wifi.mobileconfig`;
  const wifiQrString = config.wifiSsid
    ? buildWifiQrString(config.wifiSsid, config.wifiPassword, config.wifiSecurity)
    : '';

  return (
    <div className="min-h-screen bg-canvas flex justify-center sm:py-6 sm:px-4">
      <div className="w-full max-w-[460px] bg-crimson text-white sm:border sm:border-line flex flex-col overflow-hidden">
        {/* Top Hero Image / Geometric Header */}
        <div className="relative h-[168px] bg-ink overflow-hidden border-b border-crimson-d">
          {config.heroImageUrl ? (
            <img
              src={config.heroImageUrl}
              alt={settings.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-ink flex items-center justify-center p-6">
              <div className="text-center">
                <p className="text-[11px] font-bold tracking-[0.2em] uppercase text-linen">
                  Table Companion
                </p>
                <p className="font-serif text-[26px] text-white mt-1">{settings.name}</p>
              </div>
            </div>
          )}
          {tableNumber && (
            <span className="absolute top-3 right-3 px-2.5 py-1 rounded-[4px] bg-ink text-white border border-line text-[12px] font-bold">
              Table {tableNumber}
            </span>
          )}
        </div>

        {/* Venue Header with overlapping Brand Crest */}
        <div className="px-4 pt-3 pb-4 flex items-center gap-3.5">
          <div className="-mt-10 relative z-10 w-16 h-16 rounded-[10px] bg-white border-2 border-white flex items-center justify-center shrink-0">
            <BrandLogo className="w-14 h-14" />
          </div>
          <div className="min-w-0">
            <h1 className="font-serif text-[22px] leading-tight text-white truncate">
              {settings.name}
            </h1>
            <p className="text-[13px] text-linen truncate mt-0.5">{settings.tagline}</p>
          </div>
        </div>

        {/* Main Content Stack */}
        <main className="px-4 pb-6 grid gap-3 flex-1 content-start">
          {/* Loyalty Stamp Card */}
          {config.loyaltyEnabled && (
            <section
              aria-label="Loyalty stamp card"
              className="bg-white text-ink border border-line rounded-[6px] p-4 grid gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[14px] font-bold text-ink">
                    {pass
                      ? `${currentStamps} / ${stampsTarget} stamps towards ${config.rewardTitle}`
                      : `Collect ${stampsTarget} stamps for ${config.rewardTitle}`}
                  </p>
                  {pass ? (
                    <p className="text-[12px] text-stone mt-0.5">
                      Welcome back, <b>{pass.firstName}</b> · Code{' '}
                      <span className="font-mono font-bold text-ink">{pass.memberCode}</span>
                    </p>
                  ) : (
                    <p className="text-[12px] text-stone mt-0.5">
                      Sign up in 15 seconds — no app download required.
                    </p>
                  )}
                </div>
                {pass && (
                  <button
                    type="button"
                    onClick={() => void handleRefreshPass()}
                    className="h-[30px] px-2.5 rounded-[4px] border border-line bg-canvas text-ink text-[11px] font-bold hover:bg-linen shrink-0"
                    disabled={refreshingPass}
                  >
                    {refreshingPass ? 'Syncing…' : 'Sync'}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2" aria-hidden="true">
                {stampSlots.map((filled, idx) => (
                  <span
                    key={idx}
                    className={`w-7 h-7 rounded-full border flex items-center justify-center text-[12px] font-bold ${
                      filled
                        ? 'bg-crimson border-crimson text-white'
                        : 'bg-canvas border-line text-stone'
                    }`}
                  >
                    {filled ? '✓' : idx + 1}
                  </span>
                ))}
              </div>

              {pass?.rewardReady && (
                <div className="p-2.5 rounded-[4px] bg-ok text-white text-[13px] font-bold">
                  Reward unlocked! Show your pass QR at the till for {config.rewardTitle}
                  {config.rewardDiscountMinor > 0
                    ? ` (−${formatMoney(config.rewardDiscountMinor, sym)})`
                    : ''}
                  .
                </div>
              )}

              {pass ? (
                <button
                  type="button"
                  onClick={() => setSheet('pass')}
                  className="h-[46px] w-full rounded-[4px] bg-ink text-white font-bold text-[14px] hover:bg-crimson-d transition-colors"
                >
                  Show Member Pass QR
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSheet('welcome')}
                  className="h-[46px] w-full rounded-[4px] bg-ink text-white font-bold text-[14px] hover:bg-crimson-d transition-colors"
                >
                  Start Collecting Stamps
                </button>
              )}
            </section>
          )}

          {/* Action Cards */}
          <Link
            href={menuHref}
            className="bg-white text-ink border border-line rounded-[6px] px-4 py-3.5 min-h-[58px] flex items-center justify-between gap-3 hover:bg-linen transition-colors"
          >
            <div className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-[4px] bg-linen border border-line flex items-center justify-center font-bold text-crimson text-[15px]">
                M
              </span>
              <div>
                <div className="font-bold text-[15px] leading-tight">View Menu &amp; Order</div>
                <div className="text-[12px] text-stone">
                  {tableNumber ? `Order straight to Table ${tableNumber}` : 'Browse dishes, allergens & prices'}
                </div>
              </div>
            </div>
            <span className="text-stone font-bold">→</span>
          </Link>

          {settings.featureFlags.serviceCalls && (
            <button
              type="button"
              onClick={() => setCallStaffOpen(true)}
              className="bg-white text-ink border border-line rounded-[6px] px-4 py-3.5 min-h-[58px] flex items-center justify-between gap-3 hover:bg-linen transition-colors text-left"
            >
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-[4px] bg-crimson text-white flex items-center justify-center font-bold text-[13px]">
                  Bell
                </span>
                <div>
                  <div className="font-bold text-[15px] leading-tight">
                    Call Staff / Ask for Bill
                  </div>
                  <div className="text-[12px] text-stone">
                    {tableNumber
                      ? `Alert our team to Table ${tableNumber}`
                      : 'Request waiter, water, cutlery or bill'}
                  </div>
                </div>
              </div>
              <span className="text-stone font-bold">→</span>
            </button>
          )}

          {hub.wifiConfigured && (
            <button
              type="button"
              onClick={() => setSheet('wifi')}
              className="bg-white text-ink border border-line rounded-[6px] px-4 py-3.5 min-h-[58px] flex items-center justify-between gap-3 hover:bg-linen transition-colors text-left"
            >
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-[4px] bg-ok text-white flex items-center justify-center font-bold text-[14px]">
                  WiFi
                </span>
                <div>
                  <div className="font-bold text-[15px] leading-tight">
                    Connect to {config.wifiSsid}
                  </div>
                  <div className="text-[12px] text-stone">
                    1-tap iPhone profile, password copy &amp; QR
                  </div>
                </div>
              </div>
              <span className="text-stone font-bold">→</span>
            </button>
          )}

          {settings.featureFlags.reservations && (
            <Link
              href="/reservations"
              className="bg-white text-ink border border-line rounded-[6px] px-4 py-3.5 min-h-[58px] flex items-center justify-between gap-3 hover:bg-linen transition-colors"
            >
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-[4px] bg-linen border border-line flex items-center justify-center font-bold text-ink text-[15px]">
                  R
                </span>
                <div>
                  <div className="font-bold text-[15px] leading-tight">Book Your Next Table</div>
                  <div className="text-[12px] text-stone">Live floor plan &amp; instant confirmation</div>
                </div>
              </div>
              <span className="text-stone font-bold">→</span>
            </Link>
          )}

          {config.enableSudoku && (
            <button
              type="button"
              onClick={() => setSheet('sudoku')}
              className="bg-white text-ink border border-line rounded-[6px] px-4 py-3.5 min-h-[58px] flex items-center justify-between gap-3 hover:bg-linen transition-colors text-left"
            >
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-[4px] bg-linen border border-line flex items-center justify-center font-bold text-ink text-[15px]">
                  9×9
                </span>
                <div>
                  <div className="font-bold text-[15px] leading-tight">Play Sudoku</div>
                  <div className="text-[12px] text-stone">Quick puzzle while your dishes are freshly cooked</div>
                </div>
              </div>
              <span className="text-stone font-bold">→</span>
            </button>
          )}

          {config.enableSuggestionBox && (
            <button
              type="button"
              onClick={() => {
                setFbResult(null);
                setFbError(null);
                setSheet('feedback');
              }}
              className="bg-white text-ink border border-line rounded-[6px] px-4 py-3.5 min-h-[58px] flex items-center justify-between gap-3 hover:bg-linen transition-colors text-left"
            >
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-[4px] bg-linen border border-line flex items-center justify-center font-bold text-ink text-[15px]">
                  ★
                </span>
                <div>
                  <div className="font-bold text-[15px] leading-tight">Suggestion Box</div>
                  <div className="text-[12px] text-stone">Tell our team how we can make today even better</div>
                </div>
              </div>
              <span className="text-stone font-bold">→</span>
            </button>
          )}
        </main>

        <footer className="px-4 py-3 bg-crimson-d text-linen text-[12px] flex items-center justify-between">
          <Link href="/" className="underline">
            Main website
          </Link>
          {hub.activeOffersCount > 0 && (
            <Link href="/offers" className="underline">
              {hub.activeOffersCount} current offer{hub.activeOffersCount === 1 ? '' : 's'}
            </Link>
          )}
          <Link href="/privacy" className="underline">
            Privacy notice
          </Link>
        </footer>
      </div>

      {/* Sheet 1: Welcome Wi-Fi & Rewards Opt-In Gate */}
      {sheet === 'welcome' && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Join Guest Wi-Fi and Rewards"
        >
          <div className="w-full max-w-[460px] bg-crimson text-white p-5 sm:rounded-[6px] border border-crimson-d max-h-[95vh] overflow-y-auto">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleJustWifi}
                className="w-9 h-9 rounded-[4px] border border-white/40 text-white font-bold text-[18px]"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="text-center mb-4">
              <div className="w-12 h-12 rounded-full bg-white text-crimson font-bold text-[13px] flex items-center justify-center mx-auto mb-2">
                WiFi
              </div>
              <h2 className="font-serif text-[26px] leading-tight">
                {hub.wifiConfigured ? 'Join the Wi-Fi' : 'Join Rewards'}
              </h2>
              <p className="text-[14px] text-linen mt-1">
                Add your name and email to start earning stamps ({stampsTarget} stamps ={' '}
                {config.rewardTitle}).
              </p>
            </div>

            {enrollError && (
              <div className="mb-3 p-3 rounded-[4px] bg-white text-crimson text-[13px] font-bold">
                {enrollError}
              </div>
            )}

            <form onSubmit={(e) => void handleEnroll(e)} className="grid gap-3">
              <input
                required
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Your name"
                aria-label="Your name"
                className="h-[46px] px-3.5 rounded-[4px] bg-white text-ink border border-line text-[15px]"
              />
              <input
                required
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="Email address"
                aria-label="Email address"
                className="h-[46px] px-3.5 rounded-[4px] bg-white text-ink border border-line text-[15px]"
              />
              <div>
                <p className="text-[12px] text-linen mb-1">
                  Leave your birthday if you&apos;d like a birthday treat (optional)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={bMonth}
                    onChange={(e) => setBMonth(e.target.value)}
                    aria-label="Birth month"
                    className="h-[44px] px-3 rounded-[4px] bg-white text-ink border border-line text-[14px]"
                  >
                    <option value="">Month</option>
                    {MONTHS.map((m, idx) => (
                      <option key={m} value={idx + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <select
                    value={bDay}
                    onChange={(e) => setBDay(e.target.value)}
                    aria-label="Birth day"
                    className="h-[44px] px-3 rounded-[4px] bg-white text-ink border border-line text-[14px]"
                  >
                    <option value="">Day</option>
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-[13px] text-white cursor-pointer py-1">
                <input
                  type="checkbox"
                  checked={marketingConsent}
                  onChange={(e) => setMarketingConsent(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-ink"
                />
                <span>Email me occasional offers from {settings.name}.</span>
              </label>

              <button
                type="submit"
                disabled={enrolling}
                className="h-[50px] w-full rounded-[4px] bg-white text-ink font-bold text-[15px] hover:bg-linen transition-colors"
              >
                {enrolling
                  ? 'Setting up pass…'
                  : hub.wifiConfigured
                    ? 'Join Wi-Fi & Start Earning Rewards'
                    : 'Start Earning Rewards'}
              </button>

              <button
                type="button"
                onClick={handleJustWifi}
                className="h-[44px] w-full rounded-[4px] border border-white/60 text-white font-bold text-[14px] hover:bg-crimson-d"
              >
                {hub.wifiConfigured ? 'Just the Wi-Fi' : 'Skip for now'}
              </button>

              <p className="text-center text-[11.5px] text-linen pt-1">
                By continuing you confirm you&apos;re 13+.{' '}
                <Link href="/privacy" className="underline font-bold">
                  Privacy notice
                </Link>
              </p>
            </form>
          </div>
        </div>
      )}

      {/* Sheet 2: Member Pass QR */}
      {sheet === 'pass' && pass && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Member Loyalty Pass"
        >
          <div className="w-full max-w-[440px] bg-white text-ink p-5 sm:rounded-[6px] border border-line grid gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-[22px] text-ink">{settings.name} Pass</h2>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[4px] border border-line text-ink font-bold text-[18px]"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="bg-canvas border border-line rounded-[4px] p-4 grid justify-items-center gap-2">
              <QrCodeSvg value={pass.memberCode} size={184} label={`Member code ${pass.memberCode}`} />
              <div className="font-mono text-[22px] font-bold tracking-[0.12em] text-ink">
                {pass.memberCode}
              </div>
              <p className="text-[13px] text-stone text-center">
                Show this code at the till to collect a stamp or redeem rewards.
              </p>
            </div>
            <div className="flex items-center justify-between text-[14px] border-t border-line pt-3">
              <span>
                Balance: <b>{pass.stamps}</b> / {pass.stampsTarget} stamps
              </span>
              <button
                type="button"
                onClick={() => void handleRefreshPass()}
                className="h-[36px] px-3 rounded-[4px] border border-line bg-linen font-bold text-[13px]"
                disabled={refreshingPass}
              >
                {refreshingPass ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sheet 3: Guest Wi-Fi Connect */}
      {sheet === 'wifi' && hub.wifiConfigured && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Connect to Guest Wi-Fi"
        >
          <div className="w-full max-w-[440px] bg-white text-ink p-5 sm:rounded-[6px] border border-line grid gap-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-[22px] text-ink">Guest Wi-Fi</h2>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[4px] border border-line text-ink font-bold text-[18px]"
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="bg-canvas border border-line rounded-[4px] p-3.5 grid gap-2 text-[14px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-stone">Network</span>
                <b className="font-mono text-ink">{config.wifiSsid}</b>
              </div>
              {config.wifiSecurity !== 'nopass' && config.wifiPassword && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone">Password</span>
                  <b className="font-mono text-ink break-all">{config.wifiPassword}</b>
                </div>
              )}
            </div>

            <div className="grid gap-2">
              {config.wifiSecurity !== 'nopass' && config.wifiPassword && (
                <button
                  type="button"
                  onClick={() => void handleCopyWifiPassword()}
                  className="btn w-full justify-center"
                >
                  {wifiCopied ? 'Password Copied!' : 'Copy Wi-Fi Password'}
                </button>
              )}
              <a
                href={mobileConfigUrl}
                className="btn ghost w-full justify-center text-center"
              >
                Install iPhone / iPad Wi-Fi Profile
              </a>
            </div>

            {wifiQrString && (
              <div className="border-t border-line pt-3 grid justify-items-center gap-2">
                <p className="text-[12px] text-stone">
                  Or scan with another phone&apos;s camera to join directly:
                </p>
                <QrCodeSvg value={wifiQrString} size={156} label={`Wi-Fi QR for ${config.wifiSsid}`} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sheet 4: Sudoku */}
      {sheet === 'sudoku' && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Play Sudoku"
        >
          <div className="w-full max-w-[440px] bg-white text-ink p-4 sm:p-5 sm:rounded-[6px] border border-line grid gap-3 max-h-[95vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-[22px] text-ink">Table Sudoku</h2>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[4px] border border-line text-ink font-bold text-[18px]"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <SudokuMiniGame />
          </div>
        </div>
      )}

      {/* Sheet 5: Suggestion Box */}
      {sheet === 'feedback' && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Suggestion Box"
        >
          <div className="w-full max-w-[440px] bg-white text-ink p-5 sm:rounded-[6px] border border-line grid gap-3 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-[22px] text-ink">Suggestion Box</h2>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[4px] border border-line text-ink font-bold text-[18px]"
                aria-label="Close"
              >
                ×
              </button>
            </div>

            {fbResult ? (
              <div className="grid gap-3 py-2">
                <div className="p-3 rounded-[4px] bg-ok text-white text-[14px] font-bold">
                  Thank you for your feedback! Our team reads every note.
                </div>
                {fbResult.showGoogleReview && fbResult.googleReviewUrl && (
                  <div className="bg-canvas border border-line rounded-[4px] p-4 grid gap-2">
                    <p className="text-[14px] font-semibold text-ink">
                      Glad you enjoyed your visit! A quick Google review helps local guests find us.
                    </p>
                    <a
                      href={fbResult.googleReviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn w-full justify-center"
                    >
                      Leave a Google Review
                    </a>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setSheet('none')}
                  className="btn ghost w-full justify-center"
                >
                  Back to Hub
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleFeedbackSubmit(e)} className="grid gap-3">
                {fbError && (
                  <div className="p-2.5 rounded-[4px] border border-crimson text-crimson text-[13px] font-semibold">
                    {fbError}
                  </div>
                )}
                <div>
                  <span className="text-[12px] font-bold uppercase tracking-[0.08em] text-stone block mb-1.5">
                    How was your experience?
                  </span>
                  <div className="flex gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setFbRating(star)}
                        className={`flex-1 h-[42px] rounded-[4px] border font-bold text-[15px] ${
                          fbRating >= star
                            ? 'bg-crimson border-crimson text-white'
                            : 'bg-canvas border-line text-stone'
                        }`}
                        aria-label={`${star} stars`}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-[12px] font-bold uppercase tracking-[0.08em] text-stone block mb-1.5">
                    Topic
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {FEEDBACK_CATEGORIES.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => setFbCategory(c.value)}
                        className={`h-[34px] px-3 rounded-[4px] border text-[12.5px] font-bold ${
                          fbCategory === c.value
                            ? 'bg-ink border-ink text-white'
                            : 'bg-canvas border-line text-ink'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="field">
                  <span>Your note *</span>
                  <textarea
                    required
                    minLength={3}
                    maxLength={1200}
                    rows={3}
                    value={fbMessage}
                    onChange={(e) => setFbMessage(e.target.value)}
                    placeholder="Dish request, music volume, table comfort, or a shout-out for staff…"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="field">
                    <span>Name (optional)</span>
                    <input
                      value={fbName}
                      onChange={(e) => setFbName(e.target.value)}
                      placeholder={pass?.firstName ?? 'Guest'}
                    />
                  </label>
                  <label className="field">
                    <span>Email (optional)</span>
                    <input
                      type="email"
                      value={fbEmail}
                      onChange={(e) => setFbEmail(e.target.value)}
                      placeholder="For reply"
                    />
                  </label>
                </div>

                <button type="submit" disabled={fbSubmitting} className="btn w-full justify-center">
                  {fbSubmitting ? 'Sending…' : 'Send Feedback'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
      {settings.featureFlags.serviceCalls && (
        <CallStaffSheet
          open={callStaffOpen}
          onClose={() => setCallStaffOpen(false)}
          tableNumber={tableNumber}
          qrSig={sigParam}
        />
      )}
    </div>
  );
}
