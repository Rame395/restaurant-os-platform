'use client';

import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  PublicHubResponseSchema,
  HubFeedbackResponseSchema,
  type FeedbackCategory,
  type HubFeedbackResponse,
  type PublicHubResponse,
} from '@shabankyo/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { CallStaffSheet } from '@/components/CallStaffSheet';
import { Icon } from '@/components/Icon';
import { QrCodeSvg } from '@/components/QrCodeSvg';
import { SudokuMiniGame } from '@/components/SudokuMiniGame';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/env';

const FEEDBACK_CATEGORIES: Array<{ value: FeedbackCategory; label: string }> = [
  { value: 'FOOD', label: 'Food & Drink' },
  { value: 'SERVICE', label: 'Service' },
  { value: 'AMBIENCE', label: 'Atmosphere' },
  { value: 'IDEA', label: 'Suggestion' },
  { value: 'OTHER', label: 'Other' },
];

const RATING_LABELS = ['', 'Poor', 'Fair', 'Good', 'Great', 'Excellent'] as const;

type HubSheet = 'none' | 'wifi' | 'sudoku' | 'feedback';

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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<HubSheet>('none');
  const [callStaffOpen, setCallStaffOpen] = useState(false);

  // Wi-Fi copy feedback
  const [wifiCopied, setWifiCopied] = useState(false);

  // Suggestion box state
  const [fbRating, setFbRating] = useState<number>(5);
  const [fbCategory, setFbCategory] = useState<FeedbackCategory>('FOOD');
  const [fbMessage, setFbMessage] = useState('');
  const [fbName, setFbName] = useState('');
  const [fbEmail, setFbEmail] = useState('');
  const [fbSubmitting, setFbSubmitting] = useState(false);
  const [fbError, setFbError] = useState<string | null>(null);
  const [fbResult, setFbResult] = useState<HubFeedbackResponse | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const data = await apiFetch('/api/v1/hub/public', {
          schema: PublicHubResponseSchema,
        });
        if (!active) return;
        setHub(data);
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
  }, []);

  const menuHref = useMemo(() => {
    if (!tableNumber) return '/menu';
    const qs = new URLSearchParams({ table: String(tableNumber) });
    if (sigParam) qs.set('sig', sigParam);
    return `/menu?${qs.toString()}`;
  }, [tableNumber, sigParam]);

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
          guestName: fbName.trim() || null,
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
      <div className="hub-shell min-h-screen bg-linen flex items-center justify-center p-6">
        <div className="bg-white border border-line rounded-[16px] p-6 w-full max-w-[440px] text-center">
          <p className="text-[14px] text-stone font-semibold">Loading guest hub…</p>
        </div>
      </div>
    );
  }

  if (error || !hub) {
    return (
      <div className="hub-shell min-h-screen bg-linen flex items-center justify-center p-6">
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
      <div className="hub-shell min-h-screen bg-linen flex items-center justify-center p-6">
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
    <div className="hub-shell min-h-screen bg-linen sm:py-8 sm:px-4 flex justify-center items-start">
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

      {/* Sheet 1: Guest Wi-Fi Connect */}
      {sheet === 'wifi' && hub.wifiConfigured && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Connect to Guest Wi-Fi"
        >
          <div className="w-full max-w-[440px] bg-white text-[#18181B] p-6 rounded-t-[18px] sm:rounded-[16px] border border-[#D4D4D8] shadow-[0_20px_48px_rgba(0,0,0,0.22)] grid gap-4 max-h-[92vh] overflow-y-auto">
            <div className="w-10 h-1 rounded-full bg-[#D4D4D8] mx-auto sm:hidden" />
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-[10px] bg-ok/10 text-ok flex items-center justify-center shrink-0">
                  <Icon name="wifi" className="ic w-[18px] h-[18px]" />
                </span>
                <h2 className="font-serif text-[22px] text-[#18181B]">Guest Wi-Fi</h2>
              </div>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[10px] border border-[#D4D4D8] bg-[#FAFAFA] text-[#52525B] hover:text-[#18181B] hover:bg-[#F1F1F3] flex items-center justify-center transition-colors"
                aria-label="Close"
              >
                <Icon name="x" className="ic w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#FAFAFA] border border-[#D4D4D8] rounded-[12px] p-3.5 grid gap-2.5 text-[14px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#52525B]">Network</span>
                <b className="font-mono text-[#18181B]">{config.wifiSsid}</b>
              </div>
              {config.wifiSecurity !== 'nopass' && config.wifiPassword && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#D4D4D8]">
                  <span className="text-[#52525B]">Password</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <b className="font-mono text-[#18181B] break-all">{config.wifiPassword}</b>
                    <button
                      type="button"
                      onClick={() => void handleCopyWifiPassword()}
                      className="w-8 h-8 rounded-[8px] border border-[#D4D4D8] bg-white text-[#18181B] flex items-center justify-center shrink-0 hover:bg-[#F1F1F3] transition-colors"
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
                  className="h-[46px] w-full rounded-[10px] bg-[#18181B] text-white font-semibold text-[14px] hover:bg-crimson transition-colors flex items-center justify-center"
                >
                  {wifiCopied ? 'Password copied' : 'Copy Wi-Fi password'}
                </button>
              )}
              <a
                href={mobileConfigUrl}
                className="h-[46px] w-full rounded-[10px] border border-[#D4D4D8] bg-white text-[#18181B] font-medium text-[14px] hover:bg-[#FAFAFA] transition-colors flex items-center justify-center text-center"
              >
                Install iPhone / iPad profile
              </a>
            </div>

            {wifiQrString && (
              <div className="bg-[#FAFAFA] border border-[#D4D4D8] rounded-[12px] p-4 grid justify-items-center gap-2">
                <p className="text-[12.5px] text-[#52525B] text-center">
                  Or scan with your phone&apos;s camera to join directly
                </p>
                <QrCodeSvg value={wifiQrString} size={156} label={`Wi-Fi QR for ${config.wifiSsid}`} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sheet 2: Sudoku */}
      {sheet === 'sudoku' && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Play Sudoku"
        >
          <div className="w-full max-w-[440px] bg-white text-[#18181B] p-5 sm:p-6 rounded-t-[18px] sm:rounded-[16px] border border-[#D4D4D8] shadow-[0_20px_48px_rgba(0,0,0,0.22)] grid gap-3 max-h-[95vh] overflow-y-auto">
            <div className="w-10 h-1 rounded-full bg-[#D4D4D8] mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-[22px] text-[#18181B]">Table Sudoku</h2>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[10px] border border-[#D4D4D8] bg-[#FAFAFA] text-[#52525B] hover:text-[#18181B] hover:bg-[#F1F1F3] flex items-center justify-center transition-colors"
                aria-label="Close"
              >
                <Icon name="x" className="ic w-4 h-4" />
              </button>
            </div>
            <SudokuMiniGame />
          </div>
        </div>
      )}

      {/* Sheet 3: Suggestion Box */}
      {sheet === 'feedback' && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Suggestion Box"
        >
          <div className="w-full max-w-[440px] bg-white text-[#18181B] p-6 rounded-t-[18px] sm:rounded-[16px] border border-[#D4D4D8] shadow-[0_20px_48px_rgba(0,0,0,0.22)] grid gap-4 max-h-[92vh] overflow-y-auto">
            <div className="w-10 h-1 rounded-full bg-[#D4D4D8] mx-auto sm:hidden" />
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-serif text-[22px] leading-tight text-[#18181B]">Suggestion box</h2>
              <button
                type="button"
                onClick={() => setSheet('none')}
                className="w-9 h-9 rounded-[10px] border border-[#D4D4D8] bg-[#FAFAFA] text-[#52525B] hover:text-[#18181B] hover:bg-[#F1F1F3] flex items-center justify-center transition-colors"
                aria-label="Close"
              >
                <Icon name="x" className="ic w-4 h-4" />
              </button>
            </div>

            {fbResult ? (
              <div className="grid gap-3 py-1">
                <div className="p-3 rounded-[10px] bg-ok/10 border border-ok/30 text-ok text-[14px] font-semibold">
                  Thank you for your feedback. Our team reads every note.
                </div>
                {fbResult.showGoogleReview && fbResult.googleReviewUrl && (
                  <div className="bg-[#FAFAFA] border border-[#D4D4D8] rounded-[12px] p-4 grid gap-2.5">
                    <p className="text-[14px] font-semibold text-[#18181B]">
                      Glad you enjoyed your visit. A quick Google review helps local guests find us.
                    </p>
                    <a
                      href={fbResult.googleReviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-[46px] w-full rounded-[10px] bg-[#18181B] text-white font-semibold text-[14px] flex items-center justify-center hover:bg-crimson transition-colors"
                    >
                      Leave a Google review
                    </a>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setSheet('none')}
                  className="h-[44px] w-full rounded-[10px] border border-[#D4D4D8] bg-white text-[#18181B] font-medium text-[14px] hover:bg-[#FAFAFA] transition-colors"
                >
                  Back to hub
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleFeedbackSubmit(e)} className="grid gap-4">
                {fbError && (
                  <div className="p-3 rounded-[10px] bg-crimson/10 border border-crimson/30 text-crimson text-[13px] font-semibold">
                    {fbError}
                  </div>
                )}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[13px] font-semibold text-[#18181B]">
                      How was your visit
                    </span>
                    <span className="text-[12.5px] font-semibold text-[#52525B]">
                      {RATING_LABELS[fbRating]}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setFbRating(star)}
                        className={`flex-1 h-[46px] rounded-[10px] border font-semibold text-[18px] transition-colors ${
                          fbRating >= star
                            ? 'bg-crimson border-crimson text-white'
                            : 'bg-[#FAFAFA] border-[#D4D4D8] text-[#A1A1AA] hover:border-[#71717A]'
                        }`}
                        aria-label={`${star} stars`}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-[13px] font-semibold text-[#18181B] block mb-2">
                    Topic
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {FEEDBACK_CATEGORIES.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => setFbCategory(c.value)}
                        className={`h-[36px] px-3.5 rounded-[8px] border text-[13px] font-medium transition-colors ${
                          fbCategory === c.value
                            ? 'bg-[#18181B] border-[#18181B] text-white'
                            : 'bg-[#FAFAFA] border-[#D4D4D8] text-[#27272A] hover:border-[#71717A]'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="grid gap-1.5">
                  <span className="text-[13px] font-semibold text-[#18181B]">Your note *</span>
                  <textarea
                    required
                    minLength={3}
                    maxLength={1200}
                    rows={3}
                    value={fbMessage}
                    onChange={(e) => setFbMessage(e.target.value)}
                    placeholder="Dish request, music volume, table comfort, or a shout-out for staff…"
                    className="w-full min-h-[104px] rounded-[10px] border border-[#D4D4D8] bg-[#FAFAFA] px-3.5 py-2.5 text-[14.5px] text-[#18181B] placeholder:text-[#71717A] focus:bg-white focus:border-[#18181B] focus:outline-none resize-y transition-colors"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="grid gap-1.5">
                    <span className="text-[13px] font-semibold text-[#18181B]">
                      Name (optional)
                    </span>
                    <input
                      value={fbName}
                      onChange={(e) => setFbName(e.target.value)}
                      placeholder="Guest"
                      className="w-full h-[46px] rounded-[10px] border border-[#D4D4D8] bg-[#FAFAFA] px-3.5 text-[14.5px] text-[#18181B] placeholder:text-[#71717A] focus:bg-white focus:border-[#18181B] focus:outline-none transition-colors"
                    />
                  </label>
                  <label className="grid gap-1.5">
                    <span className="text-[13px] font-semibold text-[#18181B]">
                      Email (optional)
                    </span>
                    <input
                      type="email"
                      value={fbEmail}
                      onChange={(e) => setFbEmail(e.target.value)}
                      placeholder="For reply"
                      className="w-full h-[46px] rounded-[10px] border border-[#D4D4D8] bg-[#FAFAFA] px-3.5 text-[14.5px] text-[#18181B] placeholder:text-[#71717A] focus:bg-white focus:border-[#18181B] focus:outline-none transition-colors"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={fbSubmitting}
                  className="mt-1 h-[48px] w-full rounded-[10px] bg-crimson text-white font-semibold text-[15px] hover:bg-crimson-d transition-colors disabled:opacity-60"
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
