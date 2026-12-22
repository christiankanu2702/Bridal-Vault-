import { useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { ImageWithFallback } from '../components/ImageWithFallback';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { EDITORIAL_ASSETS } from '../lib/assets';

import type { ShopMembershipEntry } from '../hooks/useAuth';

interface LandingPageProps {
  isSignedIn: boolean;
  shops?: ShopMembershipEntry[];
  incompleteCount?: number;
  onNavigate: (path: string) => void;
}

export function LandingPage({ isSignedIn, shops = [], incompleteCount = 0, onNavigate }: LandingPageProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const totalCount = shops.length + incompleteCount;
  const primaryLabel = !isSignedIn
    ? 'Sign in'
    : totalCount === 0
      ? 'Create shop'
      : shops.length === 1 && incompleteCount === 0
        ? `Enter ${shops[0].shop.name}`
        : `My boutiques (${totalCount})`;
  const primaryTarget = !isSignedIn
    ? '/auth'
    : totalCount === 0
      ? '/onboarding'
      : shops.length === 1 && incompleteCount === 0
        ? '/app/overview'
        : '/shops';
  const primaryHeroLabel = !isSignedIn
    ? 'Create shop'
    : totalCount === 0
      ? 'Create your boutique'
      : shops.length === 1 && incompleteCount === 0
        ? `Enter ${shops[0].shop.name}`
        : `Open My boutiques (${totalCount})`;
  const primaryHeroTarget = !isSignedIn ? '/auth?mode=signup' : primaryTarget;

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#211D19]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="w-full border-b border-[#DED4C5] bg-[#FAF7F2]/95 sticky top-0 z-30 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="whitespace-nowrap shrink-0"
          >
            <BrandLogo />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#3E362E]">
            <a href="#workflow" className="hover:text-[#211D19] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#ledger" className="hover:text-[#211D19] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Ledger
            </a>
            <a href="#receipts" className="hover:text-[#211D19] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Receipts
            </a>
            <a href="#galleries" className="hover:text-[#211D19] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Galleries
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => onNavigate(primaryTarget)}
              className="px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer whitespace-nowrap shrink-0 max-w-[180px] truncate"
            >
              {primaryLabel}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-controls="landing-mobile-menu"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="md:hidden p-2 text-[#211D19] border border-[#DED4C5] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
        {mobileMenuOpen && (
          <nav
            id="landing-mobile-menu"
            aria-label="Mobile"
            className="md:hidden border-t border-[#DED4C5] bg-[#FAF7F2] px-6 py-4 flex flex-col gap-3 text-sm font-medium text-[#3E362E]"
          >
            <a href="#workflow" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#211D19]">
              Workflow
            </a>
            <a href="#ledger" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#211D19]">
              Ledger
            </a>
            <a href="#receipts" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#211D19]">
              Receipts
            </a>
            <a href="#galleries" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#211D19]">
              Galleries
            </a>
            <div className="pt-2 border-t border-[#DED4C5] flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate(isSignedIn ? '/shops' : '/auth?mode=signup');
                }}
                className="text-left py-1.5 text-[#8C6D38] cursor-pointer"
              >
                {isSignedIn ? 'My boutiques' : 'Create shop'}
              </button>
            </div>
          </nav>
        )}
      </header>

      {/* Hero Split */}
      <section className="max-w-7xl mx-auto px-6 py-12 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-5 flex flex-col justify-center">
            <p className="text-xs font-medium tracking-wide text-[#8C6D38] mb-4">
              Bridal &amp; event-wear rental operations
            </p>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-semibold leading-[1.08] tracking-tight text-[#211D19] [text-wrap:balance]">
              Every gown, buffer day, and caution deposit accounted for.
            </h1>
            <p className="mt-5 text-base text-[#3E362E] leading-relaxed max-w-[46ch]">
              BridalVault pairs a calm desktop reception desk with an installable mobile check-in app—built strictly on verified records for QR/SKU tracking, buffer-aware scheduling, split ledgers, and public boutique galleries.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                onClick={() => onNavigate(primaryHeroTarget)}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer whitespace-nowrap"
              >
                {primaryHeroLabel}
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => onNavigate(!isSignedIn ? '/auth' : totalCount > 0 ? '/onboarding' : '/shops')}
                className="px-6 py-3 text-sm font-medium border border-[#DED4C5] text-[#211D19] hover:bg-[#F3EDE3] transition-colors cursor-pointer whitespace-nowrap"
              >
                {isSignedIn ? (totalCount > 0 ? 'Create another shop' : 'Open My boutiques') : 'Sign in'}
              </button>
              <PWAInstallButton />
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="w-full h-full min-h-[320px] lg:min-h-[460px] overflow-hidden border border-[#DED4C5] bg-[#F3EDE3]">
              <ImageWithFallback
                src={EDITORIAL_ASSETS.heroAtelier}
                alt="Sunlit bridal rental showroom with silk satin gowns on brushed brass garment racks"
                fallbackTitle="BridalVault Atelier Showroom"
                loading="eager"
                fetchPriority="high"
                className="w-full h-full object-cover object-center"
              />
            </div>
          </div>
        </div>

        {/* Full-width Operational Principles Strip */}
        <div className="mt-12 pt-8 border-t border-[#DED4C5] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          <div>
            <p className="font-mono text-xs text-[#8C6D38] tabular-nums">01</p>
            <h2 className="mt-1 text-sm font-semibold text-[#211D19]">QR &amp; SKU check-ins</h2>
            <p className="mt-1.5 text-sm text-[#6E6357] leading-relaxed">
              Deterministic garment codes, A4 or thermal label sheets, and partial bundle check-out/return.
            </p>
          </div>
          <div>
            <p className="font-mono text-xs text-[#8C6D38] tabular-nums">02</p>
            <h2 className="mt-1 text-sm font-semibold text-[#211D19]">Buffer-day conflict guard</h2>
            <p className="mt-1.5 text-sm text-[#6E6357] leading-relaxed">
              Blocks overlapping fittings or rentals across cleaning and alteration buffers unless an owner records an audited override.
            </p>
          </div>
          <div>
            <p className="font-mono text-xs text-[#8C6D38] tabular-nums">03</p>
            <h2 className="mt-1 text-sm font-semibold text-[#211D19]">Split deposit ledger</h2>
            <p className="mt-1.5 text-sm text-[#6E6357] leading-relaxed">
              Separates rental income from refundable caution deposits with currency locks and hard refund-cap enforcement.
            </p>
          </div>
          <div>
            <p className="font-mono text-xs text-[#8C6D38] tabular-nums">04</p>
            <h2 className="mt-1 text-sm font-semibold text-[#211D19]">Public shop gallery</h2>
            <p className="mt-1.5 text-sm text-[#6E6357] leading-relaxed">
              Date-first availability under /s/your-shop exposing only approved catalog fields—never customer PII.
            </p>
          </div>
        </div>
      </section>

      {/* Section: Workflow & Alterations */}
      <section id="workflow" className="border-t border-[#DED4C5] bg-[#F3EDE3]/60">
        <div className="max-w-7xl mx-auto px-6 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-5">
            <div className="aspect-[3/4] overflow-hidden border border-[#DED4C5] bg-[#FAF7F2]">
              <ImageWithFallback
                src={EDITORIAL_ASSETS.gownSilk}
                alt="Architectural ivory duchess satin bridal gown displayed on matte mannequin"
                fallbackTitle="Duchess Satin Gown"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
          <div className="lg:col-span-7">
            <p className="text-xs font-medium text-[#8C6D38] tracking-wide mb-3">Inventory &amp; lifecycle</p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#211D19] leading-tight [text-wrap:balance]">
              Track one-of-a-kind gowns alongside veils, pins, and garment bags.
            </h2>
            <p className="mt-4 text-base text-[#3E362E] leading-relaxed max-w-[58ch]">
              Mix unique serialized garments with quantity-tracked accessories and multi-piece bundles. Paste spreadsheet rows with strict row-level validation errors—zero silent defaults or fabricated SKUs.
            </p>

            <div className="mt-8 border-t border-[#DED4C5]">
              {[
                { k: 'States tracked', v: 'available · soft hold · reserved · out · cleaning · alterations · damaged · retired' },
                { k: 'Roles & isolation', v: 'Tenant-scoped under shops/{shopId} with owner, staff, tailor, and cleaner permissions' },
                { k: 'Condition photos', v: 'Guided hem, zipper, bodice, and train slots compressed before upload; manual checklist always available' },
              ].map((row) => (
                <div key={row.k} className="py-4 border-b border-[#DED4C5] grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <span className="text-sm font-medium text-[#211D19]">{row.k}</span>
                  <span className="sm:col-span-2 text-sm text-[#6E6357]">{row.v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section: Split Ledger & Receipts */}
      <section id="ledger" className="border-t border-[#DED4C5] bg-[#FAF7F2]">
        <div className="max-w-7xl mx-auto px-6 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 order-2 lg:order-1">
            <p className="text-xs font-medium text-[#8C6D38] tracking-wide mb-3">Accounting discipline</p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#211D19] leading-tight [text-wrap:balance]">
              Clean separation between rental revenue and held caution deposits.
            </h2>
            <p className="mt-4 text-base text-[#3E362E] leading-relaxed max-w-[56ch]">
              Every entry locks its ISO currency at write time and begins in pending verification until reviewed. Refund and forfeiture totals cannot exceed verified deposits without an explicit, audited owner override.
            </p>

            <div id="receipts" className="mt-8 border border-[#DED4C5] bg-[#FFFFFF]">
              <div className="px-5 py-3 border-b border-[#DED4C5] flex items-center justify-between text-xs text-[#6E6357]">
                <span>Example ledger structure (illustrative schema only)</span>
                <span className="font-mono">currency-locked</span>
              </div>
              <div className="divide-y divide-[#E8DFD2] text-sm">
                {[
                  { type: 'rental', rule: 'Booking hire charge', status: 'Verified independently' },
                  { type: 'deposit', rule: 'Refundable caution hold', status: 'Caps refund + forfeiture' },
                  { type: 'refund', rule: 'Post-inspection return', status: 'Blocked if > verified deposit' },
                  { type: 'forfeiture', rule: 'Confirmed damage deduction', status: 'Requires human sign-off' },
                ].map((item) => (
                  <div key={item.type} className="px-5 py-3 grid grid-cols-3 gap-3 items-center">
                    <span className="font-mono text-xs text-[#211D19]">{item.type}</span>
                    <span className="text-[#3E362E] text-xs">{item.rule}</span>
                    <span className="text-[#6E6357] text-xs text-right">{item.status}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 order-1 lg:order-2 grid grid-cols-1 gap-6">
            <div className="aspect-[4/3] overflow-hidden border border-[#DED4C5] bg-[#F3EDE3]">
              <ImageWithFallback
                src={EDITORIAL_ASSETS.receptionDesk}
                alt="Minimalist travertine reception desk holding linen ledger folio and brass measuring tape"
                fallbackTitle="Reception Ledger Table"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="aspect-[4/3] overflow-hidden border border-[#DED4C5] bg-[#F3EDE3]">
              <ImageWithFallback
                src={EDITORIAL_ASSETS.accessoriesTray}
                alt="Bridal veil, pearl hairpins, satin gloves, and unbranded linen garment bag tag on travertine tray"
                fallbackTitle="Accessories & Garment Bag Tag"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Section: Public Galleries */}
      <section id="galleries" className="border-t border-[#DED4C5] bg-[#211D19] text-[#FAF7F2]">
        <div className="max-w-7xl mx-auto px-6 py-16 lg:py-20 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#C6A46C] tracking-wide mb-3">Ready for launch</p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold leading-tight [text-wrap:balance]">
              Publish your date-first gallery only after your rules are complete.
            </h2>
            <p className="mt-3 text-sm text-[#DED4C5] leading-relaxed">
              Toggle exact pricing or quote-only per item, download printable QR cards, and keep private transfer proofs routed securely away from public reads. Print receipts in A4/PDF or compact thermal format with photos on or off.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              onClick={() => onNavigate(isSignedIn ? '/app/overview' : '/auth?mode=signup')}
              className="px-6 py-3 text-sm font-medium bg-[#FAF7F2] text-[#211D19] hover:bg-[#F3EDE3] transition-colors cursor-pointer whitespace-nowrap"
            >
              Create boutique workspace
            </button>
          </div>
        </div>
      </section>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#DED4C5] bg-[#FAF7F2]">
        <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#6E6357]">
          <span>&copy; {new Date().getFullYear()} BridalVault. Multi-tenant bridal rental operations.</span>
          <div className="flex items-center gap-6">
            <button
              onClick={() => onNavigate('/legal/privacy')}
              className="hover:text-[#211D19] underline-offset-4 hover:underline cursor-pointer"
            >
              Privacy policy
            </button>
            <button
              onClick={() => onNavigate('/legal/terms')}
              className="hover:text-[#211D19] underline-offset-4 hover:underline cursor-pointer"
            >
              Terms of service
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
