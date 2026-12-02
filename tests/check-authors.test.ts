import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findBadCommits } from '../scripts/check-authors';

const root = path.resolve(import.meta.dirname, '..');

function run(cwd: string) {
  return spawnSync(
    'npx',
    ['tsx', path.join(root, 'scripts/check-authors.ts')],
    { cwd, encoding: 'utf8' },
  );
}

function repoWith(author: string, email: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'authors-'));
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: author,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: author,
    GIT_COMMITTER_EMAIL: email,
  };
  const git = (...a: string[]) =>
    execFileSync('git', a, { cwd: dir, env, stdio: 'pipe' });
  git('init', '-q');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
  git('add', '.');
  git('commit', '-q', '-m', 'test');
  return dir;
}

describe('check-authors', () => {
  it('besteht im Projekt-Repository', () => {
    expect(findBadCommits(root)).toEqual([]);
    expect(run(root).status).toBe(0);
  });

  it('besteht in einem Repository mit Factory-Identität', () => {
    expect(run(repoWith('Factory', 'factory@localhost')).status).toBe(0);
  });

  it('schlägt mit Liste (Hash, Autor, E-Mail) bei fremdem Autor fehl', () => {
    const dir = repoWith('Jane Doe', 'jane@example.com');
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Jane Doe <jane@example.com>');
    expect(r.stderr).toMatch(/[0-9a-f]{40}/);
    expect(findBadCommits(dir)).toHaveLength(1);
  });
});
