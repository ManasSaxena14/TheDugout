import type { PlayerStats } from '@thedugout/shared';
import { describe, expect, it } from 'vitest';
import { profileTags } from './player-profile';

const stats = (profile: PlayerStats['profile']): PlayerStats => ({
  matches: 10,
  seasons: ['2020', '2024'],
  catches: 0,
  stumpings: 0,
  ...(profile ? { profile } : {}),
});

describe('profileTags', () => {
  it('describes a batter by hand and style', () => {
    expect(
      profileTags(
        'batter',
        stats({ hand: 'left', battingStyle: 'aggressive', bowlingType: 'Right-arm medium' }),
      ),
    ).toEqual(['Left-handed', 'Aggressive']);
  });

  it('describes a bowler by how they bowl, not how they bat', () => {
    expect(
      profileTags(
        'bowler',
        stats({
          hand: 'right',
          battingStyle: 'balanced',
          bowlingType: 'Slow left-arm orthodox',
          bowlingApproach: 'economical',
        }),
      ),
    ).toEqual(['Slow left-arm orthodox', 'Economical']);
  });

  it('gives an all-rounder both sides', () => {
    expect(
      profileTags(
        'all_rounder',
        stats({
          hand: 'left',
          battingStyle: 'anchor',
          bowlingType: 'Right-arm fast',
          bowlingApproach: 'wicket-taker',
        }),
      ),
    ).toEqual(['Left-handed', 'Anchor', 'Right-arm fast', 'Wicket-taker']);
  });

  it('says nothing when there is nothing recorded', () => {
    expect(profileTags('batter', null)).toEqual([]);
    expect(profileTags('batter', stats(undefined))).toEqual([]);
  });

  it('adds what a batting record shows after the style', () => {
    const record: PlayerStats = {
      ...stats({ hand: 'right', battingStyle: 'aggressive' }),
      matches: 200,
      catches: 90,
      bat: {
        inns: 190,
        runs: 6500,
        balls: 4700,
        avg: 39,
        sr: 138,
        hs: 113,
        hsNotOut: true,
        fifties: 45,
        hundreds: 4,
        fours: 600,
        sixes: 260,
      },
    };
    expect(profileTags('batter', record)).toEqual([
      'Right-handed',
      'Aggressive',
      'Run machine',
      '4 hundreds',
      'Quick scorer',
      'Six-hitter',
      'Consistent',
      'Safe hands',
      'Veteran',
    ]);
  });

  it('marks a football career and the pool tier', () => {
    const career: PlayerStats = {
      matches: 0,
      seasons: ['2004', '2023'],
      catches: 0,
      stumpings: 0,
      football: {
        leagueApps: 520,
        leagueGoals: 400,
        caps: 180,
        intGoals: 106,
        clubs: ['Barcelona', 'Paris Saint-Germain', 'Inter Miami'],
        honours: { ballonDor: 8, majorAwards: 10 },
        foot: 'left',
      },
    };
    expect(profileTags('forward', career, { rating: 100, overseas: true })).toEqual([
      'Left-footed',
      "Ballon d'Or winner",
      'Prolific',
      'Centurion',
      'International scorer',
      'Ironman',
      'Barcelona',
      'Icon',
      'Overseas',
    ]);
  });
});
