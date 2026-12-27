import {
  type Attachment,
  attachmentSchema,
  type createFileSchema,
  type Message,
  messageSchema,
  typeOfName,
  uploadSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { create } from 'zustand';
import { api, ApiError, currentVisit } from '../lib/api.js';
import { changeTimeline } from './queries.js';
import { insert } from './timeline.js';

export interface DraftFile {
  key: string;
  name: string;
  size: number;
  /** Set once it is uploaded and checked. */
  attachment: Attachment | null;
  error: string | null;
}
export interface Draft {
  text: string;
  replyTo: Message | null;
  files: DraftFile[];
}
/** A message on its way. */
export interface Outgoing {
  clientNonce: string;
  content: string;
  replyTo: Message | null;
  attachments: Attachment[];
  /** Why it was not sent. */
  error: string | null;
}

const EMPTY: Draft = { text: '', replyTo: null, files: [] };
const NONE: Outgoing[] = [];

/** Messages of one channel go out one after another, or they could arrive in another order. */
const queues = new Map<string, Promise<void>>();

/** What somebody is writing, by channel. Lives here so that it survives a look elsewhere. */
export const useDrafts = create<{
  drafts: Record<string, Draft>;
  outgoing: Record<string, Outgoing[]>;
}>(() => ({ drafts: {}, outgoing: {} }));

export const useDraft = (channelId: string) =>
  useDrafts(({ drafts }) => drafts[channelId] ?? EMPTY);
export const useOutgoing = (channelId: string) =>
  useDrafts(({ outgoing }) => outgoing[channelId] ?? NONE);

export function changeDraft(channelId: string, change: (draft: Draft) => Partial<Draft>): void {
  useDrafts.setState(({ drafts }) => {
    const draft = drafts[channelId] ?? EMPTY;
    return { drafts: { ...drafts, [channelId]: { ...draft, ...change(draft) } } };
  });
}

function changeOutgoing(channelId: string, change: (list: Outgoing[]) => Outgoing[]): void {
  useDrafts.setState(({ outgoing }) => ({
    outgoing: { ...outgoing, [channelId]: change(outgoing[channelId] ?? NONE) },
  }));
}

export function forgetDrafts(): void {
  queues.clear();
  useDrafts.setState({ drafts: {}, outgoing: {} });
}

// Sending

export function sendDraft(channelId: string): void {
  const { text, replyTo, files } = useDrafts.getState().drafts[channelId] ?? EMPTY;
  const attachments = files.flatMap(({ attachment }) => (attachment ? [attachment] : []));
  const message: Outgoing = {
    clientNonce: crypto.randomUUID(),
    content: text.trim(),
    replyTo,
    attachments,
    error: null,
  };
  changeDraft(channelId, () => EMPTY);
  changeOutgoing(channelId, (list) => [...list, message]);
  enqueue(channelId, message);
}

/** With the same nonce: if the first attempt did arrive, this finds that message. */
export function sendAgain(channelId: string, message: Outgoing): void {
  changeOutgoing(channelId, (list) =>
    list.map((other) =>
      other.clientNonce === message.clientNonce ? { ...other, error: null } : other,
    ),
  );
  enqueue(channelId, message);
}

export function discard(channelId: string, clientNonce: string): void {
  changeOutgoing(channelId, (list) => list.filter((other) => other.clientNonce !== clientNonce));
}

function enqueue(channelId: string, message: Outgoing): void {
  const visit = currentVisit();
  const before = queues.get(channelId) ?? Promise.resolve();
  queues.set(
    channelId,
    before.then(async () => {
      if (currentVisit() === visit) await deliver(channelId, message);
    }),
  );
}

async function deliver(channelId: string, message: Outgoing): Promise<void> {
  const { clientNonce, content, replyTo, attachments } = message;
  try {
    const sent = await api({
      method: 'POST',
      path: `/channels/${channelId}/messages`,
      schema: messageSchema,
      body: {
        clientNonce,
        content,
        replyToId: replyTo?.id ?? null,
        attachmentIds: attachments.map(({ id }) => id),
      },
    });
    changeTimeline(channelId, (timeline) => insert(timeline, sent));
    discard(channelId, clientNonce);
  } catch (error) {
    if (!(error instanceof ApiError)) console.error('Sending a message failed:', error);
    const reason = error instanceof ApiError ? error.message : 'Something went wrong.';
    changeOutgoing(channelId, (list) =>
      list.map((other) =>
        other.clientNonce === clientNonce ? { ...other, error: reason } : other,
      ),
    );
  }
}

// Files

export function addFiles(channelId: string, files: File[], most: number): void {
  const present = useDrafts.getState().drafts[channelId]?.files.length ?? 0;
  for (const file of files.slice(0, Math.max(0, most - present))) {
    const key = crypto.randomUUID();
    const entry = { key, name: file.name, size: file.size, attachment: null, error: null };
    changeDraft(channelId, (draft) => ({ files: [...draft.files, entry] }));
    upload(file).then(
      (attachment) => {
        changeFile(channelId, key, { attachment });
      },
      (error: unknown) => {
        if (!(error instanceof ApiError)) console.error('Uploading a file failed:', error);
        changeFile(channelId, key, {
          error: error instanceof ApiError ? error.message : 'The upload was interrupted.',
        });
      },
    );
  }
}

/** Files that were uploaded but not sent disappear from the server by themselves in a day. */
export function removeFile(channelId: string, key: string): void {
  changeDraft(channelId, ({ files }) => ({ files: files.filter((file) => file.key !== key) }));
}

function changeFile(channelId: string, key: string, change: Partial<DraftFile>): void {
  changeDraft(channelId, ({ files }) => ({
    files: files.map((file) => (file.key === key ? { ...file, ...change } : file)),
  }));
}

async function upload(file: File): Promise<Attachment> {
  if (!typeOfName(file.name)) {
    throw new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Files of this kind can’t be sent.',
    });
  }
  const body = {
    name: file.name,
    size: file.size,
    ...(await sizeOnScreen(file)),
  } satisfies z.input<typeof createFileSchema>;
  const { id, url, headers } = await api({
    method: 'POST',
    path: '/files',
    schema: uploadSchema,
    body,
  });
  const stored = await fetch(url, { method: 'PUT', body: file, headers });
  if (!stored.ok) throw new Error(`Storage answered ${stored.status}`);
  return api({ method: 'POST', path: `/files/${id}/complete`, schema: attachmentSchema });
}

async function sizeOnScreen(file: File): Promise<{ width?: number; height?: number }> {
  if (!file.type.startsWith('image/')) return {};
  try {
    const { width, height } = await createImageBitmap(file);
    return width <= 20_000 && height <= 20_000 ? { width, height } : {};
  } catch {
    // Not a picture after all. The server decides what happens to it.
    return {};
  }
}
