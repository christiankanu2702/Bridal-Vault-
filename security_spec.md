# BridalVault Security Specification & Invariants

## Core Data Invariants
1. **Tenant Isolation**: Every subcollection document resides under `/shops/{shopId}/...` and requires active membership in `/shops/{shopId}/memberships/{request.auth.uid}` (unless publicly projected).
2. **No Self-Elevation**: Owners cannot modify `ownerUid`, `status`, `planTier`, or `quotas`, and cannot elevate memberships to `SuperAdmin`.
3. **Immutable Audit & Posted Ledger**: `auditLogs` cannot be updated or deleted; `ledgerEntries` cannot be deleted or client-updated (`verificationStatus` must start at `pending_verification`).
4. **Public Projection Boundary**: Unauthenticated visitors to `/s/{slug}` may only read `slugIndex`, `slugHistory`, active published `shops`, and `isPublic == true` items/bundles. Zero access to `customers`, `bookings`, `ledgerEntries`, `alterations`, or `auditLogs`.
5. **Private Proof Storage**: `bookingProofs` reject direct client uploads (`allow write: if false`). `billingProofs` allow owner-only image uploads under 5MB (`jpeg|png|webp`).
6. **Deposit-Cap Accounting Invariant**: Server-side `recordLedgerAdjustment` enforces `sum(refund) + sum(forfeiture) <= sum(verified deposit)` unless an audited `owner` override reason is logged.
7. **Buffer-Day Conflict Check**: Overlapping `reserved`, `out`, or unexpired `soft_hold` bookings across `[start - bufferDaysBefore, end + bufferDaysAfter]` are blocked unless an `owner` submits an audited override.

## Adversarial Test Cases ("Dirty Dozen")
1. Cross-shop read on `/shops/shop-b/bookings/bk-1` by active owner of `shop-a` -> **DENIED**.
2. Cross-shop write on `/shops/shop-b/items/item-1` by staff of `shop-a` -> **DENIED**.
3. Shop owner mutating `/shops/shop-a.status` from `trial` to `active` -> **DENIED**.
4. Shop owner mutating `/shops/shop-a.planTier` or `quotas` -> **DENIED**.
5. Shop owner creating `ledgerEntries` with `verificationStatus: "verified"` -> **DENIED**.
6. Shop staff updating or deleting posted `ledgerEntries` -> **DENIED**.
7. Shop owner updating or deleting `auditLogs` -> **DENIED**.
8. Unauthenticated client reading `/shops/shop-a/customers/c-1` -> **DENIED**.
9. Unauthenticated client reading private item (`isPublic: false`) -> **DENIED**.
10. Unauthenticated client writing to `/slugIndex/my-shop` -> **DENIED**.
11. Shop owner uploading non-image executable or >5MB file to `billingProofs` -> **DENIED**.
12. Tailor reading alteration ticket assigned to a different tailor UID -> **DENIED**.
