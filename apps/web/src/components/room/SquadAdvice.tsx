import {
  type AuctionDetail,
  squadAdvice,
  squadPlayers,
  type TeamSheetView,
} from '@thedugout/shared';
import { useQuery } from '@tanstack/react-query';
import { Check, CircleAlert, Lightbulb } from 'lucide-react';
import { api } from '../../lib/api';
import { auctionPath } from '../../lib/auctions';
import { useMoney } from '../../lib/money';
import { Spinner } from '../ui/Spinner';

// What your squad still lacks to make a balanced side, read from the players you have bought:
// the gaps to fill first, then what is already covered. Only for your own team, and only once
// you open it, so it never gives your plans away on a shared screen.
export function SquadAdvice({
  orgId,
  auction,
  franchiseId,
  purse,
  version,
}: {
  orgId: string;
  auction: AuctionDetail;
  franchiseId: string;
  purse: number;
  // Changes with every result, so the advice catches up after each sale
  version: number;
}) {
  const { format: money } = useMoney();
  const view = useQuery({
    queryKey: ['squad-advice', orgId, auction.id, franchiseId, version],
    queryFn: () =>
      api<TeamSheetView>(
        'GET',
        `${auctionPath(orgId, auction.id)}/franchises/${franchiseId}/sheet`,
      ),
    placeholderData: (previous) => previous,
  });

  if (view.isPending) {
    return (
      <p className="flex items-center gap-2 text-small text-haze">
        <Spinner /> Reading your squad…
      </p>
    );
  }
  if (!view.data) return null;
  const squad = view.data.squad;
  const advice = squadAdvice(auction.sport, squad, auction.rules);
  const needs = advice.filter((item) => item.tone === 'need').slice(0, 5);
  const covered = advice.filter((item) => item.tone === 'good').slice(0, 4);
  const players = squadPlayers(squad).length;
  const short = auction.rules.squadMin - players;
  const places = auction.rules.squadMax - players;

  return (
    <section
      aria-label="Squad advice"
      className="flex flex-col gap-3 rounded-control bg-pit/60 p-3 shadow-[inset_0_0_0_1px_var(--color-rail)] motion-safe:animate-[rise_220ms_var(--ease-snap)]"
    >
      <p className="flex items-center gap-2">
        <Lightbulb className="size-4 text-paddle" aria-hidden />
        <span className="tag font-bold text-paddle">Squad advice</span>
      </p>
      {places > 0 && (
        <p className="text-small text-mist tabular">
          {short > 0
            ? `${money(Math.floor(purse / short))} a place for the ${short} you still need`
            : `${places} ${places === 1 ? 'place' : 'places'} left, ${money(purse)} to spend`}
        </p>
      )}
      {needs.length > 0 && (
        <ul className="flex flex-col gap-2">
          {needs.map((item) => (
            <li key={item.text} className="flex gap-2 text-small text-chalk">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-ice" aria-hidden />
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      )}
      {covered.length > 0 && (
        <ul className="flex flex-col gap-1.5 border-t border-rail pt-2.5">
          {covered.map((item) => (
            <li key={item.text} className="flex gap-2 text-small text-haze">
              <Check className="mt-0.5 size-4 shrink-0 text-paddle/70" aria-hidden />
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      )}
      {needs.length === 0 && <p className="text-small text-mist">The side looks balanced.</p>}
    </section>
  );
}
