import { useState, type ChangeEvent } from 'react';
import { Camera, Check, Sparkles, X } from 'lucide-react';
import { compressImageFile } from '../lib/image';
import { getAuthBearerHeader } from '../lib/firebase';
import { uploadInspectionPhotoAndSave } from '../services/bookingService';
import type { Booking, InspectionFinding, InspectionSlot, Shop } from '../types/contracts';

interface InspectionModalProps {
  shop: Shop;
  booking: Booking;
  actorUid: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

const SLOTS: InspectionSlot[] = ['hem', 'zipper', 'bodice', 'train', 'other'];

export function InspectionModal({ shop, booking, actorUid, onClose, onSaved }: InspectionModalProps) {
  const [phase, setPhase] = useState<'pickup' | 'return'>('return');
  const [slot, setSlot] = useState<InspectionSlot>('hem');
  const [manualNotes, setManualNotes] = useState('');
  const [manualPassed, setManualPassed] = useState(true);
  const [compressedBlob, setCompressedBlob] = useState<Blob | null>(null);
  const [compressedMime, setCompressedMime] = useState<string>('');
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [aiFindings, setAiFindings] = useState<InspectionFinding[] | null>(null);
  const [aiSummary, setAiSummary] = useState<string>('');
  const [aiBusy, setAiBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [error, setError] = useState('');

  const quotaRemaining = Math.max(0, shop.quotas.monthlyAiChecksLimit - shop.usage.monthlyAiChecksUsed);
  const aiAllowed = shop.quotas.monthlyAiChecksLimit > 0;

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const res = await compressImageFile(file, 1280, 0.8);
      setCompressedBlob(res.blob);
      setCompressedMime(res.mimeType);
      setPreviewDataUrl(res.base64);
      setAiFindings(null);
      setAiSummary('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to compress photo.');
    }
  }

  async function handleRunAiInspection() {
    if (!previewDataUrl) return;
    setError('');
    setAiBusy(true);
    try {
      const headers = await getAuthBearerHeader();
      const resp = await fetch('/api/ai/inspect-condition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          imageBase64: previewDataUrl,
          mimeType: compressedMime,
          slot,
          planQuotaRemaining: quotaRemaining,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Vision inspection failed.');
      }
      setAiSummary(data.summary || '');
      setAiFindings(
        (data.findings || []).map((f: InspectionFinding) => ({
          ...f,
          confirmed: false,
        }))
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'AI inspection request failed.');
    } finally {
      setAiBusy(false);
    }
  }

  async function handleSave() {
    setError('');
    setSaveBusy(true);
    try {
      await uploadInspectionPhotoAndSave({
        shopId: shop.id,
        booking,
        record: {
          phase,
          slot,
          manualNotes: manualNotes.trim(),
          manualPassed,
          aiFindings: aiFindings ?? undefined,
          aiSummary: aiSummary || undefined,
          inspectedByUid: actorUid,
        },
        photoBlob: compressedBlob ?? undefined,
        mimeType: compressedMime || undefined,
      });
      await onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save inspection record.');
    } finally {
      setSaveBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto no-print">
      <div className="w-full max-w-2xl bg-[#FAF7F2] border border-[#DED4C5] p-6 my-8">
        <div className="flex items-start justify-between gap-4 border-b border-[#DED4C5] pb-4">
          <div>
            <p className="text-xs font-mono text-[#8C6D38]">{booking.bookingCode} · {booking.customerName}</p>
            <h2 className="font-display text-2xl font-semibold text-[#211D19]">Garment condition inspection</h2>
          </div>
          <button onClick={onClose} className="p-1 text-[#6E6357] hover:text-[#211D19] cursor-pointer" aria-label="Close modal">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1.5">Handover phase</label>
              <div className="flex border border-[#DED4C5] bg-[#FFFFFF]">
                {(['pickup', 'return'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPhase(p)}
                    className={`flex-1 py-2 text-xs font-medium capitalize cursor-pointer ${
                      phase === p ? 'bg-[#211D19] text-[#FAF7F2]' : 'text-[#3E362E]'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1.5">Photo slot</label>
              <select
                value={slot}
                onChange={(e) => setSlot(e.target.value as InspectionSlot)}
                className="w-full px-3 py-2 text-xs border border-[#DED4C5] bg-[#FFFFFF] capitalize"
              >
                {SLOTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border border-[#211D19] bg-[#FFFFFF] hover:bg-[#F3EDE3] cursor-pointer">
              <Camera className="w-4 h-4" />
              {previewDataUrl ? 'Replace compressed photo' : 'Capture / upload slot photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void handleFileSelect(e)} />
            </label>
            {previewDataUrl && (
              <div className="mt-3 flex flex-col sm:flex-row gap-4 items-start">
                <img
                  src={previewDataUrl}
                  alt={`Compressed ${slot} inspection preview`}
                  className="w-40 h-40 object-cover border border-[#DED4C5] bg-[#F3EDE3]"
                />
                <div className="space-y-2 text-xs text-[#6E6357]">
                  <p>Client-compressed for private Storage path: <code className="font-mono">shops/{shop.id}/inspections/</code></p>
                  {aiAllowed ? (
                    <button
                      type="button"
                      disabled={aiBusy || quotaRemaining <= 0}
                      onClick={() => void handleRunAiInspection()}
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border border-[#8C6D38] text-[#8C6D38] bg-[#FFFFFF] hover:bg-[#FBF6EC] cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {aiBusy ? 'Inspecting photo...' : `Run advisory Vision check (${quotaRemaining} left)`}
                    </button>
                  ) : (
                    <p className="text-[#6E6357]">
                      Optional Vision inspection requires Boutique Pro or Maison plan. Complete the manual checklist below.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {aiFindings && (
            <div className="border border-[#DED4C5] bg-[#FFFFFF] p-4 space-y-2">
              <p className="text-xs font-medium text-[#8C6D38]">
                Advisory candidate flags — confirm manually (never auto-posts fees or deposit deductions)
              </p>
              {aiSummary && <p className="text-xs text-[#3E362E]">{aiSummary}</p>}
              {aiFindings.length === 0 ? (
                <p className="text-xs text-[#6E6357]">No candidate defects detected in this image.</p>
              ) : (
                <div className="divide-y divide-[#E8DFD2]">
                  {aiFindings.map((f, idx) => (
                    <label key={idx} className="py-2 flex items-start gap-2.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(f.confirmed)}
                        onChange={(e) =>
                          setAiFindings((prev) =>
                            prev ? prev.map((row, i) => (i === idx ? { ...row, confirmed: e.target.checked } : row)) : prev
                          )
                        }
                        className="mt-0.5 accent-[#211D19]"
                      />
                      <span>
                        <strong className="text-[#211D19]">{f.kind}</strong> · confidence{' '}
                        <span className="font-mono tabular-nums">{Math.round(f.confidence * 100)}%</span> — {f.locationNote}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Always-Available Manual Checklist */}
          <div className="border-t border-[#DED4C5] pt-4 space-y-3">
            <label className="inline-flex items-center gap-2 text-sm text-[#211D19] cursor-pointer">
              <input
                type="checkbox"
                checked={manualPassed}
                onChange={(e) => setManualPassed(e.target.checked)}
                className="accent-[#211D19]"
              />
              <Check className="w-4 h-4 text-[#8C6D38]" />
              Manual {slot} checklist passed with no new damage
            </label>
            <textarea
              rows={3}
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="Record factual inspection notes (button count, hem dust, zipper glide, missing pin)..."
              className="w-full px-3 py-2 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
            />
          </div>

          {error && (
            <div className="p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]" role="alert">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium border border-[#DED4C5] bg-[#FFFFFF] hover:bg-[#F3EDE3] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saveBusy}
              onClick={() => void handleSave()}
              className="px-5 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer disabled:opacity-50"
            >
              {saveBusy ? 'Saving...' : 'Save inspection record'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
