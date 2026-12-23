import { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, FileText, Shield } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { useAuth } from '../hooks/useAuth';
import {
  listBillingSubmissions,
  superAdminListAllShops,
  superAdminReviewBilling,
  superAdminUpdateShop,
} from '../services/shopService';
import { formatBytes, formatMoney, humanizeLabel, safeExternalUrl } from '../lib/format';
import { PLAN_CATALOG, type BillingSubmission, type PlanTier, type Shop, type ShopStatus } from '../types/contracts';

interface SuperAdminViewProps {
  onNavigate: (path: string) => void;
}

export function SuperAdminView({ onNavigate }: SuperAdminViewProps) {
  const { isSuperAdmin } = useAuth();
  const [shops, setShops] = useState<Shop[]>([]);
  const [submissionsByShop, setSubmissionsByShop] = useState<Record<string, BillingSubmission[]>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      const list = await superAdminListAllShops();
      setShops(list);
      const map: Record<string, BillingSubmission[]> = {};
      for (const s of list) {
        map[s.id] = await listBillingSubmissions(s.id).catch(() => []);
      }
      setSubmissionsByShop(map);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load platform shops.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isSuperAdmin) {
      void refresh();
    } else {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  if (!isSuperAdmin) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-6">
        <div className="max-w-md w-full border border-[#DED4C5] bg-[#FFFFFF] p-8 space-y-4 text-center">
          <Shield className="w-8 h-8 text-[#8C6D38] mx-auto" />
          <h1 className="font-display text-3xl font-semibold text-[#211D19]">Platform access required</h1>
          <p className="text-sm text-[#6E6357]">
            The SuperAdmin console requires the server-verified <code>superAdmin: true</code> Firebase custom claim. Owners cannot self-elevate.
          </p>
          <button
            onClick={() => onNavigate('/shops')}
            className="px-5 py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer"
          >
            Open My boutiques
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#211D19]">
      <header className="border-b border-[#DED4C5] bg-[#FAF7F2]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <BrandLogo />
          <div className="flex items-center gap-4">
            <button
              onClick={() => onNavigate('/shops')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6357] hover:text-[#211D19] cursor-pointer whitespace-nowrap"
            >
              My boutiques
            </button>
            <button
              onClick={() => onNavigate('/app/overview')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6357] hover:text-[#211D19] cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to workspace
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-10 space-y-6">
        <div>
          <p className="text-xs font-medium text-[#8C6D38]">Platform administration</p>
          <h1 className="font-display text-4xl font-semibold text-[#211D19] mt-1">
            Tenants, quotas &amp; billing approvals
          </h1>
        </div>

        {error && <div className="p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]">{error}</div>}
        {notice && <div className="p-3 border border-[#8C6D38]/40 bg-[#FBF6EC] text-xs text-[#211D19]">{notice}</div>}

        {loading ? (
          <div className="h-40 bg-[#E8DFD2]/40 animate-pulse" />
        ) : (
          <div className="space-y-6">
            {shops.map((shop) => {
              const subs = submissionsByShop[shop.id] || [];
              return (
                <div key={shop.id} className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                      <p className="font-mono text-xs text-[#8C6D38]">{shop.id} · /s/{shop.slug}</p>
                      <h2 className="font-display text-2xl font-semibold text-[#211D19]">{shop.name}</h2>
                      <p className="text-xs text-[#6E6357] font-mono tabular-nums mt-0.5">
                        Storage: {formatBytes(shop.usage.storageBytesUsed)} / {formatBytes(shop.quotas.storageBytesLimit)} · AI Checks: {shop.usage.monthlyAiChecksUsed} / {shop.quotas.monthlyAiChecksLimit}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <select
                        value={shop.status}
                        onChange={(e) =>
                          void superAdminUpdateShop({ shopId: shop.id, status: e.target.value as ShopStatus }).then(async () => {
                            setNotice(`Updated status for ${shop.name}.`);
                            await refresh();
                          })
                        }
                        className="px-3 py-1.5 border border-[#DED4C5] bg-[#FAF7F2]"
                      >
                        <option value="trial">Trial</option>
                        <option value="active">Active</option>
                        <option value="suspended">Suspended</option>
                      </select>
                      <select
                        value={shop.planTier}
                        onChange={(e) =>
                          void superAdminUpdateShop({ shopId: shop.id, planTier: e.target.value as PlanTier }).then(async () => {
                            setNotice(`Updated plan tier for ${shop.name}.`);
                            await refresh();
                          })
                        }
                        className="px-3 py-1.5 border border-[#DED4C5] bg-[#FAF7F2]"
                      >
                        {Object.entries(PLAN_CATALOG).map(([key, plan]) => (
                          <option key={key} value={key}>
                            {plan.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {subs.length > 0 && (
                    <div className="border-t border-[#E8DFD2] pt-3 space-y-2">
                      <p className="text-xs font-medium text-[#3E362E]">Billing proof submissions</p>
                      {subs.map((sub) => {
                        const safeProofUrl = safeExternalUrl(sub.proofDriveUrl);
                        return (
                        <div key={sub.id} className="flex flex-wrap items-center justify-between gap-3 text-xs bg-[#FAF7F2] p-3 border border-[#E8DFD2]">
                          <span className="flex flex-wrap items-center gap-2">
                            <span>
                              <strong>{PLAN_CATALOG[sub.planTierRequested]?.name}</strong> ·{' '}
                              <span className="font-mono tabular-nums">{formatMoney(sub.amountMinor, sub.currency)}</span> · Ref: <span className="font-mono">{sub.reference}</span> · {humanizeLabel(sub.status)}
                            </span>
                            {safeProofUrl && (
                              <a
                                href={safeProofUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#8C6D38] hover:underline underline-offset-4"
                              >
                                {sub.proofMimeType === 'application/pdf' ? (
                                  <>
                                    <FileText className="w-3.5 h-3.5" />
                                    Open PDF
                                  </>
                                ) : (
                                  <>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    View receipt
                                  </>
                                )}
                              </a>
                            )}
                          </span>
                          {sub.status === 'pending_verification' && (
                            <div className="flex gap-2">
                              <button
                                onClick={() =>
                                  void superAdminReviewBilling({
                                    shopId: shop.id,
                                    submissionId: sub.id,
                                    status: 'verified',
                                    approvePlanTier: sub.planTierRequested,
                                  }).then(async () => {
                                    setNotice(`Approved billing proof for ${shop.name}.`);
                                    await refresh();
                                  })
                                }
                                className="px-3 py-1 bg-[#211D19] text-[#FAF7F2] cursor-pointer"
                              >
                                Approve &amp; activate
                              </button>
                              <button
                                onClick={() =>
                                  void superAdminReviewBilling({
                                    shopId: shop.id,
                                    submissionId: sub.id,
                                    status: 'rejected',
                                  }).then(refresh)
                                }
                                className="px-3 py-1 border border-[#8F2D24] text-[#8F2D24] cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
