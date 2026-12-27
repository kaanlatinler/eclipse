import { useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { uploadPicture } from '../lib/pictures.js';
import { Avatar } from './avatar.js';
import { Button } from './button.js';

interface PictureFieldProps {
  name: string;
  color?: string | null;
  picture: string | null;
  purpose: 'AVATAR' | 'SERVER_ICON';
  /** Null takes the picture away. */
  onChange: (fileId: string | null) => Promise<unknown>;
}

/** The picture of a person or server, and how to change it. It is saved at once. */
export function PictureField({ name, color, picture, purpose, onChange }: PictureFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const change = useMutation({
    mutationFn: async (file: File | null) => onChange(file && (await uploadPicture(file, purpose))),
  });
  return (
    <div role="group" aria-label="Picture" className="mb-6 flex items-center gap-5">
      <Avatar name={name} color={color} picture={picture} className="size-20 text-2xl" />
      <div>
        <div className="flex gap-3">
          <Button
            variant="quiet"
            disabled={change.isPending}
            onClick={() => {
              input.current?.click();
            }}
          >
            {picture ? 'Change picture' : 'Choose a picture'}
          </Button>
          {picture && (
            <Button
              variant="quiet"
              disabled={change.isPending}
              onClick={() => {
                change.mutate(null);
              }}
            >
              Remove picture
            </Button>
          )}
        </div>
        {change.isError ? (
          <p role="alert" className="text-flare mt-2">
            {change.error.message}
          </p>
        ) : (
          <p className="text-muted mt-2 text-xs">The middle of it is shown as a circle.</p>
        )}
      </div>
      <input
        ref={input}
        type="file"
        hidden
        aria-label="File with the picture"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={({ target }) => {
          const [file] = target.files ?? [];
          // Otherwise choosing the same file again would do nothing.
          target.value = '';
          if (file) change.mutate(file);
        }}
      />
    </div>
  );
}
