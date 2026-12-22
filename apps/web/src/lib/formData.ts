/** A text field from submitted form data (empty when missing or not text). */
export function readText(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}
