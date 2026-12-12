const DEFAULT_TZ = 'Asia/Kolkata';

function normalizeTimezone(tz) {
  const candidate = String(tz || DEFAULT_TZ).trim() || DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_TZ;
  }
}

function getUserLocalDate(timezone = DEFAULT_TZ, date = new Date()) {
  const tz = normalizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function getUserLocalWeekday(timezone = DEFAULT_TZ, date = new Date()) {
  const tz = normalizeTimezone(timezone);
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(date);
}

function parseTime12Or24(timeStr = '07:00 AM') {
  const clean = String(timeStr || '07:00 AM').trim().toUpperCase();
  const match = clean.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/);
  if (!match) return { hour: 7, minute: 0 };
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const ampm = match[3];
  if (ampm === 'PM' && hour < 12) hour += 12;
  if (ampm === 'AM' && hour === 12) hour = 0;
  return {
    hour: Math.max(0, Math.min(23, hour)),
    minute: Math.max(0, Math.min(59, minute)),
  };
}

function getTimeZoneOffsetMs(timezone, utcGuessDate) {
  const tz = normalizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(utcGuessDate);
  const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = m.hour === '24' ? '00' : m.hour;
  const asUtc = Date.UTC(
    Number(m.year),
    Number(m.month) - 1,
    Number(m.day),
    Number(hour),
    Number(m.minute),
    Number(m.second)
  );
  return asUtc - utcGuessDate.getTime();
}

function localDateTimeToUtcIso(dateStr, timeStr, timezone = DEFAULT_TZ) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const { hour, minute } = parseTime12Or24(timeStr);
  const utcGuess = new Date(Date.UTC(y, mo - 1, d, hour, minute, 0));
  const offset1 = getTimeZoneOffsetMs(timezone, utcGuess);
  const adjusted = new Date(utcGuess.getTime() - offset1);
  const offset2 = getTimeZoneOffsetMs(timezone, adjusted);
  const finalDate = new Date(utcGuess.getTime() - offset2);
  return finalDate.toISOString();
}

function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function getIsoWeekKey(timezone = DEFAULT_TZ, date = new Date()) {
  const localStr = getUserLocalDate(timezone, date);
  const [y, m, d] = localStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function computeAgeFromDob(dobStr, referenceDate = new Date()) {
  if (!dobStr) return null;
  const match = String(dobStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const by = Number(match[1]);
  const bm = Number(match[2]);
  const bd = Number(match[3]);
  const ry = referenceDate.getUTCFullYear();
  const rm = referenceDate.getUTCMonth() + 1;
  const rd = referenceDate.getUTCDate();
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

function getUserLocalParts(timezone = DEFAULT_TZ, date = new Date()) {
  const tz = normalizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    tz,
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
    second: map.second,
    localDate: `${map.year}-${map.month}-${map.day}`,
    localHHMM: `${hour}:${map.minute}`,
    minutesOfDay: Number(hour) * 60 + Number(map.minute),
  };
}

function formatLocalTime12(isoStr, timezone = DEFAULT_TZ) {
  const tz = normalizeTimezone(timezone);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(isoStr));
}

function formatIcsLocalDateTime(isoStr, timezone = DEFAULT_TZ) {
  const p = getUserLocalParts(timezone, new Date(isoStr));
  return `${p.year}${p.month}${p.day}T${p.hour}${p.minute}${p.second}`;
}

module.exports = {
  DEFAULT_TZ,
  normalizeTimezone,
  getUserLocalDate,
  getUserLocalWeekday,
  getUserLocalParts,
  formatLocalTime12,
  formatIcsLocalDateTime,
  localDateTimeToUtcIso,
  addDaysToDateStr,
  getIsoWeekKey,
  computeAgeFromDob,
};
