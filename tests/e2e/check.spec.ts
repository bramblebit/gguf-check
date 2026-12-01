import { expect, test } from '@playwright/test';
import path from 'node:path';
import { writeFixtures, FIXTURE_DIR } from '../helpers/fixtures';

test.beforeAll(() => {
  writeFixtures();
});

test('zwei Dateien ergeben zwei Karten mit den richtigen Stufen', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/');
  await page.setInputFiles('#file-input', [
    path.join(FIXTURE_DIR, 'trailing-payload.gguf'),
    path.join(FIXTURE_DIR, 'clean.gguf'),
  ]);
  const cards = page.locator('article.card');
  await expect(cards).toHaveCount(2);
  const bad = page.locator('article.card', {
    hasText: 'trailing-payload.gguf',
  });
  const good = page
    .locator('article.card', { hasText: 'clean.gguf' })
    .filter({ hasNotText: 'trailing-payload' });
  await expect(bad).toHaveClass(/card-suspicious/);
  await expect(bad).toContainText('4.2 MB');
  await expect(bad).toContainText('Windows executable');
  await expect(good).toHaveClass(/card-none/);
  await expect(good).toContainText('Matches official template');
  await expect(good).toContainText('Qwen 3');
  expect(requests.every((u) => u.startsWith('http://localhost:4173'))).toBe(
    true,
  );
});

test('Template wird mit markierten Treffern angezeigt', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles(
    '#file-input',
    path.join(FIXTURE_DIR, 'powershell-template.gguf'),
  );
  const card = page.locator('article.card-suspicious');
  await expect(card).toBeVisible();
  await card.getByText('Show template').click();
  await expect(card.locator('mark.hit-suspicious').first()).toContainText(
    /powershell/i,
  );
});

test('Hilfe- und About-Seite sind erreichbar', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Where are my model files?' }).click();
  await expect(page.getByText('~/.ollama/models/blobs').first()).toBeVisible();
  await page.getByRole('link', { name: 'About & Privacy' }).click();
  await expect(page.getByText('TODO: Impressum ergänzen')).toBeVisible();
});
