'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthResponseSchema,
  calculateTotalsMinor,
  CashShiftStatusResponseSchema,
  DailySalesSummaryResponseSchema,
  formatMoney,
  HeldTicketsListResponseSchema,
  KitchenOrdersResponseSchema,
  PublicMenuResponseSchema,
  PublicSettingsResponseSchema,
  ReceiptResponseSchema,
  SettlePaymentResponseSchema,
  StaffFloorResponseSchema,
  StaffOrderViewSchema,
  ValidatePromoResponseSchema,
  type AuthUser,
  type CashShiftStatusResponse,
  type DailySalesSummaryResponse,
  type HeldTicket,
  type MenuCategoryPublic,
  type MenuItemPublic,
  type PaymentMethod,
  type PosOrderType,
  type PublicSettingsResponse,
  type PublicTable,
  type ReceiptResponse,
  type StaffFloorTable,
  type StaffOrderView,
} from '@shabankyo/shared';
import { Icon } from '@/components/Icon';
import { StaffBar } from '@/components/StaffBar';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/env';
import { enqueuePosAction, flushPosQueue, listQueuedPosActions } from '@/lib/offline-queue';
import { connectRealtimeStream } from '@/lib/realtime';

interface TicketLine {
  key: string;
  menuItemId: string;
  name: string;
  unitPriceMinor: number;
  isAskPrice: boolean;
  askPricePounds: string;
  qty: number;
  selectedOptionIds: string[];
  modifierLabels: string[];
  kitchenNote: string;
}

interface TicketState {
  orderId: string | null;
  orderNumber: number | null;
  expectedVersion: number | null;
  type: PosOrderType;
  tableNumber: number | null;
  guestName: string;
  lines: TicketLine[];
  pct: number;
  amtPounds: string;
  promoCode: string;
  promoPercentOff: number;
  promoFixedMinor: number;
  svcBp: number;
  pay: PaymentMethod;
  partialPounds: string;
  alreadyPaidMinor: number;
  tenderedPounds: string;
  guests: number;
  idempotencyKey: string;
}

const makeIdempotencyKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `pay_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

const emptyTicket = (): TicketState => ({
  orderId: null,
  orderNumber: null,
  expectedVersion: null,
  type: 'DINE_IN',
  tableNumber: null,
  guestName: '',
  lines: [],
  pct: 0,
  amtPounds: '',
  promoCode: '',
  promoPercentOff: 0,
  promoFixedMinor: 0,
  svcBp: 0,
  pay: 'CARD',
  partialPounds: '',
  alreadyPaidMinor: 0,
  tenderedPounds: '',
  guests: 2,
  idempotencyKey: makeIdempotencyKey(),
});

export function PosClient() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<PublicSettingsResponse | null>(null);
  const [categories, setCategories] = useState<MenuCategoryPublic[]>([]);
  const [tables, setTables] = useState<PublicTable[]>([]);
  const [floorTables, setFloorTables] = useState<StaffFloorTable[]>([]);
  const [orders, setOrders] = useState<StaffOrderView[]>([]);
  const [held, setHeld] = useState<HeldTicket[]>([]);

  const [posCat, setPosCat] = useState('all');
  const [posSearch, setPosSearch] = useState('');
  const [ticket, setTicket] = useState<TicketState>(emptyTicket);
  const [promoInput, setPromoInput] = useState('');
  const [askPricesMinor, setAskPricesMinor] = useState<Record<string, number>>({});

  // Dish modifier / Ask-us price modal
  const [modalDish, setModalDish] = useState<MenuItemPublic | null>(null);
  const [modalOpts, setModalOpts] = useState<Record<string, string>>({});
  const [modalQty, setModalQty] = useState(1);
  const [modalNote, setModalNote] = useState('');
  const [modalAskPounds, setModalAskPounds] = useState('');

  // Overlays
  const [heldOpen, setHeldOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [ordersFilter, setOrdersFilter] = useState<'all_open' | 'unpaid' | 'dine_in' | 'takeaway' | 'paid'>('all_open');
  const [ordersSearch, setOrdersSearch] = useState('');
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [adjustmentsOpen, setAdjustmentsOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [salesOpen, setSalesOpen] = useState(false);
  const [salesSummary, setSalesSummary] = useState<DailySalesSummaryResponse | null>(null);
  const [salesDate, setSalesDate] = useState('');
  const [salesLoading, setSalesLoading] = useState(false);
  const [salesFilter, setSalesFilter] = useState<
    'all' | 'paid' | 'unpaid' | 'cash' | 'card' | 'split' | 'online' | 'refunded' | 'voided'
  >('all');
  const [salesSearch, setSalesSearch] = useState('');
  const [salesShowAnalytics, setSalesShowAnalytics] = useState(true);
  const [xReadOpen, setXReadOpen] = useState(false);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [shiftStatus, setShiftStatus] = useState<CashShiftStatusResponse | null>(null);
  const [shiftFloatPounds, setShiftFloatPounds] = useState('100.00');
  const [shiftCountedPounds, setShiftCountedPounds] = useState('');
  const [shiftNotes, setShiftNotes] = useState('');
  const [refundTarget, setRefundTarget] = useState<{ orderId: string; orderNumber: number; paymentId: string; amountMinor: number; method: string } | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundPin, setRefundPin] = useState('');
  const [refundErr, setRefundErr] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [receiptData, setReceiptData] = useState<ReceiptResponse | null>(null);
  const [sending, setSending] = useState(false);
  const [paying, setPaying] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [toastOn, setToastOn] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [ink, setInk] = useState({ left: 0, width: 0 });

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastOn(true);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastOn(false), 2400);
  }, []);

  const refreshLive = useCallback(async () => {
    const [ordRes, heldRes, floorRes] = await Promise.all([
      apiFetch('/api/v1/orders', { schema: KitchenOrdersResponseSchema }),
      apiFetch('/api/v1/pos/held', { schema: HeldTicketsListResponseSchema }),
      apiFetch('/api/v1/floor', { schema: StaffFloorResponseSchema }).catch(() => null),
    ]);
    setOrders(ordRes.orders);
    setHeld(heldRes.held);
    if (floorRes) setFloorTables(floorRes.tables);
  }, []);

  useEffect(() => {
    Promise.all([
      apiFetch('/api/v1/auth/me', { schema: AuthResponseSchema }),
      apiFetch('/api/v1/settings/public', { schema: PublicSettingsResponseSchema }),
      apiFetch('/api/v1/menu', { schema: PublicMenuResponseSchema }),
    ])
      .then(async ([authRes, setRes, menuRes]) => {
        setUser(authRes.user);
        setSettings(setRes);
        setCategories(menuRes.categories);
        setTables(menuRes.tables);
        await refreshLive();
      })
      .catch(() => {
        router.replace('/staff/login');
      });
  }, [router, refreshLive]);

  const todayYmd = useMemo(() => {
    const tz = settings?.timezone ?? 'Europe/London';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }, [settings?.timezone]);

  const shiftYmd = (ymd: string, deltaDays: number): string => {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(y!, m! - 1, d! + deltaDays)).toISOString().slice(0, 10);
  };

  const loadDailySales = useCallback(
    async (dateOverride?: string) => {
      setSalesLoading(true);
      try {
        const query =
          dateOverride && /^\d{4}-\d{2}-\d{2}$/.test(dateOverride)
            ? `?date=${encodeURIComponent(dateOverride)}`
            : '';
        const data = await apiFetch(`/api/v1/sales/daily${query}`, {
          schema: DailySalesSummaryResponseSchema,
        });
        setSalesSummary(data);
        setSalesDate(data.date);
      } catch {
        toast('Unable to load sales summary');
      } finally {
        setSalesLoading(false);
      }
    },
    [toast],
  );

  const openSalesModal = async () => {
    setSalesOpen(true);
    setSalesFilter('all');
    setSalesSearch('');
    await loadDailySales(todayYmd || undefined);
  };

  const downloadDailySalesCsv = async () => {
    if (!salesSummary) return;
    try {
      const res = await fetch(
        `${getPublicApiUrl()}/api/v1/sales/daily/csv?date=${encodeURIComponent(salesSummary.date)}`,
        { credentials: 'include' },
      );
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `daily-sales-${salesSummary.date}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast(`Exported daily-sales-${salesSummary.date}.csv`);
    } catch {
      toast('Unable to export CSV');
    }
  };

  const loadShiftStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/shifts/current', {
        schema: CashShiftStatusResponseSchema,
      });
      setShiftStatus(res);
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Unable to load cash drawer shift');
    }
  }, [toast]);

  const openShiftModal = async () => {
    setShiftOpen(true);
    await loadShiftStatus();
  };

  const handleOpenShift = async () => {
    try {
      const openingFloatMinor = Math.max(0, Math.round((parseFloat(shiftFloatPounds) || 0) * 100));
      const res = await apiFetch('/api/v1/shifts/open', {
        method: 'POST',
        body: { openingFloatMinor, notes: shiftNotes.trim() || undefined },
        schema: CashShiftStatusResponseSchema,
      });
      setShiftStatus(res);
      setShiftNotes('');
      toast('Cash drawer shift opened');
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Failed to open cash drawer shift');
    }
  };

  const handleCloseShift = async () => {
    try {
      const countedCashMinor = Math.max(0, Math.round((parseFloat(shiftCountedPounds) || 0) * 100));
      const res = await apiFetch('/api/v1/shifts/close', {
        method: 'POST',
        body: { countedCashMinor, notes: shiftNotes.trim() || undefined },
        schema: CashShiftStatusResponseSchema,
      });
      setShiftStatus(res);
      setShiftCountedPounds('');
      setShiftNotes('');
      toast('Z-Read completed & shift closed');
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Failed to close shift');
    }
  };

  const submitRefund = async () => {
    if (!refundTarget) return;
    setRefundErr(null);
    try {
      await apiFetch(`/api/v1/orders/${refundTarget.orderId}/refund`, {
        method: 'POST',
        body: {
          paymentId: refundTarget.paymentId,
          reason: refundReason,
          managerPin: refundPin,
        },
      });
      toast(`Refunded payment on #${refundTarget.orderNumber}`);
      setRefundTarget(null);
      setRefundReason('');
      setRefundPin('');
      await Promise.all([refreshLive(), loadDailySales(salesDate || undefined)]);
    } catch (err) {
      setRefundErr(err instanceof ApiClientError ? err.message : 'Unable to process refund');
    }
  };

  const syncOfflineQueue = useCallback(async () => {
    setSyncingQueue(true);
    try {
      const { synced, remaining } = await flushPosQueue();
      setPendingSyncCount(remaining);
      if (synced > 0) {
        toast(`Synced ${synced} offline POS action(s)`);
        await refreshLive();
      }
    } finally {
      setSyncingQueue(false);
    }
  }, [toast, refreshLive]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOffline(!navigator.onLine);
    void listQueuedPosActions().then((items) => setPendingSyncCount(items.length));
    const goOff = () => setIsOffline(true);
    const goOn = () => {
      setIsOffline(false);
      void syncOfflineQueue();
    };
    window.addEventListener('offline', goOff);
    window.addEventListener('online', goOn);
    return () => {
      window.removeEventListener('offline', goOff);
      window.removeEventListener('online', goOn);
    };
  }, [syncOfflineQueue]);

  useEffect(() => {
    if (!user) return;
    return connectRealtimeStream(['kitchen', 'floor', 'pos'], {
      onEvent: (evt) => {
        if (evt.type === 'MENU_UPDATED') {
          void apiFetch('/api/v1/menu', { schema: PublicMenuResponseSchema })
            .then((menuRes) => {
              setCategories(menuRes.categories);
              setTables(menuRes.tables);
            })
            .catch(() => {
              // Ignore transient error
            });
          return;
        }
        void refreshLive();
        if (salesOpen) {
          void loadDailySales();
        }
      },
    });
  }, [user, refreshLive, salesOpen, loadDailySales]);

  useEffect(() => {
    const bar = tabBarRef.current;
    const active = bar?.querySelector<HTMLButtonElement>('button.active');
    if (active) setInk({ left: active.offsetLeft, width: active.offsetWidth });
  }, [posCat, categories]);

  const allItems = useMemo(() => categories.flatMap((c) => c.items), [categories]);

  const categoryColorIndex = useMemo(() => {
    const map = new Map<string, number>();
    categories.forEach((c, idx) => map.set(c.key, idx % 8));
    return map;
  }, [categories]);

  const inTicketQtyByItemId = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of ticket.lines) {
      map.set(l.menuItemId, (map.get(l.menuItemId) ?? 0) + l.qty);
    }
    return map;
  }, [ticket.lines]);

  const gridItems = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    return allItems.filter(
      (m) =>
        m.isAvailable &&
        (posCat === 'all' || m.categoryKey === posCat) &&
        (!q || m.name.toLowerCase().includes(q)),
    );
  }, [allItems, posCat, posSearch]);

  const soldOutSearchMatches = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    if (!q) return [];
    return allItems.filter(
      (m) =>
        !m.isAvailable &&
        (posCat === 'all' || m.categoryKey === posCat) &&
        m.name.toLowerCase().includes(q),
    );
  }, [allItems, posCat, posSearch]);

  const fixedOffMinor = Math.max(0, Math.round((parseFloat(ticket.amtPounds) || 0) * 100));
  const totals = useMemo(() => {
    const vatRateBp = settings?.vatRateBp ?? 2000;
    return calculateTotalsMinor(
      ticket.lines.map((l) => {
        const askMinor = l.isAskPrice ? Math.round((parseFloat(l.askPricePounds) || 0) * 100) : 0;
        return {
          unitPriceMinor: l.isAskPrice ? askMinor : l.unitPriceMinor,
          qty: l.qty,
        };
      }),
      {
        promoPercentOff: ticket.promoPercentOff,
        discountPercentOff: ticket.pct,
        discountFixedMinor: fixedOffMinor + ticket.promoFixedMinor,
        serviceChargeBp: ticket.svcBp,
        vatRateBp,
        pricesIncludeVat: settings?.pricesIncludeVat ?? true,
      },
    );
  }, [ticket, fixedOffMinor, settings]);

  const addTicketLine = (line: TicketLine) => {
    setTicket((prev) => {
      const idx = prev.lines.findIndex((l) => l.key === line.key);
      if (idx !== -1) {
        const next = [...prev.lines];
        next[idx] = { ...next[idx]!, qty: next[idx]!.qty + line.qty };
        return { ...prev, lines: next };
      }
      return { ...prev, lines: [...prev.lines, line] };
    });
  };

  const openPosDish = (item: MenuItemPublic) => {
    const defaults: Record<string, string> = {};
    for (const g of item.modifierGroups) {
      const def = g.options.find((o) => o.isDefault) ?? g.options[0];
      if (def) defaults[g.id] = def.id;
    }
    setModalDish(item);
    setModalOpts(defaults);
    setModalQty(1);
    setModalNote('');
    const saved = askPricesMinor[item.id];
    setModalAskPounds(saved ? (saved / 100).toFixed(2) : '');
  };

  const handleDishTap = (item: MenuItemPublic) => {
    if (item.priceMinor === null || item.modifierGroups.length > 0) {
      openPosDish(item);
      return;
    }
    addTicketLine({
      key: `${item.id}|`,
      menuItemId: item.id,
      name: item.name,
      unitPriceMinor: item.priceMinor,
      isAskPrice: false,
      askPricePounds: '',
      qty: 1,
      selectedOptionIds: [],
      modifierLabels: [],
      kitchenNote: '',
    });
  };

  const confirmDishModal = () => {
    if (!modalDish) return;
    const chosen = modalDish.modifierGroups
      .map((g) => {
        const opt = g.options.find((o) => o.id === modalOpts[g.id]);
        return opt ? { groupKey: g.key, opt } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const extraMinor = chosen.reduce((s, x) => s + x.opt.priceMinor, 0);
    const askMinor =
      modalDish.priceMinor === null ? Math.round((parseFloat(modalAskPounds) || 0) * 100) : 0;
    if (modalDish.priceMinor === null && askMinor > 0) {
      setAskPricesMinor((prev) => ({ ...prev, [modalDish.id]: askMinor }));
    }

    const isStillAsk = modalDish.priceMinor === null && askMinor <= 0;
    const unitPriceMinor = (modalDish.priceMinor ?? askMinor) + extraMinor;
    const modLabels = chosen.map((x) =>
      x.groupKey === 'base' && x.opt.priceMinor > 0 ? `+ ${x.opt.label}` : x.opt.label,
    );
    const optIds = chosen.map((x) => x.opt.id);
    const note = modalNote.trim();

    addTicketLine({
      key: [modalDish.id, optIds.join(','), note, unitPriceMinor].join('|'),
      menuItemId: modalDish.id,
      name: modalDish.name,
      unitPriceMinor,
      isAskPrice: isStillAsk,
      askPricePounds: askMinor > 0 ? (askMinor / 100).toFixed(2) : '',
      qty: modalQty,
      selectedOptionIds: optIds,
      modifierLabels: modLabels,
      kitchenNote: note,
    });
    setModalDish(null);
  };

  const applyPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) {
      setTicket((p) => ({ ...p, promoCode: '', promoPercentOff: 0, promoFixedMinor: 0 }));
      setPromoInput('');
      return;
    }
    try {
      const res = await apiFetch('/api/v1/promos/validate', {
        method: 'POST',
        body: { code, subtotalMinor: totals.subtotalMinor },
        schema: ValidatePromoResponseSchema,
      });
      if (res.valid) {
        setTicket((p) => ({
          ...p,
          promoCode: res.code,
          promoPercentOff: res.percentOff,
          promoFixedMinor: res.amountOffMinor,
        }));
        setPromoInput(res.code);
        toast(`${res.code} applied`);
      } else {
        toast(res.reason || 'Promo code not recognised');
      }
    } catch {
      toast('Unable to validate promo code');
    }
  };

  const buildOrderPayload = () => ({
    type: ticket.type,
    tableNumber: ticket.type === 'DINE_IN' ? ticket.tableNumber : null,
    promoCode: ticket.promoCode || undefined,
    discountPercentOff: ticket.pct,
    discountFixedMinor: fixedOffMinor,
    serviceChargeBp: ticket.svcBp,
    guestName: ticket.guestName || undefined,
    expectedVersion: ticket.expectedVersion ?? undefined,
    lines: ticket.lines.map((l) => ({
      menuItemId: l.menuItemId,
      qty: l.qty,
      selectedOptionIds: l.selectedOptionIds,
      kitchenNote: l.kitchenNote || undefined,
      askPriceMinor: l.isAskPrice
        ? Math.round((parseFloat(l.askPricePounds) || 0) * 100)
        : undefined,
    })),
  });

  const validateTicketReady = () => {
    if (!ticket.lines.length) {
      toast('Ticket is empty');
      return false;
    }
    const unpriced = ticket.lines.find(
      (l) => l.isAskPrice && (!parseFloat(l.askPricePounds) || parseFloat(l.askPricePounds) <= 0),
    );
    if (unpriced) {
      toast(`Set a price for "${unpriced.name}" first`);
      return false;
    }
    return true;
  };

  const upsertTicketOrder = async (): Promise<StaffOrderView> => {
    const body = buildOrderPayload();
    return ticket.orderId
      ? apiFetch(`/api/v1/pos/orders/${ticket.orderId}`, {
          method: 'PUT',
          body,
          schema: StaffOrderViewSchema,
        })
      : apiFetch('/api/v1/pos/orders', {
          method: 'POST',
          body,
          headers: { 'X-Idempotency-Key': ticket.idempotencyKey },
          schema: StaffOrderViewSchema,
        });
  };

  const sendToKitchen = async () => {
    if (!validateTicketReady()) return;

    setSending(true);
    try {
      const saved = await upsertTicketOrder();

      toast(
        ticket.orderId
          ? `Order #${saved.orderNumber} updated in kitchen`
          : `Order #${saved.orderNumber} sent to kitchen`,
      );
      setTicket(emptyTicket());
      setPromoInput('');
      await refreshLive();
    } catch (err) {
      if (!(err instanceof ApiClientError) && !ticket.orderId) {
        try {
          await enqueuePosAction({
            idempotencyKey: ticket.idempotencyKey,
            endpoint: '/api/v1/pos/orders',
            method: 'POST',
            body: buildOrderPayload() as unknown as Record<string, unknown>,
            label: ticket.tableNumber ? `Table ${ticket.tableNumber}` : ticket.type,
          });
          const q = await listQueuedPosActions();
          setPendingSyncCount(q.length);
          setTicket(emptyTicket());
          setPromoInput('');
          toast('Offline — ticket queued locally in IndexedDB for automatic sync');
          return;
        } catch {
          // Fallback to error toast if IndexedDB unavailable
        }
      }
      toast(err instanceof ApiClientError ? err.message : 'Failed to send order');
    } finally {
      setSending(false);
    }
  };

  const openOrderReceipt = async (orderId: string) => {
    try {
      const rec = await apiFetch(`/api/v1/orders/${orderId}/receipt`, {
        schema: ReceiptResponseSchema,
      });
      setReceiptData(rec);
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Failed to load receipt');
    }
  };

  const openDraftBill = async () => {
    if (!validateTicketReady() || !settings) return;
    if (ticket.orderId) {
      await openOrderReceipt(ticket.orderId);
      return;
    }
    const draftOrder: StaffOrderView = {
      id: 'draft',
      orderNumber: ticket.orderNumber ?? 0,
      type: ticket.type,
      source: 'TILL',
      status: 'RECEIVED',
      version: 1,
      isUpdated: false,
      tableNumber: ticket.type === 'DINE_IN' ? ticket.tableNumber : null,
      guestInitial: null,
      subtotalMinor: totals.subtotalMinor,
      discountMinor: totals.discountMinor,
      discountLabel: ticket.promoCode || (ticket.pct ? `${ticket.pct}%` : null),
      serviceChargeBp: ticket.svcBp,
      serviceMinor: totals.serviceMinor,
      netMinor: totals.netMinor,
      vatMinor: totals.vatMinor,
      totalMinor: totals.totalMinor,
      isPaid: false,
      paidAt: null,
      payments: [],
      receivedAt: new Date().toISOString(),
      preparingAt: null,
      readyAt: null,
      servedAt: null,
      completedAt: null,
      cancelledAt: null,
      lines: ticket.lines.map((l, idx) => ({
        id: `draft-${idx}`,
        menuItemId: l.menuItemId,
        name: l.name,
        unitPriceMinor: l.isAskPrice
          ? Math.round((parseFloat(l.askPricePounds) || 0) * 100)
          : l.unitPriceMinor,
        qty: l.qty,
        isAskPrice: false,
        modifiers: l.modifierLabels,
        allergens: [],
        kitchenNote: l.kitchenNote || null,
        prepStation: 'WOK',
        status: 'RECEIVED',
        isUpdatedLine: false,
      })),
      statusEvents: [],
    };
    setReceiptData({
      restaurant: {
        name: settings.name,
        tagline: settings.tagline,
        addressLine1: settings.addressLine1,
        cityPostcode: settings.cityPostcode,
        phone: settings.phone,
        vatNumber: settings.vatNumber ?? null,
        currencySymbol: settings.currencySymbol,
        vatRateBp: settings.vatRateBp,
        pricesIncludeVat: settings.pricesIncludeVat,
        timezone: settings.timezone,
      },
      order: draftOrder,
      plainText: '',
    });
  };

  const completePayment = async () => {
    if (!validateTicketReady()) return;

    const remainingBeforeMinor = Math.max(0, totals.totalMinor - ticket.alreadyPaidMinor);
    const parsedPartial = parseFloat(ticket.partialPounds);
    const partialMinor =
      ticket.partialPounds.trim() && Number.isFinite(parsedPartial) && parsedPartial > 0
        ? Math.round(parsedPartial * 100)
        : null;
    if (partialMinor !== null && partialMinor > remainingBeforeMinor) {
      toast('Partial amount exceeds remaining balance');
      return;
    }

    const chargeTargetMinor = partialMinor ?? remainingBeforeMinor;
    const tenderedMinor = Math.round((parseFloat(ticket.tenderedPounds) || 0) * 100);
    if (ticket.pay === 'CASH' && tenderedMinor < chargeTargetMinor) {
      toast('Cash tendered is less than the charge amount');
      return;
    }

    setPaying(true);
    let savedOrder: StaffOrderView | null = null;
    try {
      savedOrder = await upsertTicketOrder();
      setTicket((prev) => ({
        ...prev,
        orderId: savedOrder!.id,
        orderNumber: savedOrder!.orderNumber,
        expectedVersion: savedOrder!.version,
      }));

      const payRes = await apiFetch(`/api/v1/orders/${savedOrder.id}/pay`, {
        method: 'POST',
        headers: { 'X-Idempotency-Key': ticket.idempotencyKey },
        body: {
          method: ticket.pay,
          ...(partialMinor !== null ? { amountMinor: partialMinor } : {}),
          tenderedMinor: ticket.pay === 'CASH' ? tenderedMinor : undefined,
          splitGuests: ticket.pay === 'SPLIT' ? ticket.guests : undefined,
          expectedVersion: savedOrder.version,
          idempotencyKey: ticket.idempotencyKey,
        },
        schema: SettlePaymentResponseSchema,
      });

      const rem = payRes.remainingMinor ?? 0;
      if (rem > 0) {
        toast(
          `Partial ${ticket.pay} payment recorded · ${formatMoney(rem, settings?.currencySymbol ?? '£')} remaining`,
        );
        setTicket((prev) => ({
          ...prev,
          orderId: payRes.order.id,
          orderNumber: payRes.order.orderNumber,
          expectedVersion: payRes.order.version,
          alreadyPaidMinor: payRes.paidMinor ?? prev.alreadyPaidMinor + chargeTargetMinor,
          partialPounds: '',
          tenderedPounds: '',
          idempotencyKey: makeIdempotencyKey(),
        }));
        await refreshLive();
      } else {
        const msg = payRes.tableSessionClosed
          ? `Order #${payRes.order.orderNumber} paid · Table ${payRes.freedTableNumber} ${payRes.newTableStatus === 'NEEDS_CLEANING' ? 'needs cleaning' : 'freed'}`
          : `Order #${payRes.order.orderNumber} paid`;
        toast(msg);

        setTicket(emptyTicket());
        setPromoInput('');
        await Promise.all([refreshLive(), openOrderReceipt(payRes.order.id)]);
      }
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Payment failed');
    } finally {
      setPaying(false);
    }
  };

  const holdCurrentTicket = async () => {
    if (!ticket.lines.length) {
      toast('Ticket is empty');
      return;
    }
    const label =
      ticket.type === 'DINE_IN' && ticket.tableNumber
        ? `Table ${ticket.tableNumber}`
        : ticket.type === 'DINE_IN'
          ? 'Dine-In'
          : ticket.type;

    await apiFetch('/api/v1/pos/held', {
      method: 'POST',
      body: {
        label,
        payload: ticket as unknown as Record<string, unknown>,
      },
    });
    setTicket(emptyTicket());
    setPromoInput('');
    toast('Order held');
    await refreshLive();
  };

  const recallHeld = async (h: HeldTicket) => {
    const recalled = h.payload as unknown as TicketState;
    setTicket({ ...emptyTicket(), ...recalled });
    setPromoInput(recalled.promoCode || '');
    await apiFetch(`/api/v1/pos/held/${h.id}`, { method: 'DELETE' });
    setHeldOpen(false);
    await refreshLive();
  };

  const loadOrderIntoTill = (o: StaffOrderView) => {
    const mappedLines: TicketLine[] = o.lines
      .filter((l) => l.menuItemId)
      .map((l) => {
        const item = allItems.find((m) => m.id === l.menuItemId);
        // Re-resolve modifier option IDs from label snapshots where possible
        const optionIds: string[] = [];
        if (item) {
          for (const g of item.modifierGroups) {
            for (const opt of g.options) {
              const expectedLabel =
                g.key === 'base' && opt.priceMinor > 0 ? `+ ${opt.label}` : opt.label;
              if (l.modifiers.includes(expectedLabel) || l.modifiers.includes(opt.label)) {
                optionIds.push(opt.id);
              }
            }
          }
        }
        return {
          key: `${l.menuItemId}|${optionIds.join(',')}|${l.kitchenNote ?? ''}|${l.unitPriceMinor}`,
          menuItemId: l.menuItemId!,
          name: l.name,
          unitPriceMinor: l.unitPriceMinor,
          isAskPrice: l.isAskPrice,
          askPricePounds: l.isAskPrice ? '' : (l.unitPriceMinor / 100).toFixed(2),
          qty: l.qty,
          selectedOptionIds: optionIds,
          modifierLabels: l.modifiers,
          kitchenNote: l.kitchenNote ?? '',
        };
      });

    const paidSoFar = o.payments
      .filter((p) => p.status === 'SUCCEEDED')
      .reduce((sum, p) => sum + p.amountMinor, 0);

    setTicket({
      ...emptyTicket(),
      orderId: o.id,
      orderNumber: o.orderNumber,
      expectedVersion: o.version,
      type: o.type === 'COLLECTION' ? 'TAKEAWAY' : (o.type as PosOrderType),
      tableNumber: o.tableNumber,
      guestName: '',
      lines: mappedLines,
      svcBp: o.serviceChargeBp,
      alreadyPaidMinor: paidSoFar,
    });
    setOrdersOpen(false);
    setSalesOpen(false);
  };

  const openActiveOrders = useMemo(
    () => orders.filter((o) => !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(o.status) || !o.isPaid),
    [orders],
  );
  const existingOpenTableOrder =
    ticket.type === 'DINE_IN' && ticket.tableNumber != null && !ticket.orderId
      ? openActiveOrders.find((o) => o.tableNumber === ticket.tableNumber && !o.isPaid) ?? null
      : null;

  const filteredModalOrders = useMemo(() => {
    const base =
      ordersFilter === 'paid'
        ? orders.filter((o) => o.isPaid)
        : ordersFilter === 'unpaid'
          ? openActiveOrders.filter((o) => !o.isPaid)
          : ordersFilter === 'dine_in'
            ? openActiveOrders.filter((o) => o.type === 'DINE_IN')
            : ordersFilter === 'takeaway'
              ? openActiveOrders.filter((o) => o.type !== 'DINE_IN')
              : openActiveOrders;
    const q = ordersSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (o) =>
        String(o.orderNumber).includes(q) ||
        (o.tableNumber != null && `t${o.tableNumber}`.includes(q)) ||
        (o.guestInitial && o.guestInitial.toLowerCase().includes(q)),
    );
  }, [orders, openActiveOrders, ordersFilter, ordersSearch]);

  const filteredSalesOrders = useMemo(() => {
    if (!salesSummary) return [];
    const base =
      salesFilter === 'voided'
        ? salesSummary.voidedOrders
        : salesSummary.orders.filter((o) => {
            if (salesFilter === 'paid') return o.isPaid;
            if (salesFilter === 'unpaid') return !o.isPaid;
            if (salesFilter === 'cash') {
              return o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'CASH');
            }
            if (salesFilter === 'card') {
              return o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'CARD');
            }
            if (salesFilter === 'split') {
              return o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'SPLIT');
            }
            if (salesFilter === 'online') {
              return o.source === 'ONLINE' || o.source === 'QR';
            }
            if (salesFilter === 'refunded') {
              return o.payments.some((p) => p.status === 'REFUNDED');
            }
            return true;
          });

    const q = salesSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (o) =>
        `#${o.orderNumber}`.toLowerCase().includes(q) ||
        String(o.orderNumber).includes(q) ||
        (o.tableNumber != null && `t${o.tableNumber}`.includes(q)) ||
        (o.guestInitial && o.guestInitial.toLowerCase().includes(q)) ||
        o.type.toLowerCase().includes(q) ||
        o.lines.some((l) => l.name.toLowerCase().includes(q)) ||
        o.payments.some((p) => p.method.toLowerCase().includes(q)),
    );
  }, [salesSummary, salesFilter, salesSearch]);

  const salesHourlyChart = useMemo(() => {
    const buckets = salesSummary?.hourlyBreakdown ?? [];
    if (buckets.length === 0) {
      return { visible: [], maxRev: 1, peak: null as DailySalesSummaryResponse['hourlyBreakdown'][number] | null };
    }
    const active = buckets.filter((b) => b.ordersCount > 0 || b.revenueMinor > 0);
    const startH = active.length > 0 ? Math.min(11, active[0]!.hour) : 11;
    const endH = active.length > 0 ? Math.max(22, active[active.length - 1]!.hour) : 22;
    const visible = buckets.slice(startH, endH + 1);
    const maxRev = Math.max(1, ...visible.map((b) => b.revenueMinor));
    const peak =
      visible.reduce<DailySalesSummaryResponse['hourlyBreakdown'][number] | null>((best, b) => {
        if (!best || b.revenueMinor > best.revenueMinor) return b;
        return best;
      }, null) ?? null;
    return { visible, maxRev, peak: peak && peak.revenueMinor > 0 ? peak : null };
  }, [salesSummary]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalDish(null);
        setTablePickerOpen(false);
        setHeldOpen(false);
        setOrdersOpen(false);
        setSalesOpen(false);
        setXReadOpen(false);
        setShiftOpen(false);
        setReceiptData(null);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!user || !settings) {
    return (
      <div className="min-h-screen bg-linen flex items-center justify-center p-6 text-stone font-semibold">
        Loading POS till…
      </div>
    );
  }

  const sym = settings.currencySymbol;
  const floorStatusMap = new Map(floorTables.map((tb) => [tb.tableNumber, tb.status]));
  const remainingDueMinor = Math.max(0, totals.totalMinor - ticket.alreadyPaidMinor);
  const parsedPartialMinor =
    ticket.partialPounds.trim() && Number.isFinite(parseFloat(ticket.partialPounds))
      ? Math.round(parseFloat(ticket.partialPounds) * 100)
      : null;
  const activeChargeMinor =
    parsedPartialMinor && parsedPartialMinor > 0 ? parsedPartialMinor : remainingDueMinor;
  const tenderedMinor = Math.round((parseFloat(ticket.tenderedPounds) || 0) * 100);
  const changeDueMinor = Math.max(0, tenderedMinor - activeChargeMinor);
  const perGuestMinor = Math.round(activeChargeMinor / Math.max(2, ticket.guests));
  const paymentMethods: PaymentMethod[] = settings.featureFlags.stripe
    ? ['CARD', 'CASH', 'SPLIT', 'STRIPE']
    : ['CARD', 'CASH', 'SPLIT'];

  return (
    <div className="min-h-screen flex flex-col">
      <StaffBar
        user={user}
        rightSlot={
          <>
            <button type="button" className="sbtn" onClick={() => void openShiftModal()}>
              <span>Drawer / Z-Read</span>
            </button>
            <button type="button" className="sbtn" onClick={() => void openSalesModal()}>
              <Icon name="chart" />
              <span>Sales</span>
            </button>
            <button type="button" className="sbtn" onClick={() => setHeldOpen(true)}>
              <span>Held</span>
              <i>{held.length}</i>
            </button>
            <button type="button" className="sbtn" onClick={() => setOrdersOpen(true)}>
              <span>Open Orders</span>
              <i>{openActiveOrders.length}</i>
            </button>
          </>
        }
      />

      {(isOffline || pendingSyncCount > 0) && (
        <div
          className="bg-crimson text-white px-4 py-2 text-[13px] font-bold flex flex-wrap items-center justify-center gap-3"
          role="alert"
        >
          <span>
            {isOffline
              ? `Offline — network connection lost. New tickets queue locally in IndexedDB (${pendingSyncCount} pending).`
              : `Back online — ${pendingSyncCount} queued offline ticket(s) waiting to sync.`}
          </span>
          {!isOffline && pendingSyncCount > 0 && (
            <button
              type="button"
              disabled={syncingQueue}
              className="h-[28px] px-3 rounded-[4px] bg-white text-crimson text-[12px] font-bold"
              onClick={() => void syncOfflineQueue()}
            >
              {syncingQueue ? 'Syncing…' : 'Sync Now'}
            </button>
          )}
        </div>
      )}

      <div className="pos">
        <div className="pos-left">
          <div className="pos-top">
            <div className="pos-tabs-wrap">
              <button
                type="button"
                className="pos-tab-nav"
                aria-label="Scroll categories left"
                onClick={() => tabBarRef.current?.scrollBy({ left: -220, behavior: 'smooth' })}
              >
                ‹
              </button>
              <div className="tabs" ref={tabBarRef}>
                <button
                  type="button"
                  className={posCat === 'all' ? 'active' : ''}
                  onClick={() => setPosCat('all')}
                >
                  All<span className="pos-tab-cnt">{allItems.filter((i) => i.isAvailable).length}</span>
                </button>
                {categories.map((c) => {
                  const availCount = c.items.filter((i) => i.isAvailable).length;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      className={posCat === c.key ? 'active' : ''}
                      onClick={() => setPosCat(c.key)}
                    >
                      {c.name}
                      <span className="pos-tab-cnt">{availCount}</span>
                    </button>
                  );
                })}
                <span
                  className="ink"
                  style={{ width: `${ink.width}px`, transform: `translateX(${ink.left}px)` }}
                />
              </div>
              <button
                type="button"
                className="pos-tab-nav"
                aria-label="Scroll categories right"
                onClick={() => tabBarRef.current?.scrollBy({ left: 220, behavior: 'smooth' })}
              >
                ›
              </button>
            </div>

            <div className="search">
              <Icon name="search" />
              <input
                ref={searchInputRef}
                type="search"
                value={posSearch}
                onChange={(e) => setPosSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && gridItems.length === 1) {
                    e.preventDefault();
                    handleDishTap(gridItems[0]!);
                    setPosSearch('');
                  }
                }}
                placeholder="Search (/ key)"
                aria-label="Search dishes"
              />
              {posSearch && (
                <button
                  type="button"
                  className="pos-search-clear"
                  aria-label="Clear search"
                  onClick={() => setPosSearch('')}
                >
                  ×
                </button>
              )}
            </div>
          </div>

          <div className="pos-grid">
            {gridItems.length === 0 && soldOutSearchMatches.length === 0 ? (
              <p className="tk-empty">No dishes found.</p>
            ) : (
              <>
                {gridItems.map((m) => {
                  const catIdx = categoryColorIndex.get(m.categoryKey) ?? 7;
                  const ticketQty = inTicketQtyByItemId.get(m.id) ?? 0;
                  const hasOptions = m.modifierGroups.length > 0 || m.priceMinor === null;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`pbtn pcat-${catIdx} ${ticketQty > 0 ? 'is-in-ticket' : ''}`}
                      onClick={() => handleDishTap(m)}
                    >
                      <div className="pbtn-head">
                        <b>{m.name}</b>
                        {ticketQty > 0 && <span className="pbtn-qty">{ticketQty}</span>}
                      </div>
                      <div className="flex items-center justify-between gap-1.5 w-full">
                        {m.priceMinor == null ? (
                          <span className="ask">
                            {askPricesMinor[m.id]
                              ? formatMoney(askPricesMinor[m.id]!, sym)
                              : 'Set price'}
                          </span>
                        ) : (
                          <span>{formatMoney(m.priceMinor, sym)}</span>
                        )}
                        <div className="flex items-center gap-1">
                          {hasOptions && <small className="pbtn-opts">Opts</small>}
                          {m.stockRemaining != null && m.stockRemaining > 0 && m.stockRemaining <= 5 && (
                            <small className="text-[10.5px] font-bold text-res">
                              {m.stockRemaining} left
                            </small>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
                {soldOutSearchMatches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled
                    className="pbtn is-soldout"
                    title="86'd / Sold Out"
                  >
                    <div className="pbtn-head">
                      <b>{m.name}</b>
                      <small className="pbtn-sold-tag">86 · Sold Out</small>
                    </div>
                    <span>
                      {m.priceMinor == null ? 'Ask us' : formatMoney(m.priceMinor, sym)}
                    </span>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>

        <aside className="tk">
          <div className="tk-head">
            <h2>
              Ticket
              {ticket.orderNumber ? <span>#{ticket.orderNumber} · editing</span> : null}
            </h2>
            <button
              type="button"
              className="mini"
              style={confirmClear ? { borderColor: 'var(--crimson)', color: 'var(--crimson)' } : undefined}
              disabled={ticket.lines.length === 0 && !ticket.orderId}
              onClick={() => {
                if (ticket.lines.length > 0 && !confirmClear) {
                  setConfirmClear(true);
                  return;
                }
                setConfirmClear(false);
                setTicket(emptyTicket());
                setPromoInput('');
              }}
            >
              {confirmClear ? 'Confirm clear?' : 'Clear'}
            </button>
          </div>

          <div className="tk-scroll">
            <div className="seg">
              {(['DINE_IN', 'TAKEAWAY', 'DELIVERY'] as const).map((tp) => (
                <button
                  key={tp}
                  type="button"
                  className={ticket.type === tp ? 'active' : ''}
                  onClick={() => setTicket((p) => ({ ...p, type: tp }))}
                >
                  {tp === 'DINE_IN' ? 'Dine-In' : tp === 'TAKEAWAY' ? 'Takeaway' : 'Delivery'}
                </button>
              ))}
            </div>

            {ticket.type === 'DINE_IN' ? (
              <div className="tk-meta-row">
                <div>
                  <span className="tk-lbl">Table</span>
                  <div className="tk-table-pick-row">
                    <select
                      className="inp"
                      value={ticket.tableNumber ?? ''}
                      onChange={(e) =>
                        setTicket((p) => ({
                          ...p,
                          tableNumber: e.target.value ? Number(e.target.value) : null,
                        }))
                      }
                    >
                      <option value="">No table</option>
                      {tables.map((tb) => {
                        const liveStatus = floorStatusMap.get(tb.tableNumber);
                        const statusLabel =
                          liveStatus === 'OCCUPIED'
                            ? ' · Occupied'
                            : liveStatus === 'RESERVED'
                              ? ' · Reserved'
                              : liveStatus === 'NEEDS_CLEANING'
                                ? ' · Cleaning'
                                : liveStatus === 'AVAILABLE'
                                  ? ' · Available'
                                  : '';
                        return (
                          <option key={tb.id} value={tb.tableNumber}>
                            Table {tb.tableNumber} · {tb.seats} seats{statusLabel}
                          </option>
                        );
                      })}
                    </select>
                    <button
                      type="button"
                      className="mini"
                      style={{ height: 40, flex: 'none' }}
                      onClick={() => setTablePickerOpen(true)}
                    >
                      Grid
                    </button>
                  </div>
                </div>
                <div>
                  <span className="tk-lbl">Guest</span>
                  <input
                    className="inp"
                    type="text"
                    value={ticket.guestName}
                    onChange={(e) => setTicket((p) => ({ ...p, guestName: e.target.value }))}
                    placeholder="Guest name"
                    aria-label="Guest name"
                  />
                </div>
              </div>
            ) : (
              <div>
                <span className="tk-lbl">Guest</span>
                <input
                  className="inp"
                  type="text"
                  value={ticket.guestName}
                  onChange={(e) => setTicket((p) => ({ ...p, guestName: e.target.value }))}
                  placeholder="Guest name (optional)"
                  aria-label="Guest name"
                />
              </div>
            )}

            {existingOpenTableOrder && (
              <div className="tk-table-alert">
                <span>
                  Table <b>{ticket.tableNumber}</b> has open{' '}
                  <b>#{existingOpenTableOrder.orderNumber}</b> (
                  {formatMoney(existingOpenTableOrder.totalMinor, sym)})
                </span>
                <button
                  type="button"
                  className="mini"
                  onClick={() => loadOrderIntoTill(existingOpenTableOrder)}
                >
                  Load #{existingOpenTableOrder.orderNumber}
                </button>
              </div>
            )}

            <div className="tk-lines">
              {ticket.lines.length === 0 ? (
                <p className="tk-empty">Tap a dish to start a ticket.</p>
              ) : (
                ticket.lines.map((l, idx) => (
                  <div key={l.key} className="tl">
                    <div>
                      <b>{l.name}</b>
                      {l.modifierLabels.length > 0 && (
                        <div className="tags">
                          {l.modifierLabels.map((m) => (
                            <span key={m} className="tagm">
                              {m}
                            </span>
                          ))}
                        </div>
                      )}
                      {l.kitchenNote && <div className="bnote">“{l.kitchenNote}”</div>}
                    </div>
                    <span className="qty">
                      <button
                        type="button"
                        aria-label="-"
                        onClick={() =>
                          setTicket((p) => {
                            const next = [...p.lines];
                            const cur = next[idx]!;
                            if (cur.qty <= 1) next.splice(idx, 1);
                            else next[idx] = { ...cur, qty: cur.qty - 1 };
                            return { ...p, lines: next };
                          })
                        }
                      >
                        <Icon name="minus" />
                      </button>
                      <span>{l.qty}</span>
                      <button
                        type="button"
                        aria-label="+"
                        onClick={() =>
                          setTicket((p) => {
                            const next = [...p.lines];
                            next[idx] = { ...next[idx]!, qty: next[idx]!.qty + 1 };
                            return { ...p, lines: next };
                          })
                        }
                      >
                        <Icon name="plus" />
                      </button>
                    </span>
                    {l.isAskPrice ? (
                      <input
                        className="lp"
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder={`${sym} price`}
                        value={l.askPricePounds}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTicket((p) => {
                            const next = [...p.lines];
                            next[idx] = { ...next[idx]!, askPricePounds: val };
                            return { ...p, lines: next };
                          });
                        }}
                      />
                    ) : (
                      <span className="p">{formatMoney(l.unitPriceMinor * l.qty, sym)}</span>
                    )}
                    <button
                      type="button"
                      className="del"
                      aria-label="Remove"
                      onClick={() =>
                        setTicket((p) => ({
                          ...p,
                          lines: p.lines.filter((_, i) => i !== idx),
                        }))
                      }
                    >
                      <Icon name="x" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div>
              <button
                type="button"
                className="tk-fold-btn"
                onClick={() => setAdjustmentsOpen((v) => !v)}
              >
                <span>Discounts, Promo &amp; Service {adjustmentsOpen ? '▴' : '▾'}</span>
                <span className="tk-fold-badges">
                  {ticket.pct > 0 && <span className="tk-fold-badge">{ticket.pct}% off</span>}
                  {ticket.promoCode && <span className="tk-fold-badge">{ticket.promoCode}</span>}
                  {fixedOffMinor > 0 && (
                    <span className="tk-fold-badge">−{formatMoney(fixedOffMinor, sym)}</span>
                  )}
                  {ticket.svcBp > 0 && (
                    <span className="tk-fold-badge">
                      +{(ticket.svcBp / 100).toFixed(ticket.svcBp % 100 ? 1 : 0)}% svc
                    </span>
                  )}
                  {ticket.pct === 0 &&
                    !ticket.promoCode &&
                    fixedOffMinor === 0 &&
                    ticket.svcBp === 0 && (
                      <small style={{ color: 'var(--stone)', fontWeight: 600 }}>None</small>
                    )}
                </span>
              </button>

              {adjustmentsOpen && (
                <div className="grid gap-3 mt-2 p-2.5 border border-line rounded-[4px] bg-canvas">
                  <div>
                    <span className="tk-lbl">Discount</span>
                    <div className="seg sm">
                      {[0, 5, 10, 20].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          className={ticket.pct === pct ? 'active' : ''}
                          onClick={() => setTicket((p) => ({ ...p, pct }))}
                        >
                          {pct === 0 ? 'None' : `${pct}%`}
                        </button>
                      ))}
                    </div>
                    <div className="inline" style={{ marginTop: 8 }}>
                      <input
                        className="inp"
                        placeholder="Promo code"
                        value={promoInput}
                        onChange={(e) => setPromoInput(e.target.value)}
                        autoCapitalize="characters"
                      />
                      <button
                        type="button"
                        className="btn dark sm"
                        style={{ height: 40 }}
                        onClick={() => void applyPromo()}
                      >
                        Apply
                      </button>
                      <input
                        className="inp"
                        type="number"
                        min="0"
                        step="0.50"
                        placeholder={`${sym} off`}
                        value={ticket.amtPounds}
                        onChange={(e) => setTicket((p) => ({ ...p, amtPounds: e.target.value }))}
                        style={{ flex: '0 0 84px' }}
                      />
                    </div>
                  </div>

                  <div>
                    <span className="tk-lbl">Service charge / tip</span>
                    <div className="seg sm">
                      {[
                        [0, '0%'],
                        [1000, '10%'],
                        [1250, '12.5%'],
                      ].map(([bp, label]) => (
                        <button
                          key={bp}
                          type="button"
                          className={ticket.svcBp === bp ? 'active' : ''}
                          onClick={() => setTicket((p) => ({ ...p, svcBp: Number(bp) }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="sum">
              <div>
                <span>Subtotal</span>
                <span className="num">{formatMoney(totals.subtotalMinor, sym)}</span>
              </div>
              {totals.discountMinor > 0 && (
                <div style={{ color: 'var(--ok)' }}>
                  <span>Discount</span>
                  <span className="num">−{formatMoney(totals.discountMinor, sym)}</span>
                </div>
              )}
              {totals.serviceMinor > 0 && (
                <div>
                  <span>Service ({(ticket.svcBp / 100).toFixed(ticket.svcBp % 100 ? 1 : 0)}%)</span>
                  <span className="num">{formatMoney(totals.serviceMinor, sym)}</span>
                </div>
              )}
              <div className="tot">
                <span>Total</span>
                <span className="num">{formatMoney(totals.totalMinor, sym)}</span>
              </div>
              <small>
                VAT ({Math.round(settings.vatRateBp / 100)}% incl.) {formatMoney(totals.vatMinor, sym)}{' '}
                · Net {formatMoney(totals.exVatMinor, sym)}
              </small>
            </div>

            <div>
              <span className="tk-lbl">Payment</span>
              {ticket.alreadyPaidMinor > 0 && (
                <div className="flex justify-between text-[12.5px] font-bold text-ok mb-2">
                  <span>Paid so far: {formatMoney(ticket.alreadyPaidMinor, sym)}</span>
                  <span>Remaining: {formatMoney(remainingDueMinor, sym)}</span>
                </div>
              )}
              <div className="seg sm">
                {paymentMethods.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={ticket.pay === m ? 'active' : ''}
                    onClick={() => setTicket((p) => ({ ...p, pay: m }))}
                  >
                    {m === 'CARD'
                      ? 'Card'
                      : m === 'CASH'
                        ? 'Cash'
                        : m === 'SPLIT'
                          ? 'Split'
                          : 'Stripe'}
                  </button>
                ))}
              </div>

              {ticket.pay === 'CASH' && (
                <div style={{ marginTop: 10 }}>
                  <div className="cashq">
                    <button
                      type="button"
                      onClick={() =>
                        setTicket((p) => ({
                          ...p,
                          tenderedPounds: (activeChargeMinor / 100).toFixed(2),
                        }))
                      }
                    >
                      Exact
                    </button>
                    {[5, 10, 20].map((add) => (
                      <button
                        key={add}
                        type="button"
                        onClick={() =>
                          setTicket((p) => ({
                            ...p,
                            tenderedPounds: ((parseFloat(p.tenderedPounds) || 0) + add).toFixed(2),
                          }))
                        }
                      >
                        +{sym}
                        {add}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-label="Clear cash"
                      onClick={() => setTicket((p) => ({ ...p, tenderedPounds: '' }))}
                    >
                      Clear
                    </button>
                  </div>
                  <input
                    className="inp"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder={`Tendered ${sym}`}
                    aria-label="Cash tendered"
                    value={ticket.tenderedPounds}
                    onChange={(e) =>
                      setTicket((p) => ({ ...p, tenderedPounds: e.target.value }))
                    }
                  />
                  <div className="change">
                    <span>Change due</span>
                    <b>{formatMoney(changeDueMinor, sym)}</b>
                  </div>
                </div>
              )}

              {ticket.pay === 'CARD' && (
                <p style={{ marginTop: 8, fontSize: 13, color: 'var(--stone)' }}>
                  Take payment on card terminal, then complete below.
                </p>
              )}

              {ticket.pay === 'SPLIT' && (
                <div
                  style={{
                    marginTop: 10,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <span className="qty">
                    <button
                      type="button"
                      aria-label="Fewer guests"
                      onClick={() =>
                        setTicket((p) => ({ ...p, guests: Math.max(2, p.guests - 1) }))
                      }
                    >
                      <Icon name="minus" />
                    </button>
                    <span>{ticket.guests} guests</span>
                    <button
                      type="button"
                      aria-label="More guests"
                      onClick={() =>
                        setTicket((p) => ({ ...p, guests: Math.min(20, p.guests + 1) }))
                      }
                    >
                      <Icon name="plus" />
                    </button>
                  </span>
                  <div style={{ textAlign: 'right' }}>
                    <small style={{ display: 'block', color: 'var(--stone)', fontSize: 11 }}>
                      Per guest
                    </small>
                    <b className="num" style={{ fontSize: 16 }}>
                      {formatMoney(perGuestMinor, sym)}
                    </b>
                  </div>
                </div>
              )}

              {ticket.pay === 'STRIPE' && (
                <p style={{ marginTop: 8, fontSize: 13, color: 'var(--stone)' }}>
                  Charge via Stripe Terminal / Checkout integration.
                </p>
              )}

              <div className="mt-2.5">
                <input
                  className="inp"
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  placeholder={`Partial / mixed tender ${sym} (blank = full)`}
                  aria-label="Partial payment amount"
                  value={ticket.partialPounds}
                  onChange={(e) =>
                    setTicket((p) => ({ ...p, partialPounds: e.target.value }))
                  }
                />
              </div>
            </div>
          </div>

          <div className="tk-actions">
            <button
              type="button"
              className="btn dark"
              disabled={sending || paying || ticket.lines.length === 0}
              onClick={() => void sendToKitchen()}
            >
              {ticket.orderId ? 'Update Kitchen Order' : 'Send to Kitchen'}
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={sending || paying || ticket.lines.length === 0}
              onClick={() => void holdCurrentTicket()}
            >
              Hold Order
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={sending || paying || ticket.lines.length === 0}
              onClick={() => void openDraftBill()}
            >
              Print bill
            </button>
            <button
              type="button"
              className="btn pay"
              disabled={sending || paying || ticket.lines.length === 0}
              onClick={() => void completePayment()}
            >
              Complete payment · {formatMoney(totals.totalMinor, sym)}
            </button>
          </div>
        </aside>
      </div>

      {/* POS Dish Modifier / Ask-us Modal */}
      {modalDish && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setModalDish(null)} />
          <div className="modal" role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>{modalDish.name}</h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setModalDish(null)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              {modalDish.modifierGroups.map((g) => (
                <div key={g.id} className="optg">
                  <span>{g.name}</span>
                  <div className="chips">
                    {g.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`chip ${modalOpts[g.id] === opt.id ? 'active' : ''}`}
                        onClick={() => setModalOpts((p) => ({ ...p, [g.id]: opt.id }))}
                      >
                        {opt.label}
                        {opt.priceMinor > 0 ? <small>+{formatMoney(opt.priceMinor, sym)}</small> : null}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {modalDish.priceMinor === null && (
                <div className="optg">
                  <label htmlFor="posAskPrice">Price ({sym})</label>
                  <input
                    id="posAskPrice"
                    className="inp"
                    type="number"
                    min="0"
                    step="0.01"
                    value={modalAskPounds}
                    onChange={(e) => setModalAskPounds(e.target.value)}
                    placeholder="0.00"
                  />
                </div>
              )}
              <div className="optg" style={{ marginBottom: 0 }}>
                <label htmlFor="posDishNote">Kitchen notes</label>
                <div className="field">
                  <textarea
                    id="posDishNote"
                    value={modalNote}
                    onChange={(e) => setModalNote(e.target.value)}
                    placeholder="Allergies, extra chilli…"
                  />
                </div>
              </div>
            </div>
            <div className="ov-foot dm-foot">
              <span className="qty">
                <button type="button" onClick={() => setModalQty((q) => Math.max(1, q - 1))}>
                  <Icon name="minus" />
                </button>
                <span>{modalQty}</span>
                <button type="button" onClick={() => setModalQty((q) => Math.min(50, q + 1))}>
                  <Icon name="plus" />
                </button>
              </span>
              <button type="button" className="btn" onClick={confirmDishModal}>
                Add to ticket
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Held Orders Modal */}
      {heldOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setHeldOpen(false)} />
          <div className="modal" role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>Held orders</h2>
              <button type="button" className="xbtn" onClick={() => setHeldOpen(false)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              {held.length === 0 ? (
                <p className="tk-empty">No held orders.</p>
              ) : (
                <table className="hist">
                  <tbody>
                    {held.map((h) => (
                      <tr key={h.id}>
                        <td>
                          <b>{h.label}</b>
                        </td>
                        <td className="r">
                          <button
                            type="button"
                            className="mini"
                            onClick={() => void recallHeld(h)}
                          >
                            Recall
                          </button>{' '}
                          <button
                            type="button"
                            className="mini"
                            onClick={async () => {
                              await apiFetch(`/api/v1/pos/held/${h.id}`, { method: 'DELETE' });
                              await refreshLive();
                            }}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Table Grid Picker Modal */}
      {tablePickerOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setTablePickerOpen(false)} />
          <div className="modal" style={{ width: 'min(640px, calc(100% - 32px))' }} role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>Select Table</h2>
              <button type="button" className="xbtn" onClick={() => setTablePickerOpen(false)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              <div className="tk-table-grid">
                {tables.map((tb) => {
                  const st = floorStatusMap.get(tb.tableNumber) ?? 'AVAILABLE';
                  const openOrd = openActiveOrders.find(
                    (o) => o.tableNumber === tb.tableNumber && !o.isPaid,
                  );
                  const isSel = ticket.tableNumber === tb.tableNumber;
                  return (
                    <button
                      key={tb.id}
                      type="button"
                      className={`tk-table-tile ${st === 'OCCUPIED' ? 'is-occ' : st === 'RESERVED' ? 'is-res' : ''} ${isSel ? 'sel' : ''}`}
                      onClick={() => {
                        setTicket((p) => ({ ...p, type: 'DINE_IN', tableNumber: tb.tableNumber }));
                        setTablePickerOpen(false);
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <b className="text-[16px]">T{tb.tableNumber}</b>
                        <small style={{ opacity: 0.8 }}>{tb.seats}s</small>
                      </div>
                      <small style={{ fontSize: 11, fontWeight: 700 }}>{st.replace('_', ' ')}</small>
                      {openOrd && (
                        <small style={{ fontSize: 11, color: isSel ? '#F2B56B' : 'var(--crimson)', fontWeight: 700 }}>
                          #{openOrd.orderNumber} · {formatMoney(openOrd.totalMinor, sym)}
                        </small>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Open Orders Modal (Edit-after-send & Filtered View) */}
      {ordersOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setOrdersOpen(false)} />
          <div className="modal" style={{ width: 'min(740px, calc(100% - 32px))' }} role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>Orders ({filteredModalOrders.length})</h2>
              <button type="button" className="xbtn" onClick={() => setOrdersOpen(false)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              <div className="pos-ord-filters">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['all_open', 'All Open'],
                      ['unpaid', 'Unpaid'],
                      ['dine_in', 'Dine-In'],
                      ['takeaway', 'Takeaway / Online'],
                      ['paid', 'Paid Today'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`zone-filter-pill ${ordersFilter === key ? 'active' : ''}`}
                      onClick={() => setOrdersFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  className="inp"
                  style={{ height: 34, width: 170 }}
                  placeholder="Search #order or T..."
                  value={ordersSearch}
                  onChange={(e) => setOrdersSearch(e.target.value)}
                />
              </div>

              {filteredModalOrders.length === 0 ? (
                <p className="tk-empty">No matching orders.</p>
              ) : (
                <table className="hist">
                  <thead>
                    <tr>
                      <th>No.</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th className="r">Total</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredModalOrders.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <b>#{o.orderNumber}</b>
                        </td>
                        <td>
                          {o.type}
                          {o.tableNumber ? ` · T${o.tableNumber}` : ''}
                        </td>
                        <td>{o.status}</td>
                        <td className="r">
                          {formatMoney(o.totalMinor, sym)} ·{' '}
                          <span className={`pill ${o.isPaid ? 'paid' : 'unpaid'}`}>
                            {o.isPaid ? 'PAID' : 'UNPAID'}
                          </span>
                        </td>
                        <td className="r" style={{ whiteSpace: 'nowrap' }}>
                          {!o.isPaid && (
                            <button
                              type="button"
                              className="mini"
                              onClick={() => loadOrderIntoTill(o)}
                            >
                              Edit in till
                            </button>
                          )}{' '}
                          <button
                            type="button"
                            className="mini"
                            onClick={() => void openOrderReceipt(o.id)}
                          >
                            Receipt
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Daily Sales & X-Read Analytics Modal */}
      {salesOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setSalesOpen(false)} />
          <div
            className="modal sales-modal"
            style={{ width: 'min(1060px, calc(100% - 28px))' }}
            role="dialog"
            aria-modal="true"
            data-testid="sales-modal"
          >
            <div className="ov-head">
              <div>
                <h2>Daily sales &amp; X-Read{salesSummary ? ` · ${salesSummary.date}` : ''}</h2>
                {salesSummary && (
                  <p className="sales-sub">
                    {salesSummary.restaurantName || settings.name} · {salesSummary.timezone}
                    {salesLoading ? ' · Updating…' : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="xbtn"
                onClick={() => setSalesOpen(false)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              {!salesSummary ? (
                <p className="tk-empty">Loading sales…</p>
              ) : (
                <>
                  <div className="sales-toolbar">
                    <div className="sales-date-nav">
                      <button
                        type="button"
                        className="mini"
                        disabled={salesLoading}
                        onClick={() => void loadDailySales(shiftYmd(salesSummary.date, -1))}
                      >
                        ‹ Prev day
                      </button>
                      <input
                        type="date"
                        className="inp sales-date-inp"
                        value={salesDate || salesSummary.date}
                        max={todayYmd}
                        aria-label="Sales report date"
                        onChange={(e) => {
                          if (e.target.value) {
                            void loadDailySales(e.target.value);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="mini"
                        disabled={salesLoading || salesSummary.date >= todayYmd}
                        onClick={() => void loadDailySales(shiftYmd(salesSummary.date, 1))}
                      >
                        Next ›
                      </button>
                      {salesSummary.date !== todayYmd && (
                        <button
                          type="button"
                          className="mini"
                          disabled={salesLoading}
                          onClick={() => void loadDailySales(todayYmd)}
                        >
                          Today
                        </button>
                      )}
                    </div>
                    <div className="sales-actions">
                      <button
                        type="button"
                        className="mini"
                        disabled={salesLoading}
                        onClick={() => void loadDailySales(salesSummary.date)}
                      >
                        Refresh
                      </button>
                      <button
                        type="button"
                        className="mini"
                        onClick={() => setSalesShowAnalytics((v) => !v)}
                      >
                        {salesShowAnalytics ? 'Hide analytics' : 'Show analytics'}
                      </button>
                      <button
                        type="button"
                        className="mini"
                        onClick={() => setXReadOpen(true)}
                      >
                        <Icon name="print" /> Print X-Read
                      </button>
                      <button
                        type="button"
                        className="mini sales-csv-btn"
                        onClick={() => void downloadDailySalesCsv()}
                      >
                        Export CSV
                      </button>
                    </div>
                  </div>

                  {/* Primary KPI Row */}
                  <div className="sales-kpis-primary">
                    <div className="sales-kpi is-ok">
                      <small>Revenue collected</small>
                      <b>{formatMoney(salesSummary.revenueMinor, salesSummary.currencySymbol)}</b>
                      <span>
                        {salesSummary.paidOrdersCount} paid · {salesSummary.ordersCount} active
                      </span>
                    </div>
                    <div className="sales-kpi is-res">
                      <small>Unpaid balance ({salesSummary.unpaidOrdersCount})</small>
                      <b>{formatMoney(salesSummary.unpaidMinor, salesSummary.currencySymbol)}</b>
                      <span>Outstanding open bills</span>
                    </div>
                    <div className="sales-kpi is-crimson">
                      <small>
                        VAT ({(salesSummary.vatRateBp / 100).toFixed(salesSummary.vatRateBp % 100 ? 1 : 0)}
                        % {salesSummary.pricesIncludeVat ? 'incl.' : 'excl.'})
                      </small>
                      <b>{formatMoney(salesSummary.vatMinor, salesSummary.currencySymbol)}</b>
                      <span>
                        Net ex-VAT{' '}
                        {formatMoney(salesSummary.netSalesMinor, salesSummary.currencySymbol)}
                      </span>
                    </div>
                    <div className="sales-kpi is-ink">
                      <small>Average paid order</small>
                      <b>
                        {formatMoney(salesSummary.averageOrderMinor, salesSummary.currencySymbol)}
                      </b>
                      <span>
                        {salesSummary.ordersCount > 0
                          ? `${Math.round((salesSummary.paidOrdersCount / salesSummary.ordersCount) * 100)}% settled`
                          : 'No active orders'}
                      </span>
                    </div>
                  </div>

                  {/* Accounting & Loss-Prevention Strip */}
                  <div className="sales-kpis-secondary">
                    <div className="sales-kpi-sm">
                      <small>Gross menu sales</small>
                      <b>{formatMoney(salesSummary.grossSalesMinor, salesSummary.currencySymbol)}</b>
                    </div>
                    <div className="sales-kpi-sm">
                      <small>Discounts / promos</small>
                      <b>
                        -{formatMoney(salesSummary.discountsMinor, salesSummary.currencySymbol)}
                      </b>
                    </div>
                    <div className="sales-kpi-sm">
                      <small>Service / tips</small>
                      <b>
                        +
                        {formatMoney(salesSummary.serviceChargeMinor, salesSummary.currencySymbol)}
                      </b>
                    </div>
                    <div
                      className={`sales-kpi-sm ${
                        salesSummary.refundedCount > 0 || salesSummary.voidedCount > 0
                          ? 'has-alert'
                          : ''
                      }`}
                    >
                      <small>Refunds &amp; voids audit</small>
                      <b>
                        {salesSummary.refundedCount} ref (
                        {formatMoney(salesSummary.refundedMinor, salesSummary.currencySymbol)}) ·{' '}
                        {salesSummary.voidedCount} void (
                        {formatMoney(salesSummary.voidedMinor, salesSummary.currencySymbol)})
                      </b>
                    </div>
                  </div>

                  {/* Visual Analytics Grid */}
                  {salesShowAnalytics && (
                    <div className="sales-analytics">
                      {/* Tender Mix */}
                      <div className="sales-card">
                        <div className="sales-card-h">
                          <span>Tender mix</span>
                          <small>
                            {formatMoney(salesSummary.revenueMinor, salesSummary.currencySymbol)}
                          </small>
                        </div>
                        <div className="sales-stack-bar" aria-label="Tender mix bar">
                          {salesSummary.revenueMinor > 0 ? (
                            (salesSummary.paymentBreakdown.length > 0
                              ? salesSummary.paymentBreakdown
                              : [
                                  {
                                    method: 'CASH' as const,
                                    count: 0,
                                    amountMinor: salesSummary.cashMinor,
                                  },
                                  {
                                    method: 'CARD' as const,
                                    count: 0,
                                    amountMinor: salesSummary.cardMinor,
                                  },
                                  {
                                    method: 'SPLIT' as const,
                                    count: 0,
                                    amountMinor: salesSummary.splitMinor,
                                  },
                                  {
                                    method: 'STRIPE' as const,
                                    count: 0,
                                    amountMinor: salesSummary.stripeMinor,
                                  },
                                ]
                            )
                              .filter((p) => p.amountMinor > 0)
                              .map((p) => (
                                <span
                                  key={p.method}
                                  className={`seg is-${p.method.toLowerCase()}`}
                                  style={{
                                    width: `${Math.max(3, (p.amountMinor / salesSummary.revenueMinor) * 100)}%`,
                                  }}
                                  title={`${p.method}: ${formatMoney(p.amountMinor, salesSummary.currencySymbol)}`}
                                />
                              ))
                          ) : (
                            <span className="seg is-empty" style={{ width: '100%' }} />
                          )}
                        </div>
                        <div className="sales-kv-list">
                          {(salesSummary.paymentBreakdown.length > 0
                            ? salesSummary.paymentBreakdown
                            : [
                                {
                                  method: 'CASH' as const,
                                  count: 0,
                                  amountMinor: salesSummary.cashMinor,
                                },
                                {
                                  method: 'CARD' as const,
                                  count: 0,
                                  amountMinor: salesSummary.cardMinor,
                                },
                                {
                                  method: 'SPLIT' as const,
                                  count: 0,
                                  amountMinor: salesSummary.splitMinor,
                                },
                                {
                                  method: 'STRIPE' as const,
                                  count: 0,
                                  amountMinor: salesSummary.stripeMinor,
                                },
                              ]
                          ).map((p) => {
                            const pct =
                              salesSummary.revenueMinor > 0
                                ? Math.round((p.amountMinor / salesSummary.revenueMinor) * 100)
                                : 0;
                            return (
                              <div key={p.method} className="sales-kv-row">
                                <span className="sales-kv-lbl">
                                  <i className={`sales-dot is-${p.method.toLowerCase()}`} />
                                  {p.method}
                                  <small>{p.count} tx</small>
                                </span>
                                <span className="sales-kv-val">
                                  <small>{pct}%</small>
                                  <b>{formatMoney(p.amountMinor, salesSummary.currencySymbol)}</b>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Service Channels & Order Sources */}
                      <div className="sales-card">
                        <div className="sales-card-h">
                          <span>Channels &amp; sources</span>
                          <small>{salesSummary.ordersCount} orders</small>
                        </div>
                        <div className="sales-split-cols">
                          <div className="sales-kv-list">
                            <span className="sales-mini-hdr">Channel</span>
                            {salesSummary.channelBreakdown
                              .filter((c) => c.ordersCount > 0 || c.type === 'DINE_IN' || c.type === 'TAKEAWAY')
                              .map((c) => (
                                <div key={c.type} className="sales-kv-row">
                                  <span className="sales-kv-lbl">
                                    {c.type.replace('_', '-')}
                                    <small>{c.ordersCount}</small>
                                  </span>
                                  <b className="sales-kv-val">
                                    {formatMoney(c.revenueMinor, salesSummary.currencySymbol)}
                                  </b>
                                </div>
                              ))}
                          </div>
                          <div className="sales-kv-list">
                            <span className="sales-mini-hdr">Source</span>
                            {salesSummary.sourceBreakdown
                              .filter((s) => s.ordersCount > 0 || s.source === 'TILL' || s.source === 'ONLINE')
                              .map((s) => (
                                <div key={s.source} className="sales-kv-row">
                                  <span className="sales-kv-lbl">
                                    {s.source}
                                    <small>{s.ordersCount}</small>
                                  </span>
                                  <b className="sales-kv-val">
                                    {formatMoney(s.revenueMinor, salesSummary.currencySymbol)}
                                  </b>
                                </div>
                              ))}
                          </div>
                        </div>
                      </div>

                      {/* Hourly Sales Curve */}
                      <div className="sales-card">
                        <div className="sales-card-h">
                          <span>Hourly revenue</span>
                          <small>
                            {salesHourlyChart.peak
                              ? `Peak ${salesHourlyChart.peak.label} (${formatMoney(salesHourlyChart.peak.revenueMinor, salesSummary.currencySymbol)})`
                              : 'No collected revenue'}
                          </small>
                        </div>
                        <div className="sales-hour-chart">
                          {salesHourlyChart.visible.map((b) => {
                            const hPct =
                              b.revenueMinor > 0
                                ? Math.max(8, Math.round((b.revenueMinor / salesHourlyChart.maxRev) * 100))
                                : b.ordersCount > 0
                                  ? 6
                                  : 0;
                            const isPeak = salesHourlyChart.peak?.hour === b.hour;
                            return (
                              <div
                                key={b.hour}
                                className="sales-hour-col"
                                title={`${b.label}: ${b.ordersCount} order(s) · ${formatMoney(b.revenueMinor, salesSummary.currencySymbol)}`}
                              >
                                <div className="sales-hour-track">
                                  {hPct > 0 && (
                                    <span
                                      className={`sales-hour-bar ${
                                        b.revenueMinor === 0
                                          ? 'is-unpaid'
                                          : isPeak
                                            ? 'is-peak'
                                            : ''
                                      }`}
                                      style={{ height: `${hPct}%` }}
                                    />
                                  )}
                                </div>
                                <small>{String(b.hour).padStart(2, '0')}</small>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Top Selling Dishes */}
                      <div className="sales-card">
                        <div className="sales-card-h">
                          <span>Top selling dishes</span>
                          <small>Paid orders</small>
                        </div>
                        {salesSummary.topItems.length === 0 ? (
                          <p className="tk-empty" style={{ margin: 0 }}>
                            No paid dishes yet for this date.
                          </p>
                        ) : (
                          <div className="sales-top-list">
                            {salesSummary.topItems.slice(0, 6).map((item) => {
                              const maxItemRev = Math.max(1, salesSummary.topItems[0]?.revenueMinor ?? 1);
                              const widthPct = Math.max(
                                6,
                                Math.round((item.revenueMinor / maxItemRev) * 100),
                              );
                              return (
                                <div key={item.name} className="sales-top-row">
                                  <div className="sales-top-meta">
                                    <span>
                                      <b>{item.qty}x</b> {item.name}
                                    </span>
                                    <b>
                                      {formatMoney(item.revenueMinor, salesSummary.currencySymbol)}
                                    </b>
                                  </div>
                                  <div className="sales-top-track">
                                    <span style={{ width: `${widthPct}%` }} />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Orders & Audit Ledger */}
                  <div className="pos-ord-filters">
                    <div className="floor-tabs" style={{ marginBottom: 0 }}>
                      {(
                        [
                          ['all', `All (${salesSummary.ordersCount})`],
                          ['paid', `Paid (${salesSummary.paidOrdersCount})`],
                          ['unpaid', `Unpaid (${salesSummary.unpaidOrdersCount})`],
                          [
                            'cash',
                            `Cash (${
                              salesSummary.orders.filter((o) =>
                                o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'CASH'),
                              ).length
                            })`,
                          ],
                          [
                            'card',
                            `Card (${
                              salesSummary.orders.filter((o) =>
                                o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'CARD'),
                              ).length
                            })`,
                          ],
                          [
                            'online',
                            `Online (${
                              salesSummary.orders.filter(
                                (o) => o.source === 'ONLINE' || o.source === 'QR',
                              ).length
                            })`,
                          ],
                          [
                            'refunded',
                            `Refunded (${
                              salesSummary.orders.filter((o) =>
                                o.payments.some((p) => p.status === 'REFUNDED'),
                              ).length
                            })`,
                          ],
                          ['voided', `Voids / Cancels (${salesSummary.voidedCount})`],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={`floor-tab ${salesFilter === key ? 'active' : ''}`}
                          onClick={() => setSalesFilter(key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <input
                      className="inp"
                      style={{ width: 220, height: 34 }}
                      value={salesSearch}
                      onChange={(e) => setSalesSearch(e.target.value)}
                      placeholder="Search #order, table, dish…"
                    />
                  </div>

                  <div style={{ overflowX: 'auto' }}>
                    <table className="hist">
                      <thead>
                        <tr>
                          <th>No.</th>
                          <th>Time</th>
                          <th>Type</th>
                          <th>Source</th>
                          <th>Items</th>
                          <th className="r">Total</th>
                          <th>Payment</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {filteredSalesOrders.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="tk-empty">
                              {salesFilter === 'voided'
                                ? 'No voided or cancelled orders on this date.'
                                : 'No matching orders for this filter.'}
                            </td>
                          </tr>
                        ) : (
                          filteredSalesOrders.map((o) => {
                            const succeededPays = o.payments.filter((p) => p.status === 'SUCCEEDED');
                            const refundedPays = o.payments.filter((p) => p.status === 'REFUNDED');
                            const paidMinor = succeededPays.reduce((s, p) => s + p.amountMinor, 0);
                            const tenderLabel = Array.from(
                              new Set(succeededPays.map((p) => p.method)),
                            ).join(' + ');
                            const isVoided = o.status === 'VOIDED' || o.status === 'CANCELLED';
                            const refundablePay =
                              succeededPays[succeededPays.length - 1] ?? null;

                            return (
                              <tr key={o.id}>
                                <td>
                                  <b>#{o.orderNumber}</b>
                                </td>
                                <td>
                                  {new Date(o.receivedAt).toLocaleTimeString('en-GB', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    timeZone: salesSummary.timezone || settings.timezone,
                                  })}
                                </td>
                                <td>
                                  {o.type.replace('_', '-')}
                                  {o.tableNumber ? ` · T${o.tableNumber}` : ''}
                                </td>
                                <td>
                                  {o.source === 'ONLINE'
                                    ? 'Online'
                                    : o.source === 'QR'
                                      ? 'QR'
                                      : 'Till'}
                                </td>
                                <td className="sales-items-cell">
                                  {o.lines
                                    .slice(0, 2)
                                    .map((l) => `${l.qty}x ${l.name}`)
                                    .join(', ')}
                                  {o.lines.length > 2 ? ` +${o.lines.length - 2} more` : ''}
                                </td>
                                <td className="r">
                                  <b>{formatMoney(o.totalMinor, salesSummary.currencySymbol)}</b>
                                  {o.discountMinor > 0 && (
                                    <div className="sales-cell-note">
                                      −{formatMoney(o.discountMinor, salesSummary.currencySymbol)}{' '}
                                      disc
                                    </div>
                                  )}
                                </td>
                                <td>
                                  <div className="sales-pay-pills">
                                    {isVoided ? (
                                      <span className="pill sales-pill-void">{o.status}</span>
                                    ) : o.isPaid ? (
                                      <span className="pill paid">{tenderLabel || 'PAID'}</span>
                                    ) : paidMinor > 0 ? (
                                      <>
                                        <span className="pill sales-pill-partial">
                                          PARTIAL · {tenderLabel}
                                        </span>
                                        <small className="sales-cell-note">
                                          Paid {formatMoney(paidMinor, salesSummary.currencySymbol)}
                                        </small>
                                      </>
                                    ) : (
                                      <span className="pill unpaid">UNPAID</span>
                                    )}
                                    {refundedPays.length > 0 && (
                                      <span className="pill sales-pill-void">REFUNDED</span>
                                    )}
                                  </div>
                                </td>
                                <td className="r" style={{ whiteSpace: 'nowrap' }}>
                                  {!o.isPaid && !isVoided && (
                                    <button
                                      type="button"
                                      className="mini"
                                      onClick={() => loadOrderIntoTill(o)}
                                    >
                                      Open in till
                                    </button>
                                  )}{' '}
                                  <button
                                    type="button"
                                    className="mini"
                                    onClick={() => void openOrderReceipt(o.id)}
                                  >
                                    Receipt
                                  </button>
                                  {refundablePay && (
                                    <>
                                      {' '}
                                      <button
                                        type="button"
                                        className="mini"
                                        onClick={() => {
                                          setRefundTarget({
                                            orderId: o.id,
                                            orderNumber: o.orderNumber,
                                            paymentId: refundablePay.id,
                                            amountMinor: refundablePay.amountMinor,
                                            method: refundablePay.method,
                                          });
                                          setRefundErr(null);
                                        }}
                                      >
                                        Refund
                                      </button>
                                    </>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 80mm Thermal X-Read Report Modal */}
      {xReadOpen && salesSummary && (
        <div id="xreadModal" className="ov open">
          <div className="ov-bg" onClick={() => setXReadOpen(false)} />
          <div className="modal" role="dialog" aria-modal="true" style={{ width: 'min(420px, 100%)' }}>
            <div className="ov-head">
              <h2>X-Read Report · {salesSummary.date}</h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setXReadOpen(false)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              <div className="rc">
                <h3>{(salesSummary.restaurantName || settings.name).toUpperCase()}</h3>
                <p className="c">DAILY X-READ SUMMARY</p>
                <p className="c">Business Date: {salesSummary.date}</p>
                <hr />
                <div className="r">
                  <span>Active Orders</span>
                  <span>{salesSummary.ordersCount}</span>
                </div>
                <div className="r">
                  <span>Paid / Unpaid</span>
                  <span>
                    {salesSummary.paidOrdersCount} / {salesSummary.unpaidOrdersCount}
                  </span>
                </div>
                <div className="r">
                  <span>Average Paid Order</span>
                  <span>
                    {formatMoney(salesSummary.averageOrderMinor, salesSummary.currencySymbol)}
                  </span>
                </div>
                <hr />
                <div className="r">
                  <span>Gross Menu Sales</span>
                  <span>
                    {formatMoney(salesSummary.grossSalesMinor, salesSummary.currencySymbol)}
                  </span>
                </div>
                <div className="r">
                  <span>Discounts / Promos</span>
                  <span>
                    -{formatMoney(salesSummary.discountsMinor, salesSummary.currencySymbol)}
                  </span>
                </div>
                <div className="r">
                  <span>Service Charge / Tips</span>
                  <span>
                    +{formatMoney(salesSummary.serviceChargeMinor, salesSummary.currencySymbol)}
                  </span>
                </div>
                <div className="r">
                  <span>Net Sales (ex-VAT)</span>
                  <span>
                    {formatMoney(salesSummary.netSalesMinor, salesSummary.currencySymbol)}
                  </span>
                </div>
                <div className="r">
                  <span>
                    VAT ({(salesSummary.vatRateBp / 100).toFixed(salesSummary.vatRateBp % 100 ? 1 : 0)}
                    %)
                  </span>
                  <span>{formatMoney(salesSummary.vatMinor, salesSummary.currencySymbol)}</span>
                </div>
                <div className="r t">
                  <span>TOTAL COLLECTED</span>
                  <span>{formatMoney(salesSummary.revenueMinor, salesSummary.currencySymbol)}</span>
                </div>
                <div className="r">
                  <span>Unpaid Open Bills</span>
                  <span>{formatMoney(salesSummary.unpaidMinor, salesSummary.currencySymbol)}</span>
                </div>
                <hr />
                <div>TENDER BREAKDOWN</div>
                {(salesSummary.paymentBreakdown.length > 0
                  ? salesSummary.paymentBreakdown
                  : [
                      { method: 'CASH', count: 0, amountMinor: salesSummary.cashMinor },
                      { method: 'CARD', count: 0, amountMinor: salesSummary.cardMinor },
                      { method: 'SPLIT', count: 0, amountMinor: salesSummary.splitMinor },
                      { method: 'STRIPE', count: 0, amountMinor: salesSummary.stripeMinor },
                    ]
                ).map((p) => (
                  <div key={p.method} className="r">
                    <span>
                      {p.method} ({p.count})
                    </span>
                    <span>{formatMoney(p.amountMinor, salesSummary.currencySymbol)}</span>
                  </div>
                ))}
                <hr />
                <div>AUDIT &amp; EXCEPTIONS</div>
                <div className="r">
                  <span>Refunds ({salesSummary.refundedCount})</span>
                  <span>{formatMoney(salesSummary.refundedMinor, salesSummary.currencySymbol)}</span>
                </div>
                <div className="r">
                  <span>Voids / Cancels ({salesSummary.voidedCount})</span>
                  <span>{formatMoney(salesSummary.voidedMinor, salesSummary.currencySymbol)}</span>
                </div>
                <hr />
                <p className="c">
                  Printed{' '}
                  {new Date().toLocaleString('en-GB', {
                    timeZone: salesSummary.timezone || settings.timezone,
                  })}
                </p>
              </div>
            </div>
            <div
              className="ov-foot"
              style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}
            >
              <button type="button" className="btn ghost" onClick={() => setXReadOpen(false)}>
                Close
              </button>
              <button type="button" className="btn" onClick={() => window.print()}>
                <Icon name="print" />
                <span>Print X-Read</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 80mm Receipt Modal */}
      {receiptData && (
        <div id="rcModal" className="ov open">
          <div className="ov-bg" onClick={() => setReceiptData(null)} />
          <div className="modal" role="dialog" aria-modal="true" data-testid="receipt-modal">
            <div className="ov-head">
              <h2>
                {receiptData.order.orderNumber
                  ? `Receipt #${receiptData.order.orderNumber}`
                  : 'Bill preview'}
              </h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setReceiptData(null)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              <div className="rc">
                <h3>{receiptData.restaurant.name.toUpperCase()}</h3>
                <p className="c">{receiptData.restaurant.tagline.toUpperCase()}</p>
                <p className="c">
                  {receiptData.restaurant.addressLine1}, {receiptData.restaurant.cityPostcode}
                </p>
                {receiptData.restaurant.vatNumber && (
                  <p className="c">VAT No. {receiptData.restaurant.vatNumber}</p>
                )}
                <hr />
                <div className="r">
                  <span>
                    {receiptData.order.orderNumber
                      ? `Order #${receiptData.order.orderNumber}`
                      : 'BILL'}
                  </span>
                  <span>
                    {new Date(receiptData.order.receivedAt).toLocaleString('en-GB', {
                      timeZone: receiptData.restaurant.timezone,
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div>
                  {receiptData.order.type.replace('_', '-')}
                  {receiptData.order.tableNumber
                    ? ` · TABLE ${receiptData.order.tableNumber}`
                    : ''}
                </div>
                <hr />
                {receiptData.order.lines.map((l) => (
                  <div key={l.id}>
                    <div className="r">
                      <span>
                        {l.qty} x {l.name}
                      </span>
                      <span>
                        {formatMoney(
                          l.unitPriceMinor * l.qty,
                          receiptData.restaurant.currencySymbol,
                        )}
                      </span>
                    </div>
                    {l.modifiers.map((m) => (
                      <div key={m} className="m">
                        {m}
                      </div>
                    ))}
                    {l.kitchenNote && <div className="m">* {l.kitchenNote}</div>}
                  </div>
                ))}
                <hr />
                <div className="r">
                  <span>Subtotal</span>
                  <span>
                    {formatMoney(
                      receiptData.order.subtotalMinor,
                      receiptData.restaurant.currencySymbol,
                    )}
                  </span>
                </div>
                {receiptData.order.discountMinor > 0 && (
                  <div className="r">
                    <span>
                      Discount
                      {receiptData.order.discountLabel
                        ? ` (${receiptData.order.discountLabel})`
                        : ''}
                    </span>
                    <span>
                      -
                      {formatMoney(
                        receiptData.order.discountMinor,
                        receiptData.restaurant.currencySymbol,
                      )}
                    </span>
                  </div>
                )}
                {receiptData.order.serviceMinor > 0 && (
                  <div className="r">
                    <span>
                      Service{' '}
                      {(receiptData.order.serviceChargeBp / 100).toFixed(
                        receiptData.order.serviceChargeBp % 100 ? 1 : 0,
                      )}
                      %
                    </span>
                    <span>
                      {formatMoney(
                        receiptData.order.serviceMinor,
                        receiptData.restaurant.currencySymbol,
                      )}
                    </span>
                  </div>
                )}
                <div className="r t">
                  <span>TOTAL</span>
                  <span>
                    {formatMoney(
                      receiptData.order.totalMinor,
                      receiptData.restaurant.currencySymbol,
                    )}
                  </span>
                </div>
                <div className="r">
                  <span>
                    VAT {Math.round(receiptData.restaurant.vatRateBp / 100)}%{' '}
                    {receiptData.restaurant.pricesIncludeVat ? 'included' : 'excluded'}
                  </span>
                  <span>
                    {formatMoney(
                      receiptData.order.vatMinor,
                      receiptData.restaurant.currencySymbol,
                    )}
                  </span>
                </div>
                <hr />
                {(() => {
                  const lastPay =
                    receiptData.order.payments[receiptData.order.payments.length - 1];
                  if (!receiptData.order.isPaid || !lastPay) {
                    return <p className="c">** NOT YET PAID **</p>;
                  }
                  return (
                    <>
                      <div className="r">
                        <span>Paid by</span>
                        <span>{lastPay.method}</span>
                      </div>
                      {lastPay.method === 'CASH' && lastPay.tenderedMinor !== null && (
                        <>
                          <div className="r">
                            <span>Tendered</span>
                            <span>
                              {formatMoney(
                                lastPay.tenderedMinor,
                                receiptData.restaurant.currencySymbol,
                              )}
                            </span>
                          </div>
                          <div className="r">
                            <span>Change</span>
                            <span>
                              {formatMoney(
                                lastPay.changeMinor ?? 0,
                                receiptData.restaurant.currencySymbol,
                              )}
                            </span>
                          </div>
                        </>
                      )}
                      {lastPay.method === 'SPLIT' && lastPay.splitGuests && (
                        <div className="r">
                          <span>Split x {lastPay.splitGuests}</span>
                          <span>
                            {formatMoney(
                              Math.round(receiptData.order.totalMinor / lastPay.splitGuests),
                              receiptData.restaurant.currencySymbol,
                            )}{' '}
                            each
                          </span>
                        </div>
                      )}
                    </>
                  );
                })()}
                <hr />
                <p className="c">Thank you for dining with us</p>
                <p className="c">FRESHLY PREPARED FOOD</p>
              </div>
            </div>
            <div className="ov-foot" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="btn ghost" onClick={() => setReceiptData(null)}>
                Close
              </button>
              {receiptData.order.id !== 'draft' && (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={async () => {
                    try {
                      const res = await fetch(
                        `${getPublicApiUrl()}/api/v1/orders/${receiptData.order.id}/escpos`,
                        { credentials: 'include' },
                      );
                      if (!res.ok) throw new Error('ESC/POS export failed');
                      const blob = await res.blob();
                      const url = URL.createObjectURL(blob);
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = `receipt-${receiptData.order.orderNumber}.bin`;
                      document.body.appendChild(link);
                      link.click();
                      document.body.removeChild(link);
                      URL.revokeObjectURL(url);
                    } catch {
                      toast('Unable to export ESC/POS binary');
                    }
                  }}
                >
                  Download ESC/POS (.bin)
                </button>
              )}
              <button type="button" className="btn" onClick={() => window.print()}>
                <Icon name="print" />
                <span>Print</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {shiftOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setShiftOpen(false)} />
          <div className="modal" role="dialog" aria-modal="true" style={{ width: 'min(660px, 100%)' }}>
            <div className="ov-head">
              <h2>Cash Drawer &amp; End-of-Day Z-Read</h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setShiftOpen(false)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body grid gap-4">
              {!shiftStatus ? (
                <p className="tk-empty">Loading shift status…</p>
              ) : (
                <>
                  {!shiftStatus.activeShift ? (
                    <div className="panel form" style={{ padding: 14 }}>
                      <h3 className="h3">Open Cash Drawer Shift</h3>
                      <div className="grid2">
                        <label className="field">
                          <span>Opening float ({shiftStatus.currencySymbol})</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={shiftFloatPounds}
                            onChange={(e) => setShiftFloatPounds(e.target.value)}
                          />
                        </label>
                        <label className="field">
                          <span>Notes (optional)</span>
                          <input
                            value={shiftNotes}
                            onChange={(e) => setShiftNotes(e.target.value)}
                            placeholder="Morning float verified"
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void handleOpenShift()}
                      >
                        Open Shift
                      </button>
                    </div>
                  ) : (
                    <div className="grid gap-3">
                      <div className="stats" style={{ marginBottom: 4 }}>
                        <div className="stat">
                          <small>Float</small>
                          <b>
                            {formatMoney(
                              shiftStatus.activeShift.openingFloatMinor,
                              shiftStatus.currencySymbol,
                            )}
                          </b>
                        </div>
                        <div className="stat">
                          <small>Cash Sales</small>
                          <b>
                            {formatMoney(
                              shiftStatus.liveCashSalesMinor,
                              shiftStatus.currencySymbol,
                            )}
                          </b>
                        </div>
                        <div className="stat">
                          <small>Card / Split</small>
                          <b>
                            {formatMoney(
                              shiftStatus.liveCardSalesMinor + shiftStatus.liveSplitSalesMinor,
                              shiftStatus.currencySymbol,
                            )}
                          </b>
                        </div>
                        <div className="stat">
                          <small>Expected Cash</small>
                          <b>
                            {formatMoney(
                              shiftStatus.liveExpectedCashMinor,
                              shiftStatus.currencySymbol,
                            )}
                          </b>
                        </div>
                      </div>

                      <div className="panel form" style={{ padding: 14 }}>
                        <h3 className="h3">Close Shift (Z-Read)</h3>
                        <div className="grid2">
                          <label className="field">
                            <span>Counted drawer cash ({shiftStatus.currencySymbol})</span>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={shiftCountedPounds}
                              onChange={(e) => setShiftCountedPounds(e.target.value)}
                              placeholder={(shiftStatus.liveExpectedCashMinor / 100).toFixed(2)}
                            />
                          </label>
                          <label className="field">
                            <span>Closing notes</span>
                            <input
                              value={shiftNotes}
                              onChange={(e) => setShiftNotes(e.target.value)}
                              placeholder="End of service reconciliation"
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void handleCloseShift()}
                        >
                          Close Shift &amp; Record Z-Read
                        </button>
                      </div>
                    </div>
                  )}

                  {shiftStatus.recentClosed.length > 0 && (
                    <div>
                      <h3 className="h3 mb-2" style={{ fontSize: 16 }}>
                        Recent Z-Read Closures
                      </h3>
                      <table className="hist">
                        <thead>
                          <tr>
                            <th>Closed</th>
                            <th className="r">Cash</th>
                            <th className="r">Card</th>
                            <th className="r">Expected</th>
                            <th className="r">Counted</th>
                            <th className="r">Variance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shiftStatus.recentClosed.map((sh) => (
                            <tr key={sh.id}>
                              <td>
                                {sh.closedAt
                                  ? new Date(sh.closedAt).toLocaleString('en-GB', {
                                      day: '2-digit',
                                      month: 'short',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      timeZone: settings.timezone,
                                    })
                                  : '—'}
                              </td>
                              <td className="r">
                                {formatMoney(sh.cashSalesMinor, shiftStatus.currencySymbol)}
                              </td>
                              <td className="r">
                                {formatMoney(
                                  sh.cardSalesMinor + sh.splitSalesMinor,
                                  shiftStatus.currencySymbol,
                                )}
                              </td>
                              <td className="r">
                                {formatMoney(sh.expectedCashMinor ?? 0, shiftStatus.currencySymbol)}
                              </td>
                              <td className="r">
                                {formatMoney(sh.countedCashMinor ?? 0, shiftStatus.currencySymbol)}
                              </td>
                              <td className="r">
                                <span
                                  className={`pill ${(sh.varianceMinor ?? 0) === 0 ? 'paid' : 'unpaid'}`}
                                >
                                  {formatMoney(sh.varianceMinor ?? 0, shiftStatus.currencySymbol)}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {refundTarget && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setRefundTarget(null)} />
          <div className="modal" role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>
                Refund #{refundTarget.orderNumber} ({refundTarget.method}{' '}
                {formatMoney(refundTarget.amountMinor, sym)})
              </h2>
              <button type="button" className="xbtn" onClick={() => setRefundTarget(null)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body form">
              <label className="field">
                <span>Reason</span>
                <input
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Customer complaint / overcharge"
                />
              </label>
              <label className="field">
                <span>Manager / Owner PIN</span>
                <input
                  type="password"
                  inputMode="numeric"
                  value={refundPin}
                  onChange={(e) => setRefundPin(e.target.value)}
                  placeholder="Enter manager PIN"
                />
              </label>
              {refundErr && <p className="err">{refundErr}</p>}
              <button type="button" className="btn block" onClick={() => void submitRefund()}>
                Confirm Refund
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`toast ${toastOn ? 'on' : ''}`} role="status">
        {toastMsg}
      </div>
    </div>
  );
}
