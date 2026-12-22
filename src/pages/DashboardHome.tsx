import { AlertTriangle, ArrowRight, Clock } from 'lucide-react';
import type { Booking, CatalogItem, LedgerEntry, Role, Shop } from '../types/contracts';
import { formatMoney, humanizeLabel, todayInTimezone } from '../lib/format';
import { computeDepositBalance } from '../services/ledgerService';

interface DashboardHomeProps {
  shop: Shop;
  role: Role;
  items: CatalogItem[];
  bookings: Booking[];
  ledgerEntries: LedgerEntry[];
  onReleaseExpiredHolds: () => Promise<void>;
  onNavigateTab: (tab: string) => void;
  onOpenPrint: (booking: Booking) => void;
}

export function DashboardHome({
  shop,
  role,
  items,
  bookings,
  ledgerEntries,
  onReleaseExpiredHolds,
  onNavigateTab,
  onOpenPrint,
}: DashboardHomeProps) {
  const today = todayInTimezone(shop.timezone);
  const nowIso = new Date().toISOString();

  const activeItemsCount = items.filter((i) => i.state !== 'retired').length;
  const quotaPct = Math.round((activeItemsCount / Math.max(1, shop.quotas.maxActiveItems)) * 100);
  const showItemQuotaWarn = quotaPct >= 80;

  const expiredHolds = bookings.filter(
    (b) => b.status === 'soft_hold' && b.softHoldExpiresAt && b.softHoldExpiresAt <= nowIso
  );
  const upcomingBookings = bookings
    .filter((b) => ['reserved', 'out', 'soft_hold', 'pending_request'].includes(b.status) && b.endDate >= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(0, 8);

  const ledgerSummary = computeDepositBalance(ledgerEntries);
  const pendingVerifications = ledgerEntries.filter((e) => e.verificationStatus === 'pending_verification').length;
  const outCount = bookings.filter((b) => b.status === 'out').length;
  const cleaningOrAltCount = items.filter((i) => i.state === 'cleaning' || i.state === 'alterations').length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#DED4C5] pb-6">
        <div>
          <p className="text-xs text-[#8C6D38] font-medium">
            {shop.city || shop.country} · {shop.timezone} · {today}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#211D19] mt-1">
            {shop.name} reception desk
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {expiredHolds.length > 0 && (role === 'owner' || role === 'staff') && (
            <button
              onClick={() => void onReleaseExpiredHolds()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#8C6D38] text-[#8C6D38] bg-[#FFFFFF] hover:bg-[#F3EDE3] cursor-pointer whitespace-nowrap"
            >
              <Clock className="w-3.5 h-3.5" />
              Release {expiredHolds.length} expired hold{expiredHolds.length > 1 ? 's' : ''}
            </button>
          )}
          <button
            onClick={() => onNavigateTab('bookings')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer whitespace-nowrap"
          >
            New booking
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quota Warning */}
      {showItemQuotaWarn && (
        <div className="p-4 border border-[#8C6D38]/40 bg-[#FBF6EC] flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-[#8C6D38] shrink-0 mt-0.5" />
          <div className="text-xs text-[#3E362E] leading-relaxed">
            <strong className="text-[#211D19]">Inventory quota warning:</strong>{' '}
            {activeItemsCount} of {shop.quotas.maxActiveItems} active items used ({quotaPct}%). Retire unused stock or submit a billing upgrade proof before adding more garments.
          </div>
        </div>
      )}

      {/* Grounded Persisted Totals Strip (Zero Fabricated Metrics) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-b border-[#DED4C5] divide-y sm:divide-y-0 sm:divide-x divide-[#DED4C5]">
        <div className="py-5 px-4 first:pl-0">
          <p className="text-xs text-[#6E6357]">Active catalog items</p>
          <p className="mt-1 font-mono text-2xl font-medium text-[#211D19] tabular-nums">
            {activeItemsCount}
            <span className="text-xs text-[#6E6357] ml-1.5">/ {shop.quotas.maxActiveItems}</span>
          </p>
          <p className="mt-1 text-xs text-[#6E6357]">{cleaningOrAltCount} in cleaning / alterations</p>
        </div>
        <div className="py-5 px-4">
          <p className="text-xs text-[#6E6357]">Currently checked out</p>
          <p className="mt-1 font-mono text-2xl font-medium text-[#211D19] tabular-nums">{outCount}</p>
          <p className="mt-1 text-xs text-[#6E6357]">{expiredHolds.length} expired soft hold{expiredHolds.length === 1 ? '' : 's'}</p>
        </div>
        <div className="py-5 px-4">
          <p className="text-xs text-[#6E6357]">Verified rental ledger</p>
          <p className="mt-1 font-mono text-2xl font-medium text-[#211D19] tabular-nums">
            {formatMoney(ledgerSummary.verifiedRentalMinor, shop.currency)}
          </p>
          <p className="mt-1 text-xs text-[#6E6357]">{pendingVerifications} pending verification</p>
        </div>
        <div className="py-5 px-4">
          <p className="text-xs text-[#6E6357]">Caution deposits held</p>
          <p className="mt-1 font-mono text-2xl font-medium text-[#211D19] tabular-nums">
            {formatMoney(Math.max(0, ledgerSummary.availableDepositMinor), shop.currency)}
          </p>
          <p className="mt-1 text-xs text-[#6E6357]">Separate from rental revenue</p>
        </div>
      </div>

      {/* Upcoming Schedule Table */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold text-[#211D19]">Upcoming pickups, fittings &amp; active rentals</h2>
          <button
            onClick={() => onNavigateTab('bookings')}
            className="text-xs font-medium text-[#8C6D38] hover:underline underline-offset-4 cursor-pointer"
          >
            View all bookings
          </button>
        </div>

        <div className="border border-[#DED4C5] bg-[#FFFFFF] overflow-x-auto">
          {upcomingBookings.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-[#3E362E]">No upcoming bookings recorded yet.</p>
              <p className="text-xs text-[#6E6357] mt-1">
                Create an inventory item and schedule your first fitting or rental from the Bookings tab.
              </p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DED4C5] bg-[#F3EDE3]/60 text-xs text-[#6E6357]">
                  <th className="py-2.5 px-4 font-medium">Reference</th>
                  <th className="py-2.5 px-4 font-medium">Client</th>
                  <th className="py-2.5 px-4 font-medium">Dates ({shop.timezone})</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8DFD2]">
                {upcomingBookings.map((bk) => (
                  <tr key={bk.id} className="hover:bg-[#FAF7F2]">
                    <td className="py-3 px-4 font-mono text-xs text-[#211D19] whitespace-nowrap">{bk.bookingCode}</td>
                    <td className="py-3 px-4 font-medium text-[#211D19] whitespace-nowrap">{bk.customerName}</td>
                    <td className="py-3 px-4 font-mono text-xs text-[#3E362E] tabular-nums whitespace-nowrap">
                      {bk.startDate} → {bk.endDate}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#6E6357] whitespace-nowrap">{humanizeLabel(bk.kind)}</td>
                    <td className="py-3 px-4 text-xs text-[#211D19] whitespace-nowrap">{humanizeLabel(bk.status)}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => onOpenPrint(bk)}
                        className="text-xs font-medium text-[#8C6D38] hover:underline underline-offset-4 cursor-pointer"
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
  );
}
