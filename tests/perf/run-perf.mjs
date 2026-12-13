import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const { chromium, devices } = require('playwright');
const lighthouse = require('lighthouse').default || require('lighthouse');
const chromeLauncher = require('chrome-launcher');
const { createApp } = require('../../server.js');

const BUDGETS = {
  lcpMs: 2500,
  inpMs: 200,
  cls: 0.05,
  tbtMs: 200,
  firstLoadJsGzipBytes: 120 * 1024,
  landingTotalBytes: 600 * 1024,
  scrollFps: 55,
  lighthousePerf: 90,
  lighthouseA11y: 95,
};

function findChromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

function classifyResource(url, contentType = '') {
  const ct = String(contentType).toLowerCase();
  const cleanUrl = String(url).split('?')[0].toLowerCase();
  if (ct.includes('javascript') || cleanUrl.endsWith('.js') || cleanUrl.endsWith('.mjs')) return 'js';
  if (ct.includes('css') || cleanUrl.endsWith('.css')) return 'css';
  if (ct.includes('font') || /\.(woff2?|ttf|otf|eot)$/.test(cleanUrl)) return 'font';
  if (ct.includes('image') || /\.(png|jpe?g|webp|avif|svg|gif|ico)$/.test(cleanUrl)) return 'image';
  if (ct.includes('html') || cleanUrl.endsWith('/')) return 'document';
  return 'other';
}

function buildContextOptions(deviceName) {
  const desc = devices[deviceName];
  if (!desc) throw new Error(`Unknown Playwright device: ${deviceName}`);
  const { defaultBrowserType, ...rest } = desc;
  return {
    ...rest,
    ignoreHTTPSErrors: true,
  };
}

async function measurePlaywrightRun({
  browser,
  baseUrl,
  deviceName,
  routeLabel,
  targetUrl,
  cookies = [],
  interactionSelector,
}) {
  const context = await browser.newContext(buildContextOptions(deviceName));
  if (cookies.length) {
    await context.addCookies(cookies);
  }

  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8), // Slow 4G ~1.6 Mbps
    uploadThroughput: Math.round((750 * 1024) / 8), // 750 Kbps
    latency: 150, // 150 ms RTT
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  await page.addInitScript(() => {
    window.__perfMetrics = {
      lcpMs: 0,
      cls: 0,
      longTasks: [],
      events: [],
      scrollFrames: [],
      scrollCollecting: false,
      lastFrameTs: 0,
    };

    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__perfMetrics.lcpMs = Math.max(window.__perfMetrics.lcpMs, entry.startTime);
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {}

    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) {
            window.__perfMetrics.cls += entry.value;
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {}

    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__perfMetrics.longTasks.push({
            startTime: Math.round(entry.startTime),
            duration: Math.round(entry.duration),
            duringScroll: Boolean(window.__perfMetrics.scrollCollecting),
          });
        }
      }).observe({ type: 'longtask', buffered: true });
    } catch {}

    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.interactionId) {
            window.__perfMetrics.events.push({
              name: entry.name,
              duration: Math.round(entry.duration),
            });
          }
        }
      }).observe({ type: 'event', durationThreshold: 16, buffered: true });
    } catch {}
  });

  const resources = [];
  const pendingBodies = [];

  page.on('response', (res) => {
    const reqUrl = res.url();
    if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) return;
    const headers = res.headers();
    const ct = headers['content-type'] || '';
    const kind = classifyResource(reqUrl, ct);
    const p = res
      .body()
      .then((buf) => {
        const rawBytes = buf.length;
        const gzipBytes = zlib.gzipSync(buf).length;
        const encHeader = String(headers['content-length'] || '');
        const encodedBytes = encHeader ? Number(encHeader) : gzipBytes;
        resources.push({
          url: reqUrl,
          status: res.status(),
          kind,
          rawBytes,
          gzipBytes,
          transferredBytes: Number.isFinite(encodedBytes) && encodedBytes > 0 ? encodedBytes : gzipBytes,
          isPoster: /poster/i.test(reqUrl),
        });
      })
      .catch(() => {
        resources.push({
          url: reqUrl,
          status: res.status(),
          kind,
          rawBytes: 0,
          gzipBytes: 0,
          transferredBytes: 0,
          isPoster: false,
        });
      });
    pendingBodies.push(p);
  });

  await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 30000 }).catch(async () => {
    await page.waitForLoadState('load');
  });
  await page.waitForTimeout(600);
  await Promise.allSettled(pendingBodies);

  // Measure real interaction latency (INP proxy)
  let fallbackInteractionMs = 0;
  if (interactionSelector) {
    const loc = page.locator(interactionSelector).first();
    if (await loc.count()) {
      const t0 = await page.evaluate(() => performance.now());
      await loc.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(180);
      const t1 = await page.evaluate(() => performance.now());
      fallbackInteractionMs = Math.max(0, Math.round(t1 - t0 - 180));
    }
  }

  // Scripted scroll + Chromium Tracing for dropped frames & scroll long tasks
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,blink.user_timing,cc',
    transferMode: 'ReturnAsStream',
  });

  await page.evaluate(() => {
    window.__perfMetrics.scrollCollecting = true;
    window.__perfMetrics.scrollFrames = [];
    window.__perfMetrics.lastFrameTs = performance.now();
    window.__stopRaf = false;
    function tick(ts) {
      const dt = ts - window.__perfMetrics.lastFrameTs;
      window.__perfMetrics.lastFrameTs = ts;
      if (dt > 0 && dt < 1000) window.__perfMetrics.scrollFrames.push(dt);
      if (!window.__stopRaf) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });

  for (let i = 0; i < 12; i += 1) {
    await page.evaluate((stepIdx) => {
      window.scrollBy({ top: 260, behavior: 'auto' });
      const active = document.querySelector('#view-client:not(.hidden)');
      if (active && stepIdx > 6) window.scrollBy({ top: -180, behavior: 'auto' });
    }, i);
    await page.waitForTimeout(160);
  }

  await page.evaluate(() => {
    window.__stopRaf = true;
    window.__perfMetrics.scrollCollecting = false;
  });

  const traceDonePromise = new Promise((resolve) => {
    cdp.once('Tracing.tracingComplete', resolve);
  });
  await cdp.send('Tracing.end');
  const { stream } = await traceDonePromise;

  let traceEvents = [];
  if (stream) {
    let rawTrace = '';
    while (true) {
      const chunk = await cdp.send('IO.read', { handle: stream, size: 1024 * 1024 });
      rawTrace += chunk.data;
      if (chunk.eof) break;
    }
    await cdp.send('IO.close', { handle: stream });
    try {
      const parsed = JSON.parse(rawTrace);
      traceEvents = Array.isArray(parsed.traceEvents) ? parsed.traceEvents : [];
    } catch {
      traceEvents = [];
    }
  }

  const perf = await page.evaluate(() => window.__perfMetrics);

  // Sum resources
  const byKind = { js: 0, css: 0, font: 0, image: 0, document: 0, other: 0 };
  const rawByKind = { js: 0, css: 0, font: 0, image: 0, document: 0, other: 0 };
  let totalExcludingPosterBytes = 0;
  let totalExcludingPosterRawBytes = 0;
  for (const r of resources) {
    byKind[r.kind] = (byKind[r.kind] || 0) + r.gzipBytes;
    rawByKind[r.kind] = (rawByKind[r.kind] || 0) + r.rawBytes;
    if (!r.isPoster) {
      totalExcludingPosterBytes += r.gzipBytes;
      totalExcludingPosterRawBytes += r.rawBytes;
    }
  }

  const frames = perf.scrollFrames || [];
  const totalFrameMs = frames.reduce((s, d) => s + d, 0);
  const avgFps = totalFrameMs > 0 ? Number(((frames.length * 1000) / totalFrameMs).toFixed(1)) : 60;
  const droppedFrames = frames.filter((d) => d > 24).length; // > 24ms misses 60fps pacing substantially
  const traceFrames = traceEvents.filter(
    (e) => e.name === 'BeginMainThreadFrame' || e.name === 'BeginFrame' || e.name === 'DrawFrame'
  ).length;
  const sortedFrames = [...frames].sort((a, b) => a - b);
  const p95FrameMs = sortedFrames.length
    ? Number(sortedFrames[Math.min(sortedFrames.length - 1, Math.floor(sortedFrames.length * 0.95))].toFixed(2))
    : 16.7;

  const scrollLongTasks = perf.longTasks.filter((t) => t.duringScroll);
  const allLongTasksTotalMs = perf.longTasks.reduce((s, t) => s + t.duration, 0);
  const maxEventDuration = perf.events.reduce((m, e) => Math.max(m, e.duration), 0);
  const inpMs = Math.max(maxEventDuration, fallbackInteractionMs);

  await context.close();

  return {
    device: deviceName,
    route: routeLabel,
    requests: resources.length,
    lcpMs: Math.round(perf.lcpMs),
    inpMs: Math.round(inpMs),
    cls: Number(perf.cls.toFixed(4)),
    longTasksCount: perf.longTasks.length,
    longTasksTotalMs: Math.round(allLongTasksTotalMs),
    scrollLongTasksCount: scrollLongTasks.length,
    scrollLongTasksMs: scrollLongTasks.reduce((s, t) => s + t.duration, 0),
    scrollFramesSampled: frames.length,
    traceFrameEvents: traceFrames,
    p95FrameMs,
    scrollFps: avgFps,
    droppedFrames,
    bytesGzip: {
      js: byKind.js,
      css: byKind.css,
      font: byKind.font,
      document: byKind.document,
      image: byKind.image,
      totalExcludingPoster: totalExcludingPosterBytes,
    },
    bytesRaw: {
      js: rawByKind.js,
      css: rawByKind.css,
      font: rawByKind.font,
      document: rawByKind.document,
      image: rawByKind.image,
      totalExcludingPoster: totalExcludingPosterRawBytes,
    },
  };
}

async function runLighthouseMobile(url, { extraHeaders = {} } = {}) {
  const chromePath = findChromePath();
  const chrome = await chromeLauncher.launch({
    chromePath,
    chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'],
  });
  try {
    const runnerResult = await lighthouse(url, {
      port: chrome.port,
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance', 'accessibility'],
      formFactor: 'mobile',
      screenEmulation: {
        mobile: true,
        width: 393,
        height: 851,
        deviceScaleFactor: 2.75,
        disabled: false,
      },
      throttlingMethod: 'simulate',
      throttling: {
        rttMs: 150,
        throughputKbps: 1638.4,
        cpuSlowdownMultiplier: 4,
        requestLatencyMs: 150,
        downloadThroughputKbps: 1638.4,
        uploadThroughputKbps: 750,
      },
      extraHeaders,
    });
    const lhr = runnerResult.lhr;
    const audits = lhr.audits || {};
    return {
      performanceScore: Math.round((lhr.categories.performance?.score || 0) * 100),
      accessibilityScore: Math.round((lhr.categories.accessibility?.score || 0) * 100),
      lcpMs: Math.round(audits['largest-contentful-paint']?.numericValue || 0),
      tbtMs: Math.round(audits['total-blocking-time']?.numericValue || 0),
      cls: Number((audits['cumulative-layout-shift']?.numericValue || 0).toFixed(4)),
      speedIndexMs: Math.round(audits['speed-index']?.numericValue || 0),
      totalByteWeight: Math.round(audits['total-byte-weight']?.numericValue || 0),
      networkRequests: audits['network-requests']?.details?.items?.length || 0,
    };
  } finally {
    await chrome.kill();
  }
}

function evaluateBudgets(report) {
  const failures = [];
  const landingRuns = report.playwright.filter((r) => r.route === '/');
  const allRuns = report.playwright;

  for (const r of allRuns) {
    if (r.lcpMs > BUDGETS.lcpMs) {
      failures.push(`${r.device} ${r.route}: LCP ${r.lcpMs}ms > ${BUDGETS.lcpMs}ms`);
    }
    if (r.inpMs > BUDGETS.inpMs) {
      failures.push(`${r.device} ${r.route}: INP ${r.inpMs}ms > ${BUDGETS.inpMs}ms`);
    }
    if (r.cls > BUDGETS.cls) {
      failures.push(`${r.device} ${r.route}: CLS ${r.cls} > ${BUDGETS.cls}`);
    }
    if (r.scrollFps < BUDGETS.scrollFps) {
      failures.push(`${r.device} ${r.route}: Scroll FPS ${r.scrollFps} < ${BUDGETS.scrollFps}`);
    }
  }

  for (const r of landingRuns) {
    if (r.bytesGzip.js > BUDGETS.firstLoadJsGzipBytes) {
      failures.push(`${r.device} /: First-load JS ${(r.bytesGzip.js / 1024).toFixed(1)}KB gzip > 120KB`);
    }
    if (r.bytesGzip.totalExcludingPoster > BUDGETS.landingTotalBytes) {
      failures.push(
        `${r.device} /: Landing total ${(r.bytesGzip.totalExcludingPoster / 1024).toFixed(1)}KB gzip > 600KB`
      );
    }
  }

  for (const [label, lh] of Object.entries(report.lighthouse)) {
    if (lh.tbtMs > BUDGETS.tbtMs) {
      failures.push(`Lighthouse ${label}: TBT ${lh.tbtMs}ms > ${BUDGETS.tbtMs}ms`);
    }
    if (lh.lcpMs > BUDGETS.lcpMs) {
      failures.push(`Lighthouse ${label}: LCP ${lh.lcpMs}ms > ${BUDGETS.lcpMs}ms`);
    }
    if (lh.cls > BUDGETS.cls) {
      failures.push(`Lighthouse ${label}: CLS ${lh.cls} > ${BUDGETS.cls}`);
    }
    if (lh.performanceScore < BUDGETS.lighthousePerf) {
      failures.push(`Lighthouse ${label}: Performance ${lh.performanceScore} < ${BUDGETS.lighthousePerf}`);
    }
    if (lh.accessibilityScore < BUDGETS.lighthouseA11y) {
      failures.push(`Lighthouse ${label}: Accessibility ${lh.accessibilityScore} < ${BUDGETS.lighthouseA11y}`);
    }
  }

  return failures;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const writeBaseline = args.has('--write-baseline');
  const prevEnv = { ...process.env };
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'diksha-perf-'));

  let app = null;
  let baseUrl = process.env.PERF_BASE_URL || '';

  if (!baseUrl) {
    process.env.SEED_DEMO = '1';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.DEMO_CLIENT_PASSWORD = 'clientDemo#2026!';
    app = await createApp({ dataDir: tmpDir, disableScheduler: true });
    await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  }

  const browser = await chromium.launch({
    executablePath: findChromePath(),
    headless: true,
    args: ['--no-sandbox'],
  });

  let createdTempUser = null;
  try {
    let rawCookies = [];
    if (process.env.PERF_BASE_URL) {
      const tempEmail = `perf.probe.${Date.now()}@example.com`;
      const tempPw = 'PerfProbePass#2026!';
      const suRes = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quickSignup: true,
          name: 'Perf Probe',
          email: tempEmail,
          password: tempPw,
          timezone: 'Asia/Kolkata',
        }),
      });
      if (!suRes.ok) {
        throw new Error(`Perf probe signup failed on ${baseUrl} (${suRes.status})`);
      }
      rawCookies = suRes.headers.getSetCookie();
      const suJson = await suRes.json();
      createdTempUser = { id: suJson.user.id, password: tempPw };
    } else {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'ananya@dikshafit.com', password: 'clientDemo#2026!' }),
      });
      if (!loginRes.ok) {
        throw new Error(`Demo client login failed for perf suite (${loginRes.status})`);
      }
      rawCookies = loginRes.headers.getSetCookie();
    }

    const cookieHeaderValue = rawCookies.map((c) => c.split(';')[0]).join('; ');
    const csrfToken = decodeURIComponent((cookieHeaderValue.match(/diksha_csrf=([^;]+)/) || [])[1] || '');
    if (createdTempUser) createdTempUser.cookieHeader = cookieHeaderValue;
    if (createdTempUser) createdTempUser.csrfToken = csrfToken;

    // Measure first (cold/initial) and second (warm) /api/me TTFB
    const measureApiMe = async () => {
      const t0 = performance.now();
      const res = await fetch(`${baseUrl}/api/me`, { headers: { Cookie: cookieHeaderValue } });
      const ttfbMs = Math.round(performance.now() - t0);
      await res.arrayBuffer();
      return { status: res.status, ttfbMs, serverTiming: res.headers.get('server-timing') || null };
    };
    const apiMeFirst = await measureApiMe();
    const apiMeWarm = await measureApiMe();

    const urlObj = new URL(baseUrl);
    const pwCookies = rawCookies.map((raw) => {
      const [pair] = raw.split(';');
      const idx = pair.indexOf('=');
      return {
        name: pair.slice(0, idx).trim(),
        value: pair.slice(idx + 1).trim(),
        domain: urlObj.hostname,
        path: '/',
        httpOnly: raw.toLowerCase().includes('httponly'),
        sameSite: 'Lax',
      };
    });

    const playwrightRuns = [];
    for (const dev of ['Pixel 5', 'iPhone 12']) {
      playwrightRuns.push(
        await measurePlaywrightRun({
          browser,
          baseUrl,
          deviceName: dev,
          routeLabel: '/',
          targetUrl: `${baseUrl}/`,
          interactionSelector: '#hero-join-btn',
        })
      );
      playwrightRuns.push(
        await measurePlaywrightRun({
          browser,
          baseUrl,
          deviceName: dev,
          routeLabel: '/dashboard',
          targetUrl: `${baseUrl}/?view=client&tab=today`,
          cookies: pwCookies,
          interactionSelector: '.checklist-row',
        })
      );
    }

    const lhLanding = await runLighthouseMobile(`${baseUrl}/`);
    const lhDashboard = await runLighthouseMobile(`${baseUrl}/?view=client&tab=today`, {
      extraHeaders: { Cookie: cookieHeaderValue },
    });

    const report = {
      measuredAt: new Date().toISOString(),
      targetUrl: process.env.PERF_BASE_URL || 'local-isolated-server',
      apiMeTiming: {
        first: apiMeFirst,
        warm: apiMeWarm,
      },
      profile: {
        devices: ['Pixel 5', 'iPhone 12'],
        network: 'Slow 4G (1.6 Mbps down, 750 Kbps up, 150ms RTT)',
        cpuThrottle: '4x',
      },
      budgets: BUDGETS,
      playwright: playwrightRuns,
      lighthouse: {
        landing: lhLanding,
        dashboard: lhDashboard,
      },
    };

    const failures = evaluateBudgets(report);
    report.budgetFailures = failures;
    report.passed = failures.length === 0;

    if (writeBaseline) {
      const outPath = path.join(ROOT_DIR, 'docs', 'perf-baseline.json');
      fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
      console.log(`Saved baseline to ${outPath}`);
    }

    console.log(JSON.stringify(report, null, 2));

    if (!report.passed) {
      console.error(`\nMOBILE BUDGET EXCEEDED (${failures.length} failures):`);
      for (const f of failures) console.error(` - ${f}`);
      return 1;
    }
    console.log('\nALL_MOBILE_BUDGETS_PASSED');
    return 0;
  } finally {
    if (createdTempUser?.cookieHeader) {
      await fetch(`${baseUrl}/api/clients/${createdTempUser.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Cookie: createdTempUser.cookieHeader,
          'X-CSRF-Token': createdTempUser.csrfToken,
        },
        body: JSON.stringify({ currentPassword: createdTempUser.password }),
      }).catch(() => {});
    }
    await browser.close();
    if (app) {
      app.server.closeAllConnections?.();
      app.server.close();
      await app.db.close();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = prevEnv;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
