import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ConfirmationDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}

export function ConfirmationDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  busy = false,
}: ConfirmationDialogProps) {
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0f172a]/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edxso-confirm-title"
      aria-describedby="edxso-confirm-desc"
    >
      <div className="w-full max-w-md bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] shadow-[var(--edx-shadow-elevated)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--edx-border)] flex items-center justify-between gap-3">
          <h2 id="edxso-confirm-title" className="font-display text-base font-bold text-[var(--edx-ink)]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close dialog"
            className="w-8 h-8 inline-flex items-center justify-center rounded-[var(--edx-radius-sm)] text-[var(--edx-ink-muted)] hover:text-[var(--edx-ink)] hover:bg-[var(--edx-surface-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4">
          <p id="edxso-confirm-desc" className="text-sm leading-relaxed text-[var(--edx-ink-secondary)]">
            {description}
          </p>
        </div>

        <div className="px-5 py-3.5 bg-[var(--edx-canvas)] border-t border-[var(--edx-border)] flex items-center justify-end gap-2.5">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#b91c1c] hover:bg-[#991b1b] rounded-[var(--edx-radius-md)] disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Clearing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
