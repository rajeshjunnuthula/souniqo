/** What a person did with a song, as far as taste is concerned. */
export type SignalKind =
  'liked' | 'inPlaylist' | 'completed' | 'started' | 'skippedEarly';

/**
 * How much each action says about taste. Starting values, chosen by judgement and not yet
 * calibrated: a deliberate like says most, merely starting a song says little.
 */
export const signalStrength: Record<SignalKind, number> = {
  liked: 5,
  inPlaylist: 3,
  completed: 2,
  started: 0.5,
  skippedEarly: -2,
};

/** How much each part counts towards a song's score. Every part is between -1 and 1. */
export const scoreWeights = { artist: 0.35, genre: 0.35, standing: 0.3 };

const secondMs = 1000;
const dayMs = 24 * 60 * 60 * secondMs;
const hourSeconds = 60 * 60;

export const recommendationSettings = {
  /** An action counts half as much after this long. */
  halfLifeMs: 30 * dayMs,
  /** Playback events older than this are not read. */
  eventWindowMs: 90 * dayMs,
  /** The newest rows read per source, so a heavy listener costs no more than this. */
  maxEvents: 1000,
  maxLibraryRows: 200,
  /** A skip before this is a "no". A later one may just mean "enough of this song". */
  earlySkipMs: 30 * secondMs,
  /** An artist or genre weaker than this (of 1) is neither searched for nor given as a reason. */
  minAffinity: 0.2,
  topArtists: 3,
  topGenres: 3,
  maxTracksPerArtist: 2,
  /** A song played this recently is not recommended. */
  justPlayedMs: 7 * dayMs,
  /** How many songs to ask for from each source. */
  candidatesPerSource: 50,
  /** Candidate pages are shared by everyone, so a longer life saves calls to the music service. */
  candidateFreshSeconds: 3 * hourSeconds,
  /** How long one person's finished set is kept. */
  cacheSeconds: hourSeconds / 2,
} as const;
