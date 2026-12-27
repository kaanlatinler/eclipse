'use client';

import type { ReactNode } from 'react';
import { LazyMotion, MotionConfig } from 'framer-motion';

const load = () => import('framer-motion').then(({ domAnimation }) => domAnimation);

/** Framer Motion for the parts that need it. The animations themselves load after the page. */
export function Motion({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={load} strict>
      <MotionConfig
        reducedMotion="user"
        transition={{ duration: 0.45, ease: [0.32, 0.72, 0.24, 1] }}
      >
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}
