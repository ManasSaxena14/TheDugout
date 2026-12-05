import { can, type MemberSummary, updateOrganizationRequestSchema } from '@leagueforge/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { SelectField, TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { useToast } from '../../components/ui/toast-context';
import { useFieldErrors } from '../../components/ui/useForm';
import { api, ApiError } from '../../lib/api';
import { useCurrentUser } from '../../lib/auth';
import { keys } from '../../lib/query';
import { useCurrentOrganization } from './organization';

function Row({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-4 border-b border-rail py-8 first:pt-0 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-10">
      <div>
        <h2 className="shout text-h3">{title}</h2>
        <p className="mt-1 text-small text-haze">{description}</p>
      </div>
      <div>{children}</div>
    </section>
  );
}

export function SettingsPage() {
  const org = useCurrentOrganization();
  const { data: user } = useCurrentUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const rename = useFieldErrors();
  const [successor, setSuccessor] = useState('');
  const [dialog, setDialog] = useState<'transfer' | 'leave' | 'delete' | null>(null);
  const [confirmSlug, setConfirmSlug] = useState('');

  const members = useQuery({
    queryKey: keys.members(org.id),
    enabled: org.role === 'owner',
    queryFn: async () =>
      (await api<{ members: MemberSummary[] }>('GET', `/api/orgs/${org.id}/members`)).members,
  });
  const candidates = members.data?.filter((member) => member.userId !== user?.id) ?? [];

  const refreshAll = () => void queryClient.invalidateQueries({ queryKey: keys.organizations });

  const renameMutation = useMutation({
    mutationFn: (name: string) => api('PATCH', `/api/orgs/${org.id}`, { name }),
    onSuccess: () => {
      notify('Organisation renamed');
      refreshAll();
    },
    onError: rename.fromError,
  });

  const leaveOrDelete = useMutation({
    mutationFn: (action: 'leave' | 'delete') =>
      action === 'leave'
        ? api('POST', `/api/orgs/${org.id}/leave`)
        : api('DELETE', `/api/orgs/${org.id}`, { confirmSlug }),
    onSuccess: (_data, action) => {
      notify(action === 'leave' ? `You left ${org.name}` : `${org.name} was deleted`);
      void Promise.resolve(navigate('/', { replace: true })).then(() => {
        queryClient.removeQueries({ queryKey: keys.organization(org.id) });
        refreshAll();
      });
    },
  });

  const transfer = useMutation({
    mutationFn: () => api('POST', `/api/orgs/${org.id}/transfer-ownership`, { userId: successor }),
    onSuccess: () => {
      notify('Ownership transferred');
      setDialog(null);
      refreshAll();
    },
  });

  function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = rename.validate(updateOrganizationRequestSchema, {
      name: new FormData(event.currentTarget).get('name'),
    });
    if (input) renameMutation.mutate(input.name);
  }

  const failure = (error: unknown) =>
    error instanceof ApiError ? error.message : 'Something went wrong.';
  const successorName = candidates.find((member) => member.userId === successor)?.displayName;

  return (
    <div className="stagger max-w-4xl">
      {can(org.role, 'org:update') && (
        <Row title="Name" description="Shown to members and on invitations.">
          <form
            noValidate
            onSubmit={submitRename}
            className="flex flex-col gap-3 sm:flex-row sm:items-start"
          >
            <div className="flex-1">
              <TextField
                label="Organisation name"
                name="name"
                defaultValue={org.name}
                error={rename.fields.name}
              />
            </div>
            <Button
              type="submit"
              variant="secondary"
              loading={renameMutation.isPending}
              className="sm:mt-[26px]"
            >
              Save
            </Button>
          </form>
          {rename.formError && (
            <Notice tone="danger" className="mt-3">
              {rename.formError}
            </Notice>
          )}
        </Row>
      )}

      <Row
        title="Organisation ID"
        description="A permanent identifier, used to confirm destructive actions."
      >
        <code className="inline-block rounded-control bg-pit px-3 py-2 font-mono text-small text-mist shadow-[inset_0_0_0_1px_var(--color-rail)]">
          {org.slug}
        </code>
      </Row>

      {org.role === 'owner' && (
        <Row
          title="Transfer ownership"
          description="Hand the organisation to another member. You become an organiser."
        >
          {candidates.length === 0 ? (
            <p className="text-small text-haze">Invite another member first.</p>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <div className="flex-1">
                <SelectField
                  label="New owner"
                  value={successor}
                  onChange={(event) => setSuccessor(event.target.value)}
                >
                  <option value="">Choose a member</option>
                  {candidates.map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.displayName} ({member.email})
                    </option>
                  ))}
                </SelectField>
              </div>
              <Button
                variant="secondary"
                disabled={!successor}
                onClick={() => setDialog('transfer')}
                className="sm:mt-[26px]"
              >
                Transfer
              </Button>
            </div>
          )}
        </Row>
      )}

      {org.role !== 'owner' && (
        <Row title="Leave organisation" description="You will need a new invitation to come back.">
          <Button variant="danger" onClick={() => setDialog('leave')}>
            Leave {org.name}
          </Button>
        </Row>
      )}

      {can(org.role, 'org:delete') && (
        <Row
          title="Delete organisation"
          description="Removes the organisation, its members and invitations for good."
        >
          <Button variant="danger" onClick={() => setDialog('delete')}>
            Delete organisation
          </Button>
        </Row>
      )}

      <ConfirmDialog
        open={dialog === 'transfer'}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Transfer ownership?"
        description={`${successorName ?? 'They'} will own ${org.name}. Only they can transfer it back.`}
        confirmLabel="Transfer ownership"
        pending={transfer.isPending}
        onConfirm={() => transfer.mutate()}
      >
        {transfer.error && <Notice tone="danger">{failure(transfer.error)}</Notice>}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'leave'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={`Leave ${org.name}?`}
        description="You will lose access straight away."
        confirmLabel="Leave"
        pending={leaveOrDelete.isPending}
        onConfirm={() => leaveOrDelete.mutate('leave')}
      >
        {leaveOrDelete.error && <Notice tone="danger">{failure(leaveOrDelete.error)}</Notice>}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => {
          if (!open) {
            setDialog(null);
            setConfirmSlug('');
          }
        }}
        title={`Delete ${org.name}?`}
        description="This cannot be undone. Type the organisation ID to confirm."
        confirmLabel="Delete for good"
        confirmDisabled={confirmSlug.trim() !== org.slug}
        pending={leaveOrDelete.isPending}
        onConfirm={() => leaveOrDelete.mutate('delete')}
      >
        <TextField
          label={`Type ${org.slug}`}
          value={confirmSlug}
          onChange={(event) => setConfirmSlug(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
        />
        {leaveOrDelete.error && (
          <Notice tone="danger" className="mt-3">
            {failure(leaveOrDelete.error)}
          </Notice>
        )}
      </ConfirmDialog>
    </div>
  );
}
