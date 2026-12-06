(() => {
  'use strict';
  function choose(id) {
    try { localStorage.setItem('journey-book-cover-v1', id); } catch { /* The reading page will use its original cover if storage is disabled. */ }
    location.href = '../#special=cover';
  }
  document.getElementById('choose-route').onclick = () => choose('route');
  async function start() {
    const response = await fetch('./catalog.json');
    if (!response.ok) throw new Error('Cover catalog unavailable');
    const covers = await response.json();
    for (let index = 0; index < covers.length; index++) {
      const cover = covers[index];
      const card = document.createElement('article');
      card.className = 'cover-option';
      card.innerHTML = `<div class="cover-mockup"><div class="mini-spine">行旅<img src="../assets/kangaroo.svg" alt=""></div><div class="mini-series">A JOURNAL OF PLACES &amp; TIME</div><h2 class="mini-title">行旅</h2><p class="mini-subtitle">游记与行走记录</p><img class="mini-image" src="./images/${cover.file}" alt="${cover.label}" loading="lazy"><div class="mini-footer"><span>ON THE ROAD<br>2020 — 2026</span><img src="../assets/kangaroo.svg" alt="袋鼠标识"></div></div><div class="option-meta">${String(index + 1).padStart(2, '0')} / FRANS MASEREEL / p. ${cover.page}</div><h2>${cover.label}</h2><p>${cover.note}</p><div class="option-actions"><button type="button" class="choose-button" data-cover="${cover.id}">试用此封面 ↗</button><a class="original-link" href="https://www.gutenberg.org/cache/epub/49582/images/${cover.file}" target="_blank" rel="noopener noreferrer">查看原图</a></div>`;
      card.querySelector('button').onclick = () => choose(cover.id);
      document.getElementById('cover-grid').append(card);
    }
  }
  start().catch(() => { document.getElementById('cover-grid').textContent = '选图暂未加载，请刷新后重试。'; });
})();
