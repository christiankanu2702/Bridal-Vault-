import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { ExternalLink, FileText, RefreshCw, ShieldAlert, Upload } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { computeDepositBalance, createLedgerEntry } from '../services/ledgerService';
import {
  syncBoutiqueToSheet,
  uploadPrivateProofToDrive,
  WorkspaceAuthError,
} from '../services/googleWorkspaceService';
import {
  connectGoogleWorkspace,
  isWorkspaceConnected,
  subscribeWorkspaceAuth,
} from '../lib/googleWorkspaceAuth';
import { preparePaymentProofFile, type PreparedProofFile } from '../lib/image';
import { updateShopSettings } from '../services/shopService';
import { formatBytes, formatMoney, humanizeLabel, majorToMinor, safeExternalUrl } from '../lib/format';
import type { Booking, CatalogItem, LedgerEntry, LedgerType, Role, Shop } from '../types/contracts';

interface LedgerViewProps {
  shop: Shop;
  actorUid: string;
  role: Role;
  items?: CatalogItem[];
  bookings: Booking[];
  ledgerEntries: LedgerEntry[];
  onRefresh: () => Promise<void>;
}

export function LedgerView({ shop, actorUid, role, items = [], bookings, ledgerEntries, onRefresh }: LedgerViewProps) {
  const [bookingId, setBookingId] = useState(bookings[0]?.id || '');
  const [type, setType] = useState<LedgerType>('rental');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Bank transfer');
  const [reference, setReference] = useState('');
  const [ownerOverride, setOwnerOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sheetConfirmOpen, setSheetConfirmOpen] = useState(false);
  const [wsConnected, setWsConnected] = useState(() => isWorkspaceConnected());
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [pendingReceiptSubmit, setPendingReceiptSubmit] = useState<{
    prepared: PreparedProofFile;
    minor: number;
  } | null>(null);

  useEffect(() => {
    setWsConnected(isWorkspaceConnected());
    return subscribeWorkspaceAuth(setWsConnected);
  }, []);

  const canWrite = role === 'owner' || role === 'staff';
  const totalSummary = computeDepositBalance(ledgerEntries);
  const selectedBalance = bookingId ? computeDepositBalance(ledgerEntries, bookingId) : null;

  async function commitLedgerEntry(minor: number, prepared?: PreparedProofFile) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let driveProof:
        | {
            fileId: string;
            webViewLink: string;
            mimeType: string;
            fileName: string;
            sharedWithEmail?: string;
          }
        | undefined;
      let shareWarning: string | undefined;

      if (prepared) {
        const bk = bookings.find((b) => b.id === bookingId);
        const targetEmail = role === 'owner' ? undefined : shop.workspaceEmail?.trim() || undefined;
        const driveRes = await uploadPrivateProofToDrive({
          shopName: shop.name,
          folderKind: 'payment_receipts',
          fileName: `${bk?.bookingCode || bookingId}_${Date.now()}_${prepared.fileName}`,
          blob: prepared.blob,
          mimeType: prepared.mimeType,
          cachedFolderId: role === 'owner' ? shop.driveProofFolderId : undefined,
          shareWithEmail: targetEmail,
        });

        if (role === 'owner' && driveRes.folderId !== shop.driveProofFolderId) {
          await updateShopSettings({
            shop,
            actorUid,
            actorRole: role,
            updates: { driveProofFolderId: driveRes.folderId },
          }).catch(() => undefined);
        }

        driveProof = {
          fileId: driveRes.fileId,
          webViewLink: driveRes.webViewLink,
          mimeType: prepared.mimeType,
          fileName: prepared.fileName,
          sharedWithEmail: driveRes.sharedWithEmail,
        };
        shareWarning = driveRes.shareWarning;
      }

      await createLedgerEntry({
        shopId: shop.id,
        bookingId,
        type,
        amountMinor: minor,
        currency: shop.currency,
        method,
        reference,
        existingEntries: ledgerEntries,
        actorUid,
        actorRole: role,
        ownerOverride,
        overrideReason,
        driveProof,
      });
      setAmount('');
      setReference('');
      setReceiptFile(null);
      setOwnerOverride(false);
      setOverrideReason('');
      setNotice(
        shareWarning ||
          (driveProof
            ? `Posted ledger entry with private Google Drive receipt${
                driveProof.sharedWithEmail ? ` (shared view-only with ${driveProof.sharedWithEmail})` : ''
              }.`
            : 'Posted ledger entry in pending_verification state. Only platform verification marks entries verified.')
      );
      await onRefresh();
    } catch (err: unknown) {
      if (err instanceof WorkspaceAuthError) setWsConnected(false);
      setError(err instanceof Error ? err.message : 'Unable to post ledger entry.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePostEntry(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!bookingId) {
      setError('Select a booking reference.');
      return;
    }
    const minor = majorToMinor(amount);
    if (minor === null || minor <= 0) {
      setError('Enter a positive decimal amount (no currency symbol).');
      return;
    }

    if (receiptFile) {
      if (!wsConnected) {
        setError('Connect Google Workspace to upload the receipt to Drive, or remove the file to post the entry now and attach later.');
        return;
      }
      setBusy(true);
      try {
        const prepared = await preparePaymentProofFile(receiptFile, 1400, 0.82);
        setPendingReceiptSubmit({ prepared, minor });
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to prepare receipt file.');
      } finally {
        setBusy(false);
      }
      return;
    }

    await commitLedgerEntry(minor);
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DED4C5] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs text-[#8C6D38] font-medium">
            Locked write-time currency: {shop.currency} · Refund + forfeiture &le; verified deposit
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#211D19] mt-0.5">Split rental &amp; deposit ledger</h1>
        </div>
        {role === 'owner' && shop.googleSheetId && wsConnected && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setSheetConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#DED4C5] bg-[#FFFFFF] text-[#211D19] hover:bg-[#F3EDE3] cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            Sync to Sheets
          </button>
        )}
      </div>

      <ConfirmDialog
        open={sheetConfirmOpen}
        title="Sync ledger to Google Sheets?"
        description={`This updates the Inventory (${items.length} rows), Bookings (${bookings.length} rows), and Ledger (${ledgerEntries.length} rows) tabs in "${shop.googleSheetTitle || 'your linked workbook'}" strictly from persisted Firestore records.`}
        confirmLabel="Confirm & sync"
        onConfirm={async () => {
          setSheetConfirmOpen(false);
          if (!shop.googleSheetId) return;
          setBusy(true);
          setError('');
          setNotice('');
          try {
            await syncBoutiqueToSheet({
              spreadsheetId: shop.googleSheetId,
              shop,
              items,
              bookings,
              ledgerEntries,
            });
            await updateShopSettings({
              shop,
              actorUid,
              actorRole: role,
              updates: { googleSheetLastSyncedAt: new Date().toISOString() },
            });
            setNotice('Synced Inventory, Bookings, and Ledger tabs to Google Sheets.');
            await onRefresh();
          } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'Unable to sync Google Sheet.');
          } finally {
            setBusy(false);
          }
        }}
        onCancel={() => setSheetConfirmOpen(false)}
      />

      {/* Totals strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#DED4C5] bg-[#FFFFFF] divide-y sm:divide-y-0 sm:divide-x divide-[#DED4C5]">
        <div className="p-4">
          <p className="text-xs text-[#6E6357]">Verified rental</p>
          <p className="mt-1 font-mono text-lg font-medium tabular-nums text-[#211D19]">
            {formatMoney(totalSummary.verifiedRentalMinor, shop.currency)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E6357]">Verified deposit held</p>
          <p className="mt-1 font-mono text-lg font-medium tabular-nums text-[#211D19]">
            {formatMoney(totalSummary.verifiedDepositMinor, shop.currency)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E6357]">Refunded / forfeited</p>
          <p className="mt-1 font-mono text-lg font-medium tabular-nums text-[#211D19]">
            {formatMoney(totalSummary.refundedMinor + totalSummary.forfeitedMinor, shop.currency)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E6357]">Pending deposit holds</p>
          <p className="mt-1 font-mono text-lg font-medium tabular-nums text-[#211D19]">
            {formatMoney(totalSummary.pendingDepositMinor, shop.currency)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4">
          <form onSubmit={(e) => void handlePostEntry(e)} className="border border-[#DED4C5] bg-[#FFFFFF] p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#211D19]">Record ledger entry</h2>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Booking</label>
              <select
                required
                value={bookingId}
                onChange={(e) => setBookingId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#DED4C5] bg-[#FFFFFF]"
              >
                <option value="">Select booking...</option>
                {bookings.map((bk) => (
                  <option key={bk.id} value={bk.id}>
                    {bk.bookingCode} — {bk.customerName}
                  </option>
                ))}
              </select>
            </div>

            {selectedBalance && (
              <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD2] text-[11px] font-mono tabular-nums space-y-1">
                <div>Verified deposit: {formatMoney(selectedBalance.verifiedDepositMinor, shop.currency)}</div>
                <div>Available for refund/forfeiture: {formatMoney(Math.max(0, selectedBalance.availableDepositMinor), shop.currency)}</div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1">Entry type</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as LedgerType)}
                  className="w-full px-3 py-2 text-xs border border-[#DED4C5] bg-[#FFFFFF]"
                >
                  <option value="rental">Rental</option>
                  <option value="deposit">Deposit</option>
                  <option value="refund">Refund</option>
                  <option value="fee">Fee</option>
                  <option value="forfeiture">Forfeiture</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1">Amount ({shop.currency})</label>
                <input
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="250.00"
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-[#DED4C5]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Payment method</label>
              <input
                required
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                placeholder="Bank transfer, POS, Cash"
                className="w-full px-3 py-2 text-xs border border-[#DED4C5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Reference (optional)</label>
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="TRX-..."
                className="w-full px-3 py-2 text-xs font-mono border border-[#DED4C5]"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#3E362E]">
                Payment receipt (optional · PDF or image)
              </label>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-2 px-3 py-2 text-xs border border-[#DED4C5] bg-[#FAF7F2] cursor-pointer max-w-full">
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{receiptFile ? receiptFile.name : 'Attach PDF or image'}</span>
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setReceiptFile(e.target.files?.[0] || null)}
                  />
                </label>
                {receiptFile && (
                  <button
                    type="button"
                    onClick={() => setReceiptFile(null)}
                    className="text-[11px] text-[#6E6357] hover:text-[#8F2D24] cursor-pointer shrink-0"
                  >
                    Clear
                  </button>
                )}
              </div>
              {receiptFile && !wsConnected && (
                <div className="p-2.5 border border-[#DED4C5] bg-[#FAF7F2] space-y-2">
                  <p className="text-[11px] text-[#3E362E]">
                    Connect Google to save this receipt privately in Drive{role !== 'owner' && shop.workspaceEmail ? ` and share with ${shop.workspaceEmail}` : ''}. Or click Clear to record the entry now and keep the receipt in WhatsApp.
                  </p>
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
              {!receiptFile && role !== 'owner' && (
                <p className="text-[11px] text-[#6E6357]">
                  {shop.workspaceEmail
                    ? `Uploaded receipts stay private and share view-only with ${shop.workspaceEmail}.`
                    : 'No shop Workspace email configured yet—owner can set one under Settings → Google Workspace.'}
                </p>
              )}
            </div>

            {role === 'owner' && (type === 'refund' || type === 'forfeiture') && (
              <div className="p-3 border border-[#8C6D38]/40 bg-[#FBF6EC] space-y-2 text-xs">
                <label className="inline-flex items-center gap-2 font-medium text-[#211D19] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ownerOverride}
                    onChange={(e) => setOwnerOverride(e.target.checked)}
                    className="accent-[#211D19]"
                  />
                  Audited owner deposit-cap exception
                </label>
                {ownerOverride && (
                  <input
                    required
                    minLength={8}
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Document reason (8+ characters)..."
                    className="w-full px-2.5 py-1.5 bg-[#FFFFFF] border border-[#DED4C5]"
                  />
                )}
              </div>
            )}

            {error && (
              <div className="p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24] flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
            {notice && <div className="p-3 border border-[#8C6D38]/40 bg-[#FBF6EC] text-xs text-[#211D19]">{notice}</div>}

            <button
              type="submit"
              disabled={busy || !canWrite}
              className="w-full py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Posting...' : 'Post immutable entry'}
            </button>
          </form>
        </div>

        <div className="lg:col-span-8 border border-[#DED4C5] bg-[#FFFFFF] overflow-x-auto">
          {ledgerEntries.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#6E6357]">
              No posted ledger entries yet. Posted entries cannot be edited or deleted.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DED4C5] bg-[#F3EDE3]/60 text-xs text-[#6E6357]">
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-4 font-medium">Booking</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium">Method / Ref</th>
                  <th className="py-2.5 px-4 font-medium">Receipt</th>
                  <th className="py-2.5 px-4 font-medium">Verification</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8DFD2]">
                {ledgerEntries.map((entry) => {
                  const bk = bookings.find((b) => b.id === entry.bookingId);
                  const safeProofUrl = safeExternalUrl(entry.proofDriveUrl);
                  return (
                    <tr key={entry.id} className="hover:bg-[#FAF7F2]">
                      <td className="py-3 px-4 font-mono text-[11px] text-[#6E6357] whitespace-nowrap">
                        {entry.createdAt.slice(0, 10)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#211D19] whitespace-nowrap">
                        {bk?.bookingCode || entry.bookingId}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#211D19] capitalize">{entry.type}</td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums whitespace-nowrap">
                        {formatMoney(entry.amountMinor, entry.currency)}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#3E362E]">
                        {entry.method}
                        {entry.reference ? ` · ${entry.reference}` : ''}
                        {entry.overrideReason ? (
                          <div className="text-[11px] text-[#8C6D38]">Override: {entry.overrideReason}</div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {safeProofUrl ? (
                          <a
                            href={safeProofUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#8C6D38] hover:underline underline-offset-4"
                          >
                            {entry.proofMimeType === 'application/pdf' ? (
                              <>
                                <FileText className="w-3.5 h-3.5" />
                                Open PDF
                              </>
                            ) : (
                              <>
                                <ExternalLink className="w-3.5 h-3.5" />
                                View
                              </>
                            )}
                          </a>
                        ) : (
                          <span className="text-[#6E6357]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {humanizeLabel(entry.verificationStatus)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingReceiptSubmit)}
        title="Upload receipt to Google Drive & post entry?"
        description={
          pendingReceiptSubmit
            ? `Uploads "${pendingReceiptSubmit.prepared.fileName}" (${pendingReceiptSubmit.prepared.isPdf ? 'PDF' : 'compressed image'}, ${formatBytes(pendingReceiptSubmit.prepared.sizeBytes)}) privately to your Google Drive${
                role !== 'owner' && shop.workspaceEmail
                  ? ` and shares view-only access solely with ${shop.workspaceEmail}`
                  : ''
              }, then records the ledger entry as pending verification.`
            : ''
        }
        confirmLabel="Confirm & upload"
        onConfirm={() => {
          if (!pendingReceiptSubmit) return;
          const { minor, prepared } = pendingReceiptSubmit;
          setPendingReceiptSubmit(null);
          void commitLedgerEntry(minor, prepared);
        }}
        onCancel={() => setPendingReceiptSubmit(null)}
      />
    </div>
  );
}
