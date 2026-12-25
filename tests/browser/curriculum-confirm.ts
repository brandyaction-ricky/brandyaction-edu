import { expect, type Page } from '@playwright/test';

export async function chooseInEditorDialog(page: Page, button: string, ...details: string[]) {
  const dialog = page.locator('dialog.admin-dialog[open]').last();
  await expect(dialog).toBeVisible();
  for (const detail of details) await expect(dialog).toContainText(detail);
  await dialog.getByRole('button', { name: button, exact: true }).click();
}
