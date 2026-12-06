// How much The Dugout is used, month by month, as counts across all leagues. Nothing in it names
// a league, a team or a person.
export interface UsageMonth {
  // The month, as YYYY-MM
  month: string;
  auctionsRun: number;
  matchesPlayed: number;
  // Leagues that ran an auction or played a match that month
  leaguesActive: number;
  // Of those, the leagues that had also been active in an earlier month
  leaguesReturning: number;
}

export interface UsageReport {
  // The last twelve months, oldest first, including months with nothing in them
  months: UsageMonth[];
  totals: {
    auctionsRun: number;
    matchesPlayed: number;
    leagues: number;
    // Leagues active in more than one month
    leaguesReturned: number;
  };
  // Counting started with this month; earlier activity is not in the figures
  since: string | null;
}
