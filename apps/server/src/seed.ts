import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { closeDb, createDb, runMigrations, seedTestData, type Database } from '@interrail/db';
import { createAuth, type AuthDeps } from './auth/createAuth.js';
import { loadEnv } from './env.js';

export async function seedTestDatabase(
  db: Database,
  authConfig: Omit<AuthDeps, 'db'>,
): Promise<void> {
  const password = randomBytes(32).toString('base64url');
  const auth = createAuth({ db, ...authConfig }, { allowSignUp: true });
  const result = await auth.api.signUpEmail({
    body: { email: 'test@example.com', password, name: 'Test User' },
  });
  await seedTestData(db, result.user.id);
}

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  const db = createDb(env.DATABASE_URL);
  try {
    await runMigrations(db);
    await seedTestDatabase(db, {
      appOrigin: env.APP_ORIGIN,
      authUrl: env.BETTER_AUTH_URL,
      nodeEnv: env.NODE_ENV,
      secret: env.BETTER_AUTH_SECRET,
    });
  } finally {
    await closeDb(db);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
