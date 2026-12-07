'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright-core');

function chromeExecutable() {
  const candidates = [process.env.BOOK_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];
  try { candidates.push(chromium.executablePath()); } catch { /* Try installed browsers. */ }
  const executable = candidates.find(candidate => candidate && fs.existsSync(candidate));
  if (!executable) throw new Error('Book pagination needs Chrome/Chromium. Set BOOK_CHROME to its executable path.');
  return executable;
}

async function prerenderBook(root, routes, version) {
  const directory = path.join(root, '_probe/book-layouts');
  fs.mkdirSync(directory, { recursive: true });
  const result = [];
  const missing = [];
  for (const profile of ['desktop', 'mobile']) {
    const cache = path.join(directory, `${version}-${profile}.json`);
    if (fs.existsSync(cache)) result.push({ path: `book/layouts/${version}-${profile}.json`, data: fs.readFileSync(cache) });
    else missing.push({ profile, cache });
  }
  if (!missing.length) return result;
  const files = new Map(routes.map(route => ['/' + route.path, route.data]));
  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
  const server = http.createServer((request, response) => {
    let name = new URL(request.url, 'http://localhost').pathname;
    if (name.endsWith('/')) name += 'index.html';
    if (!files.has(name)) { response.writeHead(404).end(); return; }
    response.setHeader('Content-Type', mime[path.extname(name)] || 'application/octet-stream'); response.end(files.get(name));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: chromeExecutable(), headless: true, args: [`--explicitly-allowed-ports=${server.address().port}`] });
    for (const { profile, cache } of missing) {
      const page = await browser.newPage({ viewport: profile === 'desktop' ? { width: 1440, height: 1000 } : { width: 390, height: 844 }, reducedMotion: 'reduce' });
      await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
      await page.goto(`http://127.0.0.1:${server.address().port}/book/?prerender=1&profile=${profile}`);
      await page.waitForFunction(() => window.journeyBook?.prepared, null, { timeout: 120000 });
      const prepared = await page.evaluate(() => journeyBook.prepared);
      const json = JSON.stringify(prepared);
      fs.writeFileSync(cache, json);
      result.push({ path: `book/layouts/${version}-${profile}.json`, data: json });
      await page.close();
    }
    return result;
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
module.exports = { prerenderBook, chromeExecutable };
