export function poundsToPence(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const parts = trimmed.split('.');
  const whole = parts[0] ?? '';
  const fraction = parts[1] ?? '';
  const pence = (whole.length === 0 ? 0 : Number(whole)) * 100;
  const minor = fraction.length === 0 ? 0 : Number(fraction.padEnd(2, '0'));
  const total = pence + minor;
  return Number.isSafeInteger(total) ? total : null;
}

export function penceToPounds(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const absolute = Math.abs(minor);
  const whole = Math.floor(absolute / 100);
  const pence = absolute % 100;
  return `${sign}${String(whole)}.${String(pence).padStart(2, '0')}`;
}
