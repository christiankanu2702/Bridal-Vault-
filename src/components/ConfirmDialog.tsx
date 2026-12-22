interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 no-print">
      <div className="w-full max-w-md bg-[#FFFFFF] border border-[#DED4C5] p-6" role="dialog" aria-modal="true">
        <h3 className="font-display text-2xl font-semibold text-[#211D19]">{title}</h3>
        <p className="mt-2 text-sm text-[#3E362E] leading-relaxed">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium border border-[#DED4C5] text-[#211D19] hover:bg-[#F3EDE3] cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            className={`px-4 py-2 text-sm font-medium cursor-pointer transition-colors ${
              destructive
                ? 'bg-[#8F2D24] text-white hover:bg-[#73231C]'
                : 'bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
