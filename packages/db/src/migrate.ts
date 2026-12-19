import { fileURLToPath } from 'node:url';
import { closeDb, createDb, runMigrations } from './client.js';

export async function migrateDatabase(url: string): Promise<void> {
  const db = createDb(url);
  try {
    await runMigrations(db);
  } finally {
    await closeDb(db);
  }
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (url === undefined || url.length === 0) {
    throw new Error('DATABASE_URL is required');
  }
  await migrateDatabase(url);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
