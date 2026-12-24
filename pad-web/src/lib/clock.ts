/**
 * Chain time. Ages, countdowns and windows are measured against the chain's
 * clock, which can differ from this computer's (always on a local test chain).
 */
let offset = 0; // chain seconds minus local seconds

export const chainNow = () => Math.floor(Date.now() / 1000 + offset);

export function setChainTime(blockTimestamp: number) {
  offset = blockTimestamp - Date.now() / 1000;
  // within a few seconds the two clocks agree: keep the smoother local one
  if (Math.abs(offset) < 5) offset = 0;
}
