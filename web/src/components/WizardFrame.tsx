import type { ReactNode } from 'react';
import { MadeByTeamCato } from './MadeByTeamCato.tsx';
import { StepProgress } from './SetupProgress.tsx';
import { LinkButton, Logo } from './ui.tsx';

// Full-screen frame of an assistant, without the app navigation: one step at
// a time, a way out at the top, back and next at the bottom.
export function WizardFrame({ heading, exit, steps, current, title, text, children, footer }: {
  heading: string;
  exit: { to: string; label: string };
  steps: string[];
  current: number;
  title: string;
  text: ReactNode;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="flex min-h-screen justify-center bg-paper px-4 py-8 text-ink md:px-6">
      <main className="flex w-full max-w-4xl flex-col gap-6">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2.5">
            <Logo />
            <span className="text-[15px] font-bold">{heading}</span>
          </span>
          <LinkButton to={exit.to} variant="ghost">{exit.label}</LinkButton>
        </div>
        <StepProgress labels={steps} current={current} />
        <header className="flex flex-col gap-1.5">
          <h1 className="m-0 text-2xl font-bold">{title}</h1>
          <p className="m-0 max-w-2xl text-[15px] text-muted">{text}</p>
        </header>
        {children}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">{footer}</footer>
        <div className="mt-auto flex justify-center pt-6">
          <MadeByTeamCato />
        </div>
      </main>
    </div>
  );
}
