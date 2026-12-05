import { type AuditEventSummary, type Role, roleLabels } from '@leagueforge/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { Notice } from '../../components/ui/Notice';
import { Spinner } from '../../components/ui/Spinner';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { keys } from '../../lib/query';
import { useCurrentOrganization } from './organization';

const role = (value: unknown) => roleLabels[value as Role]?.toLowerCase() ?? String(value);

function describe(event: AuditEventSummary): string {
  const m = event.metadata;
  switch (event.action) {
    case 'org.created':
      return 'created the organisation';
    case 'org.renamed':
      return `renamed the organisation to “${String(m.name)}”`;
    case 'invitation.created':
      return `invited ${String(m.email)} as ${role(m.role)}`;
    case 'invitation.revoked':
      return 'revoked an invitation';
    case 'invitation.accepted':
      return 'accepted an invitation and joined';
    case 'member.role_changed':
      return `changed a member from ${role(m.from)} to ${role(m.to)}`;
    case 'member.removed':
      return `removed a ${role(m.role)}`;
    case 'member.left':
      return 'left the organisation';
    case 'org.ownership_transferred':
      return 'transferred ownership';
    default:
      return event.action;
  }
}

export function ActivityPage() {
  const org = useCurrentOrganization();
  const activity = useInfiniteQuery({
    queryKey: keys.activity(org.id),
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api<{ events: AuditEventSummary[]; nextCursor: string | null }>(
        'GET',
        `/api/orgs/${org.id}/audit-events${pageParam ? `?before=${pageParam}` : ''}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });

  if (activity.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Loading activity…
      </p>
    );
  }
  if (activity.isError) return <Notice tone="danger">Could not load activity.</Notice>;

  const events = activity.data.pages.flatMap((page) => page.events);
  return (
    <section aria-labelledby="activity-heading" className="max-w-3xl">
      <h2 id="activity-heading" className="tag text-haze">
        Activity log
      </h2>
      <p className="mt-2 text-small text-haze">
        Every change to members, roles and invitations, newest first.
      </p>
      <ol className="stagger mt-5 border-t border-rail">
        {events.map((event) => (
          <li
            key={event.id}
            className="grid gap-1 border-b border-rail py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4"
          >
            <time dateTime={event.createdAt} className="font-mono text-small text-haze tabular">
              {formatDate(event.createdAt)}
            </time>
            <p className="text-body text-mist">
              <span className="font-semibold text-chalk">{event.actor ?? 'A former member'}</span>{' '}
              {describe(event)}
            </p>
          </li>
        ))}
      </ol>
      {activity.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-5"
          loading={activity.isFetchingNextPage}
          onClick={() => void activity.fetchNextPage()}
        >
          Load older activity
        </Button>
      )}
    </section>
  );
}
