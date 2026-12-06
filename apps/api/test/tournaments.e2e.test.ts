import { randomBytes, randomUUID } from 'node:crypto';
import type { AuctionDetail, LiveSnapshot, MatchDetail, TournamentDetail } from '@thedugout/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveService } from '../src/live/live.service.js';
import { type Browser, signUp, startTestApp, type TestApp } from './support/app.js';

let t: TestApp;
let live: LiveService;

beforeAll(async () => {
  t = await startTestApp();
  live = t.app.get(LiveService);
});

afterAll(async () => {
  await t?.close();
});

// An auction planned with a tournament, run until three teams have a player each, then ended
async function finishedAuction(plan: Record<string, unknown>) {
  const host = await signUp(t);
  const org = await host.browser.post('/api/orgs', { name: 'Cup League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const created = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `Cup ${randomBytes(3).toString('hex')}`,
    presetId: 'sample-league',
    tournament: plan,
  });
  expect(created.statusCode, created.body).toBe(201);
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  expect(auction.tournament).toMatchObject({ status: 'planned' });
  const base = `/api/orgs/${orgId}/auctions/${auction.id}`;

  const before = (await host.browser.get(`${base}/tournament`)).json<{
    tournament: TournamentDetail;
  }>().tournament;
  expect(before.matches).toHaveLength(0);
  expect(before.waitingFor).toMatch(/auction ends/);

  await host.browser.post(`${base}/status`, { status: 'ready', expectedVersion: auction.version });
  expect((await host.browser.post(`${base}/live/start`)).statusCode).toBe(200);
  const buyers = auction.franchises.slice(0, 3);
  for (const team of buyers) {
    const lot = (await host.browser.post(`${base}/live/next`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot.lot!;
    const ack = await live.bid(host.userId, {
      auctionId: auction.id,
      franchiseId: team.id,
      amount: lot.basePrice,
      requestId: randomBytes(9).toString('base64url'),
    });
    expect(ack.ok).toBe(true);
    await host.browser.post(`${base}/live/sold`);
  }
  expect((await host.browser.post(`${base}/live/end`)).statusCode).toBe(200);
  return { host, orgId, auction, base, buyers };
}

// A football or kabaddi auction built from scratch: three teams, each buys one player
async function scratchAuction(sport: 'football' | 'kabaddi', plan: Record<string, unknown>) {
  const host = await signUp(t);
  const org = await host.browser.post('/api/orgs', { name: `${sport} league` });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const created = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `${sport} ${randomBytes(3).toString('hex')}`,
    sport,
    tournament: plan,
  });
  expect(created.statusCode, created.body).toBe(201);
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
  for (const code of ['AAA', 'BBB', 'CCC']) {
    await host.browser.post(`${base}/franchises`, {
      name: `Team ${code}`,
      code,
      primaryColor: '#112233',
      secondaryColor: '#445566',
    });
  }
  const role = sport === 'football' ? 'FW' : 'Raider';
  const imported = await host.browser.post(`${base}/players/import`, {
    csv: ['Name,Role,Country,Capped,Base Price', 'One A', 'Two B', 'Three C']
      .map((line, i) => (i === 0 ? line : `${line},${role},India,yes,1000000`))
      .join('\n'),
  });
  expect(imported.statusCode, imported.body).toBeLessThan(300);
  const fresh = (await host.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
  const patched = await host.browser.patch(base, {
    expectedVersion: fresh.version,
    rules: { ...fresh.rules, squadMin: 1, squadMax: 1, overseasMax: 1 },
  });
  expect(patched.statusCode, patched.body).toBe(200);
  const detail = patched.json<{ auction: AuctionDetail }>().auction;
  const ready = await host.browser.post(`${base}/status`, {
    status: 'ready',
    expectedVersion: detail.version,
  });
  expect(ready.statusCode, ready.body).toBe(200);
  const started = await host.browser.post(`${base}/live/start`);
  expect(started.statusCode, started.body).toBe(200);
  for (const team of detail.franchises) {
    const lot = (await host.browser.post(`${base}/live/next`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot.lot!;
    const ack = await live.bid(host.userId, {
      auctionId: auction.id,
      franchiseId: team.id,
      amount: lot.basePrice,
      requestId: randomBytes(9).toString('base64url'),
    });
    expect(ack.ok).toBe(true);
    await host.browser.post(`${base}/live/sold`);
  }
  expect((await host.browser.post(`${base}/live/end`)).statusCode).toBe(200);
  const tournament = (await host.browser.get(`${base}/tournament`)).json<{
    tournament: TournamentDetail;
  }>().tournament;
  return { host, base, tournament };
}

const record = (browser: Browser, url: string, body: Record<string, unknown>) =>
  browser.post(`${url}/events`, { clientId: randomUUID(), payload: {}, ...body });

describe('tournaments', () => {
  it('draws the fixtures once the auction ends, for the teams that bought players', async () => {
    const { host, base, buyers } = await finishedAuction({ format: 'league', legs: 2 });
    const first = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    expect(first.status).toBe('scheduled');
    expect(first.canScore).toBe(true);
    expect(first.teams.map((team) => team.franchiseId).sort()).toEqual(
      buyers.map((team) => team.id).sort(),
    );
    // Three teams, home and away: six matches, the cricket default of twenty overs
    expect(first.matches).toHaveLength(6);
    expect(first.plan.length.overs).toBe(20);
    // Opening it again does not draw a second schedule
    const again = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    expect(again.matches.map((m) => m.id)).toEqual(first.matches.map((m) => m.id));
  });

  it('lets only the host score, once per event, in order, with undo', async () => {
    const { host, base, auction } = await finishedAuction({
      format: 'league_knockout',
      playoffTeams: 2,
    });
    const tournament = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    expect(tournament.matches.map((m) => m.stage)).toEqual([
      'league',
      'league',
      'league',
      'playoff',
    ]);
    const final = tournament.matches[3]!;
    expect(final.home.label).toBe('1st in the league');

    // Someone else in the league can follow the match but not score it
    const viewer = await signUp(t);
    expect(
      (await viewer.browser.post(`/api/rooms/${auction.joinCode}/join`, { displayName: 'Viewer' }))
        .statusCode,
    ).toBeLessThan(300);
    const first = tournament.matches[0]!;
    const url = `${base}/tournament/matches/${first.id}`;
    expect((await viewer.browser.get(url)).statusCode).toBe(200);
    expect(
      (await record(viewer.browser, url, { type: 'match_started', expectedSeq: 0 })).statusCode,
    ).toBe(403);

    // The same event sent twice is recorded once; one written on a stale view is refused
    const clientId = randomUUID();
    const started = await record(host.browser, url, {
      clientId,
      type: 'match_started',
      expectedSeq: 0,
    });
    expect(started.statusCode, started.body).toBe(200);
    const repeat = await record(host.browser, url, {
      clientId,
      type: 'match_started',
      expectedSeq: 0,
    });
    expect(repeat.json<{ match: MatchDetail }>().match.match.seq).toBe(1);
    expect(
      (await record(host.browser, url, { type: 'match_abandoned', expectedSeq: 0 })).statusCode,
    ).toBe(409);

    const win = (winnerId: string, seq: number) => ({
      type: 'match_ended',
      expectedSeq: seq,
      payload: { outcome: 'win', winnerId, summary: 'Won by 10 runs' },
    });
    expect((await record(host.browser, url, win(first.home.franchiseId!, 1))).statusCode).toBe(200);
    // Taken back, and decided the other way
    expect((await record(host.browser, url, { type: 'undo', expectedSeq: 2 })).statusCode).toBe(
      200,
    );
    const undone = (await host.browser.get(url)).json<{ match: MatchDetail }>().match;
    expect(undone.match).toMatchObject({ status: 'live', result: null, seq: 3 });
    expect((await record(host.browser, url, win(first.away.franchiseId!, 3))).statusCode).toBe(200);
    // Ended, taken back and ended again is still one match played; the auction counts once too
    const counted = await t.db.query<{ kind: string; n: number }>(
      'SELECT kind, count(*)::int AS n FROM usage_events WHERE subject_id = ANY($1) GROUP BY kind',
      [[first.id, auction.id]],
    );
    expect(Object.fromEntries(counted.rows.map((row) => [row.kind, row.n]))).toEqual({
      auction_run: 1,
      match_played: 1,
    });

    // The rest of the league, then the final fills in from the table
    for (const match of tournament.matches.slice(1, 3)) {
      const matchUrl = `${base}/tournament/matches/${match.id}`;
      await record(host.browser, matchUrl, { type: 'match_started', expectedSeq: 0 });
      await record(host.browser, matchUrl, win(match.home.franchiseId!, 1));
    }
    const decided = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    const filled = decided.matches[3]!;
    expect(filled.home.franchiseId).not.toBeNull();
    expect(filled.away.franchiseId).not.toBeNull();

    const finalUrl = `${base}/tournament/matches/${filled.id}`;
    await record(host.browser, finalUrl, { type: 'match_started', expectedSeq: 0 });
    // The final has started with the league's top two, so a league result is now fixed
    const lastLeague = `${base}/tournament/matches/${tournament.matches[2]!.id}`;
    const late = await record(host.browser, lastLeague, { type: 'undo', expectedSeq: 2 });
    expect(late.statusCode, late.body).toBe(409);
    expect(late.body).toMatch(/Match 4 has already started/);
    // A knockout match is never abandoned, and a result needs words
    expect(
      (await record(host.browser, finalUrl, { type: 'match_abandoned', expectedSeq: 1 }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await record(host.browser, finalUrl, {
          ...win(filled.home.franchiseId!, 1),
          payload: { outcome: 'win', winnerId: filled.home.franchiseId, summary: '  ' },
        })
      ).statusCode,
    ).toBe(400);
    const tied = await record(host.browser, finalUrl, {
      type: 'match_ended',
      expectedSeq: 1,
      payload: { outcome: 'tie', winnerId: null, summary: 'Tied' },
    });
    expect(tied.statusCode).toBe(400);
    expect(
      (await record(host.browser, finalUrl, win(filled.home.franchiseId!, 1))).statusCode,
    ).toBe(200);
    const done = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    expect(done.status).toBe('completed');
  });

  it('ranks a level league on net run rate, from scores that must add up', async () => {
    const { host, base } = await finishedAuction({ format: 'league' });
    const tournament = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    const league = tournament.matches;
    expect(league).toHaveLength(3);
    // Pick winners so that every team wins once and loses once
    const winners = [0, 1, 2, 3, 4, 5, 6, 7]
      .map((mask) =>
        league.map((m, i) => ((mask >> i) & 1 ? m.home.franchiseId! : m.away.franchiseId!)),
      )
      .find((pick) => new Set(pick).size === 3)!;

    const inn = (total: number, wickets: number, balls: number) => ({ total, wickets, balls });
    const url = (i: number) => `${base}/tournament/matches/${league[i]!.id}`;
    for (const i of [0, 1, 2]) {
      expect(
        (await record(host.browser, url(i), { type: 'match_started', expectedSeq: 0 })).statusCode,
      ).toBe(200);
    }

    // A score that disagrees with the result, or breaks the rules of the game, is refused
    const homeId = league[0]!.home.franchiseId!;
    const awayId = league[0]!.away.franchiseId!;
    for (const [winnerId, score] of [
      [homeId, { home: inn(140, 5, 120), away: inn(150, 5, 120), firstId: homeId }],
      [homeId, { home: inn(160, 5, 126), away: inn(150, 5, 120), firstId: homeId }],
      [homeId, { home: inn(160, 12, 120), away: inn(150, 5, 120), firstId: homeId }],
      [awayId, { home: inn(150, 10, 100), away: inn(151, 10, 100), firstId: homeId }],
    ] as const) {
      const refused = await record(host.browser, url(0), {
        type: 'match_ended',
        expectedSeq: 1,
        payload: { outcome: 'win', winnerId, summary: 'x', score },
      });
      expect(refused.statusCode, refused.body).toBe(400);
    }

    // The first winner wins by 100 runs, the others narrowly, batting first every time
    const margins = [100, 1, 1];
    for (const i of [0, 1, 2]) {
      const match = league[i]!;
      const winnerId = winners[i]!;
      const winnerIsHome = winnerId === match.home.franchiseId;
      const big = inn(150 + margins[i]!, 4, 120);
      const small = inn(150, 9, 120);
      const ended = await record(host.browser, url(i), {
        type: 'match_ended',
        expectedSeq: 1,
        payload: {
          outcome: 'win',
          winnerId,
          summary: `Won by ${margins[i]} runs`,
          score: {
            home: winnerIsHome ? big : small,
            away: winnerIsHome ? small : big,
            firstId: winnerId,
          },
        },
      });
      expect(ended.statusCode, ended.body).toBe(200);
    }

    const done = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    expect(done.status).toBe('completed');
    expect(done.table.map((row) => row.points)).toEqual([2, 2, 2]);
    expect(done.table[0]!.franchiseId).toBe(winners[0]);
    const rates = done.table.map((row) => row.netRunRate!);
    expect(rates.every((rate) => typeof rate === 'number')).toBe(true);
    expect([...rates].sort((a, b) => b - a)).toEqual(rates);
    // Runs for and against balance across the league
    expect(done.table.reduce((sum, row) => sum + row.scored - row.conceded, 0)).toBe(0);
    // The score travels with the result to every screen
    expect(done.matches[0]!.result?.score?.firstId).toBe(winners[0]);
  });

  it('scores a kabaddi league the way the pro league does', async () => {
    const { host, base, tournament } = await scratchAuction('kabaddi', { format: 'league' });
    expect(tournament.matches).toHaveLength(3);
    const end = async (index: number, home: number, away: number) => {
      const match = tournament.matches[index]!;
      const url = `${base}/tournament/matches/${match.id}`;
      await record(host.browser, url, { type: 'match_started', expectedSeq: 0 });
      const winnerId =
        home === away ? null : home > away ? match.home.franchiseId : match.away.franchiseId;
      const ended = await record(host.browser, url, {
        type: 'match_ended',
        expectedSeq: 1,
        payload: {
          outcome: winnerId ? 'win' : 'tie',
          winnerId,
          summary: `${home}–${away}`,
          score: { home: { total: home }, away: { total: away } },
        },
      });
      expect(ended.statusCode, ended.body).toBe(200);
      return match;
    };
    // A close defeat, a heavy one and a tie
    const first = await end(0, 40, 35);
    await end(1, 45, 20);
    await end(2, 30, 30);
    const table = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament.table;
    const loser = table.find((row) => row.franchiseId === first.away.franchiseId)!;
    expect(loser.bonus).toBe(1);
    // 15 points handed out for results, plus the close-defeat point
    expect(table.reduce((sum, row) => sum + row.points, 0)).toBe(5 + 5 + 3 + 3 + 1);
    expect(table.every((row) => row.form.length === 2)).toBe(true);
    expect(table.reduce((sum, row) => sum + row.scored - row.conceded, 0)).toBe(0);
    for (let i = 1; i < table.length; i++) {
      expect(table[i - 1]!.points).toBeGreaterThanOrEqual(table[i]!.points);
    }
  });

  it('settles a level football knockout on penalties', async () => {
    const { host, base, tournament } = await scratchAuction('football', { format: 'knockout' });
    const playable = tournament.matches.find(
      (match) => match.home.franchiseId && match.away.franchiseId,
    )!;
    const url = `${base}/tournament/matches/${playable.id}`;
    await record(host.browser, url, { type: 'match_started', expectedSeq: 0 });
    const level = { home: { total: 1 }, away: { total: 1 } };
    const payload = (score: Record<string, unknown>) => ({
      outcome: 'win',
      winnerId: playable.away.franchiseId,
      summary: 'Won on penalties',
      score,
    });
    const noShootout = await record(host.browser, url, {
      type: 'match_ended',
      expectedSeq: 1,
      payload: payload(level),
    });
    expect(noShootout.statusCode).toBe(400);
    expect(noShootout.body).toMatch(/penalty shootout/);
    const won = await record(host.browser, url, {
      type: 'match_ended',
      expectedSeq: 1,
      payload: payload({ ...level, shootout: { home: 3, away: 5 } }),
    });
    expect(won.statusCode, won.body).toBe(200);
    const after = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    // The winner goes through to the next round
    const next = after.matches.find(
      (match) =>
        match.id !== playable.id &&
        (match.home.franchiseId === playable.away.franchiseId ||
          match.away.franchiseId === playable.away.franchiseId),
    );
    expect(next).toBeDefined();
  });

  it('scores a cricket match ball by ball and takes its result from the live score', async () => {
    const { host, base } = await finishedAuction({ format: 'league', length: { overs: 1 } });
    const tournament = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    const match = tournament.matches[0]!;
    const url = `${base}/tournament/matches/${match.id}`;
    const homeId = match.home.franchiseId!;
    const awayId = match.away.franchiseId!;
    let seq = 0;
    const send = async (type: string, payload: Record<string, unknown> = {}) => {
      const reply = await record(host.browser, url, { type, expectedSeq: seq, payload });
      if (reply.statusCode === 200) seq = reply.json<{ match: MatchDetail }>().match.match.seq;
      return reply;
    };
    expect((await send('match_started')).statusCode).toBe(200);
    const detail = (await host.browser.get(url)).json<{ match: MatchDetail }>().match;
    // Each team's squad is there for the scorer to pick from
    expect(detail.squads[homeId]!.length).toBeGreaterThan(0);
    const homePlayer = detail.squads[homeId]![0]!.id;
    const awayPlayer = detail.squads[awayId]![0]!.id;

    // A ball before an innings, and an opener from the wrong team, are refused
    expect((await send('ball', { runs: 1 })).statusCode).toBe(400);
    const wrong = await send('innings_start', {
      battingId: homeId,
      strikerId: awayPlayer,
      nonStrikerId: 'guest:Opener Two',
      bowlerId: awayPlayer,
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.body).toMatch(/opening batters/);

    expect(
      (
        await send('innings_start', {
          battingId: homeId,
          strikerId: homePlayer,
          nonStrikerId: 'guest:Opener Two',
          bowlerId: awayPlayer,
        })
      ).statusCode,
    ).toBe(200);
    for (const runs of [4, 1, 0, 6, 2, 1])
      expect((await send('ball', { runs })).statusCode).toBe(200);
    // The innings is over after its one over: no seventh ball
    expect((await send('ball', { runs: 1 })).statusCode).toBe(400);

    // The fixture list shows the score while the match is live
    const midway = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    expect(midway.matches[0]!.live).toMatchObject({ home: { total: 14, balls: 6 } });

    await send('innings_start', {
      battingId: awayId,
      strikerId: awayPlayer,
      nonStrikerId: 'guest:Chaser Two',
      bowlerId: homePlayer,
    });
    for (const runs of [6, 6, 0]) await send('ball', { runs });
    await send('ball', { runs: 0, wicket: { kind: 'bowled' } });
    await send('new_batter', { playerId: 'guest:Number Four' });
    await send('ball', { runs: 1 });
    await send('ball', { runs: 0 });

    // 14 to win, 13 scored: the side batting first won by one run
    const score = {
      home: { total: 14, wickets: 0, balls: 6 },
      away: { total: 13, wickets: 1, balls: 6 },
      firstId: homeId,
    };
    const typo = await send('match_ended', {
      outcome: 'win',
      winnerId: homeId,
      summary: 'Won by 2 runs',
      score: { ...score, away: { total: 12, wickets: 1, balls: 6 } },
    });
    expect(typo.statusCode).toBe(400);
    expect(typo.body).toMatch(/score recorded during the match/);
    const ended = await send('match_ended', {
      outcome: 'win',
      winnerId: homeId,
      summary: 'Won by 1 run',
      score,
    });
    expect(ended.statusCode, ended.body).toBe(200);

    // Undo takes back the result, then the last ball
    expect((await send('undo')).statusCode).toBe(200);
    expect((await send('undo')).statusCode).toBe(200);
    const back = (await host.browser.get(url)).json<{ match: MatchDetail }>().match;
    expect(back.match).toMatchObject({ status: 'live', live: { away: { total: 13, balls: 5 } } });
  });

  it('adds a tournament to an auction created without one, for the host only', async () => {
    const host = await signUp(t);
    const org = await host.browser.post('/api/orgs', { name: 'Late Cup' });
    const orgId = org.json<{ organization: { id: string } }>().organization.id;
    const created = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
      name: `Late ${randomBytes(3).toString('hex')}`,
      presetId: 'sample-league',
    });
    const auction = created.json<{ auction: AuctionDetail }>().auction;
    expect(auction.tournament).toBeNull();
    const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
    const added = await host.browser.post(`${base}/tournament`, { format: 'knockout' });
    expect(added.statusCode, added.body).toBe(201);
    expect((await host.browser.post(`${base}/tournament`, { format: 'league' })).statusCode).toBe(
      409,
    );
    expect(
      (await host.browser.get(base)).json<{ auction: AuctionDetail }>().auction.tournament,
    ).not.toBeNull();
  });

  it('runs a tournament without an auction for every sport, drawn from the teams entered', async () => {
    const host = await signUp(t);
    const org = await host.browser.post('/api/orgs', { name: 'Straight Cup' });
    const orgId = org.json<{ organization: { id: string } }>().organization.id;
    const teams = ['AAA', 'BBB', 'CCC', 'DDD'].map((code) => ({
      name: `Team ${code}`,
      code,
      primaryColor: '#112233',
      secondaryColor: '#445566',
    }));
    for (const sport of ['cricket', 'football', 'kabaddi', 'basketball', 'wrestling'] as const) {
      const created = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
        name: `${sport} cup ${randomBytes(3).toString('hex')}`,
        sport,
        kind: 'tournament',
        teams,
        // Overs left over from choosing cricket first only stay with cricket
        tournament: { format: 'league', length: { overs: 6 } },
      });
      expect(created.statusCode, created.body).toBe(201);
      const auction = created.json<{ auction: AuctionDetail }>().auction;
      expect(auction).toMatchObject({ kind: 'tournament', status: 'completed', playerCount: 0 });
      const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
      // No auction to wait for: every team entered is in the draw straight away
      const tournament = (await host.browser.get(`${base}/tournament`)).json<{
        tournament: TournamentDetail;
      }>().tournament;
      expect(tournament.status).not.toBe('planned');
      expect(tournament.teams).toHaveLength(4);
      expect(tournament.matches).toHaveLength(6);
      expect(tournament.plan.length.overs).toBe(sport === 'cricket' ? 6 : undefined);
      // Nor can it be turned into a live auction afterwards
      expect(
        (
          await host.browser.post(`${base}/status`, {
            status: 'ready',
            expectedVersion: auction.version,
          })
        ).statusCode,
      ).toBe(409);
      expect((await host.browser.post(`${base}/live/start`)).statusCode).toBeGreaterThanOrEqual(
        400,
      );

      const match = tournament.matches[0]!;
      const url = `${base}/tournament/matches/${match.id}`;
      const started = await record(host.browser, url, { type: 'match_started', expectedSeq: 0 });
      expect(started.statusCode, started.body).toBe(200);
      if (sport === 'cricket') continue;
      const ended = await record(host.browser, url, {
        type: 'match_ended',
        expectedSeq: 1,
        payload: {
          outcome: 'win',
          winnerId: match.home.franchiseId,
          summary: 'Won',
          // Basketball and wrestling record the winner only
          ...(sport === 'football' || sport === 'kabaddi'
            ? { summary: '3–1', score: { home: { total: 3 }, away: { total: 1 } } }
            : {}),
        },
      });
      expect(ended.statusCode, ended.body).toBe(200);
    }
  });

  it('needs a plan and two teams to set up a tournament on its own', async () => {
    const host = await signUp(t);
    const org = await host.browser.post('/api/orgs', { name: 'Thin Cup' });
    const orgId = org.json<{ organization: { id: string } }>().organization.id;
    const refused = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
      name: 'Thin cup',
      sport: 'football',
      kind: 'tournament',
      teams: [
        { name: 'Only Team', code: 'ONE', primaryColor: '#112233', secondaryColor: '#445566' },
      ],
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.body).toMatch(/at least two teams/);
    expect(refused.body).toMatch(/how the tournament is played/);
  });

  it('plays a ready-made league as a tournament with every one of its teams and no players', async () => {
    const host = await signUp(t);
    const org = await host.browser.post('/api/orgs', { name: 'Preset Cup' });
    const orgId = org.json<{ organization: { id: string } }>().organization.id;
    const created = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
      name: `Preset cup ${randomBytes(3).toString('hex')}`,
      presetId: 'sample-league',
      kind: 'tournament',
      tournament: { format: 'knockout' },
    });
    expect(created.statusCode, created.body).toBe(201);
    const auction = created.json<{ auction: AuctionDetail }>().auction;
    expect(auction).toMatchObject({ kind: 'tournament', status: 'completed', playerCount: 0 });
    const tournament = (
      await host.browser.get(`/api/orgs/${orgId}/auctions/${auction.id}/tournament`)
    ).json<{ tournament: TournamentDetail }>().tournament;
    expect(tournament.teams).toHaveLength(auction.franchises.length);
    expect(tournament.matches.length).toBeGreaterThan(0);
  });
});
