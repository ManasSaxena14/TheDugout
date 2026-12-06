import {
  type AuctionDetail,
  type AuctionPreset,
  bidClockOptions,
  can,
  createAuctionRequestSchema,
  createOrganizationRequestSchema,
  formatMoney,
  type OrganizationDetail,
  type RoomPlan,
} from '@thedugout/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Plus } from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  ClockChips,
  FormatPicker,
  FranchisePicker,
  OverseasStepper,
  Switch,
} from '../../components/auctions/SetupControls';
import { DescribeRoom } from '../../components/auctions/DescribeRoom';
import { ScratchRoomFields } from '../../components/auctions/ScratchRoom';
import { Button } from '../../components/ui/Button';
import { CompetitionLogo } from '../../components/ui/CompetitionLogo';
import { Crest } from '../../components/ui/Crest';
import { SelectField, TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { Spinner } from '../../components/ui/Spinner';
import { useFieldErrors } from '../../components/ui/useForm';
import { api, ApiError } from '../../lib/api';
import { auctionPath, usePresetCatalogue } from '../../lib/auctions';
import { useCurrentUser } from '../../lib/auth';
import { cn } from '../../lib/cn';
import { defaultChoices, type RoomChoices } from '../../lib/room-choices';
import { applyPlan, defaultScratch, scratchBody } from '../../lib/scratch-room';
import { defaultPlan, type RunKind, runsTournament } from '../../lib/tournament';
import { TournamentChoice } from '../../components/auctions/TournamentChoice';
import { useOrganizations } from '../../lib/organizations';
import { keys } from '../../lib/query';
import { useTitle } from '../../lib/useTitle';
import { BracketIcon } from '../../components/ui/icons';

const NEW_LEAGUE = 'new';
const SCRATCH = 'scratch';

// Starting an auction: pick a league, then set the room up in that league's control room. With
// nothing ready-made installed, the control room opens straight away for an empty auction.
export function NewAuctionPage() {
  const [params] = useSearchParams();
  const catalogue = usePresetCatalogue();
  const organizations = useOrganizations();
  const chosen = params.get('preset');

  if (organizations.isPending || catalogue.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Loading…
      </p>
    );
  }
  if (organizations.isError || catalogue.isError) {
    return <Notice tone="danger">Could not load this page. Refresh to try again.</Notice>;
  }

  const presets = catalogue.data.presets;
  const preset = presets.find((item) => item.id === chosen);
  if (preset) return <ControlRoomPage key={preset.id} preset={preset} />;
  if (chosen === SCRATCH || presets.length === 0) return <ControlRoomPage preset={null} />;
  return <LeaguePicker presets={presets} />;
}

function LeaguePicker({ presets }: { presets: AuctionPreset[] }) {
  useTitle('Choose a league');
  return (
    <div className="flex flex-col gap-10">
      <div>
        <BackLink to="/">All auctions</BackLink>
        <h1 className="shout headline-sheen mt-5 text-[clamp(2rem,6vw,3.5rem)] leading-[0.92]">
          Choose a league
        </h1>
        <p className="mt-4 max-w-xl text-lead text-mist">
          Each league opens its own control room: pick your franchise, a format and the rules of the
          room.
        </p>
        <Link
          to={`?preset=${SCRATCH}&kind=tournament`}
          className="mt-4 inline-flex min-h-11 items-center gap-2 text-small font-semibold text-ice transition-colors hover:text-chalk"
        >
          <BracketIcon aria-hidden className="size-4" />
          Or skip the auction and run a tournament with your own teams
        </Link>
      </div>
      <ul className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {presets.map((preset) => (
          <li key={preset.id}>
            <Link
              to={`?preset=${preset.id}`}
              className="spotlight group flex h-full flex-col gap-4 rounded-card bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] transition-[box-shadow,transform,translate,scale,rotate] duration-200 ease-snap hover:-translate-y-[3px] hover:shadow-[inset_0_0_0_1px_var(--color-rail-strong)] active:translate-y-0 active:scale-[0.98]"
            >
              <span className="flex items-center gap-3">
                <CompetitionLogo src={preset.logoUrl} name={preset.name} className="size-12" />
                <span className="min-w-0">
                  <span className="shout block text-body leading-tight">{preset.name}</span>
                  <span
                    className="tag mt-1 block"
                    style={{ color: preset.featured?.accent ?? 'var(--color-ice)' }}
                  >
                    {preset.franchiseCount} teams · {preset.playerCount} players
                  </span>
                </span>
              </span>
              <span className="line-clamp-3 text-small text-haze">
                {preset.featured?.tagline ?? preset.description}
              </span>
              <span className="mt-auto flex items-center justify-between">
                <span className="flex -space-x-2">
                  {preset.crests.slice(0, 5).map((team) => (
                    <Crest key={team.code} franchise={team} className="size-8 ring-2 ring-deck" />
                  ))}
                </span>
                <ArrowRight
                  className="size-5 text-mist transition-transform duration-200 ease-snap group-hover:translate-x-1 group-hover:text-paddle"
                  aria-hidden
                />
              </span>
            </Link>
          </li>
        ))}
        <li>
          <Link
            to={`?preset=${SCRATCH}`}
            className="flex h-full min-h-40 flex-col justify-center gap-1 rounded-card p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] transition-colors duration-200 hover:bg-deck"
          >
            <span className="shout text-body">Start from scratch</span>
            <span className="text-small text-haze">
              Default rules. Add your own teams, import your own players.
            </span>
          </Link>
        </li>
        <li>
          <Link
            to={`?preset=${SCRATCH}&kind=tournament`}
            className="group flex h-full min-h-40 flex-col justify-center gap-1 rounded-card p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] transition-colors duration-200 hover:bg-deck"
          >
            <BracketIcon
              aria-hidden
              className="mb-2 size-6 text-haze transition-colors duration-200 group-hover:text-paddle"
            />
            <span className="shout text-body">Tournament only</span>
            <span className="text-small text-haze">
              No auction. Enter your teams, pick a format and start scoring.
            </span>
          </Link>
        </li>
      </ul>
    </div>
  );
}

function BackLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-11 items-center gap-2 text-small font-semibold text-haze transition-colors hover:text-chalk"
    >
      <ArrowLeft className="size-4" aria-hidden /> {children}
    </Link>
  );
}

function ControlRoomPage({ preset }: { preset: AuctionPreset | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: user } = useCurrentUser();
  const organizations = useOrganizations();
  const catalogue = usePresetCatalogue();
  const { fields, formError, validate, fromError, setFormError } = useFieldErrors();

  const [choices, setChoices] = useState<RoomChoices | null>(() =>
    preset ? defaultChoices(preset) : null,
  );
  const [scratch, setScratch] = useState(defaultScratch);
  const [params] = useSearchParams();
  const [kind, setKind] = useState<RunKind>(() =>
    params.get('kind') === 'tournament' ? 'tournament_only' : 'auction',
  );
  // A tournament on its own: no auction, so none of the room's rules are asked for
  const only = kind === 'tournament_only';
  useTitle(
    preset ? `${preset.name} control room` : only ? 'Create a tournament' : 'Create an auction',
  );
  const sport = preset?.sport ?? scratch.sport;
  const [plan, setPlan] = useState(() => defaultPlan(sport));
  const [name, setName] = useState<string | null>(null);
  const [leagueId, setLeagueId] = useState<string | null>(null);
  const [leagueName, setLeagueName] = useState('');
  const [leagueError, setLeagueError] = useState<string | undefined>();
  // Whether the league already exists by the time the auction is created
  const createdLeague = useRef(true);

  const leagues = (organizations.data ?? []).filter((org) => can(org.role, 'auctions:manage'));
  const league = leagueId ?? leagues[0]?.id ?? NEW_LEAGUE;
  const mode = preset?.modes.find((item) => item.mode === choices?.mode);
  const team = preset?.teams.find((item) => item.code === choices?.franchiseCode);
  const squadLimit = mode?.squadMax ?? 0;
  const auctionName =
    name ??
    (preset
      ? only
        ? `${preset.name} tournament`
        : `${preset.name}${mode ? ` · ${mode.label}` : ''}`
      : '');
  const firstName = user?.displayName.split(' ')[0] ?? 'My';
  const update = (patch: Partial<RoomChoices>) =>
    setChoices((current) => (current ? { ...current, ...patch } : current));

  // A described room fills whichever form this page shows; the clock snaps to a choice it offers
  function fillFromPlan(plan: RoomPlan) {
    const seconds =
      plan.bidSeconds === undefined
        ? undefined
        : [...bidClockOptions].sort(
            (a, b) => Math.abs(a - plan.bidSeconds!) - Math.abs(b - plan.bidSeconds!),
          )[0];
    const snapped = { ...plan, bidSeconds: seconds };
    if (plan.name) setName(plan.name);
    if (!preset) {
      setScratch((current) => applyPlan(current, snapped));
      return;
    }
    const nextMode = preset.modes.find((item) => item.mode === plan.mode);
    setChoices((current) => {
      if (!current) return current;
      const limit = nextMode?.squadMax ?? squadLimit;
      return {
        ...current,
        ...(nextMode ? { mode: nextMode.mode } : {}),
        ...(plan.franchiseCode !== undefined ? { franchiseCode: plan.franchiseCode } : {}),
        ...(seconds !== undefined ? { bidSeconds: seconds } : {}),
        ...(plan.unsoldReturn !== undefined ? { unsoldReturn: plan.unsoldReturn } : {}),
        ...(plan.hideUpcoming !== undefined ? { hideUpcoming: plan.hideUpcoming } : {}),
        ...(plan.overseasMax !== undefined
          ? { overseasMax: plan.overseasMax === null ? null : Math.min(plan.overseasMax, limit) }
          : {}),
      };
    });
    if (nextMode && !plan.name) setName(null);
  }

  const create = useMutation({
    mutationFn: async (input: { league: string; leagueName: string; body: object }) => {
      let orgId = input.league;
      createdLeague.current = orgId !== NEW_LEAGUE;
      if (orgId === NEW_LEAGUE) {
        orgId = (
          await api<{ organization: OrganizationDetail }>('POST', '/api/orgs', {
            name: input.leagueName,
          })
        ).organization.id;
      }
      createdLeague.current = true;
      const { auction } = await api<{ auction: AuctionDetail }>(
        'POST',
        auctionPath(orgId),
        input.body,
      );
      return { orgId, auction };
    },
    // Leave first: refreshing the lists re-renders this page and would swallow the navigation
    onSuccess: async ({ orgId, auction }) => {
      await navigate(`/orgs/${orgId}/auctions/${auction.id}`);
      void queryClient.invalidateQueries({ queryKey: keys.organizations });
      void queryClient.invalidateQueries({ queryKey: keys.auctions(orgId) });
    },
    onError: (error) => {
      // A rejected league name and a rejected auction name both come back as "name"
      if (error instanceof ApiError && error.fields.name && createdLeague.current === false) {
        setLeagueError(error.fields.name);
        return;
      }
      fromError(error);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setLeagueError(undefined);
    const resolvedLeague =
      league === NEW_LEAGUE ? leagueName.trim() || `${firstName}'s league` : '';
    if (league === NEW_LEAGUE) {
      const check = createOrganizationRequestSchema.safeParse({ name: resolvedLeague });
      if (!check.success) {
        setLeagueError(check.error.issues[0]?.message);
        return;
      }
    }
    const parsed = validate(createAuctionRequestSchema, {
      name: auctionName,
      ...(only
        ? {
            kind: 'tournament',
            ...(preset ? { presetId: preset.id } : scratchBody(scratch)),
          }
        : preset && choices
          ? {
              presetId: preset.id,
              mode: choices.mode,
              ...(choices.franchiseCode ? { franchiseCode: choices.franchiseCode } : {}),
              settings: {
                bidSeconds: choices.bidSeconds,
                unsoldReturn: choices.unsoldReturn,
                hideUpcoming: choices.hideUpcoming,
                overseasMax: choices.overseasMax,
              },
            }
          : scratchBody(scratch)),
      ...(runsTournament(kind) ? { tournament: plan } : {}),
    });
    if (parsed) create.mutate({ league, leagueName: resolvedLeague, body: parsed });
  }

  const showPicker = (catalogue.data?.presets.length ?? 0) > 0;

  return (
    <div className="flex flex-col gap-8">
      <header>
        <BackLink to={showPicker ? '/auctions/new' : '/'}>
          {showPicker ? 'All leagues' : 'All auctions'}
        </BackLink>
        <div className="mt-4 flex items-center gap-4">
          {preset && (
            <CompetitionLogo
              src={preset.logoUrl}
              name={preset.name}
              className="size-14 sm:size-16"
            />
          )}
          <div className="min-w-0">
            <p className="tag text-ice">Control room</p>
            <h1 className="shout mt-1 text-[clamp(1.75rem,5vw,3rem)] leading-[0.92]">
              {preset?.name ?? (only ? 'Create your tournament' : 'Create your auction')}
            </h1>
          </div>
        </div>
        {preset && (
          <p className="mt-3 text-small text-haze tabular">
            {preset.franchiseCount} teams{only ? '' : ` · ${preset.playerCount} players`}
          </p>
        )}
      </header>

      <form
        noValidate
        onSubmit={submit}
        className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_23rem] xl:gap-10"
      >
        <div className="flex min-w-0 flex-col gap-10">
          <TournamentChoice
            kind={kind}
            onKind={setKind}
            plan={plan}
            onPlan={setPlan}
            sport={sport}
          />
          {!only && (
            <DescribeRoom
              presetId={preset?.id}
              placeholder={
                preset
                  ? `Mini auction, I'll run ${preset.teams[0]?.name ?? 'a team'}, 15 second clock`
                  : '8 teams, ₹100 Cr purse, 18 players each, 15 second clock'
              }
              onPlan={fillFromPlan}
            />
          )}
          {preset && only && <PresetTeams preset={preset} />}
          {preset && choices && !only && (
            <>
              <FranchisePicker
                preset={preset}
                value={choices.franchiseCode}
                onChange={(franchiseCode) => update({ franchiseCode })}
              />
              <FormatPicker
                preset={preset}
                value={choices.mode}
                onChange={(next) => {
                  update({
                    mode: next.mode,
                    overseasMax:
                      choices.overseasMax === null
                        ? null
                        : Math.min(next.overseasMax, next.squadMax),
                  });
                  setName(null);
                }}
              />
            </>
          )}
          {!preset && (
            <ScratchRoomFields
              plan={scratch}
              onChange={setScratch}
              errors={fields}
              teamsOnly={only}
            />
          )}
        </div>

        <aside className="glass flex flex-col gap-6 rounded-sheet p-5 sm:p-6 lg:sticky lg:top-24">
          <h2 className="tag text-mist">
            {only ? 'Your tournament' : preset ? '03 · Your room' : 'Your room'}
          </h2>

          {preset && choices && mode && !only && (
            <div aria-live="polite" className="flex items-center gap-3 rounded-card bg-pit/60 p-3">
              {/* Keyed so the crest and summary pop in when the team or format changes */}
              {team ? (
                <Crest
                  key={team.code}
                  franchise={team}
                  className="size-12 motion-safe:animate-[pop_var(--duration-state)_var(--ease-spring)]"
                />
              ) : (
                <span className="flex size-12 items-center justify-center rounded-[30%] bg-stand text-caption text-haze">
                  Host
                </span>
              )}
              <div
                key={`${team?.code ?? 'host'}-${mode.mode}`}
                className="min-w-0 motion-safe:animate-[pop_var(--duration-state)_var(--ease-snap)]"
              >
                <p className="truncate text-body font-semibold">
                  {team?.name ?? 'Running the room'}
                </p>
                <p className="text-small text-haze tabular">
                  {mode.label} · {formatMoney(mode.purse, preset.currency)} ·{' '}
                  {mode.poolSize ?? preset.playerCount} players
                </p>
              </div>
            </div>
          )}

          {preset && choices && mode && !only && (
            <>
              <ClockChips
                value={choices.bidSeconds}
                onChange={(bidSeconds) => update({ bidSeconds })}
              />
              <div className="flex flex-col gap-3">
                <Switch
                  label="Unsold come back"
                  hint="Unsold players return for another round at the end."
                  checked={choices.unsoldReturn}
                  onChange={(unsoldReturn) => update({ unsoldReturn })}
                />
                <Switch
                  label="Hide upcoming players"
                  hint="Players are called at random; bidders see only who has been called."
                  checked={choices.hideUpcoming}
                  onChange={(hideUpcoming) => update({ hideUpcoming })}
                />
              </div>
              <OverseasStepper
                value={choices.overseasMax}
                usual={Math.min(mode.overseasMax, squadLimit)}
                squadMax={squadLimit}
                onChange={(overseasMax) => update({ overseasMax })}
              />
            </>
          )}

          <div
            className={cn('flex flex-col gap-4', preset && !only && 'border-t border-rail pt-5')}
          >
            <TextField
              label={only ? 'Tournament name' : 'Auction name'}
              value={auctionName}
              onChange={(event) => setName(event.target.value)}
              placeholder={only ? 'Summer cup 2026' : 'Season 2026 auction'}
              error={fields.name}
            />
            {leagues.length > 0 && (
              <SelectField
                label="League"
                value={league}
                onChange={(event) => setLeagueId(event.target.value)}
                hint={
                  only
                    ? 'The people who will follow this tournament.'
                    : 'The people who will run and bid in this auction.'
                }
              >
                {leagues.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
                <option value={NEW_LEAGUE}>Create a new league…</option>
              </SelectField>
            )}
            {league === NEW_LEAGUE && (
              <TextField
                label="New league name"
                value={leagueName}
                onChange={(event) => setLeagueName(event.target.value)}
                placeholder={`${firstName}'s league`}
                hint="You can rename it later and invite people once the auction exists."
                error={leagueError}
              />
            )}
          </div>

          {formError && <Notice tone="danger">{formError}</Notice>}
          <Button
            type="submit"
            size="lg"
            loading={create.isPending}
            icon={<Plus className="size-5" aria-hidden />}
          >
            {only
              ? 'Create tournament'
              : kind === 'tournament'
                ? 'Create auction and tournament'
                : 'Create room'}
          </Button>
          <p className="-mt-2 text-caption text-haze">
            {only
              ? 'The fixtures are ready the moment it is created. Players can be added to each side as you score.'
              : 'Invite people from the setup room. Teams nobody runs can take floor bids from the auctioneer.'}
          </p>
        </aside>
      </form>
    </div>
  );
}

// A ready-made league played as a tournament: every one of its teams takes part
function PresetTeams({ preset }: { preset: AuctionPreset }) {
  return (
    <section aria-labelledby="preset-teams" className="flex flex-col gap-4">
      <h2 id="preset-teams" className="tag text-mist">
        The teams · {preset.teams.length}
      </h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {preset.teams.map((team) => (
          <li
            key={team.code}
            className="flex min-h-14 items-center gap-3 rounded-card bg-deck px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-rail)]"
          >
            <Crest franchise={team} className="size-9" />
            <span className="min-w-0 truncate text-small font-semibold">{team.name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
