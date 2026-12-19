import exifr from 'exifr';

export async function captureDate(exif?: Buffer) {
  const unknown = { capturedAt: null, offset: null };
  if (!exif) return unknown;
  const tiff = exif.subarray(0, 6).equals(Buffer.from('Exif\0\0')) ? exif.subarray(6) : exif;
  let tags;
  try {
    tags = await exifr.parse(tiff, { pick: ['DateTimeOriginal', 'OffsetTimeOriginal'], reviveValues: false });
  } catch {
    // An unreadable optional metadata block must not prevent a photo import.
    return unknown;
  }
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(tags?.DateTimeOriginal ?? '');
  if (!match || match[1] === '0000') return unknown;
  const capturedAt = match[1] + '-' + match[2] + '-' + match[3] + 'T' + match[4];
  // Round-trip calendar fields without applying the host timezone or accepting rolled dates.
  const check = new Date(capturedAt + 'Z');
  if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0, 19) !== capturedAt) return unknown;
  const rawOffset = tags?.OffsetTimeOriginal;
  const offset: string | null = typeof rawOffset === 'string' && /^[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00)$/.test(rawOffset)
    ? rawOffset : null;
  return { capturedAt, offset };
}
