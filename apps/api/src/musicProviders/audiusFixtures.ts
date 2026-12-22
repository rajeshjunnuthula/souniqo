/**
 * Two real tracks from api.audius.co (22 Dec 2026), trimmed to the fields that matter plus a few
 * extra ones, to prove that fields we do not read are ignored. The real answer has about 100
 * fields per track; see the 2c design. Keep every field's real SHAPE, even the ones we ignore (a
 * missing `artwork.mirrors` list once hid a bug that rejected every real track; the opt-in live
 * test, `pnpm --filter @souniqo/api test:live`, is the final check against the real service).
 */
export const realAudiusTracks: unknown[] = [
  {
    id: 'YmJWK',
    title: 'kirbytape mix vol. 13 - lofi house edition',
    duration: 1690,
    genre: 'Electronic',
    is_streamable: true,
    is_delete: false,
    is_unlisted: false,
    is_available: true,
    is_stream_gated: false,
    access: {
      stream: true,
      download: true,
    },
    stream_conditions: null,
    play_count: 23797,
    favorite_count: 352,
    release_date: '2022-06-06T12:00:00Z',
    artwork: {
      '150x150':
        'https://audius-03.staked.cloud/content/QmPHYjy9G8XDH6izXRJeBU7zD3NEeyuh6vap2cATvkisfu/150x150.jpg',
      '480x480':
        'https://audius-03.staked.cloud/content/QmPHYjy9G8XDH6izXRJeBU7zD3NEeyuh6vap2cATvkisfu/480x480.jpg',
      '1000x1000':
        'https://audius-03.staked.cloud/content/QmPHYjy9G8XDH6izXRJeBU7zD3NEeyuh6vap2cATvkisfu/1000x1000.jpg',
      mirrors: [
        'https://audius-creator-5.theblueprint.xyz',
        'https://audius-03.staked.cloud',
      ],
    },
    user: {
      id: 'QN9QR',
      name: 'omgkirby',
      handle: 'omgkirbyDAO',
    },
  },
  {
    id: 'YZv07',
    title: 'Lofi',
    duration: 45,
    genre: 'Hip-Hop/Rap',
    is_streamable: true,
    is_delete: false,
    is_unlisted: false,
    is_available: true,
    is_stream_gated: false,
    access: {
      stream: true,
      download: true,
    },
    stream_conditions: null,
    play_count: 2650,
    favorite_count: 94,
    release_date: '2021-01-20T13:02:00Z',
    artwork: {
      '150x150':
        'https://val018.open-audio-validator.com/content/QmduXD5yvSViKbYUDf8xXFcGxjp8dnuWcfsx2HvXT213qs/150x150.jpg',
      '480x480':
        'https://val018.open-audio-validator.com/content/QmduXD5yvSViKbYUDf8xXFcGxjp8dnuWcfsx2HvXT213qs/480x480.jpg',
      '1000x1000':
        'https://val018.open-audio-validator.com/content/QmduXD5yvSViKbYUDf8xXFcGxjp8dnuWcfsx2HvXT213qs/1000x1000.jpg',
      mirrors: [
        'https://audius-creator-5.theblueprint.xyz',
        'https://audius-03.staked.cloud',
      ],
    },
    user: {
      id: 'DBXOQ',
      name: 'sorrydeath',
      handle: 'bleuiloveyou',
    },
  },
];

/** A playable track as Audius describes it, ready to be changed one field at a time in tests. */
export function audiusTrack(
  changes: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'abc12',
    title: '  A Song  ',
    duration: 215,
    genre: 'Electronic',
    is_streamable: true,
    is_delete: false,
    is_unlisted: false,
    is_available: true,
    is_stream_gated: false,
    access: { stream: true, download: true },
    stream_conditions: null,
    play_count: 10,
    artwork: {
      '150x150': 'https://cdn.example/150.jpg',
      '480x480': 'https://cdn.example/480.jpg',
      '1000x1000': 'https://cdn.example/1000.jpg',
      mirrors: ['https://cdn.example'],
    },
    user: { id: 'u1', name: 'An Artist', handle: 'anartist' },
    ...changes,
  };
}
