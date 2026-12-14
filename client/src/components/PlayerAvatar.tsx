import { PLAYER_COLOR_MAP, type PlayerColorId } from '@shared/constants';

interface PlayerAvatarProps {
  colorId: PlayerColorId;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  dimmed?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PlayerAvatarProps['size']>, string> = {
  sm: 'h-8 w-8',
  md: 'h-11 w-11',
  lg: 'h-14 w-14',
  xl: 'h-20 w-20',
};

/** A tiny CSS/SVG bomber face in the player's team color, used across menus. */
export function PlayerAvatar({ colorId, size = 'md', dimmed = false, className = '' }: PlayerAvatarProps) {
  const color = PLAYER_COLOR_MAP[colorId];
  return (
    <span
      className={`relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full ring-2 ring-white/20 ${SIZE_CLASSES[size]} ${
        dimmed ? 'opacity-45 grayscale-[0.35]' : ''
      } ${className}`}
      style={{
        background: `radial-gradient(circle at 32% 22%, ${color.light} 0%, ${color.hex} 48%, ${color.dark} 100%)`,
        boxShadow: dimmed ? 'none' : `0 6px 18px -6px ${color.hex}99, inset 0 1px 0 rgba(255,255,255,.4)`,
      }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" className="h-full w-full">
        {/* helmet shine */}
        <path
          d="M11 29C13 11 51 11 53 29"
          fill="none"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        {/* eyes */}
        <ellipse cx="25" cy="35.5" rx="6.2" ry="7.4" fill="#fff" />
        <ellipse cx="39" cy="35.5" rx="6.2" ry="7.4" fill="#fff" />
        <circle cx="26.2" cy="36.8" r="2.9" fill="#141a2c" />
        <circle cx="40.2" cy="36.8" r="2.9" fill="#141a2c" />
        <circle cx="27.2" cy="35.6" r="1" fill="#fff" />
        <circle cx="41.2" cy="35.6" r="1" fill="#fff" />
        {/* cheeks + smile */}
        <circle cx="17.5" cy="43" r="2.6" fill="#ff8a9c" fillOpacity="0.45" />
        <circle cx="46.5" cy="43" r="2.6" fill="#ff8a9c" fillOpacity="0.45" />
        <path
          d="M26.5 46.2c2 3.2 9 3.2 11 0"
          fill="none"
          stroke="#5a2a16"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
