import { readinessReportSchema, type ReadinessReport } from '@leagueforge/shared';

export async function fetchReadiness(signal: AbortSignal): Promise<ReadinessReport> {
  const response = await fetch('/api/health/ready', { signal });
  // 503 still carries a report that says which dependency is down
  if (response.status !== 200 && response.status !== 503) {
    throw new Error(`Unexpected response: ${response.status}`);
  }
  return readinessReportSchema.parse(await response.json());
}
