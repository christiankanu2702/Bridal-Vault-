import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  updateDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../lib/firebase';
import { addDaysIso, rangesOverlap } from '../lib/format';
import type {
  Booking,
  BookingLineItem,
  BookingStatus,
  Customer,
  InspectionRecord,
  Role,
  Shop,
} from '../types/contracts';
import { writeAuditLog } from './shopService';

export async function listBookings(shopId: string, includeDemo = false): Promise<Booking[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'bookings'), orderBy('createdAt', 'desc'), limit(150))
    );
    const all = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) }));
    return includeDemo ? all : all.filter((b) => b.isDemo !== true);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/bookings`);
  }
}

export async function updateBookingCalendarSync(params: {
  shopId: string;
  bookingId: string;
  eventId: string | null;
}): Promise<void> {
  const { shopId, bookingId, eventId } = params;
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'shops', shopId, 'bookings', bookingId), {
      googleCalendarEventId: eventId ?? '',
      googleCalendarSyncedAt: eventId ? nowIso : '',
      updatedAt: nowIso,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${shopId}/bookings/${bookingId}`);
  }
}

export async function listCustomers(shopId: string): Promise<Customer[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'customers'), limit(150)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Customer, 'id'>) }))
      .filter((c) => c.isDemo !== true);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/customers`);
  }
}

export function findBufferConflicts(params: {
  existingBookings: Booking[];
  startDate: string;
  endDate: string;
  bufferDaysBefore: number;
  bufferDaysAfter: number;
  itemIds: string[];
  excludeBookingId?: string;
}): Booking[] {
  const { existingBookings, startDate, endDate, bufferDaysBefore, bufferDaysAfter, itemIds, excludeBookingId } = params;
  const nowIso = new Date().toISOString();
  const targetStart = addDaysIso(startDate, -bufferDaysBefore);
  const targetEnd = addDaysIso(endDate, bufferDaysAfter);
  const targetSet = new Set(itemIds.filter(Boolean));

  return existingBookings.filter((other) => {
    if (other.id === excludeBookingId) return false;
    if (!['reserved', 'out', 'soft_hold'].includes(other.status)) return false;
    if (other.status === 'soft_hold' && other.softHoldExpiresAt && other.softHoldExpiresAt <= nowIso) return false;
    const otherStart = addDaysIso(other.startDate, -bufferDaysBefore);
    const otherEnd = addDaysIso(other.endDate, bufferDaysAfter);
    if (!rangesOverlap(targetStart, targetEnd, otherStart, otherEnd)) return false;
    return other.lineItems.some((li) => li.itemId && targetSet.has(li.itemId));
  });
}

export async function createBookingWithConflictCheck(params: {
  shop: Shop;
  actorUid: string;
  actorRole: Role;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  kind: 'rental' | 'fitting';
  startDate: string;
  endDate: string;
  status: BookingStatus;
  fulfillmentMode: Booking['fulfillmentMode'];
  lineItems: BookingLineItem[];
  ownerOverride?: boolean;
  overrideReason?: string;
  consentChecked: boolean;
  existingBookings: Booking[];
}): Promise<Booking> {
  const { shop, actorUid, actorRole } = params;
  const itemIds = params.lineItems.map((li) => li.itemId).filter((id): id is string => Boolean(id));

  if (['reserved', 'out', 'soft_hold'].includes(params.status)) {
    const conflicts = findBufferConflicts({
      existingBookings: params.existingBookings,
      startDate: params.startDate,
      endDate: params.endDate,
      bufferDaysBefore: shop.bufferDaysBefore,
      bufferDaysAfter: shop.bufferDaysAfter,
      itemIds,
    });
    if (conflicts.length > 0) {
      if (!(params.ownerOverride && actorRole === 'owner' && params.overrideReason?.trim())) {
        throw new Error(
          `Buffer-day conflict with ${conflicts.map((c) => c.bookingCode).join(', ')} (${shop.bufferDaysBefore}d before / ${shop.bufferDaysAfter}d after). Only an owner can submit a documented override.`
        );
      }
    }
  }

  const nowIso = new Date().toISOString();
  const bookingCode = `BV-${nowIso.slice(2, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const softHoldExpiresAt =
    params.status === 'soft_hold'
      ? new Date(Date.now() + (shop.softHoldMinutes || 60) * 60_000).toISOString()
      : undefined;

  const customerRef = await addDoc(collection(db, 'shops', shop.id, 'customers'), {
    fullName: params.customerName.trim(),
    phone: params.customerPhone.trim(),
    email: params.customerEmail?.trim() || '',
    createdAt: nowIso,
  });

  const payload: Omit<Booking, 'id'> = {
    bookingCode,
    customerId: customerRef.id,
    customerName: params.customerName.trim(),
    customerPhone: params.customerPhone.trim(),
    customerEmail: params.customerEmail?.trim() || '',
    kind: params.kind,
    startDate: params.startDate,
    endDate: params.endDate,
    timezone: shop.timezone,
    status: params.status,
    ...(softHoldExpiresAt ? { softHoldExpiresAt } : {}),
    fulfillmentMode: params.fulfillmentMode,
    lineItems: params.lineItems,
    currency: shop.currency,
    agreementVersion: shop.agreementVersion || 1,
    agreementSnapshot: shop.agreementTemplate,
    consentTimestamp: params.consentChecked ? nowIso : undefined,
    overrideApplied: Boolean(params.ownerOverride),
    overrideReason: params.ownerOverride ? params.overrideReason?.trim() : undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  try {
    const docRef = await addDoc(collection(db, 'shops', shop.id, 'bookings'), payload);
    await writeAuditLog({
      shopId: shop.id,
      actorUid,
      actorRole,
      action: params.ownerOverride ? 'booking_created_with_override' : 'booking_created',
      targetType: 'booking',
      targetId: docRef.id,
      reason: params.ownerOverride ? params.overrideReason?.trim() : bookingCode,
    });
    return { id: docRef.id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shop.id}/bookings`);
  }
}

export async function confirmBookingTransaction(params: {
  shop: Shop;
  bookingId: string;
  actorUid: string;
  actorRole: Role;
  ownerOverride?: boolean;
  reason?: string;
  existingBookings: Booking[];
}): Promise<void> {
  const { shop, bookingId, actorUid, actorRole, ownerOverride, reason, existingBookings } = params;
  const booking = existingBookings.find((b) => b.id === bookingId);
  if (!booking) throw new Error('Booking record not found.');

  const itemIds = booking.lineItems.map((li) => li.itemId).filter((id): id is string => Boolean(id));
  const conflicts = findBufferConflicts({
    existingBookings,
    startDate: booking.startDate,
    endDate: booking.endDate,
    bufferDaysBefore: shop.bufferDaysBefore,
    bufferDaysAfter: shop.bufferDaysAfter,
    itemIds,
    excludeBookingId: bookingId,
  });

  if (conflicts.length > 0 && !(ownerOverride && actorRole === 'owner' && reason?.trim())) {
    throw new Error(`Buffer-day conflict with ${conflicts.map((c) => c.bookingCode).join(', ')}.`);
  }

  const bookingRef = doc(db, 'shops', shop.id, 'bookings', bookingId);
  const auditRef = doc(collection(db, 'shops', shop.id, 'auditLogs'));
  const nowIso = new Date().toISOString();

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bookingRef);
      if (!snap.exists()) throw new Error('Booking no longer exists.');
      tx.update(bookingRef, {
        status: 'reserved',
        overrideApplied: Boolean(ownerOverride),
        overrideReason: ownerOverride ? reason?.trim() : null,
        updatedAt: nowIso,
      });
      tx.set(auditRef, {
        shopId: shop.id,
        actorUid,
        actorRole,
        action: ownerOverride ? 'booking_confirmed_with_override' : 'booking_confirmed',
        targetType: 'booking',
        targetId: bookingId,
        reason: ownerOverride ? reason?.trim() : undefined,
        createdAt: nowIso,
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/bookings/${bookingId}`);
  }
}

export async function updateBookingStatus(params: {
  shopId: string;
  bookingId: string;
  status: BookingStatus;
  lineItems?: BookingLineItem[];
  actorUid: string;
  actorRole: Role;
  reason?: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const payload: Record<string, unknown> = { status: params.status, updatedAt: nowIso };
  if (params.lineItems) payload.lineItems = params.lineItems;

  try {
    await updateDoc(doc(db, 'shops', params.shopId, 'bookings', params.bookingId), payload);
    await writeAuditLog({
      shopId: params.shopId,
      actorUid: params.actorUid,
      actorRole: params.actorRole,
      action: `booking_status_${params.status}`,
      targetType: 'booking',
      targetId: params.bookingId,
      reason: params.reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${params.shopId}/bookings/${params.bookingId}`);
  }
}

export async function releaseExpiredSoftHoldsClient(
  shopId: string,
  bookings: Booking[],
  actorUid: string,
  actorRole: Role
): Promise<number> {
  const nowIso = new Date().toISOString();
  const expired = bookings.filter(
    (b) => b.status === 'soft_hold' && b.softHoldExpiresAt && b.softHoldExpiresAt <= nowIso
  );
  for (const bk of expired) {
    await updateBookingStatus({
      shopId,
      bookingId: bk.id,
      status: 'cancelled',
      actorUid,
      actorRole,
      reason: `Soft hold expired at ${bk.softHoldExpiresAt}`,
    });
  }
  return expired.length;
}

export async function uploadInspectionPhotoAndSave(params: {
  shopId: string;
  booking: Booking;
  record: Omit<InspectionRecord, 'id' | 'photoUrl' | 'inspectedAt'>;
  photoBlob?: Blob;
  mimeType?: string;
}): Promise<InspectionRecord> {
  const { shopId, booking, record, photoBlob, mimeType } = params;
  let photoUrl: string | undefined;

  if (photoBlob && mimeType) {
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const path = `shops/${shopId}/inspections/${booking.id}_${record.phase}_${record.slot}_${Date.now()}.${ext}`;
    const storageRef = ref(storage, path);
    await uploadBytes(storageRef, photoBlob, { contentType: mimeType });
    photoUrl = await getDownloadURL(storageRef);
  }

  const saved: InspectionRecord = {
    ...record,
    id: `insp_${Date.now()}`,
    photoUrl,
    inspectedAt: new Date().toISOString(),
  };

  const nextInspections = [...(booking.inspections ?? []), saved];
  try {
    await updateDoc(doc(db, 'shops', shopId, 'bookings', booking.id), {
      inspections: nextInspections,
      updatedAt: saved.inspectedAt,
    });
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${shopId}/bookings/${booking.id}`);
  }
}
