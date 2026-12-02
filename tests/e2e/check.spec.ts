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
  await page.goto('./');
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
  await page.goto('./');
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
  await page.goto('./');
  await page.getByRole('link', { name: 'Where are my model files?' }).click();
  await expect(page.getByText('~/.ollama/models/blobs').first()).toBeVisible();
  await page.getByRole('link', { name: 'About & Privacy' }).click();
  await expect(
    page.getByText('The legal notice (Impressum) required under German law'),
  ).toBeVisible();
});

const REASONS: Record<string, { has: RegExp[]; not: RegExp[] }> = {
  'trailing-payload': {
    has: [/of data after the model data/],
    not: [/disguised or duplicate/],
  },
  'duplicate-key': {
    has: [/disguised or duplicate/],
    not: [/of data after the model data/],
  },
  'nul-alias': {
    has: [/disguised or duplicate/],
    not: [/of data after the model data/],
  },
  'trailing-and-alias': {
    has: [/of data after the model data/, /disguised or duplicate/],
    not: [],
  },
};

for (const f of Object.keys(REASONS)) {
  test(`${f}.gguf: Warnkasten statt Export`, async ({ page }) => {
    await page.goto('./');
    await page.setInputFiles(
      '#file-input',
      path.join(FIXTURE_DIR, `${f}.gguf`),
    );
    const card = page.locator('article.card-suspicious');
    await expect(
      card.getByRole('heading', { name: /Do not use this file/ }),
    ).toBeVisible();
    await expect(card.locator('.warn-box')).toContainText('ollama rm');
    for (const re of REASONS[f]?.has ?? [])
      await expect(card.locator('.warn-box')).toContainText(re);
    for (const re of REASONS[f]?.not ?? [])
      await expect(card.locator('.warn-box')).not.toContainText(re);
    await expect(card.locator('.warn-box a')).toHaveAttribute('href', '#/help');
    await expect(card.getByText('Use a clean template')).toHaveCount(0);
    await expect(card.getByRole('button', { name: /Download/ })).toHaveCount(0);
  });
}

test('powershell-template.gguf: Export mit gelbem Hinweis darüber', async ({
  page,
}) => {
  await page.goto('./');
  await page.setInputFiles(
    '#file-input',
    path.join(FIXTURE_DIR, 'powershell-template.gguf'),
  );
  const card = page.locator('article.card-suspicious');
  await expect(card.getByText('Use a clean template')).toBeVisible();
  await expect(card.locator('.export > p.warn')).toContainText(
    'The template in this file is suspicious',
  );
  await expect(
    card.getByRole('button', { name: /Download \.jinja/ }),
  ).toBeVisible();
  await expect(card.locator('.warn-box')).toHaveCount(0);
});

test('clean.gguf: Export ohne Hinweis, sprechender Dateiname', async ({
  page,
}) => {
  await page.goto('./');
  await page.setInputFiles('#file-input', path.join(FIXTURE_DIR, 'clean.gguf'));
  const card = page.locator('article.card-none');
  await expect(card.getByText('Use a clean template')).toBeVisible();
  await expect(card.locator('.export > p.warn')).toHaveCount(0);
  await expect(card.locator('.export')).toContainText(
    /--chat-template-file qwen3-[a-z0-9-]+\.jinja/,
  );
});

test('Footer enthält Impressum, Datenschutz und weitere Tools', async ({
  page,
}) => {
  await page.goto('./');
  const footer = page.locator('footer');
  await expect(
    footer.getByRole('link', { name: 'Legal notice (Impressum)' }),
  ).toHaveAttribute('href', 'https://bramblebit.github.io/impressum.html');
  await expect(footer.getByRole('link', { name: 'Privacy' })).toHaveAttribute(
    'href',
    'https://bramblebit.github.io/datenschutz.html',
  );
  await expect(
    footer.getByRole('link', { name: 'More tools' }),
  ).toHaveAttribute('href', 'https://bramblebit.github.io/');
  await page.getByRole('link', { name: 'About & Privacy' }).click();
  await expect(page.locator('footer a')).toHaveCount(3);
});

test('About-Seite verweist auf zentrales Impressum und Datenschutz, ohne TODO', async ({
  page,
}) => {
  await page.goto('./#/about');
  const main = page.locator('main');
  await expect(
    main.locator('a[href="https://bramblebit.github.io/impressum.html"]'),
  ).toBeVisible();
  await expect(
    main.locator('a[href="https://bramblebit.github.io/datenschutz.html"]'),
  ).toBeVisible();
  await expect(main).toContainText('hosted on GitHub Pages');
  await expect(main).toContainText('never leave your computer');
  await expect(main).not.toContainText('TODO');
});

test('Seite, Stylesheet und Favicon werden unter /gguf-check/ geladen', async ({
  page,
}) => {
  const failed: string[] = [];
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(r.url());
  });
  await page.goto('./');
  await expect(page).toHaveURL(/\/gguf-check\/$/);
  await page.setInputFiles('#file-input', path.join(FIXTURE_DIR, 'clean.gguf'));
  await expect(page.locator('article.card-none')).toBeVisible();
  expect(failed).toEqual([]);
});
