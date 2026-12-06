import { CheckCircle2, Info, X } from 'lucide-react';

export interface ToastNotice {
  id: number;
  message: string;
  tone?: 'success' | 'info';
}

interface ToastBannerProps {
  toast: ToastNotice | null;
  onDismiss: () => void;
}

export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  const isSuccess = toast.tone !== 'info';
  return (
    <div
      role="status"
      aria-live="polite"
      className="animate-fade-in fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-xl backdrop-blur"
    >
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
          isSuccess ? 'bg-emerald-50 text-emerald-600' : 'bg-sky-50 text-sky-600'
        }`}
      >
        {isSuccess ? <CheckCircle2 className="h-4 w-4" /> : <Info className="h-4 w-4" />}
      </div>
      <p className="text-xs font-medium leading-snug text-slate-800">{toast.message}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
