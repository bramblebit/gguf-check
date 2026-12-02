import { execFileSync } from 'node:child_process';

/** Erwartete Identität für Autor und Committer (keine persönlichen Daten in der Historie). */
export const EXPECTED = 'Factory <factory@localhost>';

export interface BadCommit {
  hash: string;
  author: string;
  committer: string;
}

/** Liefert alle Commits aus `cwd`, bei denen Autor oder Committer abweicht. */
export function findBadCommits(cwd: string): BadCommit[] {
  const out = execFileSync(
    'git',
    ['log', '--all', '--format=%H%x09%an <%ae>%x09%cn <%ce>'],
    { cwd, encoding: 'utf8' },
  );
  return out
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t') as [string, string, string])
    .filter(([, a, c]) => a !== EXPECTED || c !== EXPECTED)
    .map(([hash, author, committer]) => ({ hash, author, committer }));
}

if (process.argv[1]?.endsWith('check-authors.ts')) {
  const bad = findBadCommits(process.cwd());
  if (bad.length > 0) {
    console.error(`Commits mit anderem Autor oder Committer als ${EXPECTED}:`);
    for (const b of bad)
      console.error(`${b.hash}  Autor: ${b.author}  Committer: ${b.committer}`);
    process.exit(1);
  }
  console.log(`Alle Commits stammen von ${EXPECTED}.`);
}
