import {
  defaultMatchLength,
  LIVE_SOCKET_PATH,
  type Sport,
  type TournamentPlan,
} from '@thedugout/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { getApiToken } from './neon';
import { keys } from './query';

// An auction, an auction whose teams then play a tournament, or a tournament on its own
export type RunKind = 'auction' | 'tournament' | 'tournament_only';
export const runsTournament = (kind: RunKind) => kind !== 'auction';

// A league then a top-four knockout, at the sport's usual match length
export const defaultPlan = (sport: Sport): TournamentPlan => ({
  format: 'league_knockout',
  legs: 1,
  playoffTeams: 4,
  length: { ...defaultMatchLength[sport] },
});

export const tournamentKey = (orgId: string, auctionId: string) =>
  [...keys.auction(orgId, auctionId), 'tournament'] as const;

export const matchKey = (orgId: string, auctionId: string, matchId: string) =>
  [...tournamentKey(orgId, auctionId), matchId] as const;

// Follows a tournament's scores as the host records them: every change on the server marks the
// fixtures and matches stale, so whatever is on screen fetches the new state. If the link drops,
// the pages' slow polling still catches up.
export function useMatchFeed(orgId: string, auctionId: string, enabled = true) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const socket = io({
      path: LIVE_SOCKET_PATH,
      transports: ['websocket'],
      auth: (send) => {
        void getApiToken().then((token) => send({ token }));
      },
    });
    const refresh = () =>
      void queryClient.invalidateQueries({ queryKey: tournamentKey(orgId, auctionId) });
    // On every (re)connect: anything missed while away is fetched afresh
    socket.on('connect', () => {
      socket.emit('watch', { orgId, auctionId });
      refresh();
    });
    socket.on('match:event', refresh);
    return () => {
      socket.disconnect();
    };
  }, [orgId, auctionId, queryClient, enabled]);
}
