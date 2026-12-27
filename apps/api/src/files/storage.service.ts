import {
  CopyObjectCommand,
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  paginateListObjectsV2,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

export const UPLOAD_URL_SECONDS = 15 * 60;
export const DOWNLOAD_URL_SECONDS = 10 * 60;

/** The bucket. It is private: clients only ever get URLs for one object and a few minutes. */
@Injectable()
export class StorageService implements OnModuleInit, OnModuleDestroy {
  private readonly client: S3Client;
  private readonly Bucket: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.Bucket = env.S3_BUCKET;
    this.client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
  }

  /** Production buckets are made by whoever runs the service, with the rules they want. */
  async onModuleInit(): Promise<void> {
    if (this.env.NODE_ENV === 'production') return;
    const { Bucket } = this;
    try {
      await this.client.send(new HeadBucketCommand({ Bucket }));
    } catch (error) {
      if (!isMissing(error)) throw error;
      try {
        await this.client.send(new CreateBucketCommand({ Bucket }));
      } catch (failure) {
        if (
          !(failure instanceof S3ServiceException) ||
          !/^Bucket\w*(Exists|You)$/.test(failure.name)
        )
          throw failure;
      }
    }
  }

  onModuleDestroy(): void {
    this.client.destroy();
  }

  /** Accepts one PUT with exactly this type and length. */
  signUpload(Key: string, ContentType: string, ContentLength: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.Bucket, Key, ContentType, ContentLength }),
      {
        expiresIn: UPLOAD_URL_SECONDS,
        signableHeaders: new Set(['content-length', 'content-type', 'host']),
      },
    );
  }

  /** Always a download, never a page: a browser that opens the URL runs nothing. */
  signDownload(
    Key: string,
    type: string,
    name: string,
    seconds = DOWNLOAD_URL_SECONDS,
  ): Promise<string> {
    const plain = name.replaceAll(/[^\x20-\x7e]|["\\%]/g, '_');
    const exact = encodeURIComponent(name).replaceAll(
      /['()*]/g,
      (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.Bucket,
        Key,
        ResponseContentType: type,
        ResponseContentDisposition: `attachment; filename="${plain}"; filename*=UTF-8''${exact}`,
      }),
      { expiresIn: seconds },
    );
  }

  /** False if there is nothing at `from`. */
  async copy(from: string, to: string): Promise<boolean> {
    try {
      await this.client.send(
        new CopyObjectCommand({
          Bucket: this.Bucket,
          Key: to,
          CopySource: `${this.Bucket}/${from}`,
        }),
      );
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  }

  /** The first bytes, and how long the whole object is. */
  async peek(Key: string, bytes: number): Promise<{ head: Buffer; size: number }> {
    const { Body, ContentRange } = await this.client.send(
      new GetObjectCommand({ Bucket: this.Bucket, Key, Range: `bytes=0-${bytes - 1}` }),
    );
    const size = Number(ContentRange?.split('/')[1]);
    if (!Body || !Number.isSafeInteger(size)) throw new Error('Storage sent no usable range');
    return { head: Buffer.from(await Body.transformToByteArray()), size };
  }

  async delete(keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return;
    const { Errors } = await this.client.send(
      new DeleteObjectsCommand({
        Bucket: this.Bucket,
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
      }),
    );
    if (Errors?.length)
      throw new Error(`Storage kept ${Errors.length} objects: ${Errors[0]?.Code}`);
  }

  /** Keys under `Prefix` that were last written before `before`, up to 1000 at a time. */
  async *listOld(Prefix: string, before: Date): AsyncGenerator<string[]> {
    const pages = paginateListObjectsV2({ client: this.client }, { Bucket: this.Bucket, Prefix });
    for await (const { Contents = [] } of pages) {
      yield Contents.flatMap(({ Key, LastModified }) =>
        Key && LastModified && LastModified < before ? [Key] : [],
      );
    }
  }
}

function isMissing(error: unknown): boolean {
  return error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404;
}
