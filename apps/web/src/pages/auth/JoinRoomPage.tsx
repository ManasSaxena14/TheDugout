import { joinRoomRequestSchema, type RoomPreview } from '@leagueforge/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button } from '../../components/ui/Button';
import { CompetitionLogo } from '../../components/ui/CompetitionLogo';
import { Crest } from '../../components/ui/Crest';
import { TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { Spinner } from '../../components/ui/Spinner';
import { useFieldErrors } from '../../components/ui/useForm';
import { api, ApiError } from '../../lib/api';
import { useCurrentUser } from '../../lib/auth';
import { cn } from '../../lib/cn';
import { startGuestSession } from '../../lib/neon';
import { keys } from '../../lib/query';
import { useTitle } from '../../lib/useTitle';

// The page a room's share link opens: who is hosting, which teams are still open, and a name to
// join under. Someone without an account joins as a guest in one step.
export function JoinRoomPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: user, isPending: userPending } = useCurrentUser();
  const { fields, formError, validate, fromError, setFormError } = useFieldErrors();
  const [name, setName] = useState<string | null>(null);
  const [teamId, setTeamId] = useState<string | null>(null);

  const room = useQuery({
    queryKey: ['room', code],
    retry: false,
    queryFn: async () => (await api<{ room: RoomPreview }>('GET', `/api/rooms/${code}`)).room,
  });
  useTitle(room.data ? `Join ${room.data.name}` : 'Join a room');

  const join = useMutation({
    mutationFn: async (input: { displayName: string; franchiseId: string | null }) => {
      if (!user) {
        await startGuestSession();
        await queryClient.invalidateQueries({ queryKey: keys.me });
      }
      return api<{ orgId: string; auctionId: string }>('POST', `/api/rooms/${code}/join`, input);
    },
    onSuccess: async ({ orgId, auctionId }) => {
      await queryClient.invalidateQueries({ queryKey: keys.organizations });
      await queryClient.invalidateQueries({ queryKey: keys.me });
      await navigate(`/orgs/${orgId}/auctions/${auctionId}`, { replace: true });
    },
    // A guest pass that could not be issued is not an API error, but its message still helps
    onError: (error) =>
      error instanceof ApiError ? fromError(error) : setFormError(error.message),
  });

  if (room.isPending || userPending) {
    return (
      <AuthLayout title="Opening the room">
        <p className="flex items-center gap-3 text-mist">
          <Spinner /> One moment…
        </p>
      </AuthLayout>
    );
  }
  if (room.isError) {
    return (
      <AuthLayout title="Room not found">
        <Notice tone="danger">
          {room.error instanceof ApiError
            ? room.error.message
            : 'Could not open this room. Check your connection and try again.'}
        </Notice>
        <Link
          to="/"
          className="mt-6 block text-small text-paddle underline-offset-4 hover:underline"
        >
          Go to LeagueForge
        </Link>
      </AuthLayout>
    );
  }

  const data = room.data;
  const displayName = name ?? (user && !user.guest ? user.displayName : '');
  const openTeams = data.teams.filter((team) => !team.owner).length;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = validate(joinRoomRequestSchema, { displayName, franchiseId: teamId });
    if (input) join.mutate(input);
  }

  return (
    <AuthLayout
      title={`Join ${data.name}`}
      intro={
        <span className="flex items-center gap-3">
          <CompetitionLogo
            src={data.competitionLogoUrl}
            name={data.name}
            className="size-10 shrink-0"
          />
          <span>
            Hosted by <span className="text-chalk">{data.organizationName}</span>.{' '}
            {data.open
              ? openTeams > 0
                ? `${openTeams} of ${data.teams.length} teams are still open.`
                : 'Every team has an owner, so you can join to watch.'
              : 'The bidding has started, so you can join to watch.'}
          </span>
        </span>
      }
    >
      <form noValidate onSubmit={submit} className="flex flex-col gap-6">
        <TextField
          label="Your name"
          value={displayName}
          onChange={(event) => setName(event.target.value)}
          error={fields.displayName}
          autoComplete="nickname"
          maxLength={40}
          hint="Everyone in the room sees this on your team."
          autoFocus
        />

        {data.open && data.teams.length > 0 && (
          <fieldset>
            <legend className="tag text-mist">Pick your team</legend>
            <div className="mt-3 grid max-h-[22rem] grid-cols-2 gap-2 overflow-y-auto p-0.5 sm:grid-cols-3">
              {data.teams.map((team) => {
                const taken = Boolean(team.owner);
                const selected = teamId === team.id;
                return (
                  <label
                    key={team.id}
                    className={cn(
                      'relative flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-card px-2 py-3 text-center',
                      'transition-[box-shadow,background-color,transform,translate,scale,rotate] duration-150 ease-snap',
                      'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-paddle',
                      taken
                        ? 'cursor-not-allowed opacity-45 shadow-[inset_0_0_0_1px_var(--color-rail)]'
                        : selected
                          ? 'cursor-pointer bg-paddle/10 shadow-[inset_0_0_0_2px_var(--color-paddle)] active:scale-[0.97]'
                          : 'cursor-pointer bg-deck shadow-[inset_0_0_0_1px_var(--color-rail)] hover:bg-stand active:scale-[0.97]',
                    )}
                  >
                    <input
                      type="radio"
                      name="team"
                      disabled={taken}
                      checked={selected}
                      onChange={() => setTeamId(team.id)}
                      onClick={() => selected && setTeamId(null)}
                      className="sr-only"
                    />
                    <Crest franchise={team} className="size-10" />
                    <span className="shout text-small leading-none">{team.code}</span>
                    <span className="line-clamp-1 text-caption text-haze">
                      {team.owner ? team.owner : 'Open'}
                    </span>
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-paddle text-paddle-ink">
                        <Check className="size-3.5" aria-hidden />
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            <p className="mt-2 text-caption text-haze">
              You can also pick or change your team later, until the bidding starts.
            </p>
          </fieldset>
        )}

        {(formError || fields.franchiseId) && (
          <Notice tone="danger">{fields.franchiseId ?? formError}</Notice>
        )}

        <div className="flex flex-col gap-3">
          <Button type="submit" size="lg" loading={join.isPending} className="w-full">
            {teamId ? 'Join and take this team' : 'Join the room'}
          </Button>
          {user ? (
            <p className="text-small text-haze">
              {user.guest ? 'Joining as a guest.' : `Signed in as ${user.email}.`}
            </p>
          ) : (
            <p className="text-small text-haze">
              No account needed: you join as a guest for the day.{' '}
              <Link
                to={`/sign-in?next=${encodeURIComponent(`/join/${code}`)}`}
                className="text-paddle underline-offset-4 hover:underline"
              >
                Sign in instead
              </Link>
            </p>
          )}
        </div>
      </form>
    </AuthLayout>
  );
}
