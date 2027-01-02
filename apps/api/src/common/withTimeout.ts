/** Gives up on a Redis call that is slow, so a Redis problem never makes a request hang. */
export function withTimeout<Value>(
  work: Promise<Value>,
  timeoutMs: number,
): Promise<Value> {
  return new Promise<Value>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Redis did not answer in time.'));
    }, timeoutMs);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('Redis failed.'));
      },
    );
  });
}
