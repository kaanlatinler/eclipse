import type { ButtonHTMLAttributes } from 'react';

export function Button({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`bg-violet text-umbra h-9 rounded-lg px-4 font-semibold transition-colors hover:bg-[#a798f7] active:bg-violet-deep active:text-moonlight disabled:pointer-events-none disabled:opacity-50 ${className}`}
      {...props}
    />
  );
}
