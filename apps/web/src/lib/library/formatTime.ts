const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

const plural = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * How long ago something was, in words a person would say: "Just now", "12 minutes ago",
 * "2 hours ago", "Yesterday", "3 days ago", "Last week", and then the date. A time in the future
 * (a slightly wrong clock) counts as "Just now".
 */
export function formatTimeAgo(then: Date, now: Date): string {
  const elapsed = now.getTime() - then.getTime();
  if (elapsed < minute) {
    return 'Just now';
  }
  if (elapsed < hour) {
    return `${plural(Math.floor(elapsed / minute), 'minute')} ago`;
  }
  if (elapsed < day) {
    return `${plural(Math.floor(elapsed / hour), 'hour')} ago`;
  }
  const days = Math.floor(elapsed / day);
  if (days === 1) {
    return 'Yesterday';
  }
  if (days < 7) {
    return `${days} days ago`;
  }
  if (days < 14) {
    return 'Last week';
  }
  return then.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** "31 min", "1 hr 5 min", "2 hr": the total length of a playlist. Under a minute still reads "1 min". */
export function formatTotalLength(milliseconds: number): string {
  const minutes = Math.max(1, Math.round(milliseconds / minute));
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

/** "1 song", "9 songs". */
export function formatSongCount(count: number): string {
  return plural(count, 'song');
}

/** "5 plays" for a song played more than once, and nothing for one play. */
export function formatPlayCount(count: number): string | undefined {
  return count > 1 ? `${count} plays` : undefined;
}
