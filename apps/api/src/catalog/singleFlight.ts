/**
 * Runs one piece of work at a time per key. A caller that arrives while the same key is already
 * running waits for that run and shares its answer, so a burst of identical requests costs one.
 */
export class SingleFlight<Value> {
  private readonly running = new Map<string, Promise<Value>>();

  run(key: string, work: () => Promise<Value>): Promise<Value> {
    const existing = this.running.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const started = Promise.resolve()
      .then(work)
      .finally(() => {
        this.running.delete(key);
      });
    this.running.set(key, started);
    return started;
  }
}
