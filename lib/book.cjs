'use strict';

const { parseFragment, serialize } = require('parse5');
const { countWords } = require('./word-stats.cjs');

function journeyOrder(markdown) {
  const entries = [];
  const seen = new Set();
  let group = '卷首';
  for (const line of markdown.split(/\r?\n/)) {
    const section = line.match(/^-\s+([^\[（(]+)(?:[（(].*)?$/);
    if (section) group = section[1].trim();
    const link = line.match(/^\s*-\s+\[([^\]]+)\]\(\.\.\/posts\/([^/]+)\/\)/);
    if (!link) continue;
    const [, title, id] = link;
    if (seen.has(id)) throw new Error(`书籍目录中出现重复文章：${id}`);
    seen.add(id);
    entries.push({ id, title, group });
  }
  if (!entries.length) throw new Error('书籍目录为空，请检查 source/journey/index.md');
  return entries;
}

// Keep the rendered article semantics; remove theme dependencies and resolve URLs
// against the original post, since /book/ has a different directory depth.
function bookHtml(html, permalink, id, siteUrl) {
  const fragment = parseFragment(html);
  const site = new URL(siteUrl);
  const prefix = `chapter-${id}--`;
  function visit(parent) {
    parent.childNodes = (parent.childNodes || []).filter(node => !['script', 'style', 'link'].includes(node.tagName));
    for (const node of parent.childNodes) {
      if (node.attrs) {
        node.attrs = node.attrs.filter(attr => !/^on/i.test(attr.name) && !['style', 'class', 'srcset'].includes(attr.name));
        for (const attr of node.attrs) {
          if (attr.name === 'id') attr.value = prefix + attr.value;
          if (['href', 'src', 'poster'].includes(attr.name)) {
            if (attr.value.startsWith('#')) attr.value = '#' + prefix + attr.value.slice(1);
            else {
              const url = new URL(attr.value, permalink);
              attr.value = url.origin === site.origin ? url.pathname + url.search + url.hash : url.href;
              if (!['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)) attr.value = '#';
            }
          }
        }
        if (node.tagName === 'img') {
          node.attrs.push({ name: 'loading', value: 'lazy' }, { name: 'decoding', value: 'async' });
        }
        if (node.tagName === 'a' && node.attrs.some(attr => attr.name === 'href' && /^https?:/.test(attr.value))) {
          node.attrs.push({ name: 'target', value: '_blank' }, { name: 'rel', value: 'noopener noreferrer' });
        }
      }
      visit(node);
    }
  }
  visit(fragment);
  return serialize(fragment);
}

function buildBook(markdown, posts, config) {
  const byId = new Map(posts.map(post => [String(post.abbrlink), post]));
  const chapters = journeyOrder(markdown).map((entry, index) => {
    const post = byId.get(entry.id);
    if (!post || !post.content) throw new Error(`书籍找不到已渲染文章：${entry.title} (${entry.id})`);
    return {
      ...entry, number: index + 1,
      url: new URL(post.permalink).pathname,
      words: countWords(post.content),
      html: bookHtml(post.content, post.permalink, entry.id, config.url),
    };
  });
  return {
    title: '行旅', subtitle: '游记与行走记录', author: config.author,
    chapters, words: chapters.reduce((sum, chapter) => sum + chapter.words, 0),
    groups: [...new Set(chapters.map(chapter => chapter.group))],
  };
}

module.exports = { journeyOrder, bookHtml, buildBook };
