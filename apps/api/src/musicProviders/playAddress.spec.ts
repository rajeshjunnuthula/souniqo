import { describe, expect, it } from 'vitest';
import { acceptablePlayAddress } from './playAddress.js';

const requestUrl = 'https://api.audius.co/v1/tracks/abc/stream';

describe('acceptablePlayAddress', () => {
  it('accepts a signed https address on a named host', () => {
    const address =
      'https://creatornode.audius.co/tracks/cidstream/Qm123?signature=%7B%22a%22%3A1%7D';
    expect(acceptablePlayAddress(address, requestUrl)).toBe(address);
  });

  it('accepts hosts that are not on an audius.co domain (content nodes are run by others)', () => {
    expect(
      acceptablePlayAddress(
        'https://audius-03.staked.cloud/content/x',
        requestUrl,
      ),
    ).toBeDefined();
  });

  it('resolves a relative address against the request address', () => {
    expect(acceptablePlayAddress('/tracks/x?sig=1', requestUrl)).toBe(
      'https://api.audius.co/tracks/x?sig=1',
    );
  });

  it.each([
    ['http', 'http://creatornode.audius.co/x'],
    ['credentials', 'https://user:pass@creatornode.audius.co/x'],
    ['a username only', 'https://user@creatornode.audius.co/x'],
    ['an IPv4 address', 'https://203.0.113.9/x'],
    ['a private IPv4 address', 'https://10.0.0.5/x'],
    ['the metadata address', 'https://169.254.169.254/latest/meta-data'],
    ['an IPv6 address', 'https://[::1]/x'],
    ['an IPv6 mapped address', 'https://[::ffff:127.0.0.1]/x'],
    ['localhost', 'https://localhost/x'],
    ['a localhost subdomain', 'https://app.localhost/x'],
    ['a single-label host', 'https://intranet/x'],
    ['a .local host', 'https://printer.local/x'],
    ['a .internal host', 'https://db.internal/x'],
    ['a javascript address', 'javascript:alert(1)'],
    ['a data address', 'data:audio/mpeg;base64,AAAA'],
    ['a file address', 'file:///etc/passwd'],
    ['a protocol-relative address to an IP', '//127.0.0.1/x'],
  ])('refuses %s', (_name, address) => {
    expect(acceptablePlayAddress(address, requestUrl)).toBeUndefined();
  });

  it('refuses text that is not an address', () => {
    expect(acceptablePlayAddress('http://', 'not a url')).toBeUndefined();
  });
});
