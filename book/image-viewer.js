(() => {
  'use strict';
  const selector = '#article-container img:not(.no-lightbox), #book-stage .page-body img:not(.end-mark)';
  const dialog = document.createElement('dialog');
  dialog.id = 'image-dialog';
  dialog.className = 'journey-viewer';
  dialog.setAttribute('aria-label', '查看大图');
  dialog.innerHTML = `
    <div class="viewer-frame"><img id="large-image" alt=""></div>
    <div class="viewer-bar">
      <span id="image-caption"></span>
      <a id="image-original" target="_blank" rel="noopener noreferrer">打开原图 ↗</a>
      <button id="close-image" type="button" aria-label="关闭图片" title="关闭图片" autofocus>×</button>
    </div>`;
  const frame = dialog.querySelector('.viewer-frame');
  const large = dialog.querySelector('img');
  const caption = dialog.querySelector('#image-caption');
  const original = dialog.querySelector('a');
  const close = dialog.querySelector('button');

  function fit() {
    large.style.removeProperty('width');
    frame.classList.remove('is-zoomed');
    frame.scrollTo(0, 0);
  }

  function open(image) {
    const src = image.dataset.lazySrc || image.currentSrc || image.src;
    if (!src) return;
    if (!dialog.isConnected) document.body.append(dialog);
    large.alt = image.alt;
    large.src = src;
    original.href = image.dataset.originalSrc || src;
    caption.textContent = image.closest('figure')?.querySelector('figcaption')?.textContent.trim() || image.title || image.alt;
    dialog.showModal();
    fit();
  }

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const image = event.target.closest(selector);
    if (!image) return;
    const link = image.closest('a[href]');
    if (link && link.href !== image.src && !/\.(?:png|jpe?g|gif|webp|avif|svg)(?:[?#]|$)/i.test(link.href)) return;
    event.preventDefault();
    open(image);
  });

  large.addEventListener('click', event => {
    if (frame.classList.contains('is-zoomed')) return fit();
    const rect = large.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    large.style.width = rect.width * 2.5 + 'px';
    frame.classList.add('is-zoomed');
    frame.scrollTo(large.offsetWidth * x - frame.clientWidth / 2, large.offsetHeight * y - frame.clientHeight / 2);
  });
  close.onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target === dialog || event.target === frame) dialog.close();
  });
  dialog.addEventListener('close', () => {
    fit();
    large.removeAttribute('src');
  });
  document.addEventListener('pjax:send', () => { if (dialog.open) dialog.close(); });
})();
