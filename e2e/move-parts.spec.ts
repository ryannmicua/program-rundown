import { test, expect } from '@playwright/test';
import { fixture } from '../test/support.js';
import { seedProduct } from '../src/demo/seed.js';
import { openProduct } from '../src/db/product.js';

test('moves a shared Participant between Sabbath Programs and keeps occupied destination Parts', async ({ page }) => {
  const app = await fixture();
  try {
    seedProduct({ APP_ENV: 'dev', PRODUCT_DB_PATH: app.config.productPath, DEV_COORDINATOR_ISSUER: app.config.testerIssuer, DEV_COORDINATOR_SUBJECT: app.config.testerSubject });
    const db = openProduct(app.config.productPath);
    let sourceId: number, destinationId: number;
    try {
      sourceId = Number((db.prepare("SELECT id FROM programs WHERE seed_key = 'demo-divine-worship'").get() as { id: number }).id);
      destinationId = Number((db.prepare("SELECT id FROM programs WHERE seed_key = 'demo-sabbath-school'").get() as { id: number }).id);
    } finally { db.close(); }
    await page.goto(`${app.origin}/signin`);
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await page.goto(`${app.origin}/programs/${sourceId}`);
    await page.getByRole('button', { name: 'Edit Welcome', exact: true }).click();
    const source = page.getByRole('group', { name: 'Item: Welcome' });
    await source.getByRole('button', { name: 'Move or copy Part' }).click();
    await page.getByLabel('Destination Program').selectOption(String(destinationId));
    await page.getByLabel('Destination Item, block, or Footer role').selectOption({ label: 'Main Program' });
    await expect(page.getByText('Existing destination Parts will stay in place:')).toBeVisible();
    const transfer = page.getByRole('region', { name: 'Move or copy Dr. Alex Placeholder' });
    await expect(transfer.getByText(/Congregation Placeholder — Existing assignment stays/)).toBeVisible();
    await source.getByRole('button', { name: 'Move selected Part here' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Part moved to Main Program' })).toBeVisible();
    await expect(source.locator('.part-fields')).toHaveCount(0);
    await page.goto(`${app.origin}/programs/${destinationId}`);
    await expect(page.getByRole('list', { name: 'Parts for Main Program' }).getByRole('listitem')).toHaveCount(3);
  } finally { await page.close(); await app.close(); }
});
