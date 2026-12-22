import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { Bundle, CatalogItem, ItemState, Role } from '../types/contracts';
import { writeAuditLog } from './shopService';

export async function listShopItems(shopId: string, includeDemo = false): Promise<CatalogItem[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'items'), limit(200)));
    const all = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CatalogItem, 'id'>) }));
    return includeDemo ? all : all.filter((i) => i.isDemo !== true);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/items`);
  }
}

export async function listPublicShopItems(shopId: string): Promise<CatalogItem[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'items'), where('isPublic', '==', true), limit(120))
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CatalogItem, 'id'>) }))
      .filter((i) => i.isDemo !== true && !i.isDraft && i.state !== 'retired');
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/items`);
  }
}

export async function createCatalogItem(
  shopId: string,
  actorUid: string,
  actorRole: Role,
  item: Omit<CatalogItem, 'id' | 'createdAt' | 'updatedAt'>
): Promise<CatalogItem> {
  const nowIso = new Date().toISOString();
  const payload = { ...item, createdAt: nowIso, updatedAt: nowIso };
  try {
    const docRef = await addDoc(collection(db, 'shops', shopId, 'items'), payload);
    await writeAuditLog({
      shopId,
      actorUid,
      actorRole,
      action: item.isDraft ? 'item_draft_created' : 'item_created',
      targetType: 'item',
      targetId: docRef.id,
      reason: item.sku,
    });
    return { id: docRef.id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shopId}/items`);
  }
}

export async function updateCatalogItem(
  shopId: string,
  itemId: string,
  actorUid: string,
  actorRole: Role,
  updates: Partial<CatalogItem>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'shops', shopId, 'items', itemId), {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
    await writeAuditLog({
      shopId,
      actorUid,
      actorRole,
      action: 'item_updated',
      targetType: 'item',
      targetId: itemId,
      reason: Object.keys(updates).join(', '),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${shopId}/items/${itemId}`);
  }
}

export async function transitionItemState(
  shopId: string,
  itemId: string,
  state: ItemState,
  actorUid: string,
  actorRole: Role,
  reason?: string
): Promise<void> {
  await updateCatalogItem(shopId, itemId, actorUid, actorRole, { state });
  if (reason) {
    await writeAuditLog({
      shopId,
      actorUid,
      actorRole,
      action: `item_state_${state}`,
      targetType: 'item',
      targetId: itemId,
      reason,
    });
  }
}

export async function deleteCatalogItem(
  shopId: string,
  itemId: string,
  actorUid: string,
  actorRole: Role
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'shops', shopId, 'items', itemId));
    await writeAuditLog({
      shopId,
      actorUid,
      actorRole,
      action: 'item_deleted',
      targetType: 'item',
      targetId: itemId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `shops/${shopId}/items/${itemId}`);
  }
}

export async function batchImportItems(
  shopId: string,
  currency: string,
  actorUid: string,
  actorRole: Role,
  rows: Array<{
    sku: string;
    name: string;
    category: string;
    trackingType: 'unique' | 'quantity';
    size: string;
    color: string;
    quantityOnHand: number;
    rentalPriceMinor: number;
    depositMinor: number;
    isPublic: boolean;
    showPublicPricing: boolean;
  }>
): Promise<number> {
  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);
  for (const row of rows) {
    const ref = doc(collection(db, 'shops', shopId, 'items'));
    batch.set(ref, {
      ...row,
      currency,
      state: 'available',
      isDraft: false,
      photoUrls: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  const auditRef = doc(collection(db, 'shops', shopId, 'auditLogs'));
  batch.set(auditRef, {
    shopId,
    actorUid,
    actorRole,
    action: 'items_batch_imported',
    targetType: 'item',
    targetId: 'csv_import',
    reason: `Imported ${rows.length} validated rows`,
    createdAt: nowIso,
  });
  try {
    await batch.commit();
    return rows.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `shops/${shopId}/items`);
  }
}

export async function listBundles(shopId: string): Promise<Bundle[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'bundles'), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Bundle, 'id'>) }))
      .filter((b) => b.isDemo !== true);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `shops/${shopId}/bundles`);
  }
}

export async function createBundle(
  shopId: string,
  actorUid: string,
  actorRole: Role,
  bundle: Omit<Bundle, 'id' | 'createdAt'>
): Promise<Bundle> {
  const createdAt = new Date().toISOString();
  try {
    const docRef = await addDoc(collection(db, 'shops', shopId, 'bundles'), { ...bundle, createdAt });
    await writeAuditLog({
      shopId,
      actorUid,
      actorRole,
      action: 'bundle_created',
      targetType: 'bundle',
      targetId: docRef.id,
      reason: bundle.sku,
    });
    return { id: docRef.id, ...bundle, createdAt };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shopId}/bundles`);
  }
}

export async function saveQrLabelRecord(shopId: string, sku: string, itemId: string, format: 'a4' | 'thermal'): Promise<void> {
  try {
    await addDoc(collection(db, 'shops', shopId, 'qrLabels'), {
      sku,
      itemId,
      format,
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shopId}/qrLabels`);
  }
}
