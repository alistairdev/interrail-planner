import {
  DEFAULT_MOTIS_BASE_URL,
  DEFAULT_ROUTING_DAILY_LIMIT,
  DEFAULT_ROUTING_PROVIDER,
  ROUTING_PROVIDER_NAMES,
} from '@interrail/routing';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  APP_ORIGIN: z.url().default('http://localhost:3000'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url().default('http://localhost:3000'),
  FX_FETCH: z.enum(['on', 'off']).default('on'),
  ROUTING_PROVIDER: z.enum(ROUTING_PROVIDER_NAMES).default(DEFAULT_ROUTING_PROVIDER),
  ROUTING_BASE_URL: z.url().default(DEFAULT_MOTIS_BASE_URL),
  ROUTING_CONTACT: z.string().default(''),
  ROUTING_DAILY_LIMIT: z.coerce.number().int().min(1).default(DEFAULT_ROUTING_DAILY_LIMIT),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined>): Env {
  return envSchema.parse(source);
}
