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

async function ensureDefaultChecklistItems(db) {
  for (const item of DEFAULT_CHECKLIST_ITEMS) {
    await db.run(
      `INSERT INTO checklist_items (id, client_id, label, category, xp_amount, sort_order, active, deleted_at)
       VALUES (?, NULL, ?, ?, ?, ?, 1, NULL)
       ON CONFLICT (id) DO NOTHING`,
      [item.id, item.label, item.category, item.xp, item.sortOrder]
    );
  }
}

async function toggleChecklistItem(db, clientId, itemId) {
  await ensureDefaultChecklistItems(db);
  const user = await db.get('SELECT timezone FROM users WHERE id = ?', [clientId]);
  if (!user) return null;

  const item = await db.get(
    `SELECT * FROM checklist_items
     WHERE id = ? AND (client_id IS NULL OR client_id = ?) AND active = 1 AND deleted_at IS NULL`,
    [itemId, clientId]
  );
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

  await db.transaction(async (tx) => {
    const existingLog = await tx.get(
      'SELECT done_at FROM checklist_logs WHERE client_id = ? AND item_id = ? AND log_date = ?',
      [clientId, itemId, logDate]
    );

    if (existingLog) {
      await tx.run('DELETE FROM checklist_logs WHERE client_id = ? AND item_id = ? AND log_date = ?', [
        clientId,
        itemId,
        logDate,
      ]);

      const awards = await tx.get(
        'SELECT COALESCE(SUM(amount), 0) AS net FROM xp_events WHERE client_id = ? AND (ref_id = ? OR ref_id LIKE ?)',
        [clientId, deterministicRef, `${deterministicRef}:%`]
      );
      const net = Number(awards?.net || 0);
      if (net > 0) {
        const revCount = await tx.get(
          "SELECT COUNT(*) AS cnt FROM xp_events WHERE client_id = ? AND reason = 'checklist_reverse' AND ref_id LIKE ?",
          [clientId, `${deterministicRef}:rev:%`]
        );
        const revRef = `${deterministicRef}:rev:${Number(revCount?.cnt || 0) + 1}`;
        await awardXp(tx, clientId, {
          amount: -net,
          reason: 'checklist_reverse',
          refId: revRef,
          eventDate: logDate,
          skipCap: true,
        });
      }
    } else {
      await tx.run('INSERT INTO checklist_logs (client_id, item_id, log_date, done_at) VALUES (?, ?, ?, ?)', [
        clientId,
        itemId,
        logDate,
        nowIso,
      ]);

      const netRow = await tx.get(
        'SELECT COALESCE(SUM(amount), 0) AS net FROM xp_events WHERE client_id = ? AND (ref_id = ? OR ref_id LIKE ?)',
        [clientId, deterministicRef, `${deterministicRef}:%`]
      );
      if (Number(netRow?.net || 0) <= 0) {
        const awardCount = await tx.get(
          "SELECT COUNT(*) AS cnt FROM xp_events WHERE client_id = ? AND reason = 'checklist_item' AND (ref_id = ? OR ref_id LIKE ?)",
          [clientId, deterministicRef, `${deterministicRef}:%`]
        );
        const awardRef =
          Number(awardCount?.cnt || 0) === 0
            ? deterministicRef
            : `${deterministicRef}:re:${Number(awardCount.cnt) + 1}`;

        const res1 = await awardXp(tx, clientId, {
          amount: Number(item.xp_amount || 10),
          reason: 'checklist_item',
          refId: awardRef,
          eventDate: logDate,
        });
        if (res1.levelUp) levelUp = res1.levelUp;
        if (res1.newlyUnlocked) newlyUnlocked.push(...res1.newlyUnlocked);
      }

      const totalItems = await tx.get(
        `SELECT COUNT(*) AS cnt FROM checklist_items
         WHERE (client_id IS NULL OR client_id = ?) AND active = 1 AND deleted_at IS NULL`,
        [clientId]
      );
      const doneItems = await tx.get(
        'SELECT COUNT(*) AS cnt FROM checklist_logs WHERE client_id = ? AND log_date = ?',
        [clientId, logDate]
      );

      if (Number(totalItems?.cnt || 0) > 0 && Number(doneItems?.cnt || 0) >= Number(totalItems.cnt)) {
        const res2 = await awardXp(tx, clientId, {
          amount: 20,
          reason: 'checklist_full',
          refId: `checklist_full:${logDate}`,
          eventDate: logDate,
        });
        if (res2.levelUp) levelUp = res2.levelUp;
        if (res2.newlyUnlocked) newlyUnlocked.push(...res2.newlyUnlocked);
      }
    }

    const remainingLogs = await tx.get(
      'SELECT COUNT(*) AS cnt FROM checklist_logs WHERE client_id = ? AND log_date = ?',
      [clientId, logDate]
    );
    const hadChecklist = Number(remainingLogs?.cnt || 0) > 0 ? 1 : 0;

    await tx.run(
      `INSERT INTO daily_activity (client_id, activity_date, had_checklist)
       VALUES (?, ?, ?)
       ON CONFLICT(client_id, activity_date) DO UPDATE SET had_checklist = excluded.had_checklist`,
      [clientId, logDate, hadChecklist]
    );

    await rebuildGamification(tx, clientId);
    const bRes = await evaluateBadges(tx, clientId);
    if (bRes.newlyUnlocked.length) newlyUnlocked.push(...bRes.newlyUnlocked);
  });

  return { logDate, levelUp, newlyUnlocked };
}

async function addMeasurement(db, clientId, data) {
  const user = await db.get('SELECT timezone FROM users WHERE id = ?', [clientId]);
  if (!user) return null;

  const recordedDate = getUserLocalDate(user.timezone || 'Asia/Kolkata');
  const nowIso = new Date().toISOString();
  const id = `meas-${randomToken(6)}`;
  let levelUp = null;
  let newlyUnlocked = [];

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO measurements (id, client_id, recorded_date, weight_kg, waist_cm, chest_cm, hip_cm, arm_cm, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        clientId,
        recordedDate,
        Number(Number(data.weight).toFixed(1)),
        data.waistCm ?? null,
        data.chestCm ?? null,
        data.hipCm ?? null,
        data.armCm ?? null,
        data.note || '',
        nowIso,
      ]
    );

    const xpRes = await awardXp(tx, clientId, {
      amount: 25,
      reason: 'measurement',
      refId: `measurement:${recordedDate}`,
      eventDate: recordedDate,
    });
    if (xpRes.levelUp) levelUp = xpRes.levelUp;
    newlyUnlocked = xpRes.newlyUnlocked || (await evaluateBadges(tx, clientId)).newlyUnlocked;
  });

  return { id, levelUp, newlyUnlocked };
}

async function adminUpdateChecklistItemXp(db, itemId, xpAmount) {
  const info = await db.run(
    'UPDATE checklist_items SET xp_amount = ? WHERE id = ? AND deleted_at IS NULL',
    [Number(xpAmount), itemId]
  );
  return info.changes > 0;
}

async function createLead(db, { name, phone, phoneNormalized, goal, source, consentAt, ipHash }) {
  const id = `lead-${randomToken(6)}`;
  const now = new Date().toISOString();
  const norm = phoneNormalized || phone;
  await db.run(
    `INSERT INTO leads
      (id, name, phone, phone_normalized, goal, status, notes, source, consent_at, ip_hash, created_at)
     VALUES (?, ?, ?, ?, ?, 'new', '', ?, ?, ?, ?)`,
    [id, name, norm, norm, goal || '', source || 'callback_form', consentAt || now, ipHash || '', now]
  );
  return db.get('SELECT * FROM leads WHERE id = ?', [id]);
}

module.exports = {
  DEFAULT_CHECKLIST_ITEMS,
  ensureDefaultChecklistItems,
  toggleChecklistItem,
  addMeasurement,
  adminUpdateChecklistItemXp,
  createLead,
};
