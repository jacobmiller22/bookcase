import React from 'react';
import { Check } from 'lucide-react';

interface ThemeCheckboxProps {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly label: string;
  readonly testId?: string;
  readonly disabled?: boolean;
}

export const ThemeCheckbox: React.FC<ThemeCheckboxProps> = ({
  checked,
  onChange,
  label,
  testId,
  disabled = false,
}) => {
  return (
    <label
      className={`type-caption inline-flex cursor-pointer select-none items-center gap-2 text-[var(--theme-text-secondary)] ${
        disabled ? 'cursor-not-allowed opacity-50' : ''
      }`}
    >
      <span className="relative inline-flex shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] focus-within:ring-2 focus-within:ring-[var(--theme-accent-primary)]/60">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          data-testid={testId}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
        <span
          aria-hidden="true"
          className={`flex h-[18px] w-[18px] items-center justify-center rounded-[var(--theme-radius-button)] border transition-colors ${
            checked
              ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
              : 'border-[var(--theme-border-strong)] bg-[var(--theme-bg-input)] text-transparent'
          }`}
        >
          <Check className="h-3 w-3" strokeWidth={3} />
        </span>
      </span>
      <span>{label}</span>
    </label>
  );
};
