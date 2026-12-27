import { useState } from 'react';
import type { Attachment, LinkPreview } from '@eclipse/shared';
import { useQuery } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { IconButton } from '../components/icon-button.js';
import { ApiError } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';
import { fileUrlQuery } from './queries.js';

const PREVIEW = { width: 400, height: 300 };

export function Attachments({ files }: { files: Attachment[] }) {
  if (files.length === 0) return null;
  return (
    <ul aria-label="Files" className="mt-1.5 flex flex-wrap gap-2">
      {files.map((file) => (
        <li key={file.id}>
          {file.type.startsWith('image/') && file.width && file.height ? (
            <Picture file={file} width={file.width} height={file.height} />
          ) : (
            <FileCard file={file} />
          )}
        </li>
      ))}
    </ul>
  );
}

function Picture({ file, width, height }: { file: Attachment; width: number; height: number }) {
  const url = useQuery(fileUrlQuery(file.id));
  const [broken, setBroken] = useState(false);
  if (broken || url.isError) return <FileCard file={file} />;
  const scale = Math.min(1, PREVIEW.width / width, PREVIEW.height / height);
  // The space is there before the picture is, so nothing jumps.
  const size = { width: Math.max(48, width * scale), height: Math.max(48, height * scale) };
  return (
    <Dialog.Root>
      <Dialog.Trigger
        aria-label={`Open ${file.name}`}
        className="bg-penumbra block overflow-hidden rounded-lg"
        style={size}
      >
        {url.data && (
          <img
            src={url.data}
            alt={file.name}
            loading="lazy"
            draggable={false}
            className="size-full object-contain"
            onError={() => {
              setBroken(true);
            }}
          />
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/80" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-8 z-40 flex flex-col items-center justify-center gap-4 focus-visible:outline-none"
        >
          <img src={url.data} alt={file.name} className="min-h-0 max-w-full object-contain" />
          <div className="flex items-center gap-3">
            <Dialog.Title className="truncate">{file.name}</Dialog.Title>
            <SaveButton file={file} />
          </div>
          {/* Clicking next to the picture closes it. */}
          <Dialog.Close aria-label="Close" className="fixed inset-0 -z-10 cursor-default" />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function FileCard({ file }: { file: Attachment }) {
  return (
    <div className="bg-penumbra border-line flex w-72 items-center gap-3 rounded-lg border p-3">
      <FileText size={24} className="text-muted shrink-0" aria-hidden />
      <div className="min-w-0 grow">
        <p className="truncate font-medium" title={file.name}>
          {file.name}
        </p>
        <p className="text-muted text-xs">{formatSize(file.size)}</p>
      </div>
      <SaveButton file={file} />
    </div>
  );
}

function SaveButton({ file }: { file: Attachment }) {
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    try {
      await window.eclipse.saveFile(await queryClient.query(fileUrlQuery(file.id)));
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      setError(failure.message);
    }
  };
  return (
    <>
      {error && (
        <span role="alert" className="text-flare text-xs">
          {error}
        </span>
      )}
      <IconButton label={`Save ${file.name}`} Icon={Download} onClick={() => void save()} />
    </>
  );
}

export function LinkPreviews({ previews }: { previews: LinkPreview[] }) {
  return previews.map(({ url, title, description }) => (
    <a
      key={url}
      href={url}
      target="_blank"
      rel="noreferrer"
      className="bg-penumbra hover:bg-raised mt-1.5 block max-w-120 rounded-lg px-4 py-3"
    >
      {/* Not the name the page gives itself, which could be anybody's. */}
      <span className="text-muted block truncate text-xs">{new URL(url).host}</span>
      {title && <span className="line-clamp-2 font-semibold">{title}</span>}
      {description && <span className="text-muted mt-0.5 line-clamp-3">{description}</span>}
    </a>
  ));
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
