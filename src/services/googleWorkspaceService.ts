import { addDaysIso, formatMoney, humanizeLabel } from '../lib/format';
import {
  clearWorkspaceAccessToken,
  getWorkspaceAccessToken,
} from '../lib/googleWorkspaceAuth';
import { computeDepositBalance } from './ledgerService';
import type { Booking, CatalogItem, LedgerEntry, Shop } from '../types/contracts';

export class WorkspaceAuthError extends Error {
  constructor(message = 'Your Google Workspace session expired. Reconnect Google to continue.') {
    super(message);
    this.name = 'WorkspaceAuthError';
  }
}

function requireToken(): string {
  const token = getWorkspaceAccessToken();
  if (!token) {
    throw new WorkspaceAuthError('Connect Google Workspace first to use Gmail, Calendar, or Sheets.');
  }
  return token;
}

async function workspaceFetch(url: string, init: RequestInit): Promise<Response> {
  const token = requireToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(url, { ...init, headers });
  if (resp.status === 401) {
    clearWorkspaceAccessToken();
    throw new WorkspaceAuthError();
  }
  return resp;
}

function stripCrlf(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function toBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ------------------------------------------
// Gmail (send-only, grounded in persisted records)
// ------------------------------------------
export function buildBookingEmailDraft(params: {
  shop: Shop;
  booking: Booking;
  ledgerEntries: LedgerEntry[];
}): { subject: string; bodyText: string } {
  const { shop, booking, ledgerEntries } = params;
  const bal = computeDepositBalance(ledgerEntries, booking.id);
  const pendingCount = ledgerEntries.filter(
    (e) => e.bookingId === booking.id && e.verificationStatus === 'pending_verification'
  ).length;
  const itemsBlock =
    booking.lineItems.length > 0
      ? booking.lineItems
          .map(
            (li) =>
              `- ${li.name} (${li.sku}) x${li.quantity} | Rental: ${formatMoney(li.unitRentalMinor * li.quantity, booking.currency)} | Deposit: ${formatMoney(li.unitDepositMinor * li.quantity, booking.currency)}`
          )
          .join('\n')
      : '- No items recorded on this booking yet';

  const subject = `${shop.name} — Booking ${booking.bookingCode} (${humanizeLabel(booking.status)})`;
  const lines = [
    `Hello ${booking.customerName},`,
    '',
    `Here is your persisted booking summary from ${shop.name}:`,
    '',
    `Booking reference: ${booking.bookingCode}`,
    `Type: ${humanizeLabel(booking.kind)}`,
    `Status: ${humanizeLabel(booking.status)}`,
    `Dates (${booking.timezone}): ${booking.startDate} to ${booking.endDate}`,
    `Fulfillment: ${humanizeLabel(booking.fulfillmentMode)}`,
    '',
    'Garments & accessories:',
    itemsBlock,
    '',
    `Verified rental paid: ${formatMoney(bal.verifiedRentalMinor, booking.currency)}`,
    `Verified deposit held: ${formatMoney(Math.max(0, bal.availableDepositMinor), booking.currency)}`,
    `Pending verification entries: ${pendingCount}`,
  ];

  if (shop.whatsappFooter?.trim()) {
    lines.push('', shop.whatsappFooter.trim());
  }
  lines.push('', `— ${shop.name}`);
  return { subject, bodyText: lines.join('\n') };
}

export async function sendGmailMessage(params: {
  to: string;
  subject: string;
  bodyText: string;
}): Promise<{ id: string }> {
  const cleanTo = stripCrlf(params.to);
  const cleanSubject = stripCrlf(params.subject);
  if (!cleanTo || !cleanTo.includes('@')) {
    throw new Error('A valid recipient email address is required.');
  }

  const rawMime = [
    `To: ${cleanTo}`,
    `Subject: ${cleanSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.bodyText,
  ].join('\r\n');

  const resp = await workspaceFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw: toBase64UrlUtf8(rawMime) }),
  });

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: { message?: string } })?.error?.message ||
        'Gmail could not send this message.'
    );
  }
  const data = (await resp.json()) as { id: string };
  return { id: data.id };
}

// ------------------------------------------
// Google Calendar (sync booking + buffer notes)
// ------------------------------------------
export function buildCalendarEventPreview(shop: Shop, booking: Booking) {
  const bufferStart = addDaysIso(booking.startDate, -shop.bufferDaysBefore);
  const bufferEnd = addDaysIso(booking.endDate, shop.bufferDaysAfter);
  const itemNames = booking.lineItems.map((li) => `${li.name} (${li.sku})`).join(', ') || 'No items attached';
  const summary = `${shop.name}: ${humanizeLabel(booking.kind)} — ${booking.customerName} (${booking.bookingCode})`;
  const description = [
    `Booking reference: ${booking.bookingCode}`,
    `Status: ${humanizeLabel(booking.status)}`,
    `Client: ${booking.customerName} (${booking.customerPhone})`,
    `Fulfillment: ${humanizeLabel(booking.fulfillmentMode)}`,
    `Items: ${itemNames}`,
    `Shop timezone: ${booking.timezone}`,
    `Cleaning/alteration buffer window: ${bufferStart} to ${bufferEnd} (${shop.bufferDaysBefore}d before / ${shop.bufferDaysAfter}d after)`,
  ].join('\n');

  // Google Calendar all-day end.date is exclusive
  return {
    summary,
    description,
    location: [shop.city, shop.regionState, shop.country].filter(Boolean).join(', ') || undefined,
    start: { date: booking.startDate },
    end: { date: addDaysIso(booking.endDate, 1) },
  };
}

export async function upsertCalendarEvent(params: {
  shop: Shop;
  booking: Booking;
}): Promise<{ eventId: string; htmlLink?: string }> {
  const { shop, booking } = params;
  const eventBody = buildCalendarEventPreview(shop, booking);
  const existingId = booking.googleCalendarEventId?.trim();

  const url = existingId
    ? `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(existingId)}`
    : 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const method = existingId ? 'PATCH' : 'POST';

  let resp = await workspaceFetch(url, {
    method,
    body: JSON.stringify(eventBody),
  });

  // If the previously linked event was deleted manually in Calendar, recreate cleanly
  if (existingId && (resp.status === 404 || resp.status === 410)) {
    resp = await workspaceFetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      body: JSON.stringify(eventBody),
    });
  }

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: { message?: string } })?.error?.message ||
        'Google Calendar could not sync this event.'
    );
  }
  const data = (await resp.json()) as { id: string; htmlLink?: string };
  return { eventId: data.id, htmlLink: data.htmlLink };
}

export async function deleteCalendarEvent(eventId: string): Promise<void> {
  const cleanId = eventId.trim();
  if (!cleanId) return;
  const resp = await workspaceFetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(cleanId)}`,
    { method: 'DELETE' }
  );
  if (!resp.ok && resp.status !== 404 && resp.status !== 410) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: { message?: string } })?.error?.message ||
        'Google Calendar could not remove this event.'
    );
  }
}

// ------------------------------------------
// Google Sheets (managed boutique workbook)
// ------------------------------------------
const REQUIRED_SHEET_TABS = ['Inventory', 'Bookings', 'Ledger'] as const;

export async function createBridalVaultWorkbook(shopName: string): Promise<{
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
}> {
  const title = `${shopName} — BridalVault Operations`;
  const resp = await workspaceFetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: REQUIRED_SHEET_TABS.map((name, idx) => ({
        properties: { title: name, index: idx },
      })),
    }),
  });

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: { message?: string } })?.error?.message ||
        'Google Sheets could not create the workbook.'
    );
  }
  const data = (await resp.json()) as {
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
  };
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || title,
    spreadsheetUrl: data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
  };
}

export async function syncBoutiqueToSheet(params: {
  spreadsheetId: string;
  shop: Shop;
  items: CatalogItem[];
  bookings: Booking[];
  ledgerEntries: LedgerEntry[];
}): Promise<{ syncedCounts: { inventory: number; bookings: number; ledger: number } }> {
  const { spreadsheetId, items, bookings, ledgerEntries } = params;
  const encodedId = encodeURIComponent(spreadsheetId);

  // Best practice: always inspect actual sheet metadata before writing ranges
  const metaResp = await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodedId}?fields=sheets.properties.title`,
    { method: 'GET' }
  );
  if (!metaResp.ok) {
    const errBody = await metaResp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: { message?: string } })?.error?.message ||
        'Could not access the linked Google Sheet.'
    );
  }
  const meta = (await metaResp.json()) as {
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  const existingTitles = new Set(
    (meta.sheets || []).map((s) => s.properties?.title).filter((t): t is string => Boolean(t))
  );

  // Ensure all 3 required tabs exist before clearing/updating
  const missingTabs = REQUIRED_SHEET_TABS.filter((tab) => !existingTitles.has(tab));
  if (missingTabs.length > 0) {
    const addResp = await workspaceFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodedId}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((title) => ({ addSheet: { properties: { title } } })),
        }),
      }
    );
    if (!addResp.ok) {
      throw new Error('Could not add required Inventory, Bookings, and Ledger tabs to the spreadsheet.');
    }
  }

  // Clear old rows across the three tabs so deleted/reduced records never leave stale tails
  await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodedId}/values:batchClear`,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: ['Inventory!A1:Z5000', 'Bookings!A1:Z5000', 'Ledger!A1:Z5000'],
      }),
    }
  );

  const inventoryRows = [
    ['SKU', 'Name', 'Category', 'Tracking', 'Size', 'Color', 'Qty On Hand', 'Rental (Minor)', 'Deposit (Minor)', 'Currency', 'State', 'Public', 'Updated At'],
    ...items.map((i) => [
      i.sku,
      i.name,
      i.category,
      i.trackingType,
      i.size,
      i.color,
      i.quantityOnHand,
      i.rentalPriceMinor,
      i.depositMinor,
      i.currency,
      i.state,
      i.isPublic ? 'yes' : 'no',
      i.updatedAt,
    ]),
  ];

  const bookingRows = [
    ['Booking Code', 'Client', 'Phone', 'Email', 'Kind', 'Status', 'Start Date', 'End Date', 'Timezone', 'Fulfillment', 'Items Count', 'Currency', 'Calendar Event ID', 'Updated At'],
    ...bookings.map((b) => [
      b.bookingCode,
      b.customerName,
      b.customerPhone,
      b.customerEmail || '',
      b.kind,
      b.status,
      b.startDate,
      b.endDate,
      b.timezone,
      b.fulfillmentMode,
      b.lineItems.length,
      b.currency,
      b.googleCalendarEventId || '',
      b.updatedAt,
    ]),
  ];

  const ledgerRows = [
    ['Entry ID', 'Booking ID', 'Type', 'Amount (Minor)', 'Currency', 'Method', 'Reference', 'Verification Status', 'Override Reason', 'Created At'],
    ...ledgerEntries.map((e) => [
      e.id || '',
      e.bookingId,
      e.type,
      e.amountMinor,
      e.currency,
      e.method,
      e.reference || '',
      e.verificationStatus,
      e.overrideReason || '',
      e.createdAt,
    ]),
  ];

  // Use RAW input option to prevent spreadsheet formula injection from user-entered strings
  const updateResp = await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodedId}/values:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          { range: 'Inventory!A1', values: inventoryRows },
          { range: 'Bookings!A1', values: bookingRows },
          { range: 'Ledger!A1', values: ledgerRows },
        ],
      }),
    }
  );

  if (!updateResp.ok) {
    const errBody = await updateResp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: { message?: string } })?.error?.message ||
        'Google Sheets could not sync boutique records.'
    );
  }

  return {
    syncedCounts: {
      inventory: items.length,
      bookings: bookings.length,
      ledger: ledgerEntries.length,
    },
  };
}

// ------------------------------------------
// Google Drive (private payment proofs & PDFs)
// ------------------------------------------
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function isDriveFolderAlive(folderId: string): Promise<boolean> {
  const resp = await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,trashed,mimeType`,
    { method: 'GET' }
  );
  if (resp.status === 404 || resp.status === 403) return false;
  if (!resp.ok) return false;
  const data = (await resp.json()) as { trashed?: boolean; mimeType?: string };
  return data.trashed !== true && data.mimeType === DRIVE_FOLDER_MIME;
}

async function findOrCreateDriveFolder(name: string, parentId?: string): Promise<string> {
  const clauses = [
    `mimeType = '${DRIVE_FOLDER_MIME}'`,
    `name = '${escapeDriveQueryValue(name)}'`,
    'trashed = false',
  ];
  if (parentId) {
    clauses.push(`'${escapeDriveQueryValue(parentId)}' in parents`);
  }
  const q = encodeURIComponent(clauses.join(' and '));
  const listResp = await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5`,
    { method: 'GET' }
  );
  if (listResp.ok) {
    const listData = (await listResp.json()) as { files?: Array<{ id: string }> };
    if (listData.files && listData.files.length > 0) {
      return listData.files[0].id;
    }
  }

  const createResp = await workspaceFetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    body: JSON.stringify({
      name,
      mimeType: DRIVE_FOLDER_MIME,
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  if (!createResp.ok) {
    const errBody = await createResp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: { message?: string } })?.error?.message ||
        `Google Drive could not create the "${name}" folder.`
    );
  }
  const created = (await createResp.json()) as { id: string };
  return created.id;
}

async function shareDriveFilePrivately(fileId: string, email: string): Promise<{ ok: boolean; warning?: string }> {
  const cleanEmail = stripCrlf(email);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false };
  }
  const resp = await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?sendNotificationEmail=false`,
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'user',
        role: 'reader',
        emailAddress: cleanEmail,
      }),
    }
  );
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    const msg =
      (errBody as { error?: { message?: string } })?.error?.message ||
      'Could not automatically share access.';
    return { ok: false, warning: `Uploaded privately, but sharing with ${cleanEmail} failed (${msg}). Share it directly in Google Drive.` };
  }
  return { ok: true };
}

export interface DriveProofUploadResult {
  fileId: string;
  webViewLink: string;
  folderId: string;
  sharedWithEmail?: string;
  shareWarning?: string;
}

export async function uploadPrivateProofToDrive(params: {
  shopName: string;
  folderKind: 'billing_proofs' | 'payment_receipts';
  fileName: string;
  blob: Blob;
  mimeType: 'application/pdf' | 'image/webp' | 'image/jpeg';
  cachedFolderId?: string;
  shareWithEmail?: string;
}): Promise<DriveProofUploadResult> {
  const { shopName, folderKind, fileName, blob, mimeType, cachedFolderId, shareWithEmail } = params;

  let targetFolderId = '';
  if (cachedFolderId && (await isDriveFolderAlive(cachedFolderId))) {
    targetFolderId = cachedFolderId;
  } else {
    const rootFolderName = `BridalVault — ${shopName} (Do Not Delete)`;
    const rootId = await findOrCreateDriveFolder(rootFolderName);
    const subName = folderKind === 'billing_proofs' ? 'Billing Proofs' : 'Payment Receipts';
    targetFolderId = await findOrCreateDriveFolder(subName, rootId);
  }

  const metadata = {
    name: fileName,
    mimeType,
    parents: [targetFolderId],
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, fileName);

  const uploadResp = await workspaceFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,mimeType',
    {
      method: 'POST',
      body: form,
    }
  );
  if (!uploadResp.ok) {
    const errBody = await uploadResp.json().catch(() => ({}));
    throw new Error(
      (errBody as { error?: { message?: string } })?.error?.message ||
        'Google Drive could not upload the payment proof.'
    );
  }

  const uploaded = (await uploadResp.json()) as { id: string; webViewLink?: string };
  const webViewLink = uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`;

  let sharedWith: string | undefined;
  let shareWarning: string | undefined;
  if (shareWithEmail?.trim()) {
    const shareRes = await shareDriveFilePrivately(uploaded.id, shareWithEmail);
    if (shareRes.ok) {
      sharedWith = stripCrlf(shareWithEmail);
    } else if (shareRes.warning) {
      shareWarning = shareRes.warning;
    }
  }

  return {
    fileId: uploaded.id,
    webViewLink,
    folderId: targetFolderId,
    sharedWithEmail: sharedWith,
    shareWarning,
  };
}

