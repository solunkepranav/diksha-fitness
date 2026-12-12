const { formatIcsLocalDateTime, normalizeTimezone } = require('../time');

function escapeIcsText(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function buildSessionsIcs(client) {
  const tz = normalizeTimezone(client.timezone || 'Asia/Kolkata');
  const now = new Date();
  const eightWeeksMs = 56 * 86400 * 1000;
  const cutoffMs = now.getTime() + eightWeeksMs;

  const upcoming = (client.sessions || []).filter((s) => {
    if (s.status !== 'scheduled' && s.status !== 'pending_verification') return false;
    const ms = new Date(s.startsAt).getTime();
    return ms >= now.getTime() - 3600 * 1000 && ms <= cutoffMs;
  });

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Diksha Studio//Training Schedule//EN',
    'CALSCALE:GREGORIAN',
  ];

  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  for (const s of upcoming) {
    const startMs = new Date(s.startsAt).getTime();
    const endIso = new Date(startMs + Number(s.durationMin || 45) * 60 * 1000).toISOString();
    const dtStart = formatIcsLocalDateTime(s.startsAt, tz);
    const dtEnd = formatIcsLocalDateTime(endIso, tz);
    const exercises = (s.plan?.exercises || []).map((e) => `${e.name} (${e.sets})`).join(', ');
    const desc = [
      s.location ? `Location: ${s.location}` : '',
      exercises ? `Plan: ${exercises}` : '',
      'Open Diksha Studio for your warm-up clip.',
    ]
      .filter(Boolean)
      .join(' | ');

    lines.push(
      'BEGIN:VEVENT',
      `UID:${s.id}@dikshafit.com`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${tz}:${dtStart}`,
      `DTEND;TZID=${tz}:${dtEnd}`,
      `SUMMARY:${escapeIcsText(`Diksha: ${s.title}`)}`,
      `LOCATION:${escapeIcsText(s.location || 'Diksha Studio')}`,
      `DESCRIPTION:${escapeIcsText(desc)}`,
      'BEGIN:VALARM',
      'TRIGGER:-PT30M',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(`${s.title} in 30 minutes`)}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

module.exports = {
  buildSessionsIcs,
};
