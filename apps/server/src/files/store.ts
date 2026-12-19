import { createReadStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

export interface FileStore {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Readable>;
  delete(key: string): Promise<void>;
}

function isSafeKey(key: string): boolean {
  if (key.length === 0 || key.startsWith('/') || key.includes('\\')) {
    return false;
  }
  return key.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

export class LocalFileStore implements FileStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private pathFor(key: string): string {
    if (!isSafeKey(key)) {
      throw new Error('Invalid storage key');
    }
    return path.join(this.root, ...key.split('/'));
  }

  async put(key: string, body: Uint8Array, contentType: string): Promise<void> {
    if (contentType.length === 0) {
      throw new Error('Invalid content type');
    }
    const target = this.pathFor(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body);
  }

  get(key: string): Promise<Readable> {
    return Promise.resolve().then(() => createReadStream(this.pathFor(key)));
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }
}

export interface S3FileStoreConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function isAsyncIterable(value: unknown): value is AsyncIterable<Uint8Array | string> {
  return typeof value === 'object' && value !== null && Symbol.asyncIterator in value;
}

function isWebReadableStream(value: unknown): value is WebReadableStream<Uint8Array> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getReader' in value &&
    typeof value.getReader === 'function'
  );
}

function toReadable(value: unknown): Readable {
  if (value instanceof Readable) {
    return value;
  }
  if (isAsyncIterable(value)) {
    return Readable.from(value);
  }
  if (isWebReadableStream(value)) {
    return Readable.fromWeb(value);
  }
  throw new Error('Stored object has no readable body');
}

export type S3Command = PutObjectCommand | GetObjectCommand | DeleteObjectCommand;

export interface S3ClientLike {
  send(command: S3Command): Promise<unknown>;
}

function bodyFromResult(result: unknown): unknown {
  if (typeof result === 'object' && result !== null && 'Body' in result) {
    return result.Body;
  }
  return undefined;
}

export class S3FileStore implements FileStore {
  private readonly client: S3ClientLike;
  private readonly bucket: string;

  constructor(config: S3FileStoreConfig, client?: S3ClientLike) {
    this.bucket = config.bucket;
    if (client !== undefined) {
      this.client = client;
    } else {
      const sdk = new S3Client({
        endpoint: config.endpoint,
        region: config.region,
        forcePathStyle: true,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      });
      this.client = {
        send: (command) => sdk.send(command),
      };
    }
  }

  async put(key: string, body: Uint8Array, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async get(key: string): Promise<Readable> {
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return toReadable(bodyFromResult(result));
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

export type FileStoreConfig = { kind: 'local'; dir: string } | ({ kind: 's3' } & S3FileStoreConfig);

export function createFileStore(config: FileStoreConfig): FileStore {
  if (config.kind === 'local') {
    return new LocalFileStore(config.dir);
  }
  return new S3FileStore({
    endpoint: config.endpoint,
    region: config.region,
    bucket: config.bucket,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
  });
}
