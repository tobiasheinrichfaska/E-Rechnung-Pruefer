import { expect, test } from '@playwright/test';
import { officialText } from '../support/fixtures';
import { openApp, sideEffects, upload } from './helpers';

// The two states of the rules (Tobias 2026-12-13): today's formats and those from 2027.
const WITHOUT_DELIVERY = officialText('cen/CII_example1.xml').replace(
  /<ram:ApplicableHeaderTradeDelivery\b[\s\S]*?<\/ram:ApplicableHeaderTradeDelivery>|<ram:ApplicableHeaderTradeDelivery\s*\/>/,
  '',
);

test('starts with today, names the new formats and checks the same file again after a switch', async ({
  page,
}) => {
  const problems = await openApp(page);
  const today = page.getByRole('radio', { name: 'Stand heute' });
  const newer = page.getByRole('radio', { name: 'Stand 04.01.2027' });
  await expect(today).toBeChecked();
  await expect(page.getByTestId('stand-hinweis')).toContainText('Ab dem 04.01.2027');

  await upload(page, 'rechnung.xml', new TextEncoder().encode(WITHOUT_DELIVERY), 'application/xml');
  await expect(page.getByTestId('checked-stand')).toHaveText('Geprüft nach: Stand heute');
  await expect(page.getByTestId('verdict')).toContainText('Formatfehler');

  // by keyboard, so the focus is on the choice in every browser and stays there
  await today.focus();
  await page.keyboard.press('ArrowRight');
  await expect(newer).toBeChecked();
  await expect(newer).toBeFocused();
  await expect(page.getByTestId('checked-stand')).toHaveText('Geprüft nach: Stand 04.01.2027');
  await expect(page.getByTestId('verdict')).not.toContainText('Formatfehler');

  await today.check();
  await expect(page.getByTestId('verdict')).toContainText('Formatfehler');
  expect(problems).toEqual([]);
  expect(await sideEffects(page)).toEqual([]);
});

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openApp(page);
  await expect(page.getByRole('radio', { name: 'Stand 04.01.2027' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
