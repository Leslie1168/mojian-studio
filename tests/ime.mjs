import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';
import {checkWritingLayout} from './writing-layout.mjs';

const server=await createServer({server:{port:0,host:'127.0.0.1',strictPort:false,watch:{ignored:['**/src-tauri/**','**/qa/**','**/.generated/**']}},
  optimizeDeps:{entries:['tests/ime-harness.ts','tests/committed-preview.tsx']},
  plugins:[{name:'test-document',configureServer(vite){
    vite.middlewares.use('/__preview-test',async (_,res)=>{
      res.setHeader('Content-Type','text/html');
      const html='<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/tests/committed-preview.tsx"></script></body></html>';
      res.end(await vite.transformIndexHtml('/__preview-test',html));
    });
    vite.middlewares.use('/__ime-test',(_,res)=>{
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><meta charset="utf-8"><script type="module" src="/tests/ime-harness.ts"></script>');
    });
  }}]});
let browser;
try{
  await server.listen();
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage();
  page.on('pageerror',err=>console.error(err.message));
  await page.goto(server.resolvedUrls.local[0]+'__ime-test');
  await page.waitForFunction(()=>window.editor?.isFocused);
  await page.waitForTimeout(320);
  await page.evaluate(()=>{
    window.blurs=0;
    window.editor.view.dom.addEventListener('blur',()=>window.blurs++);
  });
  await page.setViewportSize({width:1000,height:700});
  await page.waitForTimeout(360);
  assert.deepEqual(await page.evaluate(()=>[window.blurs,window.editor.isFocused,window.editor.state.selection.from,window.editor.state.selection.to]),[1,true,2,4]);
  console.log('PASS resize restored focus and the selected range');
  await page.evaluate(()=>window.editor.view.dom.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'chun'})));
  await page.setViewportSize({width:1080,height:730});
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(()=>window.blurs),1);
  await page.evaluate(()=>window.editor.view.dom.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'春'})));
  await page.waitForTimeout(420);
  assert.equal(await page.evaluate(()=>window.blurs),2);
  console.log('PASS composition deferred the focus change');
  await page.setViewportSize({width:1100,height:750});
  await page.locator('#other').focus();
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'other');
  console.log('PASS another field retained focus');
  await page.goto(server.resolvedUrls.local[0]+'__preview-test');
  await page.waitForFunction(()=>window.editor?.isFocused);
  await page.waitForTimeout(300);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition',{text:'nihao',selectionStart:5,selectionEnd:5});
  assert.match(await page.locator('[contenteditable=true]').innerText(),/nihao/);
  await page.waitForTimeout(950);
  assert.equal(await page.locator('article').innerText(),'原文');
  assert.equal(await page.evaluate(()=>window.draft.text),'原文');
  await cdp.send('Input.insertText',{text:'你好'});
  await page.waitForTimeout(1100);
  assert.equal(await page.evaluate(()=>window.draft.saved),'原文你好');
  assert.equal(await page.locator('article').innerText(),'原文你好');
  await cdp.send('Input.imeSetComposition',{text:'quxiao',selectionStart:6,selectionEnd:6});
  await cdp.send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0});
  await page.waitForTimeout(250);
  assert.equal(await page.locator('article').innerText(),'原文你好');
  assert.equal(await page.evaluate(()=>window.draft.text),'原文你好');
  console.log('PASS D-07 preedit, commit and cancellation with the production Writer');
  await checkWritingLayout(page,cdp);
} finally {await browser?.close();await server.close();}

