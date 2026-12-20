interface TravellersInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

export function parseTravellers(value: string): number | null {
  const count = Number(value);
  return Number.isInteger(count) && count >= 1 ? count : null;
}

export function TravellersInput({ label, value, onChange }: TravellersInputProps) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={1}
        step={1}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </label>
  );
}
