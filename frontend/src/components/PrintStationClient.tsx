'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthSessionResponseSchema,
  PrintJobViewSchema,
  PrintQueueResponseSchema,
  PrintRawBtResponseSchema,
  formatMoney,
  getDefaultLandingRoute,
  resolveEffectivePermissions,
  type AuthUser,
  type PrintJobStatus,
  type PrintJobView,
  type PrintQueueResponse,
} from '@shabankyo/shared';
import { StaffBar } from '@/components/StaffBar';
import { PendingOrdersBanner } from '@/components/PendingOrdersBanner';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/env';
import {
  cycleAlertVolume,
  formatAlertVolumeLabel,
  getAlertVolume,
  initKitchenAudioUnlock,
  playKitchenSound,
  type AlertVolume,
} from '@/lib/kitchen-audio';
import { connectRealtimeStream } from '@/lib/realtime';

const LS_AUTO_KEY = 'sbk_print_auto_v1';
const LS_AUTO_MODE_KEY = 'sbk_print_auto_mode_v1';
const LS_STATION_KEY = 'sbk_print_station_v1';
const STALE_WAIT_MS = 45_000;

type StationFilter = 'ALL' | 'KOT' | 'BOT';
type StatusTab = 'PENDING' | 'FAILED' | 'PRINTED';
type AutoPrintMode = 'BROWSER' | 'RAWBT';

function formatWaitLabel(iso: string, nowMs: number): { label: string; isStale: boolean } {
  const diffMs = Math.max(0, nowMs - Date.parse(iso));
  const isStale = diffMs >= STALE_WAIT_MS;
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) {
    const secs = Math.floor(diffMs / 1000);
    return {
      label: isStale ? `Waiting ${secs}s` : '<1m',
      isStale,
    };
  }
  if (mins < 60) {
    return { label: isStale ? `Overdue · ${mins}m` : `${mins}m`, isStale };
  }
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return { label: `Overdue · ${h}h ${m}m`, isStale: true };
}

export function PrintStationClient() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [queue, setQueue] = useState<PrintQueueResponse | null>(null);
  const [statusTab, setStatusTab] = useState<StatusTab>('PENDING');
  const [stationFilter, setStationFilter] = useState<StationFilter>('ALL');
  const [autoPrint, setAutoPrint] = useState(false);
  const [autoPrintMode, setAutoPrintMode] = useState<AutoPrintMode>('BROWSER');
  const [bridgeHelpOpen, setBridgeHelpOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [connected, setConnected] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [printingAll, setPrintingAll] = useState(false);
  const [activePrintJob, setActivePrintJob] = useState<PrintJobView | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [alertVolume, setAlertVolume] = useState<AlertVolume>('loud');

  const printedLockRef = useRef<Set<string>>(new Set());
  const autoPrintRef = useRef(autoPrint);
  const autoPrintModeRef = useRef(autoPrintMode);
  const stationFilterRef = useRef(stationFilter);

  useEffect(() => {
    autoPrintRef.current = autoPrint;
  }, [autoPrint]);

  useEffect(() => {
    autoPrintModeRef.current = autoPrintMode;
  }, [autoPrintMode]);

  useEffect(() => {
    stationFilterRef.current = stationFilter;
  }, [stationFilter]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setAutoPrint(window.localStorage.getItem(LS_AUTO_KEY) === '1');
    const savedMode = window.localStorage.getItem(LS_AUTO_MODE_KEY);
    if (savedMode === 'BROWSER' || savedMode === 'RAWBT') {
      setAutoPrintMode(savedMode);
    }
    const savedStation = window.localStorage.getItem(LS_STATION_KEY);
    if (savedStation === 'KOT' || savedStation === 'BOT' || savedStation === 'ALL') {
      setStationFilter(savedStation);
    }
    const t = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(t);
  }, []);

  const fetchQueue = useCallback(async () => {
    const res = await apiFetch('/api/v1/print/jobs', {
      schema: PrintQueueResponseSchema,
    });
    setQueue(res);
    setNowMs(Date.now());
    return res;
  }, []);

  const updateJobStatus = useCallback(
    async (jobId: string, status: PrintJobStatus, errorMessage?: string | null) => {
      setBusyId(jobId);
      setError(null);
      try {
        await apiFetch(`/api/v1/print/jobs/${jobId}`, {
          method: 'PATCH',
          body: { status, ...(errorMessage !== undefined ? { errorMessage } : {}) },
          schema: PrintJobViewSchema,
        });
        await fetchQueue();
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : 'Failed to update print job');
      } finally {
        setBusyId(null);
      }
    },
    [fetchQueue],
  );

  const triggerBrowserPrint = useCallback(
    async (job: PrintJobView, markDone = true) => {
      setActivePrintJob(job);
      window.setTimeout(async () => {
        try {
          window.print();
          if (markDone && job.status !== 'PRINTED') {
            await updateJobStatus(job.id, 'PRINTED');
          }
        } catch (err) {
          await updateJobStatus(
            job.id,
            'FAILED',
            err instanceof Error ? err.message : 'Browser print failed',
          );
        } finally {
          window.setTimeout(() => setActivePrintJob(null), 500);
        }
      }, 90);
    },
    [updateJobStatus],
  );

  useEffect(() => {
    let active = true;
    const cleanupAudio = initKitchenAudioUnlock();
    setAlertVolume(getAlertVolume());
    let cleanupSse: (() => void) | undefined;
    let pollTimer: number | undefined;

    apiFetch('/api/v1/auth/session', { schema: AuthSessionResponseSchema })
      .then(async (auth) => {
        if (!active) return;
        if (!auth.user) {
          router.replace('/staff/login');
          return;
        }
        const perms =
          auth.user.permissions && auth.user.permissions.length > 0
            ? auth.user.permissions
            : resolveEffectivePermissions(auth.user.role);
        setUser(auth.user);
        if (!perms.includes('PRINT_STATION')) {
          setAccessDenied(true);
          return;
        }
        await fetchQueue();
        if (!active) return;

        cleanupSse = connectRealtimeStream(['print'], {
          onStatus: (status) => setConnected(status === 'live'),
          onEvent: (event) => {
            if (event.type === 'PRINT_JOB_CREATED') {
              const parsed = PrintJobViewSchema.safeParse(event.payload);
              if (parsed.success) {
                const job = parsed.data;
                const matchesStation =
                  stationFilterRef.current === 'ALL' || job.jobType === stationFilterRef.current;
                if (matchesStation) {
                  playKitchenSound('print_job');
                  if (
                    autoPrintRef.current &&
                    job.status === 'PENDING' &&
                    !printedLockRef.current.has(job.id)
                  ) {
                    printedLockRef.current.add(job.id);
                    if (autoPrintModeRef.current === 'RAWBT') {
                      void apiFetch(`/api/v1/print/jobs/${job.id}/rawbt`, {
                        schema: PrintRawBtResponseSchema,
                      })
                        .then(async (raw) => {
                          window.location.href = raw.rawBtUri;
                          await updateJobStatus(job.id, 'PRINTED');
                        })
                        .catch(() => null);
                    } else {
                      void triggerBrowserPrint(job, true);
                    }
                  }
                }
              }
              void fetchQueue();
            } else if (event.type === 'PRINT_JOB_UPDATED') {
              void fetchQueue();
            }
          },
        });

        pollTimer = window.setInterval(() => {
          void fetchQueue().catch(() => null);
        }, 12_000);
      })
      .catch(() => {
        if (active) router.replace('/staff/login');
      });

    return () => {
      active = false;
      cleanupAudio();
      cleanupSse?.();
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, [fetchQueue, router, triggerBrowserPrint, updateJobStatus]);

  const toggleSoundPref = () => {
    const next = cycleAlertVolume();
    setAlertVolume(next);
    if (next !== 'off') {
      playKitchenSound('print_job', { force: true, volumeOverride: next });
    }
  };

  const toggleAutoPrint = () => {
    const next = !autoPrint;
    setAutoPrint(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LS_AUTO_KEY, next ? '1' : '0');
    }
    if (next) {
      playKitchenSound('print_job');
      setNotice(
        'Auto-Print enabled for incoming slips. Tip: Launch Chrome with --kiosk-printing for silent counter printing.',
      );
    } else {
      setNotice('Auto-Print paused.');
    }
  };

  const changeStationFilter = (next: StationFilter) => {
    setStationFilter(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LS_STATION_KEY, next);
    }
  };

  const changeAutoPrintMode = (mode: AutoPrintMode) => {
    setAutoPrintMode(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LS_AUTO_MODE_KEY, mode);
    }
  };

  const stationJobs = useMemo(() => {
    if (!queue) return [];
    return queue.jobs.filter((j) => stationFilter === 'ALL' || j.jobType === stationFilter);
  }, [queue, stationFilter]);

  const pendingFiltered = useMemo(
    () => stationJobs.filter((j) => j.status === 'PENDING'),
    [stationJobs],
  );

  const failedFiltered = useMemo(
    () => stationJobs.filter((j) => j.status === 'FAILED'),
    [stationJobs],
  );

  const printedFilteredCount = useMemo(
    () => stationJobs.filter((j) => j.status === 'PRINTED').length,
    [stationJobs],
  );

  const stalePendingCount = useMemo(
    () =>
      pendingFiltered.filter((j) => nowMs - Date.parse(j.createdAt) >= STALE_WAIT_MS).length,
    [pendingFiltered, nowMs],
  );

  const visibleJobs = useMemo(
    () => stationJobs.filter((j) => j.status === statusTab),
    [stationJobs, statusTab],
  );

  const handlePrintAllPending = async () => {
    if (pendingFiltered.length === 0) return;
    setPrintingAll(true);
    setError(null);
    try {
      for (let idx = 0; idx < pendingFiltered.length; idx++) {
        const job = pendingFiltered[idx]!;
        if (autoPrintMode === 'RAWBT') {
          const raw = await apiFetch(`/api/v1/print/jobs/${job.id}/rawbt`, {
            schema: PrintRawBtResponseSchema,
          });
          window.location.href = raw.rawBtUri;
          await updateJobStatus(job.id, 'PRINTED');
          if (idx < pendingFiltered.length - 1) {
            await new Promise((r) => setTimeout(r, 2000));
          }
        } else {
          await triggerBrowserPrint(job, true);
          if (idx < pendingFiltered.length - 1) {
            await new Promise((r) => setTimeout(r, 600));
          }
        }
      }
      setNotice(`Dispatched ${pendingFiltered.length} pending slip(s)`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Batch print interrupted');
    } finally {
      setPrintingAll(false);
    }
  };

  const handleRawBtPrint = async (job: PrintJobView) => {
    setBusyId(job.id);
    setError(null);
    try {
      const res = await apiFetch(`/api/v1/print/jobs/${job.id}/rawbt`, {
        schema: PrintRawBtResponseSchema,
      });
      window.location.href = res.rawBtUri;
      await updateJobStatus(job.id, 'PRINTED');
      setNotice(`Sent ${job.ticketNumber} to RawBT Bluetooth printer`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'RawBT export failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleSendTestKot = async () => {
    setError(null);
    try {
      const job = await apiFetch('/api/v1/print/test', {
        method: 'POST',
        schema: PrintJobViewSchema,
      });
      setNotice(`Queued test slip ${job.ticketNumber}`);
      await fetchQueue();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not send test slip');
    }
  };

  const handleRetryAllFailed = async () => {
    if (!queue) return;
    const failed = queue.jobs.filter((j) => j.status === 'FAILED');
    for (const j of failed) {
      await updateJobStatus(j.id, 'PENDING', null);
    }
    setNotice(`Re-queued ${failed.length} failed print job(s)`);
    setStatusTab('PENDING');
  };

  if (!user) {
    return (
      <div className="admin-shell min-h-screen bg-linen flex items-center justify-center p-6 text-stone font-semibold">
        Loading Print Station…
      </div>
    );
  }

  if (accessDenied) {
    const perms =
      user.permissions && user.permissions.length > 0
        ? user.permissions
        : resolveEffectivePermissions(user.role);
    return (
      <div className="admin-shell min-h-screen bg-linen flex flex-col">
        <StaffBar user={user} stationMode />
        <main className="admin-wrap">
          <div className="panel grid gap-3 max-w-lg" data-testid="print-denied">
            <h1 className="h3">Print Station Access Required</h1>
            <p className="text-[14px] text-stone">
              Your account ({user.role}) does not include Print Station access. Ask a manager to
              enable Printer Queue for your account, or use <strong>Switch PIN</strong> above.
            </p>
            <div>
              <button
                type="button"
                className="btn dark sm"
                onClick={() => router.replace(getDefaultLandingRoute(perms))}
              >
                Go to My Workspace
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="admin-shell min-h-screen bg-linen flex flex-col">
      <StaffBar
        user={user}
        stationMode
        rightSlot={
          <span
            className={`sbtn hidden sm:inline-flex`}
            style={{ cursor: 'default' }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 999,
                background: connected ? '#10B981' : '#EF4444',
                flex: 'none',
              }}
              aria-hidden="true"
            />
            <span>{connected ? 'Live Queue' : 'Reconnecting'}</span>
          </span>
        }
      />

      <PendingOrdersBanner
        currencySymbol={queue?.currencySymbol ?? '£'}
        onOrderChanged={() => void fetchQueue()}
      />

      <main className="admin-wrap">
        {/* Top Station Panel */}
        <div className="panel grid gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="h3" style={{ margin: 0 }}>
                  Kitchen &amp; Bar Print Station
                </h1>
                <span className="stf-badge is-ops num">
                  {queue?.printConfig.paperWidthMm ?? '80'}mm paper
                </span>
                <span className="stf-badge is-ops">
                  {queue?.printConfig.splitKotAndBot
                    ? 'Split Kitchen (KOT) / Bar (BOT)'
                    : 'Combined Kitchen + Bar Slip'}
                </span>
              </div>
              <p className="text-[13px] text-stone">
                Print kitchen and bar dockets to USB/LAN thermal printers or Android Bluetooth
                (RawBT).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {pendingFiltered.length > 0 && (
                <button
                  type="button"
                  className="btn sm"
                  disabled={printingAll}
                  onClick={() => void handlePrintAllPending()}
                >
                  {printingAll
                    ? 'Printing…'
                    : `Print All Pending (${pendingFiltered.length})`}
                </button>
              )}
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => void handleSendTestKot()}
              >
                Test Slip
              </button>
              <button type="button" className="mini" onClick={() => void fetchQueue()}>
                Refresh
              </button>
            </div>
          </div>

          {/* Structured Controls Bar */}
          <div className="ps-controls-bar">
            <div className="ps-ctrl-group">
              <span className="ps-ctrl-lbl">Station</span>
              <div className="ps-seg-bar" role="group" aria-label="Filter slips by station">
                {(['ALL', 'KOT', 'BOT'] as StationFilter[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`ps-seg-btn${stationFilter === st ? ' active' : ''}`}
                    onClick={() => changeStationFilter(st)}
                  >
                    {st === 'ALL'
                      ? 'All Slips'
                      : st === 'KOT'
                        ? 'Kitchen (KOT)'
                        : 'Bar (BOT)'}
                  </button>
                ))}
              </div>
            </div>

            <div className="ps-ctrl-group">
              <span className="ps-ctrl-lbl">Printer Output</span>
              <div className="ps-seg-bar" role="group" aria-label="Printer output mode">
                <button
                  type="button"
                  className={`ps-seg-btn${autoPrintMode === 'BROWSER' ? ' active' : ''}`}
                  onClick={() => changeAutoPrintMode('BROWSER')}
                  title="Print using counter USB / LAN browser dialog or --kiosk-printing"
                >
                  USB / Browser
                </button>
                <button
                  type="button"
                  className={`ps-seg-btn${autoPrintMode === 'RAWBT' ? ' active' : ''}`}
                  onClick={() => changeAutoPrintMode('RAWBT')}
                  title="Send directly to Android RawBT Bluetooth thermal printer"
                >
                  Bluetooth RawBT
                </button>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={autoPrint}
                onClick={toggleAutoPrint}
                className={`ps-auto-btn${autoPrint ? ' is-on' : ''}`}
              >
                <span>Auto-Print: {autoPrint ? 'ON' : 'OFF'}</span>
                <span
                  className={`stf-toggle${autoPrint ? ' on' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>

            <div className="ps-ctrl-group">
              <button
                type="button"
                className="mini"
                onClick={toggleSoundPref}
                title="Cycle print bell volume: Loud / Normal / Off"
              >
                {formatAlertVolumeLabel(alertVolume)}
              </button>
              <button
                type="button"
                className="mini"
                onClick={() =>
                  playKitchenSound('print_job', {
                    force: true,
                    volumeOverride: alertVolume === 'off' ? 'loud' : alertVolume,
                  })
                }
              >
                Test Bell
              </button>
              <button
                type="button"
                className="mini"
                onClick={() => setBridgeHelpOpen((v) => !v)}
              >
                {bridgeHelpOpen ? 'Hide Bridge' : 'LAN Bridge'}
              </button>
            </div>
          </div>
        </div>

        {bridgeHelpOpen && (
          <div className="panel grid gap-2.5 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="text-ink">
                Hands-Free Counter Thermal Bridge (USB / LAN 80mm &amp; 58mm Printers)
              </b>
              <button
                type="button"
                className="mini"
                onClick={() => setBridgeHelpOpen(false)}
              >
                Close
              </button>
            </div>
            <p className="text-stone">
              Create a <code>PRINT_BRIDGE</code> Device Token in{' '}
              <b>Admin → Settings &amp; Displays → Device Tokens</b>, then run this command on your
              counter PC or Raspberry Pi for silent queue printing:
            </p>
            <pre className="p-3 rounded-[8px] border border-line bg-canvas font-mono text-[12px] overflow-x-auto">
              {`PRINT_BRIDGE_TOKEN="<token>" PRINTER_TARGET="tcp://192.168.1.200:9100" pnpm print:bridge`}
            </pre>
            <p className="text-[12px] text-stone">
              For Android tablets without a PC, switch Printer Output to <b>Bluetooth RawBT</b>,
              or launch counter Chrome with <code>--kiosk-printing</code>.
            </p>
          </div>
        )}

        {stalePendingCount > 0 && (
          <div className="ps-alert is-warn" role="alert">
            <div className="grid gap-0.5">
              <b className="text-[13.5px]">
                {stalePendingCount} pending slip{stalePendingCount === 1 ? '' : 's'} waiting over
                45 seconds
              </b>
              <span className="text-[12.5px]">
                Check printer paper or click Print All Pending to send them now.
              </span>
            </div>
            <button
              type="button"
              disabled={printingAll}
              onClick={() => void handlePrintAllPending()}
              className="btn dark sm"
            >
              Print All Pending ({pendingFiltered.length})
            </button>
          </div>
        )}

        {(queue?.failedCount ?? 0) > 0 && (
          <div className="ps-alert is-error" role="alert">
            <div className="grid gap-0.5">
              <b className="text-[13.5px]">
                {queue?.failedCount} print job{(queue?.failedCount ?? 0) === 1 ? '' : 's'} failed
              </b>
              <span className="text-[12.5px]">
                Check thermal paper roll or printer cable, then retry failed jobs.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleRetryAllFailed()}
              className="btn sm"
            >
              Retry All Failed ({failedFiltered.length || queue?.failedCount})
            </button>
          </div>
        )}

        {notice && (
          <div className="ps-alert is-ok">
            <span className="text-[13px] font-semibold">{notice}</span>
            <button type="button" className="mini" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div className="ps-alert is-error">
            <span className="text-[13px] font-semibold">{error}</span>
            <button type="button" className="mini" onClick={() => setError(null)}>
              Dismiss
            </button>
          </div>
        )}

        {/* Queue Summary Switcher Cards */}
        <div
          className="admin-kpi-strip"
          role="tablist"
          aria-label="Print queue status filter"
        >
          <button
            type="button"
            role="tab"
            aria-selected={statusTab === 'PENDING'}
            className={`admin-kpi-card${statusTab === 'PENDING' ? ' active' : ''}`}
            onClick={() => setStatusTab('PENDING')}
          >
            <small>Pending slips</small>
            <b style={{ color: pendingFiltered.length > 0 ? '#B45309' : '#18181B' }}>
              {pendingFiltered.length}
            </b>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={statusTab === 'FAILED'}
            className={`admin-kpi-card${statusTab === 'FAILED' ? ' active' : ''}`}
            onClick={() => setStatusTab('FAILED')}
          >
            <small>Failed slips</small>
            <b style={{ color: failedFiltered.length > 0 ? '#9E1B1B' : '#18181B' }}>
              {failedFiltered.length}
            </b>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={statusTab === 'PRINTED'}
            className={`admin-kpi-card${statusTab === 'PRINTED' ? ' active' : ''}`}
            onClick={() => setStatusTab('PRINTED')}
          >
            <small>Printed today</small>
            <b style={{ color: '#15803D' }}>{printedFilteredCount}</b>
          </button>
        </div>

        {/* Print Jobs Grid */}
        {visibleJobs.length === 0 ? (
          <div className="panel text-center py-12 grid gap-2 justify-items-center">
            <p className="text-[15px] font-semibold text-ink">
              {statusTab === 'PENDING'
                ? 'All caught up — no pending slips right now'
                : `No ${statusTab.toLowerCase()} slips in this view`}
            </p>
            <p className="text-[13px] text-stone">
              New dine-in, takeaway, and QR table orders appear here automatically in real time.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleJobs.map((job) => {
              const kindBadgeStyle =
                job.ticketKind === 'VOID'
                  ? { background: '#9E1B1B', color: '#fff', borderColor: '#9E1B1B' }
                  : job.ticketKind === 'ADDON'
                    ? { background: '#B45309', color: '#fff', borderColor: '#B45309' }
                    : job.ticketKind === 'REPRINT'
                      ? { background: '#52525B', color: '#fff', borderColor: '#52525B' }
                      : job.jobType === 'BOT'
                        ? { background: '#1D4ED8', color: '#fff', borderColor: '#1D4ED8' }
                        : { background: '#18181B', color: '#fff', borderColor: '#18181B' };

              const timeLabel = new Date(job.createdAt).toLocaleTimeString('en-GB', {
                timeZone: queue?.timezone ?? 'Europe/London',
                hour: '2-digit',
                minute: '2-digit',
              });

              const waitInfo = formatWaitLabel(job.createdAt, nowMs);

              return (
                <article
                  key={job.id}
                  className="ps-card"
                  style={{
                    borderTopColor:
                      job.ticketKind === 'VOID'
                        ? '#9E1B1B'
                        : job.ticketKind === 'ADDON'
                          ? '#D97706'
                          : job.jobType === 'BOT'
                            ? '#1D4ED8'
                            : '#18181B',
                  }}
                >
                  <div className="grid gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="pill" style={kindBadgeStyle}>
                          {job.ticketKind === 'NEW'
                            ? job.jobType
                            : `${job.jobType} · ${job.ticketKind}`}
                        </span>
                        <b className="font-mono text-[14px] text-ink">{job.ticketNumber}</b>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {job.status === 'PENDING' && (
                          <span
                            className={`ps-wait-pill ${waitInfo.isStale ? 'is-stale' : 'is-ok'}`}
                          >
                            {waitInfo.label}
                          </span>
                        )}
                        <span className="text-[12px] text-stone font-semibold num">
                          {timeLabel}
                        </span>
                      </div>
                    </div>

                    <div className="ps-card-dest">
                      <b className="font-serif text-[20px] text-ink leading-tight">
                        {job.tableNumber
                          ? `Table ${job.tableNumber}`
                          : job.orderType.replace('_', ' ')}
                      </b>
                      <span className="text-[12px] font-semibold text-stone text-right">
                        {job.orderNumber > 0 ? `Order #${job.orderNumber}` : 'Test Slip'}
                        {job.waiterName ? ` · ${job.waiterName}` : ''}
                      </span>
                    </div>

                    {/* Thermal Slip Line Preview */}
                    <div className="ps-items-box">
                      {job.lines.map((line, idx) => (
                        <div key={idx} className="grid gap-0.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <b
                              className={
                                line.deltaType === 'VOID' || job.ticketKind === 'VOID'
                                  ? 'text-crimson'
                                  : 'text-ink'
                              }
                            >
                              {line.deltaType === 'VOID' || job.ticketKind === 'VOID'
                                ? `VOID ${line.qty}× `
                                : `${line.qty}× `}
                              {line.name}
                            </b>
                            {queue?.printConfig.showPricesOnKot && line.unitPriceMinor != null && (
                              <span className="text-[11px] text-stone num">
                                {formatMoney(
                                  line.unitPriceMinor * line.qty,
                                  queue.currencySymbol,
                                )}
                              </span>
                            )}
                          </div>
                          {line.modifiers.length > 0 && (
                            <div className="pl-3 text-[11.5px] text-stone">
                              + {line.modifiers.join(', ')}
                            </div>
                          )}
                          {line.kitchenNote && (
                            <div className="pl-3">
                              <span className="ps-note-tag">NOTE: {line.kitchenNote}</span>
                            </div>
                          )}
                          {line.allergens.length > 0 && (
                            <div className="pl-3">
                              <span className="ps-allergy-tag">
                                ALLERGY: {line.allergens.join(', ')}
                              </span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {job.errorMessage && (
                      <div className="p-2.5 rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] text-[12px] font-semibold">
                        Error: {job.errorMessage}
                      </div>
                    )}
                  </div>

                  {/* Clean Aligned Footer */}
                  <div className="grid gap-2 pt-3 border-t border-line">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        className={`btn sm ${autoPrintMode === 'BROWSER' ? 'dark' : 'ghost'}`}
                        style={{ height: 38 }}
                        disabled={busyId === job.id}
                        onClick={() => void triggerBrowserPrint(job, true)}
                      >
                        Print ({job.paperWidthMm}mm)
                      </button>
                      <button
                        type="button"
                        className={`btn sm ${autoPrintMode === 'RAWBT' ? 'dark' : 'ghost'}`}
                        style={{ height: 38 }}
                        disabled={busyId === job.id}
                        onClick={() => void handleRawBtPrint(job)}
                        title="Send straight to Android RawBT Bluetooth thermal printer"
                      >
                        Bluetooth (RawBT)
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {job.status !== 'PRINTED' ? (
                          <button
                            type="button"
                            className="mini"
                            disabled={busyId === job.id}
                            onClick={() => void updateJobStatus(job.id, 'PRINTED')}
                          >
                            Mark Printed
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="mini"
                            disabled={busyId === job.id}
                            onClick={() => void triggerBrowserPrint(job, false)}
                          >
                            Reprint Local
                          </button>
                        )}
                        {job.status === 'PENDING' && (
                          <button
                            type="button"
                            className="mini"
                            style={{ color: '#9E1B1B', borderColor: '#FECACA' }}
                            disabled={busyId === job.id}
                            onClick={() =>
                              void updateJobStatus(job.id, 'FAILED', 'Marked failed by counter')
                            }
                          >
                            Flag Failed
                          </button>
                        )}
                      </div>

                      <a
                        href={`${getPublicApiUrl()}/api/v1/print/jobs/${job.id}/escpos`}
                        className="mini"
                        download
                      >
                        ESC/POS .bin
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Hidden Thermal Print Surface (visible only during window.print()) */}
      {activePrintJob && queue && (
        <div
          className="kot-print-sheet kot-print-active"
          style={
            {
              '--kot-width': activePrintJob.paperWidthMm <= 58 ? '52mm' : '72mm',
            } as CSSProperties
          }
        >
          <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 13 }}>
            {queue.restaurantName.toUpperCase()}
          </div>
          <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 18, margin: '4px 0' }}>
            {activePrintJob.jobType === 'BOT' ? 'BAR BOT' : 'KITCHEN KOT'}{' '}
            {activePrintJob.ticketNumber}
          </div>
          {activePrintJob.ticketKind !== 'NEW' && (
            <div
              style={{
                textAlign: 'center',
                fontWeight: 700,
                border: '1px solid #000',
                padding: '2px 4px',
                marginBottom: 4,
              }}
            >
              {activePrintJob.ticketKind === 'ADDON'
                ? '*** ADD-ON / EXTRA ITEMS ***'
                : activePrintJob.ticketKind === 'VOID'
                  ? '*** VOID / CANCEL ITEM ***'
                  : '*** DUPLICATE / REPRINT ***'}
            </div>
          )}
          <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 16 }}>
            {activePrintJob.tableNumber
              ? `TABLE ${activePrintJob.tableNumber}`
              : activePrintJob.orderType.replace('_', ' ')}
          </div>
          <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '6px 0' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span>
              Order #{activePrintJob.orderNumber} ({activePrintJob.orderSource})
            </span>
            <span>
              {new Date(activePrintJob.createdAt).toLocaleTimeString('en-GB', {
                timeZone: queue.timezone,
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
          {activePrintJob.waiterName && (
            <div style={{ fontSize: 11 }}>Staff: {activePrintJob.waiterName}</div>
          )}
          {activePrintJob.guestName && (
            <div style={{ fontSize: 11 }}>Guest: {activePrintJob.guestName}</div>
          )}
          <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '6px 0' }} />
          {activePrintJob.lines.map((line, i) => (
            <div key={i} style={{ marginBottom: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>
                {line.deltaType === 'VOID' || activePrintJob.ticketKind === 'VOID'
                  ? `VOID ${line.qty}x `
                  : `${line.qty}x `}
                {line.name}
              </div>
              {line.modifiers.length > 0 && (
                <div style={{ paddingLeft: 10, fontSize: 11 }}>+ {line.modifiers.join(', ')}</div>
              )}
              {line.kitchenNote && (
                <div style={{ paddingLeft: 10, fontWeight: 700, fontSize: 11 }}>
                  *** NOTE: {line.kitchenNote} ***
                </div>
              )}
              {line.allergens.length > 0 && (
                <div style={{ paddingLeft: 10, fontWeight: 700, fontSize: 11 }}>
                  !!! ALLERGY: {line.allergens.join(', ')} !!!
                </div>
              )}
            </div>
          ))}
          <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '6px 0' }} />
          {activePrintJob.headerNote && (
            <div style={{ textAlign: 'center', fontSize: 11 }}>{activePrintJob.headerNote}</div>
          )}
        </div>
      )}
    </div>
  );
}
