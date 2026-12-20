export const MOTIS_API_VERSION = 'v6';
export const MOTIS_GEOCODE_VERSION = 'v1';
export const DEFAULT_ROUTING_DAILY_LIMIT = 720;
export const DEFAULT_MOTIS_BASE_URL = 'https://api.transitous.org/api/';

export const ROUTING_PROVIDER_NAMES = ['transitous', 'motis', 'db', 'hybrid'] as const;
export const DEFAULT_ROUTING_PROVIDER = 'transitous';

export const ATTRIBUTION = {
  transitous: {
    text: 'Timetable data: Transitous and its sources',
    url: 'https://transitous.org/sources/',
  },
  motis: {
    text: 'Timetable data: MOTIS',
    url: 'https://github.com/motis-project/motis',
  },
  db: {
    text: 'Timetable data: Deutsche Bahn',
    url: 'https://www.bahn.de/',
  },
  hybrid: {
    text: 'Timetable data: Transitous (MOTIS) & Deutsche Bahn',
    url: 'https://transitous.org/sources/',
  },
} as const;

export type RoutingProviderName = keyof typeof ATTRIBUTION;
