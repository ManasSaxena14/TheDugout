import { type AuctionReport } from '@thedugout/shared';
import { useQuery } from '@tanstack/react-query';
import { AuctionReview } from '../../components/results/AuctionReview';
import { Notice } from '../../components/ui/Notice';
import { Spinner } from '../../components/ui/Spinner';
import { api } from '../../lib/api';
import { auctionPath, useAuctionContext } from '../../lib/auctions';
import { useTitle } from '../../lib/useTitle';

// A grade, the good and the weak points for every team that took part, judged by the kind of
// auction it was: a mega builds a whole squad, a mini only tops one up
export function ReportCardsPage() {
  const { orgId, auction } = useAuctionContext();
  useTitle(`${auction.name} AI rating`);
  const path = auctionPath(orgId, auction.id);
  const report = useQuery({
    queryKey: ['report', orgId, auction.id],
    queryFn: async () => (await api<{ report: AuctionReport }>('GET', `${path}/report`)).report,
  });

  if (report.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Loading…
      </p>
    );
  }
  if (report.isError) return <Notice tone="danger">Could not load the ratings.</Notice>;
  if (report.data.totals.sold === 0) {
    return <Notice tone="info">Nobody was sold, so there is nothing to rate.</Notice>;
  }
  const teamsById = new Map(report.data.teams.map((team) => [team.id, team]));
  return <AuctionReview path={path} teamsById={teamsById} />;
}
