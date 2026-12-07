import type { PlayerRole, PlayerStats, PlayerSummary, Sport } from './auctions.js';

// The side that takes the field in each sport; everyone else in the squad is on the bench
export const sideSizes: Record<Sport, number> = {
  cricket: 11,
  football: 11,
  kabaddi: 7,
  basketball: 5,
  wrestling: 5,
};

export const sideNames: Record<Sport, string> = {
  cricket: 'Playing XI',
  football: 'Starting XI',
  kabaddi: 'Playing seven',
  basketball: 'Starting five',
  wrestling: 'Main card',
};

// The managers a football room puts up: one for every team and two more, so the last team to
// buy still has a choice. A coach is bought on top of the squad and never plays.
export const coachesFor = (teams: number) => teams + 2;

// The places in a squad beyond its players: one in football, kept for the manager
export const managerSeats = (sport: Sport) => (sport === 'football' ? 1 : 0);

// A squad size in words: "11 players", or in football "12: 11 players + 1 manager"
export function squadLabel(sport: Sport, min: number, max: number): string {
  const range = (low: number, high: number) => (low === high ? `${high}` : `${low}–${high}`);
  const seat = managerSeats(sport);
  if (seat === 0) return `${range(min, max)} players`;
  return `${range(min + seat, max + seat)}: ${range(min, max)} players + 1 manager`;
}

// The players in a squad, leaving out a manager, who is bought on top of it
export const squadPlayers = <T extends { role: PlayerRole }>(squad: readonly T[]): T[] =>
  squad.filter((player) => player.role !== 'coach');

// The squad sizes a mega auction offers: a full playing side plus a real bench. A pool can only
// fill so many squads, so the top end comes down for a small list.
const megaRanges: Record<Sport, [number, number]> = {
  cricket: [20, 25],
  football: [20, 25],
  kabaddi: [10, 14],
  basketball: [12, 15],
  wrestling: [5, 8],
};

export function megaSquadRange(sport: Sport, poolSize: number, teams: number): number[] {
  const [low, high] = megaRanges[sport];
  const fits = teams > 0 ? Math.floor(poolSize / teams) : high;
  const top = Math.max(Math.min(high, fits), Math.min(low, fits), sideSizes[sport]);
  const bottom = Math.min(low, top);
  return Array.from({ length: top - bottom + 1 }, (_, i) => bottom + i);
}

// Who is in the playing side according to a team sheet: the first eleven of a cricket batting
// order, or everyone placed in a formation. null when the sheet has not picked a side yet, or the
// squad is no bigger than a side so everyone plays.
export function playingSide(
  sport: Sport,
  sheet: { battingOrder: string[]; formation: string | null; slots: Record<string, string | null> },
  squadSize: number,
): Set<string> | null {
  if (sport === 'wrestling') return null;
  if (sport === 'cricket') {
    return squadSize <= sideSizes.cricket
      ? null
      : new Set(sheet.battingOrder.slice(0, sideSizes.cricket));
  }
  if (sheet.formation) {
    return new Set(Object.values(sheet.slots).filter((id): id is string => Boolean(id)));
  }
  return squadSize <= sideSizes[sport] ? null : new Set();
}

export interface Advice {
  tone: 'need' | 'good';
  text: string;
}

type Squad = Pick<PlayerSummary, 'role' | 'style' | 'stats' | 'rating' | 'overseas'>[];

const count = (squad: Squad, test: (player: Squad[number]) => boolean) => squad.filter(test).length;
const has = (squad: Squad, roles: PlayerRole[]) => count(squad, (p) => roles.includes(p.role));
const profile = (player: { stats: PlayerStats | null }) => player.stats?.profile;

// What a squad is still missing to be a balanced side, sport by sport: the gaps first, then what
// is already covered. Targets grow with the squad, so a five-player sprint is not told to find
// four bowlers and a mega squad is reminded about cover.
export function squadAdvice(
  sport: Sport,
  squad: Squad,
  room: { squadMin: number; squadMax: number },
): Advice[] {
  const side = sideSizes[sport];
  const scale = Math.min(1, room.squadMax / side);
  const deep = room.squadMax >= side + 4;
  const need = (n: number) => Math.max(1, Math.round(n * scale));
  const advice: Advice[] = [];
  const check = (ok: boolean, good: string, missing: string) =>
    advice.push(ok ? { tone: 'good', text: good } : { tone: 'need', text: missing });
  const atLeast = (have: number, target: number, what: string, why: string) =>
    check(
      have >= target,
      `${have} ${what}`,
      have === 0 ? `No ${what} yet: ${why}` : `Only ${have} ${what}: ${why}`,
    );

  if (sport === 'cricket') {
    const bowlers = count(squad, (p) => p.role === 'bowler');
    const options = count(squad, (p) => p.role === 'bowler' || p.role === 'all_rounder');
    const spin = count(
      squad,
      (p) => (p.role === 'bowler' || p.role === 'all_rounder') && p.style === 'spin',
    );
    const pace = count(
      squad,
      (p) => (p.role === 'bowler' || p.role === 'all_rounder') && p.style === 'pace',
    );
    const batters = squad.filter((p) => p.role !== 'bowler');
    atLeast(
      bowlers,
      need(deep ? 6 : 4),
      'proper bowlers',
      'a side needs four who can bowl their full quota',
    );
    atLeast(options, need(deep ? 8 : 6), 'bowling options', 'carry a sixth bowler for an off day');
    atLeast(pace, need(deep ? 4 : 2), 'pace options', 'someone has to take the new ball');
    atLeast(spin, need(deep ? 3 : 2), 'spin options', 'the middle overs need a spinner or two');
    atLeast(
      has(squad, ['wicket_keeper']),
      deep ? 2 : 1,
      'wicket-keepers',
      has(squad, ['wicket_keeper']) > 0 ? 'carry a second keeper as cover' : 'someone has to keep',
    );
    atLeast(
      has(squad, ['all_rounder']),
      need(deep ? 3 : 2),
      'all-rounders',
      'they balance the side with bat and ball',
    );
    check(
      batters.some((p) => profile(p)?.hand === 'left'),
      'A left-hander in the batting',
      'No left-handed batter: a left-right pair upsets the bowlers’ lines',
    );
    check(
      batters.some((p) => profile(p)?.battingStyle === 'anchor'),
      'An anchor to hold the innings',
      'No anchor: you need a batter who can bat through the innings',
    );
    check(
      batters.some((p) => profile(p)?.battingStyle === 'aggressive'),
      'A power hitter to finish',
      'No power hitter: someone has to clear the ropes at the death',
    );
    check(
      squad.some((p) => profile(p)?.bowlingApproach === 'economical'),
      'An economical bowler to hold an end',
      'No economical bowler to keep the runs down',
    );
  } else if (sport === 'football') {
    atLeast(
      has(squad, ['goalkeeper']),
      deep ? 2 : 1,
      'goalkeepers',
      has(squad, ['goalkeeper']) > 0
        ? 'a second keeper covers injuries'
        : 'someone has to go in goal',
    );
    atLeast(has(squad, ['defender']), need(deep ? 7 : 4), 'defenders', 'a back four at the least');
    atLeast(
      has(squad, ['midfielder']),
      need(deep ? 6 : 3),
      'midfielders',
      'midfield wins the ball and makes the play',
    );
    atLeast(has(squad, ['forward']), need(deep ? 4 : 2), 'forwards', 'goals win matches');
    atLeast(has(squad, ['coach']), 1, 'manager', 'a side needs a manager on the touchline');
    const outfield = squad.filter((p) => p.role !== 'goalkeeper' && p.role !== 'coach');
    check(
      outfield.some(
        (p) => p.stats?.football?.foot === 'left' || p.stats?.football?.foot === 'both',
      ),
      'A left-footed player for the left side',
      'No left-footed player: the left flank will be one-sided',
    );
    check(
      outfield.some(
        (p) =>
          p.role !== 'defender' &&
          (p.stats?.football?.leagueApps ?? 0) >= 100 &&
          (p.stats?.football?.leagueGoals ?? 0) / (p.stats?.football?.leagueApps ?? 1) >= 0.5,
      ),
      'A proven goalscorer',
      'No proven goalscorer yet',
    );
  } else if (sport === 'kabaddi') {
    const corners = count(squad, (p) => /corner/i.test(p.stats?.kabaddi?.position ?? ''));
    const covers = count(squad, (p) => /cover/i.test(p.stats?.kabaddi?.position ?? ''));
    atLeast(has(squad, ['raider']), need(deep ? 5 : 3), 'raiders', 'points come from raids');
    atLeast(
      has(squad, ['kabaddi_defender']),
      need(deep ? 6 : 4),
      'defenders',
      'four on the mat hold the line',
    );
    atLeast(
      has(squad, ['kabaddi_all_rounder']),
      need(deep ? 2 : 1),
      'all-rounders',
      'they raid and tackle',
    );
    check(
      corners >= Math.min(2, need(2)),
      'Corners covered',
      'Short of corner defenders for both sides of the mat',
    );
    check(
      covers >= Math.min(2, need(2)),
      'Covers in place',
      'Short of cover defenders to back up the corners',
    );
  } else if (sport === 'basketball') {
    const positions: [PlayerRole, string][] = [
      ['point_guard', 'point guard'],
      ['shooting_guard', 'shooting guard'],
      ['small_forward', 'small forward'],
      ['power_forward', 'power forward'],
      ['center', 'center'],
    ];
    for (const [role, name] of positions) {
      const have = has(squad, [role]);
      check(
        have >= (deep ? 2 : 1),
        `${have} ${name}${have === 1 ? '' : 's'}`,
        have === 0 ? `No ${name} yet` : `Only one ${name}: no one to rotate in`,
      );
    }
    check(
      squad.some((p) => (p.stats?.basketball?.ppg ?? 0) >= 22),
      'A go-to scorer',
      'No go-to scorer for the last shot',
    );
    check(
      squad.some((p) => (p.stats?.basketball?.rpg ?? 0) >= 10),
      'A rebounder on the glass',
      'No big rebounder: you will lose the boards',
    );
  } else {
    const styles: [PlayerRole, string][] = [
      ['powerhouse', 'powerhouse'],
      ['high_flyer', 'high-flyer'],
      ['technician', 'technician'],
      ['brawler', 'brawler'],
    ];
    for (const [role, name] of styles) {
      check(
        has(squad, [role]) > 0,
        `A ${name} on the card`,
        `No ${name}: a card needs every style`,
      );
    }
  }

  const left = room.squadMin - squadPlayers(squad).length;
  if (left > 0) {
    advice.unshift({
      tone: 'need',
      text: `${left} more ${left === 1 ? 'player' : 'players'} to reach the minimum of ${room.squadMin}`,
    });
  }
  return [...advice.filter((a) => a.tone === 'need'), ...advice.filter((a) => a.tone === 'good')];
}
