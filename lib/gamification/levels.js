const LEVELS = [
  { level: 1, name: 'Starter', minXp: 0 },
  { level: 2, name: 'Mover', minXp: 250 },
  { level: 3, name: 'Regular', minXp: 600 },
  { level: 4, name: 'Builder', minXp: 1200 },
  { level: 5, name: 'Athlete', minXp: 2200 },
  { level: 6, name: 'Competitor', minXp: 3600 },
  { level: 7, name: 'Elite', minXp: 5500 },
  { level: 8, name: 'Master', minXp: 8000 },
  { level: 9, name: 'Legend', minXp: 11000 },
  { level: 10, name: 'Icon', minXp: 15000 },
];

const RESERVED_ALIASES = new Set([
  'admin', 'administrator', 'diksha', 'dikshaverma', 'coach', 'trainer',
  'staff', 'support', 'moderator', 'mod', 'system', 'root', 'official',
  'null', 'undefined', 'anonymous', 'you',
]);

function validateAlias(alias) {
  if (alias == null || alias === '') return { ok: true, value: null };
  const cleaned = String(alias).trim();
  if (cleaned.length < 3 || cleaned.length > 24 || !/^[a-zA-Z0-9 _.-]+$/.test(cleaned)) {
    return { ok: false, error: 'Display alias must be 3–24 alphanumeric/space/._- characters.' };
  }
  const normalized = cleaned.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (RESERVED_ALIASES.has(normalized) || RESERVED_ALIASES.has(cleaned.toLowerCase())) {
    return { ok: false, error: 'That display alias is reserved.' };
  }
  return { ok: true, value: cleaned };
}

function levelFor(xpTotal) {
  const xp = Math.max(0, Number(xpTotal) || 0);
  let current = LEVELS[0];
  for (const row of LEVELS) {
    if (xp >= row.minXp) current = row;
  }
  const next = LEVELS.find((l) => l.level === current.level + 1) || null;
  return {
    level: current.level,
    name: current.name,
    minXp: current.minXp,
    nextMinXp: next ? next.minXp : null,
  };
}

module.exports = {
  LEVELS,
  RESERVED_ALIASES,
  validateAlias,
  levelFor,
};
