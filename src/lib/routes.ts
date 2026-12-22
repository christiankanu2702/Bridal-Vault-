export const APP_TABS = ['overview', 'inventory', 'bookings', 'ledger', 'settings'] as const;

export type AppTabId = (typeof APP_TABS)[number];

export const APP_TAB_LABELS: Record<AppTabId, string> = {
  overview: 'Overview',
  inventory: 'Inventory',
  bookings: 'Bookings',
  ledger: 'Ledger',
  settings: 'Settings',
};

export function isValidAppTab(value: string): value is AppTabId {
  return (APP_TABS as readonly string[]).includes(value);
}

export type ParsedRoute =
  | { name: 'landing' }
  | { name: 'auth' }
  | { name: 'shops' }
  | { name: 'onboarding' }
  | { name: 'app'; tab: AppTabId; needsCanonicalRedirect: boolean }
  | { name: 'storefront'; slug: string }
  | { name: 'superadmin' }
  | { name: 'legal'; kind: 'privacy' | 'terms' }
  | { name: 'not_found'; path: string };

export function parseRoute(rawPath: string): ParsedRoute {
  const clean = (rawPath.split('?')[0] || '/').replace(/\/+$/, '') || '/';

  if (clean === '/') return { name: 'landing' };
  if (clean === '/auth') return { name: 'auth' };
  if (clean === '/shops') return { name: 'shops' };
  if (clean === '/onboarding') return { name: 'onboarding' };
  if (clean === '/superadmin') return { name: 'superadmin' };
  if (clean === '/legal/privacy') return { name: 'legal', kind: 'privacy' };
  if (clean === '/legal/terms') return { name: 'legal', kind: 'terms' };

  if (clean.startsWith('/s/')) {
    const slug = decodeURIComponent(clean.slice(3).split('/')[0] || '');
    if (slug) return { name: 'storefront', slug };
    return { name: 'not_found', path: clean };
  }

  if (clean === '/app') {
    return { name: 'app', tab: 'overview', needsCanonicalRedirect: true };
  }

  if (clean.startsWith('/app/')) {
    const segment = clean.slice(5).split('/')[0] || '';
    if (isValidAppTab(segment)) {
      const hasExtraSegments = clean.slice(5).includes('/');
      return { name: 'app', tab: segment, needsCanonicalRedirect: hasExtraSegments };
    }
    return { name: 'app', tab: 'overview', needsCanonicalRedirect: true };
  }

  return { name: 'not_found', path: clean };
}

export function formatDocumentTitle(route: ParsedRoute, shopName?: string | null): string {
  switch (route.name) {
    case 'landing':
      return 'BridalVault — Bridal & Event-Wear Rental Operations';
    case 'auth':
      return 'Sign in — BridalVault';
    case 'shops':
      return 'My boutiques — BridalVault';
    case 'onboarding':
      return 'Create boutique — BridalVault';
    case 'app': {
      const tabLabel = APP_TAB_LABELS[route.tab];
      return shopName ? `${tabLabel} · ${shopName} — BridalVault` : `${tabLabel} — BridalVault`;
    }
    case 'storefront':
      return `${route.slug} — BridalVault Gallery`;
    case 'superadmin':
      return 'SuperAdmin — BridalVault';
    case 'legal':
      return route.kind === 'privacy' ? 'Privacy Policy — BridalVault' : 'Terms of Service — BridalVault';
    case 'not_found':
      return 'Page not found — BridalVault';
  }
}
