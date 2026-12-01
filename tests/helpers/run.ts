import { analyzeFile, type FileResult } from '../../src/analysis/analyze';
import { loadReference } from '../../src/reference/load';
import { FIXTURES } from './fixtures';

export const reference = loadReference();

export function blobOf(bytes: Uint8Array): Blob {
  return new Blob([bytes as BlobPart]);
}

export async function analyzeFixture(name: string): Promise<FileResult> {
  const make = FIXTURES[name];
  if (!make) throw new Error(`unbekannte Fixture ${name}`);
  return analyzeFile(name, blobOf(make()), reference);
}
