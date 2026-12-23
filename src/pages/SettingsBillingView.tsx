import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Download, ExternalLink, FileText, Upload } from 'lucide-react';
import { QrCodeDisplay } from '../components/QrCodeDisplay';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { GoogleWorkspacePanel } from '../components/GoogleWorkspacePanel';
import { submitBillingProof, updateShopSettings, upsertMembership } from '../services/shopService';
import { uploadPrivateProofToDrive, WorkspaceAuthError } from '../services/googleWorkspaceService';
import {
  connectGoogleWorkspace,
  isWorkspaceConnected,
  subscribeWorkspaceAuth,
} from '../lib/googleWorkspaceAuth';
import { SUPERADMIN_REVIEW_EMAIL } from '../lib/appConfig';
import { preparePaymentProofFile, type PreparedProofFile } from '../lib/image';
import { IS_DEMO_SEED_ENABLED, seedIsolatedDemoRecords } from '../lib/demoSeed';
import { csvEscape, formatBytes, formatMoney, humanizeLabel, majorToMinor, safeExternalUrl, triggerFileDownload } from '../lib/format';
import {
  PLAN_CATALOG,
  isShopReadyToPublish,
  type AuditLog,
  type BillingSubmission,
  type Booking,
  type CatalogItem,
  type LedgerEntry,
  type Membership,
  type PlanTier,
  type Role,
  type Shop,
} from '../types/contracts';

interface SettingsBillingViewProps {
  shop: Shop;
  actorUid: string;
  role: Role;
  items: CatalogItem[];
  bookings: Booking[];
  ledgerEntries: LedgerEntry[];
  memberships: Membership[];
  auditLogs: AuditLog[];
  billingSubmissions: BillingSubmission[];
  onRefresh: () => Promise<void>;
  onNavigate: (path: string) => void;
}

export function SettingsBillingView({
  shop,
  actorUid,
  role,
  items,
  bookings,
  ledgerEntries,
  memberships,
  auditLogs,
  billingSubmissions,
  onRefresh,
  onNavigate,
}: SettingsBillingViewProps) {
  const [subTab, setSubTab] = useState<'gallery' | 'workspace' | 'billing' | 'team' | 'exports' | 'audit'>('gallery');
  const [name, setName] = useState(shop.name);
  const [slug, setSlug] = useState(shop.slug);
  const [bio, setBio] = useState(shop.bio || '');
  const [whatsappNumber, setWhatsappNumber] = useState(shop.whatsappNumber || '');
  const [noindex, setNoindex] = useState(Boolean(shop.noindex));
  const [galleryPublished, setGalleryPublished] = useState(shop.galleryPublished);
  const [agreementTemplate, setAgreementTemplate] = useState(shop.agreementTemplate);
  const [receiptPhotosDefault, setReceiptPhotosDefault] = useState(shop.receiptIncludePhotosDefault);
  const [bufferBefore, setBufferBefore] = useState(shop.bufferDaysBefore);
  const [bufferAfter, setBufferAfter] = useState(shop.bufferDaysAfter);

  // Billing proof upload
  const [planRequested, setPlanRequested] = useState<PlanTier>('boutique_pro');
  const [billAmount, setBillAmount] = useState('79.00');
  const [billRef, setBillRef] = useState('');
  const [billFile, setBillFile] = useState<File | null>(null);
  const [preparedBillProof, setPreparedBillProof] = useState<{
    prepared: PreparedProofFile;
    minor: number;
  } | null>(null);
  const [wsConnected, setWsConnected] = useState(() => isWorkspaceConnected());

  // Staff member invite
  const [memberUid, setMemberUid] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState<Role>('staff');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setWsConnected(isWorkspaceConnected());
    return subscribeWorkspaceAuth(setWsConnected);
  }, []);

  const isOwner = role === 'owner';
  const readiness = isShopReadyToPublish({
    name,
    slug,
    timezone: shop.timezone,
    currency: shop.currency,
    bufferDaysBefore: bufferBefore,
    bufferDaysAfter: bufferAfter,
    agreementTemplate,
  });

  const publicUrl = `${window.location.origin}/s/${shop.slug}`;

  async function handleSaveGallery(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (galleryPublished && !readiness.ready) {
      setError(`Cannot publish /s/${slug} until required defaults are saved: ${readiness.missing.join(', ')}.`);
      return;
    }
    setBusy(true);
    try {
      await updateShopSettings({
        shop,
        actorUid,
        actorRole: role,
        updates: {
          name,
          slug,
          bio,
          whatsappNumber,
          noindex,
          galleryPublished,
          agreementTemplate,
          receiptIncludePhotosDefault: receiptPhotosDefault,
          bufferDaysBefore: bufferBefore,
          bufferDaysAfter: bufferAfter,
        },
      });
      setNotice('Shop settings and gallery configuration saved.');
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadBillingProof(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!billFile) {
      setError('Attach a bank-transfer proof (PDF, JPEG, PNG, or WebP under 5 MB).');
      return;
    }
    const minor = majorToMinor(billAmount);
    if (!minor) {
      setError('Enter a valid transfer amount.');
      return;
    }
    if (!wsConnected) {
      setError('Connect Google Workspace first to upload your payment proof privately to Google Drive.');
      return;
    }
    setBusy(true);
    try {
      const prepared = await preparePaymentProofFile(billFile, 1400, 0.82);
      setPreparedBillProof({ prepared, minor });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to prepare billing proof file.');
    } finally {
      setBusy(false);
    }
  }

  async function executeConfirmedBillingUpload() {
    if (!preparedBillProof) return;
    const { prepared, minor } = preparedBillProof;
    setPreparedBillProof(null);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const driveRes = await uploadPrivateProofToDrive({
        shopName: shop.name,
        folderKind: 'billing_proofs',
        fileName: `${Date.now()}_${billRef.trim().replace(/[^a-zA-Z0-9._-]+/g, '_') || 'billing'}_${prepared.fileName}`,
        blob: prepared.blob,
        mimeType: prepared.mimeType,
        cachedFolderId: shop.driveBillingFolderId,
        shareWithEmail: SUPERADMIN_REVIEW_EMAIL || undefined,
      });

      if (driveRes.folderId !== shop.driveBillingFolderId) {
        await updateShopSettings({
          shop,
          actorUid,
          actorRole: role,
          updates: { driveBillingFolderId: driveRes.folderId },
        }).catch(() => undefined);
      }

      await submitBillingProof({
        shopId: shop.id,
        actorUid,
        planTierRequested: planRequested,
        amountMinor: minor,
        currency: shop.currency,
        reference: billRef,
        driveProof: {
          fileId: driveRes.fileId,
          webViewLink: driveRes.webViewLink,
          mimeType: prepared.mimeType,
          fileName: prepared.fileName,
          sharedWithEmail: driveRes.sharedWithEmail,
        },
      });
      setBillRef('');
      setBillFile(null);
      setNotice(
        driveRes.shareWarning ||
          `Billing proof (${prepared.isPdf ? 'PDF' : 'compressed image'}) saved privately to Google Drive${
            driveRes.sharedWithEmail ? ` and shared view-only with ${driveRes.sharedWithEmail}` : ''
          }. Status is pending verification.`
      );
      await onRefresh();
    } catch (err: unknown) {
      if (err instanceof WorkspaceAuthError) setWsConnected(false);
      setError(err instanceof Error ? err.message : 'Unable to upload billing proof to Google Drive.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (memberships.filter((m) => m.status === 'active').length >= shop.quotas.maxStaffSeats) {
      setError(`Staff seat quota (${shop.quotas.maxStaffSeats}) reached. Upgrade your plan before adding members.`);
      return;
    }
    setBusy(true);
    try {
      await upsertMembership({
        shopId: shop.id,
        actorUid,
        actorRole: role,
        member: {
          uid: memberUid.trim(),
          email: memberEmail.trim(),
          displayName: memberName.trim() || memberEmail.trim(),
          role: memberRole,
          status: 'active',
          createdAt: new Date().toISOString(),
        },
      });
      setMemberUid('');
      setMemberEmail('');
      setMemberName('');
      setNotice('Team membership saved. Share your Shop ID with them so they can open this workspace.');
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to add member.');
    } finally {
      setBusy(false);
    }
  }

  function handleExportJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      shop: { id: shop.id, name: shop.name, slug: shop.slug, currency: shop.currency, timezone: shop.timezone },
      items,
      bookings,
      ledgerEntries,
      auditLogs,
    };
    triggerFileDownload(`${shop.slug}-export.json`, JSON.stringify(payload, null, 2), 'application/json');
  }

  function handleExportLedgerCsv() {
    const header = ['id', 'bookingId', 'type', 'amountMinor', 'currency', 'method', 'reference', 'verificationStatus', 'overrideReason', 'createdAt'];
    const lines = [
      header.join(','),
      ...ledgerEntries.map((e) =>
        [e.id, e.bookingId, e.type, e.amountMinor, e.currency, e.method, e.reference || '', e.verificationStatus, e.overrideReason || '', e.createdAt]
          .map(csvEscape)
          .join(',')
      ),
    ];
    triggerFileDownload(`${shop.slug}-ledger.csv`, lines.join('\n'), 'text/csv');
  }

  async function handleDeletionRequest() {
    setBusy(true);
    try {
      await updateShopSettings({
        shop,
        actorUid,
        actorRole: role,
        updates: { deletionRequestedAt: new Date().toISOString() },
      });
      setNotice('Shop data-retention deletion request recorded for SuperAdmin processing.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#DED4C5] pb-4">
        <div>
          <p className="text-xs font-mono text-[#8C6D38]">Shop ID: {shop.id}</p>
          <h1 className="font-display text-3xl font-semibold text-[#211D19] mt-0.5">Settings, billing &amp; governance</h1>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3EDE3] border border-[#DED4C5]">
          {[
            { id: 'gallery', label: 'Defaults & gallery' },
            { id: 'workspace', label: 'Google Workspace' },
            { id: 'billing', label: 'Plan & billing' },
            { id: 'team', label: 'Team RBAC' },
            { id: 'exports', label: 'Exports & privacy' },
            { id: 'audit', label: 'Audit log' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setSubTab(t.id as typeof subTab);
                setError('');
                setNotice('');
              }}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                subTab === t.id ? 'bg-[#FFFFFF] text-[#211D19]' : 'text-[#6E6357] hover:text-[#211D19]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]">{error}</div>}
      {notice && <div className="p-3 border border-[#8C6D38]/40 bg-[#FBF6EC] text-xs text-[#211D19]">{notice}</div>}

      {/* Defaults & Gallery */}
      {subTab === 'gallery' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={(e) => void handleSaveGallery(e)} className="lg:col-span-8 border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1">Boutique name</label>
                <input disabled={!isOwner} value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#DED4C5]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1">Public slug (/s/&#123;slug&#125;)</label>
                <input disabled={!isOwner} value={slug} onChange={(e) => setSlug(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-[#DED4C5]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1">Buffer days before</label>
                <input disabled={!isOwner} type="number" min={0} max={30} value={bufferBefore} onChange={(e) => setBufferBefore(Number(e.target.value))} className="w-full px-3 py-2 text-sm font-mono border border-[#DED4C5]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1">Buffer days after</label>
                <input disabled={!isOwner} type="number" min={0} max={30} value={bufferAfter} onChange={(e) => setBufferAfter(Number(e.target.value))} className="w-full px-3 py-2 text-sm font-mono border border-[#DED4C5]" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Public bio</label>
              <textarea disabled={!isOwner} rows={2} value={bio} onChange={(e) => setBio(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#DED4C5]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">WhatsApp link number</label>
              <input disabled={!isOwner} value={whatsappNumber} onChange={(e) => setWhatsappNumber(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-[#DED4C5]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Agreement template (increments version on save)</label>
              <textarea disabled={!isOwner} rows={4} value={agreementTemplate} onChange={(e) => setAgreementTemplate(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#DED4C5]" />
            </div>
            <div className="space-y-2 text-xs text-[#3E362E]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input disabled={!isOwner} type="checkbox" checked={receiptPhotosDefault} onChange={(e) => setReceiptPhotosDefault(e.target.checked)} className="accent-[#211D19]" />
                Include item photos on receipts by default
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input disabled={!isOwner} type="checkbox" checked={noindex} onChange={(e) => setNoindex(e.target.checked)} className="accent-[#211D19]" />
                Add noindex meta tag on public gallery
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-medium text-[#211D19]">
                <input disabled={!isOwner} type="checkbox" checked={galleryPublished} onChange={(e) => setGalleryPublished(e.target.checked)} className="accent-[#211D19]" />
                Publish public storefront at /s/{shop.slug}
              </label>
            </div>
            {!readiness.ready && (
              <p className="text-xs text-[#8F2D24]">Readiness gate missing: {readiness.missing.join(', ')}</p>
            )}
            {isOwner && (
              <button type="submit" disabled={busy} className="px-5 py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-50">
                Save settings
              </button>
            )}
          </form>

          <div className="lg:col-span-4 border border-[#DED4C5] bg-[#FFFFFF] p-6 flex flex-col items-center text-center gap-4">
            <p className="text-xs font-medium text-[#8C6D38]">Public gallery QR card</p>
            <QrCodeDisplay value={publicUrl} size={156} label={`/s/${shop.slug}`} showDownload downloadName={`${shop.slug}-qr.png`} />
            <button
              type="button"
              onClick={() => onNavigate(`/s/${shop.slug}`)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#211D19] underline underline-offset-4 hover:text-[#8C6D38] cursor-pointer"
            >
              Preview storefront
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Plan & Billing */}
      {subTab === 'billing' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-5">
            <div>
              <p className="text-xs text-[#6E6357]">Current plan · {humanizeLabel(shop.status)}</p>
              <h2 className="font-display text-3xl font-semibold text-[#211D19]">
                {PLAN_CATALOG[shop.planTier].name}
              </h2>
              <p className="text-xs text-[#6E6357] mt-1">
                {shop.renewalAt ? `Renewal: ${shop.renewalAt.slice(0, 10)}` : 'Trial state — submit proof for activation'}
              </p>
            </div>
            <div className="border-t border-[#E8DFD2] pt-4 space-y-2 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="font-sans text-[#6E6357]">Active items</span>
                <span>{items.filter((i) => i.state !== 'retired').length} / {shop.quotas.maxActiveItems}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-[#6E6357]">Staff seats</span>
                <span>{memberships.filter((m) => m.status === 'active').length} / {shop.quotas.maxStaffSeats}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-[#6E6357]">Storage limit</span>
                <span>{formatBytes(shop.usage.storageBytesUsed)} / {formatBytes(shop.quotas.storageBytesLimit)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-[#6E6357]">Monthly AI checks</span>
                <span>{shop.usage.monthlyAiChecksUsed} / {shop.quotas.monthlyAiChecksLimit}</span>
              </div>
            </div>

            {isOwner && (
              <form onSubmit={(e) => void handleUploadBillingProof(e)} className="border-t border-[#DED4C5] pt-4 space-y-3">
                <h3 className="text-sm font-semibold text-[#211D19]">Submit bank-transfer proof</h3>
                <p className="text-[11px] text-[#6E6357] leading-relaxed">
                  Accepts <strong>PDF, JPEG, PNG, or WebP</strong> (5 MB max). Images are compressed automatically and saved privately in your Google Drive
                  {SUPERADMIN_REVIEW_EMAIL ? (
                    <>
                      —shared view-only with <span className="font-mono">{SUPERADMIN_REVIEW_EMAIL}</span>.
                    </>
                  ) : (
                    '. Set VITE_SUPERADMIN_REVIEW_EMAIL in your hosting environment to auto-share with your reviewer.'
                  )}
                </p>
                {!wsConnected && (
                  <div className="p-3 border border-[#DED4C5] bg-[#FAF7F2] space-y-2">
                    <p className="text-[11px] text-[#3E362E]">Connect Google first to store billing proofs privately in Drive.</p>
                    <GoogleSignInButton
                      label="Connect Google"
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        setError('');
                        void connectGoogleWorkspace()
                          .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unable to connect Google.'))
                          .finally(() => setBusy(false));
                      }}
                    />
                  </div>
                )}
                <select value={planRequested} onChange={(e) => setPlanRequested(e.target.value as PlanTier)} className="w-full px-3 py-2 text-xs border border-[#DED4C5] bg-[#FFFFFF]">
                  {Object.entries(PLAN_CATALOG).map(([key, p]) => (
                    <option key={key} value={key}>
                      {p.name} ({p.priceLabel})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input required value={billAmount} onChange={(e) => setBillAmount(e.target.value)} placeholder="Amount" className="px-3 py-2 text-xs font-mono border border-[#DED4C5]" />
                  <input required value={billRef} onChange={(e) => setBillRef(e.target.value)} placeholder="Transfer ref" className="px-3 py-2 text-xs font-mono border border-[#DED4C5]" />
                </div>
                <label className="inline-flex items-center gap-2 px-3 py-2 text-xs border border-[#DED4C5] bg-[#FAF7F2] cursor-pointer max-w-full">
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{billFile ? billFile.name : 'Upload proof (PDF or image)'}</span>
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setBillFile(e.target.files?.[0] || null)}
                  />
                </label>
                <button type="submit" disabled={busy || !wsConnected} className="w-full py-2.5 text-xs font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-50">
                  Submit proof for verification
                </button>
                <p className="text-[11px] text-[#6E6357]">
                  No self-service upgrades: plan activation occurs only after SuperAdmin review or verified webhook.
                </p>
              </form>
            )}
          </div>

          <div className="lg:col-span-7 border border-[#DED4C5] bg-[#FFFFFF] overflow-x-auto">
            <div className="px-5 py-3 border-b border-[#DED4C5] text-xs font-semibold text-[#211D19]">
              Billing proof submissions
            </div>
            {billingSubmissions.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#6E6357]">No billing proof submissions yet.</div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F3EDE3]/60 border-b border-[#DED4C5] text-[#6E6357]">
                  <tr>
                    <th className="py-2 px-4">Date</th>
                    <th className="py-2 px-4">Plan</th>
                    <th className="py-2 px-4">Amount</th>
                    <th className="py-2 px-4">Reference</th>
                    <th className="py-2 px-4">Receipt</th>
                    <th className="py-2 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DFD2]">
                  {billingSubmissions.map((sub) => {
                    const safeProofUrl = safeExternalUrl(sub.proofDriveUrl);
                    return (
                    <tr key={sub.id}>
                      <td className="py-2.5 px-4 font-mono">{sub.createdAt.slice(0, 10)}</td>
                      <td className="py-2.5 px-4">{PLAN_CATALOG[sub.planTierRequested]?.name || sub.planTierRequested}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{formatMoney(sub.amountMinor, sub.currency)}</td>
                      <td className="py-2.5 px-4 font-mono">{sub.reference}</td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {safeProofUrl ? (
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
                        ) : (
                          <span className="text-[#6E6357]">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">{humanizeLabel(sub.status)}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          <ConfirmDialog
            open={Boolean(preparedBillProof)}
            title="Upload billing proof to Google Drive?"
            description={
              preparedBillProof
                ? `Uploads "${preparedBillProof.prepared.fileName}" (${preparedBillProof.prepared.isPdf ? 'PDF' : 'compressed image'}, ${formatBytes(preparedBillProof.prepared.sizeBytes)}) into your private "BridalVault — ${shop.name} / Billing Proofs" folder${
                    SUPERADMIN_REVIEW_EMAIL ? ` and shares view-only access with ${SUPERADMIN_REVIEW_EMAIL}` : ''
                  }.`
                : ''
            }
            confirmLabel="Confirm & upload"
            onConfirm={() => void executeConfirmedBillingUpload()}
            onCancel={() => setPreparedBillProof(null)}
          />
        </div>
      )}

      {/* Team RBAC */}
      {subTab === 'team' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {isOwner && (
            <form onSubmit={(e) => void handleAddMember(e)} className="lg:col-span-5 border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#211D19]">Add / update staff seat</h2>
              <input required value={memberUid} onChange={(e) => setMemberUid(e.target.value)} placeholder="Firebase User UID" className="w-full px-3 py-2 text-xs font-mono border border-[#DED4C5]" />
              <input required type="email" value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} placeholder="staff@boutique.com" className="w-full px-3 py-2 text-sm border border-[#DED4C5]" />
              <input value={memberName} onChange={(e) => setMemberName(e.target.value)} placeholder="Display name" className="w-full px-3 py-2 text-sm border border-[#DED4C5]" />
              <select value={memberRole} onChange={(e) => setMemberRole(e.target.value as Role)} className="w-full px-3 py-2 text-sm border border-[#DED4C5] bg-[#FFFFFF]">
                <option value="staff">Staff</option>
                <option value="tailor">Tailor</option>
                <option value="cleaner">Cleaner</option>
                <option value="owner">Owner</option>
              </select>
              <button type="submit" disabled={busy} className="w-full py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-50">
                Save membership
              </button>
            </form>
          )}
          <div className={`${isOwner ? 'lg:col-span-7' : 'lg:col-span-12'} border border-[#DED4C5] bg-[#FFFFFF] overflow-x-auto`}>
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F3EDE3]/60 border-b border-[#DED4C5] text-[#6E6357]">
                <tr>
                  <th className="py-2.5 px-4">Member</th>
                  <th className="py-2.5 px-4">UID</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8DFD2]">
                {memberships.map((m) => (
                  <tr key={m.uid}>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-[#211D19]">{m.displayName}</div>
                      <div className="text-[#6E6357]">{m.email}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#6E6357]">{m.uid}</td>
                    <td className="py-2.5 px-4 capitalize">{m.role}</td>
                    <td className="py-2.5 px-4 capitalize">{m.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Exports & Privacy */}
      {subTab === 'exports' && (
        <div className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-6 max-w-2xl">
          <div>
            <h2 className="text-base font-semibold text-[#211D19]">Owner-only data exports</h2>
            <p className="text-xs text-[#6E6357] mt-1">
              Download strictly persisted Firestore records for accounting and archival backup.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button disabled={!isOwner} onClick={handleExportLedgerCsv} className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#211D19] text-[#211D19] hover:bg-[#F3EDE3] cursor-pointer disabled:opacity-40">
                <Download className="w-3.5 h-3.5" />
                Export ledger CSV
              </button>
              <button disabled={!isOwner} onClick={handleExportJson} className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-40">
                <Download className="w-3.5 h-3.5" />
                Export full shop JSON
              </button>
            </div>
          </div>

          {IS_DEMO_SEED_ENABLED && isOwner && (
            <div className="border-t border-[#DED4C5] pt-5">
              <h3 className="text-sm font-semibold text-[#211D19]">Isolated demo fixture seed (dev flag active)</h3>
              <p className="text-xs text-[#6E6357] mt-1">
                Writes sample records tagged <code>isDemo: true</code>. Excluded from live queries.
              </p>
              <button
                onClick={() =>
                  void seedIsolatedDemoRecords(shop.id, shop.timezone, shop.currency).then(() => {
                    setNotice('Isolated demo fixtures created with isDemo: true.');
                    return onRefresh();
                  })
                }
                className="mt-3 px-4 py-2 text-xs font-medium border border-[#8C6D38] text-[#8C6D38] cursor-pointer"
              >
                Seed isolated demo fixtures
              </button>
            </div>
          )}

          <div className="border-t border-[#DED4C5] pt-5">
            <h3 className="text-sm font-semibold text-[#211D19]">Data retention &amp; deletion request</h3>
            <p className="text-xs text-[#6E6357] mt-1">
              {shop.deletionRequestedAt
                ? `Deletion request recorded on ${shop.deletionRequestedAt.slice(0, 10)}.`
                : 'Request scheduled deletion of this boutique workspace and private proofs.'}
            </p>
            {isOwner && !shop.deletionRequestedAt && (
              <button onClick={() => void handleDeletionRequest()} disabled={busy} className="mt-3 px-4 py-2 text-xs font-medium border border-[#8F2D24] text-[#8F2D24] hover:bg-[#FDF3F2] cursor-pointer">
                Submit deletion request
              </button>
            )}
          </div>
        </div>
      )}

      {/* Audit Log */}
      {subTab === 'audit' && (
        <div className="border border-[#DED4C5] bg-[#FFFFFF] overflow-x-auto">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#6E6357]">No audit records visible for your role (owner-only read).</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F3EDE3]/60 border-b border-[#DED4C5] text-[#6E6357]">
                <tr>
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Target</th>
                  <th className="py-2.5 px-4">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8DFD2]">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">{log.createdAt.slice(0, 19).replace('T', ' ')}</td>
                    <td className="py-2.5 px-4">
                      {log.actorRole} · <span className="font-mono text-[#6E6357]">{log.actorUid.slice(0, 8)}</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#211D19]">{log.action}</td>
                    <td className="py-2.5 px-4 text-[#6E6357]">
                      {log.targetType}/{log.targetId.slice(0, 12)}
                    </td>
                    <td className="py-2.5 px-4 text-[#3E362E]">{log.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Google Workspace Integrations */}
      {subTab === 'workspace' && (
        <GoogleWorkspacePanel
          shop={shop}
          actorUid={actorUid}
          role={role}
          items={items}
          bookings={bookings}
          ledgerEntries={ledgerEntries}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
}
