import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { Message } from '@eclipse/shared';
import { PrismaService } from '../database/prisma.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { MessageReader } from './message-reader.js';
import { fetchPage, PUBLIC_INTERNET } from './page-fetcher.js';

const MAX_LINKS = 3;
const MAX_AT_ONCE = 8;
const MAX_WAITING = 200;
const FRESH_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Adds previews to messages after they were sent. They are a courtesy: when a page does not
 * answer, or too many are waiting, the message simply stays without.
 */
@Injectable()
export class LinkPreviewsService {
  private readonly logger = new Logger(LinkPreviewsService.name);
  private readonly waiting: (() => Promise<void>)[] = [];
  private running = 0;
  /** Tests replace this to reach a server of their own. */
  rules = PUBLIC_INTERNET;

  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: MessageReader,
    private readonly realtime: RealtimePublisher,
  ) {}

  add({ id, content }: Message): void {
    const links = linksIn(content);
    if (links.length === 0 || this.waiting.length >= MAX_WAITING) return;
    this.waiting.push(() => this.attach(id, content, links));
    this.next();
  }

  private next(): void {
    if (this.running >= MAX_AT_ONCE) return;
    const work = this.waiting.shift();
    if (!work) return;
    this.running++;
    work()
      .catch((error: unknown) => {
        this.logger.error('A link preview failed', error instanceof Error ? error.stack : error);
      })
      .finally(() => {
        this.running--;
        this.next();
      });
  }

  private async attach(messageId: string, content: string, links: string[]): Promise<void> {
    const found = (await Promise.all(links.map((url) => this.preview(url)))).filter(
      (id) => id !== null,
    );
    if (found.length === 0) return;
    const attached = await this.prisma.$transaction(async (tx) => {
      // Not if it was edited or deleted while the pages loaded.
      const [current] = await tx.$queryRaw<{ channelId: string; serverId: string }[]>`
        SELECT m."channelId", c."serverId" FROM "messages" AS m
        JOIN "channels" AS c ON c."id" = m."channelId"
        WHERE m."id" = ${messageId}::uuid AND m."content" = ${content} AND m."deletedAt" IS NULL
        FOR UPDATE OF m`;
      if (!current) return null;
      await tx.messageLinkPreview.createMany({
        data: found.map((previewId) => ({ messageId, previewId })),
        skipDuplicates: true,
      });
      return current;
    });
    if (!attached) return;
    const [message] = await this.reader.read(
      { id: messageId, channelId: attached.channelId },
      // Reactions are not sent, so it does not matter whose they would be.
      { viewerId: messageId, serverId: attached.serverId },
    );
    if (message) this.realtime.toChannel(attached.channelId, 'message:updated', message);
  }

  /** From the cache if it is fresh. That a page has nothing to show is remembered as well. */
  private async preview(url: string): Promise<string | null> {
    const urlHash = createHash('sha256').update(url).digest();
    const known = await this.prisma.linkPreview.findUnique({ where: { urlHash } });
    if (known && known.fetchedAt.getTime() > Date.now() - FRESH_MS) {
      return known.title || known.description ? known.id : null;
    }
    const page = await fetchPage(url, this.rules).catch((error: unknown) => {
      // Without the address: it is part of what somebody wrote.
      this.logger.debug(`A linked page did not answer: ${(error as Error).name}`);
      return null;
    });
    const data = {
      ...(page ?? { title: null, description: null, siteName: null }),
      fetchedAt: new Date(),
    };
    const { id } = await this.prisma.linkPreview.upsert({
      where: { urlHash },
      create: { urlHash, url, ...data },
      update: data,
    });
    return page ? id : null;
  }
}

/** The first few different links, without the punctuation of the sentence around them. */
export function linksIn(content: string): string[] {
  const links = new Set<string>();
  for (const [match] of content.matchAll(/\bhttps?:\/\/[^\s<>"]{1,2040}/gi)) {
    const url = URL.parse(match.replace(/[.,;:!?'*_)\]}]+$/, ''));
    if (!url) continue;
    url.hash = '';
    if (url.href.length <= 2048) links.add(url.href);
    if (links.size === MAX_LINKS) break;
  }
  return [...links];
}
