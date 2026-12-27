'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';

interface MobileMenuProps {
  links: { href: string; name: string }[];
  labels: { open: string; close: string; menu: string };
}

/** The browser's own dialog: it keeps the focus inside, and Escape closes it. */
export function MobileMenu({ links, labels }: MobileMenuProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  const close = () => {
    dialog.current?.close();
  };
  // Also after going back, and when the window grows and shows the other navigation.
  useEffect(close, [path]);
  useEffect(() => {
    const wide = matchMedia('(width >= 48rem)');
    wide.addEventListener('change', close);
    return () => {
      wide.removeEventListener('change', close);
    };
  }, []);
  return (
    <>
      <button
        type="button"
        aria-label={labels.open}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="-mr-2 -ml-6 grid size-11 place-items-center md:hidden"
      >
        <Menu aria-hidden />
      </button>
      <dialog
        ref={dialog}
        aria-label={labels.menu}
        className="menu bg-void text-moonlight m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto"
      >
        <div className="wrap flex h-18 items-center justify-end">
          <button
            type="button"
            aria-label={labels.close}
            onClick={close}
            className="-mr-2 grid size-11 place-items-center"
          >
            <X aria-hidden />
          </button>
        </div>
        <nav aria-label={labels.menu} className="wrap pt-4 pb-12">
          <ul>
            {links.map(({ href, name }) => (
              <li key={href}>
                <Link
                  href={href}
                  onClick={close}
                  aria-current={path === href ? 'page' : undefined}
                  className="aria-[current]:text-violet-bright text-title block py-2"
                >
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </dialog>
    </>
  );
}
