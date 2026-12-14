import type { ToastMessage } from '../net/useGameSocket';
import { XIcon } from './Icons';

interface ToastProps {
  toast: ToastMessage | null;
}

export function Toast({ toast }: ToastProps) {
  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 z-[90] flex justify-center px-4 sm:top-24">
      <div
        key={toast.id}
        role="alert"
        className="pointer-events-auto flex max-w-md items-start gap-2.5 rounded-2xl border border-rose-400/35 bg-[#1b0d16]/95 px-4 py-3 text-sm font-bold text-rose-50 shadow-[0_20px_50px_-14px_rgba(0,0,0,.9),0_0_30px_-14px_rgba(255,83,104,.65)] backdrop-blur-xl animate-slide-up"
      >
        <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-rose-500/25 text-rose-300">
          <XIcon className="h-3 w-3" />
        </span>
        <span className="leading-snug">{toast.message}</span>
      </div>
    </div>
  );
}
