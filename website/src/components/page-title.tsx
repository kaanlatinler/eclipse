import type { ReactNode } from 'react';

export function PageTitle({
  title,
  text,
  children,
}: {
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <div className="wrap pt-14 pb-12 lg:pt-24 lg:pb-16">
      <h1 className="text-display max-w-[14ch]">{title}</h1>
      {text && <p className="text-lead text-muted mt-7 max-w-[42rem]">{text}</p>}
      {children}
    </div>
  );
}
