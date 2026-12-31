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
import { Icon } from '@/components/Icon';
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
      <div className="min-h-screen bg-linen flex items-center justify-center p-6">
        <div className="bg-white border border-line rounded-[16px] p-6 w-full max-w-[440px] text-center">
          <p className="text-[14px] text-stone font-semibold">Loading guest hub…</p>
        </div>
      </div>
    );
  }

  if (error || !hub) {
    return (
      <div className="min-h-screen bg-linen flex items-center justify-center p-6">
        <div className="bg-white border border-line rounded-[16px] p-6 w-full max-w-[440px] text-center grid gap-3">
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
      <div className="min-h-screen bg-linen flex items-center justify-center p-6">
        <div className="bg-white border border-line rounded-[16px] p-6 w-full max-w-[440px] text-center grid gap-3">
          <BrandLogo
            logoUrl={hub.settings.siteConfig?.logoUrl}
            alt={hub.settings.name}
            className="w-14 h-14 mx-auto"
          />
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
  const stampProgressPct = Math.min(100, Math.round((currentStamps / Math.max(1, stampsTarget)) * 100));
  const stampCols = stampsTarget <= 8 ? 4 : 5;
  const sym = settings.currencySymbol;
  const mobileConfigUrl = `${getPublicApiUrl()}/api/v1/hub/wifi.mobileconfig`;
  const wifiQrString = config.wifiSsid
    ? buildWifiQrString(config.wifiSsid, config.wifiPassword, config.wifiSecurity)
    : '';
  const hasQuickUtils = settings.featureFlags.serviceCalls || hub.wifiConfigured;
  const hasTwoQuickUtils = settings.featureFlags.serviceCalls && hub.wifiConfigured;
  const hasSecondaryItems =
    settings.featureFlags.reservations ||
    hub.activeOffersCount > 0 ||
    config.enableSudoku ||
    config.enableSuggestionBox;

  return (
    <div className="min-h-screen bg-linen sm:py-8 sm:px-4 flex justify-center items-start">
      <div className="w-full max-w-[440px] min-h-screen sm:min-h-0 bg-canvas text-ink sm:rounded-[20px] sm:border sm:border-line sm:shadow-[0_12px_36px_rgba(17,19,24,0.06)] flex flex-col overflow-hidden">
        {/* Editorial Venue Header */}
        {config.heroImageUrl ? (
          <header className="bg-white border-b border-line">
            <div className="relative h-[164px] bg-ink overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={config.heroImageUrl}
                alt={settings.name}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
              {tableNumber && (
                <span className="absolute top-3 right-3 px-2.5 py-1 rounded-[8px] bg-white/95 text-ink border border-line text-[12px] font-semibold num">
                  Table {tableNumber}
                </span>
              )}
            </div>
            <div className="px-5 py-4 flex items-center gap-3.5">
              <div className="-mt-9 relative z-10 w-[56px] h-[56px] rounded-[12px] bg-white p-0.5 border border-line shadow-sm shrink-0 flex items-center justify-center">
                <BrandLogo
                  logoUrl={settings.siteConfig?.logoUrl}
                  alt={settings.name}
                  className="w-[52px] h-[52px]"
                />
              </div>
              <div className="min-w-0">
                <h1 className="font-serif text-[22px] leading-tight font-semibold text-ink truncate">
                  {settings.name}
                </h1>
                <p className="text-[13.5px] text-stone truncate mt-0.5">{settings.tagline}</p>
              </div>
            </div>
          </header>
        ) : (
          <header className="bg-white border-b border-line">
            <div className="h-[3px] bg-crimson" />
            <div className="px-5 py-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <BrandLogo
                  logoUrl={settings.siteConfig?.logoUrl}
                  alt={settings.name}
                  className="w-[52px] h-[52px] shrink-0"
                />
                <div className="min-w-0">
                  <h1 className="font-serif text-[23px] leading-tight font-semibold text-ink truncate">
                    {settings.name}
                  </h1>
                  <p className="text-[13.5px] text-stone truncate mt-0.5">{settings.tagline}</p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-[8px] bg-canvas border border-line text-[12px] whitespace-nowrap shrink-0 num ${
                  tableNumber ? 'font-semibold text-ink' : 'font-medium text-stone'
                }`}
              >
                {tableNumber ? `Table ${tableNumber}` : 'Table hub'}
              </span>
            </div>
          </header>
        )}

        {/* Main Content Stack */}
        <main className="px-4 py-5 grid gap-4 flex-1 content-start">
          {/* Primary CTA: Menu & Table Ordering */}
          <Link
            href={menuHref}
            className="bg-crimson text-white rounded-[14px] px-4 py-4 min-h-[72px] flex items-center justify-between gap-3 hover:bg-crimson-d transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-10 h-10 rounded-[10px] bg-white/15 flex items-center justify-center shrink-0">
                <Icon name="utensils" className="ic w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-[16px] font-semibold leading-tight">
                  View menu &amp; order
                </div>
                <div className="text-[13px] text-white/85 truncate mt-0.5">
                  {tableNumber
                    ? `Order straight to Table ${tableNumber}`
                    : 'Browse dishes, allergens & prices'}
                </div>
              </div>
            </div>
            <Icon name="chevron" className="ic w-5 h-5 text-white/85 shrink-0" />
          </Link>

          {/* Quick Table Utilities: Call Staff & Guest Wi-Fi */}
          {hasQuickUtils && (
            <div className={`grid gap-3 ${hasTwoQuickUtils ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {settings.featureFlags.serviceCalls && (
                <button
                  type="button"
                  onClick={() => setCallStaffOpen(true)}
                  className={`bg-white text-ink border border-line rounded-[14px] p-3.5 min-h-[76px] hover:border-ink/30 transition-colors text-left ${
                    hasTwoQuickUtils
                      ? 'flex flex-col justify-between gap-2.5'
                      : 'flex items-center justify-between gap-3'
                  }`}
                >
                  <div className={hasTwoQuickUtils ? 'grid gap-2.5' : 'flex items-center gap-3 min-w-0'}>
                    <span className="w-9 h-9 rounded-[10px] bg-canvas border border-line text-crimson flex items-center justify-center shrink-0">
                      <Icon name="bell" className="ic w-[18px] h-[18px]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14.5px] font-semibold text-ink leading-snug">
                        Call staff &amp; bill
                      </div>
                      <div className="text-[12px] text-stone truncate mt-0.5">
                        {tableNumber ? `Table ${tableNumber} service` : 'Waiter, water or bill'}
                      </div>
                    </div>
                  </div>
                  {!hasTwoQuickUtils && (
                    <Icon name="chevron" className="ic w-4 h-4 text-stone shrink-0" />
                  )}
                </button>
              )}

              {hub.wifiConfigured && (
                <button
                  type="button"
                  onClick={() => setSheet('wifi')}
                  className={`bg-white text-ink border border-line rounded-[14px] p-3.5 min-h-[76px] hover:border-ink/30 transition-colors text-left ${
                    hasTwoQuickUtils
                      ? 'flex flex-col justify-between gap-2.5'
                      : 'flex items-center justify-between gap-3'
                  }`}
                >
                  <div className={hasTwoQuickUtils ? 'grid gap-2.5 min-w-0' : 'flex items-center gap-3 min-w-0'}>
                    <span className="w-9 h-9 rounded-[10px] bg-ok/10 text-ok flex items-center justify-center shrink-0">
                      <Icon name="wifi" className="ic w-[18px] h-[18px]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14.5px] font-semibold text-ink leading-snug">
                        Free Wi-Fi
                      </div>
                      <div className="text-[12px] text-stone truncate mt-0.5">
                        {config.wifiSsid}
                      </div>
                    </div>
                  </div>
                  {!hasTwoQuickUtils && (
                    <Icon name="chevron" className="ic w-4 h-4 text-stone shrink-0" />
                  )}
                </button>
              )}
            </div>
          )}

          {/* Loyalty Stamp Card */}
          {config.loyaltyEnabled && (
            <section
              aria-label="Loyalty stamp card"
              className="bg-white text-ink border border-line rounded-[14px] p-4 grid gap-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-[10px] bg-canvas border border-line text-crimson flex items-center justify-center shrink-0 mt-0.5">
                    <Icon name="gift" className="ic w-[18px] h-[18px]" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-ink leading-snug">
                      {pass
                        ? `${currentStamps} of ${stampsTarget} stamps`
                        : `Collect ${stampsTarget} stamps`}
                    </p>
                    <p className="text-[13px] text-stone mt-0.5">
                      {config.rewardTitle}
                    </p>
                    {pass ? (
                      <p className="text-[12px] text-stone mt-1">
                        {pass.firstName} · Code{' '}
                        <span className="font-mono font-semibold text-ink">{pass.memberCode}</span>
                      </p>
                    ) : (
                      <p className="text-[12px] text-stone mt-1">
                        Join in 15 seconds — no app download required
                      </p>
                    )}
                  </div>
                </div>
                {pass && (
                  <button
                    type="button"
                    onClick={() => void handleRefreshPass()}
                    className="h-[32px] px-2.5 rounded-[8px] border border-line bg-canvas text-ink text-[12px] font-medium hover:bg-linen transition-colors shrink-0"
                    disabled={refreshingPass}
                  >
                    {refreshingPass ? 'Syncing…' : 'Sync'}
                  </button>
                )}
              </div>

              <div
                className="grid gap-2 py-0.5"
                style={{ gridTemplateColumns: `repeat(${stampCols}, minmax(0, 1fr))` }}
                aria-hidden="true"
              >
                {stampSlots.map((filled, idx) => (
                  <span
                    key={idx}
                    className={`mx-auto w-9 h-9 rounded-full flex items-center justify-center text-[12.5px] font-semibold num ${
                      filled
                        ? 'bg-crimson text-white'
                        : 'bg-canvas border border-dashed border-line text-stone'
                    }`}
                  >
                    {filled ? <Icon name="check" className="ic w-4 h-4" /> : idx + 1}
                  </span>
                ))}
              </div>

              <div className="h-1 rounded-full bg-linen overflow-hidden" aria-hidden="true">
                <div
                  className="h-full bg-crimson rounded-full transition-[width] duration-300"
                  style={{ width: `${stampProgressPct}%` }}
                />
              </div>

              {pass?.rewardReady && (
                <div className="p-3 rounded-[10px] bg-ok/10 border border-ok/30 text-ok text-[13px] font-semibold">
                  Reward unlocked — show your pass QR at the till for {config.rewardTitle}
                  {config.rewardDiscountMinor > 0
                    ? ` (−${formatMoney(config.rewardDiscountMinor, sym)})`
                    : ''}
                </div>
              )}

              {pass ? (
                <button
                  type="button"
                  onClick={() => setSheet('pass')}
                  className="h-[46px] w-full rounded-[10px] bg-ink text-white font-semibold text-[14px] hover:bg-crimson transition-colors"
                >
                  Show member pass QR
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSheet('welcome')}
                  className="h-[46px] w-full rounded-[10px] bg-ink text-white font-semibold text-[14px] hover:bg-crimson transition-colors"
                >
                  Start collecting stamps
                </button>
              )}
            </section>
          )}

          {/* Grouped Secondary Actions */}
          {hasSecondaryItems && (
            <section aria-label="More at your table" className="grid gap-1.5">
              <h2 className="text-[12.5px] font-medium text-stone px-1">More at your table</h2>
              <div className="bg-white border border-line rounded-[14px] divide-y divide-line overflow-hidden">
                {settings.featureFlags.reservations && (
                  <Link
                    href="/reservations"
                    className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-canvas transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-[10px] bg-canvas border border-line text-ink flex items-center justify-center shrink-0">
                        <Icon name="calendar" className="ic w-[18px] h-[18px]" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-semibold text-ink leading-tight">
                          Book your next table
                        </div>
                        <div className="text-[12.5px] text-stone truncate mt-0.5">
                          Live floor plan &amp; instant confirmation
                        </div>
                      </div>
                    </div>
                    <Icon name="chevron" className="ic w-4 h-4 text-stone shrink-0" />
                  </Link>
                )}

                {hub.activeOffersCount > 0 && (
                  <Link
                    href="/offers"
                    className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-canvas transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-[10px] bg-canvas border border-line text-ink flex items-center justify-center shrink-0">
                        <Icon name="tag" className="ic w-[18px] h-[18px]" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-semibold text-ink leading-tight">
                          Current offers
                        </div>
                        <div className="text-[12.5px] text-stone truncate mt-0.5">
                          House specials &amp; seasonal bundles
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[12px] font-medium text-stone num">
                        {hub.activeOffersCount} active
                      </span>
                      <Icon name="chevron" className="ic w-4 h-4 text-stone" />
                    </div>
                  </Link>
                )}

                {config.enableSudoku && (
                  <button
                    type="button"
                    onClick={() => setSheet('sudoku')}
                    className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-canvas transition-colors text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-[10px] bg-canvas border border-line text-ink flex items-center justify-center shrink-0">
                        <Icon name="grid" className="ic w-[18px] h-[18px]" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-semibold text-ink leading-tight">
                          Play Sudoku
                        </div>
                        <div className="text-[12.5px] text-stone truncate mt-0.5">
                          Quick puzzle while dishes are freshly cooked
                        </div>
                      </div>
                    </div>
                    <Icon name="chevron" className="ic w-4 h-4 text-stone shrink-0" />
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
                    className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-canvas transition-colors text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-[10px] bg-canvas border border-line text-ink flex items-center justify-center shrink-0">
                        <Icon name="message" className="ic w-[18px] h-[18px]" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-semibold text-ink leading-tight">
                          Suggestion box
                        </div>
                        <div className="text-[12.5px] text-stone truncate mt-0.5">
                          Tell our team how we can make today even better
                        </div>
                      </div>
                    </div>
                    <Icon name="chevron" className="ic w-4 h-4 text-stone shrink-0" />
                  </button>
                )}
              </div>
            </section>
          )}
        </main>

        <footer className="px-5 py-4 border-t border-line bg-canvas text-stone text-[12.5px] flex items-center justify-between gap-4">
          <Link href="/" className="hover:text-ink transition-colors">
            Main website
          </Link>
          <Link href="/privacy" className="hover:text-ink transition-colors">
            Privacy notice
          </Link>
        </footer>
      </div>

      {/* Sheet 1: Welcome Wi-Fi & Rewards Opt-In Gate */}
      {sheet === 'welcome' && (
        <div
          className="fixed inset-0 z-50 bg-ink/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Join Guest Wi-Fi and Rewards"
        >
          <div className="w-full max-w-[440px] bg-white text-ink p-5 rounded-t-[18px] sm:rounded-[16px] border border-line max-h-[95vh] overflow-y-auto">
            <div className="w-10 h-1 rounded-full bg-line mx-auto mb-3 sm:hidden" />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleJustWifi}
                className="w-9 h-9 rounded-[10px] border border-line text-stone hover:text-ink flex items-center justify-center"
                aria-label="Close"
              >
                <Icon name="x" className="ic w-4 h-4" />
              </button>
            </div>
            <div className="text-center mb-4">
              <div className="w-11 h-11 rounded-[12px] bg-crimson/10 text-crimson flex items-center justify-center mx-auto mb-3">
                <Icon name={hub.wifiConfigured ? 'wifi' : 'gift'} className="ic w-5 h-5" />
              </div>
              <h2 className="font-serif text-[24px] leading-tight text-ink">
                {hub.wifiConfigured ? 'Join the Wi-Fi' : 'Join rewards'}
              </h2>
              <p className="text-[14px] text-stone mt-1.5">
                Add your name and email to start earning stamps ({stampsTarget} stamps ={' '}
                {config.rewardTitle}).
              </p>
            </div>

            {enrollError && (
              <div className="mb-3 p-3 rounded-[10px] bg-crimson/10 border border-crimson/30 text-crimson text-[13px] font-semibold">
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
                className="h-[46px] px-3.5 rounded-[10px] bg-canvas text-ink border border-line text-[15px]"
              />
              <input
                required
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="Email address"
                aria-label="Email address"
                className="h-[46px] px-3.5 rounded-[10px] bg-canvas text-ink border border-line text-[15px]"
              />
              <div>
                <p className="text-[12.5px] text-stone mb-1.5">
                  Birthday treat — optional
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={bMonth}
                    onChange={(e) => setBMonth(e.target.value)}
                    aria-label="Birth month"
                    className="h-[44px] px-3 rounded-[10px] bg-canvas text-ink border border-line text-[14px]"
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
                    className="h-[44px] px-3 rounded-[10px] bg-canvas text-ink border border-line text-[14px]"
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

              <label className="flex items-start gap-2.5 text-[13px] text-stone cursor-pointer py-1">
                <input
                  type="checkbox"
                  checked={marketingConsent}
                  onChange={(e) => setMarketingConsent(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-crimson"
                />
                <span>Email me occasional offers from {settings.name}.</span>
              </label>

              <button
                type="submit"
                disabled={enrolling}
                className="h-[48px] w-full rounded-[10px] bg-crimson text-white font-semibold text-[15px] hover:bg-crimson-d transition-colors"
              >
                {enrolling
                  ? 'Setting up pass…'
                  : hub.wifiConfigured
                    ? 'Join Wi-Fi & earn rewards'
                    : 'Start earning rewards'}
              </button>

              <button
                type="button"
                onClick={handleJustWifi}
                className="h-[44px] w-full rounded-[10px] border border-line text-ink font-medium text-[14px] hover:bg-canvas transition-colors"
              >
                {hub.wifiConfigured ? 'Just the Wi-Fi' : 'Skip for now'}
              </button>

              <p className="text-center text-[12px] text-stone pt-1">
                By continuing you confirm you&apos;re 13+.{' '}
                <Link href="/privacy" className="underline text-ink">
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
          className="fixed inset-0 z-50 bg-ink/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Member Loyalty Pass"
        >
          <div className="w-full max-w-[440px] bg-white text-ink p-5 rounded-t-[18px] sm:rounded-[16px] border border-line grid gap-4">
            <div className="w-10 h-1 rounded-full bg-line mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-[22px] text-ink">{settings.name} pass</h2>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[10px] border border-line text-stone hover:text-ink flex items-center justify-center"
                aria-label="Close"
              >
                <Icon name="x" className="ic w-4 h-4" />
              </button>
            </div>
            <div className="bg-canvas border border-line rounded-[12px] p-4 grid justify-items-center gap-2">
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
                Balance: <b className="num">{pass.stamps}</b> / {pass.stampsTarget} stamps
              </span>
              <button
                type="button"
                onClick={() => void handleRefreshPass()}
                className="h-[36px] px-3 rounded-[8px] border border-line bg-canvas font-medium text-[13px] hover:bg-linen transition-colors"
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
          className="fixed inset-0 z-50 bg-ink/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Connect to Guest Wi-Fi"
        >
          <div className="w-full max-w-[440px] bg-white text-ink p-5 rounded-t-[18px] sm:rounded-[16px] border border-line grid gap-4 max-h-[92vh] overflow-y-auto">
            <div className="w-10 h-1 rounded-full bg-line mx-auto sm:hidden" />
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-[10px] bg-ok/10 text-ok flex items-center justify-center shrink-0">
                  <Icon name="wifi" className="ic w-[18px] h-[18px]" />
                </span>
                <h2 className="font-serif text-[22px] text-ink">Guest Wi-Fi</h2>
              </div>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[10px] border border-line text-stone hover:text-ink flex items-center justify-center"
                aria-label="Close"
              >
                <Icon name="x" className="ic w-4 h-4" />
              </button>
            </div>

            <div className="bg-canvas border border-line rounded-[12px] p-3.5 grid gap-2.5 text-[14px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-stone">Network</span>
                <b className="font-mono text-ink">{config.wifiSsid}</b>
              </div>
              {config.wifiSecurity !== 'nopass' && config.wifiPassword && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                  <span className="text-stone">Password</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <b className="font-mono text-ink break-all">{config.wifiPassword}</b>
                    <button
                      type="button"
                      onClick={() => void handleCopyWifiPassword()}
                      className="w-8 h-8 rounded-[8px] border border-line bg-white text-ink flex items-center justify-center shrink-0 hover:bg-linen transition-colors"
                      aria-label="Copy password"
                    >
                      <Icon name={wifiCopied ? 'check' : 'copy'} className="ic w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="grid gap-2">
              {config.wifiSecurity !== 'nopass' && config.wifiPassword && (
                <button
                  type="button"
                  onClick={() => void handleCopyWifiPassword()}
                  className="h-[46px] w-full rounded-[10px] bg-ink text-white font-semibold text-[14px] hover:bg-crimson transition-colors flex items-center justify-center"
                >
                  {wifiCopied ? 'Password copied' : 'Copy Wi-Fi password'}
                </button>
              )}
              <a
                href={mobileConfigUrl}
                className="h-[46px] w-full rounded-[10px] border border-line bg-white text-ink font-medium text-[14px] hover:bg-canvas transition-colors flex items-center justify-center text-center"
              >
                Install iPhone / iPad profile
              </a>
            </div>

            {wifiQrString && (
              <div className="bg-canvas border border-line rounded-[12px] p-4 grid justify-items-center gap-2">
                <p className="text-[12.5px] text-stone text-center">
                  Or scan with your phone&apos;s camera to join directly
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
          className="fixed inset-0 z-50 bg-ink/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Play Sudoku"
        >
          <div className="w-full max-w-[440px] bg-white text-ink p-4 sm:p-5 rounded-t-[18px] sm:rounded-[16px] border border-line grid gap-3 max-h-[95vh] overflow-y-auto">
            <div className="w-10 h-1 rounded-full bg-line mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-[22px] text-ink">Table Sudoku</h2>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[10px] border border-line text-stone hover:text-ink flex items-center justify-center"
                aria-label="Close"
              >
                <Icon name="x" className="ic w-4 h-4" />
              </button>
            </div>
            <SudokuMiniGame />
          </div>
        </div>
      )}

      {/* Sheet 5: Suggestion Box */}
      {sheet === 'feedback' && (
        <div
          className="fixed inset-0 z-50 bg-ink/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Suggestion Box"
        >
          <div className="w-full max-w-[440px] bg-white text-ink p-5 rounded-t-[18px] sm:rounded-[16px] border border-line grid gap-3.5 max-h-[92vh] overflow-y-auto">
            <div className="w-10 h-1 rounded-full bg-line mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-[22px] text-ink">Suggestion box</h2>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[10px] border border-line text-stone hover:text-ink flex items-center justify-center"
                aria-label="Close"
              >
                <Icon name="x" className="ic w-4 h-4" />
              </button>
            </div>

            {fbResult ? (
              <div className="grid gap-3 py-2">
                <div className="p-3 rounded-[10px] bg-ok/10 border border-ok/30 text-ok text-[14px] font-semibold">
                  Thank you for your feedback. Our team reads every note.
                </div>
                {fbResult.showGoogleReview && fbResult.googleReviewUrl && (
                  <div className="bg-canvas border border-line rounded-[12px] p-4 grid gap-2.5">
                    <p className="text-[14px] font-semibold text-ink">
                      Glad you enjoyed your visit. A quick Google review helps local guests find us.
                    </p>
                    <a
                      href={fbResult.googleReviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-[46px] w-full rounded-[10px] bg-ink text-white font-semibold text-[14px] flex items-center justify-center hover:bg-crimson transition-colors"
                    >
                      Leave a Google review
                    </a>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setSheet('none')}
                  className="h-[44px] w-full rounded-[10px] border border-line text-ink font-medium text-[14px] hover:bg-canvas transition-colors"
                >
                  Back to hub
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleFeedbackSubmit(e)} className="grid gap-3">
                {fbError && (
                  <div className="p-2.5 rounded-[10px] bg-crimson/10 border border-crimson/30 text-crimson text-[13px] font-semibold">
                    {fbError}
                  </div>
                )}
                <div>
                  <span className="text-[13px] font-medium text-stone block mb-1.5">
                    How was your visit
                  </span>
                  <div className="flex gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setFbRating(star)}
                        className={`flex-1 h-[44px] rounded-[10px] border font-semibold text-[16px] transition-colors ${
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
                  <span className="text-[13px] font-medium text-stone block mb-1.5">
                    Topic
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {FEEDBACK_CATEGORIES.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => setFbCategory(c.value)}
                        className={`h-[36px] px-3 rounded-[8px] border text-[13px] font-medium transition-colors ${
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

                <button
                  type="submit"
                  disabled={fbSubmitting}
                  className="h-[48px] w-full rounded-[10px] bg-crimson text-white font-semibold text-[15px] hover:bg-crimson-d transition-colors"
                >
                  {fbSubmitting ? 'Sending…' : 'Send feedback'}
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
