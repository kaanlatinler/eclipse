import {
  type Attachment,
  attachmentSchema,
  type createFileSchema,
  ErrorCode,
  type Message,
  messageSchema,
  typeOfName,
  uploadSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { create } from 'zustand';
import { api, ApiError, currentVisit } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';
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

/** Messages of one place go out one after another, or they could arrive in another order. */
const queues = new Map<string, Promise<void>>();

/** What somebody is writing, by place. Lives here so that it survives a look elsewhere. */
export const useDrafts = create<{
  drafts: Record<string, Draft>;
  outgoing: Record<string, Outgoing[]>;
}>(() => ({ drafts: {}, outgoing: {} }));

export const useDraft = (placeId: string) => useDrafts(({ drafts }) => drafts[placeId] ?? EMPTY);
export const useOutgoing = (placeId: string) =>
  useDrafts(({ outgoing }) => outgoing[placeId] ?? NONE);

export function changeDraft(placeId: string, change: (draft: Draft) => Partial<Draft>): void {
  useDrafts.setState(({ drafts }) => {
    const draft = drafts[placeId] ?? EMPTY;
    return { drafts: { ...drafts, [placeId]: { ...draft, ...change(draft) } } };
  });
}

function changeOutgoing(placeId: string, change: (list: Outgoing[]) => Outgoing[]): void {
  useDrafts.setState(({ outgoing }) => ({
    outgoing: { ...outgoing, [placeId]: change(outgoing[placeId] ?? NONE) },
  }));
}

export function forgetDrafts(): void {
  queues.clear();
  useDrafts.setState({ drafts: {}, outgoing: {} });
}

// Sending

export function sendDraft(placeId: string): void {
  const { text, replyTo, files } = useDrafts.getState().drafts[placeId] ?? EMPTY;
  const attachments = files.flatMap(({ attachment }) => (attachment ? [attachment] : []));
  const message: Outgoing = {
    clientNonce: crypto.randomUUID(),
    content: text.trim(),
    replyTo,
    attachments,
    error: null,
  };
  changeDraft(placeId, () => EMPTY);
  changeOutgoing(placeId, (list) => [...list, message]);
  enqueue(placeId, message);
}

/** With the same nonce: if the first attempt did arrive, this finds that message. */
export function sendAgain(placeId: string, message: Outgoing): void {
  changeOutgoing(placeId, (list) =>
    list.map((other) =>
      other.clientNonce === message.clientNonce ? { ...other, error: null } : other,
    ),
  );
  enqueue(placeId, message);
}

export function discard(placeId: string, clientNonce: string): void {
  changeOutgoing(placeId, (list) => list.filter((other) => other.clientNonce !== clientNonce));
}

function enqueue(placeId: string, message: Outgoing): void {
  const visit = currentVisit();
  const before = queues.get(placeId) ?? Promise.resolve();
  queues.set(
    placeId,
    before.then(async () => {
      if (currentVisit() === visit) await deliver(placeId, message);
    }),
  );
}

async function deliver(placeId: string, message: Outgoing): Promise<void> {
  const { clientNonce, content, replyTo, attachments } = message;
  try {
    const sent = await api({
      method: 'POST',
      path: `/places/${placeId}/messages`,
      schema: messageSchema,
      body: {
        clientNonce,
        content,
        replyToId: replyTo?.id ?? null,
        attachmentIds: attachments.map(({ id }) => id),
      },
    });
    changeTimeline(placeId, (timeline) => insert(timeline, sent));
    discard(placeId, clientNonce);
  } catch (error) {
    if (!(error instanceof ApiError)) console.error('Sending a message failed:', error);
    const reason = error instanceof ApiError ? error.message : 'Something went wrong.';
    if (error instanceof ApiError && error.code === ErrorCode.FORBIDDEN) {
      // What was allowed when the place was read is not any more.
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
    }
    changeOutgoing(placeId, (list) =>
      list.map((other) =>
        other.clientNonce === clientNonce ? { ...other, error: reason } : other,
      ),
    );
  }
}

// Files

export function addFiles(placeId: string, files: File[], most: number): void {
  const present = useDrafts.getState().drafts[placeId]?.files.length ?? 0;
  for (const file of files.slice(0, Math.max(0, most - present))) {
    const key = crypto.randomUUID();
    const entry = { key, name: file.name, size: file.size, attachment: null, error: null };
    changeDraft(placeId, (draft) => ({ files: [...draft.files, entry] }));
    upload(file).then(
      (attachment) => {
        changeFile(placeId, key, { attachment });
      },
      (error: unknown) => {
        if (!(error instanceof ApiError)) console.error('Uploading a file failed:', error);
        changeFile(placeId, key, {
          error: error instanceof ApiError ? error.message : 'The upload was interrupted.',
        });
      },
    );
  }
}

/** Files that were uploaded but not sent disappear from the server by themselves in a day. */
export function removeFile(placeId: string, key: string): void {
  changeDraft(placeId, ({ files }) => ({ files: files.filter((file) => file.key !== key) }));
}

function changeFile(placeId: string, key: string, change: Partial<DraftFile>): void {
  changeDraft(placeId, ({ files }) => ({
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
