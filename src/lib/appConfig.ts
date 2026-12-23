// Review email used for privately sharing subscription billing proofs with platform SuperAdmin.
// Configure VITE_SUPERADMIN_REVIEW_EMAIL in your hosting environment rather than hardcoding a personal address.
export const SUPERADMIN_REVIEW_EMAIL =
  (import.meta.env.VITE_SUPERADMIN_REVIEW_EMAIL as string | undefined)?.trim() || '';
