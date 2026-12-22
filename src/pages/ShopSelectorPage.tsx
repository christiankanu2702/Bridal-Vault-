import { useState, type FormEvent } from 'react';
import { ArrowRight, Check, Copy, LogOut, Plus, RefreshCw, Shield } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { useAuth } from '../hooks/useAuth';

interface ShopSelectorPageProps {
  onNavigate: (path: string) => void;
}

export function ShopSelectorPage({ onNavigate }: ShopSelectorPageProps) {
  const {
    user,
    shops,
    incompleteShops,
    loadingShops,
    discoveryWarning,
    isSuperAdmin,
    enterShop,
    joinShopById,
    completeShopSetup,
    refreshShops,
    signOut,
  } = useAuth();

  const [joinId, setJoinId] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [repairBusyId, setRepairBusyId] = useState<string | null>(null);
  const [repairError, setRepairError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleCopyId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard may be blocked in some browsers
    }
  }

  async function handleJoinSubmit(e: FormEvent) {
    e.preventDefault();
    setJoinError('');
    setJoinBusy(true);
    try {
      const res = await joinShopById(joinId);
      if (!res.ok) {
        setJoinError(res.error || 'Unable to join that boutique.');
        return;
      }
      onNavigate('/app/overview');
    } finally {
      setJoinBusy(false);
    }
  }

  async function handleCompleteSetup(shopId: string) {
    setRepairError('');
    setRepairBusyId(shopId);
    try {
      const res = await completeShopSetup(shopId);
      if (!res.ok) {
        setRepairError(res.error || 'Unable to finish setup for this boutique.');
        return;
      }
      onNavigate('/app/overview');
    } finally {
      setRepairBusyId(null);
    }
  }

  const totalCount = shops.length + incompleteShops.length;

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#211D19]">
      <header className="border-b border-[#DED4C5] bg-[#FAF7F2] sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="cursor-pointer whitespace-nowrap shrink-0"
          >
            <BrandLogo className="text-xl" />
          </button>

          <div className="flex items-center gap-4 text-xs text-[#6E6357] min-w-0">
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('/superadmin')}
                className="inline-flex items-center gap-1.5 text-[#8C6D38] hover:text-[#211D19] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Shield className="w-3.5 h-3.5" />
                SuperAdmin
              </button>
            )}
            <span className="hidden sm:inline truncate max-w-[220px]">{user?.email}</span>
            <button
              type="button"
              onClick={() => void signOut().then(() => onNavigate('/'))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#DED4C5] text-[#211D19] hover:bg-[#F3EDE3] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10 sm:py-14">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-[#DED4C5]">
          <div>
            <p className="text-xs font-medium text-[#8C6D38] mb-2">Workspace hub</p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#211D19] [text-wrap:balance]">
              My boutiques
            </h1>
            <p className="mt-2 text-sm text-[#6E6357] max-w-xl">
              Choose a boutique to enter its reception desk, inventory, bookings, and ledger—or create a new workspace.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={loadingShops}
              onClick={() => void refreshShops()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border border-[#DED4C5] bg-[#FFFFFF] text-[#211D19] hover:bg-[#F3EDE3] transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingShops ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/onboarding')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Create boutique
            </button>
          </div>
        </div>

        {discoveryWarning && (
          <div className="mt-6 p-3 border border-[#8C6D38]/40 bg-[#F3EDE3]/70 text-xs text-[#3E362E]" role="status">
            {discoveryWarning}
          </div>
        )}

        {repairError && (
          <div className="mt-6 p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]" role="alert">
            {repairError}
          </div>
        )}

        {loadingShops ? (
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-5" aria-busy="true">
            {[1, 2].map((i) => (
              <div key={i} className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-4">
                <div className="h-6 w-48 bg-[#E8DFD2]/60 animate-pulse" />
                <div className="h-4 w-64 bg-[#E8DFD2]/40 animate-pulse" />
                <div className="h-10 w-36 bg-[#E8DFD2]/50 animate-pulse" />
              </div>
            ))}
          </div>
        ) : totalCount === 0 ? (
          <div className="mt-8 border border-[#DED4C5] bg-[#FFFFFF] p-8 sm:p-10 text-center">
            <h2 className="font-display text-2xl font-semibold text-[#211D19]">No boutiques linked yet</h2>
            <p className="mt-2 text-sm text-[#6E6357] max-w-md mx-auto">
              Create your first bridal rental boutique to configure currency, buffer days, and receipts—or enter an invited Shop ID below.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/onboarding')}
              className="mt-6 inline-flex items-center gap-2 px-6 py-3 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer"
            >
              Create your first boutique
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="mt-8 space-y-8">
            {shops.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-semibold text-[#211D19]">Active boutiques</h2>
                  <span className="text-xs text-[#6E6357] font-mono tabular-nums">
                    {shops.length} {shops.length === 1 ? 'workspace' : 'workspaces'}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {shops.map(({ shop, role }) => (
                    <article
                      key={shop.id}
                      className="border border-[#DED4C5] bg-[#FFFFFF] p-6 flex flex-col justify-between gap-6"
                    >
                      <div>
                        <p className="text-xs text-[#6E6357]">
                          <span className="capitalize text-[#8C6D38] font-medium">{role}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="capitalize">{shop.status}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">{shop.currency}</span>
                        </p>
                        <h3 className="mt-2 font-display text-2xl font-semibold text-[#211D19]">
                          {shop.name}
                        </h3>
                        <p className="mt-1 text-xs text-[#6E6357]">
                          {[shop.city, shop.regionState, shop.country].filter(Boolean).join(', ') || 'Location not set'}
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono">{shop.timezone}</span>
                        </p>

                        <div className="mt-4 pt-4 border-t border-[#E8DFD2] flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <span className="text-[#6E6357]">Shop ID: </span>
                            <span className="font-mono text-[#3E362E] truncate inline-block max-w-[200px] align-bottom">
                              {shop.id}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopyId(shop.id)}
                            className="inline-flex items-center gap-1 text-[#6E6357] hover:text-[#211D19] cursor-pointer whitespace-nowrap shrink-0"
                            aria-label={`Copy Shop ID for ${shop.name}`}
                          >
                            {copiedId === shop.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#8C6D38]" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                Copy ID
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            enterShop(shop.id);
                            onNavigate('/app/overview');
                          }}
                          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Enter boutique
                          <ArrowRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate(`/s/${shop.slug}`)}
                          className="px-4 py-2.5 text-xs font-medium border border-[#DED4C5] text-[#3E362E] hover:bg-[#F3EDE3] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          /s/{shop.slug}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {incompleteShops.length > 0 && (
              <section>
                <div className="mb-4">
                  <h2 className="text-sm font-semibold text-[#211D19]">Interrupted setup</h2>
                  <p className="text-xs text-[#6E6357] mt-0.5">
                    These boutiques belong to your account but still need their owner access finalized before entering.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {incompleteShops.map((shop) => (
                    <article
                      key={shop.id}
                      className="border border-[#8C6D38]/50 bg-[#F3EDE3]/60 p-6 flex flex-col justify-between gap-5"
                    >
                      <div>
                        <p className="text-xs text-[#8C6D38] font-medium">Setup incomplete</p>
                        <h3 className="mt-1.5 font-display text-2xl font-semibold text-[#211D19]">
                          {shop.name}
                        </h3>
                        <p className="mt-1 text-xs font-mono text-[#6E6357] break-all">{shop.id}</p>
                      </div>
                      <button
                        type="button"
                        disabled={repairBusyId === shop.id}
                        onClick={() => void handleCompleteSetup(shop.id)}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {repairBusyId === shop.id ? 'Finishing setup...' : 'Finish setup & enter'}
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* Join by Shop ID */}
        <section className="mt-12 pt-8 border-t border-[#DED4C5]">
          <h2 className="text-sm font-semibold text-[#211D19]">Invited staff? Join by Shop ID</h2>
          <p className="mt-1 text-xs text-[#6E6357]">
            If a boutique owner added your account, enter their Shop ID below to verify access and open it here.
          </p>
          <form onSubmit={(e) => void handleJoinSubmit(e)} className="mt-4 flex flex-col sm:flex-row gap-3 max-w-2xl">
            <input
              type="text"
              value={joinId}
              onChange={(e) => {
                setJoinId(e.target.value);
                if (joinError) setJoinError('');
              }}
              placeholder="shop_maison_aurelia_..."
              aria-label="Shop ID"
              className="flex-1 px-3.5 py-2.5 text-sm font-mono bg-[#FFFFFF] border border-[#DED4C5] text-[#211D19] focus:border-[#8C6D38] focus:outline-none"
            />
            <button
              type="submit"
              disabled={joinBusy || !joinId.trim()}
              className="px-5 py-2.5 text-sm font-medium border border-[#211D19] text-[#211D19] hover:bg-[#F3EDE3] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {joinBusy ? 'Checking access...' : 'Verify & enter shop'}
            </button>
          </form>
          {joinError && (
            <div className="mt-3 max-w-2xl p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]" role="alert">
              {joinError}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
