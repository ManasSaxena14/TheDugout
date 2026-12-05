import type { PlayerRole, PlayerStats } from '@leagueforge/shared';

const battingLabel = { aggressive: 'Aggressive', balanced: 'Balanced', anchor: 'Anchor' } as const;
const approachLabel = {
  'wicket-taker': 'Wicket-taker',
  economical: 'Economical',
  balanced: 'Balanced',
} as const;

// What else the lot sheet knows about a player, beyond the career figures
export interface TagContext {
  rating?: number | null;
  overseas?: boolean;
}

// Standing in the pool, from the room's own rating, and whether they take an overseas place
function contextTags(context: TagContext | undefined): string[] {
  const tags: string[] = [];
  const rating = context?.rating ?? 0;
  if (rating >= 95) tags.push('Icon');
  else if (rating >= 88) tags.push('Marquee');
  else if (rating >= 80) tags.push('Star');
  if (context?.overseas) tags.push('Overseas');
  return tags;
}

// What a cricket career shows beyond style: big scores, quick scoring, wickets, safe hands
function cricketRecord(role: PlayerRole, stats: PlayerStats): string[] {
  const tags: string[] = [];
  const bat = stats.bat;
  const bowl = stats.bowl;
  if (bat && role !== 'bowler') {
    if (bat.runs >= 4000) tags.push('Run machine');
    else if (bat.runs >= 2000) tags.push('2,000+ runs');
    if (bat.hundreds >= 2) tags.push(`${bat.hundreds} hundreds`);
    if (bat.balls >= 500 && bat.sr >= 145) tags.push('Power hitter');
    else if (bat.balls >= 500 && bat.sr >= 135) tags.push('Quick scorer');
    if (bat.sixes >= 150) tags.push('Six-hitter');
    if (bat.inns >= 40 && bat.avg >= 38) tags.push('Consistent');
  }
  if (bowl && bowl.balls >= 600) {
    if (bowl.wkts >= 100) tags.push('100+ wickets');
    else if (bowl.wkts >= 50) tags.push('50+ wickets');
    if (bowl.econ <= 7) tags.push('Miserly');
    if (bowl.dotPct >= 40) tags.push('Dot-ball machine');
    if (bowl.w4 >= 3) tags.push('Four-wicket hauls');
  }
  if (role === 'wicket_keeper' && stats.stumpings >= 20) tags.push('Quick gloves');
  else if (stats.catches >= 70) tags.push('Safe hands');
  if (stats.matches >= 150) tags.push('Veteran');
  return tags;
}

// The kind of player first (hand, style, position), then what the record shows they have done,
// then where they stand in this pool
export function profileTags(
  role: PlayerRole,
  stats: PlayerStats | null,
  context?: TagContext,
): string[] {
  return [...new Set([...describe(role, stats), ...contextTags(context)])];
}

function describe(role: PlayerRole, stats: PlayerStats | null): string[] {
  const kabaddi = stats?.kabaddi;
  if (kabaddi && stats) {
    const tags: string[] = [];
    if (kabaddi.position) tags.push(kabaddi.position);
    const perMatch = stats.matches > 0 ? kabaddi.totalPoints / stats.matches : 0;
    if (role !== 'kabaddi_defender' && perMatch >= 9) tags.push('Match-winner');
    if (role !== 'raider' && kabaddi.high5s >= 15) tags.push('Wall');
    if (kabaddi.raidPoints >= 1000) tags.push('1,000 raid points');
    else if (kabaddi.raidPoints >= 500) tags.push('500 raid points');
    if (kabaddi.super10s >= 50) tags.push('Super 10 specialist');
    if (kabaddi.tacklePoints >= 300) tags.push('Tackle machine');
    else if (kabaddi.tacklePoints >= 150) tags.push('Solid tackler');
    if (kabaddi.superTackles >= 30) tags.push('Super tackler');
    if (stats.matches >= 120) tags.push('Veteran');
    return tags;
  }
  const wrestling = stats?.wrestling;
  if (wrestling && stats) {
    const tags: string[] = [];
    if (wrestling.nickname) tags.push(wrestling.nickname);
    if (wrestling.finisher) tags.push(wrestling.finisher);
    return tags;
  }
  const basketball = stats?.basketball;
  if (basketball) {
    const tags: string[] = [];
    if (basketball.championships > 0) {
      tags.push(
        basketball.championships === 1 ? 'Champion' : `${basketball.championships}× champion`,
      );
    }
    if (basketball.mvps > 0) tags.push(basketball.mvps === 1 ? 'MVP' : `${basketball.mvps}× MVP`);
    if (basketball.finalsMvps > 0) {
      tags.push(
        basketball.finalsMvps === 1 ? 'Finals MVP' : `${basketball.finalsMvps}× Finals MVP`,
      );
    }
    if ((basketball.points ?? 0) >= 25000) tags.push('25,000+ points');
    if ((basketball.ppg ?? 0) >= 25) tags.push('Scorer');
    if ((basketball.rpg ?? 0) >= 12) tags.push('Glass cleaner');
    else if ((basketball.rpg ?? 0) >= 8) tags.push('Rebounder');
    if ((basketball.apg ?? 0) >= 8) tags.push('Floor general');
    else if ((basketball.apg ?? 0) >= 5) tags.push('Playmaker');
    if (basketball.allStars >= 12) tags.push('Perennial All-Star');
    else if (basketball.allStars >= 5) tags.push(`${basketball.allStars}× All-Star`);
    return tags;
  }
  const football = stats?.football;
  if (football) {
    const tags: string[] = [];
    if (football.foot) {
      tags.push(
        football.foot === 'both'
          ? 'Two-footed'
          : football.foot === 'left'
            ? 'Left-footed'
            : 'Right-footed',
      );
    }
    if (role === 'coach') {
      const cups = football.coaching?.europeanCups ?? 0;
      if (cups > 0) tags.push(cups > 1 ? `${cups} European Cups` : 'European Cup winner');
      if ((football.coaching?.teams.length ?? 0) >= 6) tags.push('Well travelled');
      return tags;
    }
    if (football.honours.ballonDor > 0) tags.push("Ballon d'Or winner");
    else if (football.honours.majorAwards >= 3) tags.push('Decorated');
    if (role !== 'goalkeeper' && football.leagueApps >= 100) {
      const rate = football.leagueGoals / football.leagueApps;
      if (rate >= 0.6) tags.push('Prolific');
      else if (role === 'forward' && rate >= 0.3) tags.push('Goalscorer');
      else if (role === 'forward') tags.push('Creator');
      else if (role === 'midfielder' && rate >= 0.2) tags.push('Goals from midfield');
      else if (role === 'defender' && football.leagueGoals >= 40) tags.push('Threat at set pieces');
    }
    if (football.caps >= 100) tags.push('Centurion');
    else if (football.caps >= 50) tags.push('International regular');
    if (football.intGoals >= 40) tags.push('International scorer');
    if (football.leagueApps >= 500) tags.push('Ironman');
    if (football.clubs.length === 1 && football.leagueApps >= 250) tags.push('One-club legend');
    else if (football.clubs.length >= 5) tags.push('Journeyman');
    // The club they played for most, as the crowd would know them
    if (football.clubs[0]) tags.push(football.clubs[0]);
    return tags;
  }
  const profile = stats?.profile;
  if (!stats) return [];
  if (!profile) return cricketRecord(role, stats);
  const tags: string[] = [];
  if (role !== 'bowler' && profile.hand) {
    tags.push(profile.hand === 'left' ? 'Left-handed' : 'Right-handed');
  }
  if (role !== 'bowler' && profile.battingStyle) tags.push(battingLabel[profile.battingStyle]);
  if ((role === 'bowler' || role === 'all_rounder') && profile.bowlingType) {
    tags.push(profile.bowlingType);
  }
  if ((role === 'bowler' || role === 'all_rounder') && profile.bowlingApproach) {
    tags.push(approachLabel[profile.bowlingApproach]);
  }
  return [...tags, ...cricketRecord(role, stats)];
}
