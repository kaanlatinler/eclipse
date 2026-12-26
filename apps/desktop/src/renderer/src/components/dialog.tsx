import type { ReactNode } from 'react';
import { Dialog as Radix } from 'radix-ui';

interface DialogProps {
  trigger: ReactNode;
  title: string;
  description: ReactNode;
  children: ReactNode;
}

export function Dialog({ trigger, title, description, children }: DialogProps) {
  return (
    <Radix.Root>
      <Radix.Trigger asChild>{trigger}</Radix.Trigger>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 bg-black/60" />
        <Radix.Content className="bg-penumbra border-line fixed top-1/2 left-1/2 w-105 -translate-1/2 rounded-2xl border p-6 shadow-2xl">
          <Radix.Title className="text-lg font-semibold">{title}</Radix.Title>
          <Radix.Description className="text-muted mt-1 mb-5 leading-relaxed">
            {description}
          </Radix.Description>
          {children}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

export const DialogClose = Radix.Close;
