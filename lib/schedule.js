function parseTimeToMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesSinceMidnight(date) {
  return date.getHours() * 60 + date.getMinutes();
}

function isWithinWindow(nowMinutes, startMinutes, endMinutes) {
  if (startMinutes === endMinutes) return false;
  if (startMinutes < endMinutes) {
    return nowMinutes >= startMinutes && nowMinutes < endMinutes;
  }
  return nowMinutes >= startMinutes || nowMinutes < endMinutes;
}

function isSiteAllowedBySchedule(schedule, date) {
  if (!schedule || !schedule.enabled) return false;
  const now = date || new Date();
  const nowMinutes = minutesSinceMidnight(now);
  const startMinutes = parseTimeToMinutes(schedule.start);
  const endMinutes = parseTimeToMinutes(schedule.end);
  return isWithinWindow(nowMinutes, startMinutes, endMinutes);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    parseTimeToMinutes,
    minutesSinceMidnight,
    isWithinWindow,
    isSiteAllowedBySchedule,
  };
}
