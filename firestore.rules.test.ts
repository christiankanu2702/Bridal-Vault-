/**
 * BridalVault Firestore Rules & Invariants Verification Spec
 * Run with @firebase/rules-unit-testing against the Firebase Local Emulator Suite:
 *   firebase emulators:exec --only firestore,storage "npx tsx firestore.rules.test.ts"
 */
export const RELEASE_VERIFICATION_CASES = [
  {
    id: 1,
    name: 'Cross-shop read/write denied by rules',
    assertion: 'Member of shop-a cannot read or write /shops/shop-b/{subcollection}/*',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Owner cannot self-upgrade status, planTier, or quotas',
    assertion: 'updateDoc(/shops/shop-a, { status: "active", planTier: "maison_enterprise" })',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Client cannot create pre-verified ledgerEntry or delete auditLogs',
    assertion: 'setDoc(ledgerEntry with verificationStatus: "verified") & deleteDoc(auditLog)',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Buffer-day overlap rejected without owner override',
    assertion: 'confirmBookingAndCheckConflicts rejects [start - bufferBefore, end + bufferAfter] overlap',
    expected: 'FAILED_PRECONDITION',
  },
  {
    id: 5,
    name: 'Public /s/{slug} exposes zero PII or private items',
    assertion: 'Unauthenticated read on customers, bookings, and items where isPublic == false',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Expired soft_hold releases cleanly',
    assertion: 'releaseExpiredSoftHolds sets status -> available and writes auditLogs entry',
    expected: 'OK',
  },
  {
    id: 7,
    name: 'Deposit cap invariant refund + forfeiture <= verified deposit',
    assertion: 'recordLedgerAdjustment rejects excess refund/forfeiture without ownerOverride + reason',
    expected: 'FAILED_PRECONDITION',
  },
  {
    id: 8,
    name: 'bookingProofs direct client write denied',
    assertion: 'Storage upload to /shops/{shopId}/bookingProofs/* from client SDK',
    expected: 'UNAUTHORIZED',
  },
] as const;

export function runStaticContractCheck(): void {
  if (RELEASE_VERIFICATION_CASES.length !== 8) {
    throw new Error('Expected 8 release verification cases');
  }
}
