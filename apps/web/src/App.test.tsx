import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, HealthStatus, fetchHealth, healthLabel, loadHealth } from './App';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('renders the placeholder page title and initial health state', () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain('Interrail Planner');
    expect(html).toContain('Checking health...');
  });

  it('renders a health result', () => {
    expect(healthLabel(null)).toBe('Checking health...');
    const html = renderToStaticMarkup(<HealthStatus health={{ status: 'ok', db: 'ok' }} />);
    expect(html).toContain('Service: ok, database: ok');
  });

  it('loads a valid health response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{"status":"ok","db":"ok"}'))),
    );
    await expect(fetchHealth()).resolves.toEqual({ status: 'ok', db: 'ok' });
  });

  it('handles an invalid health response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('not json'))),
    );
    await expect(fetchHealth()).resolves.toEqual({ status: 'error', db: 'unknown' });
  });

  it('handles a failed health request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );
    await expect(fetchHealth()).resolves.toEqual({ status: 'error', db: 'unknown' });
  });

  it('passes the health result to the setter', async () => {
    const setHealth = vi.fn<(health: { status: string; db: string }) => void>();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{"status":"ok","db":"ok"}'))),
    );
    loadHealth(setHealth);
    await vi.waitFor(() => {
      expect(setHealth).toHaveBeenCalledWith({ status: 'ok', db: 'ok' });
    });
  });
});
