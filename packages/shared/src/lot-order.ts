import type { BowlingStyle, PlayerRole, Sport } from './auctions.js';

export interface OrderablePlayer {
  id: string;
  role: PlayerRole;
  rating: number | null;
  style: BowlingStyle | null;
  basePrice: number;
}

export interface LotPlacement {
  id: string;
  lot: number;
  setName: string;
}

interface Kind {
  name: string;
  test: (player: OrderablePlayer) => boolean;
}

const byRole =
  (...roles: PlayerRole[]) =>
  (player: OrderablePlayer) =>
    roles.includes(player.role);

// The kinds of player a real auction rotates through, in the order it calls them. Cricket splits
// bowlers into pace and spin, as auction houses do.
const kindsBySport: Record<Sport, Kind[]> = {
  cricket: [
    { name: 'Batters', test: byRole('batter') },
    { name: 'Fast bowlers', test: (p) => p.role === 'bowler' && p.style !== 'spin' },
    { name: 'Wicket-keepers', test: byRole('wicket_keeper') },
    { name: 'Spinners', test: (p) => p.role === 'bowler' && p.style === 'spin' },
    { name: 'All-rounders', test: byRole('all_rounder') },
  ],
  football: [
    { name: 'Forwards', test: byRole('forward') },
    { name: 'Midfielders', test: byRole('midfielder') },
    { name: 'Defenders', test: byRole('defender') },
    { name: 'Goalkeepers', test: byRole('goalkeeper') },
    { name: 'Managers', test: byRole('coach') },
  ],
  kabaddi: [
    { name: 'Raiders', test: byRole('raider') },
    { name: 'Defenders', test: byRole('kabaddi_defender') },
    { name: 'All-rounders', test: byRole('kabaddi_all_rounder') },
  ],
  basketball: [
    { name: 'Point guards', test: byRole('point_guard') },
    { name: 'Shooting guards', test: byRole('shooting_guard') },
    { name: 'Small forwards', test: byRole('small_forward') },
    { name: 'Power forwards', test: byRole('power_forward') },
    { name: 'Centers', test: byRole('center') },
  ],
  wrestling: [
    { name: 'Powerhouses', test: byRole('powerhouse') },
    { name: 'High-flyers', test: byRole('high_flyer') },
    { name: 'Technicians', test: byRole('technician') },
    { name: 'Brawlers', test: byRole('brawler') },
  ],
};

// Bigger pools get bigger sets, as in a real auction; a small one still moves between kinds
// every few players
export function setSizeFor(poolSize: number): number {
  if (poolSize >= 200) return 8;
  if (poolSize >= 80) return 6;
  if (poolSize >= 30) return 5;
  return 4;
}

// The best first: rating where there is one, then the asking price
const strongest = (a: OrderablePlayer, b: OrderablePlayer) =>
  (b.rating ?? -1) - (a.rating ?? -1) || b.basePrice - a.basePrice || a.id.localeCompare(b.id);

// The running order of a real auction. The biggest names open it in marquee sets; then the
// auction rotates through the kinds of player one set at a time (for cricket: batters, fast
// bowlers, wicket-keepers, spinners, all-rounders, then batters again), so no kind comes up all
// in one go. Within each kind the strongest come first. Every sport follows the same pattern
// with its own positions.
export function auctionOrder(players: OrderablePlayer[], sport: Sport): LotPlacement[] {
  const size = setSizeFor(players.length);
  const placements: LotPlacement[] = [];
  const place = (group: OrderablePlayer[], setName: string) => {
    for (const player of group) {
      placements.push({ id: player.id, lot: placements.length + 1, setName });
    }
  };

  // Marquee: the top names across every position bar coaches, two sets when the pool is big
  // enough to spare them
  const marqueeSets = players.length >= size * 6 ? 2 : players.length >= size * 3 ? 1 : 0;
  const marquee = players
    .filter((player) => player.role !== 'coach')
    .sort(strongest)
    .slice(0, marqueeSets * size);
  const taken = new Set(marquee.map((player) => player.id));
  for (let set = 0; set < marqueeSets; set++) {
    place(marquee.slice(set * size, (set + 1) * size), `Marquee ${set + 1}`);
  }

  const rest = players.filter((player) => !taken.has(player.id));
  const kinds = kindsBySport[sport];
  const queues = kinds.map((kind) => ({
    name: kind.name,
    players: rest.filter((player) => kind.test(player)).sort(strongest),
    round: 0,
  }));
  // Anyone who fits no kind (a position from another list) still gets called, at the end
  const unmatched = rest.filter((player) => !kinds.some((kind) => kind.test(player)));
  if (unmatched.length > 0) {
    queues.push({ name: 'Others', players: unmatched.sort(strongest), round: 0 });
  }

  while (queues.some((queue) => queue.players.length > 0)) {
    for (const queue of queues) {
      if (queue.players.length === 0) continue;
      queue.round += 1;
      place(queue.players.splice(0, size), `${queue.name} ${queue.round}`);
    }
  }
  return placements;
}
