/* Optional real-browser regression: npm run build, then
 * BOOK_PLAYWRIGHT=/path/to/playwright BOOK_CHROME=/path/to/chrome node test/book-browser.cjs
 * With a local Playwright installation both variables may be omitted.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require(process.env.BOOK_PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '../public');
const screenshots = path.resolve(__dirname, '../_probe/book-checks');
const chapterCount = [...fs.readFileSync(path.resolve(__dirname, '../source/journey/index.md'), 'utf8').matchAll(/\]\(\.\.\/posts\/[^/]+\/\)/g)].length;
fs.mkdirSync(screenshots, { recursive: true });

async function checkIntegrity(page) {
  const errors = await page.evaluate(() => {
    const failures = [];
    for (const chapter of journeyBook.data.chapters) {
      const expected = BookPaginator.blocks(chapter.html);
      const fragments = new Map();
      for (const sheet of journeyBook.pages.filter(item => item.bookLocation.id === chapter.id)) {
        for (const fragment of sheet.querySelectorAll('[data-book-block]')) {
          const block = Number(fragment.dataset.bookBlock);
          const parts = fragments.get(block) || [];
          parts.push(fragment.textContent);
          fragments.set(block, parts);
        }
      }
      for (const unit of expected) {
        const actual = (fragments.get(unit.block) || []).join('');
        if (actual !== unit.node.textContent) failures.push(`${chapter.id}/${unit.block}: text mismatch`);
      }
    }
    const mount = document.getElementById('measure');
    for (let index = 0; index < journeyBook.pages.length; index++) {
      const copy = journeyBook.pages[index].cloneNode(true);
      mount.replaceChildren(copy);
      const body = copy.querySelector('.page-body');
      if (body && body.scrollHeight > body.clientHeight + 1) failures.push(`page ${index + 1} (${JSON.stringify(journeyBook.pages[index].bookLocation)}): overflow ${body.scrollHeight}/${body.clientHeight}`);
    }
    mount.replaceChildren();
    return failures;
  });
  assert.deepEqual(errors, [], 'every source block must survive pagination without overflow');
}

(async () => {
  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png' };
  const server = http.createServer((request, response) => {
    let name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (name.endsWith('/')) name += 'index.html';
    const filename = path.resolve(root, '.' + name);
    if (!filename.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
    try { response.setHeader('Content-Type', mime[path.extname(filename)] || 'application/octet-stream'); response.end(fs.readFileSync(filename)); }
    catch { response.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, ...(process.env.BOOK_CHROME ? { executablePath: process.env.BOOK_CHROME } : {}) });
  const exceptions = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.on('pageerror', error => exceptions.push(error.message));
    await page.goto(url + '/book/');
    await page.waitForFunction(() => window.journeyBook, null, { timeout: 120000 });
    assert.equal(await page.evaluate(() => journeyBook.flip.getOrientation()), 'landscape');
    assert.equal(await page.evaluate(() => journeyBook.data.chapters.length), chapterCount);
    await checkIntegrity(page);
    await page.screenshot({ path: path.join(screenshots, 'desktop-cover.png'), fullPage: true });
    await page.click('#open-contents');
    await page.fill('#chapter-search', '走河西');
    await page.click('#chapter-list [data-chapter="c866"]');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('journey-book-v1')).position.id), 'c866');
    await page.screenshot({ path: path.join(screenshots, 'desktop-reading.png'), fullPage: true });
    const before = await page.evaluate(() => journeyBook.flip.getCurrentPageIndex());
    await page.click('#next-page');
    await page.waitForFunction(index => journeyBook.flip.getCurrentPageIndex() > index, before);
    await page.locator('body').click({ position: { x: 10, y: 10 } });
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(index => journeyBook.flip.getCurrentPageIndex() === index, before);
    await page.fill('#page-input', '1');
    await page.locator('#page-input').press('Enter');
    assert.equal(await page.evaluate(() => journeyBook.flip.getCurrentPageIndex()), 0);
    await page.goto(url + '/book/#chapter=c866&block=5&offset=0');
    await page.waitForFunction(() => window.journeyBook?.pages.some(p => p.bookLocation.id === 'c866'), null, { timeout: 120000 });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('journey-book-v1')).position.id), 'c866');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.body.dataset.layout?.startsWith('358/') && document.querySelector('#book-stage.ready'), null, { timeout: 120000 });
    assert.equal(await page.evaluate(() => journeyBook.flip.getOrientation()), 'portrait');
    assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true);
    await checkIntegrity(page);
    await page.screenshot({ path: path.join(screenshots, 'mobile-reading.png'), fullPage: true });
    const currentId = await page.evaluate(() => JSON.parse(localStorage.getItem('journey-book-v1')).position.id);
    await page.click('#open-settings');
    await page.click('[data-size="19"]');
    await page.waitForFunction(() => document.body.dataset.layout?.endsWith('/19') && document.querySelector('#book-stage.ready'), null, { timeout: 120000 });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('journey-book-v1')).position.id), currentId);
    await checkIntegrity(page);
    await page.click('button[data-theme="night"]');
    assert.equal(await page.getAttribute('body', 'data-theme'), 'night');
    const position = await page.evaluate(() => JSON.parse(localStorage.getItem('journey-book-v1')).position);
    await page.reload();
    await page.waitForFunction(() => window.journeyBook, null, { timeout: 120000 });
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('journey-book-v1')).position), position);
    assert.equal(await page.getAttribute('body', 'data-theme'), 'night');

    await page.goto(url + '/book/covers/');
    await page.waitForSelector('.cover-option');
    assert.equal(await page.locator('.cover-option').count(), 10);
    await page.screenshot({ path: path.join(screenshots, 'cover-options.png'), fullPage: true });
    await page.click('[data-cover="train"]');
    await page.waitForFunction(() => window.journeyBook, null, { timeout: 120000 });
    assert.equal(await page.evaluate(() => localStorage.getItem('journey-book-cover-v1')), 'train');
    assert.match(await page.locator('.cover-page .cover-art').getAttribute('style'), /007\.jpg/);
    await page.setViewportSize({ width: 320, height: 740 });
    await page.waitForFunction(() => document.body.dataset.layout?.startsWith('288/') && document.querySelector('#book-stage.ready'), null, { timeout: 120000 });
    await checkIntegrity(page);
    assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true);
    await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
    assert.equal(await page.locator('#print-edition section').count(), chapterCount + 1);
    const pdf = await page.pdf({ path: path.join(screenshots, 'print-sample.pdf'), pageRanges: '1-3', preferCSSPageSize: true, printBackground: true });
    const mediaBox = pdf.toString('latin1').match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/);
    assert.ok(mediaBox && Math.abs(Number(mediaBox[1]) - 140 * 72 / 25.4) < 2 && Math.abs(Number(mediaBox[2]) - 203 * 72 / 25.4) < 2, 'PDF uses the designed 140 × 203 mm page size');

    const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    const touchPage = await touch.newPage();
    touchPage.on('pageerror', error => exceptions.push(error.message));
    await touchPage.goto(url + '/book/#chapter=c866');
    await touchPage.waitForFunction(() => window.journeyBook, null, { timeout: 120000 });
    const originalIndex = await touchPage.evaluate(() => journeyBook.flip.getCurrentPageIndex());
    const cdp = await touch.newCDPSession(touchPage);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 340, y: 380 }] });
    for (const x of [300, 240, 180, 100, 40]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 380 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touchPage.waitForFunction(index => journeyBook.flip.getCurrentPageIndex() > index, originalIndex);
    await touch.close();
    assert.deepEqual(exceptions, []);
    console.log('Book browser checks passed: complete text, no clipped pages, desktop/mobile, navigation, settings, saved position, 10 covers, print edition, touch swipe.');
    console.log('Screenshots:', screenshots);
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
