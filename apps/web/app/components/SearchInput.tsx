import type { ChangeEvent, JSX } from 'react';

type SearchInputProps = {
  value: string;
  onChange: (value: string) => void;
  compact?: boolean;
};

export function SearchInput({ value, onChange, compact = false }: SearchInputProps): JSX.Element {
  return (
    <label className="search-field">
      <span className={compact ? "sr-only" : "field-label"}>Guess the player</span>
      <input
        type="text"
        data-lineup-guess-input=""
        value={value}
        placeholder={compact ? "Guess the player" : "Type a player name"}
        autoComplete="off"
        maxLength={100}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const nextValue = 'value' in event.target && typeof event.target.value === 'string'
            ? event.target.value
            : '';
          onChange(nextValue);
        }}
      />
    </label>
  );
}
