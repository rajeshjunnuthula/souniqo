const privateSuffixes = [
  '.localhost',
  '.local',
  '.internal',
  '.lan',
  '.home.arpa',
];
const ipv4Pattern = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Checks the address Audius gives us for a play link before we pass it to a browser.
 * It must be a plain https address to a named host: no credentials, no IP address, no
 * localhost or internal name. Returns the address, or undefined if it is not acceptable.
 *
 * A relative address is resolved against the address of the request that returned it.
 */
export function acceptablePlayAddress(
  location: string,
  requestUrl: string,
): string | undefined {
  let url: URL;
  try {
    url = new URL(location, requestUrl);
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase();
  const refused =
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    host === '' ||
    ipv4Pattern.test(host) ||
    host.includes(':') ||
    !host.includes('.') ||
    host === 'localhost' ||
    privateSuffixes.some((suffix) => host.endsWith(suffix));
  return refused ? undefined : url.href;
}
