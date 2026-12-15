(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const { pageElement, paginateChapter, nextFrame } = window.BookPaginator;
  const storageKey = 'journey-book-v1';
  const coverKey = 'journey-book-cover-v2';
  let data, flip, edition, prepared;
  let printing = false, usedPrepared = false, coverReady = Promise.resolve();
  const query = new URLSearchParams(location.search);
  const prerendering = query.get('prerender') === '1';
  const preparedMemory = new Map();
  let pages = [], chapterStarts = new Map(), anchorPages = new Map();
  let rendering = false, renderAgain = false, checking = false;
  let layoutKey = '', version = '', size = 14.5, coverId = 'platform', firstBodyIndex = 0;
  let lastPosition = { special: 'cover' }, saved = {}, pendingPosition;
  let activeTurn, suppressClickUntil = 0;
  const expanded = new Set();
  try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch { /* Storage is optional. */ }
  try { coverId = localStorage.getItem(coverKey) || 'platform'; } catch { /* Use the selected default. */ }
  if ([13, 14.5, 16].includes(saved.size)) size = saved.size;
  else if ([15, 17, 19].includes(saved.size)) size = ({ 15: 13, 17: 14.5, 19: 16 })[saved.size];
  if (saved.position) lastPosition = saved.position;
  const escape = text => String(text).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const mark = className => `<img class="${className}" src="./assets/kangaroo-left.png" alt="朝左的袋鼠" loading="eager">`;
  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify({ size, theme: document.body.dataset.theme || 'paper', position: lastPosition })); } catch { /* Storage is optional. */ }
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
    flip.turnToPage(Math.max(0, Math.min(pages.length - 1, Number(index) || 0)));
    update();
  }
  function navigate(position) {
    finishTurn();
    if (rendering) { pendingPosition = position; return; }
    jump(position.anchor ? anchorPages.get(position.anchor) : findPosition(position));
  }
  function theme(value) {
    document.body.dataset.theme = ['paper', 'white', 'night'].includes(value) ? value : 'paper';
    document.querySelectorAll('button[data-theme]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.theme === document.body.dataset.theme)));
    save();
  }
  function dimensions() {
    const style = getComputedStyle($('reader-main'));
    const availableWidth = $('reader-main').clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const portrait = availableWidth < 760;
    const availableHeight = Math.max(180, (window.visualViewport?.height || innerHeight) - $('reading-controls').closest('header').offsetHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - 48);
    const profile = (prerendering && query.get('profile')) || (innerWidth < 760 ? 'mobile' : 'desktop');
    const canonicalWidth = profile === 'mobile' ? 360 : 600;
    const canonicalHeight = Math.round(canonicalWidth * data.format.height / data.format.width);
    const width = Math.floor(Math.min(canonicalWidth, availableWidth / (portrait ? 1 : 2), availableHeight * data.format.width / data.format.height));
    return { width, height: Math.round(width * data.format.height / data.format.width), portrait, profile, canonicalWidth, canonicalHeight };
  }
  function specialPage(name, className, html) {
    const page = pageElement(null, { special: name }, className);
    page.querySelector('.page-body').innerHTML = html;
    return page;
  }
  function selectedCover() { return data.covers.find(item => item.id === coverId); }
  function roman(number) {
    let result = '';
    for (const [value, symbol] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']]) {
      while (number >= value) { result += symbol; number -= value; }
    }
    return result;
  }
  function folio(index) {
    const location = pages[index].bookLocation;
    if (location.id) return String(index - firstBodyIndex + 1);
    if (location.special?.startsWith('toc-')) return roman(Number(location.special.slice(4)) + 1);
    return '';
  }
  function applyArt(art) {
    const selected = selectedCover();
    if (selected) {
      art.style.backgroundImage = `url('./covers/images/${selected.file}')`;
      art.setAttribute('aria-label', `麦绥莱勒木刻：${selected.label}`);
      const preload = new Image(); preload.src = `./covers/images/${selected.file}`; coverReady = preload.decode().catch(() => {});
    } else {
      art.classList.add('is-route');
      art.setAttribute('aria-label', '山川等高线与行走路线');
    }
  }
  function coverNoteHtml() {
    const selected = selectedCover();
    if (!selected) return '<p class="cover-credit">封面介绍：行走路线</p>';
    const sourceTitle = selected.sourceTitle || 'Das Gemeinsame';
    const work = selected.workTitle ? `木刻《${escape(selected.workTitle)}》` : '木刻插图';
    return `<p class="cover-credit">封面介绍：法朗士·麦绥莱勒 (Frans Masereel) ${work}，选自《${escape(sourceTitle)}》第${selected.page}页</p>`;
  }
  function frontMatter() {
    const cover = pageElement(null, { special: 'cover' }, 'cover-page');
    cover.dataset.density = 'hard';
    const author = [...data.author, '著'].map(character => `<span>${escape(character)}</span>`).join('');
    const spineAuthor = [...data.author].map(character => `<span>${escape(character)}</span>`).join('');
    cover.innerHTML = `<div class="cover-shadow" aria-hidden="true"></div><div class="cover-object"><div class="cover-rear" aria-hidden="true"></div><div class="cover-top" aria-hidden="true"></div><div class="cover-foreedge" aria-hidden="true"></div><div class="cover-spine"><div class="spine-type"><span class="spine-title">行旅</span><span class="spine-author" aria-label="${escape(data.author)}">${spineAuthor}</span></div>${mark('spine-mark')}</div><div class="cover-content"><div class="cover-heading"><h1 class="cover-title">行旅</h1><p class="cover-author" aria-label="${escape(data.author)} 著">${author}</p></div><div class="cover-art" role="img"></div></div></div>`;
    applyArt(cover.querySelector('.cover-art'));
    const information = specialPage('information', 'book-information', `<div class="colophon"><dl class="edition-details"><dt>作者</dt><dd>${escape(data.author)}</dd><dt>开本</dt><dd>${data.format.sheet[0]}mm × ${data.format.sheet[1]}mm 1/${data.format.fold}</dd><dt>印张</dt><dd data-print-sheets></dd><dt>字数</dt><dd>${data.words.toLocaleString('zh-CN')} 字</dd></dl><div class="cover-description">${coverNoteHtml()}</div></div>`);
    return [cover, information];
  }
  async function cachedLayout(key, value) {
    try {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('journey-book-layouts', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('layouts');
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      });
      try {
        return await new Promise((resolve, reject) => {
          const transaction = db.transaction('layouts', value ? 'readwrite' : 'readonly');
          const store = transaction.objectStore('layouts');
          const request = value ? store.put(value, key) : store.get(key);
          request.onsuccess = () => resolve(value || request.result); request.onerror = () => reject(request.error);
        });
      } finally { db.close(); }
    } catch { return null; }
  }
  async function preparedLayout(profile) {
    if (prerendering) return null;
    const key = `${version}/${profile}/${size}`;
    if (preparedMemory.has(key)) return preparedMemory.get(key);
    let pack = await cachedLayout(key);
    if (!pack && size === 14.5 && edition?.layouts?.[profile]) {
      try { const response = await fetch(edition.layouts[profile]); if (response.ok) pack = await response.json(); } catch { /* Fall back to live pagination. */ }
    }
    if (pack) preparedMemory.set(key, pack);
    return pack;
  }
  function makeToc() {
    const result = [];
    let page, body, group;
    function newPage() {
      page = specialPage('toc-' + result.length, 'printed-toc', '<h2>目录</h2>');
      result.push(page);
      $('measure').replaceChildren(page);
      body = page.querySelector('.page-body');
      group = null;
    }
    newPage();
    for (const chapter of data.chapters) {
      let label;
      if (group !== chapter.group) {
        label = document.createElement('div'); label.className = 'toc-group'; label.textContent = chapter.group; body.append(label);
      }
      const link = document.createElement('a');
      link.href = '#chapter=' + chapter.id; link.dataset.chapter = chapter.id;
      link.innerHTML = `<span>${escape(chapter.title)}</span><span data-toc-page="${chapter.id}">00000</span>`;
      body.append(link);
      if (body.scrollHeight > body.clientHeight + 1) {
        link.remove(); label?.remove(); newPage();
        label = document.createElement('div'); label.className = 'toc-group'; label.textContent = chapter.group; body.append(label, link);
      }
      group = chapter.group;
    }
    return result;
  }
  function buildContents(query = $('chapter-search').value) {
    const nav = $('chapter-list'); nav.replaceChildren();
    const cover = document.createElement('button'); cover.type = 'button'; cover.className = 'contents-entry';
    cover.innerHTML = '<span class="chapter-title">封面</span>';
    cover.onclick = () => navigate({ special: 'cover' }); nav.append(cover);
    const search = query.trim().toLowerCase();
    let group, section, matched = 0;
    for (const chapter of data.chapters) {
      const headings = chapter.headings || [];
      const matchesTitle = chapter.title.toLowerCase().includes(search);
      const matchesHeading = headings.some(heading => heading.title.toLowerCase().includes(search));
      if (!matchesTitle && !matchesHeading) continue;
      matched++;
      if (group !== chapter.group) {
        section = document.createElement('section'); section.className = 'contents-group';
        const heading = document.createElement('h3'); heading.textContent = chapter.group; section.append(heading); nav.append(section); group = chapter.group;
      }
      const open = expanded.has(chapter.id) || Boolean(search && matchesHeading);
      const button = document.createElement('button'); button.type = 'button'; button.className = 'contents-entry'; button.dataset.chapter = chapter.id;
      button.innerHTML = `<span class="expand-mark" aria-hidden="true">${headings.length ? '›' : ''}</span><span class="chapter-title">${escape(chapter.title)}</span><span class="chapter-page">${chapterStarts.get(chapter.id) - firstBodyIndex + 1}</span>`;
      button.setAttribute('aria-current', String(lastPosition.id === chapter.id));
      if (headings.length) { button.setAttribute('aria-expanded', String(open)); button.setAttribute('aria-controls', 'subheadings-' + chapter.id); }
      button.onclick = () => {
        if (headings.length) { if (expanded.has(chapter.id)) expanded.delete(chapter.id); else expanded.add(chapter.id); }
        navigate({ id: chapter.id, block: 0, offset: 0 }); buildContents();
      };
      section.append(button);
      if (headings.length) {
        const children = document.createElement('div'); children.className = 'chapter-subheadings'; children.id = 'subheadings-' + chapter.id; children.hidden = !open;
        const minLevel = Math.min(...headings.map(heading => heading.level));
        for (const heading of headings) {
          if (search && !matchesTitle && !heading.title.toLowerCase().includes(search)) continue;
          const child = document.createElement('button'); child.type = 'button'; child.className = 'subheading-entry'; child.textContent = heading.title; child.dataset.anchor = heading.id;
          child.style.setProperty('--heading-depth', Math.min(3, heading.level - minLevel));
          child.onclick = () => navigate({ anchor: heading.id });
          children.append(child);
        }
        section.append(children);
      }
    }
    if (!matched) { const message = document.createElement('p'); message.className = 'contents-note'; message.textContent = '没有找到相关篇名或小标题。'; nav.append(message); }
  }
  function update() {
    if (rendering || !flip || !pages.length) return;
    $('footnote-tooltip').hidden = true;
    const index = flip.getCurrentPageIndex(), portrait = flip.getOrientation() === 'portrait';
    $('book-stage').classList.toggle('is-cover', index === 0); $('book-stage').classList.toggle('is-portrait', portrait);
    $('book-stage').classList.toggle('is-end', index === pages.length - 1);
    const left = pages[index], right = !portrait && index > 0 ? pages[index + 1] : null;
    const current = right?.bookLocation.id && right.bookLocation.id !== left.bookLocation.id ? right : left;
    lastPosition = current.bookLocation;
    const chapter = data.chapters.find(item => item.id === lastPosition.id);
    $('page-input').value = String(index + 1); $('page-count').textContent = String(pages.length); $('page-input').max = String(pages.length);
    $('book-progress').max = String(pages.length - 1); $('book-progress').value = String(index);
    $('reading-percent').textContent = Math.round(index / (pages.length - 1) * 100) + '%';
    $('book-statistics').textContent = `${data.chapters.length} 篇 · ${(data.words / 10000).toFixed(1)} 万字`;
    $('previous-page').disabled = index === 0; $('next-page').disabled = index >= pages.length - (portrait ? 1 : 2);
    $('reader-status').textContent = `第 ${index + 1} 页，共 ${pages.length} 页${chapter ? '，' + chapter.title : ''}`;
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
      const visible = pageIndex === index || (!portrait && index > 0 && pageIndex === index + 1);
      pages[pageIndex].inert = !visible; pages[pageIndex].setAttribute('aria-hidden', String(!visible));
    }
    for (const entry of $('chapter-list').querySelectorAll('[data-chapter]')) entry.setAttribute('aria-current', String(entry.dataset.chapter === lastPosition.id));
    const hash = lastPosition.id ? new URLSearchParams({ chapter: lastPosition.id, block: lastPosition.block, offset: lastPosition.offset }) : new URLSearchParams({ special: lastPosition.special || 'cover' });
    history.replaceState(null, '', '#' + hash); save();
  }
  async function render(position = lastPosition) {
    if (activeTurn) { const target = activeTurn.target; finishTurn(); position = pages[target]?.bookLocation || position; }
    if (rendering) { renderAgain = true; return; }
    const dim = dimensions(), displayKey = `${dim.width}/${dim.height}/${size}`;
    const key = `${dim.profile}/${size}/${version}/${coverId}`;
    const reuse = key === layoutKey && pages.length;
    if (reuse && document.body.dataset.layout === displayKey && flip) return;
    rendering = true;
    $('book-stage').setAttribute('aria-busy', 'true');
    if (!reuse) { $('loading').hidden = false; $('book-stage').classList.remove('ready'); $('reader-bottom').hidden = true; }
    if (flip) { flip.destroy(); const book = document.createElement('div'); book.id = 'book'; book.setAttribute('aria-label', '书页'); $('book-stage').append(book); flip = null; }
    const root = document.documentElement;
    document.body.dataset.profile = dim.profile;
    root.style.setProperty('--page-width', dim.canonicalWidth + 'px'); root.style.setProperty('--page-height', dim.canonicalHeight + 'px');
    root.style.setProperty('--display-page-width', dim.width + 'px'); root.style.setProperty('--display-page-height', dim.height + 'px');
    root.style.setProperty('--render-scale', dim.width / dim.canonicalWidth);
    root.style.setProperty('--page-block-pad', dim.profile === 'mobile' ? '44px' : '62px');
    root.style.setProperty('--page-top-pad', dim.profile === 'mobile' ? '58px' : '82px');
    root.style.setProperty('--page-vertical-space', dim.profile === 'mobile' ? '104px' : '146px');
    root.style.setProperty('--page-pad', Math.round(dim.canonicalWidth * .08) + 'px'); root.style.setProperty('--body-size', (size - (dim.profile === 'mobile' ? 1 : 0)) + 'px');
    if (!reuse) {
      await nextFrame();
      const pack = await preparedLayout(dim.profile);
      usedPrepared = Boolean(pack);
      const metrics = window.BookPaginator.layoutMetrics($('measure'));
      prepared = { profile: dim.profile, size, width: dim.canonicalWidth, height: dim.canonicalHeight, metrics, chapters: [] };
      pages = [...frontMatter(), ...makeToc()]; chapterStarts = new Map(); anchorPages = new Map();
      for (const chapter of data.chapters) {
        $('loading-message').textContent = `正在排版 ${chapter.number} / ${data.chapters.length}`;
        chapterStarts.set(chapter.id, pages.length);
        const cached = pack?.chapters.find(item => item.id === chapter.id);
        let chapterPages;
        if (cached) chapterPages = cached.pages.map(item => {
          const template = document.createElement('template'); template.innerHTML = item.html;
          const page = template.content.firstElementChild; page.bookLocation = item.location; return page;
        });
        if (cached && pack.metrics !== metrics) {
          const valid = chapterPages.every(page => { $('measure').replaceChildren(page); return window.BookPaginator.fitsPage(page.querySelector('.page-body')); });
          if (!valid) chapterPages = null;
        }
        if (!chapterPages) { chapterPages = (await paginateChapter(chapter, $('measure'))).pages; await nextFrame(); }
        prepared.chapters.push({ id: chapter.id, pages: chapterPages.map(page => ({ location: page.bookLocation, html: page.outerHTML })) });
        pages.push(...chapterPages);
      }
      if (!prerendering) { const cacheKey = `${version}/${dim.profile}/${size}`; preparedMemory.set(cacheKey, prepared); void cachedLayout(cacheKey, prepared); }
      if (pages.length % 2 === 0) pages.push(specialPage('blank', '', ''));
      const end = specialPage('end', 'end-page', mark('end-mark')); end.dataset.density = 'hard'; pages.push(end);
      pages[1].querySelector('[data-print-sheets]').textContent = String((pages.length - 2) / data.format.fold);
      firstBodyIndex = chapterStarts.get(data.chapters[0].id);
      for (let index = 0; index < pages.length; index++) {
        const page = pages[index]; page.dataset.pageIndex = String(index); page.setAttribute('aria-label', `第 ${index + 1} 页`);
        const number = page.querySelector('.page-number'); if (number) { number.textContent = folio(index); number.hidden = !number.textContent; }
        page.querySelectorAll('[data-toc-page]').forEach(span => { span.textContent = String(chapterStarts.get(span.dataset.tocPage) - firstBodyIndex + 1); });
        page.querySelectorAll('[id]').forEach(element => { if (!anchorPages.has(element.id)) anchorPages.set(element.id, index); });
      }
    }
    $('measure').replaceChildren();
    const sheets = pages.map(page => { const sheet = document.createElement('div'); sheet.className = 'book-sheet'; sheet.append(page); if (page.dataset.density) sheet.dataset.density = page.dataset.density; return sheet; });
    $('book').replaceChildren(...sheets); $('book').style.width = dim.width * (dim.portrait ? 1 : 2) + 'px'; $('book').style.height = dim.height + 'px';
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    flip = new St.PageFlip($('book'), { width: dim.width, height: dim.height, size: 'fixed', showCover: true, usePortrait: true, autoSize: false, useMouseEvents: false, maxShadowOpacity: .18, flippingTime: reduced ? 1 : 600, mobileScrollSupport: false, swipeDistance: 35, showPageCorners: false, disableFlipByClick: true, clickEventForward: false });
    flip.on('flip', update); flip.on('changeOrientation', update); flip.loadFromHTML(sheets);
    rendering = false; layoutKey = key;
    const destination = pendingPosition || position; pendingPosition = null; navigate(destination); buildContents(); update();
    $('loading').hidden = true; $('reader-bottom').hidden = false; $('book-stage').classList.add('ready'); $('book-stage').setAttribute('aria-busy', 'false');
    document.querySelectorAll('[data-size]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.size) === size)));
    document.body.dataset.layout = displayKey;
    window.journeyBook = { data, pages, flip, chapterStarts, anchorPages, findPosition, version, prepared, prebuilt: usedPrepared };
    if (renderAgain) { renderAgain = false; await render(); }
  }
  function setContentsOpen(open) {
    $('contents').hidden = !open; document.body.classList.toggle('contents-open', open); $('open-contents').setAttribute('aria-expanded', String(open));
    if (data) render().catch(showError);
  }
  function preparePrint() {
    finishTurn();
    if (!pages.length || rendering) return;
    printing = true;
    const output = $('print-edition'); output.replaceChildren();
    const style = getComputedStyle(document.documentElement);
    for (const name of ['--page-width', '--page-height', '--page-pad', '--body-size', '--page-block-pad', '--page-top-pad', '--page-vertical-space']) output.style.setProperty(name, style.getPropertyValue(name));
    output.style.setProperty('--ink', '#302e2a'); output.style.setProperty('--paper', '#f7f3e9'); output.style.setProperty('--muted', '#827c70'); output.style.setProperty('--line', '#ccc6ba'); output.style.setProperty('--accent', '#984937');
    const scale = Math.min((data.format.width * 96 / 25.4) / parseFloat(style.getPropertyValue('--page-width')), (data.format.height * 96 / 25.4) / parseFloat(style.getPropertyValue('--page-height')));
    for (const page of pages) {
      const sheet = document.createElement('div'); sheet.className = 'print-sheet';
      const copy = page.cloneNode(true); copy.inert = false; copy.removeAttribute('aria-hidden'); copy.removeAttribute('style');
      copy.style.zoom = String(scale);
      copy.querySelectorAll('[id]').forEach(element => { element.id = 'print-' + element.id; });
      copy.querySelectorAll('a[data-chapter]').forEach(link => link.setAttribute('href', '#book-chapter-' + link.dataset.chapter));
      copy.querySelectorAll('a[href^="#"]').forEach(link => link.setAttribute('href', '#print-' + link.getAttribute('href').slice(1)));
      copy.querySelectorAll('img').forEach(image => { image.loading = 'eager'; });
      sheet.append(copy); output.append(sheet);
    }
  }
  async function manifest() {
    const response = await fetch('./manifest.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Book manifest unavailable');
    return response.json();
  }
  async function loadContent(url) {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('Book content unavailable: ' + response.status);
    const book = await response.json();
    if (!book.chapters?.length || !book.format) throw new Error('Invalid book content');
    return book;
  }
  async function checkForUpdates() {
    if (checking || rendering || !data || document.visibilityState === 'hidden') return;
    checking = true;
    try {
      const latest = await manifest();
      if (latest.version !== version) {
        const fresh = await loadContent(latest.content);
        const position = lastPosition;
        data = fresh; edition = latest; version = latest.version; $('print-edition').replaceChildren();
        await render(position); $('reader-status').textContent = '书籍内容已更新。';
      }
    } catch { /* A failed background request keeps the current edition readable. */ }
    finally { checking = false; }
  }
  $('open-contents').onclick = () => { $('settings').hidden = true; $('open-settings').setAttribute('aria-expanded', 'false'); setContentsOpen($('contents').hidden); };
  $('close-contents').onclick = () => setContentsOpen(false);
  $('chapter-search').oninput = event => buildContents(event.target.value);
  $('open-settings').onclick = () => { $('settings').hidden = !$('settings').hidden; $('open-settings').setAttribute('aria-expanded', String(!$('settings').hidden)); };
  document.addEventListener('click', event => { if (!event.target.closest('#settings,#open-settings')) { $('settings').hidden = true; $('open-settings').setAttribute('aria-expanded', 'false'); } });
  for (const button of document.querySelectorAll('[data-size]')) button.onclick = () => { size = Number(button.dataset.size); save(); render().catch(showError); };
  for (const button of document.querySelectorAll('button[data-theme]')) button.onclick = () => theme(button.dataset.theme);
  function finishTurn() {
    if (!activeTurn) return;
    const turn = activeTurn; activeTurn = null;
    turn.animation.cancel(); turn.overlay.remove(); delete $('book-stage').dataset.turning;
    jump(turn.target);
  }
  function animateSinglePage(direction) {
    const index = flip.getCurrentPageIndex(), target = index + direction;
    if (target < 0 || target >= pages.length || activeTurn) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !Element.prototype.animate) { jump(target); return; }
    const stage = $('book-stage'), bounds = pages[index].getBoundingClientRect(), parent = stage.getBoundingClientRect();
    const overlay = document.createElement('div'); overlay.className = 'single-page-turn'; overlay.setAttribute('aria-hidden', 'true');
    Object.assign(overlay.style, { left: bounds.left - parent.left + 'px', top: bounds.top - parent.top + 'px', width: bounds.width + 'px', height: bounds.height + 'px' });
    overlay.innerHTML = '<div class="turn-leaf"><div class="turn-front"></div><div class="turn-back"></div><div class="turn-shade"></div></div>';
    const copy = pages[direction > 0 ? index : target].cloneNode(true); copy.inert = false; copy.removeAttribute('aria-hidden');
    copy.querySelectorAll('img').forEach(image => { image.loading = 'eager'; }); overlay.querySelector('.turn-front').append(copy);
    stage.append(overlay); stage.dataset.turning = direction > 0 ? 'next' : 'previous';
    const animation = overlay.querySelector('.turn-leaf').animate(direction > 0
      ? [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-180deg)' }]
      : [{ transform: 'rotateY(-180deg)' }, { transform: 'rotateY(0deg)' }],
      { duration: 480, easing: 'cubic-bezier(.2,.65,.35,1)', fill: 'forwards' });
    overlay.querySelector('.turn-shade').animate([{ opacity: 0 }, { opacity: .65, offset: .5 }, { opacity: 0 }], { duration: 480, fill: 'forwards' });
    activeTurn = { target, overlay, animation };
    if (direction > 0) jump(target);
    animation.finished.then(finishTurn, () => {});
  }
  function changePage(direction) {
    if (rendering || !flip || activeTurn) return;
    if (flip.getOrientation() === 'portrait') animateSinglePage(direction);
    else if (direction < 0) flip.flipPrev(); else flip.flipNext();
  }
  $('previous-page').onclick = () => changePage(-1); $('next-page').onclick = () => changePage(1);
  $('page-form').onsubmit = event => { event.preventDefault(); const target = Number($('page-input').value) - 1; finishTurn(); jump(target); $('page-input').blur(); };
  $('book-progress').oninput = event => { const target = Number(event.target.value); finishTurn(); jump(target); };
  $('fullscreen').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { $('reader-status').textContent = '当前浏览器不支持全屏阅读。'; } };
  $('close-image').onclick = () => { $('image-dialog').close(); $('large-image').removeAttribute('src'); };
  $('book-stage').addEventListener('click', event => {
    if (performance.now() < suppressClickUntil) { event.preventDefault(); return; }
    const image = event.target.closest('.page-body img');
    if (image) { $('large-image').src = image.src; $('large-image').alt = image.alt; $('image-caption').textContent = ''; $('image-caption').hidden = true; $('image-original').href = image.src; $('image-dialog').showModal(); return; }
    const anchor = event.target.closest('a'); if (!anchor) return;
    if (anchor.dataset.chapter) { event.preventDefault(); jump(chapterStarts.get(anchor.dataset.chapter)); return; }
    const url = new URL(anchor.href), id = url.pathname.match(/^\/posts\/([^/]+)\//)?.[1];
    const target = anchor.getAttribute('href').startsWith('#chapter-') ? decodeURIComponent(url.hash.slice(1)) : id && url.hash ? `chapter-${id}--${decodeURIComponent(url.hash.slice(1))}` : null;
    if (target && anchorPages.has(target)) { event.preventDefault(); jump(anchorPages.get(target)); return; }
    if (id && chapterStarts.has(id) && !url.hash) { event.preventDefault(); jump(chapterStarts.get(id)); }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { setContentsOpen(false); $('settings').hidden = true; $('open-settings').setAttribute('aria-expanded', 'false'); }
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || document.querySelector('dialog[open]') || event.target.closest('input,textarea,select,audio,video,[contenteditable]:not([contenteditable="false"])')) return;
    if (!['ArrowRight', 'ArrowLeft'].includes(event.key) && event.target.closest('button,a')) return;
    if (['ArrowRight', 'ArrowLeft', ' ', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); if (rendering || !flip) return;
      if (event.key === 'Home') jump(0); else if (event.key === 'End') jump(pages.length - 1);
      else if (event.key === 'ArrowLeft' || (event.key === ' ' && event.shiftKey)) changePage(-1); else changePage(1);
    }
  });
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (data && !printing) render().catch(showError); }, 200); });
  window.visualViewport?.addEventListener('resize', () => window.dispatchEvent(new Event('resize')));
  document.addEventListener('fullscreenchange', () => window.dispatchEvent(new Event('resize')));
  window.addEventListener('hashchange', () => { const position = readHash(); if (position && flip) navigate(position); });
  window.addEventListener('beforeprint', preparePrint);
  $('print-book').onclick = async () => {
    const button = $('print-book'); button.disabled = true; button.textContent = '正在准备书页……';
    try {
      preparePrint();
      await Promise.all([coverReady, ...[...$('print-edition').querySelectorAll('img')].map(image => image.decode().catch(() => {}))]);
      window.print();
    } finally { button.disabled = false; button.textContent = '打印 / 另存为 PDF ↗'; }
  };
  window.addEventListener('afterprint', () => { printing = false; });
  document.addEventListener('visibilitychange', checkForUpdates); window.addEventListener('online', checkForUpdates);
  let swipeStart;
  function cornerDirection(event) {
    if (!flip || rendering) return 0;
    const visible = pages.filter(page => page.getAttribute('aria-hidden') === 'false').flatMap(page =>
      page.classList.contains('cover-page') ? [...page.querySelectorAll('.cover-content,.cover-spine')].map(face => face.getBoundingClientRect()) : [page.getBoundingClientRect()]);
    if (!visible.length) return 0;
    const left = Math.min(...visible.map(rect => rect.left)), right = Math.max(...visible.map(rect => rect.right));
    const top = Math.min(...visible.map(rect => rect.top)), bottom = Math.max(...visible.map(rect => rect.bottom));
    if (event.clientY < top || event.clientY > bottom) return 0;
    if (event.clientX >= left && event.clientX < left + 30) return -1;
    if (event.clientX <= right && event.clientX > right - 30) return 1;
    return 0;
  }
  $('book-stage').addEventListener('pointermove', event => {
    if (swipeStart && !swipeStart.corner && event.pointerType !== 'mouse' && event.pointerId === swipeStart.pointerId) {
      const dx = event.clientX - swipeStart.x, dy = event.clientY - swipeStart.y;
      if (!swipeStart.horizontal && !swipeStart.selecting && performance.now() - swipeStart.started < 500 && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        swipeStart.horizontal = true;
        $('book-stage').setPointerCapture(event.pointerId);
      }
      if (swipeStart.horizontal && event.cancelable) event.preventDefault();
      return;
    }
    if (event.pointerType !== 'mouse' || swipeStart) return;
    const direction = cornerDirection(event);
    if (direction) $('book-stage').dataset.corner = direction > 0 ? 'next' : 'previous'; else delete $('book-stage').dataset.corner;
  });
  $('book-stage').addEventListener('pointerleave', () => { delete $('book-stage').dataset.corner; });
  $('book-stage').addEventListener('pointerdown', event => {
    if (innerWidth < 760 && !$('contents').hidden) {
      setContentsOpen(false); suppressClickUntil = performance.now() + 600; swipeStart = null; event.preventDefault(); return;
    }
    if (!event.isPrimary || event.target.closest('button,input,textarea,select,audio,video,[contenteditable]:not([contenteditable="false"])')) return;
    if (event.pointerType === 'mouse') {
      if (event.target.closest('a')) return;
      const corner = cornerDirection(event);
      if (corner) { event.preventDefault(); swipeStart = { corner }; $('book-stage').setPointerCapture(event.pointerId); }
    } else if (flip?.getOrientation() === 'portrait') swipeStart = {
      x: event.clientX, y: event.clientY, pointerId: event.pointerId,
      edge: event.target.closest('a') ? 0 : cornerDirection(event), started: performance.now(),
      selecting: !getSelection()?.isCollapsed, horizontal: false,
    };
  });
  $('book-stage').addEventListener('pointerup', event => {
    if (!swipeStart) return;
    if (swipeStart.corner) { const direction = swipeStart.corner; swipeStart = null; changePage(direction); return; }
    if (event.pointerId !== swipeStart.pointerId) return;
    const start = swipeStart;
    const dx = event.clientX - start.x, dy = event.clientY - start.y; swipeStart = null;
    if (!getSelection()?.isCollapsed) return;
    if (start.edge && Math.abs(dx) <= 10 && Math.abs(dy) <= 10 && performance.now() - start.started < 500 && cornerDirection(event) === start.edge) {
      suppressClickUntil = performance.now() + 600; changePage(start.edge); return;
    }
    if (start.horizontal && Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy) * 1.2) { suppressClickUntil = performance.now() + 600; changePage(dx > 0 ? -1 : 1); }
  });
  $('book-stage').addEventListener('pointercancel', () => { swipeStart = null; });
  document.addEventListener('play', event => {
    if (event.target.tagName === 'AUDIO') document.querySelectorAll('audio').forEach(audio => { if (audio !== event.target) audio.pause(); });
  }, true);
  let tooltipTimer;
  function hideNote() { tooltipTimer = setTimeout(() => { $('footnote-tooltip').hidden = true; }, 100); }
  function showNote(anchor) {
    const href = anchor.getAttribute('href');
    if (!href?.startsWith('#chapter-') || !href.includes('--fn:')) return;
    const target = document.getElementById(decodeURIComponent(href.slice(1)));
    const text = anchor.querySelector('[aria-label]')?.getAttribute('aria-label') || target?.textContent.replace(/↩/g, '').trim();
    if (!text) return;
    clearTimeout(tooltipTimer);
    const popup = $('footnote-tooltip'); popup.textContent = text; popup.hidden = false;
    const rect = anchor.getBoundingClientRect(), box = popup.getBoundingClientRect();
    popup.style.left = Math.max(12, Math.min(innerWidth - box.width - 12, rect.left - box.width / 2 + rect.width / 2)) + 'px';
    popup.style.top = Math.max(10, rect.bottom + box.height + 14 < innerHeight ? rect.bottom + 8 : rect.top - box.height - 8) + 'px';
    anchor.setAttribute('aria-describedby', 'footnote-tooltip');
  }
  $('book-stage').addEventListener('pointerover', event => { const anchor = event.target.closest('sup a, a[rel="footnote"]'); if (anchor) showNote(anchor); });
  $('book-stage').addEventListener('pointerout', event => { if (event.target.closest('sup a, a[rel="footnote"]')) hideNote(); });
  $('book-stage').addEventListener('focusin', event => { const anchor = event.target.closest('sup a, a[rel="footnote"]'); if (anchor) showNote(anchor); });
  $('book-stage').addEventListener('focusout', hideNote);
  $('footnote-tooltip').onpointerenter = () => clearTimeout(tooltipTimer); $('footnote-tooltip').onpointerleave = hideNote;
  function showError(error) {
    rendering = false; console.error(error); $('loading').hidden = false; $('loading').classList.add('error');
    $('loading-message').innerHTML = '书页暂时未能打开。请刷新重试，或前往<a href="/journey/">游记索引</a>阅读原文。';
  }
  async function start() {
    let latest;
    try { latest = await manifest(); } catch { latest = { version: document.body.dataset.version, content: document.body.dataset.content }; }
    data = await loadContent(latest.content); edition = latest; version = latest.version;
    lastPosition = readHash() || lastPosition;
    if (lastPosition.id) expanded.add(lastPosition.id);
    theme(saved.theme || 'paper');
    await Promise.all(['14.5px "Journey Serif"', '14px "Journey Kai"', '22px "Journey Display"', '14px KaTeX_Main', '14px KaTeX_Math', '14px KaTeX_Size1'].map(font => document.fonts.load(font)));
    await document.fonts.ready; await render(lastPosition);
    setInterval(checkForUpdates, 60000);
  }
  start().catch(showError);
})();
