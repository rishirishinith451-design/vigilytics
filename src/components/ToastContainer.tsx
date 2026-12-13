import React, { useState, useEffect } from 'react';
import { ToastMessage } from '../utils/toast';
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from 'lucide-react';

export function ToastContainer() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    const handleToast = (e: Event) => {
      const customEvent = e as CustomEvent<ToastMessage>;
      if (!customEvent.detail) return;
      const newToast = customEvent.detail;
      setToasts((prev) => [...prev, newToast]);

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== newToast.id));
      }, 4200);
    };

    window.addEventListener('vigilytics-toast', handleToast);
    return () => {
      window.removeEventListener('vigilytics-toast', handleToast);
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
      {toasts.map((toast) => {
        const isSuccess = toast.type === 'success';
        const isWarning = toast.type === 'warning';
        const isError = toast.type === 'error';

        return (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl bg-[#141417] border border-zinc-700 text-zinc-100 shadow-2xl"
          >
            {isSuccess && <CheckCircle2 className="w-4 h-4 text-zinc-200 shrink-0 mt-0.5" />}
            {isWarning && <AlertTriangle className="w-4 h-4 text-zinc-300 shrink-0 mt-0.5" />}
            {isError && <AlertCircle className="w-4 h-4 text-white shrink-0 mt-0.5" />}
            {!isSuccess && !isWarning && !isError && <Info className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" />}

            <div className="flex-1 text-xs sm:text-sm leading-snug text-zinc-200 whitespace-pre-line">
              {toast.message}
            </div>

            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              className="text-zinc-500 hover:text-white p-0.5 rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
