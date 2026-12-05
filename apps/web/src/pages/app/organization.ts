import type { OrganizationDetail } from '@leagueforge/shared';
import { useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router';
import { api } from '../../lib/api';
import { keys } from '../../lib/query';

export const useOrganization = (orgId: string) =>
  useQuery({
    queryKey: keys.organization(orgId),
    retry: false,
    queryFn: async () =>
      (await api<{ organization: OrganizationDetail }>('GET', `/api/orgs/${orgId}`)).organization,
  });

export const useCurrentOrganization = () => useOutletContext<OrganizationDetail>();
