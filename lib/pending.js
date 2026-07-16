function computeReadyAt(nowMs, delayMinutes) {
  return nowMs + delayMinutes * 60 * 1000;
}

function remainingMs(readyAtMs, nowMs) {
  return Math.max(0, readyAtMs - nowMs);
}

function isDue(readyAtMs, nowMs) {
  return nowMs >= readyAtMs;
}

function hasElapsed(startMs, minutes, nowMs) {
  return nowMs >= computeReadyAt(startMs, minutes);
}

function isDateDue(effectiveDate, todayDate) {
  return todayDate >= effectiveDate;
}

function todayDateString(date) {
  const d = date || new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function tomorrowDateString(date) {
  const base = date || new Date();
  const tomorrow = new Date(base.getTime());
  tomorrow.setDate(tomorrow.getDate() + 1);
  return todayDateString(tomorrow);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    computeReadyAt,
    remainingMs,
    isDue,
    hasElapsed,
    isDateDue,
    todayDateString,
    tomorrowDateString,
  };
}
