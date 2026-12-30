import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { pathToFileURL } from 'node:url';
const home = process.env.E2E_URL || pathToFileURL('content/index.html').href;
async function audit(page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map((n) => n.target)])).toEqual([]);
}
test('@F1 contact and CV links are available on arrival', async ({ page }) => {
  await page.goto(home);
  const log = page.getByRole('log');
  await expect(log.getByRole('link')).toHaveCount(6);
  await audit(page);
});
test('@F2 help and command output remain accessible', async ({ page }) => {
  await page.goto(home);
  await page.getByRole('button', { name: 'help' }).click();
  await expect(page.getByRole('log')).toContainText('this list');
  await audit(page);
  const input = page.getByRole('textbox');
  await input.fill('contacts');
  await input.press('Enter');
  await expect(page.getByRole('log')).toContainText('Email me at');
  await audit(page);
});
for (const name of ['404', '50x']) {
  test('@F3 @' + name + ' return home', async ({ page }) => {
    await page.goto(new URL(name + '.html', home).href);
    const main = page.getByRole('main');
    const message = name === '404' ? 'csh: 404: no such file or directory' : 'csh: segmentation fault (core dumped)';
    await expect(main.getByRole('heading')).toHaveText(message);
    await expect(main.getByRole('link')).toHaveAttribute('href', 'https://mureev.com/');
    await audit(page);
    await page.route('https://mureev.com/', (route) => route.fulfill({ contentType: 'text/plain', body: 'Home' }));
    await main.getByRole('link').press('Enter');
    await expect(page).toHaveURL('https://mureev.com/');
    await expect(page.locator('body')).toHaveText('Home');
  });
}
