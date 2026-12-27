import { Injectable } from '@nestjs/common';
import type { Message, MessagePerson } from '@eclipse/shared';
import { PrismaService } from '../database/prisma.service.js';
import { presentFile } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';

const QUOTE_LENGTH = 200;
const FORMER = 'Deleted user';

type Db = Prisma.TransactionClient;

const person = {
  select: {
    id: true,
    username: true,
    profile: { select: { displayName: true, accentColor: true } },
  },
} satisfies Prisma.UserDefaultArgs;
const parts = {
  author: person,
  replyTo: { select: { id: true, content: true, deletedAt: true, author: person } },
  mentions: { select: { user: person } },
  attachments: { select: { file: true }, orderBy: { position: 'asc' } },
  linkPreviews: { select: { preview: true }, orderBy: { previewId: 'asc' } },
  pin: { select: { messageId: true } },
} satisfies Prisma.MessageInclude;
type Row = Prisma.MessageGetPayload<{ include: typeof parts }>;
type StoredPerson = Row['author'];

/** Turns stored messages into what clients see. The caller has checked that they may. */
@Injectable()
export class MessageReader {
  constructor(private readonly prisma: PrismaService) {}

  /** In the order asked for. Everything about a page of messages is read in a few queries. */
  async read(
    where: Prisma.MessageWhereInput & { channelId: string | { in: string[] } },
    options: {
      viewerId: string;
      serverId: string;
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
    const [reactions, nicknames] = await Promise.all([
      this.reactionsTo(
        rows.map(({ id }) => id),
        options.viewerId,
        db,
      ),
      this.nicknames(rows, options.serverId, db),
    ]);
    const presentPerson = ({ id, username, profile }: StoredPerson): MessagePerson => ({
      id,
      username,
      name: nicknames.get(id) ?? profile?.displayName ?? FORMER,
      accentColor: profile?.accentColor ?? null,
    });
    return rows.map((row) => ({
      id: row.id,
      serverId: options.serverId,
      channelId: required(row.channelId),
      clientNonce: row.clientNonce,
      author: presentPerson(row.author),
      content: row.content,
      createdAt: row.createdAt.toISOString(),
      editedAt: row.editedAt?.toISOString() ?? null,
      pinned: row.pin !== null,
      replyTo: row.replyTo && {
        id: row.replyTo.id,
        author: row.replyTo.deletedAt ? null : presentPerson(row.replyTo.author),
        content: quote(row.replyTo.content),
      },
      mentionsEveryone: row.mentionsEveryone,
      mentions: row.mentions.map(({ user }) => presentPerson(user)),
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

  private async nicknames(rows: Row[], serverId: string, db: Db): Promise<Map<string, string>> {
    const people = new Set(
      rows.flatMap(({ author, replyTo, mentions }) => [
        author.id,
        ...(replyTo ? [replyTo.author.id] : []),
        ...mentions.map(({ user }) => user.id),
      ]),
    );
    const named = await db.serverMember.findMany({
      where: { serverId, userId: { in: [...people] }, nickname: { not: null } },
      select: { userId: true, nickname: true },
    });
    return new Map(
      named.flatMap(({ userId, nickname }) => (nickname ? [[userId, nickname] as const] : [])),
    );
  }
}

/** The beginning, without half of a character that takes two units. */
function quote(content: string): string {
  return content.slice(0, QUOTE_LENGTH).replace(/[\ud800-\udbff]$/, '');
}

function required(channelId: string | null): string {
  if (!channelId) throw new Error('A direct message was read as a channel message');
  return channelId;
}
