import { useMoney } from '../../lib/money';
import {
  formatMoney,
  type ImportResult,
  playerInputSchema,
  type PlayerRole,
  playerRoleLabels,
  rolesBySport,
  type Sport,
  type PlayerSummary,
  type TidyResult,
} from '@thedugout/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FileUp, Plus, Search, Upload } from 'lucide-react';
import { TidyRowsIcon } from '../../components/ui/icons';
import { type ChangeEvent, type FormEvent, useDeferredValue, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { SelectField, TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { PlayerPhoto } from '../../components/ui/PlayerPhoto';
import { RatingBadge } from '../../components/ui/RatingBadge';
import { Sheet } from '../../components/ui/Sheet';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/toast-context';
import { useFieldErrors } from '../../components/ui/useForm';
import { api, ApiError } from '../../lib/api';
import { auctionPath, useAuctionContext, usePlayers } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { profileTags } from '../../lib/player-profile';
import { keys } from '../../lib/query';

const formText = (value: FormDataEntryValue | null) =>
  typeof value === 'string' ? value.trim() : '';

const roleShort: Record<PlayerRole, string> = {
  batter: 'BAT',
  wicket_keeper: 'WK',
  all_rounder: 'AR',
  bowler: 'BOWL',
  goalkeeper: 'GK',
  defender: 'DEF',
  midfielder: 'MID',
  forward: 'FWD',
  coach: 'MGR',
  raider: 'RAID',
  kabaddi_defender: 'DEF',
  kabaddi_all_rounder: 'AR',
  point_guard: 'PG',
  shooting_guard: 'SG',
  small_forward: 'SF',
  power_forward: 'PF',
  center: 'C',
  powerhouse: 'PWR',
  high_flyer: 'FLY',
  technician: 'TEC',
  brawler: 'BRW',
};

const roleTint: Record<PlayerRole, string> = {
  batter: 'bg-paddle/15 text-paddle',
  wicket_keeper: 'bg-ice/15 text-ice',
  all_rounder: 'bg-chalk/10 text-chalk',
  bowler: 'bg-flash/12 text-flash',
  goalkeeper: 'bg-ice/15 text-ice',
  defender: 'bg-flash/12 text-flash',
  midfielder: 'bg-chalk/10 text-chalk',
  forward: 'bg-paddle/15 text-paddle',
  coach: 'bg-chalk/10 text-mist',
  raider: 'bg-paddle/15 text-paddle',
  kabaddi_defender: 'bg-flash/12 text-flash',
  kabaddi_all_rounder: 'bg-chalk/10 text-chalk',
  point_guard: 'bg-paddle/15 text-paddle',
  shooting_guard: 'bg-paddle/15 text-paddle',
  small_forward: 'bg-chalk/10 text-chalk',
  power_forward: 'bg-flash/12 text-flash',
  center: 'bg-ice/15 text-ice',
  powerhouse: 'bg-ice/15 text-ice',
  high_flyer: 'bg-paddle/15 text-paddle',
  technician: 'bg-flash/12 text-flash',
  brawler: 'bg-chalk/10 text-chalk',
};

const SAMPLE_CSV: Record<Sport, string> = {
  cricket: `Name,Role,Country,Capped,Base Price,Set
Asha Rao,WK,India,yes,2 Cr,Marquee
Liam Hart,AR,England,yes,75 L,All-rounders
Kiran Das,BOWL,India,no,30 L,Uncapped`,
  football: `Name,Role,Country,Capped,Base Price,Set
Ana Costa,GK,Portugal,yes,5000000,Goalkeepers
Tom Reyes,DF,Spain,yes,3000000,Defenders
Noah Berg,FW,Sweden,no,1500000,Forwards`,
  kabaddi: `Name,Role,Country,Capped,Base Price,Set
Arjun Rao,Raider,India,yes,30 L,Raiders
Reza Karimi,Defender,Iran,yes,20 L,Defenders
Vikas Singh,All-rounder,India,no,10 L,All-rounders`,
  basketball: `Name,Role,Country,Capped,Base Price,Set
Jalen Cole,PG,United States,yes,4000000,Guards
Marco Silva,SF,Brazil,yes,2500000,Wings
Ivan Petrov,C,Serbia,no,1000000,Bigs`,
  wrestling: `Name,Role,Country,Capped,Base Price,Set
Max Steel,Powerhouse,United States,yes,2 Cr,Main eventers
Kai Storm,High-flyer,Mexico,yes,1 Cr,Main eventers
Rory Vance,Technician,Canada,no,50 L,Rising stars`,
};

function useRefreshPool() {
  const queryClient = useQueryClient();
  const { orgId, auction } = useAuctionContext();
  return () => {
    void queryClient.invalidateQueries({ queryKey: keys.players(orgId, auction.id) });
    void queryClient.invalidateQueries({ queryKey: keys.auction(orgId, auction.id) });
    void queryClient.invalidateQueries({ queryKey: keys.auctions(orgId), exact: true });
  };
}

function ImportPlayers() {
  const { orgId, auction } = useAuctionContext();
  const refresh = useRefreshPool();
  const { notify } = useToast();
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A tidied copy of the sheet, waiting for the organiser to accept it before anything is imported
  const [tidied, setTidied] = useState<TidyResult | null>(null);
  const tidy = useMutation({
    mutationFn: () =>
      api<TidyResult>('POST', `${auctionPath(orgId, auction.id)}/players/import/tidy`, { csv }),
    onSuccess: (outcome) => {
      setTidied(outcome);
      setError(null);
    },
    onError: (failure) =>
      setError(failure instanceof ApiError ? failure.message : 'Could not tidy the sheet'),
  });

  const run = useMutation({
    mutationFn: () =>
      api<ImportResult>('POST', `${auctionPath(orgId, auction.id)}/players/import`, { csv }),
    onSuccess: (outcome) => {
      setResult(outcome);
      setError(null);
      refresh();
      notify(`${outcome.created} added, ${outcome.updated} updated`);
    },
    onError: (failure) =>
      setError(failure instanceof ApiError ? failure.message : 'The import failed'),
  });

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      setError('Keep the file under 1 MB');
      return;
    }
    setFileName(file.name);
    setCsv(await file.text());
    setResult(null);
    setTidied(null);
  }

  return (
    <div className="flex flex-col gap-5">
      <label className="flex cursor-pointer flex-col items-center gap-3 rounded-card bg-pit px-6 py-8 text-center shadow-[inset_0_0_0_1.5px_var(--color-rail-strong)] transition-shadow hover:shadow-[inset_0_0_0_1.5px_var(--color-paddle)] has-[:focus-visible]:shadow-[inset_0_0_0_2px_var(--color-paddle)]">
        <span className="flex size-12 items-center justify-center rounded-full bg-paddle text-paddle-ink">
          <FileUp className="size-6" aria-hidden />
        </span>
        <span className="font-semibold text-chalk">{fileName ?? 'Choose a CSV file'}</span>
        <span className="text-small text-haze">
          Columns: Name, Role, Country, Capped, Base Price, Set. Prices like 2 Cr or 75 L.
        </span>
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(event) => void readFile(event)}
          className="sr-only"
        />
      </label>

      <details className="group text-small text-haze">
        <summary className="cursor-pointer font-semibold text-mist hover:text-chalk">
          Or paste rows
        </summary>
        <textarea
          value={csv}
          onChange={(event) => {
            setCsv(event.target.value);
            setFileName(null);
            setResult(null);
            setTidied(null);
          }}
          rows={6}
          placeholder={SAMPLE_CSV[auction.sport]}
          className="mt-3 w-full rounded-control bg-pit p-3 font-mono text-small text-chalk shadow-[inset_0_0_0_1.5px_var(--color-rail-strong)] placeholder:text-smoke focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle)] focus-visible:outline-none"
        />
      </details>

      <p className="text-small text-haze">
        Importing the same file again changes nothing. Edited rows are updated in place.
      </p>

      {error && <Notice tone="danger">{error}</Notice>}
      {result && (
        <div className="rounded-card bg-pit p-4" role="status">
          <dl className="grid grid-cols-3 gap-3 text-center">
            {(
              [
                ['Added', result.created],
                ['Updated', result.updated],
                ['Unchanged', result.unchanged],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="tag text-haze">{label}</dt>
                <dd className="shout mt-1 text-h2 text-paddle tabular">{value}</dd>
              </div>
            ))}
          </dl>
          {result.errors.length > 0 && (
            <ul className="mt-4 max-h-40 overflow-y-auto border-t border-rail pt-3 text-small">
              {result.errors.map((issue) => (
                <li key={`${issue.row}-${issue.message}`} className="py-0.5 text-flare">
                  <span className="font-mono text-haze">Row {issue.row}</span> {issue.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tidied && (
        <TidyReview
          result={tidied}
          onAccept={() => {
            setCsv(tidied.csv);
            setFileName((name) => (name ? `${name} (tidied)` : name));
            setTidied(null);
            setResult(null);
            notify('Sheet tidied. Check it, then import.');
          }}
          onDismiss={() => setTidied(null)}
        />
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          size="lg"
          className="sm:flex-1"
          disabled={!csv.trim()}
          loading={run.isPending}
          onClick={() => run.mutate()}
          icon={<Upload className="size-5" aria-hidden />}
        >
          Import players
        </Button>
        <Button
          size="lg"
          variant="secondary"
          disabled={!csv.trim() || tidy.isPending}
          loading={tidy.isPending}
          onClick={() => tidy.mutate()}
          icon={<TidyRowsIcon className="size-5" aria-hidden />}
        >
          Tidy this sheet
        </Button>
      </div>
    </div>
  );
}

// What tidying would change, for the organiser to accept or leave. Nothing is imported from here.
function TidyReview({
  result,
  onAccept,
  onDismiss,
}: {
  result: TidyResult;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  const kinds = { column: 'Column', role: 'Role', price: 'Price' } as const;
  if (result.changes.length === 0) {
    return (
      <Notice tone={result.unmatched.length ? 'danger' : 'info'}>
        {result.unmatched.length ? (
          <span className="flex flex-col gap-2">
            Could not tidy this sheet on its own. Fix these by hand:
            <span className="text-small">{result.unmatched.join(' · ')}</span>
          </span>
        ) : (
          'This sheet already reads cleanly. Import it as it is.'
        )}
      </Notice>
    );
  }
  return (
    <section
      aria-label="Suggested changes to the sheet"
      className="flex flex-col gap-4 rounded-card bg-pit p-4 shadow-[inset_0_0_0_1px_var(--color-rail-strong)] motion-safe:animate-[rise_220ms_var(--ease-snap)]"
    >
      <p className="font-semibold text-chalk">
        {result.changes.length} {result.changes.length === 1 ? 'change' : 'changes'} to check
      </p>
      <ul className="flex max-h-56 flex-col gap-1.5 overflow-y-auto text-small">
        {result.changes.map((change) => (
          <li key={`${change.kind}-${change.from}`} className="flex flex-wrap items-center gap-2">
            <span className="tag w-16 shrink-0 text-haze">{kinds[change.kind]}</span>
            <span className="font-mono text-mist">{change.from}</span>
            <ArrowRight aria-hidden className="size-3.5 text-haze" />
            <span className="font-semibold text-chalk">{change.to}</span>
            {change.kind !== 'column' && (
              <span className="text-haze tabular">
                {change.count} {change.count === 1 ? 'row' : 'rows'}
              </span>
            )}
          </li>
        ))}
      </ul>
      {result.unmatched.length > 0 && (
        <p className="text-small text-flare">
          Still to fix by hand: {result.unmatched.join(' · ')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onAccept}>
          Use the tidied sheet
        </Button>
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Keep mine
        </Button>
      </div>
    </section>
  );
}

function AddPlayer({ onDone }: { onDone: () => void }) {
  const { orgId, auction } = useAuctionContext();
  const refresh = useRefreshPool();
  const { notify } = useToast();
  const { fields, formError, validate, fromError } = useFieldErrors();
  // Rupee prices are typed in lakhs, the rest in millions
  const priceUnit =
    auction.rules.currency === 'INR'
      ? { value: 100_000, label: 'lakh' }
      : { value: 1_000_000, label: 'million' };

  const add = useMutation({
    mutationFn: (input: unknown) =>
      api<{ player: PlayerSummary }>('POST', `${auctionPath(orgId, auction.id)}/players`, input),
    onSuccess: ({ player }) => {
      refresh();
      notify(`${player.name} added as lot ${player.lot}`);
      onDone();
    },
    onError: fromError,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const typed = Number(data.get('basePrice'));
    const input = validate(playerInputSchema, {
      name: data.get('name'),
      role: data.get('role'),
      country: data.get('country'),
      capped: data.get('capped') === 'on',
      basePrice:
        Number.isFinite(typed) && typed > 0 ? Math.round(typed * priceUnit.value) : undefined,
      setName: formText(data.get('setName')) || null,
    });
    if (input) add.mutate(input);
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <TextField label="Name" name="name" error={fields.name} autoFocus />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Role"
          name="role"
          defaultValue={rolesBySport[auction.sport][0]}
          error={fields.role}
        >
          {rolesBySport[auction.sport].map((role) => (
            <option key={role} value={role}>
              {playerRoleLabels[role]}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Country"
          name="country"
          defaultValue={auction.rules.homeCountry}
          error={fields.country}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={`Base price (${priceUnit.label})`}
          name="basePrice"
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          defaultValue={auction.sport === 'cricket' ? 30 : 1}
          hint={
            auction.rules.currency === 'INR'
              ? '200 = ₹2 Cr'
              : `2.5 = ${formatMoney(2_500_000, auction.rules.currency)}`
          }
          error={fields.basePrice}
        />
        <TextField
          label="Set"
          name="setName"
          placeholder={
            {
              cricket: 'Batters',
              football: 'Forwards',
              kabaddi: 'Raiders',
              basketball: 'Guards',
              wrestling: 'Main eventers',
            }[auction.sport]
          }
          error={fields.setName}
        />
      </div>
      <label className="flex items-center gap-3 text-body text-mist">
        <input type="checkbox" name="capped" className="size-5 accent-paddle" />
        Has played for their country (capped)
      </label>
      {formError && <Notice tone="danger">{formError}</Notice>}
      <Button type="submit" size="lg" loading={add.isPending}>
        Add player
      </Button>
    </form>
  );
}

export function PlayersPage() {
  const { format: money } = useMoney();
  const { orgId, auction, canManage } = useAuctionContext();
  const [role, setRole] = useState<PlayerRole | undefined>();
  const [search, setSearch] = useState('');
  const q = useDeferredValue(search.trim());
  const players = usePlayers(orgId, auction.id, { role, q: q || undefined });
  const [sheet, setSheet] = useState<'import' | 'add' | null>(null);
  const editable = canManage && auction.status === 'draft';
  const rows = players.data?.pages.flatMap((page) => page.players) ?? [];

  const chips: { value: PlayerRole | undefined; label: string; count: number }[] = [
    { value: undefined, label: 'All', count: auction.pool.total },
    ...rolesBySport[auction.sport].map((value) => ({
      value,
      label: playerRoleLabels[value],
      count: auction.pool.byRole[value],
    })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label="Filter by role"
          className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]"
        >
          {chips.map((chip) => {
            const active = chip.value === role;
            return (
              <button
                key={chip.label}
                type="button"
                aria-pressed={active}
                onClick={() => setRole(chip.value)}
                className={cn(
                  'flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-small font-bold whitespace-nowrap transition-[background-color,color,transform,translate,scale,rotate] duration-200 ease-snap active:scale-95',
                  active
                    ? 'bg-chalk text-void'
                    : 'bg-deck text-mist shadow-[inset_0_0_0_1px_var(--color-rail)] hover:text-chalk',
                )}
              >
                {chip.label}
                <span className={cn('tabular', active ? 'text-void/60' : 'text-smoke')}>
                  {chip.count}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <label className="relative flex-1 lg:w-64 lg:flex-none">
            <span className="sr-only">Search players</span>
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-haze"
            />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search players"
              className="h-11 w-full rounded-full bg-pit pr-4 pl-10 text-body text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] placeholder:text-smoke focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle)] focus-visible:outline-none"
            />
          </label>
          {editable && (
            <>
              <Button
                variant="secondary"
                onClick={() => setSheet('import')}
                icon={<Upload className="size-4" aria-hidden />}
              >
                <span className="max-sm:sr-only">Import</span>
              </Button>
              <Button
                onClick={() => setSheet('add')}
                icon={<Plus className="size-4" aria-hidden />}
              >
                <span className="max-sm:sr-only">Add</span>
              </Button>
            </>
          )}
        </div>
      </div>

      <p className="text-small text-haze">
        {auction.pool.total} players · {auction.pool.overseas} overseas · {auction.pool.capped}{' '}
        capped
      </p>

      {players.isPending ? (
        <p className="flex items-center gap-3 text-mist">
          <Spinner /> Loading players…
        </p>
      ) : players.isError ? (
        <Notice tone="danger">Could not load players.</Notice>
      ) : rows.length === 0 ? (
        <div className="glass rounded-card p-8 text-center">
          <p className="shout text-h3">{q || role ? 'No matches' : 'The pool is empty'}</p>
          <p className="mt-2 text-body text-haze">
            {q || role
              ? 'Try another name or role.'
              : editable
                ? 'Import a CSV or add players one by one.'
                : 'Players appear here once an organiser adds them.'}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-card bg-deck shadow-[inset_0_0_0_1px_var(--color-rail)]">
          <div className="hidden grid-cols-[3.5rem_minmax(0,1fr)_6rem_9rem_3.5rem_7rem] gap-4 border-b border-rail px-5 py-3 md:grid">
            {['Lot', 'Player', 'Role', 'Country', 'Rating', 'Base'].map((label) => (
              <span key={label} className={cn('tag text-haze', label === 'Base' && 'text-right')}>
                {label}
              </span>
            ))}
          </div>
          <ol className="stagger divide-y divide-rail">
            {rows.map((player) => (
              <li
                key={player.id}
                className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3 transition-colors hover:bg-stand/40 md:grid-cols-[3.5rem_minmax(0,1fr)_6rem_9rem_3.5rem_7rem]"
              >
                <span className="font-mono text-small text-smoke tabular">
                  {String(player.lot).padStart(3, '0')}
                </span>
                <span className="flex min-w-0 items-center gap-3">
                  <PlayerPhoto name={player.name} imageUrl={player.imageUrl} className="size-10" />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-chalk">{player.name}</span>
                    <span className="flex items-center gap-2 text-small text-haze">
                      {[
                        player.setName ?? 'No set',
                        ...profileTags(player.role, player.stats, {
                          rating: player.rating,
                          overseas: player.overseas,
                        }).slice(0, 4),
                      ].join(' · ')}
                      {!player.capped && <span className="tag text-ice">Uncapped</span>}
                      <RatingBadge
                        rating={player.rating}
                        className="size-6 text-caption md:hidden"
                      />
                    </span>
                  </span>
                </span>
                <span className="justify-self-end md:justify-self-start">
                  <span
                    className={cn(
                      'tag inline-flex h-6 items-center rounded-full px-2.5 font-bold',
                      roleTint[player.role],
                    )}
                    title={playerRoleLabels[player.role]}
                  >
                    {roleShort[player.role]}
                  </span>
                </span>
                <span className="col-start-2 flex items-center gap-2 text-small text-mist md:col-start-auto">
                  {player.country}
                  {player.overseas && (
                    <span className="tag rounded-full bg-ice/15 px-2 py-0.5 text-ice">OS</span>
                  )}
                </span>
                <span className="hidden md:block">
                  <RatingBadge rating={player.rating} className="size-8 text-small" />
                </span>
                <span className="shout col-start-3 row-start-2 text-right text-body text-paddle tabular md:col-start-auto md:row-start-auto">
                  {money(player.basePrice)}
                </span>
              </li>
            ))}
          </ol>
          {players.hasNextPage && (
            <div className="border-t border-rail p-4 text-center">
              <Button
                variant="ghost"
                loading={players.isFetchingNextPage}
                onClick={() => void players.fetchNextPage()}
              >
                Load more
              </Button>
            </div>
          )}
        </div>
      )}

      <Sheet
        open={sheet === 'import'}
        onOpenChange={(open) => setSheet(open ? 'import' : null)}
        title="Import players"
        description="Add or update the pool from a spreadsheet saved as CSV."
      >
        <ImportPlayers />
      </Sheet>
      <Sheet
        open={sheet === 'add'}
        onOpenChange={(open) => setSheet(open ? 'add' : null)}
        title="Add a player"
      >
        <AddPlayer onDone={() => setSheet(null)} />
      </Sheet>
    </div>
  );
}
