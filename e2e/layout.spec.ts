import { expect, type Page, test } from '@playwright/test';
import { guest, smallAuction } from './support';

// Nothing on the page is wider than a phone screen, so nobody has to scroll sideways
async function expectNoSidewaysScroll(page: Page) {
  const wide = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width) return [];
    // The outermost elements that reach past the screen's edge, to say what to fix
    return [...document.querySelectorAll('body *')]
      .filter((element) => element.getBoundingClientRect().right > width + 1)
      .filter((element) => getComputedStyle(element).position !== 'fixed')
      .slice(0, 3)
      .map(
        (element) => `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 60)}`,
      );
  });
  expect(wide, `Wider than the screen on ${page.url()}`).toEqual([]);
}

test('the main pages fit a phone screen without sideways scrolling', async ({ browser }) => {
  const host = await guest(browser);
  await expectNoSidewaysScroll(host.page);
  await expect(host.page.getByText(/demo project/i).first()).toBeAttached();

  const { orgId, path } = await smallAuction(host, {
    name: 'Pocket Cup',
    teams: [
      ['Lakeside Lions', 'LSL'],
      ['Hilltop Hornets', 'HTH'],
    ],
    players: ['Asha Verma,BAT', 'Bilal Khan,BOWL'],
    tournament: { format: 'league', legs: 1, length: { overs: 5 } },
  });
  for (const page of ['', '/players', '/rules', '/tournament']) {
    await host.page.goto(`${path}${page}`);
    await expect(host.page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSidewaysScroll(host.page);
  }

  const league = `/orgs/${orgId}`;
  for (const page of [
    league,
    `${league}/auctions`,
    `${league}/activity`,
    `${league}/settings`,
    '/status',
    '/account',
    '/auctions/new',
  ]) {
    await host.page.goto(page);
    await expect(host.page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expectNoSidewaysScroll(host.page);
  }

  await host.page.goto('/');
  await expectNoSidewaysScroll(host.page);
});
