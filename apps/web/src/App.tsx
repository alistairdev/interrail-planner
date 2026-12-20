import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { authClient as defaultAuthClient, type AuthClient } from './auth/client';
import { AuthProvider, useAuth } from './auth/context';
import { SignInPage } from './auth/SignInPage';
import { ApiDataSource } from './data/ApiDataSource';
import { DataSourceProvider } from './data/context';
import type { DataSource } from './data/types';
import { LibraryPage } from './library/LibraryPage';
import type { MapLoader } from './library/mapLoader';
import type { PlaceSearchFn } from './library/placeSearch';
import { Layout } from './layout/Layout';
import type { LoadMapFn } from './map/loadMap';
import { MapPage } from './map/MapPage';
import { CostsPage } from './costs/CostsPage';
import { TodayPage } from './today/TodayPage';
import { PlanPage } from './plan/PlanPage';
import { SettingsPage } from './settings/SettingsPage';
import { NewTripDialog } from './layout/NewTripDialog';
import { TripCreatorDialog } from './creator/TripCreatorDialog';
import { TripHomePage } from './home/TripHomePage';
import { useTrips } from './data/hooks';

const defaultDataSource = new ApiDataSource();

export interface AppProps {
  dataSource?: DataSource;
  auth?: AuthClient;
  queryClient?: QueryClient;
  placeSearch?: PlaceSearchFn | undefined;
  mapLoader?: MapLoader | undefined;
  loadMap?: LoadMapFn | undefined;
}

/** Home is the first trip's map; with no trip yet, the library. */
function HomeRedirect() {
  const tripsQuery = useTrips();
  if (tripsQuery.isPending) {
    return <p>Loading...</p>;
  }
  const first = tripsQuery.data?.[0];
  if (first === undefined) {
    return <FirstTrip />;
  }
  return <Navigate to={`/trips/${first.id}`} replace />;
}

/** The start page before any trip exists: one clear next step. */
function FirstTrip() {
  const [open, setOpen] = useState(false);
  const [creatorOpen, setCreatorOpen] = useState(false);
  return (
    <section className="first-trip">
      <h1>Plan your first trip</h1>
      <p>Start with a name and a budget. Stops, trains and the map follow from there.</p>
      <div className="form-actions">
        <button
          type="button"
          className="button-primary"
          onClick={() => {
            setOpen(true);
          }}
        >
          Start a trip
        </button>
        <button
          type="button"
          onClick={() => {
            setCreatorOpen(true);
          }}
        >
          Trip creator
        </button>
      </div>
      {open && (
        <NewTripDialog
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
      {creatorOpen && (
        <TripCreatorDialog
          onClose={() => {
            setCreatorOpen(false);
          }}
        />
      )}
    </section>
  );
}

function AppRoutes({
  placeSearch,
  mapLoader,
  loadMap,
}: {
  placeSearch?: PlaceSearchFn | undefined;
  mapLoader?: MapLoader | undefined;
  loadMap?: LoadMapFn | undefined;
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <main>
        <p>Loading...</p>
      </main>
    );
  }
  if (user === null) {
    return <SignInPage />;
  }

  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<HomeRedirect />} />
        <Route
          path="trips/:tripId"
          element={<TripHomePage placeSearch={placeSearch} loadMap={loadMap} />}
        />
        <Route
          path="library"
          element={<LibraryPage placeSearch={placeSearch} mapLoader={mapLoader} />}
        />
        <Route path="trips/:tripId/plan" element={<PlanPage placeSearch={placeSearch} />} />
        <Route path="trips/:tripId/costs" element={<CostsPage />} />
        <Route path="trips/:tripId/map" element={<MapPage loadMap={loadMap} />} />
        <Route path="trips/:tripId/today" element={<TodayPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/library" replace />} />
      </Route>
    </Routes>
  );
}

export function App({
  dataSource,
  auth,
  queryClient,
  placeSearch,
  mapLoader,
  loadMap,
}: AppProps = {}) {
  const [client] = useState(
    () =>
      queryClient ??
      new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      }),
  );

  return (
    <QueryClientProvider client={client}>
      <DataSourceProvider dataSource={dataSource ?? defaultDataSource}>
        <AuthProvider client={auth ?? defaultAuthClient}>
          <BrowserRouter>
            <AppRoutes placeSearch={placeSearch} mapLoader={mapLoader} loadMap={loadMap} />
          </BrowserRouter>
        </AuthProvider>
      </DataSourceProvider>
    </QueryClientProvider>
  );
}
