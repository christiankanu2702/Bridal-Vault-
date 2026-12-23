import { useEffect, useState, type FormEvent } from 'react';
import { Calendar, Check, ExternalLink, HardDrive, Mail, RefreshCw, Sheet } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ConfirmDialog } from './ConfirmDialog';
import {
  clearWorkspaceAccessToken,
  connectGoogleWorkspace,
  isWorkspaceConnected,
  subscribeWorkspaceAuth,
} from '../lib/googleWorkspaceAuth';
import {
  createBridalVaultWorkbook,
  syncBoutiqueToSheet,
  WorkspaceAuthError,
} from '../services/googleWorkspaceService';
import { updateShopSettings } from '../services/shopService';
import type { Booking, CatalogItem, LedgerEntry, Role, Shop } from '../types/contracts';

interface GoogleWorkspacePanelProps {
  shop: Shop;
  actorUid: string;
  role: Role;
  items: CatalogItem[];
  bookings: Booking[];
  ledgerEntries: LedgerEntry[];
  onRefresh: () => Promise<void>;
}

export function GoogleWorkspacePanel({
  shop,
  actorUid,
  role,
  items,
  bookings,
  ledgerEntries,
  onRefresh,
}: GoogleWorkspacePanelProps) {
  const [connected, setConnected] = useState(() => isWorkspaceConnected());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmSyncOpen, setConfirmSyncOpen] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [workspaceEmail, setWorkspaceEmail] = useState(shop.workspaceEmail || '');

  const isOwner = role === 'owner';

  useEffect(() => {
    setWorkspaceEmail(shop.workspaceEmail || '');
  }, [shop.workspaceEmail]);

  useEffect(() => {
    return subscribeWorkspaceAuth(setConnected);
  }, []);

  async function handleSaveWorkspaceEmail(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const cleaned = workspaceEmail.trim().toLowerCase();
    if (cleaned && !cleaned.includes('@')) {
      setError('Enter a valid boutique Google/Gmail address (or leave blank).');
      return;
    }
    setBusy(true);
    try {
      await updateShopSettings({
        shop,
        actorUid,
        actorRole: role,
        updates: { workspaceEmail: cleaned },
      });
      setNotice(
        cleaned
          ? `Dedicated boutique Workspace email saved (${cleaned}). Staff payment receipts uploaded to Drive will share privately with this address.`
          : 'Cleared dedicated boutique Workspace email.'
      );
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save Workspace email.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConnect() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await connectGoogleWorkspace();
      setNotice('Google Workspace connected for this browser session.');
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not connect Google Workspace. Please allow pop-ups and try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateWorkbook() {
    setConfirmCreateOpen(false);
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const wb = await createBridalVaultWorkbook(shop.name);
      await updateShopSettings({
        shop,
        actorUid,
        actorRole: role,
        updates: {
          googleSheetId: wb.spreadsheetId,
          googleSheetTitle: wb.title,
        },
      });
      await syncBoutiqueToSheet({
        spreadsheetId: wb.spreadsheetId,
        shop,
        items,
        bookings,
        ledgerEntries,
      });
      await updateShopSettings({
        shop,
        actorUid,
        actorRole: role,
        updates: {
          googleSheetId: wb.spreadsheetId,
          googleSheetTitle: wb.title,
          googleSheetLastSyncedAt: new Date().toISOString(),
        },
      });
      setNotice(`Created "${wb.title}" and synced ${items.length} items, ${bookings.length} bookings, and ${ledgerEntries.length} ledger entries.`);
      await onRefresh();
    } catch (err: unknown) {
      if (err instanceof WorkspaceAuthError) setConnected(false);
      setError(err instanceof Error ? err.message : 'Unable to create Google Sheet.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncWorkbook() {
    if (!shop.googleSheetId) return;
    setConfirmSyncOpen(false);
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const { syncedCounts } = await syncBoutiqueToSheet({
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
      setNotice(
        `Synced ${syncedCounts.inventory} items, ${syncedCounts.bookings} bookings, and ${syncedCounts.ledger} ledger entries to Google Sheets.`
      );
      await onRefresh();
    } catch (err: unknown) {
      if (err instanceof WorkspaceAuthError) setConnected(false);
      setError(err instanceof Error ? err.message : 'Unable to sync Google Sheet.');
    } finally {
      setBusy(false);
    }
  }

  const sheetUrl = shop.googleSheetId
    ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(shop.googleSheetId)}/edit`
    : null;

  return (
    <div className="space-y-6">
      <div className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-[#211D19]">Google Workspace connection</h2>
            <p className="mt-1 text-xs text-[#6E6357] max-w-xl leading-relaxed">
              Connect with Google to send confirmed booking emails via <strong>Gmail</strong>, sync fittings and pickup windows to <strong>Google Calendar</strong>, and export live inventory, bookings, and ledger rows to <strong>Google Sheets</strong>. Access stays in memory for this session only and clears on sign-out.
            </p>
          </div>
          <div className="shrink-0">
            {connected ? (
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#211D19]">
                  <Check className="w-3.5 h-3.5 text-[#8C6D38]" />
                  Connected
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearWorkspaceAccessToken();
                    setNotice('Google Workspace disconnected for this session.');
                  }}
                  className="px-3 py-1.5 text-xs border border-[#DED4C5] text-[#3E362E] hover:bg-[#F3EDE3] cursor-pointer whitespace-nowrap"
                >
                  Disconnect
                </button>
              </div>
            ) : (
              <GoogleSignInButton
                label={busy ? 'Connecting...' : 'Sign in with Google'}
                disabled={busy}
                onClick={() => void handleConnect()}
              />
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-[#E8DFD2]">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-medium text-[#211D19]">
              <Mail className="w-4 h-4 text-[#8C6D38]" />
              Gmail (send-only)
            </div>
            <p className="text-xs text-[#6E6357] leading-relaxed">
              Send booking summaries and deposit receipts directly from any booking row after previewing and confirming.
            </p>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-medium text-[#211D19]">
              <Calendar className="w-4 h-4 text-[#8C6D38]" />
              Google Calendar
            </div>
            <p className="text-xs text-[#6E6357] leading-relaxed">
              Create, update, or remove fitting and rental pickup events—including cleaning and alteration buffer notes.
            </p>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-medium text-[#211D19]">
              <Sheet className="w-4 h-4 text-[#8C6D38]" />
              Google Sheets
            </div>
            <p className="text-xs text-[#6E6357] leading-relaxed">
              Keep one app-created workbook with <strong>Inventory</strong>, <strong>Bookings</strong>, and <strong>Ledger</strong> tabs populated strictly from persisted Firestore records.
            </p>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-medium text-[#211D19]">
              <HardDrive className="w-4 h-4 text-[#8C6D38]" />
              Google Drive (private)
            </div>
            <p className="text-xs text-[#6E6357] leading-relaxed">
              Store billing proofs and payment receipts (images &amp; PDFs) privately—shared only with the designated review account, never publicly.
            </p>
          </div>
        </div>
      </div>

      {/* Dedicated Boutique Workspace Email */}
      <form
        onSubmit={(e) => void handleSaveWorkspaceEmail(e)}
        className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="max-w-xl">
            <h3 className="text-base font-semibold text-[#211D19]">Dedicated boutique Workspace email</h3>
            <p className="mt-1 text-xs text-[#6E6357] leading-relaxed">
              Use a dedicated shop Gmail (for example <span className="font-mono">yourboutique.ops@gmail.com</span>) so business receipts stay separate from personal email. When staff upload payment proofs (image or PDF) from their own device, BridalVault automatically shares view-only access solely with this address—no shared password needed.
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <input
            type="email"
            disabled={!isOwner || busy}
            value={workspaceEmail}
            onChange={(e) => setWorkspaceEmail(e.target.value)}
            placeholder="boutique.ops@gmail.com"
            className="flex-1 max-w-md px-3 py-2 text-sm border border-[#DED4C5] bg-[#FFFFFF] disabled:bg-[#FAF7F2]"
          />
          {isOwner && (
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              Save Workspace email
            </button>
          )}
        </div>
      </form>

      {/* Google Sheets Workbook Management */}
      <div className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-[#211D19]">Boutique Google Sheet workbook</h3>
            {shop.googleSheetId ? (
              <p className="mt-1 text-xs text-[#6E6357]">
                Linked: <span className="text-[#211D19] font-medium">{shop.googleSheetTitle || shop.googleSheetId}</span>
                {shop.googleSheetLastSyncedAt && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono tabular-nums">
                      Last synced {shop.googleSheetLastSyncedAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </>
                )}
              </p>
            ) : (
              <p className="mt-1 text-xs text-[#6E6357]">
                No workbook created yet. Create one to sync {items.length} items, {bookings.length} bookings, and {ledgerEntries.length} ledger entries.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {sheetUrl && (
              <a
                href={sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#DED4C5] text-[#211D19] hover:bg-[#F3EDE3] whitespace-nowrap"
              >
                Open in Sheets
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {isOwner && shop.googleSheetId && (
              <button
                type="button"
                disabled={busy || !connected}
                onClick={() => setConfirmSyncOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                Sync records to Sheet
              </button>
            )}
            {isOwner && !shop.googleSheetId && (
              <button
                type="button"
                disabled={busy || !connected}
                onClick={() => setConfirmCreateOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Sheet className="w-3.5 h-3.5" />
                Create BridalVault workbook
              </button>
            )}
          </div>
        </div>
        {!isOwner && (
          <p className="text-xs text-[#6E6357]">
            Only the boutique owner can create or overwrite the linked Google Sheet workbook.
          </p>
        )}
      </div>

      {error && (
        <div className="p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 border border-[#8C6D38]/40 bg-[#F3EDE3]/70 text-xs text-[#211D19]" role="status">
          {notice}
        </div>
      )}

      <ConfirmDialog
        open={confirmCreateOpen}
        title="Create BridalVault Google Sheet?"
        description={`This creates a new spreadsheet named "${shop.name} — BridalVault Operations" in your Google Drive with Inventory (${items.length} rows), Bookings (${bookings.length} rows), and Ledger (${ledgerEntries.length} rows) tabs populated strictly from persisted Firestore records.`}
        confirmLabel="Create & sync workbook"
        onConfirm={() => void handleCreateWorkbook()}
        onCancel={() => setConfirmCreateOpen(false)}
      />

      <ConfirmDialog
        open={confirmSyncOpen}
        title="Overwrite Google Sheet tabs?"
        description={`This clears and replaces the Inventory (${items.length} rows), Bookings (${bookings.length} rows), and Ledger (${ledgerEntries.length} rows) tabs inside "${shop.googleSheetTitle || 'your linked workbook'}" using current persisted Firestore records.`}
        confirmLabel="Confirm & sync"
        onConfirm={() => void handleSyncWorkbook()}
        onCancel={() => setConfirmSyncOpen(false)}
      />
    </div>
  );
}
