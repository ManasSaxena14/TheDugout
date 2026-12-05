import { cn } from '../../lib/cn';

const tier = (rating: number) =>
  rating >= 90
    ? 'bg-flash text-flash-ink'
    : rating >= 80
      ? 'bg-chalk text-void'
      : rating >= 70
        ? 'bg-tier text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)]'
        : 'bg-stand text-mist';

// A player's rating out of 100 within their own profile, coloured by how elite it is
export function RatingBadge({
  rating,
  className,
}: {
  rating: number | null | undefined;
  className?: string;
}) {
  if (rating == null) return null;
  return (
    <span
      title={`Rating ${rating} out of 100 among players of this profile`}
      className={cn(
        'shout inline-flex items-center justify-center rounded-[30%] leading-none tabular',
        tier(rating),
        className,
      )}
    >
      {rating}
    </span>
  );
}
