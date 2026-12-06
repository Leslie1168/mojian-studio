import assert from 'node:assert/strict';

export async function checkWritingLayout(page,cdp) {
  const button=name=>page.getByRole('button',{name,exact:true});
  const pane=page.locator('.edit-scroll');
  const height=()=>pane.evaluate(el=>el.clientHeight);
  const centered=()=>page.waitForFunction(()=>{
    const el=document.querySelector('.edit-scroll');
    const caret=window.editor.view.coordsAtPos(window.editor.state.selection.head);
    return Math.abs((caret.top+caret.bottom)/2-el.getBoundingClientRect().top-el.clientHeight/2)<2;
  },undefined,{timeout:3000});
  const before=await height();
  await button('收起预览').click();
  assert.equal(await page.locator('.preview,.resize').count(),0);
  assert.ok(await height()>before*1.4);
  await page.keyboard.press('F6');
  await button('收起预览').waitFor();
  await button('收起预览').click();
  await page.evaluate(()=>{
    const paragraphs=Array.from({length:36},()=>({type:'paragraph',content:[{type:'text',text:'春山映水，长路入云。'.repeat(12)}]}));
    window.editor.commands.setContent({type:'doc',content:paragraphs});
    window.editor.commands.focus('end');
  });
  await page.keyboard.insertText('末行');
  await page.waitForFunction(()=>{
    const pane=document.querySelector('.edit-scroll');
    const caret=window.editor.view.coordsAtPos(window.editor.state.selection.head);
    const gap=pane.getBoundingClientRect().bottom-caret.bottom;
    return gap>pane.clientHeight*.19 && gap<pane.clientHeight;
  },undefined,{timeout:3000});
  assert.equal(await button('当前行居中').getAttribute('aria-pressed'),'false');
  await button('当前行居中').click();
  await centered();
  for(const position of [1,62,'end']){
    await page.evaluate(pos=>{
      const e=window.editor;
      e.chain().focus().setTextSelection(pos==='end'?e.state.doc.content.size-1:pos).run();
    },position);
    await centered();
  }
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('新行');
  await centered();
  await page.setViewportSize({width:870,height:630});
  await centered();
  await button('显示预览').click();
  await centered();
  await page.waitForTimeout(320);
  await cdp.send('Input.imeSetComposition',{text:'shui',selectionStart:4,selectionEnd:4});
  assert.doesNotMatch(await page.locator('article').innerText(),/shui/);
  await cdp.send('Input.insertText',{text:'水'});
  await centered();
  await page.waitForFunction(()=>window.draft.text.endsWith('水'));
  await button('收起预览').click();
  await page.reload();
  await button('显示预览').waitFor();
  assert.equal(await button('当前行居中').getAttribute('aria-pressed'),'true');
  await centered();
  await button('当前行居中').click();
  assert.equal(await button('当前行居中').getAttribute('aria-pressed'),'false');
  console.log('PASS preview hide/show/F6, spare writing room, visual-line centering, IME and remembered preferences');
}
