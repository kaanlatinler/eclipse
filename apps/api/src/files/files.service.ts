import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  type Attachment,
  type createFileSchema,
  ErrorCode,
  type fileUrlSchema,
  PICTURE,
  type pictureUrlsSchema,
  typeOfName,
  type uploadSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { lockUser } from '../auth/lock-user.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, StoredFile } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { placeOf, PlacesService } from '../places/places.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { contentMatches, isPicture, SNIFF_BYTES } from './sniff.js';
import { DOWNLOAD_URL_SECONDS, StorageService, UPLOAD_URL_SECONDS } from './storage.service.js';

const MB = 1024 * 1024;
const DECLARE = { name: 'file-declare', burst: 30, everyMs: 3_000 };
const COMPLETE = { name: 'file-complete', burst: 30, everyMs: 2_000 };
const DOWNLOAD = { name: 'file-download', burst: 300, everyMs: 100 };

const PICTURES = { name: 'picture-urls', burst: 60, everyMs: 500 };
const PICTURE_URL_SECONDS = 60 * 60;
/** Belongs to nothing. */
export const UNUSED = { attachment: null, avatarOf: null, iconOf: null } as const;

type Db = Prisma.TransactionClient;

/**
 * Files go from the client straight to storage. The client declares a file, uploads it with a
 * signed URL and reports back. Then it is copied to a key that no URL could ever write to, and
 * the copy is what gets checked and kept: nobody can swap the content afterwards.
 */
@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly places: PlacesService,
    private readonly throttle: ThrottleService,
  ) {}

  /** Files declared before this can no longer be written to with their upload URL. */
  static uploadsEndedBefore(): Date {
    return new Date(Date.now() - (UPLOAD_URL_SECONDS + 60) * 1000);
  }

  async declare(
    userId: string,
    { purpose, name, size, width, height }: z.output<typeof createFileSchema>,
  ): Promise<z.output<typeof uploadSchema>> {
    await this.throttle.pace(DECLARE, userId);
    const type = typeOfName(name);
    if (!type) throw new Error('A file name passed validation without a type');
    if (purpose !== 'ATTACHMENT' && (type !== PICTURE.type || size > PICTURE.maxBytes)) {
      throw rejected('A picture has to be a small PNG file');
    }
    if (size > this.env.MAX_FILE_MB * MB) {
      throw new ApiError(
        HttpStatus.PAYLOAD_TOO_LARGE,
        ErrorCode.FILE_TOO_LARGE,
        `Files can be up to ${this.env.MAX_FILE_MB} MB`,
      );
    }
    const file = await this.prisma.$transaction(async (tx) => {
      // One after another, so that parallel uploads cannot exceed the quota together.
      await lockUser(userId, tx);
      // Discarded files count until nobody can upload them any more.
      const { _sum } = await tx.storedFile.aggregate({
        where: { ownerId: userId },
        _sum: { sizeBytes: true },
      });
      if ((_sum.sizeBytes ?? 0) + size > this.env.STORAGE_QUOTA_MB * MB) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          ErrorCode.STORAGE_FULL,
          `Your files take up ${this.env.STORAGE_QUOTA_MB} MB, which is the most you can store. Delete some messages with files first.`,
        );
      }
      return tx.storedFile.create({
        data: {
          ownerId: userId,
          purpose,
          storageKey: `uploads/${randomUUID()}`,
          originalName: name,
          mimeType: type,
          sizeBytes: size,
          width: type.startsWith('image/') ? width : null,
          height: type.startsWith('image/') ? height : null,
        },
      });
    });
    return {
      id: file.id,
      url: await this.storage.signUpload(file.storageKey, type, size),
      headers: { 'Content-Type': type },
    };
  }

  /** Checks what arrived. Repeating it after success changes nothing. */
  async complete(userId: string, id: string): Promise<Attachment> {
    const file = await this.owned(userId, id);
    if (file.status === 'READY') return presentFile(file);
    await this.throttle.pace(COMPLETE, userId);

    const storageKey = `files/${uploadIdOf(file)}/${randomUUID()}`;
    let kept = false;
    try {
      if (!(await this.storage.copy(file.storageKey, storageKey))) {
        throw rejected('The file has not been uploaded');
      }
      const { head, size } = await this.storage.peek(storageKey, SNIFF_BYTES);
      const fits = file.purpose === 'ATTACHMENT' || isPicture(head);
      if (size !== file.sizeBytes || !contentMatches(file.mimeType, head) || !fits) {
        await this.discard([id]);
        throw rejected('The content of this file does not match its name');
      }
      const { count } = await this.prisma.storedFile.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'READY', storageKey, readyAt: new Date() },
      });
      // Not if another request was faster, or the file was removed meanwhile.
      kept = count > 0;
    } finally {
      await this.storage.delete([kept ? file.storageKey : storageKey]);
    }
    return presentFile(await this.owned(userId, id));
  }

  /** For whoever can see the message it is attached to. Anybody else gets the usual 404. */
  async url(userId: string, id: string): Promise<z.output<typeof fileUrlSchema>> {
    await this.throttle.pace(DOWNLOAD, userId);
    const file = await this.prisma.storedFile.findFirst({
      where: { id, status: 'READY' },
      include: {
        attachment: {
          select: {
            message: {
              select: { channelId: true, direct: { select: { conversationId: true } } },
            },
          },
        },
      },
    });
    const message = file?.attachment?.message;
    if (!file || !message) throw new NotFoundException();
    await this.places.find(userId, placeOf(message));
    return this.sign(file);
  }

  /** For somebody the caller has allowed to see it for another reason than its message. */
  async signedUrl(id: string): Promise<z.output<typeof fileUrlSchema>> {
    const file = await this.prisma.storedFile.findFirst({ where: { id, status: 'READY' } });
    if (!file) throw new NotFoundException();
    return this.sign(file);
  }

  private async sign({
    storageKey,
    mimeType,
    originalName,
  }: StoredFile): Promise<z.output<typeof fileUrlSchema>> {
    const expiresAt = new Date(Date.now() + DOWNLOAD_URL_SECONDS * 1000).toISOString();
    return { url: await this.storage.signDownload(storageKey, mimeType, originalName), expiresAt };
  }

  /**
   * Of people and servers. Whoever knows the ID has seen the person or server it belongs to, and
   * pictures are shown to everybody who can see those.
   */
  async pictures(userId: string, ids: string[]): Promise<z.output<typeof pictureUrlsSchema>> {
    await this.throttle.pace(PICTURES, userId);
    const files = await this.prisma.storedFile.findMany({
      where: {
        id: { in: ids },
        status: 'READY',
        OR: [{ avatarOf: { isNot: null } }, { iconOf: { isNot: null } }],
      },
    });
    const urls = await Promise.all(
      files.map(async ({ id, storageKey, mimeType }) => [
        id,
        await this.storage.signDownload(storageKey, mimeType, 'picture.png', PICTURE_URL_SECONDS),
      ]),
    );
    return { urls: Object.fromEntries(urls) as Record<string, string> };
  }

  /** Locks a picture that somebody is about to use. It must be their own, checked, and unused. */
  async claimPicture(
    userId: string,
    id: string,
    purpose: 'AVATAR' | 'SERVER_ICON',
    tx: Db,
  ): Promise<void> {
    await lockFiles([id], tx);
    const where = { id, ownerId: userId, purpose, status: 'READY', ...UNUSED } as const;
    if ((await tx.storedFile.count({ where })) === 0) {
      throw rejected('This picture is no longer there. Choose it again.');
    }
  }

  /** Takes back a file that has not been sent. */
  async remove(userId: string, id: string): Promise<void> {
    await this.owned(userId, id);
    if ((await this.discard([id])) === 0) throw new NotFoundException();
  }

  /** Locks files for a message. They must be the sender's own, checked, and not used yet. */
  async claim(userId: string, ids: string[], tx: Db): Promise<void> {
    if (ids.length === 0) return;
    await lockFiles(ids, tx);
    const count = await tx.storedFile.count({
      where: {
        id: { in: ids },
        ownerId: userId,
        purpose: 'ATTACHMENT',
        status: 'READY',
        attachment: null,
      },
    });
    if (count !== ids.length) throw rejected('A file is no longer there. Attach it again.');
  }

  /**
   * Deletes the files that belong to no message, person or server, and says how many. They are
   * marked first, so nothing can use them any more, and if storage fails the next cleanup tries
   * again. The row stays until the upload URL has ended: until then somebody could fill the
   * space again.
   */
  async discard(ids: string[]): Promise<number> {
    const files = await this.prisma.$transaction(async (tx) => {
      await lockFiles(ids, tx);
      const unused = await tx.storedFile.findMany({
        where: { id: { in: ids }, ...UNUSED },
      });
      await tx.storedFile.updateMany({
        where: { id: { in: unused.map(({ id }) => id) } },
        data: { status: 'DISCARDED' },
      });
      return unused;
    });
    await this.storage.delete(
      files.flatMap((file) => [...new Set([file.storageKey, `uploads/${uploadIdOf(file)}`])]),
    );
    await this.prisma.storedFile.deleteMany({
      where: {
        id: { in: files.map(({ id }) => id) },
        createdAt: { lt: FilesService.uploadsEndedBefore() },
      },
    });
    return files.length;
  }

  /** For what somebody took out of use. That is done, whether or not storage answers now. */
  async discardLeftovers(ids: string[]): Promise<void> {
    await this.discard(ids).catch((error: unknown) => {
      // Nobody can reach them any more, and the hourly cleanup tries again.
      this.logger.error('Deleting files failed', error instanceof Error ? error.stack : error);
    });
  }

  private async owned(ownerId: string, id: string): Promise<StoredFile> {
    const file = await this.prisma.storedFile.findFirst({
      where: { id, ownerId, status: { not: 'DISCARDED' } },
    });
    if (!file) throw new NotFoundException();
    return file;
  }
}

export function presentFile(file: StoredFile): Attachment {
  const { id, originalName, mimeType, sizeBytes, width, height } = file;
  return { id, name: originalName, type: mimeType, size: sizeBytes, width, height };
}

/** Keys are `uploads/<id>`, and `files/<id>/<random>` once checked. */
function uploadIdOf({ storageKey }: StoredFile): string {
  return storageKey.split('/')[1] ?? '';
}

/** In a fixed order, so that two requests for the same files cannot block each other. */
async function lockFiles(ids: string[], tx: Db): Promise<void> {
  await tx.$queryRaw`
    SELECT 1 FROM "stored_files" WHERE "id" = ANY(${ids}::uuid[]) ORDER BY "id" FOR UPDATE`;
}

function rejected(message: string): ApiError {
  return new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.FILE_REJECTED, message);
}
