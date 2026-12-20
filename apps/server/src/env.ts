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
  FILE_STORE: z.enum(['local', 's3']).default('local'),
  FILE_DIR: z.string().min(1).default('.data/files'),
  S3_ENDPOINT: z.string().default(''),
  S3_REGION: z.string().default(''),
  S3_BUCKET: z.string().default(''),
  S3_ACCESS_KEY_ID: z.string().default(''),
  S3_SECRET_ACCESS_KEY: z.string().default(''),
  OWNER_EMAIL: z.string().default(''),
  OWNER_NAME: z.string().default(''),
  OWNER_PASSWORD: z.string().default(''),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined>): Env {
  const env = envSchema.parse(source);
  if (
    env.FILE_STORE === 's3' &&
    [
      env.S3_ENDPOINT,
      env.S3_REGION,
      env.S3_BUCKET,
      env.S3_ACCESS_KEY_ID,
      env.S3_SECRET_ACCESS_KEY,
    ].some((value) => value.length === 0)
  ) {
    throw new Error('S3 settings are required when FILE_STORE=s3');
  }
  return env;
}
