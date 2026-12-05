import { useEffect, useState } from 'react';
import type { ReadinessReport } from '@leagueforge/shared';
import { fetchReadiness } from './fetchReadiness';

export const POLL_INTERVAL_MS = 10_000;
export const REQUEST_TIMEOUT_MS = 8000;

export type ReadinessState =
  { kind: 'loading' } | { kind: 'loaded'; report: ReadinessReport } | { kind: 'unreachable' };

export function useReadiness(): ReadinessState {
  const [state, setState] = useState<ReadinessState>({ kind: 'loading' });

  useEffect(() => {
    let stopped = false;
    let nextPoll: number | undefined;
    let controller = new AbortController();

    // The next request is scheduled only after this one settles, so requests never overlap
    const poll = async () => {
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let next: ReadinessState;
      try {
        next = { kind: 'loaded', report: await fetchReadiness(controller.signal) };
      } catch {
        next = { kind: 'unreachable' };
      }
      window.clearTimeout(timeout);
      if (stopped) return;
      setState(next);
      nextPoll = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);
    };

    void poll();
    return () => {
      stopped = true;
      controller.abort();
      window.clearTimeout(nextPoll);
    };
  }, []);

  return state;
}
