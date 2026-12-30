/* DOM pagination keeps links, notes, lists and table cells as selectable HTML. */
(() => {
  'use strict';
  const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const prohibitedStart = /[，。！？；：、）》」』】〕〉〗〙〛’”％‰,.;:!?%)\]}］｝]/;
  const prohibitedEnd = /[（《「『【〔〈〖〘〚‘“(\[{［｛]/;

  function fitsPage(body, scope = body, reserve = 0) {
    const boxBottom = body.getBoundingClientRect().bottom - reserve;
    const bottom = boxBottom - .5;
    if (body.scrollHeight > body.clientHeight || (body.lastElementChild?.getBoundingClientRect().bottom || 0) > boxBottom + .01) return false;
    // Integer scroll heights can miss part of a glyph, especially with fallback fonts.
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim() || node.parentElement.closest('.katex-mathml,.oversize-block,[hidden]')) continue;
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) if (rect.height && rect.bottom > bottom) return false;
    }
    return true;
  }

  function layoutMetrics(mount) {
    const page = pageElement(null, {}); mount.replaceChildren(page);
    const body = page.querySelector('.page-body');
    body.innerHTML = '<p>行旅，东营观鸟；湿地与海堤。吨碱磕鲅，1984年“华八井”。</p><blockquote><p>月来满地水，云起一天山。</p></blockquote>';
    const rect = element => { const range = document.createRange(); range.selectNodeContents(element); return [...range.getClientRects()].map(r => [r.width, r.height].map(n => Math.round(n * 100) / 100)); };
    const result = JSON.stringify([body.clientWidth, body.clientHeight, rect(body.querySelector('p')), rect(body.querySelector('blockquote'))]);
    mount.replaceChildren(); return result;
  }

  function justifyContinuation(fragment) {
    const paragraph = fragment.matches('p') ? fragment : fragment.querySelector(':scope > p:last-child');
    if (!paragraph || paragraph.querySelector('br') || getComputedStyle(paragraph).textAlign !== 'justify') return;
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT), range = document.createRange(), rects = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim() || node.parentElement.closest('.katex-mathml,[hidden]')) continue;
      range.selectNodeContents(node); rects.push(...[...range.getClientRects()].filter(rect => rect.width && rect.height));
    }
    if (!rects.length) return;
    const bottom = Math.max(...rects.map(rect => rect.bottom));
    const line = rects.filter(rect => rect.bottom > bottom - parseFloat(getComputedStyle(paragraph).fontSize) * .7);
    const width = Math.max(...line.map(rect => rect.right)) - Math.min(...line.map(rect => rect.left));
    // Fill a nearly complete prose line, without stretching a short verse or caption.
    if (width >= paragraph.clientWidth * .85) paragraph.classList.add('justify-page-end');
  }

  function blocks(html) {
    const source = document.createElement('article');
    source.innerHTML = html;
    for (const list of source.querySelectorAll('ol')) {
      if ([...list.children].some(item => item.id.includes('--fn:'))) list.classList.add('footnote-list');
    }
    for (const details of [...source.querySelectorAll('details')]) {
      const summary = details.querySelector(':scope > summary');
      if (summary) {
        const heading = document.createElement('h3');
        heading.textContent = summary.textContent.replace(/^展开/, '');
        summary.replaceWith(heading);
      }
    }
    for (const group of source.querySelectorAll('div')) {
      if (group.querySelectorAll(':scope > img').length > 1) group.classList.add('image-row');
      const figures = [...group.children];
      if (figures.length === 2 && figures.every(figure => figure.matches('figure') && figure.querySelector(':scope > img'))) {
        group.classList.add('image-row', 'captioned-pair');
        for (const figure of figures) {
          const image = figure.querySelector('img');
          // Proportional column widths keep both photographs the same height.
          figure.style.flexGrow = String(Number(image.getAttribute('width')) / Number(image.getAttribute('height')) || 1);
        }
      }
    }
    for (const image of source.querySelectorAll('img')) {
      if (image.width && image.height) image.style.aspectRatio = `${image.getAttribute('width')} / ${image.getAttribute('height')}`;
      if (image.parentElement.classList.contains('image-row')) continue;
      if (!image.parentElement.matches('figure')) {
        const figure = document.createElement('figure');
        image.replaceWith(figure);
        figure.append(image);
      }
    }
    const result = [];
    let tableNumber = 0;
    function walk(parent) {
      for (const node of [...parent.childNodes]) {
        if (node.nodeType === Node.TEXT_NODE) {
          if (node.textContent.trim()) {
            const paragraph = document.createElement('p');
            paragraph.textContent = node.textContent;
            result.push({ node: paragraph });
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.matches('.image-row,[data-book-audio]') || (node.tagName === 'DIV' && node.style.textAlign)) {
            if (!node.classList.contains('image-row')) node.classList.add('aligned-block');
            result.push({ node });
          } else if (['DIV', 'DETAILS', 'SECTION', 'ARTICLE'].includes(node.tagName)) {
            if (node.id) {
              const anchor = document.createElement('span');
              anchor.id = node.id;
              result.push({ node: anchor });
            }
            walk(node);
          } else if (node.tagName === 'TABLE') {
            const key = ++tableNumber;
            const rows = node.querySelectorAll(':scope > tbody > tr, :scope > tr, :scope > tfoot > tr');
            for (const row of rows) result.push({ node: row, table: node, tableKey: key });
            if (!rows.length) result.push({ node });
          } else result.push({ node });
        }
      }
    }
    walk(source);
    return result.map((entry, block) => ({ ...entry, block }));
  }

  function sliceNode(node, start, end) {
    const length = node.textContent.length;
    if (start === 0 && end === length) return node.cloneNode(true);
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    range.selectNodeContents(node);
    let cursor = 0;
    let foundStart = false;
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const next = cursor + text.length;
      if (!foundStart && start <= next) {
        range.setStart(text, Math.max(0, start - cursor));
        foundStart = true;
      }
      if (end <= next) {
        range.setEnd(text, Math.max(0, end - cursor));
        break;
      }
      cursor = next;
    }
    for (const formula of node.querySelectorAll('.katex')) {
      const before = document.createRange(); before.selectNodeContents(node); before.setEndBefore(formula);
      const from = before.toString().length, to = from + formula.textContent.length;
      if (start === from) range.setStartBefore(formula);
      if (end === to) range.setEndAfter(formula);
    }
    const copy = node.cloneNode(false);
    let contents = range.cloneContents();
    let ancestor = range.commonAncestorContainer;
    if (ancestor.nodeType === Node.TEXT_NODE) ancestor = ancestor.parentNode;
    // Range.cloneContents omits its common ancestor; retain paragraph/list wrappers.
    while (ancestor !== node && ancestor.nodeType === Node.ELEMENT_NODE) {
      const wrapper = ancestor.cloneNode(false);
      if (start && wrapper.id) {
        const before = document.createRange(); before.selectNodeContents(node); before.setEndBefore(ancestor);
        if (before.toString().length < start) wrapper.removeAttribute('id');
      }
      wrapper.append(contents); contents = wrapper; ancestor = ancestor.parentNode;
    }
    copy.append(contents);
    if (start) {
      copy.classList.add('continued');
      copy.removeAttribute('id');
      const leading = document.createTreeWalker(copy, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      while (leading.nextNode()) {
        const first = leading.currentNode;
        if (first.nodeType === Node.TEXT_NODE && first.textContent.trim()) break;
        if (first.nodeType === Node.ELEMENT_NODE && first.tagName === 'BR') { first.remove(); break; }
        if (first.nodeType === Node.ELEMENT_NODE && first.matches('img,audio,video')) break;
      }
      // A continued ordered list keeps the numbering of its original first item.
      if (node.tagName === 'OL') {
        let count = 0;
        let index = 0;
        for (const item of node.children) {
          if (count + item.textContent.length > start) break;
          count += item.textContent.length;
          index++;
        }
        copy.start = Number(node.getAttribute('start') || 1) + index;
      }
    }
    return copy;
  }

  function pageElement(chapter, location, special = '') {
    const page = document.createElement('div');
    page.className = 'book-page' + (special ? ' ' + special : '');
    page.bookLocation = location;
    const header = document.createElement('div');
    header.className = 'running-header';
    const heading = document.createElement('span');
    heading.textContent = chapter?.title || '';
    header.append(heading);
    const body = document.createElement('div');
    body.className = 'page-body';
    const number = document.createElement('span');
    number.className = 'page-number';
    page.append(header, body, number);
    return page;
  }

  async function paginateChapter(chapter, mount) {
    const pages = [];
    const units = blocks(chapter.html);
    let page;
    let body;
    let reserveCountSpace = false;
    const wordCount = document.createElement('p');
    wordCount.className = 'article-word-count';
    wordCount.dataset.article = chapter.id;
    wordCount.textContent = `（${chapter.words.toLocaleString('zh-CN')} 字）`;
    function newPage(block = 0, offset = 0) {
      page = pageElement(chapter, { id: chapter.id, block, offset });
      pages.push(page);
      mount.replaceChildren(page);
      body = page.querySelector('.page-body');
    }
    newPage();
    const chapterHeading = document.createElement('div');
    chapterHeading.className = 'chapter-heading';
    chapterHeading.id = 'book-chapter-' + chapter.id;
    const title = document.createElement('h1');
    title.textContent = chapter.title;
    chapterHeading.append(title);
    body.append(chapterHeading);
    const fits = (includeCount = false, reserve = 0) => {
      if (includeCount) body.append(wordCount);
      const valid = fitsPage(body, includeCount ? body : body.lastElementChild || body, reserve);
      if (includeCount) wordCount.remove();
      return valid;
    };
    function append(unit, fragment, start, end) {
      fragment.dataset.bookBlock = String(unit.block);
      fragment.dataset.fragmentStart = String(start);
      fragment.dataset.fragmentEnd = String(end);
      if (end < unit.node.textContent.length && fragment.matches('p,blockquote')) fragment.classList.add('continues-next');
      if (!unit.table) {
        body.append(fragment);
        // Fit an opening illustration to the actual space left below the title.
        if (fragment.tagName === 'FIGURE' && fragment.previousElementSibling === chapterHeading && fragment.querySelectorAll('img').length === 1) {
          const image = fragment.querySelector('img');
          const requestedWidth = Math.floor(image.getBoundingClientRect().width);
          image.style.height = 'auto'; image.style.maxHeight = 'none';
          let low = 1, high = requestedWidth, best = 0;
          while (low <= high) {
            const width = Math.floor((low + high) / 2); image.style.width = width + 'px';
            if (fits(reserveCountSpace)) { best = width; low = width + 1; } else high = width - 1;
          }
          image.style.width = (best || requestedWidth) + 'px';
        }
        return () => fragment.remove();
      }
      let table = body.lastElementChild;
      if (table?.dataset.tableKey !== String(unit.tableKey)) {
        table = unit.table.cloneNode(false);
        table.removeAttribute('id');
        table.dataset.tableKey = String(unit.tableKey);
        if (unit.table.tHead) table.append(unit.table.tHead.cloneNode(true));
        table.append(document.createElement('tbody'));
        body.append(table);
      }
      const tbody = table.tBodies[0];
      tbody.append(fragment);
      return () => { fragment.remove(); if (!tbody.children.length) table.remove(); };
    }
    for (const unit of units) {
      if (unit.block === units.length - 1) {
        reserveCountSpace = true;
      }
      const text = unit.node.textContent, length = text.length;
      const hardBreaks = new Set([...unit.node.querySelectorAll('br,p')].map(element => {
        const range = document.createRange(); range.selectNodeContents(unit.node);
        if (element.tagName === 'BR') range.setEndBefore(element); else range.setEndAfter(element);
        return range.toString().trimEnd().length;
      }));
      // Treat each formula as one object when choosing a page break.
      const atomic = [...unit.node.querySelectorAll('.katex')].map(formula => {
        const before = document.createRange(); before.selectNodeContents(unit.node); before.setEndBefore(formula);
        const start = before.toString().length;
        return { start, end: start + formula.textContent.length };
      });
      const boundaries = [];
      let previousVisible = '';
      for (let index = 1; index < length; index++) {
        if (/\S/.test(text[index - 1])) previousVisible = text[index - 1];
        let next = index; while (next < length && /\s/.test(text[next])) next++;
        if (/[\uD800-\uDBFF]/.test(text[index - 1]) || prohibitedStart.test(text[next] || '') || prohibitedEnd.test(previousVisible)) continue;
        if (!atomic.some(range => index > range.start && index < range.end)) boundaries.push(index);
      }
      let offset = 0;
      let completed = false;
      while (!completed) {
        let fragment = sliceNode(unit.node, offset, length);
        let remove = append(unit, fragment, offset, length);
        const heading = /^H[1-6]$/.test(unit.node.tagName);
        if (fits(reserveCountSpace) && (!heading ||
          fragment.offsetTop + fragment.offsetHeight + 2 * parseFloat(getComputedStyle(body).lineHeight) <= body.offsetTop + body.clientHeight)) {
          completed = true;
          continue;
        }
        // Keep one ending line with the count only when the entire remaining text
        // fits without it. Earlier pages of a long final paragraph use the full area.
        const endingLine = reserveCountSpace && fits() ? parseFloat(getComputedStyle(body).lineHeight) : 0;
        remove();
        if (heading && body.children.length) { newPage(unit.block, offset); continue; }
        // Keep indivisible media together; prose can use even one remaining line.
        const hasContent = body.children.length > 0;
        const prose = unit.node.matches('p,blockquote,ul,ol');
        const imageRow = unit.node.classList.contains('image-row');
        if (hasContent && (imageRow || !length || (!prose && length - offset < 90) || heading)) {
          newPage(unit.block, offset);
          continue;
        }
        if (length - offset > 1 && !heading && !imageRow) {
          const candidates = boundaries.filter(index => index > offset);
          let low = 0, high = candidates.length - 1, best = offset;
          while (low <= high) {
            const middle = Math.floor((low + high) / 2), end = candidates[middle];
            fragment = sliceNode(unit.node, offset, end);
            remove = append(unit, fragment, offset, end);
            const fit = fits(false, endingLine);
            remove();
            if (fit) { best = end; low = middle + 1; } else high = middle - 1;
          }
          if (best > offset) {
            fragment = sliceNode(unit.node, offset, best);
            remove = append(unit, fragment, offset, best);
            if (!hardBreaks.has(text.slice(0, best).trimEnd().length)) justifyContinuation(fragment);
            offset = best;
            newPage(unit.block, offset);
            continue;
          }
        }
        if (hasContent) { newPage(unit.block, offset); continue; }
        // An indivisible object (e.g. an unusually tall embedded object) remains
        // readable by scrolling within its page instead of losing any content.
        fragment = sliceNode(unit.node, offset, length);
        fragment.classList.add('oversize-block');
        fragment.style.maxHeight = body.clientHeight + 'px';
        append(unit, fragment, offset, length);
        completed = true;
      }
      if (unit.block % 45 === 0) await nextFrame();
    }
    body.append(wordCount);
    return { pages, units };
  }

  window.BookPaginator = { blocks, sliceNode, pageElement, paginateChapter, nextFrame, fitsPage, layoutMetrics };
})();
