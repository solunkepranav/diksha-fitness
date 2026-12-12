function consistencyScore({
  sessionsCompleted = 0,
  sessionsPlanned = 4,
  checklistDone = 0,
  checklistTotal = 5,
  streakDays = 0,
  clipsWatched = 0,
  clipsTarget = 4,
}) {
  const sessRatio = sessionsPlanned > 0 ? Math.min(1, sessionsCompleted / sessionsPlanned) : 0;
  const chkRatio = checklistTotal > 0 ? Math.min(1, checklistDone / checklistTotal) : 0;
  const streakRatio = Math.min(1, streakDays / 14);
  const clipRatio = clipsTarget > 0 ? Math.min(1, clipsWatched / clipsTarget) : 0;

  const sessionsScore = Number((sessRatio * 50).toFixed(2));
  const checklistScore = Number((chkRatio * 25).toFixed(2));
  const streakScore = Number((streakRatio * 15).toFixed(2));
  const clipScore = Number((clipRatio * 10).toFixed(2));
  const total = Number((sessionsScore + checklistScore + streakScore + clipScore).toFixed(2));

  return {
    sessionsScore,
    checklistScore,
    streakScore,
    clipScore,
    total,
  };
}

module.exports = {
  consistencyScore,
};
