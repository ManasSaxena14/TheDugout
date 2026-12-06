import {
  applyScoringEvent,
  type CricketState,
  dismissalLabels,
  type Dismissal,
  effectiveMatchEvents,
  emptyScoreboard,
  guestName,
  isDoOrDie,
  isScoringEvent,
  type MatchDetail,
  type Scoreboard,
  type ScoringContext,
  type SquadMember,
} from '@thedugout/shared';
import { useMemo } from 'react';

// Sends one event; resolves true once the server has recorded it, false if it refused
export type RecordEvent = (type: string, payload: Record<string, unknown>) => Promise<boolean>;

export interface LiveScore {
  ctx: ScoringContext;
  board: Scoreboard | null;
  // A line of commentary for each event still in force, by its sequence number
  lines: Map<number, string>;
  // Events taken back by an undo
  undone: Set<number>;
  nameOf: (ref: string | null | undefined) => string;
  teamName: (franchiseId: string) => string;
  squad: (franchiseId: string) => SquadMember[];
  // Everyone named by hand so far in this match, in the order they first appeared
  guests: string[];
}

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

// Reads a match's events into a scoreboard and a commentary, the same way the server does
export function useLiveScore(
  detail: MatchDetail | undefined,
  teamNames: Map<string, string>,
): LiveScore | null {
  return useMemo(() => {
    if (!detail) return null;
    const homeId = detail.match.home.franchiseId ?? '';
    const awayId = detail.match.away.franchiseId ?? '';
    const ctx: ScoringContext = {
      homeId,
      awayId,
      overs: detail.length.overs ?? 20,
      squads: Object.fromEntries(
        Object.entries(detail.squads).map(([id, members]) => [id, members.map((m) => m.id)]),
      ),
    };
    const people = new Map(
      Object.values(detail.squads)
        .flat()
        .map((member) => [member.id, member.name]),
    );
    const nameOf = (ref: string | null | undefined) =>
      ref ? (people.get(ref) ?? guestName(ref) ?? 'Player') : 'Unknown';
    const teamName = (id: string) => teamNames.get(id) ?? 'Team';

    const kept = effectiveMatchEvents(detail.events);
    const keptSeqs = new Set(kept.map((event) => event.seq));
    const undone = new Set(
      detail.events
        .filter((event) => event.type !== 'undo' && !keptSeqs.has(event.seq))
        .map((event) => event.seq),
    );
    const board = emptyScoreboard(detail.sport, ctx);
    const lines = new Map<number, string>();
    if (board) {
      for (const event of kept) {
        if (!isScoringEvent(detail.sport, event.type)) continue;
        const line = describe(board, event.type, event.payload, nameOf, teamName);
        if (applyScoringEvent(board, event, ctx) === null) {
          lines.set(event.seq, line + after(board, teamName));
        }
      }
    }
    const guests = new Set<string>();
    for (const event of kept) {
      for (const value of Object.values(event.payload)) {
        const name = typeof value === 'string' ? guestName(value) : null;
        if (name) guests.add(name);
      }
    }
    return {
      ctx,
      board,
      lines,
      undone,
      guests: [...guests],
      nameOf,
      teamName,
      squad: (id: string) => detail.squads[id] ?? [],
    };
  }, [detail, teamNames]);
}

// What an event says, written before it is applied, so it can name who was on strike
function describe(
  board: Scoreboard,
  type: string,
  p: Record<string, unknown>,
  nameOf: (ref: string | null | undefined) => string,
  teamName: (id: string) => string,
): string {
  const ref = (value: unknown) => (typeof value === 'string' ? value : null);
  if (board.sport === 'cricket') {
    const innings = board.state.innings.at(-1);
    if (type === 'innings_start') {
      return `${teamName(String(p.battingId))} begin their innings: ${nameOf(ref(p.strikerId))} and ${nameOf(ref(p.nonStrikerId))} open, ${nameOf(ref(p.bowlerId))} to bowl`;
    }
    if (type === 'new_batter') return `${nameOf(ref(p.playerId))} comes to the crease`;
    if (type === 'new_bowler') return `${nameOf(ref(p.playerId))} to bowl`;
    if (type === 'end_innings') return `Innings closed by the scorer`;
    if (!innings) return 'Ball';
    const over = `${Math.floor(innings.balls / 6)}.${(innings.balls % 6) + 1}`;
    const runs = Number(p.runs);
    const extra = p.extra as string | undefined | null;
    const wicket = p.wicket as { kind: Dismissal; outId?: string } | undefined | null;
    const who = `${over} ${nameOf(innings.bowlerId)} to ${nameOf(innings.strikerId)}`;
    const parts: string[] = [];
    if (extra === 'wide') parts.push(runs === 0 ? 'wide' : `${runs + 1} wides`);
    else if (extra === 'no_ball')
      parts.push(runs === 0 ? 'no-ball' : `no-ball, ${plural(runs, 'run')} off the bat`);
    else if (extra === 'bye') parts.push(plural(runs, 'bye'));
    else if (extra === 'leg_bye') parts.push(plural(runs, 'leg bye'));
    else
      parts.push(
        runs === 4 ? 'FOUR' : runs === 6 ? 'SIX' : runs === 0 ? 'no run' : plural(runs, 'run'),
      );
    // A wicket off a dot ball is just the wicket
    if (wicket && runs === 0 && !extra) parts.pop();
    if (wicket) {
      const out = wicket.outId ?? innings.strikerId;
      parts.push(`OUT! ${nameOf(out)} ${dismissalLabels[wicket.kind].toLowerCase()}`);
    }
    return `${who}, ${parts.join(', ')}`;
  }
  if (board.sport === 'kabaddi') {
    if (type === 'half_time') return 'Half time';
    const team = teamName(String(p.teamId));
    if (type === 'kabaddi_all_out') return `All out! 2 points to ${team}`;
    if (type === 'kabaddi_technical') return `Technical point to ${team}`;
    const raider = ref(p.raiderId);
    const doOrDie = isDoOrDie(board.state, String(p.teamId));
    const head = `${doOrDie ? 'Do-or-die raid' : 'Raid'} by ${raider ? nameOf(raider) : team}`;
    const touch = Number(p.touch);
    const bits: string[] = [];
    if (touch > 0) bits.push(plural(touch, 'touch point'));
    if (p.bonus === true) bits.push('bonus');
    if (p.tackled === true) bits.push(p.superTackle === true ? 'super tackle!' : 'tackled');
    if (bits.length === 0) bits.push(doOrDie ? 'raider out, a point to the defence' : 'empty raid');
    return `${head}: ${bits.join(', ')}`;
  }
  if (type === 'half_time') return 'Half time';
  const minute = typeof p.minute === 'number' ? ` ${p.minute}′` : '';
  const team = teamName(String(p.teamId));
  if (type === 'goal') {
    const scorer = ref(p.playerId);
    const how = p.ownGoal === true ? ' (own goal)' : p.penalty === true ? ' (penalty)' : '';
    return `GOAL!${minute} ${team}${scorer ? `: ${nameOf(scorer)}` : ''}${how}`;
  }
  const booked = board.state.cards.some(
    (card) => card.playerId === p.playerId && card.color === 'yellow',
  );
  const card = p.color === 'red' ? 'Red card' : booked ? 'Second yellow, sent off' : 'Yellow card';
  return `${card}${minute}: ${nameOf(ref(p.playerId))} (${team})`;
}

// What the event led to, added to its line: an innings ending, the score at half time
function after(board: Scoreboard, teamName: (id: string) => string): string {
  if (board.sport === 'cricket') return inningsOver(board.state, teamName);
  return '';
}

function inningsOver(state: CricketState, teamName: (id: string) => string): string {
  const innings = state.innings.at(-1);
  if (!innings?.closed || innings.closed === 'declared') return '';
  const balls = innings.balls;
  const score = `${innings.runs}/${innings.wickets} (${Math.floor(balls / 6)}.${balls % 6})`;
  return ` · ${teamName(innings.battingId)} ${innings.closed === 'target' ? 'reach the target' : 'innings over'}: ${score}`;
}
