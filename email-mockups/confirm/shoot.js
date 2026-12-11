// Full-height screenshots of each preview.html, for checking the build by eye.
// Usage: node email-mockups/confirm/shoot.js OUT_DIR [width] [scale]
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const out = process.argv[2];
  if (!out) throw new Error('Give an output folder: node shoot.js OUT_DIR [width] [scale]');
  const width = Number(process.argv[3] || 600);
  const scale = Number(process.argv[4] || 1);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: scale });
  for (const key of ['A', 'B', 'C', 'D', 'E']) {
    await page.goto('file://' + path.join(__dirname, key, 'preview.html'));
    await page.waitForLoadState('load');
    const broken = await page.evaluate(() =>
      [...document.images].filter(i => !i.complete || i.naturalWidth === 0).map(i => i.getAttribute('src')));
    if (broken.length) throw new Error(key + ': pictures did not load: ' + broken.join(', '));
    await page.screenshot({ path: path.join(out, `${key}-${width}.png`), fullPage: true });
    console.log(key, 'ok');
  }
  await browser.close();
})();
