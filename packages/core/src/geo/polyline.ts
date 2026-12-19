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
