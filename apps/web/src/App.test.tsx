import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App';
import type { AuthClient, AuthSession, AuthUser } from './auth/client';
import type {
  ApiKey,
  CreatedApiKey,
  DataSource,
  FullPlan,
  NewApiKeyInput,
  NewTripInput,
  Place,
  Trip,
  UndoResult,
} from './data/types';

function makeTrip(id: string, name: string): Trip {
  return {
    id,
    ownerId: 'user-1',
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
    deletedAt: null,
    version: 1,
    name,
    startDate: '2027-05-01',
    baseCurrency: 'GBP',
    budgetTotalMinor: 150_000,
    homeCountry: 'GB',
  };
}

function makeFullPlan(trip: Trip): FullPlan {
  return {
    trip,
    pass: null,
    stops: [],
    legs: [],
    stays: [],
    planItems: [],
    costs: [],
    checks: [],
    budget: {
      stops: [],
      totals: { pool: 0, sharedCosts: 0, estimate: 0, planned: 0, booked: 0, spent: 0 },
    },
    passUsage: null,
    today: '2027-05-01',
  };
}

function makeApiKey(id: string, name: string, enabled: boolean): ApiKey {
  return {
    id,
    configId: 'default',
    name,
    start: null,
    referenceId: 'user-1',
    prefix: 'irp_',
    enabled,
    refillInterval: null,
    refillAmount: null,
    lastRefillAt: null,
    rateLimitEnabled: true,
    rateLimitTimeWindow: 86_400_000,
    rateLimitMax: 10,
    requestCount: 0,
    remaining: null,
    lastRequest: null,
    expiresAt: null,
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
    permissions: { api: ['read', 'write'] },
    metadata: null,
  };
}

class FakeAuth implements AuthClient {
  user: AuthUser | null = null;
  signOutCalls = 0;

  getSession(): Promise<AuthSession | null> {
    return Promise.resolve(this.user === null ? null : { user: this.user });
  }

  signIn(email: string, password: string): Promise<AuthSession> {
    if (password === 'wrong') {
      return Promise.reject(new Error('Invalid email or password'));
    }
    this.user = { id: 'user-1', email, name: 'Traveller' };
    return Promise.resolve({ user: this.user });
  }

  signOut(): Promise<void> {
    this.signOutCalls += 1;
    this.user = null;
    return Promise.resolve();
  }
}

class FakeDataSource implements DataSource {
  trips: Trip[] = [];
  apiKeys: ApiKey[] = [];
  createTripCalls: NewTripInput[] = [];
  fullPlanCalls: string[] = [];
  undoCalls = 0;
  createApiKeyCalls: NewApiKeyInput[] = [];
  disabledKeyIds: string[] = [];

  listTrips(): Promise<Trip[]> {
    return Promise.resolve(this.trips);
  }

  createTrip(input: NewTripInput): Promise<Trip> {
    this.createTripCalls.push(input);
    const trip: Trip = {
      id: `trip-${String(this.trips.length + 1)}`,
      ownerId: 'user-1',
      createdAt: '2027-01-01T00:00:00Z',
      updatedAt: '2027-01-01T00:00:00Z',
      deletedAt: null,
      version: 1,
      name: input.name,
      startDate: input.startDate,
      baseCurrency: 'GBP',
      budgetTotalMinor: input.budgetTotalMinor,
      homeCountry: 'GB',
    };
    this.trips.push(trip);
    return Promise.resolve(trip);
  }

  getFullPlan(tripId: string): Promise<FullPlan> {
    this.fullPlanCalls.push(tripId);
    const trip = this.trips.find((item) => item.id === tripId) ?? makeTrip(tripId, 'Test trip');
    return Promise.resolve(makeFullPlan(trip));
  }

  listPlaces(): Promise<Place[]> {
    return Promise.resolve([]);
  }

  undo(): Promise<UndoResult> {
    this.undoCalls += 1;
    return Promise.resolve({ changeSetId: `change-${String(this.undoCalls)}` });
  }

  listApiKeys(): Promise<ApiKey[]> {
    return Promise.resolve([...this.apiKeys]);
  }

  createApiKey(input: NewApiKeyInput): Promise<CreatedApiKey> {
    this.createApiKeyCalls.push(input);
    const created: CreatedApiKey = {
      ...makeApiKey(`key-${String(this.apiKeys.length + 1)}`, input.name, true),
      permissions: { api: input.scopes },
      token: `irp_secret_${String(this.apiKeys.length + 1)}`,
    };
    this.apiKeys.push(created);
    return Promise.resolve(created);
  }

  disableApiKey(tokenId: string): Promise<ApiKey> {
    this.disabledKeyIds.push(tokenId);
    const index = this.apiKeys.findIndex((key) => key.id === tokenId);
    const existing = index === -1 ? undefined : this.apiKeys[index];
    if (existing === undefined) {
      return Promise.reject(new Error('Key not found'));
    }
    const updated: ApiKey = { ...existing, enabled: false };
    this.apiKeys[index] = updated;
    return Promise.resolve(updated);
  }
}

function signedInAuth(): FakeAuth {
  const auth = new FakeAuth();
  auth.user = { id: 'user-1', email: 'traveller@example.com', name: 'Traveller' };
  return auth;
}

function renderAt(path: string, dataSource: FakeDataSource, auth: FakeAuth = signedInAuth()) {
  window.history.pushState({}, '', path);
  render(<App dataSource={dataSource} auth={auth} />);
  return auth;
}

async function renderSignedOut() {
  const user = userEvent.setup();
  const auth = new FakeAuth();
  const dataSource = new FakeDataSource();
  renderAt('/library', dataSource, auth);
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
  return { user, auth, dataSource };
}

async function setupSettingsKeyForm() {
  const user = userEvent.setup();
  const dataSource = new FakeDataSource();
  renderAt('/settings', dataSource);
  expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
  await user.type(screen.getByLabelText('Key name'), 'claude');
  return { user, dataSource };
}

async function setupLibraryTripForm() {
  const user = userEvent.setup();
  const dataSource = new FakeDataSource();
  renderAt('/library', dataSource);
  expect(await screen.findByRole('heading', { name: 'Library' })).toBeTruthy();
  await user.type(screen.getByLabelText('Name'), 'Iberia');
  return { user, dataSource };
}

afterEach(() => {
  cleanup();
  window.history.pushState({}, '', '/');
});

describe('web app foundation', () => {
  it('shows the sign-in form when signed out and the layout after signing in', async () => {
    const { user, auth } = await renderSignedOut();
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();

    await user.type(screen.getByLabelText('Email'), 'traveller@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery staple');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Library' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByText('Interrail Planner')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
    expect(auth.signOutCalls).toBe(1);
  });

  it('shows a sign-in error when credentials are rejected', async () => {
    const { user } = await renderSignedOut();
    await user.type(screen.getByLabelText('Email'), 'traveller@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Invalid email or password');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
  });

  it('creates a trip with the budget converted from pounds to pence', async () => {
    const { user, dataSource } = await setupLibraryTripForm();
    fireEvent.change(screen.getByLabelText('Start date'), {
      target: { value: '2027-05-01' },
    });
    await user.type(screen.getByLabelText('Budget (£)'), '1500.50');
    await user.click(screen.getByRole('button', { name: 'Create trip' }));

    await waitFor(() => {
      expect(dataSource.createTripCalls).toEqual([
        { name: 'Iberia', startDate: '2027-05-01', budgetTotalMinor: 150_050 },
      ]);
    });
    expect(await screen.findByRole('heading', { name: 'Plan' })).toBeTruthy();
  });

  it('validates the trip budget before creating a trip', async () => {
    const { user, dataSource } = await setupLibraryTripForm();
    await user.type(screen.getByLabelText('Budget (£)'), 'not a number');
    await user.click(screen.getByRole('button', { name: 'Create trip' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Enter the budget in pounds, for example 1500',
    );
    expect(dataSource.createTripCalls).toEqual([]);
  });

  it('calls undo and refetches the full plan', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    dataSource.trips = [makeTrip('trip-1', 'Test trip')];
    renderAt('/trips/trip-1/plan', dataSource);

    expect(await screen.findByRole('heading', { name: 'Plan' })).toBeTruthy();
    await waitFor(() => {
      expect(dataSource.fullPlanCalls).toHaveLength(1);
    });

    await user.click(screen.getByRole('button', { name: 'Undo' }));

    await waitFor(() => {
      expect(dataSource.undoCalls).toBe(1);
      expect(dataSource.fullPlanCalls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('shows a new API key once and removes a disabled key from the active list', async () => {
    const { user, dataSource } = await setupSettingsKeyForm();
    await user.click(screen.getByRole('button', { name: 'Create API key' }));

    expect(await screen.findByText('irp_secret_1')).toBeTruthy();
    expect(dataSource.createApiKeyCalls).toEqual([{ name: 'claude', scopes: ['read', 'write'] }]);
    expect(await screen.findByText('claude')).toBeTruthy();
    expect(screen.getAllByText('irp_secret_1')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Disable' }));

    await waitFor(() => {
      expect(dataSource.disabledKeyIds).toEqual(['key-1']);
      expect(screen.queryByText('claude')).toBeNull();
    });
  });

  it('requires at least one scope when creating an API key', async () => {
    const { user, dataSource } = await setupSettingsKeyForm();
    await user.click(screen.getByLabelText('Read'));
    await user.click(screen.getByLabelText('Write'));
    await user.click(screen.getByRole('button', { name: 'Create API key' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Choose at least one scope');
    expect(dataSource.createApiKeyCalls).toEqual([]);
  });
});
