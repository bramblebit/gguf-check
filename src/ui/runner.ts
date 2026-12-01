import type { FileResult } from '../analysis/analyze';

type Msg =
  | { type: 'progress'; id: number; stage: string }
  | { type: 'result'; id: number; result: FileResult }
  | { type: 'failure'; id: number; message: string };

interface Job {
  file: File;
  onProgress: (stage: string) => void;
  resolve: (r: FileResult) => void;
  reject: (e: Error) => void;
}

/** Führt Prüfungen nacheinander in einem Web Worker aus, damit die Oberfläche nicht einfriert. */
export class Runner {
  private worker: Worker | null = null;
  private queue: (Job & { id: number })[] = [];
  private current: (Job & { id: number }) | null = null;
  private nextId = 1;

  run(file: File, onProgress: (stage: string) => void): Promise<FileResult> {
    return new Promise((resolve, reject) => {
      this.queue.push({ id: this.nextId++, file, onProgress, resolve, reject });
      this.pump();
    });
  }

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(
        new URL('../worker/worker.ts', import.meta.url),
        { type: 'module' },
      );
      this.worker.onmessage = (ev: MessageEvent<Msg>) =>
        this.onMessage(ev.data);
      this.worker.onerror = (ev) =>
        this.finish((j) => j.reject(new Error(ev.message || 'worker error')));
    }
    return this.worker;
  }

  private onMessage(m: Msg): void {
    if (!this.current || this.current.id !== m.id) return;
    if (m.type === 'progress') this.current.onProgress(m.stage);
    else if (m.type === 'result') this.finish((j) => j.resolve(m.result));
    else this.finish((j) => j.reject(new Error(m.message)));
  }

  private finish(fn: (j: Job) => void): void {
    const job = this.current;
    this.current = null;
    if (job) fn(job);
    this.pump();
  }

  private pump(): void {
    if (this.current) return;
    const next = this.queue.shift();
    if (!next) return;
    this.current = next;
    this.ensureWorker().postMessage({ id: next.id, file: next.file });
  }
}
