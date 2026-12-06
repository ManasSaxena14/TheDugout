import { type InvitationPreview, type OrganizationSummary, roleLabels } from '@thedugout/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button } from '../../components/ui/Button';
import { Notice } from '../../components/ui/Notice';
import { RoleBadge } from '../../components/ui/RoleBadge';
import { Spinner } from '../../components/ui/Spinner';
import { api, ApiError } from '../../lib/api';
import { readFragmentToken, useCurrentUser, useFragmentToken } from '../../lib/auth';
import { formatDate } from '../../lib/format';
import { keys } from '../../lib/query';
import { useTitle } from '../../lib/useTitle';

const STORAGE_KEY = 'dg:invitation';

// The token survives a detour through sign-in in this tab only
function readToken(): string | null {
  const fresh = readFragmentToken();
  try {
    if (fresh) sessionStorage.setItem(STORAGE_KEY, fresh);
    return fresh ?? sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return fresh;
  }
}

export function InvitationPage() {
  useTitle('Invitation');
  const token = useFragmentToken(readToken);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: user } = useCurrentUser();

  const preview = useQuery({
    queryKey: ['invitation', token],
    enabled: Boolean(token),
    retry: false,
    queryFn: async () =>
      (await api<{ invitation: InvitationPreview }>('POST', '/api/invitations/preview', { token }))
        .invitation,
  });

  const accept = useMutation({
    mutationFn: async () =>
      (
        await api<{ organization: OrganizationSummary }>('POST', '/api/invitations/accept', {
          token,
        })
      ).organization,
    onSuccess: (organization) => {
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // Storage may be unavailable; nothing to clean up then
      }
      void Promise.resolve(navigate(`/orgs/${organization.id}`, { replace: true })).then(() =>
        queryClient.invalidateQueries({ queryKey: keys.organizations }),
      );
    },
  });

  if (!token || preview.isError) {
    return (
      <AuthLayout title="Invitation not valid">
        <Notice tone="danger">
          {preview.error instanceof ApiError
            ? preview.error.message
            : 'This invitation link is incomplete. Open the newest email you received.'}
        </Notice>
        <Link
          to="/"
          className="mt-6 block text-small text-paddle underline-offset-4 hover:underline"
        >
          Go to The Dugout
        </Link>
      </AuthLayout>
    );
  }

  if (preview.isPending) {
    return (
      <AuthLayout title="Opening invitation">
        <p className="flex items-center gap-3 text-mist">
          <Spinner /> One moment…
        </p>
      </AuthLayout>
    );
  }

  const invitation = preview.data;
  return (
    <AuthLayout
      title={`Join ${invitation.organizationName}`}
      intro={
        <>
          {invitation.invitedBy ?? 'An organiser'} invited{' '}
          <span className="text-chalk">{invitation.email}</span> to take part as{' '}
          {roleLabels[invitation.role].toLowerCase()}.
        </>
      }
    >
      <dl className="mb-8 grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3 border-y border-rail py-4 text-body">
        <dt className="tag text-haze">Role</dt>
        <dd>
          <RoleBadge role={invitation.role} />
        </dd>
        <dt className="tag text-haze">Expires</dt>
        <dd className="text-mist tabular">{formatDate(invitation.expiresAt)}</dd>
      </dl>

      {accept.error && (
        <Notice tone="danger" className="mb-5">
          {accept.error instanceof ApiError
            ? accept.error.message
            : 'Could not accept the invitation.'}
        </Notice>
      )}

      {user ? (
        <div className="flex flex-col gap-3">
          <Button loading={accept.isPending} onClick={() => accept.mutate()} className="w-full">
            Accept invitation
          </Button>
          <p className="text-small text-haze">Signed in as {user.email}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Link
            to="/sign-in?next=%2Finvitations"
            className="flex h-10 items-center justify-center rounded-control bg-paddle font-medium text-paddle-ink hover:bg-paddle-bright"
          >
            Sign in to accept
          </Link>
          <Link
            to="/sign-up?next=%2Finvitations"
            className="flex h-10 items-center justify-center rounded-control bg-stand font-medium text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] hover:bg-tier"
          >
            Create an account
          </Link>
          <p className="text-small text-haze">Use {invitation.email} so the invitation matches.</p>
        </div>
      )}
    </AuthLayout>
  );
}
