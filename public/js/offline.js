(async () => {
  try {
    let data = null;
    if ('caches' in window) {
      const cache = await caches.open('diksha-offline-session-v1');
      const res = await cache.match('/offline-summary.json');
      if (res) data = await res.json();
    }
    if (!data) {
      const raw = localStorage.getItem('diksha_offline_summary');
      if (raw) data = JSON.parse(raw);
    }
    if (data && data.title) {
      const t = document.getElementById('off-title');
      const m = document.getElementById('off-meta');
      if (t) t.textContent = data.title;
      if (m) m.textContent = `${data.time || ''} · ${data.durationMin || 45} min · Warm-up: ${data.clipName || 'Guided flow'}`;
    }
  } catch {}
})();
