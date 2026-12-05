import { createOrganizationRequestSchema, type OrganizationDetail } from '@hammerxi/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Gavel, Plus } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  BuildYourOwnCard,
  FeaturedCard,
  UpcomingCard,
} from '../../components/auctions/FeaturedCard';
import { type SportChoice, SportFilter } from '../../components/home/SportFilter';
import { LiveLotTeaser } from '../../components/home/LiveLotTeaser';
import { OrderOfPlay } from '../../components/home/OrderOfPlay';
import { useShowcase } from '../../components/home/showcase';
import { CountUp } from '../../components/motion/CountUp';
import { Silk } from '../../components/motion/Silk';
import { Headline, Word } from '../../components/motion/Headline';
import { Magnetic } from '../../components/motion/Magnetic';
import { Tilt } from '../../components/motion/Tilt';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { Paddle } from '../../components/ui/Paddle';
import { Spinner } from '../../components/ui/Spinner';
import { useFieldErrors } from '../../components/ui/useForm';
import { api } from '../../lib/api';
import { usePresetCatalogue } from '../../lib/auctions';
import { useCurrentUser } from '../../lib/auth';
import { cn } from '../../lib/cn';
import { lotNumber, timeAgo } from '../../lib/format';
import { useOrganizations } from '../../lib/organizations';
import { keys } from '../../lib/query';
import { useTitle } from '../../lib/useTitle';

// Cards cycle through three looks so a grid of leagues never reads as one repeated tile
const finishes = [
  'bg-paddle text-paddle-ink [--muted:rgb(26_3_8/0.66)]',
  'bg-ice text-ice-ink [--muted:rgb(28_20_7/0.66)]',
  'glass text-chalk [--muted:var(--color-haze)]',
];

function CreateLeague({ autoFocus }: { autoFocus: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { fields, formError, validate, fromError } = useFieldErrors();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  const create = useMutation({
    mutationFn: async (name: string) =>
      (await api<{ organization: OrganizationDetail }>('POST', '/api/orgs', { name })).organization,
    // Leave first: refreshing the list re-renders this page and would swallow the navigation
    onSuccess: async (organization) => {
      await navigate(`/orgs/${organization.id}`);
      void queryClient.invalidateQueries({ queryKey: keys.organizations });
    },
    onError: fromError,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = validate(createOrganizationRequestSchema, {
      name: new FormData(event.currentTarget).get('name'),
    });
    if (parsed) create.mutate(parsed.name);
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      {formError && <Notice tone="danger">{formError}</Notice>}
      <TextField
        ref={input}
        label="League name"
        name="name"
        placeholder="Koramangala Premier League"
        hint="Your league, club or office tournament. Rename it any time."
        error={fields.name}
      />
      <Button
        type="submit"
        size="lg"
        loading={create.isPending}
        icon={<Plus aria-hidden className="size-5" />}
      >
        Create league
      </Button>
    </form>
  );
}

export function HomePage() {
  useTitle('Auctions');
  const { data: user } = useCurrentUser();
  const organizations = useOrganizations();
  const catalogue = usePresetCatalogue();
  const show = useShowcase(catalogue.data);
  const [params] = useSearchParams();
  const [sport, setSport] = useState<SportChoice>('all');
  const firstName = user?.displayName.split(' ')[0] ?? 'there';

  if (organizations.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Loading your leagues…
      </p>
    );
  }
  if (organizations.isError)
    return <Notice tone="danger">Could not load your leagues. Refresh to try again.</Notice>;

  const list = organizations.data;
  const empty = list.length === 0;

  const featured = catalogue.data?.presets.filter((preset) => preset.featured) ?? [];
  const sports = new Set(featured.map((preset) => preset.sport)).size;
  const playerTotal = featured.reduce((sum, preset) => sum + preset.playerCount, 0);
  const upcoming = catalogue.data?.upcoming ?? [];
  const sportList = [...new Set(featured.map((preset) => preset.sport))];
  const sportCounts = Object.fromEntries([
    ['all', featured.length],
    ...sportList.map((value) => [
      value,
      featured.filter((preset) => preset.sport === value).length,
    ]),
  ]) as Record<SportChoice, number>;
  const shownPresets =
    sport === 'all' ? featured : featured.filter((preset) => preset.sport === sport);

  return (
    <div className="flex flex-col gap-16">
      <header className="relative grid items-center gap-10 overflow-x-clip lg:overflow-x-visible lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-14">
        <div
          aria-hidden
          className="pointer-events-none absolute -inset-x-[50vw] -top-40 -bottom-24 -z-0 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
        >
          <Silk strength={0.6} />
        </div>
        <div className="relative z-10">
          <p className="tag text-ice">Hey {firstName}</p>
          <Headline className="mt-4 max-w-3xl text-[clamp(2.5rem,7vw,5.25rem)] leading-[0.9]">
            <Word>Pick</Word> <Word>an</Word> <Word>auction.</Word> <Word>Bring</Word>{' '}
            <Word>the</Word> <Word>hammer.</Word>
          </Headline>
          <p data-hero className="mt-5 max-w-xl text-lead text-mist">
            Pick a league, invite your friends with one link and hand any empty team to a bot. Every
            bid lands on every screen at once, and the voice calls the price.
          </p>
          <div data-hero className="mt-8 flex flex-wrap items-center gap-3">
            {featured.length > 0 && (
              <Magnetic>
                <Link
                  to="/auctions/new"
                  className="sheen shout group inline-flex h-13 items-center gap-3 rounded-control bg-paddle px-6 text-body text-paddle-ink shadow-[0_6px_0_var(--color-paddle-deep)] transition-[transform,translate,scale,rotate,box-shadow,background-color] duration-150 ease-snap hover:bg-paddle-bright focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-paddle active:translate-y-[5px] active:shadow-[0_1px_0_var(--color-paddle-deep)]"
                >
                  <Gavel
                    aria-hidden
                    className="size-5 transition-transform duration-200 ease-spring group-hover:-rotate-12"
                  />
                  Pick a league
                </Link>
              </Magnetic>
            )}
            <Link
              to="/auctions/new?preset=scratch"
              className="inline-flex h-13 items-center gap-2 rounded-control px-5 text-body font-semibold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] transition-[background-color,box-shadow] duration-150 hover:bg-stand focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-paddle"
            >
              <Plus aria-hidden className="size-5" /> Build your own
            </Link>
          </div>
          {featured.length > 0 && (
            <dl data-hero className="mt-10 grid max-w-md grid-cols-3 gap-4">
              {[
                ['Players', playerTotal],
                ['Leagues', featured.length],
                ['Sports', sports],
              ].map(([label, value]) => (
                <div key={label} className="border-l-2 border-[var(--color-rail-strong)] pl-3">
                  <dt className="tag text-haze">{label}</dt>
                  <dd className="shout mt-1 text-h2 text-chalk tabular">
                    <CountUp value={Number(value)} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        <div data-hero className="relative">
          <div className="relative z-10">
            {show.reel.length > 1 ? (
              <LiveLotTeaser reel={show.reel} onLot={show.onLot} onSold={show.onSold} />
            ) : null}
          </div>
        </div>
      </header>

      <OrderOfPlay reel={show.reel} current={show.current} sales={show.sales} />

      <section aria-labelledby="featured-heading" className="flex flex-col gap-6">
        <div className="reveal flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div>
            <h2 id="featured-heading" className="shout text-h2">
              Featured auctions
            </h2>
            <p className="mt-1.5 text-small text-haze">
              Ready-made leagues with real players and photos. Pick one and you are in the room.
            </p>
          </div>
          <Link
            to="/auctions/new?preset=scratch"
            className="inline-flex h-11 items-center gap-2 rounded-control bg-paddle px-4 text-small font-bold text-paddle-ink shadow-[0_4px_0_var(--color-paddle-deep)] transition-[transform,translate,scale,rotate,box-shadow,background-color] duration-150 ease-snap hover:bg-paddle-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle active:translate-y-[3px] active:shadow-[0_1px_0_var(--color-paddle-deep)]"
          >
            <Plus aria-hidden className="size-4" /> Create your own auction
          </Link>
        </div>
        {catalogue.isPending ? (
          <div aria-busy className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <span className="sr-only">Loading auctions…</span>
            {[0, 1, 2, 3].map((index) => (
              <div key={index} aria-hidden className="shimmer h-72 rounded-sheet" />
            ))}
          </div>
        ) : catalogue.isError ? (
          <Notice tone="danger">Could not load the featured auctions. Refresh to try again.</Notice>
        ) : (
          <>
            {sportList.length > 1 && (
              <SportFilter
                sports={sportList}
                counts={sportCounts}
                value={sport}
                onChange={setSport}
              />
            )}
            {/* Equal rows, four across on a laptop: seven leagues and the build-your-own card
                make two full rows, so the grid never ends on a gap */}
            <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {shownPresets.map((preset) => (
                <div
                  key={preset.id}
                  className="h-full motion-safe:animate-[rise_380ms_var(--ease-snap)_both]"
                >
                  <FeaturedCard preset={preset} />
                </div>
              ))}
              <div className="h-full motion-safe:animate-[rise_380ms_var(--ease-snap)_both]">
                <BuildYourOwnCard />
              </div>
            </div>
            {upcoming.length > 0 && (
              <div className="flex flex-col gap-3">
                <h3 className="tag text-haze">Coming soon</h3>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {upcoming.map((league) => (
                    <div key={league.id} className="reveal h-full">
                      <UpcomingCard league={league} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="leagues-heading" className="flex flex-col gap-5">
        <div>
          <h2 id="leagues-heading" className="tag text-haze">
            Your leagues
          </h2>
          <p className="mt-2 max-w-xl text-small text-haze">
            {empty
              ? 'A league is the group that runs auctions together. Starting an auction above creates one for you.'
              : 'The groups you run auctions with. Open one to see its auctions, members and settings.'}
          </p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((organization, index) => (
            <div key={organization.id} className="reveal h-full">
              <Tilt className="h-full">
                <Link
                  to={`/orgs/${organization.id}`}
                  className={cn(
                    'spotlight group relative flex h-full min-h-56 flex-col justify-between overflow-hidden rounded-card p-6 transition-transform duration-200 ease-snap active:scale-[0.98]',
                    finishes[index % finishes.length],
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="shout text-mega leading-none opacity-25 tabular">
                      {lotNumber(index)}
                    </span>
                    <span className="flex size-11 items-center justify-center rounded-full bg-void/15 transition-transform duration-200 ease-spring group-hover:rotate-45">
                      <ArrowUpRight aria-hidden className="size-5" />
                    </span>
                  </div>
                  <div>
                    <h2 className="shout text-h3 break-words">{organization.name}</h2>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-small text-[var(--muted)]">
                      <Paddle role={organization.role} inverse={index % finishes.length !== 2} />
                      <span>Created {timeAgo(organization.createdAt)}</span>
                    </div>
                  </div>
                </Link>
              </Tilt>
            </div>
          ))}

          <div
            className={cn(
              'reveal glass spotlight relative rounded-card p-6',
              empty && 'sm:col-span-2 lg:col-span-2',
            )}
          >
            <h2 className="shout text-h3">{empty ? 'Create your first league' : 'New league'}</h2>
            <div className="mt-5">
              <CreateLeague autoFocus={params.has('create')} />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
