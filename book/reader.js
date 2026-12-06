(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const { pageElement, paginateChapter, nextFrame } = window.BookPaginator;
  const storageKey = 'journey-book-v1';
  let data;
  let pages = [];
  let chapterStarts = new Map();
  let flip;
  let rendering = false;
  let renderAgain = false;
  let layoutKey = '';
  let size = 17;
  let lastPosition = { special: 'cover' };
  let saved = {};
  let coverId = 'route';
  try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch { /* Private browsing may disable storage. */ }
  try { coverId = localStorage.getItem('journey-book-cover-v1') || 'route'; } catch { /* Use the original cover. */ }
  if ([15, 17, 19].includes(saved.size)) size = saved.size;
  if (saved.position) lastPosition = saved.position;

  const escape = text => String(text).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const mark = (className = '') => `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true"><use href="./assets/kangaroo.svg#kangaroo"/></svg>`;
  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify({ size, theme: document.body.dataset.theme || 'paper', position: lastPosition })); } catch { /* Reading still works without storage. */ }
  }
  function readHash() {
    const hash = new URLSearchParams(location.hash.slice(1));
    const id = hash.get('chapter');
    if (data?.chapters.some(chapter => chapter.id === id)) return { id, block: Math.max(0, Number(hash.get('block')) || 0), offset: Math.max(0, Number(hash.get('offset')) || 0) };
    if (hash.get('special')) return { special: hash.get('special') };
    return null;
  }
  function findPosition(position) {
    if (position?.special) return Math.max(0, pages.findIndex(page => page.bookLocation.special === position.special));
    let found = chapterStarts.get(position?.id) ?? 0;
    for (let index = found; index < pages.length; index++) {
      const loc = pages[index].bookLocation;
      if (loc.id !== position?.id) break;
      if (loc.block < position.block || (loc.block === position.block && loc.offset <= position.offset)) found = index;
      else break;
    }
    return found;
  }
  function jump(index) {
    if (!flip || rendering) return;
    flip.turnToPage(Math.max(0, Math.min(pages.length - 1, index)));
    update();
  }
  function theme(value) {
    document.body.dataset.theme = ['paper', 'white', 'night'].includes(value) ? value : 'paper';
    document.querySelectorAll('[data-theme]').forEach(button => {
      if (button.tagName === 'BUTTON') button.setAttribute('aria-pressed', String(button.dataset.theme === document.body.dataset.theme));
    });
    save();
  }
  function dimensions() {
    const mobile = innerWidth < 760;
    const height = Math.max(490, innerHeight - (mobile ? 277 : 316));
    const width = Math.floor(Math.min(440, mobile ? innerWidth - 32 : (innerWidth - 120) / 2, height * 140 / 203));
    return { width, height: Math.round(width * 203 / 140), portrait: mobile };
  }
  function specialPage(name, className, html) {
    const page = pageElement(null, { special: name }, className);
    page.querySelector('.page-body').innerHTML = html;
    return page;
  }
  function frontMatter() {
    const selectedCover = data.covers.find(item => item.id === coverId);
    const cover = pageElement(null, { special: 'cover' }, 'cover-page');
    cover.dataset.density = 'hard';
    cover.innerHTML = `<div class="cover-spine"><span class="spine-title">行旅</span>${mark('spine-mark')}</div><div class="cover-content"><div class="cover-series">A JOURNAL OF PLACES &amp; TIME</div><h1 class="cover-title">行旅</h1><p class="cover-subtitle">游记与行走记录</p><p class="cover-author">${escape(data.author)} 著</p><div class="cover-art" role="img" aria-label="山川等高线与行走路线"></div><div class="cover-imprint"><span>ON THE ROAD<br>2020 — 2026</span>${mark('cover-seal')}</div></div>`;
    if (selectedCover) {
      const art = cover.querySelector('.cover-art');
      art.style.backgroundImage = `url('./covers/images/${selectedCover.file}')`;
      art.style.margin = 'auto 0 6%';
      art.style.mixBlendMode = 'multiply';
      art.style.opacity = '1';
      art.setAttribute('aria-label', `麦绥莱勒木刻：${selectedCover.label}`);
    }
    const title = specialPage('title', 'title-page', `<h1>行旅</h1><p>游记与行走记录</p><span class="title-rule"></span><p class="title-author">${escape(data.author)} 著</p>`);
    const note = specialPage('note', 'edition-note', `<span class="chapter-kicker">ABOUT THIS EDITION</span><h2>读这本书</h2><p>本书依游记索引的分组与顺序收录 ${data.chapters.length} 篇文章，保留文字、图片、行程表和注释。</p><p>目录可直达篇章，配图可放大。翻动页角、左右滑动，或按方向键继续阅读，进度自动保存在当前浏览器。</p><div class="colophon">${escape(data.title)} · ${escape(data.subtitle)}<br>${escape(data.author)} 著<br>32 开比例 · 140 × 203 mm<br>正文：Noto Serif SC<br>内容随博客更新，页码随屏幕与字号调整。</div>`);
    if (selectedCover) note.querySelector('.colophon').insertAdjacentHTML('beforeend', '<br>封面木刻：Frans Masereel<br>《Das Gemeinsame》插图，Project Gutenberg 数字版。');
    return [cover, title, note];
  }
  function makeToc(chapters) {
    const result = [];
    const mount = $('measure');
    let page;
    let body;
    let group;
    function newPage() {
      page = specialPage('toc-' + result.length, 'printed-toc', `<h2>目录${result.length ? ' · 续' : ''}</h2>`);
      result.push(page);
      mount.replaceChildren(page);
      body = page.querySelector('.page-body');
      group = null;
    }
    newPage();
    for (const chapter of chapters) {
      let label;
      if (group !== chapter.group) {
        label = document.createElement('div');
        label.className = 'toc-group';
        label.textContent = chapter.group;
        body.append(label);
      }
      const link = document.createElement('a');
      link.href = '#chapter=' + chapter.id;
      link.dataset.chapter = chapter.id;
      link.innerHTML = `<span>${escape(chapter.title)}</span><span data-toc-page="${chapter.id}">000</span>`;
      body.append(link);
      if (body.scrollHeight > body.clientHeight + 1) {
        link.remove();
        label?.remove();
        newPage();
        label = document.createElement('div');
        label.className = 'toc-group';
        label.textContent = chapter.group;
        body.append(label, link);
      }
      group = chapter.group;
    }
    return result;
  }
  function buildContents(query = '') {
    const nav = $('chapter-list');
    nav.replaceChildren();
    const cover = document.createElement('button');
    cover.type = 'button';
    cover.className = 'contents-entry';
    cover.innerHTML = '<span>—</span><span>封面</span><span>1</span>';
    cover.onclick = () => { jump(0); $('contents').close(); };
    nav.append(cover);
    let group;
    let section;
    let matched = 0;
    for (const chapter of data.chapters) {
      if (!chapter.title.toLowerCase().includes(query.trim().toLowerCase())) continue;
      matched++;
      if (group !== chapter.group) {
        section = document.createElement('section');
        section.className = 'contents-group';
        const heading = document.createElement('h3');
        heading.textContent = chapter.group;
        section.append(heading);
        nav.append(section);
        group = chapter.group;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'contents-entry';
      button.dataset.chapter = chapter.id;
      button.innerHTML = `<span>${String(chapter.number).padStart(2, '0')}</span><span>${escape(chapter.title)}</span><span>${chapterStarts.get(chapter.id) + 1}</span>`;
      button.onclick = () => { jump(chapterStarts.get(chapter.id)); $('contents').close(); };
      section.append(button);
    }
    if (!matched) {
      const message = document.createElement('p');
      message.className = 'contents-note';
      message.textContent = '没有找到这个篇名。';
      nav.append(message);
    }
  }
  function update() {
    if (!flip || !pages.length) return;
    const index = flip.getCurrentPageIndex();
    const portrait = flip.getOrientation() === 'portrait';
    $('book-stage').classList.toggle('is-cover', index === 0);
    $('book-stage').classList.toggle('is-portrait', portrait);
    const left = pages[index];
    const right = !portrait && index > 0 ? pages[index + 1] : null;
    const current = right?.bookLocation.id && right.bookLocation.id !== left.bookLocation.id ? right : left;
    lastPosition = current.bookLocation;
    const chapter = data.chapters.find(item => item.id === lastPosition.id);
    $('chapter-caption').textContent = chapter ? `${chapter.group} / ${chapter.title}` : lastPosition.special?.startsWith('toc') ? '目录' : '一本关于行走的书';
    $('page-input').value = String(index + 1);
    $('page-count').textContent = String(pages.length);
    $('page-input').max = String(pages.length);
    $('book-progress').max = String(pages.length - 1);
    $('book-progress').value = String(index);
    $('reading-percent').textContent = Math.round(index / (pages.length - 1) * 100) + '%';
    $('previous-page').disabled = index === 0;
    $('next-page').disabled = index >= pages.length - (portrait ? 1 : 2);
    $('reader-status').textContent = `第 ${index + 1} 页，共 ${pages.length} 页${chapter ? '，' + chapter.title : ''}`;
    for (const page of pages) {
      const pageIndex = Number(page.dataset.pageIndex);
      const visible = pageIndex === index || (!portrait && index > 0 && pageIndex === index + 1);
      page.inert = !visible;
      page.setAttribute('aria-hidden', String(!visible));
    }
    for (const entry of $('chapter-list').querySelectorAll('[data-chapter]')) entry.setAttribute('aria-current', String(entry.dataset.chapter === lastPosition.id));
    // Chapter/block coordinates survive repagination and work as shareable URLs.
    const hash = lastPosition.id
      ? new URLSearchParams({ chapter: lastPosition.id, block: lastPosition.block, offset: lastPosition.offset })
      : new URLSearchParams({ special: lastPosition.special || 'cover' });
    history.replaceState(null, '', '#' + hash);
    save();
  }
  async function render(position = lastPosition) {
    if (rendering) { renderAgain = true; return; }
    const dim = dimensions();
    const key = `${dim.width}/${dim.height}/${size}`;
    if (key === layoutKey && flip) return;
    rendering = true;
    $('loading').hidden = false;
    $('book-stage').classList.remove('ready');
    $('book-stage').setAttribute('aria-busy', 'true');
    $('reader-bottom').hidden = true;
    if (flip) {
      flip.destroy();
      const book = document.createElement('div');
      book.id = 'book';
      book.setAttribute('aria-label', '书页');
      $('book-stage').append(book);
      flip = null;
    }
    const root = document.documentElement;
    root.style.setProperty('--page-width', dim.width + 'px');
    root.style.setProperty('--page-height', dim.height + 'px');
    root.style.setProperty('--page-pad', Math.round(dim.width * .093) + 'px');
    root.style.setProperty('--body-size', size + 'px');
    await nextFrame();
    const front = frontMatter();
    const toc = makeToc(data.chapters);
    pages = [...front, ...toc];
    chapterStarts = new Map();
    for (const chapter of data.chapters) {
      $('loading-message').textContent = `正在排版 ${String(chapter.number).padStart(2, '0')} / ${data.chapters.length} · ${chapter.title}`;
      chapterStarts.set(chapter.id, pages.length);
      const result = await paginateChapter(chapter, $('measure'));
      pages.push(...result.pages);
      await nextFrame();
    }
    // An even number of leaves lets the back cover finish the final spread.
    if (pages.length % 2 === 0) pages.push(specialPage('blank', '', ''));
    const end = specialPage('end', 'end-page', `<h2>行旅未完</h2><p>路还在继续，文字也在继续。</p><img src="./assets/kangaroo.svg" alt="袋鼠标识"><p>${escape(data.author)}</p>`);
    end.dataset.density = 'hard';
    pages.push(end);
    for (let index = 0; index < pages.length; index++) {
      const page = pages[index];
      page.dataset.pageIndex = String(index);
      page.setAttribute('aria-label', `第 ${index + 1} 页`);
      const number = page.querySelector('.page-number');
      if (number) number.textContent = String(index + 1);
      page.querySelectorAll('[data-toc-page]').forEach(span => { span.textContent = String(chapterStarts.get(span.dataset.tocPage) + 1); });
    }
    $('measure').replaceChildren();
    $('book').replaceChildren(...pages);
    $('book').style.width = dim.width * (dim.portrait ? 1 : 2) + 'px';
    $('book').style.height = dim.height + 'px';
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    flip = new St.PageFlip($('book'), {
      width: dim.width, height: dim.height, size: 'fixed',
      showCover: true, usePortrait: true, autoSize: false,
      maxShadowOpacity: .18, flippingTime: reduceMotion ? 1 : 650,
      mobileScrollSupport: false, swipeDistance: 35, showPageCorners: !reduceMotion,
      disableFlipByClick: true, clickEventForward: true,
    });
    flip.on('flip', update);
    flip.on('changeOrientation', update);
    flip.loadFromHTML(pages);
    rendering = false;
    layoutKey = key;
    jump(findPosition(position));
    buildContents($('chapter-search').value);
    update();
    $('loading').hidden = true;
    $('reader-bottom').hidden = false;
    $('book-stage').classList.add('ready');
    $('book-stage').setAttribute('aria-busy', 'false');
    document.querySelectorAll('[data-size]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.size) === size)));
    window.journeyBook = { data, pages, flip, chapterStarts, findPosition };
    document.body.dataset.layout = key;
    if (renderAgain) { renderAgain = false; await render(); }
  }
  function preparePrint() {
    if ($('print-edition').children.length || !data) return;
    const cover = document.createElement('div');
    cover.className = 'print-cover';
    cover.innerHTML = `<h1>行旅</h1><p>游记与行走记录</p><p>${escape(data.author)} 著</p>${mark('spine-mark')}<div class="cover-art"></div>`;
    const selectedCover = data.covers.find(item => item.id === coverId);
    if (selectedCover) {
      cover.querySelector('.cover-art').style.backgroundImage = `url('./covers/images/${selectedCover.file}')`;
      cover.querySelector('.cover-art').style.mixBlendMode = 'multiply';
      cover.insertAdjacentHTML('beforeend', '<small class="print-art-credit">封面木刻：Frans Masereel ·《Das Gemeinsame》插图<br>图像来源：Project Gutenberg</small>');
    }
    $('print-edition').append(cover);
    const contents = document.createElement('section');
    contents.innerHTML = '<h1>目录</h1>' + data.chapters.map(chapter => `<p>${escape(chapter.group)} / ${escape(chapter.title)}</p>`).join('');
    $('print-edition').append(contents);
    for (const chapter of data.chapters) {
      const section = document.createElement('section');
      section.innerHTML = `<h1>${escape(chapter.title)}</h1>` + chapter.html;
      section.querySelectorAll('details').forEach(details => { details.open = true; });
      for (const list of section.querySelectorAll('ol')) {
        if ([...list.children].some(item => item.id.includes('--fn:'))) list.classList.add('footnote-list');
      }
      section.querySelectorAll('[id]').forEach(element => { element.id = 'print-' + element.id; });
      section.querySelectorAll('a[href^="#"]').forEach(link => { link.setAttribute('href', '#print-' + link.getAttribute('href').slice(1)); });
      $('print-edition').append(section);
    }
  }
  $('open-contents').onclick = () => { $('settings').hidden = true; $('open-settings').setAttribute('aria-expanded', 'false'); $('contents').showModal(); };
  $('close-contents').onclick = () => $('contents').close();
  $('contents').addEventListener('click', event => { if (event.target === $('contents') && event.clientX > $('contents').getBoundingClientRect().right) $('contents').close(); });
  $('chapter-search').oninput = event => buildContents(event.target.value);
  $('open-settings').onclick = () => { $('settings').hidden = !$('settings').hidden; $('open-settings').setAttribute('aria-expanded', String(!$('settings').hidden)); };
  document.addEventListener('click', event => {
    if (!event.target.closest('#settings,#open-settings')) { $('settings').hidden = true; $('open-settings').setAttribute('aria-expanded', 'false'); }
  });
  for (const button of document.querySelectorAll('[data-size]')) button.onclick = () => { size = Number(button.dataset.size); save(); render().catch(showError); };
  for (const button of document.querySelectorAll('button[data-theme]')) button.onclick = () => theme(button.dataset.theme);
  $('previous-page').onclick = () => { if (!rendering) flip?.flipPrev(); };
  $('next-page').onclick = () => { if (!rendering) flip?.flipNext(); };
  $('page-form').onsubmit = event => { event.preventDefault(); jump(Number($('page-input').value) - 1); $('page-input').blur(); };
  $('book-progress').oninput = event => jump(Number(event.target.value));
  $('fullscreen').onclick = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { $('reader-status').textContent = '当前浏览器不支持全屏阅读。'; }
  };
  $('close-image').onclick = () => { $('image-dialog').close(); $('large-image').removeAttribute('src'); };
  $('book-stage').addEventListener('click', event => {
    const image = event.target.closest('.page-body img');
    if (image) {
      $('large-image').src = image.src;
      $('large-image').alt = image.alt;
      $('image-caption').textContent = image.alt;
      $('image-original').href = image.src;
      $('image-dialog').showModal();
      return;
    }
    const anchor = event.target.closest('a');
    if (!anchor) return;
    if (anchor.dataset.chapter) { event.preventDefault(); jump(chapterStarts.get(anchor.dataset.chapter)); return; }
    const url = new URL(anchor.href);
    const id = url.pathname.match(/^\/posts\/([^/]+)\//)?.[1];
    const target = anchor.getAttribute('href').startsWith('#chapter-') ? decodeURIComponent(url.hash.slice(1))
      : id && url.hash ? `chapter-${id}--${decodeURIComponent(url.hash.slice(1))}` : null;
    if (target) {
      const index = pages.findIndex(page => page.querySelector('#' + CSS.escape(target)));
      if (index >= 0) { event.preventDefault(); jump(index); return; }
    }
    if (id && chapterStarts.has(id) && !url.hash) { event.preventDefault(); jump(chapterStarts.get(id)); }
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || document.querySelector('dialog[open]') || event.target.closest('input,textarea,select,button,a')) return;
    if (['ArrowRight', 'ArrowLeft', ' ', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (rendering || !flip) return;
      if (event.key === 'Home') jump(0);
      else if (event.key === 'End') jump(pages.length - 1);
      else if (event.key === 'ArrowLeft' || (event.key === ' ' && event.shiftKey)) flip.flipPrev();
      else flip.flipNext();
    }
  });
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => render().catch(showError), 250); });
  window.addEventListener('hashchange', () => { const position = readHash(); if (position && flip) jump(findPosition(position)); });
  window.addEventListener('beforeprint', preparePrint);
  $('print-book').onclick = () => { preparePrint(); window.print(); };
  function showError(error) {
    rendering = false;
    console.error(error);
    $('loading').hidden = false;
    $('loading').classList.add('error');
    $('loading-message').innerHTML = '书页暂时未能打开。请刷新重试，或前往<a href="/journey/">游记索引</a>阅读原文。';
  }
  async function start() {
    const response = await fetch(document.body.dataset.content);
    if (!response.ok) throw new Error('Book content request failed: ' + response.status);
    data = await response.json();
    lastPosition = readHash() || lastPosition;
    theme(saved.theme || 'paper');
    await document.fonts.load('17px "Journey Serif"');
    await document.fonts.ready;
    await render(lastPosition);
  }
  start().catch(showError);
})();
