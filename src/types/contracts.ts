import { z } from 'zod';

// ==========================================
// Core Enums & Union Types (Contract §10)
// ==========================================
export const ShopStatusSchema = z.enum(['active', 'trial', 'suspended']);
export type ShopStatus = z.infer<typeof ShopStatusSchema>;

export const RoleSchema = z.enum(['owner', 'staff', 'tailor', 'cleaner']);
export type Role = z.infer<typeof RoleSchema>;

export const FulfillmentModeSchema = z.enum(['pickup', 'local_courier', 'waybill']);
export type FulfillmentMode = z.infer<typeof FulfillmentModeSchema>;

export const LedgerTypeSchema = z.enum(['rental', 'deposit', 'refund', 'fee', 'forfeiture']);
export type LedgerType = z.infer<typeof LedgerTypeSchema>;

export const VerificationStatusSchema = z.enum(['pending_verification', 'verified', 'rejected']);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const PrintFormatSchema = z.enum(['a4', 'thermal']);
export type PrintFormat = z.infer<typeof PrintFormatSchema>;

export const PlanTierSchema = z.enum(['atelier_starter', 'boutique_pro', 'maison_enterprise']);
export type PlanTier = z.infer<typeof PlanTierSchema>;

export const ItemTrackingTypeSchema = z.enum(['unique', 'quantity']);
export type ItemTrackingType = z.infer<typeof ItemTrackingTypeSchema>;

export const ItemStateSchema = z.enum([
  'available',
  'soft_hold',
  'reserved',
  'out',
  'cleaning',
  'alterations',
  'damaged',
  'retired',
]);
export type ItemState = z.infer<typeof ItemStateSchema>;

export const BookingStatusSchema = z.enum([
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
]);
export type BookingStatus = z.infer<typeof BookingStatusSchema>;

export const InspectionSlotSchema = z.enum(['hem', 'zipper', 'bodice', 'train', 'other']);
export type InspectionSlot = z.infer<typeof InspectionSlotSchema>;

// ==========================================
// Explicit Allowlists
// ==========================================
export const CURRENCY_ALLOWLIST = [
  { code: 'NGN', label: 'Nigerian Naira (NGN)', symbol: '₦' },
  { code: 'USD', label: 'US Dollar (USD)', symbol: '$' },
  { code: 'GBP', label: 'British Pound (GBP)', symbol: '£' },
  { code: 'EUR', label: 'Euro (EUR)', symbol: '€' },
  { code: 'GHS', label: 'Ghanaian Cedi (GHS)', symbol: '₵' },
  { code: 'KES', label: 'Kenyan Shilling (KES)', symbol: 'KSh' },
  { code: 'ZAR', label: 'South African Rand (ZAR)', symbol: 'R' },
  { code: 'CAD', label: 'Canadian Dollar (CAD)', symbol: 'C$' },
  { code: 'AED', label: 'UAE Dirham (AED)', symbol: 'AED' },
] as const;

export const CURRENCY_CODES = CURRENCY_ALLOWLIST.map((c) => c.code);

export const TIMEZONE_OPTIONS = [
  'Africa/Lagos',
  'Africa/Accra',
  'Africa/Nairobi',
  'Africa/Johannesburg',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'America/Toronto',
  'Asia/Dubai',
  'Asia/Singapore',
  'Australia/Sydney',
  'UTC',
] as const;

export interface PlanQuotas {
  maxActiveItems: number;
  maxStaffSeats: number;
  storageBytesLimit: number;
  monthlyAiChecksLimit: number;
}

export const PLAN_CATALOG: Record<PlanTier, { name: string; audience: string; priceLabel: string; quotas: PlanQuotas }> = {
  atelier_starter: {
    name: 'Atelier Starter',
    audience: 'For single-room bridal studios',
    priceLabel: '$29 / month',
    quotas: {
      maxActiveItems: 120,
      maxStaffSeats: 3,
      storageBytesLimit: 1 * 1024 * 1024 * 1024,
      monthlyAiChecksLimit: 0,
    },
  },
  boutique_pro: {
    name: 'Boutique Pro',
    audience: 'For active fitting & event boutiques',
    priceLabel: '$79 / month',
    quotas: {
      maxActiveItems: 600,
      maxStaffSeats: 10,
      storageBytesLimit: 10 * 1024 * 1024 * 1024,
      monthlyAiChecksLimit: 150,
    },
  },
  maison_enterprise: {
    name: 'Maison',
    audience: 'For high-volume multi-branch houses',
    priceLabel: '$190 / month',
    quotas: {
      maxActiveItems: 3000,
      maxStaffSeats: 40,
      storageBytesLimit: 50 * 1024 * 1024 * 1024,
      monthlyAiChecksLimit: 1000,
    },
  },
};

// ==========================================
// Core Data Contracts (Zod Validated)
// ==========================================
export const BookingLineItemSchema = z.object({
  itemId: z.string().optional(),
  bundleId: z.string().optional(),
  sku: z.string().min(1).max(64),
  name: z.string().min(1).max(160),
  quantity: z.number().int().positive(),
  unitRentalMinor: z.number().int().nonnegative(),
  unitDepositMinor: z.number().int().nonnegative(),
  checkedOutQty: z.number().int().nonnegative().optional(),
  returnedQty: z.number().int().nonnegative().optional(),
  returnState: z.enum(['pending', 'returned_ok', 'damaged', 'missing']),
  imageUrl: z.string().optional(),
});
export type BookingLineItem = z.infer<typeof BookingLineItemSchema>;

export const LedgerEntrySchema = z.object({
  id: z.string().optional(),
  shopId: z.string().min(1).max(128),
  bookingId: z.string().min(1).max(128),
  type: LedgerTypeSchema,
  amountMinor: z.number().int().positive(),
  currency: z.string().length(3),
  method: z.string().min(1).max(64),
  reference: z.string().max(160).optional(),
  proofPath: z.string().max(512).optional(),
  proofDriveFileId: z.string().max(256).optional(),
  proofDriveUrl: z.string().max(1024).optional(),
  proofMimeType: z.string().max(128).optional(),
  proofFileName: z.string().max(256).optional(),
  proofSharedWithEmail: z.string().max(256).optional(),
  verificationStatus: VerificationStatusSchema,
  overrideReason: z.string().max(500).optional(),
  createdAt: z.string(),
  isDemo: z.boolean().optional(),
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

export const AuditLogSchema = z.object({
  id: z.string().optional(),
  shopId: z.string().min(1).max(128),
  actorUid: z.string().min(1).max(128),
  actorRole: RoleSchema,
  action: z.string().min(1).max(120),
  targetType: z.string().min(1).max(80),
  targetId: z.string().min(1).max(128),
  reason: z.string().max(1000).optional(),
  createdAt: z.string(),
});
export type AuditLog = z.infer<typeof AuditLogSchema>;

export const ShopSlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers, and single hyphens only.');

export interface Shop {
  id: string;
  shopId: string;
  ownerUid: string;
  name: string;
  slug: string;
  status: ShopStatus;
  planTier: PlanTier;
  quotas: PlanQuotas;
  usage: {
    activeItems: number;
    staffSeats: number;
    storageBytesUsed: number;
    monthlyAiChecksUsed: number;
  };
  renewalAt?: string;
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
  agreementVersion: number;
  whatsappFooter: string;
  whatsappNumber: string;
  receiptIncludePhotosDefault: boolean;
  printFormat: PrintFormat;
  logoPath?: string;
  bannerPath?: string;
  bio?: string;
  noindex?: boolean;
  galleryPublished: boolean;
  deletionRequestedAt?: string;
  googleSheetId?: string;
  googleSheetTitle?: string;
  googleSheetLastSyncedAt?: string;
  workspaceEmail?: string;
  driveProofFolderId?: string;
  driveBillingFolderId?: string;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Membership {
  uid: string;
  email: string;
  displayName: string;
  role: Role;
  status: 'active' | 'invited' | 'revoked';
  createdAt: string;
}

export interface CatalogItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  trackingType: ItemTrackingType;
  size: string;
  color: string;
  quantityOnHand: number;
  rentalPriceMinor: number;
  depositMinor: number;
  internalCostMinor?: number;
  currency: string;
  state: ItemState;
  isDraft: boolean;
  isPublic: boolean;
  showPublicPricing: boolean;
  photoUrls: string[];
  notes?: string;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BundleComponent {
  itemId: string;
  sku: string;
  name: string;
  quantity: number;
}

export interface Bundle {
  id: string;
  sku: string;
  name: string;
  description: string;
  components: BundleComponent[];
  rentalPriceMinor: number;
  depositMinor: number;
  currency: string;
  isPublic: boolean;
  showPublicPricing: boolean;
  photoUrls: string[];
  isDemo?: boolean;
  createdAt: string;
}

export interface InspectionFinding {
  kind: 'stain' | 'tear' | 'missing_hardware' | 'snag';
  confidence: number;
  locationNote: string;
  confirmed?: boolean;
}

export interface InspectionRecord {
  id: string;
  phase: 'pickup' | 'return';
  slot: InspectionSlot;
  manualNotes: string;
  manualPassed: boolean;
  photoUrl?: string;
  aiFindings?: InspectionFinding[];
  aiSummary?: string;
  inspectedByUid: string;
  inspectedAt: string;
}

export interface Booking {
  id: string;
  bookingCode: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  kind: 'rental' | 'fitting';
  startDate: string; // YYYY-MM-DD in shop.timezone
  endDate: string;   // YYYY-MM-DD in shop.timezone
  timezone: string;
  status: BookingStatus;
  softHoldExpiresAt?: string;
  fulfillmentMode: FulfillmentMode;
  lineItems: BookingLineItem[];
  currency: string;
  agreementVersion: number;
  agreementSnapshot: string;
  consentTimestamp?: string;
  overrideApplied?: boolean;
  overrideReason?: string;
  proofPath?: string;
  inspections?: InspectionRecord[];
  staffNotes?: string;
  googleCalendarEventId?: string;
  googleCalendarSyncedAt?: string;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  fullName: string;
  phone: string;
  email?: string;
  address?: string;
  notes?: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface Alteration {
  id: string;
  bookingId: string;
  bookingCode?: string;
  itemId: string;
  itemName?: string;
  sku?: string;
  assignedTailorUid: string;
  assignedTailorName?: string;
  measurements: string;
  isReversible: boolean;
  beforeNotes: string;
  afterNotes: string;
  status: 'pending' | 'in_progress' | 'completed' | 'reversed';
  createdAt: string;
  updatedAt: string;
}

export interface BillingSubmission {
  id: string;
  planTierRequested: PlanTier;
  amountMinor: number;
  currency: string;
  reference: string;
  proofPath: string;
  proofDriveFileId?: string;
  proofDriveUrl?: string;
  proofMimeType?: string;
  proofFileName?: string;
  proofSharedWithEmail?: string;
  status: VerificationStatus;
  reviewerNote?: string;
  createdAt: string;
}

export interface SlugHistoryRecord {
  id: string;
  oldSlug: string;
  newSlug: string;
  createdAt: string;
}

export function isShopReadyToPublish(shop: Partial<Shop>): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!shop.name || shop.name.trim().length < 2) missing.push('Shop name');
  if (!shop.slug || !ShopSlugSchema.safeParse(shop.slug).success) missing.push('Valid URL slug');
  if (!shop.timezone) missing.push('IANA timezone');
  if (!shop.currency || !CURRENCY_CODES.includes(shop.currency as (typeof CURRENCY_CODES)[number])) {
    missing.push('Currency code');
  }
  if (typeof shop.bufferDaysBefore !== 'number' || typeof shop.bufferDaysAfter !== 'number') {
    missing.push('Buffer day rules');
  }
  if (!shop.agreementTemplate || shop.agreementTemplate.trim().length < 20) {
    missing.push('Rental agreement template (20+ chars)');
  }
  return { ready: missing.length === 0, missing };
}
