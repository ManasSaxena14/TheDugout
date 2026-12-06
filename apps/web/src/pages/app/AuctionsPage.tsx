import {
  type AuctionDetail,
  can,
  createAuctionRequestSchema,
  formatMoney,
  sportLabels,
} from '@thedugout/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Check, Gavel, Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Tilt } from '../../components/motion/Tilt';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { Spinner } from '../../components/ui/Spinner';
import { StatusPill } from '../../components/ui/StatusPill';
import { useToast } from '../../components/ui/toast-context';
import { useFieldErrors } from '../../components/ui/useForm';
import { api } from '../../lib/api';
import { auctionPath, storeAuction, useAuctions, usePresets } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { timeAgo } from '../../lib/format';
import { useCurrentOrganization } from './organization';
import { CompetitionLogo } from '../../components/ui/CompetitionLogo';

function CreateAuction({ orgId }: { orgId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const presets = usePresets(orgId, true);
  const { fields, formError, validate, fromError } = useFieldErrors();
  const [chosen, setPresetId] = useState<string | null>(null);
  const [typed, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);

  const create = useMutation({
    mutationFn: (input: { name: string; presetId?: string }) =>
      api<{ auction: AuctionDetail }>('POST', auctionPath(orgId), input),
    onSuccess: async ({ auction }) => {
      notify(`${auction.name} is ready to set up`);
      await Promise.resolve(navigate(`/orgs/${orgId}/auctions/${auction.id}`));
      storeAuction(queryClient, orgId, auction);
    },
    onError: fromError,
  });

  // Until the user picks, the first ready-made auction is selected and names the new one
  const first = presets.data?.[0];
  const presetId = chosen ?? first?.id ?? '';
  const name = nameTouched || chosen !== null ? typed : (first?.name ?? '');

  function pick(id: string, label: string) {
    setPresetId(id);
    if (!nameTouched) setName(id ? label : '');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const input = validate(createAuctionRequestSchema, {
      name,
      ...(presetId ? { presetId } : {}),
    });
    if (input) create.mutate(input);
  }

  const options = [
    ...(presets.data ?? []).map((preset) => ({
      id: preset.id,
      label: preset.name,
      detail: `${preset.franchiseCount} teams · ${preset.playerCount} players`,
      description: preset.description,
    })),
  ];
  if (options.length === 0) {
    options.push({
      id: '',
      label: 'Blank',
      detail: 'Start empty',
      description: 'Default rules; add teams and import players yourself.',
    });
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <fieldset>
        <legend className="tag text-mist">Start from</legend>
        {presets.isPending ? (
          <p className="mt-3 flex items-center gap-2 text-small text-haze">
            <Spinner /> Loading presets…
          </p>
        ) : (
          <div className="stagger mt-3 grid gap-3 md:grid-cols-3">
            {options.map((option) => {
              const selected = presetId === option.id;
              return (
                <label
                  key={option.id || 'blank'}
                  className={cn(
                    'spotlight relative flex cursor-pointer flex-col gap-2 rounded-card p-5 transition-[box-shadow,background-color] duration-200 ease-snap',
                    'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-paddle',
                    selected
                      ? 'bg-paddle/10 shadow-[inset_0_0_0_2px_var(--color-paddle)]'
                      : 'bg-pit shadow-[inset_0_0_0_1px_var(--color-rail-strong)] hover:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.3)]',
                  )}
                >
                  <input
                    type="radio"
                    name="preset"
                    value={option.id}
                    checked={selected}
                    onChange={() => pick(option.id, option.label)}
                    className="sr-only"
                  />
                  <span className="flex items-center justify-between gap-2">
                    <span className="shout text-body">{option.label}</span>
                    <span
                      className={cn(
                        'flex size-6 items-center justify-center rounded-full transition-[transform,translate,scale,rotate,background-color] duration-200 ease-spring',
                        selected
                          ? 'scale-100 bg-paddle text-paddle-ink'
                          : 'scale-75 bg-stand text-transparent',
                      )}
                    >
                      <Check className="size-4" aria-hidden />
                    </span>
                  </span>
                  <span className="tag text-ice">{option.detail}</span>
                  <span className="text-small text-haze">{option.description}</span>
                </label>
              );
            })}
          </div>
        )}
      </fieldset>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="flex-1">
          <TextField
            label="Auction name"
            name="name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setNameTouched(true);
            }}
            placeholder="Season 2026 auction"
            error={fields.name}
          />
        </div>
        <Button
          type="submit"
          size="lg"
          loading={create.isPending}
          icon={<Plus className="size-5" aria-hidden />}
          className="sm:mt-[26px]"
        >
          Create auction
        </Button>
      </div>
      {formError && <Notice tone="danger">{formError}</Notice>}
    </form>
  );
}

export function AuctionsPage() {
  const org = useCurrentOrganization();
  const auctions = useAuctions(org.id);
  const manages = can(org.role, 'auctions:manage');

  return (
    <div className="flex flex-col gap-10">
      {auctions.isPending ? (
        <p className="flex items-center gap-3 text-mist">
          <Spinner /> Loading auctions…
        </p>
      ) : auctions.isError ? (
        <Notice tone="danger">Could not load auctions.</Notice>
      ) : auctions.data.length === 0 ? (
        <div className="glass flex flex-col items-start gap-3 rounded-card p-8">
          <span className="flex size-12 items-center justify-center rounded-full bg-ice text-ice-ink">
            <Gavel className="size-6" aria-hidden />
          </span>
          <h2 className="shout text-h2">No auctions yet</h2>
          <p className="max-w-lg text-body text-mist">
            {manages
              ? 'Create one below. A preset fills in the teams, purses and player pool in one go.'
              : 'An organiser will set one up. It will appear here.'}
          </p>
        </div>
      ) : (
        <section aria-label="Auctions" className="stagger grid gap-5 md:grid-cols-2">
          {auctions.data.map((auction) => (
            <Tilt key={auction.id}>
              <Link
                to={`/orgs/${org.id}/auctions/${auction.id}`}
                className="glass spotlight group relative flex min-h-48 flex-col justify-between gap-6 overflow-hidden rounded-card p-6 transition-transform duration-200 ease-snap hover:-translate-y-[3px] active:translate-y-0 active:scale-[0.98]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <CompetitionLogo
                      src={auction.competitionLogoUrl}
                      name={auction.name}
                      className="size-11"
                    />
                    <StatusPill status={auction.status} kind={auction.kind} />
                  </div>
                  <span className="flex size-10 items-center justify-center rounded-full bg-stand transition-transform duration-200 ease-spring group-hover:rotate-45">
                    <ArrowUpRight aria-hidden className="size-5" />
                  </span>
                </div>
                <div>
                  <h2 className="shout text-h2 break-words">{auction.name}</h2>
                  <dl className="mt-4 grid grid-cols-3 gap-3">
                    {(auction.kind === 'tournament'
                      ? [
                          ['Sport', sportLabels[auction.sport]],
                          ['Teams', auction.franchiseCount],
                        ]
                      : [
                          ['Purse', formatMoney(auction.purse, auction.currency)],
                          ['Teams', auction.franchiseCount],
                          ['Players', auction.playerCount],
                        ]
                    ).map(([label, value]) => (
                      <div key={label}>
                        <dt className="tag text-haze">{label}</dt>
                        <dd className="shout mt-1 text-h3 text-paddle tabular">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-4 text-small text-haze">Created {timeAgo(auction.createdAt)}</p>
                </div>
              </Link>
            </Tilt>
          ))}
        </section>
      )}

      {manages && (
        <section aria-labelledby="new-auction" className="glass rounded-card p-6 sm:p-8">
          <h2 id="new-auction" className="shout text-h3">
            New auction
          </h2>
          <div className="mt-5">
            <CreateAuction orgId={org.id} />
          </div>
        </section>
      )}
    </div>
  );
}
