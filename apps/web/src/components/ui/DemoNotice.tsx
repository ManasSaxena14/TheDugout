import { cn } from '../../lib/cn';

// The project is a demonstration. The ready-made leagues use real players' names, linked photos
// and leagues shaped like real ones purely to illustrate it, so every visitor is told so.
export function DemoNotice({ className }: { className?: string }) {
  return (
    <p className={cn('max-w-[72ch] text-caption text-haze', className)}>
      The Dugout is a demo project. Every auction and tournament here is for demonstration only.
      Real player names, linked photos and league-style presets are used for illustration; it is not
      affiliated with or endorsed by any player, team, league or board.
    </p>
  );
}
