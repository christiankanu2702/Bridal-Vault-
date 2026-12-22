import { useState } from 'react';
import { RefreshCw, Trash2, X } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { removeOfflineOp, updateOfflineOp, type OfflineQueueItem } from '../lib/offlineQueue';
import { updateBookingStatus } from '../services/bookingService';
import type { BookingStatus, Role } from '../types/contracts';

interface OfflineQueueDrawerProps {
  open: boolean;
  shopId: string;
  actorUid: string;
  role: Role;
  ops: OfflineQueueItem[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}

export function OfflineQueueDrawer({
  open,
  shopId,
  actorUid,
  role,
  ops,
  onClose,
  onChanged,
}: OfflineQueueDrawerProps) {
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  async function syncAll(forceOverwriteId?: string) {
    setBusy(true);
    try {
      for (const op of ops) {
        if (forceOverwriteId && op.id !== forceOverwriteId) continue;
        if (op.kind === 'booking_status') {
          const snap = await getDoc(doc(db, 'shops', shopId, 'bookings', op.targetId));
          if (!snap.exists()) {
            await updateOfflineOp({ ...op, status: 'failed', conflictMessage: 'Booking no longer exists.' });
            continue;
          }
          const remoteUpdatedAt = String(snap.data().updatedAt || '');
          if (!forceOverwriteId && op.expectedUpdatedAt && remoteUpdatedAt && remoteUpdatedAt !== op.expectedUpdatedAt) {
            await updateOfflineOp({
              ...op,
              status: 'conflict',
              conflictMessage: `Remote record changed at ${remoteUpdatedAt.slice(0, 19)}. Choose Keep Remote or Overwrite.`,
            });
            continue;
          }
          await updateBookingStatus({
            shopId,
            bookingId: op.targetId,
            status: op.payload.status as BookingStatus,
            actorUid,
            actorRole: role,
            reason: forceOverwriteId ? 'Offline conflict resolved (overwrite)' : 'Synced from IndexedDB offline queue',
          });
          await removeOfflineOp(op.id);
        }
      }
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 no-print">
      <div className="w-full max-w-md bg-[#FAF7F2] border-l border-[#DED4C5] h-full flex flex-col">
        <div className="p-5 border-b border-[#DED4C5] flex items-center justify-between">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#211D19]">Offline sync queue</h2>
            <p className="text-xs text-[#6E6357]">{ops.length} pending IndexedDB operation{ops.length === 1 ? '' : 's'}</p>
          </div>
          <button onClick={onClose} className="p-1 text-[#6E6357] hover:text-[#211D19] cursor-pointer" aria-label="Close drawer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {ops.length === 0 ? (
            <p className="text-xs text-[#6E6357] text-center py-8">All queued check-ins and updates are synced.</p>
          ) : (
            ops.map((op) => (
              <div key={op.id} className="p-4 border border-[#DED4C5] bg-[#FFFFFF] space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-medium text-[#211D19]">{op.targetLabel}</div>
                    <div className="font-mono text-[11px] text-[#6E6357]">{op.createdAt.slice(0, 19).replace('T', ' ')}</div>
                  </div>
                  <button
                    onClick={() => void removeOfflineOp(op.id).then(onChanged)}
                    className="text-[#8F2D24] hover:opacity-75 cursor-pointer"
                    title="Discard queued item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {op.conflictMessage && (
                  <div className="p-2 bg-[#FDF3F2] border border-[#8F2D24]/30 text-[#8F2D24]">
                    {op.conflictMessage}
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={() => void syncAll(op.id)}
                        className="px-2.5 py-1 bg-[#211D19] text-[#FAF7F2] cursor-pointer"
                      >
                        Overwrite remote
                      </button>
                      <button
                        onClick={() => void removeOfflineOp(op.id).then(onChanged)}
                        className="px-2.5 py-1 border border-[#DED4C5] bg-[#FFFFFF] text-[#211D19] cursor-pointer"
                      >
                        Keep remote
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="p-5 border-t border-[#DED4C5]">
          <button
            disabled={busy || ops.length === 0}
            onClick={() => void syncAll()}
            className="w-full py-2.5 inline-flex items-center justify-center gap-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            Sync queued changes now
          </button>
        </div>
      </div>
    </div>
  );
}
