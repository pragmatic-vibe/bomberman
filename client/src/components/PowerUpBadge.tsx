import type { PowerUpType } from '@shared/constants';
import { POWER_UP_META } from '@shared/types';
import { BoltIcon, BombIcon, BootIcon, FlameIcon } from './Icons';

interface PowerUpBadgeProps {
  type: PowerUpType;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZES = {
  sm: { box: 'h-7 w-7 rounded-lg', icon: 'h-4 w-4' },
  md: { box: 'h-9 w-9 rounded-xl', icon: 'h-5 w-5' },
  lg: { box: 'h-12 w-12 rounded-2xl', icon: 'h-7 w-7' },
} as const;

export function PowerUpIcon({ type, className }: { type: PowerUpType; className?: string }) {
  switch (type) {
    case 'BOMB_UP':
      return <BombIcon className={className} />;
    case 'FIRE_UP':
      return <FlameIcon className={className} />;
    case 'SPEED_UP':
      return <BoltIcon className={className} />;
    case 'KICK':
      return <BootIcon className={className} />;
  }
}

export function PowerUpBadge({ type, size = 'md', className = '' }: PowerUpBadgeProps) {
  const meta = POWER_UP_META[type];
  const s = SIZES[size];
  return (
    <span
      className={`inline-grid shrink-0 place-items-center border border-white/35 text-white ${s.box} ${className}`}
      style={{
        background: `linear-gradient(150deg, ${meta.light} 0%, ${meta.color} 45%, ${meta.dark} 100%)`,
        boxShadow: `0 5px 0 ${meta.dark}, 0 10px 22px -8px ${meta.color}`,
      }}
      aria-hidden="true"
    >
      <PowerUpIcon type={type} className={`${s.icon} drop-shadow-[0_2px_2px_rgba(0,0,0,.35)]`} />
    </span>
  );
}
