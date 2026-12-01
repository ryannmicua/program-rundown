import { expect, test } from '@playwright/test';
import { fixture } from '../test/support.js';

test('coordinator defines a Participant once, reuses it by role on Items, blocks, and Footer, and sees profile updates in the reader', async ({ page }) => {
  const app = await fixture();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(`${app.origin}/signin`);
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await page.getByRole('link', { name: 'New Program' }).click();
    await page.getByLabel('Title', { exact: true }).fill('U7 Reuse Placeholder');
    await page.getByRole('button', { name: 'Save Draft' }).click();
    await page.getByRole('button', { name: 'Add top-level Section' }).click();
    const section = page.getByRole('region', { name: 'Section 1: Unheaded' });
    await section.getByRole('button', { name: 'Add Item' }).click();
    await page.getByLabel('Item label').fill('Opening Song');
    await page.getByLabel('Detail (optional)').fill('Amazing Grace');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Program saved.');

    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Saved Participants' }).click();
    const panel = page.getByRole('complementary', { name: 'Participant definitions' });
    await panel.getByLabel('Definition role').fill('Speaker');
    await panel.getByLabel('Definition name').fill('Alex Placeholder');
    await panel.getByLabel('Honorific').fill('Dr.');
    await panel.getByLabel('Position').fill('Education Director');
    await panel.getByLabel('Organization').fill('Example Conference');
    await panel.getByLabel('Participant subtitle').fill('Guest speaker');
    await panel.getByRole('button', { name: 'Add saved Participant' }).click();
    await expect(panel.getByRole('status')).toContainText('Participant created.');
    await panel.getByLabel('Search saved Participants').fill('Missing Placeholder');
    await expect(panel.getByText(/No saved Participants match/)).toContainText('add a new definition above');
    await panel.getByLabel('Search saved Participants').fill('Alex Placeholder');

    const item = page.getByRole('group', { name: 'Item: Opening Song' });
    await item.getByRole('button', { name: 'Reuse a saved Participant' }).click();
    await item.getByLabel('Find Participant to reuse').fill('Missing Placeholder');
    await expect(item.getByText(/No saved Participants match/)).toContainText('add a definition from More');
    await item.getByLabel('Find Participant to reuse').fill('');
    await item.getByLabel('Display reference by').selectOption('role');
    await page.getByRole('region', { name: 'Section 1: Unheaded' }).getByRole('button', { name: 'Reuse a saved Participant for Unheaded Section' }).click();
    await page.getByRole('region', { name: 'Section 1: Unheaded' }).getByLabel('Display reference by').first().selectOption('role');
    await page.getByRole('button', { name: 'Add Footer role' }).click();
    await page.getByLabel('Footer role title').fill('Presider');
    const footer = page.getByRole('group', { name: 'Footer: Presider' });
    await footer.getByRole('button', { name: 'Reuse a saved Participant' }).click();
    await footer.getByLabel('Display reference by').selectOption('role');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Program saved.')).toBeVisible();
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByRole('article').getByText('Dr. Alex Placeholder')).toHaveCount(3);
    await expect(page.getByRole('article').getByText('Education Director, Example Conference')).toHaveCount(3);
    await expect(page.getByRole('article').getByText('Guest speaker')).toHaveCount(3);

    const definition = panel.getByRole('listitem').filter({ hasText: 'Alex Placeholder' });
    await definition.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByText('This change will update references in these Programs:')).toBeVisible();
    await expect(panel.getByText('U7 Reuse Placeholder (Draft)', { exact: true })).toBeVisible();
    await panel.getByLabel('Position').fill('Senior Education Director');
    await panel.getByRole('button', { name: 'Save Participant changes' }).click();
    await expect(page.getByRole('article').getByText('Senior Education Director, Example Conference')).toHaveCount(3);
    await page.getByRole('button', { name: 'Publish Program' }).click();
    await expect(page.getByText('Program published.')).toBeVisible();
    const link = page.locator('.share-link a');
    const reader = await page.context().newPage();
    await reader.goto(new URL(await link.getAttribute('href') || '', app.origin).href);
    await expect(reader.getByText('Senior Education Director, Example Conference')).toHaveCount(3);
    expect(errors).toEqual([]);
  } finally { await app.close(); }
});
