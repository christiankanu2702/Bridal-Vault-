import { ArrowLeft, ArrowRight } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

interface NotFoundPageProps {
  path: string;
  isSignedIn: boolean;
  onNavigate: (path: string) => void;
}

export function NotFoundPage({ path, isSignedIn, onNavigate }: NotFoundPageProps) {
  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#211D19] flex flex-col">
      <header className="border-b border-[#DED4C5] bg-[#FAF7F2]">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="cursor-pointer whitespace-nowrap"
          >
            <BrandLogo className="text-xl" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6357] hover:text-[#211D19] cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Home
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-xl w-full mx-auto px-6 py-16 flex flex-col justify-center text-center">
        <p className="font-mono text-xs text-[#8C6D38] tabular-nums mb-2">404</p>
        <h1 className="font-display text-4xl font-semibold text-[#211D19] [text-wrap:balance]">
          Page not found
        </h1>
        <p className="mt-3 text-sm text-[#6E6357] leading-relaxed">
          We could not find <code className="font-mono text-xs text-[#211D19]">{path}</code>. Choose one of the destinations below to get back on track.
        </p>

        <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate(isSignedIn ? '/shops' : '/')}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer whitespace-nowrap"
          >
            {isSignedIn ? 'Open My boutiques' : 'Return home'}
            <ArrowRight className="w-4 h-4" />
          </button>
          {isSignedIn && (
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-6 py-3 text-sm font-medium border border-[#DED4C5] text-[#211D19] hover:bg-[#F3EDE3] transition-colors cursor-pointer whitespace-nowrap"
            >
              Landing page
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
