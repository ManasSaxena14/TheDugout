import { Link } from 'react-router';
import { Headline, Word } from '../components/motion/Headline';
import { Wordmark } from '../components/ui/Wordmark';
import { useTitle } from '../lib/useTitle';

export function NotFoundPage() {
  useTitle('Not found');
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center px-5">
      <Link to="/" className="w-fit text-h3" aria-label="LeagueForge home">
        <Wordmark />
      </Link>
      <p className="tag mt-16 text-ice">404 · Unsold</p>
      <Headline className="mt-4 text-[clamp(2.75rem,9vw,6rem)] leading-[0.9]">
        <Word>No</Word> <Word>bids</Word> <Word>here.</Word>
      </Headline>
      <p className="mt-5 text-lead text-mist">
        This lot was withdrawn: the page has moved, or it never existed.
      </p>
      <Link
        to="/"
        className="mt-10 flex h-14 w-fit items-center rounded-control bg-paddle px-6 font-bold text-paddle-ink shadow-[0_6px_0_var(--color-paddle-deep)] transition-transform active:translate-y-[5px] active:shadow-[0_1px_0_var(--color-paddle-deep)]"
      >
        Back to LeagueForge
      </Link>
    </main>
  );
}
