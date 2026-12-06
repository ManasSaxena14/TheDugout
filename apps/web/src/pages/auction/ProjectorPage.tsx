import { playerCount } from '../../lib/format';
import {
  type AuctionReport,
  formatMoney,
  type LiveResult,
  liveTiming,
  playerRoleLabels,
} from '@thedugout/shared';
import { useQuery } from '@tanstack/react-query';
import { Lock, Maximize2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { type SaleRecord, saleRecord } from '../../lib/auction-record';
import { useParams } from 'react-router';
import { Countdown } from '../../components/room/Countdown';
import { ProfileTags } from '../../components/room/ProfileTags';
import { RollingPrice } from '../../components/room/RollingPrice';
import { HammerOverlay } from '../../components/room/HammerOverlay';
import { Crest } from '../../components/ui/Crest';
import { PlayerPhoto } from '../../components/ui/PlayerPhoto';
import { RatingBadge } from '../../components/ui/RatingBadge';
import { Spinner } from '../../components/ui/Spinner';
import { Wordmark } from '../../components/ui/Wordmark';
import { auctionPath, useAuction } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { useLiveRoom } from '../../lib/live';
import { MoneyContext } from '../../lib/money';
import { useTitle } from '../../lib/useTitle';
import { CompetitionLogo } from '../../components/ui/CompetitionLogo';

// The room on a big screen: read-only, no controls, type sized to be read from the back of a hall.
// It follows the same live channel as every other screen, so it is never ahead of the server.
export function ProjectorPage() {
  const { orgId = '', auctionId = '' } = useParams();
  const auction = useAuction(orgId, auctionId);
  const [result, setResult] = useState<LiveResult | null>(null);
  const [record, setRecord] = useState<SaleRecord | null>(null);
  const topBuys = useRef<AuctionReport['topBuys'] | undefined>(undefined);
  useTitle(auction.data ? `${auction.data.name} · Projector` : 'Projector');
  const onResult = useCallback((outcome: LiveResult) => {
    setRecord(saleRecord(outcome, topBuys.current));
    setResult(outcome);
  }, []);
  const room = useLiveRoom(orgId, auctionId, onResult);
  // The prices paid so far, so a sale that beats them all is called a record
  const lastSeq = room.snapshot?.lastResult?.seq ?? 0;
  const report = useQuery({
    queryKey: ['report', orgId, auctionId, lastSeq],
    enabled: Boolean(room.snapshot),
    queryFn: async () =>
      (await api<{ report: AuctionReport }>('GET', `${auctionPath(orgId, auctionId)}/report`))
        .report,
    placeholderData: (previous) => previous,
  });
  useEffect(() => {
    topBuys.current = report.data?.topBuys;
  }, [report.data]);
  const teams = useMemo(
    () => new Map((auction.data?.franchises ?? []).map((team) => [team.id, team])),
    [auction.data],
  );

  if (auction.isPending || !room.snapshot) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-void text-mist">
        <Wordmark className="text-h3" />
        {auction.isError || room.connection === 'denied' ? (
          <p>{room.message ?? 'This auction is not available.'}</p>
        ) : (
          <p className="flex items-center gap-3">
            <Spinner /> Waiting for the auction to start…
          </p>
        )}
      </div>
    );
  }

  const { snapshot } = room;
  const currency = auction.data?.rules.currency ?? 'INR';
  const money = (amount: number) => formatMoney(amount, currency);
  const lot = snapshot.lot;
  const leader = lot?.leaderId ? teams.get(lot.leaderId) : undefined;
  const sealed = snapshot.format === 'sealed';
  const last = snapshot.lastResult;
  const lastTeam = last?.franchiseId ? teams.get(last.franchiseId) : undefined;

  return (
    <MoneyContext value={currency}>
      <div
        className="relative flex min-h-dvh flex-col overflow-hidden bg-void px-[4vw] py-[3vh] text-chalk"
        style={{
          backgroundImage: `radial-gradient(70% 90% at 85% 0%, ${leader?.primaryColor ?? '#ecd5a8'}22, transparent 60%)`,
        }}
      >
        <header className="flex items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <Wordmark className="text-[max(1rem,2.4vh)]" />
            <span className="flex items-center gap-[0.8vw]">
              <CompetitionLogo
                src={auction.data?.competitionLogoUrl}
                name={auction.data?.name ?? ''}
                className="size-[3vw]"
              />
              <span className="shout text-[1.6vw] text-haze">{auction.data?.name}</span>
            </span>
          </div>
          <div className="flex items-center gap-4">
            <span
              className={cn(
                'tag rounded-full px-4 py-2 text-[0.9vw]',
                room.connection === 'live'
                  ? 'bg-paddle text-paddle-ink'
                  : 'bg-flare-deep text-flare',
              )}
            >
              {room.connection === 'live'
                ? snapshot.phase === 'paused'
                  ? 'Paused'
                  : 'Live'
                : 'Reconnecting'}
            </span>
            <span className="tag text-[0.9vw] text-haze">
              {playerCount(snapshot.remainingLots)} left
            </span>
            <button
              type="button"
              onClick={() => void document.documentElement.requestFullscreen?.()}
              className="rounded-control p-2 text-haze transition-colors hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle"
              aria-label="Full screen"
            >
              <Maximize2 className="size-5" aria-hidden />
            </button>
          </div>
        </header>

        <main className="grid flex-1 grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-center gap-[4vw] py-[3vh]">
          {lot ? (
            <>
              <section
                key={lot.playerId}
                className="flex min-w-0 animate-[rise_500ms_var(--ease-snap)] items-center gap-[3vw]"
              >
                <PlayerPhoto
                  name={lot.name}
                  imageUrl={lot.imageUrl}
                  accent={leader?.primaryColor ?? null}
                  className="size-[22vw] max-h-[52vh] max-w-[52vh] shrink-0 rounded-[2vw] shadow-[0_40px_80px_-30px_rgb(0_0_0/0.9)]"
                />
                <div className="min-w-0">
                  <p className="tag text-[1vw] text-ice">
                    Lot {lot.lot}
                    {lot.setName ? ` · ${lot.setName}` : ''}
                  </p>
                  <h1 className="shout mt-[1.5vh] text-[4.6vw] leading-[0.9] text-balance">
                    {lot.name}
                  </h1>
                  <p className="mt-[2vh] text-[1.4vw] text-mist">
                    {playerRoleLabels[lot.role]} · {lot.country}
                    {lot.overseas ? ' · Overseas' : ''}
                  </p>
                  <ProfileTags
                    role={lot.role}
                    stats={lot.stats}
                    rating={lot.rating}
                    overseas={lot.overseas}
                    className="mt-[1.5vh]"
                  />
                  {lot.rating != null && (
                    <div className="mt-[3vh] flex items-center gap-4">
                      <RatingBadge rating={lot.rating} className="size-[4.5vw] text-[1.8vw]" />
                      <span className="tag text-[0.9vw] text-haze">Rating out of 100</span>
                    </div>
                  )}
                </div>
              </section>

              <section className="flex flex-col items-end gap-[4vh] text-right">
                <div className="scale-[1.6] origin-right">
                  <Countdown
                    lot={lot}
                    serverNow={room.serverNow}
                    windowMs={Math.max(liveTiming.openMs, liveTiming.extendMs)}
                  />
                </div>
                {sealed ? (
                  <div>
                    <p className="tag text-[1vw] text-haze">Sealed bids</p>
                    <p className="shout mt-[1vh] flex items-center justify-end gap-[1.5vw] text-[9vw] leading-none text-paddle tabular">
                      <Lock className="size-[5vw] text-paddle/50" aria-hidden />
                      <span
                        key={lot.sealedCount}
                        className="animate-[pop_300ms_var(--ease-spring)]"
                      >
                        {lot.sealedCount ?? 0}
                      </span>
                    </p>
                    <p className="mt-[1vh] text-[1.3vw] text-haze">Base {money(lot.basePrice)}</p>
                  </div>
                ) : (
                  <div>
                    <p className="tag text-[1vw] text-haze">
                      {leader ? 'Highest bid' : 'Opening at'}
                    </p>
                    <RollingPrice
                      value={lot.price}
                      className="shout mt-[1vh] block text-[9vw] leading-none text-paddle tabular"
                    />
                    <div className="mt-[2vh] flex h-[5vw] items-center justify-end gap-[1vw]">
                      {leader ? (
                        <>
                          <span className="shout text-[2vw]">{leader.name}</span>
                          <Crest
                            key={leader.id}
                            franchise={leader}
                            className="size-[4.5vw] animate-[pop_300ms_var(--ease-spring)]"
                          />
                        </>
                      ) : (
                        <span className="text-[1.5vw] text-haze">Waiting for the first bid</span>
                      )}
                    </div>
                  </div>
                )}
              </section>
            </>
          ) : (
            <section className="col-span-2 flex flex-col items-center justify-center gap-[3vh] text-center">
              <p className="tag text-[1.1vw] text-ice">
                {snapshot.phase === 'ended' ? 'Auction complete' : 'Between lots'}
              </p>
              <h1 className="shout text-[5vw] leading-[0.95]">
                {snapshot.phase === 'ended'
                  ? "That's a wrap"
                  : last
                    ? last.type === 'sold'
                      ? `${last.name} to ${lastTeam?.code ?? 'a team'}`
                      : `${last.name} unsold`
                    : 'Next player coming up'}
              </h1>
              {last?.type === 'sold' && last.price != null && snapshot.phase !== 'ended' && (
                <p className="shout text-[3vw] text-paddle tabular">{money(last.price)}</p>
              )}
            </section>
          )}
        </main>

        <footer className="grid auto-cols-fr grid-flow-col gap-[0.8vw]">
          {[...teams.values()]
            // Only the teams taking part; one sitting this auction out has no place on the big screen
            .filter((team) => team.id in snapshot.teams)
            .map((team) => {
              const live = snapshot.teams[team.id];
              const leading = lot?.leaderId === team.id;
              return (
                <div
                  key={team.id}
                  className={cn(
                    'flex min-w-0 flex-col items-center gap-[0.8vh] rounded-[1vw] bg-deck px-2 py-[1.4vh] transition-[box-shadow,transform,translate,scale,rotate] duration-300 ease-snap',
                    leading
                      ? '-translate-y-[0.6vh] shadow-[inset_0_0_0_2px_var(--color-paddle)]'
                      : 'shadow-[inset_0_0_0_1px_var(--color-rail)]',
                  )}
                >
                  <Crest franchise={team} className="size-[2.6vw]" />
                  <span className="shout text-[0.9vw]">{team.code}</span>
                  <span className="text-[0.95vw] font-semibold text-paddle tabular">
                    {money(live?.purse ?? 0)}
                  </span>
                  <span className="text-[0.75vw] text-haze tabular">
                    {playerCount(live?.squad ?? 0)}
                  </span>
                </div>
              );
            })}
        </footer>

        {result && (
          <HammerOverlay
            key={result.seq}
            result={result}
            team={result.franchiseId ? (teams.get(result.franchiseId) ?? null) : null}
            record={record}
            onDone={() => setResult(null)}
          />
        )}
      </div>
    </MoneyContext>
  );
}
