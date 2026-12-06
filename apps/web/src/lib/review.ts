import type { AuctionReview, TeamGrade } from '@thedugout/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

// The auction's review: a score out of 100 for every team, best first. Worked out once on the
// server and kept, so every page and every person sees the same numbers.
export function useReview(path: string, enabled = true) {
  return useQuery({
    queryKey: ['review', path],
    queryFn: async () => (await api<{ review: AuctionReview }>('GET', `${path}/review`)).review,
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });
}

// The grade's colour says how it went at a glance: jade for the A's, champagne for the B's,
// amber for the C's and crimson for a D
export const gradeTone = (grade: TeamGrade) =>
  grade.startsWith('A')
    ? 'text-flash'
    : grade.startsWith('B')
      ? 'text-ice'
      : grade.startsWith('C')
        ? 'text-flare'
        : 'text-paddle';
