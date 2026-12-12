import {
  can,
  canAssignRole,
  canRemoveMember,
  type CreatedInvitation,
  createInvitationRequestSchema,
  type InvitableRole,
  invitableRoles,
  type InvitationSummary,
  type MemberSummary,
  type Role,
  roleLabels,
  roles,
  isGuestEmail,
} from '@thedugout/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, MoreHorizontal, Share2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { SelectField, TextField } from '../../components/ui/Field';
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
} from '../../components/ui/Menu';
import { Notice } from '../../components/ui/Notice';
import { RoleBadge } from '../../components/ui/RoleBadge';
import { Sheet } from '../../components/ui/Sheet';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/toast-context';
import { useFieldErrors } from '../../components/ui/useForm';
import { api, ApiError } from '../../lib/api';
import { useCurrentUser } from '../../lib/auth';
import { formatDate, lotNumber, timeAgo } from '../../lib/format';
import { keys } from '../../lib/query';
import { useCurrentOrganization } from './organization';

const roleHints: Record<Role, string> = {
  owner: 'Full control, including deleting the organisation',
  organiser: 'Manages members, invitations and auctions',
  auctioneer: 'Runs the room during an auction',
  team_owner: 'Bids for a franchise',
  viewer: 'Follows auctions without bidding',
};

// The link is only ever shown here: the server keeps a hash of it, so it cannot be fetched again
function InviteLinkSheet({
  invitation,
  onClose,
}: {
  invitation: CreatedInvitation | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const { notify } = useToast();
  const canShare = typeof navigator.share === 'function';

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      notify('Could not copy. Select the link and copy it instead.');
    }
  }

  return (
    <Sheet
      open={invitation !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Invitation ready"
      description={
        invitation &&
        (invitation.emailed
          ? `We emailed ${invitation.email} this link. You can also send it yourself. It works for 7 days, only for that address.`
          : `Send this link to ${invitation.email}. It works for 7 days, only for that address, and is shown only now.`)
      }
    >
      {invitation && (
        <div className="flex flex-col gap-3">
          <input
            readOnly
            value={invitation.link}
            aria-label="Invitation link"
            onFocus={(event) => event.currentTarget.select()}
            className="h-13 w-full rounded-control bg-pit px-4 font-mono text-small text-chalk shadow-[inset_0_0_0_1.5px_var(--color-rail-strong)] focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle)] focus-visible:outline-none"
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              onClick={() => void copy(invitation.link)}
              icon={
                copied ? (
                  <Check className="size-4" aria-hidden />
                ) : (
                  <Copy className="size-4" aria-hidden />
                )
              }
              className={canShare ? undefined : 'sm:col-span-2'}
            >
              {copied ? 'Copied' : 'Copy link'}
            </Button>
            {canShare && (
              <Button
                variant="secondary"
                icon={<Share2 className="size-4" aria-hidden />}
                onClick={() =>
                  void navigator
                    .share({ text: 'Join my organisation on The Dugout', url: invitation.link })
                    .catch(() => undefined)
                }
              >
                Share
              </Button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function InviteForm({ orgId, actorRole }: { orgId: string; actorRole: Role }) {
  const queryClient = useQueryClient();
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const { fields, formError, validate, fromError } = useFieldErrors();
  const allowed = invitableRoles.filter((role) => canAssignRole(actorRole, null, role));
  const [role, setRole] = useState<InvitableRole>(
    allowed.includes('team_owner') ? 'team_owner' : allowed[0]!,
  );

  const invite = useMutation({
    mutationFn: (input: { email: string; role: InvitableRole }) =>
      api<{ invitation: CreatedInvitation }>('POST', `/api/orgs/${orgId}/invitations`, input),
    onSuccess: ({ invitation }) => {
      setCreated(invitation);
      void queryClient.invalidateQueries({ queryKey: keys.invitations(orgId) });
    },
    onError: fromError,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = validate(createInvitationRequestSchema, {
      email: new FormData(form).get('email'),
      role,
    });
    if (!input) return;
    invite.mutate(input, { onSuccess: () => form.reset() });
  }

  return (
    <>
      <form
        noValidate
        onSubmit={submit}
        className="spotlight relative rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-5"
      >
        <h2 className="shout text-h3">Invite someone</h2>
        <p className="mt-1 text-small text-haze">
          You get a link to send them. It works for 7 days.
        </p>
        {formError && (
          <Notice tone="danger" className="mt-4">
            {formError}
          </Notice>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-start">
          <TextField
            label="Email"
            name="email"
            type="email"
            autoComplete="off"
            error={fields.email}
          />
          <SelectField
            label="Role"
            value={role}
            onChange={(event) => setRole(event.target.value as InvitableRole)}
            hint={roleHints[role]}
          >
            {allowed.map((option) => (
              <option key={option} value={option}>
                {roleLabels[option]}
              </option>
            ))}
          </SelectField>
          <Button type="submit" loading={invite.isPending} className="sm:mt-[26px]">
            Invite
          </Button>
        </div>
      </form>
      <InviteLinkSheet invitation={created} onClose={() => setCreated(null)} />
    </>
  );
}

function PendingInvitations({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const invitations = useQuery({
    queryKey: keys.invitations(orgId),
    queryFn: async () =>
      (await api<{ invitations: InvitationSummary[] }>('GET', `/api/orgs/${orgId}/invitations`))
        .invitations,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api('DELETE', `/api/orgs/${orgId}/invitations/${id}`),
    onSuccess: () => {
      notify('Invitation revoked');
      void queryClient.invalidateQueries({ queryKey: keys.invitations(orgId) });
    },
  });

  if (!invitations.data?.length) return null;
  return (
    <section aria-labelledby="pending-heading">
      <h2 id="pending-heading" className="tag text-haze">
        Pending invitations · {invitations.data.length}
      </h2>
      <ul className="stagger mt-3 border-t border-rail">
        {invitations.data.map((invitation) => (
          <li
            key={invitation.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-rail py-3 sm:grid-cols-[minmax(0,1fr)_7rem_9rem_5rem]"
          >
            <span className="min-w-0 truncate text-body text-chalk">{invitation.email}</span>
            <RoleBadge role={invitation.role} className="justify-self-end sm:justify-self-auto" />
            <span className="text-small text-haze tabular">
              Expires {timeAgo(invitation.expiresAt)}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="justify-self-end"
              loading={revoke.isPending && revoke.variables === invitation.id}
              onClick={() => revoke.mutate(invitation.id)}
            >
              Revoke
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MembersPage() {
  const org = useCurrentOrganization();
  const { data: user } = useCurrentUser();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [removing, setRemoving] = useState<MemberSummary | null>(null);

  const members = useQuery({
    queryKey: keys.members(org.id),
    queryFn: async () =>
      (await api<{ members: MemberSummary[] }>('GET', `/api/orgs/${org.id}/members`)).members,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: keys.members(org.id) });
    void queryClient.invalidateQueries({ queryKey: keys.organization(org.id) });
  };

  const changeRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Role }) =>
      api('PATCH', `/api/orgs/${org.id}/members/${userId}`, { role }),
    onSuccess: (_data, { role }) => {
      notify(`Role changed to ${roleLabels[role].toLowerCase()}`);
      refresh();
    },
    onError: (error) =>
      notify(error instanceof ApiError ? error.message : 'Could not change the role'),
  });

  const remove = useMutation({
    mutationFn: (userId: string) => api('DELETE', `/api/orgs/${org.id}/members/${userId}`),
    onSuccess: () => {
      notify(`${removing?.displayName ?? 'Member'} removed`);
      setRemoving(null);
      refresh();
    },
  });

  const manages = can(org.role, 'members:manage');

  return (
    <div className="flex flex-col gap-12">
      {can(org.role, 'invitations:manage') && <InviteForm orgId={org.id} actorRole={org.role} />}

      <section aria-labelledby="members-heading">
        <h2 id="members-heading" className="tag text-haze">
          Members · {members.data?.length ?? org.memberCount}
        </h2>
        {members.isPending ? (
          <p className="mt-4 flex items-center gap-3 text-mist">
            <Spinner /> Loading members…
          </p>
        ) : members.isError ? (
          <Notice tone="danger" className="mt-4">
            Could not load members.
          </Notice>
        ) : (
          <ol className="stagger mt-3 border-t border-rail">
            {members.data.map((member, index) => {
              const isSelf = member.userId === user?.id;
              const assignable = roles.filter(
                (role) => role !== member.role && canAssignRole(org.role, member.role, role),
              );
              const removable = !isSelf && canRemoveMember(org.role, member.role);
              const hasActions = manages && !isSelf && (assignable.length > 0 || removable);
              return (
                <li
                  key={member.userId}
                  className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-4 border-b border-rail py-3 sm:grid-cols-[3rem_minmax(0,1fr)_9rem_8.5rem]"
                >
                  <span className="font-mono text-small text-smoke tabular">
                    {lotNumber(index)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-chalk">
                      {member.displayName}
                      {isSelf && <span className="ml-2 font-normal text-haze">(you)</span>}
                    </span>
                    <span className="block truncate text-small text-haze">
                      {/* A guest's address is a placeholder no one can write to */}
                      {isGuestEmail(member.email) ? 'Guest' : member.email}
                    </span>
                  </span>
                  <span
                    className="hidden text-small text-haze tabular sm:block"
                    title={formatDate(member.joinedAt)}
                  >
                    Joined {timeAgo(member.joinedAt)}
                  </span>
                  <span className="flex items-center gap-1 justify-self-end">
                    <RoleBadge role={member.role} />
                    {hasActions ? (
                      <MemberActions
                        member={member}
                        assignable={assignable}
                        removable={removable}
                        onRole={(role) => changeRole.mutate({ userId: member.userId, role })}
                        onRemove={() => setRemoving(member)}
                      />
                    ) : (
                      manages && <span aria-hidden className="size-9" />
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {can(org.role, 'invitations:manage') && <PendingInvitations orgId={org.id} />}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.displayName ?? 'member'}?`}
        description="They lose access to this organisation straight away. You can invite them again later."
        confirmLabel="Remove member"
        pending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.userId)}
      />
    </div>
  );
}

function MemberActions({
  member,
  assignable,
  removable,
  onRole,
  onRemove,
}: {
  member: MemberSummary;
  assignable: Role[];
  removable: boolean;
  onRole: (role: Role) => void;
  onRemove: () => void;
}) {
  return (
    <Menu>
      <MenuTrigger
        aria-label={`Actions for ${member.displayName}`}
        className="flex size-9 items-center justify-center rounded-control text-haze hover:bg-stand hover:text-chalk data-[state=open]:bg-stand data-[state=open]:text-chalk"
      >
        <MoreHorizontal aria-hidden className="size-4" />
      </MenuTrigger>
      <MenuContent>
        {assignable.length > 0 && <MenuLabel>Change role to</MenuLabel>}
        {assignable.map((role) => (
          <MenuItem key={role} onSelect={() => onRole(role)}>
            {roleLabels[role]}
          </MenuItem>
        ))}
        {assignable.length > 0 && removable && <MenuSeparator />}
        {removable && (
          <MenuItem tone="danger" onSelect={onRemove}>
            Remove from organisation
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
}
