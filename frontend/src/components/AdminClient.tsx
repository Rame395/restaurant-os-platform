'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  AdminAuditLogResponseSchema,
  AdminHoursResponseSchema,
  AdminMenuCategoryViewSchema,
  AdminMenuResponseSchema,
  AdminModifierGroupViewSchema,
  AdminOffersResponseSchema,
  AdminPromosResponseSchema,
  AdminReportResponseSchema,
  AdminSettingsResponseSchema,
  AdminStaffListResponseSchema,
  AdminTablesResponseSchema,
  AllergenSchema,
  AuthResponseSchema,
  CreateDeviceTokenResponseSchema,
  DeviceTokenListResponseSchema,
  formatMoney,
  TableQrLinkResponseSchema,
  type AdminAuditLogResponse,
  type AdminHoursResponse,
  type AdminMenuItemView,
  type AdminMenuResponse,
  type AdminOffersResponse,
  type AdminPromosResponse,
  type AdminReportResponse,
  type AdminSettingsResponse,
  type AdminStaffListResponse,
  type AdminTablesResponse,
  type Allergen,
  type AuthUser,
  type DeviceTokenView,
  type OfferType,
  type PrepStation,
  type ReportPeriod,
  type StaffRole,
} from '@shabankyo/shared';
import { ArtworkFrame } from '@/components/ArtworkFrame';
import { StaffBar } from '@/components/StaffBar';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/env';

type AdminTab =
  | 'menu'
  | 'tables'
  | 'hours'
  | 'promos'
  | 'staff'
  | 'settings'
  | 'reports'
  | 'audit';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STATIONS: PrepStation[] = ['WOK', 'FRYER', 'COLD', 'GRILL', 'DESSERT', 'PASS'];
const ALL_ALLERGENS: Allergen[] = [...AllergenSchema.options];

function createEmptyDishForm(defaultCategoryId = '') {
  return {
    categoryId: defaultCategoryId,
    name: '',
    description: '',
    pricePounds: '',
    subgroup: '',
    sortOrder: '',
    stockRemaining: '',
    imageUrl: '',
    prepStation: 'WOK' as PrepStation,
    isAvailable: true,
    isSpecial: false,
    allergens: [] as Allergen[],
    modifierGroupIds: [] as string[],
    transJa: '',
    transZh: '',
    transTh: '',
  };
}

async function compressDishImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file'));
      img.onload = () => {
        const presets: Array<[number, number]> = [
          [640, 0.82],
          [480, 0.72],
          [360, 0.64],
        ];
        for (const [maxDim, quality] of presets) {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          if (dataUrl.length <= 340_000) {
            resolve(dataUrl);
            return;
          }
        }
        reject(new Error('Compressed image is too large; use a smaller image or URL'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function AdminClient() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<AdminTab>('menu');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Data slices
  const [menuData, setMenuData] = useState<AdminMenuResponse | null>(null);
  const [tablesData, setTablesData] = useState<AdminTablesResponse | null>(null);
  const [hoursData, setHoursData] = useState<AdminHoursResponse | null>(null);
  const [promosData, setPromosData] = useState<AdminPromosResponse | null>(null);
  const [offersData, setOffersData] = useState<AdminOffersResponse | null>(null);
  const [staffData, setStaffData] = useState<AdminStaffListResponse | null>(null);
  const [settingsData, setSettingsData] = useState<AdminSettingsResponse | null>(null);
  const [tokensData, setTokensData] = useState<DeviceTokenView[]>([]);
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [reportData, setReportData] = useState<AdminReportResponse | null>(null);
  const [auditData, setAuditData] = useState<AdminAuditLogResponse | null>(null);

  // Filter / Form states
  const [menuQ, setMenuQ] = useState('');
  const [menuCatFilter, setMenuCatFilter] = useState('all');
  const [menuStationFilter, setMenuStationFilter] = useState<'all' | PrepStation>('all');
  const [menuAvailFilter, setMenuAvailFilter] = useState<'all' | 'available' | '86'>('all');
  const [editingDishId, setEditingDishId] = useState<string | null>(null);
  const [dishForm, setDishForm] = useState(() => createEmptyDishForm());
  const [photoDragging, setPhotoDragging] = useState(false);

  const [showNewCat, setShowNewCat] = useState(false);
  const [catForm, setCatForm] = useState({ name: '', key: '', sortOrder: '20' });

  const [showNewMod, setShowNewMod] = useState(false);
  const [modForm, setModForm] = useState({
    name: '',
    required: false,
    multiSelect: false,
    options: [
      { label: '', pricePounds: '0', isDefault: true },
      { label: '', pricePounds: '0', isDefault: false },
    ],
  });

  const [zoneForm, setZoneForm] = useState({ key: '', name: '', sortOrder: '10' });
  const [tableForm, setTableForm] = useState({ tableNumber: '', seats: '4', zoneId: '' });
  const [specialForm, setSpecialForm] = useState({
    date: '',
    label: '',
    openTime: '12:00',
    closeTime: '22:00',
    isClosed: false,
  });

  const [promoForm, setPromoForm] = useState({
    code: '',
    percentOff: '10',
    amountOffPounds: '',
    description: '',
  });
  const [offerForm, setOfferForm] = useState({
    type: 'PROMO' as OfferType,
    title: '',
    description: '',
    meta: '',
    promoCode: '',
  });

  const [staffForm, setStaffForm] = useState({
    name: '',
    email: '',
    role: 'WAITER' as StaffRole,
    password: '',
    pin: '',
  });
  const [tokenName, setTokenName] = useState('');
  const [gdprEmail, setGdprEmail] = useState('');
  const [gdprExportJson, setGdprExportJson] = useState<string | null>(null);

  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>('daily');
  const [reportDate, setReportDate] = useState<string>('');
  const [auditActionFilter, setAuditActionFilter] = useState('');

  const flash = (msg: string) => {
    setError(null);
    setNotice(msg);
  };

  const fail = (err: unknown) => {
    setNotice(null);
    setError(err instanceof ApiClientError ? err.message : 'Action failed');
  };

  const loadTab = useCallback(
    async (target: AdminTab, period = reportPeriod, date = reportDate, action = auditActionFilter) => {
      if (target === 'menu') {
        const res = await apiFetch('/api/v1/admin/menu', { schema: AdminMenuResponseSchema });
        setMenuData(res);
        setDishForm((f) => ({ ...f, categoryId: f.categoryId || (res.categories[0]?.id ?? '') }));
      } else if (target === 'tables') {
        const res = await apiFetch('/api/v1/admin/tables', { schema: AdminTablesResponseSchema });
        setTablesData(res);
        setTableForm((f) => ({ ...f, zoneId: f.zoneId || (res.zones[0]?.id ?? '') }));
      } else if (target === 'hours') {
        setHoursData(await apiFetch('/api/v1/admin/hours', { schema: AdminHoursResponseSchema }));
      } else if (target === 'promos') {
        const [p, o] = await Promise.all([
          apiFetch('/api/v1/admin/promos', { schema: AdminPromosResponseSchema }),
          apiFetch('/api/v1/admin/offers', { schema: AdminOffersResponseSchema }),
        ]);
        setPromosData(p);
        setOffersData(o);
      } else if (target === 'staff') {
        setStaffData(
          await apiFetch('/api/v1/admin/staff', { schema: AdminStaffListResponseSchema }),
        );
      } else if (target === 'settings') {
        const [s, t] = await Promise.all([
          apiFetch('/api/v1/admin/settings', { schema: AdminSettingsResponseSchema }),
          apiFetch('/api/v1/display/tokens', { schema: DeviceTokenListResponseSchema }),
        ]);
        setSettingsData(s);
        setTokensData(t.tokens);
      } else if (target === 'reports') {
        const qs = new URLSearchParams({ period });
        if (date) qs.set('date', date);
        const res = await apiFetch(`/api/v1/admin/reports?${qs.toString()}`, {
          schema: AdminReportResponseSchema,
        });
        setReportData(res);
        if (!date) setReportDate(res.endDate);
      } else if (target === 'audit') {
        const qs = new URLSearchParams({ limit: '100' });
        if (action.trim()) qs.set('action', action.trim());
        setAuditData(
          await apiFetch(`/api/v1/admin/audit-logs?${qs.toString()}`, {
            schema: AdminAuditLogResponseSchema,
          }),
        );
      }
    },
    [reportPeriod, reportDate, auditActionFilter],
  );

  useEffect(() => {
    apiFetch('/api/v1/auth/me', { schema: AuthResponseSchema })
      .then(async (auth) => {
        setUser(auth.user);
        if (auth.user.role === 'OWNER' || auth.user.role === 'MANAGER') {
          await loadTab('menu');
        }
      })
      .catch(() => {
        router.replace('/staff/login');
      });
  }, [router, loadTab]);

  const switchTab = (next: AdminTab) => {
    setTab(next);
    setError(null);
    setNotice(null);
    void loadTab(next).catch(fail);
  };

  const existingSubgroups = useMemo(() => {
    if (!menuData) return [];
    return Array.from(
      new Set(menuData.items.map((i) => i.subgroup?.trim()).filter((x): x is string => Boolean(x))),
    ).sort();
  }, [menuData]);

  const modifierGroupMap = useMemo(() => {
    if (!menuData) return new Map<string, AdminMenuResponse['modifierGroups'][number]>();
    return new Map(menuData.modifierGroups.map((g) => [g.id, g]));
  }, [menuData]);

  const filteredDishes = useMemo(() => {
    if (!menuData) return [];
    const q = menuQ.trim().toLowerCase();
    return menuData.items.filter(
      (i) =>
        (menuCatFilter === 'all' || i.categoryKey === menuCatFilter) &&
        (menuStationFilter === 'all' || i.prepStation === menuStationFilter) &&
        (menuAvailFilter === 'all' ||
          (menuAvailFilter === 'available' ? i.isAvailable : !i.isAvailable)) &&
        (!q ||
          i.name.toLowerCase().includes(q) ||
          i.slug.includes(q) ||
          (i.description?.toLowerCase().includes(q) ?? false)),
    );
  }, [menuData, menuQ, menuCatFilter, menuStationFilter, menuAvailFilter]);

  if (!user) {
    return (
      <div className="min-h-screen bg-linen flex items-center justify-center p-6 text-stone font-semibold">
        Loading admin console…
      </div>
    );
  }

  if (user.role !== 'OWNER' && user.role !== 'MANAGER') {
    return (
      <div className="min-h-screen bg-linen flex flex-col">
        <StaffBar user={user} />
        <main className="admin-wrap">
          <div className="panel" data-testid="admin-denied">
            <h1 className="h3">Manager or Owner Access Required</h1>
            <p className="text-stone mt-2 text-[14px]">
              Your account ({user.role}) does not have permission to access Admin &amp; Reports.
            </p>
          </div>
        </main>
      </div>
    );
  }

  /* Handlers */
  const resetDishComposer = () => {
    setEditingDishId(null);
    setDishForm(createEmptyDishForm(menuData?.categories[0]?.id ?? ''));
  };

  const loadDishIntoComposer = (item: AdminMenuItemView, asDuplicate = false) => {
    setEditingDishId(asDuplicate ? null : item.id);
    setDishForm({
      categoryId: item.categoryId,
      name: asDuplicate ? `${item.name} (Copy)` : item.name,
      description: item.description ?? '',
      pricePounds: item.priceMinor != null ? (item.priceMinor / 100).toFixed(2) : '',
      subgroup: item.subgroup ?? '',
      sortOrder: asDuplicate ? '' : String(item.sortOrder),
      stockRemaining: item.stockRemaining != null ? String(item.stockRemaining) : '',
      imageUrl: item.imageUrl ?? '',
      prepStation: item.prepStation,
      isAvailable: item.isAvailable,
      isSpecial: item.isSpecial,
      allergens: [...item.allergens],
      modifierGroupIds: [...item.modifierGroupIds],
      transJa: item.translations.ja ?? '',
      transZh: item.translations.zh ?? '',
      transTh: item.translations.th ?? '',
    });
  };

  const processDishPhotoFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      fail(new Error('Please select an image file (PNG, JPG, WebP, GIF)'));
      return;
    }
    try {
      const dataUrl = await compressDishImageFile(file);
      setDishForm((f) => ({ ...f, imageUrl: dataUrl }));
      flash(`Loaded photo "${file.name}"`);
    } catch (err) {
      fail(err);
    }
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processDishPhotoFile(file);
  };

  const handlePhotoDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setPhotoDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processDishPhotoFile(file);
  };

  const submitCategory = async () => {
    try {
      const derivedKey = (
        catForm.key.trim() ||
        catForm.name
          .toLowerCase()
          .replace(/&/g, 'and')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
      ).slice(0, 40);
      const created = await apiFetch('/api/v1/admin/menu/categories', {
        method: 'POST',
        schema: AdminMenuCategoryViewSchema,
        body: {
          key: derivedKey,
          name: catForm.name.trim(),
          sortOrder: Number(catForm.sortOrder) || 20,
          isActive: true,
        },
      });
      flash(`Created category "${created.name}"`);
      setCatForm({ name: '', key: '', sortOrder: '20' });
      setShowNewCat(false);
      await loadTab('menu');
      setDishForm((f) => ({ ...f, categoryId: created.id }));
    } catch (err) {
      fail(err);
    }
  };

  const submitModifierGroup = async () => {
    try {
      const cleanOptions = modForm.options
        .filter((o) => o.label.trim().length > 0)
        .map((o) => {
          const pounds = parseFloat(o.pricePounds);
          return {
            label: o.label.trim(),
            priceMinor: Number.isFinite(pounds) && pounds > 0 ? Math.round(pounds * 100) : 0,
            isDefault: o.isDefault,
          };
        });
      const created = await apiFetch('/api/v1/admin/menu/modifier-groups', {
        method: 'POST',
        schema: AdminModifierGroupViewSchema,
        body: {
          name: modForm.name.trim(),
          required: modForm.required,
          multiSelect: modForm.multiSelect,
          options: cleanOptions,
        },
      });
      flash(`Created modifier group "${created.name}"`);
      setModForm({
        name: '',
        required: false,
        multiSelect: false,
        options: [
          { label: '', pricePounds: '0', isDefault: true },
          { label: '', pricePounds: '0', isDefault: false },
        ],
      });
      setShowNewMod(false);
      await loadTab('menu');
      setDishForm((f) => ({
        ...f,
        modifierGroupIds: Array.from(new Set([...f.modifierGroupIds, created.id])),
      }));
    } catch (err) {
      fail(err);
    }
  };

  const submitDish = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const pricePounds = parseFloat(dishForm.pricePounds);
      const parsedSort = parseInt(dishForm.sortOrder, 10);
      const parsedStock = parseInt(dishForm.stockRemaining, 10);
      const translations: Record<string, string> = {};
      if (dishForm.transJa.trim()) translations.ja = dishForm.transJa.trim();
      if (dishForm.transZh.trim()) translations.zh = dishForm.transZh.trim();
      if (dishForm.transTh.trim()) translations.th = dishForm.transTh.trim();

      const body = {
        categoryId: dishForm.categoryId,
        name: dishForm.name.trim(),
        description: dishForm.description.trim() || null,
        priceMinor:
          dishForm.pricePounds.trim() && Number.isFinite(pricePounds)
            ? Math.round(pricePounds * 100)
            : null,
        subgroup: dishForm.subgroup.trim() || null,
        imageUrl: dishForm.imageUrl.trim() || null,
        stockRemaining:
          dishForm.stockRemaining.trim() && Number.isFinite(parsedStock) && parsedStock >= 0
            ? parsedStock
            : null,
        ...(dishForm.sortOrder.trim() && Number.isFinite(parsedSort) && parsedSort >= 0
          ? { sortOrder: parsedSort }
          : {}),
        prepStation: dishForm.prepStation,
        isAvailable: dishForm.isAvailable,
        isSpecial: dishForm.isSpecial,
        allergens: dishForm.allergens,
        translations,
        modifierGroupIds: dishForm.modifierGroupIds,
      };
      if (editingDishId) {
        await apiFetch(`/api/v1/admin/menu/items/${editingDishId}`, { method: 'PUT', body });
        flash(`Updated "${dishForm.name}"`);
      } else {
        await apiFetch('/api/v1/admin/menu/items', { method: 'POST', body });
        flash(`Added "${dishForm.name}"`);
      }
      resetDishComposer();
      await loadTab('menu');
    } catch (err) {
      fail(err);
    }
  };

  const toggle86 = async (item: AdminMenuItemView) => {
    try {
      await apiFetch(`/api/v1/admin/menu/items/${item.id}/availability`, {
        method: 'PATCH',
        body: { isAvailable: !item.isAvailable },
      });
      flash(`${item.name} marked ${!item.isAvailable ? 'Available' : "86'd"}`);
      await loadTab('menu');
    } catch (err) {
      fail(err);
    }
  };

  const submitPromo = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const pct = parseInt(promoForm.percentOff, 10);
      const amt = parseFloat(promoForm.amountOffPounds);
      await apiFetch('/api/v1/admin/promos', {
        method: 'POST',
        body: {
          code: promoForm.code,
          percentOff: Number.isFinite(pct) && pct > 0 ? pct : null,
          amountOffMinor: Number.isFinite(amt) && amt > 0 ? Math.round(amt * 100) : null,
          description: promoForm.description || null,
          active: true,
        },
      });
      flash(`Created promo ${promoForm.code.toUpperCase()}`);
      setPromoForm({ code: '', percentOff: '10', amountOffPounds: '', description: '' });
      await loadTab('promos');
    } catch (err) {
      fail(err);
    }
  };

  const downloadCsv = async () => {
    try {
      const qs = new URLSearchParams({ period: reportPeriod });
      if (reportDate) qs.set('date', reportDate);
      const res = await fetch(`${getPublicApiUrl()}/api/v1/admin/reports/csv?${qs.toString()}`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('CSV download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `report-${reportPeriod}-${reportDate || 'today'}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      flash('Downloaded CSV report');
    } catch (err) {
      fail(err);
    }
  };

  return (
    <div className="min-h-screen bg-linen flex flex-col">
      <StaffBar user={user} />

      <main className="admin-wrap">
        <div className="admin-tabs" role="tablist">
          {(
            [
              ['menu', 'Menu & 86'],
              ['tables', 'Tables & Zones'],
              ['hours', 'Hours'],
              ['promos', 'Promos & Offers'],
              ['staff', 'Staff'],
              ['settings', 'Settings & Displays'],
              ['reports', 'Reports'],
              ['audit', 'Audit Log'],
            ] as Array<[AdminTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={`admin-tab ${tab === key ? 'active' : ''}`}
              onClick={() => switchTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {notice && (
          <div className="bg-white border border-ok rounded-[4px] p-3 text-ok text-[14px] font-semibold">
            {notice}
          </div>
        )}
        {error && (
          <div className="bg-white border border-crimson rounded-[4px] p-3 text-crimson text-[14px] font-semibold">
            {error}
          </div>
        )}

        {/* 1. Menu & 86 */}
        {tab === 'menu' && menuData && (
          <div className="admin-split admin-split-wide">
            <form className="panel form" onSubmit={(e) => void submitDish(e)}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="h3">{editingDishId ? 'Edit dish' : 'Add dish'}</h2>
                <button type="button" className="mini" onClick={resetDishComposer}>
                  Reset
                </button>
              </div>

              <label className="field">
                <span>Dish Name *</span>
                <input
                  required
                  value={dishForm.name}
                  onChange={(e) => setDishForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Spicy Mango Crispy Duck"
                />
              </label>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[11px] font-bold tracking-[0.12em] uppercase text-stone">
                    Category
                  </span>
                  <button
                    type="button"
                    className="mini"
                    onClick={() => setShowNewCat((v) => !v)}
                  >
                    {showNewCat ? 'Close' : '+ New Category'}
                  </button>
                </div>
                <label className="field">
                  <select
                    aria-label="Category"
                    value={dishForm.categoryId}
                    onChange={(e) => setDishForm((f) => ({ ...f, categoryId: e.target.value }))}
                  >
                    {menuData.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                {showNewCat && (
                  <div className="admin-subpanel mt-2">
                    <div className="grid2">
                      <label className="field">
                        <span>Category name</span>
                        <input
                          value={catForm.name}
                          onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))}
                          placeholder="e.g. Ramen Bowls"
                        />
                      </label>
                      <label className="field">
                        <span>Key (optional)</span>
                        <input
                          value={catForm.key}
                          onChange={(e) => setCatForm((f) => ({ ...f, key: e.target.value }))}
                          placeholder="ramen-bowls"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => void submitCategory()}
                    >
                      Add category
                    </button>
                  </div>
                )}
              </div>

              <label className="field">
                <span>Description (shown on menu)</span>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={dishForm.description}
                  onChange={(e) => setDishForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Ingredients, cooking style, portion notes…"
                />
              </label>

              <div className="grid2">
                <label className="field">
                  <span>Price (£, blank = Ask us)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={dishForm.pricePounds}
                    onChange={(e) => setDishForm((f) => ({ ...f, pricePounds: e.target.value }))}
                    placeholder="9.99"
                  />
                </label>
                <label className="field">
                  <span>Prep Station</span>
                  <select
                    value={dishForm.prepStation}
                    onChange={(e) =>
                      setDishForm((f) => ({ ...f, prepStation: e.target.value as PrepStation }))
                    }
                  >
                    {STATIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid2">
                <label className="field">
                  <span>Subgroup (optional)</span>
                  <input
                    list="admin-subgroups"
                    value={dishForm.subgroup}
                    onChange={(e) => setDishForm((f) => ({ ...f, subgroup: e.target.value }))}
                    placeholder="e.g. curries, stir"
                  />
                  <datalist id="admin-subgroups">
                    {existingSubgroups.map((sg) => (
                      <option key={sg} value={sg} />
                    ))}
                  </datalist>
                </label>
                <label className="field">
                  <span>Sort Order (optional)</span>
                  <input
                    type="number"
                    min="0"
                    max="9999"
                    value={dishForm.sortOrder}
                    onChange={(e) => setDishForm((f) => ({ ...f, sortOrder: e.target.value }))}
                    placeholder="Auto"
                  />
                </label>
                <label className="field">
                  <span>Portions Left (Auto-86, blank = unlimited)</span>
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    value={dishForm.stockRemaining}
                    onChange={(e) => setDishForm((f) => ({ ...f, stockRemaining: e.target.value }))}
                    placeholder="Unlimited"
                  />
                </label>
              </div>

              <div className="admin-subpanel">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold tracking-[0.12em] uppercase text-stone">
                    Dish Photo (URL, Drag &amp; Drop, or Upload)
                  </span>
                  {dishForm.imageUrl && (
                    <button
                      type="button"
                      className="mini"
                      onClick={() => setDishForm((f) => ({ ...f, imageUrl: '' }))}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  className="inp"
                  value={dishForm.imageUrl}
                  onChange={(e) => setDishForm((f) => ({ ...f, imageUrl: e.target.value }))}
                  placeholder="https://… or drop/upload a photo below"
                />
                <div
                  className={`admin-dropzone ${photoDragging ? 'is-drag' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setPhotoDragging(true);
                  }}
                  onDragLeave={() => setPhotoDragging(false)}
                  onDrop={(e) => void handlePhotoDrop(e)}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[12px] text-stone">
                      Drop an image here or browse from device
                    </span>
                    <label className="mini inline-flex items-center cursor-pointer">
                      <span>Upload Photo</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => void handlePhotoUpload(e)}
                      />
                    </label>
                  </div>
                  <div className="dish hov" style={{ maxWidth: 240 }}>
                    <ArtworkFrame
                      artKey={
                        dishForm.name
                          .toLowerCase()
                          .replace(/&/g, 'and')
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, '') || 'rice'
                      }
                      label={dishForm.name || 'Dish preview'}
                      imageUrl={dishForm.imageUrl.trim() || null}
                      isSpecial={dishForm.isSpecial}
                    />
                  </div>
                  <small className="text-[11px] text-stone">
                    Hover to test menu animation (framed in Shabankyo ceramic plate).
                  </small>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-[13px] font-semibold">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={dishForm.isAvailable}
                    onChange={(e) =>
                      setDishForm((f) => ({ ...f, isAvailable: e.target.checked }))
                    }
                  />
                  Available on menu
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={dishForm.isSpecial}
                    onChange={(e) => setDishForm((f) => ({ ...f, isSpecial: e.target.checked }))}
                  />
                  House Special
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[11px] font-bold tracking-[0.12em] uppercase text-stone">
                    Allergens (14 UK Declarable · {dishForm.allergens.length} selected)
                  </span>
                  {dishForm.allergens.length > 0 && (
                    <button
                      type="button"
                      className="mini"
                      onClick={() => setDishForm((f) => ({ ...f, allergens: [] }))}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="admin-allergens">
                  {ALL_ALLERGENS.map((al) => {
                    const active = dishForm.allergens.includes(al);
                    return (
                      <button
                        key={al}
                        type="button"
                        className={`admin-chip ${active ? 'active' : ''}`}
                        onClick={() =>
                          setDishForm((f) => ({
                            ...f,
                            allergens: active
                              ? f.allergens.filter((x) => x !== al)
                              : [...f.allergens, al],
                          }))
                        }
                      >
                        {al}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[11px] font-bold tracking-[0.12em] uppercase text-stone">
                    Modifiers &amp; Add-ons ({dishForm.modifierGroupIds.length} active)
                  </span>
                  <button
                    type="button"
                    className="mini"
                    onClick={() => setShowNewMod((v) => !v)}
                  >
                    {showNewMod ? 'Close' : '+ New Modifier Group'}
                  </button>
                </div>
                <div className="grid gap-1.5">
                  {menuData.modifierGroups.map((g) => {
                    const checked = dishForm.modifierGroupIds.includes(g.id);
                    return (
                      <label key={g.id} className={`admin-mod-card ${checked ? 'active' : ''}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setDishForm((f) => ({
                              ...f,
                              modifierGroupIds: on
                                ? [...f.modifierGroupIds, g.id]
                                : f.modifierGroupIds.filter((id) => id !== g.id),
                            }));
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <b className="text-[13px]">{g.name}</b>
                            {g.required && <span className="k-st">Required</span>}
                            {g.multiSelect && <span className="k-st">Multi</span>}
                          </div>
                          <small className="text-[11.5px] text-stone block truncate">
                            {g.options
                              .map((o) =>
                                o.priceMinor > 0
                                  ? `${o.label} (+${formatMoney(o.priceMinor)})`
                                  : o.label,
                              )
                              .join(' · ')}
                          </small>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {showNewMod && (
                  <div className="admin-subpanel mt-2">
                    <label className="field">
                      <span>Group name (e.g. Broth, Toppings, Portion)</span>
                      <input
                        value={modForm.name}
                        onChange={(e) => setModForm((f) => ({ ...f, name: e.target.value }))}
                        placeholder="Extra Toppings"
                      />
                    </label>
                    <div className="flex flex-wrap gap-4 text-[12.5px] font-semibold">
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={modForm.required}
                          onChange={(e) =>
                            setModForm((f) => ({ ...f, required: e.target.checked }))
                          }
                        />
                        Required choice
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={modForm.multiSelect}
                          onChange={(e) =>
                            setModForm((f) => ({ ...f, multiSelect: e.target.checked }))
                          }
                        />
                        Allow multiple selections
                      </label>
                    </div>
                    <div className="grid gap-2">
                      {modForm.options.map((opt, idx) => (
                        <div key={idx} className="grid grid-cols-[1fr_82px_auto_auto] gap-1.5 items-center">
                          <input
                            className="inp"
                            placeholder={`Option ${idx + 1} label`}
                            value={opt.label}
                            onChange={(e) =>
                              setModForm((f) => {
                                const next = [...f.options];
                                next[idx] = { ...next[idx]!, label: e.target.value };
                                return { ...f, options: next };
                              })
                            }
                          />
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            className="inp"
                            title="Extra price (£)"
                            value={opt.pricePounds}
                            onChange={(e) =>
                              setModForm((f) => {
                                const next = [...f.options];
                                next[idx] = { ...next[idx]!, pricePounds: e.target.value };
                                return { ...f, options: next };
                              })
                            }
                          />
                          <label className="text-[11px] flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={opt.isDefault}
                              onChange={(e) =>
                                setModForm((f) => {
                                  const next = [...f.options];
                                  next[idx] = { ...next[idx]!, isDefault: e.target.checked };
                                  return { ...f, options: next };
                                })
                              }
                            />
                            Def
                          </label>
                          {modForm.options.length > 1 && (
                            <button
                              type="button"
                              className="mini"
                              onClick={() =>
                                setModForm((f) => ({
                                  ...f,
                                  options: f.options.filter((_, i) => i !== idx),
                                }))
                              }
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="mini"
                        onClick={() =>
                          setModForm((f) => ({
                            ...f,
                            options: [...f.options, { label: '', pricePounds: '0', isDefault: false }],
                          }))
                        }
                      >
                        + Add option
                      </button>
                      <button
                        type="button"
                        className="btn sm ml-auto"
                        onClick={() => void submitModifierGroup()}
                      >
                        Create group
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <details className="admin-subpanel">
                <summary className="text-[12px] font-bold uppercase tracking-[0.1em] text-stone cursor-pointer">
                  Multi-language Dish Names (Optional)
                </summary>
                <div className="grid gap-2 pt-2">
                  <label className="field">
                    <span>Japanese (ja)</span>
                    <input
                      value={dishForm.transJa}
                      onChange={(e) => setDishForm((f) => ({ ...f, transJa: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>Chinese (zh)</span>
                    <input
                      value={dishForm.transZh}
                      onChange={(e) => setDishForm((f) => ({ ...f, transZh: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>Thai (th)</span>
                    <input
                      value={dishForm.transTh}
                      onChange={(e) => setDishForm((f) => ({ ...f, transTh: e.target.value }))}
                    />
                  </label>
                </div>
              </details>

              <div className="flex gap-2">
                <button type="submit" className="btn flex-1">
                  {editingDishId ? 'Save dish' : 'Add dish'}
                </button>
                {editingDishId && (
                  <button type="button" className="btn ghost" onClick={resetDishComposer}>
                    Cancel
                  </button>
                )}
              </div>
            </form>

            <div className="grid gap-5">
              <div className="panel">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <h2 className="h3">Menu &amp; 86 availability ({filteredDishes.length})</h2>
                  <div className="flex gap-2 flex-wrap">
                    <input
                      className="inp"
                      placeholder="Filter dishes…"
                      value={menuQ}
                      onChange={(e) => setMenuQ(e.target.value)}
                      style={{ width: 170 }}
                    />
                    <select
                      className="inp"
                      value={menuCatFilter}
                      onChange={(e) => setMenuCatFilter(e.target.value)}
                      style={{ width: 155 }}
                    >
                      <option value="all">All categories</option>
                      {menuData.categories.map((c) => (
                        <option key={c.id} value={c.key}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      className="inp"
                      aria-label="Filter prep station"
                      value={menuStationFilter}
                      onChange={(e) => setMenuStationFilter(e.target.value as 'all' | PrepStation)}
                      style={{ width: 120 }}
                    >
                      <option value="all">All stations</option>
                      {STATIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <select
                      className="inp"
                      aria-label="Filter availability"
                      value={menuAvailFilter}
                      onChange={(e) =>
                        setMenuAvailFilter(e.target.value as 'all' | 'available' | '86')
                      }
                      style={{ width: 120 }}
                    >
                      <option value="all">All status</option>
                      <option value="available">Available</option>
                      <option value="86">86&apos;d only</option>
                    </select>
                  </div>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="hist">
                    <thead>
                      <tr>
                        <th>Dish</th>
                        <th>Category</th>
                        <th>Station</th>
                        <th className="r">Price</th>
                        <th>Status (86)</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDishes.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <div className="flex items-start gap-2.5">
                              {item.imageUrl && (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={item.imageUrl}
                                  alt={item.name}
                                  className="admin-thumb"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <b>{item.name}</b>
                                  {item.isSpecial && <span className="k-st">SPECIAL</span>}
                                  {item.stockRemaining != null && (
                                    <span className="k-st">{item.stockRemaining} left</span>
                                  )}
                                </div>
                                {item.description && (
                                  <small className="text-[11.5px] text-stone block truncate max-w-[260px]">
                                    {item.description}
                                  </small>
                                )}
                                {(item.allergens.length > 0 || item.modifierGroupIds.length > 0) && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {item.modifierGroupIds.map((gid) => {
                                      const g = modifierGroupMap.get(gid);
                                      return g ? (
                                        <span key={gid} className="k-st">
                                          {g.name}
                                        </span>
                                      ) : null;
                                    })}
                                    {item.allergens.map((a) => (
                                      <span key={a} className="admin-tag-allergy">
                                        {a}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            <span>{item.categoryName}</span>
                            {item.subgroup && (
                              <small className="block text-[11px] text-stone">{item.subgroup}</small>
                            )}
                          </td>
                          <td>{item.prepStation}</td>
                          <td className="r">
                            {item.priceMinor == null ? 'Ask us' : formatMoney(item.priceMinor)}
                          </td>
                          <td>
                            <button
                              type="button"
                              data-testid={`toggle-86-${item.slug}`}
                              onClick={() => void toggle86(item)}
                              className={`pill ${item.isAvailable ? 'paid' : 'unpaid'}`}
                              style={{ cursor: 'pointer', background: 'var(--white)' }}
                            >
                              {item.isAvailable ? 'AVAILABLE' : "86'D"}
                            </button>
                          </td>
                          <td className="r" style={{ whiteSpace: 'nowrap' }}>
                            <button
                              type="button"
                              className="mini"
                              onClick={() => loadDishIntoComposer(item, false)}
                            >
                              Edit
                            </button>{' '}
                            <button
                              type="button"
                              className="mini"
                              onClick={() => loadDishIntoComposer(item, true)}
                              title="Duplicate dish into composer"
                            >
                              Copy
                            </button>{' '}
                            <button
                              type="button"
                              className="mini"
                              onClick={async () => {
                                try {
                                  await apiFetch(`/api/v1/admin/menu/items/${item.id}`, {
                                    method: 'DELETE',
                                  });
                                  if (editingDishId === item.id) {
                                    resetDishComposer();
                                  }
                                  flash(`Deleted "${item.name}"`);
                                  await loadTab('menu');
                                } catch (err) {
                                  fail(err);
                                }
                              }}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <details className="panel">
                <summary className="h3 cursor-pointer">
                  Categories ({menuData.categories.length}) &amp; Modifier Groups (
                  {menuData.modifierGroups.length})
                </summary>
                <div className="grid2 mt-4">
                  <div>
                    <h3 className="text-[12px] font-bold uppercase tracking-[0.1em] text-stone mb-2">
                      Menu Categories
                    </h3>
                    <div className="grid gap-1.5">
                      {menuData.categories.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-2 p-2 border border-line rounded-[4px] bg-canvas text-[13px]"
                        >
                          <span>
                            <b>{c.name}</b> <small className="text-stone">({c.key})</small>
                          </span>
                          <button
                            type="button"
                            className="mini"
                            onClick={async () => {
                              try {
                                await apiFetch(`/api/v1/admin/menu/categories/${c.id}`, {
                                  method: 'DELETE',
                                });
                                flash(`Deleted category "${c.name}"`);
                                await loadTab('menu');
                              } catch (err) {
                                fail(err);
                              }
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="text-[12px] font-bold uppercase tracking-[0.1em] text-stone mb-2">
                      Modifier Groups
                    </h3>
                    <div className="grid gap-1.5">
                      {menuData.modifierGroups.map((g) => (
                        <div
                          key={g.id}
                          className="flex items-center justify-between gap-2 p-2 border border-line rounded-[4px] bg-canvas text-[13px]"
                        >
                          <div className="min-w-0">
                            <b>{g.name}</b>{' '}
                            <small className="text-stone">({g.options.length} options)</small>
                          </div>
                          <button
                            type="button"
                            className="mini"
                            onClick={async () => {
                              try {
                                await apiFetch(`/api/v1/admin/menu/modifier-groups/${g.id}`, {
                                  method: 'DELETE',
                                });
                                flash(`Deleted modifier group "${g.name}"`);
                                await loadTab('menu');
                              } catch (err) {
                                fail(err);
                              }
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </details>
            </div>
          </div>
        )}

        {/* 2. Tables & Zones */}
        {tab === 'tables' && tablesData && (
          <div className="admin-split">
            <div className="grid gap-5">
              <form
                className="panel form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch('/api/v1/admin/zones', {
                      method: 'POST',
                      body: {
                        key: zoneForm.key,
                        name: zoneForm.name,
                        sortOrder: Number(zoneForm.sortOrder) || 10,
                      },
                    });
                    flash(`Created zone "${zoneForm.name}"`);
                    setZoneForm({ key: '', name: '', sortOrder: '10' });
                    await loadTab('tables');
                  } catch (err) {
                    fail(err);
                  }
                }}
              >
                <h2 className="h3">Add zone</h2>
                <label className="field">
                  <span>Key (lowercase)</span>
                  <input
                    required
                    value={zoneForm.key}
                    onChange={(e) => setZoneForm((f) => ({ ...f, key: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>Name</span>
                  <input
                    required
                    value={zoneForm.name}
                    onChange={(e) => setZoneForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </label>
                <button type="submit" className="btn">
                  Add zone
                </button>
              </form>

              <form
                className="panel form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch('/api/v1/admin/tables', {
                      method: 'POST',
                      body: {
                        tableNumber: Number(tableForm.tableNumber),
                        seats: Number(tableForm.seats),
                        zoneId: tableForm.zoneId,
                        isActive: true,
                      },
                    });
                    flash(`Added Table ${tableForm.tableNumber}`);
                    setTableForm((f) => ({ ...f, tableNumber: '' }));
                    await loadTab('tables');
                  } catch (err) {
                    fail(err);
                  }
                }}
              >
                <h2 className="h3">Add table</h2>
                <div className="grid2">
                  <label className="field">
                    <span>Number</span>
                    <input
                      type="number"
                      min="1"
                      required
                      value={tableForm.tableNumber}
                      onChange={(e) => setTableForm((f) => ({ ...f, tableNumber: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>Seats</span>
                    <input
                      type="number"
                      min="1"
                      required
                      value={tableForm.seats}
                      onChange={(e) => setTableForm((f) => ({ ...f, seats: e.target.value }))}
                    />
                  </label>
                </div>
                <label className="field">
                  <span>Zone</span>
                  <select
                    value={tableForm.zoneId}
                    onChange={(e) => setTableForm((f) => ({ ...f, zoneId: e.target.value }))}
                  >
                    {tablesData.zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="btn">
                  Add table
                </button>
              </form>
            </div>

            <div className="panel">
              <h2 className="h3">Tables ({tablesData.tables.length})</h2>
              <table className="hist">
                <thead>
                  <tr>
                    <th>Table</th>
                    <th>Zone</th>
                    <th>Seats</th>
                    <th>Status</th>
                    <th>Active</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {tablesData.tables.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <b>Table {t.tableNumber}</b>
                      </td>
                      <td>{t.zoneName}</td>
                      <td>{t.seats}</td>
                      <td>{t.status}</td>
                      <td>
                        <button
                          type="button"
                          className={`pill ${t.isActive ? 'paid' : 'unpaid'}`}
                          style={{ cursor: 'pointer', background: 'var(--white)' }}
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/v1/admin/tables/${t.id}`, {
                                method: 'PUT',
                                body: {
                                  tableNumber: t.tableNumber,
                                  seats: t.seats,
                                  zoneId: t.zoneId,
                                  posX: t.posX,
                                  posY: t.posY,
                                  isActive: !t.isActive,
                                },
                              });
                              flash(`Updated Table ${t.tableNumber}`);
                              await loadTab('tables');
                            } catch (err) {
                              fail(err);
                            }
                          }}
                        >
                          {t.isActive ? 'ACTIVE' : 'DISABLED'}
                        </button>
                      </td>
                      <td className="r" style={{ whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="mini"
                          onClick={async () => {
                            try {
                              const qr = await apiFetch(`/api/v1/admin/tables/${t.id}/qr-link`, {
                                schema: TableQrLinkResponseSchema,
                              });
                              const url = `${window.location.origin}${qr.path}`;
                              await navigator.clipboard.writeText(url);
                              flash(`Copied signed QR URL for Table ${qr.tableNumber}`);
                            } catch (err) {
                              fail(err);
                            }
                          }}
                        >
                          Copy QR Link
                        </button>{' '}
                        <button
                          type="button"
                          className="mini"
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/v1/admin/tables/${t.id}`, { method: 'DELETE' });
                              flash(`Deleted Table ${t.tableNumber}`);
                              await loadTab('tables');
                            } catch (err) {
                              fail(err);
                            }
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. Hours */}
        {tab === 'hours' && hoursData && (
          <div className="admin-split">
            <form
              className="panel form"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch('/api/v1/admin/special-days', {
                    method: 'POST',
                    body: specialForm,
                  });
                  flash(`Saved special day "${specialForm.label}"`);
                  setSpecialForm({
                    date: '',
                    label: '',
                    openTime: '12:00',
                    closeTime: '22:00',
                    isClosed: false,
                  });
                  await loadTab('hours');
                } catch (err) {
                  fail(err);
                }
              }}
            >
              <h2 className="h3">Special day override</h2>
              <label className="field">
                <span>Date</span>
                <input
                  type="date"
                  required
                  value={specialForm.date}
                  onChange={(e) => setSpecialForm((f) => ({ ...f, date: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Label</span>
                <input
                  required
                  value={specialForm.label}
                  onChange={(e) => setSpecialForm((f) => ({ ...f, label: e.target.value }))}
                  placeholder="Bank Holiday"
                />
              </label>
              <label className="flex items-center gap-2 text-[14px] font-semibold">
                <input
                  type="checkbox"
                  checked={specialForm.isClosed}
                  onChange={(e) => setSpecialForm((f) => ({ ...f, isClosed: e.target.checked }))}
                />
                Closed all day
              </label>
              {!specialForm.isClosed && (
                <div className="grid2">
                  <label className="field">
                    <span>Open</span>
                    <input
                      type="time"
                      value={specialForm.openTime}
                      onChange={(e) => setSpecialForm((f) => ({ ...f, openTime: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>Close</span>
                    <input
                      type="time"
                      value={specialForm.closeTime}
                      onChange={(e) => setSpecialForm((f) => ({ ...f, closeTime: e.target.value }))}
                    />
                  </label>
                </div>
              )}
              <button type="submit" className="btn">
                Save special day
              </button>
            </form>

            <div className="grid gap-5">
              <div className="panel">
                <h2 className="h3">Weekly opening hours</h2>
                <table className="hist">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Open</th>
                      <th>Close</th>
                      <th>Closed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hoursData.hours.map((h, idx) => (
                      <tr key={h.weekday}>
                        <td>
                          <b>{WEEKDAYS[h.weekday]}</b>
                        </td>
                        <td>
                          <input
                            className="inp"
                            type="time"
                            value={h.openTime}
                            onChange={(e) => {
                              const next = [...hoursData.hours];
                              next[idx] = { ...h, openTime: e.target.value };
                              setHoursData({ ...hoursData, hours: next });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            className="inp"
                            type="time"
                            value={h.closeTime}
                            onChange={(e) => {
                              const next = [...hoursData.hours];
                              next[idx] = { ...h, closeTime: e.target.value };
                              setHoursData({ ...hoursData, hours: next });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            checked={h.isClosed}
                            onChange={(e) => {
                              const next = [...hoursData.hours];
                              next[idx] = { ...h, isClosed: e.target.checked };
                              setHoursData({ ...hoursData, hours: next });
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button
                  type="button"
                  className="btn mt-4"
                  onClick={async () => {
                    try {
                      await apiFetch('/api/v1/admin/hours', {
                        method: 'PUT',
                        body: { hours: hoursData.hours },
                      });
                      flash('Updated weekly opening hours');
                      await loadTab('hours');
                    } catch (err) {
                      fail(err);
                    }
                  }}
                >
                  Save opening hours
                </button>
              </div>

              {hoursData.specialDays.length > 0 && (
                <div className="panel">
                  <h3 className="h3">Special days</h3>
                  <table className="hist">
                    <tbody>
                      {hoursData.specialDays.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <b>{s.date}</b>
                          </td>
                          <td>{s.label}</td>
                          <td>{s.isClosed ? 'Closed' : `${s.openTime} – ${s.closeTime}`}</td>
                          <td className="r">
                            <button
                              type="button"
                              className="mini"
                              onClick={async () => {
                                await apiFetch(`/api/v1/admin/special-days/${s.id}`, {
                                  method: 'DELETE',
                                });
                                await loadTab('hours');
                              }}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. Promos & Offers */}
        {tab === 'promos' && promosData && offersData && (
          <div className="grid gap-6">
            <div className="admin-split">
              <form className="panel form" onSubmit={(e) => void submitPromo(e)}>
                <h2 className="h3">Add promo code</h2>
                <label className="field">
                  <span>Code</span>
                  <input
                    required
                    value={promoForm.code}
                    onChange={(e) => setPromoForm((f) => ({ ...f, code: e.target.value }))}
                    autoCapitalize="characters"
                    placeholder="SUMMER20"
                  />
                </label>
                <div className="grid2">
                  <label className="field">
                    <span>Percent off (%)</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={promoForm.percentOff}
                      onChange={(e) => setPromoForm((f) => ({ ...f, percentOff: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>Or £ off</span>
                    <input
                      type="number"
                      min="0"
                      step="0.50"
                      value={promoForm.amountOffPounds}
                      onChange={(e) =>
                        setPromoForm((f) => ({ ...f, amountOffPounds: e.target.value }))
                      }
                    />
                  </label>
                </div>
                <label className="field">
                  <span>Description</span>
                  <input
                    value={promoForm.description}
                    onChange={(e) => setPromoForm((f) => ({ ...f, description: e.target.value }))}
                  />
                </label>
                <button type="submit" className="btn">
                  Create promo
                </button>
              </form>

              <div className="panel">
                <h2 className="h3">Promo codes ({promosData.promos.length})</h2>
                <table className="hist">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Discount</th>
                      <th>Description</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {promosData.promos.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <b>{p.code}</b>
                        </td>
                        <td>
                          {p.percentOff
                            ? `${p.percentOff}%`
                            : p.amountOffMinor
                              ? formatMoney(p.amountOffMinor)
                              : '—'}
                        </td>
                        <td>{p.description ?? '—'}</td>
                        <td>
                          <button
                            type="button"
                            className={`pill ${p.active ? 'paid' : 'unpaid'}`}
                            style={{ cursor: 'pointer', background: 'var(--white)' }}
                            onClick={async () => {
                              await apiFetch(`/api/v1/admin/promos/${p.id}`, {
                                method: 'PUT',
                                body: {
                                  code: p.code,
                                  description: p.description,
                                  percentOff: p.percentOff,
                                  amountOffMinor: p.amountOffMinor,
                                  minOrderMinor: p.minOrderMinor,
                                  active: !p.active,
                                },
                              });
                              await loadTab('promos');
                            }}
                          >
                            {p.active ? 'ACTIVE' : 'INACTIVE'}
                          </button>
                        </td>
                        <td className="r">
                          <button
                            type="button"
                            className="mini"
                            data-testid={`delete-promo-${p.code}`}
                            onClick={async () => {
                              await apiFetch(`/api/v1/admin/promos/${p.id}`, { method: 'DELETE' });
                              flash(`Deleted promo ${p.code}`);
                              await loadTab('promos');
                            }}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="admin-split">
              <form
                className="panel form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch('/api/v1/admin/offers', {
                      method: 'POST',
                      body: {
                        type: offerForm.type,
                        title: offerForm.title,
                        description: offerForm.description,
                        meta: offerForm.meta || null,
                        promoCode: offerForm.promoCode || null,
                        active: true,
                        sortOrder: offersData.offers.length + 1,
                      },
                    });
                    flash(`Added offer "${offerForm.title}"`);
                    setOfferForm({
                      type: 'PROMO',
                      title: '',
                      description: '',
                      meta: '',
                      promoCode: '',
                    });
                    await loadTab('promos');
                  } catch (err) {
                    fail(err);
                  }
                }}
              >
                <h2 className="h3">Add offer / event</h2>
                <label className="field">
                  <span>Type</span>
                  <select
                    value={offerForm.type}
                    onChange={(e) =>
                      setOfferForm((f) => ({ ...f, type: e.target.value as OfferType }))
                    }
                  >
                    <option value="FOOD">Food</option>
                    <option value="EVENT">Event</option>
                    <option value="PROMO">Promo</option>
                  </select>
                </label>
                <label className="field">
                  <span>Title</span>
                  <input
                    required
                    value={offerForm.title}
                    onChange={(e) => setOfferForm((f) => ({ ...f, title: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>Description</span>
                  <textarea
                    required
                    value={offerForm.description}
                    onChange={(e) => setOfferForm((f) => ({ ...f, description: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>Meta / Subtitle</span>
                  <input
                    value={offerForm.meta}
                    onChange={(e) => setOfferForm((f) => ({ ...f, meta: e.target.value }))}
                  />
                </label>
                <button type="submit" className="btn">
                  Create offer
                </button>
              </form>

              <div className="panel">
                <h2 className="h3">Offers &amp; events ({offersData.offers.length})</h2>
                <table className="hist">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {offersData.offers.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <b>{o.title}</b>
                        </td>
                        <td>{o.type}</td>
                        <td>
                          <span className={`pill ${o.active ? 'paid' : 'unpaid'}`}>
                            {o.active ? 'ACTIVE' : 'HIDDEN'}
                          </span>
                        </td>
                        <td className="r">
                          <button
                            type="button"
                            className="mini"
                            onClick={async () => {
                              await apiFetch(`/api/v1/admin/offers/${o.id}`, {
                                method: 'DELETE',
                              });
                              await loadTab('promos');
                            }}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 5. Staff */}
        {tab === 'staff' && staffData && (
          <div className="admin-split">
            <form
              className="panel form"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch('/api/v1/admin/staff', {
                    method: 'POST',
                    body: { ...staffForm, active: true },
                  });
                  flash(`Added staff "${staffForm.name}"`);
                  setStaffForm({ name: '', email: '', role: 'WAITER', password: '', pin: '' });
                  await loadTab('staff');
                } catch (err) {
                  fail(err);
                }
              }}
            >
              <h2 className="h3">Add staff member</h2>
              <label className="field">
                <span>Name</span>
                <input
                  required
                  value={staffForm.name}
                  onChange={(e) => setStaffForm((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Email</span>
                <input
                  type="email"
                  required
                  value={staffForm.email}
                  onChange={(e) => setStaffForm((f) => ({ ...f, email: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Role</span>
                <select
                  value={staffForm.role}
                  onChange={(e) =>
                    setStaffForm((f) => ({ ...f, role: e.target.value as StaffRole }))
                  }
                >
                  {(['WAITER', 'KITCHEN', 'CASHIER', 'MANAGER', 'OWNER'] as StaffRole[]).map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid2">
                <label className="field">
                  <span>Password</span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={staffForm.password}
                    onChange={(e) => setStaffForm((f) => ({ ...f, password: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>PIN (4–8 digits)</span>
                  <input
                    required
                    pattern="\d{4,8}"
                    value={staffForm.pin}
                    onChange={(e) => setStaffForm((f) => ({ ...f, pin: e.target.value }))}
                  />
                </label>
              </div>
              <button type="submit" className="btn">
                Create staff account
              </button>
            </form>

            <div className="panel">
              <h2 className="h3">Staff roster ({staffData.staff.length})</h2>
              <table className="hist">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {staffData.staff.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <b>{s.name}</b>
                      </td>
                      <td>{s.email}</td>
                      <td>{s.role}</td>
                      <td>
                        <span className={`pill ${s.active ? 'paid' : 'unpaid'}`}>
                          {s.active ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </td>
                      <td className="r" style={{ whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="mini"
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/v1/admin/staff/${s.id}/revoke-sessions`, {
                                method: 'POST',
                              });
                              flash(`Revoked active sessions for ${s.name}`);
                            } catch (err) {
                              fail(err);
                            }
                          }}
                        >
                          Revoke Sessions
                        </button>{' '}
                        <button
                          type="button"
                          className="mini"
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/v1/admin/staff/${s.id}`, {
                                method: 'PUT',
                                body: { active: !s.active },
                              });
                              flash(`${s.name} ${!s.active ? 'enabled' : 'disabled'}`);
                              await loadTab('staff');
                            } catch (err) {
                              fail(err);
                            }
                          }}
                        >
                          {s.active ? 'Disable' : 'Enable'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 6. Settings, Feature Flags, Hall Display Tokens & GDPR */}
        {tab === 'settings' && settingsData && (
          <div className="grid gap-6">
            <div className="panel">
              <h2 className="h3">Restaurant Settings &amp; Feature Flags</h2>
              <div className="grid2 mt-3" style={{ gap: 14 }}>
                <label className="field">
                  <span>Name</span>
                  <input
                    value={settingsData.name}
                    onChange={(e) => setSettingsData({ ...settingsData, name: e.target.value })}
                  />
                </label>
                <label className="field">
                  <span>Phone</span>
                  <input
                    value={settingsData.phone}
                    onChange={(e) => setSettingsData({ ...settingsData, phone: e.target.value })}
                  />
                </label>
                <label className="field">
                  <span>VAT No.</span>
                  <input
                    value={settingsData.vatNumber ?? ''}
                    onChange={(e) =>
                      setSettingsData({ ...settingsData, vatNumber: e.target.value || null })
                    }
                  />
                </label>
                <label className="field">
                  <span>Booking duration (min)</span>
                  <input
                    type="number"
                    value={settingsData.bookingMinutes}
                    onChange={(e) =>
                      setSettingsData({
                        ...settingsData,
                        bookingMinutes: Number(e.target.value) || 120,
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Display fade (min)</span>
                  <input
                    type="number"
                    value={settingsData.displayFadeMinutes}
                    onChange={(e) =>
                      setSettingsData({
                        ...settingsData,
                        displayFadeMinutes: Number(e.target.value) || 5,
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Data retention (days)</span>
                  <input
                    type="number"
                    value={settingsData.retentionDays}
                    onChange={(e) =>
                      setSettingsData({
                        ...settingsData,
                        retentionDays: Number(e.target.value) || 365,
                      })
                    }
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-5 mt-4 text-[14px] font-semibold">
                {(
                  [
                    ['requireTableCleaning', 'Require table cleaning after payment'],
                    ['autoAcceptOnlineOrders', 'Auto-accept online orders'],
                  ] as const
                ).map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settingsData[k]}
                      onChange={(e) =>
                        setSettingsData({ ...settingsData, [k]: e.target.checked })
                      }
                    />
                    {lbl}
                  </label>
                ))}
              </div>

              <div className="flex flex-wrap gap-5 mt-4 pt-4 border-t border-line text-[14px] font-semibold">
                {(
                  [
                    ['kds', 'KDS'],
                    ['hallScreen', 'Hall Display (/display)'],
                    ['onlineOrdering', 'Online Ordering'],
                    ['reservations', 'Reservations'],
                    ['stripe', 'Stripe Payments'],
                    ['threeHero', '3D Hero'],
                  ] as const
                ).map(([flag, lbl]) => (
                  <label key={flag} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settingsData.featureFlags[flag]}
                      onChange={(e) =>
                        setSettingsData({
                          ...settingsData,
                          featureFlags: {
                            ...settingsData.featureFlags,
                            [flag]: e.target.checked,
                          },
                        })
                      }
                    />
                    {lbl}
                  </label>
                ))}
              </div>

              <button
                type="button"
                className="btn mt-5"
                onClick={async () => {
                  try {
                    const updated = await apiFetch('/api/v1/admin/settings', {
                      method: 'PUT',
                      body: {
                        name: settingsData.name,
                        phone: settingsData.phone,
                        vatNumber: settingsData.vatNumber,
                        bookingMinutes: settingsData.bookingMinutes,
                        displayFadeMinutes: settingsData.displayFadeMinutes,
                        retentionDays: settingsData.retentionDays,
                        requireTableCleaning: settingsData.requireTableCleaning,
                        autoAcceptOnlineOrders: settingsData.autoAcceptOnlineOrders,
                        featureFlags: settingsData.featureFlags,
                      },
                      schema: AdminSettingsResponseSchema,
                    });
                    setSettingsData(updated);
                    flash('Saved settings and feature flags');
                  } catch (err) {
                    fail(err);
                  }
                }}
              >
                Save settings
              </button>
            </div>

            <div className="grid2" style={{ gap: 20, alignItems: 'start' }}>
              <div className="panel">
                <h3 className="h3">Hall Display Tokens (/display)</h3>
                <form
                  className="inline mt-3 mb-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const created = await apiFetch('/api/v1/display/tokens', {
                        method: 'POST',
                        body: { name: tokenName, purpose: 'HALL_DISPLAY' },
                        schema: CreateDeviceTokenResponseSchema,
                      });
                      setNewRawToken(created.rawToken);
                      setTokenName('');
                      await loadTab('settings');
                    } catch (err) {
                      fail(err);
                    }
                  }}
                >
                  <input
                    className="inp"
                    required
                    placeholder="Screen name (e.g. Bar TV)"
                    value={tokenName}
                    onChange={(e) => setTokenName(e.target.value)}
                  />
                  <button type="submit" className="btn dark sm">
                    Issue token
                  </button>
                </form>
                {newRawToken && (
                  <div className="p-3 mb-4 border border-ok bg-canvas rounded-[4px] text-[13px]">
                    <b>Copy token now (shown once):</b> <code>{newRawToken}</code>
                  </div>
                )}
                <table className="hist">
                  <tbody>
                    {tokensData.map((tk) => (
                      <tr key={tk.id}>
                        <td>
                          <b>{tk.name}</b>
                        </td>
                        <td>
                          <span className={`pill ${tk.active ? 'paid' : 'unpaid'}`}>
                            {tk.active ? 'ACTIVE' : 'REVOKED'}
                          </span>
                        </td>
                        <td className="r">
                          {tk.active && (
                            <button
                              type="button"
                              className="mini"
                              onClick={async () => {
                                await apiFetch(`/api/v1/display/tokens/${tk.id}`, {
                                  method: 'DELETE',
                                });
                                await loadTab('settings');
                              }}
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="panel form">
                <h3 className="h3">UK GDPR Customer Data</h3>
                <label className="field">
                  <span>Customer email</span>
                  <input
                    type="email"
                    value={gdprEmail}
                    onChange={(e) => setGdprEmail(e.target.value)}
                    placeholder="guest@example.com"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn ghost flex-1"
                    onClick={async () => {
                      try {
                        const data = await apiFetch(
                          `/api/v1/admin/gdpr/export?email=${encodeURIComponent(gdprEmail)}`,
                        );
                        setGdprExportJson(JSON.stringify(data, null, 2));
                        flash('Exported customer record');
                      } catch (err) {
                        fail(err);
                      }
                    }}
                  >
                    Export data
                  </button>
                  <button
                    type="button"
                    className="btn dark flex-1"
                    onClick={async () => {
                      try {
                        await apiFetch('/api/v1/admin/gdpr/delete', {
                          method: 'POST',
                          body: { email: gdprEmail },
                        });
                        setGdprExportJson(null);
                        flash(`Erased personal data for ${gdprEmail}`);
                      } catch (err) {
                        fail(err);
                      }
                    }}
                  >
                    Erase data
                  </button>
                </div>
                {gdprExportJson && (
                  <pre className="p-3 bg-canvas border border-line rounded-[4px] text-[11px] overflow-auto max-h-48">
                    {gdprExportJson}
                  </pre>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 7. Reports & CSV */}
        {tab === 'reports' && (
          <div className="panel" data-testid="admin-reports">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-3 flex-wrap">
                <h2 className="h3" style={{ marginBottom: 0 }}>
                  Sales Reports
                </h2>
                <div className="seg sm" style={{ width: 'auto' }}>
                  {(['daily', 'weekly'] as ReportPeriod[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={reportPeriod === p ? 'active' : ''}
                      onClick={() => {
                        setReportPeriod(p);
                        void loadTab('reports', p, reportDate).catch(fail);
                      }}
                    >
                      {p === 'daily' ? 'Daily' : 'Weekly'}
                    </button>
                  ))}
                </div>
                <input
                  className="inp"
                  type="date"
                  value={reportDate}
                  onChange={(e) => {
                    const next = e.target.value;
                    setReportDate(next);
                    void loadTab('reports', reportPeriod, next).catch(fail);
                  }}
                />
              </div>
              <button
                type="button"
                className="btn sm"
                data-testid="export-csv-btn"
                onClick={() => void downloadCsv()}
              >
                Export CSV
              </button>
            </div>

            {reportData && (
              <>
                <div className="stats">
                  <div className="stat">
                    <small>Paid Revenue ({reportData.period})</small>
                    <b>{formatMoney(reportData.revenueMinor, reportData.currencySymbol)}</b>
                  </div>
                  <div className="stat">
                    <small>VAT Included</small>
                    <b>{formatMoney(reportData.vatMinor, reportData.currencySymbol)}</b>
                  </div>
                  <div className="stat">
                    <small>Paid / Total Orders</small>
                    <b>
                      {reportData.paidOrdersCount} / {reportData.ordersCount}
                    </b>
                  </div>
                  <div className="stat">
                    <small>Average Order</small>
                    <b>{formatMoney(reportData.averageOrderMinor, reportData.currencySymbol)}</b>
                  </div>
                  <div className="stat">
                    <small>Cash</small>
                    <b>{formatMoney(reportData.cashMinor, reportData.currencySymbol)}</b>
                  </div>
                  <div className="stat">
                    <small>Card</small>
                    <b>{formatMoney(reportData.cardMinor, reportData.currencySymbol)}</b>
                  </div>
                  <div className="stat">
                    <small>Split</small>
                    <b>{formatMoney(reportData.splitMinor, reportData.currencySymbol)}</b>
                  </div>
                  <div className="stat">
                    <small>Seated Visits ({reportData.averageVisitDurationMin}m avg)</small>
                    <b>{reportData.visitsCount}</b>
                  </div>
                </div>

                <div className="grid2" style={{ gap: 24, alignItems: 'start' }}>
                  <div>
                    <h3 className="h3">Day breakdown</h3>
                    <table className="hist">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th className="r">Orders</th>
                          <th className="r">Revenue</th>
                          <th className="r">VAT</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reportData.days.map((d) => (
                          <tr key={d.date}>
                            <td>
                              <b>{d.date}</b>
                            </td>
                            <td className="r">{d.ordersCount}</td>
                            <td className="r">
                              {formatMoney(d.revenueMinor, reportData.currencySymbol)}
                            </td>
                            <td className="r">
                              {formatMoney(d.vatMinor, reportData.currencySymbol)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <h3 className="h3">Top dishes</h3>
                    <table className="hist">
                      <thead>
                        <tr>
                          <th>Dish</th>
                          <th className="r">Qty</th>
                          <th className="r">Sales</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reportData.topDishes.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="tk-empty">
                              No paid dish sales in this window.
                            </td>
                          </tr>
                        ) : (
                          reportData.topDishes.map((d) => (
                            <tr key={d.name}>
                              <td>
                                <b>{d.name}</b>
                              </td>
                              <td className="r">{d.qty}</td>
                              <td className="r">
                                {formatMoney(d.revenueMinor, reportData.currencySymbol)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* 8. Audit Log */}
        {tab === 'audit' && (
          <div className="panel" data-testid="admin-audit">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="h3" style={{ marginBottom: 0 }}>
                Audit Log {auditData ? `(${auditData.total})` : ''}
              </h2>
              <div className="flex gap-2">
                <input
                  className="inp"
                  placeholder="Filter by action…"
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value)}
                />
                <button
                  type="button"
                  className="btn dark sm"
                  onClick={() => void loadTab('audit', reportPeriod, reportDate, auditActionFilter)}
                >
                  Filter
                </button>
              </div>
            </div>
            {auditData && (
              <div style={{ overflowX: 'auto' }}>
                <table className="hist" data-testid="audit-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Action</th>
                      <th>Actor</th>
                      <th>Entity</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditData.logs.map((l) => (
                      <tr key={l.id}>
                        <td>
                          {new Date(l.createdAt).toLocaleString('en-GB', {
                            timeZone: 'Europe/London',
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td>
                          <b>{l.action}</b>
                        </td>
                        <td>{l.actorEmail ?? 'system'}</td>
                        <td>{l.entityType ?? '—'}</td>
                        <td style={{ fontSize: 12, color: 'var(--stone)' }}>
                          {JSON.stringify(l.details)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
