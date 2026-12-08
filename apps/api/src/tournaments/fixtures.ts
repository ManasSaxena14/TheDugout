import type { MatchStage, SlotSource, TournamentPlan } from '@thedugout/shared';

export interface DraftSide {
  franchiseId: string | null;
  source: SlotSource | null;
}

export interface DraftMatch {
  number: number;
  stage: MatchStage;
  round: number;
  roundLabel: string;
  home: DraftSide;
  away: DraftSide;
}

const team = (franchiseId: string): DraftSide => ({ franchiseId, source: null });

// Every team plays every other, once or home and away. The circle method keeps one team still
// and turns the rest, so each round has every team play at most once; an odd count gives one
// team a rest each round.
export function roundRobin(teams: readonly string[], legs: number): Omit<DraftMatch, 'number'>[] {
  const ring: (string | null)[] = teams.length % 2 === 0 ? [...teams] : [...teams, null];
  const size = ring.length;
  const rounds: [string, string][][] = [];
  for (let round = 0; round < size - 1; round += 1) {
    const pairs: [string, string][] = [];
    for (let i = 0; i < size / 2; i += 1) {
      const a = ring[i];
      const b = ring[size - 1 - i];
      if (a && b) pairs.push(round % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    // Keep the first team in place and turn the others one step
    ring.splice(1, 0, ring.pop() ?? null);
  }
  const all =
    legs === 2
      ? [...rounds, ...rounds.map((pairs) => pairs.map(([a, b]) => [b, a] as [string, string]))]
      : rounds;
  return all.flatMap((pairs, index) =>
    pairs.map(([home, away]) => ({
      stage: 'league' as const,
      round: index + 1,
      roundLabel: `Round ${index + 1}`,
      home: team(home),
      away: team(away),
    })),
  );
}

// Where each seed sits in a bracket of this size, so the top two can only meet in the final
export function bracketOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const next: number[] = [];
    for (const seed of order) next.push(seed, order.length * 2 + 1 - seed);
    order = next;
  }
  return order;
}

export function knockoutLabel(teamsLeft: number): string {
  if (teamsLeft === 2) return 'Final';
  if (teamsLeft === 4) return 'Semi-final';
  if (teamsLeft === 8) return 'Quarter-final';
  return `Round of ${teamsLeft}`;
}

// A straight knockout. The bracket is filled to the next power of two; the top seeds get a bye
// when the count falls short, and go straight into the second round.
export function knockout(
  teams: readonly string[],
  firstNumber: number,
  firstRound: number,
): DraftMatch[] {
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, teams.length)));
  const seeds = bracketOrder(size).map((seed) => teams[seed - 1] ?? null);
  const matches: DraftMatch[] = [];
  let number = firstNumber;
  // Each slot is a known team, or the winner of an earlier match
  let slots: DraftSide[] = seeds.map((id) => (id ? team(id) : { franchiseId: null, source: null }));
  let round = firstRound;
  let left = size;
  while (slots.length > 1) {
    const next: DraftSide[] = [];
    const empty = (side: DraftSide) => side.franchiseId === null && side.source === null;
    // Matches actually played this round: byes leave some pairs without one, and a round with a
    // single match needs no number after its name
    let sameRound = 0;
    for (let i = 0; i < slots.length; i += 2) {
      if (!empty(slots[i]!) && !empty(slots[i + 1]!)) sameRound += 1;
    }
    let index = 0;
    for (let i = 0; i < slots.length; i += 2) {
      const home = slots[i]!;
      const away = slots[i + 1]!;
      // A bye: the team with no opponent goes through without playing
      if (empty(home) || empty(away)) {
        next.push(empty(home) ? away : home);
        continue;
      }
      index += 1;
      const label = knockoutLabel(left);
      matches.push({
        number,
        stage: 'playoff',
        round,
        roundLabel: sameRound > 1 && left > 2 ? `${label} ${index}` : label,
        home,
        away,
      });
      next.push({ franchiseId: null, source: { winnerOf: number } });
      number += 1;
    }
    slots = next;
    left /= 2;
    if (matches.some((match) => match.round === round)) round += 1;
  }
  return matches;
}

// The top of the league table goes through: the top two straight to a final, or the top four
// to semi-finals (first plays fourth, second plays third) and then a final
export function playoffs(places: number, firstNumber: number, firstRound: number): DraftMatch[] {
  const place = (n: number): DraftSide => ({ franchiseId: null, source: { leaguePlace: n } });
  if (places === 2) {
    return [
      {
        number: firstNumber,
        stage: 'playoff',
        round: firstRound,
        roundLabel: 'Final',
        home: place(1),
        away: place(2),
      },
    ];
  }
  return [
    {
      number: firstNumber,
      stage: 'playoff',
      round: firstRound,
      roundLabel: 'Semi-final 1',
      home: place(1),
      away: place(4),
    },
    {
      number: firstNumber + 1,
      stage: 'playoff',
      round: firstRound,
      roundLabel: 'Semi-final 2',
      home: place(2),
      away: place(3),
    },
    {
      number: firstNumber + 2,
      stage: 'playoff',
      round: firstRound + 1,
      roundLabel: 'Final',
      home: { franchiseId: null, source: { winnerOf: firstNumber } },
      away: { franchiseId: null, source: { winnerOf: firstNumber + 1 } },
    },
  ];
}

// The whole schedule for a plan, numbered from 1. Teams arrive in the order they should be
// seeded or drawn; the caller shuffles them for a random draw.
export function drawFixtures(teams: readonly string[], plan: TournamentPlan): DraftMatch[] {
  if (teams.length < 2) return [];
  if (plan.format === 'knockout') return knockout(teams, 1, 1);
  const league = roundRobin(teams, plan.legs).map((match, index) => ({
    ...match,
    number: index + 1,
  }));
  if (plan.format === 'league') return league;
  // With too few teams for semi-finals, the top two meet in a final
  const places = teams.length >= 4 ? plan.playoffTeams : 2;
  const lastRound = Math.max(...league.map((match) => match.round));
  return [...league, ...playoffs(places, league.length + 1, lastRound + 1)];
}
