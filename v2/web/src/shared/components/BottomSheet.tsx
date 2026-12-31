import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  maxWidthClass?: string;
  zClass?: string;
}

/**
 * Responsive dialog:
 * - On phones (< sm): native slide-up bottom sheet with drag handle & safe-area bottom padding.
 * - On desktop (sm+): sleek centered modal.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'sm:max-w-md',
  zClass = 'z-[80]',
}: BottomSheetProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Menu'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 ${zClass} bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4`}
    >
      <div
        style={{ paddingBottom: 'calc(var(--safe-bottom) + 1rem)' }}
        className={`animate-sheet-up sm:animate-pop-in w-full ${maxWidthClass} max-h-[82vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#141418]/98 border-t sm:border border-white/[0.12] shadow-2xl overflow-hidden sm:!pb-5`}
      >
        <div className="shrink-0 pt-2.5 sm:hidden flex justify-center">
          <span className="w-10 h-1 rounded-full bg-white/25" />
        </div>
        {(title || subtitle) && (
          <div className="shrink-0 flex items-center justify-between gap-3 px-5 pt-3 sm:pt-5 pb-3 border-b border-white/[0.06]">
            <div className="min-w-0">
              {title && <h2 className="text-sm sm:text-base font-bold text-white truncate">{title}</h2>}
              {subtitle && <p className="text-[11px] text-brand-muted truncate mt-0.5">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full text-brand-muted hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto sleek-scroll px-4 pt-3">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
