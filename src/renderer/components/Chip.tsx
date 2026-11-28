import type { ButtonHTMLAttributes } from 'react';

export function Chip({ active, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`ghost no-drag rounded-full border px-4 py-2 text-sm font-medium ${
        active ? 'border-transparent bg-text text-[#0b0c10]' : 'border-border bg-surface text-text'
      } ${className}`}
      {...props}
    />
  );
}
