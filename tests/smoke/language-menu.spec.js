// Language menu: KA / EN / RU from the header chip, and Russian browsers land on Russian.
import { test, expect } from '@playwright/test';

async function open(page, query = 'view=3d') {
  await page.route(/googletagmanager|bitrix24|b24-/, (r) => r.abort());
  await page.goto(`/?${query}`);
  await page.waitForFunction(() => document.querySelector('#loading')?.classList.contains('done'), null, { timeout: 60_000 });
}

test('the language chip opens a menu with Georgian, English and Russian', async ({ page }) => {
  await open(page);
  await expect(page.locator('#lang')).toHaveText('KA');
  await page.locator('#lang').click();
  const menu = page.locator('#lang-menu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('button')).toHaveText(['ქართული', 'English', 'Русский', 'עברית']);
  await expect(menu.locator('[data-lang="ar"]')).toHaveCount(0);
  const box = await menu.boundingBox();
  const vp = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  await menu.locator('[data-lang="ru"]').click();
  await expect(menu).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.locator('#lang')).toHaveText('RU');
  await expect(page.locator('#start')).toHaveText('Выбрать квартиру');
  await page.locator('#lang').click();
  await menu.locator('[data-lang="en"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#start')).toHaveText('Find an apartment');
  await page.locator('#lang').click();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test.describe('a browser set to Russian', () => {
  test.use({ locale: 'ru-RU' });
  test('opens in Russian, and a saved choice wins after that', async ({ page }) => {
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await expect(page.locator('#start')).toHaveText('Выбрать квартиру');
    await page.locator('#lang').click();
    await page.locator('#lang-menu [data-lang="ka"]').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ka');
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ka');
  });
  test('the render view opens in Russian too', async ({ page }) => {
    await page.route(/googletagmanager|bitrix24|b24-/, (r) => r.abort());
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await expect(page.locator('[data-i18n="explore"]').first()).toHaveText('Выбрать квартиру');
  });
});

test('Hebrew reads right to left', async ({ page }) => {
  await open(page, 'view=3d&lang=he');
  await expect(page.locator('html')).toHaveAttribute('lang', 'he');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#lang')).toHaveText('HE');
  await expect(page.locator('#start')).toHaveText('מצאו דירה');
  await page.locator('#lang').click();
  await page.locator('#lang-menu [data-lang="ka"]').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test('Arabic is not offered', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  await open(page, 'view=render&lang=ar');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ka');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('#lang')).toHaveText('KA');
  await page.locator('#lang').click();
  await expect(page.locator('#lang-menu [data-lang="ar"]')).toHaveCount(0);
  await expect(page.locator('#lang-menu')).not.toContainText('العربية');
  const html = await page.content();
  expect(html).not.toContain('hreflang="ar"');
  expect(errors).toEqual([]);
  for (const path of ['/ar', '/ar/', '/ar/index.html']) {
    const res = await page.request.get(path);
    expect(res.status(), path).toBe(404);
  }
});

test.describe('a browser set to Hebrew', () => {
  test.use({ locale: 'he-IL' });
  test('opens in Hebrew', async ({ page }) => {
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'he');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
});

test.describe('a browser set to Arabic', () => {
  test.use({ locale: 'ar' });
  test('opens in Georgian', async ({ page }) => {
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ka');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.locator('#start')).toHaveText('აირჩიე ბინა');
  });
});
