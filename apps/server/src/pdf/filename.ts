const UNSAFE_FILENAME = /[\\/:*?"<>|\u0000-\u001f\u007f]+/g;

export function tripPdfFilename(tripName: string): string {
  const cleaned = tripName
    .trim()
    .replace(UNSAFE_FILENAME, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[-.\s]+/, '')
    .slice(0, 100)
    .trim();
  return `${cleaned === '' ? 'trip' : cleaned}.pdf`;
}

export function attachmentDisposition(filename: string): string {
  const ascii = filename
    .replace(/[^\x20-\x7e]/g, '_')
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
