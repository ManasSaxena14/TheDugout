import { SystemStatus } from '../../features/system-status/SystemStatus';
import { UsageSummary } from '../../features/system-status/UsageSummary';
import { useTitle } from '../../lib/useTitle';

export function StatusPage() {
  useTitle('System status');
  return (
    <div className="flex max-w-4xl flex-col gap-12">
      <header>
        <p className="tag text-ice">Status</p>
        <h1 className="shout headline-sheen mt-3 text-[clamp(2.25rem,6vw,4rem)] leading-[0.95]">
          How The Dugout is doing
        </h1>
      </header>
      <SystemStatus />
      <UsageSummary />
    </div>
  );
}
