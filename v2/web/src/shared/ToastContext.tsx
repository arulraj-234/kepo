import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

interface ToastItem {
  id: number;
  message: string;
  tone: 'default' | 'error';
}

interface ToastContextValue {
  showToast: (message: string, tone?: 'default' | 'error') => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);

  const showToast = useCallback((message: string, tone: 'default' | 'error' = 'default') => {
    const id = ++idRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toasts.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          style={{ bottom: 'calc(var(--safe-bottom) + 9.2rem)' }}
          className="fixed md:!bottom-24 left-1/2 -translate-x-1/2 z-[70] flex flex-col items-center gap-1.5 pointer-events-none max-w-[90vw]"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-3.5 py-2 rounded-full text-xs font-medium shadow-2xl border backdrop-blur-xl whitespace-nowrap truncate max-w-full animate-blur-fade ${
                t.tone === 'error'
                  ? 'bg-[#1a1112]/95 border-[#d92027]/60 text-[#ff8a8e]'
                  : 'bg-brand-surface/95 border-white/[0.14] text-white'
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) return { showToast: () => {} };
  return ctx;
}
