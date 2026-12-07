/* DOM pagination keeps links, notes, lists and table cells as selectable HTML. */
(() => {
  'use strict';
  const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));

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
    copy.append(range.cloneContents());
    if (start) {
      copy.classList.add('continued');
      copy.removeAttribute('id');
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
    let countSpace = 0;
    function newPage(block = 0, offset = 0) {
      if (body) body.style.removeProperty('height');
      page = pageElement(chapter, { id: chapter.id, block, offset });
      pages.push(page);
      mount.replaceChildren(page);
      body = page.querySelector('.page-body');
      if (reserveCountSpace) body.style.height = `calc(var(--page-height) - var(--page-vertical-space, 78px) - ${countSpace}px)`;
    }
    newPage();
    const chapterHeading = document.createElement('div');
    chapterHeading.className = 'chapter-heading';
    chapterHeading.id = 'book-chapter-' + chapter.id;
    const title = document.createElement('h1');
    title.textContent = chapter.title;
    chapterHeading.append(title);
    body.append(chapterHeading);
    const fits = () => body.scrollHeight <= body.clientHeight + 1;
    function append(unit, fragment, start, end) {
      fragment.dataset.bookBlock = String(unit.block);
      fragment.dataset.fragmentStart = String(start);
      fragment.dataset.fragmentEnd = String(end);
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
            if (fits()) { best = width; low = width + 1; } else high = width - 1;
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
        countSpace = Math.ceil(parseFloat(getComputedStyle(body).fontSize) * 2.8);
        body.style.height = `calc(var(--page-height) - var(--page-vertical-space, 78px) - ${countSpace}px)`;
      }
      const length = unit.node.textContent.length;
      // Treat each formula as one object when choosing a page break.
      const atomic = [...unit.node.querySelectorAll('.katex')].map(formula => {
        const before = document.createRange(); before.selectNodeContents(unit.node); before.setEndBefore(formula);
        const start = before.toString().length;
        return { start, end: start + formula.textContent.length };
      });
      const boundaries = atomic.length ? Array.from({ length: Math.max(0, length - 1) }, (_, index) => index + 1)
        .filter(index => !atomic.some(range => index > range.start && index < range.end) && !/[\uD800-\uDBFF]/.test(unit.node.textContent[index - 1])) : null;
      let offset = 0;
      let completed = false;
      while (!completed) {
        let fragment = sliceNode(unit.node, offset, length);
        let remove = append(unit, fragment, offset, length);
        const heading = /^H[1-6]$/.test(unit.node.tagName);
        if (fits() && (!heading ||
          fragment.offsetTop + fragment.offsetHeight + 2 * parseFloat(getComputedStyle(body).lineHeight) <= body.offsetTop + body.clientHeight)) {
          completed = true;
          continue;
        }
        remove();
        if (heading && body.children.length) { newPage(unit.block, offset); continue; }
        // Prefer keeping images and short paragraphs intact when a fresh page fits.
        const hasContent = body.children.length > 0;
        if (hasContent && (!length || (length - offset < 90 && unit.node.tagName !== 'BLOCKQUOTE') || heading)) {
          newPage(unit.block, offset);
          continue;
        }
        if (length - offset > 1 && !heading) {
          if (boundaries) {
            const candidates = boundaries.filter(index => index > offset);
            let low = 0, high = candidates.length - 1, best = offset;
            while (low <= high) {
              const middle = Math.floor((low + high) / 2), end = candidates[middle];
              fragment = sliceNode(unit.node, offset, end); remove = append(unit, fragment, offset, end);
              const fit = fits(); remove();
              if (fit) { best = end; low = middle + 1; } else high = middle - 1;
            }
            if (best > offset) {
              fragment = sliceNode(unit.node, offset, best); append(unit, fragment, offset, best);
              offset = best; newPage(unit.block, offset); continue;
            }
            if (hasContent) { newPage(unit.block, offset); continue; }
            fragment = sliceNode(unit.node, offset, length); fragment.classList.add('oversize-block');
            fragment.style.maxHeight = body.clientHeight + 'px'; append(unit, fragment, offset, length);
            completed = true; continue;
          }
          let low = offset + 1;
          let high = length - 1;
          let best = offset;
          while (low <= high) {
            let middle = Math.floor((low + high) / 2);
            const code = unit.node.textContent.charCodeAt(middle - 1);
            if (code >= 0xd800 && code <= 0xdbff) middle--;
            if (middle <= offset) break;
            fragment = sliceNode(unit.node, offset, middle);
            remove = append(unit, fragment, offset, middle);
            const fit = fits();
            remove();
            if (fit) { best = middle; low = middle + 1; } else high = middle - 1;
          }
          if (best > offset) {
            fragment = sliceNode(unit.node, offset, best);
            remove = append(unit, fragment, offset, best);
            const height = fragment.getBoundingClientRect().height;
            if (hasContent && height < parseFloat(getComputedStyle(body).lineHeight) * 1.7) {
              remove(); newPage(unit.block, offset); continue;
            }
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
    body.style.removeProperty('height');
    const wordCount = document.createElement('p');
    wordCount.className = 'article-word-count';
    wordCount.dataset.article = chapter.id;
    wordCount.textContent = `（${chapter.words.toLocaleString('zh-CN')} 字）`;
    body.append(wordCount);
    return { pages, units };
  }

  window.BookPaginator = { blocks, sliceNode, pageElement, paginateChapter, nextFrame };
})();
