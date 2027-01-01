'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthSessionResponseSchema,
  calculateTotalsMinor,
  formatMoney,
  getDefaultLandingRoute,
  KitchenOrdersResponseSchema,
  PublicMenuResponseSchema,
  PublicSettingsResponseSchema,
  resolveEffectivePermissions,
  StaffFloorResponseSchema,
  StaffOrderViewSchema,
  type Allergen,
  type AuthUser,
  type MenuCategoryPublic,
  type MenuItemPublic,
  type OrderLineStatus,
  type OrderStatus,
  type PublicSettingsResponse,
  type StaffFloorTable,
  type StaffOrderView,
} from '@shabankyo/shared';
import { Icon } from '@/components/Icon';
import { ServiceCallsBanner } from '@/components/ServiceCallsBanner';
import { StaffBar } from '@/components/StaffBar';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import {
  formatAllergenLabel,
  getDishInitials,
  WAITER_ALLERGY_FILTERS,
} from '@/lib/menu-ui';
import { connectRealtimeStream } from '@/lib/realtime';

interface DraftLine {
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

interface SentDraftLine extends DraftLine {
  lineStatus: OrderLineStatus;
}

type WaiterViewTab = 'tables' | 'menu' | 'review';
type TableStatusFilter = 'ALL' | 'READY' | 'OPEN_ORDERS' | 'AVAILABLE';

const QUICK_NOTES = [
  'Less spicy',
  'Extra spicy',
  'No peanuts',
  'No onion',
  'Allergy — check',
  'Serve together',
] as const;

function formatTableStatus(status: StaffFloorTable['status']): {
  label: string;
  cls: string;
  textCls: string;
} {
  if (status === 'AVAILABLE') {
    return { label: 'Available', cls: 'st-available', textCls: 'text-ok' };
  }
  if (status === 'RESERVED') {
    return { label: 'Reserved', cls: 'st-reserved', textCls: 'text-res' };
  }
  if (status === 'NEEDS_CLEANING') {
    return { label: 'Cleaning', cls: 'st-cleaning', textCls: 'text-stone' };
  }
  return { label: 'Occupied', cls: 'st-occupied', textCls: 'text-crimson' };
}

function formatElapsedMin(iso: string, nowMs: number): string {
  const mins = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return '<1m';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatKitchenOrderStatus(status: OrderStatus): { label: string; cls: string } {
  if (status === 'READY') return { label: 'Ready to Serve', cls: 'is-ready' };
  if (status === 'PREPARING') return { label: 'Cooking', cls: 'is-preparing' };
  if (status === 'SERVED' || status === 'COLLECTED') {
    return { label: 'Served', cls: 'is-served' };
  }
  return { label: 'Queued', cls: 'is-received' };
}

function formatLineKitchenStatus(status: OrderLineStatus): { label: string; cls: string } {
  if (status === 'READY') return { label: 'Ready', cls: 'is-ready' };
  if (status === 'PREPARING') return { label: 'Cooking', cls: 'is-preparing' };
  if (status === 'SERVED') return { label: 'Served', cls: 'is-served' };
  return { label: 'Queued', cls: 'is-received' };
}

function mergeLinesForOrderSubmit(sent: DraftLine[], added: DraftLine[]): DraftLine[] {
  const merged: DraftLine[] = [];
  const indexByKey = new Map<string, number>();
  for (const line of [...sent, ...added]) {
    if (line.qty <= 0) continue;
    const existingIdx = indexByKey.get(line.key);
    if (existingIdx !== undefined) {
      const cur = merged[existingIdx]!;
      merged[existingIdx] = { ...cur, qty: cur.qty + line.qty };
    } else {
      indexByKey.set(line.key, merged.length);
      merged.push({ ...line });
    }
  }
  return merged;
}

export function WaiterClient() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [settings, setSettings] = useState<PublicSettingsResponse | null>(null);
  const [categories, setCategories] = useState<MenuCategoryPublic[]>([]);
  const [floorTables, setFloorTables] = useState<StaffFloorTable[]>([]);
  const [orders, setOrders] = useState<StaffOrderView[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [tab, setTab] = useState<WaiterViewTab>('tables');
  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [tableStatusFilter, setTableStatusFilter] = useState<TableStatusFilter>('ALL');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [catSheetOpen, setCatSheetOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [showPhotos, setShowPhotos] = useState(true);
  const [allergyPanelOpen, setAllergyPanelOpen] = useState(false);
  const [excludedAllergens, setExcludedAllergens] = useState<Allergen[]>([]);

  // Active order draft state
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderNumber, setOrderNumber] = useState<number | null>(null);
  const [expectedVersion, setExpectedVersion] = useState<number | null>(null);
  const [orderType, setOrderType] = useState<'DINE_IN' | 'TAKEAWAY'>('DINE_IN');
  const [tableNumber, setTableNumber] = useState<number | null>(null);
  const [guestName, setGuestName] = useState('');
  const [sentLines, setSentLines] = useState<SentDraftLine[]>([]);
  const [newLines, setNewLines] = useState<DraftLine[]>([]);
  const [editingSent, setEditingSent] = useState(false);
  const [sentModified, setSentModified] = useState(false);
  const [sending, setSending] = useState(false);
  const [servingOrderId, setServingOrderId] = useState<string | null>(null);

  // Dish modifier / note modal
  const [modalDish, setModalDish] = useState<MenuItemPublic | null>(null);
  const [modalOpts, setModalOpts] = useState<Record<string, string>>({});
  const [modalQty, setModalQty] = useState(1);
  const [modalNote, setModalNote] = useState('');
  const [modalAskPounds, setModalAskPounds] = useState('');

  // Pre-Bill + Merchant QR modal
  const [qrBillOpen, setQrBillOpen] = useState(false);

  const [toastMsg, setToastMsg] = useState('');
  const [toastOn, setToastOn] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastOn(true);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastOn(false), 2400);
  }, []);

  const refreshLive = useCallback(async () => {
    const [ordRes, floorRes] = await Promise.all([
      apiFetch('/api/v1/orders', { schema: KitchenOrdersResponseSchema }),
      apiFetch('/api/v1/floor', { schema: StaffFloorResponseSchema }),
    ]);
    setOrders(ordRes.orders);
    setFloorTables(floorRes.tables);
    setNowMs(Date.now());
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    let cleanupSse: (() => void) | undefined;
    Promise.all([
      apiFetch('/api/v1/auth/session', { schema: AuthSessionResponseSchema }),
      apiFetch('/api/v1/settings/public', { schema: PublicSettingsResponseSchema }),
      apiFetch('/api/v1/menu', { schema: PublicMenuResponseSchema }),
    ])
      .then(async ([authRes, setRes, menuRes]) => {
        if (!active) return;
        if (!authRes.user) {
          router.replace('/staff/login');
          return;
        }
        const perms =
          authRes.user.permissions && authRes.user.permissions.length > 0
            ? authRes.user.permissions
            : resolveEffectivePermissions(authRes.user.role);
        setUser(authRes.user);
        setSettings(setRes);
        if (!perms.includes('WAITER_PAD')) {
          setAccessDenied(true);
          return;
        }
        setCategories(menuRes.categories);
        await refreshLive();

        if (!active) return;
        cleanupSse = connectRealtimeStream(['kitchen', 'floor', 'pos'], {
          onEvent: (evt) => {
            if (evt.type === 'MENU_UPDATED') {
              void apiFetch('/api/v1/menu', { schema: PublicMenuResponseSchema })
                .then((updatedMenu) => setCategories(updatedMenu.categories))
                .catch(() => null);
              return;
            }
            void refreshLive().catch(() => null);
          },
        });
      })
      .catch(() => {
        if (active) router.replace('/staff/login');
      });

    return () => {
      active = false;
      cleanupSse?.();
    };
  }, [refreshLive, router]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        setTab('menu');
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 0);
      } else if (e.key === 'Escape') {
        setCatSheetOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem('sbk_waiter_photos');
      if (saved === '0') setShowPhotos(false);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleShowPhotos = () => {
    setShowPhotos((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('sbk_waiter_photos', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const toggleAllergenFilter = (allergen: Allergen) => {
    setExcludedAllergens((prev) =>
      prev.includes(allergen) ? prev.filter((a) => a !== allergen) : [...prev, allergen],
    );
  };

  const allItems = useMemo(() => categories.flatMap((c) => c.items), [categories]);

  const specialCount = useMemo(
    () => allItems.filter((i) => i.isAvailable && i.isSpecial).length,
    [allItems],
  );

  const dealsCount = useMemo(
    () =>
      allItems.filter(
        (i) => i.isAvailable && Boolean(i.offerBadge && i.originalPriceMinor != null),
      ).length,
    [allItems],
  );

  const passesAllergyFilter = useCallback(
    (item: MenuItemPublic) =>
      excludedAllergens.length === 0 ||
      !item.allergens.some((a) => excludedAllergens.includes(a)),
    [excludedAllergens],
  );

  const categoryColorIndex = useMemo(() => {
    const map = new Map<string, number>();
    categories.forEach((c, idx) => map.set(c.key, idx % 8));
    return map;
  }, [categories]);

  const openOrdersByTable = useMemo(() => {
    const map = new Map<number, StaffOrderView>();
    for (const o of orders) {
      if (
        o.type === 'DINE_IN' &&
        o.tableNumber != null &&
        !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(o.status) &&
        !o.isPaid
      ) {
        map.set(o.tableNumber, o);
      }
    }
    return map;
  }, [orders]);

  const activeOrder = useMemo(
    () => (orderId ? orders.find((o) => o.id === orderId) ?? null : null),
    [orders, orderId],
  );

  const floorNames = useMemo(
    () => Array.from(new Set(floorTables.map((t) => t.floorName).filter(Boolean))),
    [floorTables],
  );

  const tablesInFloor = useMemo(() => {
    if (floorFilter === 'ALL') return floorTables;
    return floorTables.filter((t) => t.floorName === floorFilter);
  }, [floorTables, floorFilter]);

  const readyTableCount = useMemo(
    () => tablesInFloor.filter((t) => openOrdersByTable.get(t.tableNumber)?.status === 'READY').length,
    [tablesInFloor, openOrdersByTable],
  );

  const openOrdersTableCount = useMemo(
    () => tablesInFloor.filter((t) => openOrdersByTable.has(t.tableNumber)).length,
    [tablesInFloor, openOrdersByTable],
  );

  const availableTableCount = useMemo(
    () => tablesInFloor.filter((t) => t.status === 'AVAILABLE').length,
    [tablesInFloor],
  );

  const visibleTables = useMemo(() => {
    if (tableStatusFilter === 'READY') {
      return tablesInFloor.filter((t) => openOrdersByTable.get(t.tableNumber)?.status === 'READY');
    }
    if (tableStatusFilter === 'OPEN_ORDERS') {
      return tablesInFloor.filter((t) => openOrdersByTable.has(t.tableNumber));
    }
    if (tableStatusFilter === 'AVAILABLE') {
      return tablesInFloor.filter((t) => t.status === 'AVAILABLE');
    }
    return tablesInFloor;
  }, [tablesInFloor, tableStatusFilter, openOrdersByTable]);

  const filteredMenu = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return allItems.filter((item) => {
      if (!item.isAvailable) return false;
      if (!passesAllergyFilter(item)) return false;
      if (!q) {
        if (catFilter === '__deals__') {
          if (!(item.offerBadge && item.originalPriceMinor != null)) return false;
        } else if (catFilter === '__specials__') {
          if (!item.isSpecial) return false;
        } else if (catFilter !== 'all' && item.categoryKey !== catFilter) {
          return false;
        }
        return true;
      }
      return (
        item.name.toLowerCase().includes(q) ||
        (item.description?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [allItems, catFilter, searchQ, passesAllergyFilter]);

  const groupedVisibleCategories = useMemo(() => {
    if (catFilter !== 'all' || searchQ.trim()) return [];
    return categories
      .map((c) => ({
        category: c,
        items: c.items.filter((i) => i.isAvailable && passesAllergyFilter(i)),
      }))
      .filter((entry) => entry.items.length > 0);
  }, [categories, catFilter, searchQ, passesAllergyFilter]);

  const activeCategoryLabel = useMemo(() => {
    if (catFilter === 'all') return 'Categories';
    if (catFilter === '__deals__') return 'Deals';
    if (catFilter === '__specials__') return 'Specials';
    return categories.find((c) => c.key === catFilter)?.name ?? 'Categories';
  }, [catFilter, categories]);

  const orderToSentLines = useCallback(
    (o: StaffOrderView): SentDraftLine[] =>
      o.lines
        .filter((l) => l.menuItemId)
        .map((l) => {
          const menuItem = allItems.find((i) => i.id === l.menuItemId);
          const optionIds: string[] = [];
          if (menuItem) {
            for (const g of menuItem.modifierGroups) {
              for (const opt of g.options) {
                if (l.modifiers.some((m) => m === opt.label || m === `+ ${opt.label}`)) {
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
            askPricePounds: l.isAskPrice ? (l.unitPriceMinor / 100).toFixed(2) : '',
            qty: l.qty,
            selectedOptionIds: optionIds,
            modifierLabels: l.modifiers,
            kitchenNote: l.kitchenNote ?? '',
            lineStatus: l.status,
          };
        }),
    [allItems],
  );

  // Keep live kitchen status and version in sync while viewing an order (unless actively editing sent lines)
  useEffect(() => {
    if (!activeOrder || editingSent || sentModified) return;
    if (['COMPLETED', 'CANCELLED', 'VOIDED'].includes(activeOrder.status) || activeOrder.isPaid) {
      return;
    }
    setExpectedVersion(activeOrder.version);
    setSentLines(orderToSentLines(activeOrder));
  }, [activeOrder, editingSent, sentModified, orderToSentLines]);

  const selectTableForOrder = (tbNumber: number) => {
    const existing = openOrdersByTable.get(tbNumber);
    if (existing) {
      setOrderId(existing.id);
      setOrderNumber(existing.orderNumber);
      setExpectedVersion(existing.version);
      setOrderType(existing.type === 'DINE_IN' ? 'DINE_IN' : 'TAKEAWAY');
      setTableNumber(existing.tableNumber);
      setGuestName('');
      setSentLines(orderToSentLines(existing));
      setNewLines([]);
      setEditingSent(false);
      setSentModified(false);
      toast(`Loaded Table ${tbNumber} · Order #${existing.orderNumber}`);
    } else {
      setOrderId(null);
      setOrderNumber(null);
      setExpectedVersion(null);
      setOrderType('DINE_IN');
      setTableNumber(tbNumber);
      setGuestName('');
      setSentLines([]);
      setNewLines([]);
      setEditingSent(false);
      setSentModified(false);
    }
    setTab('menu');
  };

  const startTakeaway = () => {
    setOrderId(null);
    setOrderNumber(null);
    setExpectedVersion(null);
    setOrderType('TAKEAWAY');
    setTableNumber(null);
    setGuestName('');
    setSentLines([]);
    setNewLines([]);
    setEditingSent(false);
    setSentModified(false);
    setTab('menu');
  };

  const openDishOptions = (dish: MenuItemPublic) => {
    const defaults: Record<string, string> = {};
    for (const g of dish.modifierGroups) {
      const def = g.options.find((o) => o.isDefault) ?? g.options[0];
      if (def) defaults[g.id] = def.id;
    }
    setModalDish(dish);
    setModalOpts(defaults);
    setModalQty(1);
    setModalNote('');
    setModalAskPounds('');
  };

  const openDishNoteOrOptions = (dish: MenuItemPublic) => {
    openDishOptions(dish);
  };

  const addConfiguredLine = (
    dish: MenuItemPublic,
    selectedOptionIds: string[],
    modifierLabels: string[],
    unitPriceMinor: number,
    qty: number,
    note: string,
    isAsk: boolean,
    askPounds: string,
  ) => {
    const key = `${dish.id}|${selectedOptionIds.join(',')}|${note.trim()}|${unitPriceMinor}`;
    setNewLines((prev) => {
      const idx = prev.findIndex((l) => l.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx]!, qty: next[idx]!.qty + qty };
        return next;
      }
      return [
        ...prev,
        {
          key,
          menuItemId: dish.id,
          name: dish.name,
          unitPriceMinor,
          isAskPrice: isAsk,
          askPricePounds: askPounds,
          qty,
          selectedOptionIds,
          modifierLabels,
          kitchenNote: note.trim(),
        },
      ];
    });
  };

  const quickTapDish = (dish: MenuItemPublic) => {
    if (dish.modifierGroups.length > 0 || dish.priceMinor === null) {
      openDishOptions(dish);
      return;
    }
    addConfiguredLine(dish, [], [], dish.priceMinor, 1, '', false, '');
    toast(`+1 ${dish.name}`);
  };

  const decrementSimpleDish = (menuItemId: string) => {
    setNewLines((prev) => {
      let targetIdx = -1;
      for (let i = prev.length - 1; i >= 0; i -= 1) {
        const line = prev[i]!;
        if (
          line.menuItemId === menuItemId &&
          line.selectedOptionIds.length === 0 &&
          !line.kitchenNote
        ) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx < 0) {
        for (let i = prev.length - 1; i >= 0; i -= 1) {
          if (prev[i]!.menuItemId === menuItemId) {
            targetIdx = i;
            break;
          }
        }
      }
      if (targetIdx < 0) return prev;
      const next = [...prev];
      const cur = next[targetIdx]!;
      if (cur.qty <= 1) next.splice(targetIdx, 1);
      else next[targetIdx] = { ...cur, qty: cur.qty - 1 };
      return next;
    });
  };

  const toggleQuickNote = (chip: string) => {
    setModalNote((prev) => {
      const parts = prev
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const exists = parts.some((p) => p.toLowerCase() === chip.toLowerCase());
      const next = exists
        ? parts.filter((p) => p.toLowerCase() !== chip.toLowerCase())
        : [...parts, chip];
      return next.join(', ');
    });
  };

  const confirmModalAdd = () => {
    if (!modalDish) return;
    const isAsk = modalDish.priceMinor === null;
    const parsedAsk = parseFloat(modalAskPounds);
    if (isAsk && (!Number.isFinite(parsedAsk) || parsedAsk <= 0)) {
      toast(`Set a valid price for ${modalDish.name}`);
      return;
    }
    const baseMinor = isAsk ? Math.round(parsedAsk * 100) : (modalDish.priceMinor ?? 0);
    const chosenIds: string[] = [];
    const labels: string[] = [];
    let extra = 0;
    for (const g of modalDish.modifierGroups) {
      const optId = modalOpts[g.id];
      const opt = g.options.find((o) => o.id === optId);
      if (opt) {
        chosenIds.push(opt.id);
        extra += opt.priceMinor;
        labels.push(g.key === 'base' && opt.priceMinor > 0 ? `+ ${opt.label}` : opt.label);
      }
    }
    addConfiguredLine(
      modalDish,
      chosenIds,
      labels,
      baseMinor + extra,
      modalQty,
      modalNote,
      isAsk,
      modalAskPounds,
    );
    setModalDish(null);
  };

  const combinedLines = useMemo(
    () => mergeLinesForOrderSubmit(sentLines, newLines),
    [sentLines, newLines],
  );

  const totals = useMemo(() => {
    const vatRateBp = settings?.vatRateBp ?? 2000;
    const pricesIncludeVat = settings?.pricesIncludeVat ?? true;
    return calculateTotalsMinor(
      combinedLines.map((l) => ({
        unitPriceMinor: l.isAskPrice
          ? Math.max(0, Math.round((parseFloat(l.askPricePounds) || 0) * 100))
          : l.unitPriceMinor,
        qty: l.qty,
      })),
      { vatRateBp, pricesIncludeVat },
    );
  }, [combinedLines, settings]);

  const newItemCount = useMemo(() => newLines.reduce((s, l) => s + l.qty, 0), [newLines]);
  const sentItemCount = useMemo(() => sentLines.reduce((s, l) => s + l.qty, 0), [sentLines]);
  const totalItemCount = sentItemCount + newItemCount;

  const newQtyByItemId = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of newLines) {
      m.set(l.menuItemId, (m.get(l.menuItemId) ?? 0) + l.qty);
    }
    return m;
  }, [newLines]);

  const sentQtyByItemId = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of sentLines) {
      m.set(l.menuItemId, (m.get(l.menuItemId) ?? 0) + l.qty);
    }
    return m;
  }, [sentLines]);

  const modalPreviewMinor = useMemo(() => {
    if (!modalDish) return 0;
    const base =
      modalDish.priceMinor === null
        ? Math.max(0, Math.round((parseFloat(modalAskPounds) || 0) * 100))
        : modalDish.priceMinor;
    let extra = 0;
    for (const g of modalDish.modifierGroups) {
      const opt = g.options.find((o) => o.id === modalOpts[g.id]);
      if (opt) extra += opt.priceMinor;
    }
    return (base + extra) * modalQty;
  }, [modalDish, modalAskPounds, modalOpts, modalQty]);

  const sendOrderToKitchen = async () => {
    if (!orderId && newLines.length === 0) return;
    if (orderId && newLines.length === 0 && !sentModified) return;
    if (orderType === 'DINE_IN' && tableNumber == null) {
      toast('Select a dining table first');
      setTab('tables');
      return;
    }
    if (combinedLines.length === 0) {
      toast('Keep at least one dish on the order');
      return;
    }

    setSending(true);
    try {
      const payload = {
        type: orderType,
        tableNumber: orderType === 'DINE_IN' ? tableNumber : null,
        guestName: guestName.trim() || undefined,
        lines: combinedLines.map((l) => ({
          menuItemId: l.menuItemId,
          qty: l.qty,
          selectedOptionIds: l.selectedOptionIds,
          kitchenNote: l.kitchenNote || undefined,
          askPriceMinor: l.isAskPrice
            ? Math.round((parseFloat(l.askPricePounds) || 0) * 100)
            : undefined,
        })),
        discountPercentOff: 0,
        discountFixedMinor: 0,
        serviceChargeBp: 0,
        ...(expectedVersion != null ? { expectedVersion } : {}),
      };

      const hadSent = Boolean(orderId);
      const hadSentEdit = sentModified;
      const saved = orderId
        ? await apiFetch(`/api/v1/pos/orders/${orderId}`, {
            method: 'PUT',
            body: payload,
            schema: StaffOrderViewSchema,
          })
        : await apiFetch('/api/v1/pos/orders', {
            method: 'POST',
            body: payload,
            schema: StaffOrderViewSchema,
          });

      setOrderId(saved.id);
      setOrderNumber(saved.orderNumber);
      setExpectedVersion(saved.version);
      setSentLines(orderToSentLines(saved));
      setNewLines([]);
      setEditingSent(false);
      setSentModified(false);
      await refreshLive();

      if (!hadSent) {
        toast(`Order #${saved.orderNumber} sent to kitchen`);
      } else if (hadSentEdit) {
        toast(`Order #${saved.orderNumber} updated for kitchen`);
      } else {
        toast(`New items sent to kitchen (#${saved.orderNumber})`);
      }
      setTab('tables');
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Failed to send order');
    } finally {
      setSending(false);
    }
  };

  const markOrderServed = async (o: StaffOrderView) => {
    setServingOrderId(o.id);
    try {
      await apiFetch(`/api/v1/orders/${o.id}/transition`, {
        method: 'POST',
        body: {
          targetStatus: 'SERVED',
          expectedVersion: o.version,
        },
      });
      await refreshLive();
      toast(
        o.tableNumber != null
          ? `Table ${o.tableNumber} marked served`
          : `Order #${o.orderNumber} marked served`,
      );
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Could not mark table served');
    } finally {
      setServingOrderId(null);
    }
  };

  if (!user || !settings) {
    return (
      <div className="wt-shell admin-shell min-h-screen flex items-center justify-center p-6 text-stone font-semibold">
        Loading Waiter Pad…
      </div>
    );
  }

  if (accessDenied) {
    const perms =
      user.permissions && user.permissions.length > 0
        ? user.permissions
        : resolveEffectivePermissions(user.role);
    return (
      <div className="wt-shell admin-shell">
        <StaffBar user={user} featureFlags={settings.featureFlags} stationMode />
        <main
          className="p-6 max-w-lg mx-auto my-12 bg-white border border-line rounded-[10px] grid gap-3"
          data-testid="waiter-denied"
        >
          <h1 className="font-serif text-[24px] text-ink">Waiter Pad Access Required</h1>
          <p className="text-[14px] text-stone">
            Your account ({user.role}) does not include Waiter Pad access. Ask a manager to enable
            Waiter Pad for your account, or use <strong>Switch PIN</strong> above to sign in as a
            waiter.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              className="btn dark sm"
              onClick={() => router.replace(getDefaultLandingRoute(perms))}
            >
              Go to My Workspace
            </button>
          </div>
        </main>
      </div>
    );
  }

  const sym = settings.currencySymbol;
  const activeContextLabel =
    orderType === 'DINE_IN'
      ? tableNumber != null
        ? `Table ${tableNumber}${orderNumber ? ` · #${orderNumber}` : ''}`
        : 'Pick a table'
      : `Takeaway${orderNumber ? ` · #${orderNumber}` : ''}`;

  const activeOrderBadge =
    activeOrder &&
    !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(activeOrder.status) &&
    !activeOrder.isPaid
      ? formatKitchenOrderStatus(activeOrder.status)
      : null;

  const canSendOrder = orderId ? newLines.length > 0 || sentModified : newLines.length > 0;
  const primarySendLabel = sending
    ? 'Sending…'
    : !orderId
      ? 'Send to Kitchen'
      : newItemCount > 0 && !sentModified
        ? `Send New Items (+${newItemCount})`
        : sentModified
          ? 'Update Kitchen Order'
          : 'All Items Sent';

  const renderDishCard = (item: MenuItemPublic) => {
    const newCount = newQtyByItemId.get(item.id) ?? 0;
    const sentCount = sentQtyByItemId.get(item.id) ?? 0;
    const catIdx = categoryColorIndex.get(item.categoryKey) ?? 7;
    const hasOpts = item.modifierGroups.length > 0 || item.priceMinor === null;

    return (
      <div
        key={item.id}
        className={`wt-dish${showPhotos ? ' has-photo' : ''}${newCount > 0 ? ' is-added' : ''}`}
      >
        <button
          type="button"
          onClick={() => quickTapDish(item)}
          className="wt-card-top"
        >
          {showPhotos && (
            <div className="wt-card-media">
              {item.imageUrl ? (
                <img src={item.imageUrl} alt={item.name} loading="lazy" />
              ) : (
                <span className="wt-thumb-mono" aria-hidden="true">
                  {getDishInitials(item.name)}
                </span>
              )}
              {item.offerBadge ? (
                <small
                  className="wt-card-badge-special"
                  style={{ background: 'var(--crimson)' }}
                >
                  {item.offerBadge}
                </small>
              ) : (
                item.isSpecial && <small className="wt-card-badge-special">Special</small>
              )}
              {newCount > 0 && <span className="pbtn-qty wt-card-badge-qty">{newCount}</span>}
            </div>
          )}
          <div className="wt-card-title-wrap">
            <span className="wt-dish-title">{item.name}</span>
            {(hasOpts ||
              sentCount > 0 ||
              (item.stockRemaining != null &&
                item.stockRemaining > 0 &&
                item.stockRemaining <= 5) ||
              (!showPhotos && (item.isSpecial || Boolean(item.offerBadge)))) && (
              <div className="wt-card-tags">
                {sentCount > 0 && <small className="wt-sent-badge">Sent ×{sentCount}</small>}
                {!showPhotos && item.offerBadge && (
                  <small className="offer-chip">{item.offerBadge}</small>
                )}
                {!showPhotos && item.isSpecial && (
                  <small className="pbtn-opts">Special</small>
                )}
                {hasOpts && <small className="pbtn-opts">Options</small>}
                {item.stockRemaining != null &&
                  item.stockRemaining > 0 &&
                  item.stockRemaining <= 5 && (
                    <small className="text-[11px] font-semibold text-res">
                      {item.stockRemaining} left
                    </small>
                  )}
              </div>
            )}
          </div>
        </button>

        <div className="wt-card-foot">
          <div className="wt-dish-price-wrap">
            <span className={`pos-cat-dot pdot-${catIdx}`} aria-hidden="true" />
            <span>
              {item.priceMinor == null ? 'Set price' : formatMoney(item.priceMinor, sym)}
            </span>
            {item.originalPriceMinor != null && (
              <span className="price-orig">
                {formatMoney(item.originalPriceMinor, sym)}
              </span>
            )}
          </div>

          <div className="wt-dish-ctrls">
            <button
              type="button"
              onClick={() => openDishNoteOrOptions(item)}
              className="wt-note-btn"
              aria-label={`Add note or options for ${item.name}`}
              title="Note or options"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </button>

            {!hasOpts && newCount > 0 ? (
              <div className="wt-stepper">
                <button
                  type="button"
                  onClick={() => decrementSimpleDish(item.id)}
                  aria-label={`Remove one ${item.name}`}
                >
                  −
                </button>
                <span>{newCount}</span>
                <button
                  type="button"
                  onClick={() => quickTapDish(item)}
                  aria-label={`Add one more ${item.name}`}
                >
                  +
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => quickTapDish(item)}
                className="wt-add-btn"
                aria-label={`Add ${item.name}`}
              >
                +
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="wt-shell admin-shell">
      <StaffBar user={user} featureFlags={settings.featureFlags} stationMode />

      <ServiceCallsBanner />

      {/* Responsive Workspace Header */}
      <div className="wt-topbar">
        <button
          type="button"
          className="wt-ctx-pill"
          onClick={() => setTab('tables')}
          title="Change table or order type"
        >
          <span
            className={`wt-ctx-dot${
              orderType === 'TAKEAWAY' || tableNumber != null ? ' is-ready' : ''
            }`}
            aria-hidden="true"
          />
          <span className="truncate">{activeContextLabel}</span>
        </button>

        <div className="wt-tabs" role="tablist" aria-label="Waiter workspace views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tables'}
            onClick={() => setTab('tables')}
            className={`wt-tab-btn${tab === 'tables' ? ' active' : ''}`}
          >
            Tables
            {readyTableCount > 0 && (
              <span className="wt-tab-badge num" aria-label={`${readyTableCount} ready to serve`}>
                {readyTableCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'menu'}
            onClick={() => setTab('menu')}
            className={`wt-tab-btn${tab === 'menu' ? ' active' : ''}`}
          >
            Menu
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'review'}
            onClick={() => setTab('review')}
            className={`wt-tab-btn wt-tab-review${tab === 'review' ? ' active' : ''}`}
          >
            Ticket ({totalItemCount})
          </button>
        </div>
      </div>

      <div className="wt-workspace">
        {/* Left Main Area: Tables or Fast Menu */}
        <section className={`wt-main${tab === 'review' ? ' is-hidden-mobile' : ''}`}>
          {tab === 'tables' ? (
            <div className="wt-tables-scroll">
              <div className="wt-filter-row">
                <div className="wt-pill-row">
                  <button
                    type="button"
                    onClick={() => setTableStatusFilter('ALL')}
                    className={`wt-filter-pill${tableStatusFilter === 'ALL' ? ' active' : ''}`}
                  >
                    All tables ({tablesInFloor.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableStatusFilter('READY')}
                    className={`wt-filter-pill${
                      readyTableCount > 0 ? ' is-alert' : ''
                    }${tableStatusFilter === 'READY' ? ' active' : ''}`}
                  >
                    Ready to Serve ({readyTableCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableStatusFilter('OPEN_ORDERS')}
                    className={`wt-filter-pill${
                      tableStatusFilter === 'OPEN_ORDERS' ? ' active' : ''
                    }`}
                  >
                    Active orders ({openOrdersTableCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableStatusFilter('AVAILABLE')}
                    className={`wt-filter-pill${
                      tableStatusFilter === 'AVAILABLE' ? ' active' : ''
                    }`}
                  >
                    Available ({availableTableCount})
                  </button>
                </div>

                <button type="button" className="mini" onClick={startTakeaway}>
                  + Takeaway Order
                </button>
              </div>

              {floorNames.length > 1 && (
                <div className="wt-pill-row">
                  <button
                    type="button"
                    onClick={() => setFloorFilter('ALL')}
                    className={`wt-filter-pill${floorFilter === 'ALL' ? ' active' : ''}`}
                  >
                    All floors ({floorTables.length})
                  </button>
                  {floorNames.map((fn) => (
                    <button
                      key={fn}
                      type="button"
                      onClick={() => setFloorFilter(fn)}
                      className={`wt-filter-pill${floorFilter === fn ? ' active' : ''}`}
                    >
                      {fn}
                    </button>
                  ))}
                </div>
              )}

              {visibleTables.length === 0 ? (
                <div className="bg-white border border-line rounded-[8px] p-8 text-center grid gap-2 justify-items-center">
                  <p className="text-[14px] text-stone">
                    {tableStatusFilter === 'READY'
                      ? 'No tables currently waiting for food delivery.'
                      : 'No tables match this filter on the selected floor.'}
                  </p>
                  <button
                    type="button"
                    className="mini"
                    onClick={() => setTableStatusFilter('ALL')}
                  >
                    Show all tables
                  </button>
                </div>
              ) : (
                <div className="wt-tables-grid">
                  {visibleTables.map((tb) => {
                    const openOrder = openOrdersByTable.get(tb.tableNumber);
                    const isSelected = orderType === 'DINE_IN' && tableNumber === tb.tableNumber;
                    const st = formatTableStatus(tb.status);
                    const isReady = openOrder?.status === 'READY';
                    const kitchenSt = openOrder
                      ? formatKitchenOrderStatus(openOrder.status)
                      : null;
                    const openItemQty = openOrder
                      ? openOrder.lines.reduce((s, l) => s + l.qty, 0)
                      : 0;

                    return (
                      <div
                        key={tb.id}
                        className={`wt-table-card ${st.cls}${
                          isReady ? ' is-ready-serve' : ''
                        }${isSelected ? ' is-selected' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={() => selectTableForOrder(tb.tableNumber)}
                          className="wt-table-card-body"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-serif text-[18px] font-semibold text-ink">
                              Table {tb.tableNumber}
                            </span>
                            <span className="text-[11.5px] font-medium text-stone num">
                              {tb.seats} seats
                            </span>
                          </div>

                          {openOrder && kitchenSt ? (
                            <>
                              <div className="flex items-center justify-between gap-1.5">
                                <span className={`wt-status-pill ${kitchenSt.cls}`}>
                                  {kitchenSt.label}
                                </span>
                                <span className="text-[11.5px] font-medium text-stone num">
                                  {formatElapsedMin(openOrder.receivedAt, nowMs)}
                                </span>
                              </div>
                              <div className="text-[12.5px] font-semibold text-ink num">
                                #{openOrder.orderNumber} · {openItemQty} item
                                {openItemQty === 1 ? '' : 's'} ·{' '}
                                {formatMoney(openOrder.totalMinor, sym)}
                              </div>
                              <div className="text-[11.5px] text-stone truncate">
                                {openOrder.guestInitial
                                  ? `${openOrder.guestInitial} · ${tb.zoneName}`
                                  : tb.zoneName}
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="text-[12.5px] font-semibold">
                                <span className={st.textCls}>{st.label}</span>
                              </div>
                              <div className="text-[11.5px] text-stone truncate">{tb.zoneName}</div>
                            </>
                          )}
                        </button>

                        {isReady && openOrder && (
                          <button
                            type="button"
                            disabled={servingOrderId === openOrder.id}
                            onClick={() => void markOrderServed(openOrder)}
                            className="wt-serve-btn"
                          >
                            {servingOrderId === openOrder.id ? 'Marking…' : 'Mark Served'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="wt-menu-bar">
                <div className="wt-menu-search-row">
                  <div className="search pos-search">
                    <Icon name="search" />
                    <input
                      ref={searchInputRef}
                      type="search"
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && filteredMenu.length === 1) {
                          e.preventDefault();
                          quickTapDish(filteredMenu[0]!);
                          setSearchQ('');
                        }
                      }}
                      placeholder="Search dishes…"
                      aria-label="Search menu dishes"
                    />
                    {!searchQ ? (
                      <kbd className="pos-kbd hidden md:inline-flex" aria-hidden="true">
                        /
                      </kbd>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSearchQ('')}
                        className="pos-search-clear"
                        aria-label="Clear search"
                      >
                        ×
                      </button>
                    )}
                  </div>

                  <div className="wt-menu-actions">
                    <button
                      type="button"
                      className={`pos-tool-btn${showPhotos ? ' is-active' : ''}`}
                      aria-pressed={showPhotos}
                      onClick={toggleShowPhotos}
                    >
                      <span>{showPhotos ? 'Photos' : 'Compact'}</span>
                    </button>

                    <button
                      type="button"
                      className={`pos-tool-btn${
                        excludedAllergens.length > 0
                          ? ' is-86-active'
                          : allergyPanelOpen
                            ? ' is-active'
                            : ''
                      }`}
                      aria-pressed={allergyPanelOpen}
                      onClick={() => setAllergyPanelOpen((v) => !v)}
                    >
                      <span>
                        Allergies
                        {excludedAllergens.length > 0
                          ? ` (${excludedAllergens.length})`
                          : ''}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="wt-cat-jump-btn"
                      onClick={() => setCatSheetOpen(true)}
                    >
                      <span>{activeCategoryLabel}</span>
                      <span aria-hidden="true">▾</span>
                    </button>
                  </div>
                </div>

                {allergyPanelOpen && (
                  <div className="wt-allergy-bar">
                    <span className="text-[12px] font-medium text-stone mr-1">
                      Exclude:
                    </span>
                    {WAITER_ALLERGY_FILTERS.map((allergen) => {
                      const active = excludedAllergens.includes(allergen);
                      return (
                        <button
                          key={allergen}
                          type="button"
                          onClick={() => toggleAllergenFilter(allergen)}
                          className={`wt-allergy-chip${active ? ' active' : ''}`}
                        >
                          {formatAllergenLabel(allergen)}
                        </button>
                      );
                    })}
                    {excludedAllergens.length > 0 && (
                      <button
                        type="button"
                        className="mini"
                        onClick={() => setExcludedAllergens([])}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}

                <div className="wt-cat-pills" role="navigation" aria-label="Menu categories">
                  <button
                    type="button"
                    onClick={() => setCatFilter('all')}
                    className={`wt-cat-pill${catFilter === 'all' ? ' active' : ''}`}
                  >
                    <span className="pos-cat-dot pdot-all" aria-hidden="true" />
                    <span>All</span>
                    <span className="opacity-70">
                      {allItems.filter((i) => i.isAvailable).length}
                    </span>
                  </button>
                  {dealsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setCatFilter('__deals__')}
                      className={`wt-cat-pill${catFilter === '__deals__' ? ' active' : ''}`}
                    >
                      <span className="pos-cat-dot pdot-1" aria-hidden="true" />
                      <span>Deals</span>
                      <span className="opacity-70">{dealsCount}</span>
                    </button>
                  )}
                  {specialCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setCatFilter('__specials__')}
                      className={`wt-cat-pill${catFilter === '__specials__' ? ' active' : ''}`}
                    >
                      <span className="pos-cat-dot pdot-1" aria-hidden="true" />
                      <span>Specials</span>
                      <span className="opacity-70">{specialCount}</span>
                    </button>
                  )}
                  {categories.map((c) => {
                    const availCount = c.items.filter((i) => i.isAvailable).length;
                    const catIdx = categoryColorIndex.get(c.key) ?? 7;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCatFilter(c.key)}
                        className={`wt-cat-pill${catFilter === c.key ? ' active' : ''}`}
                      >
                        <span className={`pos-cat-dot pdot-${catIdx}`} aria-hidden="true" />
                        <span>{c.name}</span>
                        <span className="opacity-70">{availCount}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="wt-menu-body">
                {/* Desktop / Tablet Landscape Left Category Rail */}
                <nav
                  className="pos-cats wt-desktop-cats"
                  aria-label="Menu categories sidebar"
                >
                  <button
                    type="button"
                    onClick={() => setCatFilter('all')}
                    className={`pos-cat-btn${catFilter === 'all' ? ' active' : ''}`}
                  >
                    <span className="pos-cat-name">
                      <span className="pos-cat-dot pdot-all" aria-hidden="true" />
                      <span>All</span>
                    </span>
                    <span className="pos-cat-cnt">
                      {allItems.filter((i) => i.isAvailable).length}
                    </span>
                  </button>
                  {dealsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setCatFilter('__deals__')}
                      className={`pos-cat-btn${catFilter === '__deals__' ? ' active' : ''}`}
                    >
                      <span className="pos-cat-name">
                        <span className="pos-cat-dot pdot-1" aria-hidden="true" />
                        <span>Deals</span>
                      </span>
                      <span className="pos-cat-cnt">{dealsCount}</span>
                    </button>
                  )}
                  {specialCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setCatFilter('__specials__')}
                      className={`pos-cat-btn${catFilter === '__specials__' ? ' active' : ''}`}
                    >
                      <span className="pos-cat-name">
                        <span className="pos-cat-dot pdot-1" aria-hidden="true" />
                        <span>Specials</span>
                      </span>
                      <span className="pos-cat-cnt">{specialCount}</span>
                    </button>
                  )}
                  {categories.map((c) => {
                    const availCount = c.items.filter((i) => i.isAvailable).length;
                    const catIdx = categoryColorIndex.get(c.key) ?? 7;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCatFilter(c.key)}
                        className={`pos-cat-btn${catFilter === c.key ? ' active' : ''}`}
                      >
                        <span className="pos-cat-name">
                          <span className={`pos-cat-dot pdot-${catIdx}`} aria-hidden="true" />
                          <span className="truncate">{c.name}</span>
                        </span>
                        <span className="pos-cat-cnt">{availCount}</span>
                      </button>
                    );
                  })}
                </nav>

                {/* Scrollable Dish Cards */}
                <div className="wt-dish-scroll">
                  {excludedAllergens.length > 0 && (
                    <div className="wt-allergy-notice">
                      <span>
                        Hiding dishes with{' '}
                        {excludedAllergens.map(formatAllergenLabel).join(', ')}
                      </span>
                      <button
                        type="button"
                        className="mini"
                        onClick={() => setExcludedAllergens([])}
                      >
                        Clear filter
                      </button>
                    </div>
                  )}
                  {catFilter === 'all' && !searchQ.trim() ? (
                    groupedVisibleCategories.length === 0 ? (
                      <p className="tk-empty">No available dishes right now.</p>
                    ) : (
                      groupedVisibleCategories.map(({ category, items }) => {
                        const catIdx = categoryColorIndex.get(category.key) ?? 7;
                        return (
                          <div key={category.id} className="wt-cat-group">
                            <div className="wt-cat-group-head">
                              <span className="inline-flex items-center gap-2">
                                <span
                                  className={`pos-cat-dot pdot-${catIdx}`}
                                  aria-hidden="true"
                                />
                                <span>{category.name}</span>
                              </span>
                              <span className="text-[12px] font-medium text-stone num">
                                {items.length}
                              </span>
                            </div>
                            <div className="wt-dish-grid">{items.map(renderDishCard)}</div>
                          </div>
                        );
                      })
                    )
                  ) : filteredMenu.length === 0 ? (
                    <div className="bg-white border border-line rounded-[8px] p-8 text-center grid gap-2 justify-items-center">
                      <p className="text-[14px] text-stone">
                        No dishes match &ldquo;{searchQ}&rdquo;.
                      </p>
                      {searchQ && (
                        <button
                          type="button"
                          className="mini"
                          onClick={() => setSearchQ('')}
                        >
                          Clear search
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="wt-dish-grid">{filteredMenu.map(renderDishCard)}</div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>

        {/* Right Persistent Ticket Panel (Desktop/Tablet) / Step 3 View (Mobile) */}
        <aside className={`wt-ticket-pane${tab === 'review' ? '' : ' is-hidden-mobile'}`}>
          <div className="tk-head">
            <h2>
              {orderType === 'DINE_IN'
                ? tableNumber != null
                  ? `Table ${tableNumber}`
                  : 'No table'
                : 'Takeaway'}
              {orderNumber ? (
                <span className="num">#{orderNumber}</span>
              ) : totalItemCount > 0 ? (
                <span className="num">{totalItemCount} items</span>
              ) : null}
              {activeOrderBadge && (
                <span className={`wt-status-pill ${activeOrderBadge.cls}`}>
                  {activeOrderBadge.label}
                </span>
              )}
            </h2>
            <div className="flex items-center gap-1.5">
              {orderType === 'DINE_IN' && (
                <button
                  type="button"
                  className="mini"
                  onClick={() => setTab('tables')}
                >
                  Switch table
                </button>
              )}
              {newLines.length > 0 && (
                <button
                  type="button"
                  className="mini"
                  onClick={() => setNewLines([])}
                >
                  Clear new
                </button>
              )}
            </div>
          </div>

          <div className="tk-scroll">
            <div>
              <span className="tk-lbl">Guest name (optional)</span>
              <input
                className="inp"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder={
                  activeOrder?.guestInitial
                    ? `Guest: ${activeOrder.guestInitial} (leave blank to keep)`
                    : 'Guest name'
                }
                aria-label="Guest name"
              />
            </div>

            {sentLines.length === 0 && newLines.length === 0 ? (
              <div className="tk-lines">
                <div className="tk-empty-guide">
                  <div className="tk-empty-title">No dishes yet</div>
                  <p className="text-[13px] text-stone">
                    {tableNumber != null
                      ? `Tap any dish to add it to Table ${tableNumber}.`
                      : orderType === 'TAKEAWAY'
                        ? 'Tap any dish to add it to this takeaway order.'
                        : 'Pick a table, then tap dishes to build an order.'}
                  </p>
                  {tab !== 'menu' && (
                    <button
                      type="button"
                      className="btn dark sm"
                      onClick={() => setTab('menu')}
                    >
                      Browse menu
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {sentLines.length > 0 && (
                  <div className="grid gap-2">
                    <div className="wt-ticket-sec-head">
                      <span>Sent to Kitchen ({sentItemCount})</span>
                      <button
                        type="button"
                        className="mini"
                        onClick={() => setEditingSent((v) => !v)}
                      >
                        {editingSent ? 'Done editing' : 'Edit sent'}
                      </button>
                    </div>

                    {editingSent && (
                      <p className="text-[12px] text-res">
                        Changing or removing sent items updates the kitchen display and alerts the
                        kitchen.
                      </p>
                    )}

                    <div className="tk-lines">
                      {sentLines.map((line, idx) => {
                        const lineSt = formatLineKitchenStatus(line.lineStatus);
                        const lineTotal =
                          (line.isAskPrice
                            ? Math.round((parseFloat(line.askPricePounds) || 0) * 100)
                            : line.unitPriceMinor) * line.qty;
                        return editingSent ? (
                          <div key={`sent-${line.key}-${idx}`} className="tl">
                            <div>
                              <b>{line.name}</b>
                              {line.modifierLabels.length > 0 && (
                                <div className="tags">
                                  {line.modifierLabels.map((m) => (
                                    <span key={m} className="tagm">
                                      {m}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {line.kitchenNote && <div className="bnote">“{line.kitchenNote}”</div>}
                            </div>

                            <span className="qty">
                              <button
                                type="button"
                                aria-label="Decrease quantity"
                                onClick={() => {
                                  setSentModified(true);
                                  setSentLines((prev) => {
                                    const next = [...prev];
                                    const cur = next[idx]!;
                                    if (cur.qty <= 1) next.splice(idx, 1);
                                    else next[idx] = { ...cur, qty: cur.qty - 1 };
                                    return next;
                                  });
                                }}
                              >
                                <Icon name="minus" />
                              </button>
                              <span>{line.qty}</span>
                              <button
                                type="button"
                                aria-label="Increase quantity"
                                onClick={() => {
                                  setSentModified(true);
                                  setSentLines((prev) => {
                                    const next = [...prev];
                                    next[idx] = { ...next[idx]!, qty: next[idx]!.qty + 1 };
                                    return next;
                                  });
                                }}
                              >
                                <Icon name="plus" />
                              </button>
                            </span>

                            <span className="p">{formatMoney(lineTotal, sym)}</span>

                            <button
                              type="button"
                              className="del"
                              aria-label="Remove item"
                              onClick={() => {
                                setSentModified(true);
                                setSentLines((prev) => prev.filter((_, i) => i !== idx));
                              }}
                            >
                              <Icon name="x" />
                            </button>
                          </div>
                        ) : (
                          <div key={`sent-${line.key}-${idx}`} className="wt-sent-line">
                            <span className="wt-sent-qty num">{line.qty}×</span>
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-[13.5px] text-ink leading-snug">
                                {line.name}
                              </div>
                              {line.modifierLabels.length > 0 && (
                                <div className="tags">
                                  {line.modifierLabels.map((m) => (
                                    <span key={m} className="tagm">
                                      {m}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {line.kitchenNote && <div className="bnote">“{line.kitchenNote}”</div>}
                            </div>
                            <span className={`wt-line-status ${lineSt.cls}`}>{lineSt.label}</span>
                            <span className="text-[13px] font-semibold text-ink num min-w-[54px] text-right">
                              {formatMoney(lineTotal, sym)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {newLines.length > 0 && (
                  <div className="grid gap-2">
                    <div className="wt-ticket-sec-head">
                      <span>New Items to Send ({newItemCount})</span>
                      {sentLines.length > 0 && (
                        <span className="text-[11px] font-medium text-crimson">Unsent</span>
                      )}
                    </div>
                    <div className="tk-lines">
                      {newLines.map((line, idx) => (
                        <div key={`new-${line.key}-${idx}`} className="tl">
                          <div>
                            <b>{line.name}</b>
                            {line.modifierLabels.length > 0 && (
                              <div className="tags">
                                {line.modifierLabels.map((m) => (
                                  <span key={m} className="tagm">
                                    {m}
                                  </span>
                                ))}
                              </div>
                            )}
                            {line.kitchenNote && <div className="bnote">“{line.kitchenNote}”</div>}
                          </div>

                          <span className="qty">
                            <button
                              type="button"
                              aria-label="Decrease quantity"
                              onClick={() =>
                                setNewLines((prev) => {
                                  const next = [...prev];
                                  const cur = next[idx]!;
                                  if (cur.qty <= 1) next.splice(idx, 1);
                                  else next[idx] = { ...cur, qty: cur.qty - 1 };
                                  return next;
                                })
                              }
                            >
                              <Icon name="minus" />
                            </button>
                            <span>{line.qty}</span>
                            <button
                              type="button"
                              aria-label="Increase quantity"
                              onClick={() =>
                                setNewLines((prev) => {
                                  const next = [...prev];
                                  next[idx] = { ...next[idx]!, qty: next[idx]!.qty + 1 };
                                  return next;
                                })
                              }
                            >
                              <Icon name="plus" />
                            </button>
                          </span>

                          <span className="p">
                            {formatMoney(
                              (line.isAskPrice
                                ? Math.round((parseFloat(line.askPricePounds) || 0) * 100)
                                : line.unitPriceMinor) * line.qty,
                              sym,
                            )}
                          </span>

                          <button
                            type="button"
                            className="del"
                            aria-label="Remove item"
                            onClick={() =>
                              setNewLines((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <Icon name="x" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {combinedLines.length > 0 && (
              <div className="sum">
                <div className="tot">
                  <span>Estimated total</span>
                  <span className="num">{formatMoney(totals.totalMinor, sym)}</span>
                </div>
                <small>
                  VAT ({Math.round(settings.vatRateBp / 100)}% incl.){' '}
                  {formatMoney(totals.vatMinor, sym)}
                </small>
              </div>
            )}
          </div>

          <div className="tk-actions">
            {activeOrder?.status === 'READY' && (
              <button
                type="button"
                disabled={servingOrderId === activeOrder.id}
                onClick={() => void markOrderServed(activeOrder)}
                className="btn pay w-full justify-center"
                style={{ height: 44, borderRadius: 6, fontSize: 14 }}
              >
                {servingOrderId === activeOrder.id ? 'Marking Served…' : 'Mark Table Served'}
              </button>
            )}

            <button
              type="button"
              disabled={sending || !canSendOrder}
              onClick={() => void sendOrderToKitchen()}
              className="btn w-full justify-center"
              style={{ height: 46, borderRadius: 6, fontSize: 15 }}
            >
              {primarySendLabel}
            </button>

            {orderId && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="btn dark"
                  style={{ height: 38, borderRadius: 6, fontSize: 13 }}
                  onClick={async () => {
                    try {
                      const res = await apiFetch<{ jobs: Array<{ ticketNumber: string }> }>(
                        `/api/v1/print/orders/${orderId}/reprint`,
                        { method: 'POST' },
                      );
                      const nums = res.jobs.map((j) => j.ticketNumber).join(', ');
                      toast(nums ? `Sent ${nums} to printer` : 'Queued kitchen ticket reprint');
                    } catch (err) {
                      toast(err instanceof ApiClientError ? err.message : 'Reprint failed');
                    }
                  }}
                >
                  Reprint Ticket
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ height: 38, borderRadius: 6, fontSize: 13 }}
                  onClick={() => setQrBillOpen(true)}
                >
                  Show Bill &amp; QR
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Sticky Bottom Summary Bar on Mobile (< 1024px) */}
      {tab !== 'review' && (
        <div className="wt-bottom-bar">
          <div className="min-w-0">
            <div className="text-[12px] text-[#D9D3C8] font-medium truncate">
              {activeContextLabel}
            </div>
            <b className="text-[15px] num">
              {totalItemCount} item{totalItemCount === 1 ? '' : 's'} ·{' '}
              {formatMoney(totals.totalMinor, sym)}
              {orderId && newItemCount > 0 ? ` (+${newItemCount} new)` : ''}
            </b>
          </div>
          <div className="wt-bottom-actions">
            <button
              type="button"
              onClick={() => setTab('review')}
              className="btn light sm"
              style={{ height: 44, borderRadius: 6 }}
            >
              Review
            </button>
            <button
              type="button"
              disabled={sending || !canSendOrder}
              onClick={() => void sendOrderToKitchen()}
              className="btn sm"
              style={{ height: 44, borderRadius: 6 }}
            >
              {sending
                ? 'Sending…'
                : orderId && newItemCount > 0 && !sentModified
                  ? `Send (+${newItemCount})`
                  : 'Send Order'}
            </button>
          </div>
        </div>
      )}

      {/* Mobile Category Jump Sheet */}
      {catSheetOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setCatSheetOpen(false)} />
          <div className="modal wt-sheet-modal" role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>Jump to category</h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setCatSheetOpen(false)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              <div className="wt-cat-sheet-grid">
                <button
                  type="button"
                  onClick={() => {
                    setCatFilter('all');
                    setSearchQ('');
                    setCatSheetOpen(false);
                  }}
                  className={`pos-cat-btn border border-line${
                    catFilter === 'all' ? ' active border-ink' : ''
                  }`}
                >
                  <span className="pos-cat-name">
                    <span className="pos-cat-dot pdot-all" aria-hidden="true" />
                    <span>All dishes</span>
                  </span>
                  <span className="pos-cat-cnt">
                    {allItems.filter((i) => i.isAvailable).length}
                  </span>
                </button>
                {dealsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCatFilter('__deals__');
                      setSearchQ('');
                      setCatSheetOpen(false);
                    }}
                    className={`pos-cat-btn border border-line${
                      catFilter === '__deals__' ? ' active border-ink' : ''
                    }`}
                  >
                    <span className="pos-cat-name">
                      <span className="pos-cat-dot pdot-1" aria-hidden="true" />
                      <span>Deals</span>
                    </span>
                    <span className="pos-cat-cnt">{dealsCount}</span>
                  </button>
                )}
                {specialCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCatFilter('__specials__');
                      setSearchQ('');
                      setCatSheetOpen(false);
                    }}
                    className={`pos-cat-btn border border-line${
                      catFilter === '__specials__' ? ' active border-ink' : ''
                    }`}
                  >
                    <span className="pos-cat-name">
                      <span className="pos-cat-dot pdot-1" aria-hidden="true" />
                      <span>Specials</span>
                    </span>
                    <span className="pos-cat-cnt">{specialCount}</span>
                  </button>
                )}
                {categories.map((c) => {
                  const availCount = c.items.filter((i) => i.isAvailable).length;
                  const catIdx = categoryColorIndex.get(c.key) ?? 7;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setCatFilter(c.key);
                        setSearchQ('');
                        setCatSheetOpen(false);
                      }}
                      className={`pos-cat-btn border border-line${
                        catFilter === c.key ? ' active border-ink' : ''
                      }`}
                    >
                      <span className="pos-cat-name">
                        <span className={`pos-cat-dot pdot-${catIdx}`} aria-hidden="true" />
                        <span className="truncate">{c.name}</span>
                      </span>
                      <span className="pos-cat-cnt">{availCount}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Dish Options & Kitchen Note Sheet / Modal */}
      {modalDish && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setModalDish(null)} />
          <div className="modal wt-sheet-modal" role="dialog" aria-modal="true">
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
            <div className="ov-body form">
              {(modalDish.imageUrl ||
                modalDish.description ||
                modalDish.allergens.length > 0 ||
                modalDish.offerBadge ||
                modalDish.originalPriceMinor != null) && (
                <div className="dish-info-strip">
                  {modalDish.imageUrl && (
                    <img
                      src={modalDish.imageUrl}
                      alt={modalDish.name}
                      className="dish-info-thumb"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    {(modalDish.offerBadge || modalDish.originalPriceMinor != null) &&
                      modalDish.priceMinor != null && (
                        <div className="flex items-center gap-2 mb-1">
                          <strong className="text-[14px] font-semibold text-crimson num">
                            {formatMoney(modalDish.priceMinor, sym)}
                          </strong>
                          {modalDish.originalPriceMinor != null && (
                            <span className="price-orig">
                              {formatMoney(modalDish.originalPriceMinor, sym)}
                            </span>
                          )}
                          {modalDish.offerBadge && (
                            <span className="offer-chip">{modalDish.offerBadge}</span>
                          )}
                        </div>
                      )}
                    {modalDish.description && (
                      <p className="text-[12.5px] text-stone leading-snug">
                        {modalDish.description}
                      </p>
                    )}
                    <div className="dish-allergen-list">
                      {modalDish.allergens.length > 0 ? (
                        modalDish.allergens.map((a) => (
                          <span key={a} className="dish-allergen-pill">
                            {formatAllergenLabel(a)}
                          </span>
                        ))
                      ) : (
                        <span className="dish-allergen-pill is-safe">
                          No declared allergens
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {modalDish.priceMinor === null && (
                <label className="field">
                  <span>Custom price ({sym}) *</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={modalAskPounds}
                    onChange={(e) => setModalAskPounds(e.target.value)}
                    placeholder="0.00"
                  />
                </label>
              )}
              {modalDish.modifierGroups.map((g) => (
                <div key={g.id}>
                  <span className="tk-lbl">{g.name}</span>
                  <div className="seg sm" style={{ flexWrap: 'wrap' }}>
                    {g.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={modalOpts[g.id] === opt.id ? 'active' : ''}
                        onClick={() => setModalOpts((prev) => ({ ...prev, [g.id]: opt.id }))}
                      >
                        {opt.label}
                        {opt.priceMinor > 0 ? ` (+${formatMoney(opt.priceMinor, sym)})` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="grid2">
                <label className="field">
                  <span>Quantity</span>
                  <div className="qty">
                    <button
                      type="button"
                      onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                    >
                      <Icon name="minus" />
                    </button>
                    <span>{modalQty}</span>
                    <button type="button" onClick={() => setModalQty((q) => q + 1)}>
                      <Icon name="plus" />
                    </button>
                  </div>
                </label>
              </div>
              <div className="field">
                <span>Kitchen / allergy note</span>
                <div className="wt-note-chips">
                  {QUICK_NOTES.map((chip) => {
                    const active = modalNote
                      .toLowerCase()
                      .split(',')
                      .map((s) => s.trim())
                      .includes(chip.toLowerCase());
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => toggleQuickNote(chip)}
                        className={`wt-note-chip${active ? ' active' : ''}`}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>
                <input
                  value={modalNote}
                  onChange={(e) => setModalNote(e.target.value)}
                  placeholder="Custom note (e.g. No peanuts, less spicy)…"
                />
              </div>
            </div>
            <div className="ov-foot" style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn ghost flex-1"
                onClick={() => setModalDish(null)}
              >
                Cancel
              </button>
              <button type="button" className="btn flex-1 num" onClick={confirmModalAdd}>
                Add to Ticket · {formatMoney(modalPreviewMinor, sym)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pre-Bill + Merchant QR Show-at-Table Modal */}
      {qrBillOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setQrBillOpen(false)} />
          <div className="modal" role="dialog" aria-modal="true" style={{ width: 'min(420px, 100%)' }}>
            <div className="ov-head">
              <h2>
                {tableNumber ? `Table ${tableNumber} Bill` : 'Order Bill'} · #
                {orderNumber ?? 'Draft'}
              </h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setQrBillOpen(false)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body grid gap-4 text-center">
              <div className="p-4 rounded-[6px] bg-canvas border border-line">
                <div className="text-[12px] font-medium text-stone">Amount due</div>
                <div className="font-serif text-[32px] text-ink num">
                  {formatMoney(totals.totalMinor, sym)}
                </div>
              </div>

              {settings.qrPayImageUrl ? (
                <div className="grid justify-items-center gap-2 p-3 border border-line rounded-[6px] bg-white">
                  <img
                    src={settings.qrPayImageUrl}
                    alt={settings.qrPayLabel ?? 'Merchant Payment QR'}
                    className="w-56 h-56 object-contain border border-line rounded-[4px]"
                  />
                  <p className="text-[13px] font-semibold text-ink">
                    {settings.qrPayLabel ?? 'Scan to Pay (Fonepay / eSewa / QR)'}
                  </p>
                  <p className="text-[12px] text-stone">
                    Show this screen to the guest at the table; counter staff marks it paid under QR
                    Pay.
                  </p>
                </div>
              ) : (
                <p className="text-[13px] text-stone">
                  No merchant QR image uploaded yet — add one under Admin → Settings &amp; Displays
                  → Kitchen Printer &amp; KOT / BOT Settings.
                </p>
              )}
            </div>
            <div className="ov-foot" style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn dark flex-1"
                onClick={() => setQrBillOpen(false)}
              >
                Done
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
