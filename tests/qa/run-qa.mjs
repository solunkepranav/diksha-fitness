import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { chromium, devices } = require('playwright');
const { createApp } = require('../../server.js');

const SCREENSHOT_DIR =
  process.env.QA_SCREENSHOT_DIR ||
  'C:\\Users\\Admin\\.gemini\\antigravity\\brain\\50f70e3f-9ee9-4724-8202-219dc33099a2\\scratch\\qa-screenshots';

function findChromePath() {
  for (const c of [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

async function auditPageVisualsAndA11y(page, label) {
  const report = await page.evaluate(() => {
    const scrollW = document.documentElement.scrollWidth;
    const innerW = window.innerWidth;
    const bodyPx = parseFloat(getComputedStyle(document.body).fontSize || '0');

    const visibleElements = Array.from(document.querySelectorAll('body *')).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    });

    const sub12Labels = [];
    const nonMonoColors = [];
    const parseRgb = (cssStr) => {
      const m = String(cssStr || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    };

    for (const el of visibleElements) {
      const st = getComputedStyle(el);
      const px = parseFloat(st.fontSize || '16');
      if (el.tagName !== 'svg' && el.closest('svg') == null && el.innerText?.trim() && px < 11.9) {
        sub12Labels.push({ tag: el.tagName, id: el.id, cls: el.className, px });
      }
      for (const prop of ['color', 'backgroundColor', 'borderTopColor']) {
        const rgb = parseRgb(st[prop]);
        if (rgb && (rgb[0] !== rgb[1] || rgb[1] !== rgb[2])) {
          nonMonoColors.push({ id: el.id, prop, val: st[prop] });
        }
      }
    }

    const smallButtons = Array.from(
      document.querySelectorAll('.mobile-bottom-tabs button, .hero-cta, .hc-choice-btn, .seg-btn, .goal-choice-card')
    )
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .map((el) => ({ id: el.id || el.textContent?.trim(), h: Math.round(el.getBoundingClientRect().height) }))
      .filter((x) => x.h < 44);

    const kickers = Array.from(document.querySelectorAll('.section-kicker, .mono-kicker')).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
    });

    const toastLive = document.getElementById('toast-stack')?.getAttribute('aria-live');

    return {
      overflowPx: scrollW - innerW,
      bodyPx,
      sub12Count: sub12Labels.length,
      sub12Sample: sub12Labels.slice(0, 3),
      nonMonoCount: nonMonoColors.length,
      nonMonoSample: nonMonoColors.slice(0, 3),
      smallButtons,
      visibleKickersInViewport: kickers.length,
      toastLive,
    };
  });

  assert.ok(report.overflowPx <= 0, `[${label}] Horizontal overflow ${report.overflowPx}px`);
  assert.ok(report.bodyPx >= 16, `[${label}] Body font ${report.bodyPx}px < 16px`);
  assert.equal(report.sub12Count, 0, `[${label}] Found <12px labels: ${JSON.stringify(report.sub12Sample)}`);
  assert.equal(report.nonMonoCount, 0, `[${label}] Found non-monochrome colors: ${JSON.stringify(report.nonMonoSample)}`);
  assert.equal(report.smallButtons.length, 0, `[${label}] Small touch targets: ${JSON.stringify(report.smallButtons)}`);
  assert.ok(report.visibleKickersInViewport <= 1, `[${label}] Too many visible kickers in viewport: ${report.visibleKickersInViewport}`);
  assert.equal(report.toastLive, 'polite', `[${label}] #toast-stack aria-live must be polite`);
  return report;
}

async function runDeviceFlow(browser, baseUrl, deviceName, email) {
  const { defaultBrowserType, ...desc } = devices[deviceName];
  const context = await browser.newContext({ ...desc, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const slug = deviceName.toLowerCase().replace(/\s+/g, '-');

  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await auditPageVisualsAndA11y(page, `${deviceName} Landing`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-01-landing.png`), fullPage: false });

  // Open Join flow -> Step 1 Quick Sign-Up
  await page.click('#hero-join-btn');
  await page.waitForSelector('#signup-form:not(.hidden)');
  await auditPageVisualsAndA11y(page, `${deviceName} Sign-Up Step 1`);
  await page.fill('#su-name', 'Riya Deshmukh');
  await page.fill('#su-email', email);
  await page.fill('#su-password', 'StrongPass#2026!');
  await page.click('#signup-form button[type="submit"]');

  // Lands in dashboard with Finish health check banner
  await page.waitForSelector('#cd-finish-healthcheck-card:not(.hidden)');
  await auditPageVisualsAndA11y(page, `${deviceName} Dashboard Pre-HC`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-02-signup-banner.png`) });

  // Progressive Onboarding Wizard Steps 2 -> 5
  await page.click('#btn-open-onboarding');
  await page.waitForSelector('#onboarding-wizard-modal:not(.hidden)');
  await page.fill('#ob-start-weight', '74');
  await page.fill('#ob-target-weight', '65');
  await page.click('#ob-next-2');

  await page.waitForSelector('#ob-step-3:not(.hidden)');
  await page.fill('#ob-telephone', '9820012345');
  await page.fill('#ob-dob', '1995-08-12');
  await page.fill('#ob-height', '163 cm');
  await page.fill('#ob-address', 'Neighborhood A');
  await page.fill('#ob-ec-name', 'Asha Deshmukh');
  await page.fill('#ob-ec-rel', 'Mother');
  await page.fill('#ob-ec-phone', '9820012346');
  await page.click('#ob-next-3');

  // Step 4 Health check (18 single-question screens)
  await page.waitForSelector('#ob-step-4:not(.hidden)');
  await auditPageVisualsAndA11y(page, `${deviceName} Health Check Q1`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-03-health-check.png`) });
  for (let i = 0; i < 18; i++) {
    const noBtn = page.locator('#hc-q-controls button', { hasText: 'No' }).first();
    const skipBtn = page.locator('#hc-skip-btn');
    const nextBtn = page.locator('#hc-next-btn');
    if (await noBtn.isVisible().catch(() => false)) {
      await noBtn.click();
      await page.waitForTimeout(190);
    } else if (await skipBtn.isVisible().catch(() => false)) {
      await skipBtn.click();
      await page.waitForTimeout(100);
    } else {
      await nextBtn.click();
      await page.waitForTimeout(100);
    }
    if (await page.locator('#ob-step-5:not(.hidden)').isVisible().catch(() => false)) break;
  }

  // Step 5 Consent
  await page.waitForSelector('#ob-step-5:not(.hidden)');
  await page.check('#ob-consent-accepted');
  await page.click('#ob-finish-btn');
  await page.waitForSelector('#onboarding-wizard-modal.hidden', { state: 'hidden' });

  // Today tab: optimistic checklist tick
  await page.waitForSelector('#cd-checklist-list .checklist-row');
  await page.click('#cd-checklist-list .checklist-row:first-child');
  await page.waitForTimeout(350);
  if (await page.locator('#badge-unlock-overlay:not(.hidden)').isVisible().catch(() => false)) {
    await page.click('#bu-close-btn');
  }
  if (await page.locator('#level-up-overlay:not(.hidden)').isVisible().catch(() => false)) {
    await page.click('#lu-close-btn');
  }
  await auditPageVisualsAndA11y(page, `${deviceName} Today`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-04-today.png`) });

  // Progress tab: SVG chart + log measurement
  await page.click('#client-mobile-tabs [data-client-tab="progress"]');
  await page.waitForSelector('#client-pane-progress:not(.hidden) #cd-weight-chart svg');
  await page.fill('#new-weight-input', '73.2');
  await page.click('#weight-log-form button[type="submit"]');
  await page.waitForTimeout(350);
  if (await page.locator('#badge-unlock-overlay:not(.hidden)').isVisible().catch(() => false)) {
    await page.click('#bu-close-btn');
  }
  if (await page.locator('#level-up-overlay:not(.hidden)').isVisible().catch(() => false)) {
    await page.click('#lu-close-btn');
  }
  await auditPageVisualsAndA11y(page, `${deviceName} Progress`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-05-progress.png`) });

  // Trophies tab: open badge modal + verify Escape focus trap closes
  await page.click('#client-mobile-tabs [data-client-tab="trophies"]');
  await page.waitForSelector('#cd-badges-grid .trophy-card');
  await page.click('#cd-badges-grid .trophy-card:first-child');
  await page.waitForSelector('#badge-detail-modal:not(.hidden)');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#badge-detail-modal.hidden', { state: 'hidden' });
  await auditPageVisualsAndA11y(page, `${deviceName} Trophies`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-06-trophies.png`) });

  // Ranks tab
  await page.click('#client-mobile-tabs [data-client-tab="leaderboard"]');
  await page.waitForSelector('#client-pane-leaderboard:not(.hidden)');
  await auditPageVisualsAndA11y(page, `${deviceName} Ranks`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-07-ranks.png`) });

  // Me tab + Reminder sheet
  await page.click('#client-mobile-tabs [data-client-tab="profile"]');
  await page.waitForSelector('#me-open-reminders-btn');
  await page.click('#me-open-reminders-btn');
  await page.waitForSelector('#reminder-sheet-modal:not(.hidden)');
  await auditPageVisualsAndA11y(page, `${deviceName} Settings Sheet`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-08-settings.png`) });
  await page.keyboard.press('Escape');
  await page.waitForSelector('#reminder-sheet-modal.hidden', { state: 'hidden' });

  await context.close();
}

async function run() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const prevEnv = { ...process.env };
  const qaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'diksha-qa-'));
  process.env.SEED_DEMO = '0';
  process.env.ADMIN_EMAIL = 'coach@example.com';
  process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
  process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  const app = await createApp({ dataDir: qaDir, disableScheduler: true });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;

  const browser = await chromium.launch({
    executablePath: findChromePath(),
    headless: true,
    args: ['--no-sandbox'],
  });

  try {
    await runDeviceFlow(browser, baseUrl, 'Pixel 5', 'riya.pixel@example.com');
    await runDeviceFlow(browser, baseUrl, 'iPhone 12', 'riya.iphone@example.com');

    // Zero horizontal overflow across 320, 360, 390, 412 px + prefers-reduced-motion check
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 } });
    const page = await ctx.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(baseUrl, { waitUntil: 'networkidle' });

    const reducedCheck = await page.evaluate(() => {
      const reveal = document.querySelector('.bm-reveal');
      const st = reveal ? getComputedStyle(reveal) : null;
      return {
        tier: document.documentElement.dataset.motion,
        opacity: st ? st.opacity : '1',
      };
    });
    assert.equal(reducedCheck.tier, 'reduced');
    assert.equal(reducedCheck.opacity, '1');

    for (const width of [320, 360, 390, 412]) {
      await page.setViewportSize({ width, height: 740 });
      await page.waitForTimeout(60);
      const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(ov <= 0, `Horizontal overflow at ${width}px: ${ov}px`);
    }
    await ctx.close();

    const files = fs.readdirSync(SCREENSHOT_DIR).filter((f) => f.endsWith('.png'));
    console.log(JSON.stringify({ ok: true, devices: ['Pixel 5', 'iPhone 12'], widths: [320, 360, 390, 412], screenshotsCount: files.length, screenshotDir: SCREENSHOT_DIR }, null, 2));
  } finally {
    await browser.close();
    app.server.closeAllConnections?.();
    app.server.close();
    await app.db.close();
    fs.rmSync(qaDir, { recursive: true, force: true });
    process.env = prevEnv;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
