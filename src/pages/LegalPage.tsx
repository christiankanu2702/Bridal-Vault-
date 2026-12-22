import { ArrowLeft } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

interface LegalPageProps {
  kind: 'privacy' | 'terms';
  onNavigate: (path: string) => void;
}

export function LegalPage({ kind, onNavigate }: LegalPageProps) {
  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#211D19]">
      <header className="border-b border-[#DED4C5] bg-[#FAF7F2]">
        <div className="max-w-3xl mx-auto px-6 h-16 flex items-center justify-between">
          <BrandLogo />
          <button
            onClick={() => {
              if (window.history.length > 1) {
                window.history.back();
              } else {
                onNavigate('/');
              }
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6357] hover:text-[#211D19] cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-6 py-12 space-y-6">
        <p className="text-xs font-medium text-[#8C6D38]">Legal documentation</p>
        <h1 className="font-display text-4xl font-semibold text-[#211D19]">
          {kind === 'privacy' ? 'Privacy Policy & Tenant Data Handling' : 'Terms of Service'}
        </h1>
        <div className="text-sm text-[#3E362E] leading-relaxed space-y-4 border-t border-[#DED4C5] pt-6">
          {kind === 'privacy' ? (
            <>
              <p>
                BridalVault enforces strict multi-tenant data isolation under each boutique&apos;s root namespace (<code>shops/&#123;shopId&#125;</code>). Customer contact records, bookings, internal pricing, staff notes, and bank-transfer proofs are accessible solely to authorized shop members and platform administrators.
              </p>
              <p>
                Public shop galleries (<code>/s/&#123;slug&#125;</code>) expose only explicitly published catalog items and date-first availability projections. Private booking payment proofs are routed to private Cloud Storage prefixes and never served publicly.
              </p>
              <p>
                Condition inspection photos submitted to the optional server-side Vision check are processed with zero server-side prompt retention (<code>store: false</code>) and never auto-post charges without human staff confirmation.
              </p>
              <p>
                Shop owners may export their records in CSV/JSON format and submit a data-retention deletion request from Settings &amp; Billing at any time.
              </p>
            </>
          ) : (
            <>
              <p>
                Boutique owners are responsible for accurate rental pricing, caution-deposit policies, agreement templates, and verification of bank-transfer proofs before releasing garments or issuing deposit refunds.
              </p>
              <p>
                Posted ledger entries and operational audit logs are append-only to maintain an auditable chain of custody. Plan quotas, billing state transitions, and deposit-cap invariants are enforced server-side.
              </p>
              <p>
                Platform administrators may suspend stores whose billing submissions remain unverified past renewal or upon verified policy breaches. Suspended stores render a non-leaking availability notice without exposing private records.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
