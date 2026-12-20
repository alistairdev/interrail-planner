import { createInterface } from 'node:readline';
import { createInterface as createPromisesInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { closeDb, createDb, runMigrations, user, type Database } from '@interrail/db';
import { eq } from 'drizzle-orm';
import { createAuth, type AuthDeps } from './auth/createAuth.js';
import { loadEnv } from './env.js';

export interface SetupCredentials {
  email: string;
  name: string;
  password: string;
}

export type SetupAuthConfig = Omit<AuthDeps, 'db'>;

async function userExists(db: Database, email: string): Promise<boolean> {
  const rows = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);
  return rows.length > 0;
}

export async function setupUser(
  db: Database,
  credentials: SetupCredentials,
  authConfig: SetupAuthConfig,
): Promise<{ id: string; email: string; name: string }> {
  const email = credentials.email.trim();
  const name = credentials.name.trim();
  if (email.length === 0 || name.length === 0 || credentials.password.length === 0) {
    throw new Error('Email, name and password are required');
  }
  if (await userExists(db, email)) {
    throw new Error('A user with that email already exists');
  }
  const auth = createAuth({ db, ...authConfig }, { allowSignUp: true });
  const result = await auth.api.signUpEmail({
    body: { email, password: credentials.password, name },
  });
  return { id: result.user.id, email: result.user.email, name: result.user.name };
}

/**
 * Creates the owner's account when OWNER_EMAIL and OWNER_PASSWORD are set and
 * no user has that email yet. Hosted installs use this instead of opening
 * sign-up. Returns whether a user was created.
 */
export async function ensureOwnerUser(
  db: Database,
  owner: { email: string; name: string; password: string },
  authConfig: SetupAuthConfig,
): Promise<boolean> {
  const email = owner.email.trim();
  if (email.length === 0 || owner.password.length === 0) {
    return false;
  }
  if (await userExists(db, email)) {
    return false;
  }
  const name = owner.name.trim().length > 0 ? owner.name : (email.split('@')[0] ?? email);
  await setupUser(db, { email, name, password: owner.password }, authConfig);
  return true;
}

async function promptPiped(): Promise<SetupCredentials> {
  const rl = createInterface({ input: process.stdin, terminal: false });
  const iterator = rl[Symbol.asyncIterator]();
  const next = async (question: string): Promise<string> => {
    process.stdout.write(question);
    const result = await iterator.next();
    if (result.done) {
      throw new Error('Not enough input');
    }
    return result.value;
  };
  try {
    const email = await next('Email: ');
    const name = await next('Name: ');
    const password = await next('Password: ');
    return { email, name, password };
  } finally {
    rl.close();
  }
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    process.stdout.write(question);
    const input = process.stdin;
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    let value = '';
    const cleanup = () => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          reject(new Error('Aborted'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        value += ch;
      }
    };
    input.on('data', onData);
  });
}

async function promptInteractive(): Promise<SetupCredentials> {
  const rl = createPromisesInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });
  try {
    const email = await rl.question('Email: ');
    const name = await rl.question('Name: ');
    rl.close();
    const password = await promptHidden('Password: ');
    return { email, name, password };
  } finally {
    rl.close();
  }
}

async function readCredentials(): Promise<SetupCredentials> {
  return process.stdin.isTTY ? promptInteractive() : promptPiped();
}

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  const credentials = await readCredentials();
  const db = createDb(env.DATABASE_URL);
  try {
    await runMigrations(db);
    const saved = await setupUser(db, credentials, {
      appOrigin: env.APP_ORIGIN,
      authUrl: env.BETTER_AUTH_URL,
      nodeEnv: env.NODE_ENV,
      secret: env.BETTER_AUTH_SECRET,
    });
    process.stdout.write(`User ${saved.email} saved.\n`);
  } finally {
    await closeDb(db);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
