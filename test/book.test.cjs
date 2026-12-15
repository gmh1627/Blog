const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { journeyOrder, bookHtml, bookHeadings, buildBook } = require('../lib/book.cjs');

test('the book includes every linked post in exact journey-index order, including the itinerary', () => {
  const markdown = fs.readFileSync(path.join(__dirname, '../source/journey/index.md'), 'utf8');
  const order = journeyOrder(markdown);
  const links = [...markdown.matchAll(/\]\(\.\.\/posts\/([^/]+)\/\)/g)].map(match => match[1]);
  assert.deepEqual(order.map(entry => entry.id), links);
  assert.equal(order[1].id, 'dbd5');
  assert.ok(order.some(entry => entry.id === '6ecd'), '在 K158 上 is included in the journey index');
  assert.deepEqual([...new Set(order.map(entry => entry.group))], ['卷首', '常驻城市', '常去城市', '2020', '2024', '2025', '2026']);
  assert.throws(() => journeyOrder('- [a](../posts/abc/)\n- [b](../posts/abc/)'), /重复/);
});

test('book links, images and footnotes retain their original meaning from a different route', () => {
  const html = bookHtml('<link href="theme.css"><p id="x"><a href="../b/#section">另一篇</a><a href="#fn:1">注</a><img src="photo.jpg" style="width:49%" onerror="alert(1)"></p><p id="fn:1">注释</p>', 'https://kangaroogao.com/posts/a/', 'a', 'https://kangaroogao.com');
  assert.match(html, /href="\/posts\/b\/#section"/);
  assert.match(html, /src="\/posts\/a\/photo.jpg"/);
  assert.match(html, /href="#chapter-a--fn:1"/);
  assert.match(html, /id="chapter-a--fn:1"/);
  assert.doesNotMatch(html, /<link|onerror/);
  assert.match(html, /style="width:49%"/);
  assert.match(html, /loading="lazy"/);
});

test('missing source articles fail the build instead of silently producing an incomplete book', () => {
  assert.throws(() => buildBook('- [missing](../posts/missing/)', [], { url: 'https://kangaroogao.com', author: '作者' }), /找不到/);
});

test('right aligned signatures and paired image widths remain authored layout', () => {
  const html = bookHtml('<div style="text-align: right;">2024.1.20<br>于岳阳回广州途中</div><div style="text-align:center;font-size:0"><img src="a.png" style="width:49%;display:inline-block"><img src="b.png" style="width:49%"></div>', 'https://kangaroogao.com/posts/a/', 'a', 'https://kangaroogao.com');
  assert.match(html, /style="text-align:right">2024.1.20<br>于岳阳回广州途中/);
  assert.equal((html.match(/width:49%/g) || []).length, 2);
});

test('APlayer music becomes a local native audio control without executing player scripts', () => {
  const html = bookHtml('<div id="player" class="aplayer"></div><script>new APlayer({element:document.getElementById("player"),music:{title:"回家",author:"Kenny G",url:"/music/home.mp3"}})</script>', 'https://kangaroogao.com/posts/a/', 'a', 'https://kangaroogao.com');
  assert.match(html, /<audio controls="" preload="none" src="\/music\/home.mp3"/);
  assert.match(html, /回家 · Kenny G/);
  assert.doesNotMatch(html, /<script/);
});

test('article edits update the book title, text and navigable subheadings without editing book files', () => {
  const config = { url: 'https://kangaroogao.com', author: '作者' };
  const original = { abbrlink: 'a', title: '旧题目', permalink: 'https://kangaroogao.com/posts/a/', content: '<h2 id="old">原小节</h2><p>原文</p>' };
  const before = buildBook('- [索引题目](../posts/a/)', [original], config);
  const after = buildBook('- [索引题目](../posts/a/)', [{ ...original, title: '新题目', content: '<h2 id="new">新小节</h2><p>更新正文</p>' }], config);
  assert.equal(after.chapters[0].title, '新题目');
  assert.match(after.chapters[0].html, /更新正文/);
  assert.deepEqual(after.chapters[0].headings, [{ id: 'chapter-a--new', level: 2, title: '新小节' }]);
  assert.notDeepEqual(before, after);
  assert.deepEqual(bookHeadings('<h3 id="x">行走<strong>小节</strong></h3>'), [{ id: 'x', level: 3, title: '行走小节' }]);
});

test('book formulas render during the build and leave code samples and escaped dollars intact', () => {
  const html = bookHtml(String.raw`<p>$300^\circ C$，$\Omega$，\(x^2\)</p><p>$$\frac{a}{b}$$</p><code>$300^\circ C$</code><p>\$5 与 \$10</p>`, 'https://kangaroogao.com/posts/a/', 'a', 'https://kangaroogao.com');
  assert.equal((html.match(/class="katex"/g) || []).length, 4);
  assert.match(html, /class="katex-display"/);
  assert.match(html, /<math[\s>]/);
  assert.match(html, /<code>\$300\^\\circ C\$<\/code>/);
  assert.ok(html.includes(String.raw`\$5 与 \$10`));
  assert.doesNotMatch(html, /katex-error/);
});
