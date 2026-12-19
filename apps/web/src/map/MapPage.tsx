import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useFullPlan, usePlaces } from '../data/hooks';
import type { FullPlan } from '../data/types';
import { loadMap as defaultLoadMap, type LoadMapFn, type MapLoadHandle } from './loadMap';
import { mapFeatures, type MapFeatureCollection } from './mapFeatures';

interface MapPageProps {
  loadMap?: LoadMapFn | undefined;
}

interface MapErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface MapErrorBoundaryState {
  failed: boolean;
}

class MapErrorBoundary extends Component<MapErrorBoundaryProps, MapErrorBoundaryState> {
  override state: MapErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): MapErrorBoundaryState {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function ErrorNotice({ message }: { message: string }) {
  return (
    <p className="error" role="alert">
      {message}
    </p>
  );
}

function MapFallback({ plan }: { plan: FullPlan }) {
  const stops = [...plan.stops].sort((a, b) => a.position - b.position);
  const stopsById = new Map(stops.map((stop) => [stop.id, stop]));
  return (
    <section className="map-fallback" aria-label="Route fallback">
      <p>Map unavailable. Showing stops and legs instead.</p>
      <h2>Stops</h2>
      <ol>
        {stops.map((stop) => (
          <li key={stop.id}>
            {stop.city}
            {stop.arrivalDate !== null || stop.departureDate !== null
              ? ` (${stop.arrivalDate ?? 'unknown'} to ${stop.departureDate ?? 'unknown'})`
              : ''}
          </li>
        ))}
      </ol>
      <h2>Legs</h2>
      <ul>
        {plan.legs.map((leg) => {
          const from = stopsById.get(leg.fromStopId);
          const to = stopsById.get(leg.toStopId);
          const segments = leg.segments
            .map((segment) => `${segment.fromStation} to ${segment.toStation}`)
            .join('; ');
          return (
            <li key={leg.id}>
              {from?.city ?? 'Unknown stop'} to {to?.city ?? 'Unknown stop'} — {leg.mode},{' '}
              {leg.status}
              {segments.length > 0 ? ` (${segments})` : ''}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface TripMapProps {
  features: MapFeatureCollection;
  loadMapFn: LoadMapFn;
  plan: FullPlan;
}

function TripMap({ features, loadMapFn, plan }: TripMapProps) {
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<MapLoadHandle | null>(null);
  const featuresRef = useRef(features);

  useEffect(() => {
    featuresRef.current = features;
    if (ready && !failed) {
      handleRef.current?.setFeatures(features);
    }
  }, [features, ready, failed]);

  useEffect(() => {
    if (failed) {
      return;
    }
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    let cancelled = false;
    let handle: MapLoadHandle | null = null;
    async function start() {
      try {
        const element = containerRef.current;
        if (element === null) {
          return;
        }
        const loaded = await loadMapFn(element, {
          features: featuresRef.current,
          onError: () => {
            if (!cancelled) {
              setFailed(true);
            }
          },
        });
        if (cancelled) {
          loaded.destroy();
          return;
        }
        handle = loaded;
        handleRef.current = loaded;
        setReady(true);
      } catch {
        if (!cancelled) {
          setFailed(true);
        }
      }
    }
    void start();
    return () => {
      cancelled = true;
      handle?.destroy();
      handleRef.current = null;
    };
  }, [loadMapFn, failed]);

  if (failed) {
    return <MapFallback plan={plan} />;
  }

  return (
    <div className="trip-map-wrap">
      <div ref={containerRef} className="trip-map" aria-label="Trip map" />
      {!ready && <p>Loading map...</p>}
    </div>
  );
}

export function MapPage({ loadMap }: MapPageProps = {}) {
  const params = useParams<{ tripId: string }>();
  const tripId = params.tripId ?? '';
  const planQuery = useFullPlan(tripId === '' ? null : tripId);
  const placesQuery = usePlaces();
  const [showLibrary, setShowLibrary] = useState(false);
  const plan = planQuery.data;
  const places = placesQuery.data;
  const features = useMemo(
    () => (plan === undefined ? null : mapFeatures(plan, places ?? [], { showLibrary })),
    [plan, places, showLibrary],
  );
  const loadMapFn = loadMap ?? defaultLoadMap;

  if (tripId === '') {
    return <p>Trip not found</p>;
  }

  return (
    <section className="map-page">
      <div className="plan-header">
        <h1>Map</h1>
      </div>
      {planQuery.isPending && <p>Loading trip map...</p>}
      {planQuery.isError && <ErrorNotice message={planQuery.error.message} />}
      {placesQuery.isError && <ErrorNotice message={placesQuery.error.message} />}
      {plan !== undefined && features !== null && (
        <>
          <label className="map-toggle">
            <input
              type="checkbox"
              checked={showLibrary}
              onChange={(event) => {
                setShowLibrary(event.target.checked);
              }}
            />
            Show library
          </label>
          <MapErrorBoundary fallback={<MapFallback plan={plan} />}>
            <TripMap features={features} loadMapFn={loadMapFn} plan={plan} />
          </MapErrorBoundary>
          <p className="credit map-credit">
            Map data ©{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              OpenStreetMap
            </a>{' '}
            contributors · Tiles ©{' '}
            <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
              OpenFreeMap
            </a>
          </p>
        </>
      )}
    </section>
  );
}
