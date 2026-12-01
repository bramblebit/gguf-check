/// <reference lib="webworker" />
import { analyzeFile } from '../analysis/analyze';
import type { Reference } from '../analysis/reference';

export interface WorkerRequest {
  id: number;
  file: File;
}

/** Referenzsammlung erst bei der ersten Prüfung aus der eigenen Seite nachladen (ADR 0009). */
let referencePromise: Promise<Reference> | null = null;
function reference(): Promise<Reference> {
  referencePromise ??= import('../reference/load').then((m) =>
    m.loadReference(),
  );
  return referencePromise;
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const { id, file } = ev.data;
  try {
    const result = await analyzeFile(
      file.name,
      file,
      await reference(),
      (stage) => self.postMessage({ type: 'progress', id, stage }),
    );
    self.postMessage({ type: 'result', id, result });
  } catch (e) {
    self.postMessage({
      type: 'failure',
      id,
      message: e instanceof Error ? e.message : String(e),
    });
  }
};
