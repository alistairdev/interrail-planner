import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Font } from '@react-pdf/renderer';

let fontsRegistered = false;

function fontPath(filename: string): string {
  return fileURLToPath(new URL(`../../assets/fonts/${filename}`, import.meta.url));
}

export function registerPdfFonts(): void {
  if (fontsRegistered) {
    return;
  }
  const regularPath = fontPath('NotoSans-Regular.ttf');
  const boldPath = fontPath('NotoSans-Bold.ttf');
  const missing = [regularPath, boldPath].filter((path) => !existsSync(path));
  if (missing.length > 0) {
    throw new Error(`Missing trip PDF font file: ${missing.join(', ')}`);
  }
  Font.register({
    family: 'NotoSans',
    fonts: [
      { src: regularPath, fontWeight: 400 },
      { src: boldPath, fontWeight: 700 },
    ],
  });
  fontsRegistered = true;
}
