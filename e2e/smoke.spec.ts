import { expect, test } from '@playwright/test';

test('Suzuki Connect Edge+ smoke test across all 4 tabs in Backup Mode', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().startsWith('INFO:')) {
      consoleErrors.push(msg.text());
    }
  });

  await page.goto('/admin');
  await page.getByRole('button', { name: /START DEMO/i }).click();

  // Enable Demo Backup Mode via [B] hotkey on Tab 1
  await page.keyboard.press('b');

  // Trigger 3 backup scenarios and verify alert/state updates
  await page.getByRole('button', { name: /Simulate Microsleep/i }).click();
  await page.waitForTimeout(2600);
  await page.getByRole('button', { name: 'Simulate Yawn (2 s)' }).click();
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: /Simulate Phone On Ear/i }).click();
  await page.waitForTimeout(400);

  // Switch through Tabs 2, 3, and 4
  await page.getByRole('button', { name: /Road Vision/i }).click();
  await expect(page.getByText(/Forward TTC Risk Gauge/i)).toBeVisible();

  await page.getByRole('button', { name: /V2V \/ V2I Mesh/i }).click();
  await expect(page.getByText(/500 m/i).filter({ visible: true }).first()).toBeVisible();

  await page.getByRole('button', { name: /Companion & Benchmarks/i }).click();
  await expect(
    page.getByText(/Reward-Only Safety Score/i).filter({ visible: true }).first(),
  ).toBeVisible();

  // Switch back to Cabin DMS and ensure stage remains active
  await page.getByRole('button', { name: /Cabin DMS/i }).click();
  await expect(page.locator('canvas').filter({ visible: true }).first()).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
