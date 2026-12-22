/** Test helper: returns the value, or fails the test with a clear message. Replaces `value!`. */
export function defined<T>(value: T | null | undefined, what = 'value'): T {
  if (value === undefined || value === null) {
    throw new Error(`Expected ${what} to be defined`);
  }
  return value;
}
