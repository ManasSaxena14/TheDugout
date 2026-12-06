import { expect, test } from '@playwright/test';
import { guest, smallAuction, visitor } from './support';

// The core of the product: a host starts a draft room, a second person joins by the room link
// and bids from their own browser, and the hammer falls on every screen at once.
test('a host starts a draft room and a guest bids live from another browser', async ({
  browser,
}) => {
  const host = await guest(browser);
  const { auction, path } = await smallAuction(host, {
    name: 'Browser Cup',
    teams: [
      ['Coast Kings', 'CKG'],
      ['Valley Stars', 'VST'],
    ],
    players: ['Asha Verma,BAT', 'Bilal Khan,BOWL', 'Chirag Rao,AR', 'Divya Sen,WK'],
  });

  // Someone with only the room link joins as a guest and takes a team
  const bidderContext = await visitor(browser);
  const bidder = await bidderContext.newPage();
  await bidder.goto(`/join/${auction.joinCode}`);
  await bidder.getByLabel('Your name').fill('Priya');
  await bidder.getByRole('radio', { name: /VST/ }).check({ force: true });
  await bidder.getByRole('button', { name: 'Join and take this team' }).click();
  await expect(bidder).toHaveURL(/\/orgs\/.+\/auctions\//);

  // The host starts the auction straight from draft, with a bot for the other team
  await host.page.goto(path);
  await host.page.getByRole('button', { name: 'Start auction' }).click();
  await host.page.getByRole('button', { name: /^Start with/ }).click();
  await expect(host.page).toHaveURL(/\/room$/);

  await bidder.goto(`${path}/room`);
  const bid = bidder.getByRole('button', { name: /^Bid / });
  await expect(bid).toBeEnabled({ timeout: 20_000 });
  await bid.click();

  // The host's screen shows the bidder's team leading, then the hammer falls
  const sell = host.page.getByRole('button', { name: 'Sold now' });
  await expect(sell).toBeEnabled({ timeout: 15_000 });
  await sell.click();
  await expect(bidder.getByRole('alert').filter({ hasText: /S\s*o\s*l\s*d/i })).toBeVisible();
  await expect(host.page.getByRole('alert').filter({ hasText: /S\s*o\s*l\s*d/i })).toBeVisible();

  await bidderContext.close();
});
