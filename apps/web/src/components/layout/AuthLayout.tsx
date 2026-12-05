import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Headline, Word } from '../motion/Headline';
import { Silk } from '../motion/Silk';
import { Wordmark } from '../ui/Wordmark';

export function AuthLayout({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-void">
      <Silk className="absolute inset-0" />

      <div className="relative mx-auto grid min-h-dvh max-w-page lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <section className="relative flex flex-col px-5 pt-6 sm:px-10 lg:pb-24">
          <Link to="/" className="w-fit text-h3" aria-label="LeagueForge home">
            <Wordmark />
          </Link>

          <div className="relative mt-6 flex flex-1 flex-col justify-center lg:mt-0">
            <Headline className="relative z-10 text-[clamp(2.75rem,7vw,6rem)] leading-[0.9] max-lg:hidden">
              <Word>Bid</Word> <Word>loud.</Word>
              <br />
              <Word>Build</Word> <Word>your</Word> <Word>XI.</Word>
            </Headline>
            <p className="relative z-10 mt-6 max-w-md text-lead text-mist max-lg:hidden">
              Run live player auctions with your league, in cricket, football, kabaddi, basketball
              or any sport. Real paddles, real purses, real drama.
            </p>
          </div>
        </section>

        <main className="relative flex flex-col justify-center px-5 pt-4 pb-12 sm:px-10 lg:py-16">
          <div className="glass w-full max-w-md animate-[rise_500ms_var(--ease-spring)] rounded-sheet p-6 max-lg:mx-auto sm:p-9 lg:ml-auto">
            <h1 className="shout text-h2">{title}</h1>
            {intro && <div className="mt-3 text-body text-mist">{intro}</div>}
            <div className="mt-8">{children}</div>
          </div>
        </main>
      </div>
    </div>
  );
}
