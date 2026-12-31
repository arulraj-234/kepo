import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173';

async function run() {
  const browser = await chromium.launch({ headless: true });
  const errors = [];

  try {
    // 1. Desktop (1440x900)
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const dPage = await desktopCtx.newPage();
    dPage.on('pageerror', (err) => errors.push(`[desktop pageerror] ${err.message}`));
    dPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('localhost:8000') && !text.includes('ERR_CONNECTION_REFUSED')) {
          errors.push(`[desktop console.error] ${text}`);
        }
      }
    });

    await dPage.goto(`${BASE}/discover`, { waitUntil: 'domcontentloaded' });
    await dPage.getByRole('link', { name: 'Settings' }).first().waitFor({ timeout: 10000 });

    await dPage.goto(`${BASE}/settings`, { waitUntil: 'domcontentloaded' });
    await dPage.getByRole('switch', { name: 'Toggle Autoplay' }).waitFor({ timeout: 10000 });
    await dPage.getByRole('switch', { name: 'Toggle Normalize volume' }).waitFor();
    await dPage.getByLabel('Crossfade duration in seconds').waitFor();

    await dPage.getByRole('button', { name: 'Equalizer' }).click();
    await dPage.getByRole('dialog', { name: /Audio & Equalizer/i }).waitFor();
    await dPage.keyboard.press('Escape');
    await dPage.getByRole('dialog', { name: /Audio & Equalizer/i }).waitFor({ state: 'hidden' });

    await desktopCtx.close();

    // 2. Mobile (390x844)
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const mPage = await mobileCtx.newPage();
    mPage.on('pageerror', (err) => errors.push(`[mobile pageerror] ${err.message}`));

    await mPage.goto(`${BASE}/discover`, { waitUntil: 'domcontentloaded' });
    await mPage.getByRole('link', { name: 'Stats' }).waitFor({ timeout: 10000 });
    const overflow = await mPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 2, `Mobile /discover horizontal overflow detected: ${overflow}px`);

    await mPage.goto(`${BASE}/settings`, { waitUntil: 'domcontentloaded' });
    await mPage.getByRole('button', { name: 'Equalizer' }).click();
    const locked = await mPage.evaluate(() => document.documentElement.style.overflow);
    assert.equal(locked, 'hidden', 'Root scroll should lock when Equalizer bottom sheet is open');
    await mPage.keyboard.press('Escape');
    const unlocked = await mPage.evaluate(() => document.documentElement.style.overflow);
    assert.equal(unlocked, '', 'Root scroll must unlock after closing Equalizer bottom sheet');

    const mOverflow = await mPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(mOverflow <= 1, `Mobile /settings horizontal overflow detected: ${mOverflow}px`);

    await mobileCtx.close();

    assert.equal(errors.length, 0, `Unexpected browser errors:\n${errors.join('\n')}`);
    console.log('Playwright E2E smoke suite PASS (desktop + mobile)');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
