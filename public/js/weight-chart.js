import { escapeHtml } from './core.js?v=11';

export function renderWeightChart(hostId, client) {
  const host = document.getElementById(hostId);
  if (!host || !client) return null;

  const logs = client.weightLog || [];
  const target = Number(client.goals?.targetWeight || 65);
  const sig = `${logs.map((l) => `${l.date}:${l.weight}`).join('|')}@${target}`;
  if (host.dataset.chartSig === sig) return host;
  host.dataset.chartSig = sig;

  if (!logs.length) {
    host.innerHTML = '<p class="muted-text" style="padding:1rem 0;">Log your first weigh-in to plot your trend.</p>';
    return host;
  }

  const W = 560;
  const H = 210;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const weights = logs.map((l) => Number(l.weight));
  const allVals = [...weights, target];
  let minY = Math.min(...allVals);
  let maxY = Math.max(...allVals);
  if (maxY - minY < 2) {
    minY -= 1;
    maxY += 1;
  } else {
    minY = Math.floor(minY - 0.5);
    maxY = Math.ceil(maxY + 0.5);
  }
  const spanY = Math.max(1, maxY - minY);

  const xFor = (i) => (logs.length === 1 ? padL + innerW / 2 : padL + (i / (logs.length - 1)) * innerW);
  const yFor = (val) => padT + innerH - ((val - minY) / spanY) * innerH;

  const pts = logs.map((l, i) => ({
    x: Number(xFor(i).toFixed(1)),
    y: Number(yFor(Number(l.weight)).toFixed(1)),
    date: l.date || '',
    weight: l.weight,
  }));

  const polyPts = pts.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPath =
    pts.length > 1
      ? `M ${pts[0].x} ${padT + innerH} L ${pts.map((p) => `${p.x} ${p.y}`).join(' L ')} L ${pts[pts.length - 1].x} ${padT + innerH} Z`
      : '';
  const targetY = Number(yFor(target).toFixed(1));
  const midYVal = Number(((minY + maxY) / 2).toFixed(1));

  const gridLines = [minY, midYVal, maxY]
    .map((val) => {
      const yy = Number(yFor(val).toFixed(1));
      return `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="#e5e5e5" stroke-width="1"/>
        <text x="${padL - 8}" y="${yy + 4}" text-anchor="end" fill="#525252" font-size="11">${val}</text>`;
    })
    .join('');

  const firstLbl = escapeHtml((logs[0].date || '').slice(5));
  const lastLbl = escapeHtml((logs[logs.length - 1].date || '').slice(5));

  host.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="svg-weight-chart" role="img" aria-label="Weight progress chart toward target ${escapeHtml(String(target))} kg">
      ${gridLines}
      <line x1="${padL}" y1="${targetY}" x2="${W - padR}" y2="${targetY}" stroke="#525252" stroke-width="1.5" stroke-dasharray="5 5"/>
      <text x="${W - padR}" y="${Math.max(12, targetY - 5)}" text-anchor="end" fill="#525252" font-size="11">Target ${escapeHtml(String(target))} kg</text>
      ${areaPath ? `<path d="${areaPath}" fill="#000000" fill-opacity="0.07"/>` : ''}
      ${pts.length > 1 ? `<polyline fill="none" stroke="#000000" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${polyPts}"/>` : ''}
      ${pts.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="4" fill="#000000"><title>${escapeHtml(p.date)}: ${escapeHtml(String(p.weight))} kg</title></circle>`).join('')}
      <text x="${padL}" y="${H - 8}" text-anchor="start" fill="#525252" font-size="11">${firstLbl}</text>
      ${logs.length > 1 ? `<text x="${W - padR}" y="${H - 8}" text-anchor="end" fill="#525252" font-size="11">${lastLbl}</text>` : ''}
    </svg>
  `;
  return host;
}
