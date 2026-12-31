// Optional smoke test: node build-chrome.mjs, then run with Playwright and Chrome for Testing.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const dir = `${__dirname}/chrome`;
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', executablePath: process.env.CHROME_BIN,
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  try {
    ctx.setDefaultTimeout(8000);
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const options = await ctx.newPage();
    await options.goto(new URL('options.html', worker.url()).href);
    await options.waitForFunction(() => document.querySelector('#profile').value === 'noova');
    const { apps, steps } = await options.evaluate(() => chrome.runtime.sendMessage({ cmd: 'get' }));
    assert.equal(steps.length, require('./profiles/noova/profile.json').steps.length);
    await ctx.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<h1 id="home-title">Demo</h1>' }));
    const portal = await ctx.newPage();
    await portal.goto(apps.portal.url + '/home');
    const admin = await ctx.newPage();
    await admin.goto(apps.admin.url);
    await admin.locator('#next').click();
    await portal.waitForFunction(() => !document.hidden);
    await portal.locator('#next').click();
    await portal.getByText(steps[1].title, { exact: true }).waitFor();
    await portal.keyboard.press('Alt+Shift+ArrowLeft');
    await portal.getByText(steps[0].title, { exact: true }).waitFor();
    console.log('PASS', ctx.browser().version(), 'options, tab switch, highlight, Next, Prev');
  } finally {
    await ctx.close();
  }
})();
