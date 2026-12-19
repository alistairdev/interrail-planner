export const MOTIS_API_VERSION = 'v6';
export const MOTIS_GEOCODE_VERSION = 'v1';
export const DEFAULT_ROUTING_DAILY_LIMIT = 720;
export const DEFAULT_MOTIS_BASE_URL = 'https://api.transitous.org/api/';

export const ROUTING_PROVIDER_NAMES = ['transitous', 'motis'] as const;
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
} as const;

export type RoutingProviderName = keyof typeof ATTRIBUTION;
