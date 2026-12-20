import type { NetworkCity } from '@interrail/core';
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useFullPlan, usePlaces } from '../data/hooks';
import type { FullPlan } from '../data/types';
import {
  loadMap as defaultLoadMap,
  type LoadMapFn,
  type MapLoadHandle,
  type MapPadding,
} from './loadMap';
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

interface TripMapOptions {
  padding?: MapPadding | undefined;
  showNetwork?: boolean | undefined;
  onSelectNetworkCity?: ((city: NetworkCity) => void) | undefined;
  selectedStopId?: string | null | undefined;
  onSelectStop?: ((stopId: string) => void) | undefined;
}

interface TripMapProps extends TripMapOptions {
  features: MapFeatureCollection;
  loadMapFn: LoadMapFn;
  plan: FullPlan;
}

function TripMap({
  features,
  loadMapFn,
  plan,
  padding,
  showNetwork = false,
  onSelectNetworkCity,
  selectedStopId = null,
  onSelectStop,
}: TripMapProps) {
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<MapLoadHandle | null>(null);
  const featuresRef = useRef(features);
  const showNetworkRef = useRef(showNetwork);
  const onSelectNetworkCityRef = useRef(onSelectNetworkCity);
  const selectedStopIdRef = useRef(selectedStopId);
  const onSelectStopRef = useRef(onSelectStop);

  useEffect(() => {
    onSelectNetworkCityRef.current = onSelectNetworkCity;
  }, [onSelectNetworkCity]);

  useEffect(() => {
    onSelectStopRef.current = onSelectStop;
  }, [onSelectStop]);

  useEffect(() => {
    selectedStopIdRef.current = selectedStopId;
    if (ready && !failed) {
      handleRef.current?.setSelectedStopId?.(selectedStopId);
    }
  }, [selectedStopId, ready, failed]);

  useEffect(() => {
    showNetworkRef.current = showNetwork;
    if (ready && !failed) {
      handleRef.current?.setShowNetwork?.(showNetwork);
    }
  }, [showNetwork, ready, failed]);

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
          padding,
          showNetwork: showNetworkRef.current,
          onSelectNetworkCity: (city) => {
            onSelectNetworkCityRef.current?.(city);
          },
          selectedStopId: selectedStopIdRef.current,
          onSelectStop: (stopId) => {
            onSelectStopRef.current?.(stopId);
          },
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
  }, [loadMapFn, failed, padding]);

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

export function MapCredit() {
  return (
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
  );
}

interface TripMapViewProps extends TripMapOptions {
  plan: FullPlan;
  features: MapFeatureCollection;
  loadMap?: LoadMapFn | undefined;
}

/** The trip's map with its fallback: the stops and legs as a list. */
export function TripMapView({
  plan,
  features,
  loadMap,
  padding,
  showNetwork,
  onSelectNetworkCity,
  selectedStopId,
  onSelectStop,
}: TripMapViewProps) {
  return (
    <MapErrorBoundary fallback={<MapFallback plan={plan} />}>
      <TripMap
        features={features}
        loadMapFn={loadMap ?? defaultLoadMap}
        plan={plan}
        padding={padding}
        showNetwork={showNetwork}
        onSelectNetworkCity={onSelectNetworkCity}
        selectedStopId={selectedStopId}
        onSelectStop={onSelectStop}
      />
    </MapErrorBoundary>
  );
}

/** The trip in the URL, its plan and places, and the map features they draw. */
export function useTripMap(showLibrary: boolean) {
  const params = useParams<{ tripId: string }>();
  const tripId = params.tripId ?? '';
  const planQuery = useFullPlan(tripId === '' ? null : tripId);
  const placesQuery = usePlaces();
  const plan = planQuery.data;
  const places = placesQuery.data;
  const features = useMemo(
    () => (plan === undefined ? null : mapFeatures(plan, places ?? [], { showLibrary })),
    [plan, places, showLibrary],
  );
  return { tripId, planQuery, placesQuery, plan, features };
}

export function MapPage({ loadMap }: MapPageProps = {}) {
  const [showLibrary, setShowLibrary] = useState(false);
  const { tripId, planQuery, placesQuery, plan, features } = useTripMap(showLibrary);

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
          <TripMapView plan={plan} features={features} loadMap={loadMap} />
          <MapCredit />
        </>
      )}
    </section>
  );
}
