const secondsPerMinute = 60;
const secondsPerHour = 3600;

const twoDigits = (value: number): string => String(value).padStart(2, '0');

/** "3:05", or "1:02:03" for an hour or more. Anything that is not a positive number shows as "0:00". */
export function formatClock(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(whole / secondsPerHour);
  const minutes = Math.floor((whole % secondsPerHour) / secondsPerMinute);
  const rest = whole % secondsPerMinute;
  return hours > 0
    ? `${hours}:${twoDigits(minutes)}:${twoDigits(rest)}`
    : `${minutes}:${twoDigits(rest)}`;
}

/** The same clock for a length in milliseconds (what the API sends). */
export function formatClockFromMs(milliseconds: number): string {
  return formatClock(milliseconds / 1000);
}
