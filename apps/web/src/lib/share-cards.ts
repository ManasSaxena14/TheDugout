import {
  type AuctionReport,
  type MatchSummary,
  oversText,
  playerRoleLabels,
  type ReportTeam,
  type SideScore,
  type Sport,
  type TournamentDetail,
} from '@thedugout/shared';
import type { ShareCardSpec } from './share-card';

type Money = (amount: number) => string;

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const roleOf = (role: string) =>
  role in playerRoleLabels ? playerRoleLabels[role as keyof typeof playerRoleLabels] : role;

// The whole auction at a glance: what sold, for how much, and the five dearest buys
export function auctionCard(report: AuctionReport, money: Money): ShareCardSpec {
  const teams = new Map(report.teams.map((team) => [team.id, team]));
  return {
    eyebrow: `${report.auction.name} · Auction results`,
    title: report.auction.name,
    subtitle: `${plural(report.totals.sold, 'player')} sold across ${plural(
      report.teams.filter((team) => team.squad.length > 0).length,
      'team',
    )}`,
    stats: [
      { label: 'Total spent', value: money(report.totals.spent) },
      { label: 'Sold', value: String(report.totals.sold) },
      { label: 'Bids', value: String(report.totals.bids) },
    ],
    rows: report.topBuys.slice(0, 5).map((player) => {
      const team = teams.get(player.franchiseId);
      return {
        label: player.name,
        meta: team?.code,
        value: player.price === null ? undefined : money(player.price),
        swatch: team?.primaryColor,
      };
    }),
  };
}

// One team's haul, dearest first, in the team's colour
export function squadCard(report: AuctionReport, team: ReportTeam, money: Money): ShareCardSpec {
  const squad = [...team.squad].sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
  return {
    eyebrow: `${report.auction.name} · Squad`,
    title: team.name,
    subtitle: `${plural(squad.length, 'player')} · ${money(team.spent)} spent · ${money(
      team.purseRemaining,
    )} left`,
    accent: team.primaryColor,
    rows: squad.map((player) => ({
      label: player.name,
      meta: roleOf(player.role),
      value: player.price === null ? undefined : money(player.price),
    })),
  };
}

const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(3)}`;

// The league table as it stands, with net run rate for cricket
export function tableCard(tournament: TournamentDetail): ShareCardSpec {
  const teams = new Map(tournament.teams.map((team) => [team.franchiseId, team]));
  const league = tournament.matches.filter((match) => match.stage === 'league');
  const done = league.filter(
    (match) => match.status === 'completed' || match.status === 'abandoned',
  );
  const leader = tournament.table[0] && teams.get(tournament.table[0].franchiseId);
  return {
    eyebrow: `${tournament.name} · Points table`,
    title: leader && done.length > 0 ? `${leader.name} on top` : 'Points table',
    subtitle: `After ${done.length} of ${plural(league.length, 'league match', 'league matches')}`,
    accent: leader?.primaryColor,
    rows: tournament.table.map((row, index) => {
      const team = teams.get(row.franchiseId);
      const record = `P${row.played} W${row.won} L${row.lost}`;
      return {
        label: `${index + 1}. ${team?.name ?? 'Team'}`,
        meta:
          tournament.sport === 'cricket' && row.netRunRate !== null
            ? `${record} · NRR ${signed(row.netRunRate)}`
            : record,
        value: `${row.points} pts`,
        swatch: team?.primaryColor,
      };
    }),
  };
}

export function sideText(sport: Sport, score: SideScore | undefined): string | undefined {
  if (!score) return undefined;
  if (sport !== 'cricket') return String(score.total);
  const runs = score.wickets === undefined ? `${score.total}` : `${score.total}/${score.wickets}`;
  return score.balls === undefined ? runs : `${runs} (${oversText(score.balls)})`;
}

// A finished match: who won and the score of both sides
export function matchCard(tournament: TournamentDetail, match: MatchSummary): ShareCardSpec {
  const teams = new Map(tournament.teams.map((team) => [team.franchiseId, team]));
  const score = match.result?.score;
  const winner = match.result?.winnerId ? teams.get(match.result.winnerId) : undefined;
  const sides = (['home', 'away'] as const).map((side) => {
    const team = match[side].franchiseId ? teams.get(match[side].franchiseId) : undefined;
    return {
      label: team?.name ?? match[side].label,
      meta: team && team.franchiseId === match.result?.winnerId ? 'Won' : undefined,
      value: sideText(tournament.sport, score?.[side]),
      swatch: team?.primaryColor,
    };
  });
  // Cricket lists the side that batted first first
  if (score?.firstId && score.firstId === match.away.franchiseId) sides.reverse();
  return {
    eyebrow: `${tournament.name} · ${match.roundLabel}`,
    title: match.result?.summary ?? 'Result',
    subtitle: match.venue ?? undefined,
    accent: winner?.primaryColor,
    rows: sides,
  };
}
