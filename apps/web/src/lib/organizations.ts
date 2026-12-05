import type { OrganizationSummary } from '@leagueforge/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { keys } from './query';

export const useOrganizations = () =>
  useQuery({
    queryKey: keys.organizations,
    queryFn: async () =>
      (await api<{ organizations: OrganizationSummary[] }>('GET', '/api/orgs')).organizations,
  });
