/// <reference lib="webworker" />
import { analyzeFile } from '../analysis/analyze';
import { loadReference } from '../reference/load';

export interface WorkerRequest {
  id: number;
  file: File;
}

const reference = loadReference();

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const { id, file } = ev.data;
  try {
    const result = await analyzeFile(file.name, file, reference, (stage) =>
      self.postMessage({ type: 'progress', id, stage }),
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
