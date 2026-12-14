import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function Base({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function BombIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <circle cx="10.5" cy="14" r="6.6" fill="currentColor" stroke="none" />
      <ellipse cx="8.2" cy="11.6" rx="1.7" ry="1.2" fill="white" fillOpacity="0.5" stroke="none" />
      <path d="M15.4 8.8c.5-2.4 2.2-4 4.6-3.6" />
      <path d="M20.6 2.8v2.4M22.8 5.6h-2.4M22 3.2l-1.6 1.6" />
    </Base>
  );
}

export function FlameIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path
        d="M12 2.8c.8 3.2 4.4 5 4.4 9.1a4.4 4.4 0 0 1-8.8 0c0-1.5.6-2.7 1.5-3.8.2 1.3.8 2.1 1.7 2.4-.3-2.8.2-5.4 1.2-7.7Z"
        fill="currentColor"
        stroke="none"
        transform="translate(0 0.8)"
      />
      <path d="M12 21.2c-1.5 0-2.7-1.1-2.7-2.6 0-1.4 1.2-2.2 1.7-3.5.7.9 1.3 1.3 2.1 2.2.6.7 1.5 1.1 1.5 2.3 0 1-1.1 1.6-2.6 1.6Z" fill="white" fillOpacity="0.55" stroke="none" />
    </Base>
  );
}

export function BoltIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M13.2 2.2 4.4 13.6h6.2l-1 8.2 9-11.7h-6.3l.9-7.9Z" fill="currentColor" stroke="none" />
    </Base>
  );
}

export function BootIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M7 3.5h7v7.2l5.2 2.1A3.2 3.2 0 0 1 21 15.5V19H6a2 2 0 0 1-2-2v-2.2l3-4.1V3.5Z" fill="currentColor" stroke="none" />
      <path d="M8.2 8.8h4.6M5.5 16.6H20" stroke="white" strokeOpacity="0.55" strokeWidth="1.6" />
    </Base>
  );
}

export function CrownIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M3 8.2 7.6 12 12 4.8 16.4 12 21 8.2l-1.8 10H4.8L3 8.2Z" fill="currentColor" stroke="none" />
      <path d="M5 20h14" strokeWidth="2.2" />
    </Base>
  );
}

export function BotIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <rect x="4.5" y="8" width="15" height="11.5" rx="3.2" />
      <path d="M12 4.4V8" />
      <circle cx="12" cy="3.4" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="9.2" cy="13" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="14.8" cy="13" r="1.3" fill="currentColor" stroke="none" />
      <path d="M9 16.6h6" />
    </Base>
  );
}

export function CheckIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="m20 6.5-10.5 11L4 12.2" strokeWidth="2.6" />
    </Base>
  );
}

export function CopyIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <rect x="8.5" y="8.5" width="11.5" height="12" rx="2.4" />
      <path d="M15.5 8.5V6.2A2.2 2.2 0 0 0 13.3 4H6.2A2.2 2.2 0 0 0 4 6.2v8.3a2.2 2.2 0 0 0 2.2 2.2h2.3" />
    </Base>
  );
}

export function VolumeOnIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M4 9.5v5h3.3l4.2 3.5V6L7.3 9.5H4Z" fill="currentColor" stroke="none" />
      <path d="M15 8.8a4.6 4.6 0 0 1 0 6.4M17.8 6a8.3 8.3 0 0 1 0 12" />
    </Base>
  );
}

export function VolumeOffIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M4 9.5v5h3.3l4.2 3.5V6L7.3 9.5H4Z" fill="currentColor" stroke="none" />
      <path d="m16 9.5 5 5M21 9.5l-5 5" />
    </Base>
  );
}

export function TrophyIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M7 4h10v5.2a5 5 0 0 1-10 0V4Z" fill="currentColor" stroke="none" />
      <path d="M7 6H4v1.6A3.2 3.2 0 0 0 7.2 10.8M17 6h3v1.6a3.2 3.2 0 0 1-3.2 3.2" />
      <path d="M12 14.4V18M8.2 21h7.6M9.4 18h5.2" strokeWidth="2.2" />
    </Base>
  );
}

export function ArrowLeftIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M19 12H5M11 6l-6 6 6 6" strokeWidth="2.4" />
    </Base>
  );
}

export function PlayIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M7 4.8v14.4L20 12 7 4.8Z" fill="currentColor" stroke="none" />
    </Base>
  );
}

export function PlusIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M12 5v14M5 12h14" strokeWidth="2.5" />
    </Base>
  );
}

export function MinusIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M5 12h14" strokeWidth="2.5" />
    </Base>
  );
}

export function UsersIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M2.8 20a6.2 6.2 0 0 1 12.4 0" />
      <path d="M16 5.2a3.1 3.1 0 0 1 0 5.9M17.4 14.4a5.8 5.8 0 0 1 3.8 5.6" />
    </Base>
  );
}

export function SkullIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M12 2.8a7.2 7.2 0 0 0-7.2 7.2c0 2.3 1 4 2.5 5.1v3.1c0 1 .8 1.8 1.8 1.8h5.8c1 0 1.8-.8 1.8-1.8v-3.1c1.5-1.1 2.5-2.8 2.5-5.1A7.2 7.2 0 0 0 12 2.8Z" fill="currentColor" stroke="none" />
      <circle cx="9.2" cy="10.4" r="1.6" fill="#0b1222" stroke="none" />
      <circle cx="14.8" cy="10.4" r="1.6" fill="#0b1222" stroke="none" />
      <path d="M12 13.2v2.2M10 17.6v2.2M14 17.6v2.2" stroke="#0b1222" strokeWidth="1.6" />
    </Base>
  );
}

export function SparklesIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M12 3.2 13.8 8 18.6 9.8 13.8 11.6 12 16.4 10.2 11.6 5.4 9.8 10.2 8 12 3.2Z" fill="currentColor" stroke="none" />
      <path d="M18.6 14.4 19.5 17l2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6Z" fill="currentColor" stroke="none" />
      <path d="M5.2 14.8 5.8 16.5l1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6.6-1.7Z" fill="currentColor" stroke="none" />
    </Base>
  );
}

export function HomeIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M3.5 10.6 12 3.5l8.5 7.1V20a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1v-9.4Z" />
    </Base>
  );
}

export function XIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M6 6l12 12M18 6 6 18" strokeWidth="2.5" />
    </Base>
  );
}

export function ChevronRightIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="m9 5 7 7-7 7" strokeWidth="2.4" />
    </Base>
  );
}

export function ShieldIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M12 3 5 5.8v5.4c0 4.4 2.9 7.7 7 9.8 4.1-2.1 7-5.4 7-9.8V5.8L12 3Z" />
      <path d="m9 12 2.2 2.2L15.2 10" />
    </Base>
  );
}

export function LoaderIcon({ className = 'h-5 w-5 animate-spin', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M12 3a9 9 0 1 0 9 9" strokeWidth="2.6" />
    </Base>
  );
}

export function GamepadIcon({ className = 'h-5 w-5', ...props }: IconProps) {
  return (
    <Base className={className} {...props}>
      <path d="M7 8h10a4.5 4.5 0 0 1 4.4 5.5l-.7 3.5a2.6 2.6 0 0 1-4.5 1.2L14.8 16H9.2l-1.4 2.2a2.6 2.6 0 0 1-4.5-1.2l-.7-3.5A4.5 4.5 0 0 1 7 8Z" />
      <path d="M7.5 11.2v3.2M5.9 12.8h3.2" />
      <circle cx="15.6" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="17.8" cy="13.8" r="1" fill="currentColor" stroke="none" />
    </Base>
  );
}
