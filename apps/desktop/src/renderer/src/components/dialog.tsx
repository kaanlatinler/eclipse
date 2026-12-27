import { type ReactNode, useState } from 'react';
import { Dialog as Radix } from 'radix-ui';

interface DialogProps {
  trigger: ReactNode;
  title: string;
  description?: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
}

export function Dialog({ trigger, title, description, children }: DialogProps) {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
  };
  return (
    <Radix.Root open={open} onOpenChange={setOpen}>
      <Radix.Trigger asChild>{trigger}</Radix.Trigger>
      <DialogContent title={title} description={description}>
        {typeof children === 'function' ? children(close) : children}
      </DialogContent>
    </Radix.Root>
  );
}

/** A dialog that something else than a button opens. */
export function OpenDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Radix.Root open onOpenChange={onClose}>
      <DialogContent title={title}>{children}</DialogContent>
    </Radix.Root>
  );
}

function DialogContent({
  title,
  description,
  children,
}: Pick<DialogProps, 'title' | 'description'> & { children: ReactNode }) {
  return (
    <Radix.Portal>
      <Radix.Overlay className="fixed inset-0 z-30 bg-black/60" />
      <Radix.Content
        {...(!description && { 'aria-describedby': undefined })}
        className="bg-penumbra border-line fixed top-1/2 left-1/2 z-30 max-h-[90vh] w-105 -translate-1/2 overflow-y-auto rounded-2xl border p-6 shadow-2xl focus-visible:outline-none"
      >
        <Radix.Title className="mb-5 text-lg font-semibold">{title}</Radix.Title>
        {description && (
          <Radix.Description className="text-muted -mt-4 mb-5 leading-relaxed">
            {description}
          </Radix.Description>
        )}
        {children}
      </Radix.Content>
    </Radix.Portal>
  );
}

export const DialogClose = Radix.Close;
