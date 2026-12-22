interface StoredCookie {
  name: string;
  value: string;
  path: string;
}

/**
 * A tiny browser cookie store: remembers Set-Cookie headers, forgets expired ones, and
 * only sends a cookie to paths inside its Path. Lets the tests behave like a real browser.
 */
export class CookieJar {
  private readonly cookies = new Map<string, StoredCookie>();

  update(response: { headers: Record<string, unknown> }): void {
    const raw = response.headers['set-cookie'];
    const lines = Array.isArray(raw) ? (raw as string[]) : [];
    for (const line of lines) {
      const [pair = '', ...attributes] = line
        .split(';')
        .map((part) => part.trim());
      const separator = pair.indexOf('=');
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      const attributeMap = new Map<string, string>();
      for (const attribute of attributes) {
        const index = attribute.indexOf('=');
        attributeMap.set(
          (index < 0 ? attribute : attribute.slice(0, index)).toLowerCase(),
          index < 0 ? '' : attribute.slice(index + 1),
        );
      }
      const path = attributeMap.get('path') ?? '/';
      const expires = attributeMap.get('expires');
      const expired =
        attributeMap.get('max-age') === '0' ||
        (expires !== undefined && new Date(expires).getTime() <= Date.now());
      const key = `${name}|${path}`;
      if (expired || value === '') {
        this.cookies.delete(key);
      } else {
        this.cookies.set(key, { name, value, path });
      }
    }
  }

  /** Stores a cookie by hand, for example a token an attacker has stolen. */
  set(name: string, value: string, path = '/'): void {
    this.cookies.set(`${name}|${path}`, { name, value, path });
  }

  get(name: string): string | undefined {
    return [...this.cookies.values()].find((cookie) => cookie.name === name)
      ?.value;
  }

  names(): string[] {
    return [...this.cookies.values()].map((cookie) => cookie.name).sort();
  }

  /** The Cookie header a browser would send for a request to `requestPath`. */
  header(requestPath: string): string {
    return [...this.cookies.values()]
      .filter(
        (cookie) =>
          requestPath === cookie.path ||
          requestPath.startsWith(
            cookie.path.endsWith('/') ? cookie.path : `${cookie.path}/`,
          ),
      )
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join('; ');
  }
}

/** The attributes of one Set-Cookie header, lower-cased, e.g. ['httponly', 'samesite=lax', 'path=/']. */
export function cookieAttributes(
  response: { headers: Record<string, unknown> },
  name: string,
): string[] {
  const raw = response.headers['set-cookie'];
  const lines = Array.isArray(raw) ? (raw as string[]) : [];
  const line = lines.find((candidate) => candidate.startsWith(`${name}=`));
  if (line === undefined) {
    throw new Error(`no Set-Cookie for ${name}`);
  }
  return line
    .split(';')
    .slice(1)
    .map((part) => part.trim().toLowerCase());
}
