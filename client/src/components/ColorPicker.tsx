import { PLAYER_COLORS, type PlayerColorId } from '@shared/constants';
import { CheckIcon } from './Icons';

interface ColorPickerProps {
  value: PlayerColorId;
  onChange: (colorId: PlayerColorId) => void;
  /** Colors already used by other players in the lobby. */
  usedColors?: PlayerColorId[];
  disabled?: boolean;
  label?: string;
}

export function ColorPicker({
  value,
  onChange,
  usedColors = [],
  disabled = false,
  label = 'Pick your bomber color',
}: ColorPickerProps) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="eyebrow">{label}</span>
        <span className="text-xs font-bold text-slate-300">
          {PLAYER_COLORS.find((color) => color.id === value)?.name}
        </span>
      </div>
      <div className="flex items-center gap-2.5" role="radiogroup" aria-label={label}>
        {PLAYER_COLORS.map((color) => {
          const selected = color.id === value;
          const taken = usedColors.includes(color.id) && !selected;
          const isDisabled = disabled || taken;
          return (
            <button
              key={color.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${color.name}${taken ? ' (taken)' : ''}`}
              title={taken ? `${color.name} is already taken` : color.name}
              disabled={isDisabled}
              onClick={() => onChange(color.id)}
              className={`group relative grid h-10 w-10 place-items-center rounded-full transition-all duration-150 ${
                selected ? 'scale-105 ring-2 ring-white ring-offset-2 ring-offset-[#0c1427]' : 'ring-1 ring-white/20'
              } ${taken ? 'cursor-not-allowed opacity-25 saturate-50' : !isDisabled ? 'hover:scale-105' : ''}`}
              style={{
                background: `radial-gradient(circle at 32% 26%, ${color.light} 0%, ${color.hex} 52%, ${color.dark} 100%)`,
                boxShadow: selected ? `0 0 22px -2px ${color.hex}` : undefined,
              }}
            >
              {selected && <CheckIcon className="h-4 w-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.6)]" />}
              {taken && (
                <span className="absolute inset-0 flex items-center justify-center text-[0.6rem] font-black text-white/80">
                  ✕
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
