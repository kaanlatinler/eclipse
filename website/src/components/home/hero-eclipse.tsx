'use client';

import { type ReactNode, useRef } from 'react';
import { m, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { Motion } from '../motion';

/**
 * The mark, large, behind the window of the app. Scrolling moves the moon until it covers the
 * light, and then the rim turns to the gold that means “live” in the app.
 */
export function HeroEclipse({ children }: { children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: stage, offset: ['start 0.62', 'start 0.06'] });
  const offset = useTransform(scrollYProgress, [0, 1], [13.2, 0]);
  const up = useTransform(offset, (value) => -value);
  const radius = useTransform(scrollYProgress, [0, 1], [90, 95.5]);
  const gold = useTransform(scrollYProgress, [0.72, 1], [0, 1]);
  return (
    <div ref={stage} className="relative">
      <Motion>
        <svg
          viewBox="0 0 200 200"
          aria-hidden="true"
          className="absolute right-[4%] bottom-[calc(100%-3.5rem)] w-[60%] sm:right-[11%] sm:bottom-[calc(100%-9vw)] sm:w-[min(48%,36rem)]"
        >
          <circle cx="100" cy="100" r="100" className="fill-violet" />
          <m.circle
            cx="100"
            cy="100"
            r="100"
            className="fill-corona"
            style={{ opacity: still ? 0 : gold }}
          />
          <g className="approach">
            <m.circle
              cx="100"
              cy="100"
              r={still ? 90 : radius}
              className="fill-void"
              style={still ? { x: 13.2, y: -13.2 } : { x: offset, y: up }}
            />
          </g>
        </svg>
      </Motion>
      <div className="relative">{children}</div>
    </div>
  );
}
