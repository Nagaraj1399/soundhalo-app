import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { SoundHaloLogo } from '../lib/logo';

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="app-ground min-h-screen text-slate-900 dark:text-slate-100">
      <header className="no-print mx-auto flex max-w-xl items-center gap-2.5 px-5 pt-6">
        <SoundHaloLogo className="h-7 w-7" />
        <span className="font-display text-lg font-bold">SoundHalo</span>
      </header>
      <main className="mx-auto max-w-xl space-y-6 px-5 pb-16 pt-8">{children}</main>
      <footer className="no-print mx-auto max-w-xl px-5 pb-10 text-sm text-slate-600 dark:text-slate-300">
        SoundHalo can miss sounds. It does not replace certified fire alarms or visual alarm devices.
      </footer>
    </div>
  );
}

export function Button({
  tone = 'main',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'main' | 'quiet' }) {
  const look =
    tone === 'main'
      ? 'bg-brand-500 text-white hover:bg-brand-600'
      : 'border border-line bg-card hover:border-slate-400';
  return (
    <button
      type="button"
      {...props}
      className={`min-h-12 cursor-pointer rounded-full px-6 text-base font-semibold disabled:cursor-default disabled:opacity-50 ${look} ${className}`}
    />
  );
}

export const Card = ({ children }: { children: ReactNode }) => (
  <section className="space-y-4 rounded-xl border border-line bg-card p-6">{children}</section>
);
