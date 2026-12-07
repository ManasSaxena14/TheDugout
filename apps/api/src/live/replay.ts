import type { LiveEventType } from '@thedugout/shared';

// Everything about an auction that an event can change. This is a pure function of the event log,
// so the same events always give the same state: it is how a room is rebuilt after a crash and how
// the live state is checked against the permanent record.
export interface ReplayTeam {
  purse: number;
  squad: number;
  overseas: number;
  coaches: number;
}

export interface ReplayResult {
  type: 'sold' | 'unsold';
  playerId: string;
  franchiseId: string | null;
  price: number | null;
  seq: number;
  overseas: boolean;
  coach: boolean;
  lot: number;
}

export interface ReplayState {
  seq: number;
  phase: 'idle' | 'bidding' | 'paused' | 'ended';
  lot: {
    playerId: string;
    lot: number;
    price: number;
    leaderId: string | null;
    // Sealed format: each team's latest hidden bid for this lot
    sealed: Record<string, { amount: number; seq: number }>;
  } | null;
  lastResult: ReplayResult | null;
  teams: Record<string, ReplayTeam>;
}

export interface ReplayEvent {
  seq: number;
  type: LiveEventType;
  payload: Record<string, unknown>;
}

export const initialState = (teamIds: string[], purse: number): ReplayState => ({
  seq: 0,
  phase: 'idle',
  lot: null,
  lastResult: null,
  teams: Object.fromEntries(
    teamIds.map((id) => [id, { purse, squad: 0, overseas: 0, coaches: 0 }]),
  ),
});

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const number = (value: unknown) => Number(value ?? 0);
const flag = (value: unknown) => value === true || value === '1' || value === 1;

export function applyEvent(state: ReplayState, event: ReplayEvent): ReplayState {
  const next: ReplayState = structuredClone(state);
  const p = event.payload;
  next.seq = event.seq;

  switch (event.type) {
    case 'open':
      next.phase = 'bidding';
      next.lot = {
        playerId: text(p.player),
        lot: number(p.lot),
        price: number(p.base),
        leaderId: null,
        sealed: {},
      };
      break;
    case 'bid':
      if (next.lot) {
        next.lot.price = number(p.amount);
        next.lot.leaderId = text(p.team);
      }
      break;
    case 'seal':
      if (next.lot) next.lot.sealed[text(p.team)] = { amount: number(p.amount), seq: event.seq };
      break;
    case 'pause':
      next.phase = 'paused';
      break;
    case 'resume':
      next.phase = 'bidding';
      break;
    case 'sold':
    case 'unsold': {
      const sold = event.type === 'sold';
      const team = text(p.team);
      const amount = number(p.amount);
      if (sold && next.teams[team]) {
        next.teams[team].purse -= amount;
        if (flag(p.coach)) next.teams[team].coaches += 1;
        else {
          next.teams[team].squad += 1;
          if (flag(p.overseas)) next.teams[team].overseas += 1;
        }
      }
      next.lastResult = {
        type: event.type,
        playerId: text(p.player),
        franchiseId: sold ? team : null,
        price: sold ? amount : null,
        seq: event.seq,
        overseas: flag(p.overseas),
        coach: flag(p.coach),
        lot: next.lot?.lot ?? 0,
      };
      next.lot = null;
      next.phase = 'idle';
      break;
    }
    case 'undo': {
      const team = text(p.team);
      if (team && next.teams[team]) {
        next.teams[team].purse += number(p.amount);
        if (flag(p.coach)) next.teams[team].coaches -= 1;
        else {
          next.teams[team].squad -= 1;
          if (flag(p.overseas)) next.teams[team].overseas -= 1;
        }
      }
      next.lastResult = null;
      next.phase = 'idle';
      break;
    }
    case 'end':
      next.phase = 'ended';
      break;
  }
  return next;
}

export function replay(start: ReplayState, events: ReplayEvent[]): ReplayState {
  return events.reduce(applyEvent, start);
}
