import type { Sport } from './auctions.js';
import type { MatchScore } from './tournaments.js';

// Live scoring, one event at a time. Every screen replays the same events through the same rules,
// so the scorer, the viewers and the server always agree on the score. The server also runs each
// new event through these rules before it is written, so nothing impossible is ever recorded.

export interface ScoringEvent {
  seq?: number;
  type: string;
  payload: Record<string, unknown>;
}

// Who is playing: the two teams, the overs a side in cricket, and each team's squad
export interface ScoringContext {
  homeId: string;
  awayId: string;
  overs: number;
  squads: Record<string, readonly string[]>;
}

// A player is a squad player's id, or a name the scorer typed for someone outside the squad
const GUEST = 'guest:';
export const guestRef = (name: string) => `${GUEST}${name.trim().replace(/\s+/g, ' ')}`;
export const guestName = (ref: string) => (ref.startsWith(GUEST) ? ref.slice(GUEST.length) : null);

const validRef = (ctx: ScoringContext, teamId: string, ref: unknown): ref is string =>
  typeof ref === 'string' &&
  ((ctx.squads[teamId] ?? []).includes(ref) ||
    (ref.startsWith(GUEST) && ref.length > GUEST.length + 1 && ref.length <= GUEST.length + 40));

const int = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

const otherTeam = (ctx: ScoringContext, teamId: string) =>
  teamId === ctx.homeId ? ctx.awayId : ctx.homeId;

const isTeam = (ctx: ScoringContext, teamId: unknown): teamId is string =>
  teamId === ctx.homeId || teamId === ctx.awayId;

// The events still in force once every undo has taken back the latest event before it
export function effectiveMatchEvents<T extends { seq: number; type: string }>(
  events: readonly T[],
): T[] {
  const kept: T[] = [];
  for (const event of [...events].sort((a, b) => a.seq - b.seq)) {
    if (event.type === 'undo') kept.pop();
    else kept.push(event);
  }
  return kept;
}

// --- cricket ----------------------------------------------------------------------------------

export const dismissals = ['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket'] as const;
export type Dismissal = (typeof dismissals)[number];
export const dismissalLabels: Record<Dismissal, string> = {
  bowled: 'Bowled',
  caught: 'Caught',
  lbw: 'LBW',
  run_out: 'Run out',
  stumped: 'Stumped',
  hit_wicket: 'Hit wicket',
};
// Run outs are not the bowler's
const bowlersWicket = (kind: Dismissal) => kind !== 'run_out';

export const cricketExtras = ['wide', 'no_ball', 'bye', 'leg_bye'] as const;
export type CricketExtra = (typeof cricketExtras)[number];

export interface BatterCard {
  id: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: { kind: Dismissal; bowlerId: string | null } | null;
}

export interface BowlerCard {
  id: string;
  balls: number;
  runs: number;
  wickets: number;
  maidens: number;
}

// One delivery as the over strip shows it: "4", "W", "1wd", "•"
export interface BallMark {
  label: string;
  wicket: boolean;
  boundary: boolean;
}

export interface Innings {
  battingId: string;
  bowlingId: string;
  runs: number;
  wickets: number;
  // Legal deliveries
  balls: number;
  extras: { wide: number; noBall: number; bye: number; legBye: number };
  batters: BatterCard[];
  bowlers: BowlerCard[];
  strikerId: string | null;
  nonStrikerId: string | null;
  bowlerId: string | null;
  lastBowlerId: string | null;
  thisOver: BallMark[];
  overConceded: number;
  fallOfWickets: { wicket: number; runs: number; balls: number; playerId: string }[];
  closed: 'all_out' | 'overs' | 'target' | 'declared' | null;
}

export interface CricketState {
  innings: Innings[];
  // What the side batting second needs, once the first innings is over
  target: number | null;
  overs: number;
  // Most overs one bowler may bowl: a fifth of the innings, as in T20s and ODIs
  maxBowlerOvers: number;
}

// What the scorer has to do next
export type CricketNext = 'innings' | 'batter' | 'bowler' | 'ball' | 'over';

export function cricketNext(state: CricketState): CricketNext {
  const current = state.innings.at(-1);
  if (!current || current.closed) return state.innings.length >= 2 ? 'over' : 'innings';
  if (current.strikerId === null || current.nonStrikerId === null) return 'batter';
  if (current.bowlerId === null) return 'bowler';
  return 'ball';
}

const freshCricket = (ctx: ScoringContext): CricketState => ({
  innings: [],
  target: null,
  overs: ctx.overs,
  maxBowlerOvers: Math.max(1, Math.ceil(ctx.overs / 5)),
});

function applyCricket(
  state: CricketState,
  event: ScoringEvent,
  ctx: ScoringContext,
): string | null {
  const p = event.payload;
  const current = state.innings.at(-1);
  const open = current && !current.closed ? current : null;

  if (event.type === 'innings_start') {
    if (open) return 'This innings is still going';
    if (state.innings.length >= 2) return 'Both innings have been played';
    if (!isTeam(ctx, p.battingId)) return 'Pick the batting team';
    const first = state.innings[0];
    if (first && p.battingId === first.battingId) return 'The other team bats second';
    const bowlingId = otherTeam(ctx, p.battingId);
    if (!validRef(ctx, p.battingId, p.strikerId) || !validRef(ctx, p.battingId, p.nonStrikerId)) {
      return 'Pick the two opening batters';
    }
    if (p.strikerId === p.nonStrikerId) return 'The openers must be two different players';
    if (!validRef(ctx, bowlingId, p.bowlerId)) return 'Pick the opening bowler';
    state.innings.push({
      battingId: p.battingId,
      bowlingId,
      runs: 0,
      wickets: 0,
      balls: 0,
      extras: { wide: 0, noBall: 0, bye: 0, legBye: 0 },
      batters: [p.strikerId, p.nonStrikerId].map((id) => ({
        id,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: null,
      })),
      bowlers: [{ id: p.bowlerId, balls: 0, runs: 0, wickets: 0, maidens: 0 }],
      strikerId: p.strikerId,
      nonStrikerId: p.nonStrikerId,
      bowlerId: p.bowlerId,
      lastBowlerId: null,
      thisOver: [],
      overConceded: 0,
      fallOfWickets: [],
      closed: null,
    });
    return null;
  }

  if (!open) return 'Start an innings first';

  if (event.type === 'new_batter') {
    if (open.strikerId !== null && open.nonStrikerId !== null) return 'Both batters are in';
    if (!validRef(ctx, open.battingId, p.playerId)) return 'Pick the next batter';
    if (open.batters.some((batter) => batter.id === p.playerId)) return 'That batter has batted';
    open.batters.push({ id: p.playerId, runs: 0, balls: 0, fours: 0, sixes: 0, out: null });
    if (open.strikerId === null) open.strikerId = p.playerId;
    else open.nonStrikerId = p.playerId;
    return null;
  }

  if (event.type === 'new_bowler') {
    if (open.bowlerId !== null) return 'The over is under way';
    if (!validRef(ctx, open.bowlingId, p.playerId)) return 'Pick the bowler';
    if (p.playerId === open.lastBowlerId) return 'A bowler cannot bowl two overs in a row';
    const card = open.bowlers.find((bowler) => bowler.id === p.playerId);
    if (card && card.balls >= state.maxBowlerOvers * 6) {
      return `A bowler can bowl at most ${state.maxBowlerOvers} overs`;
    }
    if (!card) open.bowlers.push({ id: p.playerId, balls: 0, runs: 0, wickets: 0, maidens: 0 });
    open.bowlerId = p.playerId;
    return null;
  }

  if (event.type === 'end_innings') {
    open.closed = 'declared';
    open.bowlerId = null;
    if (state.innings.length === 1) state.target = open.runs + 1;
    return null;
  }

  if (event.type !== 'ball') return `${event.type} is not a cricket event`;
  if (open.strikerId === null || open.nonStrikerId === null) return 'Send in the next batter';
  if (open.bowlerId === null) return 'Pick the bowler for this over';
  if (!int(p.runs, 0, 7)) return 'Runs go from 0 to 7';
  if (
    p.extra !== undefined &&
    p.extra !== null &&
    !(cricketExtras as readonly unknown[]).includes(p.extra)
  ) {
    return 'That is not an extra';
  }
  const extra = (p.extra ?? null) as CricketExtra | null;
  const wicket = p.wicket as { kind?: unknown; outId?: unknown } | undefined | null;
  let kind: Dismissal | null = null;
  let outId: string | null = null;
  if (wicket) {
    if (!(dismissals as readonly unknown[]).includes(wicket.kind))
      return 'Say how the batter is out';
    kind = wicket.kind as Dismissal;
    outId = typeof wicket.outId === 'string' ? wicket.outId : open.strikerId;
    if (outId !== open.strikerId && outId !== open.nonStrikerId) {
      return 'Only a batter at the crease can be out';
    }
    if (kind !== 'run_out' && outId !== open.strikerId)
      return 'Only a run out can dismiss the non-striker';
    if (extra === 'wide' && kind !== 'stumped' && kind !== 'run_out' && kind !== 'hit_wicket') {
      return 'Off a wide a batter can only be stumped, run out or out hit wicket';
    }
    if (extra === 'no_ball' && kind !== 'run_out')
      return 'Off a no-ball a batter can only be run out';
  }

  const runs = p.runs;
  const legal = extra !== 'wide' && extra !== 'no_ball';
  const penalty = legal ? 0 : 1;
  const striker = open.batters.find((batter) => batter.id === open.strikerId)!;
  const bowler = open.bowlers.find((card) => card.id === open.bowlerId)!;
  const offBat = extra === null || extra === 'no_ball';
  const conceded = extra === 'bye' || extra === 'leg_bye' ? 0 : runs + penalty;

  open.runs += runs + penalty;
  if (extra !== 'wide') striker.balls += 1;
  if (offBat) {
    striker.runs += runs;
    if (runs === 4) striker.fours += 1;
    if (runs === 6) striker.sixes += 1;
  }
  if (extra === 'wide') open.extras.wide += 1 + runs;
  if (extra === 'no_ball') open.extras.noBall += 1;
  if (extra === 'bye') open.extras.bye += runs;
  if (extra === 'leg_bye') open.extras.legBye += runs;
  bowler.runs += conceded;
  open.overConceded += conceded;
  if (legal) {
    bowler.balls += 1;
    open.balls += 1;
  }
  const short = { wide: 'wd', no_ball: 'nb', bye: 'b', leg_bye: 'lb' } as const;
  open.thisOver.push({
    label: kind
      ? 'W'
      : extra
        ? `${extra === 'wide' || extra === 'no_ball' ? runs + 1 : runs}${short[extra]}`
        : runs === 0
          ? '•'
          : String(runs),
    wicket: kind !== null,
    boundary: offBat && (runs === 4 || runs === 6),
  });
  if (runs % 2 === 1) [open.strikerId, open.nonStrikerId] = [open.nonStrikerId, open.strikerId];

  if (kind && outId) {
    open.wickets += 1;
    const out = open.batters.find((batter) => batter.id === outId)!;
    out.out = { kind, bowlerId: bowlersWicket(kind) ? bowler.id : null };
    if (bowlersWicket(kind)) bowler.wickets += 1;
    open.fallOfWickets.push({
      wicket: open.wickets,
      runs: open.runs,
      balls: open.balls,
      playerId: outId,
    });
    if (open.strikerId === outId) open.strikerId = null;
    else open.nonStrikerId = null;
  }

  if (legal && open.balls % 6 === 0) {
    if (open.overConceded === 0) bowler.maidens += 1;
    [open.strikerId, open.nonStrikerId] = [open.nonStrikerId, open.strikerId];
    open.lastBowlerId = bowler.id;
    open.bowlerId = null;
    open.thisOver = [];
    open.overConceded = 0;
  }

  const allOut = open.wickets >= 10;
  // Reaching the target wins, even off the last ball or with the last wicket
  if (state.target !== null && open.runs >= state.target) open.closed = 'target';
  else if (allOut) open.closed = 'all_out';
  else if (open.balls >= state.overs * 6) open.closed = 'overs';
  if (open.closed) {
    open.bowlerId = null;
    if (state.innings.length === 1) state.target = open.runs + 1;
  }
  return null;
}

// --- kabaddi ----------------------------------------------------------------------------------

export interface KabaddiRaid {
  teamId: string;
  raiderId: string | null;
  touch: number;
  bonus: boolean;
  tackled: boolean;
  superTackle: boolean;
  doOrDie: boolean;
}

export interface KabaddiState {
  score: Record<string, number>;
  // Where each team's points came from
  breakdown: Record<string, { raid: number; tackle: number; allOut: number; extra: number }>;
  raids: KabaddiRaid[];
  // Raids alternate; null before the first
  nextRaiding: string | null;
  // Empty raids in a row; the third is do-or-die
  emptyRaids: Record<string, number>;
  half: 1 | 2;
  raiderPoints: Record<string, number>;
}

const freshKabaddi = (ctx: ScoringContext): KabaddiState => ({
  score: { [ctx.homeId]: 0, [ctx.awayId]: 0 },
  breakdown: {
    [ctx.homeId]: { raid: 0, tackle: 0, allOut: 0, extra: 0 },
    [ctx.awayId]: { raid: 0, tackle: 0, allOut: 0, extra: 0 },
  },
  raids: [],
  nextRaiding: null,
  emptyRaids: { [ctx.homeId]: 0, [ctx.awayId]: 0 },
  half: 1,
  raiderPoints: {},
});

export const isDoOrDie = (state: KabaddiState, teamId: string) =>
  (state.emptyRaids[teamId] ?? 0) >= 2;

function applyKabaddi(
  state: KabaddiState,
  event: ScoringEvent,
  ctx: ScoringContext,
): string | null {
  const p = event.payload;
  if (event.type === 'half_time') {
    if (state.half === 2) return 'It is already the second half';
    state.half = 2;
    return null;
  }
  if (!isTeam(ctx, p.teamId)) return 'Pick a team';
  const team = p.teamId;
  const other = otherTeam(ctx, team);
  if (event.type === 'kabaddi_all_out') {
    state.score[team]! += 2;
    state.breakdown[team]!.allOut += 2;
    return null;
  }
  if (event.type === 'kabaddi_technical') {
    state.score[team]! += 1;
    state.breakdown[team]!.extra += 1;
    return null;
  }
  if (event.type !== 'kabaddi_raid') return `${event.type} is not a kabaddi event`;
  if (state.nextRaiding !== null && team !== state.nextRaiding) {
    return 'Raids alternate: it is the other team’s raid';
  }
  if (!int(p.touch, 0, 7)) return 'Touch points go from 0 to 7';
  const bonus = p.bonus === true;
  const tackled = p.tackled === true;
  const superTackle = p.superTackle === true;
  if (superTackle && !tackled) return 'A super tackle is a tackle';
  if (tackled && p.touch > 0) return 'A raider who is tackled scores no touch points';
  const raiderId = p.raiderId === undefined || p.raiderId === null ? null : p.raiderId;
  if (raiderId !== null && !validRef(ctx, team, raiderId)) return 'The raider is not in this team';

  const doOrDie = isDoOrDie(state, team);
  const empty = p.touch === 0 && !bonus && !tackled;
  const raidPoints = p.touch + (bonus ? 1 : 0);
  const tacklePoints = tackled ? (superTackle ? 2 : 1) : doOrDie && empty ? 1 : 0;
  state.score[team]! += raidPoints;
  state.breakdown[team]!.raid += raidPoints;
  state.score[other]! += tacklePoints;
  state.breakdown[other]!.tackle += tacklePoints;
  if (raiderId) state.raiderPoints[raiderId] = (state.raiderPoints[raiderId] ?? 0) + raidPoints;
  // A raider out on a do-or-die raid resets the count, as does any raid that is not empty
  state.emptyRaids[team] = empty && !doOrDie ? (state.emptyRaids[team] ?? 0) + 1 : 0;
  state.raids.push({
    teamId: team,
    raiderId,
    touch: p.touch,
    bonus,
    tackled,
    superTackle,
    doOrDie,
  });
  state.nextRaiding = other;
  return null;
}

// --- football ---------------------------------------------------------------------------------

export interface FootballGoal {
  teamId: string;
  playerId: string | null;
  minute: number | null;
  ownGoal: boolean;
  penalty: boolean;
}

export interface FootballCard {
  teamId: string;
  playerId: string;
  minute: number | null;
  color: 'yellow' | 'red' | 'second_yellow';
}

export interface FootballState {
  score: Record<string, number>;
  goals: FootballGoal[];
  cards: FootballCard[];
  half: 1 | 2;
}

const freshFootball = (ctx: ScoringContext): FootballState => ({
  score: { [ctx.homeId]: 0, [ctx.awayId]: 0 },
  goals: [],
  cards: [],
  half: 1,
});

const minuteOf = (value: unknown): number | null | string =>
  value === undefined || value === null
    ? null
    : int(value, 1, 130)
      ? value
      : 'Minutes go from 1 to 130';

function applyFootball(
  state: FootballState,
  event: ScoringEvent,
  ctx: ScoringContext,
): string | null {
  const p = event.payload;
  if (event.type === 'half_time') {
    if (state.half === 2) return 'It is already the second half';
    state.half = 2;
    return null;
  }
  if (!isTeam(ctx, p.teamId)) return 'Pick a team';
  const team = p.teamId;
  const minute = minuteOf(p.minute);
  if (typeof minute === 'string') return minute;
  const sentOff = (playerId: string) =>
    state.cards.some((card) => card.playerId === playerId && card.color !== 'yellow');

  if (event.type === 'goal') {
    const ownGoal = p.ownGoal === true;
    const penalty = p.penalty === true;
    if (ownGoal && penalty) return 'A penalty is not an own goal';
    const playerId = p.playerId === undefined || p.playerId === null ? null : p.playerId;
    // An own goal is scored by a player of the other side
    const from = ownGoal ? otherTeam(ctx, team) : team;
    if (playerId !== null && !validRef(ctx, from, playerId))
      return 'The scorer is not in that team';
    if (playerId !== null && sentOff(playerId)) return 'That player has been sent off';
    state.score[team]! += 1;
    state.goals.push({ teamId: team, playerId, minute, ownGoal, penalty });
    return null;
  }
  if (event.type === 'card') {
    if (p.color !== 'yellow' && p.color !== 'red') return 'A card is yellow or red';
    if (!validRef(ctx, team, p.playerId)) return 'Pick the player';
    const playerId = p.playerId;
    if (sentOff(playerId)) return 'That player has already been sent off';
    const booked = state.cards.some(
      (card) => card.playerId === playerId && card.color === 'yellow',
    );
    state.cards.push({
      teamId: team,
      playerId,
      minute,
      color: p.color === 'yellow' && booked ? 'second_yellow' : p.color,
    });
    return null;
  }
  return `${event.type} is not a football event`;
}

// --- shared -----------------------------------------------------------------------------------

export const scoringEventsBySport: Record<Sport, readonly string[]> = {
  cricket: ['innings_start', 'ball', 'new_batter', 'new_bowler', 'end_innings'],
  kabaddi: ['kabaddi_raid', 'kabaddi_all_out', 'kabaddi_technical', 'half_time'],
  football: ['goal', 'card', 'half_time'],
  basketball: [],
  wrestling: [],
};

export type Scoreboard =
  | { sport: 'cricket'; state: CricketState; events: number }
  | { sport: 'kabaddi'; state: KabaddiState; events: number }
  | { sport: 'football'; state: FootballState; events: number };

export const isScoringEvent = (sport: Sport, type: string) =>
  scoringEventsBySport[sport].includes(type);

// An empty scoreboard for the sport, or null for sports scored only at the end
export function emptyScoreboard(sport: Sport, ctx: ScoringContext): Scoreboard | null {
  if (sport === 'cricket') return { sport, state: freshCricket(ctx), events: 0 };
  if (sport === 'kabaddi') return { sport, state: freshKabaddi(ctx), events: 0 };
  if (sport === 'football') return { sport, state: freshFootball(ctx), events: 0 };
  return null;
}

// Applies one event in place; returns what was wrong with it instead, leaving the board as it was
// only when the event is refused before anything changes (every check runs before any change)
export function applyScoringEvent(
  board: Scoreboard,
  event: ScoringEvent,
  ctx: ScoringContext,
): string | null {
  const problem =
    board.sport === 'cricket'
      ? applyCricket(board.state, event, ctx)
      : board.sport === 'kabaddi'
        ? applyKabaddi(board.state, event, ctx)
        : applyFootball(board.state, event, ctx);
  if (problem === null) board.events += 1;
  return problem;
}

// The score as it stands after the given events, which must already be the effective ones (undo
// applied). Events that do not belong to the sport, like the start and end, are passed over.
export function replayScore(
  sport: Sport,
  events: readonly ScoringEvent[],
  ctx: ScoringContext,
): Scoreboard | null {
  const board = emptyScoreboard(sport, ctx);
  if (!board) return null;
  for (const event of events) {
    if (isScoringEvent(sport, event.type)) applyScoringEvent(board, event, ctx);
  }
  return board;
}

// What is wrong with the next event, or null if it can be recorded
export function checkScoringEvent(
  sport: Sport,
  history: readonly ScoringEvent[],
  event: ScoringEvent,
  ctx: ScoringContext,
): string | null {
  if (!isScoringEvent(sport, event.type)) return `${event.type} is not an event this match knows`;
  const board = replayScore(sport, history, ctx)!;
  return applyScoringEvent(board, event, ctx);
}

// The score so far, in the shape a result carries; null until something has been scored
export function scoreSoFar(board: Scoreboard | null, ctx: ScoringContext): MatchScore | null {
  if (!board || board.events === 0) return null;
  if (board.sport !== 'cricket') {
    return {
      home: { total: board.state.score[ctx.homeId] ?? 0 },
      away: { total: board.state.score[ctx.awayId] ?? 0 },
    };
  }
  const { innings } = board.state;
  const of = (teamId: string) => {
    const played = innings.find((entry) => entry.battingId === teamId);
    return played
      ? { total: played.runs, wickets: played.wickets, balls: played.balls }
      : { total: 0, wickets: 0, balls: 0 };
  };
  return { home: of(ctx.homeId), away: of(ctx.awayId), firstId: innings[0]?.battingId };
}

// Runs an over and balls as cricket writes them, e.g. 16.2
export const oversText = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

export const runRate = (runs: number, balls: number) => (balls === 0 ? 0 : (runs * 6) / balls);
