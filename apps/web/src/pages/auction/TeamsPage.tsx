import { useMoney } from '../../lib/money';
import {
  type AuctionDetail,
  type FranchiseSummary,
  franchiseInputSchema,
  managerSeats,
} from '@thedugout/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Hand, Plus, Trash2, UserCheck } from 'lucide-react';
import { Link } from 'react-router';
import { type FormEvent, useState } from 'react';
import { Tilt } from '../../components/motion/Tilt';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Crest } from '../../components/ui/Crest';
import { TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/toast-context';
import { useFieldErrors } from '../../components/ui/useForm';
import { api, ApiError } from '../../lib/api';
import { auctionPath, storeAuction, useAuctionContext, useMembers } from '../../lib/auctions';
import { useCurrentUser } from '../../lib/auth';

function useAuctionWrite(orgId: string) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  return {
    queryClient,
    notify,
    store: (auction: AuctionDetail) => storeAuction(queryClient, orgId, auction),
  };
}

function OwnerSelect({ team, editable }: { team: FranchiseSummary; editable: boolean }) {
  const { orgId, auction } = useAuctionContext();
  const { store, notify } = useAuctionWrite(orgId);
  const members = useMembers(orgId);
  const taken = new Set(
    auction.franchises.filter((f) => f.id !== team.id && f.owner).map((f) => f.owner?.userId),
  );
  const owners = (members.data ?? []).filter(
    (member) => member.role === 'team_owner' && !taken.has(member.userId),
  );

  const assign = useMutation({
    mutationFn: (ownerUserId: string | null) =>
      api<{ auction: AuctionDetail }>(
        'PATCH',
        `${auctionPath(orgId, auction.id)}/franchises/${team.id}`,
        { ownerUserId },
      ),
    onSuccess: ({ auction: updated }) => store(updated),
    onError: (error) => notify(error instanceof ApiError ? error.message : 'Could not assign'),
  });

  if (!editable) {
    return (
      <p className="text-small text-haze">
        {team.owner
          ? `Run by ${team.owner.displayName}`
          : team.bot
            ? 'Run by a bot'
            : 'No owner yet'}
      </p>
    );
  }
  return (
    <label className="flex flex-col gap-1.5">
      <span className="tag text-haze">Owner</span>
      <select
        value={team.owner?.userId ?? ''}
        disabled={assign.isPending}
        onChange={(event) => assign.mutate(event.target.value || null)}
        className="h-10 w-full appearance-none rounded-control bg-void/60 px-3 text-small text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] transition-shadow hover:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.3)] focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle)] focus-visible:outline-none"
      >
        <option value="">No owner yet</option>
        {team.owner && <option value={team.owner.userId}>{team.owner.displayName}</option>}
        {owners
          .filter((member) => member.userId !== team.owner?.userId)
          .map((member) => (
            <option key={member.userId} value={member.userId}>
              {member.displayName}
            </option>
          ))}
      </select>
    </label>
  );
}

// Anyone in the league can take an open team for themselves, or give theirs back, until the
// bidding starts
function ClaimTeam({ team }: { team: FranchiseSummary }) {
  const { orgId, auction } = useAuctionContext();
  const { store, notify } = useAuctionWrite(orgId);
  const { data: user } = useCurrentUser();
  const mine = Boolean(user && team.owner?.userId === user.id);
  const path = `${auctionPath(orgId, auction.id)}/franchises/${team.id}/claim`;
  const change = useMutation({
    mutationFn: () => api<{ auction: AuctionDetail }>(mine ? 'DELETE' : 'POST', path),
    onSuccess: ({ auction: updated }) => {
      store(updated);
      notify(mine ? `You left ${team.name}` : `You run ${team.name}`);
    },
    onError: (error) => notify(error instanceof ApiError ? error.message : 'Could not change team'),
  });

  if (!user || (auction.status !== 'draft' && auction.status !== 'ready')) return null;
  if (team.owner && !mine) return null;
  return mine ? (
    <div className="flex items-center justify-between gap-3 rounded-control bg-paddle/10 px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-paddle)]">
      <span className="flex items-center gap-2 text-small font-bold text-paddle">
        <UserCheck className="size-4" aria-hidden /> Your team
      </span>
      <button
        type="button"
        disabled={change.isPending}
        onClick={() => change.mutate()}
        className="min-h-9 rounded-control px-2 text-small font-semibold text-mist transition-colors hover:text-chalk disabled:opacity-50"
      >
        Leave
      </button>
    </div>
  ) : (
    <Button
      variant="secondary"
      loading={change.isPending}
      onClick={() => change.mutate()}
      icon={<Hand className="size-4" aria-hidden />}
      className="w-full"
    >
      Pick this team
    </Button>
  );
}

function TeamCard({ team }: { team: FranchiseSummary }) {
  const { format: money } = useMoney();
  const { orgId, auction, canManage } = useAuctionContext();
  const { store, notify } = useAuctionWrite(orgId);
  const [confirming, setConfirming] = useState(false);
  const spent = auction.rules.purse - team.purseRemaining;
  const share = Math.max(0, Math.min(1, team.purseRemaining / auction.rules.purse));

  const remove = useMutation({
    mutationFn: () =>
      api<{ auction: AuctionDetail }>(
        'DELETE',
        `${auctionPath(orgId, auction.id)}/franchises/${team.id}`,
      ),
    onSuccess: ({ auction: updated }) => {
      setConfirming(false);
      store(updated);
      notify(`${team.name} removed`);
    },
    onError: (error) => notify(error instanceof ApiError ? error.message : 'Could not remove'),
  });

  return (
    <Tilt max={6}>
      <article
        className="spotlight relative flex h-full flex-col gap-5 overflow-hidden rounded-card bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail)]"
        style={{
          backgroundImage: `radial-gradient(120% 80% at 100% 0%, ${team.primaryColor}33, transparent 60%)`,
        }}
      >
        <span
          aria-hidden
          className="absolute inset-x-0 top-0 h-1"
          style={{
            background: `linear-gradient(90deg, ${team.primaryColor}, ${team.secondaryColor})`,
          }}
        />
        <div className="flex items-start justify-between gap-3">
          <Crest franchise={team} className="size-16" />
          <span className="tag mt-1 flex items-center gap-1 text-haze">
            {team.code}
            {canManage && auction.status === 'draft' && (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                aria-label={`Remove ${team.name}`}
                className="-my-1.5 rounded-full p-2 text-smoke transition-colors hover:bg-flare-deep hover:text-flare"
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            )}
          </span>
        </div>
        <h3 className="shout -mt-1 text-body leading-tight text-balance">{team.name}</h3>

        <div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="tag text-haze">Purse left</span>
            <span className="shout text-h3 text-paddle tabular">{money(team.purseRemaining)}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stand">
            <div
              className="h-full origin-left rounded-full bg-paddle transition-transform duration-500 ease-snap"
              style={{ transform: `scaleX(${share})` }}
            />
          </div>
          <p className="mt-2 flex justify-between text-small text-haze tabular">
            <span>
              Squad {team.squadSize + team.coachCount}/
              {auction.rules.squadMax + managerSeats(auction.sport)}
            </span>
            {auction.sport === 'football' && (
              <span>{team.coachCount > 0 ? 'Manager signed' : 'No manager'}</span>
            )}
            {auction.rules.overseasMax < auction.rules.squadMax && (
              <span>
                Overseas {team.overseasCount}/{auction.rules.overseasMax}
              </span>
            )}
            {spent > 0 && <span>Spent {money(spent)}</span>}
          </p>
        </div>

        {team.squadSize > 0 && (
          <Link
            to={`teams/${team.id}`}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-control text-small font-bold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] transition-colors hover:bg-stand focus-visible:outline-2 focus-visible:outline-paddle"
          >
            <ClipboardList className="size-4" aria-hidden />
            {
              {
                cricket: 'Batting order',
                football: 'Formation and manager',
                kabaddi: 'Playing seven',
                basketball: 'Starting five',
                wrestling: 'Team captain',
              }[auction.sport]
            }
          </Link>
        )}

        <div className="mt-auto flex flex-col gap-3">
          <ClaimTeam team={team} />
          <OwnerSelect
            team={team}
            editable={canManage && (auction.status === 'draft' || auction.status === 'ready')}
          />
        </div>

        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Remove ${team.name}?`}
          description="The team and its purse leave this auction."
          confirmLabel="Remove team"
          pending={remove.isPending}
          onConfirm={() => remove.mutate()}
        />
      </article>
    </Tilt>
  );
}

function AddTeam({ onDone }: { onDone: () => void }) {
  const { orgId, auction } = useAuctionContext();
  const { store, notify } = useAuctionWrite(orgId);
  const { fields, formError, validate, fromError } = useFieldErrors();
  const [primary, setPrimary] = useState('#ff3d5a');
  const [secondary, setSecondary] = useState('#ecd5a8');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');

  const add = useMutation({
    mutationFn: (input: unknown) =>
      api<{ auction: AuctionDetail }>(
        'POST',
        `${auctionPath(orgId, auction.id)}/franchises`,
        input,
      ),
    onSuccess: ({ auction: updated }) => {
      store(updated);
      notify('Team added');
      onDone();
    },
    onError: fromError,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('logoUrl');
    const logo = typeof value === 'string' ? value.trim() : '';
    const input = validate(franchiseInputSchema, {
      name,
      code,
      primaryColor: primary,
      secondaryColor: secondary,
      logoUrl: logo || null,
    });
    if (input) add.mutate(input);
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <div className="flex items-center gap-4 rounded-card bg-pit p-4">
        <Crest
          franchise={{
            name: name || 'New team',
            code: code.toUpperCase() || 'XI',
            primaryColor: primary,
            secondaryColor: secondary,
            logoUrl: null,
          }}
          className="size-16"
        />
        <p className="text-small text-haze">The badge preview updates as you type.</p>
      </div>
      <TextField
        label="Team name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={fields.name}
        autoFocus
      />
      <TextField
        label="Short code"
        value={code}
        maxLength={5}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        hint="2 to 5 letters, shown on the board"
        error={fields.code}
      />
      <div className="grid grid-cols-2 gap-4">
        {(
          [
            ['Main colour', primary, setPrimary],
            ['Second colour', secondary, setSecondary],
          ] as const
        ).map(([label, value, set]) => (
          <label key={label} className="flex flex-col gap-2">
            <span className="tag text-mist">{label}</span>
            <span className="flex h-13 items-center gap-3 rounded-control bg-pit px-3 shadow-[inset_0_0_0_1.5px_var(--color-rail-strong)]">
              <input
                type="color"
                value={value}
                onChange={(e) => set(e.target.value)}
                className="size-8 cursor-pointer rounded-md border-0 bg-transparent"
              />
              <span className="font-mono text-small text-mist uppercase">{value}</span>
            </span>
          </label>
        ))}
      </div>
      <TextField
        label="Logo URL (optional)"
        name="logoUrl"
        placeholder="https://…"
        error={fields.logoUrl}
      />
      {formError && <Notice tone="danger">{formError}</Notice>}
      <Button type="submit" size="lg" loading={add.isPending}>
        Add team
      </Button>
    </form>
  );
}

export function TeamsPage() {
  const { format: money } = useMoney();
  const { auction, canManage } = useAuctionContext();
  const [adding, setAdding] = useState(false);
  const editable = canManage && auction.status === 'draft';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body text-mist">
          {auction.franchises.length === 0
            ? 'No teams yet.'
            : `${auction.franchises.length} teams, ${money(auction.rules.purse)} each.`}
        </p>
        {editable && (
          <Button
            variant="secondary"
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() => setAdding(true)}
          >
            Add team
          </Button>
        )}
      </div>

      {auction.franchises.length > 0 && (
        <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {auction.franchises.map((team) => (
            <TeamCard key={team.id} team={team} />
          ))}
        </div>
      )}

      <Sheet open={adding} onOpenChange={setAdding} title="Add a team">
        <AddTeam onDone={() => setAdding(false)} />
      </Sheet>
    </div>
  );
}
