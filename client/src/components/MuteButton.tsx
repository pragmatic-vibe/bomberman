import { VolumeOffIcon, VolumeOnIcon } from './Icons';

interface MuteButtonProps {
  muted: boolean;
  onToggle: () => void;
  className?: string;
}

export function MuteButton({ muted, onToggle, className = '' }: MuteButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
      aria-pressed={muted}
      title={muted ? 'Unmute sound' : 'Mute sound'}
      className={`btn btn-secondary btn-sm ${className}`}
    >
      {muted ? <VolumeOffIcon className="h-4 w-4 text-rose-300" /> : <VolumeOnIcon className="h-4 w-4 text-emerald-300" />}
      <span className="hidden sm:inline">{muted ? 'Unmute' : 'Mute'}</span>
    </button>
  );
}
