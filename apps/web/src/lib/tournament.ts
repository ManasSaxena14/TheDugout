import { defaultMatchLength, type Sport, type TournamentPlan } from '@leagueforge/shared';
import { keys } from './query';

export type RunKind = 'auction' | 'tournament';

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
