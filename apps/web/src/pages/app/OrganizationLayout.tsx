import { can } from '@thedugout/shared';
import { Link, Outlet, useLocation, useParams } from 'react-router';
import { Notice } from '../../components/ui/Notice';
import { RoleBadge } from '../../components/ui/RoleBadge';
import { PillTabs } from '../../components/ui/PillTabs';
import { Spinner } from '../../components/ui/Spinner';
import { ApiError } from '../../lib/api';
import { useTitle } from '../../lib/useTitle';
import { useOrganization } from './organization';

export function OrganizationLayout() {
  const { orgId = '' } = useParams();
  const { pathname } = useLocation();
  const organization = useOrganization(orgId);
  useTitle(organization.data?.name ?? 'Organisation');

  if (organization.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Loading…
      </p>
    );
  }
  if (organization.isError) {
    const missing = organization.error instanceof ApiError && organization.error.status === 404;
    return (
      <div className="flex max-w-lg flex-col gap-4">
        <Notice tone="danger">
          {missing
            ? 'This organisation does not exist, or you are not a member of it.'
            : 'Could not load this organisation.'}
        </Notice>
        <Link to="/" className="text-small text-paddle underline-offset-4 hover:underline">
          Back to your organisations
        </Link>
      </div>
    );
  }

  const org = organization.data;
  const tabs = [
    { to: '', label: 'Members', end: true },
    { to: 'auctions', label: 'Auctions', end: false },
    ...(can(org.role, 'audit:read') ? [{ to: 'activity', label: 'Activity', end: false }] : []),
    { to: 'settings', label: 'Settings', end: false },
  ];

  return (
    <div>
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="tag truncate text-ice">League · {org.slug}</p>
          <h1
            lang="en"
            className="shout headline-sheen mt-3 text-[clamp(1.75rem,7vw,4.25rem)] leading-[0.92] break-words hyphens-auto"
          >
            {org.name}
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="glass flex h-11 items-center gap-2 rounded-full px-4 text-small font-semibold">
            <span className="shout text-paddle tabular">{org.memberCount}</span>
            {org.memberCount === 1 ? 'member' : 'members'}
          </span>
          <RoleBadge role={org.role} className="h-11 px-4" />
        </div>
      </header>

      <div className="mt-10">
        <PillTabs label="League" tabs={tabs} />
      </div>

      <div key={pathname} className="mt-10 animate-[rise_320ms_var(--ease-snap)]">
        <Outlet context={org} />
      </div>
    </div>
  );
}
