import {
  type Advice,
  type PlayerRole,
  type PlayerStats,
  type ReviewPick,
  type ReviewPickKind,
  sideSizes,
  type Sport,
  squadAdvice,
  suggestedSheet,
  type TeamGrade,
  type TeamPick,
  squadPlayers,
} from '@thedugout/shared';

export interface ScoredPlayer {
  id: string;
  name: string;
  role: PlayerRole;
  price: number;
  basePrice: number;
  rating: number | null;
  imageUrl: string | null;
  style: 'pace' | 'spin' | null;
  stats: PlayerStats | null;
  overseas: boolean;
  // Bids placed on the player in the room, when known
  bids?: number;
}

export interface ScoredTeamInput {
  id: string;
  name: string;
  spent: number;
  purseRemaining: number;
  squad: ScoredPlayer[];
}

export interface ScoredTeam {
  id: string;
  name: string;
  score: number;
  grade: TeamGrade;
  parts: { strength: number; value: number; balance: number; depth: number };
  advice: Advice[];
  bestBuy: ReviewPick | null;
  overpay: ReviewPick | null;
  picks: TeamPick[];
  side: ReviewPick[];
}

// An unrated player counts as an average squad player rather than as nobody
const UNRATED = 60;
const rating = (player: { rating: number | null }) => player.rating ?? UNRATED;
const byRating = (a: ScoredPlayer, b: ScoredPlayer) => rating(b) - rating(a);
const clamp = (value: number, low = 0, high = 100) => Math.min(high, Math.max(low, value));

// How much of the mark comes from each part: the side that would take the field matters most,
// then whether it is a balanced side, then what it cost, then whether the squad is complete
const WEIGHTS = { strength: 0.45, balance: 0.25, value: 0.2, depth: 0.1 };

const gradeBands: [number, TeamGrade][] = [
  [85, 'A+'],
  [78, 'A'],
  [70, 'B+'],
  [62, 'B'],
  [54, 'C+'],
  [45, 'C'],
];

export function gradeFor(score: number): TeamGrade {
  return gradeBands.find(([floor]) => score >= floor)?.[1] ?? 'D';
}

const pick = (player: ScoredPlayer): ReviewPick => ({
  playerId: player.id,
  name: player.name,
  role: player.role,
  price: player.price,
  rating: player.rating,
  imageUrl: player.imageUrl,
});

// Up to four different players a report card names. Each list's true leader is found across the
// whole squad: the best buy, the dearest, the best rated and the one with the most bids. A player
// who leads two lists carries both labels, and any place left is given to the best of the rest,
// so every label is earned. A small squad names fewer.
export function standouts(priced: ScoredPlayer[], bestBuy: ScoredPlayer | undefined): TeamPick[] {
  const bids = (p: ScoredPlayer) => p.bids ?? 0;
  const leaders: [ReviewPickKind, ScoredPlayer | undefined][] = [
    ['value', bestBuy],
    ['marquee', [...priced].sort((a, b) => b.price - a.price || byRating(a, b))[0]],
    ['star', [...priced].sort((a, b) => byRating(a, b) || a.price - b.price)[0]],
    // A player bought with a single bid was not fought over
    [
      'contested',
      [...priced]
        .filter((p) => bids(p) >= 2)
        .sort((a, b) => bids(b) - bids(a) || b.price - a.price)[0],
    ],
  ];
  const chosen = new Map<string, TeamPick>();
  const add = (kind: ReviewPickKind, player: ScoredPlayer) => {
    const existing = chosen.get(player.id);
    if (existing) existing.kinds.push(kind);
    else chosen.set(player.id, { ...pick(player), kinds: [kind], bids: bids(player) });
  };
  for (const [kind, player] of leaders) if (player) add(kind, player);
  for (const player of [...priced].sort((a, b) => byRating(a, b) || a.price - b.price)) {
    if (chosen.size >= 4) break;
    if (!chosen.has(player.id)) add('signing', player);
  }
  return [...chosen.values()].slice(0, 4);
}

// The side a team would put out. Cricket needs a keeper and five who can bowl before the best of
// the rest; the other sports fill their usual shape with the best player for each place.
export function bestSide(sport: Sport, squad: ScoredPlayer[]): ScoredPlayer[] {
  const size = sideSizes[sport];
  if (squad.length <= size) return [...squad].sort(byRating);
  if (sport === 'cricket') {
    const chosen = new Set<ScoredPlayer>();
    const take = (players: ScoredPlayer[], n: number) =>
      players
        .filter((p) => !chosen.has(p))
        .sort(byRating)
        .slice(0, n)
        .forEach((p) => chosen.add(p));
    take(
      squad.filter((p) => p.role === 'wicket_keeper'),
      1,
    );
    take(
      squad.filter((p) => p.role === 'bowler' || p.role === 'all_rounder'),
      5,
    );
    take(squad, size - chosen.size);
    return [...chosen].sort(byRating);
  }
  if (sport === 'wrestling') return [...squad].sort(byRating).slice(0, size);
  const sheet = suggestedSheet(sport, '', squad);
  const placed = new Set(Object.values(sheet.slots).filter(Boolean));
  const side = squad.filter((p) => placed.has(p.id));
  return (side.length > 0 ? side : [...squad].sort(byRating).slice(0, size)).sort(byRating);
}

// Grades every team in the room against the others. Strength and balance stand on their own;
// value is relative, so a team is rewarded for getting more rating per rupee than the room did.
export function scoreTeams(
  sport: Sport,
  rules: { squadMin: number; squadMax: number },
  teams: ScoredTeamInput[],
): ScoredTeam[] {
  const size = sideSizes[sport];
  const ratioOf = (team: ScoredTeamInput) =>
    team.spent > 0 ? team.squad.reduce((sum, p) => sum + rating(p), 0) / team.spent : 0;
  const ratios = teams.map(ratioOf).filter((ratio) => ratio > 0);
  const roomRatio = ratios.length > 0 ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0;

  return teams
    .map((team) => {
      const side = bestSide(sport, team.squad);
      // A side short of players is marked down for every empty place
      const strength = clamp(side.reduce((sum, p) => sum + rating(p), 0) / size);
      const advice = squadAdvice(sport, team.squad, rules);
      const graded = advice.filter((item) => !/more players? to reach/.test(item.text));
      const balance =
        graded.length > 0
          ? (100 * graded.filter((item) => item.tone === 'good').length) / graded.length
          : 0;
      const ratio = ratioOf(team);
      const value =
        ratio > 0 && roomRatio > 0 ? clamp(50 + 50 * (ratio / roomRatio - 1), 0, 100) : 0;
      const depth = clamp((100 * squadPlayers(team.squad).length) / Math.max(1, rules.squadMin));
      const score = Math.round(
        strength * WEIGHTS.strength +
          balance * WEIGHTS.balance +
          value * WEIGHTS.value +
          depth * WEIGHTS.depth,
      );

      const priced = team.squad.filter((p) => p.price > 0);
      // The best buy is the most rating for the money; the overpay the least, among the dearer
      // half of the squad, so a cheap squad player is never called an overpay
      const perRupee = (p: ScoredPlayer) => rating(p) / p.price;
      const bestBuy =
        priced.length > 0 ? [...priced].sort((a, b) => perRupee(b) - perRupee(a))[0] : undefined;
      const prices = priced.map((p) => p.price).sort((a, b) => a - b);
      const median = prices[Math.floor(prices.length / 2)] ?? 0;
      const dear = priced.filter((p) => p.price >= median && p.id !== bestBuy?.id);
      const overpay =
        priced.length >= 3 ? [...dear].sort((a, b) => perRupee(a) - perRupee(b))[0] : undefined;
      const picks = standouts(priced, bestBuy);

      return {
        id: team.id,
        name: team.name,
        score,
        grade: gradeFor(score),
        parts: {
          strength: Math.round(strength),
          value: Math.round(value),
          balance: Math.round(balance),
          depth: Math.round(depth),
        },
        advice,
        bestBuy: bestBuy ? pick(bestBuy) : null,
        overpay: overpay ? pick(overpay) : null,
        picks,
        side: side.map(pick),
      };
    })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
