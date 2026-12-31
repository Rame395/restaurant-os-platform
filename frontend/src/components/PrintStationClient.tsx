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

export function PrintStationClient() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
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
        setUser(auth.user);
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
  }, [fetchQueue, router, triggerBrowserPrint]);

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
        'Auto-Print enabled for incoming slips. Tip: Launch Chrome with --kiosk-printing for zero-dialog silent counter printing.',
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

  const handlePrintAllPending = async () => {
    if (!queue) return;
    const pendingList = queue.jobs.filter(
      (j) =>
        j.status === 'PENDING' &&
        (stationFilter === 'ALL' || j.jobType === stationFilter),
    );
    if (pendingList.length === 0) return;
    setPrintingAll(true);
    setError(null);
    try {
      for (let idx = 0; idx < pendingList.length; idx++) {
        const job = pendingList[idx]!;
        if (autoPrintMode === 'RAWBT') {
          const raw = await apiFetch(`/api/v1/print/jobs/${job.id}/rawbt`, {
            schema: PrintRawBtResponseSchema,
          });
          window.location.href = raw.rawBtUri;
          await updateJobStatus(job.id, 'PRINTED');
          if (idx < pendingList.length - 1) {
            await new Promise((r) => setTimeout(r, 2000));
          }
        } else {
          await triggerBrowserPrint(job, true);
          if (idx < pendingList.length - 1) {
            await new Promise((r) => setTimeout(r, 600));
          }
        }
      }
      setNotice(`Dispatched ${pendingList.length} pending slip(s)`);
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

  const pendingFiltered = useMemo(() => {
    if (!queue) return [];
    return queue.jobs.filter(
      (j) =>
        j.status === 'PENDING' &&
        (stationFilter === 'ALL' || j.jobType === stationFilter),
    );
  }, [queue, stationFilter]);

  const stalePendingCount = useMemo(
    () =>
      pendingFiltered.filter((j) => nowMs - Date.parse(j.createdAt) >= STALE_WAIT_MS).length,
    [pendingFiltered, nowMs],
  );

  const visibleJobs = useMemo(() => {
    if (!queue) return [];
    return queue.jobs.filter((j) => {
      if (stationFilter !== 'ALL' && j.jobType !== stationFilter) return false;
      return j.status === statusTab;
    });
  }, [queue, stationFilter, statusTab]);

  if (!user) {
    return (
      <div className="min-h-screen bg-linen flex items-center justify-center p-6 text-stone font-semibold">
        Loading Print Station…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-linen flex flex-col">
      <StaffBar
        user={user}
        rightSlot={
          <span
            className={`hidden md:inline-flex items-center px-2.5 py-1 rounded-[4px] text-[11px] font-bold uppercase tracking-[0.06em] ${
              connected ? 'bg-ok text-white' : 'bg-crimson text-white'
            }`}
          >
            {connected ? 'Live Queue' : 'Reconnecting'}
          </span>
        }
      />

      <PendingOrdersBanner
        currencySymbol={queue?.currencySymbol ?? '£'}
        onOrderChanged={() => void fetchQueue()}
      />

      <main className="admin-wrap">
        {/* Top Controls Panel */}
        <div className="panel flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="h3" style={{ marginBottom: 2 }}>
              Kitchen &amp; Bar Print Station (KOT / BOT)
            </h1>
            <p className="text-[13px] text-stone">
              Paper width: <b>{queue?.printConfig.paperWidthMm ?? '80'}mm</b> · Split KOT/BOT:{' '}
              <b>{queue?.printConfig.splitKotAndBot ? 'Yes' : 'Single slip'}</b> · Supports USB/LAN
              Chrome printing &amp; Android Bluetooth (RawBT).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="seg sm" style={{ width: 'auto' }}>
              {(['ALL', 'KOT', 'BOT'] as StationFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={stationFilter === st ? 'active' : ''}
                  onClick={() => changeStationFilter(st)}
                >
                  {st === 'ALL' ? 'All Slips' : st === 'KOT' ? 'KOT (Kitchen)' : 'BOT (Bar)'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={toggleAutoPrint}
              className={`btn sm ${autoPrint ? '' : 'ghost'}`}
              style={autoPrint ? { background: 'var(--ok)', borderColor: 'var(--ok)' } : undefined}
            >
              {autoPrint ? 'Auto-Print: ON' : 'Auto-Print: OFF'}
            </button>

            <div className="seg sm" style={{ width: 'auto' }}>
              <button
                type="button"
                className={autoPrintMode === 'BROWSER' ? 'active' : ''}
                onClick={() => changeAutoPrintMode('BROWSER')}
                title="Browser / Chrome --kiosk-printing"
              >
                USB / Kiosk
              </button>
              <button
                type="button"
                className={autoPrintMode === 'RAWBT' ? 'active' : ''}
                onClick={() => changeAutoPrintMode('RAWBT')}
                title="Android Bluetooth RawBT app"
              >
                RawBT
              </button>
            </div>

            {pendingFiltered.length > 0 && (
              <button
                type="button"
                className="btn sm"
                disabled={printingAll}
                onClick={() => void handlePrintAllPending()}
              >
                {printingAll ? 'Printing…' : `Print All Pending (${pendingFiltered.length})`}
              </button>
            )}

            <button type="button" className="btn dark sm" onClick={() => void handleSendTestKot()}>
              Test Print Slip
            </button>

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
              {bridgeHelpOpen ? 'Hide Bridge Setup' : 'LAN Print Bridge'}
            </button>

            <button type="button" className="mini" onClick={() => void fetchQueue()}>
              Refresh
            </button>
          </div>
        </div>

        {bridgeHelpOpen && (
          <div className="panel grid gap-2 text-[13px]">
            <b className="text-ink">
              Hands-Free Counter Thermal Bridge (USB / LAN 80mm / 58mm Printers)
            </b>
            <p className="text-stone">
              Create a <code>PRINT_BRIDGE</code> Device Token in <b>/admin → Settings → Device
              Tokens</b>, then run this 1-line bridge on your counter PC or Raspberry Pi for silent
              FIFO printing during rush hour:
            </p>
            <pre className="p-3 rounded-[4px] border border-line bg-canvas font-mono text-[12px] overflow-x-auto">
              {`PRINT_BRIDGE_TOKEN="<token>" PRINTER_TARGET="tcp://192.168.1.200:9100" pnpm print:bridge`}
            </pre>
            <p className="text-[12px] text-stone">
              For no-PC Android tablets, switch Auto-Print above to <b>RawBT</b>, or on Windows
              launch Chrome with <code>--kiosk-printing</code>.
            </p>
          </div>
        )}

        {stalePendingCount > 0 && (
          <div
            className="p-3.5 rounded-[4px] bg-res text-white flex flex-wrap items-center justify-between gap-3"
            role="alert"
          >
            <div className="text-[14px] font-bold">
              {stalePendingCount} pending slip(s) have waited over 45 seconds — check thermal paper
              or tap Print All Pending.
            </div>
            <button
              type="button"
              disabled={printingAll}
              onClick={() => void handlePrintAllPending()}
              className="h-[34px] px-3 rounded-[4px] bg-white text-ink font-bold text-[12.5px]"
            >
              Print All Pending ({pendingFiltered.length})
            </button>
          </div>
        )}

        {notice && (
          <div className="p-3 border border-ok bg-white text-ok rounded-[4px] font-semibold text-[13.5px] flex items-center justify-between gap-2">
            <span>{notice}</span>
            <button type="button" className="mini" onClick={() => setNotice(null)}>
              ×
            </button>
          </div>
        )}
        {error && (
          <div className="p-3 border border-crimson bg-white text-crimson rounded-[4px] font-semibold text-[13.5px] flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" className="mini" onClick={() => setError(null)}>
              ×
            </button>
          </div>
        )}

        {(queue?.failedCount ?? 0) > 0 && (
          <div
            className="p-3.5 rounded-[4px] bg-crimson text-white flex flex-wrap items-center justify-between gap-3"
            role="alert"
          >
            <div className="text-[14px] font-bold">
              {queue?.failedCount} print job(s) failed — check printer paper/cable and retry.
            </div>
            <button
              type="button"
              onClick={() => void handleRetryAllFailed()}
              className="h-[34px] px-3 rounded-[4px] bg-white text-crimson font-bold text-[12.5px]"
            >
              Retry All Failed
            </button>
          </div>
        )}

        {/* Status Tabs */}
        <div className="admin-tabs" role="tablist">
          {(
            [
              ['PENDING', `Pending (${queue?.pendingCount ?? 0})`],
              ['FAILED', `Failed (${queue?.failedCount ?? 0})`],
              [
                'PRINTED',
                `Printed Today (${
                  queue?.jobs.filter(
                    (j) =>
                      j.status === 'PRINTED' &&
                      (stationFilter === 'ALL' || j.jobType === stationFilter),
                  ).length ?? 0
                })`,
              ],
            ] as Array<[StatusTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={statusTab === key}
              className={`admin-tab ${statusTab === key ? 'active' : ''}`}
              onClick={() => setStatusTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Print Jobs Grid */}
        {visibleJobs.length === 0 ? (
          <div className="panel text-center py-10">
            <p className="text-[15px] font-semibold text-stone">
              {statusTab === 'PENDING'
                ? 'All caught up — no pending KOT/BOT slips right now.'
                : `No ${statusTab.toLowerCase()} slips in this view.`}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleJobs.map((job) => {
              const kindBadgeStyle =
                job.ticketKind === 'VOID'
                  ? { background: 'var(--crimson)', color: '#fff', borderColor: 'var(--crimson)' }
                  : job.ticketKind === 'ADDON'
                    ? { background: 'var(--res)', color: '#fff', borderColor: 'var(--res)' }
                    : job.ticketKind === 'REPRINT'
                      ? { background: 'var(--stone)', color: '#fff', borderColor: 'var(--stone)' }
                      : { background: 'var(--ink)', color: '#fff', borderColor: 'var(--ink)' };

              const timeLabel = new Date(job.createdAt).toLocaleTimeString('en-GB', {
                timeZone: queue?.timezone ?? 'Europe/London',
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <article
                  key={job.id}
                  className="panel flex flex-col justify-between gap-3 border-t-4"
                  style={{
                    borderTopColor:
                      job.ticketKind === 'VOID'
                        ? 'var(--crimson)'
                        : job.ticketKind === 'ADDON'
                          ? 'var(--res)'
                          : job.jobType === 'BOT'
                            ? 'var(--ready)'
                            : 'var(--ink)',
                  }}
                >
                  <div className="grid gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="pill" style={kindBadgeStyle}>
                          {job.ticketKind === 'NEW' ? job.jobType : `${job.jobType} · ${job.ticketKind}`}
                        </span>
                        <b className="font-mono text-[15px] text-ink">{job.ticketNumber}</b>
                      </div>
                      <span className="text-[12px] text-stone font-semibold">{timeLabel}</span>
                    </div>

                    <div className="p-2.5 rounded-[4px] bg-canvas border border-line flex items-center justify-between">
                      <b className="font-serif text-[20px] text-ink">
                        {job.tableNumber ? `Table ${job.tableNumber}` : job.orderType.replace('_', ' ')}
                      </b>
                      <span className="text-[12px] font-bold text-stone">
                        {job.orderNumber > 0 ? `Order #${job.orderNumber}` : 'TEST SLIP'}
                        {job.waiterName ? ` · ${job.waiterName}` : ''}
                      </span>
                    </div>

                    {/* Thermal Slip Line Preview */}
                    <div className="font-mono text-[12.5px] bg-white border border-line rounded-[4px] p-3 grid gap-2">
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
                              <span className="text-[11px] text-stone">
                                {formatMoney(
                                  line.unitPriceMinor * line.qty,
                                  queue.currencySymbol,
                                )}
                              </span>
                            )}
                          </div>
                          {line.modifiers.length > 0 && (
                            <div className="pl-4 text-[11.5px] text-stone">
                              + {line.modifiers.join(', ')}
                            </div>
                          )}
                          {line.kitchenNote && (
                            <div className="pl-4 text-[11.5px] font-bold text-res">
                              NOTE: {line.kitchenNote}
                            </div>
                          )}
                          {line.allergens.length > 0 && (
                            <div className="pl-4 text-[11.5px] font-bold text-crimson">
                              ALLERGY: {line.allergens.join(', ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {job.errorMessage && (
                      <div className="p-2 rounded-[4px] border border-crimson text-crimson text-[12px] font-semibold">
                        Error: {job.errorMessage}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="grid gap-2 pt-2 border-t border-line">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className="btn dark sm flex-1"
                        disabled={busyId === job.id}
                        onClick={() => void triggerBrowserPrint(job, true)}
                      >
                        Print ({job.paperWidthMm}mm)
                      </button>
                      <button
                        type="button"
                        className="btn ghost sm"
                        disabled={busyId === job.id}
                        onClick={() => void handleRawBtPrint(job)}
                        title="Send straight to Android RawBT Bluetooth thermal printer"
                      >
                        Bluetooth (RawBT)
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <a
                        href={`${getPublicApiUrl()}/api/v1/print/jobs/${job.id}/escpos`}
                        className="mini"
                        download
                      >
                        ESC/POS .bin
                      </a>
                      <div className="flex gap-1.5">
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
                            style={{ color: 'var(--crimson)', borderColor: 'var(--crimson)' }}
                            disabled={busyId === job.id}
                            onClick={() =>
                              void updateJobStatus(job.id, 'FAILED', 'Marked failed by counter')
                            }
                          >
                            Flag Failed
                          </button>
                        )}
                      </div>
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
