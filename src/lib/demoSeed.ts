/**
 * Opt-in demo fixture seeder.
 * Strictly gated behind VITE_ENABLE_DEMO_SEED === 'true' (defaults to false).
 * Every seeded record carries `isDemo: true` and is never mixed into live shop queries.
 */
import { doc, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { EDITORIAL_ASSETS } from './assets';
import { addDaysIso, todayInTimezone } from './format';

export const IS_DEMO_SEED_ENABLED = import.meta.env.VITE_ENABLE_DEMO_SEED === 'true';

export async function seedIsolatedDemoRecords(shopId: string, timezone: string, currency: string): Promise<void> {
  if (!IS_DEMO_SEED_ENABLED) {
    throw new Error('Demo seeding is disabled in production builds (VITE_ENABLE_DEMO_SEED=false).');
  }

  const nowIso = new Date().toISOString();
  const today = todayInTimezone(timezone);
  const batch = writeBatch(db);

  const demoItems = [
    {
      id: 'demo_item_01',
      sku: 'GWN-SAT-08-001',
      name: 'Architectural Duchess Satin Gown',
      category: 'Gowns',
      trackingType: 'unique',
      size: 'UK 8',
      color: 'Ivory',
      quantityOnHand: 1,
      rentalPriceMinor: 120000,
      depositMinor: 60000,
      currency,
      state: 'available',
      isDraft: false,
      isPublic: true,
      showPublicPricing: true,
      photoUrls: [EDITORIAL_ASSETS.gownSilk],
      isDemo: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'demo_item_02',
      sku: 'ACC-VEL-3M-001',
      name: 'Cathedral Tulle Veil & Pearl Pins Set',
      category: 'Veils',
      trackingType: 'quantity',
      size: '3m',
      color: 'Soft Pearl',
      quantityOnHand: 5,
      rentalPriceMinor: 18000,
      depositMinor: 9000,
      currency,
      state: 'available',
      isDraft: false,
      isPublic: true,
      showPublicPricing: false,
      photoUrls: [EDITORIAL_ASSETS.accessoriesTray],
      isDemo: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  for (const item of demoItems) {
    batch.set(doc(db, 'shops', shopId, 'items', item.id), item);
  }

  batch.set(doc(db, 'shops', shopId, 'bookings', 'demo_bk_01'), {
    bookingCode: 'DEMO-1001',
    customerName: 'Demo Fixture Client',
    customerPhone: '+0000000000',
    kind: 'rental',
    startDate: addDaysIso(today, 7),
    endDate: addDaysIso(today, 10),
    timezone,
    status: 'reserved',
    fulfillmentMode: 'pickup',
    lineItems: [
      {
        itemId: 'demo_item_01',
        sku: 'GWN-SAT-08-001',
        name: 'Architectural Duchess Satin Gown',
        quantity: 1,
        unitRentalMinor: 120000,
        unitDepositMinor: 60000,
        returnState: 'pending',
      },
    ],
    currency,
    agreementVersion: 1,
    agreementSnapshot: 'Demo fixture agreement snapshot.',
    isDemo: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `shops/${shopId}/demo_seed`);
  }
}
