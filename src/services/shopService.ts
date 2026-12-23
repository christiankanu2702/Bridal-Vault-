import {
  addDoc,
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { uploadImageToCloudinary } from './cloudinaryService';
import {
  PLAN_CATALOG,
  type AuditLog,
  type BillingSubmission,
  type FulfillmentMode,
  type Membership,
  type PlanTier,
  type PrintFormat,
  type Role,
  type Shop,
  type ShopStatus,
  type SlugHistoryRecord,
} from '../types/contracts';
import { slugify } from '../lib/format';

export async function writeAuditLog(entry: Omit<AuditLog, 'id' | 'createdAt'>): Promise<void> {
  const path = `shops/${entry.shopId}/auditLogs`;
  try {
    await addDoc(collection(db, 'shops', entry.shopId, 'auditLogs'), {
      ...entry,
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface CreateShopInput {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  name: string;
  slug: string;
  country: string;
  regionState: string;
  city: string;
  fulfillmentModes: FulfillmentMode[];
  timezone: string;
  currency: string;
  bufferDaysBefore: number;
  bufferDaysAfter: number;
  softHoldMinutes: number;
  defaultDepositRate: number;
  agreementTemplate: string;
  whatsappFooter: string;
  whatsappNumber: string;
  receiptIncludePhotosDefault: boolean;
  printFormat: PrintFormat;
}

export async function createShopWithOwner(input: CreateShopInput): Promise<Shop> {
  const cleanSlug = slugify(input.slug);
  const shopId = `shop_${cleanSlug.replace(/-/g, '_').slice(0, 24)}_${Date.now().toString(36)}`;
  const nowIso = new Date().toISOString();
  const planTier: PlanTier = 'atelier_starter';

  const shopDoc: Omit<Shop, 'id'> = {
    shopId,
    ownerUid: input.ownerUid,
    name: input.name.trim(),
    slug: cleanSlug,
    status: 'trial',
    planTier,
    quotas: { ...PLAN_CATALOG[planTier].quotas },
    usage: {
      activeItems: 0,
      staffSeats: 1,
      storageBytesUsed: 0,
      monthlyAiChecksUsed: 0,
    },
    country: input.country.trim(),
    regionState: input.regionState.trim(),
    city: input.city.trim(),
    fulfillmentModes: input.fulfillmentModes,
    timezone: input.timezone,
    currency: input.currency,
    bufferDaysBefore: Math.max(0, Math.min(30, input.bufferDaysBefore)),
    bufferDaysAfter: Math.max(0, Math.min(30, input.bufferDaysAfter)),
    softHoldMinutes: Math.max(10, Math.min(1440, input.softHoldMinutes)),
    defaultDepositRate: Math.max(0, Math.min(1, input.defaultDepositRate)),
    agreementTemplate: input.agreementTemplate.trim(),
    agreementVersion: 1,
    whatsappFooter: input.whatsappFooter.trim(),
    whatsappNumber: input.whatsappNumber.trim(),
    receiptIncludePhotosDefault: input.receiptIncludePhotosDefault,
    printFormat: input.printFormat,
    galleryPublished: false,
    noindex: false,
    bio: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // 1. Create root shop doc (rules check ownerUid == auth.uid && status == 'trial')
  try {
    await setDoc(doc(db, 'shops', shopId), shopDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shopId}`);
  }

  // 2. Create owner membership doc (rules allow shop creator to bootstrap their own owner membership)
  const memberPath = `shops/${shopId}/memberships/${input.ownerUid}`;
  try {
    await setDoc(doc(db, 'shops', shopId, 'memberships', input.ownerUid), {
      uid: input.ownerUid,
      email: input.ownerEmail,
      displayName: input.ownerName || input.ownerEmail,
      role: 'owner',
      status: 'active',
      createdAt: nowIso,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, memberPath);
  }

  // 3. Initial audit entry
  const auditPath = `shops/${shopId}/auditLogs`;
  try {
    await addDoc(collection(db, 'shops', shopId, 'auditLogs'), {
      shopId,
      actorUid: input.ownerUid,
      actorRole: 'owner',
      action: 'shop_created',
      targetType: 'shop',
      targetId: shopId,
      reason: 'Initial boutique onboarding completed',
      createdAt: nowIso,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, auditPath);
  }

  return { id: shopId, ...shopDoc };
}

export interface DiscoveredShopEntry {
  shop: Shop;
  role: Role;
}

export interface ShopDiscoveryResult {
  active: DiscoveredShopEntry[];
  incomplete: Shop[];
  warning?: string;
}

export async function discoverShopsForUser(
  uid: string,
  cachedShopIds: string[]
): Promise<ShopDiscoveryResult> {
  const activeMap = new Map<string, DiscoveredShopEntry>();
  const incompleteMap = new Map<string, Shop>();
  let warning: string | undefined;

  const ownedTask = (async () => {
    const ownedSnap = await getDocs(
      query(collection(db, 'shops'), where('ownerUid', '==', uid), limit(25))
    );
    const docs = ownedSnap.docs;
    const checks = await Promise.all(
      docs.map(async (d) => {
        const shopData = { id: d.id, ...(d.data() as Omit<Shop, 'id'>) };
        try {
          const memSnap = await getDoc(doc(db, 'shops', d.id, 'memberships', uid));
          if (memSnap.exists()) {
            const memData = memSnap.data() as Membership;
            return { shopData, membership: memData.status === 'active' ? memData : null, missing: false };
          }
          return { shopData, membership: null, missing: true };
        } catch {
          return { shopData, membership: null, missing: true };
        }
      })
    );
    return checks;
  })();

  const memberGroupTask = (async () => {
    const memGroupSnap = await getDocs(
      query(collectionGroup(db, 'memberships'), where('uid', '==', uid), limit(25))
    );
    const activeMembers = memGroupSnap.docs
      .map((d) => ({ ref: d.ref, data: d.data() as Membership }))
      .filter((m) => m.data.status === 'active' && m.ref.parent.parent);

    const resolved = await Promise.all(
      activeMembers.map(async (m) => {
        const shopRef = m.ref.parent.parent!;
        try {
          const shopSnap = await getDoc(shopRef);
          if (!shopSnap.exists()) return null;
          const shopData = { id: shopSnap.id, ...(shopSnap.data() as Omit<Shop, 'id'>) };
          return { shop: shopData, role: m.data.role } as DiscoveredShopEntry;
        } catch {
          return null;
        }
      })
    );
    return resolved.filter((r): r is DiscoveredShopEntry => r !== null);
  })();

  const cachedTask = Promise.all(
    Array.from(new Set(cachedShopIds)).map(async (shopId) => {
      try {
        const [memSnap, shopSnap] = await Promise.all([
          getDoc(doc(db, 'shops', shopId, 'memberships', uid)),
          getDoc(doc(db, 'shops', shopId)),
        ]);
        if (!memSnap.exists() || !shopSnap.exists()) return null;
        const memData = memSnap.data() as Membership;
        if (memData.status !== 'active') return null;
        const shopData = { id: shopSnap.id, ...(shopSnap.data() as Omit<Shop, 'id'>) };
        return { shop: shopData, role: memData.role } as DiscoveredShopEntry;
      } catch {
        return null;
      }
    })
  );

  const [ownedRes, memberGroupRes, cachedRes] = await Promise.allSettled([
    ownedTask,
    memberGroupTask,
    cachedTask,
  ]);

  if (ownedRes.status === 'fulfilled') {
    for (const item of ownedRes.value) {
      if (item.membership) {
        activeMap.set(item.shopData.id, { shop: item.shopData, role: item.membership.role });
      } else if (item.missing) {
        incompleteMap.set(item.shopData.id, item.shopData);
      }
    }
  } else {
    warning = 'Could not automatically check owned boutiques. You can still join with a Shop ID.';
  }

  if (memberGroupRes.status === 'fulfilled') {
    for (const entry of memberGroupRes.value) {
      activeMap.set(entry.shop.id, entry);
      incompleteMap.delete(entry.shop.id);
    }
  }

  if (cachedRes.status === 'fulfilled') {
    for (const entry of cachedRes.value) {
      if (!entry) continue;
      if (!activeMap.has(entry.shop.id)) {
        activeMap.set(entry.shop.id, entry);
      }
      incompleteMap.delete(entry.shop.id);
    }
  }

  return {
    active: Array.from(activeMap.values()).sort((a, b) => a.shop.name.localeCompare(b.shop.name)),
    incomplete: Array.from(incompleteMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    warning,
  };
}

export async function verifyAndLoadShopMembership(
  shopId: string,
  uid: string
): Promise<{ ok: true; entry: DiscoveredShopEntry } | { ok: false; error: string }> {
  const cleanId = shopId.trim();
  if (!cleanId) {
    return { ok: false, error: 'Enter a valid Shop ID before continuing.' };
  }
  try {
    const memSnap = await getDoc(doc(db, 'shops', cleanId, 'memberships', uid));
    if (!memSnap.exists()) {
      // Check whether this signed-in user actually owns an incomplete shop with that ID
      try {
        const shopSnap = await getDoc(doc(db, 'shops', cleanId));
        if (shopSnap.exists() && shopSnap.data()?.ownerUid === uid) {
          return {
            ok: false,
            error: 'This boutique was found under your account with incomplete setup. Use "Finish setup & enter" on the My Boutiques screen.',
          };
        }
      } catch {
        // Non-owner or missing shop — keep message clear without leaking details
      }
      return {
        ok: false,
        error: 'No membership was found for your account on that Shop ID. Ask the boutique owner to confirm your invitation and exact Shop ID.',
      };
    }

    const memData = memSnap.data() as Membership;
    if (memData.status !== 'active') {
      return {
        ok: false,
        error: 'Your membership for this boutique is currently inactive. Contact the boutique owner to restore access.',
      };
    }

    const shopSnap = await getDoc(doc(db, 'shops', cleanId));
    if (!shopSnap.exists()) {
      return { ok: false, error: 'No boutique exists with that Shop ID.' };
    }

    return {
      ok: true,
      entry: {
        shop: { id: shopSnap.id, ...(shopSnap.data() as Omit<Shop, 'id'>) },
        role: memData.role,
      },
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to open that Shop ID. Double-check the ID or verify that the boutique owner has added your account.',
    };
  }
}

export async function completeOwnedShopSetup(params: {
  shop: Shop;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
}): Promise<DiscoveredShopEntry> {
  const { shop, ownerUid, ownerEmail, ownerName } = params;
  const nowIso = new Date().toISOString();
  const memberPath = `shops/${shop.id}/memberships/${ownerUid}`;

  try {
    await setDoc(doc(db, 'shops', shop.id, 'memberships', ownerUid), {
      uid: ownerUid,
      email: ownerEmail,
      displayName: ownerName || ownerEmail || 'Owner',
      role: 'owner',
      status: 'active',
      createdAt: nowIso,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, memberPath);
  }

  try {
    await addDoc(collection(db, 'shops', shop.id, 'auditLogs'), {
      shopId: shop.id,
      actorUid: ownerUid,
      actorRole: 'owner',
      action: 'shop_setup_completed',
      targetType: 'shop',
      targetId: shop.id,
      reason: 'Owner membership bootstrapped to resume boutique setup',
      createdAt: nowIso,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shop.id}/auditLogs`);
  }

  return { shop, role: 'owner' };
}

export async function updateShopSettings(params: {
  shop: Shop;
  actorUid: string;
  actorRole: Role;
  updates: Partial<
    Pick<
      Shop,
      | 'name'
      | 'slug'
      | 'country'
      | 'regionState'
      | 'city'
      | 'fulfillmentModes'
      | 'timezone'
      | 'currency'
      | 'bufferDaysBefore'
      | 'bufferDaysAfter'
      | 'softHoldMinutes'
      | 'defaultDepositRate'
      | 'agreementTemplate'
      | 'agreementVersion'
      | 'whatsappFooter'
      | 'whatsappNumber'
      | 'receiptIncludePhotosDefault'
      | 'printFormat'
      | 'logoPath'
      | 'bannerPath'
      | 'bio'
      | 'noindex'
      | 'galleryPublished'
      | 'deletionRequestedAt'
      | 'googleSheetId'
      | 'googleSheetTitle'
      | 'googleSheetLastSyncedAt'
      | 'workspaceEmail'
      | 'driveProofFolderId'
      | 'driveBillingFolderId'
    >
  >;
}): Promise<void> {
  const { shop, actorUid, actorRole, updates } = params;
  const nowIso = new Date().toISOString();
  const payload: Record<string, unknown> = { ...updates, updatedAt: nowIso };

  if (updates.agreementTemplate && updates.agreementTemplate.trim() !== shop.agreementTemplate.trim()) {
    payload.agreementVersion = (shop.agreementVersion || 1) + 1;
  }

  const nextSlug = updates.slug ? slugify(updates.slug) : undefined;
  if (nextSlug && nextSlug !== shop.slug) {
    payload.slug = nextSlug;
  }

  try {
    const batch = writeBatch(db);
    // Preserve immutable owner-protected fields verbatim (rules enforce equality)
    batch.update(doc(db, 'shops', shop.id), payload);

    if (nextSlug && nextSlug !== shop.slug) {
      const histRef = doc(collection(db, 'shops', shop.id, 'slugHistory'));
      batch.set(histRef, {
        oldSlug: shop.slug,
        newSlug: nextSlug,
        createdAt: nowIso,
      });
    }

    const auditRef = doc(collection(db, 'shops', shop.id, 'auditLogs'));
    batch.set(auditRef, {
      shopId: shop.id,
      actorUid,
      actorRole,
      action: 'shop_settings_updated',
      targetType: 'shop',
      targetId: shop.id,
      reason: `Updated fields: ${Object.keys(updates).join(', ')}`,
      createdAt: nowIso,
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}`);
  }
}

export async function listMemberships(shopId: string): Promise<Membership[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'memberships'), limit(50)));
    return snap.docs.map((d) => d.data() as Membership);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/memberships`);
  }
}

export async function upsertMembership(params: {
  shopId: string;
  actorUid: string;
  actorRole: Role;
  member: Membership;
}): Promise<void> {
  const { shopId, actorUid, actorRole, member } = params;
  try {
    await setDoc(doc(db, 'shops', shopId, 'memberships', member.uid), member);
    await writeAuditLog({
      shopId,
      actorUid,
      actorRole,
      action: 'membership_updated',
      targetType: 'membership',
      targetId: member.uid,
      reason: `Role set to ${member.role} (${member.status})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `shops/${shopId}/memberships/${member.uid}`);
  }
}

export async function listAuditLogs(shopId: string): Promise<AuditLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'auditLogs'), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/auditLogs`);
  }
}

export async function listBillingSubmissions(shopId: string): Promise<BillingSubmission[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'billingSubmissions'), orderBy('createdAt', 'desc'), limit(50))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BillingSubmission, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/billingSubmissions`);
  }
}

export async function submitBillingProof(params: {
  shopId: string;
  actorUid: string;
  planTierRequested: PlanTier;
  amountMinor: number;
  currency: string;
  reference: string;
  proofBlob?: Blob;
  mimeType?: string;
  driveProof?: {
    fileId: string;
    webViewLink: string;
    mimeType: string;
    fileName: string;
    sharedWithEmail?: string;
  };
}): Promise<BillingSubmission> {
  const { shopId, actorUid, planTierRequested, amountMinor, currency, reference, proofBlob, mimeType, driveProof } = params;

  try {
    let proofPath = '';
    if (driveProof) {
      proofPath = `drive:${driveProof.fileId}`;
    } else if (proofBlob && mimeType) {
      throw new Error('Connect Google Workspace to submit billing proofs privately to Google Drive.');
    } else {
      throw new Error('Attach a payment proof file before submitting.');
    }

    const createdAt = new Date().toISOString();
    const record: Omit<BillingSubmission, 'id'> = {
      planTierRequested,
      amountMinor,
      currency,
      reference: reference.trim(),
      proofPath,
      ...(driveProof
        ? {
            proofDriveFileId: driveProof.fileId,
            proofDriveUrl: driveProof.webViewLink,
            proofMimeType: driveProof.mimeType,
            proofFileName: driveProof.fileName,
            ...(driveProof.sharedWithEmail ? { proofSharedWithEmail: driveProof.sharedWithEmail } : {}),
          }
        : {}),
      status: 'pending_verification',
      createdAt,
    };
    const docRef = await addDoc(collection(db, 'shops', shopId, 'billingSubmissions'), record);
    await writeAuditLog({
      shopId,
      actorUid,
      actorRole: 'owner',
      action: 'billing_proof_submitted',
      targetType: 'billingSubmission',
      targetId: docRef.id,
      reason: `Plan requested: ${planTierRequested}${driveProof ? ' (Google Drive proof)' : ''}`,
    });
    return { id: docRef.id, ...record };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shopId}/billingSubmissions`);
  }
}

export async function uploadShopPublicImage(
  shopId: string,
  kind: 'logo' | 'banner' | 'item',
  blob: Blob,
  mimeType: string
): Promise<string> {
  const safeShopId = shopId.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const uploaded = await uploadImageToCloudinary({
    blob,
    mimeType,
    folder: `bridalvault/shops/${safeShopId}/${kind}`,
    fileName: `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  });
  return uploaded.secureUrl;
}

// Public projection lookup via slugIndex (server-managed) or slugHistory redirect
export async function resolvePublicShopBySlug(slug: string): Promise<{
  state: 'found' | 'redirect' | 'suspended' | 'not_found';
  shop?: Shop;
  redirectToSlug?: string;
}> {
  const normalized = slugify(slug);
  if (!normalized) return { state: 'not_found' };

  try {
    const indexSnap = await getDoc(doc(db, 'slugIndex', normalized));
    if (indexSnap.exists()) {
      const idx = indexSnap.data() as { shopId: string; status: ShopStatus; galleryPublished: boolean };
      if (idx.status === 'suspended' || !idx.galleryPublished) {
        return { state: 'suspended' };
      }
      const shopSnap = await getDoc(doc(db, 'shops', idx.shopId));
      if (!shopSnap.exists()) return { state: 'not_found' };
      const shopData = { id: shopSnap.id, ...(shopSnap.data() as Omit<Shop, 'id'>) };
      if (shopData.slug !== normalized) {
        return { state: 'redirect', redirectToSlug: shopData.slug };
      }
      return { state: 'found', shop: shopData };
    }
  } catch {
    // slugIndex may not have an entry yet if syncSlugIndex Cloud Function has not been deployed
  }

  // Fallback query for active published shops (permitted by firestore.rules isShopPubliclyActive)
  try {
    const q = query(
      collection(db, 'shops'),
      where('slug', '==', normalized),
      where('galleryPublished', '==', true),
      where('status', 'in', ['active', 'trial']),
      limit(1)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const s = snap.docs[0];
      return { state: 'found', shop: { id: s.id, ...(s.data() as Omit<Shop, 'id'>) } };
    }
  } catch {
    // Rule denial on unlisted/private shop — never leak details
  }

  return { state: 'not_found' };
}

export async function listSlugHistory(shopId: string): Promise<SlugHistoryRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'slugHistory'), limit(30)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SlugHistoryRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/slugHistory`);
  }
}

// SuperAdmin operations (require custom claim superAdmin == true)
export async function superAdminListAllShops(): Promise<Shop[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Shop, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'shops');
  }
}

export async function superAdminUpdateShop(params: {
  shopId: string;
  status?: ShopStatus;
  planTier?: PlanTier;
  renewalAt?: string;
}): Promise<void> {
  const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
  if (params.status) updates.status = params.status;
  if (params.planTier) {
    updates.planTier = params.planTier;
    updates.quotas = { ...PLAN_CATALOG[params.planTier].quotas };
  }
  if (params.renewalAt !== undefined) updates.renewalAt = params.renewalAt;
  try {
    await updateDoc(doc(db, 'shops', params.shopId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${params.shopId}`);
  }
}

export async function superAdminReviewBilling(params: {
  shopId: string;
  submissionId: string;
  status: 'verified' | 'rejected';
  approvePlanTier?: PlanTier;
  note?: string;
}): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'shops', params.shopId, 'billingSubmissions', params.submissionId), {
      status: params.status,
      reviewerNote: params.note || '',
    });
    if (params.status === 'verified' && params.approvePlanTier) {
      const renewalAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      batch.update(doc(db, 'shops', params.shopId), {
        status: 'active',
        planTier: params.approvePlanTier,
        quotas: { ...PLAN_CATALOG[params.approvePlanTier].quotas },
        renewalAt,
        updatedAt: new Date().toISOString(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${params.shopId}/billingSubmissions/${params.submissionId}`);
  }
}
