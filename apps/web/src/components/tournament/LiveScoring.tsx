import type { MatchEvent, TournamentTeam } from '@thedugout/shared';
import type { LiveScore, RecordEvent } from '../../lib/live-scoring';
import { CricketBoard, CricketPad } from './CricketLive';
import { FootballBoard, FootballPad } from './FootballLive';
import { KabaddiBoard, KabaddiPad } from './KabaddiLive';

// The scoreboard for the match's sport
export function LiveBoard({
  live,
  teams,
}: {
  live: LiveScore;
  teams: Map<string, TournamentTeam>;
}) {
  const board = live.board;
  if (!board) return null;
  if (board.sport === 'cricket')
    return <CricketBoard state={board.state} live={live} teams={teams} />;
  if (board.sport === 'kabaddi')
    return <KabaddiBoard state={board.state} live={live} teams={teams} />;
  return <FootballBoard state={board.state} live={live} teams={teams} />;
}

// The host's pad for the match's sport
export function ScoringPad({
  live,
  events,
  busy,
  onRecord,
}: {
  live: LiveScore;
  events: MatchEvent[];
  busy: boolean;
  onRecord: RecordEvent;
}) {
  const board = live.board;
  if (!board) return null;
  if (board.sport === 'cricket') {
    return <CricketPad state={board.state} live={live} busy={busy} onRecord={onRecord} />;
  }
  if (board.sport === 'kabaddi') {
    return <KabaddiPad state={board.state} live={live} busy={busy} onRecord={onRecord} />;
  }
  return (
    <FootballPad state={board.state} live={live} events={events} busy={busy} onRecord={onRecord} />
  );
}
