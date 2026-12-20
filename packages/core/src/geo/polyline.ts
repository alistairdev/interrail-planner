const ASCII_MIN = 63;
const ASCII_MAX = 126;
const CHUNK_MASK = 0x1f;
const CONTINUATION_MASK = 0x20;

function zigZagToSigned(value: number): number {
  return value % 2 === 1 ? -(value + 1) / 2 : value / 2;
}

export function decodePolyline(encoded: string, precision: number): [number, number][] {
  const factor = 10 ** precision;
  const points: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  function readSignedValue(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      if (index >= encoded.length) {
        throw new Error('Invalid polyline: truncated value');
      }
      const code = encoded.charCodeAt(index);
      index += 1;
      if (code < ASCII_MIN || code > ASCII_MAX) {
        throw new Error('Invalid polyline: character out of range');
      }
      const chunk = code - ASCII_MIN;
      result += (chunk & CHUNK_MASK) * 2 ** shift;
      if ((chunk & CONTINUATION_MASK) === 0) {
        return zigZagToSigned(result);
      }
      shift += 5;
    }
  }

  while (index < encoded.length) {
    lat += readSignedValue();
    lon += readSignedValue();
    points.push([lon / factor, lat / factor]);
  }
  return points;
}

function encodeSignedValue(value: number): string {
  let remaining = value < 0 ? ~value * 2 + 1 : value * 2;
  let encoded = '';
  while (remaining >= CONTINUATION_MASK) {
    encoded += String.fromCharCode((CHUNK_MASK & remaining) + CONTINUATION_MASK + ASCII_MIN);
    remaining = Math.floor(remaining / CONTINUATION_MASK);
  }
  encoded += String.fromCharCode(remaining + ASCII_MIN);
  return encoded;
}

/** Encodes [lon, lat] points into a Google-style polyline string at the given precision. */
export function encodePolyline(points: readonly [number, number][], precision: number): string {
  const factor = 10 ** precision;
  let prevLat = 0;
  let prevLon = 0;
  let encoded = '';
  for (const [lon, lat] of points) {
    const scaledLat = Math.round(lat * factor);
    const scaledLon = Math.round(lon * factor);
    encoded += encodeSignedValue(scaledLat - prevLat);
    encoded += encodeSignedValue(scaledLon - prevLon);
    prevLat = scaledLat;
    prevLon = scaledLon;
  }
  return encoded;
}
