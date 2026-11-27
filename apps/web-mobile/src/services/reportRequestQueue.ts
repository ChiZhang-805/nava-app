/** Serialize revisions of one report while sharing identical in-flight work.
 * Keys must include the account. Other weeks/accounts remain independent. */
export class ReportRequestQueue<T> {
  private readonly pending = new Map<string, { revision: string; promise: Promise<T> }>();

  async run(key: string, revision: string, execute: () => Promise<T>): Promise<T> {
    const active = this.pending.get(key);
    if (active) {
      if (active.revision === revision) return active.promise;
      try { await active.promise; } catch { /* A newer revision can still run. */ }
      return this.run(key, revision, execute);
    }
    const promise = Promise.resolve().then(execute);
    const entry = { revision, promise };
    this.pending.set(key, entry);
    try {
      return await promise;
    } finally {
      if (this.pending.get(key) === entry) this.pending.delete(key);
    }
  }
}
