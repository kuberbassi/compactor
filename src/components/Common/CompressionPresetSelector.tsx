import type { CompressionPreset } from '../../utils/batch';

interface CompressionPresetSelectorProps {
  value: CompressionPreset;
  onChange: (preset: CompressionPreset) => void;
  compact?: boolean;
}

const PRESETS: Array<{ value: CompressionPreset; label: string; hint: string }> = [
  { value: 'light', label: 'Light', hint: 'High quality' },
  { value: 'balanced', label: 'Balanced', hint: 'Recommended' },
  { value: 'maximum', label: 'Max', hint: 'Smallest file' },
];

export const CompressionPresetSelector = ({ value, onChange, compact = false }: CompressionPresetSelectorProps) => (
  <div className={`compression-preset-selector ${compact ? 'compression-presets--compact flex items-center' : 'space-y-1.5'}`}>
    {!compact && (
      <div className="compression-preset-selector__header flex items-center justify-between text-[11px] font-semibold text-zinc-400">
        <span>Compression strength</span>
        <span className="text-zinc-500 text-[10px]">
          {PRESETS.find(p => p.value === value)?.hint || 'Balanced'}
        </span>
      </div>
    )}
    <div className={compact ? 'ribbon-segmented' : 'compression-preset-selector__grid grid grid-cols-3 gap-1 bg-[#151615] border border-[var(--hw-border)] p-1 rounded-xl'}>
      {PRESETS.map(preset => (
        <button
          key={preset.value}
          type="button"
          aria-pressed={value === preset.value}
          onClick={() => onChange(preset.value)}
          className={
            compact
              ? `ribbon-segmented__item ${value === preset.value ? 'is-active' : ''}`
              : `compression-preset-selector__item px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold transition-all text-center cursor-pointer select-none flex items-center justify-center ${
                  value === preset.value
                    ? 'bg-[#ececed] text-[#151615] font-bold'
                    : 'text-zinc-400 hover:text-white hover:bg-white/5'
                }`
          }
        >
          {preset.label}
        </button>
      ))}
    </div>
  </div>
);
