'use strict';

const { parseFragment, serialize } = require('parse5');
const { countWords } = require('./word-stats.cjs');
const { escapeHTML } = require('hexo-util');
const katex = require('katex');

function renderBookMath(parent) {
  // Render only prose text, after cleaning theme markup, so KaTeX keeps its styles.
  if (['code', 'pre', 'math', 'annotation', 'script', 'style'].includes(parent.tagName)) return;
  parent.childNodes = (parent.childNodes || []).flatMap(node => {
    if (node.nodeName !== '#text') { renderBookMath(node); return [node]; }
    const output = []; let offset = 0;
    const pattern = /(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$|(?<!\\)\$([^$\n]+?)(?<!\\)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
    for (const match of node.value.matchAll(pattern)) {
      if (match.index > offset) output.push({ nodeName: '#text', value: node.value.slice(offset, match.index), parentNode: parent });
      try {
        const rendered = parseFragment(katex.renderToString(match[1] ?? match[2] ?? match[3] ?? match[4], { displayMode: match[1] !== undefined || match[4] !== undefined, throwOnError: true, trust: false })).childNodes;
        for (const element of rendered) { element.parentNode = parent; output.push(element); }
      } catch { output.push({ nodeName: '#text', value: match[0], parentNode: parent }); }
      offset = match.index + match[0].length;
    }
    if (!offset) return [node];
    if (offset < node.value.length) output.push({ nodeName: '#text', value: node.value.slice(offset), parentNode: parent });
    return output;
  });
}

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
  const players = new Map();
  for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const playerId = script[1].match(/getElementById\(["']([^"']+)["']\)/)?.[1];
    const music = script[1].match(/music\s*:\s*\{([\s\S]*?)\}/)?.[1];
    if (!playerId || !music) continue;
    const fields = {};
    for (const field of ['title', 'author', 'url']) {
      const literal = music.match(new RegExp('\\b' + field + '\\s*:\\s*("(?:\\\\.|[^"\\\\])*")'))?.[1];
      if (literal) { try { fields[field] = JSON.parse(literal); } catch { /* Ignore malformed player metadata. */ } }
    }
    if (fields.url) players.set(playerId, fields);
  }
  const fragment = parseFragment(html);
  const site = new URL(siteUrl);
  const prefix = `chapter-${id}--`;
  function visit(parent) {
    parent.childNodes = (parent.childNodes || []).filter(node => !['script', 'style', 'link'].includes(node.tagName));
    parent.childNodes = parent.childNodes.map(node => {
      const player = players.get(node.attrs?.find(attr => attr.name === 'id')?.value);
      if (!player) return node;
      const label = [player.title, player.author].filter(Boolean).join(' · ');
      const replacement = parseFragment(`<div data-book-audio=""><span data-audio-label="">${escapeHTML(label)}</span><audio controls preload="none" src="${escapeHTML(player.url)}" aria-label="${escapeHTML(label)}"></audio></div>`).childNodes[0];
      replacement.parentNode = parent;
      return replacement;
    });
    for (const node of parent.childNodes) {
      if (node.attrs) {
        const style = node.attrs.find(attr => attr.name === 'style')?.value || '';
        const alignment = style.match(/(?:^|;)\s*text-align\s*:\s*(left|right|center)\s*(?:;|$)/i)?.[1];
        const width = style.match(/(?:^|;)\s*width\s*:\s*(\d+(?:\.\d+)?%)\s*(?:;|$)/i)?.[1];
        node.attrs = node.attrs.filter(attr => !/^on/i.test(attr.name) && !['style', 'class', 'srcset'].includes(attr.name));
        const retained = [];
        if (alignment) retained.push(`text-align:${alignment.toLowerCase()}`);
        if (width && node.tagName === 'img') retained.push(`width:${width}`);
        if (retained.length) node.attrs.push({ name: 'style', value: retained.join(';') });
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
  renderBookMath(fragment);
  return serialize(fragment);
}

function bookHeadings(html) {
  const headings = [];
  const text = node => node.nodeName === '#text' ? node.value : (node.childNodes || []).map(text).join('');
  function visit(node) {
    if (/^h[1-6]$/.test(node.tagName || '')) {
      const id = node.attrs.find(attr => attr.name === 'id')?.value;
      if (id) headings.push({ id, level: Number(node.tagName[1]), title: text(node).trim() });
    }
    for (const child of node.childNodes || []) visit(child);
  }
  visit(parseFragment(html));
  return headings;
}

function buildBook(markdown, posts, config) {
  const byId = new Map(posts.map(post => [String(post.abbrlink), post]));
  const chapters = journeyOrder(markdown).map((entry, index) => {
    const post = byId.get(entry.id);
    if (!post || !post.content) throw new Error(`书籍找不到已渲染文章：${entry.title} (${entry.id})`);
    const html = bookHtml(post.content, post.permalink, entry.id, config.url);
    return {
      ...entry, title: post.title || entry.title, number: index + 1,
      url: new URL(post.permalink).pathname,
      words: countWords(post.content),
      html, headings: bookHeadings(html),
    };
  });
  return {
    title: '行旅', author: config.author, defaultCover: 'platform',
    format: { sheet: [880, 1230], fold: 32, untrimmed: [153.75, 220], width: 148, height: 210 },
    chapters, words: chapters.reduce((sum, chapter) => sum + chapter.words, 0),
    groups: [...new Set(chapters.map(chapter => chapter.group))],
  };
}

module.exports = { journeyOrder, bookHtml, bookHeadings, buildBook };
