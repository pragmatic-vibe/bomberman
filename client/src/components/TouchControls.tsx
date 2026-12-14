import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Direction } from '@shared/constants';
import { BombIcon } from './Icons';

interface TouchControlsProps {
  onDirectionDown: (direction: Direction) => void;
  onDirectionUp: (direction: Direction) => void;
  onBomb: () => void;
  disabled?: boolean;
}

function ArrowGlyph({ direction }: { direction: Direction }) {
  const rotation = direction === 'up' ? 0 : direction === 'right' ? 90 : direction === 'down' ? 180 : 270;
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-7 w-7 drop-shadow-[0_2px_2px_rgba(0,0,0,.45)]"
      style={{ transform: `rotate(${rotation}deg)` }}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}

/**
 * Translucent on-screen D-pad + bomb button for touch devices / narrow
 * viewports. Multi-touch friendly: each direction key captures its pointer
 * so a player can hold a direction and tap BOMB with another finger.
 */
export function TouchControls({ onDirectionDown, onDirectionUp, onBomb, disabled = false }: TouchControlsProps) {
  const directionProps = (direction: Direction) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      if (disabled) return;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort (older iOS Safari).
      }
      onDirectionDown(direction);
    },
    onPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      onDirectionUp(direction);
    },
    onPointerCancel: () => onDirectionUp(direction),
    onLostPointerCapture: () => onDirectionUp(direction),
    onContextMenu: (event: ReactPointerEvent<HTMLButtonElement>) => event.preventDefault(),
  });

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-40 controls-safe ${
        disabled ? 'opacity-40' : ''
      }`}
      aria-label="Touch controls"
    >
      <div className="mx-auto flex w-full max-w-2xl items-end justify-between gap-4 px-4 pb-3 pt-6 sm:px-6">
        {/* D-pad */}
        <div className="pointer-events-auto touch-pad rounded-[2rem] border border-white/12 bg-slate-950/50 p-2.5 shadow-[0_18px_50px_-12px_rgba(0,0,0,.85)] backdrop-blur-md">
          <div className="grid grid-cols-3 grid-rows-3 gap-1.5">
            <span aria-hidden="true" />
            <button
              type="button"
              className="touch-key h-[3.35rem] w-[3.35rem]"
              aria-label="Move up"
              disabled={disabled}
              {...directionProps('up')}
            >
              <ArrowGlyph direction="up" />
            </button>
            <span aria-hidden="true" />

            <button
              type="button"
              className="touch-key h-[3.35rem] w-[3.35rem]"
              aria-label="Move left"
              disabled={disabled}
              {...directionProps('left')}
            >
              <ArrowGlyph direction="left" />
            </button>
            <span
              aria-hidden="true"
              className="grid h-[3.35rem] w-[3.35rem] place-items-center rounded-2xl border border-white/10 bg-white/[0.045] text-white/35"
            >
              <span className="h-3 w-3 rounded-full border-2 border-white/30" />
            </span>
            <button
              type="button"
              className="touch-key h-[3.35rem] w-[3.35rem]"
              aria-label="Move right"
              disabled={disabled}
              {...directionProps('right')}
            >
              <ArrowGlyph direction="right" />
            </button>

            <span aria-hidden="true" />
            <button
              type="button"
              className="touch-key h-[3.35rem] w-[3.35rem]"
              aria-label="Move down"
              disabled={disabled}
              {...directionProps('down')}
            >
              <ArrowGlyph direction="down" />
            </button>
            <span aria-hidden="true" />
          </div>
        </div>

        {/* Bomb button */}
        <div className="pointer-events-auto flex flex-col items-center gap-1.5 pb-2">
          <button
            type="button"
            disabled={disabled}
            aria-label="Place bomb"
            className="touch-bomb grid h-[5.6rem] w-[5.6rem] place-items-center rounded-full"
            onPointerDown={(event) => {
              event.preventDefault();
              if (disabled) return;
              onBomb();
            }}
            onContextMenu={(event) => event.preventDefault()}
          >
            <span className="flex flex-col items-center gap-0.5">
              <BombIcon className="h-10 w-10" />
              <span className="font-display text-[0.68rem] font-black tracking-[0.14em]">BOMB</span>
            </span>
          </button>
          <span className="text-[0.6rem] font-extrabold uppercase tracking-[0.18em] text-white/45">
            D-pad to move
          </span>
        </div>
      </div>
    </div>
  );
}
