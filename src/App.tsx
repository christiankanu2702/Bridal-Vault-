import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from './hooks/useAuth';
import { LandingPage } from './pages/LandingPage';
import { OfflineBanner } from './components/PWAInstallButton';
import { formatDocumentTitle, parseRoute } from './lib/routes';

const AuthPage = lazy(() => import('./pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const OnboardingWizard = lazy(() =>
  import('./pages/OnboardingWizard').then((m) => ({ default: m.OnboardingWizard }))
);
const ShopSelectorPage = lazy(() =>
  import('./pages/ShopSelectorPage').then((m) => ({ default: m.ShopSelectorPage }))
);
const AppShell = lazy(() => import('./pages/AppShell').then((m) => ({ default: m.AppShell })));
const PublicStorefront = lazy(() =>
  import('./pages/PublicStorefront').then((m) => ({ default: m.PublicStorefront }))
);
const SuperAdminView = lazy(() =>
  import('./pages/SuperAdminView').then((m) => ({ default: m.SuperAdminView }))
);
const LegalPage = lazy(() => import('./pages/LegalPage').then((m) => ({ default: m.LegalPage })));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));

function RouteFallback({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="min-h-screen bg-[#FAF7F2] flex flex-col items-center justify-center gap-2 p-6 text-center">
      <span className="font-display text-2xl text-[#211D19]">BridalVault</span>
      <span className="text-xs text-[#6E6357]">{label}</span>
    </div>
  );
}

export default function App() {
  const {
    user,
    authReady,
    shops,
    activeShop,
    incompleteShops,
    loadingShops,
    shopsLoaded,
    hasExplicitSelection,
    clearActiveSelection,
  } = useAuth();
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((next: string, options?: { replace?: boolean }) => {
    const clean = next.split('?')[0] || '/';
    const targetUrl = next;
    const currentUrl = window.location.pathname + window.location.search;
    if (targetUrl !== currentUrl) {
      if (options?.replace) {
        window.history.replaceState({}, '', targetUrl);
      } else {
        window.history.pushState({}, '', targetUrl);
      }
    }
    setPath(clean);
    if (!options?.replace) {
      window.scrollTo(0, 0);
    }
  }, []);

  const route = useMemo(() => parseRoute(path), [path]);

  // Normalize bare /app or unknown /app/:invalid cleanly to /app/overview without extra history entries
  useEffect(() => {
    if (route.name === 'app' && route.needsCanonicalRedirect && user && shopsLoaded && shops.length > 0 && hasExplicitSelection) {
      navigate(`/app/${route.tab}`, { replace: true });
    }
  }, [route, user, shopsLoaded, shops.length, hasExplicitSelection, navigate]);

  // Sync browser document title with current route and active boutique
  useEffect(() => {
    document.title = formatDocumentTitle(route, route.name === 'app' ? activeShop?.name : null);
  }, [route, activeShop?.name]);

  if (!authReady && route.name !== 'landing') {
    return <RouteFallback label="Starting session..." />;
  }

  let view = (
    <LandingPage
      isSignedIn={Boolean(user)}
      shops={shops}
      incompleteCount={incompleteShops.length}
      onNavigate={navigate}
    />
  );

  if (route.name === 'storefront') {
    view = <PublicStorefront slug={route.slug} onNavigate={navigate} />;
  } else if (route.name === 'legal') {
    view = <LegalPage kind={route.kind} onNavigate={navigate} />;
  } else if (route.name === 'auth') {
    const isSignup = window.location.search.includes('mode=signup');
    view = (
      <AuthPage
        initialMode={isSignup ? 'signup' : 'signin'}
        onNavigate={navigate}
        onSuccess={() => navigate(isSignup ? '/onboarding' : '/app/overview')}
      />
    );
  } else if (route.name === 'superadmin') {
    view = <SuperAdminView onNavigate={navigate} />;
  } else if (route.name === 'shops') {
    if (!user) {
      view = <AuthPage initialMode="signin" onNavigate={navigate} onSuccess={() => navigate('/shops')} />;
    } else {
      view = <ShopSelectorPage onNavigate={navigate} />;
    }
  } else if (route.name === 'onboarding') {
    if (!user) {
      view = <AuthPage initialMode="signup" onNavigate={navigate} onSuccess={() => navigate('/onboarding')} />;
    } else {
      view = (
        <OnboardingWizard
          onComplete={() => navigate('/app/overview')}
          onCancel={shops.length > 0 ? () => navigate('/app/overview') : undefined}
          onPreviewGallery={(slug) => navigate(`/s/${slug}`)}
          onOpenHub={() => {
            clearActiveSelection();
            navigate('/shops');
          }}
        />
      );
    }
  } else if (route.name === 'app') {
    if (!user) {
      const returnPath = `/app/${route.tab}`;
      view = <AuthPage initialMode="signin" onNavigate={navigate} onSuccess={() => navigate(returnPath)} />;
    } else if (loadingShops || !shopsLoaded) {
      view = <RouteFallback label="Finding your boutiques..." />;
    } else if (shops.length === 0 && incompleteShops.length === 0) {
      view = (
        <OnboardingWizard
          onComplete={() => navigate('/app/overview')}
          onPreviewGallery={(slug) => navigate(`/s/${slug}`)}
          onOpenHub={() => navigate('/shops')}
        />
      );
    } else if (shops.length === 0 && incompleteShops.length > 0) {
      view = <ShopSelectorPage onNavigate={navigate} />;
    } else if (!hasExplicitSelection && (shops.length > 1 || incompleteShops.length > 0)) {
      view = <ShopSelectorPage onNavigate={navigate} />;
    } else {
      view = <AppShell activeTab={route.tab} onNavigate={navigate} />;
    }
  } else if (route.name === 'not_found') {
    view = <NotFoundPage path={route.path} isSignedIn={Boolean(user)} onNavigate={navigate} />;
  }

  return (
    <>
      <Suspense fallback={<RouteFallback />}>{view}</Suspense>
      <OfflineBanner />
    </>
  );
}
