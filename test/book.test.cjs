const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { journeyOrder, bookHtml, buildBook } = require('../lib/book.cjs');

test('the book includes every linked post in exact journey-index order, including the itinerary', () => {
  const markdown = fs.readFileSync(path.join(__dirname, '../source/journey/index.md'), 'utf8');
  const order = journeyOrder(markdown);
  const links = [...markdown.matchAll(/\]\(\.\.\/posts\/([^/]+)\/\)/g)].map(match => match[1]);
  assert.deepEqual(order.map(entry => entry.id), links);
  assert.equal(order[1].id, 'dbd5');
  assert.deepEqual([...new Set(order.map(entry => entry.group))], ['卷首', '常驻城市', '常去城市', '2020', '2024', '2025', '2026']);
  assert.throws(() => journeyOrder('- [a](../posts/abc/)\n- [b](../posts/abc/)'), /重复/);
});

test('book links, images and footnotes retain their original meaning from a different route', () => {
  const html = bookHtml('<link href="theme.css"><p id="x"><a href="../b/#section">另一篇</a><a href="#fn:1">注</a><img src="photo.jpg" style="width:49%" onerror="alert(1)"></p><p id="fn:1">注释</p>', 'https://kangaroogao.com/posts/a/', 'a', 'https://kangaroogao.com');
  assert.match(html, /href="\/posts\/b\/#section"/);
  assert.match(html, /src="\/posts\/a\/photo.jpg"/);
  assert.match(html, /href="#chapter-a--fn:1"/);
  assert.match(html, /id="chapter-a--fn:1"/);
  assert.doesNotMatch(html, /<link|onerror|style=/);
  assert.match(html, /loading="lazy"/);
});

test('missing source articles fail the build instead of silently producing an incomplete book', () => {
  assert.throws(() => buildBook('- [missing](../posts/missing/)', [], { url: 'https://kangaroogao.com', author: '作者' }), /找不到/);
});
