import { dependencyNames, type DependencyName } from '@leagueforge/shared';
import { cn } from '../../lib/cn';
import { useReadiness, type ReadinessState } from './useReadiness';

const labels: Record<DependencyName, string> = { postgres: 'PostgreSQL', redis: 'Redis' };

function summarize(state: ReadinessState): string {
  if (state.kind === 'loading') return 'Checking services';
  if (state.kind === 'unreachable') return 'The server cannot be reached';
  if (state.report.status === 'draining') return 'Moving to another server';
  return state.report.status === 'ok' ? 'All services operational' : 'Some services are down';
}

export function SystemStatus() {
  const state = useReadiness();
  const healthy = state.kind === 'loaded' && state.report.status === 'ok';

  return (
    <section aria-labelledby="system-status" className="max-w-xl">
      <h2 id="system-status" className="tag text-haze">
        System status
      </h2>
      <p role="status" className="mt-3 flex items-center gap-3 shout text-h2">
        <span
          aria-hidden
          className={cn(
            'size-2.5 rounded-full',
            state.kind === 'loading' ? 'bg-fog' : healthy ? 'bg-paddle' : 'bg-leather',
          )}
        />
        {summarize(state)}
      </p>

      {state.kind === 'loaded' && (
        <>
          <ul className="mt-6 border-t border-rail">
            {dependencyNames.map((name) => {
              const { status, latencyMs } = state.report.dependencies[name];
              return (
                <li
                  key={name}
                  className="flex items-center justify-between border-b border-rail py-3"
                >
                  <span className="text-chalk">{labels[name]}</span>
                  <span
                    className={cn(
                      'font-mono text-small tabular',
                      status === 'up' ? 'text-paddle' : 'text-flare',
                    )}
                  >
                    {status === 'up' ? `Up · ${latencyMs} ms` : 'Down'}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 font-mono text-caption text-haze tabular">
            Last checked at {new Date(state.report.checkedAt).toLocaleTimeString()}
          </p>
        </>
      )}
    </section>
  );
}
