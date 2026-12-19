import { createDb, fxRates, runMigrations, type Database } from '@interrail/db';

const CHECK_TIMEOUT_MS = 2000;

export async function openDatabase(databaseUrl: string): Promise<Database> {
  const db = createDb(databaseUrl);
  await runMigrations(db);
  return db;
}

export async function checkDatabase(db: Database): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, CHECK_TIMEOUT_MS);
      timer.unref();
    }).then((): never => {
      throw new Error('Database check timed out');
    });
    await Promise.race([db.select().from(fxRates), timeout]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
