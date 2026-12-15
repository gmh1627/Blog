/* npm run build && node test/book-browser.cjs; BOOK_CHROME may select Chromium. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright-core');
const { chromeExecutable } = require('../lib/book-layout.cjs');
const root = path.resolve(__dirname, '../public');
const output = path.resolve(__dirname, '../_probe/book-checks');
fs.mkdirSync(output, { recursive: true });

async function ready(page) { await page.waitForFunction(() => window.journeyBook && document.querySelector('#book-stage.ready'), null, { timeout: 120000 }); }
async function integrity(page) {
  const errors = await page.evaluate(() => {
    const failures = [];
    for (const chapter of journeyBook.data.chapters) {
      const fragments = new Map();
      for (const sheet of journeyBook.pages.filter(item => item.bookLocation.id === chapter.id)) {
        for (const fragment of sheet.querySelectorAll('[data-book-block]')) {
          const block = Number(fragment.dataset.bookBlock), parts = fragments.get(block) || [];
          parts.push(fragment.textContent); fragments.set(block, parts);
          if(Number(fragment.dataset.fragmentStart)>0&&/^[，。！？；：、）》」』】〕〉〗〙〛’”％‰,.;:!?%)\]}］｝]/.test(fragment.textContent.trimStart())) failures.push(`${chapter.id}/${block}: continued page starts with closing punctuation`);
        }
      }
      for (const unit of BookPaginator.blocks(chapter.html)) {
        if ((fragments.get(unit.block) || []).join('') !== unit.node.textContent) failures.push(`${chapter.id}/${unit.block}: text mismatch`);
      }
      const chapterPages=journeyBook.pages.filter(item=>item.bookLocation.id===chapter.id);
      const original=document.createElement('article');original.innerHTML=chapter.html;
      const formulas=chapterPages.flatMap(item=>[...item.querySelectorAll('.katex')].map(formula=>formula.outerHTML));
      if(JSON.stringify(formulas)!==JSON.stringify([...original.querySelectorAll('.katex')].map(formula=>formula.outerHTML))) failures.push(`${chapter.id}: formula split or changed during pagination`);
      const counts=chapterPages.flatMap(item=>[...item.querySelectorAll('.article-word-count')]);
      if(counts.length!==1 || counts[0].textContent!==`（${chapter.words.toLocaleString('zh-CN')} 字）`) failures.push(`${chapter.id}: missing or incorrect final word count`);
      else if(chapterPages.at(-1).querySelector('.page-body').lastElementChild!==counts[0] || getComputedStyle(counts[0]).textAlign!=='right') failures.push(`${chapter.id}: word count is not right aligned at article end`);
    }
    const mount = document.getElementById('measure');
    if(!journeyBook.pages.find(p=>p.querySelector('#book-chapter-8176'))?.querySelector('.page-body img')) failures.push('8176: opening map was separated from the chapter title');
    const opening=journeyBook.pages.find(p=>p.querySelector('#book-chapter-8176')).cloneNode(true);mount.replaceChildren(opening);
    const openingImage=opening.querySelector('img'),openingBody=opening.querySelector('.page-body'),width=openingImage.getBoundingClientRect().width;
    openingImage.style.width=(width+2)+'px';
    if(width+2<=openingBody.clientWidth&&BookPaginator.fitsPage(openingBody)) failures.push('8176: opening map does not use the available space');
    for (let index = 0; index < journeyBook.pages.length; index++) {
      const copy = journeyBook.pages[index].cloneNode(true); mount.replaceChildren(copy);
      const body = copy.querySelector('.page-body');
      if (body && body.scrollHeight > body.clientHeight + 1) failures.push(`page ${index + 1}: overflow ${body.scrollHeight}/${body.clientHeight}`);
      if(journeyBook.pages[index].bookLocation.id&&!BookPaginator.fitsPage(body)) failures.push(`page ${index+1}: a glyph or content box extends below the printable area`);
      for(const paragraph of body?.querySelectorAll('p.justify-page-end,blockquote p')||[]){
        const walker=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT),range=document.createRange();
        while(walker.nextNode()){
          const node=walker.currentNode,pair=[...node.textContent.matchAll(/[\u4e00-\u9fff]{2}/g)].at(-1);if(!pair)continue;
          range.setStart(node,pair.index);range.setEnd(node,pair.index+1);const a=range.getBoundingClientRect();
          range.setStart(node,pair.index+1);range.setEnd(node,pair.index+2);const b=range.getBoundingClientRect();
          if(Math.abs(a.top-b.top)<1&&b.left-a.left>parseFloat(getComputedStyle(paragraph).fontSize)*1.4)failures.push(`page ${index+1}: excessive character spacing in ${paragraph.textContent.slice(0,20)}`);
        }
      }
      if(copy.bookLocation?.id || journeyBook.pages[index].bookLocation.id){
        const paper=copy.getBoundingClientRect(),text=body.getBoundingClientRect(),folio=copy.querySelector('.page-number').getBoundingClientRect();
        if(text.top-paper.top<folio.top-text.bottom) failures.push(`page ${index + 1}: top margin is smaller than the gap to the folio`);
      }
    }
    mount.replaceChildren(); return failures;
  });
  assert.deepEqual(errors, [], 'all text survives pagination and every page fits');
}
async function quotationBreak(page) {
  const result=await page.evaluate(async()=>{
    const quote='平山栏槛倚晴空山色有无中手种堂前垂柳别来几度春风文章太守挥毫万字一饮千钟行乐直须年少尊前看取衰翁'.repeat(2).slice(0,78);
    const chapter={id:'quote-check',title:'引用分页',words:80,html:`<p style="height:calc(var(--page-height) - var(--page-vertical-space) - 90px)">前文</p><blockquote><p>${quote}</p></blockquote><p>后文</p>`};
    const mount=document.querySelector('#measure');
    const {pages}=await BookPaginator.paginateChapter(chapter,mount);
    const fragments=pages.flatMap(p=>[...p.querySelectorAll('blockquote')]);
    const result={complete:fragments.map(p=>p.textContent).join('')===quote,split:fragments.length>1,sharesPage:pages.some(p=>p.querySelector('p[data-book-block="0"]')&&p.querySelector('blockquote'))};
    mount.replaceChildren();return result;
  });
  assert.deepEqual(result,{complete:true,split:true,sharesPage:true},'quotes use the preceding page and continue without losing text');
}
async function punctuationLines(page) {
  const result=await page.evaluate(()=>{
    const mount=document.querySelector('#measure'),paper=BookPaginator.pageElement(null,{});mount.replaceChildren(paper);
    const body=paper.querySelector('.page-body'),p=document.createElement('p');p.style.textIndent='0';
    p.textContent='行旅，走过山川。回望江南；停留片刻：「月来满地水，云起一天山。」再启程！沿路看看（山水之间），记下所见、所闻。';body.append(p);
    const failures=[];
    for(const width of [4.2,5.7,8.3]){
      p.style.width=width+'em';const lines=new Map(),range=document.createRange();
      for(let i=0;i<p.firstChild.length;i++){
        range.setStart(p.firstChild,i);range.setEnd(p.firstChild,i+1);const top=Math.round(range.getBoundingClientRect().top);
        if(!lines.has(top)) lines.set(top,p.textContent[i]);
      }
      for(const first of lines.values())if(/[，。！？；：、）》」』】〕〉〗〙〛’”]/.test(first))failures.push({width,first});
    }
    mount.replaceChildren();return failures;
  });
  assert.deepEqual(result,[],'Chinese closing punctuation does not begin a wrapped line');
}
async function proseBreaks(page) {
  const result=await page.evaluate(async()=>{
    const prose='黄河从这里流入大海，沿着海堤继续前行，看到远处成行的风车与广阔的滩涂。走过博物馆后，再到城区看看，记下沿途的所见所闻。';
    const chapter={id:'prose-check',title:'正文分页',words:100,html:`<p style="height:calc(var(--page-height) - var(--page-vertical-space) - 45px)">前文</p><p>${prose}</p><p>末尾。</p>`};
    const mount=document.querySelector('#measure');const {pages}=await BookPaginator.paginateChapter(chapter,mount);
    const beginning=pages.find(p=>p.querySelector('[data-book-block="0"]'));
    const valid=!!beginning.querySelector('[data-book-block="1"]')&&pages.flatMap(p=>[...p.querySelectorAll('[data-book-block="1"]')].map(e=>e.textContent)).join('')===prose;
    const completeLines=pages.every(p=>{mount.replaceChildren(p);return BookPaginator.fitsPage(p.querySelector('.page-body'));});
    const justified=pages.some(p=>p.querySelector('p.justify-page-end'));
    const ending={id:'ending-check',title:'长篇末段',words:2000,html:'<p>'+('行走山河，记录所见与所闻。沿着海堤继续前行，回望路上的风景。'.repeat(90))+'</p>'};
    const long=await BookPaginator.paginateChapter(ending,mount);
    const fullArea=long.pages.slice(1,-2).every(p=>{
      mount.replaceChildren(p);const body=p.querySelector('.page-body'),range=document.createRange();range.selectNodeContents(body.lastElementChild);
      return body.getBoundingClientRect().bottom-Math.max(...[...range.getClientRects()].map(r=>r.bottom))<parseFloat(getComputedStyle(body).lineHeight);
    });
    mount.replaceChildren();return {valid,completeLines,justified,fullArea};
  });
  assert.deepEqual(result,{valid:true,completeLines:true,justified:true,fullArea:true},'prose fills remaining lines; only the ending page reserves space for its word count');
}
async function verseBreaks(page) {
  const result=await page.evaluate(async()=>{
    const verse='神岭峰下京郊一隅清真地',second='世代传承民族团结贯市村';
    const chapter={id:'verse-check',title:'对联分页',words:50,html:`<p style="height:calc(var(--page-height) - var(--page-vertical-space) - 46px)">前文</p><blockquote><p>${verse}<br>${second}</p></blockquote><p>后文。</p>`};
    const mount=document.querySelector('#measure'),{pages}=await BookPaginator.paginateChapter(chapter,mount);
    const fragments=pages.flatMap(p=>[...p.querySelectorAll('blockquote')]);
    const first=fragments[0];mount.replaceChildren(first.closest('.book-page'));
    const paragraph=first.querySelector('p'),range=document.createRange(),text=paragraph.firstChild;
    range.setStart(text,0);range.setEnd(text,1);const a=range.getBoundingClientRect();
    range.setStart(text,1);range.setEnd(text,2);const b=range.getBoundingClientRect();
    const natural=b.left-a.left<=parseFloat(getComputedStyle(paragraph).fontSize)*1.2&&getComputedStyle(paragraph).textAlignLast!=='justify';
    mount.replaceChildren();return {split:fragments.length>1,complete:fragments.map(f=>f.textContent).join('')===verse+second,natural};
  });
  assert.deepEqual(result,{split:true,complete:true,natural:true},'a couplet broken across pages keeps natural character spacing');
}
async function go(page, id) {
  await page.waitForFunction(()=>journeyBook.flip.getState()==='read');
  await page.evaluate(id => journeyBook.flip.turnToPage(journeyBook.chapterStarts.get(id)), id);
  await page.waitForFunction(id=>[...document.querySelectorAll('.book-page[aria-hidden="false"]')].some(p=>p.bookLocation.id===id&&getComputedStyle(p.parentElement).display!=='none'),id);
}
async function mobileGeometry(page) {
  assert.equal(await page.evaluate(()=>{
    const header=document.querySelector('.site-header').getBoundingClientRect(),stage=document.querySelector('#book-stage').getBoundingClientRect(),bottom=document.querySelector('#reader-bottom').getBoundingClientRect();
    return Math.abs((stage.top+bottom.bottom)/2-(header.bottom+innerHeight)/2)<3;
  }),true,'mobile book and controls are centered below the safe header');
}

(async () => {
  let fixture;
  const mime = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.jpg':'image/jpeg','.png':'image/png','.mp3':'audio/mpeg' };
  const server = http.createServer((request, response) => {
    let name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (name.endsWith('/')) name += 'index.html';
    if (fixture && name === '/book/manifest.json') { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ version:'test-update', content:'./live-update.json', layouts:{} })); return; }
    if (fixture && name === '/book/live-update.json') { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(fixture)); return; }
    const file = path.resolve(root, '.' + name);
    if (!file.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
    try { response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream'); response.end(fs.readFileSync(file)); }
    catch { response.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath:chromeExecutable(), headless:true });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport:{width:1440,height:1000}, reducedMotion:'reduce' });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    const started = Date.now(); await page.goto(url + '/book/'); await ready(page);
    console.log('Prepared edition open:', Date.now() - started, 'ms');
    assert.equal(await page.evaluate(() => journeyBook.prebuilt), true);
    assert.equal(await page.evaluate(() => journeyBook.flip.getOrientation()), 'landscape');
    assert.equal(await page.locator('#settings a[href*="covers"]').count(), 0);
    assert.equal(await page.locator('.chapter-kicker,.book-footer,.toolbar-caption').count(), 0);
    assert.equal(await page.evaluate(() => journeyBook.pages[1].bookLocation.special), 'information');
    assert.equal(await page.evaluate(() => journeyBook.pages[2].bookLocation.special), 'toc-0');
    assert.equal(await page.locator('.printed-toc .page-number').first().textContent(),'I');
    assert.equal(await page.evaluate(()=>journeyBook.pages[journeyBook.chapterStarts.get(journeyBook.data.chapters[0].id)].querySelector('.page-number').textContent),'1');
    assert.equal(await page.locator('.printed-toc [data-toc-page]').first().textContent(),'1');
    assert.equal(await page.locator('.end-page .page-number').isHidden(),true);
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.running-header')].some(item => item.textContent.trim()==='行旅')), false);
    assert.match(await page.locator('.cover-page .cover-art').getAttribute('style'), /018\.jpg/);
    assert.equal(await page.locator('.cover-content img,.cover-seal').count(),0);
    assert.doesNotMatch(await page.locator('.book-information').textContent(),/封面小记|站台列车/);
    assert.equal(await page.locator('.cover-description').textContent(),'封面介绍：法朗士·麦绥莱勒 (Frans Masereel) 木刻插图，选自《Das Gemeinsame》第18页');
    assert.doesNotMatch(await page.locator('.cover-description').textContent(),/夜行列车/);
    assert.deepEqual(await page.locator('.edition-details dt').allTextContents(),['作者','开本','印张','字数']);
    assert.equal(await page.locator('.edition-details dd').nth(1).textContent(),'880mm × 1230mm 1/32');
    assert.equal(await page.locator('[data-print-sheets]').textContent(),await page.evaluate(()=>String((journeyBook.pages.length-2)/journeyBook.data.format.fold)));
    assert.equal(await page.evaluate(()=>{
      const mount=document.querySelector('#measure'),copy=journeyBook.pages[1].cloneNode(true);mount.replaceChildren(copy);
      const body=copy.querySelector('.page-body').getBoundingClientRect(),details=copy.querySelector('.edition-details').getBoundingClientRect(),credit=copy.querySelector('.cover-credit').getBoundingClientRect();
      const valid=Math.abs(details.left-body.left)<1&&Math.abs(credit.bottom-body.bottom)<1&&credit.top>details.bottom
        &&getComputedStyle(copy.querySelector('.edition-details')).fontFamily!==getComputedStyle(copy.querySelector('.cover-credit')).fontFamily;
      mount.replaceChildren();return valid;
    }),true,'colophon is at the bottom left with a separate credit typeface');
    assert.equal(await page.evaluate(()=>{
      const spine=document.querySelector('.cover-spine').getBoundingClientRect();const middle=spine.left+spine.width/2;
      return ['.spine-title','.spine-author','.spine-mark'].every(s=>{const r=document.querySelector(s).getBoundingClientRect();return Math.abs(r.left+r.width/2-middle)<=1;})
        && getComputedStyle(document.querySelector('.spine-title')).fontFamily!==getComputedStyle(document.querySelector('.spine-author')).fontFamily
        && document.querySelector('.spine-author').getBoundingClientRect().top>document.querySelector('.spine-title').getBoundingClientRect().bottom;
    }),true);
    assert.equal(await page.locator('.cover-description a').count(),0);
    assert.equal(await page.evaluate(()=>{const a=document.querySelector('.cover-author').getBoundingClientRect(),t=document.querySelector('.cover-title').getBoundingClientRect();return a.top>=t.top&&a.bottom<=t.bottom;}),true);
    await integrity(page);await quotationBreak(page);await punctuationLines(page);await proseBreaks(page);await verseBreaks(page); await page.screenshot({path:path.join(output,'desktop-cover.png'),fullPage:true});
    await page.evaluate(()=>journeyBook.flip.turnToPage(journeyBook.pages.length-1));
    await page.waitForFunction(()=>document.querySelector('#book-stage.is-end')&&document.querySelector('.end-page').getBoundingClientRect().width>0);
    assert.equal(await page.evaluate(()=>{const a=document.querySelector('.end-page').getBoundingClientRect(),b=document.querySelector('#book-stage').getBoundingClientRect();return Math.abs(a.left+a.width/2-b.left-b.width/2)<1;}),true,'desktop back cover is centered');
    assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true,'centering the back cover does not widen the page');
    await page.screenshot({path:path.join(output,'desktop-back-cover.png'),fullPage:true});
    await page.evaluate(()=>journeyBook.flip.turnToPage(0));
    await page.locator('#next-page').focus();await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>journeyBook.flip.getCurrentPageIndex()===1&&journeyBook.flip.getState()==='read');
    await page.screenshot({path:path.join(output,'book-information.png'),fullPage:true});
    await page.keyboard.press('ArrowLeft');await page.waitForFunction(()=>journeyBook.flip.getCurrentPageIndex()===0&&journeyBook.flip.getState()==='read');
    await page.locator('.wordmark').focus();await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>journeyBook.flip.getCurrentPageIndex()===1&&journeyBook.flip.getState()==='read');
    await page.locator('#page-input').focus();await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),1,'arrow keys keep normal behavior in text inputs');
    await go(page,'9e84');
    const paragraph = page.locator('.book-page[aria-hidden="false"] p[data-book-block]').first();
    const textBox = await paragraph.boundingBox();
    const selectedPage = await page.evaluate(()=>journeyBook.flip.getCurrentPageIndex());
    await page.mouse.move(textBox.x+40,textBox.y+8);await page.mouse.down();
    await page.mouse.move(textBox.x+Math.min(textBox.width-10,260),textBox.y+Math.min(textBox.height-4,34),{steps:12});await page.mouse.up();
    assert.ok(await page.evaluate(()=>getSelection().toString().length)>4,'dragging article text selects it');
    assert.equal(await page.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),selectedPage,'text selection does not flip pages');
    await page.evaluate(()=>getSelection().removeAllRanges());
    const rightPage = await page.locator('.book-page[aria-hidden="false"]').last().boundingBox();
    await page.mouse.click(rightPage.x+rightPage.width-7,rightPage.y+rightPage.height/2);
    await page.waitForFunction(i=>journeyBook.flip.getCurrentPageIndex()>i,selectedPage);

    await page.click('#open-contents'); await ready(page);
    await page.fill('#chapter-search','走河西'); await page.click('#chapter-list [data-chapter="c866"]');
    await page.waitForSelector('#subheadings-c866:not([hidden])');
    await page.click('#subheadings-c866 button:first-child');
    assert.equal(await page.locator('#contents').isVisible(), true);
    assert.equal(await page.locator('#book-stage').isVisible(), true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#book-stage')).opacity), '1');
    assert.equal(await page.evaluate(() => {
      const id=journeyBook.data.chapters.find(c=>c.id==='c866').headings[0].id;
      return Math.abs(journeyBook.flip.getCurrentPageIndex()-journeyBook.anchorPages.get(id))<=1;
    }), true);
    await page.screenshot({path:path.join(output,'desktop-sidebar.png'),fullPage:true});
    await page.click('#close-contents'); await ready(page); await go(page,'c866');
    await page.screenshot({path:path.join(output,'desktop-reading.png'),fullPage:true});

    await go(page,'9e84');
    const note = page.locator('.book-page[aria-hidden="false"] sup a').first();
    await note.hover(); await page.waitForSelector('#footnote-tooltip:not([hidden])');
    assert.ok((await page.locator('#footnote-tooltip').textContent()).length > 15);
    await page.screenshot({path:path.join(output,'footnote-popup.png'),fullPage:true});
    await page.locator('#reading-controls').hover();
    const signatureIndex = await page.evaluate(() => journeyBook.pages.findIndex(p=>p.bookLocation.id==='1fb2' && p.querySelector('.aligned-block[style*="right"]')));
    assert.ok(signatureIndex>=0); await page.evaluate(i=>journeyBook.flip.turnToPage(i),signatureIndex);
    assert.equal(await page.evaluate(() => {
      const p=journeyBook.pages.find(p=>p.bookLocation.id==='1fb2' && p.querySelector('.aligned-block[style*="right"]'));
      const s=p.querySelector('.aligned-block[style*="right"]'); return getComputedStyle(s).textAlign==='right' && s.offsetHeight<=parseFloat(getComputedStyle(s).lineHeight)*2.3;
    }), true);
    await page.screenshot({path:path.join(output,'right-aligned-signature.png'),fullPage:true});
    const imageWidths = await page.evaluate(() => {
      const mount=document.querySelector('#measure'); let full,half;
      for(const sheet of journeyBook.pages.filter(p=>p.bookLocation.id==='9e84')) {
        const copy=sheet.cloneNode(true);mount.replaceChildren(copy);
        const a=copy.querySelector('img[alt="大学前旅行足迹"]');if(a)full=a.getBoundingClientRect().width;
        const b=copy.querySelector('.image-row>img');if(b)half=b.getBoundingClientRect().width;
      }
      mount.replaceChildren();return {full,half};
    });
    assert.ok(imageWidths.full > imageWidths.half*1.9);
    assert.equal(await page.evaluate(()=>{
      const mount=document.querySelector('#measure');let valid=true,found=false;
      for(const sheet of journeyBook.pages){const copy=sheet.cloneNode(true);mount.replaceChildren(copy);for(const image of copy.querySelectorAll('.page-body img')){if(image.closest('.image-row'))continue;const frame=image.closest('figure')||image.parentElement;const a=image.getBoundingClientRect(),b=frame.getBoundingClientRect();if(Math.abs(a.left+a.width/2-b.left-b.width/2)>1)valid=false;if(image.alt==='合肥三件套')found=true;}}
      mount.replaceChildren();return valid&&found;
    }),true);
    assert.equal(await page.locator('.page-body figcaption').count(), await page.evaluate(()=>journeyBook.data.chapters.reduce((n,c)=>n+(c.html.match(/<figcaption\b/g)||[]).length,0)));
    await go(page,'4186');
    const audio = page.locator('.book-page[aria-hidden="false"] audio').first();
    assert.ok(await page.locator('audio').count()>=5);
    await audio.evaluate(el=>el.play()); assert.equal(await audio.evaluate(el=>el.paused),false); await audio.evaluate(el=>el.pause());
    await go(page,'9296');
    await page.evaluate(()=>journeyBook.flip.turnToPage(journeyBook.pages.findIndex(p=>p.bookLocation.id==='9296'&&p.querySelector('.katex'))));
    const math=page.locator('.book-page[aria-hidden="false"] .katex').first();
    await math.waitFor({state:'visible'});
    assert.match(await math.textContent(),/300/);
    assert.ok(await page.evaluate(()=>document.fonts.check('14px KaTeX_Main')));
    await page.screenshot({path:path.join(output,'rendered-math.png'),fullPage:true});
    assert.equal(await page.evaluate(()=>{
      const quote=document.querySelector('.page-body blockquote'),body=quote.closest('.page-body');
      return getComputedStyle(quote).fontFamily!==getComputedStyle(body).fontFamily&&document.fonts.check('14px "Journey Kai"');
    }),true);

    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>document.body.dataset.layout?.startsWith('358/')&&document.querySelector('#book-stage.ready')); await ready(page);
    assert.equal(await page.evaluate(()=>journeyBook.prebuilt),true); await integrity(page);await quotationBreak(page);await punctuationLines(page);await proseBreaks(page);await verseBreaks(page);
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--body-size')),'13.5px');
    await mobileGeometry(page);
    await page.fill('#page-input','1'); await page.locator('#page-input').press('Enter');
    await page.waitForFunction(()=>document.querySelector('.cover-spine').getBoundingClientRect().width>0);
    assert.equal(await page.evaluate(()=>{
      const spine=document.querySelector('.cover-spine').getBoundingClientRect(),icon=document.querySelector('.spine-mark').getBoundingClientRect();
      const names=[...document.querySelectorAll('.spine-author>span')].map(e=>e.getBoundingClientRect());
      return icon.left>=spine.left&&icon.right<=spine.right&&Math.abs(icon.left+icon.width/2-spine.left-spine.width/2)<1
        &&names[2].left<names[0].left&&names[1].top>names[0].top&&Math.abs(names[2].top-names[0].top)<1
        &&getComputedStyle(document.querySelector('.spine-title')).fontFamily.includes('Journey Display')&&document.fonts.check('16px "Journey Display"');
    }),true,'mobile spine logo fits and author reads 星三 / 河峡');
    await page.screenshot({path:path.join(output,'mobile-cover.png'),fullPage:true});
    await page.setViewportSize({width:390,height:1000});await mobileGeometry(page);
    await page.click('#fullscreen');
    await page.waitForFunction(()=>document.fullscreenElement);
    await mobileGeometry(page);
    await page.screenshot({path:path.join(output,'mobile-fullscreen.png'),fullPage:true});
    await page.evaluate(()=>document.exitFullscreen());
    await page.setViewportSize({width:390,height:844});
    await page.click('#open-contents');
    assert.ok((await page.locator('#contents').boundingBox()).width<=240);
    await page.mouse.click(365,400);
    assert.equal(await page.locator('#contents').isHidden(),true);
    assert.equal(await page.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),0,'dismissing the mobile directory does not flip the book');
    await page.click('#next-page'); assert.equal(await page.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),1);
    await page.click('#previous-page'); assert.equal(await page.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),0);
    await page.click('#next-page'); await page.click('#next-page');
    await page.click('#previous-page'); assert.equal(await page.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),1);
    await go(page,'c866'); await page.screenshot({path:path.join(output,'mobile-reading.png'),fullPage:true});
    await page.click('#open-settings'); await page.click('[data-size="16"]');
    await page.waitForFunction(()=>document.body.dataset.layout?.endsWith('/16')&&document.querySelector('#book-stage.ready'),null,{timeout:120000});
    await integrity(page); await page.click('button[data-theme="night"]');
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('journey-book-v1')).position);
    await page.reload();await ready(page);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('journey-book-v1')).position),saved);
    assert.equal(await page.evaluate(()=>journeyBook.prebuilt),true);
    assert.equal(await page.getAttribute('body','data-theme'),'night');
    await page.setViewportSize({width:320,height:740});
    await page.waitForFunction(()=>document.body.dataset.layout?.startsWith('288/')&&document.querySelector('#book-stage.ready'));
    assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true);
    await page.evaluate(()=>{window.print=()=>{window.__printReady=true;dispatchEvent(new Event('beforeprint'));};});
    await page.click('#open-settings'); await page.click('#print-book');
    await page.waitForFunction(()=>window.__printReady,null,{timeout:30000});
    assert.equal(await page.locator('#print-edition .print-sheet').count(),await page.evaluate(()=>journeyBook.pages.length));
    assert.equal(await page.evaluate(()=>[...document.querySelectorAll('#print-edition .print-sheet')].every((s,i)=>s.querySelector('.page-body')?.textContent===journeyBook.pages[i].querySelector('.page-body')?.textContent)),true);
    const informationFont = await page.evaluate(()=>getComputedStyle(document.querySelector('.book-information .page-body')).fontSize);
    await page.emulateMedia({media:'print'});
    assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('#print-edition .book-information .page-body')).fontSize),informationFont);
    assert.equal(await page.locator('#print-edition .cover-object').evaluate(el=>getComputedStyle(el).transform),'none');
    assert.equal(await page.locator('#print-edition .cover-content').evaluate(el=>getComputedStyle(el).transform),'none');
    assert.equal(await page.locator('#print-edition .cover-spine').isHidden(),true,'PDF uses the flat front cover');
    const pdf=await page.pdf({path:path.join(output,'print-sample.pdf'),pageRanges:'1-3',preferCSSPageSize:true,printBackground:true,displayHeaderFooter:true});
    const box=pdf.toString('latin1').match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/);
    assert.ok(box && Math.abs(Number(box[1])-148*72/25.4)<2 && Math.abs(Number(box[2])-210*72/25.4)<2);
    await page.emulateMedia({media:'screen'});
    await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
    await go(page,'c866');
    fixture=JSON.parse(fs.readFileSync(path.join(root,'book/content.json'),'utf8'));
    const changed=fixture.chapters.find(c=>c.id==='c866');changed.html+='<h2 id="chapter-c866--live-update">更新后的新小节</h2><p>自动更新验证内容。</p>';changed.headings.push({id:'chapter-c866--live-update',level:2,title:'更新后的新小节'});
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(()=>journeyBook.version==='test-update',null,{timeout:120000});
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('journey-book-v1')).position.id),'c866');
    assert.match(await page.evaluate(()=>journeyBook.data.chapters.find(c=>c.id==='c866').html),/自动更新验证内容/);
    fixture=null;

    const touch=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'no-preference'});
    const touchPage=await touch.newPage();touchPage.on('pageerror',error=>errors.push(error.message));
    await touchPage.goto(url+'/book/#chapter=c866');await ready(touchPage);
    const originalIndex=await touchPage.evaluate(()=>journeyBook.flip.getCurrentPageIndex());
    const bounds=await touchPage.locator('.book-page[aria-hidden="false"]').first().boundingBox();
    await touchPage.touchscreen.tap(bounds.x+bounds.width-8,bounds.y+bounds.height/2);
    await touchPage.waitForSelector('.single-page-turn');
    await touchPage.waitForSelector('.single-page-turn',{state:'detached'});
    assert.equal(await touchPage.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),originalIndex+1,'tapping the right edge turns forward');
    await touchPage.touchscreen.tap(bounds.x+8,bounds.y+bounds.height/2);
    await touchPage.waitForSelector('.single-page-turn');
    await touchPage.waitForSelector('.single-page-turn',{state:'detached'});
    assert.equal(await touchPage.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),originalIndex,'tapping the left edge turns backward');
    await touchPage.touchscreen.tap(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
    assert.equal(await touchPage.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),originalIndex,'tapping body text does not turn a page');
    const cdp=await touch.newCDPSession(touchPage);
    async function swipe(xs,y=330){await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:xs[0],y}]});for(const x of xs.slice(1))await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
    await swipe([340,280,200,120,40]);await touchPage.waitForSelector('.single-page-turn');
    await touchPage.evaluate(()=>{const a=document.querySelector('.turn-leaf').getAnimations()[0];a.pause();a.currentTime=240;});
    assert.match(await touchPage.locator('.turn-leaf').evaluate(el=>getComputedStyle(el).transform),/matrix3d/);
    await touchPage.screenshot({path:path.join(output,'mobile-page-turn.png'),fullPage:true});
    await touchPage.evaluate(()=>document.querySelector('.turn-leaf').getAnimations()[0].play());
    await touchPage.waitForSelector('.single-page-turn',{state:'detached'});
    await touchPage.waitForFunction(i=>journeyBook.flip.getCurrentPageIndex()===i+1,originalIndex);
    await swipe([40,100,180,260,340]);await touchPage.waitForSelector('.single-page-turn');
    await touchPage.waitForSelector('.single-page-turn',{state:'detached'});await touchPage.waitForFunction(i=>journeyBook.flip.getCurrentPageIndex()===i,originalIndex);
    await touchPage.evaluate(i=>journeyBook.flip.turnToPage(i+1),originalIndex);
    const text=touchPage.locator('.book-page[aria-hidden="false"] p[data-book-block]').first();
    await text.waitFor({state:'visible'});
    const textY=await text.evaluate(el=>el.getBoundingClientRect().top+parseFloat(getComputedStyle(el).lineHeight)/2);
    await swipe([195,175,145,105,75],textY);await touchPage.waitForSelector('.single-page-turn',{state:'detached'});
    assert.equal(await touchPage.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),originalIndex+2,'swiping left from the middle of body text turns forward');
    await swipe([195,215,245,285,315],textY);await touchPage.waitForSelector('.single-page-turn',{state:'detached'});
    assert.equal(await touchPage.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),originalIndex+1,'swiping right from the middle of body text turns backward');
    const linkPage=await touchPage.evaluate(()=>journeyBook.pages.findIndex(p=>[...p.querySelectorAll('.page-body a[href^="http"]')].some(a=>a.textContent.length>1&&a.textContent.length<14)));
    assert.ok(linkPage>0);await touchPage.evaluate(i=>journeyBook.flip.turnToPage(i),linkPage);
    const link=touchPage.locator('.book-page[aria-hidden="false"] .page-body a[href^="http"]').first();await link.waitFor({state:'visible'});
    const point=await link.evaluate(el=>{const r=el.getClientRects()[0];return {x:r.left+Math.min(r.width/2,10),y:r.top+r.height/2};});
    const direction=point.x>150?-1:1;
    await swipe([0,25,50,75,100].map(dx=>point.x+direction*dx),point.y);
    await touchPage.waitForSelector('.single-page-turn',{state:'detached'});
    assert.equal(await touchPage.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),linkPage+(direction<0?1:-1),'a swipe beginning on a link turns the page');
    assert.equal(touch.pages().length,1,'swiping a link does not open it');
    await touchPage.evaluate(()=>journeyBook.flip.turnToPage(0));
    await touchPage.waitForFunction(()=>document.querySelector('.cover-content').getBoundingClientRect().width>0);
    const front=await touchPage.locator('.cover-content').boundingBox();
    await touchPage.touchscreen.tap(front.x+front.width-6,front.y+front.height/2);
    await touchPage.waitForSelector('.single-page-turn',{state:'detached'});
    assert.equal(await touchPage.evaluate(()=>journeyBook.flip.getCurrentPageIndex()),1,'the visible 3D cover edge opens the book');
    await touch.close();
    const foreign=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
    const foreignPage=await foreign.newPage();
    await foreignPage.route('**/book/layouts/*-mobile.json',route=>{
      const pack=JSON.parse(fs.readFileSync(path.resolve(root,'book',new URL(route.request().url()).pathname.split('/book/')[1]),'utf8'));
      pack.metrics='different browser font metrics';
      pack.chapters.find(c=>c.id==='ba23').pages[0].html=pack.chapters.find(c=>c.id==='ba23').pages[0].html.replace('<p ','<p style="line-height:90px" ');
      return route.fulfill({json:pack});
    });
    await foreignPage.goto(url+'/book/#chapter=ba23');await ready(foreignPage);await integrity(foreignPage);
    assert.equal(await foreignPage.evaluate(()=>journeyBook.prepared.chapters.find(c=>c.id==='ba23').pages.some(p=>p.html.includes('line-height:90px'))),false,'incompatible prebuilt pages are repaired using the reader’s font metrics');
    await foreign.close();assert.deepEqual(errors,[]);
    console.log('Book browser checks passed: prepared layouts, complete text, signatures, images, sidebar headings, notes, audio playback, both mobile directions, exact-page PDF, live content updates.');
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
