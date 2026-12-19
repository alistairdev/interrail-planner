import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LocalFileStore,
  S3FileStore,
  createFileStore,
  type S3ClientLike,
  type S3Command,
  type S3FileStoreConfig,
} from './store.js';

function collect(stream: Readable): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    stream.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    stream.on('error', reject);
  });
}

const S3_CONFIG: S3FileStoreConfig = {
  endpoint: 'http://localhost:3900',
  region: 'garage',
  bucket: 'interrail',
  accessKeyId: 'test-key',
  secretAccessKey: 'test-secret',
};

describe('LocalFileStore', () => {
  const roots: string[] = [];

  afterEach(async () => {
    while (roots.length > 0) {
      const root = roots.pop();
      if (root !== undefined) {
        await rm(root, { recursive: true, force: true });
      }
    }
  });

  it('writes, reads as a stream and deletes files under the folder', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'interrail-files-'));
    roots.push(root);
    const store = new LocalFileStore(root);
    const bytes = new Uint8Array([1, 2, 3, 4]);

    await store.put('nested/key', bytes, 'image/png');
    expect(await readFile(path.join(root, 'nested', 'key'))).toEqual(Buffer.from(bytes));
    expect(await collect(await store.get('nested/key'))).toEqual(Buffer.from(bytes));

    await store.delete('nested/key');
    await expect(readFile(path.join(root, 'nested', 'key'))).rejects.toThrow();
  });

  it('rejects keys that try to leave the folder', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'interrail-files-'));
    roots.push(root);
    const store = new LocalFileStore(root);
    await expect(store.put('../escape', new Uint8Array([1]), 'text/plain')).rejects.toThrow(
      'Invalid storage key',
    );
    await expect(store.get('/absolute')).rejects.toThrow('Invalid storage key');
    await expect(store.put('a\\b', new Uint8Array([1]), 'text/plain')).rejects.toThrow(
      'Invalid storage key',
    );
    await expect(store.delete('a/./b')).rejects.toThrow('Invalid storage key');
    await expect(store.delete('')).rejects.toThrow('Invalid storage key');
    await expect(store.put('ok', new Uint8Array([1]), '')).rejects.toThrow('Invalid content type');
  });
});

describe('S3FileStore', () => {
  it('sends put, get and delete commands through the client', async () => {
    const calls: S3Command[] = [];
    const stored = Readable.from([new Uint8Array([9, 8, 7])]);
    const client: S3ClientLike = {
      send: (command) => {
        calls.push(command);
        if (command instanceof GetObjectCommand) {
          return Promise.resolve({ Body: stored });
        }
        return Promise.resolve({});
      },
    };
    const store = new S3FileStore(S3_CONFIG, client);
    const bytes = new Uint8Array([1, 2, 3]);

    await store.put('opaque-key', bytes, 'application/pdf');
    const put = calls[0];
    if (!(put instanceof PutObjectCommand)) {
      throw new Error('Expected PutObjectCommand');
    }
    expect(put.input).toMatchObject({
      Bucket: 'interrail',
      Key: 'opaque-key',
      ContentType: 'application/pdf',
    });
    expect(put.input.Body).toBe(bytes);

    const stream = await store.get('opaque-key');
    const get = calls[1];
    if (!(get instanceof GetObjectCommand)) {
      throw new Error('Expected GetObjectCommand');
    }
    expect(get.input).toEqual({ Bucket: 'interrail', Key: 'opaque-key' });
    expect(await collect(stream)).toEqual(Buffer.from([9, 8, 7]));

    await store.delete('opaque-key');
    const remove = calls[2];
    if (!(remove instanceof DeleteObjectCommand)) {
      throw new Error('Expected DeleteObjectCommand');
    }
    expect(remove.input).toEqual({ Bucket: 'interrail', Key: 'opaque-key' });
  });

  it('converts async iterable and web stream bodies and rejects missing bodies', async () => {
    const iterableBody = {
      [Symbol.asyncIterator]() {
        let emitted = false;
        return {
          next: () => {
            if (emitted) {
              return Promise.resolve({ done: true as const, value: undefined });
            }
            emitted = true;
            return Promise.resolve({ done: false as const, value: new Uint8Array([4, 5]) });
          },
        };
      },
    };
    const webBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([6]));
        controller.close();
      },
    });
    const bodies: unknown[] = [iterableBody, webBody, undefined];
    let index = 0;
    const client: S3ClientLike = {
      send: () => {
        const body = bodies[index];
        index += 1;
        return Promise.resolve({ Body: body });
      },
    };
    const store = new S3FileStore(S3_CONFIG, client);

    expect(await collect(await store.get('a'))).toEqual(Buffer.from([4, 5]));
    expect(await collect(await store.get('b'))).toEqual(Buffer.from([6]));
    await expect(store.get('c')).rejects.toThrow('Stored object has no readable body');
  });

  it('creates local and s3 stores from configuration', () => {
    const local = createFileStore({ kind: 'local', dir: '/tmp/interrail-test-files' });
    expect(local).toBeInstanceOf(LocalFileStore);
    const s3 = createFileStore({ kind: 's3', ...S3_CONFIG });
    expect(s3).toBeInstanceOf(S3FileStore);
    expect(new S3FileStore(S3_CONFIG)).toBeInstanceOf(S3FileStore);
  });
});
