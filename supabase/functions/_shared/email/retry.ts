// How often a failed email is tried again. A row's attempts counts every
// claim, the current one included; after a failure on attempt n it waits
// RETRY_DELAYS_SECONDS[n - 1], and after MAX_ATTEMPTS failures it is
// marked failed and never claimed again.
export const MAX_ATTEMPTS = 5;
const RETRY_DELAYS_SECONDS = [60, 300, 1800, 7200];

// Seconds to wait before the next attempt after attempt `attempts`
// failed, or null when there is none.
export function retryDelaySeconds(attempts: number): number | null {
  return attempts < MAX_ATTEMPTS ? RETRY_DELAYS_SECONDS[attempts - 1] : null;
}
