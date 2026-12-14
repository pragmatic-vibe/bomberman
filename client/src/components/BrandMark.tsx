import { BombIcon } from './Icons';

interface BrandMarkProps {
  compact?: boolean;
}

export function BrandMark({ compact = false }: BrandMarkProps) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`relative grid place-items-center rounded-xl bg-gradient-to-br from-orange-400 via-orange-500 to-rose-600 text-white shadow-[0_5px_0_#7c2010,0_10px_24px_-6px_rgba(255,120,50,.7)] ${
          compact ? 'h-9 w-9' : 'h-11 w-11'
        }`}
      >
        <BombIcon className={compact ? 'h-5 w-5' : 'h-6 w-6'} />
        <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-200 shadow-[0_0_8px_#ffe08a]" />
      </div>
      <div className="leading-none">
        <div
          className={`font-display font-black tracking-tight text-white ${
            compact ? 'text-sm' : 'text-base sm:text-lg'
          }`}
        >
          PRAGMATIC
        </div>
        <div
          className={`font-display font-black tracking-[0.14em] text-orange-400 ${
            compact ? 'text-[0.58rem]' : 'text-[0.68rem]'
          }`}
        >
          BOMBERMAN
        </div>
      </div>
    </div>
  );
}
