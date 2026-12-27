'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Marks the page that somebody is on. */
export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const current = usePathname() === href;
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className="after:bg-violet text-muted hover:text-moonlight aria-[current]:text-moonlight relative py-2 font-medium transition-colors after:absolute after:inset-x-0 after:bottom-1 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:transition-transform after:duration-300 after:ease-orbit hover:after:scale-x-100 aria-[current]:after:scale-x-100"
    >
      {children}
    </Link>
  );
}
