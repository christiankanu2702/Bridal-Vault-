import { useState, type FormEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { ImageWithFallback } from '../components/ImageWithFallback';
import { useAuth } from '../hooks/useAuth';
import { EDITORIAL_ASSETS } from '../lib/assets';

interface AuthPageProps {
  initialMode?: 'signin' | 'signup';
  onSuccess: () => void;
  onNavigate: (path: string) => void;
}

export function AuthPage({ initialMode = 'signin', onSuccess, onNavigate }: AuthPageProps) {
  const { signInWithGoogle, signInEmail, signUpEmail } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'signup') {
        await signUpEmail(email, password, displayName);
      } else {
        await signInEmail(email, password);
      }
      onSuccess();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          'Email/Password sign-in is not yet enabled in the Firebase Console for this project. Enable Email/Password under Authentication → Sign-in method, or continue with Google.'
        );
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setError('Invalid email or password. Please verify your credentials and try again.');
      } else if (code === 'auth/email-already-in-use') {
        setError('An account with this email already exists. Switch to Sign in.');
      } else if (code === 'auth/weak-password') {
        setError('Password must be at least 6 characters.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to complete sign-in.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    setError('');
    setBusy(true);
    try {
      await signInWithGoogle();
      onSuccess();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] grid grid-cols-1 lg:grid-cols-12">
      <div className="lg:col-span-6 flex flex-col justify-between p-6 sm:p-10 lg:p-14">
        <div className="flex items-center justify-between">
          <button
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#6E6357] hover:text-[#211D19] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to overview
          </button>
          <BrandLogo className="text-xl" />
        </div>

        <div className="max-w-md w-full mx-auto my-12">
          <h1 className="font-display text-4xl font-semibold text-[#211D19]">
            {mode === 'signin' ? 'Sign in to your boutique' : 'Create your boutique account'}
          </h1>
          <p className="mt-2 text-sm text-[#6E6357]">
            {mode === 'signin'
              ? 'Access reception, inventory, ledger entries, and your public gallery.'
              : 'Authenticate first, then configure your shop defaults in the onboarding wizard.'}
          </p>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGoogle()}
            className="mt-8 w-full py-3 px-4 border border-[#211D19] bg-[#FFFFFF] text-[#211D19] text-sm font-medium hover:bg-[#F3EDE3] transition-colors flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            Continue with Google
          </button>

          <div className="my-6 flex items-center gap-3 text-xs text-[#6E6357]">
            <div className="h-px flex-1 bg-[#DED4C5]" />
            <span>or with email</span>
            <div className="h-px flex-1 bg-[#DED4C5]" />
          </div>

          <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1.5" htmlFor="auth-name">
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Amara Okafor"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5] text-[#211D19] focus:border-[#8C6D38] focus:outline-none"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1.5" htmlFor="auth-email">
                Work email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@boutique.com"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5] text-[#211D19] focus:border-[#8C6D38] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1.5" htmlFor="auth-password">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5] text-[#211D19] focus:border-[#8C6D38] focus:outline-none"
              />
            </div>

            {error && (
              <div className="p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24] leading-relaxed" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 px-4 bg-[#211D19] text-[#FAF7F2] text-sm font-medium hover:bg-[#3E362E] transition-colors cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Authenticating...' : mode === 'signin' ? 'Sign in with email' : 'Create account'}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-[#6E6357]">
            {mode === 'signin' ? 'New boutique on BridalVault?' : 'Already have an account?'}{' '}
            <button
              onClick={() => {
                setMode(mode === 'signin' ? 'signup' : 'signin');
                setError('');
              }}
              className="font-medium text-[#211D19] underline underline-offset-4 hover:text-[#8C6D38] cursor-pointer"
            >
              {mode === 'signin' ? 'Create shop account' : 'Sign in instead'}
            </button>
          </p>
        </div>

        <p className="text-xs text-[#6E6357]">
          Protected by Firebase Authentication and tenant-scoped Firestore security rules.
        </p>
      </div>

      <div className="hidden lg:block lg:col-span-6 border-l border-[#DED4C5] bg-[#F3EDE3]">
        <ImageWithFallback
          src={EDITORIAL_ASSETS.gownLaceDetail}
          alt="Close-up of ivory Alencon lace bridal bodice and pearl button back closure"
          fallbackTitle="Bridal Lace Archival Detail"
          className="w-full h-full object-cover"
        />
      </div>
    </div>
  );
}
