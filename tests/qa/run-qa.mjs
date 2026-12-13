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

async function runDeviceFlow(browser, baseUrl, deviceName, email, otpMap) {
  const { defaultBrowserType, ...desc } = devices[deviceName];
  const context = await browser.newContext({ ...desc, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const slug = deviceName.toLowerCase().replace(/\s+/g, '-');

  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await auditPageVisualsAndA11y(page, `${deviceName} Landing`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-01-landing.png`), fullPage: false });

  // WhatsApp unset -> public WhatsApp buttons stay hidden
  assert.equal(await page.locator('#whatsapp-cta-btn').isVisible(), false, `[${deviceName}] WhatsApp CTA should be hidden when TRAINER_WHATSAPP is unset`);
  assert.equal(await page.locator('#mobile-sticky-wa').isVisible(), false, `[${deviceName}] Mobile sticky WhatsApp should be hidden when unset`);

  // History check 1: landing (scrolled) -> Join (/join) -> Back = landing (scroll restored)
  await page.evaluate(() => window.scrollTo(0, 320));
  await page.waitForTimeout(80);
  await page.click('#hero-join-btn');
  await page.waitForSelector('#signup-form:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/join');
  await page.goBack();
  await page.waitForSelector('#view-portfolio:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/');
  const restoredY = await page.evaluate(() => window.scrollY);
  assert.ok(restoredY >= 200, `[${deviceName}] Expected landing scrollY restored after Back, got ${restoredY}`);

  // History check 2: landing -> Sign in (/login) -> Back = landing
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#hero-signin-link');
  await page.waitForSelector('#login-form:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/login');
  await page.goBack();
  await page.waitForSelector('#view-portfolio:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/');

  // Open Join flow -> Step 1 Quick Sign-Up (uses replaceState to /app so Back does NOT return to /join)
  await page.click('#hero-join-btn');
  await page.waitForSelector('#signup-form:not(.hidden)');
  await auditPageVisualsAndA11y(page, `${deviceName} Sign-Up Step 1`);
  await page.fill('#su-name', 'Riya Deshmukh');
  await page.fill('#su-email', email);
  await page.fill('#su-password', 'StrongPass#2026!');
  await page.click('#signup-form button[type="submit"]');

  // Pre-signup OTP step: enter 6-digit code sent to email before account is created
  await page.waitForSelector('#signup-otp-panel:not(.hidden)');
  const otpCode = otpMap.get(email);
  assert.match(String(otpCode || ''), /^\d{6}$/, `[${deviceName}] Expected 6-digit signup OTP`);
  await page.fill('#signup-otp-code', otpCode);
  await page.click('#signup-otp-verify-btn');

  // Auto-opens full-screen onboarding wizard right after sign-up, Save & finish later pins banner on /app
  await page.waitForSelector('#onboarding-wizard-modal:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/app');
  await page.click('#ob-later-2');
  await page.waitForSelector('#onboarding-wizard-modal.hidden', { state: 'hidden' });
  await page.waitForSelector('#cd-finish-healthcheck-card:not(.hidden)');
  assert.equal(await page.locator('#cd-verify-email-banner').isVisible(), false, 'Email must already be verified');
  // Verify Back from /app goes back to landing (/), NOT /join or /signup, then forward returns to /app
  await page.goBack();
  await page.waitForSelector('#view-portfolio:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/');
  await page.goForward();
  await page.waitForSelector('#view-client:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/app');

  await auditPageVisualsAndA11y(page, `${deviceName} Dashboard Pre-HC`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-02-signup-banner.png`) });

  // Progressive Onboarding Wizard Steps 2 -> 5 + Back closes/steps back cleanly
  await page.click('#btn-open-onboarding');
  await page.waitForSelector('#onboarding-wizard-modal:not(.hidden)');
  await page.fill('#ob-start-weight', '74');
  await page.fill('#ob-target-weight', '65');
  await page.click('#ob-next-2');
  await page.waitForSelector('#ob-step-3:not(.hidden)');
  // Hardware Back from Step 3 returns to Step 2 without leaving /app
  await page.goBack();
  await page.waitForSelector('#ob-step-2:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/app');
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

  // Progress tab -> URL /app/progress -> refresh stays on Progress!
  await page.click('#client-mobile-tabs [data-client-tab="progress"]');
  await page.waitForSelector('#client-pane-progress:not(.hidden) #cd-weight-chart svg');
  assert.equal(new URL(page.url()).pathname, '/app/progress');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#client-pane-progress:not(.hidden) #cd-weight-chart svg');
  assert.equal(new URL(page.url()).pathname, '/app/progress');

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

  // Trophies tab (/app/trophies): open badge modal + hardware Back closes it without leaving /app/trophies!
  await page.click('#client-mobile-tabs [data-client-tab="trophies"]');
  await page.waitForSelector('#cd-badges-grid .trophy-card');
  assert.equal(new URL(page.url()).pathname, '/app/trophies');
  await page.click('#cd-badges-grid .trophy-card:first-child');
  await page.waitForSelector('#badge-detail-modal:not(.hidden)');
  await page.goBack();
  await page.waitForSelector('#badge-detail-modal.hidden', { state: 'hidden' });
  assert.equal(new URL(page.url()).pathname, '/app/trophies');
  await auditPageVisualsAndA11y(page, `${deviceName} Trophies`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-06-trophies.png`) });

  // Ranks tab (/app/ranks)
  await page.click('#client-mobile-tabs [data-client-tab="leaderboard"]');
  await page.waitForSelector('#client-pane-leaderboard:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/app/ranks');
  await auditPageVisualsAndA11y(page, `${deviceName} Ranks`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-07-ranks.png`) });

  // Me tab (/app/me) + Reminder sheet + Escape focus trap + login->app Back test
  await page.click('#client-mobile-tabs [data-client-tab="profile"]');
  await page.waitForSelector('#me-open-reminders-btn');
  assert.equal(new URL(page.url()).pathname, '/app/me');
  assert.equal(await page.locator('#cd-wa-link').isVisible(), false, `[${deviceName}] Message Diksha link should be hidden when unset`);
  await page.click('#me-open-reminders-btn');
  await page.waitForSelector('#reminder-sheet-modal:not(.hidden)');
  await auditPageVisualsAndA11y(page, `${deviceName} Settings Sheet`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${slug}-08-settings.png`) });
  await page.keyboard.press('Escape');
  await page.waitForSelector('#reminder-sheet-modal.hidden', { state: 'hidden' });

  // Log out -> / (replaced), then Sign in -> /app, then Back must NOT return to /login!
  await page.click('#topbar-logout-btn');
  await page.waitForSelector('#view-portfolio:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/');
  await page.click('#topbar-signin-btn');
  await page.waitForSelector('#login-form:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/login');
  await page.fill('#login-email', email);
  await page.fill('#login-password', 'StrongPass#2026!');
  await page.click('#login-form button[type="submit"]');
  await page.waitForSelector('#view-client:not(.hidden)');
  assert.equal(new URL(page.url()).pathname, '/app');
  await page.goBack();
  assert.notEqual(new URL(page.url()).pathname, '/login', `[${deviceName}] Back after login must not return to /login`);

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

  const otpMap = new Map();
  const app = await createApp({
    dataDir: qaDir,
    disableScheduler: true,
    mailAdapters: {
      sendEmail: async (m) => {
        const match = String(m.devUrl || '').match(/code:(\d{6})/);
        if (match) otpMap.set(String(m.to).toLowerCase(), match[1]);
        return { ok: true };
      },
    },
  });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;

  const browser = await chromium.launch({
    executablePath: findChromePath(),
    headless: true,
    args: ['--no-sandbox'],
  });

  try {
    await runDeviceFlow(browser, baseUrl, 'Pixel 5', 'riya.pixel@example.com', otpMap);
    await runDeviceFlow(browser, baseUrl, 'iPhone 12', 'riya.iphone@example.com', otpMap);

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

    // TRAINER_WHATSAPP set -> #whatsapp-cta-btn, #mobile-sticky-wa, #cd-wa-link visible with https://wa.me/917715883990?text=...
    process.env.TRAINER_WHATSAPP = '+91 7715883990';
    const { defaultBrowserType: _waDt, ...pixelWaDesc } = devices['Pixel 5'];
    const waCtx = await browser.newContext({ ...pixelWaDesc, ignoreHTTPSErrors: true });
    const waPage = await waCtx.newPage();
    await waPage.goto(baseUrl, { waitUntil: 'networkidle' });
    assert.equal(await waPage.locator('#whatsapp-cta-btn').isVisible(), true);
    assert.equal(await waPage.locator('#mobile-sticky-wa').isVisible(), true);
    const ctaHref = await waPage.locator('#whatsapp-cta-btn').getAttribute('href');
    const ctaTarget = await waPage.locator('#whatsapp-cta-btn').getAttribute('target');
    assert.ok(ctaHref?.startsWith('https://wa.me/917715883990?text='), `Unexpected WA href: ${ctaHref}`);
    assert.equal(ctaTarget, '_blank');

    // Deep-link /app/me via /login -> verify #cd-wa-link is visible with https://wa.me/917715883990?text=...
    await waPage.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await waPage.fill('#login-email', 'riya.pixel@example.com');
    await waPage.fill('#login-password', 'StrongPass#2026!');
    await waPage.click('#login-form button[type="submit"]');
    await waPage.waitForSelector('#view-client:not(.hidden)');
    await waPage.click('#client-mobile-tabs [data-client-tab="profile"]');
    await waPage.waitForSelector('#cd-wa-link');
    assert.equal(await waPage.locator('#cd-wa-link').isVisible(), true);
    const inAppWaHref = await waPage.locator('#cd-wa-link').getAttribute('href');
    const inAppWaTarget = await waPage.locator('#cd-wa-link').getAttribute('target');
    assert.ok(inAppWaHref?.startsWith('https://wa.me/917715883990?text='), `Unexpected in-app WA href: ${inAppWaHref}`);
    assert.equal(inAppWaTarget, '_blank');

    // Non-admin must get 403 on both single-client Excel routes and zip export
    const nonAdminMe = await waPage.evaluate(async () => {
      const me = await fetch('/api/me').then((r) => r.json());
      const cid = me.user.id;
      const [s1, s2, s3] = await Promise.all([
        fetch(`/api/admin/clients/${encodeURIComponent(cid)}/excel`).then((r) => r.status),
        fetch(`/api/admin/clients/${encodeURIComponent(cid)}/export-excel`).then((r) => r.status),
        fetch('/api/admin/export/all').then((r) => r.status),
      ]);
      return { s1, s2, s3 };
    });
    assert.equal(nonAdminMe.s1, 403, 'Non-admin /excel must return 403');
    assert.equal(nonAdminMe.s2, 403, 'Non-admin /export-excel must return 403');
    assert.equal(nonAdminMe.s3, 403, 'Non-admin /export/all must return 403');
    await waCtx.close();

    // Admin Pixel 5: login -> click "Export This Client's Excel" and "Export selected (.zip)" -> verify downloads
    const { defaultBrowserType: _admDt, ...pixelAdmDesc } = devices['Pixel 5'];
    const adminCtx = await browser.newContext({ ...pixelAdmDesc, acceptDownloads: true, ignoreHTTPSErrors: true });
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await adminPage.fill('#login-email', 'coach@example.com');
    await adminPage.fill('#login-password', 'StrongAdminPassword!123');
    await adminPage.click('#login-form button[type="submit"]');
    await adminPage.waitForSelector('#view-admin:not(.hidden)');
    await adminPage.waitForSelector('#ad-export-client-excel');
    assert.equal(await adminPage.locator('#ad-no-channel-panel').isVisible(), true, 'Admin Clients must show No working reminder channel list');
    assert.equal(await adminPage.locator('#ad-no-channel-badge').isVisible(), true, 'Clients tab badge must show count');

    const [excelDl] = await Promise.all([
      adminPage.waitForEvent('download'),
      adminPage.click('#ad-export-client-excel'),
    ]);
    const excelName = excelDl.suggestedFilename();
    const excelPath = await excelDl.path();
    assert.match(excelName, /^Riya_Deshmukh_\d{4}-\d{2}-\d{2}\.xlsx$/, `Unexpected Excel filename: ${excelName}`);
    assert.ok(excelPath && fs.statSync(excelPath).size > 0, 'Downloaded Excel file must be non-empty');

    const [zipDl] = await Promise.all([
      adminPage.waitForEvent('download'),
      adminPage.click('#ad-export-selected-zip'),
    ]);
    const zipName = zipDl.suggestedFilename();
    const zipPath = await zipDl.path();
    assert.match(zipName, /\.zip$/i, `Unexpected ZIP filename: ${zipName}`);
    assert.ok(zipPath && fs.statSync(zipPath).size > 0, 'Downloaded ZIP file must be non-empty');
    await adminCtx.close();

    // Mobile Leads flow on Pixel 5 and iPhone 12: submit callback form -> admin Leads tab -> warning banner -> tap WhatsApp -> status becomes Contacted
    for (const [devName, phoneInput, expectedNorm] of [
      ['Pixel 5', '98765 43210', '+919876543210'],
      ['iPhone 12', '+91 98765-43211', '+919876543211'],
    ]) {
      const { defaultBrowserType: _lDt, ...devDesc } = devices[devName];
      const lCtx = await browser.newContext({ ...devDesc, ignoreHTTPSErrors: true });
      const lPage = await lCtx.newPage();
      await lPage.goto(baseUrl, { waitUntil: 'networkidle' });
      await lPage.fill('#lead-name', `Lead ${devName}`);
      await lPage.fill('#lead-phone', phoneInput);
      await lPage.click('#lead-submit-btn');
      await lPage.waitForSelector('#lead-form-success:not(.hidden)');
      const okMsg = (await lPage.locator('#lead-form-success').textContent())?.trim();
      assert.equal(okMsg, 'Thanks, Diksha will contact you soon.');

      await lPage.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
      await lPage.fill('#login-email', 'coach@example.com');
      await lPage.fill('#login-password', 'StrongAdminPassword!123');
      await lPage.click('#login-form button[type="submit"]');
      await lPage.waitForSelector('#view-admin:not(.hidden)');
      await lPage.click('#ad-tab-leads');
      await lPage.waitForSelector('#ad-panel-leads:not(.hidden)');
      assert.equal(await lPage.locator('#ad-leads-alert-banner').isVisible(), true, `[${devName}] Expected alert banner when email/push unconfigured`);
      const leadCard = lPage.locator('.lead-card', { hasText: expectedNorm });
      await leadCard.waitFor({ state: 'visible' });
      const waHref = await leadCard.locator('.lead-wa-btn').getAttribute('href');
      assert.ok(waHref?.startsWith(`https://wa.me/${expectedNorm.replace('+', '')}?text=`));

      const [patchRes] = await Promise.all([
        lPage.waitForResponse((r) => r.url().includes('/api/admin/leads/') && r.request().method() === 'PATCH'),
        leadCard.locator('.lead-wa-btn').click(),
      ]);
      assert.equal(patchRes.status(), 200);
      await lPage.waitForFunction(
        (norm) => {
          const cards = Array.from(document.querySelectorAll('.lead-card'));
          const card = cards.find((c) => c.textContent?.includes(norm));
          return card?.querySelector('.lead-status-chip')?.textContent?.trim().toLowerCase() === 'contacted';
        },
        expectedNorm
      );

      // Delete lead via visible confirmation modal -> removes card
      await leadCard.locator('.lead-delete-btn').click();
      await lPage.waitForSelector('#ad-lead-delete-modal:not(.hidden)');
      assert.equal(await lPage.locator('#ad-lead-delete-confirm').isVisible(), true, `[${devName}] Delete confirm modal must be visible in viewport`);
      await Promise.all([
        lPage.waitForResponse((r) => r.url().includes('/api/admin/leads/') && r.request().method() === 'DELETE'),
        lPage.click('#ad-lead-delete-confirm'),
      ]);
      await lPage.waitForSelector('#ad-lead-delete-modal.hidden', { state: 'hidden' });
      assert.equal(await lPage.locator('.lead-card', { hasText: expectedNorm }).count(), 0, `[${devName}] Deleted lead must be removed`);
      await lCtx.close();
    }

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
