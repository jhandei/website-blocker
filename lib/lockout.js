const LOCKOUT_SCHEDULE_SECONDS = [0, 0, 30, 60, 300, 1800];

function getLockoutSeconds(failCount) {
  if (failCount <= 0) return 0;
  const index = Math.min(failCount - 1, LOCKOUT_SCHEDULE_SECONDS.length - 1);
  return LOCKOUT_SCHEDULE_SECONDS[index];
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LOCKOUT_SCHEDULE_SECONDS, getLockoutSeconds };
}
