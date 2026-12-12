const { randomToken } = require('../../lib/crypto');
const { getUserLocalDate } = require('../../lib/time');
const { awardXp, rebuildGamification, evaluateBadges } = require('../../lib/gamification');

const DEFAULT_CHECKLIST_ITEMS = [
  { id: 'chk-session', label: 'Complete today’s scheduled workout or mobility clip', category: 'Session', xp: 10, sortOrder: 1 },
  { id: 'chk-water', label: 'Hit 3.0 L water intake', category: 'Hydration', xp: 10, sortOrder: 2 },
  { id: 'chk-steps', label: '8,500+ daily steps outside gym', category: 'NEAT', xp: 10, sortOrder: 3 },
  { id: 'chk-protein', label: 'Hit daily protein goal', category: 'Nutrition', xp: 10, sortOrder: 4 },
  { id: 'chk-mobility', label: '10 min post-session mobility & stretch', category: 'Recovery', xp: 10, sortOrder: 5 },
];

function ensureDefaultChecklistItems(db) {
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO checklist_items (id, client_id, label, category, xp_amount, sort_order, active, deleted_at)
     VALUES (?, NULL, ?, ?, ?, ?, 1, NULL)`
  );
  for (const item of DEFAULT_CHECKLIST_ITEMS) {
    stmt.run(item.id, item.label, item.category, item.xp, item.sortOrder);
  }
}

function toggleChecklistItem(db, clientId, itemId) {
  ensureDefaultChecklistItems(db);
  const user = db.prepare('SELECT timezone FROM users WHERE id = ?').get(clientId);
  if (!user) return null;

  const item = db
    .prepare(
      `SELECT * FROM checklist_items
       WHERE id = ? AND (client_id IS NULL OR client_id = ?) AND active = 1 AND deleted_at IS NULL`
    )
    .get(itemId, clientId);
  if (!item) {
    const err = new Error('Checklist item not found.');
    err.status = 404;
    throw err;
  }

  const logDate = getUserLocalDate(user.timezone || 'Asia/Kolkata');
  const nowIso = new Date().toISOString();
  const deterministicRef = `checklist:${itemId}:${logDate}`;
  let levelUp = null;
  const newlyUnlocked = [];

  const tx = db.transaction(() => {
    const existingLog = db
      .prepare('SELECT done_at FROM checklist_logs WHERE client_id = ? AND item_id = ? AND log_date = ?')
      .get(clientId, itemId, logDate);

    if (existingLog) {
      db.prepare('DELETE FROM checklist_logs WHERE client_id = ? AND item_id = ? AND log_date = ?').run(
        clientId,
        itemId,
        logDate
      );

      const awards = db
        .prepare("SELECT COALESCE(SUM(amount), 0) AS net FROM xp_events WHERE client_id = ? AND (ref_id = ? OR ref_id LIKE ?)")
        .get(clientId, deterministicRef, `${deterministicRef}:%`);
      const net = Number(awards?.net || 0);
      if (net > 0) {
        const revCount = db
          .prepare("SELECT COUNT(*) AS cnt FROM xp_events WHERE client_id = ? AND reason = 'checklist_reverse' AND ref_id LIKE ?")
          .get(clientId, `${deterministicRef}:rev:%`);
        const revRef = `${deterministicRef}:rev:${Number(revCount?.cnt || 0) + 1}`;
        awardXp(db, clientId, {
          amount: -net,
          reason: 'checklist_reverse',
          refId: revRef,
          eventDate: logDate,
          skipCap: true,
        });
      }
    } else {
      db.prepare(
        'INSERT INTO checklist_logs (client_id, item_id, log_date, done_at) VALUES (?, ?, ?, ?)'
      ).run(clientId, itemId, logDate, nowIso);

      const netRow = db
        .prepare("SELECT COALESCE(SUM(amount), 0) AS net FROM xp_events WHERE client_id = ? AND (ref_id = ? OR ref_id LIKE ?)")
        .get(clientId, deterministicRef, `${deterministicRef}:%`);
      if (Number(netRow?.net || 0) <= 0) {
        const awardCount = db
          .prepare("SELECT COUNT(*) AS cnt FROM xp_events WHERE client_id = ? AND reason = 'checklist_item' AND (ref_id = ? OR ref_id LIKE ?)")
          .get(clientId, deterministicRef, `${deterministicRef}:%`);
        const awardRef = Number(awardCount?.cnt || 0) === 0
          ? deterministicRef
          : `${deterministicRef}:re:${Number(awardCount.cnt) + 1}`;

        const res1 = awardXp(db, clientId, {
          amount: Number(item.xp_amount || 10),
          reason: 'checklist_item',
          refId: awardRef,
          eventDate: logDate,
        });
        if (res1.levelUp) levelUp = res1.levelUp;
        if (res1.newlyUnlocked) newlyUnlocked.push(...res1.newlyUnlocked);
      }

      const totalItems = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM checklist_items
           WHERE (client_id IS NULL OR client_id = ?) AND active = 1 AND deleted_at IS NULL`
        )
        .get(clientId);
      const doneItems = db
        .prepare('SELECT COUNT(*) AS cnt FROM checklist_logs WHERE client_id = ? AND log_date = ?')
        .get(clientId, logDate);

      if (Number(totalItems?.cnt || 0) > 0 && Number(doneItems?.cnt || 0) >= Number(totalItems.cnt)) {
        const res2 = awardXp(db, clientId, {
          amount: 20,
          reason: 'checklist_full',
          refId: `checklist_full:${logDate}`,
          eventDate: logDate,
        });
        if (res2.levelUp) levelUp = res2.levelUp;
        if (res2.newlyUnlocked) newlyUnlocked.push(...res2.newlyUnlocked);
      }
    }

    const remainingLogs = db
      .prepare('SELECT COUNT(*) AS cnt FROM checklist_logs WHERE client_id = ? AND log_date = ?')
      .get(clientId, logDate);
    const hadChecklist = Number(remainingLogs?.cnt || 0) > 0 ? 1 : 0;

    db.prepare(
      `INSERT INTO daily_activity (client_id, activity_date, had_checklist)
       VALUES (?, ?, ?)
       ON CONFLICT(client_id, activity_date) DO UPDATE SET had_checklist = excluded.had_checklist`
    ).run(clientId, logDate, hadChecklist);

    rebuildGamification(db, clientId);
    const bRes = evaluateBadges(db, clientId);
    if (bRes.newlyUnlocked.length) newlyUnlocked.push(...bRes.newlyUnlocked);
  });

  tx();
  return { logDate, levelUp, newlyUnlocked };
}

function addMeasurement(db, clientId, data) {
  const user = db.prepare('SELECT timezone FROM users WHERE id = ?').get(clientId);
  if (!user) return null;

  const recordedDate = getUserLocalDate(user.timezone || 'Asia/Kolkata');
  const nowIso = new Date().toISOString();
  const id = `meas-${randomToken(6)}`;
  let levelUp = null;
  let newlyUnlocked = [];

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO measurements (id, client_id, recorded_date, weight_kg, waist_cm, chest_cm, hip_cm, arm_cm, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      clientId,
      recordedDate,
      Number(Number(data.weight).toFixed(1)),
      data.waistCm ?? null,
      data.chestCm ?? null,
      data.hipCm ?? null,
      data.armCm ?? null,
      data.note || '',
      nowIso
    );

    const xpRes = awardXp(db, clientId, {
      amount: 25,
      reason: 'measurement',
      refId: `measurement:${recordedDate}`,
      eventDate: recordedDate,
    });
    if (xpRes.levelUp) levelUp = xpRes.levelUp;
    newlyUnlocked = xpRes.newlyUnlocked || evaluateBadges(db, clientId).newlyUnlocked;
  });

  tx();
  return { id, levelUp, newlyUnlocked };
}

function adminUpdateChecklistItemXp(db, itemId, xpAmount) {
  const info = db
    .prepare('UPDATE checklist_items SET xp_amount = ? WHERE id = ? AND deleted_at IS NULL')
    .run(Number(xpAmount), itemId);
  return info.changes > 0;
}

function createLead(db, { name, phone, goal }) {
  const id = `lead-${randomToken(6)}`;
  db.prepare('INSERT INTO leads (id, name, phone, goal, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    name,
    phone,
    goal || '',
    new Date().toISOString()
  );
  return id;
}

module.exports = {
  DEFAULT_CHECKLIST_ITEMS,
  ensureDefaultChecklistItems,
  toggleChecklistItem,
  addMeasurement,
  adminUpdateChecklistItemXp,
  createLead,
};
