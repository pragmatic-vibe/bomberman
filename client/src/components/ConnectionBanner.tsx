import { LoaderIcon } from './Icons';
import type { ConnectionStatus } from '../net/useGameSocket';

interface ConnectionBannerProps {
  status: ConnectionStatus;
  attempt: number;
}

export function ConnectionBanner({ status, attempt }: ConnectionBannerProps) {
  if (status === 'connected') return null;

  const action = status === 'reconnecting' ? 'Reconnecting to Game Server' : 'Connecting to Game Server';
  const retry = attempt > 0 ? `Attempt ${attempt} · retrying automatically` : 'Hang tight, booting up the arena';

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[80] flex justify-center px-3">
      <div className="pointer-events-auto flex max-w-[94vw] items-center gap-3 rounded-2xl border border-amber-300/30 bg-[#0b1326]/95 px-4 py-2.5 shadow-[0_18px_50px_-12px_rgba(0,0,0,.9),0_0_30px_-12px_rgba(255,168,64,.5)] backdrop-blur-xl animate-slide-up">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-amber-400/15 text-amber-300">
          <LoaderIcon className="h-4 w-4 animate-spin" />
        </span>
        <div className="min-w-0">
          <p className="text-[0.78rem] font-extrabold leading-snug text-amber-50 sm:text-sm">
            {action} (may take 20–30s if waking up from sleep)...
          </p>
          <p className="mt-0.5 text-[0.66rem] font-bold uppercase tracking-[0.12em] text-amber-200/60 sm:text-[0.7rem]">
            {retry}
          </p>
        </div>
      </div>
    </div>
  );
}
