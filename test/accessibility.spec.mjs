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
  await expect(log.getByRole('link')).toHaveCount(7);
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

test('@F2 only the wave continues after the intro and typing stops it', async ({ page }) => {
  await page.clock.install();
  await page.goto(home);
  const mark = page.locator('#out canvas');
  const sample = () =>
    mark.evaluate((c) => {
      const g = c.getContext('2d');
      return [0, 270].map((y) => g.getImageData(0, y, c.width, 120).data.reduce((sum, v, i) => sum + v * (i % 997), 0));
    });
  const first = await sample();
  await page.clock.runFor(250);
  expect(await sample()).not.toEqual(first);
  await page.clock.fastForward(5200);
  await page.clock.runFor(300);
  const [letters, wave] = await sample();
  await page.clock.runFor(500);
  const [nextLetters, nextWave] = await sample();
  expect(nextLetters).toBe(letters);
  expect(nextWave).not.toBe(wave);
  await page.keyboard.type('h');
  const paused = await sample();
  await page.clock.runFor(300);
  expect(await sample()).toEqual(paused);
  await page.keyboard.type('elp');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('log')).toContainText('this list');
});

test('@F2 pause and resume without executing a command', async ({ page }) => {
  await page.clock.install();
  await page.goto(home);
  const button = page.locator('#motion');
  const frame = () => page.locator('#out canvas').evaluate((c) => c.toDataURL());
  await button.press('Space');
  await expect(button).toHaveAccessibleName('Resume animation');
  const still = await frame();
  await page.clock.runFor(300);
  expect((await frame()) === still).toBe(true);
  await button.press('Enter');
  await page.clock.runFor(300);
  expect((await frame()) !== still).toBe(true);
  await page.locator('.launch button').click();
  await expect(button).toHaveAccessibleName('Resume animation');
  await expect(page.getByRole('log')).not.toContainText('command not found');
});

test('@F1 reduced motion keeps a static monogram and cursor', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto(home);
  const frame = () => page.locator('#out canvas').evaluate((c) => c.toDataURL());
  const first = await frame();
  await page.clock.runFor(300);
  expect((await frame()) === first).toBe(true);
  await expect(page.locator('#motion')).toHaveCount(0);
  await expect(page.locator('#cursor')).toHaveCSS('animation-name', 'none');
});
