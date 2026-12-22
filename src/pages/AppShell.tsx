import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  ChevronRight,
  CloudOff,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Settings,
  Shield,
  Shirt,
  Store,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuth } from '../hooks/useAuth';
import { listShopItems, listBundles } from '../services/inventoryService';
import { listBookings, releaseExpiredSoftHoldsClient } from '../services/bookingService';
import { listAlterations, listLedgerEntries } from '../services/ledgerService';
import { listAuditLogs, listBillingSubmissions, listMemberships } from '../services/shopService';
import { listOfflineOps, type OfflineQueueItem } from '../lib/offlineQueue';
import { APP_TAB_LABELS, type AppTabId } from '../lib/routes';
import { DashboardHome } from './DashboardHome';
import type {
  Alteration,
  BillingSubmission,
  Booking,
  Bundle,
  CatalogItem,
  LedgerEntry,
  Membership,
  AuditLog,
} from '../types/contracts';

const InventoryView = lazy(() => import('./InventoryView').then((m) => ({ default: m.InventoryView })));
const BookingsView = lazy(() => import('./BookingsView').then((m) => ({ default: m.BookingsView })));
const LedgerView = lazy(() => import('./LedgerView').then((m) => ({ default: m.LedgerView })));
const SettingsBillingView = lazy(() =>
  import('./SettingsBillingView').then((m) => ({ default: m.SettingsBillingView }))
);
const PrintReceiptView = lazy(() =>
  import('./PrintReceiptView').then((m) => ({ default: m.PrintReceiptView }))
);
const OfflineQueueDrawer = lazy(() =>
  import('./OfflineQueueDrawer').then((m) => ({ default: m.OfflineQueueDrawer }))
);

interface AppShellProps {
  activeTab: AppTabId;
  onNavigate: (path: string) => void;
}

type DataSlice = 'core' | 'bundles' | 'alterations' | 'memberships' | 'ownerMeta';

function WorkspaceSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-8 w-64 bg-[#E8DFD2]/60 animate-pulse" />
      <div className="h-28 w-full bg-[#E8DFD2]/40 animate-pulse" />
      <div className="h-64 w-full bg-[#E8DFD2]/30 animate-pulse" />
    </div>
  );
}

const SLICE_REQUIREMENTS: Record<AppTabId, DataSlice[]> = {
  overview: ['core'],
  inventory: ['core', 'bundles'],
  bookings: ['core', 'bundles', 'alterations', 'memberships'],
  ledger: ['core'],
  settings: ['core', 'memberships', 'ownerMeta'],
};

export function AppShell({ activeTab, onNavigate }: AppShellProps) {
  const { user, shops, activeShop, activeRole, isSuperAdmin, setActiveShopId, refreshActiveShop, signOut } = useAuth();
  const [loadingSlices, setLoadingSlices] = useState<Record<string, boolean>>({});
  const [dataError, setDataError] = useState('');

  const [items, setItems] = useState<CatalogItem[]>([]);
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [alterations, setAlterations] = useState<Alteration[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [billingSubmissions, setBillingSubmissions] = useState<BillingSubmission[]>([]);
  const [printBooking, setPrintBooking] = useState<Booking | null>(null);
  const [offlineOps, setOfflineOps] = useState<OfflineQueueItem[]>([]);
  const [queueOpen, setQueueOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // Track loaded slices per shopId in a ref so we never trigger re-fetch loops
  const loadedShopRef = useRef<string | null>(null);
  const loadedSlicesRef = useRef<Set<DataSlice>>(new Set());
  const inFlightRef = useRef<Set<DataSlice>>(new Set());

  const activeShopId = activeShop?.id ?? null;
  const userUid = user?.uid ?? null;

  const goToTab = useCallback(
    (nextTab: AppTabId) => {
      setMoreOpen(false);
      onNavigate(`/app/${nextTab}`);
    },
    [onNavigate]
  );

  // Dismiss mobile More sheet on Escape
  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  const loadOfflineQueue = useCallback(async (shopId: string) => {
    try {
      const ops = await listOfflineOps(shopId);
      setOfflineOps(ops);
    } catch {
      // ignore IndexedDB errors
    }
  }, []);

  const ensureSlices = useCallback(
    async (shopId: string, role: string, needed: DataSlice[], force = false) => {
      const toFetch = needed.filter(
        (slice) => (force || !loadedSlicesRef.current.has(slice)) && !inFlightRef.current.has(slice)
      );
      if (toFetch.length === 0) return;

      for (const s of toFetch) inFlightRef.current.add(s);
      setLoadingSlices((prev) => {
        const next = { ...prev };
        for (const s of toFetch) next[s] = true;
        return next;
      });
      if (force) setDataError('');

      const canReadStaff = role === 'owner' || role === 'staff';
      const isOwner = role === 'owner';

      try {
        await Promise.all(
          toFetch.map(async (slice) => {
            if (slice === 'core') {
              const tasks: Promise<void>[] = [
                listShopItems(shopId, false).then((res) => {
                  if (loadedShopRef.current === shopId) setItems(res);
                }),
                loadOfflineQueue(shopId),
              ];
              if (canReadStaff) {
                tasks.push(
                  listBookings(shopId, false).then((res) => {
                    if (loadedShopRef.current === shopId) setBookings(res);
                  }),
                  listLedgerEntries(shopId).then((res) => {
                    if (loadedShopRef.current === shopId) setLedgerEntries(res);
                  })
                );
              } else {
                setBookings([]);
                setLedgerEntries([]);
              }
              await Promise.all(tasks);
            } else if (slice === 'bundles') {
              const res = await listBundles(shopId);
              if (loadedShopRef.current === shopId) setBundles(res);
            } else if (slice === 'alterations') {
              const res = await listAlterations(shopId).catch(() => [] as Alteration[]);
              if (loadedShopRef.current === shopId) setAlterations(res);
            } else if (slice === 'memberships') {
              const res = await listMemberships(shopId).catch(() => [] as Membership[]);
              if (loadedShopRef.current === shopId) setMemberships(res);
            } else if (slice === 'ownerMeta') {
              if (isOwner) {
                const [logs, subs] = await Promise.all([
                  listAuditLogs(shopId).catch(() => [] as AuditLog[]),
                  listBillingSubmissions(shopId).catch(() => [] as BillingSubmission[]),
                ]);
                if (loadedShopRef.current === shopId) {
                  setAuditLogs(logs);
                  setBillingSubmissions(subs);
                }
              } else {
                setAuditLogs([]);
                setBillingSubmissions([]);
              }
            }
            if (loadedShopRef.current === shopId) {
              loadedSlicesRef.current.add(slice);
            }
          })
        );
      } catch (err: unknown) {
        if (loadedShopRef.current === shopId) {
          setDataError(err instanceof Error ? err.message : 'Unable to load workspace data.');
        }
      } finally {
        for (const s of toFetch) inFlightRef.current.delete(s);
        setLoadingSlices((prev) => {
          const next = { ...prev };
          for (const s of toFetch) next[s] = false;
          return next;
        });
      }
    },
    [loadOfflineQueue]
  );

  // Reset cached slices only when switching to a different shopId (stable primitive dependency — no loop)
  useEffect(() => {
    if (!activeShopId || !activeRole) return;
    if (loadedShopRef.current !== activeShopId) {
      loadedShopRef.current = activeShopId;
      loadedSlicesRef.current = new Set();
      inFlightRef.current = new Set();
      setItems([]);
      setBundles([]);
      setBookings([]);
      setLedgerEntries([]);
      setAlterations([]);
      setMemberships([]);
      setAuditLogs([]);
      setBillingSubmissions([]);
      setDataError('');
    }
    void ensureSlices(activeShopId, activeRole, SLICE_REQUIREMENTS[activeTab]);
  }, [activeShopId, activeRole, activeTab, ensureSlices]);

  const refreshCurrentTab = useCallback(async () => {
    if (!activeShopId || !activeRole) return;
    const slices = SLICE_REQUIREMENTS[activeTab];
    await Promise.all([
      ensureSlices(activeShopId, activeRole, slices, true),
      activeTab === 'settings' ? refreshActiveShop() : Promise.resolve(),
    ]);
  }, [activeShopId, activeRole, activeTab, ensureSlices, refreshActiveShop]);

  const handleOfflineQueued = useCallback(async () => {
    if (!activeShopId) return;
    await loadOfflineQueue(activeShopId);
  }, [activeShopId, loadOfflineQueue]);

  if (!activeShop || !activeRole || !user || !userUid) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-6">
        <div className="max-w-md w-full border border-[#DED4C5] bg-[#FFFFFF] p-8 text-center space-y-4">
          <BrandLogo />
          <h1 className="font-display text-2xl font-semibold text-[#211D19]">No active boutique yet</h1>
          <p className="text-sm text-[#6E6357]">
            Create your first boutique workspace or open an invited Shop ID to begin.
          </p>
          <div className="space-y-2.5">
            <button
              onClick={() => onNavigate('/shops')}
              className="w-full py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer"
            >
              Open My boutiques
            </button>
            <button
              onClick={() => onNavigate('/onboarding')}
              className="w-full py-2.5 text-sm font-medium border border-[#DED4C5] text-[#211D19] hover:bg-[#F3EDE3] cursor-pointer"
            >
              Start onboarding wizard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (printBooking) {
    return (
      <Suspense fallback={<div className="p-8"><WorkspaceSkeleton /></div>}>
        <PrintReceiptView
          shop={activeShop}
          booking={printBooking}
          ledgerEntries={ledgerEntries}
          onClose={() => setPrintBooking(null)}
        />
      </Suspense>
    );
  }

  const desktopNavItems: Array<{ id: AppTabId; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'inventory', label: 'Inventory', icon: Shirt },
    { id: 'bookings', label: 'Bookings', icon: Calendar },
    { id: 'ledger', label: 'Ledger', icon: BookOpen },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const mobilePrimaryItems = desktopNavItems.slice(0, 4);

  const isTabLoading = SLICE_REQUIREMENTS[activeTab].some(
    (s) => !loadedSlicesRef.current.has(s) && loadingSlices[s] !== false
  );

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#211D19] flex">
      {/* Desktop Reception Sidebar */}
      <aside className="hidden lg:flex lg:w-64 shrink-0 flex-col border-r border-[#DED4C5] bg-[#F3EDE3]/60 sticky top-0 h-screen no-print">
        <div className="h-16 px-6 flex items-center border-b border-[#DED4C5]">
          <button onClick={() => onNavigate('/')} className="cursor-pointer whitespace-nowrap">
            <BrandLogo className="text-xl" />
          </button>
        </div>

        <div className="px-4 py-4 border-b border-[#DED4C5]">
          <label className="block text-[11px] text-[#6E6357] mb-1" htmlFor="sidebar-shop-switch">
            Active boutique
          </label>
          <select
            id="sidebar-shop-switch"
            value={activeShop.id}
            onChange={(e) => {
              setActiveShopId(e.target.value);
              onNavigate('/app/overview');
            }}
            className="w-full px-2.5 py-2 text-xs font-medium bg-[#FFFFFF] border border-[#DED4C5]"
          >
            {shops.map((s) => (
              <option key={s.shop.id} value={s.shop.id}>
                {s.shop.name} ({s.role})
              </option>
            ))}
          </select>
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
            <button
              onClick={() => onNavigate('/shops')}
              className="text-[#3E362E] hover:text-[#211D19] hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              All boutiques
            </button>
            <button
              onClick={() => onNavigate('/onboarding')}
              className="inline-flex items-center gap-1 text-[#8C6D38] hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              New / join
            </button>
          </div>
        </div>

        <nav aria-label="Workspace" className="flex-1 p-3 space-y-1">
          {desktopNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => goToTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#211D19] text-[#FAF7F2]'
                    : 'text-[#3E362E] hover:bg-[#E8DFD2]/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
          {isSuperAdmin && (
            <button
              onClick={() => onNavigate('/superadmin')}
              className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-[#8C6D38] hover:bg-[#E8DFD2]/60 cursor-pointer whitespace-nowrap"
            >
              <Shield className="w-4 h-4 shrink-0" />
              SuperAdmin
            </button>
          )}
        </nav>

        <div className="p-4 border-t border-[#DED4C5] space-y-2.5 text-xs">
          <button
            onClick={() => setQueueOpen(true)}
            className="w-full flex items-center justify-between px-3 py-2 border border-[#DED4C5] bg-[#FFFFFF] hover:bg-[#FAF7F2] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-[#3E362E]">
              <CloudOff className="w-3.5 h-3.5" />
              Offline queue
            </span>
            <span className="font-mono tabular-nums text-[#211D19]">{offlineOps.length}</span>
          </button>
          <button
            onClick={() => onNavigate(`/s/${activeShop.slug}`)}
            className="w-full flex items-center justify-between px-3 py-2 text-[#3E362E] hover:text-[#211D19] cursor-pointer"
          >
            <span>Public gallery</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <div className="pt-2 border-t border-[#DED4C5] flex items-center justify-between gap-2">
            <span className="truncate text-[#6E6357]">{user.email}</span>
            <button
              onClick={() => void signOut().then(() => onNavigate('/'))}
              className="text-[#3E362E] hover:text-[#8F2D24] cursor-pointer shrink-0"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Top Bar with Interactive Breadcrumbs */}
        <header className="h-14 lg:h-16 px-4 sm:px-8 border-b border-[#DED4C5] bg-[#FAF7F2] flex items-center justify-between gap-4 no-print sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => goToTab('overview')}
              className="lg:hidden font-display text-lg font-semibold text-[#211D19] whitespace-nowrap cursor-pointer shrink-0"
            >
              BridalVault
            </button>
            <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-xs text-[#6E6357] min-w-0">
              <button
                type="button"
                onClick={() => onNavigate('/shops')}
                className="hover:text-[#211D19] hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
              >
                My boutiques
              </button>
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#B59153]" aria-hidden="true" />
              <button
                type="button"
                onClick={() => goToTab('overview')}
                className="hover:text-[#211D19] hover:underline underline-offset-4 cursor-pointer truncate max-w-[180px]"
              >
                {activeShop.name}
              </button>
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#B59153]" aria-hidden="true" />
              <span className="text-[#211D19] font-medium whitespace-nowrap shrink-0">
                {APP_TAB_LABELS[activeTab]}
              </span>
              <span aria-hidden="true" className="hidden md:inline text-[#DED4C5] mx-1">·</span>
              <span className="hidden md:inline capitalize whitespace-nowrap shrink-0">{activeRole}</span>
            </nav>
            <span className="sm:hidden text-xs text-[#6E6357] truncate">
              {APP_TAB_LABELS[activeTab]}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              onClick={() => onNavigate(`/s/${activeShop.slug}`)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#DED4C5] bg-[#FFFFFF] hover:bg-[#F3EDE3] cursor-pointer whitespace-nowrap"
            >
              /s/{activeShop.slug}
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-6 pb-24 lg:pb-12 max-w-[1280px] w-full mx-auto">
          {dataError && (
            <div className="mb-4 p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24] flex items-center justify-between gap-3">
              <span>{dataError}</span>
              <button
                onClick={() => void refreshCurrentTab()}
                className="underline underline-offset-4 whitespace-nowrap cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {isTabLoading ? (
            <WorkspaceSkeleton />
          ) : (
            <Suspense fallback={<WorkspaceSkeleton />}>
              {activeTab === 'overview' && (
                <DashboardHome
                  shop={activeShop}
                  role={activeRole}
                  items={items}
                  bookings={bookings}
                  ledgerEntries={ledgerEntries}
                  onNavigateTab={(t) => goToTab(t as AppTabId)}
                  onOpenPrint={setPrintBooking}
                  onReleaseExpiredHolds={async () => {
                    await releaseExpiredSoftHoldsClient(activeShop.id, bookings, user.uid, activeRole);
                    await refreshCurrentTab();
                  }}
                />
              )}
              {activeTab === 'inventory' && (
                <InventoryView
                  shop={activeShop}
                  actorUid={user.uid}
                  role={activeRole}
                  items={items}
                  bundles={bundles}
                  onRefresh={refreshCurrentTab}
                />
              )}
              {activeTab === 'bookings' && (
                <BookingsView
                  shop={activeShop}
                  actorUid={user.uid}
                  role={activeRole}
                  items={items}
                  bundles={bundles}
                  bookings={bookings}
                  ledgerEntries={ledgerEntries}
                  alterations={alterations}
                  memberships={memberships}
                  onRefresh={refreshCurrentTab}
                  onOpenPrint={setPrintBooking}
                  onOfflineQueued={handleOfflineQueued}
                />
              )}
              {activeTab === 'ledger' && (
                <LedgerView
                  shop={activeShop}
                  actorUid={user.uid}
                  role={activeRole}
                  items={items}
                  bookings={bookings}
                  ledgerEntries={ledgerEntries}
                  onRefresh={refreshCurrentTab}
                />
              )}
              {activeTab === 'settings' && (
                <SettingsBillingView
                  shop={activeShop}
                  actorUid={user.uid}
                  role={activeRole}
                  items={items}
                  bookings={bookings}
                  ledgerEntries={ledgerEntries}
                  memberships={memberships}
                  auditLogs={auditLogs}
                  billingSubmissions={billingSubmissions}
                  onRefresh={refreshCurrentTab}
                  onNavigate={onNavigate}
                />
              )}
            </Suspense>
          )}
        </main>
      </div>

      {/* Mobile PWA Bottom Tab Bar (4 primary tabs + More sheet — well under 15% mobile height cap) */}
      <nav
        aria-label="Mobile workspace"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-[#FAF7F2] border-t border-[#DED4C5] grid grid-cols-5 no-print"
      >
        {mobilePrimaryItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => goToTab(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium cursor-pointer ${
                active ? 'text-[#211D19]' : 'text-[#6E6357]'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-[#8C6D38]' : ''}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
          aria-controls="mobile-more-sheet"
          className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium cursor-pointer ${
            moreOpen || activeTab === 'settings' ? 'text-[#211D19]' : 'text-[#6E6357]'
          }`}
        >
          <Menu className={`w-4 h-4 ${moreOpen || activeTab === 'settings' ? 'text-[#8C6D38]' : ''}`} />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile More Menu Bottom Sheet */}
      {moreOpen && (
        <div className="lg:hidden fixed inset-0 z-40 no-print" role="dialog" aria-modal="true" aria-label="More boutique actions">
          <div
            className="absolute inset-0 bg-[#211D19]/35"
            onClick={() => setMoreOpen(false)}
          />
          <div
            id="mobile-more-sheet"
            className="absolute inset-x-0 bottom-0 bg-[#FAF7F2] border-t border-[#DED4C5] max-h-[82vh] overflow-y-auto"
          >
            <div className="px-5 py-4 border-b border-[#DED4C5] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#211D19] truncate">{activeShop.name}</p>
                <p className="text-xs text-[#6E6357] truncate">
                  <span className="capitalize">{activeRole}</span>
                  <span aria-hidden="true"> · </span>
                  {user.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="p-2 text-[#6E6357] hover:text-[#211D19] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-2 divide-y divide-[#E8DFD2]">
              <button
                type="button"
                onClick={() => goToTab('settings')}
                className={`w-full flex items-center gap-3 px-4 py-3.5 text-sm text-left cursor-pointer ${
                  activeTab === 'settings' ? 'bg-[#F3EDE3] font-medium text-[#211D19]' : 'text-[#3E362E]'
                }`}
              >
                <Settings className="w-4 h-4 shrink-0" />
                Settings &amp; billing
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onNavigate('/shops');
                }}
                className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-[#3E362E] text-left cursor-pointer"
              >
                <Store className="w-4 h-4 shrink-0" />
                Switch / all boutiques
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onNavigate('/onboarding');
                }}
                className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-[#3E362E] text-left cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                New or join boutique
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onNavigate(`/s/${activeShop.slug}`);
                }}
                className="w-full flex items-center justify-between px-4 py-3.5 text-sm text-[#3E362E] text-left cursor-pointer"
              >
                <span className="inline-flex items-center gap-3">
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  Public gallery
                </span>
                <span className="font-mono text-xs text-[#6E6357]">/s/{activeShop.slug}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setQueueOpen(true);
                }}
                className="w-full flex items-center justify-between px-4 py-3.5 text-sm text-[#3E362E] text-left cursor-pointer"
              >
                <span className="inline-flex items-center gap-3">
                  <CloudOff className="w-4 h-4 shrink-0" />
                  Offline queue
                </span>
                <span className="font-mono text-xs tabular-nums text-[#211D19]">{offlineOps.length}</span>
              </button>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onNavigate('/superadmin');
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-[#8C6D38] text-left cursor-pointer"
                >
                  <Shield className="w-4 h-4 shrink-0" />
                  SuperAdmin console
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  void signOut().then(() => onNavigate('/'));
                }}
                className="w-full flex items-center gap-3 px-4 py-3.5 text-sm text-[#8F2D24] text-left cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {queueOpen && (
        <Suspense fallback={null}>
          <OfflineQueueDrawer
            open={queueOpen}
            shopId={activeShop.id}
            actorUid={user.uid}
            role={activeRole}
            ops={offlineOps}
            onClose={() => setQueueOpen(false)}
            onChanged={refreshCurrentTab}
          />
        </Suspense>
      )}
    </div>
  );
}
