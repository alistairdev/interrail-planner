import { createInterface } from 'node:readline';
import { createInterface as createPromisesInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { closeDb, createDb, runMigrations, type Database, type User } from '@interrail/db';
import { hashPassword } from './auth/password.js';
import { upsertUser } from './auth/service.js';
import { systemClock, type Clock } from './clock.js';
import { loadEnv } from './env.js';

export interface SetupCredentials {
  email: string;
  displayName: string;
  password: string;
}

export async function setupUser(
  db: Database,
  credentials: SetupCredentials,
  clock: Clock = systemClock,
): Promise<User> {
  const email = credentials.email.trim();
  const displayName = credentials.displayName.trim();
  if (email.length === 0 || displayName.length === 0 || credentials.password.length === 0) {
    throw new Error('Email, display name and password are required');
  }
  const passwordHash = await hashPassword(credentials.password);
  return upsertUser(db, { email, displayName, passwordHash }, clock);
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
    const displayName = await next('Display name: ');
    const password = await next('Password: ');
    return { email, displayName, password };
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
    const displayName = await rl.question('Display name: ');
    rl.close();
    const password = await promptHidden('Password: ');
    return { email, displayName, password };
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
    const user = await setupUser(db, credentials);
    process.stdout.write(`User ${user.email} saved.\n`);
  } finally {
    await closeDb(db);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
