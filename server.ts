import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Lazy server-side Gemini client using recommended Interactions API
let cachedAi: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

// In-memory sliding-window rate limiter (per IP) for public endpoints
const publicRateBuckets = new Map<string, number[]>();
function isRateLimited(ip: string, maxRequests = 12, windowMs = 60_000): boolean {
  const now = Date.now();
  const prev = (publicRateBuckets.get(ip) ?? []).filter((t) => now - t < windowMs);
  if (prev.length >= maxRequests) {
    publicRateBuckets.set(ip, prev);
    return true;
  }
  prev.push(now);
  publicRateBuckets.set(ip, prev);
  return false;
}

// In-memory idempotency set for billing webhooks
const processedWebhookIds = new Set<string>();

// Date utilities for buffer-aware conflict evaluation
function isValidIsoDate(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function addDaysUtc(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

// Public Google JWKS verification for Firebase ID tokens (zero IAM needed)
let jwksCache: { keys: Record<string, string>; expiresAt: number } | null = null;
function loadFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return parsed.projectId ?? '';
  } catch {
    return '';
  }
}

async function fetchGooglePublicKeys(): Promise<Record<string, string>> {
  if (jwksCache && Date.now() < jwksCache.expiresAt) return jwksCache.keys;
  const resp = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!resp.ok) throw new Error('Unable to fetch Firebase public keys');
  const keys = (await resp.json()) as Record<string, string>;
  jwksCache = { keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return keys;
}

interface VerifiedClaims {
  uid: string;
  email?: string;
  superAdmin?: boolean;
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedClaims | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const headerJson = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { alg?: string; kid?: string };
    const payloadJson = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      email?: string;
      superAdmin?: boolean;
    };
    const projectId = loadFirebaseProjectId();
    if (!projectId || headerJson.alg !== 'RS256' || !headerJson.kid) return null;
    if (payloadJson.aud !== projectId) return null;
    if (payloadJson.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!payloadJson.sub || !payloadJson.exp || payloadJson.exp * 1000 < Date.now()) return null;

    const certs = await fetchGooglePublicKeys();
    const certPem = certs[headerJson.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    const valid = verifier.verify(certPem, Buffer.from(parts[2], 'base64url'));
    if (!valid) return null;

    return {
      uid: payloadJson.sub,
      email: payloadJson.email,
      superAdmin: payloadJson.superAdmin === true,
    };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '8mb' }));

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'BridalVault API', timestamp: new Date().toISOString() });
  });

  // Server-side buffer-aware conflict check
  app.post('/api/bookings/check-conflicts', async (req: Request, res: Response) => {
    const {
      startDate,
      endDate,
      bufferDaysBefore = 0,
      bufferDaysAfter = 0,
      itemIds = [],
      existingBookings = [],
      excludeBookingId,
      nowIso = new Date().toISOString(),
    } = req.body ?? {};

    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
      res.status(400).json({ error: 'Provide valid YYYY-MM-DD startDate and endDate.' });
      return;
    }

    const before = Math.max(0, Math.min(30, Number(bufferDaysBefore) || 0));
    const after = Math.max(0, Math.min(30, Number(bufferDaysAfter) || 0));
    const paddedStart = addDaysUtc(startDate, -before);
    const paddedEnd = addDaysUtc(endDate, after);
    const targetIds = new Set<string>(Array.isArray(itemIds) ? itemIds.filter((id) => typeof id === 'string') : []);

    const conflicts: Array<{
      bookingId: string;
      bookingCode: string;
      status: string;
      startDate: string;
      endDate: string;
      blockedStart: string;
      blockedEnd: string;
      overlappingItemIds: string[];
    }> = [];

    if (Array.isArray(existingBookings)) {
      for (const bk of existingBookings) {
        if (!bk || bk.id === excludeBookingId) continue;
        if (!['reserved', 'out', 'soft_hold'].includes(bk.status)) continue;
        if (bk.status === 'soft_hold' && bk.softHoldExpiresAt && bk.softHoldExpiresAt <= nowIso) continue;
        if (!isValidIsoDate(bk.startDate) || !isValidIsoDate(bk.endDate)) continue;

        const otherBlockedStart = addDaysUtc(bk.startDate, -before);
        const otherBlockedEnd = addDaysUtc(bk.endDate, after);
        if (!rangesOverlap(paddedStart, paddedEnd, otherBlockedStart, otherBlockedEnd)) continue;

        const otherItemIds = Array.isArray(bk.itemIds) ? bk.itemIds.filter((id: unknown) => typeof id === 'string') : [];
        const overlappingItemIds = otherItemIds.filter((id: string) => targetIds.has(id));
        if (overlappingItemIds.length > 0) {
          conflicts.push({
            bookingId: String(bk.id || ''),
            bookingCode: String(bk.bookingCode || bk.id || ''),
            status: String(bk.status),
            startDate: bk.startDate,
            endDate: bk.endDate,
            blockedStart: otherBlockedStart,
            blockedEnd: otherBlockedEnd,
            overlappingItemIds,
          });
        }
      }
    }

    res.json({
      hasConflict: conflicts.length > 0,
      paddedWindow: { start: paddedStart, end: paddedEnd },
      conflicts,
    });
  });

  // Server-side accounting invariant check for deposit refunds & forfeitures
  app.post('/api/ledger/validate-adjustment', async (req: Request, res: Response) => {
    const claims = await verifyFirebaseBearerToken(req);
    if (!claims) {
      res.status(401).json({ error: 'Authentication required to validate ledger adjustments.' });
      return;
    }

    const { type, amountMinor, entries = [], role, ownerOverride, overrideReason } = req.body ?? {};
    if (!['rental', 'deposit', 'refund', 'fee', 'forfeiture'].includes(type)) {
      res.status(400).json({ error: 'Invalid ledger entry type.' });
      return;
    }
    const amt = Number(amountMinor);
    if (!Number.isInteger(amt) || amt <= 0) {
      res.status(400).json({ error: 'amountMinor must be a positive integer.' });
      return;
    }

    let verifiedDepositMinor = 0;
    let allocatedMinor = 0;
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (!entry) continue;
        const val = Number(entry.amountMinor) || 0;
        if (entry.type === 'deposit' && entry.verificationStatus === 'verified') verifiedDepositMinor += val;
        if ((entry.type === 'refund' || entry.type === 'forfeiture') && entry.verificationStatus !== 'rejected') {
          allocatedMinor += val;
        }
      }
    }

    if (type === 'refund' || type === 'forfeiture') {
      const projected = allocatedMinor + amt;
      if (projected > verifiedDepositMinor) {
        const validOverride = ownerOverride === true && role === 'owner' && typeof overrideReason === 'string' && overrideReason.trim().length >= 8;
        if (!validOverride) {
          res.status(409).json({
            allowed: false,
            error: `Adjustment exceeds verified deposit (${verifiedDepositMinor} minor units available after ${allocatedMinor} allocated). Supply an owner override with a documented reason (8+ characters) to record an exception.`,
            verifiedDepositMinor,
            allocatedMinor,
            projectedMinor: projected,
          });
          return;
        }
        res.json({
          allowed: true,
          overrideRequired: true,
          verifiedDepositMinor,
          allocatedMinor,
          projectedMinor: projected,
        });
        return;
      }
    }

    res.json({
      allowed: true,
      overrideRequired: false,
      verifiedDepositMinor,
      allocatedMinor,
      projectedMinor: type === 'refund' || type === 'forfeiture' ? allocatedMinor + amt : allocatedMinor,
    });
  });

  // Public storefront booking request endpoint (rate-limited, honeypot/challenge checked, MIME/size validated)
  app.post('/api/public/booking-request', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (isRateLimited(clientIp, 10, 60_000)) {
      res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
      return;
    }

    const {
      shopId,
      shopStatus,
      customerName,
      customerPhone,
      customerEmail,
      kind,
      startDate,
      endDate,
      fulfillmentMode,
      challengeToken,
      honeypot,
      proofMeta,
    } = req.body ?? {};

    if (honeypot) {
      res.status(400).json({ error: 'Request rejected.' });
      return;
    }
    if (!challengeToken || typeof challengeToken !== 'string' || challengeToken.length < 4) {
      res.status(400).json({ error: 'Human verification check is required.' });
      return;
    }
    if (!shopId || !['active', 'trial'].includes(shopStatus)) {
      res.status(503).json({ error: 'This shop is temporarily unavailable for booking requests.' });
      return;
    }
    if (!customerName || typeof customerName !== 'string' || customerName.trim().length < 2) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!customerPhone || typeof customerPhone !== 'string' || customerPhone.trim().length < 6) {
      res.status(400).json({ error: 'Valid phone or WhatsApp number is required.' });
      return;
    }
    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
      res.status(400).json({ error: 'Select valid YYYY-MM-DD start and end dates.' });
      return;
    }
    if (!['pickup', 'local_courier', 'waybill'].includes(fulfillmentMode)) {
      res.status(400).json({ error: 'Select a valid fulfillment mode.' });
      return;
    }
    if (proofMeta) {
      const { mimeType, sizeBytes } = proofMeta as { mimeType?: string; sizeBytes?: number };
      if (!mimeType || !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        res.status(400).json({ error: 'Payment proof must be JPEG, PNG, or WebP.' });
        return;
      }
      if (typeof sizeBytes !== 'number' || sizeBytes <= 0 || sizeBytes >= 5 * 1024 * 1024) {
        res.status(400).json({ error: 'Payment proof must be smaller than 5 MB.' });
        return;
      }
    }

    const referenceCode = `BV-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const softHoldExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    res.status(201).json({
      accepted: true,
      referenceCode,
      status: 'pending_request',
      softHoldExpiresAt,
      kind: kind === 'fitting' ? 'fitting' : 'rental',
      customerName: customerName.trim().slice(0, 160),
      customerPhone: customerPhone.trim().slice(0, 40),
      customerEmail: typeof customerEmail === 'string' ? customerEmail.trim().slice(0, 200) : '',
      startDate,
      endDate,
      fulfillmentMode,
      proofStoragePrefix: `shops/${String(shopId).replace(/[^a-zA-Z0-9_-]/g, '')}/bookingProofs/`,
      receivedAt: new Date().toISOString(),
    });
  });

  // Server-side optional AI Condition Inspection (Pro Add-On) using Gemini Vision
  app.post('/api/ai/inspect-condition', async (req: Request, res: Response) => {
    const claims = await verifyFirebaseBearerToken(req);
    if (!claims) {
      res.status(401).json({ error: 'Sign in with an active boutique account to run AI inspection.' });
      return;
    }

    const { imageBase64, mimeType, slot, planQuotaRemaining } = req.body ?? {};
    const validSlots = ['hem', 'zipper', 'bodice', 'train', 'other'];
    if (!slot || !validSlots.includes(slot)) {
      res.status(400).json({ error: 'Inspection slot must be hem, zipper, bodice, train, or other.' });
      return;
    }
    if (!mimeType || !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
      res.status(400).json({ error: 'Photo must be JPEG, PNG, or WebP.' });
      return;
    }
    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'Missing image payload.' });
      return;
    }
    if (imageBase64.length > 6_800_000) {
      res.status(413).json({ error: 'Compressed image exceeds maximum upload size (5 MB).' });
      return;
    }
    if (typeof planQuotaRemaining === 'number' && planQuotaRemaining <= 0) {
      res.status(402).json({ error: 'Monthly AI inspection quota reached for this plan. Complete the manual checklist instead.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, '');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are a careful bridal garment condition inspection assistant. Examine ONLY visible defects in the submitted photo for the specified garment area. Do NOT invent damage, prices, fees, or deposits. Return strictly candidate flags for human staff review.',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: cleanBase64,
          },
          {
            type: 'text',
            text: `Inspect this "${slot}" area photo of a bridal rental garment. Report only clearly visible candidate defects (stain, tear, missing_hardware, snag) with confidence from 0 to 1 and concise factual location notes.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              slot: { type: 'string' },
              summary: { type: 'string' },
              findings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    kind: { type: 'string', enum: ['stain', 'tear', 'missing_hardware', 'snag'] },
                    confidence: { type: 'number' },
                    locationNote: { type: 'string' },
                  },
                  required: ['kind', 'confidence', 'locationNote'],
                },
              },
            },
            required: ['slot', 'summary', 'findings'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{"slot":"' + slot + '","summary":"No findings returned.","findings":[]}';
      const parsed = JSON.parse(rawText);
      res.json({
        advisoryOnly: true,
        requiresHumanConfirmation: true,
        slot: parsed.slot || slot,
        summary: String(parsed.summary || ''),
        findings: Array.isArray(parsed.findings) ? parsed.findings : [],
        inspectedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Vision inspection request failed.';
      res.status(502).json({ error: msg });
    }
  });

  // Idempotent HMAC-verified billing webhook endpoint
  app.post('/api/billing/webhook', (req: Request, res: Response) => {
    const secret = process.env.BILLING_WEBHOOK_SECRET;
    if (!secret) {
      res.status(503).json({ error: 'Billing webhook secret is not configured on this server.' });
      return;
    }
    const signature = req.headers['x-bridalvault-signature'];
    const eventId = req.body?.eventId;
    if (!signature || typeof signature !== 'string' || !eventId || typeof eventId !== 'string') {
      res.status(400).json({ error: 'Missing signature or eventId.' });
      return;
    }

    const expected = crypto.createHmac('sha256', secret).update(JSON.stringify(req.body)).digest('hex');
    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    if (processedWebhookIds.has(eventId)) {
      res.json({ status: 'duplicate_ignored', eventId });
      return;
    }
    processedWebhookIds.add(eventId);
    res.json({ status: 'verified', eventId, processedAt: new Date().toISOString() });
  });

  // Frontend serving: Vite middleware in dev, static dist in production
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BridalVault server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BridalVault server:', err);
  process.exit(1);
});
