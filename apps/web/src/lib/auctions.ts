import { type AuctionStatus, can } from '@thedugout/shared';
import { useCurrentUser } from './auth';
import { useOrganizations } from './organizations';
import type {
  AuctionDetail,
  AuctionPreset,
  AuctionSummary,
  MemberSummary,
  PlayerPage,
  PlayerRole,
  PresetCatalogue,
} from '@thedugout/shared';
import { type QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router';
import { api } from './api';
import { keys } from './query';

export const auctionPath = (orgId: string, auctionId = '') =>
  `/api/orgs/${orgId}/auctions${auctionId ? `/${auctionId}` : ''}`;

export const useAuctions = (orgId: string) =>
  useQuery({
    queryKey: keys.auctions(orgId),
    queryFn: async () =>
      (await api<{ auctions: AuctionSummary[] }>('GET', auctionPath(orgId))).auctions,
  });

const isRunning = (status?: AuctionStatus) => status === 'live' || status === 'paused';

// Until the auction ends, nobody running it or bidding in it is offered a way out, paused or not
export function useHeldInAuction(orgId: string, auctionId: string): boolean {
  const auction = useAuction(orgId, auctionId).data;
  const organization = useOrganizations().data?.find((item) => item.id === orgId);
  const user = useCurrentUser().data;
  if (!auction || auction.kind === 'tournament' || !isRunning(auction.status)) return false;
  const runs = Boolean(organization && can(organization.role, 'auctions:run'));
  return runs || auction.franchises.some((team) => team.owner?.userId === user?.id);
}

export const useAuction = (orgId: string, auctionId: string) =>
  useQuery({
    queryKey: keys.auction(orgId, auctionId),
    enabled: Boolean(auctionId),
    retry: false,
    // Whoever is held in a running auction has to be let out soon after it ends
    refetchInterval: (query) => (isRunning(query.state.data?.status) ? 5000 : false),
    queryFn: async () =>
      (await api<{ auction: AuctionDetail }>('GET', auctionPath(orgId, auctionId))).auction,
  });

export const usePresets = (orgId: string, enabled: boolean) =>
  useQuery({
    queryKey: keys.presets(orgId),
    enabled,
    staleTime: Infinity,
    queryFn: async () =>
      (await api<{ presets: AuctionPreset[] }>('GET', `/api/orgs/${orgId}/auction-presets`))
        .presets,
  });

// The copy written when the site was built answers at once, even while the API is asleep. In
// development there is none, and the dev server answers with the page instead.
async function builtCatalogue(): Promise<PresetCatalogue | null> {
  const response = await fetch('/catalogue.json').catch(() => null);
  if (!response?.ok || !response.headers.get('content-type')?.includes('json')) return null;
  return (await response.json().catch(() => null)) as PresetCatalogue | null;
}

// Ready-made auctions, shown on the home page and offered when creating one
export const usePresetCatalogue = () =>
  useQuery({
    queryKey: keys.catalogue,
    staleTime: 5 * 60_000,
    queryFn: async () =>
      (await builtCatalogue()) ??
      api<PresetCatalogue>('GET', '/api/auction-presets', undefined, { quiet: true }),
  });

export const useMembers = (orgId: string) =>
  useQuery({
    queryKey: keys.members(orgId),
    queryFn: async () =>
      (await api<{ members: MemberSummary[] }>('GET', `/api/orgs/${orgId}/members`)).members,
  });

export interface PlayerFilters {
  role?: PlayerRole | undefined;
  q?: string | undefined;
}

export const usePlayers = (orgId: string, auctionId: string, filters: PlayerFilters) =>
  useInfiniteQuery({
    queryKey: [...keys.players(orgId, auctionId), filters],
    initialPageParam: '',
    getNextPageParam: (page: PlayerPage) => page.nextCursor ?? undefined,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: '50' });
      if (pageParam) query.set('cursor', pageParam);
      if (filters.role) query.set('role', filters.role);
      if (filters.q) query.set('q', filters.q);
      return api<PlayerPage>('GET', `${auctionPath(orgId, auctionId)}/players?${query}`);
    },
  });

// A write returns the fresh overview; store it and refresh the lists that depend on it
export function storeAuction(client: QueryClient, orgId: string, auction: AuctionDetail) {
  client.setQueryData(keys.auction(orgId, auction.id), auction);
  void client.invalidateQueries({ queryKey: keys.auctions(orgId), exact: true });
}

export interface AuctionContext {
  orgId: string;
  auction: AuctionDetail;
  canManage: boolean;
}

export const useAuctionContext = () => useOutletContext<AuctionContext>();
