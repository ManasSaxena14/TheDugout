import { playerCount } from '../../lib/format';
import {
  type AuctionReview as Review,
  playerRoleLabels,
  type ReportTeam,
  type ReviewPickKind,
  reviewPickLabels,
  type TeamGrade,
  type TeamPick,
  type TeamReview,
} from '@thedugout/shared';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Check, CircleAlert, Gem, Star, Swords, TrendingUp } from 'lucide-react';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';
import { useMoney } from '../../lib/money';
import { Crest } from '../ui/Crest';
import { Notice } from '../ui/Notice';
import { PlayerPhoto } from '../ui/PlayerPhoto';
import { Spinner } from '../ui/Spinner';

// The grade's colour says how it went at a glance: jade for the A's, champagne for the B's,
// amber for the C's and crimson for a D
const gradeTone = (grade: TeamGrade) =>
  grade.startsWith('A')
    ? 'text-flash'
    : grade.startsWith('B')
      ? 'text-ice'
      : grade.startsWith('C')
        ? 'text-flare'
        : 'text-paddle';

const partLabels: [keyof TeamReview['parts'], string][] = [
  ['strength', 'Playing side'],
  ['balance', 'Balance'],
  ['value', 'Value'],
  ['depth', 'Squad'],
];

// The end of the auction told two ways: the story of the room, then a report card for every team,
// best first. Written once when the last lot goes, so everyone in the league reads the same words.
export function AuctionReview({
  path,
  teamsById,
}: {
  path: string;
  teamsById: Map<string, ReportTeam>;
}) {
  const review = useQuery({
    queryKey: ['review', path],
    queryFn: async () => (await api<{ review: Review }>('GET', `${path}/review`)).review,
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });

  if (review.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist" role="status">
        <Spinner /> Writing the report cards…
      </p>
    );
  }
  if (review.isError) {
    return <Notice tone="danger">Could not write the report cards. Refresh to try again.</Notice>;
  }
  const { story, teams } = review.data;

  return (
    <div className="flex flex-col gap-10">
      <section
        aria-labelledby="story-heading"
        className="relative isolate overflow-hidden rounded-sheet bg-deck p-6 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-8 lg:p-10"
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_90%_at_100%_0%,rgb(236_213_168/0.1),transparent_70%)]"
        />
        <p className="tag text-ice">The story of the auction</p>
        <h2
          id="story-heading"
          className="shout shout-wide mt-3 max-w-3xl text-[clamp(1.75rem,3.6vw,2.75rem)] leading-[1] text-balance"
        >
          {story.headline}
        </h2>
        <div className="mt-6 flex max-w-[68ch] flex-col gap-4 text-body text-mist">
          {story.body.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </section>

      <section aria-labelledby="cards-heading" className="flex flex-col gap-4">
        <h2 id="cards-heading" className="shout text-h3">
          Report cards
        </h2>
        <ol className="stagger grid grid-cols-1 gap-4 lg:grid-cols-2">
          {teams.map((card, index) => {
            const team = teamsById.get(card.franchiseId);
            return team ? (
              <ReportCard key={card.franchiseId} card={card} team={team} rank={index + 1} />
            ) : null;
          })}
        </ol>
      </section>
    </div>
  );
}

function ReportCard({ card, team, rank }: { card: TeamReview; team: ReportTeam; rank: number }) {
  return (
    <li
      className="flex flex-col gap-5 rounded-card bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] break-inside-avoid sm:p-6"
      style={{
        backgroundImage: `linear-gradient(135deg, ${team.primaryColor}1a, transparent 40%)`,
      }}
    >
      <header className="flex items-center gap-4">
        <Crest franchise={team} className="size-12 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-small text-haze tabular">Ranked {rank}</p>
          <h3 className="shout truncate text-h3">{team.name}</h3>
        </div>
        <div className="text-right">
          <p
            className={cn('shout text-[3.25rem] leading-none tabular', gradeTone(card.grade))}
            aria-label={`Grade ${card.grade}`}
          >
            {card.grade}
          </p>
          <p className="mt-1 text-small text-haze tabular">{card.score} / 100</p>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-x-5 gap-y-2.5 sm:grid-cols-4">
        {partLabels.map(([key, label]) => (
          <div key={key}>
            <dt className="flex justify-between text-caption text-haze">
              {label}
              <span className="text-mist tabular">{card.parts[key]}</span>
            </dt>
            <dd className="mt-1 h-1.5 overflow-hidden rounded-full bg-stand">
              <span
                className="block h-full origin-left rounded-full bg-chalk/70 motion-safe:animate-[grow_700ms_var(--ease-snap)]"
                style={{ width: `${card.parts[key]}%` }}
              />
            </dd>
          </div>
        ))}
      </dl>

      <p className="text-body text-chalk">{card.verdict}</p>

      {(card.strengths.length > 0 || card.gaps.length > 0) && (
        <div className="grid gap-4 sm:grid-cols-2">
          <List items={card.strengths} label="Strengths" good />
          <List items={card.gaps} label="Gaps" />
        </div>
      )}

      {(card.picks ?? []).length > 0 && (
        <ul
          aria-label={`Standout buys for ${team.name}`}
          className="grid grid-cols-1 gap-2 border-t border-rail pt-4 min-[480px]:grid-cols-2"
        >
          {(card.picks ?? []).map((pick) => (
            <Pick key={pick.playerId} pick={pick} />
          ))}
        </ul>
      )}

      {card.side.length > 0 && (
        <details className="group border-t border-rail pt-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-small font-semibold text-mist hover:text-chalk [&::-webkit-details-marker]:hidden">
            Suggested side · {playerCount(card.side.length)}
            <span aria-hidden className="text-haze transition-transform group-open:rotate-45">
              +
            </span>
          </summary>
          <ol className="mt-2 grid grid-cols-1 gap-x-5 gap-y-1 text-small sm:grid-cols-2">
            {card.side.map((player, i) => (
              <li key={player.playerId} className="flex items-center gap-2 py-0.5">
                <span className="w-5 text-right text-haze tabular">{i + 1}</span>
                <span className="min-w-0 truncate text-chalk">{player.name}</span>
                <span className="ml-auto shrink-0 text-haze">{playerRoleLabels[player.role]}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </li>
  );
}

function List({ items, label, good }: { items: string[]; label: string; good?: boolean }) {
  if (items.length === 0) return null;
  const Icon = good ? Check : CircleAlert;
  return (
    <div>
      <p className="tag text-haze">{label}</p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {items.map((item) => (
          <li key={item} className="flex gap-2 text-small text-mist">
            <Icon
              aria-hidden
              className={cn('mt-0.5 size-4 shrink-0', good ? 'text-flash' : 'text-flare')}
            />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Each kind of pick keeps one icon and one colour wherever it appears
const pickStyle: Record<ReviewPickKind, { icon: typeof Star; tone: string }> = {
  value: { icon: TrendingUp, tone: 'text-flash' },
  marquee: { icon: Gem, tone: 'text-paddle' },
  star: { icon: Star, tone: 'text-ice' },
  contested: { icon: Swords, tone: 'text-flare' },
  signing: { icon: BadgeCheck, tone: 'text-mist' },
};

// Picks saved before a player could carry several labels have one `kind`
const kindsOf = (pick: TeamPick & { kind?: ReviewPickKind }) =>
  Array.isArray(pick.kinds) ? pick.kinds : pick.kind ? [pick.kind] : [];

function Pick({ pick }: { pick: TeamPick }) {
  const { format: money } = useMoney();
  const kinds = kindsOf(pick).filter((kind) => kind in pickStyle);
  const { icon: Icon, tone } = pickStyle[kinds[0] ?? 'signing'];
  return (
    <li className="flex items-center gap-3 rounded-control bg-stand/60 p-2.5 shadow-[inset_0_0_0_1px_var(--color-rail)]">
      <PlayerPhoto
        name={pick.name}
        imageUrl={pick.imageUrl}
        className="size-12 shrink-0 rounded-control"
      />
      <div className="min-w-0">
        <p className={cn('flex items-center gap-1 text-caption font-semibold', tone)}>
          <Icon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">
            {kinds.map((kind) => reviewPickLabels[kind]).join(' · ')}
          </span>
        </p>
        <p className="truncate text-small font-semibold text-chalk">{pick.name}</p>
        <p className="text-caption text-haze tabular">
          {money(pick.price)}
          {pick.rating !== null && ` · rated ${pick.rating}`}
          {kinds.includes('contested') && pick.bids > 0 && ` · ${pick.bids} bids`}
        </p>
      </div>
    </li>
  );
}
