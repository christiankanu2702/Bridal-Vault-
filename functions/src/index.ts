/**
 * BridalVault Server-Side Cloud Functions (Firebase Functions v2 Reference Implementation)
 * Deploy separately from the Vite web bundle via Firebase CLI:
 *   cd functions && npm install && npm run build && firebase deploy --only functions
 *
 * Implements the 5 authoritative server-side contracts:
 *  1. submitPublicBookingRequest
 *  2. confirmBookingAndCheckConflicts
 *  3. recordLedgerAdjustment
 *  4. syncSlugIndex
 *  5. releaseExpiredSoftHolds
 */
import * as admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';

if (!admin.apps.length) {
  admin.initializeApp();
}

const firestoreDatabaseId = process.env.FIRESTORE_DATABASE_ID;
const db = firestoreDatabaseId ? getFirestore(admin.app(), firestoreDatabaseId) : getFirestore();

function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export const submitPublicBookingRequest = onCall(async (request) => {
  const { shopId, customerName, customerPhone, customerEmail, kind, startDate, endDate, lineItems, fulfillmentMode, proofBase64, proofMime, captchaToken } = request.data ?? {};
  if (!shopId || !customerName || !customerPhone || !startDate || !endDate) {
    throw new HttpsError('invalid-argument', 'Missing required booking fields.');
  }
  if (!captchaToken || typeof captchaToken !== 'string') {
    throw new HttpsError('failed-precondition', 'Verification token required.');
  }

  const shopSnap = await db.doc(`shops/${shopId}`).get();
  if (!shopSnap.exists) throw new HttpsError('not-found', 'Shop not found.');
  const shop = shopSnap.data()!;
  if (!['active', 'trial'].includes(shop.status)) {
    throw new HttpsError('unavailable', 'This storefront is temporarily unavailable.');
  }

  let proofPath: string | null = null;
  if (proofBase64 && proofMime) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(proofMime)) {
      throw new HttpsError('invalid-argument', 'Unsupported proof image MIME type.');
    }
    const buffer = Buffer.from(proofBase64, 'base64');
    if (buffer.byteLength > 5 * 1024 * 1024) {
      throw new HttpsError('invalid-argument', 'Proof image exceeds 5MB limit.');
    }
    const ext = proofMime === 'image/png' ? 'png' : proofMime === 'image/webp' ? 'webp' : 'jpg';
    proofPath = `shops/${shopId}/bookingProofs/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    await admin.storage().bucket().file(proofPath).save(buffer, { contentType: proofMime });
  }

  const now = new Date();
  const softHoldExpiresAt = new Date(now.getTime() + (shop.softHoldMinutes || 60) * 60_000).toISOString();
  const bookingRef = db.collection(`shops/${shopId}/bookings`).doc();
  const auditRef = db.collection(`shops/${shopId}/auditLogs`).doc();

  await db.runTransaction(async (tx) => {
    tx.set(bookingRef, {
      bookingCode: `REQ-${now.getTime().toString(36).toUpperCase()}`,
      customerName,
      customerPhone,
      customerEmail: customerEmail || '',
      kind: kind === 'fitting' ? 'fitting' : 'rental',
      startDate,
      endDate,
      timezone: shop.timezone,
      status: 'soft_hold',
      softHoldExpiresAt,
      fulfillmentMode: fulfillmentMode || 'pickup',
      lineItems: Array.isArray(lineItems) ? lineItems : [],
      currency: shop.currency,
      proofPath,
      agreementVersion: shop.agreementVersion || 1,
      agreementSnapshot: shop.agreementTemplate || '',
      createdAt: now.toISOString(),
    });
    tx.set(auditRef, {
      shopId,
      actorUid: 'public-request',
      actorRole: 'staff',
      action: 'public_booking_request_created',
      targetType: 'booking',
      targetId: bookingRef.id,
      createdAt: now.toISOString(),
    });
  });

  return { bookingId: bookingRef.id, softHoldExpiresAt };
});

export const confirmBookingAndCheckConflicts = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { shopId, bookingId, ownerOverride, reason } = request.data ?? {};
  const memberSnap = await db.doc(`shops/${shopId}/memberships/${request.auth.uid}`).get();
  if (!memberSnap.exists || memberSnap.data()?.status !== 'active') {
    throw new HttpsError('permission-denied', 'Active shop membership required.');
  }
  const role = memberSnap.data()!.role;
  if (!['owner', 'staff'].includes(role)) {
    throw new HttpsError('permission-denied', 'Staff or owner role required.');
  }
  if (ownerOverride && (role !== 'owner' || !reason?.trim())) {
    throw new HttpsError('permission-denied', 'Owner role and documented reason required for override.');
  }

  return db.runTransaction(async (tx) => {
    const shop = (await tx.get(db.doc(`shops/${shopId}`))).data()!;
    const bookingRef = db.doc(`shops/${shopId}/bookings/${bookingId}`);
    const booking = (await tx.get(bookingRef)).data()!;
    const padStart = addDays(booking.startDate, -(shop.bufferDaysBefore || 0));
    const padEnd = addDays(booking.endDate, shop.bufferDaysAfter || 0);
    const activeSnap = await tx.get(
      db.collection(`shops/${shopId}/bookings`).where('status', 'in', ['reserved', 'out', 'soft_hold'])
    );
    const nowIso = new Date().toISOString();
    const targetIds = new Set((booking.lineItems || []).map((li: any) => li.itemId).filter(Boolean));
    for (const docSnap of activeSnap.docs) {
      if (docSnap.id === bookingId) continue;
      const other = docSnap.data();
      if (other.status === 'soft_hold' && other.softHoldExpiresAt && other.softHoldExpiresAt < nowIso) continue;
      const otherPadStart = addDays(other.startDate, -(shop.bufferDaysBefore || 0));
      const otherPadEnd = addDays(other.endDate, shop.bufferDaysAfter || 0);
      if (!rangesOverlap(padStart, padEnd, otherPadStart, otherPadEnd)) continue;
      const sharesItem = (other.lineItems || []).some((li: any) => li.itemId && targetIds.has(li.itemId));
      if (sharesItem && !ownerOverride) {
        throw new HttpsError('failed-precondition', `Buffer-day conflict with booking ${other.bookingCode}.`);
      }
    }
    tx.update(bookingRef, {
      status: 'reserved',
      overrideApplied: Boolean(ownerOverride),
      overrideReason: ownerOverride ? reason.trim() : null,
      updatedAt: nowIso,
    });
    tx.set(db.collection(`shops/${shopId}/auditLogs`).doc(), {
      shopId,
      actorUid: request.auth!.uid,
      actorRole: role,
      action: ownerOverride ? 'booking_confirmed_with_override' : 'booking_confirmed',
      targetType: 'booking',
      targetId: bookingId,
      reason: ownerOverride ? reason.trim() : undefined,
      createdAt: nowIso,
    });
    return { status: 'reserved', overrideApplied: Boolean(ownerOverride) };
  });
});

export const recordLedgerAdjustment = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { shopId, bookingId, type, amountMinor, currency, method, reference, ownerOverride, overrideReason } = request.data ?? {};
  const memberSnap = await db.doc(`shops/${shopId}/memberships/${request.auth.uid}`).get();
  if (!memberSnap.exists || memberSnap.data()?.status !== 'active') {
    throw new HttpsError('permission-denied', 'Active shop membership required.');
  }
  const role = memberSnap.data()!.role;
  if (!['owner', 'staff'].includes(role)) {
    throw new HttpsError('permission-denied', 'Staff or owner role required.');
  }

  return db.runTransaction(async (tx) => {
    const entriesSnap = await tx.get(
      db.collection(`shops/${shopId}/ledgerEntries`).where('bookingId', '==', bookingId)
    );
    let verifiedDeposit = 0;
    let allocated = 0;
    for (const d of entriesSnap.docs) {
      const e = d.data();
      if (e.type === 'deposit' && e.verificationStatus === 'verified') verifiedDeposit += e.amountMinor || 0;
      if ((e.type === 'refund' || e.type === 'forfeiture') && e.verificationStatus !== 'rejected') allocated += e.amountMinor || 0;
    }
    if ((type === 'refund' || type === 'forfeiture') && allocated + amountMinor > verifiedDeposit) {
      if (!(ownerOverride && role === 'owner' && overrideReason?.trim())) {
        throw new HttpsError('failed-precondition', 'Refund + forfeiture exceeds verified deposit.');
      }
    }
    const nowIso = new Date().toISOString();
    const ref = db.collection(`shops/${shopId}/ledgerEntries`).doc();
    tx.set(ref, {
      shopId,
      bookingId,
      type,
      amountMinor,
      currency,
      method,
      reference: reference || '',
      verificationStatus: 'pending_verification',
      overrideReason: ownerOverride ? overrideReason.trim() : undefined,
      createdAt: nowIso,
    });
    tx.set(db.collection(`shops/${shopId}/auditLogs`).doc(), {
      shopId,
      actorUid: request.auth!.uid,
      actorRole: role,
      action: ownerOverride ? 'ledger_adjustment_override' : 'ledger_entry_created',
      targetType: 'ledgerEntry',
      targetId: ref.id,
      reason: ownerOverride ? overrideReason.trim() : undefined,
      createdAt: nowIso,
    });
    return { entryId: ref.id };
  });
});

export const syncSlugIndex = onDocumentWritten('shops/{shopId}', async (event) => {
  const shopId = event.params.shopId;
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  if (!after) return;

  const batch = db.batch();
  batch.set(db.doc(`slugIndex/${after.slug}`), {
    shopId,
    status: after.status,
    galleryPublished: Boolean(after.galleryPublished),
    updatedAt: new Date().toISOString(),
  });
  if (before?.slug && before.slug !== after.slug) {
    batch.set(db.collection(`shops/${shopId}/slugHistory`).doc(), {
      oldSlug: before.slug,
      newSlug: after.slug,
      createdAt: new Date().toISOString(),
    });
    batch.delete(db.doc(`slugIndex/${before.slug}`));
  }
  await batch.commit();
});

export const releaseExpiredSoftHolds = onSchedule('every 10 minutes', async () => {
  const nowIso = new Date().toISOString();
  const shopsSnap = await db.collection('shops').get();
  for (const shopDoc of shopsSnap.docs) {
    const expiredSnap = await db
      .collection(`shops/${shopDoc.id}/bookings`)
      .where('status', '==', 'soft_hold')
      .where('softHoldExpiresAt', '<=', nowIso)
      .get();
    if (expiredSnap.empty) continue;
    const batch = db.batch();
    for (const bkDoc of expiredSnap.docs) {
      batch.update(bkDoc.ref, { status: 'cancelled', releaseReason: 'soft_hold_expired', updatedAt: nowIso });
      batch.set(db.collection(`shops/${shopDoc.id}/auditLogs`).doc(), {
        shopId: shopDoc.id,
        actorUid: 'system-scheduler',
        actorRole: 'owner',
        action: 'soft_hold_expired_released',
        targetType: 'booking',
        targetId: bkDoc.id,
        createdAt: nowIso,
      });
    }
    await batch.commit();
  }
});
