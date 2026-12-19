import { useEffect, useRef, useState } from 'react';
import { defaultMapLoader, type MapHandle, type MapLoader } from './mapLoader';

interface MapPickerProps {
  lat: number | null;
  lon: number | null;
  onChange: (lat: number | null, lon: number | null) => void;
  mapLoader?: MapLoader | undefined;
}

type MapStatus = 'loading' | 'ready' | 'failed';

function parseCoordinate(value: string): number | null {
  if (value.trim() === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function MapPicker({ lat, lon, onChange, mapLoader }: MapPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<MapHandle | null>(null);
  const onChangeRef = useRef(onChange);
  const initialRef = useRef({ lat, lon });
  const [status, setStatus] = useState<MapStatus>('loading');

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    let cancelled = false;
    const loader = mapLoader ?? defaultMapLoader;
    void loader(container, {
      lat: initialRef.current.lat,
      lon: initialRef.current.lon,
      onPick: (nextLat, nextLon) => {
        onChangeRef.current(nextLat, nextLon);
      },
      onError: () => {
        if (!cancelled) {
          setStatus('failed');
        }
      },
    }).then(
      (handle) => {
        if (cancelled) {
          handle.destroy();
          return;
        }
        handleRef.current = handle;
        setStatus('ready');
      },
      () => {
        if (!cancelled) {
          setStatus('failed');
        }
      },
    );
    return () => {
      cancelled = true;
      handleRef.current?.destroy();
      handleRef.current = null;
    };
  }, [mapLoader]);

  useEffect(() => {
    if (status === 'ready' && handleRef.current !== null && lat !== null && lon !== null) {
      handleRef.current.setPoint(lat, lon);
    }
  }, [lat, lon, status]);

  if (status === 'failed') {
    return (
      <div className="map-fallback">
        <label>
          Latitude
          <input
            type="number"
            step="any"
            min={-90}
            max={90}
            value={lat ?? ''}
            onChange={(event) => {
              onChange(parseCoordinate(event.target.value), lon);
            }}
          />
        </label>
        <label>
          Longitude
          <input
            type="number"
            step="any"
            min={-180}
            max={180}
            value={lon ?? ''}
            onChange={(event) => {
              onChange(lat, parseCoordinate(event.target.value));
            }}
          />
        </label>
      </div>
    );
  }

  return (
    <div className="map-picker">
      <div ref={containerRef} className="map-canvas" aria-label="Map" />
      {status === 'loading' && <p>Loading map...</p>}
    </div>
  );
}
