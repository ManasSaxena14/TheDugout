import { expect, test } from '@playwright/test';
import { expectAccessible, guest } from './support';

// A host with no auction to run: they enter the teams, and the fixtures are there at once to score
test('a host runs a kabaddi tournament with only the teams entered', async ({ browser }) => {
  const host = await guest(browser);
  const { page } = host;
  await page.goto('/auctions/new?preset=scratch&kind=tournament');
  await expect(page.getByRole('heading', { name: 'Create your tournament' })).toBeVisible();
  // Nothing about purses, squads or the bidding clock
  await expect(page.getByLabel(/Purse per team/)).toHaveCount(0);

  await page.locator('label', { hasText: /^League$/ }).click();
  await page.getByLabel('Sport', { exact: true }).selectOption('kabaddi');
  await page.getByLabel('How many', { exact: true }).fill('3');
  const names = ['Red Raiders', 'Blue Bulls', 'Green Giants'];
  for (const [i, name] of names.entries()) {
    await page.getByLabel(`Team ${i + 1} name`).fill(name);
  }
  await page.getByLabel('Tournament name').fill('Mat Masters');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Create tournament' }).click();

  // Straight to the fixtures: three teams play each other once
  await expect(page).toHaveURL(/\/tournament$/);
  await expect(page.getByRole('heading', { name: 'Mat Masters' })).toBeVisible();
  await expect(page.getByText(/0 of 3 matches played/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open room' })).toHaveCount(0);
  await expectAccessible(page);

  // A side with no squad: the raider is named by hand
  await page.getByText('Match 1', { exact: true }).click();
  await page.getByRole('button', { name: 'Start the match' }).click();
  await expect(page.getByRole('textbox', { name: 'Raider', exact: true })).toHaveAttribute(
    'placeholder',
    'Not recorded',
  );
});
