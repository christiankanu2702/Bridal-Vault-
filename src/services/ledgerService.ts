import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { Alteration, LedgerEntry, LedgerType, Role } from '../types/contracts';
import { writeAuditLog } from './shopService';

export async function listLedgerEntries(shopId: string): Promise<LedgerEntry[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'ledgerEntries'), orderBy('createdAt', 'desc'), limit(200))
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerEntry, 'id'>) }))
      .filter((e) => e.isDemo !== true);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/ledgerEntries`);
  }
}

export function computeDepositBalance(entries: LedgerEntry[], bookingId?: string): {
  verifiedRentalMinor: number;
  verifiedDepositMinor: number;
  pendingDepositMinor: number;
  refundedMinor: number;
  forfeitedMinor: number;
  feesMinor: number;
  availableDepositMinor: number;
} {
  const scoped = bookingId ? entries.filter((e) => e.bookingId === bookingId) : entries;
  let verifiedRentalMinor = 0;
  let verifiedDepositMinor = 0;
  let pendingDepositMinor = 0;
  let refundedMinor = 0;
  let forfeitedMinor = 0;
  let feesMinor = 0;

  for (const e of scoped) {
    if (e.type === 'rental' && e.verificationStatus === 'verified') verifiedRentalMinor += e.amountMinor;
    if (e.type === 'deposit' && e.verificationStatus === 'verified') verifiedDepositMinor += e.amountMinor;
    if (e.type === 'deposit' && e.verificationStatus === 'pending_verification') pendingDepositMinor += e.amountMinor;
    if (e.type === 'refund' && e.verificationStatus !== 'rejected') refundedMinor += e.amountMinor;
    if (e.type === 'forfeiture' && e.verificationStatus !== 'rejected') forfeitedMinor += e.amountMinor;
    if (e.type === 'fee' && e.verificationStatus !== 'rejected') feesMinor += e.amountMinor;
  }

  return {
    verifiedRentalMinor,
    verifiedDepositMinor,
    pendingDepositMinor,
    refundedMinor,
    forfeitedMinor,
    feesMinor,
    availableDepositMinor: verifiedDepositMinor - refundedMinor - forfeitedMinor,
  };
}

export async function createLedgerEntry(params: {
  shopId: string;
  bookingId: string;
  type: LedgerType;
  amountMinor: number;
  currency: string;
  method: string;
  reference?: string;
  existingEntries: LedgerEntry[];
  actorUid: string;
  actorRole: Role;
  ownerOverride?: boolean;
  overrideReason?: string;
  driveProof?: {
    fileId: string;
    webViewLink: string;
    mimeType: string;
    fileName: string;
    sharedWithEmail?: string;
  };
}): Promise<LedgerEntry> {
  const { shopId, bookingId, type, amountMinor, currency, method, reference, existingEntries, actorUid, actorRole, ownerOverride, overrideReason, driveProof } = params;

  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Amount must be a positive value.');
  }

  // Hard client-side pre-check matching server invariant:
  // sum(refund) + sum(forfeiture) <= sum(verified deposit)
  if (type === 'refund' || type === 'forfeiture') {
    const balance = computeDepositBalance(existingEntries, bookingId);
    if (amountMinor > balance.availableDepositMinor) {
      if (!(ownerOverride && actorRole === 'owner' && overrideReason && overrideReason.trim().length >= 8)) {
        throw new Error(
          `Refund + forfeiture cannot exceed verified deposit (${balance.availableDepositMinor / 100} ${currency} remaining). Record an owner override reason (8+ chars) to proceed.`
        );
      }
    }
  }

  const nowIso = new Date().toISOString();
  // Rules enforce verificationStatus == 'pending_verification' on client create
  const record: Omit<LedgerEntry, 'id'> = {
    shopId,
    bookingId,
    type,
    amountMinor,
    currency,
    method: method.trim(),
    reference: reference?.trim() || '',
    ...(driveProof
      ? {
          proofPath: `drive:${driveProof.fileId}`,
          proofDriveFileId: driveProof.fileId,
          proofDriveUrl: driveProof.webViewLink,
          proofMimeType: driveProof.mimeType,
          proofFileName: driveProof.fileName,
          ...(driveProof.sharedWithEmail ? { proofSharedWithEmail: driveProof.sharedWithEmail } : {}),
        }
      : {}),
    verificationStatus: 'pending_verification',
    ...(ownerOverride && overrideReason ? { overrideReason: overrideReason.trim() } : {}),
    createdAt: nowIso,
  };

  try {
    const docRef = await addDoc(collection(db, 'shops', shopId, 'ledgerEntries'), record);
    await writeAuditLog({
      shopId,
      actorUid,
      actorRole,
      action: ownerOverride ? `ledger_${type}_override` : `ledger_${type}_posted`,
      targetType: 'ledgerEntry',
      targetId: docRef.id,
      reason: ownerOverride ? overrideReason?.trim() : `${currency} ${(amountMinor / 100).toFixed(2)} via ${method}`,
    });
    return { id: docRef.id, ...record };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shopId}/ledgerEntries`);
  }
}

export async function listAlterations(shopId: string): Promise<Alteration[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'alterations'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Alteration, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/alterations`);
  }
}

export async function createAlteration(
  shopId: string,
  actorUid: string,
  actorRole: Role,
  alt: Omit<Alteration, 'id' | 'createdAt' | 'updatedAt'>
): Promise<Alteration> {
  const nowIso = new Date().toISOString();
  const payload = { ...alt, createdAt: nowIso, updatedAt: nowIso };
  try {
    const docRef = await addDoc(collection(db, 'shops', shopId, 'alterations'), payload);
    await writeAuditLog({
      shopId,
      actorUid,
      actorRole,
      action: 'alteration_created',
      targetType: 'alteration',
      targetId: docRef.id,
      reason: alt.isReversible ? 'Reversible alteration' : 'Permanent alteration',
    });
    return { id: docRef.id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shopId}/alterations`);
  }
}

export async function updateAlteration(
  shopId: string,
  altId: string,
  actorUid: string,
  actorRole: Role,
  updates: Partial<Alteration>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'shops', shopId, 'alterations', altId), {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
    await writeAuditLog({
      shopId,
      actorUid,
      actorRole,
      action: 'alteration_updated',
      targetType: 'alteration',
      targetId: altId,
      reason: updates.status,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${shopId}/alterations/${altId}`);
  }
}
