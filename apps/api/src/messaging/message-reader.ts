import { Injectable } from '@nestjs/common';
import type { Message, Person } from '@eclipse/shared';
import { PrismaService } from '../database/prisma.service.js';
import { presentFile } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { placeOf } from '../places/places.service.js';
import { PERSON, presentPerson } from '../users/present-person.js';

const QUOTE_LENGTH = 200;

type Db = Prisma.TransactionClient;

const parts = {
  replyTo: { select: { id: true, content: true, deletedAt: true, authorId: true } },
  mentions: { select: { userId: true } },
  attachments: { select: { file: true }, orderBy: { position: 'asc' } },
  linkPreviews: { select: { preview: true }, orderBy: { previewId: 'asc' } },
  pin: { select: { messageId: true } },
  direct: { select: { conversationId: true } },
} satisfies Prisma.MessageInclude;
type Row = Prisma.MessageGetPayload<{ include: typeof parts }>;

/** Turns stored messages into what clients see. The caller has checked that they may. */
@Injectable()
export class MessageReader {
  constructor(private readonly prisma: PrismaService) {}

  /** In the order asked for. Everything about a page of messages is read in a few queries. */
  async read(
    where: Prisma.MessageWhereInput,
    options: {
      viewerId: string;
      /** Whose nicknames count. Null in a conversation. */
      serverId: string | null;
      order?: 'asc' | 'desc';
      take?: number;
    },
    db: Db = this.prisma,
  ): Promise<Message[]> {
    const rows = await db.message.findMany({
      where: { ...where, deletedAt: null },
      include: parts,
      orderBy: { id: options.order ?? 'asc' },
      ...(options.take !== undefined && { take: options.take }),
    });
    const [reactions, people] = await Promise.all([
      this.reactionsTo(
        rows.map(({ id }) => id),
        options.viewerId,
        db,
      ),
      this.people(rows, options.serverId, db),
    ]);
    const named = (id: string) => {
      const person = people.get(id);
      if (!person) throw new Error(`Person ${id} is missing`);
      return person;
    };
    return rows.map((row) => ({
      id: row.id,
      serverId: options.serverId,
      placeId: placeOf(row),
      clientNonce: row.clientNonce,
      author: named(row.authorId),
      content: row.content,
      createdAt: row.createdAt.toISOString(),
      editedAt: row.editedAt?.toISOString() ?? null,
      pinned: row.pin !== null,
      replyTo: row.replyTo && {
        id: row.replyTo.id,
        author: row.replyTo.deletedAt ? null : named(row.replyTo.authorId),
        content: quote(row.replyTo.content),
      },
      mentionsEveryone: row.mentionsEveryone,
      mentions: row.mentions.map(({ userId }) => named(userId)),
      attachments: row.attachments.map(({ file }) => presentFile(file)),
      linkPreviews: row.linkPreviews.map(({ preview: { url, title, description, siteName } }) => ({
        url,
        title,
        description,
        siteName,
      })),
      reactions: reactions.get(row.id) ?? [],
    }));
  }

  /** Every emoji in the order it was first used. */
  private async reactionsTo(
    ids: string[],
    viewerId: string,
    db: Db,
  ): Promise<Map<string, Message['reactions']>> {
    const all = new Map<string, Message['reactions']>();
    if (ids.length === 0) return all;
    const where = { messageId: { in: ids } };
    const [counts, own] = await Promise.all([
      db.messageReaction.groupBy({
        by: ['messageId', 'emoji'],
        where,
        _count: true,
        orderBy: { _min: { createdAt: 'asc' } },
      }),
      db.messageReaction.findMany({
        where: { ...where, userId: viewerId },
        select: { messageId: true, emoji: true },
      }),
    ]);
    const mine = new Set(own.map(({ messageId, emoji }) => `${messageId} ${emoji}`));
    for (const { messageId, emoji, _count } of counts) {
      const list = all.get(messageId) ?? [];
      list.push({ emoji, count: _count, mine: mine.has(`${messageId} ${emoji}`) });
      all.set(messageId, list);
    }
    return all;
  }

  /** Everybody who appears in these messages, once. */
  private async people(rows: Row[], serverId: string | null, db: Db): Promise<Map<string, Person>> {
    const ids = new Set(
      rows.flatMap(({ authorId, replyTo, mentions }) => [
        authorId,
        ...(replyTo ? [replyTo.authorId] : []),
        ...mentions.map(({ userId }) => userId),
      ]),
    );
    if (ids.size === 0) return new Map();
    const id = { in: [...ids] };
    const [people, named] = await Promise.all([
      db.user.findMany({ where: { id }, select: PERSON }),
      serverId
        ? db.serverMember.findMany({
            where: { serverId, userId: id, nickname: { not: null } },
            select: { userId: true, nickname: true },
          })
        : [],
    ]);
    const nicknames = new Map(named.map(({ userId, nickname }) => [userId, nickname]));
    return new Map(
      people.map((person) => [
        person.id,
        presentPerson(person, nicknames.get(person.id) ?? undefined),
      ]),
    );
  }
}

/** The beginning, without half of a character that takes two units. */
function quote(content: string): string {
  return content.slice(0, QUOTE_LENGTH).replace(/[\ud800-\udbff]$/, '');
}
