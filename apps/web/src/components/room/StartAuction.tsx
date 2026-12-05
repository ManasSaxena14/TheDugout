import { type AuctionDetail } from '@leagueforge/shared';
import { Bot, Play, UserRound } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../lib/cn';
import { Button } from '../ui/Button';
import { Crest } from '../ui/Crest';
import { Sheet } from '../ui/Sheet';

// The last step before the bidding: who is playing. Teams with owners play; any team nobody took
// can be handed to a bot, which bids for it from the server and builds its squad to the rules.
export function StartAuctionSheet({
  auction,
  open,
  onOpenChange,
  onStart,
  busy,
}: {
  auction: AuctionDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStart: (bots: string[]) => void;
  busy: boolean;
}) {
  const owned = auction.franchises.filter((team) => team.owner);
  const empty = auction.franchises.filter((team) => !team.owner);
  const [bots, setBots] = useState<string[]>(() =>
    empty.filter((team) => team.bot).map((team) => team.id),
  );
  const toggle = (id: string) =>
    setBots((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  const taken = owned.length + bots.length;
  const everyone = taken < 2;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Who is playing?"
      description={
        everyone
          ? 'Fewer than two teams are taken, so every team plays and you call the bids for them. Add bots to fill the room instead.'
          : `${taken} teams play: ${owned.length} with ${owned.length === 1 ? 'an owner' : 'owners'} and ${bots.length} ${bots.length === 1 ? 'bot' : 'bots'}. Teams left empty sit this one out.`
      }
    >
      <div className="flex flex-col gap-5">
        {owned.length > 0 && (
          <ul className="flex flex-col gap-2">
            {owned.map((team) => (
              <li
                key={team.id}
                className="flex items-center gap-3 rounded-card bg-pit/60 px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--color-rail)]"
              >
                <Crest franchise={team} className="size-9 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-body font-semibold">{team.name}</span>
                <span className="flex items-center gap-1.5 text-small text-mist">
                  <UserRound className="size-4" aria-hidden />
                  {team.owner?.displayName}
                </span>
              </li>
            ))}
          </ul>
        )}

        {empty.length > 0 && (
          <fieldset className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <legend className="tag text-haze">Empty teams</legend>
              <button
                type="button"
                onClick={() =>
                  setBots(bots.length === empty.length ? [] : empty.map((team) => team.id))
                }
                className="rounded-control px-2 py-1 text-small font-semibold text-paddle transition-colors hover:bg-paddle/10 focus-visible:outline-2 focus-visible:outline-paddle"
              >
                {bots.length === empty.length ? 'Clear bots' : 'Bots for all'}
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {empty.map((team) => {
                const on = bots.includes(team.id);
                return (
                  <button
                    key={team.id}
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={`Bot for ${team.name}`}
                    onClick={() => toggle(team.id)}
                    className={cn(
                      'flex min-h-14 items-center gap-3 rounded-card px-3 py-2 text-left transition-[background-color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-paddle',
                      on
                        ? 'bg-paddle/10 shadow-[inset_0_0_0_1.5px_var(--color-paddle)]'
                        : 'bg-pit/60 shadow-[inset_0_0_0_1px_var(--color-rail)] hover:bg-stand',
                    )}
                  >
                    <Crest franchise={team} className="size-9 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-semibold">{team.name}</span>
                      <span className={cn('block text-small', on ? 'text-paddle' : 'text-haze')}>
                        {on ? 'Bot bids for this team' : 'Sits out'}
                      </span>
                    </span>
                    <Bot
                      className={cn('size-5 shrink-0', on ? 'text-paddle' : 'text-smoke')}
                      aria-hidden
                    />
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        <Button
          size="lg"
          loading={busy}
          onClick={() => onStart(bots)}
          icon={<Play className="size-5" aria-hidden />}
        >
          {everyone
            ? `Start with all ${auction.franchises.length} teams`
            : `Start with ${taken} teams`}
        </Button>
      </div>
    </Sheet>
  );
}
