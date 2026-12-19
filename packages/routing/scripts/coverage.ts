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
  type JourneyOption,
  type RoutingProvider,
  type Station,
} from '@interrail/routing';

interface StationSpec {
  label: string;
  query: string;
}

interface RouteSpec {
  from: string;
  to: string;
}

interface CoverageRow {
  route: string;
  date: LocalDate;
  options: string;
  firstDeparture: string;
  duration: string;
  changes: string;
  operators: string;
}

const STATIONS: readonly StationSpec[] = [
  { label: 'Paris', query: 'Paris' },
  { label: 'Zurich', query: 'Zurich' },
  { label: 'Munich', query: 'Munich' },
  { label: 'Prague', query: 'Prague' },
  { label: 'Kraków', query: 'Kraków' },
  { label: 'Budapest', query: 'Budapest' },
  { label: 'Belgrade', query: 'Belgrade' },
  { label: 'Sofia', query: 'Sofia' },
  { label: 'Sarajevo', query: 'Sarajevo' },
  { label: 'Podgorica/Bar', query: 'Bar' },
  { label: 'Thessaloniki', query: 'Thessaloniki' },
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

function buildRow(route: string, date: LocalDate, options: JourneyOption[]): CoverageRow {
  const first = options[0];
  return {
    route,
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
    'Date',
    'Options',
    'First departure',
    'Duration',
    'Changes',
    'Operators',
  ];
  const values = rows.map((row) => [
    row.route,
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
    const matches = await provider.searchStations(spec.query);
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
    for (const date of dates) {
      if (from === null || to === null) {
        rows.push({
          route: routeName,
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
      rows.push(buildRow(routeName, date, options));
    }
  }
  return rows;
}

async function main(): Promise<void> {
  const provider = createRoutingProvider(process.env);
  if (provider === null) {
    throw new Error('Routing lookup is off: set ROUTING_CONTACT');
  }
  const rows = await runCoverage(provider);
  printTable(rows);
}

if (process.argv[1]?.endsWith('coverage.js') === true) {
  await main();
}
