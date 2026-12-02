import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

/** Minimaler YAML-Parser ist unnötig: Wir prüfen Struktur per Text und Einrückung. */
function noTabs(text: string) {
  expect(text).not.toMatch(/\t/);
}

describe('GitHub-Workflows', () => {
  it('pages.yml enthält Test- und Deploy-Job mit allen Schritten', () => {
    const y = read('.github/workflows/pages.yml');
    noTabs(y);
    expect(y).toMatch(/push:\s*\n\s+branches: \[main\]/);
    expect(y).toContain('workflow_dispatch');
    expect(y).not.toContain('pull_request');
    for (const s of [
      'npm ci',
      'npm test',
      'npm run lint',
      'npm run build',
      'npx playwright install --with-deps chromium',
      'npm run test:e2e',
      'actions/upload-pages-artifact',
      'path: dist',
      'actions/deploy-pages',
      'pages: write',
      'id-token: write',
      'name: github-pages',
      'needs: test',
    ])
      expect(y, s).toContain(s);
    expect(y).not.toContain('test:real');
    expect(y).toMatch(/^ {2}test:/m);
    expect(y).toMatch(/^ {2}deploy:/m);
  });

  it('real.yml läuft wöchentlich und manuell und führt test:real aus', () => {
    const y = read('.github/workflows/real.yml');
    noTabs(y);
    expect(y).toMatch(/schedule:\s*\n\s+- cron: ['"][^'"]+['"]/);
    expect(y).toContain('workflow_dispatch');
    expect(y).toContain('npm run test:real');
    expect(y).not.toContain('deploy-pages');
  });

  it('ci.yml (alter kombinierter Workflow) existiert nicht mehr', () => {
    expect(fs.existsSync(path.join(root, '.github/workflows/ci.yml'))).toBe(
      false,
    );
  });
});

describe('package.json und Doku', () => {
  const pkg = JSON.parse(read('package.json'));
  it('hat repository, homepage, bugs von bramblebit und kein author', () => {
    expect(pkg.homepage).toBe('https://bramblebit.github.io/gguf-check/');
    expect(JSON.stringify(pkg.repository)).toContain(
      'github.com/bramblebit/gguf-check',
    );
    expect(pkg.bugs.url).toBe(
      'https://github.com/bramblebit/gguf-check/issues',
    );
    expect(pkg).not.toHaveProperty('author');
    expect(pkg.scripts['check-authors']).toBeTruthy();
  });

  it('README verlinkt Live-Seite und zentrale Seiten', () => {
    const r = read('README.md');
    expect(r.split('\n').slice(0, 6).join('\n')).toContain(
      'https://bramblebit.github.io/gguf-check/',
    );
    expect(r).toContain('## Legal notice & privacy');
    expect(r).toContain('https://bramblebit.github.io/impressum.html');
    expect(r).toContain('https://bramblebit.github.io/datenschutz.html');
  });

  it('PUBLISHING.md enthält die Schritte und keine persönlichen Daten', () => {
    const p = read('PUBLISHING.md');
    for (const s of [
      'npm run check-authors',
      'bramblebit',
      'Fine-grained',
      'Contents: Read and write',
      'Workflows: Read and write',
      'GitHub Actions',
      'https://bramblebit.github.io/gguf-check/',
      'bramblebit.github.io',
    ])
      expect(p, s).toContain(s);
    expect(p).not.toMatch(/@(?!localhost)[a-z0-9-]+\.[a-z]{2,}/i);
  });
});
