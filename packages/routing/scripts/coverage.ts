import { readFileSync } from 'node:fs';
import { Temporal } from '@js-temporal/polyfill';
import {
  localDateOf,
  localTimeOf,
  minutesBetween,
  zonedInstantFromLocal,
  type LocalDate,
} from '@interrail/core';
import {
  createRoutingProvider,
  type CacheStore,
  type GeoPoint,
  type JourneyOption,
  type RoutingDeps,
  type RoutingProvider,
  type Station,
  type UsageStore,
} from '@interrail/routing';

interface StationSpec {
  label: string;
  query: string;
  near: GeoPoint;
}

interface RouteSpec {
  from: string;
  to: string;
}

interface CoverageRow {
  route: string;
  stations: string;
  date: LocalDate;
  options: string;
  firstDeparture: string;
  duration: string;
  changes: string;
  operators: string;
}

const STATIONS: readonly StationSpec[] = [
  { label: 'Paris', query: 'Paris', near: { lat: 48.8566, lon: 2.3522 } },
  { label: 'Zurich', query: 'Zurich', near: { lat: 47.3769, lon: 8.5417 } },
  { label: 'Prague', query: 'Prague', near: { lat: 50.0755, lon: 14.4378 } },
  { label: 'Budapest', query: 'Budapest', near: { lat: 47.4979, lon: 19.0402 } },
  { label: 'Belgrade', query: 'Belgrade', near: { lat: 44.7866, lon: 20.4489 } },
  { label: 'Sofia', query: 'Sofia', near: { lat: 42.6977, lon: 23.3219 } },
  { label: 'Podgorica/Bar', query: 'Bar', near: { lat: 42.0931, lon: 19.1003 } },
  { label: 'Thessaloniki', query: 'Thessaloniki', near: { lat: 40.6401, lon: 22.9444 } },
];

const ROUTES: readonly RouteSpec[] = [
  { from: 'Budapest', to: 'Belgrade' },
  { from: 'Belgrade', to: 'Podgorica/Bar' },
  { from: 'Belgrade', to: 'Sofia' },
  { from: 'Sofia', to: 'Thessaloniki' },
  { from: 'Prague', to: 'Budapest' },
  { from: 'Paris', to: 'Zurich' },
];

const MATRIX_DATE: LocalDate = '2027-05-18';
const DEPARTURE_TIME = '07:00';

function loadFixture(name: string): unknown {
  const text = readFileSync(`packages/routing/fixtures/${name}`, 'utf8');
  const parsed: unknown = JSON.parse(text);
  return parsed;
}

function createDeps(): RoutingDeps {
  const entries = new Map<string, unknown>();
  const counts = new Map<string, number>();
  const stationFixtures = new Map<string, unknown>([
    ['Budapest', loadFixture('geocode-budapest.json')],
    ['Belgrade', loadFixture('geocode-belgrade.json')],
  ]);
  const cache: CacheStore = {
    get: (key) => {
      if (key.startsWith('stations:')) {
        for (const [label, payload] of stationFixtures) {
          if (key.includes(`:${label}:`)) {
            return Promise.resolve(payload);
          }
        }
      }
      return Promise.resolve(entries.get(key) ?? null);
    },
    set: (key, value) => {
      entries.set(key, value);
      return Promise.resolve();
    },
  };
  const usage: UsageStore = {
    increment: (day) => {
      const next = (counts.get(day) ?? 0) + 1;
      counts.set(day, next);
      return Promise.resolve(next);
    },
  };
  return {
    fetch: (url, init) => fetch(url, init),
    usage,
    cache,
  };
}

function laterDate(): LocalDate {
  return Temporal.Now.plainDateISO().add({ weeks: 4 }).toString();
}

function formatDuration(option: JourneyOption): string {
  const first = option.segments[0];
  const last = option.segments.at(-1);
  if (first === undefined || last === undefined) {
    return '—';
  }
  const totalMinutes = minutesBetween(first.departs.at, last.arrives.at);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours)}h ${String(minutes)}m`;
}

function operatorsOf(option: JourneyOption): string {
  const names = new Set<string>();
  for (const segment of option.segments) {
    if (segment.operator !== null && segment.operator.length > 0) {
      names.add(segment.operator);
    }
  }
  return names.size === 0 ? '—' : [...names].join(', ');
}

function formatFirstDeparture(option: JourneyOption | undefined): string {
  const first = option?.segments[0];
  if (first === undefined) {
    return '—';
  }
  return `${localDateOf(first.departs)} ${localTimeOf(first.departs)}`;
}

function buildRow(
  route: string,
  stations: string,
  date: LocalDate,
  options: JourneyOption[],
): CoverageRow {
  const first = options[0];
  return {
    route,
    stations,
    date,
    options: String(options.length),
    firstDeparture: formatFirstDeparture(first),
    duration: first === undefined ? '—' : formatDuration(first),
    changes: first === undefined ? '—' : String(Math.max(0, first.segments.length - 1)),
    operators: first === undefined ? '—' : operatorsOf(first),
  };
}

function printTable(rows: CoverageRow[]): void {
  const headers = [
    'Route',
    'Stations',
    'Date',
    'Options',
    'First departure',
    'Duration',
    'Changes',
    'Operators',
  ];
  const values = rows.map((row) => [
    row.route,
    row.stations,
    row.date,
    row.options,
    row.firstDeparture,
    row.duration,
    row.changes,
    row.operators,
  ]);
  const widths = headers.map((header, index) => {
    const column = values.map((row) => row[index]?.length ?? 0);
    return Math.max(header.length, ...column);
  });
  const formatRow = (cells: string[]): string =>
    `| ${cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join(' | ')} |`;
  console.log(formatRow(headers));
  console.log(`| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`);
  for (const row of values) {
    console.log(formatRow(row));
  }
}

async function lookupStations(provider: RoutingProvider): Promise<Map<string, Station | null>> {
  const found = new Map<string, Station | null>();
  for (const spec of STATIONS) {
    const matches = await provider.searchStations(spec.query, spec.near);
    found.set(spec.label, matches[0] ?? null);
  }
  return found;
}

async function runCoverage(provider: RoutingProvider): Promise<CoverageRow[]> {
  const stations = await lookupStations(provider);
  const dates: LocalDate[] = [MATRIX_DATE, laterDate()];
  const rows: CoverageRow[] = [];
  for (const route of ROUTES) {
    const from = stations.get(route.from) ?? null;
    const to = stations.get(route.to) ?? null;
    const routeName = `${route.from} → ${route.to}`;
    const stationNames =
      from === null || to === null ? 'station missing' : `${from.name} → ${to.name}`;
    for (const date of dates) {
      if (from === null || to === null) {
        rows.push({
          route: routeName,
          stations: stationNames,
          date,
          options: 'station missing',
          firstDeparture: '—',
          duration: '—',
          changes: '—',
          operators: '—',
        });
        continue;
      }
      const departAfter = zonedInstantFromLocal(date, DEPARTURE_TIME, from.timeZone).at;
      const options = await provider.searchJourneys({ from, to, departAfter });
      rows.push(buildRow(routeName, stationNames, date, options));
    }
  }
  return rows;
}

async function main(): Promise<void> {
  const provider = createRoutingProvider(process.env, createDeps());
  if (provider === null) {
    throw new Error('Routing lookup is off: set ROUTING_CONTACT');
  }
  const rows = await runCoverage(provider);
  printTable(rows);
}

if (process.argv[1]?.endsWith('coverage.js') === true) {
  await main();
}
