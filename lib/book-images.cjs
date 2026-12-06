'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { parseFragment, serialize } = require('parse5');
const { imageSize } = require('image-size');
const { createHash } = require('node:crypto');

async function sizeBookImages(book, root, siteUrl) {
  const filename = path.join(root, 'book/assets/image-sizes.json');
  const imageRoot = path.join(root, 'book/images');
  fs.mkdirSync(imageRoot, { recursive: true });
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(filename, 'utf8')); } catch { /* Start a fresh metadata cache. */ }
  const images = [];
  const fragments = book.chapters.map(chapter => {
    const fragment = parseFragment(chapter.html);
    function visit(node) {
      if (node.tagName === 'img') images.push(node);
      for (const child of node.childNodes || []) visit(child);
    }
    visit(fragment); return fragment;
  });
  const urls = [...new Set(images.map(node => node.attrs.find(attr => attr.name === 'src')?.value).filter(Boolean))];
  let cursor = 0;
  async function worker() {
    while (cursor < urls.length) {
      const src = urls[cursor++];
      if (cache[src]?.file && fs.existsSync(path.join(imageRoot, cache[src].file))) continue;
      try {
        const url = new URL(src, siteUrl);
        const local = path.join(root, 'source', decodeURIComponent(url.pathname));
        let buffer;
        if (url.origin === new URL(siteUrl).origin && fs.existsSync(local)) buffer = fs.readFileSync(local);
        else {
          const response = await fetch(url, { signal: AbortSignal.timeout(18000) });
          if (!response.ok) throw new Error(String(response.status));
          buffer = new Uint8Array(await response.arrayBuffer());
        }
        const dimensions = imageSize(buffer);
        if (dimensions.width && dimensions.height) {
          const name = createHash('sha256').update(buffer).digest('hex').slice(0, 16) + '.' + (dimensions.type === 'jpg' ? 'jpg' : dimensions.type);
          fs.writeFileSync(path.join(imageRoot, name), buffer);
          cache[src] = { width: dimensions.width, height: dimensions.height, file: name };
        }
      } catch { /* Preserve a stable image frame if its host is temporarily unavailable. */ }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  for (const node of images) {
    const src = node.attrs.find(attr => attr.name === 'src')?.value;
    const dimensions = cache[src] || { width: 1600, height: 1000 };
    if (dimensions.file) {
      node.attrs.push({ name: 'data-original-src', value: src });
      node.attrs.find(attr => attr.name === 'src').value = '/book/images/' + dimensions.file;
    }
    node.attrs = node.attrs.filter(attr => !['width', 'height'].includes(attr.name));
    node.attrs.push({ name: 'width', value: String(dimensions.width) }, { name: 'height', value: String(dimensions.height) });
  }
  book.chapters.forEach((chapter, index) => { chapter.html = serialize(fragments[index]); });
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, JSON.stringify(cache, null, 2));
  return { total: urls.length, measured: urls.filter(url => cache[url]).length };
}
module.exports = { sizeBookImages };
