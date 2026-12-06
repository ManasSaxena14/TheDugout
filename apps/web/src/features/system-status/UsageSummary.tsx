import type { UsageMonth, UsageReport } from '@thedugout/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

const monthName = (month: string, style: 'short' | 'long' = 'short') =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, {
    month: style,
    year: style === 'long' ? 'numeric' : undefined,
    timeZone: 'UTC',
  });

// How much the app is used: auctions run each month, and how many leagues come back for another.
// Counts across all leagues, so nothing here identifies anyone.
export function UsageSummary() {
  const usage = useQuery({
    queryKey: ['usage'],
    queryFn: () => api<{ usage: UsageReport }>('GET', '/api/usage').then((r) => r.usage),
    staleTime: 5 * 60_000,
  });

  return (
    <section aria-labelledby="usage" className="max-w-xl">
      <h2 id="usage" className="tag text-haze">
        Usage
      </h2>
      {usage.isPending ? (
        <p className="mt-3 text-body text-haze">Counting…</p>
      ) : usage.isError ? (
        <p className="mt-3 text-body text-flare">The usage figures could not be loaded.</p>
      ) : (
        <UsageFigures report={usage.data} />
      )}
    </section>
  );
}

function UsageFigures({ report }: { report: UsageReport }) {
  const { totals } = report;
  const current = report.months.at(-1)!;
  const busiest = Math.max(1, ...report.months.map((month) => month.auctionsRun));
  const returnRate = totals.leagues === 0 ? null : totals.leaguesReturned / totals.leagues;

  return (
    <>
      <p className="mt-3 shout text-h2">
        <span className="tabular">{current.auctionsRun}</span>{' '}
        {current.auctionsRun === 1 ? 'auction' : 'auctions'} run in{' '}
        {monthName(current.month, 'long')}
      </p>

      <dl className="mt-6 grid grid-cols-2 border-t border-rail sm:grid-cols-4">
        {(
          [
            ['Auctions run', totals.auctionsRun],
            ['Matches played', totals.matchesPlayed],
            ['Leagues', totals.leagues],
            [
              'Came back',
              returnRate === null
                ? '0'
                : `${totals.leaguesReturned} (${Math.round(returnRate * 100)}%)`,
            ],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="border-b border-rail py-3 pr-3">
            <dt className="text-caption text-haze">{label}</dt>
            <dd className="mt-1 text-lead font-semibold text-chalk tabular">{value}</dd>
          </div>
        ))}
      </dl>

      <figure className="mt-6">
        <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-mist">
          <span>Each month</span>
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2.5 rounded-[2px] bg-stand shadow-[inset_0_0_0_1px_var(--color-rail-strong)]"
            />
            Auctions run
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-[2px] bg-ice" />
            Share of leagues that came back
          </span>
        </figcaption>
        <ol className="mt-3 grid h-32 grid-cols-12 items-end gap-1.5" aria-hidden>
          {report.months.map((month) => (
            <Bar key={month.month} month={month} busiest={busiest} />
          ))}
        </ol>
        <ol
          className="mt-1.5 grid grid-cols-12 gap-1.5 text-center text-caption text-haze"
          aria-hidden
        >
          {report.months.map((month) => (
            <li key={month.month}>{monthName(month.month).slice(0, 1)}</li>
          ))}
        </ol>
        <div className="sr-only">
          <table>
            <caption>Auctions run and leagues each month</caption>
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">Auctions run</th>
                <th scope="col">Matches played</th>
                <th scope="col">Leagues active</th>
                <th scope="col">Leagues that came back</th>
              </tr>
            </thead>
            <tbody>
              {report.months.map((month) => (
                <tr key={month.month}>
                  <th scope="row">{monthName(month.month, 'long')}</th>
                  <td>{month.auctionsRun}</td>
                  <td>{month.matchesPlayed}</td>
                  <td>{month.leaguesActive}</td>
                  <td>{month.leaguesReturning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </figure>

      <p className="mt-4 text-caption text-haze">
        {report.since
          ? `Counted since ${monthName(report.since, 'long')}. A league comes back when it is active in a later month.`
          : 'Nothing counted yet. Figures start with the first auction run.'}
      </p>
    </>
  );
}

function Bar({ month, busiest }: { month: UsageMonth; busiest: number }) {
  const height = (month.auctionsRun / busiest) * 100;
  return (
    <li
      className="relative flex h-full flex-col justify-end"
      title={`${monthName(month.month, 'long')}: ${month.auctionsRun} run, ${month.leaguesReturning} of ${month.leaguesActive} leagues back`}
    >
      <span
        className="flex min-h-0.5 flex-col justify-end overflow-hidden rounded-t-[3px] bg-stand shadow-[inset_0_0_0_1px_var(--color-rail-strong)]"
        style={{ height: `${height}%` }}
      >
        {month.leaguesActive > 0 && (
          <span
            className="block bg-ice"
            style={{ height: `${(month.leaguesReturning / month.leaguesActive) * 100}%` }}
          />
        )}
      </span>
    </li>
  );
}
