import { useEffect, useState, type FormEvent } from 'react';
import { CalendarPlus, Camera, Mail, MessageSquare, Printer, Scissors, ShieldAlert } from 'lucide-react';
import {
  confirmBookingTransaction,
  createBookingWithConflictCheck,
  findBufferConflicts,
  releaseExpiredSoftHoldsClient,
  updateBookingCalendarSync,
  updateBookingStatus,
} from '../services/bookingService';
import {
  buildBookingEmailDraft,
  buildCalendarEventPreview,
  deleteCalendarEvent,
  sendGmailMessage,
  upsertCalendarEvent,
  WorkspaceAuthError,
} from '../services/googleWorkspaceService';
import { connectGoogleWorkspace, isWorkspaceConnected, subscribeWorkspaceAuth } from '../lib/googleWorkspaceAuth';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { createAlteration, updateAlteration } from '../services/ledgerService';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { enqueueOfflineOp } from '../lib/offlineQueue';
import { buildWhatsAppHandoverSummary, buildWhatsAppHref } from '../lib/whatsapp';
import { formatMoney, humanizeLabel, todayInTimezone } from '../lib/format';
import { InspectionModal } from './InspectionModal';
import type {
  Alteration,
  Booking,
  BookingLineItem,
  BookingStatus,
  Bundle,
  CatalogItem,
  FulfillmentMode,
  LedgerEntry,
  Membership,
  Role,
  Shop,
} from '../types/contracts';

interface BookingsViewProps {
  shop: Shop;
  actorUid: string;
  role: Role;
  items: CatalogItem[];
  bundles: Bundle[];
  bookings: Booking[];
  ledgerEntries: LedgerEntry[];
  alterations: Alteration[];
  memberships: Membership[];
  onRefresh: () => Promise<void>;
  onOpenPrint: (booking: Booking) => void;
  onOfflineQueued: () => Promise<void>;
}

const BOOKING_STATUSES: BookingStatus[] = [
  'pending_request',
  'soft_hold',
  'reserved',
  'out',
  'cleaning',
  'alterations',
  'damaged',
  'returned',
  'rescheduled',
  'cancelled',
  'no_show',
];

export function BookingsView({
  shop,
  actorUid,
  role,
  items,
  bundles,
  bookings,
  ledgerEntries,
  alterations,
  memberships,
  onRefresh,
  onOpenPrint,
  onOfflineQueued,
}: BookingsViewProps) {
  const isOnline = useOnlineStatus();
  const [subTab, setSubTab] = useState<'list' | 'new' | 'alterations'>('list');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [gmailModal, setGmailModal] = useState<{
    booking: Booking;
    to: string;
    subject: string;
    bodyText: string;
  } | null>(null);
  const [calendarModal, setCalendarModal] = useState<Booking | null>(null);
  const [wsBusy, setWsBusy] = useState(false);
  const [wsError, setWsError] = useState('');
  const [wsConnected, setWsConnected] = useState(() => isWorkspaceConnected());

  useEffect(() => {
    setWsConnected(isWorkspaceConnected());
    return subscribeWorkspaceAuth(setWsConnected);
  }, []);

  // New booking form
  const today = todayInTimezone(shop.timezone);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [kind, setKind] = useState<'rental' | 'fitting'>('rental');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [fulfillmentMode, setFulfillmentMode] = useState<FulfillmentMode>(shop.fulfillmentModes[0] || 'pickup');
  const [initialStatus, setInitialStatus] = useState<BookingStatus>('reserved');
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [selectedBundleIds, setSelectedBundleIds] = useState<string[]>([]);
  const [ownerOverride, setOwnerOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [consentChecked, setConsentChecked] = useState(true);

  // Inspection / WhatsApp modals
  const [inspectTarget, setInspectTarget] = useState<Booking | null>(null);
  const [waPreview, setWaPreview] = useState<{ booking: Booking; text: string } | null>(null);
  const [partialTarget, setPartialTarget] = useState<Booking | null>(null);

  // Alterations form
  const [altBookingId, setAltBookingId] = useState('');
  const [altItemId, setAltItemId] = useState('');
  const [altTailorUid, setAltTailorUid] = useState('');
  const [altMeasurements, setAltMeasurements] = useState('');
  const [altReversible, setAltReversible] = useState(true);
  const [altBefore, setAltBefore] = useState('');
  const [altAfter, setAltAfter] = useState('');

  const canManage = role === 'owner' || role === 'staff';
  const tailors = memberships.filter((m) => m.status === 'active' && (m.role === 'tailor' || m.role === 'owner' || m.role === 'staff'));

  const conflictPreview = findBufferConflicts({
    existingBookings: bookings,
    startDate,
    endDate,
    bufferDaysBefore: shop.bufferDaysBefore,
    bufferDaysAfter: shop.bufferDaysAfter,
    itemIds: selectedItemIds,
  });

  async function handleCreateBooking(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (endDate < startDate) {
      setError('End date cannot be earlier than start date.');
      return;
    }
    const lineItems: BookingLineItem[] = [];
    for (const id of selectedItemIds) {
      const it = items.find((x) => x.id === id);
      if (!it) continue;
      lineItems.push({
        itemId: it.id,
        sku: it.sku,
        name: it.name,
        quantity: 1,
        unitRentalMinor: it.rentalPriceMinor,
        unitDepositMinor: it.depositMinor,
        returnState: 'pending',
        imageUrl: it.photoUrls[0],
      });
    }
    for (const bid of selectedBundleIds) {
      const bd = bundles.find((x) => x.id === bid);
      if (!bd) continue;
      lineItems.push({
        bundleId: bd.id,
        sku: bd.sku,
        name: bd.name,
        quantity: 1,
        unitRentalMinor: bd.rentalPriceMinor,
        unitDepositMinor: bd.depositMinor,
        returnState: 'pending',
        imageUrl: bd.photoUrls[0],
      });
    }
    if (lineItems.length === 0) {
      setError('Select at least one garment or bundle.');
      return;
    }

    setBusy(true);
    try {
      const bk = await createBookingWithConflictCheck({
        shop,
        actorUid,
        actorRole: role,
        customerName,
        customerPhone,
        customerEmail,
        kind,
        startDate,
        endDate,
        status: initialStatus,
        fulfillmentMode,
        lineItems,
        ownerOverride,
        overrideReason,
        consentChecked,
        existingBookings: bookings,
      });
      setNotice(`Booking ${bk.bookingCode} saved (${humanizeLabel(bk.status)}).`);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
      setSelectedItemIds([]);
      setSelectedBundleIds([]);
      setOwnerOverride(false);
      setOverrideReason('');
      await onRefresh();
      setSubTab('list');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create booking.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange(booking: Booking, nextStatus: BookingStatus) {
    setError('');
    if (!isOnline) {
      await enqueueOfflineOp({
        shopId: shop.id,
        kind: 'booking_status',
        targetId: booking.id,
        targetLabel: `${booking.bookingCode} → ${humanizeLabel(nextStatus)}`,
        expectedUpdatedAt: booking.updatedAt,
        payload: { status: nextStatus },
      });
      setNotice(`Offline: queued status update for ${booking.bookingCode} in IndexedDB.`);
      await onOfflineQueued();
      return;
    }

    try {
      if (nextStatus === 'reserved' && (booking.status === 'pending_request' || booking.status === 'soft_hold')) {
        await confirmBookingTransaction({
          shop,
          bookingId: booking.id,
          actorUid,
          actorRole: role,
          existingBookings: bookings,
        });
      } else {
        await updateBookingStatus({
          shopId: shop.id,
          bookingId: booking.id,
          status: nextStatus,
          actorUid,
          actorRole: role,
        });
      }
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Status update blocked.');
    }
  }

  async function handlePartialReturnUpdate(booking: Booking, idx: number, returnState: BookingLineItem['returnState']) {
    const nextLines = booking.lineItems.map((li, i) => (i === idx ? { ...li, returnState } : li));
    const allReturnedOk = nextLines.every((li) => li.returnState === 'returned_ok');
    const anyDamaged = nextLines.some((li) => li.returnState === 'damaged' || li.returnState === 'missing');
    const nextStatus: BookingStatus = allReturnedOk ? 'returned' : anyDamaged ? 'damaged' : booking.status;

    await updateBookingStatus({
      shopId: shop.id,
      bookingId: booking.id,
      status: nextStatus,
      lineItems: nextLines,
      actorUid,
      actorRole: role,
      reason: `Split return updated: ${nextLines[idx].sku} -> ${returnState}`,
    });
    setPartialTarget({ ...booking, lineItems: nextLines, status: nextStatus });
    await onRefresh();
  }

  async function handleCreateAlteration(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!altBookingId || !altItemId) {
      setError('Select a booking and garment item.');
      return;
    }
    const bk = bookings.find((b) => b.id === altBookingId);
    const it = items.find((i) => i.id === altItemId);
    const tailor = tailors.find((t) => t.uid === altTailorUid);
    setBusy(true);
    try {
      await createAlteration(shop.id, actorUid, role, {
        bookingId: altBookingId,
        bookingCode: bk?.bookingCode,
        itemId: altItemId,
        itemName: it?.name,
        sku: it?.sku,
        assignedTailorUid: altTailorUid || actorUid,
        assignedTailorName: tailor?.displayName || tailor?.email || 'Assigned Tailor',
        measurements: altMeasurements.trim(),
        isReversible: altReversible,
        beforeNotes: altBefore.trim(),
        afterNotes: altAfter.trim(),
        status: 'pending',
      });
      setAltMeasurements('');
      setAltBefore('');
      setAltAfter('');
      setNotice('Alteration ticket recorded.');
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save alteration.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#DED4C5] pb-4">
        <div>
          <p className="text-xs text-[#8C6D38] font-medium">
            Buffer window: -{shop.bufferDaysBefore}d / +{shop.bufferDaysAfter}d · Soft hold: {shop.softHoldMinutes}m
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#211D19] mt-0.5">Bookings &amp; alterations</h1>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3EDE3] border border-[#DED4C5]">
          {[
            { id: 'list', label: 'All bookings' },
            { id: 'new', label: 'New booking' },
            { id: 'alterations', label: 'Alterations' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setSubTab(tab.id as typeof subTab);
                setError('');
                setNotice('');
              }}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                subTab === tab.id ? 'bg-[#FFFFFF] text-[#211D19]' : 'text-[#6E6357] hover:text-[#211D19]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 border border-[#8C6D38]/40 bg-[#FBF6EC] text-xs text-[#211D19]" role="status">
          {notice}
        </div>
      )}

      {/* Bookings List */}
      {subTab === 'list' && (
        <div className="space-y-3">
          {canManage && (
            <div className="flex justify-end">
              <button
                onClick={() =>
                  void releaseExpiredSoftHoldsClient(shop.id, bookings, actorUid, role).then(async (count) => {
                    setNotice(count > 0 ? `Released ${count} expired soft hold(s).` : 'No expired soft holds to release.');
                    await onRefresh();
                  })
                }
                className="text-xs font-medium text-[#8C6D38] hover:underline underline-offset-4 cursor-pointer"
              >
                Check &amp; release expired soft holds
              </button>
            </div>
          )}

          <div className="border border-[#DED4C5] bg-[#FFFFFF] overflow-x-auto">
            {bookings.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#6E6357]">
                No bookings recorded yet.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#DED4C5] bg-[#F3EDE3]/60 text-xs text-[#6E6357]">
                    <th className="py-2.5 px-4 font-medium">Reference</th>
                    <th className="py-2.5 px-4 font-medium">Client</th>
                    <th className="py-2.5 px-4 font-medium">Dates</th>
                    <th className="py-2.5 px-4 font-medium">Items</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DFD2]">
                  {bookings.map((bk) => (
                    <tr key={bk.id} className="hover:bg-[#FAF7F2]">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs text-[#211D19]">{bk.bookingCode}</div>
                        <div className="text-[11px] text-[#6E6357]">
                          {humanizeLabel(bk.kind)} · {humanizeLabel(bk.fulfillmentMode)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#211D19]">{bk.customerName}</div>
                        <div className="font-mono text-[11px] text-[#6E6357]">{bk.customerPhone}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                        {bk.startDate} → {bk.endDate}
                        {bk.overrideApplied && (
                          <div className="font-sans text-[11px] text-[#8C6D38]">Owner override</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#3E362E]">
                        {bk.lineItems.map((li) => `${li.sku} (${humanizeLabel(li.returnState)})`).join(', ')}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {canManage ? (
                          <select
                            aria-label={`Status for ${bk.bookingCode}`}
                            value={bk.status}
                            onChange={(e) => void handleStatusChange(bk, e.target.value as BookingStatus)}
                            className="px-2 py-1 text-xs border border-[#DED4C5] bg-[#FAF7F2]"
                          >
                            {BOOKING_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {humanizeLabel(s)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs">{humanizeLabel(bk.status)}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3 text-xs">
                          <button
                            onClick={() => setPartialTarget(bk)}
                            className="text-[#3E362E] hover:text-[#8C6D38] cursor-pointer"
                            title="Split return status per line item"
                          >
                            Returns
                          </button>
                          <button
                            onClick={() => setInspectTarget(bk)}
                            className="inline-flex items-center gap-1 text-[#3E362E] hover:text-[#8C6D38] cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            Inspect
                          </button>
                          <button
                            onClick={() =>
                              setWaPreview({
                                booking: bk,
                                text: buildWhatsAppHandoverSummary({ shop, booking: bk, ledgerEntries }),
                              })
                            }
                            className="inline-flex items-center gap-1 text-[#3E362E] hover:text-[#8C6D38] cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            WhatsApp
                          </button>
                          <button
                            onClick={() => {
                              setWsError('');
                              const draft = buildBookingEmailDraft({ shop, booking: bk, ledgerEntries });
                              setGmailModal({
                                booking: bk,
                                to: bk.customerEmail || '',
                                subject: draft.subject,
                                bodyText: draft.bodyText,
                              });
                            }}
                            className="inline-flex items-center gap-1 text-[#3E362E] hover:text-[#8C6D38] cursor-pointer"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            Gmail
                          </button>
                          <button
                            onClick={() => {
                              setWsError('');
                              setCalendarModal(bk);
                            }}
                            className="inline-flex items-center gap-1 text-[#3E362E] hover:text-[#8C6D38] cursor-pointer"
                          >
                            <CalendarPlus className="w-3.5 h-3.5" />
                            {bk.googleCalendarEventId ? 'Synced' : 'Calendar'}
                          </button>
                          <button
                            onClick={() => onOpenPrint(bk)}
                            className="inline-flex items-center gap-1 text-[#8C6D38] hover:underline underline-offset-4 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Print
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Create Booking Form */}
      {subTab === 'new' && (
        <form onSubmit={(e) => void handleCreateBooking(e)} className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-5 max-w-3xl">
          <h2 className="text-lg font-semibold text-[#211D19]">Schedule rental or fitting</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Client full name *</label>
              <input required value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#DED4C5]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Phone / WhatsApp *</label>
              <input required value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-[#DED4C5]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Email (optional)</label>
              <input type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#DED4C5]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Booking kind</label>
              <select value={kind} onChange={(e) => setKind(e.target.value as 'rental' | 'fitting')} className="w-full px-3 py-2 text-sm border border-[#DED4C5] bg-[#FFFFFF]">
                <option value="rental">Rental</option>
                <option value="fitting">Fitting</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Start date ({shop.timezone})</label>
              <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-[#DED4C5]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">End date ({shop.timezone})</label>
              <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-[#DED4C5]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Fulfillment</label>
              <select value={fulfillmentMode} onChange={(e) => setFulfillmentMode(e.target.value as FulfillmentMode)} className="w-full px-3 py-2 text-sm border border-[#DED4C5] bg-[#FFFFFF]">
                {shop.fulfillmentModes.map((m) => (
                  <option key={m} value={m}>
                    {humanizeLabel(m)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Initial status</label>
              <select value={initialStatus} onChange={(e) => setInitialStatus(e.target.value as BookingStatus)} className="w-full px-3 py-2 text-sm border border-[#DED4C5] bg-[#FFFFFF]">
                <option value="reserved">Reserved</option>
                <option value="soft_hold">Soft hold ({shop.softHoldMinutes}m expiry)</option>
                <option value="pending_request">Pending request</option>
              </select>
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#3E362E] mb-2">Select garments</span>
            <div className="max-h-48 overflow-y-auto border border-[#DED4C5] divide-y divide-[#E8DFD2]">
              {items.filter((i) => i.state !== 'retired').map((item) => (
                <label key={item.id} className="flex items-center justify-between px-3 py-2 text-xs hover:bg-[#FAF7F2] cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedItemIds.includes(item.id)}
                      onChange={(e) =>
                        setSelectedItemIds((prev) =>
                          e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)
                        )
                      }
                      className="accent-[#211D19]"
                    />
                    <span className="font-mono text-[#6E6357]">{item.sku}</span>
                    <span className="text-[#211D19]">{item.name}</span>
                  </span>
                  <span className="font-mono tabular-nums text-[#6E6357]">
                    {formatMoney(item.rentalPriceMinor, item.currency)} + {formatMoney(item.depositMinor, item.currency)} dep
                  </span>
                </label>
              ))}
            </div>
          </div>

          {bundles.length > 0 && (
            <div>
              <span className="block text-xs font-medium text-[#3E362E] mb-2">Or add bundles</span>
              <div className="border border-[#DED4C5] divide-y divide-[#E8DFD2]">
                {bundles.map((bd) => (
                  <label key={bd.id} className="flex items-center justify-between px-3 py-2 text-xs cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedBundleIds.includes(bd.id)}
                        onChange={(e) =>
                          setSelectedBundleIds((prev) =>
                            e.target.checked ? [...prev, bd.id] : prev.filter((id) => id !== bd.id)
                          )
                        }
                        className="accent-[#211D19]"
                      />
                      <span className="font-mono text-[#6E6357]">{bd.sku}</span>
                      <span>{bd.name}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[#6E6357]">
                      {formatMoney(bd.rentalPriceMinor, bd.currency)}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Live Buffer Conflict Check */}
          {conflictPreview.length > 0 && (
            <div className="p-4 border border-[#8F2D24]/40 bg-[#FDF3F2] space-y-3">
              <div className="flex items-start gap-2 text-xs text-[#8F2D24]">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Buffer-day overlap detected:</strong> Conflicts with{' '}
                  {conflictPreview.map((c) => `${c.bookingCode} (${c.startDate}–${c.endDate})`).join(', ')}.
                </div>
              </div>
              {role === 'owner' && (
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#211D19] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ownerOverride}
                      onChange={(e) => setOwnerOverride(e.target.checked)}
                      className="accent-[#8F2D24]"
                    />
                    Apply audited owner override (written to auditLogs)
                  </label>
                  {ownerOverride && (
                    <input
                      required
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Document reason for overriding buffer days..."
                      className="w-full px-3 py-2 text-xs bg-[#FFFFFF] border border-[#8F2D24]/40"
                    />
                  )}
                </div>
              )}
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-xs text-[#3E362E] cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="accent-[#211D19]"
            />
            Store versioned agreement snapshot (v{shop.agreementVersion}) with consent timestamp
          </label>

          <button
            type="submit"
            disabled={busy || !canManage}
            className="px-6 py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Saving...' : 'Confirm booking'}
          </button>
        </form>
      )}

      {/* Alterations View */}
      {subTab === 'alterations' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5">
            <form onSubmit={(e) => void handleCreateAlteration(e)} className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Scissors className="w-4 h-4 text-[#8C6D38]" />
                <h2 className="text-base font-semibold text-[#211D19]">Log alteration ticket</h2>
              </div>
              <select required value={altBookingId} onChange={(e) => setAltBookingId(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#DED4C5] bg-[#FFFFFF]">
                <option value="">Select booking...</option>
                {bookings.map((bk) => (
                  <option key={bk.id} value={bk.id}>
                    {bk.bookingCode} — {bk.customerName}
                  </option>
                ))}
              </select>
              <select required value={altItemId} onChange={(e) => setAltItemId(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#DED4C5] bg-[#FFFFFF]">
                <option value="">Select garment...</option>
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.sku} — {it.name}
                  </option>
                ))}
              </select>
              <select value={altTailorUid} onChange={(e) => setAltTailorUid(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#DED4C5] bg-[#FFFFFF]">
                <option value="">Assign tailor...</option>
                {tailors.map((t) => (
                  <option key={t.uid} value={t.uid}>
                    {t.displayName || t.email} ({t.role})
                  </option>
                ))}
              </select>
              <input value={altMeasurements} onChange={(e) => setAltMeasurements(e.target.value)} placeholder="Measurements (e.g. Bust 34, Waist 27, Hem -2cm)" className="w-full px-3 py-2 text-sm border border-[#DED4C5]" />
              <textarea rows={2} value={altBefore} onChange={(e) => setAltBefore(e.target.value)} placeholder="Before notes..." className="w-full px-3 py-2 text-sm border border-[#DED4C5]" />
              <textarea rows={2} value={altAfter} onChange={(e) => setAltAfter(e.target.value)} placeholder="After / reversion notes..." className="w-full px-3 py-2 text-sm border border-[#DED4C5]" />
              <label className="inline-flex items-center gap-2 text-xs text-[#3E362E] cursor-pointer">
                <input type="checkbox" checked={altReversible} onChange={(e) => setAltReversible(e.target.checked)} className="accent-[#211D19]" />
                Reversible alteration (basted/temporary)
              </label>
              <button type="submit" disabled={busy || !canManage} className="w-full py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-50">
                Save alteration
              </button>
            </form>
          </div>
          <div className="lg:col-span-7 space-y-3">
            {alterations.length === 0 ? (
              <div className="border border-[#DED4C5] bg-[#FFFFFF] p-8 text-center text-sm text-[#6E6357]">
                No alterations logged yet.
              </div>
            ) : (
              alterations.map((alt) => (
                <div key={alt.id} className="border border-[#DED4C5] bg-[#FFFFFF] p-5 space-y-2">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="font-mono text-xs text-[#8C6D38]">
                        {alt.bookingCode || alt.bookingId} · {alt.sku || alt.itemId}
                      </p>
                      <h3 className="text-sm font-semibold text-[#211D19]">{alt.itemName || 'Garment alteration'}</h3>
                      <p className="text-xs text-[#6E6357]">
                        Tailor: {alt.assignedTailorName || alt.assignedTailorUid} · {alt.isReversible ? 'Reversible' : 'Permanent'}
                      </p>
                    </div>
                    <select
                      value={alt.status}
                      onChange={(e) =>
                        void updateAlteration(shop.id, alt.id, actorUid, role, {
                          status: e.target.value as Alteration['status'],
                        }).then(onRefresh)
                      }
                      className="px-2 py-1 text-xs border border-[#DED4C5] bg-[#FAF7F2]"
                    >
                      <option value="pending">Pending</option>
                      <option value="in_progress">In progress</option>
                      <option value="completed">Completed</option>
                      <option value="reversed">Reversed</option>
                    </select>
                  </div>
                  {alt.measurements && <p className="text-xs font-mono text-[#3E362E]">{alt.measurements}</p>}
                  {(alt.beforeNotes || alt.afterNotes) && (
                    <div className="text-xs text-[#6E6357] pt-2 border-t border-[#E8DFD2] space-y-1">
                      {alt.beforeNotes && <div>Before: {alt.beforeNotes}</div>}
                      {alt.afterNotes && <div>After: {alt.afterNotes}</div>}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Split / Partial Return Modal */}
      {partialTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print">
          <div className="w-full max-w-lg bg-[#FAF7F2] border border-[#DED4C5] p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold text-[#211D19]">
              Split returns · {partialTarget.bookingCode}
            </h3>
            <div className="divide-y divide-[#DED4C5] border border-[#DED4C5] bg-[#FFFFFF]">
              {partialTarget.lineItems.map((li, idx) => (
                <div key={idx} className="p-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-medium text-[#211D19]">{li.name}</div>
                    <div className="font-mono text-[#6E6357]">{li.sku} · Qty {li.quantity}</div>
                  </div>
                  <select
                    value={li.returnState}
                    onChange={(e) =>
                      void handlePartialReturnUpdate(partialTarget, idx, e.target.value as BookingLineItem['returnState'])
                    }
                    className="px-2 py-1 border border-[#DED4C5] bg-[#FAF7F2]"
                  >
                    <option value="pending">Pending</option>
                    <option value="returned_ok">Returned OK</option>
                    <option value="damaged">Damaged</option>
                    <option value="missing">Missing</option>
                  </select>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => setPartialTarget(null)}
                className="px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Grounded WhatsApp Summary Modal */}
      {waPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print">
          <div className="w-full max-w-lg bg-[#FAF7F2] border border-[#DED4C5] p-6 space-y-4">
            <div>
              <h3 className="font-display text-2xl font-semibold text-[#211D19]">WhatsApp handover summary</h3>
              <p className="text-xs text-[#6E6357]">Generated strictly from persisted booking and ledger records.</p>
            </div>
            <pre className="p-4 bg-[#FFFFFF] border border-[#DED4C5] text-xs font-mono whitespace-pre-wrap max-h-72 overflow-y-auto">
              {waPreview.text}
            </pre>
            <div className="flex items-center justify-end gap-3">
              <button
                onClick={() => {
                  void navigator.clipboard.writeText(waPreview.text);
                  setNotice('Handover summary copied to clipboard.');
                }}
                className="px-4 py-2 text-xs font-medium border border-[#DED4C5] bg-[#FFFFFF] cursor-pointer"
              >
                Copy text
              </button>
              <a
                href={buildWhatsAppHref(waPreview.booking.customerPhone, waPreview.text)}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2]"
              >
                Open in WhatsApp
              </a>
              <button
                onClick={() => setWaPreview(null)}
                className="px-3 py-2 text-xs text-[#6E6357] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {inspectTarget && (
        <InspectionModal
          shop={shop}
          booking={inspectTarget}
          actorUid={actorUid}
          onClose={() => setInspectTarget(null)}
          onSaved={onRefresh}
        />
      )}

      {/* Gmail Confirmation Modal */}
      {gmailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print" role="dialog" aria-modal="true" aria-label="Send booking email via Gmail">
          <div className="w-full max-w-lg bg-[#FAF7F2] border border-[#DED4C5] p-6 space-y-4">
            <div>
              <h3 className="font-display text-2xl font-semibold text-[#211D19]">Confirm email via Gmail</h3>
              <p className="text-xs text-[#6E6357]">
                Reads strictly from persisted booking and ledger records. Nothing is sent until you confirm.
              </p>
            </div>

            {!wsConnected && (
              <div className="p-3 border border-[#DED4C5] bg-[#FFFFFF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs text-[#3E362E]">Connect Google Workspace first to send emails.</span>
                <GoogleSignInButton
                  label="Connect Google"
                  disabled={wsBusy}
                  onClick={() => {
                    setWsBusy(true);
                    setWsError('');
                    void connectGoogleWorkspace()
                      .catch((err: unknown) => setWsError(err instanceof Error ? err.message : 'Unable to connect Google.'))
                      .finally(() => setWsBusy(false));
                  }}
                />
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[#3E362E] font-medium mb-1" htmlFor="gmail-to">Recipient email *</label>
                <input
                  id="gmail-to"
                  type="email"
                  value={gmailModal.to}
                  onChange={(e) => setGmailModal({ ...gmailModal, to: e.target.value })}
                  placeholder="client@example.com"
                  className="w-full px-3 py-2 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
              <div>
                <span className="block text-[#3E362E] font-medium mb-1">Subject</span>
                <div className="px-3 py-2 bg-[#FFFFFF] border border-[#DED4C5] text-[#211D19]">{gmailModal.subject}</div>
              </div>
              <pre className="p-3 bg-[#FFFFFF] border border-[#DED4C5] text-xs font-mono whitespace-pre-wrap max-h-56 overflow-y-auto">
                {gmailModal.bodyText}
              </pre>
            </div>

            {wsError && (
              <div className="p-2.5 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]" role="alert">
                {wsError}
              </div>
            )}

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setGmailModal(null)}
                className="px-4 py-2 text-xs font-medium border border-[#DED4C5] bg-[#FFFFFF] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={wsBusy || !wsConnected || !gmailModal.to.trim()}
                onClick={async () => {
                  setWsBusy(true);
                  setWsError('');
                  try {
                    await sendGmailMessage({
                      to: gmailModal.to,
                      subject: gmailModal.subject,
                      bodyText: gmailModal.bodyText,
                    });
                    setNotice(`Sent booking summary email for ${gmailModal.booking.bookingCode} via Gmail.`);
                    setGmailModal(null);
                  } catch (err: unknown) {
                    setWsError(err instanceof Error ? err.message : 'Unable to send email.');
                  } finally {
                    setWsBusy(false);
                  }
                }}
                className="px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-50"
              >
                {wsBusy ? 'Sending...' : 'Confirm & send'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Google Calendar Confirmation Modal */}
      {calendarModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print" role="dialog" aria-modal="true" aria-label="Sync booking to Google Calendar">
          <div className="w-full max-w-lg bg-[#FAF7F2] border border-[#DED4C5] p-6 space-y-4">
            <div>
              <h3 className="font-display text-2xl font-semibold text-[#211D19]">
                {calendarModal.googleCalendarEventId ? 'Update Google Calendar event' : 'Add to Google Calendar'}
              </h3>
              <p className="text-xs text-[#6E6357]">
                Includes persisted event dates and cleaning/alteration buffer notes in {calendarModal.timezone}.
              </p>
            </div>

            {!wsConnected && (
              <div className="p-3 border border-[#DED4C5] bg-[#FFFFFF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs text-[#3E362E]">Connect Google Workspace first to manage calendar events.</span>
                <GoogleSignInButton
                  label="Connect Google"
                  disabled={wsBusy}
                  onClick={() => {
                    setWsBusy(true);
                    setWsError('');
                    void connectGoogleWorkspace()
                      .catch((err: unknown) => setWsError(err instanceof Error ? err.message : 'Unable to connect Google.'))
                      .finally(() => setWsBusy(false));
                  }}
                />
              </div>
            )}

            {(() => {
              const preview = buildCalendarEventPreview(shop, calendarModal);
              return (
                <div className="p-4 bg-[#FFFFFF] border border-[#DED4C5] space-y-2 text-xs">
                  <p className="font-semibold text-[#211D19]">{preview.summary}</p>
                  <p className="font-mono text-[#6E6357]">
                    {calendarModal.startDate} to {calendarModal.endDate} (all-day)
                  </p>
                  <pre className="pt-2 border-t border-[#E8DFD2] font-mono whitespace-pre-wrap text-[11px] text-[#3E362E]">
                    {preview.description}
                  </pre>
                </div>
              );
            })()}

            {wsError && (
              <div className="p-2.5 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]" role="alert">
                {wsError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                {calendarModal.googleCalendarEventId && (
                  <button
                    type="button"
                    disabled={wsBusy || !wsConnected}
                    onClick={async () => {
                      setWsBusy(true);
                      setWsError('');
                      try {
                        await deleteCalendarEvent(calendarModal.googleCalendarEventId!);
                        await updateBookingCalendarSync({
                          shopId: shop.id,
                          bookingId: calendarModal.id,
                          eventId: null,
                        });
                        setNotice(`Removed ${calendarModal.bookingCode} from Google Calendar.`);
                        setCalendarModal(null);
                        await onRefresh();
                      } catch (err: unknown) {
                        setWsError(
                          err instanceof WorkspaceAuthError
                            ? err.message
                            : err instanceof Error
                              ? err.message
                              : 'Unable to remove event.'
                        );
                      } finally {
                        setWsBusy(false);
                      }
                    }}
                    className="px-3 py-2 text-xs font-medium text-[#8F2D24] border border-[#8F2D24]/30 hover:bg-[#FDF3F2] cursor-pointer disabled:opacity-50"
                  >
                    Remove event
                  </button>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setCalendarModal(null)}
                  className="px-4 py-2 text-xs font-medium border border-[#DED4C5] bg-[#FFFFFF] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={wsBusy || !wsConnected}
                  onClick={async () => {
                    setWsBusy(true);
                    setWsError('');
                    try {
                      const res = await upsertCalendarEvent({ shop, booking: calendarModal });
                      await updateBookingCalendarSync({
                        shopId: shop.id,
                        bookingId: calendarModal.id,
                        eventId: res.eventId,
                      });
                      setNotice(`Synced ${calendarModal.bookingCode} to Google Calendar.`);
                      setCalendarModal(null);
                      await onRefresh();
                    } catch (err: unknown) {
                      setWsError(err instanceof Error ? err.message : 'Unable to sync calendar event.');
                    } finally {
                      setWsBusy(false);
                    }
                  }}
                  className="px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-50"
                >
                  {wsBusy ? 'Syncing...' : calendarModal.googleCalendarEventId ? 'Confirm update' : 'Confirm & add event'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
