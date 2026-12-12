(() => {
  'use strict';

  function drawFramePath(ctx, cx, cy, r, shape) {
    ctx.beginPath();
    if (shape === 'diamond') {
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
    } else if (shape === 'hexagon') {
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        const x = cx + r * Math.cos(a);
        const y = cy + r * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (shape === 'shield') {
      ctx.moveTo(cx - r * 0.85, cy - r * 0.85);
      ctx.lineTo(cx + r * 0.85, cy - r * 0.85);
      ctx.lineTo(cx + r * 0.85, cy + r * 0.05);
      ctx.quadraticCurveTo(cx + r * 0.65, cy + r * 0.78, cx, cy + r);
      ctx.quadraticCurveTo(cx - r * 0.65, cy + r * 0.78, cx - r * 0.85, cy + r * 0.05);
      ctx.closePath();
    } else {
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
    }
  }

  function wrapLines(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = w;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  async function generateShareCardPng({ alias, title, subtitle, statLine, badge }) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');

    // Pure black & white editorial poster
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 1080, 1350);

    // Outer hairline border
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(48, 48, 1080 - 96, 1350 - 96);

    // Header
    ctx.fillStyle = '#a3a3a3';
    ctx.font = '600 24px "JetBrains Mono", monospace';
    ctx.fillText('DIKSHA STUDIO · MILESTONE RECORD', 96, 128);

    // Tier emblem centerpiece
    const cx = 540;
    const cy = 470;
    const r = 170;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    drawFramePath(ctx, cx, cy, r, badge?.frameShape || 'circle');
    if (badge && badge.tier >= 3) {
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#000000';
    } else {
      ctx.stroke();
    }
    if (badge && (badge.tier === 2 || badge.tier === 4)) {
      ctx.lineWidth = 3;
      drawFramePath(ctx, cx, cy, r - 24, badge.frameShape || 'circle');
      ctx.stroke();
    }
    if (badge && badge.tier === 4) {
      ctx.fillStyle = '#ffffff';
      for (const [nx, ny] of [[cx, cy - r - 24], [cx, cy + r + 24], [cx - r - 24, cy], [cx + r + 24, cy]]) {
        ctx.beginPath();
        ctx.arc(nx, ny, 8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Badge or Level glyph mark inside center
    ctx.fillStyle = badge && badge.tier >= 3 ? '#000000' : '#ffffff';
    ctx.font = '700 44px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(badge ? `TIER ${'I'.repeat(badge.tier).replace('IIII', 'IV')}` : 'LEVEL UP', cx, cy + 16);

    // Title
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 68px "Syne", sans-serif';
    const titleLines = wrapLines(ctx, title, 860);
    let y = 760;
    for (const line of titleLines.slice(0, 3)) {
      ctx.fillText(line, cx, y);
      y += 78;
    }

    // Subtitle
    ctx.fillStyle = '#a3a3a3';
    ctx.font = '400 32px "Plus Jakarta Sans", sans-serif';
    const subLines = wrapLines(ctx, subtitle, 820);
    y += 14;
    for (const line of subLines.slice(0, 3)) {
      ctx.fillText(line, cx, y);
      y += 44;
    }

    // Stat bar
    if (statLine) {
      ctx.strokeStyle = '#525252';
      ctx.lineWidth = 2;
      ctx.strokeRect(140, 1020, 800, 96);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 30px "JetBrains Mono", monospace';
      ctx.fillText(statLine, cx, 1080);
    }

    // Footer
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 26px "JetBrains Mono", monospace';
    ctx.fillText(String(alias || 'ATHLETE').toUpperCase(), 96, 1245);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#a3a3a3';
    ctx.fillText('TRAINED WITH DIKSHA', 984, 1245);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const filename = `Diksha_Win_${String(title || 'Milestone').replace(/[^a-zA-Z0-9]+/g, '_')}.png`;

    if (blob) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }
    return filename;
  }

  window.DikshaShareCard = {
    generateShareCardPng,
  };
})();
