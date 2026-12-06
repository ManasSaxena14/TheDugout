import { expect, type Page, test } from '@playwright/test';
import { expectAccessible, guest, runAuction, smallAuction } from './support';

// Picks the first name each player picker offers, the way a scorer would in a hurry
async function startInnings(page: Page) {
  await page.getByLabel('Striker', { exact: true }).selectOption({ index: 1 });
  await page.getByLabel('Non-striker').selectOption({ index: 1 });
  // A short squad sends in someone from outside it, named by the scorer
  const guestName = page.getByLabel('Their name');
  if (await guestName.isVisible()) await guestName.fill('Club Guest');
  await page.getByLabel('Opening bowler').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Start the innings' }).click();
  await expect(page.getByRole('button', { name: '4', exact: true })).toBeEnabled();
}

// Each ball waits for the server before the next key, as the pad does
async function ball(page: Page, key: string, ballsThisOver: number) {
  await page.keyboard.press(key);
  await expect(
    page
      .getByRole('list', { name: 'This over' })
      .getByRole('listitem')
      .filter({ hasNotText: 'New over' }),
  ).toHaveCount(ballsThisOver);
}

// A one-over match scored ball by ball from the scorer's pad, through to the points table
test('the host scores a cricket match ball by ball and the points table takes its result', async ({
  browser,
  baseURL,
}) => {
  const host = await guest(browser);
  const { auction, base, path } = await smallAuction(host, {
    name: 'Scorebook Cup',
    teams: [
      ['Harbour Hawks', 'HHK'],
      ['Mill Town', 'MLT'],
    ],
    players: ['Asha Verma,BAT', 'Bilal Khan,BOWL', 'Chirag Rao,AR', 'Divya Sen,WK'],
    squadMax: 2,
    tournament: { format: 'league', legs: 1, length: { overs: 1 } },
  });
  await runAuction(host, base, auction, ['HHK', 'MLT', 'HHK', 'MLT'], baseURL!);

  // The fixtures are drawn once the auction ends
  let matchId = '';
  await expect
    .poll(async () => {
      const { tournament } = await host.api<{
        tournament: { waitingFor: string | null; matches: { id: string }[] };
      }>('GET', `${base}/tournament`);
      matchId = tournament.matches[0]?.id ?? '';
      return matchId || tournament.waitingFor;
    })
    .toMatch(/^[0-9a-f-]{36}$/);
  const page = host.page;
  await page.goto(`${path}/tournament/matches/${matchId}`);
  await page.getByRole('button', { name: 'Start the match' }).click();

  // First innings: 4, 1, 6, a dot, 2 and 1 off the last ball, 14 from the over
  await startInnings(page);
  await ball(page, '4', 1);
  await ball(page, '1', 2);
  await ball(page, '6', 3);
  await ball(page, '0', 4);
  await ball(page, '2', 5);
  await page.keyboard.press('1');
  await expect(page.getByText('need 15 to win from 1 over')).toBeVisible();
  await expectAccessible(page);

  // Second innings: a boundary, then the chase falls short
  await startInnings(page);
  await ball(page, '4', 1);
  for (const count of [2, 3, 4, 5]) await ball(page, '0', count);
  await page.keyboard.press('1');
  await expect(page.getByText('Both innings are done. Record the result below.')).toBeVisible();

  // The result comes from the live score, not from typed numbers
  await expect(page.getByText(/won by 9 runs/)).toBeVisible();
  await page.getByRole('button', { name: 'End the match' }).click();
  await expect(page.getByText('Match ended', { exact: false }).first()).toBeVisible();

  // The points table shows the winner on top with a positive net run rate
  await page.goto(`${path}/tournament`);
  const table = page.getByRole('table').filter({ hasText: 'NRR' }).first();
  const top = table.getByRole('row').nth(1);
  await expect(top).toContainText(/\+9\.000/);
});
