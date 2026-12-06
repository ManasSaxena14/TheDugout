import { expect, test } from '@playwright/test';
import { expectAccessible, guest } from './support';

test('the landing page says it is a demo, and a visitor can try it as a guest', async ({
  page,
  browser,
}) => {
  await page.goto('/');
  await expect(page.getByText(/The Dugout is a demo project/)).toBeVisible();
  await expectAccessible(page);

  const visitor = await guest(browser);
  await expect(visitor.page.getByText(/The Dugout is a demo project/)).toBeVisible();
  await expect(visitor.page.getByRole('link', { name: 'Create auction' })).toBeVisible();
  await expectAccessible(visitor.page);
});
