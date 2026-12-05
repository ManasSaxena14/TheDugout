import type { MatchResult, MatchStatus } from '@leagueforge/shared';

export interface RecordedEvent {
  seq: number;
  type: string;
  payload: Record<string, unknown>;
}

// The events still in force once every undo has taken back the latest event before it. Undo
// is itself an event, so the record never loses what happened, only what counts.
export function effectiveEvents<T extends RecordedEvent>(events: readonly T[]): T[] {
  const kept: T[] = [];
  for (const event of [...events].sort((a, b) => a.seq - b.seq)) {
    if (event.type === 'undo') kept.pop();
    else kept.push(event);
  }
  return kept;
}

export interface MatchLifecycle {
  status: MatchStatus;
  result: MatchResult | null;
}

// Where a match stands, read from its events: not started, under way, finished or abandoned.
// Each sport's own events (balls, raids, goals) sit between the start and the end and do not
// change this.
export function lifecycleOf(events: readonly RecordedEvent[]): MatchLifecycle {
  let state: MatchLifecycle = { status: 'scheduled', result: null };
  for (const event of effectiveEvents(events)) {
    if (event.type === 'match_started') state = { status: 'live', result: null };
    if (event.type === 'match_ended') {
      state = { status: 'completed', result: event.payload as unknown as MatchResult };
    }
    if (event.type === 'match_abandoned') {
      state = {
        status: 'abandoned',
        result: { winnerId: null, outcome: 'no_result', summary: 'No result' },
      };
    }
  }
  return state;
}

// What may come next. Undo is refused when there is nothing left to take back.
export function checkNext(
  events: readonly RecordedEvent[],
  type: string,
): { ok: true } | { ok: false; message: string } {
  const { status } = lifecycleOf(events);
  if (type === 'undo') {
    return effectiveEvents(events).length > 0
      ? { ok: true }
      : { ok: false, message: 'There is nothing to undo' };
  }
  if (type === 'match_started') {
    return status === 'scheduled'
      ? { ok: true }
      : { ok: false, message: 'The match has already started' };
  }
  if (status === 'completed' || status === 'abandoned') {
    return { ok: false, message: 'The match is over. Undo the result to change it.' };
  }
  if (status === 'scheduled' && type !== 'match_abandoned') {
    return { ok: false, message: 'Start the match first' };
  }
  return { ok: true };
}
