'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { escapeHTML } = require('hexo-util');
const { buildBook } = require('../lib/book.cjs');
const { sizeBookImages } = require('../lib/book-images.cjs');
const { prerenderBook } = require('../lib/book-layout.cjs');

hexo.extend.generator.register('journey-book', async function (locals) {
  const root = path.join(this.base_dir, 'book');
  const data = buildBook(fs.readFileSync(path.join(this.source_dir, 'journey/index.md'), 'utf8'), locals.posts.toArray(), this.config);
  data.covers = JSON.parse(fs.readFileSync(path.join(root, 'covers/catalog.json'), 'utf8'));
  const imageSizes = await sizeBookImages(data, this.base_dir, this.config.url);
  const json = JSON.stringify(data);
  const hash = value => createHash('sha256').update(value).digest('hex').slice(0, 12);
  const version = hash(Buffer.concat([Buffer.from(json), ...['reader.css', 'cover.css', 'reader.js', 'paginate.js', 'fonts/journey-serif.woff2', 'fonts/journey-kai.woff2'].map(name => fs.readFileSync(path.join(root, name)))]));
  const routes = [
    { path: 'book/content.json', data: json },
    { path: `book/content.${version}.json`, data: json },
    { path: 'book/manifest.json', data: JSON.stringify({ version, content: `./content.${version}.json`, layouts: { desktop: `./layouts/${version}-desktop.json`, mobile: `./layouts/${version}-mobile.json` } }) },
  ];
  let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
    .replaceAll('{{AUTHOR}}', escapeHTML(data.author))
    .replaceAll('{{COUNT}}', String(data.chapters.length))
    .replaceAll('{{WORDS}}', (data.words / 10000).toFixed(1))
    .replaceAll('{{CONTENT_VERSION}}', version)
    .replaceAll('{{CANONICAL}}', escapeHTML(new URL('/book/', this.config.url).href));
  function publish(directory, prefix = '') {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) publish(filename, relative + '/');
      else if (relative !== 'index.html') {
        let buffer = fs.readFileSync(filename);
        if (relative.endsWith('.css')) buffer = Buffer.from(buffer.toString('utf8').replace(/url\((['"]?)(\.\/fonts\/[^)'"?]+)\1\)/g, (match, quote, url) => {
          const font = path.resolve(path.dirname(filename), url);
          return fs.existsSync(font) ? `url(${quote}${url}?v=${hash(fs.readFileSync(font))}${quote})` : match;
        }));
        routes.push({ path: 'book/' + relative, data: buffer });
        if (/\.(css|js|woff2)$/.test(relative)) html = html.replaceAll(`./${relative}"`, `./${relative}?v=${hash(buffer)}"`);
      }
    }
  }
  publish(root);
  const mathRoot = path.join(path.dirname(require.resolve('katex')), '..');
  routes.push({ path: 'book/vendor/katex/katex.min.css', data: fs.readFileSync(path.join(mathRoot, 'dist/katex.min.css')) });
  routes.push({ path: 'book/vendor/katex/LICENSE', data: fs.readFileSync(path.join(mathRoot, 'LICENSE')) });
  for (const name of fs.readdirSync(path.join(mathRoot, 'dist/fonts')).filter(name => name.endsWith('.woff2'))) {
    routes.push({ path: 'book/vendor/katex/fonts/' + name, data: fs.readFileSync(path.join(mathRoot, 'dist/fonts', name)) });
  }
  routes.push({ path: 'book/index.html', data: html });
  routes.push(...await prerenderBook(this.base_dir, routes, version));
  this.log.info(`[行旅] 已预排桌面、手机版；配图尺寸 ${imageSizes.measured}/${imageSizes.total}`);
  this.log.info(`[行旅] ${data.chapters.length} 篇 / ${data.words} 字 → /book/`);
  return routes;
});
