import { readFileSync } from 'node:fs';
import { CompositeRoutingProvider } from './composite.js';
import {
  ATTRIBUTION,
  DEFAULT_MOTIS_BASE_URL,
  DEFAULT_ROUTING_DAILY_LIMIT,
  DEFAULT_ROUTING_PROVIDER,
  MOTIS_API_VERSION,
  ROUTING_PROVIDER_NAMES,
  type RoutingProviderName,
} from './constants.js';
import { DbProvider } from './db.js';
import { MotisProvider } from './motis.js';
import type { RoutingAttribution, RoutingDeps, RoutingProvider } from './types.js';

export interface RoutingEnv {
  ROUTING_PROVIDER?: string | undefined;
  ROUTING_BASE_URL?: string | undefined;
  ROUTING_CONTACT?: string | undefined;
  ROUTING_DAILY_LIMIT?: string | number | undefined;
}

function readPackageVersion(): string {
  const text = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
  const parsed: unknown = JSON.parse(text);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('version' in parsed) ||
    typeof parsed.version !== 'string'
  ) {
    throw new Error('Invalid package.json version');
  }
  return parsed.version;
}

const PACKAGE_VERSION = readPackageVersion();

function isProviderName(value: string): value is RoutingProviderName {
  return ROUTING_PROVIDER_NAMES.some((name) => name === value);
}

function providerName(value: string | undefined): RoutingProviderName {
  if (value === undefined || value === '') {
    return DEFAULT_ROUTING_PROVIDER;
  }
  if (isProviderName(value)) {
    return value;
  }
  throw new Error(`Unsupported routing provider: ${value}`);
}

function dailyLimit(value: string | number | undefined): number {
  if (value === undefined || value === '') {
    return DEFAULT_ROUTING_DAILY_LIMIT;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid routing daily limit: ${String(value)}`);
  }
  return parsed;
}

export function routingAttribution(env: RoutingEnv): RoutingAttribution {
  return ATTRIBUTION[providerName(env.ROUTING_PROVIDER)];
}

function defaultDeps(): RoutingDeps {
  const counts = new Map<string, number>();
  const entries = new Map<string, unknown>();
  return {
    fetch: (url, init) => fetch(url, init),
    usage: {
      get: (day) => Promise.resolve(counts.get(day) ?? 0),
      increment: (day) => {
        const next = (counts.get(day) ?? 0) + 1;
        counts.set(day, next);
        return Promise.resolve(next);
      },
    },
    cache: {
      get: (key) => Promise.resolve(entries.get(key) ?? null),
      set: (key, value) => {
        entries.set(key, value);
        return Promise.resolve();
      },
    },
  };
}

export function createRoutingProvider(
  env: RoutingEnv,
  deps: RoutingDeps = defaultDeps(),
): RoutingProvider | null {
  const contact = env.ROUTING_CONTACT?.trim() ?? '';
  if (contact.length === 0) {
    return null;
  }
  const provider = providerName(env.ROUTING_PROVIDER);
  const limit = dailyLimit(env.ROUTING_DAILY_LIMIT);
  if (provider === 'db') {
    return new DbProvider({ contact, packageVersion: PACKAGE_VERSION, dailyLimit: limit }, deps);
  }
  const baseUrl =
    env.ROUTING_BASE_URL === undefined || env.ROUTING_BASE_URL.trim() === ''
      ? DEFAULT_MOTIS_BASE_URL
      : env.ROUTING_BASE_URL;
  const motis = new MotisProvider(
    {
      baseUrl,
      contact,
      packageVersion: PACKAGE_VERSION,
      apiVersion: MOTIS_API_VERSION,
      dailyLimit: limit,
    },
    deps,
  );
  if (provider === 'hybrid') {
    const db = new DbProvider(
      { contact, packageVersion: PACKAGE_VERSION, dailyLimit: limit },
      deps,
    );
    return new CompositeRoutingProvider(motis, db, deps.cache);
  }
  return motis;
}
