import { test, expect } from '@playwright/test';
import { fixture } from '../test/support.js';

test('composes and reorders Sections and Items with pointer and keyboard controls, then reopens the saved rundown', async ({ page }, testInfo) => {
  const app = await fixture();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(`${app.origin}/signin`);
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await page.getByRole('link', { name: 'New Program' }).click();
    await page.getByLabel('Title', { exact: true }).fill('Community Gathering');
    await page.getByRole('button', { name: 'Save Draft', exact: true }).click();
    const editor = page.getByRole('region', { name: 'Program editor' });
    const labels = () => editor.locator('.row-label').allTextContents();
    await expect(editor.getByText('No Sections yet.', { exact: false })).toBeVisible();
    await editor.getByRole('button', { name: 'Add top-level Section', exact: true }).click();
    let opening = editor.getByRole('region', { name: 'Section 1: Unheaded', exact: true });
    await opening.getByLabel('Section heading (optional)').fill('Call to Worship');
    opening = editor.getByRole('region', { name: 'Section 1: Call to Worship', exact: true });
    await opening.getByLabel('Start time (optional)', { exact: true }).fill('09:00');
    for (const label of ['*Introit', 'Prayer']) {
      await opening.getByRole('button', { name: 'Add Item', exact: true }).click();
      const item = opening.getByRole('group', { name: 'Item: New Item', exact: true });
      await item.getByLabel('Item label', { exact: true }).fill(label);
    }
    const introit = opening.getByRole('group', { name: 'Item: *Introit', exact: true });
    await introit.getByLabel('Detail (optional)').fill('A long welcome line that wraps naturally on a small screen.\nA second line in the same Item.');
    await introit.getByLabel('End time (optional)').fill('09:10');
    await opening.getByRole('button', { name: 'Move Prayer up', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(opening.getByLabel('Item label').first()).toHaveValue('Prayer');
    await editor.getByRole('button', { name: 'Add top-level Section', exact: true }).click();
    let closing = editor.getByRole('region', { name: 'Section 2: Unheaded', exact: true });
    await closing.getByRole('button', { name: 'Add Item', exact: true }).click();
    await closing.getByLabel('Item label').fill('Closing Remarks');
    await editor.getByRole('button', { name: 'Move Unheaded Section up', exact: true }).click();
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor.getByRole('status')).toHaveText('Program saved.');
    await page.reload();
    // Reopened rows rest closed: the order shows on the rows themselves.
    expect(await labels()).toEqual(['Unheaded Section', 'Closing Remarks', 'Call to Worship', 'Prayer', '*Introit']);
    await editor.getByRole('button', { name: 'Edit *Introit', exact: true }).click();
    await expect(editor.getByRole('group', { name: 'Item: *Introit', exact: true }).getByLabel('End time (optional)')).toHaveValue('09:10');
    await expect(editor.getByRole('group', { name: 'Item: *Introit', exact: true }).getByLabel('Detail (optional)')).toHaveValue(/second line in the same Item/);
    await editor.getByRole('button', { name: 'Edit Call to Worship', exact: true }).click();
    await expect(editor.getByRole('region', { name: 'Section 2: Call to Worship', exact: true }).getByLabel('Start time (optional)').first()).toHaveValue('09:00');
    await editor.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(editor.getByRole('region', { name: 'Rundown preview' }).getByRole('listitem')).toHaveCount(3);
    await editor.getByRole('button', { name: 'Edit', exact: true }).click();
    for (const width of [1280, 768, 390]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await editor.screenshot({ path: testInfo.outputPath(`compose-${width}.png`) });
    }
    await editor.getByRole('button', { name: 'Edit Closing Remarks', exact: true }).click();
    await editor.getByRole('group', { name: 'Item: Closing Remarks', exact: true }).getByRole('button', { name: 'Remove Item', exact: true }).click();
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor.getByRole('status')).toHaveText('Program saved.');
    await page.reload();
    expect(await labels()).toEqual(['Unheaded Section', 'Call to Worship', 'Prayer', '*Introit']);
    await editor.getByRole('button', { name: 'Edit Call to Worship', exact: true }).click();
    await editor.getByRole('region', { name: 'Section 2: Call to Worship', exact: true }).getByRole('button', { name: 'Remove Section and its contents', exact: true }).click();
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor.getByRole('status')).toHaveText('Program saved.');
    await page.reload();
    expect(await labels()).toEqual(['Unheaded Section']);
    expect(errors).toEqual([]);
  } finally { await app.close(); }
});
