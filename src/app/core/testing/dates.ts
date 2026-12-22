// An ISO date (YYYY-MM-DD) `days` after today in UTC, the day the fake's
// date windows count from.
export function daysAhead(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
